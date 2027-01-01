# dclj/1 specification (draft)

Canonical block format, head, index and placement rules for content-addressed
Clojure values over NDN. Companion to the chunking experiments in this folder.
Reference implementation: `src/dclj/exp.clj` (encoder) and `src/dclj/verify.clj`
(decoder + round-trip). All statements marked [planned] are specified but not yet
implemented in the reference encoder.

## 1. Scope and versioning

A value is encoded as a set of content-addressed blocks. The head names the
current version and carries the layout. The index maps placement-hash ranges to
page hashes. `Schema = "dclj/1"`, `Encoder` = 1. Any change to the byte format
increments Encoder; the head field makes old and new encodings coexist.

## 2. Hash and canonical rules

- Block hash: SHA-256 over the whole block payload, 32 octets, hex lowercase.
- All integers are unsigned big-endian except the signed 64-bit `long` value
  (tag 3) which is two's-complement big-endian.
- Strings are UTF-8, length-prefixed u32.
- Map and set entries are sorted by byte-lexicographic comparison of the full
  inline encoding of the key, including its tag byte. Nil keys are hoisted to
  the map root.
- Metadata is never encoded. Identity, class name (except records) and equality
  semantics beyond the tagged types are not preserved.
- A collection with count <= 16 is encoded inline (tags 90-94) inside its parent.
  A larger collection becomes its own block, referenced by a tag-14 ref.

## 3. Block format

### 3.1 Value encoding (inside blocks)

| tag | type | encoding |
|---|---|---|
| 0 | nil | - |
| 1 | true | - |
| 2 | false | - |
| 3 | long (signed 64-bit) | 8 octets BE two's complement |
| 4 | double | 8 octets IEEE-754 BE |
| 5 | string | u32 len + UTF-8 |
| 6 | keyword | ns-string + name-string |
| 7 | symbol | ns-string + name-string |
| 8 | char | 2 octets BE (UTF-16 code unit) |
| 9 | bigint | decimal string |
| 10 | bigdec | decimal string |
| 11 | ratio | string "n/d" |
| 12 | uuid | 16 octets BE |
| 13 | other | `pr-str` UTF-8 |
| 14 | collection ref | 32-octet block hash + u32 declared size |
| 90 | inline map | u32 count + sorted (key, value) pairs |
| 91 | inline vector | u32 count + values in order |
| 92 | inline set | u32 count + values sorted by canonical bytes |
| 93 | inline seq | u32 count + values in order |
| 94 | record | class-name string + sorted (key, value) pairs |

### 3.2 Block tags

A block is `tag u8` followed by the body below. The block hash is the SHA-256 of
the whole payload including the tag.

| tag | block | body |
|---|---|---|
| 16 | bitmap node | u32 bitmap; u32 count (= popcount); count entries: u8 kind (0 = 32-octet child hash, 1 = key-bytes then value-bytes) |
| 17 | array node | u8 count; 32 slots: u8 (0 = empty, 1 = 32-octet child hash) |
| 18 | collision node | u32 placement hash; u32 count; count (key, value) pairs sorted by key bytes |
| 19 | map root | u32 count; u8 hasNull (0/1); [null value bytes]; u8 hasRoot (0/1); [32-octet root hash] |
| 21 | vector node | u8 level; 32 slots: u8 (0 = empty, 1 = 32-octet child hash, 2 = value bytes) |
| 22 | vector tail | u32 count; values in order |
| 23 | vector root | u64 cnt; u32 shift; u8 hasRoot; [32 octets]; u8 hasTail; [32 octets] |
| 24 | hash set root | 32-octet hash of the underlying map root |
| 32 | flat map | u32 count; sorted (key, value) pairs |
| 33 | flat record | class-name string; sorted (key, value) pairs |
| 34 | flat vector | u32 count; values in order |
| 35 | flat set | u32 count; values sorted by canonical bytes |
| 36 | flat list | u32 count; values in order |
| 40 | page [planned] | see 3.3 |
| 48 | bitmap node, inlined | u32 bitmap; u32 count; count entries: u8 kind (0 = u32 len + inlined child payload, 1 = key then value) |
| 49 | array node, inlined | u8 count; 32 slots: u8 (0 = empty, 1 = u32 len + inlined payload) |
| 50 | collision node, inlined | u32 placement hash; u32 count; pairs sorted by key bytes |

