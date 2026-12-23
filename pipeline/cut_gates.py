"""Openings in underpass walls: where another street joins the sunken road, the ground outside the wall line is carriageway, so no wall can stand there and the road has to ramp up. Only where OSM has a junction (a node shared by two drivable ways) on the sunken road: an alley that ends on top of the bank is no opening.
Adds to each walled cut of public/data/structures_ride.json `gl`/`gr`: [s0, s1, ...] arc lengths (metres) of the openings on its left (+N) and right side, read from the surface classes of the finished tiles.
Run after structures.py and build_tiles.py; a second run writes the same file.   .venv/bin/python pipeline/cut_gates.py"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat, build_tiles as B, collections
from scipy.spatial import cKDTree
use = collections.defaultdict(set); at = {}
for id, t, a, nd in B.load_osm()[0]:
    if t.get('highway') in set(B.WID) | {'service'} and len(a) > 1:
        for k, q in zip(nd, a): use[k].add(id); at[k] = q
J = np.array([at[k] for k, v in use.items() if len(v) > 1]); JT = cKDTree(J)
F = 'public/data/structures_ride.json'; ROAD = (0, 1, 2); C = {}
def cls(x, z):
    k = (int(x // 256), int(z // 256))
    if k not in C: p = f'public/data/t/{k[0]}_{k[1]}.cut'; C[k] = paint_flat.read(p)[1]['sf'] if os.path.exists(p) else None
    return -1 if C[k] is None else int(C[k][int(z - k[1] * 256) * 256 + int(x - k[0] * 256)])
G = {}
def ground(x, z):
    'height of the finished tile mesh near (x, z)'
    k = (int(x // 256), int(z // 256))
    if k not in G: h, A = paint_flat.read(f'public/data/t/{k[0]}_{k[1]}.cut'); g = A['gp'].reshape(-1, 3) / 100.; G[k] = cKDTree(g[:, [0, 2]]), g[:, 1] + h['m']['base']
    t, y = G[k]; return float(y[t.query([x - k[0] * 256, z - k[1] * 256])[1]])
d = json.load(open(F)); old = json.dumps(d); n = 0
for c in d['cuts']:
    c.pop('gl', None); c.pop('gr', None)
    if c['sl']: continue
    P3 = np.array(c['p']).reshape(-1, 3); p = P3[:, :2]; seg = np.diff(p, axis=0); L = np.hypot(*seg.T); S = np.r_[0, L.cumsum()]
    js = []
    for i in {j for q in p for j in JT.query_ball_point(q, 4)}:
        u = np.clip(((J[i] - p[:-1]) * seg).sum(1) / L ** 2, 0, 1); dd = np.hypot(*(p[:-1] + seg * u[:, None] - J[i]).T); k = dd.argmin()
        if dd[k] < 1: js.append((S[k] + u[k] * L[k], i))
    for key, e, sg in (('gl', c['l'], 1), ('gr', c['r'], -1)):
        out = []
        for s in np.arange(.5, S[-1], .5):
            i = min(np.searchsorted(S, s) - 1, len(L) - 1); t = seg[i] / L[i]; q = p[i] + t * (s - S[i]); nrm = np.array([-t[1], t[0]]) * sg
            if all(cls(*(q + nrm * (e + o))) in ROAD for o in (-.4, .9, 2.2, 3.5)) and ground(*(q + nrm * (e + 6))) - np.interp(s, S, P3[:, 2]) < 1.6:   # more than that is no road junction but a road on top of the bank
                if out and s - out[-1] <= 2.5: out[-1] = float(s)
                else: out += [float(s), float(s)]
        g = [v for a, b in zip(out[::2], out[1::2]) if b - a >= 2 and any(a - 5 < j < b + 5 for j, _ in js) for v in (round(a - .7, 1), round(b + .7, 1))]
        if g: c[key] = g; n += len(g) // 2; print(c['id'], c['hw'], key, g, 'at', p[len(p) // 2].round().tolist())
new = json.dumps(d); print(n, 'openings;', 'file changed' if new != old else 'no change')
if new != old: json.dump(d, open(F, 'w'), separators=(',', ':'))
