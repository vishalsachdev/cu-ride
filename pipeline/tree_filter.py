"""Fake trees out, thin crowns corrected. The crown extraction in build_tiles.py makes a tree from any lidar return over 3 m that the survey
classed as vegetation. Some of those are no trees: single stray returns 30 to 40 m up over a lawn, poles and masts, wall and roof edges.
Each tree is judged by the lidar cells of its own top half, never by its name or place:

  stray    3 returns or fewer make up everything over half height within 3 m: a bird or a false return              -> removed
  pole     1 to 4 cells of 1 m2 over half height within 3 m, over 6 times as tall as wide, or a row of returns one cell wide (wires, crane, pylon) -> removed (not replaced by an invented object)
  wall     the top half is a line of cells against a building that is about as high                               -> removed
  spike    the top looks like one of the above, but solid leaf mass (9 cells or more) stands in the crown's disc   -> kept, height from that mass
  sliver   a real crown cell inside closed canopy, cut too narrow by the watershed                                 -> radius raised to height / SLENDER

A tree with a survey record or a species is never removed; its height and radius may be corrected.
build_tiles.py calls apply() on the crown list. Run this file to correct tiles that exist (only their tree block is rewritten), then extract_trees.py and tools/pack_bins.mjs:
  .venv/bin/python pipeline/tree_filter.py [--apply] [--report raw/tree_filter.tsv]
Control: --control judges the surveyed trees as if they had no record and prints how many would be lost, by species."""
import json, os, struct, sys, glob, gzip, numpy as np, scipy.ndimage as ndi
RAW = 'raw'; T = 256
HMIN = 8.            # m. Below this a real young tree can have as few returns as a stray one: only the wall rule applies there
SLENDER = 8.         # height / crown radius of the narrowest crown we draw for a tree without a record
W = 7                # half window for the crown, cells
FIND = 14            # half window to find the measured top again (a trunk may have been moved off a road), cells
CLASSES = ('ok', 'stray', 'pole', 'wall', 'spike', 'sliver')
_L = {}
def lidar():
    if not _L:
        with np.load(f'{RAW}/lidar.npz') as d:
            _L.update(veg=d['veg'], g=d['grnd'], nv=d['nveg'], bld=d['bld'], X0=int(d['X0']), Z0=int(d['Z0']))
        # solid leaf mass: 3 x 3 m of cells that all hold returns over 3 m, more than 2 m from any building return
        g = _L['g']; q = ndi.minimum_filter(np.where(np.isfinite(g) & (g > 0), g, 1e4).astype('f4'), 5); solid = _L['veg'] - np.where(q < 9e3, q, 1e4) > 3
        _L['solid'] = ndi.binary_opening(solid & ~ndi.binary_dilation(_L['bld'] > 0, iterations=2), np.ones((3, 3)))
    return _L
