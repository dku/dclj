(ns dclj.sync
  "Distributed instances demo over NDN.

  Writer mode: one writer manipulates a seed map (assoc/dissoc/inc) on a
  schedule and publishes only the changed trie path plus a signed version
  head at /dclj-sync/<name>/latest; blocks are served at
  /dclj-sync/<name>/b/<hash>.

  Reader mode (two-writer merger): polls the heads of w1 and w2, verifies
  signatures and block hashes, decodes both maps through a shared local
  block cache (so each writer's update moves only its own path), merges the
  two maps deterministically (on conflict the value of w2 wins; a key
  deleted in either map is dropped), verifies both writers' probes against
  the merged map, and re-encodes the merged map to measure how many new
  blocks the merge itself produced. Run:
    clojure -J-Xmx6g -M -m dclj.sync writer <name> [port]
    clojure -J-Xmx4g -M -m dclj.sync reader [fw-port]"
  (:require [clojure.set :as set]
            [clojure.string :as str]
            [dclj.exp :as e]
            [dclj.verify :as v]
            [dclj.wire :as w])
  (:import [java.io File]
           [java.net DatagramPacket DatagramSocket InetAddress SocketTimeoutException]
           [java.nio.charset StandardCharsets]
           [java.security KeyFactory KeyPairGenerator]
           [java.security.spec PKCS8EncodedKeySpec]
           [java.util Arrays]))

(def PUB "dku")
(def APP "dclj-sync")
(def SEED-N 10000)

;; destination forwarder port for reader Interests
(def ^:dynamic *fw-port* 16364)

;; per-writer update schedules: [label f probe-key]. Both writers' first op
;; touches the SAME key at the same instant, so the reader sees a true
;; concurrent conflict; the second ops are disjoint.
(def writer-ops
  {"w1" [["assoc :k5000 424242 (conflict)" #(assoc % :k5000 424242) :k5000]
         ["assoc :k3000 777" #(assoc % :k3000 777) :k3000]]
   "w2" [["assoc :k5000 888 (conflict)" #(assoc % :k5000 888) :k5000]
         ["assoc :k7000 999" #(assoc % :k7000 999) :k7000]]})

;; GC demo schedule: 8 consecutive assocs to the SAME key; each update
;; supersedes the previous path, so every update makes ~4 blocks garbage.
(def gc-writer-ops
  (vec (for [i (range 1 9)]
         [(str "assoc :k5000 " i) #(assoc % :k5000 i) :k5000])))

;; ---------------------------------------------------------------------------
;; shared: fetch over the forwarder (UDP face, NDNLPv2 reassembly)
;; ---------------------------------------------------------------------------

(defn fetch ^bytes [^DatagramSocket sock components {:keys [can-be-prefix? must-be-fresh?] :as opts}]
  (let [interest (w/interest-bytes components (assoc opts :lifetime 2000))]
    (loop [attempt 0]
      (let [outcome
            (try
              (.send sock (DatagramPacket. interest (alength interest)
                                          (InetAddress/getByName "127.0.0.1")
                                          *fw-port*))
              (let [buf (byte-array 65536)
                    pkt (DatagramPacket. buf (alength buf))]
                (.setSoTimeout sock 2500)
                (loop [parts (sorted-map) t0 (System/currentTimeMillis)]
                  (.receive sock pkt)
                  (let [payload (Arrays/copyOfRange buf 0 (.getLength pkt))]
                    (if-let [f (w/lp-fields payload)]
                      (let [parts (assoc parts (:frag-index f) (:fragment f))]
                        (if (>= (count parts) (:frag-count f))
                          (w/parse-data (reduce (fn [acc i] (w/cat-bytes acc (get parts i)))
                                                (byte-array 0) (range (:frag-count f))))
                          (if (< (- (System/currentTimeMillis) t0) 2500)
                            (recur parts t0)
                            :timeout)))
                      (w/parse-data payload)))))
              (catch SocketTimeoutException _ :timeout)
              (catch Exception _ nil))]
        (if (= :timeout outcome)
          (if (< attempt 3) (recur (inc attempt)) nil)
          outcome)))))

;; ---------------------------------------------------------------------------
;; writer
;; ---------------------------------------------------------------------------

(defn- raw-public ^bytes [^java.security.PublicKey pk]
  (let [spki (.getEncoded pk)]
    (Arrays/copyOfRange spki (- (alength spki) 32) (alength spki))))

(defn- load-or-create-key [path]
  (let [f (File. path)]
    (if (.exists f)
      (let [{:keys [pub priv]} (read-string (slurp f))
            priv-key (.generatePrivate (KeyFactory/getInstance "Ed25519")
                                       (PKCS8EncodedKeySpec. (w/hex->bytes priv)))
            pub-bytes (w/hex->bytes pub)]
        {:priv priv-key :pub-bytes pub-bytes
         :spki (w/cat-bytes (w/hex->bytes "302a300506032b6570032100") pub-bytes)})
      (let [kp (.generateKeyPair (KeyPairGenerator/getInstance "Ed25519"))
            priv-key (.getPrivate kp)
            pk8 (.getEncoded priv-key)
            pub-bytes (raw-public (.getPublic kp))]
        (spit f (pr-str {:pub (w/bytes->hex pub-bytes) :priv (w/bytes->hex pk8)}))
        {:priv priv-key :pub-bytes pub-bytes
         :spki (w/cat-bytes (w/hex->bytes "302a300506032b6570032100") pub-bytes)}))))

(defn- key-name [wname pub-bytes]
  (let [kid (subs (w/bytes->hex (w/sha256 pub-bytes)) 0 8)]
    [APP wname "n" PUB "KEY" kid]))

(defn- head-content [version root count probe-key probe-val min-ret]
  (w/cat-bytes
   (w/tlv 0xA0 (w/nni version))
   (w/tlv 0xA1 (w/hex->bytes root))
   (w/tlv 0xA2 (w/nni count))
   (w/tlv 0xA4 (e/inline-bytes probe-key))
   (w/tlv 0xA5 (e/inline-bytes probe-val))
   (w/tlv 0xA6 (w/nni min-ret))))

(defn- prefix-matches? [name prefix]
  (and (>= (count name) (count prefix))
       (= prefix (subvec (vec name) 0 (count prefix)))))

;; mark-and-sweep over a block store: the live set is everything reachable
;; from a root hash through the block graph (child hashes in node blocks).
(defn- live-set [store root-hx]
  (let [seen (atom #{root-hx})]
    (binding [v/*decode* (fn [ctx hx]
                           (swap! seen conj hx)
                           (when-let [b (get store hx)]
                             (v/decode-block (update ctx :payloads assoc hx b) hx)))]
      (v/decode-block {:payloads {root-hx (get store root-hx)} :memo (atom {})}
                      root-hx))
    @seen))

(defn- sweep! [state]
  (let [retained @(:roots state)
        store @(:serving state)
        live (apply set/union (map #(live-set store (second %)) retained))
        garbage (set/difference (set (keys store)) live)]
    (when (seq garbage)
      (let [freed (reduce + 0 (map #(alength (get store %)) garbage))]
        (swap! (:serving state) #(apply dissoc % (vec garbage)))
        (println (format "[%s] GC sweep: freed %d blocks / %d B; serving now %d blocks / %d B; roots retained v%d..v%d"
                         (:wname state) (count garbage) freed
                         (count @(:serving state))
                         (reduce + 0 (map #(alength %) (vals @(:serving state))))
                         (ffirst retained) (first (last retained))))
        (flush)))))

(defn- apply-op! [state [label f probe-key]]
  (let [t0 (System/currentTimeMillis)
        new-m (f @(:m state))
        new-res (e/build new-m)
        old-keys (set (keys (:payloads @(:res state))))
        new-payloads (:payloads new-res)
        new-hashes (vec (remove old-keys (keys new-payloads)))
        changed-bytes (reduce + 0 (map #(alength (get new-payloads %)) new-hashes))]
    (swap! (:serving state) into (select-keys new-payloads new-hashes))
    (reset! (:m state) new-m)
    (reset! (:res state) new-res)
    (swap! (:version state) inc)
    (reset! (:probe state) [probe-key (get new-m probe-key)])
    (println (format "[%s] %-26s v%d: +%d blocks / %d B (of %d blocks, %d B total); built in %d ms"
                     (:wname state) label @(:version state) (count new-hashes) changed-bytes
                     (:n new-res) (:total new-res) (- (System/currentTimeMillis) t0)))
    (when (:retention state)
      (swap! (:roots state) conj [@(:version state) (:root new-res)])
      (when (> (count @(:roots state)) (:retention state))
        (swap! (:roots state) #(subvec % 1))
        (reset! (:min-ret state) (ffirst @(:roots state)))
        (sweep! state)))
    (flush)))

(defn- writer-run [^DatagramSocket socket state]
  (loop []
    (let [buf (byte-array 9000)
          pkt (DatagramPacket. buf (alength buf))]
      (.receive socket pkt)
      (try
        (let [payload (Arrays/copyOfRange buf 0 (.getLength pkt))
              lp (w/lp-fields payload)
              pit (:pit-token lp)
              packet (w/unwrap-lp payload)
              {:keys [type value]} (w/read-tlv packet 0)]
          (when (= type 5)
            (let [name (w/parse-name (some #(when (= 7 (:type %)) (:value %))
                                           (w/parse-tlvs value)))
                  n (vec name)
                  {:keys [key-state kn cert-data wname]} state
                  respond (fn [^bytes data]
                            (let [out (w/lp-wrap data pit)]
                              (.send socket (DatagramPacket. out (alength out)
                                                             (.getAddress pkt) (.getPort pkt)))))]
              (println (str ">I " (w/name->str name)))
              (flush)
              (cond
                ;; certificate under the KEY name
                (prefix-matches? n kn)
                (respond cert-data)

                ;; version head: /dclj-sync/<wname>/latest
                (and (= 3 (count n)) (= APP (nth n 0)) (= wname (nth n 1)) (= "latest" (nth n 2)))
                (let [content (head-content @(:version state) (:root @(:res state))
                                            (count @(:m state))
                                            (first @(:probe state)) (second @(:probe state))
                                            @(:min-ret state))
                      data (w/data-packet key-state kn {:content-type 1026 :freshness 0}
                                          n content)]
                  (respond data))

                ;; block: /dclj-sync/<wname>/b/<hash>
                (and (= 4 (count n)) (= APP (nth n 0)) (= wname (nth n 1)) (= "b" (nth n 2)))
                (when-let [b (get @(:serving state) (nth n 3))]
                  (respond (w/data-packet-digest n b)))))))
        (catch Exception ex
          (println (str "error: " (.getMessage ex)))
          (flush)))
      (recur))))

(defn- writer-main [& args]
  (let [wname (or (first args) "w1")
        port (if (second args) (Integer/parseInt (second args)) 17375)
        retention (when-let [r (nth args 2 nil)] (Integer/parseInt r))
        ops (if retention gc-writer-ops (get writer-ops wname))
        key-state (load-or-create-key (str "dclj-sync-key-" wname ".edn"))
        kn (key-name wname (:pub-bytes key-state))
        cn (conj (vec kn) "self" "v1")
        cert-data (w/data-packet key-state kn {:content-type 2 :freshness 3600000}
                                 cn (:spki key-state))
        seed (into {} (map (fn [i] [(keyword (str "k" i)) (long i)]) (range SEED-N)))
        res0 (e/build seed)
        state {:wname wname
               :m (atom seed)
               :res (atom res0)
               :version (atom 0)
               :probe (atom [:k0 (get seed :k0)])
               :serving (atom (:payloads res0))
               :retention retention
               :roots (atom [])
               :min-ret (atom 0)
               :key-state key-state
               :kn kn
               :cert-data cert-data}
        socket (DatagramSocket. port (InetAddress/getByName "127.0.0.1"))]
    (println (str "[" wname "] seed map " SEED-N " entries: " (:n res0) " blocks, "
                  (:total res0) " B; serving on udp4://127.0.0.1:" port))
    (println (str "[" wname "] KeyName " (w/name->str kn)))
    (flush)
    (future
      (doseq [[i op] (map-indexed vector ops)]
        (Thread/sleep (if retention (if (zero? i) 2500 2000) (if (zero? i) 2500 9500)))
        (apply-op! state op))
      (println (str "[" wname "] all ops done"))
      (flush))
    (writer-run socket state)))

;; ---------------------------------------------------------------------------
;; reader (two-writer merger)
;; ---------------------------------------------------------------------------

(defn- read-probe [^bytes b]
  (let [t (bit-and (aget b 0) 0xff)]
    (case t
      0 nil
      3 (w/be->u64 b 1)
      5 (let [l (w/be->u32 b 1)] (String. ^bytes b 5 l StandardCharsets/UTF_8))
      6 (let [nl (w/be->u32 b 1)
              nn (w/be->u32 b (+ 5 nl))]
          (String. ^bytes b (+ 9 nl) nn StandardCharsets/UTF_8))
      (throw (ex-info "unexpected probe tag" {:tag t})))))

(defn- merge3 [base w1-map w2-map]
  "Deterministic three-way merge: base = the previously merged state. A key
  changed in only one map takes that side's value; a key changed differently
  in both is a conflict, resolved in favor of w2; a key present in only one
  map is kept. Returns [merged conflicts], conflicts = [[k w1-v w2-v] ...]."
  (let [conflicts (atom [])
        resolve (fn [k av bv]
                  (let [bv0 (when base (get base k ::missing))]
                    (cond
                      (= av bv) av
                      (= bv0 ::missing) (do (swap! conflicts conj [k av bv]) bv)
                      (= av bv0) bv
                      (= bv bv0) av
                      :else (do (swap! conflicts conj [k av bv]) bv))))]
    [(reduce-kv (fn [acc k bv]
                  (let [av (get w1-map k ::missing)]
                    (if (= av ::missing)
                      (assoc acc k bv)
                      (assoc acc k (resolve k av bv)))))
                (reduce-kv (fn [acc k av]
                             (if (contains? w2-map k)
                               acc
                               (assoc acc k av)))
                           {}
                           w1-map)
                w2-map)
     @conflicts]))

(defn- merge-updates [base prev1 m1 prev2 m2]
  "Incremental merge against the previous state of each writer: a key changed
  in only one writer takes that side; changed differently in both is a
  conflict resolved in favor of w2; unchanged keys keep the base value."
  (let [conflicts (atom [])
        changed? (fn [prev new k]
                   (not= (get prev k ::missing) (get new k ::missing)))
        all-keys (into (into (into (into #{} (keys base)) (keys m1)) (keys m2))
                       (concat (keys prev1) (keys prev2)))
        result (reduce (fn [acc k]
                         (let [c1 (changed? prev1 m1 k)
                               c2 (changed? prev2 m2 k)]
                           (cond
                             (and c1 c2)
                             (let [av (get m1 k ::missing) bv (get m2 k ::missing)]
                               (if (= av bv)
                                 (if (= av ::missing) (dissoc acc k) (assoc acc k av))
                                 (do (swap! conflicts conj [k av bv])
                                     (if (= bv ::missing) (dissoc acc k) (assoc acc k bv)))))
                             c1 (if (contains? m1 k) (assoc acc k (get m1 k)) (dissoc acc k))
                             c2 (if (contains? m2 k) (assoc acc k (get m2 k)) (dissoc acc k))
                             :else acc)))
                       base all-keys)]
    [result @conflicts]))

(defn- reader-main [& args]
  (let [fw-port (if (first args) (Integer/parseInt (first args)) 16364)
        rest-args (rest args)
        pause-v (some #(when (re-matches #"-?\d+" %) (Long/parseLong %)) rest-args)
        writers (vec (or (seq (remove #(re-matches #"-?\d+" %) rest-args)) ["w1" "w2"]))
        cache-gc? (= 1 (count writers))
        sock (doto (DatagramSocket.) (.setSoTimeout 2500))]
    (binding [*fw-port* fw-port]
      (println (str "[reader] forwarder udp4://127.0.0.1:" fw-port))
      (flush)
      (let [cache (atom {})
            stats (atom {:fetched 0 :fetched-bytes 0 :hits 0})
            per (into {} (for [wn writers]
                           [wn {:spki (atom nil) :seen (atom -1) :map (atom nil)
                                :prev (atom nil) :touched (atom #{}) :root (atom nil)
                                :probe-key (atom nil) :probe-val (atom nil)}]))
            merged (atom nil)
            fetch-latest (fn [wn]
                           (let [d (fetch sock [APP wn "latest"] {:must-be-fresh? true})
                                 st (get per wn)]
                             (when-not d (throw (ex-info "no head" {:writer wn})))
                             (when (nil? @(:spki st))
                               (when-not (= 5 (:sig-type d)) (throw (ex-info "head not Ed25519" {})))
                               (let [cert (fetch sock (:key-locator d) {:can-be-prefix? true})
                                     cert-spki (:content cert)]
                                 (when-not cert (throw (ex-info "no cert" {:writer wn})))
                                 (when-not (w/verify-ed25519 cert-spki (:signed cert) (:sig-value cert))
                                   (throw (ex-info "cert self-signature failed" {:writer wn})))
                                 (reset! (:spki st) cert-spki)
                                 (println (str "[reader] trust " wn " via cert "
                                              (w/name->str (:name cert))))))
                             (when-not (w/verify-ed25519 @(:spki st) (:signed d) (:sig-value d))
                               (throw (ex-info "head signature failed" {:writer wn})))
                             d))
            decode-full (fn [wn ^bytes root-bytes root-hx]
                          (let [st (get per wn)
                                t0 (System/currentTimeMillis)]
                            (swap! (:touched st) conj root-hx)
                            (binding [v/*decode*
                                      (fn [ctx hx]
                                        (swap! (:touched st) conj hx)
                                        (if-let [b (get @cache hx)]
                                          (do (swap! stats update :hits inc)
                                              (v/decode-block (update ctx :payloads assoc hx b) hx))
                                          (let [d (fetch sock [APP wn "b" hx] {})]
                                            (when-not d (throw (ex-info "block fetch failed" {:h hx :writer wn})))
                                            (let [b (:content d)]
                                              (when-not (= hx (w/bytes->hex (w/sha256 b)))
                                                (throw (ex-info "block digest mismatch" {:h hx})))
                                              (swap! cache assoc hx b)
                                              (swap! stats update :fetched inc)
                                              (swap! stats update :fetched-bytes + (alength b))
                                              (v/decode-block (update ctx :payloads assoc hx b) hx)))))]
                              (let [m (v/decode-block {:payloads {root-hx root-bytes} :memo (atom {})}
                                                      root-hx)]
                                {:m m :ms (- (System/currentTimeMillis) t0)}))))
            merge-and-report
            (fn []
              (let [w1-map @(get-in per ["w1" :map])
                    w2-map (some-> (get-in per ["w2" :map]) deref)]
                (cond
                  (and w1-map w2-map)
                  (let [[m conflicts]
                        (if (nil? @merged)
                          ;; initial state: merge against w1's
                          ;; starting map as the common base
                          (merge3 w1-map w1-map w2-map)
                          (merge-updates @merged
                                         @(get-in per ["w1" :prev]) w1-map
                                         @(get-in per ["w2" :prev]) w2-map))
                        t0 (System/currentTimeMillis)
                        merged-res (e/build m)
                        union (set/union @(get-in per ["w1" :touched])
                                        @(get-in per ["w2" :touched]))
                        new-blocks (set/difference (set (keys (:payloads merged-res))) union)]
                    (reset! merged m)
                    (reset! (get-in per ["w1" :prev]) w1-map)
                    (reset! (get-in per ["w2" :prev]) w2-map)
                    (println (format "[reader] MERGED: %d keys, DAG %d blocks (%d new beyond w1 U w2), %d conflicts, encoded in %d ms"
                                     (count m) (:n merged-res) (count new-blocks)
                                     (count conflicts) (- (System/currentTimeMillis) t0)))
                    (when (seq conflicts)
                      (doseq [[k av bv] conflicts]
                        (println (format "[reader]   conflict %s: w1=%s w2=%s -> %s (w2 wins)"
                                         k av bv bv))))
                    (doseq [wn writers
                            :let [st (get per wn)
                                  pk (keyword (read-probe @(:probe-key st)))
                                  pv (read-probe @(:probe-val st))]]
                      (println (format "[reader]   %s probe %s -> %s : %s (writer's own map)"
                                       wn pk pv (if (= pv (get @(:map st) pk)) "ok" "MISMATCH"))))
                    (flush))

                  (and w1-map (= 1 (count writers)))
                  (let [t0 (System/currentTimeMillis)
                        merged-res (e/build w1-map)
                        union @(get-in per [(first writers) :touched])
                        new-blocks (set/difference (set (keys (:payloads merged-res))) union)]
                    (println (format "[reader] SINGLE-WRITER DAG: %d blocks (%d new beyond touched), encoded in %d ms"
                                     (:n merged-res) (count new-blocks) (- (System/currentTimeMillis) t0)))
                    (let [st (get per (first writers))
                          pk (keyword (read-probe @(:probe-key st)))
                          pv (read-probe @(:probe-val st))]
                      (println (format "[reader]   %s probe %s -> %s : %s (writer's own map)"
                                       (first writers) pk pv (if (= pv (get w1-map pk)) "ok" "MISMATCH")))
                    (flush))))))]
        ;; initial sync of both writers at v0 (identical content: shared cache)
        (doseq [wn writers]
          (let [st (get per wn)
                d (fetch-latest wn)
                tlvs (w/parse-tlvs (:content d))
                field (fn [t] (some #(when (= t (:type %)) (:value %)) tlvs))
                version (w/be->n (field 0xA0))
                root (w/bytes->hex (field 0xA1))
                root-data (fetch sock [APP wn "b" root] {})
                root-bytes (:content root-data)]
            (reset! (:seen st) version)
            (reset! (:root st) root)
            (reset! (:probe-key st) (field 0xA4))
            (reset! (:probe-val st) (field 0xA5))
            (when-not (and root-data (= root (w/bytes->hex (w/sha256 root-bytes))))
              (throw (ex-info "root fetch failed" {:writer wn})))
            (let [{:keys [m ms]} (decode-full wn root-bytes root)]
              (reset! (:map st) m)
              (println (format "[reader] %s initial sync to v%d: +%d blocks / %d B fetched in %d ms; %d keys"
                               wn version (:fetched @stats) (:fetched-bytes @stats) ms (count m))))
            (flush)))
        (merge-and-report)
        ;; poll loop
        (let [t0 (System/currentTimeMillis)]
          (loop []
            (Thread/sleep 700)
            (let [changed (for [wn writers
                                :let [st (get per wn)
                                      d (fetch-latest wn)
                                      tlvs (w/parse-tlvs (:content d))
                                      field (fn [t] (some #(when (= t (:type %)) (:value %)) tlvs))
                                      version (w/be->n (field 0xA0))
                                      root (w/bytes->hex (field 0xA1))
                                      min-ret (if-let [x (field 0xA6)] (w/be->n x) 0)]
                                :when (not= version @(:seen st))]
                          [wn st field version root min-ret])]
              (doseq [[wn st field version root min-ret] changed]
                (let [old (long @(:seen st))]
                  (when (and (>= old 0) (< old min-ret))
                    (println (format "[reader] STALE %s: at v%d while head is v%d (min-retained v%d): re-anchoring from latest head"
                                     wn old version min-ret))))
                (reset! (:seen st) version)
                (reset! (:root st) root)
                (reset! (:probe-key st) (field 0xA4))
                (reset! (:probe-val st) (field 0xA5))
                (let [f0 (:fetched @stats) b0 (:fetched-bytes @stats) h0 (:hits @stats)
                      root-data (fetch sock [APP wn "b" root] {})
                      root-bytes (:content root-data)
                      _ (when-not (and root-data (= root (w/bytes->hex (w/sha256 root-bytes))))
                          (throw (ex-info "root fetch failed" {:writer wn})))
                      {:keys [m ms]} (decode-full wn root-bytes root)]
                  (reset! (:map st) m)
                  (println (format "[reader] %s v%d: +%d blocks / %d B fetched (%d cache hits), applied in %d ms; %d keys"
                                   wn version (- (:fetched @stats) f0) (- (:fetched-bytes @stats) b0)
                                   (- (:hits @stats) h0) ms (count m)))
                  (when cache-gc?
                    (let [live (live-set (assoc @cache root root-bytes) root)
                          dead (set/difference (set (keys @cache)) live)
                          freed (reduce + 0 (map #(alength (get @cache %)) dead))]
                      (swap! cache #(select-keys % live))
                      (println (format "[reader] local GC: freed %d blocks / %d B from cache; %d blocks remain"
                                       (count dead) freed (count @cache)))))
                  (when (and pause-v (= version pause-v))
                    (println "[reader] pausing so the GC window advances (resuming in 14 s)")
                    (flush)
                    (Thread/sleep 14000))
                  (flush)))
              (when (seq changed)
                (merge-and-report)))
            (when (< (- (System/currentTimeMillis) t0) 40000)
              (recur))))))))

(defn -main [& args]
  (case (first args)
    "writer" (apply writer-main (rest args))
    "reader" (apply reader-main (rest args))
    (println "usage: dclj.sync writer <name> [port] [retention] | reader [fw-port] [writer...] [pause-v]")))
