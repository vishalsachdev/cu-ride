"""Close the ground: every corner of the ground mesh is shared by all triangles that touch it, and a lowered kerb has corners to be lowered.

The clipper cut each surface class on its own and rounded to the centimetre, so a long side often faced two short ones. Such a joint
opens as soon as the two sides are not at one height: at a dropped kerb, or where the terrain bends (the sky showed through as a white line).
  .venv/bin/python pipeline/seams.py --check [OUT.csv]      whole city, changes nothing; exit 1 when a joint parts by more than 10 cm, or more than 20 by more than 3 cm
  .venv/bin/python pipeline/seams.py --apply [tx_tz ...]    patch gp gl gi (and kb sf where a sliver goes); run again: no change
Run it LAST, after every step that writes ground triangles or paths.json. Arrays other than gp gl gi kb sf stay as they are.
"""
import csv, glob, json, os, sys
from multiprocessing import Pool
import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat

D = os.environ.get('SEAM_DATA', 'public/data/'); T = 25600; WATER = 11; NEAR = 1.6; FLARE = 1.1; SKIRT = 20; REACH = 160     # FLARE as in src/systems/ground.ts
IX = json.load(open(D + 'index.json')); LOW = np.array(IX['low']); KERB = IX['kerb']
PV, PF = 5, 0

def heights():
    j, A = paint_flat.read(D + 'heights.cut'); m = j['m']; H = A['h'].reshape(m['h'], m['w']) / 100. + m['base']
    def at(x, z):
        u = (np.asarray(x) - m['x0']) / m['step']; v = (np.asarray(z) - m['z0']) / m['step']
        i = np.clip(np.floor(u).astype(int), 0, m['w'] - 2); k = np.clip(np.floor(v).astype(int), 0, m['h'] - 2); u = u - i; v = v - k
        return (H[k, i] * (1 - u) + H[k, i + 1] * u) * (1 - v) + (H[k + 1, i] * (1 - u) + H[k + 1, i + 1] * u) * v
    return at
AT = heights()
RAMP = np.array(json.load(open(D + 'paths.json')).get('ramp', []), float).reshape(-1, 3)

class Tile:
    def __init__(s, key):
        s.key = key; s.path = f'{D}t/{key}.cut'; s.tx, s.tz = map(int, key.split('_')); s.j, s.A = paint_flat.read(s.path)
        A = s.A; s.P = A['gp'].reshape(-1, 3).astype(np.int64); F = A['gi'].reshape(-1, 3).astype(np.int64); L = A['gl'][F[:, 0]]
        s.wet = F[L == WATER]; s.F = F[L != WATER]; s.L = L[L != WATER].astype(np.int64)
        q = s.P[s.F][:, :, [0, 2]]; up = (q[:, 1, 0] - q[:, 0, 0]) * (q[:, 2, 1] - q[:, 0, 1]) != (q[:, 1, 1] - q[:, 0, 1]) * (q[:, 2, 0] - q[:, 0, 0]); s.skirts = int((~up).sum()); s.F, s.L = s.F[up], s.L[up]     # upright faces are ours: made new each time

def key2(p): return p[..., 0] * 65536 + p[..., 1]
def border(q): return (q[:, 0] == 0) | (q[:, 0] == T) | (q[:, 1] == 0) | (q[:, 1] == T)

def open_edges(Q, hi):
    """Q (n,3,2) corners in cm, hi per triangle: indices (triangle, side) of the sides that no triangle of the same level shares."""
    k = key2(Q); a = k; b = np.roll(k, -1, 1); lo = np.minimum(a, b).ravel(); up = np.maximum(a, b).ravel(); lev = np.repeat(hi, 3)
    real = lo != up; rows = np.stack([lev.astype(np.int64), lo, up], 1); _, inv, cnt = np.unique(rows, axis=0, return_inverse=True, return_counts=True)
    i = np.flatnonzero((cnt[inv.ravel()] == 1) & real); return i // 3, i % 3

