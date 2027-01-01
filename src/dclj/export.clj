(ns dclj.export
  "Write the block graph of each workload as TSV for offline page packing:
   first line '# name flat root changed1,changed2,...', then 'hash<TAB>size<TAB>children'."
  (:require [clojure.string :as str]
            [dclj.pages]
            [dclj.exp]))

(def ^:private build #'dclj.exp/build)
(def ^:private inline-bytes #'dclj.exp/inline-bytes)
(def ^:private workloads #'dclj.pages/workloads)

(defn -main [& _]
  (.mkdirs (java.io.File. "out"))
  (doseq [{:keys [name v1 v2]} (workloads)]
    (let [b1 (build v1)
          b2 (build v2)
          sizes (:blocks b2)
          children (:children b2)
          changed (vec (remove (set (keys (:blocks b1))) (keys sizes)))
          flat (count (inline-bytes v2))
          path (str "out/graph-" name ".tsv")]
      (with-open [w (clojure.java.io/writer path)]
        (.write w (str "# " name " " flat " " (:root b2) " " (str/join "," changed) "\n"))
        (doseq [[h sz] sizes]
          (.write w (str h "\t" sz "\t" (str/join "," (get children h [])) "\n"))))
      (println (format "%-12s blocks=%6d changed=%2d -> %s" name (count sizes) (count changed) path))))
  (shutdown-agents))
