#!/usr/bin/env bash
# Two-writer merge demo: w1 and w2 update the same seed map concurrently
# (disjoint keys, plus one conflicting update on :k5000), and a reader polls
# both heads, verifies everything, merges deterministically (w2 wins on
# conflict), checks both probes against the merged map, and reports how many
# new blocks the merge itself produced. Logs: merge-w1.log, merge-w2.log,
# merge-reader.log.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NDND="${NDND:-$HOME/Documents/ndn-ice/bin/ndnd}"
T1="unix://$ROOT/dclj-ndnd.sock"

cd "$ROOT"

# fresh forwarder (killing the previous writers would otherwise take fw1 down)
"$ROOT/run.sh" >/dev/null 2>&1 || true
sleep 1
lsof -nP -iUDP:17375 -t 2>/dev/null | xargs -r kill 2>/dev/null || true
lsof -nP -iUDP:17376 -t 2>/dev/null | xargs -r kill 2>/dev/null || true
sleep 0.3

# per-writer routes
env NDN_CLIENT_TRANSPORT="$T1" "$NDND" fw route-add \
  prefix=/dclj-sync/w1 face=udp4://127.0.0.1:17375 >/dev/null 2>&1 || true
env NDN_CLIENT_TRANSPORT="$T1" "$NDND" fw route-add \
  prefix=/dclj-sync/w2 face=udp4://127.0.0.1:17376 >/dev/null 2>&1 || true

rm -f "$ROOT"/merge-w1.log "$ROOT"/merge-w2.log "$ROOT"/merge-reader.log

python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/merge-w1.log" \
  clojure -J-Xmx6g -J-Djava.net.preferIPv4Stack=true -M -m dclj.sync writer w1 17375
python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/merge-w2.log" \
  clojure -J-Xmx6g -J-Djava.net.preferIPv4Stack=true -M -m dclj.sync writer w2 17376

for _ in $(seq 1 200); do
  grep -q "seed map" "$ROOT/merge-w1.log" 2>/dev/null \
    && grep -q "seed map" "$ROOT/merge-w2.log" 2>/dev/null && break
  sleep 0.3
done

python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/merge-reader.log" \
  clojure -J-Xmx4g -J-Djava.net.preferIPv4Stack=true -M -m dclj.sync reader 16364

echo "two-writer merge demo started; logs: merge-w1.log, merge-w2.log, merge-reader.log"
echo "watch: tail -f merge-w1.log merge-w2.log merge-reader.log"
