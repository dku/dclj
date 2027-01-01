#!/usr/bin/env python3
"""Turn out/results.csv into a table and two SVG charts."""
import csv, math, html, os

HERE = os.path.dirname(os.path.abspath(__file__))
rows = list(csv.DictReader(open(os.path.join(HERE, "out", "results.csv"))))
for r in rows:
    for k in ("n", "blocks", "total", "flat", "changed_blocks", "changed_bytes"):
        r[k] = int(r[k])
    for k in ("sharing_ratio", "flat_ratio", "overhead", "depth"):
        r[k] = float(r[k])

sweep = sorted([r for r in rows if r["workload"].startswith("flat-map-") and r["op"] == "assoc"],
               key=lambda r: r["n"])
others = [r for r in rows if r["op"] != "assoc"]


def human(n):
    if n >= 1_000_000:
        return f"{n/1_000_000:.2f} MB"
    if n >= 1000:
        return f"{n/1000:.1f} kB"
    return f"{n} B"


def nice(n):
    return f"{n:,}"


# ---------------------------------------------------------------- markdown table
OPS = {"assoc": "", "insert-new": " (insert)", "dissoc": " (dissoc)",
       "assoc-in-one-field": " (one field)", "200-updates": " (200 updates)",
       "assoc-tail": " (tail)", "assoc-middle": " (middle)", "assoc-in-leaf": " (leaf)"}


def label(r):
    return r["workload"] + OPS.get(r["op"], " " + r["op"])


cols = ["Workload", "entries", "blocks", "structure", "changed", "changed bytes", "saved", "overhead"]
lines = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
for r in sweep + others:
    lines.append("| " + " | ".join([
        label(r),
        nice(r["n"]),
        nice(r["blocks"]),
        human(r["total"]),
        f'{r["changed_blocks"]} blk',
        human(r["changed_bytes"]),
        f'{r["flat_ratio"]:.0f}x' if r["flat_ratio"] >= 10 else f'{r["flat_ratio"]:.1f}x',
        f'{r["overhead"]:.2f}x',
    ]) + " |")
open(os.path.join(HERE, "out", "table.md"), "w").write("\n".join(lines) + "\n")

# ---------------------------------------------------------------- chart helpers
W, H = 900, 320
ML, MR, MT, MB = 64, 130, 26, 46


def panel(xs, ys, xdom, ydom, xlabel, ylabel, yticks, xticks, xticklabels, yticklabels):
    x0, x1 = math.log10(xdom[0]), math.log10(xdom[1])
    y0, y1 = math.log10(ydom[0]), math.log10(ydom[1])
    px = lambda x: ML + (math.log10(x) - x0) / (x1 - x0) * (W - ML - MR)
    py = lambda y: H - MB - (math.log10(y) - y0) / (y1 - y0) * (H - MT - MB)

    out = [f'<svg viewBox="0 0 {W} {H}" width="100%" role="img">']
    for t in yticks:
        y = py(t)
        out.append(f'<line x1="{ML}" y1="{y:.1f}" x2="{W-MR}" y2="{y:.1f}" stroke="var(--border)" stroke-width="1"/>')
        out.append(f'<text x="{ML-10}" y="{y+4:.1f}" text-anchor="end" font-size="11" fill="var(--muted-foreground)">{yticklabels[t]}</text>')
    for t in xticks:
        x = px(t)
        out.append(f'<line x1="{x:.1f}" y1="{MT}" x2="{x:.1f}" y2="{H-MB}" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="2 4"/>')
        out.append(f'<text x="{x:.1f}" y="{H-MB+18}" text-anchor="middle" font-size="11" fill="var(--muted-foreground)">{xticklabels[t]}</text>')
    out.append(f'<line x1="{ML}" y1="{H-MB}" x2="{W-MR}" y2="{H-MB}" stroke="var(--muted-foreground)" stroke-width="1"/>')
    out.append(f'<text x="{(ML+W-MR)/2:.0f}" y="{H-6}" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">{xlabel}</text>')
    out.append(f'<text transform="translate(16,{(MT+H-MB)/2:.0f}) rotate(-90)" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">{ylabel}</text>')
    return out, px, py


# ---------------------------------------------------------------- panel 1: saved
out, px, py = panel(None, None, (4, 1_000_000), (1, 100000),
                    "entries in the value (log)", "bytes saved per update vs resending it all",
                    [1, 10, 100, 1000, 10000, 100000],
                    [10, 100, 1000, 10000, 100000, 1_000_000],
                    {10: "10", 100: "100", 1000: "1k", 10000: "10k", 100000: "100k", 1000000: "1M"},
                    {1: "1x", 10: "10x", 100: "100x", 1000: "1,000x", 10000: "10,000x", 100000: "100,000x"})
# break-even and 10x guides
for val, lab in ((1, "break-even"), (10, "10x")):
    y = py(val)
    out.append(f'<line x1="{ML}" y1="{y:.1f}" x2="{W-MR}" y2="{y:.1f}" stroke="var(--destructive, #ef4444)" stroke-width="1" stroke-dasharray="5 4" opacity="0.55"/>')
    out.append(f'<text x="{W-MR+6}" y="{y+4:.1f}" font-size="10" fill="var(--muted-foreground)">{lab}</text>')

pts = " ".join(f"{px(r['n']):.1f},{py(min(max(r['flat_ratio'],1.0),100000.0)):.1f}" for r in sweep)
out.append(f'<polyline points="{pts}" fill="none" stroke="var(--accent)" stroke-width="2.2"/>')
for r in sweep:
    out.append(f'<circle cx="{px(r["n"]):.1f}" cy="{py(max(r["flat_ratio"],1.0)):.1f}" r="3" fill="var(--accent)"/>')