def on_edge(a, b, tree, S):
    """Points of S that lie inside the side a-b, in order: (share along it, x, z)."""
    d = b - a; ln = np.hypot(*d)
    if ln < 4: return []
    c = tree.query_ball_point((a + b) / 2, ln / 2 + 1)
    if len(c) < 3: return []
    p = S[c]; q = p - a; u = (q @ d) / ln; off = np.abs(q[:, 0] * d[1] - q[:, 1] * d[0]) / ln
    ok = (u > 1.9) & (u < ln - 1.9) & (off <= NEAR); r = sorted((float(x) / ln, int(y[0]), int(y[1])) for x, y in zip(u[ok], p[ok]))
    return [e for i, e in enumerate(r) if not i or (e[0] - r[i - 1][0]) * ln > .9]

def area(a, b, c): return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

def divide(tri, sides, sign, out):
    """Halve at the middle-most point of the longest side until no side carries a point."""
    n = [len(x) for x in sides]
    if not any(n): out.append(tri); return
    for k in sorted(range(3), key=lambda i: -n[i]):
        if not n[k]: continue
        m = min(range(n[k]), key=lambda i: abs(sides[k][i][0] - .5)); a, b, c = tri[k], tri[(k + 1) % 3], tri[(k + 2) % 3]; p = sides[k][m][1:]
        if area(a, p, c) * sign <= 0 or area(p, b, c) * sign <= 0: continue
        divide((a, p, c), [sides[k][:m], [], sides[(k + 2) % 3]], sign, out); divide((p, b, c), [sides[k][m + 1:], sides[(k + 1) % 3], []], sign, out); return
    out.append(tri)

PHOTO = None
def green(s, p):
    """Does the air photo show grass there? Without the photo the answer is yes: nothing goes away unproven."""
    global PHOTO
    if PHOTO is None:
        try:
            from PIL import Image; Image.MAX_IMAGE_PIXELS = None; PHOTO = np.asarray(Image.open('raw/terrain/naip.jpg'))
        except OSError: PHOTO = False
    if PHOTO is False: return True
    from common import W, E, S, N, xz2ll
    lon, lat = xz2ll(s.tx * 256 + p[:, 0] / 100, s.tz * 256 + p[:, 1] / 100); h, w = PHOTO.shape[:2]
    c = PHOTO[np.clip(((N - lat) * h / (N - S)).astype(int), 0, h - 1), np.clip(((lon - W) * w / (E - W)).astype(int), 0, w - 1)].astype(float).mean(0)
    return c[1] - (c[0] + c[2]) / 2 > 6

