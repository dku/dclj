# Clojure values as content-addressed block DAGs

Measures one thing: if every node of Clojure's persistent map/vector tries is a
SHA-256-addressed block, how many bytes does a single update have to move,
compared with resending the whole value?

Design documents: `SPEC.md` (dclj/1 block format, head TLV schema, FLIC index,
placement vectors) and `NAMING.md` (name grammar, resolution flows, FLIC fit).

## Two-writer merge demo (recorded)

![Two-writer merge demo](demo/merge.gif)

Two Clojure writers update the same 10,000-entry map concurrently over NDN
(one conflicting update on `:k5000`), and a merging reader verifies both
signed histories and merges them deterministically (w2 wins on conflict).
The recording is a replay of the live demo logs; the stage banners are the
only choreography. Re-record with:

```sh
asciinema rec --overwrite -s "110x30" -c "bash demo/cinema.sh" demo/merge.cast
agg --theme monokai --font-size 15 --speed 1.4 --cols 110 --rows 30 \
  demo/merge.cast demo/merge.gif
```

Run it live (no recording): `bash demo/merge.sh`, then
`tail -f merge-w1.log merge-w2.log merge-reader.log`. See `demo/SYNC.md`.

## Transport demo

Serves the 262k-entry demo value over NDNd and reads one key:

```bash
./run.sh                                   # forwarder (udp/tcp 16364) + producer (udp 17374)
clojure -J-Xmx4g -M -m dclj.consume        # the reader
./stop.sh
```

The reader fetches head -> FLIC index -> page and verifies the whole chain:
Ed25519 head signature via the fetched certificate, FLIC root ImplicitDigest
against the head, every manifest child against its pointer hash, the
reassembled payload against the root SubtreeDigest, page digest, page decode
(`:k200000 -> 200000`), and root-to-page membership. The index is a real FLIC
collection built at startup with the Go `flic-put` (segmented naming, 8
objects: root + top manifest + 6 leaves). Interop: the Go `flic-get` consumer
fetches the same collection from this producer over NDNd with verification on
and reassembles byte-identical output (the producer echoes the Interest's
PitToken, which NDNd needs to match the digest-less stored Data to the
digest-suffixed Interest). Measured: 14 Interests, 61,465
bytes, 124 ms for one key vs 1,058 blocks / 7,654,170 bytes for the whole
value (125x fewer bytes, 76x fewer packets). Three-node demo in `demo/`
(publisher, two forwarders, NDNts browser reader; cold vs warm measurements
in `demo/THREE-NODE.md`).

Files: `src/dclj/wire.clj` (TLV codec, signing, LpPacket reassembly),
`flic.clj` (NDN-FLIC/1 manifest walker), `serve.clj` (producer),
`consume.clj` (reader), `ndnd.yml`, `run.sh`, `stop.sh`. The forwarder must
be restarted together with the producer after wire-format changes, and it
shuts itself down when consumer faces churn (about 2 minutes after a read
ends); `./run.sh` restarts it cleanly.

