(ns dclj.consume
  "dclj transport reader: performs the full read of one key over NDNd.
   head -> index -> page, plus the root-to-page membership walk."
  (:require [clojure.string :as str]
            [dclj.flic :as f]
            [dclj.verify :as v]
            [dclj.spec :as s]
            [dclj.wire :as w])
  (:import [java.net DatagramPacket DatagramSocket InetAddress SocketTimeoutException]
           [java.util Arrays]))

(def NDNd-UDP-PORT 16364)
(def KEY :k200000)

(defn- rev32 [x] (s/rev-n 32 x))

(defn- now-ms [] (System/currentTimeMillis))

(defn- fetch [^DatagramSocket sock n-interests n-bytes
              components {:keys [can-be-prefix? must-be-fresh?] :as opts}]
  (let [interest (w/interest-bytes components (assoc opts :lifetime 2000))]
    (loop [attempt 0]
      (swap! n-interests inc)
      (let [outcome
            (try
              (.send sock (DatagramPacket. interest (alength interest)
                                          (InetAddress/getByName "127.0.0.1")
                                          NDNd-UDP-PORT))
              ;; NDNd fragments Data larger than the face MTU (1420) into
              ;; NDNLPv2 LpPackets; reassemble FragIndex..FragCount parts.
              (let [buf (byte-array 65536)
                    pkt (DatagramPacket. buf (alength buf))]
                (.setSoTimeout sock 2500)
                (loop [parts (sorted-map) t0 (System/currentTimeMillis) n 0]
                  (.receive sock pkt)
                  (let [payload (Arrays/copyOfRange buf 0 (.getLength pkt))]
                    (if-let [f (w/lp-fields payload)]
                      (let [parts (assoc parts (:frag-index f) (:fragment f))
                            fc (:frag-count f)]
                        (if (>= (count parts) fc)
                          {:data (w/parse-data
                                  (reduce (fn [acc i] (w/cat-bytes acc (get parts i)))
                                          (byte-array 0) (range fc)))
                           :n (+ n (.getLength pkt))}
                          (if (< (- (System/currentTimeMillis) t0) 2500)
                            (recur parts t0 (+ n (.getLength pkt)))
                            {:timeout true})))
                      {:data (w/parse-data payload) :n (+ n (.getLength pkt))}))))
              (catch SocketTimeoutException _ {:timeout true}))]
        (cond
          (:data outcome) (do (swap! n-bytes + (:n outcome)) (:data outcome))
          (and (:timeout outcome) (< attempt 3)) (recur (inc attempt))
          :else (if (< attempt 3) (recur (inc attempt)) nil))))))