Tags 48-50 appear only inside page subtrees (3.3) and inline their children;
the same node as a standalone block uses tags 16-18 with 32-octet child hashes.

Bitmap node semantics follow Clojure's PersistentHashMap: slot i corresponds to
bit position i of the bitmap; a nil key slot holds a child node; entries are
visited in ascending bit position. Vector nodes use 5 bits per level; level 0
holds values.

### 3.3 Page block [planned]

A page groups one or more subtrees that share a cut boundary. Payload:

```
tag 40
u32 count                              ; directory entries
count x {
  32-octet subtree hash                ; SHA-256 of that subtree's inline payload
  u32 subtree length
  u32 lo                               ; placement range, inclusive
  u32 hi
}
subtree payloads in entry order        ; concatenated inline encodings
```

- m = 1 (the default) means one directory entry whose subtree is the whole page.
- The page's own block hash is the SHA-256 of the entire page payload; parents
  reference pages by that hash.
- lo/hi are closed placement ranges [lo, hi] over the full 32-bit placement
  - Directory entries are sorted by lo, non-overlapping, first lo = 0, last
    hi = 0xFFFFFFFF.
  - Merged pages (m > 1) group subtrees that are adjacent in p order. Slot order
    is not the same as p order: bit-reversal scrambles it, so a merge picks
    siblings by their p intervals, never by slot position.
- A reader addresses a subtree inside a merged page as (page hash, index); the
  subtree is not independently nameable.
- Measured overhead of the directory: 48 octets per page, below 1% at the page
  sizes the experiments recommend (8-60 kB). The published experiment numbers
  were measured without the directory; deltas are within rounding.

## 4. Head

- Data name: `/dclj/n/<publisher>/<value>/v<version>`.
- ContentType = 1025 (dclj head). FLIC uses 1024.
- The versionless name `/dclj/n/<publisher>/<value>` serves the latest head with
  FreshnessPeriod 1000-5000 ms; readers send MustBeFresh.
- Content: concatenation of the TLVs below. TLV framing is NDN 1/3/5-octet
  type+length, as in the NDN-FLIC/1 profile. The range 0x150-0x15C does not
  collide with NDN-FLIC/1 (0x100-0x142).

| type | name | encoding |
|---|---|---|
| 0x150 | Schema | UTF-8 "dclj/1" |
| 0x151 | Encoder | u32 |
| 0x152 | Placement | UTF-8, "clojure-hasheq-br/1" |
| 0x153 | Root | 32 octets (root block hash) |
| 0x154 | IndexRoot | 32 octets (FLIC root manifest ImplicitDigest) |
| 0x15E | IndexRootName | UTF-8 name of the FLIC root manifest |
| 0x155 | IndexEntries | u32 |
| 0x156 | PageTarget | u32 octets |
| 0x157 | CutDepth | u8 |
| 0x158 | Merge | u8 |
| 0x159 | Version | u64, monotonic |
| 0x15A | Prev | 32 octets, optional, previous head hash |
| 0x15B | Count | u64, number of keys |
| 0x15C | Created | u64, Unix milliseconds |

- Signature: NDN Data signature, ECDSA P-256 with SHA-256 (match the scheme the
  FLIC root uses so one key works for both). Key name:
  `/dclj/n/<publisher>/KEY/<id>`; trust anchor configured out of band.
- Block and index names are publisher-independent; only the head is signed.

## 5. Index

The index is a FLIC collection (NDN-FLIC/1, ContentType 1024) whose leaves are
IndexEntry TLVs:

```
0x160 IndexEntry: [u32 lo][u32 hi][32-octet page hash][u32 page size]
```

- Half-open intervals [lo, hi) over the masked placement space (section 6),
  sorted by lo, non-overlapping, first lo = 0, last hi = 2^TrieShift.
- Built with the FLIC leaf-only builder, fanout 64, Segmented or Prefix naming
  under `/dclj/m/<root-manifest-hash>`.
