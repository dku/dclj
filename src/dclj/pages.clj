(ns dclj.pages
  "Page-size analysis on the block DAG: what if a block were a subtree cut at
   depth d below the root instead of a single trie node?
   d=0 is the fine DAG, d=1 is one giant page, d=max is the leaf level."
  (:require [clojure.string :as str]
            [dclj.exp]))

(def ^:private build #'dclj.exp/build)
(def ^:private flat-map #'dclj.exp/flat-map)
(def ^:private record-store #'dclj.exp/record-store)
(def ^:private inline-bytes #'dclj.exp/inline-bytes)

;; --------------------------------------------------------------- graph helpers
(defn- depths [root children]
  (let [acc (atom {})]
    (letfn [(go [h d]
              (swap! acc assoc h d)
              (doseq [c (get children h [])]
                (go c (inc d))))]
      (go root 0))
    @acc))

(defn- parent-map [children]
  (reduce-kv (fn [m h cs] (reduce (fn [m c] (assoc m c h)) m cs)) {} children))

(defn- page-root [depth parent d h]
  (loop [x h]
    (cond
      (nil? x) (throw (ex-info "no page root" {:d d :h h}))
      (= (get depth x) d) x
      :else (recur (get parent x)))))

;; ------------------------------------------------------------------- per depth
(defn- at-depth [sizes children depth parent d]
  (if (zero? d)
    {:d 0
     :pages 0
     :loose (count sizes)
     :cold-req (count sizes)
     :cold-bytes (reduce + 0 (vals sizes))
     :page-size {}}
    (let [acc (volatile! {})]
      (doseq [h (keys sizes) :when (>= (get depth h) d)]
        (let [pr (page-root depth parent d h)
              e (count (get children h []))
              [sz ne] (get @acc pr [0 0])]
          (vswap! acc assoc pr [(+ sz (get sizes h)) (+ ne e)])))
      (let [ps (into {} (map (fn [[r [sz ne]]] [r (- sz (* 28 ne))])) @acc)
            loose (filter #(< (get depth %) d) (keys sizes))
            loose-bytes (reduce + 0 (map #(get sizes %) loose))]
        {:d d
         :pages (count ps)
         :loose (count loose)
         :cold-req (+ (count ps) (count loose))
         :cold-bytes (+ (reduce + 0 (vals ps)) loose-bytes)
         :storage (+ (reduce + 0 (vals ps)) loose-bytes)
         :page-size ps}))))

(defn- update-cost [depth parent d page-size sizes changed]
  (let [containers (set (map (fn [h]
                               (if (or (zero? d) (< (get depth h) d))
                                 h
                                 (page-root depth parent d h)))
                             changed))
        bytes (reduce + 0 (map (fn [c] (if (contains? page-size c) (get page-size c) (get sizes c)))
                               containers))]
    {:upd-req (count containers) :upd-bytes bytes}))

;; ------------------------------------------------------------------- workloads
(defn- workloads []
  (let [m (flat-map 262144)]
    [{:name "map-262k" :v1 m :v2 (assoc m :k131072 -1)}
     (let [r (record-store 50000)]
       {:name "records-50k" :v1 r :v2 (assoc-in r [12345 :score] -1.0)})
     (let [v (vec (range 1000000))]
       {:name "vector-1M" :v1 v :v2 (assoc v 500000 -1)})]))

(def ^:private cols
  [:workload :d :maxdepth :pages :loose :cold-req :cold-bytes :upd-req :upd-bytes :storage :flat :changed-blocks])

(defn -main [& _]
  (.mkdirs (java.io.File. "out"))
  (let [rows (atom [])]
    (doseq [{:keys [name v1 v2]} (workloads)]
      (let [b1 (build v1)
            b2 (build v2)
            sizes (:blocks b2)
            children (:children b2)
            depth (depths (:root b2) children)
            parent (parent-map children)
            maxd (long (reduce max 0 (vals depth)))
            changed (vec (remove (set (keys (:blocks b1))) (keys sizes)))
            flat (count (inline-bytes v2))]
        (println (format "%-12s blocks=%6d reachable=%6d maxdepth=%d changed=%2d flat=%d"
                         name (count sizes) (count depth) maxd (count changed) flat))
        (when (< (count depth) (count sizes))
          (println "  WARNING:" (- (count sizes) (count depth)) "blocks not reachable from root"))
        (doseq [d (range 0 (inc maxd))]
          (let [a (at-depth sizes children depth parent d)
                u (update-cost depth parent d (:page-size a) sizes changed)]
            (swap! rows conj (merge {:workload name :maxdepth maxd :flat flat
                                     :changed-blocks (count changed)} a u))))))
    (let [txt (str (str/join "," (map name cols)) "\n"
                   (str/join "\n" (map (fn [r] (str/join "," (map #(get r %) cols))) @rows)) "\n")]
      (spit "out/pages.csv" txt)
      (print txt)))
  (shutdown-agents))
