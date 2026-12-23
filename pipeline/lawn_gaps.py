"""Close the lawn that is only a gap between two mapped pavings. Three kinds, never where a tree stands:
  strip   lawn narrower than 0.7 m with a walk or plaza along at least 70 % of its rim: two outlines that miss each other. No air photo of 1 m can show it, nobody mows it
  row     the same up to 2.4 m wide, only when the 1 m air photo shows paving there
  chip    a shut-in piece of lawn, at least 80 % of its rim walk or plaza or kerb: under 1.5 m2 always; up to 80 m2 when the 1 m air photo shows bright paving there (a lawn in shadow or a dull one stays)
  .venv/bin/python pipeline/lawn_gaps.py --check [tx_tz ...]        changes nothing; lists them; exit 1 when more than 20 are left
  OUT=raw/x/t/ .venv/bin/python pipeline/lawn_gaps.py --apply       writes changed tiles there (default: in place). Changes gl gp gi (class of triangles) and sf only
Run after the steps that write ground classes and before or after seams.py; then pipeline/check_data.py."""
import glob, os, sys, json
from multiprocessing import Pool
import numpy as np, shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat, seams
D = seams.D; OUT = os.environ.get('OUT', D + 't/'); T = 25600; LAWN = (7, 8); PAVE = (4, 5, 6); W = .7

def parts(I, n): return connected_components(coo_matrix((np.ones(len(I)), (I[:, 0], I[:, 1])), (n, n)), directed=False)[1] if len(I) else np.arange(n)

def bare(s, q):
    """The air photo shows paving inside these triangles: grey and lit in nine of ten samples. No photo, or shadow: no."""
    seams.green(s, q.reshape(-1, 2)[:1])
    if seams.PHOTO is False: return False
    from common import W as X0, E as X1, S as Z0, N as Z1, xz2ll
    pg = shapely.union_all(shapely.polygons(q / 100.)); x0, z0, x1, z1 = pg.bounds; x, z = (v.ravel() for v in np.meshgrid(np.arange(x0 + .25, x1, .5), np.arange(z0 + .25, z1, .5))); m = shapely.contains_xy(pg, x, z)
    if m.sum() < 4: return False
    lon, lat = xz2ll(s.tx * 256 + x[m], s.tz * 256 + z[m]); h, w = seams.PHOTO.shape[:2]
    c = seams.PHOTO[np.clip(((Z1 - lat) * h / (Z1 - Z0)).astype(int), 0, h - 1), np.clip(((lon - X0) * w / (X1 - X0)).astype(int), 0, w - 1)].astype(float)
    return bool(((c[:, 1] - (c[:, 0] + c[:, 2]) / 2 < 6) & (c.mean(1) > 100)).mean() >= .9)

def less(a, b):
    """a without b. Where the exact overlay fails (nearly touching mitred corners) both are first set to a millimetre grid."""
    try: return shapely.difference(a, b)
    except shapely.errors.GEOSException: return shapely.difference(shapely.set_precision(shapely.buffer(a, 0), .001), shapely.set_precision(shapely.buffer(b, 0), .001))

