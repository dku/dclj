#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NDND="${NDND:-$HOME/Documents/ndn-ice/bin/ndnd}"
T2="unix://$ROOT/ndnd2.sock"

"$ROOT/stop2.sh" >/dev/null 2>&1 || true
cd "$ROOT"

# NDNd config carries this checkout's unix socket path (ndnd2.yml is
# gitignored; generated from the checked-in template).
[ -f ndnd2.yml ] || sed 's|__SOCKET__|'"$ROOT"'/ndnd2.sock|' ndnd2.yml.example > ndnd2.yml

# forwarder 2, detached so it survives the spawning shell
python3 "$ROOT/detach.py" "$ROOT" "$ROOT/ndnd2.log" "$NDND" fw run ndnd2.yml
pgrep -f "ndnd fw run ndnd2.yml" | head -1 > ndnd2.pid

for _ in $(seq 1 100); do
  [ -S "$ROOT/ndnd2.sock" ] && break
  sleep 0.2
done
if [ ! -S "$ROOT/ndnd2.sock" ]; then
  echo "NDNd did not create $ROOT/ndnd2.sock" >&2
  tail -20 "$ROOT/ndnd2.log" >&2 || true
  exit 1
fi

# inter-forwarder link: UDP face from fw2 to fw1, then /dclj via that face
env NDN_CLIENT_TRANSPORT="$T2" "$NDND" fw face-create remote=udp4://127.0.0.1:16364 >/dev/null 2>&1 || true
FACE_ID="$(env NDN_CLIENT_TRANSPORT="$T2" "$NDND" fw face-list 2>/dev/null \
  | grep 'remote=udp4://127.0.0.1:16364' | head -1 \
  | sed -n 's/.*faceid=\([0-9][0-9]*\).*/\1/p')"
if [ -z "$FACE_ID" ]; then
  echo "face-create failed; face-list found no face to fw1" >&2
  exit 1
fi
env NDN_CLIENT_TRANSPORT="$T2" "$NDND" fw route-add prefix=/dclj "face=$FACE_ID" >/dev/null

echo "fw2 up: $T2 (udp/tcp 26364, ws 29697); /dclj -> face $FACE_ID (fw1 udp 16364)"
