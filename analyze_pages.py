#!/usr/bin/env python3
"""Page-size design space: cost(d) = cold + N*update + k*(cold_req + N*upd_req),
   compared with resending the whole value N+1 times."""
import csv, os, math, html

HERE = os.path.dirname(os.path.abspath(__file__))
rows = list(csv.DictReader(open(os.path.join(HERE, "out", "pages.csv"))))
for r in rows:
    for c in ("d", "maxdepth", "pages", "loose", "cold-req", "cold-bytes",
              "upd-req", "upd-bytes", "flat", "changed-blocks"):
        r[c] = int(r[c])
    r["storage"] = r["cold-bytes"]

by_wl = {}
for r in rows:
    by_wl.setdefault(r["workload"], []).append(r)
for wl in by_wl:
    by_wl[wl].sort(key=lambda r: r["d"])

KS = [1_000, 10_000, 100_000]
NS = [1, 3, 10, 30, 100, 1000]


def cost(r, N, k):
    return r["cold-bytes"] + N * r["upd-bytes"] + k * (r["cold-req"] + N * r["upd-req"])


def mono(r, N, k):
    return r["flat"] * (1 + N) + k * (1 + N)


def human(n):
    if n >= 1e9: return f"{n/1e9:.2f} GB"
    if n >= 1e6: return f"{n/1e6:.2f} MB"
    if n >= 1e3: return f"{n/1e3:.1f} kB"
    return f"{n:.0f} B"


# ---------------------------------------------------------------- optimum table
print("Best cut depth d (cost vs monolithic) for each workload, k, N")
print()
hdr = f"{'workload':12} {'k':>8}  " + "  ".join(f"{'N='+str(N):>18}" for N in NS)
print(hdr)
for wl, rs in by_wl.items():
    for k in KS:
        cells = []
        for N in NS:
            best = min(rs, key=lambda r: cost(r, N, k) / mono(r, N, k))
            ratio = cost(best, N, k) / mono(best, N, k)
            cells.append(f"d={best['d']} " + (f"{1/ratio:.0f}x smaller" if ratio < 1 else f"{ratio:.1f}x worse"))
        print(f"{wl:12} {human(k):>8}  " + "  ".join(f"{c:>18}" for c in cells))
    print()

print("Pages and page size at the interesting depths")
for wl, rs in by_wl.items():
    print(f"  {wl}:")
    for r in rs:
        if r["pages"]:
            print(f"    d={r['d']:2} pages={r['pages']:6} avg={human(r['cold-bytes']/r['pages']):>8} "
                  f"cold_req={r['cold-req']:6} cold={human(r['cold-bytes']):>8} "
                  f"upd_req={r['upd-req']:2} upd={human(r['upd-bytes']):>8}")
    print()

# ---------------------------------------------------------------- chart
W, H = 900, 300
ML, MR, MT, MB = 70, 150, 28, 46
MAXD = 4


def panel(wl):
    rs = [r for r in by_wl[wl] if r["d"] <= MAXD]
    vals = []
    for k in KS:
        for r in rs:
            vals.append(cost(r, 10, k) / mono(r, 10, k))
    lo, hi = math.log10(1e-4), math.log10(1e3)

    def px(d): return ML + (d / MAXD) * (W - ML - MR)
    def py(v): return H - MB - (math.log10(v) - lo) / (hi - lo) * (H - MT - MB)

    out = [f'<svg viewBox="0 0 {W} {H}" width="100%">']
    for t in [0.0001, 0.001, 0.01, 0.1, 1, 10, 100, 1000]:
        if not (lo <= math.log10(t) <= hi):
            continue
        y = py(t)
        out.append(f'<line x1="{ML}" y1="{y:.1f}" x2="{W-MR}" y2="{y:.1f}" stroke="var(--border)" stroke-width="1"/>')
        out.append(f'<text x="{ML-10}" y="{y+4:.1f}" text-anchor="end" font-size="11" fill="var(--muted-foreground)">{t:g}x</text>')
    for d in range(MAXD + 1):
        x = px(d)
        out.append(f'<text x="{x:.1f}" y="{H-MB+18}" text-anchor="middle" font-size="11" fill="var(--muted-foreground)">{d}</text>')
    out.append(f'<text x="{(ML+W-MR)/2:.0f}" y="{H-6}" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">cut depth d (0 = one block per node, larger = bigger subtrees per block)</text>')
    out.append(f'<text transform="translate(18,{(MT+H-MB)/2:.0f}) rotate(-90)" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">total cost vs resend, N=10</text>')
    y = py(1.0)
    out.append(f'<line x1="{ML}" y1="{y:.1f}" x2="{W-MR}" y2="{y:.1f}" stroke="var(--destructive, #ef4444)" stroke-width="1" stroke-dasharray="5 4" opacity="0.7"/>')
    out.append(f'<text x="{W-MR+6}" y="{y+4:.1f}" font-size="10" fill="var(--muted-foreground)">break-even</text>')

    colors = ["var(--accent)", "#7c3aed", "var(--foreground)"]
    for k, col in zip(KS, colors):
        pts = " ".join(f"{px(r['d']):.1f},{py(cost(r,10,k)/mono(r,10,k)):.1f}" for r in rs)
        out.append(f'<polyline points="{pts}" fill="none" stroke="{col}" stroke-width="2.2"/>')
        for r in rs:
            out.append(f'<circle cx="{px(r["d"]):.1f}" cy="{py(cost(r,10,k)/mono(r,10,k)):.1f}" r="3" fill="{col}"/>')

    out.append("</svg>")
    return "\n".join(out)


