#!/usr/bin/env python3
"""Chart: cost vs page size for the one-level merge sweep (k=10 kB, N=30)."""
import csv, os, math, html

HERE = os.path.dirname(os.path.abspath(__file__))
rows = list(csv.DictReader(open(os.path.join(HERE, "out", "merge.csv"))))
for r in rows:
    for c in ("maxdepth", "d", "m", "pages", "loose", "cold-req", "cold-bytes",
              "upd-req", "upd-bytes", "flat"):
        r[c] = int(r[c])
    r["mean"] = float(r["mean"])
    r["storage"] = r["cold-bytes"]

K, N = 10_000, 30


def cost(r):
    return r["cold-bytes"] + N * r["upd-bytes"] + K * (r["cold-req"] + N * r["upd-req"])


def mono(r):
    return r["flat"] * (1 + N) + K * (1 + N)


def human(n):
    if n >= 1e9: return f"{n/1e9:.1f} GB"
    if n >= 1e6: return f"{n/1e6:.1f} MB"
    if n >= 1e3: return f"{n/1e3:.0f} kB"
    return f"{n:.0f} B"


W, H = 900, 290
ML, MR, MT, MB = 70, 140, 26, 48
X0, X1 = math.log10(100), math.log10(4e6)
Y0, Y1 = math.log10(1e-4), math.log10(1e3)


def panel(wl):
    rs = [r for r in rows if r["workload"] == wl and r["mean"] > 0]
    xs = [math.log10(r["mean"]) for r in rs]
    ys = [math.log10(cost(r) / mono(r)) for r in rs]
    px = lambda x: ML + (x - X0) / (X1 - X0) * (W - ML - MR)
    py = lambda y: H - MB - (y - Y0) / (Y1 - Y0) * (H - MT - MB)

    out = [f'<svg viewBox="0 0 {W} {H}" width="100%">']
    for t in [1e2, 1e3, 1e4, 1e5, 1e6]:
        x = px(math.log10(t))
        out.append(f'<line x1="{x:.1f}" y1="{MT}" x2="{x:.1f}" y2="{H-MB}" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="2 4"/>')
        out.append(f'<text x="{x:.1f}" y="{H-MB+18}" text-anchor="middle" font-size="11" fill="var(--muted-foreground)">{human(t)}</text>')
    for t in [0.001, 0.01, 0.1, 1, 10, 100]:
        y = py(math.log10(t))
        out.append(f'<line x1="{ML}" y1="{y:.1f}" x2="{W-MR}" y2="{y:.1f}" stroke="var(--border)" stroke-width="1"/>')
        out.append(f'<text x="{ML-10}" y="{y+4:.1f}" text-anchor="end" font-size="11" fill="var(--muted-foreground)">{t:g}x</text>')
    y = py(0)
    out.append(f'<line x1="{ML}" y1="{y:.1f}" x2="{W-MR}" y2="{y:.1f}" stroke="var(--destructive, #ef4444)" stroke-width="1" stroke-dasharray="5 4" opacity="0.7"/>')
    out.append(f'<text x="{W-MR+6}" y="{y+4:.1f}" font-size="10" fill="var(--muted-foreground)">break-even</text>')
    out.append(f'<text x="{(ML+W-MR)/2:.0f}" y="{H-6}" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">page size (log)</text>')
    out.append(f'<text transform="translate(18,{(MT+H-MB)/2:.0f}) rotate(-90)" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">cost vs monolithic, k=10 kB, N=30</text>')

    colors = {2: "#7c3aed", 3: "var(--accent)", 4: "var(--muted-foreground)"}
    for r in rs:
        col = colors.get(r["d"], "var(--muted-foreground)")
        out.append(f'<circle cx="{px(math.log10(r["mean"])):.1f}" cy="{py(math.log10(cost(r)/mono(r))):.1f}" r="{2.6 if r["m"]==1 else 4.2}" fill="{col}" opacity="{0.55 if r["m"]!=1 else 0.9}"/>')
    best = min(rs, key=lambda r: cost(r) / mono(r))
    bx, by = px(math.log10(best["mean"])), py(math.log10(cost(best) / mono(best)))
    out.append(f'<circle cx="{bx:.1f}" cy="{by:.1f}" r="7" fill="none" stroke="var(--foreground)" stroke-width="1.6"/>')
    out.append(f'<text x="{bx+10:.1f}" y="{by-8:.1f}" font-size="10" fill="var(--foreground)">d={best["d"]} m={best["m"]} · {human(best["mean"])}</text>')
    out.append("</svg>")
    return "\n".join(out)


panels = "\n".join(f'<div class="panel"><h4>{wl}</h4>{panel(wl)}</div>' for wl in ("map-262k", "records-50k", "vector-1M"))

html_doc = f"""<!doctype html>
<html><head><meta charset="utf-8">
<style>
  body {{ margin:0; font-family: var(--font-sans, system-ui, sans-serif); color:var(--foreground); background:transparent; }}
  h3 {{ font-size:15px; font-weight:600; margin:0 0 2px; }}
  h4 {{ font-size:13px; font-weight:600; margin:12px 0 0; }}
  p  {{ font-size:12px; color:var(--muted-foreground); margin:0 0 8px; }}
  .panel {{ margin-bottom:10px; }}
  .legend {{ font-size:11px; color:var(--muted-foreground); margin:2px 0 10px; }}
  .legend span {{ margin-right:12px; }}
</style></head>
<body>
  <h3>Cost vs page size, one cut level with m merged subtrees</h3>
  <p>Each dot is one (cut depth d, merge factor m). Big dots are m=1 (the plain depth cut). The circle marks the optimum at k=10 kB, N=30, where one request is worth 10 kB and there are 30 updates per cold fetch. Below 1.0x beats resending the value.</p>
  {panels}
  <div class="legend"><span style="color:#7c3aed">&#9679; d=2</span><span style="color:var(--accent)">&#9679; d=3</span><span style="color:var(--muted-foreground)">&#9679; d=4</span><span>big dot = m=1</span></div>
</body></html>"""
open(os.path.join(HERE, "out", "merge.html"), "w").write(html_doc)
print("wrote out/merge.html")
