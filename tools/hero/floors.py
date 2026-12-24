"""Raised walking floors of the hero landmarks (terraces, plazas, stairs) as a small height map, so that people stand on them and not in them.
    .venv/bin/python tools/hero/floors.py            all landmarks -> public/landmarks/hero/floors.dat   (run after a model or the terrain changed; about 40 s)
Reads the near level of every <slug>.bin and the live ground (public/data/heights.cut). A cell of half a metre is a floor when the lowest upward face above the ground has 2 m of free height over it
and lies at most 9 m up; ground that carries no floor stays 0. Cells inside the walls (the "collide" rings) stay 0 as well.
File: gzip of [u32 length][json {cell, base step, maps: [{slug, x, z, w, h, y0, at}]}][u8 maps]; height = y0 + (value - 1) * 0.04 m. Read by src/landmarks_hero/floors.ts."""
import glob, gzip, json, os, struct, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from live_ground import ground
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'landmarks', 'hero'); C = .5; STEP = .04
def near(slug):
    b = open(os.path.join(D, slug + '.bin'), 'rb').read(); h = json.loads(b[12:12 + struct.unpack('<I', b[8:12])[0]]); l = next(l for l in h['levels'] if l['kind'] == 'near')
    P = np.frombuffer(b, '<i2', l['verts'] * 3, l['pos'][0]).reshape(-1, 3) / 100.; return P, np.frombuffer(b, '<u4' if l['idx32'] else '<u2', l['idx'][1], l['idx'][0]).reshape(-1, 3).astype(int)
def inside(ring, X, Z):
    r = np.asarray(ring, float).reshape(-1, 2); c = np.zeros(X.shape, bool); j = len(r) - 1
    for i in range(len(r)):
        (xi, zi), (xj, zj) = r[i], r[j]; m = (zi > Z) != (zj > Z); c ^= m & (X < (xj - xi) * (Z - zi) / ((zj - zi) or 1e-9) + xi); j = i
    return c
