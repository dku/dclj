#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NDND="${NDND:-$HOME/Documents/ndn-ice/bin/ndnd}"
TRANSPORT="unix://$ROOT/dclj-ndnd.sock"

"$ROOT/stop.sh" >/dev/null 2>&1 || true
cd "$ROOT"

# NDNd config carries this checkout's unix socket path (ndnd.yml is
# gitignored; generated from the checked-in template).
[ -f ndnd.yml ] || sed 's|__SOCKET__|'"$ROOT"'/dclj-ndnd.sock|' ndnd.yml.example > ndnd.yml

# NDNd must survive the spawning shell: Hermes's terminal session cleanup has
# been observed SIGTERM-ing session children (~2 min after the last command).
# Start it fully detached in its own session.
python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/ndnd.log" "$NDND" fw run ndnd.yml
pgrep -f "ndnd fw run ndnd.yml" | head -1 > ndnd.pid

for _ in $(seq 1 100); do
  [ -S "$ROOT/dclj-ndnd.sock" ] && break
  sleep 0.2
done
if [ ! -S "$ROOT/dclj-ndnd.sock" ]; then
  echo "NDNd did not create $ROOT/dclj-ndnd.sock" >&2
  tail -20 "$ROOT/ndnd.log" >&2 || true
  exit 1
fi

# dclj producer on /dclj over a UDP face.
python3 "$ROOT/demo/detach.py" "$ROOT" "$ROOT/producer.log" \
  clojure -J-Xmx6g -J-Djava.net.preferIPv4Stack=true -M -m dclj.serve
pgrep -f "dclj.serve" | head -1 > producer.pid

for _ in $(seq 1 150); do
  if lsof -nP -iUDP:17374 2>/dev/null | grep -q java; then
    break
  fi
  sleep 0.2
done

env NDN_CLIENT_TRANSPORT="$TRANSPORT" "$NDND" fw route-add \
  prefix=/dclj face=udp4://127.0.0.1:17374 >/dev/null 2>&1 || true

cat <<EOF
dclj transport up.

  forwarder:  $TRANSPORT  (udp/tcp 16364, ws 19697)
  producer:   udp4://127.0.0.1:17374, prefix /dclj
  reader:     clojure -J-Xmx4g -M -m dclj.consume

Logs: ndnd.log, producer.log
Stop: ./stop.sh
EOF
