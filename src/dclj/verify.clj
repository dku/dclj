(ns dclj.verify
  "Decode the content-addressed block DAG back into a Clojure value and check it
   equals the original, and that every block's SHA-256 matches its key."
  (:require [clojure.edn :as edn]
            [clojure.string :as str]
            [dclj.exp])
  (:import [java.io ByteArrayInputStream DataInputStream]
           [java.security MessageDigest]
           [java.math BigInteger]))

(defn sha ^bytes [^bytes b] (.digest (MessageDigest/getInstance "SHA-256") b))

(defn hex ^String [^bytes b]
  (let [sb (StringBuilder. (* 2 (alength b)))]
    (dotimes [i (alength b)]
      (.append sb (format "%02x" (bit-and (aget b i) 0xff))))
    (.toString sb)))

(defn read-str [^DataInputStream in]
  (let [n (.readInt in) b (byte-array n)]
    (.readFully in b)
    (String. b "UTF-8")))

(declare decode-block read-val read-inline-map read-inline-vec read-inline-set read-inline-list)

(defn read-pairs [ctx ^DataInputStream in]
  (let [n (.readInt in)]
    (loop [i 0 m (transient {})]
      (if (< i n)
        (let [k (read-val ctx in) v (read-val ctx in)]
          (recur (inc i) (assoc! m k v)))
        (persistent! m)))))

(defn read-inline-map [ctx in] (read-pairs ctx in))

(defn read-inline-vec [ctx ^DataInputStream in]
  (let [n (.readInt in)]
    (loop [i 0 out (transient [])]
      (if (< i n)
        (recur (inc i) (conj! out (read-val ctx in)))
        (persistent! out)))))

