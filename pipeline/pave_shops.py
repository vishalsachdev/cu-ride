"""In streets with shops the ground between curb and building front is paving, not lawn (the aerial photo shows pavement up to
the facades). Patches the ground classes (gl, gp, gi, sf, wg) of the finished tiles; run after build_tiles.py.
Paved: lawn/grass within reach of both a carriageway and a shop-row building (the two distances add to REACH at most), where
the NAIP photo is not green (under a mapped tree crown the green is canopy, not ground). Trunks keep a soil opening. No record
says which is brick, so it is all concrete (sidewalk class). A shop-row building holds or touches a mapped use (uses.json)
with at least CLUSTER uses within 80 m, or stands wall to wall with one.
  .venv/bin/python pipeline/pave_shops.py [--dry]      a second run changes 0 m2"""
import glob, json, os, sys
import numpy as np, shapely, mapbox_earcut as earcut
from PIL import Image
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from shapely import STRtree
from shapely.ops import unary_union
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat, road_flat
from common import RAW, S, W, N, E
Image.MAX_IMAGE_PIXELS = None
T = 256; REACH = 17.; CLUSTER = 3; PHOTO_EXG = 8.   # PHOTO_EXG as in build_tiles.photo_green
KERB = .12; ROAD, PAVE, GRASS, LAWN = 0, 5, 7, 8; SOFT = (GRASS, LAWN)

_im = None
def green(x, z):
    global _im
    if _im is None:
        a = np.asarray(Image.open(f'{RAW}/naip.jpg')).astype('i2'); _im = ndi.uniform_filter((a[:, :, 1] * 2 - a[:, :, 0] - a[:, :, 2]).astype('f4'), 5)
    h, w = _im.shape; lon = -88.22840 + x / (111320 * np.cos(np.radians(40.10985))); lat = 40.10985 - z / 110950
    return _im[np.clip(((N - lat) / (N - S) * h).astype(int), 0, h - 1), np.clip(((lon - W) / (E - W) * w).astype(int), 0, w - 1)] > PHOTO_EXG

def shop_rows():
    """Footprints (world x, z) of the shop-row buildings."""
    B = []
    for p in glob.glob('public/data/t/*.cut'):
        tx, tz = map(int, os.path.basename(p)[:-4].split('_'))
        for b in paint_flat.read(p)[0]['m'].get('b', []):
            q = np.asarray(b['p'], float).reshape(-1, 2) / 100. + (tx * T, tz * T)
            if len(q) >= 3: B.append(shapely.make_valid(shapely.polygons(q)))
    U = np.array([[u[2], u[3]] for u in json.load(open('public/data/uses.json'))], float); tree = STRtree(B)
    near = cKDTree(U); dense = np.array([len(v) >= CLUSTER for v in near.query_ball_point(U, 80)])
    shops = set(tree.query(shapely.points(U[dense]), 'dwithin', 4.)[1].tolist())
    for _ in range(2): shops |= set(tree.query([B[i] for i in shops], 'dwithin', 1.)[1].tolist())
    return [B[i] for i in sorted(shops)]

def tris(A):
    g = A['gp'].reshape(-1, 3) / 100.; t = A['gi'].reshape(-1, 3).astype(np.int64); return g, t, A['gl'][t[:, 0]]

def roads(tx, tz, cache={}):
    out = []
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            k = (tx + i, tz + j)
            if k not in cache:
                p = f'public/data/t/{k[0]}_{k[1]}.cut'; cache[k] = None
                if os.path.exists(p):
                    g, t, c = tris(paint_flat.read(p)[1]); v = g[t[c == ROAD]][:, :, [0, 2]] + (k[0] * T, k[1] * T)
                    if len(v): cache[k] = shapely.simplify(shapely.union_all(shapely.polygons(v).tolist(), grid_size=.02), .2)
            if cache[k] is not None: out.append(cache[k])
    return unary_union(out) if out else None

def zone(tx, tz, shops, stree):
    bx = shapely.box(tx * T, tz * T, tx * T + T, tz * T + T); idx = stree.query(bx, 'dwithin', REACH)
    if not len(idx): return None
    R = roads(tx, tz)
    if R is None: return None
    reach = bx.buffer(REACH + 1); R = R.intersection(reach); B = unary_union([shops[i] for i in idx])
    keep_off = [STRUCT.geometries[i].buffer(8) for i in STRUCT.query(bx, 'dwithin', 8)]   # ground at a bridge or underpass is structures.py's, not a shopfront
    z = unary_union([R.buffer(g + 1.5, quad_segs=4).intersection(B.buffer(REACH - g, quad_segs=4)) for g in np.arange(0, REACH, 2.)])
    z = z.intersection(bx)
    return z.difference(unary_union(keep_off)) if keep_off else z

def cut_green(z, A, tx, tz):
    """Takes green ground (seen in the photo, not under a crown) and the trunks' openings out of the zone."""
    x0, z0, x1, z1 = z.bounds; X, Z = np.meshgrid(np.arange(np.floor(x0), x1) + .5, np.arange(np.floor(z0), z1) + .5); x, y = X.ravel(), Z.ravel()
    g = green(x, y)
    trunks = A['tr'].reshape(-1, 6) if 'tr' in A else np.zeros((0, 6))
    at = trunks[:, :2] / 100. + (tx * T, tz * T)
    if len(at):
        d, _ = cKDTree(at).query(np.c_[x, y]); g &= d > 4.     # a street tree's crown
    g = ndi.binary_opening(g.reshape(X.shape), np.ones((2, 2))).ravel()
    holes = [shapely.box(a - .5, b - .5, a + .5, b + .5) for a, b in zip(x[g], y[g])] + [shapely.box(a - .7, b - .7, a + .7, b + .7) for a, b in at]
    return z.difference(unary_union(holes)) if holes else z