## Run

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
clojure -M -m dclj.exp         # node-granularity workloads -> out/results.csv
clojure -M -m dclj.verify      # decode DAG back, check hashes + equality
clojure -M -m dclj.pages       # depth-cut sweep -> out/pages.csv
clojure -M -m dclj.export      # block graphs -> out/graph-*.tsv
python3 analyze.py             # out/table.md, out/sharing.html
python3 analyze_pages.py       # out/pages.html
python3 pack.py                # uniform packing -> out/pack.csv
python3 merge.py               # one-level merge -> out/merge.csv
python3 chart_merge.py         # out/merge.html
```

## Method

- Walk `clojure.lang.PersistentHashMap$BitmapIndexedNode` / `$ArrayNode` /
  `$HashCollisionNode` and `PersistentVector$Node` by reflection.
- One block per trie node. Each payload embeds the 32-byte SHA-256 hashes of its
  child blocks, so the value is a Merkle DAG. Collections with <= 16 elements are
  inlined into the parent block (a serializer threshold, not a trie property).
- Canonical encoding: sorted map entries, tagged scalars, explicit UTF-8 lengths,
  so equal values produce equal bytes on any platform.
- `changed_bytes` = sum of blocks present in v2 and absent in v1, i.e. what a peer
  holding v1 has to fetch.
- `flat` = the whole value as one canonical blob, i.e. no structural sharing.
- `overhead` = sum of all block bytes / flat.

Round-trip is verified (`dclj.verify`): the DAG decodes back to a value `=` to the
original for a 10k map, a 300-entry map, a 5-entry array map, a 100k vector, 1k
nested records and a 1728-leaf nested tree, with every block's SHA-256 re-checked.

## Results

| workload | entries | blocks | structure | changed | saved vs resend | overhead |
|---|---|---|---|---|---|---|
| flat map, 1 update | 256 | 58 | 8.2 kB | 1.2 kB | 4.5x | 1.48x |
| flat map, 1 update | 1,024 | 712 | 53.5 kB | 1.8 kB | 12x | 2.38x |
| flat map, 1 update | 65,536 | 31,385 | 2.94 MB | 3.1 kB | 502x | 1.88x |
| flat map, 1 update | 262,144 | 62,654 | 9.33 MB | 3.5 kB | **1,848x** | 1.45x |
| 50k records, 1 field | 50,000 | 177,925 | 19.60 MB | 3.6 kB | **3,337x** | 1.64x |
| 50k records, 200 updates | 50,000 | 179,534 | 20.29 MB | 689 kB | **3,476x** | 1.69x |
| vector 1M, middle | 1,000,000 | 32,260 | 11.13 MB | 3.5 kB | **2,540x** | 1.24x |
| vector 1M, tail | 1,000,000 | 32,260 | 11.13 MB | 372 B | **24,194x** | 1.24x |
| nested tree, 1 leaf | 1,728 | 471 | 200.7 kB | 2.4 kB | 76x | 1.12x |
| map, 16 entries | 16 | 5 | 516 B | 361 B | 0.9x | 1.56x |
| map, 32 entries | 32 | 22 | 1.6 kB | 787 B | 0.8x | 2.38x |

Full table in `out/table.md`, charts in `out/sharing.html`.

## Observations

- Update cost is O(trie depth x block size), not O(n): 4-8 blocks, 0.4-3.6 kB,
  independent of dataset size. Resend cost is O(n). Hence the ratio grows linearly
  with n once past the crossover.
- Crossover is around 64-256 entries. Below it, manifests and 32-byte refs cost
  more than they save (0.8-1.4x); at 1k entries it is already 12x.
- Storage/manifest overhead is 1.1-1.7x of a flat serialisation. Most of it is
  37-byte child refs (1 tag + 32 hash + 4 size) at every edge.
- HAMT leaves are underfull: 262k entries -> 62,654 blocks, ~4.2 entries and
  ~149 B per block. Fine granularity makes updates cheap but cold fetch expensive
  (one Interest per block). See the page-size experiment below for where the
  optimum actually lands (7-14 kB, not 4 kB).
- 50k records cost 3.56 blocks/record because 6-field maps split at keyword hash
  collisions; that is the 1.64x overhead. Inlining sub-kilobyte maps or using
  16-byte hashes would cut both block count and overhead.

## Page-size experiment

A page is a subtree cut at depth d below the root: d=0 is one block per trie node,
d=1 is one giant block, intermediate d packs a subtree into one block. Page bytes =
sum of node bytes minus 28 per internal edge (the 32-byte hash is replaced by a
4-byte length). `dclj.pages` simulates every cut on the same three workloads.

| workload | d | pages | page size | cold requests | cold bytes | update bytes | write amplification | storage vs flat |
|---|---|---|---|---|---|---|---|---|
| map-262k | 0 | 62,654 | 149 B | 62,654 | 9.33 MB | 3,487 B | 1.0x | 1.45x |
| map-262k | 2 | 32 | 237 kB | 34 | 7.58 MB | 236.6 kB | 68x | 1.18x |
| map-262k | 3 | 1,024 | 7.4 kB | 1,058 | 7.60 MB | 9,530 B | 2.7x | 1.18x |
| records-50k | 0 | 177,925 | 110 B | 177,925 | 19.60 MB | 3,589 B | 1.0x | 1.64x |
| records-50k | 2 | 32 | 457 kB | 34 | 14.62 MB | 447.6 kB | 125x | 1.22x |
| records-50k | 3 | 1,024 | 14.3 kB | 1,058 | 14.65 MB | 19,070 B | 5.3x | 1.22x |
| vector-1M | 0 | 32,260 | 345 B | 32,260 | 11.13 MB | 3,543 B | 1.0x | 1.24x |
| vector-1M | 2 | 31 | 330 kB | 34 | 10.23 MB | 336.2 kB | 95x | 1.14x |
| vector-1M | 3 | 977 | 10.5 kB | 1,011 | 10.25 MB | 12,629 B | 3.6x | 1.14x |

Cost model: `cost(d) = cold + N*update + k*(cold_req + N*upd_req)` against a
monolithic resend `flat*(1+N) + k*(1+N)`, with k = bytes one request is worth and
N = updates per cold fetch. Sweep k in {1, 10, 100} kB and N in {1..1000}; see
`out/pages.html`.

- **Per-node blocks never win.** Inlining a child trades 28 bytes of storage
  (32-byte hash minus 4-byte length) for one request. Per-node blocks only pay when
  a request costs less than ~28 bytes of transfer, which at 100 Gbps means ~450M
  requests/s. For all three workloads the break-even k is 28.0-28.2 bytes.
- **The optimum is bimodal:** ~240-460 kB pages (34 cold requests, 68-125x write
  amplification) for read-mostly or expensive-request settings, or 7-14 kB pages
  (about 1,000 requests, 3-5x amplification) for write-heavy or cheap-request
  settings. The switch is at roughly `N = 2.4-4.5` updates per kB of k.
- **Paging also cuts storage:** map 1.45x -> 1.18x, records 1.64x -> 1.22x,
  vector 1.24x -> 1.14x, because hashes disappear from internal edges.
- **The depth ladder is quantized 32x per level** (237 kB -> 7.4 kB -> 260 B), so
  20-80 kB pages are unreachable. In a middle regime (k=10 kB, N=30) a 32 kB page
  would beat both endpoints by ~15%. Next refinement: pack by byte target, not by
  depth.

## Byte-target packing

Two variants, both on the exported graph (`out/graph-*.tsv`).

**Uniform packing** (`pack.py` -> `out/pack.csv`): a page is a subtree of at most T
bytes, recursively, so every level is paged. This is **worse** than the depth cut.
At the same page count it roughly doubles the update cost, because an update now
resends one page per level. Map at T=8.2 kB: 1,076 pages and 16.6 kB per update
(4.8x amplification), against the depth cut's 1,024 pages and 9.5 kB (2.7x). Across
the sweep the best uniform point is 0.69-1.04x of the best depth cut: marginally
better only when it lands in the 100-130 kB gap, usually much worse.

**One-level merge** (`merge.py` -> `out/merge.csv`): keep the cut at depth d and
group m adjacent subtrees at that level into one page, with a 36-byte directory
entry (hash + length) per child. m=1 is the plain depth cut. This is the byte-target
version that actually fills the 20-80 kB gap:

| workload | best at k=10 kB, N=30 | page size | pages | update bytes | vs m=1 |
|---|---|---|---|---|---|
| map-262k | d=3, m=8 | 59.4 kB | 128 | 29.8 kB (8.5x) | **1.30x better** |
| records-50k | d=3, m=4 | 57.2 kB | 256 | 56.1 kB (15.6x) | **1.32x better** |
| vector-1M | d=3, m=4 | 41.9 kB | 245 | 44.2 kB (12.5x) | **1.38x better** |

The gain is regime-dependent and never negative: m=1 wins when requests are cheap
and updates frequent (7-15 kB pages), m=2-4 at d=2 wins when requests are expensive
and updates rare (0.2-1 MB pages), and 30-60 kB pages win in the middle.

One-level merge dominates both alternatives in every (k, N) cell: 1.03-1.58x better
than the best uniform packing, and 1.00-1.38x better than the plain depth cut, never
worse. The structural principle is that **pages should exist at exactly one level**:
every extra paged level multiplies write cost by the tree depth, which is why
B-tree-style uniform paging loses here even though it can fill the page-size gap.

## Caveats

- Synthetic but realistic shapes: flat maps, nested documents, vectors, deep trees.
- Bytes only, single JVM, no network. Each block is one Interest/Data exchange, so
  `changed_blocks` is also the message count.
- 1M-element vectors and 262k maps are built from `range`, which is a best case for
  value regularity; the 50k records case is the more honest document workload.
- Merged pages (m>1) are addressed as a unit: a child inside a page is reached via
  the page directory, so independent addressability and cross-peer dedup drop from
  subtree to page granularity. The 1.0-1.4x gain does not pay for that loss; m=1
  keeps every subtree addressable by its own hash.