maps, body = [], b''
for f in sorted(glob.glob(os.path.join(D, '*.json'))):
    slug = os.path.basename(f)[:-5]
    if slug in ('index', 'slots') or not os.path.exists(f[:-5] + '.bin'): continue
    J = json.load(open(f)); P, F = near(slug); ya = np.radians(J.get('yaw', 0) or 0); c, s = np.cos(ya), np.sin(ya); W = np.stack([J['x'] + P[:, 0] * c + P[:, 2] * s, J['y'] + P[:, 1], J['z'] - P[:, 0] * s + P[:, 2] * c], 1)
    A, B, Q = W[F[:, 0]], W[F[:, 1]], W[F[:, 2]]; n = np.cross(B - A, Q - A); L = np.linalg.norm(n, axis=1); ok = (np.abs(n[:, 1]) > .02 * L) & (L > 1e-6); up = n[:, 1] / np.maximum(L, 1e-9); A, B, Q, up = A[ok], B[ok], Q[ok], up[ok]
    x0, z0 = np.floor(W[:, 0].min()), np.floor(W[:, 2].min()); w, h = int((W[:, 0].max() - x0) / C) + 2, int((W[:, 2].max() - z0) / C) + 2; cells = [[] for _ in range(w * h)]
    lo, hi = np.minimum(np.minimum(A, B), Q), np.maximum(np.maximum(A, B), Q); I0, I1 = np.ceil((lo[:, 0] - x0) / C - .5).astype(int), np.floor((hi[:, 0] - x0) / C - .5).astype(int); K0, K1 = np.ceil((lo[:, 2] - z0) / C - .5).astype(int), np.floor((hi[:, 2] - z0) / C - .5).astype(int)
    for t in np.flatnonzero((I1 >= I0) & (K1 >= K0)):
        a, b, q = A[t], B[t], Q[t]; X, Z = np.meshgrid(x0 + (np.arange(I0[t], I1[t] + 1) + .5) * C, z0 + (np.arange(K0[t], K1[t] + 1) + .5) * C); d = (b[2] - q[2]) * (a[0] - q[0]) + (q[0] - b[0]) * (a[2] - q[2])
        if abs(d) < 1e-9: continue
        u = ((b[2] - q[2]) * (X - q[0]) + (q[0] - b[0]) * (Z - q[2])) / d; v = ((q[2] - a[2]) * (X - q[0]) + (a[0] - q[0]) * (Z - q[2])) / d; m = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6); y = u * a[1] + v * b[1] + (1 - u - v) * q[1]
        for r, k in zip(*np.nonzero(m)): cells[(K0[t] + r) * w + I0[t] + k].append((y[r, k], up[t]))
    X, Z = np.meshgrid(x0 + (np.arange(w) + .5) * C, z0 + (np.arange(h) + .5) * C); solid = np.zeros((h, w), bool)
    for r in J.get('collide', []): solid |= inside(r, X, Z)
    for r in J.get('circles', []): solid |= np.hypot(X - r[0], Z - r[1]) < r[2]
    H = np.full(w * h, np.nan); G = np.zeros(w * h)
    for i, l in enumerate(cells):
        if not l or solid.flat[i]: continue
        g = G[i] = ground(float(X.flat[i]), float(Z.flat[i])); l.sort(); shell = 0      # shell: how many solid parts the column is in, counted from below
        for j, (y, k) in enumerate(l):
            if k < -.5 and y > g + 1.9 and shell <= 0: break                              # an underside high over the ground: a canopy, one walks below it
            shell += int(k < 0) - int(k > 0)
            if k < .7 or y < g - .3: continue
            if y > g + 9: break
            if all(q[0] < y + .06 or q[0] > y + 2 for q in l[j + 1:]): H[i] = y if y > g + .04 else np.nan; break
    # only floors one can walk up to: from the ground by steps of at most 0.45 m, then from cell to cell (no sills, ledges or flat roofs)
    H = H.reshape(h, w); G = G.reshape(h, w); good = np.zeros((h, w), bool); q = [(r, k) for r, k in zip(*np.nonzero(~np.isnan(H))) if H[r, k] - (G[r, k] or -99) < .45]
    for r, k in q: good[r, k] = True
    while q:
        r, k = q.pop()
        for r2, k2 in ((r + 1, k), (r - 1, k), (r, k + 1), (r, k - 1)):
            if 0 <= r2 < h and 0 <= k2 < w and not good[r2, k2] and not np.isnan(H[r2, k2]) and abs(H[r2, k2] - H[r, k]) < .45: good[r2, k2] = True; q.append((r2, k2))
    # and wide decks reached some other way (Krannert plaza): 25 m2 or more without a step
    seen = good.copy()
    for r0, k0 in zip(*np.nonzero(~np.isnan(H) & ~good)):
        if seen[r0, k0]: continue
        q = [(r0, k0)]; seen[r0, k0] = True; comp = []
        while q:
            r, k = q.pop(); comp.append((r, k))
            for r2, k2 in ((r + 1, k), (r - 1, k), (r, k + 1), (r, k - 1)):
                if 0 <= r2 < h and 0 <= k2 < w and not seen[r2, k2] and not np.isnan(H[r2, k2]) and abs(H[r2, k2] - H[r, k]) < .3: seen[r2, k2] = True; q.append((r2, k2))
        if len(comp) >= 100 and slug in ('krannert',): good[tuple(np.array(comp).T)] = True; print('   deck', len(comp) / 4, 'm2 at', round(float(np.median([H[c] for c in comp])) - J['y'], 2), 'near', X[comp[0]], Z[comp[0]])
    H[~good] = np.nan; k = int(good.sum())
    if k < 40: print(slug, k, 'cells, none kept'); continue
    r, q = np.nonzero(good); a0, a1, b0, b1 = r.min(), r.max() + 1, q.min(), q.max() + 1; H = H[a0:a1, b0:b1]; y0 = float(np.nanmin(H)); V = np.where(np.isnan(H), 0, np.clip(np.round((np.nan_to_num(H) - y0) / STEP) + 1, 1, 255)).astype(np.uint8)
    maps.append(dict(slug=slug, x=float(x0 + b0 * C), z=float(z0 + a0 * C), w=int(V.shape[1]), h=int(V.shape[0]), y0=round(y0, 3), at=len(body))); body += V.tobytes(); print(slug, k, 'cells', V.shape, 'y', round(y0 - J['y'], 2), 'to', round(float(np.nanmax(H)) - J['y'], 2), flush=True)
j = json.dumps(dict(cell=C, step=STEP, maps=maps), separators=(',', ':')).encode(); out = gzip.compress(struct.pack('<I', len(j)) + j + body, 9, mtime=0); open(os.path.join(D, 'floors.dat'), 'wb').write(out); print('floors.dat', len(out), 'bytes, raw', len(body))