def patch(A, z, tx, tz, base):
    """Relabels the soft ground inside z, splitting triangles on its edge. Returns (arrays, m2) or (None, 0)."""
    g, t, c = tris(A); soft = np.isin(c, SOFT)
    if not soft.any() or z.is_empty: return None, 0.
    local = shapely.set_precision(shapely.affinity.translate(z, -tx * T, -tz * T), .01)
    local = unary_union([p for p in shapely.get_parts(local) if p.geom_type in ('Polygon', 'MultiPolygon')]); shapely.prepare(local)
    if local.is_empty: return None, 0.
    k = np.nonzero(soft)[0]; P = g[t[k]]; poly = shapely.polygons(P[:, :, [0, 2]])
    hit = shapely.intersects(local, poly); k, P, poly = k[hit], P[hit], poly[hit]
    if not len(k): return None, 0.
    whole = shapely.covers(local, poly); area = float(shapely.area(poly[whole]).sum())
    cls = c.copy(); cls[k[whole]] = PAVE; dead = np.zeros(len(t), bool); extra_v, extra_c = [], []
    for i, tri, pl in zip(k[~whole], P[~whole], poly[~whole]):
        inside = shapely.intersection(pl, local, grid_size=.01); a = inside.area
        if a < .05: continue
        if pl.area - a < .05: cls[i] = PAVE; area += a; continue
        dead[i] = True; area += a
        for geom, lab in ((inside, PAVE), (shapely.difference(pl, local, grid_size=.01), c[i])):
            for p in getattr(geom, 'geoms', [geom]):
                if p.geom_type != 'Polygon' or p.area < .005: continue
                rings = [np.asarray(p.exterior.coords)[:-1]] + [np.asarray(r.coords)[:-1] for r in p.interiors]
                v = np.concatenate(rings); f = earcut.triangulate_float64(v, np.cumsum([len(r) for r in rings]).astype('u4')).reshape(-1, 3)
                y = road_flat.lattice(*GRID, v[:, 0] + tx * T, v[:, 1] + tz * T) + KERB - base   # on the height grid, as build_tiles.py puts every ground vertex
                u1, u2 = v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]; flip = u1[:, 0] * u2[:, 1] - u1[:, 1] * u2[:, 0] > 0   # all ground triangles wind the same way; a turned one is lit from below
                f[flip] = f[flip][:, [0, 2, 1]]
                extra_v.extend(np.c_[v[:, 0], y, v[:, 1]][f]); extra_c.extend([lab] * len(f))
    if area < .5: return None, 0.
    keep = ~dead; corners = g[t[keep]].reshape(-1, 3); labs = np.repeat(cls[keep], 3)
    if extra_v: corners = np.concatenate([corners, np.asarray(extra_v).reshape(-1, 3)]); labs = np.concatenate([labs, np.repeat(np.asarray(extra_c, 'u1'), 3)])
    key = np.c_[np.clip(np.round(corners * 100), 0, 65535).astype(np.int64), labs]
    u, inv = np.unique(key, axis=0, return_inverse=True)
    out = dict(A); out['gp'] = u[:, :3].astype('u2').ravel(); out['gl'] = u[:, 3].astype('u1'); out['gi'] = inv.ravel().astype('u4' if len(u) > 65535 else 'u2')
    X, Z = np.meshgrid(np.arange(T) + .5, np.arange(T) + .5); inz = shapely.contains_xy(local, X.ravel(), Z.ravel())
    sf = A['sf'].copy(); sel = inz & np.isin(sf, SOFT); sf[sel] = PAVE; out['sf'] = sf
    if 'wg' in out: wg = A['wg'].copy(); wg[sel] = 0; out['wg'] = wg
    return out, area

if __name__ == '__main__':
    j0, A0 = paint_flat.read('public/data/heights.cut'); m = j0['m']
    GRID = (A0['h'].reshape(m['h'], m['w']) / 100. + m['base'], m['x0'], m['z0'], m['step'])
    STRUCT = road_flat.structures(); dry = '--dry' in sys.argv; shops = shop_rows(); stree = STRtree(shops); total = 0.; tiles = 0; boxes = {'Main Quad': (-60, 180, 90, 420), 'house street (W Nevada area)': (-900, 700, -640, 960)}
    ctl = {n: 0. for n in boxes}
    for path in sorted(glob.glob('public/data/t/*.cut')):
        tx, tz = map(int, os.path.basename(path)[:-4].split('_'))
        if not len(stree.query(shapely.box(tx * T, tz * T, tx * T + T, tz * T + T), 'dwithin', REACH)): continue
        j, A = paint_flat.read(path)          # read just before writing: other scripts patch the same tiles
        z = zone(tx, tz, shops, stree)
        if z is None or z.is_empty: continue
        z = cut_green(z, A, tx, tz)
        for n, (a, b, c, d) in boxes.items():
            q = z.intersection(shapely.box(a, b, c, d))
            if not q.is_empty:
                out, m2 = patch(A, q, tx, tz, j['m']['base']); ctl[n] += m2
        out, m2 = patch(A, z, tx, tz, j['m']['base'])
        if out is None: continue
        total += m2; tiles += 1
        if not dry: paint_flat.write(path, j, out)
    print(f'{len(shops)} shop-row buildings; paved {total:.0f} m2 in {tiles} tiles' + (' (dry run)' if dry else ''), '; controls', {k: round(v) for k, v in ctl.items()})