- The root manifest needs no signature of its own: the head's IndexRoot field
  covers it, and non-root manifests are digest-authenticated.
- Expected sizes: 128-256 pages give a 6-13 kB index (one or two shards),
  1,024 pages about 49 kB (root + 16 shards), 32k pages about 1.6 MB
  (three levels).
- Reader procedure: run the FLIC consumer on `/dclj/m/<IndexRoot>`, binary-search
  entries for p = placement(key), fetch `/dclj/b/<page-hash>`, verify the hash,
  walk inside the page.
- Implementation status: the reference transport demo builds the index with
  the Go `flic-put` (segmented naming, chunk 8192, manifest prefix
  `/dclj/m/<pub>/<value>/index/v<version>`, data prefix `.../d`) and serves
  the store from the Clojure producer; the reader walks the manifests
  (`src/dclj/flic.clj`), verifies every child's ImplicitDigest against its
  pointer hash, and checks the reassembled payload against the root's
  SubtreeDigest and the head's IndexRoot. One key read = 14 Interests,
  61,465 bytes, verified end to end.

  Two NDNd findings from the integration: (1) typed name components are
  encoded as TLVs whose type IS the component type (a segment component is
  TLV 0x32), not a type-8 TLV with a type octet inside; (2) NDNd matches
  returning Data by PitToken when the Interest carried one: a producer that
  answers a digest-suffixed Interest with the digest-less stored Data must
  echo the Interest's PitToken in its response LpPacket (or the fallback
  name match fails and the Data is dropped as unsolicited). With the token
  echoed, the full FLIC interop works: the Go `flic-get` consumer fetches
  this collection from the Clojure producer over NDNd with digest
  verification enabled and reassembles byte-identical output. The dclj
  reader fetches bare names and verifies digests itself, so it needs no
  token handling.

## 6. Placement function

The trie partitions keys by a 32-bit placement hash. v1 uses
`clojure-hasheq-br/1` = `bitreverse32(Util.hasheq(key))`, where `Util.hasheq`
is Clojure 1.11.1 on the JVM (IHashEq.hasheq() where the type implements it,
Murmur3 `hashUnencodedChars` for String, `.hashCode()` otherwise). The raw
hasheq is deterministic on the JVM but is not a portable contract: do not rely
on it across runtimes or across Clojure versions without re-checking the
vectors below.

Why bit-reversal: Clojure builds the trie from shift 0 upward, the root node
tests bits 0-4 of the hash, its children bits 5-9, and so on (verified in the
1.11.1 source: `assoc` starts at shift 0, nodes recurse at shift + 5). A
subtree whose low n hash bits are fixed therefore holds a strided, not
contiguous, set of hashes. Under the bit-reversed placement p, the same
subtree covers exactly one closed interval [lo, hi] of length 2^(32-n), and
the pages tile the full 32-bit space. Nodes never form deeper than shift 25:
when two keys collide at a bit position, Clojure stores them in a
HashCollisionNode instead of growing the trie deeper.

A future `sha256-br/1` = bitreverse32 of the low 32 bits of SHA-256 of the
canonical key bytes, for a cross-platform trie; the head's Placement field
selects it, and values encoded under either placement coexist.

### 6.1 Vectors (Clojure 1.11.1, JVM)

`canonical` is the full inline encoding of the key, hex. `hasheq` is 8 hex
digits. `p(br)` is `bitreverse32(hasheq)`, the index placement. `sha256` is
the SHA-256 of the canonical bytes.

