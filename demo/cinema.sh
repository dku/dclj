#!/usr/bin/env bash
# Choreographed two-writer merge demo for terminal recording.
# Runs the real merge demo (fw1 + two writers + merging reader) to
# completion, then replays the captured log lines as a paced story with
# stage banners (Interest spam and JVM noise filtered out).
#
#   record:  asciinema rec --overwrite -s "110x30" \
#              -c "bash demo/cinema.sh" demo/merge.cast
#   render:  agg --theme monokai --font-size 15 --speed 1.4 \
#              --cols 110 --rows 30 demo/merge.cast demo/merge.gif
set -uo pipefail

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}"
export PATH="$JAVA_HOME/bin:$PATH"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

B=$'\033[1;36m'   # cyan bold: banners
G=$'\033[1;32m'   # green bold: merge results
Y=$'\033[1;33m'   # yellow bold: conflicts + publishes
R=$'\033[0m'      # reset

say()    { printf '%b\n' "$1"; sleep 0.12; }
banner() { sleep 0.9; say "\n${B}────  $1  ────${R}"; sleep 0.4; }

say "${B}dclj/1 ── the data structure is the distribution protocol${R}"
say "two Clojure writers update the same 10,000-entry map over NDN;"
say "one reader verifies both signed histories and merges them."
say "(real forwarder, real Interest/Data, logs captured live)${R}"

# run the real demo to completion (forwarder + w1 + w2 + merging reader)
bash "$ROOT/demo/merge.sh" >/dev/null 2>&1
for _ in $(seq 1 600); do
  grep -q "all ops done" "$ROOT/merge-w1.log" 2>/dev/null \
    && grep -q "all ops done" "$ROOT/merge-w2.log" 2>/dev/null \
    && grep -q "2 new beyond w1 U w2" "$ROOT/merge-reader.log" 2>/dev/null \
    && break
  sleep 0.3
done

W1="$ROOT/merge-w1.log"; W2="$ROOT/merge-w2.log"; RD="$ROOT/merge-reader.log"

banner "STAGE 1 ── both writers seed the same map"
grep -hE "seed map|KeyName" "$W1" | while IFS= read -r l; do say "$l"; done
grep -hE "seed map|KeyName" "$W2" | while IFS= read -r l; do say "$l"; done

banner "STAGE 2 ── concurrent conflicting update: both write :k5000"
grep -h "assoc :k5000" "$W1" | while IFS= read -r l; do say "$Y$l$R"; done
grep -h "assoc :k5000" "$W2" | while IFS= read -r l; do say "$Y$l$R"; done

banner "STAGE 3 ── reader verifies heads and blocks, merges v0"
grep -E "trust w1|w1 initial sync" "$RD" | while IFS= read -r l; do say "$l"; done
grep -E "trust w2|w2 initial sync" "$RD" | while IFS= read -r l; do say "$l"; done
say "$G$(grep -m1 "0 conflicts" "$RD")$R"

banner "STAGE 4 ── the conflict resolves: deterministic, w2 wins"
grep -E "w1 v1:|w2 v1:" "$RD" | while IFS= read -r l; do say "$l"; done
say "$G$(grep "1 conflicts" "$RD")$R"
grep "conflict :k5000" "$RD" | while IFS= read -r l; do say "$Y$l$R"; done
grep "probe :k5000" "$RD" | while IFS= read -r l; do say "$l"; done

banner "STAGE 5 ── disjoint updates: the merge costs the path alone"
grep -h "assoc :k3000" "$W1" | while IFS= read -r l; do say "$Y$l$R"; done
grep -h "assoc :k7000" "$W2" | while IFS= read -r l; do say "$Y$l$R"; done
say "$G$(grep -m1 "2 new beyond w1 U w2" "$RD")$R"
grep "probe :k3000\|probe :k7000" "$RD" | while IFS= read -r l; do say "$l"; done

sleep 0.9
say "${B}──────────────────────────────────────────────────────${R}"
say "${G}the trie path is the delta ── the block names are the wire${R}"
say "one assoc: 4 blocks, 2.5 kB ── the other 2,371 are cache hits"
say "two writers: 2 new blocks beyond the union, one conflict, w2 wins"
say "${B}──────────────────────────────────────────────────────${R}"
sleep 1

# tear down: writers, reader, forwarder, producer
lsof -nP -iUDP:17375 -t 2>/dev/null | xargs kill 2>/dev/null
lsof -nP -iUDP:17376 -t 2>/dev/null | xargs kill 2>/dev/null
pkill -f "dclj.sync reader" 2>/dev/null
"$ROOT/stop.sh" >/dev/null 2>&1
exit 0
