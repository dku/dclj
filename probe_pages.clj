(require 'dclj.pages)
(in-ns 'dclj.pages)

(def m (#'dclj.exp/flat-map 4096))
(def t0 (System/nanoTime))
(def b (build m))
(println "build" (count (:blocks b)) "blocks" (count (:children b)) "children"
         (format "%.0f ms" (/ (- (System/nanoTime) t0) 1.0e6)))

(def t1 (System/nanoTime))
(def lv (levels (:children b)))
(println "levels" (count lv) "max" (reduce max 0 (vals lv))
         (format "%.0f ms" (/ (- (System/nanoTime) t1) 1.0e6)))

(def t2 (System/nanoTime))
(def pr (parents (:children b)))
(println "parents" (count pr) (format "%.0f ms" (/ (- (System/nanoTime) t2) 1.0e6)))

(println "page-root example" (page-root lv pr 1 (first (keys (:blocks b)))))

(def t3 (System/nanoTime))
(def a (at-depth (:blocks b) (:children b) lv pr 1))
(println "at-depth d=1" (select-keys a [:pages :loose :cold-req :cold-bytes])
         (format "%.0f ms" (/ (- (System/nanoTime) t3) 1.0e6)))
