(ns dclj.exp
  "Measure structural sharing of Clojure persistent data structures when
   chunked at trie-node granularity and addressed by content hash.

   Every block = one trie node (or one vector node / tail / small collection).
   Block payload embeds the 32-byte SHA-256 hashes of child blocks, so the
   whole value is a Merkle DAG. An update is measured as: blocks present in
   v2 but absent in v1, and their bytes."
  (:require [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream DataOutputStream]
           [java.security MessageDigest]
           [java.util IdentityHashMap]))

;; ---------------------------------------------------------------- bytes utils
(defn baos [] (ByteArrayOutputStream.))
(defn dos ^DataOutputStream [^ByteArrayOutputStream b] (DataOutputStream. b))
(defn to-bytes ^bytes [^ByteArrayOutputStream b] (.toByteArray b))
(defn sha256 ^bytes [^bytes b] (.digest (MessageDigest/getInstance "SHA-256") b))

(defn hex-str ^String [^bytes b]
  (let [sb (StringBuilder. (* 2 (alength b)))]
    (dotimes [i (alength b)]
      (.append sb (format "%02x" (bit-and (aget b i) 0xff))))
    (.toString sb)))

(defn w-str [^DataOutputStream o ^String s]
  (let [b (.getBytes s "UTF-8")] (.writeInt o (alength b)) (.write o b)))

(declare write-inline)

