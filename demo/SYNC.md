# dclj distributed instances demo (sync)

One writer and N readers share a Clojure map over the forwarder. The writer
manipulates the map (assoc, dissoc, inc); each update publishes only the
changed trie path plus a signed version head at `/dclj-sync/latest`. Readers
poll the head, apply new versions through a fetching decoder backed by a
local block cache, and verify a probe key after every update.

```
writer (dclj.sync writer, udp 17375)  -- serves /dclj-sync/b/<hash> blocks
   |                                    and the signed /dclj-sync/latest head
forwarder 1 (ndnd, udp 16364, route /dclj-sync -> writer)
   |
reader 1..N (dclj.sync reader [fw-port])  -- poll, verify, apply
```

## Run

```bash
./demo/sync.sh        # restarts fw1, starts writer + reader1; reader2 joins at +11 s
# logs: sync-writer.log, sync-reader1.log, sync-reader2.log
```

`sync.sh` always restarts forwarder 1 first: killing the previous writer
would otherwise take fw1 down (this NDNd build quits when a UDP face goes
down).

## Protocol

- Head `/dclj-sync/latest`: Ed25519-signed (ContentType 1026, FreshnessPeriod
  0 so the CS never serves it stale), fields: 0xA0 version, 0xA1 root hash,
  0xA2 key count, 0xA4/0xA5 probe key/value (inline encodings).
- Blocks `/dclj-sync/b/<hash>`: DigestSha256-signed, immutable, all versions
  served forever.
- Readers verify: the head signature via the writer's self-signed cert, every
  block by its name (SHA-256), and the probe after each version. The probe
  makes each apply self-checking without a shared script.

## Measured (seed map 10,000 entries = 2,375 blocks / 338,373 B)

| update | writer published | reader1 fetched over NDN |
|---|---|---|
| assoc :k5000 424242 | 4 blocks / 2,503 B | +3 blocks / 2,464 B, 2,371 cache hits |
| assoc :brand-new 123456 | 4 blocks / 2,526 B | +3 blocks / 2,487 B, 2,371 cache hits |
| dissoc :k7000 | 4 blocks / 2,293 B | +3 blocks / 2,254 B, 2,371 cache hits |
| inc :k2000 | 5 blocks / 2,416 B | +4 blocks / 2,377 B, 2,370 cache hits |

Initial sync: 2,374 blocks / 338,334 B in ~2 s (reader1, cold);
late joiner (reader2, joins after v3): full sync in ~1.5 s, then applies v4
with the same +4 blocks / 2,377 B. Per-update network traffic is ~2.4 kB
against a 338 kB flat resend, about 135x less, and each apply verifies the
whole chain in 44 to 152 ms. The writer's own publish accounting includes
the new root; the reader counts only the blocks below the root it did not
already hold.

## Two-writer merge (`demo/merge.sh`)

Two writers (w1 on 17375, w2 on 17376, each with its own prefix, key, and
cert) update the same seed map concurrently; a reader polls both heads
(`/dclj-sync/w1/latest`, `/dclj-sync/w2/latest`), verifies everything, and
merges. Merge semantics: incremental three-way against each writer's
previous state; a key changed in only one writer takes that side; changed
differently in both is a conflict, resolved in favor of w2.

| step | w1 | w2 | reader |
|---|---|---|---|
| seed | 2,375 blocks | 2,375 blocks | initial sync: both at v0, shared cache, merged = seed |
| v1 (concurrent) | :k5000 -> 424242 | :k5000 -> 888 | conflict detected, w2 wins |
| v2 (disjoint) | :k3000 -> 777 | :k7000 -> 999 | merged, no conflict |

Measured at the final merge: merged DAG = 2,375 blocks, **2 new blocks
beyond w1 ∪ w2** (the merge path from the divergence point to the root),
0 conflicts; each writer's update cost the reader +3 blocks / ~2.4 kB with
2,371 cache hits. When a conflict resolves to one writer's version, the
merged DAG needs 0 new blocks (it is that writer's DAG). Merging concurrent
updates therefore costs O(depth) new blocks, not O(changed keys): the
structure itself is the merge function.

Run: `./demo/merge.sh` (restarts fw1, starts w1, w2, and the reader; logs
merge-w1.log, merge-w2.log, merge-reader.log).

## Scope and next steps

Two writers with deterministic conflict resolution (w2 wins) is the
current limit. GC is demonstrated in `demo/gc.sh` (see `demo/GC.md`):
writer-side mark-and-sweep with a K-version retention window advertised in
the head, stale readers re-anchor from the latest head, readers sweep
their own caches. Open: richer conflict semantics, and cross-node liveness
(an application root held on a node other nodes cannot observe), which
needs drop-dead coordination (leases, root registration) on top of the
retention window.