| key | hasheq | p(br) | canonical | sha256 |
|---|---|---|---|---|
| nil | 00000000 | 00000000 | 00 | 6e340b9cffb37a989ca544e6bb780a2c78901d3fb33738768511a30617afa01d |
| true | 000004cf | f3200000 | 01 | 4bf5122f344554c53bde2ebb8cd2b7e3d1600ad631c385a5d7cce23c7785459a |
| false | 000004d5 | ab200000 | 02 | dbc1b4c900ffe48d575b5da5c638040125f65db0fe3e24494b76ea986457d986 |
| 1 | 53075d44 | 22bae0ca | 030000000000000001 | 3f446a7c4145b1f07aea2e831726d3d3c6a6aac509f40224aca92cc3f0d2805d |
| -1 | 627564e8 | 1726ae46 | 03ffffffffffffffff | 339eed010a5e07b4314cb00f1234d636dc30df8fce73917165c299c6b4811804 |
| 2^31 | 170c521e | 784a30e8 | 030000000080000000 | 517878b07f9f95ed091640244b3ee5c876ff835f0d64c2b53574eb8d07d1d857 |
| 3.14 | 11e29ba7 | e5d94788 | 0440091eb851eb851f | 879bf0348006d1ddd733742335f8cbf0866a39868dcdce6f634a858f118f8d8d |
| "hello" | 6645faa3 | c55fa266 | 050000000568656c6c6f | e7e203583dc39dacda2ca7a7075e94a9371ceba9f8ec62908efe87300d2e626d |
| "example.org/users/42" | b82a5279 | 9e4a541d | 05000000146578616d706c652e6f72672f75736572732f3432 | cb15a45f9f938882435bb9878fba708a1dc60b71571ce8d3468edf7831a092d1 |
| :k131072 | 1c5a3b85 | a1dc5a38 | 0600000000000000076b313331303732 | 0eeafb47923a0afcc28fcf6b425f288196c7c7f2ed94e2c9592244567e162442 |
| :alice/email | 46f1cf82 | 41f38f62 | 0600000005616c69636500000005656d61696c | 21446f9335b0f6e56cdfd6323179a55641da6d0704f478b090ba760b1707b5d5 |
| my-symbol | 75702036 | 6c040eae | 0700000000000000096d792d73796d626f6c | 1ac44a2dd40a67b3fd4fe5a78848c57f92cd66001cd23a7309bedaa3629c0858 |
| uuid f81d4fae... | eb8a3528 | 14ac51d7 | 0cf81d4fae7dec11d0a76500a0c91e6bf6 | 0956b9f324e19f352b7c57127d423985975ca473c2113f4c49bfa3cf564abd00 |
| 1N | 53075d44 | 22bae0ca | 090000000131 | 79047d7ac20ef92fed1cf2c52c4f7e7c66d21c9f98c130d93db66ef3f0ba06ac |
| 1M | 0000001f | f8000000 | 0a0000000131 | cd79829a8d6c5ceae71c66a641da846aad6d2b687cef2d5d53499b473ea2b0b9 |
| 1/3 | 00000002 | 40000000 | 0b00000003312f33 | 35f0e52d69e6f44ed12d1751cea4ac5064896d6ddea66097967d1eb2ba9bc4a8 |

Cross-type notes (measured):

- `(= 1 1N)` is true and hasheq agrees (53075d44). `{1 :a}` assoc'ed with 1N
  overwrites: `{1 :b}`.
- `(= 1 1.0)` is false in Clojure and hasheq differs (53075d44 vs 3ff00000);
  the map holds both keys.
- BigDecimal and Ratio hasheq are `.hashCode()` artifacts (1M -> 0000001f,
  1/3 -> 00000002) and must not be relied upon; both should be avoided as map
  keys in v1, or re-checked per runtime.

## 7. Conformance

A second implementation is conformant when it:

1. Reproduces every canonical vector in 6.1 byte for byte.
2. Reproduces the block hashes of the fixed fixtures (to be published alongside
   the demo).
3. Decodes a page, re-derives every directory subtree hash, and reconstructs a
   value equal to the original.
4. Verifies a head signature and rejects a head with a wrong Root or IndexRoot
   binding.
5. For every key, `p = bitreverse32(hasheq(key))` binary-searches the index to
   the page that actually contains the key. The reference implementation runs
   this on all 262,144 keys of the demo map (`dclj.spec/placement-verify`).

The two tag collisions found while building the reference encoder (scalar tag 2
= `false` vs collection ref; scalar tags 9-12 vs inline collection tags) were
only caught by decode-and-compare, never by byte counts. Conformance requires
the round-trip tests, not size measurements.