def features(x, z, h, r, chunk=8000):
    """For each tree: A cells and P returns in the connected top half of its crown, h2 = height with the top two returns' cells left out,
    B = share of those cells that touch a building at least 0.8 as high, found = the measured top was found again."""
    L = lidar(); H, Wd = L['veg'].shape; n = len(x); out = {k: np.zeros(n, 'f4') for k in ('A', 'P', 'h2', 'B', 'found', 'A2', 'P2', 'N3', 'P3', 'maj', 'mnr', 'B2', 'B3', 'M', 'hm')}
    k = 2 * W + 1; oy, ox = np.mgrid[-W:W + 1, -W:W + 1]; kf = 2 * FIND + 1; fy, fx = np.mgrid[-FIND:FIND + 1, -FIND:FIND + 1]
    def grab(name, j, i, oy=oy, ox=ox): return L[name][j[:, None, None] + oy, i[:, None, None] + ox]
    def grow(seed, mask):
        c = seed & mask
        for _ in range(2 * W):
            p = np.pad(c, ((0, 0), (1, 1), (1, 1))); d = np.zeros_like(c)
            for a in (0, 1, 2):
                for b in (0, 1, 2): d |= p[:, a:a + k, b:b + k]
            d &= mask
            if (d == c).all(): break
            c = d
        return c
    def height(j, i, *o):
        v = grab('veg', j, i, *o); g = grab('g', j, i, *o).astype('f4'); g[g <= 0] = np.nan
        with np.errstate(all='ignore'):
            import warnings; warnings.simplefilter('ignore'); m = np.nanmedian(g, axis=(1, 2))
        m = np.where(np.isfinite(m), m, 0)[:, None, None]; g = np.where(np.isfinite(g), g, m); c = np.where(v > 0, v - g, 0); c[(c < 0) | (c > 42.5)] = 0
        return c, g
    for a in range(0, n, chunk):
        s = slice(a, a + chunk); X, Z, HH, R = (np.asarray(q[s], 'f8') for q in (x, z, h, r)); m = len(X); I = np.arange(m)
        i = np.clip(np.floor(X - L['X0']).astype(int), 2 * FIND, Wd - 2 * FIND - 1); j = np.clip(np.floor(Z - L['Z0']).astype(int), 2 * FIND, H - 2 * FIND - 1)
        j0, i0 = j, i
        c, _ = height(j, i, fy, fx); cost = np.abs(c - HH[:, None, None]) * 6 + np.hypot(fy, fx)[None]; cost[c <= 0] = 1e6; q = cost.reshape(m, -1).argmin(1)      # the measured top, near the trunk
        jj, ii = q // kf - FIND, q % kf - FIND; found = np.abs(c.reshape(m, -1)[I, q] - HH) < .8
        jj[~found] = 0; ii[~found] = 0; j = j + jj; i = i + ii
        c, g = height(j, i); nv = grab('nv', j, i); b = grab('bld', j, i); b = np.where(b > 0, b - g, 0)
        seed = np.zeros_like(c, bool); seed[:, W, W] = True
        top = grow(seed, c > .5 * HH[:, None, None])
        A = top.sum((1, 2)); P = (nv * top).sum((1, 2))
        srt = np.sort(np.where(top, c, 0).reshape(m, -1), 1); h2 = srt[:, -3]                                   # third highest cell of the top half
        near = np.zeros_like(top); pb = np.pad(b > .8 * HH[:, None, None], ((0, 0), (1, 1), (1, 1)))
        for u in (0, 1, 2):
            for v in (0, 1, 2): near |= pb[:, u:u + k, v:v + k]
        nb = np.zeros_like(top); pb = np.pad(b > 2.5, ((0, 0), (1, 1), (1, 1)))
        for u in (0, 1, 2):
            for v in (0, 1, 2): nb |= pb[:, u:u + k, v:v + k]
        # leaf-off crowns are full of holes: everything over half height within 3 m counts, connected or not; and the extent of what stands within 6 m along and across its main direction
        hi = c > .5 * HH[:, None, None]; d3 = (np.hypot(oy, ox) <= 3.)[None]; N3 = (hi & d3).sum((1, 2)); P3 = (nv * (hi & d3)).sum((1, 2)); e = hi & (np.hypot(oy, ox) <= 6.)[None]; ne = np.maximum(1, e.sum((1, 2)))
        mx = (e * ox).sum((1, 2)) / ne; my = (e * oy).sum((1, 2)) / ne; xx = (e * ox * ox).sum((1, 2)) / ne - mx * mx; yy = (e * oy * oy).sum((1, 2)) / ne - my * my; xy = (e * ox * oy).sum((1, 2)) / ne - mx * my
        tr = (xx + yy) / 2; de = np.sqrt(((xx - yy) / 2) ** 2 + xy ** 2); maj = np.sqrt(np.maximum(0, tr + de)); mnr = np.sqrt(np.maximum(0, tr - de))
        # crown under a spike: what stands within 2.5 m at the height of the third highest cell there
        disc = (np.hypot(oy, ox) <= 2.6)[None]; around = np.where(disc, c, 0); around[:, W, W] = 0; sr = np.sort(around.reshape(m, -1), 1); hb = sr[:, -3]
        t2 = grow(disc & (c > .5 * hb[:, None, None]) & (hb[:, None, None] > 3), (c > .5 * hb[:, None, None]))
        cm, _ = height(j0, i0, fy, fx); ms = grab('solid', j0, i0, fy, fx) & (np.hypot(fy, fx)[None] <= np.clip(R * .85, 2.2, 10)[:, None, None]); M = ms.sum((1, 2))      # solid mass in the tree's own disc, and its height (80 % level: the high returns can stand over the mass itself)
        so = np.sort(np.where(ms, cm, 0).reshape(m, -1), 1); hm = so[I, np.clip(so.shape[1] - 1 - (M * .2).astype(int), 0, None)]
        for key, val in (('M', M), ('hm', hm), ('A', A), ('P', P), ('h2', h2), ('B', (near & top).sum((1, 2)) / np.maximum(1, A)), ('found', found), ('A2', t2.sum((1, 2))), ('P2', (nv * t2).sum((1, 2))), ('N3', N3), ('P3', P3), ('maj', maj), ('mnr', mnr), ('B2', (nb & t2).sum((1, 2)) / np.maximum(1, t2.sum((1, 2)))), ('B3', (near & hi & d3).sum((1, 2)) / np.maximum(1, N3))): out[key][s] = val
        out.setdefault('hb', np.zeros(n, 'f4'))[s] = hb
    return out
