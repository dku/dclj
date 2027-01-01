(ns dclj.wire
  "NDN TLV wire codec for the dclj transport: Interest/Data build and parse,
   Ed25519 and DigestSha256 signing. Adapted from the verified spike producer."
  (:require [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream]
           [java.nio.charset StandardCharsets]
           [java.security KeyFactory MessageDigest Signature]
           [java.util Arrays Random]))

(declare bytes->hex read-tlv)

;; ---------------------------------------------------------------------------
;; TLV encoding
;; ---------------------------------------------------------------------------

(defn write-varint [^ByteArrayOutputStream out n]
  (let [n (long n)]
    (cond
      (neg? n) (throw (IllegalArgumentException. "negative varint"))
      (< n 253) (.write out (int n))
      (< n 65536) (do (.write out (int 0xFD))
                      (.write out (int (bit-shift-right n 8)))
                      (.write out (int (bit-and n 0xff))))
      (< n 4294967296) (do (.write out (int 0xFE))
                           (dotimes [i 4]
                             (.write out (int (bit-and
                                               (bit-shift-right n (* 8 (- 3 i)))
                                               0xff)))))
      :else (do (.write out (int 0xFF))
                (dotimes [i 8]
                  (.write out (int (bit-and
                                    (bit-shift-right n (* 8 (- 7 i)))
                                    0xff))))))))

(defn tlv-bytes ^bytes [type ^bytes value]
  (let [out (ByteArrayOutputStream.)]
    (write-varint out type)
    (write-varint out (alength value))
    (.write out value)
    (.toByteArray out)))

(defn cat-bytes ^bytes [& arrays]
  (let [out (ByteArrayOutputStream.)]
    (doseq [^bytes a (remove nil? arrays)]
      (.write out a))
    (.toByteArray out)))

(defn tlv ^bytes [type value]
  (let [^bytes v (if (bytes? value)
                   value
                   (.getBytes (str value) StandardCharsets/UTF_8))]
    (tlv-bytes type v)))

(defn nni ^bytes [n]
  ;; NDN NonNegativeInteger: minimal big-endian 1/2/4/8 octets.
  (let [n (long n)
        len (cond
              (< n 256) 1
              (< n 65536) 2
              (< n 4294967296) 4
              :else 8)
        out (byte-array len)]
    (dotimes [i len]
      (aset out (- len 1 i)
            (unchecked-byte (bit-and (bit-shift-right n (* 8 i)) 0xff))))
    out))

(defn comp [t b]
  "A name component: {:t type :b bytes}. t=0 is Generic."
  {:t (long t) :b (if (bytes? b) b (.getBytes (str b) StandardCharsets/UTF_8))})

(defn- comp-tlv ^bytes [{:keys [t b]}]
  ;; NDNd wire: generic components are TLV type 8 with the text as value;
  ;; typed components use their component type AS the TLV type (e.g. a
  ;; segment component is TLV 0x32). Verified against ndnd's encoding.
  (if (zero? t)
    (tlv 8 b)
    (tlv t b)))

(defn name-tlv ^bytes [components]
  (tlv 7
       (apply cat-bytes
              (map #(comp-tlv (if (map? %) % (comp 0 %)))
                   components))))