def short(r):
    w, op = r["workload"], r["op"]
    if w.startswith("records-50k-batch"):
        return "200 updates"
    if w == "records-50k":
        return "records, one field"
    if w == "vector-1M":
        return "vector, " + ("tail" if op == "assoc-tail" else "middle")
    if w == "nested-tree":
        return "nested tree, one leaf"
    if w == "flat-map-100k":
        return "map 100k, " + ("insert" if op == "insert-new" else "dissoc")
    return w


labelled = []
for r in others:
    y = max(r["flat_ratio"], 1.0)
    out.append(f'<circle cx="{px(r["n"]):.1f}" cy="{py(y):.1f}" r="4" fill="var(--foreground)" opacity="0.85"/>')
    labelled.append((px(r["n"]), py(y), short(r)))

labelled.sort(key=lambda t: t[1])
offsets = [(-8, -10), (8, -10), (-8, 18), (8, 18), (8, 30), (-8, 30)]
for i, (x, y, name) in enumerate(labelled):
    dx, dy = offsets[i % len(offsets)]
    out.append(f'<text x="{x+dx:.1f}" y="{y+dy:.1f}" text-anchor="{"end" if dx<0 else "start"}" font-size="10" fill="var(--foreground)">{html.escape(name)}</text>')
out.append("</svg>")
chart1 = "\n".join(out)

# ---------------------------------------------------------------- panel 2: overhead
out, px, py = panel(None, None, (4, 1_000_000), (1, 2.0),
                    "entries in the value (log)", "stored bytes / serialised value",
                    [1.0, 1.25, 1.5, 1.75, 2.0],
                    [10, 100, 1000, 10000, 100000, 1_000_000],
                    {10: "10", 100: "100", 1000: "1k", 10000: "10k", 100000: "100k", 1000000: "1M"},
                    {1.0: "1.00x", 1.25: "1.25x", 1.5: "1.50x", 1.75: "1.75x", 2.0: "2.00x"})
pts = " ".join(f"{px(r['n']):.1f},{py(min(max(r['overhead'],1.0),2.0)):.1f}" for r in sweep)
out.append(f'<polyline points="{pts}" fill="none" stroke="var(--accent)" stroke-width="2.2"/>')
for r in sweep:
    out.append(f'<circle cx="{px(r["n"]):.1f}" cy="{py(min(max(r["overhead"],1.0),2.0)):.1f}" r="3" fill="var(--accent)"/>')
y = py(1.0)
out.append(f'<line x1="{ML}" y1="{y:.1f}" x2="{W-MR}" y2="{y:.1f}" stroke="var(--muted-foreground)" stroke-width="1" stroke-dasharray="5 4" opacity="0.6"/>')
out.append(f'<text x="{W-MR+6}" y="{y+4:.1f}" font-size="10" fill="var(--muted-foreground)">no overhead</text>')
out.append("</svg>")
chart2 = "\n".join(out)

# ---------------------------------------------------------------- html
headline = [r for r in rows if r["workload"] in
            ("flat-map-262144", "flat-map-100k", "records-50k", "records-50k-batch200",
             "vector-1M", "nested-tree") and r["op"] in ("assoc", "insert-new", "200-updates",
                                                          "assoc-in-one-field", "assoc-tail",
                                                          "assoc-middle", "assoc-in-leaf")]
hl_rows = "".join(
    "<tr>"
    + "".join(f"<td>{html.escape(str(v))}</td>" for v in (
        r["workload"], nice(r["n"]), human(r["total"]),
        f'{r["changed_blocks"]}', human(r["changed_bytes"]),
        f'{r["flat_ratio"]:.0f}x' if r["flat_ratio"] >= 10 else f'{r["flat_ratio"]:.1f}x',
        f'{r["overhead"]:.2f}x'))
    + "</tr>"
    for r in headline)

html_doc = f"""<!doctype html>
<html><head><meta charset="utf-8">
<style>
  body {{ margin:0; font-family: var(--font-sans, system-ui, sans-serif); color: var(--foreground); background: transparent; }}
  h3 {{ font-size: 15px; font-weight: 600; margin: 0 0 2px; }}
  p  {{ font-size: 12px; color: var(--muted-foreground); margin: 0 0 14px; }}
  .panel {{ margin-bottom: 22px; }}
  table {{ border-collapse: collapse; font-size: 12px; width: 100%; margin-top: 6px; }}
  th, td {{ text-align: right; padding: 5px 8px; border-bottom: 1px solid var(--border); }}
  th:first-child, td:first-child {{ text-align: left; }}
  th {{ color: var(--muted-foreground); font-weight: 500; }}
  .legend {{ font-size: 11px; color: var(--muted-foreground); margin-top: 4px; }}
</style></head>
<body>
  <div class="panel">
    <h3>One update, structural sync vs. whole-value resend</h3>
    <p>Every point is one changed key in a persistent map or vector, addressed by SHA-256 at trie-node granularity. Above the dotted line the network transfer is smaller than resending the value.</p>
    {chart1}
  </div>
  <div class="panel">
    <h3>Storage and manifest overhead</h3>
    <p>Sum of all block bytes, including 32-byte child hashes, divided by a flat canonical serialisation of the same value.</p>
    {chart2}
  </div>
  <table>
    <tr><th>workload</th><th>entries</th><th>structure</th><th>changed blocks</th><th>changed bytes</th><th>saved</th><th>overhead</th></tr>
    {hl_rows}
  </table>
</body></html>"""
open(os.path.join(HERE, "out", "sharing.html"), "w").write(html_doc)

print(open(os.path.join(HERE, "out", "table.md")).read())
print("wrote out/sharing.html")
