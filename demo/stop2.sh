#!/usr/bin/env bash
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"
if [ -f ndnd2.pid ]; then
  kill "$(cat ndnd2.pid)" >/dev/null 2>&1 || true
  rm -f ndnd2.pid
fi
# strays on fw2's ports
lsof -nP -iUDP:26364 -t 2>/dev/null | xargs -r kill 2>/dev/null || true
rm -f ndnd2.sock
echo "fw2 stopped"
