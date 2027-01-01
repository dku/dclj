(ns dclj.flic
  "NDN-FLIC/1 manifest walking for the dclj index: parses the manifests
   produced by the Go flic-put (segmented naming), derives child names, and
   reassembles the payload in traversal order. Companion to
   /Users/dku/Documents/icn-flic/PROFILE.md."
  (:require [clojure.string :as str]
            [dclj.wire :as w])
  (:import [java.util Arrays]))

(def T-NODE 0x101)
(def T-NODE-DATA 0x110)
(def T-HASH-GROUP 0x111)
(def T-SUBTREE-SIZE 0x112)
(def T-SUBTREE-DIGEST 0x113)
(def T-NC-DEF 0x114)
(def T-NC-ID 0x115)
(def T-PTRS 0x117)
(def T-ANNOTATED-PTRS 0x118)
(def T-PTR-BLOCK 0x119)
(def T-PTR 0x11A)
(def T-GROUP-DATA 0x11B)
(def T-SEGMENTED 0x122)
(def T-SUFFIX-TYPE 0x123)
(def T-LEAF-SIZE 0x130)
(def T-LEAF-DIGEST 0x131)
(def T-START-SEG 0x132)
(def T-SIZE-ANNO 0x140)
(def T-SEG-ID-ANNO 0x141)

(defn implicit-digest ^bytes [^bytes wire]
  "ImplicitSha256DigestComponent value: SHA-256 of the full Data wire."
  (w/sha256 wire))

(defn- parse-ncdef [^bytes v]
  (let [ncid (atom 0)
        schema (atom nil)
        prefix (atom [])
        suffix (atom 0)]
    (doseq [t (w/parse-tlvs v)]
      (case (:type t)
        0x115 (reset! ncid (w/be->n (:value t)))
        0x122 (let [inner (w/read-tlv (:value t) 0)]
                (when (= 7 (:type inner))
                  (reset! prefix (w/parse-name (:value inner))))
                (doseq [s (w/parse-tlvs (:value t))]
                  (when (= 0x123 (:type s)) (reset! suffix (w/be->n (:value s))))))
        nil))
    [@ncid {:prefix @prefix :suffix-type @suffix}]))

(defn- parse-group [^bytes v]
  (let [ncid (atom 0) start-seg (atom 0) subtree-digest (atom nil)
        leaf-digest (atom nil)
        ptrs (atom [])]
    (doseq [t (w/parse-tlvs v)]
      (case (:type t)
        0x11B (doseq [g (w/parse-tlvs (:value t))]
                (case (:type g)
                  0x115 (reset! ncid (w/be->n (:value g)))
                  0x132 (reset! start-seg (w/be->n (:value g)))
                  0x113 (reset! subtree-digest (:value g))
                  0x131 (reset! leaf-digest (:value g))
                  nil))
        0x117 (doseq [p (w/parse-tlvs (:value t))]
                (when (= 0x11A (:type p))
                  (let [h (w/read-tlv (:value p) 0)]
                    (when (= 0x01 (:type h))
                      (swap! ptrs conj {:hash (:value h)})))))
        0x118 (doseq [blk (w/parse-tlvs (:value t))]
                (when (= 0x119 (:type blk))
                  (let [size (atom nil) seg (atom nil) hsh (atom nil)]
                    (doseq [b (w/parse-tlvs (:value blk))]
                      (case (:type b)
                        0x140 (reset! size (w/be->n (:value b)))
                        0x141 (reset! seg (w/be->n (:value b)))
                        0x11A (let [h (w/read-tlv (:value b) 0)]
                                (when (= 0x01 (:type h)) (reset! hsh (:value h))))
                        nil))
                    (when @hsh
                      (swap! ptrs conj {:hash @hsh :size @size :seg-id @seg})))))
        nil))
    {:ncid @ncid :start-seg @start-seg
     :subtree-digest @subtree-digest :leaf-digest @leaf-digest
     :ptrs @ptrs}))

(defn parse-manifest [content]
  "Parses a manifest Content into {:ncdefs {ncid {:prefix comps :suffix-type}}
   :groups [group...]}. Returns nil if content is not a Node."
  (try
    (let [outer (w/read-tlv content 0)]
      (when (= T-NODE (:type outer))
        (let [ncdefs (atom {})
              groups (atom [])]
          (doseq [t (w/parse-tlvs (:value outer))]
            (case (:type t)
              0x110 (doseq [nd (w/parse-tlvs (:value t))]
                      (when (= T-NC-DEF (:type nd))
                        (let [[ncid def] (parse-ncdef (:value nd))]
                          (swap! ncdefs assoc ncid def))))
              0x111 (swap! groups conj (parse-group (:value t)))
              nil))
          {:ncdefs @ncdefs :groups @groups})))
    (catch Exception _ nil)))

(defn child-comps [ncdefs {:keys [ncid start-seg ptrs]} idx]
  "Name of the idx-th pointer of a group: nc prefix + segment component. The
  implicit digest component is deliberately NOT in the name: the store's Data
  packets are named without it (NDNd verifies and matches it separately), and
  the reader verifies the digest itself from the pointer hash."
  (let [{:keys [prefix suffix-type]} (get ncdefs ncid)
        ptr (nth ptrs idx)
        seg (or (:seg-id ptr) (+ start-seg idx))
        seg-comp (w/comp suffix-type (w/nni seg))]  ; encodeInteger = minimal BE octets
    (conj (vec prefix) seg-comp)))

(defn walk-collection
  "Walks a FLIC collection given the root wire and a fetch! function
  (comps, digest) -> child wire. Verifies every child's implicit digest,
  reassembles the payload in traversal order. Returns {:names
  {canonical-hex wire} :payload bytes :subtree-digest bytes}."
  [{:keys [root-name root-wire fetch!]}]
  (let [names (atom {(w/name-canonical root-name) root-wire})
        payload (atom (byte-array 0))
        root-digest (atom nil)]
    (letfn [(process [wire inherited]
              (when-let [data (w/parse-data wire)]
                (when-let [m (parse-manifest (:content data))]
                  (let [ncdefs (merge inherited (:ncdefs m))]
                    (doseq [[gi group] (map-indexed vector (:groups m))]
                      (when (and (zero? gi) (:subtree-digest group))
                        (when-not @root-digest (reset! root-digest (:subtree-digest group))))
                      (doseq [pi (range (count (:ptrs group)))]
                        (let [ptr (nth (:ptrs group) pi)
                              c (child-comps ncdefs group pi)
                              obj (fetch! c (:hash ptr))]
                              (swap! names assoc (w/name-canonical c) obj)
                          (if (= 2 (:ncid group))
                            (process obj ncdefs)
                            (swap! payload w/cat-bytes (:content (w/parse-data obj)))))))))))]
      (process root-wire {}))
    {:names @names :payload @payload :subtree-digest @root-digest}))
