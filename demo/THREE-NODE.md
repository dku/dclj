# dclj three-node demo

Publisher, two forwarders, and an NDNts browser reader. One key read
(`:k200000`) travels browser → forwarder 2 → forwarder 1 → publisher and
back, with the full verification chain: Ed25519 head via certificate, FLIC
index walk with per-child ImplicitDigest checks, page digest + decode, and
the root-to-page membership walk.

```
browser (NDNts, ws://127.0.0.1:29697)
   |
forwarder 2 (ndnd, udp/tcp 26364, ws 29697, unix demo/ndnd2.sock)
   |  UDP face, /dclj route
forwarder 1 (ndnd, udp/tcp 16364, ws 19697, unix dclj-ndnd.sock)
   |  UDP face, /dclj route
publisher (dclj.serve, udp 17374; FLIC index built with the Go flic-put)
```

## Run

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH="$JAVA_HOME/bin:$PATH"
./run.sh              # forwarder 1 + publisher (detached)
./demo/start2.sh      # forwarder 2 + inter-forwarder link
# reader page (one-time): python3 -m http.server 18083 -d demo/reader/public
open http://127.0.0.1:18083/          # click "Read :k200000"
```

Cold vs warm: restart both forwarders (`./run.sh && ./demo/start2.sh`) for an
empty content store, then read once (cold, reaches the publisher) and again
(warm, served from forwarder 2's CS). The page shows Interests / bytes / ms
per run; `ndnd fw cs-info` on each forwarder shows hit/miss counters, and
`grep -c '>I' producer.log` shows how many Interests reached the publisher.

Rebuild the reader after changing `demo/reader/src/main.js`:

```bash
cd demo/reader && npx esbuild src/main.js --bundle --format=esm --outfile=public/bundle.js
```

## Measured (2026-12-31)

| mode | path | Interests | bytes | ms | publisher Interests |
|---|---|---|---|---|---|
| cold | browser → fw2 → fw1 → publisher | 14 | 60,421 | 41 | +14 |
| one-hop warm | browser → fw2 → fw1 CS | 14 | 60,421 | 15 | +0 |
| warm | browser → fw2 CS | 14 | 60,421 | 34 | +0 |

After cold + warm: fw2 CS `17 entries, 15 hits, 18 misses`; fw1 CS
`16 entries, 0 hits, 17 misses` (every cold Interest passed through fw1 to
the publisher). 14 Interests / 60,421 bytes is the whole read: head, cert,
8 FLIC objects, page, and 3 membership blocks, against 1,058 blocks and
7,654,170 bytes for the full value (125x fewer bytes, 76x fewer packets).
The one-hop and warm numbers are localhost latencies (single-digit ms per
hop); the semantics are the point: cache hits never reach the publisher.

## Notes and pitfalls

- Both forwarders must be restarted TOGETHER: this NDNd build quits its
  management thread (and with it the whole forwarder) when a UDP face goes
  down, so killing forwarder 2 while forwarder 1 is up takes forwarder 1
  with it. `./run.sh` then `./demo/start2.sh` is the safe order.
- The one-hop measurement needs forwarder 1's CS primed without any face
  churn: prime it via `clojure -J-Xmx4g -M -m dclj.consume` (direct to
  forwarder 1), then start forwarder 2 fresh and read immediately from the
  browser.
- This NDNts version's `Component.from` is the URI parser
  (`"<type>=<%XX…>"`), not a byte-array constructor; typed name components
  (the FLIC segment and digest components) are built as `Component.from("50=%01")`.
- The page's inline scalars (SPEC.md 3.1) are raw tag+payload, not
  TLV-wrapped; the reader's `parseInlineScalar` handles tags 0-3, 5-7.
- The demo key's placement values are fixed constants in `main.js`
  (hasheq `0x135b81e9`, bit-reversed `0x9781dac8` for `:k200000`), computed
  in Clojure; a JS Murmur3 port would make them dynamic.
