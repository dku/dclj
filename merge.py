#!/usr/bin/env python3
"""One-level page merging: keep the depth cut, but group m adjacent subtrees at
the cut level into one page. m=1 is the plain depth cut. This is the byte-target
version that does not page every level."""
import csv, os, sys, math

sys.setrecursionlimit(1000000)
HERE = os.path.dirname(os.path.abspath(__file__))
MS = [1, 2, 4, 8, 16]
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


def prepare(g):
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

    sub(root)
    depth, parent, order = {}, {}, []
    stack = [(root, 0, None)]
    while stack:
        v, d, p = stack.pop()
        depth[v], parent[v] = d, p
        order.append(v)
        for c in children[v]:
            stack.append((c, d + 1, v))
    return S, depth, parent, order


def analyse(g, S, depth, parent, order, d, m):
    sizes, children = g["sizes"], g["children"]
    if d == 0:
        return {"d": 0, "m": 1, "pages": 0, "loose": len(order), "mean": 0,
                "cold-req": len(order), "cold-bytes": sum(sizes.values()),
                "upd-req": len(g["changed"]), "upd-bytes": sum(sizes[h] for h in g["changed"]),
                "storage": sum(sizes.values())}

    pages, group_of = {}, {}
    loose = [v for v in order if depth[v] < d]
    for p in [v for v in order if depth[v] == d - 1]:
        kids = children[p]
        for i in range(0, len(kids), m):
            grp = kids[i:i + m]
            psize = S[grp[0]] if m == 1 else sum(S[c] for c in grp) + 36 * len(grp) + 8
            pid = (p, i)
            pages[pid] = psize
            for c in grp:
                group_of[c] = pid

    cont = set()
    for h in g["changed"]:
        if depth[h] < d:
            cont.add(("n", h))
        else:
            x = h
            while depth[x] > d:
                x = parent[x]
            cont.add(group_of[x])
    upd = sum(sizes[c[1]] if c[0] == "n" else pages[c] for c in cont)
    return {"d": d, "m": m, "pages": len(pages), "loose": len(loose),
            "mean": sum(pages.values()) / max(1, len(pages)),
            "cold-req": len(pages) + len(loose),
            "cold-bytes": sum(pages.values()) + sum(sizes[v] for v in loose),
            "upd-req": len(cont), "upd-bytes": upd,
            "storage": sum(pages.values()) + sum(sizes[v] for v in loose)}


def cost(r, N, k):
    return r["cold-bytes"] + N * r["upd-bytes"] + k * (r["cold-req"] + N * r["upd-req"])


def mono(r, N, k):
    return r["flat"] * (1 + N) + k * (1 + N)


def human(n):
    if n >= 1e9: return f"{n/1e9:.2f} GB"
    if n >= 1e6: return f"{n/1e6:.2f} MB"
    if n >= 1e3: return f"{n/1e3:.1f} kB"
    return f"{n:.0f} B"


graphs = {}
for fn in sorted(os.listdir(os.path.join(HERE, "out"))):
    if fn.startswith("graph-") and fn.endswith(".tsv"):
        g = load(os.path.join(HERE, "out", fn))
        graphs[g["name"]] = g

rows = []
for name, g in graphs.items():
    S, depth, parent, order = prepare(g)
    maxd = max(depth.values())
    print(f"{name}: blocks={len(order)} maxdepth={maxd}")
    for d in range(1, maxd + 1):
        for m in MS:
            r = analyse(g, S, depth, parent, order, d, m)
            r["workload"] = name
            r["maxdepth"] = maxd
            r["flat"] = g["flat"]
            rows.append(r)
            if m in (1, 4, 16):
                print(f"  d={d} m={m:2} pages={r['pages']:6} mean={human(r['mean']):>8} "
                      f"cold_req={r['cold-req']:6} cold={human(r['cold-bytes']):>8} "
                      f"upd_req={r['upd-req']:2} upd={human(r['upd-bytes']):>8}")

cols = ["workload", "maxdepth", "d", "m", "pages", "loose", "mean", "cold-req",
        "cold-bytes", "upd-req", "upd-bytes", "storage", "flat"]
with open(os.path.join(HERE, "out", "merge.csv"), "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=cols)
    w.writeheader()
    for r in rows:
        w.writerow({c: r[c] for c in cols})

print("\nBest (d,m) and gain over the plain depth cut (m=1), per workload/k/N")
for name in graphs:
    print(f"\n{name}")
    for k in KS:
        for N in NS:
            rs = [r for r in rows if r["workload"] == name]
            best = min(rs, key=lambda r: cost(r, N, k) / mono(r, N, k))
            br = cost(best, N, k) / mono(best, N, k)
            best1 = min([r for r in rs if r["m"] == 1], key=lambda r: cost(r, N, k) / mono(r, N, k))
            b1 = cost(best1, N, k) / mono(best1, N, k)
            print(f"  k={human(k):>7} N={N:4}  d={best['d']:2} m={best['m']:2} "
                  f"page={human(best['mean']):>8} pages={best['pages']:6} "
                  f"{1/br:6.1f}x smaller mono   gain over m=1: {b1/br:5.2f}x")

print("\nwrote out/merge.csv")
