#!/usr/bin/env bash
# GC demo: a writer applies 8 updates to the SAME key (each supersedes the
# previous path) with retention K=2: after every overflow it mark-and-sweeps
# its block store against the retained roots and advertises min-retained in
# the head (field 0xA6). Reader A stays current and applies every version;
# reader B pauses after v2 and wakes when the window has advanced past it,
# detects staleness from the head, and re-anchors from the latest head.
# Both readers run local cache GC after every apply. Logs: gc-w.log,
# gc-ra.log, gc-rb.log.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NDND="${NDND:-$HOME/Documents/ndn-ice/bin/ndnd}"
T1="unix://$ROOT/dclj-ndnd.sock"

cd "$ROOT"

# fresh forwarder + writers
"$ROOT/run.sh" >/dev/null 2>&1 || true
sleep 1
lsof -nP -iUDP:17375 -t 2>/dev/null | xargs -r kill 2>/dev/null || true
sleep 0.3

env NDN_CLIENT_TRANSPORT="$T1" "$NDND" fw route-add \
  prefix=/dclj-sync/w1 face=udp4://127.0.0.1:17375 >/dev/null 2>&1 || true

rm -f "$ROOT"/gc-w.log "$ROOT"/gc-ra.log "$ROOT"/gc-rb.log

python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/gc-w.log" \
  clojure -J-Xmx6g -J-Djava.net.preferIPv4Stack=true -M -m dclj.sync writer w1 17375 2

for _ in $(seq 1 200); do
  grep -q "seed map" "$ROOT/gc-w.log" 2>/dev/null && break
  sleep 0.3
done

python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/gc-ra.log" \
  clojure -J-Xmx4g -J-Djava.net.preferIPv4Stack=true -M -m dclj.sync reader 16364 w1
python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/gc-rb.log" \
  clojure -J-Xmx4g -J-Djava.net.preferIPv4Stack=true -M -m dclj.sync reader 16364 w1 2

echo "GC demo started; logs: gc-w.log, gc-ra.log, gc-rb.log"
echo "watch: tail -f gc-w.log gc-ra.log gc-rb.log"