(defn read-inline-set [ctx ^DataInputStream in]
  (let [n (.readInt in)]
    (loop [i 0 s (transient #{})]
      (if (< i n)
        (recur (inc i) (conj! s (read-val ctx in)))
        (persistent! s)))))

(defn read-inline-list [ctx ^DataInputStream in]
  (let [n (.readInt in)]
    (loop [i 0 out (transient [])]
      (if (< i n)
        (recur (inc i) (conj! out (read-val ctx in)))
        (apply list (persistent! out))))))

(defn read-hash [^DataInputStream in]
  (let [h (byte-array 32)]
    (.readFully in h)
    (hex h)))

(def ^:dynamic *decode* decode-block)

(defn- read-ref [ctx ^DataInputStream in]
 (let [hx (read-hash in)]
   (.readInt in)
   ((or *decode* decode-block) ctx hx)))

(defn read-val [ctx ^DataInputStream in]
  (let [t (.readUnsignedByte in)]
    (case t
      0 nil
      1 true
      2 false
      3 (.readLong in)
      4 (.readDouble in)
      5 (read-str in)
      6 (let [ns (read-str in) nm (read-str in)]
          (if (str/blank? ns) (keyword nm) (keyword ns nm)))
      7 (let [ns (read-str in) nm (read-str in)]
          (if (str/blank? ns) (symbol nm) (symbol ns nm)))
      8 (char (.readChar in))
      9 (clojure.lang.BigInt/fromBigInteger (BigInteger. (read-str in)))
      10 (java.math.BigDecimal. (read-str in))
      11 (edn/read-string (read-str in))
      12 (java.util.UUID. (.readLong in) (.readLong in))
      13 (edn/read-string (read-str in))
      14 (read-ref ctx in)
      90 (read-inline-map ctx in)
      91 (read-inline-vec ctx in)
      92 (read-inline-set ctx in)
      93 (read-inline-list ctx in)
      (throw (ex-info (str "unexpected value tag " t) {})))))

(defn decode-map-root [ctx ^DataInputStream in]
  (let [_cnt (.readInt in)
        has-null (.readUnsignedByte in)
        nullv (when (= 1 has-null) (read-val ctx in))
        has-root (.readUnsignedByte in)
        child (when (= 1 has-root) ((or *decode* decode-block) ctx (read-hash in)))]
    (cond-> (or child {})
      (= 1 has-null) (assoc nil nullv))))

(defn merge-into [m child]
  (reduce (fn [mm [k v]] (assoc! mm k v)) m child))

(defn decode-bitmap [ctx ^DataInputStream in]
  (let [_bitmap (.readInt in)
        n (.readInt in)]
    (loop [i 0 m (transient {})]
      (if (< i n)
        (if (zero? (.readUnsignedByte in))
          (recur (inc i) (merge-into m ((or *decode* decode-block) ctx (read-hash in))))
          (let [k (read-val ctx in) v (read-val ctx in)]
            (recur (inc i) (assoc! m k v))))
        (persistent! m)))))

(defn decode-array-node [ctx ^DataInputStream in]
  (let [_c (.readUnsignedByte in)]
    (loop [i 0 m (transient {})]
      (if (< i 32)
        (if (= 1 (.readUnsignedByte in))
          (recur (inc i) (merge-into m ((or *decode* decode-block) ctx (read-hash in))))
          (recur (inc i) m))
        (persistent! m)))))

(defn decode-collision [ctx ^DataInputStream in]
  (let [_h (.readInt in)
        n (.readInt in)]
    (loop [i 0 m (transient {})]
      (if (< i n)
        (let [k (read-val ctx in) v (read-val ctx in)]
          (recur (inc i) (assoc! m k v)))
        (persistent! m)))))

(defn decode-vec-node [ctx ^DataInputStream in]
  (let [_lv (.readUnsignedByte in)]
    (loop [i 0 out (transient [])]
      (if (< i 32)
        (case (.readUnsignedByte in)
          0 (recur (inc i) out)
          1 (recur (inc i) (reduce conj! out ((or *decode* decode-block) ctx (read-hash in))))
          2 (recur (inc i) (conj! out (read-val ctx in))))
        (persistent! out)))))

(defn decode-tail [ctx ^DataInputStream in]
  (let [n (.readInt in)]
    (loop [i 0 out (transient [])]
      (if (< i n)
        (recur (inc i) (conj! out (read-val ctx in)))
        (persistent! out)))))

(defn decode-vec-root [ctx ^DataInputStream in]
  (let [_cnt (.readLong in)
        _shift (.readInt in)
        root (when (= 1 (.readUnsignedByte in)) ((or *decode* decode-block) ctx (read-hash in)))
        tail (when (= 1 (.readUnsignedByte in)) ((or *decode* decode-block) ctx (read-hash in)))]
    (vec (concat (or root []) (or tail [])))))

(defn decode-set-root [ctx ^DataInputStream in]
  (set (keys ((or *decode* decode-block) ctx (read-hash in)))))

(defn decode-block [ctx hx]
  (or (get @(:memo ctx) hx)
      (let [payload (get (:payloads ctx) hx)]
        (when-not payload (throw (ex-info "missing block" {:hex hx})))
        (when-not (= hx (hex (sha payload)))
          (throw (ex-info "block hash mismatch" {:hex hx})))
        (let [in (DataInputStream. (ByteArrayInputStream. payload))
              t (.readUnsignedByte in)
              v (case t
                  19 (decode-map-root ctx in)
                  16 (decode-bitmap ctx in)
                  17 (decode-array-node ctx in)
                  18 (decode-collision ctx in)
                  21 (decode-vec-node ctx in)
                  22 (decode-tail ctx in)
                  23 (decode-vec-root ctx in)
                  24 (decode-set-root ctx in)
                  32 (read-pairs ctx in)
                  34 (read-inline-vec ctx in)
                  35 (read-inline-set ctx in)
                  36 (read-inline-list ctx in)
                  90 (read-inline-map ctx in)
                  91 (read-inline-vec ctx in)
                  92 (read-inline-set ctx in)
                  93 (read-inline-list ctx in)
                  (throw (ex-info (str "bad block tag " t) {:hex hx})))]
          (swap! (:memo ctx) assoc hx v)
          v))))

(defn verify [label x]
  (let [b (#'dclj.exp/build x)
        ctx {:payloads (:payloads b) :memo (atom {})}
        y (decode-block ctx (:root b))]
    (doseq [[k payload] (:payloads b)]
      (when-not (= k (hex (sha payload)))
        (throw (ex-info "payload hash mismatch" {:block k}))))
    (println (format "%-12s blocks=%7d  total=%10d  payloads=%7d  roundtrip=%s"
                     label (:n b) (:total b) (count (:payloads b)) (= x y)))
    (when-not (= x y)
      (throw (ex-info "roundtrip mismatch" {:label label :orig (hash x) :decoded (hash y)})))))

(defn -main [& _]
  (verify "flat-10k" (into {} (map (fn [i] [(keyword (str "k" i)) (long i)]) (range 10000))))
  (verify "flat-300" (into {} (map (fn [i] [(keyword (str "k" i)) (long i)]) (range 300))))
  (verify "small-map" (into {} (map (fn [i] [(keyword (str "k" i)) i]) (range 5))))
  (verify "vec-100k" (vec (range 100000)))
  (verify "records-1k" (#'dclj.exp/record-store 1000))
  (verify "nested" (#'dclj.exp/nested-tree 12 3 0))
  (println "ALL VERIFIED")
  (shutdown-agents))