(defn name->str [components]
  "NDN URI rendering: generic components verbatim, typed components %XX-escaped.
  Accepts plain strings as generic components."
  (str "/" (str/join "/"
                     (map (fn [c]
                            (if (map? c)
                              (let [{:keys [t b]} c]
                                (if (zero? t)
                                  (String. ^bytes b StandardCharsets/UTF_8)
                                  (str "%" (format "%02x" t)
                                       (apply str (map #(format "%%%02x" (bit-and % 0xff)) b)))))
                              (str c)))
                          components))))

(defn name-canonical [components]
  "Canonical key for a name: hex of the Name TLV value (raw component bytes)."
  (let [t (name-tlv components)]
    (bytes->hex (:value (read-tlv t 0)))))

(defn name-from-str [^String s]
  "Parses an NDN URI name into a component vector. Handles %XX-escaped typed
  components and the seg=N segment shorthand (component type 0x32)."
  (mapv (fn [^String c]
          (cond
            (and (>= (count c) 3) (.startsWith c "%"))
            (let [hexes (re-seq #"[0-9a-fA-F]{2}" (subs c 1))]
              (when (seq hexes)
                (let [bs (map #(unchecked-byte (Integer/parseInt % 16)) hexes)]
                  (comp (first bs) (byte-array (rest bs))))))

            (re-matches #"seg=\d+" c)
            (comp 0x32 (nni (Long/parseLong (subs c 4))))

            :else (comp 0 c)))
        (remove empty? (str/split s #"/"))))

(defn sha256 ^bytes [^bytes b]
  (.digest (MessageDigest/getInstance "SHA-256") b))

(defn bytes->hex ^String [^bytes b]
  (apply str (map #(format "%02x" (bit-and % 0xff)) b)))

(defn hex->bytes ^bytes [^String s]
  (byte-array (map #(unchecked-byte (Integer/parseInt (apply str %) 16))
                   (partition 2 s))))

(defn u32-be ^bytes [n]
  (let [out (byte-array 4)]
    (dotimes [i 4]
      (aset out (- 3 i) (unchecked-byte (bit-and (bit-shift-right n (* 8 i)) 0xff))))
    out))

(defn be->u32 [^bytes b off]
  (reduce (fn [acc i]
            (bit-or (bit-shift-left acc 8) (bit-and (aget b (+ off i)) 0xff)))
          0 (range 4)))

(defn be->u64 [^bytes b off]
  (reduce (fn [acc i]
            (bit-or (bit-shift-left acc 8) (bit-and (aget b (+ off i)) 0xff)))
          0 (range 8)))

(defn be->n [^bytes b]
  "Minimal big-endian octets (1-8) to long, as used for NNIs."
  (reduce (fn [acc i]
            (bit-or (bit-shift-left acc 8) (bit-and (aget b i) 0xff)))
          0 (range (alength b))))

;; ---------------------------------------------------------------------------
;; TLV decoding
;; ---------------------------------------------------------------------------

(defn read-varint [^bytes b offset]
  (let [need (fn [n]
               (when (> (+ offset 1 n) (alength b))
                 (throw (IllegalArgumentException. "truncated varint"))))
        first-byte (bit-and (aget b offset) 0xff)]
    (case first-byte
      0xFD (do (need 2)
               [(bit-or (bit-shift-left (bit-and (aget b (inc offset)) 0xff) 8)
                        (bit-and (aget b (+ offset 2)) 0xff))
                (+ offset 3)])
      0xFE (do (need 4)
               [(reduce (fn [acc i]
                          (bit-or (bit-shift-left acc 8)
                                  (bit-and (aget b (+ offset 1 i)) 0xff)))
                        0 (range 4))
                (+ offset 5)])
      0xFF (do (need 8)
               [(reduce (fn [acc i]
                          (bit-or (bit-shift-left acc 8)
                                  (bit-and (aget b (+ offset 1 i)) 0xff)))
                        0 (range 8))
                (+ offset 9)])
      [first-byte (inc offset)])))

(defn read-tlv [^bytes b offset]
  (let [[type o1] (read-varint b offset)
        [len o2] (read-varint b o1)
        end (+ o2 len)]
    (when (> end (alength b))
      (throw (IllegalArgumentException. "truncated TLV")))
    {:type type
     :value (Arrays/copyOfRange b o2 end)
     :raw (Arrays/copyOfRange b offset end)
     :next end}))

(defn parse-tlvs [^bytes b]
  (loop [off 0 acc []]
    (if (>= off (alength b))
      acc
      (let [t (read-tlv b off)]
        (recur (:next t) (conj acc t))))))

(defn parse-name [^bytes value]
  "Generic components (TLV 8) decode to strings; typed components keep
  {:t type :b bytes}."
  (loop [off 0 acc []]
    (if (>= off (alength value))
      acc
      (let [{:keys [type value next]} (read-tlv value off)]
        (recur next
               (conj acc (if (= 8 type)
                           (String. ^bytes value StandardCharsets/UTF_8)
                           {:t type :b value})))))))

(defn lp-fields [^bytes packet]
  "If packet is an LpPacket carrying a Fragment, returns {:frag-index n
  :frag-count n :fragment bytes :pit-token bytes|nil}; otherwise nil."
  (let [{:keys [type value]} (read-tlv packet 0)]
    (when (= type 100)
      (loop [off 0 frag nil idx 0 cnt 1 pit nil]
        (if (>= off (alength ^bytes value))
          {:frag-index idx :frag-count cnt :fragment frag :pit-token pit}
          (let [{:keys [type value next]} (read-tlv value off)]
            (case type
              80 (recur next value idx cnt pit)          ; Fragment
              0x52 (recur next frag (be->n value) cnt pit)  ; FragIndex
              0x53 (recur next frag idx (be->n value) pit)  ; FragCount
              0x62 (recur next frag idx cnt value)       ; PitToken
              (recur next frag idx cnt pit))))))))

(defn lp-wrap ^bytes [^bytes fragment pit-token]
  "Wraps a packet in an LpPacket with the echoed PitToken, or returns it bare
  when there is no token. NDNd matches returning Data by PitToken, which is
  what digest-suffixed Interests need."
  (if pit-token
    (tlv 100 (cat-bytes (tlv 0x62 pit-token) (tlv 80 fragment)))
    fragment))

(defn unwrap-lp ^bytes [^bytes packet]
  (let [{:keys [type value]} (read-tlv packet 0)]
    (if (= type 100)
      (loop [off 0]
        (if (>= off (alength ^bytes value))
          nil
          (let [{:keys [type value next]} (read-tlv value off)]
            (if (= type 80)
              value
              (recur next)))))
      packet)))

(defn name->str [components]
  (str "/" (str/join "/" components)))

;; ---------------------------------------------------------------------------
;; Signing
;; ---------------------------------------------------------------------------

(defn- meta-tlv [opts]
  (tlv 20
       (apply cat-bytes
              (filter some?
                      [(when-let [ct (:content-type opts)] (tlv 24 (nni ct)))
                       (when-let [fp (:freshness opts)] (tlv 25 (nni fp)))]))))

(defn- sign-ed25519 ^bytes [^java.security.PrivateKey priv ^bytes data]
  (let [sig (Signature/getInstance "Ed25519")]
    (.initSign sig priv)
    (.update sig data)
    (.sign sig)))

(defn data-packet ^bytes [{:keys [priv pub-bytes] :as key-state} key-locator opts name-components content]
  "Build a signed Data packet. If key-state is nil, uses DigestSha256."
  (let [content-bytes (if (bytes? content)
                        content
                        (.getBytes (str content) StandardCharsets/UTF_8))
        name (name-tlv name-components)
        meta (meta-tlv opts)
        content-tlv (tlv 21 content-bytes)
        [sig-info sig-value]
        (if key-state
          (let [si (tlv 22 (cat-bytes
                            (tlv 27 (nni 5))                  ; Ed25519
                            (tlv 28 (name-tlv key-locator)))) ; KeyLocator
                signed (cat-bytes name meta content-tlv si)]
            [si (sign-ed25519 priv signed)])
          (let [si (tlv 22 (tlv 27 (nni 0)))                  ; DigestSha256
                signed (cat-bytes name meta content-tlv si)]
            [si (sha256 signed)]))]
    (tlv 6 (cat-bytes name meta content-tlv sig-info (tlv 23 sig-value)))))

(defn interest-bytes ^bytes [components {:keys [can-be-prefix? must-be-fresh? lifetime]}]
  (let [nonce-bytes (let [b (byte-array 4)] (.nextBytes (Random.) b) b)]
    (tlv 5 (cat-bytes
            (name-tlv components)
            (when can-be-prefix? (tlv 33 (byte-array 0)))
            (when must-be-fresh? (tlv 18 (byte-array 0)))
            (tlv 10 nonce-bytes)
            (tlv 12 (nni (or lifetime 4000)))))))

;; ---------------------------------------------------------------------------
;; Data parsing + verification
;; ---------------------------------------------------------------------------

(defn parse-data [^bytes packet]
  "Returns {:name components :content bytes :sig-type n :sig-value bytes
   :key-locator components :signed raw-bytes :raw packet-bytes} or nil."
  (try
    (when-let [packet (unwrap-lp packet)]
      (let [{:keys [type value]} (read-tlv packet 0)]
        (when (= type 6)
          (loop [off 0
                 name nil meta nil content nil sig-info nil sig-value nil
                 signed-parts []]
            (if (>= off (alength ^bytes value))
              {:name (parse-name name)
               :content content
               :meta meta
               :sig-info sig-info
               :sig-type (when sig-info
                           (let [inner (parse-tlvs (:value (read-tlv sig-info 0)))
                                 sts (filter #(= 27 (:type %)) inner)]
                             (when (seq sts) (be->n (:value (first sts))))))
               :key-locator (when sig-info
                              (let [inner (parse-tlvs (:value (read-tlv sig-info 0)))
                                    kls (filter #(= 28 (:type %)) inner)]
                                (when (seq kls)
                                  (let [inner (read-tlv (:value (first kls)) 0)]
                                    (when (= 7 (:type inner))
                                      (parse-name (:value inner)))))))
               :sig-value sig-value
               :raw packet
               :signed (apply cat-bytes (reverse signed-parts))}
              (let [{:keys [type value raw next]} (read-tlv value off)]
                (case type
                  7 (recur next value meta content sig-info sig-value
                           (cons raw signed-parts))
                  20 (recur next name raw content sig-info sig-value
                            (cons raw signed-parts))
                  21 (recur next name meta value sig-info sig-value
                            (cons raw signed-parts))
                  22 (recur next name meta content raw sig-value
                            (cons raw signed-parts))
                  23 (recur next name meta content sig-info value
                            signed-parts)
                  (recur next name meta content sig-info sig-value
                         signed-parts))))))))
    (catch Exception _ nil)))

(defn verify-digest [^bytes signed ^bytes sig-value]
  (Arrays/equals (sha256 signed) sig-value))

(defn resign-digest ^bytes [data new-comps]
  "Rebuilds a DigestSha256-signed Data under a new name (e.g. adding a trailing
  ImplicitSha256DigestComponent). Reuses the stored MetaInfo, Content and
  SignatureInfo bytes; recomputes the digest signature."
  (let [name-t (name-tlv new-comps)
        content-t (tlv 21 (:content data))
        signed (cat-bytes name-t (:meta data) content-t (:sig-info data))
        sig-v (tlv 23 (sha256 signed))]
    (tlv 6 (cat-bytes signed sig-v))))

(defn data-packet-digest ^bytes [components content]
  "A DigestSha256-signed Data packet: SHA-256 of the signed portion is the
  signature. Used for content-addressed blocks, where the name already pins
  the content hash."
  (let [name-t (name-tlv components)
        meta (tlv 20 (tlv 24 (nni 0)))
        content-t (tlv 21 content)
        siginfo (tlv 22 (tlv 27 (nni 0)))
        signed (cat-bytes name-t meta content-t siginfo)]
    (tlv 6 (cat-bytes signed (tlv 23 (sha256 signed))))))

(defn verify-ed25519 ^Boolean [^bytes spki ^bytes signed ^bytes sig-value]
  (let [pk (.generatePublic (KeyFactory/getInstance "Ed25519")
                            (java.security.spec.X509EncodedKeySpec. spki))
        sig (Signature/getInstance "Ed25519")]
    (.initVerify sig pk)
    (.update sig signed)
    (.verify sig sig-value)))
