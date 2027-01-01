(ns dclj.serve
  "dclj transport producer: serves the 262k demo value as content-addressed
   blocks (/dclj/b/<hash>), a FLIC index collection (built with the Go
   flic-put, segmented naming under /dclj/m/...), a signed head
   (/dclj/n/dku/demo[/v1]) and the signing certificate."
  (:require [clojure.java.shell :refer [sh]]
            [clojure.string :as str]
            [dclj.exp :as e]
            [dclj.flic :as f]
            [dclj.spec :as s]
            [dclj.wire :as w])
  (:import [java.io File FileOutputStream]
           [java.net DatagramPacket DatagramSocket InetAddress]
           [java.nio.file Files]
           [java.security KeyFactory KeyPairGenerator]
           [java.security.spec PKCS8EncodedKeySpec]
           [java.util Arrays]))

(def PUBLISHER "dku")
(def VALUE "demo")
(def VERSION "v1")
(def FLIC-PUT (or (System/getenv "FLIC_PUT")
                  "/Users/dku/Documents/icn-flic/build/bin/flic-put"))
(def DATA-PREFIX (str "/dclj/m/" PUBLISHER "/" VALUE "/index/" VERSION "/d"))
(def MANIFEST-PREFIX (str "/dclj/m/" PUBLISHER "/" VALUE "/index/" VERSION))

;; ---------------------------------------------------------------------------
;; Ed25519 key (same pattern as the spike producer)
;; ---------------------------------------------------------------------------

(defn- raw-public ^bytes [^java.security.PublicKey pk]
  (let [spki (.getEncoded pk)]
    (Arrays/copyOfRange spki (- (alength spki) 32) (alength spki))))

(defn- spki-prefix ^bytes []
  (w/hex->bytes "302a300506032b6570032100"))

(defn- load-or-create-key []
  (let [f (File. "dclj-key.edn")]
    (if (.exists f)
      (let [{:keys [pub priv spki]} (read-string (slurp f))
            pk8 (w/hex->bytes priv)
            priv-key (.generatePrivate (KeyFactory/getInstance "Ed25519")
                                       (PKCS8EncodedKeySpec. pk8))
            pub-bytes (w/hex->bytes pub)
            spki-bytes (if spki (w/hex->bytes spki)
                             (w/cat-bytes (spki-prefix) pub-bytes))]
        {:priv priv-key :pub-bytes pub-bytes :spki spki-bytes})
      (let [kp (.generateKeyPair (KeyPairGenerator/getInstance "Ed25519"))
            priv-key (.getPrivate kp)
            pk8 (.getEncoded priv-key)
            pub-bytes (raw-public (.getPublic kp))
            spki-bytes (.getEncoded (.getPublic kp))]
        (spit f (pr-str {:pub (w/bytes->hex pub-bytes)
                         :priv (w/bytes->hex pk8)
                         :spki (w/bytes->hex spki-bytes)}))
        {:priv priv-key :pub-bytes pub-bytes :spki spki-bytes}))))

(defn- key-name [pub-bytes]
  (let [kid (subs (w/bytes->hex (w/sha256 pub-bytes)) 0 8)]
    ["dclj" "n" PUBLISHER "KEY" kid]))

(defn- cert-name [key-name]
  (conj (vec key-name) "self" VERSION))

;; ---------------------------------------------------------------------------
;; The value and the FLIC index
;; ---------------------------------------------------------------------------

(defn- write-bytes [path ^bytes b]
  (with-open [o (FileOutputStream. path)] (.write o b)))

