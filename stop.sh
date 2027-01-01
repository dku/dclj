#!/usr/bin/env bash
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"
for f in ndnd.pid producer.pid; do
  if [ -f "$f" ]; then
    kill "$(cat "$f")" >/dev/null 2>&1 || true
    rm -f "$f"
  fi
done
sleep 0.3
# also kill any strays on our ports
lsof -nP -iUDP:17374 -t 2>/dev/null | xargs -r kill 2>/dev/null || true
rm -f dclj-ndnd.sock
echo stopped