def judge(x, z, h, r, rec, hmin=HMIN):
    """class, new height, new radius, remove mask. rec = the tree has a survey record or a species."""
    h = np.asarray(h, 'f8'); r = np.asarray(r, 'f8'); rec = np.asarray(rec, bool); F = features(x, z, h, r)
    A, P, h2, B, ok, A2, P2, hb, N3, P3, maj, mnr, B2, B3, M, hm = (F[k] for k in ('A', 'P', 'h2', 'B', 'found', 'A2', 'P2', 'hb', 'N3', 'P3', 'maj', 'mnr', 'B2', 'B3', 'M', 'hm'))
    test = (h >= hmin) & (ok > 0)
    cls = np.zeros(len(h), int); nh, nr = h.copy(), r.copy()
    line = test & (maj > 1.6) & (mnr < .62) & (maj > 3.5 * mnr)                                          # returns in a row: wires, a crane arm, a wall the survey did not class as building
    thin = test & ((N3 <= 2) | ((N3 <= 4) & (h / (2 * np.sqrt(N3 / np.pi)) > 6.)) | line)
    wall = (test | ((h >= 3) & (ok > 0) & ~rec)) & ~thin & (B >= .8) & (B3 >= .7)                         # eaves are as wrong at 4 m: 20 of 20 random ones under 8 m were house edges in the raw lidar
    real = M >= 9                                                                                         # solid leaf mass stands in the tree's own disc: a tree, whatever its top says
    spike = (thin | wall) & real; thin &= ~real; wall &= ~real
    cls[thin] = np.where(P3[thin] <= 3, 1, 2); cls[wall] = 3; cls[spike] = 4
    nh[spike] = np.clip(np.minimum(hm, h)[spike], 3.3, None)
    bad = np.isin(cls, (1, 2, 3)); gone = bad & ~rec
    keep = bad & rec; sm = keep & (cls != 3); nh[sm] = np.where((hb[sm] >= 3.2) & (hb[sm] < h[sm]), hb[sm], 3.6); nr[keep] = np.clip(nr[keep], 1.2, np.maximum(1.2, .45 * nh[keep]))   # its height was not measured: the small crown build_tiles gives a surveyed tree without returns
    sl = ~gone & (nh > HMIN) & (nh / nr > SLENDER * 1.01); cls[sl & (cls == 0)] = 5; nr[sl] = nh[sl] / SLENDER
    return cls, nh, nr, gone, F
def not_canopy(tx, tz, canopy, hmin=3.):
    """The cells of one tile's lidar canopy (1 m, bool) that are wall, wire, pole or stray returns by the same rules as for a tree: each cell is judged as the top of a crown 2.5 m wide.
    check_data.py leaves them out of the canopy that crowns have to cover. No 8 m floor here: a lamp post or a wall is as wrong at 5 m, and a young tree has its solid mass."""
    L = lidar(); j, i = np.nonzero(canopy); x = tx * T + i + .5; z = tz * T + j + .5; at = np.floor(z - L['Z0']).astype(int), np.floor(x - L['X0']).astype(int)
    g = L['g'][at].astype('f4'); g[~(g > 0)] = np.nan; h = L['veg'][at] - np.where(np.isfinite(g), g, np.nanmedian(g)); out = np.zeros_like(canopy)
    gone = judge(x, z, h, np.full(len(x), 2.5), np.zeros(len(x), bool), hmin)[3]; out[j[gone], i[gone]] = True
    return out
def apply(crowns, quiet=False):
    """build_tiles crown list [(x, z, h, r, species, leaf type, surveyed)] -> the same list without the fakes"""
    if not crowns: return crowns
    x, z, h, r = (np.array([c[k] for c in crowns], 'f8') for k in range(4)); rec = np.array([bool(c[6]) or bool(c[4]) for c in crowns])
    cls, nh, nr, gone, _ = judge(x, z, h, r, rec)
    if not quiet: print('tree filter', table(cls, gone, rec), flush=True)
    _L.clear()
    return [(c[0], c[1], float(nh[k]), float(nr[k]), *c[4:]) if cls[k] else c for k, c in enumerate(crowns) if not gone[k]]
def table(cls, gone, rec):
    return {n: dict(removed=int((gone & (cls == k)).sum()), corrected=int((~gone & (cls == k)).sum()), of_which_recorded=int((~gone & rec & (cls == k)).sum())) for k, n in enumerate(CLASSES) if k}
