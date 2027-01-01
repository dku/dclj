(require 'dclj.exp)
(in-ns 'dclj.exp)

(defn rev32 [x]
  (loop [i 0 acc 0]
    (if (< i 32)
      (recur (inc i) (bit-or (bit-shift-left acc 1) (bit-and 1 (bit-shift-right x i))))
      acc)))

;; Placement vectors for clojure-hasheq/1: canonical key bytes, 32-bit hasheq,
;; and SHA-256 of the canonical bytes. The canonical bytes use the same tag
;; table as the block format (section 3 of SPEC.md).

(println "== placement vectors (Clojure" (clojure-version) "==")
(println "key | type | hasheq | p (br) | canonical | sha256")

(def ks
  [[nil "nil"]
   [true "true"]
   [false "false"]
   [1 "1 (Long)"]
   [-1 "-1 (Long)"]
   [2147483648 "2^31 (Long)"]
   [3.14 "3.14 (Double)"]
   ["hello" "\"hello\""]
   ["example.org/users/42" "string w/ slashes"]
   [:k131072 ":k131072"]
   [:alice/email ":alice/email"]
   [(symbol "my-symbol") "my-symbol"]
   [(java.util.UUID/fromString "f81d4fae-7dec-11d0-a765-00a0c91e6bf6") "uuid"]
   [1N "1N (BigInt)"]
   [1M "1M (BigDecimal)"]
   [1/3 "1/3 (Ratio)"]])

(doseq [[k label] ks]
  (let [kb (inline-bytes k)]
    (println label "\t" (if (nil? k) "nil" (cname k)) "\t" (format "%08x" (hash k))
             "\t" (format "%08x" (rev32 (hash k))) "\t"
             (hex-str kb) "\t" (hex-str (sha256 kb)))))

(println)
(println "== cross-type equality vs hasheq ==")
(doseq [[a b] [[1 1N] [1 1M] [1 1.0] [1N 1.0] [:a (symbol "a")]]]
  (println (pr-str a) "=" (pr-str b) "->" (= a b)
           " hasheq" (format "%08x" (hash a)) (format "%08x" (hash b))))
(println)
(println "map built from [1 :a] then [1N :b] :" (assoc {1 :a} 1N :b))
(println "map built from [1 :a] then [1.0 :b] :" (assoc {1 :a} 1.0 :b))