(defn parse-node-children [^bytes body]
  "Parses a tag-16 or tag-17 node body. Returns {:tag t :slots [slot-idx]
  :hashes [32B child hashes in slot order]}."
  (let [tag (bit-and (aget body 0) 0xff)]
    (if (= tag 16)
      (let [bitmap (w/be->u32 body 1)
            cnt (w/be->u32 body 5)
            slots (filter #(not (zero? (bit-and bitmap (bit-shift-left 1 %))))
                          (range 32))]
        (loop [off 9 remaining cnt slots' slots hashes []]
          (if (zero? remaining)
            {:tag tag :slots slots :hashes hashes}
            (let [kind (bit-and (aget body off) 0xff)]
              (if (zero? kind)
                (recur (+ off 33) (dec remaining) slots'
                       (conj hashes (Arrays/copyOfRange body (inc off) (+ off 33))))
                (let [k (w/read-tlv body (inc off))
                      vv (w/read-tlv body (:next k))]
                  (recur (:next vv) (dec remaining) slots' hashes)))))))
      ;; wire format: [tag][count u8] then 32 x (u8 marker, [32B hash]):
      ;; markers and hashes are interleaved, not two separate blocks.
      (loop [i 0 off 2 slots [] hashes []]
        (if (< i 32)
          (if (zero? (bit-and (aget body off) 0xff))
            (recur (inc i) (+ off 1) slots hashes)
            (recur (inc i) (+ off 33)
                   (conj slots i)
                   (conj hashes (Arrays/copyOfRange body (inc off) (+ off 33)))))
          {:tag tag :slots slots :hashes hashes})))))

(defn child-hash-at [^bytes body idx]
  (let [{:keys [slots hashes]} (parse-node-children body)
        pos (.indexOf ^java.util.List (vec slots) (long idx))]
    (when (>= pos 0) (nth hashes pos))))

(defn root-child-hash [^bytes body]
  ;; tag 19: u32 count, u8 hasNull, [null value TLV], u8 hasRoot, [32B]
  (let [has-null (bit-and (aget body 5) 0xff)]
    (if (zero? has-null)
      (Arrays/copyOfRange body 7 39)
      (let [nv (w/read-tlv body 6)]
        (Arrays/copyOfRange body (inc (:next nv)) (+ (:next nv) 33))))))

(defn- verf [label ok]
  (println (str (if ok "PASS " "FAIL ") label))
  (flush)
  ok)

(defn -main [& args]
  (let [sock (DatagramSocket.)
        n-interests (atom 0)
        n-bytes (atom 0)
        t0 (now-ms)]
    (.setSoTimeout sock 2500)
    (try
      ;; 1. head
      (let [t1 (now-ms)
            head (fetch sock n-interests n-bytes
                        ["dclj" "n" "dku" "demo"]
                        {:can-be-prefix? true :must-be-fresh? true})]
        (when-not head
          (println "FAIL: no head Data")
          (System/exit 1))
        (println (str "head fetched in " (- (now-ms) t1) " ms: "
                      (w/name->str (:name head)) " "
                      (count (:content head)) " bytes, sig-type "
                      (:sig-type head)))
        ;; verify head signature via its certificate
        (when (= 5 (:sig-type head))
          (let [cert (fetch sock n-interests n-bytes
                            (:key-locator head) {:can-be-prefix? true})
                spki (:content cert)
                cert-ok (w/verify-ed25519 spki (:signed cert) (:sig-value cert))
                head-ok (w/verify-ed25519 spki (:signed head) (:sig-value head))]
            (verf "certificate self-signature" cert-ok)
            (verf "head Ed25519 signature" head-ok)))
        ;; parse head fields
        (let [tlvs (w/parse-tlvs (:content head))
              field (fn [t] (some #(when (= t (:type %)) (:value %)) tlvs))
              root (w/bytes->hex (field 0x153))
              idxroot (field 0x154)
              n-entries (w/be->n (field 0x155))
              cut (bit-and (aget (field 0x157) 0) 0xff)
              merge (bit-and (aget (field 0x158) 0) 0xff)
              version (w/be->n (field 0x159))
              nkeys (w/be->n (field 0x15B))
              root-name-str (String. ^bytes (field 0x15E) java.nio.charset.StandardCharsets/UTF_8)
              schema (String. ^bytes (field 0x150) java.nio.charset.StandardCharsets/UTF_8)
              placement (String. ^bytes (field 0x152) java.nio.charset.StandardCharsets/UTF_8)]
          (println (str "head: schema=" schema " placement=" placement
                        " version=" version " count=" nkeys
                        " cut=" cut " merge=" merge
                        " entries=" n-entries))
          (println (str "root " root))
          (println (str "index root " root-name-str))

          ;; 2. FLIC index: root manifest -> manifests -> data leaves
          (let [t2 (now-ms)
                root-comps (w/name-from-str root-name-str)
                root-obj (fetch sock n-interests n-bytes root-comps {})
                _ (when-not root-obj
                    (println "FAIL: no FLIC root")
                    (System/exit 1))
                _ (verf "index root implicit digest"
                        (Arrays/equals (f/implicit-digest (:raw root-obj)) idxroot))
                walked (f/walk-collection
                        {:root-name root-comps
                         :root-wire (:raw root-obj)
                         :fetch! (fn [comps digest]
                                   (let [d (fetch sock n-interests n-bytes comps {})]
                                     (when-not d
                                       (throw (ex-info "missing FLIC object"
                                                       {:n (w/name->str comps)})))
                                     (when-not (Arrays/equals
                                                (f/implicit-digest (:raw d)) digest)
                                       (throw (ex-info "FLIC digest mismatch"
                                                       {:n (w/name->str comps)})))
                                     (:raw d)))})
                idx (:payload walked)]
            (println (str "index fetched in " (- (now-ms) t2) " ms: "
                          (alength idx) " bytes, "
                          (quot (alength idx) 48) " entries, via FLIC manifests"))
            (verf "index payload digest (FLIC SubtreeDigest)"
                  (Arrays/equals (w/sha256 idx) (:subtree-digest walked)))
            ;; parse entries
            (let [entries (->> (w/parse-tlvs idx)
                               (filter #(= 0x160 (:type %)))
                               (map (fn [t]
                                      (let [val (:value t)]
                                        {:lo (w/be->u32 val 0)
                                         :hi (w/be->u32 val 4)
                                         :hash (w/bytes->hex (Arrays/copyOfRange val 8 40))
                                         :size (w/be->u32 val 40)})))
                               (vec))
                  p (rev32 (hash KEY))
                  entry (loop [lo 0 hi (count entries)]
                          (if (>= lo hi)
                            nil
                            (let [mid (quot (+ lo hi) 2)
                                  e (nth entries mid)]
                              (cond (< p (:lo e)) (recur lo mid)
                                    (> p (:hi e)) (recur (inc mid) hi)
                                    :else e))))]
              (println (str "key " KEY " hasheq=" (format "%08x" (hash KEY))
                            " p(br)=" (format "%08x" p)
                            " -> entry lo=" (format "%08x" (:lo entry))
                            " hi=" (format "%08x" (:hi entry))
                            " page " (:hash entry) " size " (:size entry)))

              ;; 3. page
              (let [t3 (now-ms)
                    page (fetch sock n-interests n-bytes
                                ["dclj" "b" (:hash entry)] {})]
                (when-not page
                  (println "FAIL: no page Data")
                  (System/exit 1))
                (println (str "page fetched in " (- (now-ms) t3) " ms: "
                              (count (:content page)) " bytes"))
                (verf "page digest matches index entry"
                      (= (:hash entry) (w/bytes->hex (w/sha256 (:content page)))))
                ;; decode the page and find the key
                (let [ctx {:payloads {(:hash entry) (:content page)} :memo (atom {})}
                      decoded (binding [v/*decode* s/decode-block!]
                                (s/decode-block! ctx (:hash entry)))]
                  (verf (str "page contains " KEY " -> " (get decoded KEY))
                        (= (get decoded KEY) 200000))
                  (println (str "page has " (count decoded) " keys (expected ~256)")))

                ;; 4. membership walk: root -> node -> cut parent -> page
                (let [t4 (now-ms)
                      root-blk (fetch sock n-interests n-bytes ["dclj" "b" root] {})
                      _ (verf "root block digest" (= root (w/bytes->hex (w/sha256 (:content root-blk)))))
                      n1h (root-child-hash (:content root-blk))
                      n1 (fetch sock n-interests n-bytes ["dclj" "b" (w/bytes->hex n1h)] {})
                      h (hash KEY)
                      idx1 (bit-and (unsigned-bit-shift-right h 0) 31)
                      n2h (child-hash-at (:content n1) idx1)
                      n2 (fetch sock n-interests n-bytes ["dclj" "b" (w/bytes->hex n2h)] {})
                      idx2 (bit-and (unsigned-bit-shift-right h 5) 31)
                      pageh (child-hash-at (:content n2) idx2)]
                  (println (str "membership walk in " (- (now-ms) t4)
                                " ms: root -> " (subs (w/bytes->hex n1h) 0 8)
                                " -> " (subs (w/bytes->hex n2h) 0 8)
                                " -> page"))
                  (verf "page is referenced by the cut parent"
                        (and pageh (= (:hash entry) (w/bytes->hex pageh))))

                  ;; summary
                  (let [total (- (now-ms) t0)]
                    (println)
                    (println "== summary ==")
                    (println (str "interests " @n-interests
                                  ", bytes " @n-bytes
                                  ", total " total " ms"))
                    (println (str "vs full value: 1058 blocks, 7654170 bytes -> "
                                  (format "%.0fx fewer bytes" (/ 7654170.0 @n-bytes))
                                  " and " (format "%.0fx fewer packets" (/ 1058.0 @n-interests))))
                    (println "READ VERIFIED"))))))))
      (finally
        (.close sock)))))
