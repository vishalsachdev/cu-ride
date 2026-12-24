"""In streets with shops the ground between curb and building front is paving, not lawn (the aerial photo shows pavement up to
the facades). Patches the ground classes (gl, gp, gi, sf, wg) of the finished tiles; run after build_tiles.py.
Paved: lawn/grass within reach of both a carriageway and a shop-row building (the two distances add to REACH at most), where
the NAIP photo is not green (under a mapped tree crown the green is canopy, not ground). Trunks keep a soil opening. No record
says which is brick, so it is all concrete (sidewalk class). A shop-row building holds or touches a mapped use (uses.json)
with at least CLUSTER uses within 80 m, or stands wall to wall with one.
  .venv/bin/python pipeline/pave_shops.py [--dry]      a second run changes 0 m2, but not on tiles that terrain_green.py has corrected since
  .venv/bin/python pipeline/pave_shops.py --combs [--dry] [tx_tz ...]      only the teeth of lawn that 2 m steps in the reach once left in this paving,
      where the corrected photo (raw/terrain/naip.jpg) is not green either. Writes OUT or public/data/t; then seams.py --apply, end_paving.py --write"""
import glob, json, os, sys
import numpy as np, shapely, mapbox_earcut as earcut
from PIL import Image
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from shapely import STRtree
from shapely.ops import unary_union
from rasterio.features import shapes
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat, road_flat
from common import RAW, S, W, N, E
Image.MAX_IMAGE_PIXELS = None
T = 256; REACH = 17.; CLUSTER = 3; STEP = .25; PHOTO_EXG = 8.   # PHOTO_EXG as in build_tiles.photo_green
KERB = .12; ROAD, PAVE, GRASS, LAWN = 0, 5, 7, 8; SOFT = (GRASS, LAWN)

_im = _rgb = None
def green(x, z):
    global _im, _rgb
    if _im is None:
        a = np.asarray(Image.open(f'{RAW}/terrain/naip.jpg' if '--combs' in sys.argv else f'{RAW}/naip.jpg')).astype('i2'); _rgb = a; _im = ndi.uniform_filter((a[:, :, 1] * 2 - a[:, :, 0] - a[:, :, 2]).astype('f4'), 5)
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

def zone(tx, tz, shops, stree, combs=False):
    bx = shapely.box(tx * T, tz * T, tx * T + T, tz * T + T); idx = stree.query(bx, 'dwithin', REACH)
    if not len(idx): return None
    R = roads(tx, tz)
    if R is None: return None
    reach = bx.buffer(REACH + 1); R = R.intersection(reach); B = unary_union([shops[i] for i in idx])
    keep_off = [STRUCT.geometries[i].buffer(8) for i in STRUCT.query(bx, 'dwithin', 8)]   # ground at a bridge or underpass is structures.py's, not a shopfront
    near = lambda steps: unary_union([R.buffer(g + 1.5, quad_segs=4).intersection(B.buffer(REACH - g, quad_segs=4)) for g in steps])
    z = near(np.arange(0, REACH + .01, STEP)).buffer(.4).buffer(-.4)     # fine steps: at 2 m a front 16.5 to 18.5 m from the street got a comb of paving and lawn, 2 m apart
    if combs: z = z.difference(near(np.arange(0, REACH, 2.)))
    z = z.intersection(bx)
    return z.difference(unary_union(keep_off)) if keep_off else z

def dull(p):
    """The part of p where the photo is yellow or green, dry lawn too: mean of red and green over blue, smoothed over 2 m, above 10.
    Measured on single pixels (10th, 50th, 90th percentile): road -13 0 14, walks -12 -2 8, lawn -8 9 29 (a lawn in shadow is grey)."""
    x0, z0, x1, z1 = p.buffer(4).bounds; X, Z = np.meshgrid(np.arange(x0 + .25, x1, .5), np.arange(z0 + .25, z1, .5)); green(np.zeros(1), np.zeros(1)); h, w = _rgb.shape[:2]
    lon = -88.22840 + X / (111320 * np.cos(np.radians(40.10985))); lat = 40.10985 - Z / 110950
    c = _rgb[np.clip(((N - lat) / (N - S) * h).astype(int), 0, h - 1), np.clip(((lon - W) / (E - W) * w).astype(int), 0, w - 1)].astype(float)
    m = ndi.gaussian_filter((c[:, :, 0] + c[:, :, 1]) / 2 - c[:, :, 2], 2) > 10
    g = unary_union([shapely.geometry.shape(q) for q, _ in shapes(m.astype('u1'), mask=m)]) if m.any() else shapely.Polygon()
    g = shapely.affinity.affine_transform(g, [.5, 0, 0, .5, x0, z0]).buffer(.7).buffer(-1.4).buffer(.7).simplify(.15)
    return unary_union([q for q in shapely.get_parts(g.intersection(p)) if q.area > 4])

