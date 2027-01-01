# Naming design for content-addressed Clojure values

Status: draft. Companion to the chunking experiments in this folder.

## Requirements

- R1 A value keeps a stable logical name across updates.
- R2 Every immutable object is addressable by hash and servable by any cache.
- R3 One signature on a small head authenticates the whole tree.
- R4 A reader can fetch one key, a range of pages, or the whole value with a
  bounded number of Interests.
- R5 Names survive a change of page size, merge factor, encoder version or hash
  function.
- R6 It works with the existing NDN-FLIC/1 implementation (ndn-cxx + NDNd,
  ContentType 1024, ImplicitSha256DigestComponent, Prefix naming) without wire
  changes.

## Three layers

| layer | name form | object | mutable | verified by |
|---|---|---|---|---|
| logical | `/dclj/n/<publisher>/<name>` | head (signed) | yes | publisher signature |
| index | `/dclj/m/<hash>` | FLIC manifest | no | hash, covered by head |
| content | `/dclj/b/<hash>` | page or upper node | no | hash |

The logical name resolves to a versioned head. The head points to the index root
and the root block. The index maps placement-hash ranges to page hashes. Pages
are the unit of naming, fetching and caching.

## Grammar

```
block      = "/dclj/b/" sha256-hex
manifest   = "/dclj/m/" sha256-hex
latest     = "/dclj/n/" publisher "/" name
versioned  = latest "/" "v" decimal
lookup     = versioned "/k/" key-component *("/" key-component)   ; optional, not cacheable
```

Examples:

```
/dclj/b/9f2c1a...                 a page
/dclj/m/4a1e07...                 an index shard
/dclj/n/example.org/users/42      latest head
/dclj/n/example.org/users/42/v43  head of version 43
/dclj/n/example.org/users/42/v43/k/alice/email
```

Block names are publisher-independent, so a cache that holds the bytes can answer
the Interest. Publisher-scoped names only exist at the logical layer and are
signed.

## The head

A small signed Data packet at the versioned name. Payload (EDN):

```clojure
{:schema   "dclj/1"
 :encoder  1
 :value    "example.org/users/42"
 :version  43
 :prev     "sha256:..."          ; previous head hash, for rollback detection
 :root     "sha256:..."          ; root block hash
 :index    {:hash "sha256:..." :entries 1024}
 :layout   {:page-target 60000   ; bytes
            :cut-depth 3
            :merge 8
            :placement "clojure-hasheq-br/1"
            :block-hash "sha256-256"}
 :count    50000
 :created  "2026-12-31T15:00:00Z"
 :signature {...}}
```

`layout` is part of the contract: a reader cannot interpret a page without it.
`placement` names the 32-bit hash function that decides where a key lands in the
trie. That function is part of the format, not of the runtime, because the index
is searched by placement hash. v1 is `clojure-hasheq-br/1`:
`bitreverse32(Util.hasheq(key))`. The reversal matters: Clojure builds the trie
from shift 0 upward (low bits first), so a subtree holds a strided set of
hashes; under the bit-reversed placement the same subtree is one contiguous
interval, which is what the index binary search assumes.

## Why the index is over hash ranges

The trie is hash-partitioned, so a page covers a range of placement hashes, not a
range of keys. A point lookup is:

1. canonical key bytes -> placement hash (32 bits, bit-reversed)
2. binary search the index for the page whose closed `[lo, hi]` contains that hash
3. fetch the page by hash and walk inside it

This gives point lookups and full fetches. It does not give key range scans,
because consecutive keys are scattered across pages. Range scans need either an
ordered substrate (a persistent sorted tree instead of a hash trie, a separate
experiment) or a secondary index. v1 is point lookup plus full fetch.

The index entries are therefore `(lo-hash, hi-hash, page-hash, page-size)`, sorted
by `lo-hash`. That ordering is what makes FLIC a natural fit: its pointers are an
ordered list.

## Index as a FLIC collection

