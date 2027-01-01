(ns dclj.spec
  "dclj/1 reference encoder: pages (tag 40) at a cut depth with merge factor m,
   head TLV (0x150-0x15D), index entries (0x160). Maps only in this pass;
   vectors are a later extension. Companion to SPEC.md."
  (:require [clojure.string :as str]
            [dclj.exp :as e]
            [dclj.verify :as v])
  (:import [java.io ByteArrayInputStream DataInputStream]
           [java.util IdentityHashMap]))

(def ^:private BITMAP "clojure.lang.PersistentHashMap$BitmapIndexedNode")
(def ^:private ARRAY "clojure.lang.PersistentHashMap$ArrayNode")
(def ^:private COLLISION "clojure.lang.PersistentHashMap$HashCollisionNode")

(defn hex->bytes ^bytes [^String s]
  (byte-array (for [i (range 0 (count s) 2)]
                (unchecked-byte (Long/parseLong (subs s i (+ i 2)) 16)))))

;; ------------------------------------------------------------------ TLV codec
(defn- tlv-var! [o n]
  (cond (< n 253) (.writeByte o n)
        (< n 65536) (do (.writeByte o 0xFD) (.writeShort o n))
        :else (do (.writeByte o 0xFE) (.writeInt o n))))

(defn- nni ^bytes [n]
  (loop [n n acc ()]
    (if (zero? n)
      (byte-array (map unchecked-byte (if (seq acc) acc '(0))))
      (recur (bit-shift-right n 8) (cons (bit-and n 0xFF) acc)))))

(defn- tlv! [o t ^bytes v]
  (tlv-var! o t) (tlv-var! o (alength v)) (.write o v))

;; ------------------------------------------------------------------ blocks
(defn put-block! [ctx ^bytes payload kind children]
  (let [h (e/sha256 payload)
        k (e/hex-str h)
        sz (alength payload)]
    (swap! (:blocks ctx) assoc k {:size sz :bytes payload :kind kind :children children})
    (swap! (:payloads ctx) assoc k payload)
    [h sz]))

(defn- ref-bytes! ^bytes [^bytes h sz]
  (let [b (e/baos) o (e/dos b)]
    (.writeByte o 14) (.write o h) (.writeInt o (int sz))
    (e/to-bytes b)))

(declare coll-ref! dag-value!)

(defn- flat-block! [ctx x]
  (let [es (sort-by (fn [[k _]] (e/bk k)) (e/pairs x))
        b (e/baos) o (e/dos b)]
    (.writeByte o 32) (.writeInt o (count es))
    (doseq [[k v] es]
      (.write o (dag-value! ctx k))
      (.write o (dag-value! ctx v)))
    (put-block! ctx (e/to-bytes b) :flat [])))

(declare build-map-into!)

(defn- coll-root! [ctx x]
  (cond
    (instance? clojure.lang.PersistentHashMap x) (build-map-into! ctx x 1 1)
    (instance? clojure.lang.IPersistentMap x)
    (if (<= (count x) 16) nil (flat-block! ctx x))
    (instance? clojure.lang.IPersistentVector x)
    (if (<= (count x) 16) nil (throw (ex-info "vector values not yet supported" {})))
    :else nil))

(defn- coll-ref! [ctx x]
  (let [^IdentityHashMap memo (:memo ctx)]
    (if (.containsKey memo x)
      (.get memo x)
      (when-let [r (coll-root! ctx x)]
        (.put memo x r)
        r))))

(defn- dag-value! ^bytes [ctx x]
  (if-let [[h sz] (coll-ref! ctx x)]
    (ref-bytes! h sz)
    (e/inline-bytes x)))

;; ------------------------------------------------------------------ trie walk
(defn- child-prefix [prefix s b]
  "Clojure builds the trie from shift 0 upward: the root tests bits 0-4,
  children bits 5-9, and so on. prefix is the fixed low bits of the path."
  (+ (long prefix) (bit-shift-left (long b) s)))

(defn rev-n [n x]
  "Reverse the low n bits of x." 
  (loop [i 0 acc 0]
    (if (< i n)
      (recur (inc i) (bit-or (bit-shift-left acc 1)
                             (bit-and 1 (bit-shift-right x i))))
      acc)))

(defn- rev-range [prefix n]
  "Closed [lo hi] in reversed placement space (bitreverse32 of the hasheq) for
  a subtree whose low n hash bits are fixed to prefix. Clojure fixes the low
  bits first, so a subtree's hashes are a strided set; bit-reversal turns them
  into a contiguous interval, which the index binary search needs."
  (let [lo (bit-shift-left (rev-n n prefix) (- 32 n))]
    [lo (+ lo (dec (bit-shift-left (long 1) (- 32 n))))]))

(declare enc-inline-node! enc-map-node!)

(defn- emit-page! [ctx chunk leaf->page]
 (let [b (e/baos) o (e/dos b)]
    (.writeByte o 40) (.writeInt o (count chunk))
    (doseq [{:keys [sub hash lo hi]} chunk]
      (.write o ^bytes hash) (.writeInt o (alength sub))
      (.writeInt o (unchecked-int lo)) (.writeInt o (unchecked-int hi)))
    (doseq [{:keys [sub]} chunk] (.write o ^bytes sub))
    (let [[ph psz] (put-block! ctx (e/to-bytes b) :page (mapv :hash chunk))]
      (swap! (:pages ctx) assoc (e/hex-str ph)
             {:lo (:lo (first chunk)) :hi (:hi (last chunk)) :size psz :entries (count chunk)})
      (doseq [{:keys [hash]} chunk] (swap! leaf->page assoc hash ph))
      ph)))

(defn- group-and-emit! [ctx items m]
  "Groups cut-level subtrees by adjacency in reversed placement space (their
   intervals are contiguous there, so a merged page covers one clean range).
   Slot order is NOT the same as interval order after bit-reversal."
  (let [items (vec items)
        leaf->page (atom {})
        leaves (sort-by :lo (keep :leaf items))]
    (doseq [chunk (partition-all m leaves)]
      (emit-page! ctx chunk leaf->page))
    @leaf->page))

(defn- bitmap-items [ctx node lvl prefix]
  (let [bitmap (int (e/fget node "bitmap"))
        arr ^objects (e/fget node "array")]
    (loop [bit 0 idx 0 items (transient [])]
      (if (< bit 32)
        (if (zero? (bit-and bitmap (bit-shift-left 1 bit)))
          (recur (inc bit) idx items)
          (let [k (aget arr (* 2 idx)) v (aget arr (inc (* 2 idx)))]
            (if (nil? k)
              (let [cp (child-prefix prefix lvl bit)
                    sub (enc-inline-node! ctx v (+ lvl 5))
                    h (e/sha256 sub)
                    [lo hi] (rev-range cp (+ lvl 5))]
                (recur (inc bit) (inc idx)
                       (conj! items {:leaf {:sub sub :hash h :lo lo :hi hi}})))
              (let [kb (dag-value! ctx k) vb (dag-value! ctx v)]
                (recur (inc bit) (inc idx) (conj! items {:entry [kb vb]}))))))
        (persistent! items)))))

(defn- enc-inline-node! [ctx node lvl]
  (let [cn (e/cname node)]
    (cond
      (= cn ARRAY)
      (let [arr ^objects (e/fget node "array")
            b (e/baos) o (e/dos b)]
        (.writeByte o 0x31) (.writeByte o (int (e/fget node "count")))
        (dotimes [i 32]
          (let [v (aget arr i)]
            (if (nil? v)
              (.writeByte o 0)
              (let [cb (enc-inline-node! ctx v (+ lvl 5))]
                (.writeByte o 1) (.writeInt o (alength cb)) (.write o cb)))))
        (e/to-bytes b))

      (= cn BITMAP)
      (let [bitmap (int (e/fget node "bitmap"))
            arr ^objects (e/fget node "array")
            b (e/baos) o (e/dos b)]
        (.writeByte o 0x30) (.writeInt o bitmap) (.writeInt o (Integer/bitCount bitmap))
        (loop [bit 0 idx 0]
          (when (< bit 32)
            (if (zero? (bit-and bitmap (bit-shift-left 1 bit)))
              (recur (inc bit) idx)
              (let [k (aget arr (* 2 idx)) v (aget arr (inc (* 2 idx)))]
                (if (nil? k)
                  (let [cb (enc-inline-node! ctx v (+ lvl 5))]
                    (.writeByte o 0) (.writeInt o (alength cb)) (.write o cb))
                  (do (.writeByte o 1)
                      (.write o (dag-value! ctx k))
                      (.write o (dag-value! ctx v))))
                (recur (inc bit) (inc idx))))))
        (e/to-bytes b))

      (= cn COLLISION)
      (let [arr ^objects (e/fget node "array")
            n (quot (alength arr) 2)
            es (sort-by (fn [[k _]] (e/bk k))
                        (map (fn [i] [(aget arr (* 2 i)) (aget arr (inc (* 2 i)))]) (range n)))
            b (e/baos) o (e/dos b)]
        (.writeByte o 0x32) (.writeInt o (int (e/fget node "hash"))) (.writeInt o n)
        (doseq [[k v] es] (.write o (dag-value! ctx k)) (.write o (dag-value! ctx v)))
        (e/to-bytes b))

      :else (throw (ex-info "unknown node" {:class cn})))))

(defn- enc-collision! [ctx node]
  (let [arr ^objects (e/fget node "array")
        n (quot (alength arr) 2)
        es (sort-by (fn [[k _]] (e/bk k))
                    (map (fn [i] [(aget arr (* 2 i)) (aget arr (inc (* 2 i)))]) (range n)))
        b (e/baos) o (e/dos b)]
    (.writeByte o 18) (.writeInt o (int (e/fget node "hash"))) (.writeInt o n)
    (doseq [[k v] es] (.write o (dag-value! ctx k)) (.write o (dag-value! ctx v)))
    (put-block! ctx (e/to-bytes b) :node [])))

(defn- enc-bitmap! [ctx node lvl prefix depth D m]
  (let [bitmap (int (e/fget node "bitmap"))
        arr ^objects (e/fget node "array")
        b (e/baos) o (e/dos b)]
    (.writeByte o 16) (.writeInt o bitmap) (.writeInt o (Integer/bitCount bitmap))
    (let [cs (loop [bit 0 idx 0 cs []]
               (if (< bit 32)
                 (if (zero? (bit-and bitmap (bit-shift-left 1 bit)))
                   (recur (inc bit) idx cs)
                   (let [k (aget arr (* 2 idx)) v (aget arr (inc (* 2 idx)))]
                     (if (nil? k)
                       (let [cp (child-prefix prefix lvl bit)
                             [h _] (enc-map-node! ctx v (+ lvl 5) cp (inc depth) D m)]
                         (.writeByte o 0) (.write o ^bytes h)
                         (recur (inc bit) (inc idx) (conj cs h)))
                       (do (.writeByte o 1)
                           (.write o (dag-value! ctx k))
                           (.write o (dag-value! ctx v))
                           (recur (inc bit) (inc idx) cs)))))
                 cs))]
      (put-block! ctx (e/to-bytes b) :node cs))))

(defn- enc-bitmap-cut! [ctx node lvl prefix m]
  (let [bitmap (int (e/fget node "bitmap"))
        items (bitmap-items ctx node lvl prefix)
        leaf->page (group-and-emit! ctx (seq items) m)
        b (e/baos) o (e/dos b)]
    (.writeByte o 16) (.writeInt o bitmap) (.writeInt o (Integer/bitCount bitmap))
    (doseq [it items]
      (if-let [[kb vb] (:entry it)]
        (do (.writeByte o 1) (.write o kb) (.write o vb))
        (do (.writeByte o 0) (.write o ^bytes (get leaf->page (:hash (:leaf it)))))))
    (put-block! ctx (e/to-bytes b) :node (mapv #(get leaf->page (:hash (:leaf %)))
                                               (filter :leaf items)))))

(defn- enc-array! [ctx node lvl prefix depth D m]
  (let [arr ^objects (e/fget node "array")
        b (e/baos) o (e/dos b)]
    (.writeByte o 17) (.writeByte o (int (e/fget node "count")))
    (let [cs (loop [i 0 cs []]
               (if (< i 32)
                 (let [v (aget arr i)]
                   (if (nil? v)
                     (do (.writeByte o 0) (recur (inc i) cs))
                     (let [cp (child-prefix prefix lvl i)
                           [h _] (enc-map-node! ctx v (+ lvl 5) cp (inc depth) D m)]
                       (.writeByte o 1) (.write o ^bytes h)
                       (recur (inc i) (conj cs h)))))
                 cs))]
      (put-block! ctx (e/to-bytes b) :node cs))))

(defn- enc-array-cut! [ctx node lvl prefix m]
  (let [arr ^objects (e/fget node "array")
        items (loop [i 0 items (transient [])]
                (if (< i 32)
                  (let [v (aget arr i)]
                    (if (nil? v)
                      (recur (inc i) items)
                      (let [cp (child-prefix prefix lvl i)
                            sub (enc-inline-node! ctx v (+ lvl 5))
                            h (e/sha256 sub)
                            [lo hi] (rev-range cp (+ lvl 5))]
                        (recur (inc i)
                               (conj! items {:slot i
                                             :leaf {:sub sub :hash h :lo lo :hi hi}})))))
                  (persistent! items)))
        leaf->page (group-and-emit! ctx (map (fn [it] {:leaf (:leaf it)}) (seq items)) m)
        slot->page (into {} (map (fn [it] [(:slot it) (get leaf->page (:hash (:leaf it)))]) items))
        b (e/baos) o (e/dos b)]
    (.writeByte o 17) (.writeByte o (int (e/fget node "count")))
    (dotimes [i 32]
      (if-let [ph (get slot->page i)]
        (do (.writeByte o 1) (.write o ^bytes ph))
        (.writeByte o 0)))
    (put-block! ctx (e/to-bytes b) :node (mapv #(get leaf->page (:hash (:leaf %))) (seq items)))))

(defn- enc-map-node! [ctx node lvl prefix depth D m]
  (let [cn (e/cname node)]
    (cond
      (= depth (dec D)) (if (= cn ARRAY)
                          (enc-array-cut! ctx node lvl prefix m)
                          (if (= cn BITMAP)
                            (enc-bitmap-cut! ctx node lvl prefix m)
                            (enc-collision! ctx node)))
      (= cn ARRAY) (enc-array! ctx node lvl prefix depth D m)
      (= cn BITMAP) (enc-bitmap! ctx node lvl prefix depth D m)
      :else (enc-collision! ctx node))))

(defn- map-root! [ctx cnt has-null nv rh]
  (let [b (e/baos) o (e/dos b)]
    (.writeByte o 19) (.writeInt o (int cnt))
    (if has-null (do (.writeByte o 1) (.write o (dag-value! ctx nv))) (.writeByte o 0))
    (if rh (do (.writeByte o 1) (.write o ^bytes rh)) (.writeByte o 0))
    (put-block! ctx (e/to-bytes b) :root (if rh [rh] []))))

;; ------------------------------------------------------------------ top level
(defn build-map-into!
  "Encodes map m into ctx. Returns [root-block-hash size]. cut-depth: pages at
   this trie depth (1 = the whole trie is one page). merge: subtrees per page."
  [ctx m cut-depth merge]
  (if-not (instance? clojure.lang.PersistentHashMap m)
    (flat-block! ctx m)
    (let [cnt (int (e/fget m "count"))
          has-null (boolean (e/fget m "hasNull"))
          nv (e/fget m "nullValue")
          root (e/fget m "root")
          [rh _] (cond
                   (or (nil? root) (zero? cnt)) nil
                   (<= cut-depth 1)
                   (let [sub (enc-inline-node! ctx root 0)
                         h (e/sha256 sub)
                         [lo hi] (rev-range 0 0)
                         ph (emit-page! ctx [{:sub sub :hash h :lo lo :hi hi}] (atom {}))]
                     [ph 0])
                   :else (enc-map-node! ctx root 0 0 1 cut-depth merge))]
      (map-root! ctx cnt has-null nv rh))))

(defn build-map! [m cut-depth merge]
  (let [ctx {:blocks (atom {}) :payloads (atom {}) :pages (atom {})
             :memo (IdentityHashMap.)}
        [rh sz] (build-map-into! ctx m cut-depth merge)]
    {:root (e/hex-str rh)
     :size sz
     :blocks @(:blocks ctx)
     :payloads @(:payloads ctx)
     :pages @(:pages ctx)}))

;; ------------------------------------------------------------------ head/index
(defn head-bytes
  "fields: :root (32B) :index-root (32B) :index-entries :page-target :cut-depth
   :merge :version :count :created :trie-shift, optional :prev, :schema, :placement."
  [{:keys [schema encoder placement root index-root index-root-name index-entries
           page-target cut-depth merge version prev count created]}]
  (let [b (e/baos) o (e/dos b)]
    (when schema (tlv! o 0x150 (.getBytes ^String schema "UTF-8")))
    (when encoder (tlv! o 0x151 (nni (int encoder))))
    (when placement (tlv! o 0x152 (.getBytes ^String placement "UTF-8")))
    (when root (tlv! o 0x153 root))
    (when index-root (tlv! o 0x154 index-root))
    (when index-root-name (tlv! o 0x15E (.getBytes ^String index-root-name "UTF-8")))
    (when index-entries (tlv! o 0x155 (nni (int index-entries))))
    (when page-target (tlv! o 0x156 (nni (int page-target))))
    (when cut-depth (tlv! o 0x157 (nni (int cut-depth))))
    (when merge (tlv! o 0x158 (nni (int merge))))
    (when version (tlv! o 0x159 (nni (long version))))
    (when prev (tlv! o 0x15A prev))
    (when count (tlv! o 0x15B (nni (long count))))
    (when created (tlv! o 0x15C (nni (long created))))
    (e/to-bytes b)))

(defn index-entry-bytes [lo hi ^bytes page-hash page-size]
  (let [b (e/baos) o (e/dos b)]
    (.writeInt o (unchecked-int lo)) (.writeInt o (unchecked-int hi))
    (.write o page-hash) (.writeInt o (int page-size))
    (let [content (e/to-bytes b)
          b2 (e/baos) o2 (e/dos b2)]
      (tlv! o2 0x160 content)
      (e/to-bytes b2))))

(defn index-entries [res]
  (->> (:pages res)
       (sort-by (fn [[_ p]] (:lo p)))
       (mapv (fn [[ph p]]
               {:page ph :lo (:lo p) :hi (:hi p) :size (:size p)}))))

;; ------------------------------------------------------------------ decode
(declare decode-inline-bytes! decode-block!)

(defn- decode-inline! [ctx ^DataInputStream in]
  (let [t (.readUnsignedByte in)]
    (case t
      0x30 (let [_bm (.readInt in)
                 n (.readInt in)]
             (loop [i 0 m (transient {})]
               (if (< i n)
                 (if (zero? (.readUnsignedByte in))
                   (let [ln (.readInt in)
                         bb (byte-array ln)]
                     (.readFully in bb)
                     (recur (inc i)
                            (reduce (fn [mm [k v]] (assoc! mm k v)) m
                                    (decode-inline-bytes! ctx bb))))
                   (let [k (v/read-val ctx in) vv (v/read-val ctx in)]
                     (recur (inc i) (assoc! m k vv))))
                 (persistent! m))))
      0x31 (let [_c (.readUnsignedByte in)]
             (loop [i 0 m (transient {})]
               (if (< i 32)
                 (if (zero? (.readUnsignedByte in))
                   (recur (inc i) m)
                   (let [ln (.readInt in) bb (byte-array ln)]
                     (.readFully in bb)
                     (recur (inc i)
                            (reduce (fn [mm [k v]] (assoc! mm k v)) m
                                    (decode-inline-bytes! ctx bb)))))
                 (persistent! m))))
      0x32 (let [_h (.readInt in) n (.readInt in)]
             (loop [i 0 m (transient {})]
               (if (< i n)
                 (let [k (v/read-val ctx in) vv (v/read-val ctx in)]
                   (recur (inc i) (assoc! m k vv)))
                 (persistent! m))))
      (throw (ex-info (str "bad inline tag " t) {})))))

(defn- decode-inline-bytes! [ctx ^bytes bb]
  (decode-inline! ctx (DataInputStream. (ByteArrayInputStream. bb))))

(defn- decode-page! [ctx hx]
  (let [payload (get (:payloads ctx) hx)]
    (when-not payload (throw (ex-info "missing page" {:hx hx})))
    (when-not (= hx (v/hex (v/sha payload))) (throw (ex-info "page hash mismatch" {:hx hx})))
    (let [in (DataInputStream. (ByteArrayInputStream. payload))
          _ (.readUnsignedByte in)
          n (.readInt in)
          entries (loop [i 0 es []]
                    (if (< i n)
                      (let [h (byte-array 32)]
                        (.readFully in h)
                        (let [ln (.readInt in)]
                          (.readInt in) (.readInt in)  ; lo, hi
                          (recur (inc i) (conj es [(v/hex h) ln]))))
                      es))
          m (reduce (fn [mm [eh ln]]
                      (let [bb (byte-array ln)]
                        (.readFully in bb)
                        (when-not (= eh (v/hex (v/sha bb)))
                          (throw (ex-info "subtree hash mismatch" {:eh eh})))
                        (reduce (fn [mmm [k v]] (assoc! mmm k v)) mm
                                (decode-inline-bytes! ctx bb))))
                    (transient {}) entries)]
      (persistent! m))))

(defn decode-block! [ctx hx]
  (or (get @(:memo ctx) hx)
      (let [payload (get (:payloads ctx) hx)]
        (when-not payload (throw (ex-info "missing block" {:hx hx})))
        (when-not (= hx (v/hex (v/sha payload))) (throw (ex-info "block hash mismatch" {:hx hx})))
        (let [t (bit-and (aget payload 0) 0xff)
              val (if (= t 40)
                    (decode-page! ctx hx)
                    (v/decode-block ctx hx))]
          (swap! (:memo ctx) assoc hx val)
          val))))

(defn placement-verify
  "For every key, p = bitreverse32(hasheq(key)) binary-searches the index to a
  page; decodes that page; and requires the page's key set to be exactly the
  keys that selected it. Returns the number of pages verified."
  [m res]
  (let [ps (index-entries res)
        ctx {:payloads (into {} (map (fn [[h b]] [h (:bytes b)])) (:blocks res))
             :memo (atom {})}
        page-keys (atom {})]
    (doseq [[k] m]
      (let [p (rev-n 32 (hash k))
            e (loop [lo 0 hi (count ps)]
                (if (>= lo hi)
                  nil
                  (let [mid (quot (+ lo hi) 2)
                        e (nth ps mid)]
                    (cond (< p (:lo e)) (recur lo mid)
                          (> p (:hi e)) (recur (inc mid) hi)
                          :else e))))]
        (when-not e (throw (ex-info "no page for key" {:p p})))
        (swap! page-keys update (:page e) (fnil conj #{}) k)))
    (doseq [[ph ks] @page-keys]
      (let [dks (set (keys (binding [v/*decode* decode-block!] (decode-block! ctx ph))))]
        (when-not (= ks dks)
          (throw (ex-info "placement mismatch" {:page ph
                                                :missing (count (remove dks ks))
                                                :extra (count (remove ks dks))})))))
    (count @page-keys)))

(defn roundtrip [m cut merge]
  (let [res (build-map! m cut merge)
        ctx {:payloads (into {} (map (fn [[k b]] [k (:bytes b)])) (:blocks res))
             :memo (atom {})}
        y (binding [v/*decode* decode-block!]
            (v/decode-block ctx (:root res)))]
    (when-not (= m y)
      (throw (ex-info "roundtrip mismatch" {:cut cut :merge merge
                                            :orig (hash m) :decoded (hash y)
                                            :orig-count (count m) :decoded-count (count y)})))
    res))

;; ------------------------------------------------------------------ main
(defn -main [& _]
  ;; canonical vectors (SPEC 6.1, spot checks)
  (doseq [[label k expected]
          [["nil" nil "00"]
           ["true" true "01"]
           ["1" 1 "030000000000000001"]
           [":alice/email" :alice/email "0600000005616c69636500000005656d61696c"]
           ["\"hello\"" "hello" "050000000568656c6c6f"]
           ["uuid" (java.util.UUID/fromString "f81d4fae-7dec-11d0-a765-00a0c91e6bf6")
            "0cf81d4fae7dec11d0a76500a0c91e6bf6"]]]
    (let [got (e/hex-str (e/inline-bytes k))]
      (when-not (= got expected)
        (throw (ex-info "vector mismatch" {:label label :got got :expected expected})))
      (println "vector ok" label)))

  ;; roundtrip across cuts and merges
  (let [m300 (e/flat-map 300)]
    (doseq [[cut merge] [[1 1] [2 1] [3 1] [2 4] [3 4]]]
      (let [res (roundtrip m300 cut merge)]
        (println (format "roundtrip ok cut=%d merge=%d blocks=%d pages=%d"
                         cut merge (count (:blocks res)) (count (:pages res)))))))

  ;; demo build
  (let [m (e/flat-map 262144)
        res (build-map! m 3 1)
        ps (index-entries res)
        page-sizes (map :size (vals (:pages res)))
        head (head-bytes {:schema "dclj/1" :encoder 1 :placement "clojure-hasheq-br/1"
                          :root (hex->bytes (:root res))
                          :index-root nil :index-entries (count ps)
                          :page-target 8192 :cut-depth 3 :merge 1
                          :version 1 :count 262144 :created (System/currentTimeMillis)})]
    (println)
    (println "== demo: flat-map 262144, cut=3, merge=1 ==")
    (println "root" (:root res))
    (println "blocks" (count (:blocks res))
             "pages" (count (:pages res))
             "fine" (- (count (:blocks res)) (count (:pages res))))
    (println "total bytes" (reduce + 0 (map :size (vals (:blocks res)))))
    (println "page size mean" (long (/ (reduce + 0 page-sizes) (max 1 (count page-sizes))))
             "max" (reduce max 0 page-sizes))
    (println "index entries" (count ps)
             "first" (pr-str (select-keys (first ps) [:lo :hi :size]))
             "last" (pr-str (select-keys (last ps) [:lo :hi :size])))
    (println "index lo-ok" (= 0 (:lo (first ps)))
             "hi-ok" (= 4294967295 (:hi (last ps)))
             "sorted" (apply < (map :lo ps))
             "tiled" (every? (fn [[a b]] (= (inc (:hi a)) (:lo b))) (partition 2 1 ps)))
    (println "head bytes" (count head) "hex" (e/hex-str head))
    (let [e0 (index-entry-bytes (:lo (first ps)) (:hi (first ps))
                                (hex->bytes (:page (first ps))) (:size (first ps)))]
      (println "first index entry bytes" (alength e0) "hex" (e/hex-str e0)))
    (println "placement-verified pages" (placement-verify m res)))
  (shutdown-agents))