def comb(z, A, tx, tz):
    """z: the ground that 2 m steps left out. Teeth are the lawn in it with paving along more than half of the rim (a lawn that got its place back later has not).
    Teeth and the paving between them are one place, and there the photo draws the line: (ground to pave, ground to turn back to lawn)."""
    g, t, c = tris(A); q = shapely.polygons(g[t][:, :, [0, 2]] + (tx * T, tz * T)); ok = shapely.area(q) > 0; near = ok & shapely.intersects(q, z.buffer(2.5)); q, c = q[near], c[near]; out = []
    soft = unary_union(shapely.buffer(q[np.isin(c, SOFT)], .004).tolist()).intersection(z); hard = STRtree(q[c < GRASS])
    for p in shapely.get_parts(soft):
        if p.geom_type != 'Polygon' or p.area < .05: continue
        n = hard.query(p, 'dwithin', .06); rim = p.exterior
        if len(n) and rim.intersection(unary_union(shapely.buffer(hard.geometries[n], .06).tolist())).length > .5 * rim.length: out.append(p)
    pave, lawn = [], []
    for p in shapely.get_parts(unary_union(out).buffer(1.1).buffer(-1.1)) if out else []:
        d = dull(p); lawn.append(d); pave += [q for q in shapely.get_parts(p.difference(d)) if q.geom_type == 'Polygon' and q.area > 1]
    lawn = [q for q in lawn if not q.is_empty]
    if lawn:
        w = [WALKS.geometries[i].buffer(1.3) for i in WALKS.query(unary_union(lawn), 'dwithin', 1.3)]; lawn = [unary_union(lawn).difference(unary_union(w))]
    return unary_union(pave), unary_union(lawn)

def cut_green(z, A, tx, tz, photo=True):
    """Takes green ground (seen in the photo, not under a crown) and the trunks' openings out of the zone."""
    x0, z0, x1, z1 = z.bounds; X, Z = np.meshgrid(np.arange(np.floor(x0), x1) + .5, np.arange(np.floor(z0), z1) + .5); x, y = X.ravel(), Z.ravel()
    g = green(x, y)
    trunks = A['tr'].reshape(-1, 6) if 'tr' in A else np.zeros((0, 6))
    at = trunks[:, :2] / 100. + (tx * T, tz * T)
    if len(at):
        d, _ = cKDTree(at).query(np.c_[x, y]); g &= d > 4.     # a street tree's crown
    g = ndi.binary_opening(g.reshape(X.shape), np.ones((2, 2))).ravel() & photo      # comb() has asked the photo for the whole place
    holes = [shapely.box(a - .5, b - .5, a + .5, b + .5) for a, b in zip(x[g], y[g])] + [shapely.box(a - .7, b - .7, a + .7, b + .7) for a, b in at]
    return z.difference(unary_union(holes)) if holes else z

def patch(A, z, tx, tz, base, SOFT=SOFT, PAVE=PAVE):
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
    if '--combs' in sys.argv:
        from common import ll2xz
        WALKS = STRtree([shapely.LineString(np.c_[ll2xz(np.array([q['lon'] for q in g]), np.array([q['lat'] for q in g]))]) for e in json.load(open(f'{RAW}/osm.json'))['elements'] if e['type'] == 'way' and (e.get('tags') or {}).get('highway') in ('footway', 'path', 'cycleway', 'pedestrian', 'steps') for g in [[q for q in e.get('geometry', []) if q]] if len(g) > 1])
    STRUCT = road_flat.structures(); dry = '--dry' in sys.argv; shops = shop_rows(); stree = STRtree(shops); total = 0.; tiles = 0; boxes = {'Main Quad': (-60, 180, 90, 420), 'house street (W Nevada area)': (-900, 700, -640, 960)}
    ctl = {n: 0. for n in boxes}; combs = '--combs' in sys.argv; only = {a for a in sys.argv[1:] if not a.startswith('--')}; dest = os.environ.get('OUT', 'public/data/t')
    for path in sorted(glob.glob('public/data/t/*.cut')):
        tx, tz = map(int, os.path.basename(path)[:-4].split('_'))
        if not len(stree.query(shapely.box(tx * T, tz * T, tx * T + T, tz * T + T), 'dwithin', REACH)): continue
        j, A = paint_flat.read(path)          # read just before writing: other scripts patch the same tiles
        if only and f'{tx}_{tz}' not in only: continue
        z = zone(tx, tz, shops, stree, combs)
        lawn = None
        if z is not None and combs: z, lawn = comb(z, A, tx, tz)
        back = 0.
        if lawn is not None and not lawn.is_empty:
            B, back = patch(A, lawn, tx, tz, j['m']['base'], (PAVE,), GRASS); A = B or A
            if back and not dry: paint_flat.write(os.path.join(dest, os.path.basename(path)), j, A)
            if back: print(f'{tx}_{tz} back to lawn {back:.0f} m2 at', [round(v) for v in lawn.centroid.coords[0]], flush=True)
        if z is None or z.is_empty: continue
        z = cut_green(z, A, tx, tz, not combs)
        if z.is_empty: continue
        for n, (a, b, c, d) in boxes.items():
            q = z.intersection(shapely.box(a, b, c, d))
            if not q.is_empty:
                out, m2 = patch(A, q, tx, tz, j['m']['base']); ctl[n] += m2
        out, m2 = patch(A, z, tx, tz, j['m']['base'])
        if out is None: continue
        total += m2; tiles += 1
        if combs: print(f'{tx}_{tz} {m2:.0f} m2 at', [round(v) for v in shapely.get_parts(z)[np.argmax(shapely.area(shapely.get_parts(z)))].centroid.coords[0]], flush=True)
        if not dry: paint_flat.write(os.path.join(dest, os.path.basename(path)), j, out)
    print(f'{len(shops)} shop-row buildings; paved {total:.0f} m2 in {tiles} tiles' + (' (dry run)' if dry else ''), '; controls', {k: round(v) for k, v in ctl.items()})