def solve(key):
    s = seams.Tile(key); A = s.A; F = A['gi'].reshape(-1, 3).astype(np.int64); P = A['gp'].reshape(-1, 3).astype(np.int64); L = A['gl'][F[:, 0]].astype(int); Q = P[F][:, :, [0, 2]]
    area = np.abs((Q[:, 1, 0] - Q[:, 0, 0]) * (Q[:, 2, 1] - Q[:, 0, 1]) - (Q[:, 1, 1] - Q[:, 0, 1]) * (Q[:, 2, 0] - Q[:, 0, 0])) / 2e4; flat = area > 0; lawn = np.flatnonzero(flat & np.isin(L, LAWN)); note = []
    if not len(lawn): return key, note
    k = seams.key2(Q); a, b = k, np.roll(k, -1, 1); lo, hi = np.minimum(a, b), np.maximum(a, b); side = {}
    for t in np.flatnonzero(flat):
        for i in range(3): side.setdefault((lo[t, i], hi[t, i]), []).append(t)
    pos = {t: i for i, t in enumerate(lawn)}; pr = np.array([(pos[v[0]], pos[v[1]]) for v in side.values() if len(v) == 2 and v[0] in pos and v[1] in pos], int).reshape(-1, 2); ln = lambda e: np.hypot((e[0] // 65536) - (e[1] // 65536), (e[0] % 65536) - (e[1] % 65536)) / 100
    new = {}
    def rim(ts):
        ts = set(ts); r = dict(all=0., pave=0., kerb=0., edge=False, by={})
        for t in ts:
            for i in range(3):
                e = (lo[t, i], hi[t, i]); v = [q for q in side[e] if q != t]
                if any(q in ts for q in v): continue
                l = ln(e); r['all'] += l; c = L[v[0]] if v else -1; p0, p1 = e
                if (p0 // 65536 == p1 // 65536 and p0 // 65536 in (0, T)) or (p0 % 65536 == p1 % 65536 and p0 % 65536 in (0, T)): r['edge'] = True
                if c in PAVE: r['pave'] += l; r['by'][c] = r['by'].get(c, 0) + l
                elif 0 <= c <= 3: r['kerb'] += l
        return r
    def take(kind, ts, r):
        if not r['by'] or seams.planted(Q[ts], A): return
        c = max(r['by'], key=r['by'].get)
        for t in ts: new[t] = c
        m = Q[ts].reshape(-1, 2).mean(0) / 100; note.append((kind, round(float(s.tx * 256 + m[0]), 1), round(float(s.tz * 256 + m[1]), 1), round(float(area[ts].sum()), 2)))
    comp = parts(pr, len(lawn))
    order = np.argsort(comp, kind='stable'); cuts = np.flatnonzero(np.diff(comp[order])) + 1
    for g in np.split(order, cuts):
        ts = lawn[g]; ar = area[ts].sum()
        if ar > 80: continue
        r = rim(ts)
        if r['edge'] or r['pave'] + r['kerb'] < .8 * r['all'] or r['pave'] < .4 * r['all']: continue
        if ar < 1.5 or bare(s, Q[ts]): take('chip', ts, r)
    # strips: what an opening with a disc of the width takes away. Up to 0.7 m always; up to 2.4 m only when the photo shows paving there (rows of a one-metre raster drawn as lawn, row 14 of the scout's list)
    tri = shapely.polygons(Q[lawn] / 100.); whole = shapely.union_all(shapely.buffer(tri, .004, join_style='mitre'))
    for w in (W, 2.4):
        thin = less(whole, shapely.buffer(shapely.buffer(whole, -w / 2, join_style='mitre'), w / 2 + .03, join_style='mitre')); shapely.prepare(thin)
        cand = np.flatnonzero(shapely.intersects(thin, tri)); cand = cand[shapely.area(shapely.intersection(tri[cand], thin)) > .85 * area[lawn[cand]]]; on = np.zeros(len(lawn), bool); on[cand] = True
        for t in new: on[pos[t]] = False
        if not on.any(): continue
        q = pr[on[pr].all(1)] if len(pr) else pr; comp = parts(q, len(lawn))
        for c in np.unique(comp[on]):
            ts = lawn[on & (comp == c)]; r = rim(ts)
            if r['pave'] >= .7 * r['all'] and (w == W or bare(s, Q[ts])): take('strip' if w == W else 'row', ts, r)
    if new and '--apply' in sys.argv:
        ids = np.array(sorted(new)); L2 = np.repeat(L, 3).reshape(-1, 3); L2[ids] = np.array([new[t] for t in ids])[:, None]; at = {}
        for t in ids:
            for i in range(3): at[(lo[t, i], hi[t, i])] = new[t]
        for t in np.flatnonzero(~flat & np.isin(L, LAWN)):       # the upright face under it
            u = np.unique(k[t]); c = at.get((u[0], u[-1])) if len(u) == 2 else None
            if c is not None: L2[t] = c
        un, inv = np.unique(np.c_[P[F].reshape(-1, 3), L2.ravel()], axis=0, return_inverse=True); out = dict(A); out['gp'] = un[:, :3].astype('u2').ravel(); out['gl'] = un[:, 3].astype('u1'); out['gi'] = inv.ravel().astype('u4' if len(un) > 65535 else 'u2')
        sf = A['sf'].copy(); trunk = set(); 
        if 'tr' in A: t = A['tr'].reshape(-1, 6)[:, :2] // 100; trunk = set((t[:, 1].astype(int) * 256 + t[:, 0]).tolist())
        for t in ids:
            p = Q[t] / 100.; x0, z0 = np.floor(p.min(0)).astype(int); x1, z1 = np.ceil(p.max(0)).astype(int); pg = shapely.polygons(p)
            for z in range(z0, min(z1, 256)):
                for x in range(x0, min(x1, 256)):
                    o = z * 256 + x
                    if sf[o] in LAWN and o not in trunk and shapely.contains_xy(pg, x + .5, z + .5): sf[o] = new[t]
        out['sf'] = sf; os.makedirs(OUT, exist_ok=True); paint_flat.write(f'{OUT}{key}.cut', s.j, out)
    return key, note

if __name__ == '__main__':
    keys = [a for a in sys.argv[1:] if not a.startswith('--')] or sorted(os.path.basename(f)[:-4] for f in glob.glob(D + 't/*.cut'))
    with Pool(int(os.environ.get('JOBS', 4))) as pool: res = [r for r in pool.imap_unordered(solve, keys, 4) if r[1]]
    al = [(*n, k) for k, v in res for n in v]
    for kind in ('strip', 'row', 'chip'): q = sorted((n for n in al if n[0] == kind), key=lambda n: -n[3]); print(kind, len(q), 'pieces', round(sum(n[3] for n in q)), 'm2; biggest', q[:8])
    print('tiles', len(res))
    if '--check' in sys.argv: sys.exit(1 if len(al) > 20 else 0)