The index is a FLIC collection (NDN-FLIC/1) whose leaves are IndexEntry TLVs,
one per page: `[lo u32][hi u32][page-hash 32B][page-size u32]`, closed ranges
sorted by lo. The head carries the root manifest hash and the entry count. A
reader runs the FLIC consumer on `/dclj/m/<root-manifest-hash>`, fetches the
whole index, and binary-searches for p = placement(key). The range is payload,
not a name component, so nothing in PROFILE.md changes. The root needs no
signature of its own (hash-covered by the head); non-root manifests are
digest-authenticated, which is what FLIC expects. Sizes at the measured
workloads: 128-256 pages -> 6-13 kB, 1,024 pages -> about 49 kB (root plus 16
shards), 32k pages -> about 1.6 MB (three levels). Partial index reads are a
later optimization; fetching it whole is a handful of packets.

## Resolution flows

Read one key:

1. Interest `/dclj/n/example.org/users/42`, CanBePrefix + MustBeFresh -> head v43
2. verify head signature against `/dclj/n/example.org/KEY/<id>`
3. walk the FLIC index from `/dclj/m/<IndexRootName>` (root manifest ->
   interior manifests -> data leaves, all ImplicitDigest-verified), reassemble
   the entry list, and binary-search it for the placement hash
4. fetch `/dclj/b/<page-hash>`, verify hash, read the entry

Four Interests cold, three warm (certificate and head cached). A full fetch
replaces steps 3-4 with "fetch every page listed in the index", in parallel.

Update:

1. rebuild only the pages on the changed path, the affected index shards, the
   index root, and the head
2. publish blocks and manifests (immutable, long freshness)
3. publish the versioned head, then the latest name with a short freshness

Old versions stay fetchable by versioned name and by hash.

## FLIC fit

| role | use FLIC | why |
|---|---|---|
| index | yes | FLIC collection of entry TLVs; reuse the builder and consumer as-is |
| index root | yes | one manifest to walk, hash-covered by the head |
| page payload | no | pages already inline their children; FLIC would re-add 32-byte hashes |
| mutable head | no | FLIC is immutable; versioning belongs to the name layer |
| private values | yes | EncryptedNode/AEAD already implemented |

Constraints from NDN-FLIC/1 that shape the design:

- HashSchema is not usable with NDNd (empty Data names), so every block name is
  `Prefix` naming with a hash component.
- The builder is leaf-only; a 2-3 level index fits, deeper trees do not yet.
- Key ranges go into the IndexEntry payload (TLV 0x160 inside FLIC leaves,
  not into the manifest profile), so PROFILE.md stays unchanged.
- The store is already `objects/<hex sha256>.data` plus `root.data`, which maps
  one-to-one onto `/dclj/b/<hash>` and the head.

## Trust, freshness, failure

- Head signed by the publisher key; blocks and index digest-only. One signature
  per version, transitive authentication.
- Versioned heads and blocks: long freshness. Latest name: 1-5 s freshness plus
  MustBeFresh, version monotonic, `prev` hash for rollback detection.
- Missing page: try another replica; pages are self-certifying, so any holder is
  as good as the origin.
- Publisher gone: immutable objects survive wherever they were cached or pinned;
  the logical name dies. Pinning a version is the escape hatch.
- Placement-hash collisions are handled inside the trie; the index only needs
  non-overlapping `[lo, hi)` ranges, which holds by construction.

## Open questions

- Range scans: ordered substrate or secondary index (separate experiment).
- Version discovery: SVS/PSync versus polling the latest name.
- Index fanout and height for very large values.
- Whether to expose `k/...` path names at all, given they are not cacheable.
- Block hash truncation (16 bytes) versus collision risk in the index.
- Encryption key distribution for private values.
- Placement hash: fix 32-bit FNV-1a over canonical key bytes, or reuse the low 32
  bits of SHA-256 of the canonical key. Needs test vectors either way.