LEGEND = ('<div class="legend">'
          '<span style="color:var(--accent)">&#9632; k=1 kB</span> '
          '<span style="color:#7c3aed">&#9632; k=10 kB</span> '
          '<span style="color:var(--foreground)">&#9632; k=100 kB</span>'
          ' &nbsp; (k = bytes one request is worth; N = 10 updates per cold fetch)</div>')

panels = "\n".join(
    f'<div class="panel"><h4>{wl}</h4>{panel(wl)}{LEGEND}</div>' for wl in by_wl
)

# ---------------------------------------------------------------- table html
tbl = ["<table><tr><th>workload</th><th>k</th>" + "".join(f"<th>N={N}</th>" for N in NS) + "</tr>"]
for wl, rs in by_wl.items():
    for k in KS:
        cells = []
        for N in NS:
            best = min(rs, key=lambda r: cost(r, N, k) / mono(r, N, k))
            ratio = cost(best, N, k) / mono(best, N, k)
            cls = "good" if ratio < 1 else "bad"
            cells.append(f'<td class="{cls}">d={best["d"]} · ' + (f"{1/ratio:.0f}x smaller" if ratio < 1 else f"{ratio:.1f}x worse") + "</td>")
        tbl.append(f"<tr><td>{wl}</td><td>{human(k)}</td>" + "".join(cells) + "</tr>")
tbl.append("</table>")

html_doc = f"""<!doctype html>
<html><head><meta charset="utf-8">
<style>
  body {{ margin:0; font-family: var(--font-sans, system-ui, sans-serif); color: var(--foreground); background:transparent; }}
  h3 {{ font-size:15px; font-weight:600; margin:0 0 2px; }}
  h4 {{ font-size:13px; font-weight:600; margin:14px 0 0; }}
  p  {{ font-size:12px; color:var(--muted-foreground); margin:0 0 10px; }}
  table {{ border-collapse:collapse; font-size:12px; width:100%; margin-top:10px; }}
  th, td {{ padding:5px 8px; border-bottom:1px solid var(--border); text-align:right; }}
  th:first-child, td:first-child {{ text-align:left; }}
  th {{ color:var(--muted-foreground); font-weight:500; }}
  .legend {{ font-size:11px; color:var(--muted-foreground); margin:2px 0 8px; }}
  .legend span {{ margin-right:10px; }}
  .good {{ color: #16a34a; }}
  .bad {{ color: #dc2626; }}
</style></head>
<body>
  <h3>Which block size wins, as a function of request cost and update frequency</h3>
  <p>d is the cut depth below the root: d=0 is one block per trie node, d=1 is one giant block, intermediate d packs a subtree into one block. k is how many bytes one Interest/Data exchange is worth. N is updates per cold fetch. Lower is better; below 1.0 beats resending the value.</p>
  {panels}
  {''.join(tbl)}
</body></html>"""
open(os.path.join(HERE, "out", "pages.html"), "w").write(html_doc)
print("wrote out/pages.html")