def islands(s, Q, hi):
    """Slivers of unmapped ground shut in by one carriageway: the gap between two drawn road strips, not a traffic island (B1)."""
    k = key2(Q); a = k; b = np.roll(k, -1, 1); lo = np.minimum(a, b); up = np.maximum(a, b); n = len(Q); e = {}; found = []
    H = np.flatnonzero(hi)
    for t in H:
        for i in range(3): e.setdefault((lo[t, i], up[t, i]), []).append(t)
    I = [v[0] for v in e.values() if len(v) == 2]; J = [v[1] for v in e.values() if len(v) == 2]
    _, comp = connected_components(coo_matrix((np.ones(len(I)), (I, J)), (n, n)), directed=False)
    ar = np.abs((Q[:, 1, 0] - Q[:, 0, 0]) * (Q[:, 2, 1] - Q[:, 0, 1]) - (Q[:, 1, 1] - Q[:, 0, 1]) * (Q[:, 2, 0] - Q[:, 0, 0])) / 2e4; A = {}; R = {}; bad = set()
    for t in H:
        c = comp[t]; A[c] = A.get(c, 0) + ar[t]
        if s.L[t] not in (7, 8): bad.add(c)
    lowside = {}
    for t in np.flatnonzero(~hi):
        for i in range(3): lowside[(lo[t, i], up[t, i])] = s.L[t]
    ring = {}
    for q, v in e.items():
        if len(v) != 1: continue
        c = comp[v[0]]; p0 = (q[0] // 65536, q[0] % 65536); p1 = (q[1] // 65536, q[1] % 65536); l = np.hypot(p0[0] - p1[0], p0[1] - p1[1]) / 100; r = ring.setdefault(c, [0, 0, []]); r[0] += l; r[2].append((p0, p1))
        if (p0[0] == p1[0] and p0[0] in (0, T)) or (p0[1] == p1[1] and p0[1] in (0, T)): bad.add(c)
        if lowside.get(q, 9) in (0, 1, 2): r[1] += l
    for c, (l, low, edges) in ring.items():
        if c in bad or A[c] > 40 or 2 * A[c] / l > 1. or low < .97 * l: continue
        if 2 * A[c] / l > .3 and green(s, np.concatenate([Q[comp == c].mean(1), Q[comp == c].reshape(-1, 2)])): continue
        found.append((c, A[c], l, edges, comp))
    return found

def kerb_near(kb, p, d=6.):
    if not len(kb): return np.zeros(0, bool)
    a = kb[:, :2].astype(float); e = kb[:, 2:] - a; l = (e ** 2).sum(1); u = np.clip(((p - a) * e).sum(1) / np.maximum(l, 1), 0, 1); return np.hypot(*(p - a - e * u[:, None]).T) < d

def border_points(key):
    if not os.path.exists(f'{D}t/{key}.cut'): return key, None
    s = Tile(key); q = np.unique(s.P[s.F].reshape(-1, 3)[:, [0, 2]], axis=0); e = []; base = int(round(s.j['m']['base'] * 100))      # and the sides on the border that lie low: road, yard, water
    for F, wet in ((s.F[np.isin(s.L, LOW)], 0), (s.wet, 1)):
        for i in range(3):
            a, b = s.P[F[:, i]], s.P[F[:, (i + 1) % 3]]
            for c, o in ((0, 2), (2, 0)):
                for v in (0, T):
                    m = (a[:, c] == v) & (b[:, c] == v) & (a[:, o] != b[:, o])
                    for p, r_ in zip(a[m], b[m]):
                        if p[o] > r_[o]: p, r_ = r_, p
                        e.append((c, v, int(p[o]), int(r_[o]), int(p[1]) + base, int(r_[1]) + base, wet))
    k = s.A['kb'].reshape(-1, 4).astype(np.int64) if 'kb' in s.A else np.zeros((0, 4), np.int64); lo = np.minimum(k[:, :2], k[:, 2:]); up = np.maximum(k[:, :2], k[:, 2:]); k = k[(lo < REACH).any(1) | (up > T - REACH).any(1)]
    return key, (q[border(q)], e, k)

def border_steps(a, b, E, top=None):
    """Our upper sides on the tile border against the low sides of the next tile: (start, end, foot heights in cm or None for a road). Nobody closed these steps: the sky showed through."""
    out = []
    for p, q in zip(a, b):
        for c, o, dx, dz in ((0, 1, 1, 0), (1, 0, 0, 1)):
            if p[c] != q[c] or p[c] % T: continue
            s_ = -1 if p[c] == 0 else 1; far = E.get((s_ * dx, s_ * dz)) or []; lo, hi_ = min(p[o], q[o]), max(p[o], q[o])
            for c2, v, u0, u1, y0, y1, wet in far:
                if c2 != 2 * c or v != T - p[c] or top and not wet: continue
                x0, x1 = max(lo, u0), min(hi_, u1)
                if x1 - x0 < 3: continue
                f = lambda u: y0 + (y1 - y0) * (u - u0) / (u1 - u0); s0, s1 = (x0, x1) if p[o] < q[o] else (x1, x0); mk = lambda u: (p[c], u) if c == 0 else (u, p[c]); g = (lambda u: top[0] + (top[1] - top[0]) * (u - p[o]) / (q[o] - p[o])) if top else None
                if top and max(g(s0) - f(s0), g(s1) - f(s1)) < 4: continue
                out.append((mk(s0), mk(s1), (f(s0), f(s1)) if wet else None, (g(s0), g(s1)) if top else None))
    return out

def planted(tri, A):
    """A tree stands in these triangles, or within half a metre: the strip is its bed and stays lawn."""
    if 'tr' not in A or not len(A['tr']): return False
    t = A['tr'].reshape(-1, 6)[:, :2].astype(float)
    for q in tri.astype(float):
        a, b = q, np.roll(q, -1, 0); d = b - a; r = t[:, None] - a; c = d[:, 0] * r[..., 1] - d[:, 1] * r[..., 0]
        u = np.clip((r * d).sum(-1) / np.maximum((d * d).sum(-1), 1e-9), 0, 1); near = np.hypot(*(r - u[..., None] * d).transpose(2, 0, 1)).min(1) < 50
        if (near | (c >= 0).all(1) | (c <= 0).all(1)).any(): return True
    return False

def solve(key, B, apply, E={}, K={}):
    s = Tile(key); A = s.A; note = {}
    if not len(s.F): return s, None, note
    Q = s.P[s.F][:, :, [0, 2]]; hi = ~np.isin(s.L, LOW); kb = A['kb'].reshape(-1, 4).astype(np.int64) if 'kb' in A else np.zeros((0, 4), np.int64); sf = A['sf']; ox, oz = s.tx * 256, s.tz * 256
    # 1. corners one centimetre apart become one corner. The tile border and the shore stay
    S = np.unique(Q.reshape(-1, 2), axis=0); fix = border(S)
    if len(s.wet): fix |= np.isin(key2(S), key2(s.P[s.wet][:, :, [0, 2]]))
    pairs = cKDTree(S).query_pairs(NEAR, output_type='ndarray'); rep = np.arange(len(S))
    for i, j in pairs[np.lexsort((pairs[:, 1], pairs[:, 0]))] if len(pairs) else []:
        if rep[i] != i or rep[j] != j: continue
        if fix[i] and fix[j]: continue
        if fix[j]: i, j = j, i
        rep[j] = i; fix[i] = True
    moved = np.flatnonzero(rep != np.arange(len(S))); note['welded'] = len(moved)
    if len(moved):
        ks = key2(S); inv = np.searchsorted(ks, key2(Q)); N = S[rep][inv]; a0 = (Q[:, 1, 0] - Q[:, 0, 0]) * (Q[:, 2, 1] - Q[:, 0, 1]) - (Q[:, 1, 1] - Q[:, 0, 1]) * (Q[:, 2, 0] - Q[:, 0, 0]); a1 = (N[:, 1, 0] - N[:, 0, 0]) * (N[:, 2, 1] - N[:, 0, 1]) - (N[:, 1, 1] - N[:, 0, 1]) * (N[:, 2, 0] - N[:, 0, 0])
        keep = (a1 != 0) & (np.sign(a1) == np.sign(a0)); Q, hi, s.L = N[keep], hi[keep], s.L[keep]
    # 2. points a side must have: the corners of its neighbours, those of the next tile, and where a lowered kerb starts and ends
    ti, si = open_edges(Q, hi); a = Q[ti, si].astype(float); b = Q[ti, (si + 1) % 3].astype(float); extra = [np.unique(Q.reshape(-1, 2), axis=0)]
    for (dx, dz), q in B.items():
        if q is not None and len(q): r = q - np.array([dx, dz]) * -T; extra.append(r[(r >= 0).all(1) & (r <= T).all(1)])
    R = RAMP[(np.abs(RAMP[:, 0] - ox - 128) < 134) & (np.abs(RAMP[:, 1] - oz - 128) < 134)] - [ox, oz, 0]; dirs = b - a; ln = np.maximum(np.hypot(*dirs.T), 1e-6); add = []
    for x, z, w in R * 100:
        u = ((x - a[:, 0]) * dirs[:, 0] + (z - a[:, 1]) * dirs[:, 1]) / ln; off = np.abs((x - a[:, 0]) * dirs[:, 1] - (z - a[:, 1]) * dirs[:, 0]) / ln; f = FLARE * 100
        for i in np.flatnonzero((off <= w) & (u > -w - f) & (u < ln + w + f) & hi[ti]):
            for q in (u[i] - w - f, u[i] - w, u[i], u[i] + w, u[i] + w + f):
                if 25 < q < ln[i] - 25 and kerb_near(kb, a[i] + dirs[i] * q / ln[i], 7.).any(): add.append(np.rint(a[i] + dirs[i] * q / ln[i]).astype(int))
    if add:   # not beside a corner that is there already
        add = np.unique(np.array(add), axis=0); d, _ = cKDTree(extra[0]).query(add); add = add[d > 12]
        if len(add):
            kept = []; 
            for p in add:
                if all(abs(p[0] - q[0]) + abs(p[1] - q[1]) > 12 for q in kept): kept.append(p)
            extra.append(np.array(kept)); note['ramp'] = len(kept)
    S = np.unique(np.concatenate(extra), axis=0).astype(float); tree = cKDTree(S); pts = {}
    for t, k, p, q in zip(ti, si, a, b):
        r = on_edge(p, q, tree, S)
        if r: pts.setdefault(int(t), [[], [], []])[k] = r
    note['joints'] = sum(len(x) for v in pts.values() for x in v)
    if not apply:
        # an open joint: how far the two sides part now, straight side against the ground at the point (cm)
        o = []
        for t, v in pts.items():
            for k in range(3):
                p, q = Q[t, k], Q[t, (k + 1) % 3]; h = AT(ox + np.array([p[0], q[0]]) / 100, oz + np.array([p[1], q[1]]) / 100)
                for u, x, z in v[k]: o.append((ox + x / 100, oz + z / 100, abs(float(AT(ox + x / 100, oz + z / 100)) - (h[0] + (h[1] - h[0]) * u)) * 100))
        note['open'] = o
    tri = [None] * len(Q); 
    for t in range(len(Q)):
        c = [tuple(map(int, p)) for p in Q[t]]
        if t not in pts: tri[t] = [c]; continue
        out = []; divide(tuple(c), pts[t], np.sign(area(*c)), out); tri[t] = out
    Q = np.array([c for x in tri for c in x], np.int64).reshape(-1, 3, 2); n = [len(x) for x in tri]; s.L = np.repeat(s.L, n); hi = np.repeat(hi, n)
    # 3. slivers shut in by a road become road
    gone = [e for e in islands(s, Q, hi) if not planted(Q[e[4] == e[0]], A)]; note['slivers'] = [(float(round(ox + e[0][0][0] / 100, 1)), float(round(oz + e[0][0][1] / 100, 1)), float(round(a, 1))) for _, a, _, e, _ in gone]
    if gone:
        sf = sf.copy(); t = A['tr'].reshape(-1, 6)[:, :2] // 100 if 'tr' in A else np.zeros((0, 2), int); trunk = set((t[:, 1].astype(int) * 256 + t[:, 0]).tolist())
        for c, a, l, edges, comp in gone:
            sel = comp == c; m = np.array([(np.add(*e)) / 2 for e in edges]); w = np.zeros(len(kb), bool)
            for i, k in enumerate(kb): w[i] = min(np.hypot(*(m - (k[:2] + k[2:]) / 2).T).min(), 1e9) < 1 or all(np.hypot(*(np.array([p for e in edges for p in e]) - q).T).min() < 8 for q in (k[:2], k[2:], ))
            kb = kb[~w]; s.L[sel] = 0; hi[sel] = False
            pt = Q[sel].reshape(-1, 2) / 100; x0, z0 = np.floor(pt.min(0) - 1).astype(int).clip(0, 255); x1, z1 = np.ceil(pt.max(0) + 1).astype(int).clip(0, 256)
            seg = [(np.array(p) / 100, np.array(q) / 100) for p, q in edges]
            for z in range(z0, z1):
                for x in range(x0, x1):
                    if sf[z * 256 + x] not in (7, 8) or z * 256 + x in trunk: continue
                    q = np.array([x + .5, z + .5]); d = min(np.hypot(*(q - a - (b - a) * np.clip((q - a) @ (b - a) / max((b - a) @ (b - a), 1e-9), 0, 1))) for a, b in seg)
                    if d < .75: sf[z * 256 + x] = 0
    # 4. every step down to a road or yard, and every joint that is left, gets an upright face that ends 8 cm under the road (none at a shore; at a tile border where the next tile lies low)
    ti, si = open_edges(Q, hi); a = Q[ti, si]; b = Q[ti, (si + 1) % 3]; m = hi[ti] & ~(((a[:, 0] == b[:, 0]) & (a[:, 0] % T == 0)) | ((a[:, 1] == b[:, 1]) & (a[:, 1] % T == 0)))
    if len(s.wet): wk = np.unique(key2(s.P[s.wet][:, :, [0, 2]])); m &= ~(np.isin(key2(a), wk) | np.isin(key2(b), wk))
    edge = border(a) & border(b) & hi[ti] & ~m; steps = [(*t, int(l)) for p, q, l in zip(a[edge], b[edge], s.L[ti][edge]) for t in border_steps([p], [q], E)]; b100 = int(round(s.j['m']['base'] * 100))
    for i in range(3 if len(s.wet) else 0):      # two sheets of water that meet at different heights: a bank closes the step
        p, q = s.P[s.wet[:, i]], s.P[s.wet[:, (i + 1) % 3]]; w = ((p[:, [0, 2]] == q[:, [0, 2]]) & (p[:, [0, 2]] % T == 0)).any(1)
        for u, v in zip(p[w], q[w]): steps += [(*t, 9) for t in border_steps([u[[0, 2]]], [v[[0, 2]]], E, (int(u[1]) + b100, int(v[1]) + b100))]
    note['border'] = len(steps)
    kn = [(k - np.array([dx, dz, dx, dz]) * -T) for (dx, dz), k in K.items() if k is not None and len(k)]; kn = np.concatenate(kn) if kn else np.zeros((0, 4), np.int64)      # kerbs of the next tiles beside a lowered kerb: the paving on this side of the border comes down with them
    if len(kn):
        d = kn[:, 2:] - kn[:, :2]; ok = np.zeros(len(kn), bool)
        for x, z, w in RAMP[(np.abs(RAMP[:, 0] - ox - 128) < 134) & (np.abs(RAMP[:, 1] - oz - 128) < 134)]:
            r = np.array([x - ox, z - oz]) * 100 - kn[:, :2]; u = np.clip((r * d).sum(1) / np.maximum((d * d).sum(1), 1), 0, 1); ok |= np.hypot(*(r - d * u[:, None]).T) < (w + FLARE) * 100 + REACH
        ok &= (np.minimum(kn[:, :2], kn[:, 2:]) < T + REACH).all(1) & (np.maximum(kn[:, :2], kn[:, 2:]) > -REACH).all(1); kn = kn[ok]
    kn = kn.ravel().tolist(); news = kn != s.j['m'].get('kn', []); note['kn'] = len(kn) // 4
    a, b, sl = a[m], b[m], s.L[ti][m]; deep = np.full((len(a) + len(steps), 2), np.nan); tops = deep.copy()
    if steps:
        for i, t in enumerate(steps):
            if t[2]: deep[len(a) + i] = t[2]
            if t[3]: tops[len(a) + i] = t[3]
        a = np.concatenate([a, np.array([t[0] for t in steps])]).astype(np.int64); b = np.concatenate([b, np.array([t[1] for t in steps])]).astype(np.int64); sl = np.r_[sl, [t[4] for t in steps]]
    note['skirts'] = 2 * len(a); note['had'] = s.skirts
    if not apply: return s, None, note
    if not (pts or len(moved) or gone or news) and s.skirts == 2 * len(a) and s.j['m'].get('seam') == 1: return s, None, note
    N = Q; lay = s.L; base = s.j['m']['base']
    p = N.reshape(-1, 2); y = np.rint((AT(ox + p[:, 0] / 100, oz + p[:, 1] / 100) + np.where(np.isin(np.repeat(lay, 3), LOW), 0, KERB) - base) * 100)
    dry = np.c_[p[:, 0], y, p[:, 1], np.repeat(lay, 3)]
    # untouched corners keep their stored height to the centimetre
    if len(a):
        ya, yb = (np.maximum(0, np.rint((AT(ox + e[:, 0] / 100, oz + e[:, 1] / 100) + KERB - base) * 100)) for e in (a, b)); lay_ = sl; ya, yb = (np.where(np.isnan(c), y_, np.rint(np.nan_to_num(c) - base * 100)) for y_, c in ((ya, tops[:, 0]), (yb, tops[:, 1])))
        v = lambda e, y_: np.c_[e[:, 0], np.maximum(0, y_), e[:, 1], lay_]; foot = lambda y_, d: np.where(np.isnan(d), y_ - SKIRT, np.minimum(y_ - SKIRT, np.rint(np.nan_to_num(d) - base * 100) - 8)); A0, B0, A1, B1 = v(a, ya), v(b, yb), v(a, foot(ya, deep[:, 0])), v(b, foot(yb, deep[:, 1]))
        dry = np.concatenate([dry, np.stack([b_ for b_ in (B0, A0, A1, B0, A1, B1)], 1).reshape(-1, 4)])
    W = s.P[s.wet].reshape(-1, 3); wet = np.c_[W, np.full(len(W), WATER)]
    un, inv = np.unique(np.concatenate([dry, wet]).astype(np.int64), axis=0, return_inverse=True)
    if un[:, 1].min() < 0 or un[:, 1].max() > 65535: raise SystemExit(f'{key}: height out of range')
    out = dict(A); out['gp'] = un[:, :3].astype('u2').ravel(); out['gl'] = un[:, 3].astype('u1'); out['gi'] = inv.ravel().astype('u4' if len(un) > 65535 else 'u2')
    s.j['m']['seam'] = 1
    if kn: s.j['m']['kn'] = kn
    else: s.j['m'].pop('kn', None)
    if gone: out['kb'] = kb.astype('u2').ravel(); out['sf'] = sf
    return s, out, note

def job(a):
    key, B, apply, E, K = a; s, out, note = solve(key, B, apply, E, K)
    if out is not None: paint_flat.write(s.path, s.j, out)
    note['tris'] = [len(s.A['gi']) // 3, len((out or s.A)['gi']) // 3]; return key, note

if __name__ == '__main__':
    apply = '--apply' in sys.argv; rest = [a for a in sys.argv[1:] if not a.startswith('--')]; keys = sorted(os.path.basename(f)[:-4] for f in glob.glob(D + 't/*.cut')); only = [a for a in rest if '_' in a and not a.endswith('.csv')]
    with Pool(int(os.environ.get('JOBS', 4))) as pool:
        B0 = dict(pool.imap_unordered(border_points, keys, 8)); B = {k: v and v[0] for k, v in B0.items()}; low = {k: v and v[1] for k, v in B0.items()}; kbs = {k: v and v[2] for k, v in B0.items()}
        def kerbs(k): x, z = map(int, k.split('_')); return {(dx, dz): kbs.get(f'{x + dx}_{z + dz}') for dx in (-1, 0, 1) for dz in (-1, 0, 1) if dx or dz}
        def around(k): x, z = map(int, k.split('_')); return {d: low.get(f'{x + d[0]}_{z + d[1]}') for d in ((1, 0), (-1, 0), (0, 1), (0, -1))}
        def near(k): x, z = map(int, k.split('_')); return {(dx, dz): B.get(f'{x + dx}_{z + dz}') for dx in (-1, 0, 1) for dz in (-1, 0, 1) if dx or dz}
        res = list(pool.imap_unordered(job, [(k, near(k), apply, around(k), kerbs(k)) for k in (only or keys)], 4))
    tot = lambda f: sum(f(n) for _, n in res)
    print(dict(tiles=len(res), joints=tot(lambda n: n.get('joints', 0)), welded=tot(lambda n: n.get('welded', 0)), slivers=tot(lambda n: len(n.get('slivers', []))), ramp=tot(lambda n: n.get('ramp', 0)), steps=tot(lambda n: n.get('skirts', 0)) // 2, faced=tot(lambda n: n.get('had', 0)) // 2, border=tot(lambda n: n.get('border', 0)), kerbs_next_door=tot(lambda n: n.get('kn', 0)), tris=(tot(lambda n: n['tris'][0]), tot(lambda n: n['tris'][1])), biggest=max((n['tris'][1], k) for k, n in res)))
    print('slivers', [q for _, n in res for q in n.get('slivers', [])][:60])
    if not apply:
        o = sorted((p for _, n in res for p in n.get('open', [])), key=lambda p: -p[2]); c = np.array([p[2] for p in o]) if o else np.zeros(0)
        print('open joints by gap: >1 cm', int((c > 1).sum()), '>3 cm', int((c > 3).sum()), '>10 cm', int((c > 10).sum()), 'worst', [(round(x, 1), round(z, 1), round(g, 1)) for x, z, g in o[:12]])
        for r in rest:
            if r.endswith('.csv'):
                with open(r, 'w', newline='') as f: w = csv.writer(f); w.writerow(['x', 'z', 'gap_cm']); w.writerows((round(x, 2), round(z, 2), round(g, 1)) for x, z, g in o)
        sys.exit(1 if (c > 10).any() or (c > 3).sum() > 20 or tot(lambda n: n.get('had', 0)) < .99 * tot(lambda n: n.get('skirts', 0)) else 0)     # what is left lies at the shore or is under a hand's width long
