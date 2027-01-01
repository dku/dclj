;; Trace one assoc through the encoder: which trie nodes are copied, what
;; blocks they become (hash, tag, size), and the path order root->leaf.
;; Usage: clojure -J-Xmx6g -M tools/trace_assoc.clj
(require '[dclj.exp :as e]
         '[dclj.verify :as v]
         '[dclj.wire :as w])
(import '[java.util Arrays])

(defn hex [^bytes b] (w/bytes->hex b))

(defn contains-bytes? [^bytes hay ^bytes needle]
  ;; linear search of needle in hay
  (let [hl (alength hay) nl (alength needle)]
    (loop [i 0]
      (if (> (+ i nl) hl)
        false
        (if (Arrays/equals (Arrays/copyOfRange hay i (+ i nl)) needle)
          true
          (recur (inc i)))))))

(defn tag-of [^bytes b] (bit-and (aget b 0) 0xff))
(defn tag-name [t]
  (case t
    19 "map root"
    16 "bitmap node"
    17 "array node"
    18 "collision node"
    (str "tag " t)))

(def seed (into {} (map (fn [i] [(keyword (str "k" i)) (long i)]) (range 10000))))
(def r0 (e/build seed))
(def m1 (assoc seed :k5000 424242))
(def r1 (e/build m1))

(def new-blocks (apply dissoc (:payloads r1) (keys (:payloads r0))))
(def old-blocks (apply dissoc (:payloads r0) (keys (:payloads r1))))

(println "seed map:" (count seed) "entries;" (:n r0) "blocks," (:total r0) "B")
(println "assoc :k5000 424242 ->")
(println "  new blocks:" (count new-blocks) "/" (reduce + 0 (map alength (vals new-blocks))) "B")
(println "  superseded (old path, now garbage):" (count old-blocks)
         "/" (reduce + 0 (map alength (vals old-blocks))) "B")
(println "  unchanged blocks:" (- (:n r1) (count new-blocks)) "(shared with v0)")

;; order the new blocks into the path root->leaf: each path node's payload
;; contains its child's 32-byte hash verbatim
(let [nbs (vec new-blocks)
      hx->b (into {} (map (fn [[hx b]] [hx (w/hex->bytes hx)]) new-blocks))
      edges (for [[hx b] nbs
                  [hx2 b2] nbs
                  :when (not= hx hx2)
                  :when (contains-bytes? b (hx->b hx2))]
              [hx hx2])
      children (into {} (map (fn [[p c]] [p c]) edges))
      parents (into {} (map (fn [[p c]] [c p]) edges))
      root (first (remove parents (keys new-blocks)))]
  (println "  path (root -> leaf):")
  (loop [hx root]
    (let [b (get new-blocks hx)]
      (println (format "    %s  %s  %d B" (subs hx 0 16)
                       (tag-name (tag-of b)) (alength b)))
      (when-let [c (get children hx)]
        (recur c)))))

;; verify each new block decodes to a value containing :k5000
(binding [v/*decode* v/decode-block]
  (doseq [[hx b] new-blocks]
    (let [payloads (assoc (:payloads r1) hx b)
          v (v/decode-block {:payloads payloads :memo (atom {})} hx)]
      (println (format "  decode %s -> %s (has :k5000: %s)"
                       (subs hx 0 16) (type v) (contains? v :k5000))))))

;; signed head size as actually built by the writer (same fields as dclj.sync)
(let [pub (first (for [i (range 10000)] [(keyword (str "k" i)) i]))
      ;; replicate dclj.sync head-content for v1
      content (w/cat-bytes
               (w/tlv 0xA0 (w/nni 1))
               (w/tlv 0xA1 (w/hex->bytes (:root r1)))
               (w/tlv 0xA2 (w/nni (count m1)))
               (w/tlv 0xA4 (e/inline-bytes :k5000))
               (w/tlv 0xA5 (e/inline-bytes 424242))
               (w/tlv 0xA6 (w/nni 0)))]
  (println "  head content:" (alength content) "B (+ Ed25519 sig 64 B + name/TLV envelope)"))
