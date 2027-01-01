# GC demo (`demo/gc.sh`)

Content-addressed blocks and versioned heads make garbage collection a
question of *liveness*: which blocks are still reachable from an
application root, and which roots does the application still stand behind?

The mechanism built here has three parts:

1. **Mark-and-sweep on the writer.** The writer retains the last K version
   heads (here K = 2) as roots. After each update, if the window
   overflows, it walks every retained root through its block graph (the
   same decoder walk the reader uses to rebuild values), unions the
   reachable sets, and drops everything else from its serving store.
2. **The retention window is advertised.** The signed head carries a
   `min-retained` version field (0xA6). A reader whose seen version is
   below the window knows its old roots are dead and re-anchors from the
   latest head instead of chasing blocks that are gone. The latest head
   always keeps its own DAG live, so re-anchoring never fails.
3. **Readers sweep their own caches.** After every apply, a reader walks
   its block cache from the new root and drops what is unreachable, so its
   cache stays at the size of the current DAG instead of accumulating one
   superseded path per version.

## Run and what it prints

`./demo/gc.sh` starts the writer (`dclj.sync writer w1 17375 2`, retention
2) with a schedule of 8 assocs to the same key, plus two readers:
A (always on) and B (pauses after v2, if it sees v2, then wakes when the
window has advanced). Logs: gc-w.log, gc-ra.log, gc-rb.log.

Writer, steady state (per update):

```
[w1] assoc :k5000 3  v3: +4 blocks / 2503 B  (published path)
[w1] GC sweep: freed 8 blocks / 5006 B; serving now 2379 blocks / 340876 B; roots retained v2..v3
[w1] assoc :k5000 4  v4: +4 blocks / 2503 B
[w1] GC sweep: freed 4 blocks / 2503 B; serving now 2379 blocks / 340876 B; roots retained v3..v4
```

The first sweep frees the seed's superseded path plus v1's path (8 blocks);
from then on each sweep frees exactly one path (4 blocks / 2,503 B), and
the serving set plateaus at 2,379 blocks instead of growing by one path
per update.

Reader A: applies every version incrementally (+3 blocks / 2,464 B, 2,371
cache hits) and its local GC frees one superseded path per apply, keeping
its cache flat at 2,374 blocks.

Reader B: if its initial sync finishes after the window advanced (or after
its pause), the head field tells it:

```
[reader] STALE w1: at v0 while head is v4 (min-retained v3): re-anchoring from latest head
[reader] w1 v4: +3 blocks / 2464 B fetched (2371 cache hits), applied in 53 ms
```

Re-anchoring costs exactly the current path; the shared seed blocks are
still in the reader's cache.

## What is NOT solved

Liveness across nodes. With two writers and a merger, the merged head is
an application root living on a node the writers cannot observe; a window
that is safe for one deployment can starve a slow reader in another. That
is the case the paper leaves open: drop-dead coordination (leases, root
registration) on top of the retention window.