(defn bk
  "Canonical ordering key: byte vector of the inline encoding of x."
  [x]
  (mapv #(bit-and % 0xff) (to-bytes (let [b (baos) o (dos b)] (write-inline o x) b))))

(defn write-scalar [^DataOutputStream o x]
  (cond
    (nil? x) (.writeByte o 0)
    (identical? x true) (.writeByte o 1)
    (identical? x false) (.writeByte o 2)
    (instance? Long x) (do (.writeByte o 3) (.writeLong o (long x)))
    (instance? Integer x) (do (.writeByte o 3) (.writeLong o (long x)))
    (instance? Short x) (do (.writeByte o 3) (.writeLong o (long x)))
    (instance? Byte x) (do (.writeByte o 3) (.writeLong o (long x)))
    (instance? Double x) (do (.writeByte o 4) (.writeDouble o (double x)))
    (instance? Float x) (do (.writeByte o 4) (.writeDouble o (double x)))
    (string? x) (do (.writeByte o 5) (w-str o x))
    (keyword? x) (do (.writeByte o 6) (w-str o (or (namespace x) "")) (w-str o (name x)))
    (symbol? x) (do (.writeByte o 7) (w-str o (or (namespace x) "")) (w-str o (name x)))
    (instance? Character x) (do (.writeByte o 8) (.writeChar o (char x)))
    (instance? clojure.lang.BigInt x) (do (.writeByte o 9) (w-str o (str x)))
    (instance? java.math.BigInteger x) (do (.writeByte o 9) (w-str o (str x)))
    (instance? java.math.BigDecimal x) (do (.writeByte o 10) (w-str o (str x)))
    (instance? clojure.lang.Ratio x) (do (.writeByte o 11) (w-str o (str x)))
    (instance? java.util.UUID x) (do (.writeByte o 12)
                                    (.writeLong o (.getMostSignificantBits ^java.util.UUID x))
                                    (.writeLong o (.getLeastSignificantBits ^java.util.UUID x)))
    :else (do (.writeByte o 13) (w-str o (pr-str x)))))

(defn pairs [m] (map (fn [e] [(key e) (val e)]) (seq m)))

(defn write-pairs-inline [^DataOutputStream o m]
  (let [es (sort-by (fn [[k _]] (bk k)) (pairs m))]
    (.writeInt o (count es))
    (doseq [[k v] es] (write-inline o k) (write-inline o v))))

(defn write-inline
  "Fully materialised canonical encoding of x (the 'no structural sharing' baseline)."
  [^DataOutputStream o x]
  (cond
    (or (nil? x) (string? x) (keyword? x) (symbol? x) (number? x)
        (instance? Boolean x) (instance? Character x)
        (instance? clojure.lang.BigInt x) (instance? clojure.lang.Ratio x)
        (instance? java.math.BigDecimal x) (instance? java.util.UUID x))
    (write-scalar o x)

    (instance? clojure.lang.IRecord x)
    (do (.writeByte o 94) (w-str o (.getName (class x))) (write-pairs-inline o x))

    (instance? clojure.lang.IPersistentMap x)
    (do (.writeByte o 90) (write-pairs-inline o x))

    (instance? clojure.lang.IPersistentVector x)
    (do (.writeByte o 91) (.writeInt o (count x)) (doseq [e x] (write-inline o e)))

    (instance? clojure.lang.IPersistentSet x)
    (do (.writeByte o 92)
        (let [es (sort-by bk x)] (.writeInt o (count es)) (doseq [e es] (write-inline o e))))

    (instance? java.util.Map x)
    (let [es (sort-by (fn [[k _]] (bk k)) (pairs x))]
      (.writeByte o 90) (.writeInt o (count es))
      (doseq [[k v] es] (write-inline o k) (write-inline o v)))

    (or (seq? x) (instance? clojure.lang.ISeq x) (instance? java.util.List x))
    (let [es (vec x)]
      (.writeByte o 93) (.writeInt o (count es))
      (doseq [e es] (write-inline o e)))

    :else (write-scalar o x)))

(defn inline-bytes ^bytes [x] (let [b (baos) o (dos b)] (write-inline o x) (to-bytes b)))

;; ---------------------------------------------------------------- reflection
(defonce fcache (atom {}))

(defn fld ^java.lang.reflect.Field [obj n]
  (let [c (class obj) k [(.getName c) (str n)]]
    (or (get @fcache k)
        (let [f (.getDeclaredField c (str n))]
          (.setAccessible f true)
          (swap! fcache assoc k f)
          f))))

(defn fget [obj n] (.get (fld obj n) obj))
(defn cname ^String [x] (.getName (class x)))

;; ------------------------------------------------------------------- blocks
(declare dag-value! coll-ref! map-node!)

(defn put-block!
  ([ctx payload] (put-block! ctx payload []))
  ([ctx ^bytes payload children]
   (let [h (sha256 payload) k (hex-str h) sz (alength payload)]
     (swap! (:blocks ctx) assoc k sz)
     (swap! (:payloads ctx) assoc k payload)
     (swap! (:edges ctx) assoc k (mapv hex-str children))
     [h sz])))

(defn ref-bytes ^bytes [^bytes h sz]
  (let [b (baos) o (dos b)]
    (.writeByte o 14) (.write o h) (.writeInt o (int sz))
    (to-bytes b)))

(defn map-node! [ctx node]
  (let [cn (cname node)]
    (cond
      (= cn "clojure.lang.PersistentHashMap$BitmapIndexedNode")
      (let [bitmap (int (fget node "bitmap"))
            arr ^objects (fget node "array")
            b (baos) o (dos b)]
        (.writeByte o 16) (.writeInt o bitmap) (.writeInt o (Integer/bitCount bitmap))
        (let [cs (loop [bit 0 idx 0 cs []]
                   (if (< bit 32)
                     (if (zero? (bit-and bitmap (bit-shift-left 1 bit)))
                       (recur (inc bit) idx cs)
                       (let [k (aget arr (* 2 idx)) v (aget arr (inc (* 2 idx)))]
                         (if (nil? k)
                           (let [[h _] (map-node! ctx v)]
                             (.writeByte o 0) (.write o ^bytes h)
                             (recur (inc bit) (inc idx) (conj cs h)))
                           (let [kb (dag-value! ctx k)
                                 vb (dag-value! ctx v)]
                             (.writeByte o 1)
                             (.write o kb)
                             (.write o vb)
                             (recur (inc bit) (inc idx)
                                    (if (= 14 (bit-and (aget vb 0) 0xff))
                                      (conj cs (java.util.Arrays/copyOfRange vb 1 33))
                                      cs))))))
                     cs))]
          (put-block! ctx (to-bytes b) cs)))

      (= cn "clojure.lang.PersistentHashMap$ArrayNode")
      (let [arr ^objects (fget node "array")
            b (baos) o (dos b)]
        (.writeByte o 17) (.writeByte o (int (fget node "count")))
        (let [cs (loop [i 0 cs []]
                   (if (< i 32)
                     (let [v (aget arr i)]
                       (if (nil? v)
                         (do (.writeByte o 0) (recur (inc i) cs))
                         (let [[h _] (map-node! ctx v)]
                           (.writeByte o 1) (.write o ^bytes h)
                           (recur (inc i) (conj cs h)))))
                     cs))]
          (put-block! ctx (to-bytes b) cs)))

      (= cn "clojure.lang.PersistentHashMap$HashCollisionNode")
      (let [arr ^objects (fget node "array")
            n (quot (alength arr) 2)
            es (sort-by (fn [[k _]] (bk k))
                        (map (fn [i] [(aget arr (* 2 i)) (aget arr (inc (* 2 i)))]) (range n)))
            b (baos) o (dos b)]
        (.writeByte o 18) (.writeInt o (int (fget node "hash"))) (.writeInt o n)
        (let [cs (reduce (fn [cs [k v]]
                           (.write o (dag-value! ctx k))
                           (let [vb (dag-value! ctx v)]
                             (.write o vb)
                             (if (= 14 (bit-and (aget vb 0) 0xff))
                               (conj cs (java.util.Arrays/copyOfRange vb 1 33))
                               cs)))
                         [] es)]
          (put-block! ctx (to-bytes b) cs)))

      :else (throw (ex-info "unknown map node" {:class cn})))))

(defn hash-map-root! [ctx m]
  (let [cnt (int (fget m "count"))
        has-null (boolean (fget m "hasNull"))
        nv (fget m "nullValue")
        root (fget m "root")
        [rh _] (when (and root (pos? cnt)) (map-node! ctx root))
        b (baos) o (dos b)]
    (.writeByte o 19) (.writeInt o cnt)
    (if has-null (do (.writeByte o 1) (.write o (dag-value! ctx nv))) (.writeByte o 0))
    (if rh (do (.writeByte o 1) (.write o ^bytes rh)) (.writeByte o 0))
    (put-block! ctx (to-bytes b) (if rh [rh] []))))

(defn vec-node! [ctx node level]
  (let [arr ^objects (fget node "array")
        b (baos) o (dos b)]
    (.writeByte o 21) (.writeByte o (int level))
    (let [cs (loop [i 0 cs []]
               (if (< i 32)
                 (let [v (aget arr i)]
                   (cond
                     (nil? v) (do (.writeByte o 0) (recur (inc i) cs))
                     (zero? level) (do (.writeByte o 2)
                                       (.write o (dag-value! ctx v))
                                       (recur (inc i) cs))
                     :else (let [[h _] (vec-node! ctx v (- level 5))]
                             (.writeByte o 1) (.write o ^bytes h)
                             (recur (inc i) (conj cs h)))))
                 cs))]
      (put-block! ctx (to-bytes b) cs))))

(defn vec-tail! [ctx ^objects arr len]
  (let [b (baos) o (dos b)]
    (.writeByte o 22) (.writeInt o (int len))
    (dotimes [i len] (.write o (dag-value! ctx (aget arr i))))
    (put-block! ctx (to-bytes b))))

(defn vector-root! [ctx v]
  (let [cnt (long (fget v "cnt"))
        shift (int (fget v "shift"))
        root (fget v "root")
        tail ^objects (fget v "tail")
        [rh _] (when (and root (pos? cnt)) (vec-node! ctx root shift))
        [th _] (vec-tail! ctx tail (alength tail))
        b (baos) o (dos b)]
    (.writeByte o 23) (.writeLong o cnt) (.writeInt o shift)
    (if rh (do (.writeByte o 1) (.write o ^bytes rh)) (.writeByte o 0))
    (.writeByte o 1) (.write o ^bytes th)
    (put-block! ctx (to-bytes b) (cond-> [] rh (conj rh) th (conj th)))))

(defn hash-set-root! [ctx s]
  (let [impl (fget s "impl")
        [rh _] (hash-map-root! ctx impl)
        b (baos) o (dos b)]
    (.writeByte o 24) (.write o ^bytes rh)
    (put-block! ctx (to-bytes b) [rh])))

(defn flat-root! [ctx x kind]
  (let [b (baos) o (dos b)
        es (fn [] (sort-by (fn [[k _]] (bk k)) (pairs x)))]
    (case kind
      :map (do (.writeByte o 32) (.writeInt o (count x))
               (doseq [[k v] (es)] (.write o (dag-value! ctx k)) (.write o (dag-value! ctx v))))
      :record (do (.writeByte o 33) (w-str o (.getName (class x)))
                  (doseq [[k v] (es)] (.write o (dag-value! ctx k)) (.write o (dag-value! ctx v))))
      :vector (do (.writeByte o 34) (.writeInt o (count x))
                  (doseq [e x] (.write o (dag-value! ctx e))))
      :set (do (.writeByte o 35) (.writeInt o (count x))
               (doseq [e (sort-by bk x)] (.write o (dag-value! ctx e))))
      :list (do (.writeByte o 36) (.writeInt o (count x))
                (doseq [e x] (.write o (dag-value! ctx e)))))
    (put-block! ctx (to-bytes b))))

(def inline-coll-max 16)

(defn coll-root!
  "Returns [hash size] for a collection that becomes its own DAG, else nil
   (small collections are inlined into the parent block, like a real serializer)."
  [ctx x]
  (cond
    (instance? clojure.lang.IRecord x) (flat-root! ctx x :record)
    (instance? clojure.lang.PersistentHashMap x) (hash-map-root! ctx x)
    (instance? clojure.lang.IPersistentMap x)
    (if (<= (count x) inline-coll-max) nil (flat-root! ctx x :map))
    (instance? clojure.lang.PersistentVector x)
    (if (<= (count x) inline-coll-max) nil (vector-root! ctx x))
    (instance? clojure.lang.IPersistentVector x)
    (if (<= (count x) inline-coll-max) nil (flat-root! ctx x :vector))
    (instance? clojure.lang.PersistentHashSet x)
    (if (<= (count x) inline-coll-max) nil (hash-set-root! ctx x))
    (instance? clojure.lang.IPersistentSet x)
    (if (<= (count x) inline-coll-max) nil (flat-root! ctx x :set))
    (or (seq? x) (instance? clojure.lang.ISeq x))
    (if (<= (count x) inline-coll-max) nil (flat-root! ctx x :list))
    :else nil))

(defn coll-ref! [ctx x]
  (let [^IdentityHashMap memo (:memo ctx)]
    (if (.containsKey memo x)
      (.get memo x)
      (when-let [r (coll-root! ctx x)]
        (.put memo x r)
        r))))

(defn dag-value! ^bytes [ctx x]
  (if-let [[h sz] (coll-ref! ctx x)]
    (ref-bytes h sz)
    (inline-bytes x)))

;; --------------------------------------------------------------------- build
(defn build [x]
  (let [ctx {:blocks (atom {}) :payloads (atom {}) :edges (atom {}) :memo (IdentityHashMap.)}
        t0 (System/nanoTime)
        r (or (coll-ref! ctx x) (put-block! ctx (inline-bytes x)))
        blocks @(:blocks ctx)
        total (long (reduce + 0 (vals blocks)))]
    {:total total
     :n (count blocks)
     :blocks blocks
     :payloads @(:payloads ctx)
     :children @(:edges ctx)
     :root (hex-str (first r))
     :ms (/ (- (System/nanoTime) t0) 1.0e6)}))

(defn map-depth [node]
  (let [cn (cname node)]
    (cond
      (= cn "clojure.lang.PersistentHashMap$ArrayNode")
      (inc (long (reduce max 0 (for [v (fget node "array")] (if v (map-depth v) 0)))))

      (= cn "clojure.lang.PersistentHashMap$BitmapIndexedNode")
      (let [bitmap (int (fget node "bitmap"))
            arr ^objects (fget node "array")]
        (loop [bit 0 idx 0 d 1]
          (if (< bit 32)
            (if (zero? (bit-and bitmap (bit-shift-left 1 bit)))
              (recur (inc bit) idx d)
              (recur (inc bit) (inc idx)
                     (if (nil? (aget arr (* 2 idx)))
                       (max d (inc (long (map-depth (aget arr (inc (* 2 idx)))))))
                       d)))
            d)))

      :else 1)))

(defn depth-of [x]
  (cond
    (instance? clojure.lang.PersistentHashMap x)
    (inc (map-depth (fget x "root")))
    (instance? clojure.lang.PersistentVector x)
    (inc (quot (long (fget x "shift")) 5))
    :else 0))

(defn measure [workload n op v1 v2]
  (.println System/err (str "measuring " workload " " op " n=" n))
  (let [b1 (build v1)
        b2 (build v2)
        old (set (keys (:blocks b1)))
        new-keys (remove old (keys (:blocks b2)))
        cbytes (long (reduce + 0 (map #(get (:blocks b2) %) new-keys)))
        flat (count (inline-bytes v2))]
    {:workload workload :n n :op op :depth (depth-of v2)
     :blocks (:n b2) :total (:total b2) :flat flat
     :changed_blocks (count new-keys) :changed_bytes cbytes
     :sharing_ratio (double (/ (max 1 (:total b2)) (max 1 cbytes)))
     :flat_ratio (double (/ (max 1 flat) (max 1 cbytes)))
     :overhead (double (/ (:total b2) (max 1 flat)))}))

(defn hmap
  "Force a PersistentHashMap (trie) even for small maps."
  [m]
  (persistent! (reduce (fn [t [k v]] (assoc! t k v))
                       (transient clojure.lang.PersistentHashMap/EMPTY) m)))

(defn flat-map [n]
  (into {} (map (fn [i] [(keyword (str "k" i)) (long i)]) (range n))))

(defn rec [i]
  (hmap {:id (long i)
         :name (str "user-" i)
         :email (str "u" i "@example.com")
         :score (double (mod (* 7919 i) 1000))
         :tags (mapv #(nth [:alpha :beta :gamma] (mod (+ i %) 3)) (range 3))
         :meta {:created (+ 1600000000 i) :active (even? i)}}))

(defn record-store [n]
  (hmap (map (fn [i] [(long i) (rec i)]) (range n))))

(defn nested-tree [branch depth id]
  (if (zero? depth)
    {:value 0 :payload (str "payload-" id "-" (apply str (repeat 30 "x")))}
    (into {} (map (fn [i] [(keyword (str "n" i))
                           (nested-tree branch (dec depth) (+ (* id branch) i))])
                  (range branch)))))

;; ---------------------------------------------------------------------- main
(def cols
  [:workload :n :op :depth :blocks :total :flat :changed_blocks :changed_bytes
   :sharing_ratio :flat_ratio :overhead])

(defn row->str [r]
  (str/join "," (map (fn [k]
                       (let [v (get r k)]
                         (cond
                           (nil? v) ""
                           (double? v) (format "%.2f" v)
                           :else (str v))))
                     cols)))

(defn -main [& _]
  (.mkdirs (java.io.File. "out"))
  (let [rows (atom [])]

    ;; 1. scale sweep: flat keyword->long map, assoc one existing key
    (doseq [n [4 8 16 32 64 256 1024 4096 16384 65536 262144]]
      (let [m (flat-map n)
            k (keyword (str "k" (quot n 2)))
            m2 (assoc m k -1)]
        (swap! rows conj (assoc (measure "flat-map" n "assoc" m m2)
                                :workload (str "flat-map-" n)))))

    ;; 2. insert a new key at 100k (may split a node)
    (let [m (flat-map 100000)]
      (swap! rows conj (measure "flat-map-100k" 100000 "insert-new"
                                m (assoc m :brand-new 42))))

    ;; 3. dissoc one key at 100k
    (let [m (flat-map 100000)]
      (swap! rows conj (measure "flat-map-100k" 100000 "dissoc"
                                m (dissoc m :k50000))))

    ;; 4. realistic document store: 50k records, update one deeply nested field
    (let [m (record-store 50000)]
      (swap! rows conj (measure "records-50k" 50000 "assoc-in-one-field"
                                m (assoc-in m [12345 :score] -1.0))))

    ;; 5. same store, 200 single-field updates in sequence (cumulative transfer)
    (let [m (record-store 50000)
          base (build m)
          base-keys (set (keys (:blocks base)))
          sizes (volatile! (:blocks base))
          total-new (volatile! {})]
      (loop [i 0 v m]
        (when (< i 200)
          (let [v2 (assoc-in v [i :score] -1.0)
                b (build v2)]
            (vswap! sizes into (:blocks b))
            (doseq [k (keys (:blocks b)) :when (not (base-keys k))]
              (vswap! total-new assoc k true))
            (when (zero? (mod (inc i) 50)) (.println System/err (str "  batch " (inc i) "/200")))
            (recur (inc i) v2))))
      (let [cbytes (long (reduce + 0 (map #(get @sizes %) (keys @total-new))))
            flat (count (inline-bytes m))]
        (swap! rows conj {:workload "records-50k-batch200" :n 50000 :op "200-updates"
                          :depth 2 :blocks (count @sizes) :total (long (reduce + 0 (vals @sizes)))
                          :flat (* 200 flat)
                          :changed_blocks (count @total-new) :changed_bytes cbytes
                          :sharing_ratio (double (/ (* 200.0 flat) (max 1 cbytes)))
                          :flat_ratio (double (/ (* 200.0 flat) (max 1 cbytes)))
                          :overhead (double (/ (double (reduce + 0 (vals @sizes))) flat))})))

    ;; 6. vector of 1M longs, assoc at the end and in the middle
    (let [v (vec (range 1000000))]
      (swap! rows conj (measure "vector-1M" 1000000 "assoc-tail"
                                v (assoc v 999999 -1)))
      (swap! rows conj (measure "vector-1M" 1000000 "assoc-middle"
                                v (assoc v 500000 -1))))

    ;; 7. deep nested tree, update one leaf
    (let [t (nested-tree 12 3 0)]
      (swap! rows conj (measure "nested-tree" 1728 "assoc-in-leaf"
                                t (assoc-in t [:n3 :n4 :n5 :value] 99))))

    (let [txt (str (str/join "," (map name cols)) "\n"
                   (str/join "\n" (map row->str @rows)) "\n")]
      (spit "out/results.csv" txt)
      (print txt)
      (println "\nwrote out/results.csv"))
    (shutdown-agents)))