(defn- run-flic-put [^bytes index-payload]
  (let [store (File. "out/index-store")]
    (.mkdirs store)
    (write-bytes "out/index.bin" index-payload)
    (let [{:keys [exit out err]}
          (sh FLIC-PUT "-chunk" "8192" "-data-ptrs" "32" "-manifest-ptrs" "64"
              "-data-prefix" DATA-PREFIX
              "-manifest-prefix" MANIFEST-PREFIX
              "-naming" "segmented" "-signer" "digest"
              "out/index.bin" "out/index-store")]
      (when-not (zero? exit)
        (throw (ex-info "flic-put failed" {:err err})))
      (let [lines (str/split-lines out)
            root-line (first (filter #(str/starts-with? % "root=") lines))
            digest-line (first (filter #(str/starts-with? % "digest=") lines))]
        (when-not (and root-line digest-line)
          (throw (ex-info "flic-put output unparsable" {:out out})))
        {:root-name (w/name-from-str (subs root-line 5))
         :root-name-str (subs root-line 5)
         :root-digest (w/hex->bytes (subs digest-line 7))
         :store-dir "out/index-store"}))))

(defn- load-store [store-dir]
  (let [objs (File. (File. store-dir) "objects")]
    (into {}
          (for [f (.listFiles objs)
                :when (str/ends-with? (.getName f) ".data")]
            [(subs (.getName f) 0 (- (count (.getName f)) 5))
             (Files/readAllBytes (.toPath f))]))))

(defn- build-value []
  (let [m (e/flat-map 262144)
        res (s/build-map! m 3 1)
        ps (s/index-entries res)
        index-payload (reduce (fn [acc p]
                                (w/cat-bytes acc
                                             (s/index-entry-bytes (:lo p) (:hi p)
                                                                  (s/hex->bytes (:page p))
                                                                  (:size p))))
                              (byte-array 0) ps)
        flic (run-flic-put index-payload)
        objects (load-store (:store-dir flic))
        root-wire (Files/readAllBytes
                   (.toPath (File. (:store-dir flic) "root.data")))
        walked (f/walk-collection
                {:root-name (:root-name flic)
                 :root-wire root-wire
                 :fetch! (fn [_comps digest]
                           (let [ch (w/bytes->hex digest)
                                 obj (get objects ch)]
                             (when-not obj (throw (ex-info "missing object" {:ch ch})))
                             (when-not (Arrays/equals (f/implicit-digest obj) digest)
                               (throw (ex-info "object digest mismatch" {:ch ch})))
                             obj))})]
    (when-not (Arrays/equals (:payload walked) index-payload)
      (throw (ex-info "FLIC payload mismatch" {})))
    (when-not (Arrays/equals (w/sha256 (:payload walked)) (:subtree-digest walked))
      (throw (ex-info "FLIC subtree digest mismatch" {})))
    (when-not (Arrays/equals (f/implicit-digest root-wire) (:root-digest flic))
      (throw (ex-info "FLIC root digest mismatch" {})))
    {:res res
     :pages ps
     :flic-names (:names walked)
     :index-root-name (:root-name-str flic)
     :head (s/head-bytes {:schema "dclj/1" :encoder 1 :placement "clojure-hasheq-br/1"
                          :root (s/hex->bytes (:root res))
                          :index-root (:root-digest flic)
                          :index-root-name (:root-name-str flic)
                          :index-entries (count ps)
                          :page-target 8192 :cut-depth 3 :merge 1
                          :version 1 :count (count m)
                          :created (System/currentTimeMillis)})}))

;; ---------------------------------------------------------------------------
;; Responding
;; ---------------------------------------------------------------------------

(defn- prefix-matches? [name prefix]
  (and (>= (count name) (count prefix))
       (= prefix (subvec (vec name) 0 (count prefix)))))

(defn- respond! [^DatagramSocket socket ^DatagramPacket pkt ^bytes data label pit-token]
  (let [out (w/lp-wrap data pit-token)]
    (println (str "<D " label " " (alength out) " bytes"))
    (flush)
    (.send socket (DatagramPacket. out (alength out)
                                   (.getAddress pkt) (.getPort pkt)))))

(defn- handle-interest [state ^DatagramSocket socket ^DatagramPacket pkt]
  (let [payload (Arrays/copyOfRange (.getData pkt) 0 (.getLength pkt))
        lp (w/lp-fields payload)
        pit-token (:pit-token lp)]
    (when-let [packet (w/unwrap-lp payload)]
      (let [{:keys [type value]} (w/read-tlv packet 0)]
        (when (= type 5)
          (let [tlvs (w/parse-tlvs value)
                name-tlv (some #(when (= 7 (:type %)) %) tlvs)
                canonical (when name-tlv (w/bytes->hex (:value name-tlv)))
                name (when name-tlv (w/parse-name (:value name-tlv)))]
            (when name
              (println (str ">I " (w/name->str name)))
              (flush)
              (let [n (vec name)
                    {:keys [key-state kn cn cert-data value]} state
                    ;; FLIC objects: direct name, or flic-get-style interests
                    ;; with a trailing ImplicitSha256DigestComponent stripped
                    ;; for the lookup. The PitToken echo makes NDNd match the
                    ;; returning Data by token, so the digest-less stored name
                    ;; is served as-is and the consumer verifies the digest.
                    direct (and canonical (get (:flic-names value) canonical))
                    stripped (and canonical (map? (peek n)) (= 1 (:t (peek n))))
                    stripped-obj (when stripped
                                   (get (:flic-names value)
                                        (w/name-canonical (vec (butlast n)))))]
                (cond
                  (or direct stripped-obj)
                  (respond! socket pkt (or direct stripped-obj) (w/name->str name) pit-token)

                  ;; certificate: any interest under the KEY name gets the cert
                  (prefix-matches? n kn)
                  (respond! socket pkt cert-data (w/name->str cn) pit-token)

                  ;; head: /dclj/n/dku/demo or .../demo/v1
                  (prefix-matches? n ["dclj" "n" PUBLISHER VALUE])
                  (let [rname (if (= 4 (count n)) (conj n VERSION) n)
                        data (w/data-packet key-state kn {:content-type 1025 :freshness 3600000}
                                           rname (:head value))]
                    (respond! socket pkt data (w/name->str rname) pit-token))

                  ;; block
                  (and (= 3 (count n)) (= "dclj" (nth n 0)) (= "b" (nth n 1)))
                  (when-let [b (get-in value [:res :blocks (nth n 2)])]
                    (respond! socket pkt
                              (w/data-packet-digest n (:bytes b))
                              (w/name->str n) pit-token)))))))))))

(defn -main [& args]
  (let [port (if-let [p (first args)] (Integer/parseInt p) 17374)
        key-state (load-or-create-key)
        kn (key-name (:pub-bytes key-state))
        cn (cert-name kn)
        cert-data (w/data-packet key-state kn {:content-type 2 :freshness 3600000}
                                 cn (:spki key-state))
        t0 (System/currentTimeMillis)
        value (build-value)
        t1 (System/currentTimeMillis)]
    (println (str "value built in " (- t1 t0) " ms: "
                  (count (:blocks (:res value))) " blocks, "
                  (count (:pages value)) " pages, "
                  (count (:flic-names value)) " FLIC objects"))
    (println (str "root " (:root (:res value))))
    (println (str "index root name " (:index-root-name value)))
    (println (str "head " (count (:head value)) " bytes, ContentType 1025"))
    (println (str "KeyName " (w/name->str kn)))
    (println (str "PublicKey " (w/bytes->hex (:pub-bytes key-state))))
    (flush)
    (let [state {:key-state key-state :kn kn :cn cn :cert-data cert-data :value value}
          socket (DatagramSocket. port (InetAddress/getByName "127.0.0.1"))]
      (println (str "dclj producer on udp4://127.0.0.1:" port
                    ", prefix /dclj, publisher " PUBLISHER ", value " VALUE))
      (flush)
      (try
        (loop []
          (let [buf (byte-array 9000)
                pkt (DatagramPacket. buf (alength buf))]
            (.receive socket pkt)
            (try
              (handle-interest state socket pkt)
              (catch Exception ex
                (println (str "error: " (.getMessage ex)))
                (flush)))
            (recur)))
        (finally
          (.close socket))))))