def tile(path, fn):
    """rewrite only the tree block of one tile; fn(tx, tz, rows) -> new rows or None"""
    b = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', b[:4])[0]; j = json.loads(b[4:4 + n]); body = b[4 + n:]
    if 'tr' not in j['a']: return 0
    tx, tz = map(int, os.path.basename(path)[:-4].split('_')); hdr, out, off, ch = {}, [], 0, 0
    for name, (dt, o, c) in j['a'].items():
        a = np.frombuffer(body, '<' + dt, c, o)
        if name == 'tr':
            q = fn(tx, tz, a.reshape(-1, 6))
            if q is None: return 0
            a = q.astype('<u2').ravel(); ch = 1
        d = a.tobytes(); pad = (-len(d)) % 4; hdr[name] = [dt, off, int(a.size)]; out.append(d + b'\0' * pad); off += len(d) + pad
    j['a'] = hdr; h = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode(); h += b' ' * (-len(h) % 4)
    with open(path + '.n', 'wb') as f: f.write(gzip.compress(struct.pack('<I', len(h)) + h + b''.join(out), 8))
    os.replace(path + '.n', path); return ch
def main():
    a = sys.argv[1:]; files = sorted(glob.glob('public/data/t/*.cut')); rows = {}
    def read(tx, tz, q): rows[tx, tz] = q.copy()
    for p in files: tile(p, read)
    K = list(rows); q = np.concatenate([rows[k] for k in K]); at = np.cumsum([0] + [len(rows[k]) for k in K]); org = np.repeat(np.array(K) * T, np.diff(at), 0)
    x = org[:, 0] + q[:, 0] / 100; z = org[:, 1] + q[:, 1] / 100; h = q[:, 2] / 100; r = q[:, 3] / 100; s = q[:, 4]; rec = (s > 0) | ((q[:, 5] & 2) > 0)
    if '--control' in a:
        sp = json.load(open('public/data/index.json'))['species']; k = np.flatnonzero(rec & (h >= HMIN)); cls, _, _, gone, F = judge(x[k], z[k], h[k], r[k], np.zeros(len(k), bool))
        print('surveyed trees over', HMIN, 'm:', len(k), 'would be removed:', int(gone.sum()), {n: int((gone & (cls == c)).sum()) for c, n in enumerate(CLASSES) if c in (1, 2, 3)})
        for n in ('Populus', 'Quercus robur', 'Juniperus', 'Thuja', 'Taxodium', 'Picea', 'Pinus', 'Ginkgo', 'Carpinus', 'Quercus', 'Acer', 'Ulmus'):
            m = np.isin(s[k], [i + 1 for i, v in enumerate(sp) if v.startswith(n)]); w = 2 * np.sqrt(np.maximum(F['N3'][m], 1) / np.pi); print(f"  {n:14s} n={m.sum():5d} removed={int((gone & m).sum()):3d}  height/width within 3 m: median {np.median(h[k][m] / w):.1f}  99 % {np.percentile(h[k][m] / w, 99):.1f}")
        return
    cls, nh, nr, gone, F = judge(x, z, h, r, rec); print('trees', len(x), json.dumps(table(cls, gone, rec)), 'top not found', int(((F['found'] == 0) & (h >= HMIN)).sum()))
    if '--report' in a:
        with open(a[a.index('--report') + 1], 'w') as o:
            o.write('x\tz\tclass\tremoved\trecord\th\tr\tnew_h\tnew_r\tcells3m\treturns3m\twall\n')
            for k in np.flatnonzero(cls): o.write(f"{x[k]:.2f}\t{z[k]:.2f}\t{CLASSES[cls[k]]}\t{int(gone[k])}\t{int(rec[k])}\t{h[k]:.2f}\t{r[k]:.2f}\t{nh[k]:.2f}\t{nr[k]:.2f}\t{int(F['N3'][k])}\t{int(F['P3'][k])}\t{F['B3'][k]:.2f}\n")
    if '--apply' not in a: print('nothing written (use --apply)'); return
    from build_tiles import merge_rims      # rim fragments once more, with the corrected radii (build_tiles.py does the same)
    left = np.flatnonzero(~gone); m = merge_rims([(x[k], z[k], nh[k], nr[k], int(k), '', bool(rec[k])) for k in left]); stay = np.array([c[4] for c in m]); fold = np.setdiff1d(left, stay); nr[stay] = [c[3] for c in m]; gone[fold] = True
    q[:, 2] = np.rint(nh * 100); q[:, 3] = np.rint(nr * 100); new = {}
    for i, k in enumerate(K):
        u = slice(at[i], at[i + 1])
        if gone[u].any() or (cls[u] > 0).any() or (q[u] != rows[k]).any(): new[k] = (rows[k], q[u][~gone[u]])
    def write(tx, tz, now):
        if (tx, tz) not in new: return None
        old, nq = new[tx, tz]
        if now.shape != old.shape or (now != old).any(): raise SystemExit(f'tile {tx}_{tz} changed while the filter ran: run it again')
        return nq
    print('tiles rewritten', sum(tile(p, write) for p in files), 'of', len(files), '; now run pipeline/extract_trees.py and tools/pack_bins.mjs')
if __name__ == '__main__': main()
