"""Side file public/data/joints.json for the ground shader (ground.ts, ground.worker.ts): the middle line of every mapped walk, so the slab joints of one walk belong to one straight grid.
  [[width dm, x, z, dx, dz, ...], ...]   first point and then steps, in decimetres (world frame). From raw/osm.json; crossings and areas are left out. No tile is changed.
Run after a new raw/osm.json:  .venv/bin/python pipeline/joints.py"""
import json, os, sys
import numpy as np
from shapely.geometry import LineString
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_tiles as B

def main():
    W, N, R = B.load_osm(); ix = json.load(open('public/data/index.json')); T = ix['tile']; box = [ix['x0'] * T, ix['z0'] * T, ix['x1'] * T, ix['z1'] * T]; ways = []
    for id, t, a, nd in W:
        hw = t.get('highway')
        if hw not in ('footway', 'path', 'cycleway', 'pedestrian') or t.get('area') == 'yes' or len(a) < 2 or 'crossing' in (t.get('footway'), t.get('cycleway'), t.get('path')): continue
        a = np.asarray(a, float)
        if a[:, 0].max() < box[0] or a[:, 0].min() > box[2] + T or a[:, 1].max() < box[1] or a[:, 1].min() > box[3] + T: continue
        w = B.num(t.get('width')) or {'cycleway': 3., 'path': 2.4, 'pedestrian': 5}.get(hw, 1.8 if t.get('footway') == 'sidewalk' else 2.1); ways.append([min(max(w, 1.2), 14), a, list(nd)])
    # ways that go on in one line are one walk: join at nodes where exactly two ends of one width meet nearly straight
    ends = {}
    for i, (w, a, nd) in enumerate(ways):
        if len(nd) == len(a): ends.setdefault(nd[0], []).append((i, 0)); ends.setdefault(nd[-1], []).append((i, 1))
    use = {}
    for w, a, nd in ways:
        for n in set(nd): use[n] = use.get(n, 0) + 1
    def out(i, e): w, a, _ = ways[i]; p, q = (a[0], a[1]) if e == 0 else (a[-1], a[-2]); d = q - p; return d / max(np.hypot(*d), 1e-9)
    link = {}
    for n, l in ends.items():
        best = sorted((float(out(*p) @ out(*q)), p, q) for x, p in enumerate(l) for q in l[x + 1:] if p[0] != q[0] and ways[p[0]][0] == ways[q[0]][0])
        for c, p, q in best:
            if c < -.9 and p not in link and q not in link: link[p] = q; link[q] = p
    done = set(); res = []
    for s in sorted(range(len(ways)), key=lambda i: ((i, 0) in link) + ((i, 1) in link)):
        if s in done: continue
        e = 0 if (s, 0) not in link else 1 if (s, 1) not in link else 0; i = s; P = []      # walk from the free end
        while i not in done:
            done.add(i); a = ways[i][1] if e == 0 else ways[i][1][::-1]; P += list(a if not P else a[1:]); nx = link.get((i, 1 - e))
            if nx is None: break
            i, e = nx
        p = np.rint(np.array(LineString(P).simplify(.12).coords) * 10).astype(int); keep = np.r_[True, np.abs(np.diff(p, axis=0)).sum(1) > 0]; p = p[keep]
        if len(p) > 1: res.append([round(ways[s][0] * 10), *p[0].tolist(), *np.diff(p, axis=0).ravel().tolist()])
    f = 'public/data/joints.json'; json.dump(res, open(f, 'w'), separators=(',', ':')); print(len(ways), 'ways', len(res), 'walks', sum(len(r) // 2 for r in res), 'points', os.path.getsize(f), 'bytes')
if __name__ == '__main__': main()
