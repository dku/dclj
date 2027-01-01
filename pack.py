#!/usr/bin/env python3
"""Byte-target page packing on the exported block graph.

A page is a connected subtree of at most T bytes: starting at a node, child
subtrees are inlined while they fit; a child that does not fit becomes its own
page root. This is the byte-target counterpart to the depth cut in dclj.pages.
"""
import csv, os, sys, math

sys.setrecursionlimit(1000000)
HERE = os.path.dirname(os.path.abspath(__file__))

TS = [1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576]
FINE = {"map-262k": 3487, "records-50k": 3589, "vector-1M": 3543}  # measured fine-grain update bytes
KS = [1_000, 10_000, 100_000]
NS = [1, 3, 10, 30, 100, 1000]


def load(path):
    with open(path) as f:
        head = f.readline().split()
        rec = {"name": head[1], "flat": int(head[2]), "root": head[3],
               "changed": head[4].split(",") if len(head) > 4 else [], "sizes": {}, "children": {}}
        for line in f:
            h, sz, kids = line.rstrip("\n").split("\t")
            rec["sizes"][h] = int(sz)
            rec["children"][h] = kids.split(",") if kids else []
    return rec


def analyse(g, T):
    sizes, children, root = g["sizes"], g["children"], g["root"]

    S = {}

    def sub(v):
        if v in S:
            return S[v]
        t = sizes[v]
        for c in children[v]:
            t += sub(c) - 28
        S[v] = t
        return t

    def subtree(v):
        stack = [v]
        while stack:
            x = stack.pop()
            yield x
            stack.extend(children[x])

    pages = {}
    page_of = {}

    def pack(v):
        total = sizes[v]
        members = [v]
        for c in children[v]:
            sc = sub(c)
            if total + sc - 28 <= T:
                total += sc - 28
                members.extend(subtree(c))
            else:
                pack(c)
        pages[v] = total
        for m in members:
            page_of[m] = v

    sub(root)
    pack(root)
    ps = sorted(pages.values())
    n = len(ps)

    def pct(p):
        return ps[min(n - 1, int(p * n))]

    containers = {page_of[h] for h in g["changed"]}
    return {
        "T": T,
        "pages": n,
        "mean": sum(ps) / n,
        "p50": pct(0.50),
        "p95": pct(0.95),
        "max": ps[-1],
        "cold-req": n,
        "cold-bytes": sum(ps),
        "upd-req": len(containers),
        "upd-bytes": sum(pages[c] for c in containers),
        "storage": sum(ps),
        "flat": g["flat"],
    }


def cost(r, N, k):
    return r["cold-bytes"] + N * r["upd-bytes"] + k * (r["cold-req"] + N * r["upd-req"])


def mono(r, N, k):
    return r["flat"] * (1 + N) + k * (1 + N)


def human(n):
    if n >= 1e9: return f"{n/1e9:.2f} GB"
    if n >= 1e6: return f"{n/1e6:.2f} MB"
    if n >= 1e3: return f"{n/1e3:.1f} kB"
    return f"{n:.0f} B"


# ---------------------------------------------------------------- load + sweep
graphs = {}
for fn in sorted(os.listdir(os.path.join(HERE, "out"))):
    if fn.startswith("graph-") and fn.endswith(".tsv"):
        g = load(os.path.join(HERE, "out", fn))
        graphs[g["name"]] = g

rows = []
for name, g in graphs.items():
    print(f"{name}: blocks={len(g['sizes'])} flat={human(g['flat'])} changed={len(g['changed'])}")
    for T in TS:
        r = analyse(g, T)
        r["workload"] = name
        rows.append(r)
        print(f"  T={human(T):>8} pages={r['pages']:6} mean={human(r['mean']):>8} "
              f"p95={human(r['p95']):>8} max={human(r['max']):>8} "
              f"cold_req={r['cold-req']:6} cold={human(r['cold-bytes']):>8} "
              f"upd_req={r['upd-req']:2} upd={human(r['upd-bytes']):>8} "
              f"amp={r['upd-bytes']/FINE[name]:.1f}x")

cols = ["workload", "T", "pages", "mean", "p50", "p95", "max", "cold-req", "cold-bytes",
        "upd-req", "upd-bytes", "storage", "flat"]
with open(os.path.join(HERE, "out", "pack.csv"), "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=cols)
    w.writeheader()
    for r in rows:
        w.writerow({c: r[c] for c in cols})

# ---------------------------------------------------------------- optima
print("\nBest byte-target T vs best depth cut, ratio to monolithic")
depth = list(csv.DictReader(open(os.path.join(HERE, "out", "pages.csv"))))
for r in depth:
    for c in ("d", "cold-req", "cold-bytes", "upd-req", "upd-bytes", "flat"):
        r[c] = int(r[c])
    r["storage"] = r["cold-bytes"]
by_wl_depth = {}
for r in depth:
    by_wl_depth.setdefault(r["workload"], []).append(r)

for name in graphs:
    print(f"\n{name}")
    for k in KS:
        for N in NS:
            rs = [r for r in rows if r["workload"] == name]
            best = min(rs, key=lambda r: cost(r, N, k) / mono(r, N, k))
            br = cost(best, N, k) / mono(best, N, k)
            bestd = min(by_wl_depth[name], key=lambda r: cost(r, N, k) / mono(r, N, k))
            bd = cost(bestd, N, k) / mono(bestd, N, k)
            gain = bd / br if br else 0
            print(f"  k={human(k):>7} N={N:4}  T={human(best['T']):>8} pages={best['pages']:6} "
                  f"upd={human(best['upd-bytes']):>8}  {1/br:6.1f}x smaller mono   "
                  f"vs depth d={bestd['d']}: {gain:.2f}x better")

print("\nwrote out/pack.csv")
