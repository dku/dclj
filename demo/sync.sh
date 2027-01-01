#!/usr/bin/env bash
# Distributed-instances demo: one writer and two readers share a Clojure map
# over the fw1 forwarder. The writer applies 4 updates (assoc x2, dissoc,
# inc) on a schedule; reader1 syncs from v0 and applies each update; reader2
# joins late (~11 s in) and syncs from wherever the writer is. Logs land in
# sync-writer.log, sync-reader1.log, sync-reader2.log.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NDND="${NDND:-$HOME/Documents/ndn-ice/bin/ndnd}"
T1="unix://$ROOT/dclj-ndnd.sock"

cd "$ROOT"

# forwarder 1 must be fresh: killing the previous writer would otherwise take
# it down (this NDNd build quits when a UDP face goes down). run.sh restarts
# fw1 and the dclj demo producer cleanly.
"$ROOT/run.sh" >/dev/null 2>&1 || true
sleep 1

# kill any straggler sync writer from a previous run (fw1 is already fresh)
lsof -nP -iUDP:17375 -t 2>/dev/null | xargs -r kill 2>/dev/null || true
sleep 0.3

# route /dclj-sync to the writer's UDP face
env NDN_CLIENT_TRANSPORT="$T1" "$NDND" fw route-add \
  prefix=/dclj-sync face=udp4://127.0.0.1:17375 >/dev/null 2>&1 || true

# fresh logs
rm -f "$ROOT"/sync-writer.log "$ROOT"/sync-reader1.log "$ROOT"/sync-reader2.log

# writer
python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/sync-writer.log" \
  clojure -J-Xmx6g -J-Djava.net.preferIPv4Stack=true -M -m dclj.sync writer

for _ in $(seq 1 200); do
  grep -q "seed map" "$ROOT/sync-writer.log" 2>/dev/null && break
  sleep 0.3
done
grep -q "seed map" "$ROOT/sync-writer.log" || { echo "writer did not start"; tail -5 "$ROOT/sync-writer.log"; exit 1; }

# reader 1 (syncs from v0)
python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/sync-reader1.log" \
  clojure -J-Xmx4g -J-Djava.net.preferIPv4Stack=true -M -m dclj.sync reader 16364

# reader 2 joins late
(
  sleep 11
  python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/sync-reader2.log" \
    clojure -J-Xmx4g -J-Djava.net.preferIPv4Stack=true -M -m dclj.sync reader 16364
) &

echo "sync demo started: writer + reader1 now; reader2 joins in 11 s; logs in sync-{writer,reader1,reader2}.log"
echo "watch: tail -f sync-writer.log sync-reader1.log sync-reader2.log"
