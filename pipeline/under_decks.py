"""Take a way off the ground where a bridge deck carries it. build_tiles.py gives a way in structures_ride.json no ground of its own, but
a deck that was added after the tiles were built still has its way painted on what lies below: a road up to an underpass wall, a walk across a creek.
The ground that belongs there comes from fresh tiles; only the painted way is exchanged, the later patches of the tile stay.
  TILES="tx_tz ..." OUT=raw/x/fresh .venv/bin/python pipeline/build_tiles.py          the fresh tiles (--check names them)
  .venv/bin/python pipeline/under_decks.py --check                                    metres of deck with the own way below it; changes nothing
  .venv/bin/python pipeline/under_decks.py --apply raw/x/fresh/t [deck ...]           patches gp gl gi kb sf wg bp bi bc; a second run changes nothing
Then seams.py --apply for the tiles it names, and end_paving.py --write."""
import glob, json, os, sys
import numpy as np, shapely as sh, mapbox_earcut as earcut
from shapely.ops import unary_union
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat, seams

T = 256; KERB = .12; LOW = (0, 1, 2, 3); WATER = 11; DROP = .6; BANK = 2.2      # WATER_DROP and BANK as in build_tiles.py
CLASS = dict(service=1, footway=5, path=5, steps=5, cycleway=4, pedestrian=6)    # else a road, 0
DATA = os.environ.get('UNDER_DATA', 'public/data/')

def polys(g): return [p for p in sh.get_parts(sh.get_parts(g)) if p.geom_type == 'Polygon'] if g.geom_type != 'Polygon' else [g]

def decks():
    for d in json.load(open('public/data/structures_ride.json'))['decks']:
        if d['hw'] != 'rail': yield d['id'], CLASS.get(d['hw'], 0), d['w'], sh.LineString(np.asarray(d['p'], float).reshape(-1, 3)[:, :2])

# overlays on a 1 mm grid: without it GEOS stops at some of the clipper's slivers
def both(a, b): return sh.MultiPolygon(polys(sh.intersection(a, b, grid_size=.001)))
def less(a, b): return sh.MultiPolygon(polys(sh.difference(a, b, grid_size=.001)))

def tiles_of(g):
    x0, z0, x1, z1 = g.bounds
    return [f'{x}_{z}' for x in range(int(x0 // T), int(x1 // T) + 1) for z in range(int(z0 // T), int(z1 // T) + 1) if os.path.exists(f'{DATA}t/{x}_{z}.cut')]

class Ground:
    """The ground triangles of one tile, upright faces left out (seams.py makes those), in metres."""
    def __init__(s, path):
        s.j, s.A = paint_flat.read(path); s.P = s.A['gp'].reshape(-1, 3) / 100.; s.F = s.A['gi'].reshape(-1, 3).astype(np.int64); s.L = s.A['gl'][s.F[:, 0]]
        s.poly = sh.polygons(s.P[s.F][:, :, [0, 2]]); s.flat = sh.area(s.poly) > 0
    def of(s, cls, near):
        i = np.flatnonzero(s.flat & np.isin(s.L, cls) & sh.intersects(s.poly, near)); return unary_union(sh.buffer(s.poly[i], .004, join_style='mitre').tolist()).buffer(-.004, join_style='mitre') if len(i) else sh.Polygon()

def plane(tri, q):
    a, b, c = tri; u, v = b - a, c - a; d = u[0] * v[2] - u[2] * v[0]; x, z = q[:, 0] - a[0], q[:, 1] - a[2]
    s = (x * v[2] - z * v[0]) / d; t = (z * u[0] - x * u[2]) / d; return a[1] + s * u[1] + t * v[1]

def fan(p):
    rings = [np.asarray(r.coords)[:-1] for r in [p.exterior, *p.interiors]]; v = np.concatenate(rings)
    f = earcut.triangulate_float64(v, np.cumsum([len(r) for r in rings]).astype('u4')).reshape(-1, 3).astype(np.int64)
    a, b = v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]; t = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]; f[t > 0] = f[t > 0][:, [0, 2, 1]]; return v, f[t != 0]

def cut_lines(K, zone, keep):
    """Directed kerb lines inside (keep) or outside the zone."""
    out = []
    for a, b, c, d in K:
        l = sh.LineString([(a, b), (c, d)])
        if not l.length: continue
        g = l.intersection(zone) if keep else l.difference(zone)
        for p in sh.get_parts(g):
            if p.geom_type != 'LineString' or p.length < .03: continue
            q = np.asarray(p.coords); q = q[[0, -1]]
            if (q[1] - q[0]) @ (c - a, d - b) < 0: q = q[::-1]
            out.append(q.ravel())
    return np.array(out).reshape(-1, 4)

def patch(key, own, fresh_dir):
    """own: [(corridor, class)]. Returns the area exchanged in m2."""
    x, z = map(int, key.split('_')); G, N = Ground(f'{DATA}t/{key}.cut'), Ground(f'{fresh_dir}/{key}.cut'); box = sh.box(0, 0, T, T); R = []
    for c, cls in own:
        c = sh.affinity.translate(c, -x * T, -z * T).intersection(box)
        if c.is_empty: continue
        r = less(both(c, G.of([cls], c)), N.of([cls], c)); r = r.buffer(-.02, join_style='mitre').buffer(.02, join_style='mitre')
        R += [p for p in polys(r) if p.area > .25]
    if not R: return 0
    Z = sh.set_precision(unary_union(R), .01); sh.prepare(Z); A = dict(G.A); P, F, L = G.P, G.F, G.L
    what = {int(c): g for c in np.unique(N.L[N.flat & sh.intersects(N.poly, Z)]) for g in [both(N.of([int(c)], Z), Z)] if g.area > .001}
    # the shore moves: water under the deck gets its depth, and so does the water beside it
    wet0 = G.of([WATER], Z.buffer(2 * BANK + 1)); wet1 = unary_union([wet0, what[WATER]]).buffer(.02, join_style='mitre').buffer(-.02, join_style='mitre') if WATER in what else wet0
    rim = box.boundary.buffer(.05)
    def depth(wet, q):
        if wet.is_empty: return np.zeros(len(q))
        t = np.minimum(sh.distance(sh.points(q), wet.boundary.difference(rim)), BANK) / BANK; return DROP * t * t * (3 - 2 * t)
    level = lambda q: seams.AT(q[:, 0] + x * T, q[:, 1] + z * T) - G.j['m']['base']      # the height grid, as in build_tiles.py
    hit = G.flat & sh.intersects(G.poly, Z) & (sh.area(sh.intersection(G.poly, Z)) > 1e-4); upright = ~G.flat; V, C = [], []
    for i in np.flatnonzero(hit):
        parts = [(p, int(L[i])) for p in polys(less(G.poly[i], Z))]; rest = both(G.poly[i], Z)
        if L[i] == WATER: continue
        for c, g in what.items(): parts += [(p, c) for p in polys(both(rest, g))]; rest = less(rest, g)
        parts += [(p, 7 if 7 in what else int(L[i])) for p in polys(rest)]                # a crack between two fresh classes
        for p, c in parts:
            p = sh.set_precision(p, .01)
            for p in polys(p):
                if p.area < 1e-4: continue
                v, f = fan(p); y = level(v) + (0 if c in LOW else KERB)
                if c == WATER: y = y - depth(wet1, v)
                V.append(np.c_[v[:, 0], y, v[:, 1]][f].reshape(-1, 3)); C.append(np.full(3 * len(f), c))
    hit &= L != WATER; keep = ~hit & ~upright; W = P[F[keep]].reshape(-1, 3).copy(); lab = np.repeat(L[keep], 3)
    if WATER in what:
        n = np.flatnonzero((lab == WATER) & (sh.distance(sh.points(W[:, [0, 2]]), what[WATER]) < BANK)); q = W[n][:, [0, 2]]; W[n, 1] = np.minimum(W[n, 1], level(q) + KERB - depth(wet1, q))
    W = np.concatenate([W, *V]); lab = np.concatenate([lab, *C]); u, inv = np.unique(np.c_[np.clip(np.round(W * 100), 0, 65535).astype(np.int64), lab], axis=0, return_inverse=True)
    f = inv.reshape(-1, 3); f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
    A['gp'] = u[:, :3].astype('u2').ravel(); A['gl'] = u[:, 3].astype('u1'); A['gi'] = f.ravel().astype('u4' if len(u) > 65535 else 'u2')
    X, Y = np.meshgrid(np.arange(T) + .5, np.arange(T) + .5); on = sh.contains_xy(Z.buffer(.3), X.ravel(), Y.ravel()) & np.isin(A['sf'], [c for _, c in own]); on &= A['sf'] != N.A['sf']
    A['sf'] = np.where(on, N.A['sf'], A['sf'])
    if 'wg' in A: A['wg'] = np.where(on, N.A['wg'] if 'wg' in N.A else 0, A['wg']).astype(G.A['wg'].dtype)
    zone = Z.buffer(.06, join_style='mitre'); K = [cut_lines(t.A['kb'].reshape(-1, 4) / 100., zone, k) for t, k in ((G, False), (N, True)) if 'kb' in t.A]
    if K: A['kb'] = np.round(np.concatenate(K) * 100).astype('u2').ravel()
    if 'bp' in A or 'bp' in N.A: paint(A, G, N, Z)
    paint_flat.write(f'{DATA}t/{key}.cut', G.j, A); return Z.area

def paint(A, G, N, Z):
    """Paint of the way goes; the paint of what lies below comes in, laid on the ground that is there."""
    V, C = [], []; H = [(G.poly[i], P, 0 if G.L[i] in LOW else KERB) for i in np.flatnonzero(G.flat & sh.intersects(G.poly, Z)) for P in [G.P[G.F[i]]]]; tree = sh.STRtree([h[0] for h in H])
    if 'bp' in G.A:
        P = G.A['bp'].reshape(-1, 3) / 100.; F = G.A['bi'].reshape(-1, 3).astype(np.int64); q = sh.polygons(P[F][:, :, [0, 2]]); ok = sh.is_valid(q) & (sh.area(q) > 0); hit = ok & sh.intersects(q, Z)
        V.append(P[F[~hit]].reshape(-1, 3)); C.append(G.A['bc'][F[~hit]].ravel())
        for i in np.flatnonzero(hit):
            for p in polys(less(q[i], Z)):
                if p.area < 1e-4: continue
                v, f = fan(p); V.append(np.c_[v[:, 0], plane(P[F[i]], v), v[:, 1]][f].reshape(-1, 3)); C.append(np.full(3 * len(f), G.A['bc'][F[i, 0]]))
    if 'bp' in N.A:
        P = N.A['bp'].reshape(-1, 3) / 100.; F = N.A['bi'].reshape(-1, 3).astype(np.int64); q = sh.polygons(P[F][:, :, [0, 2]]); road = N.of(LOW, Z)
        for i in np.flatnonzero(sh.is_valid(q) & (sh.area(q) > 0) & sh.intersects(q, Z)):
            g = both(both(q[i], Z), road)                                   # only on a road: a line on a walk below a deck is not mapped
            for k in tree.query(g, 'intersects'):
                for p in polys(both(g, H[k][0])):
                    if p.area < 1e-4: continue
                    v, f = fan(p); V.append(np.c_[v[:, 0], plane(H[k][1], v) - H[k][2], v[:, 1]][f].reshape(-1, 3)); C.append(np.full(3 * len(f), N.A['bc'][F[i, 0]]))
    if not V: return
    u, inv = np.unique(np.c_[np.clip(np.round(np.concatenate(V) * 100), 0, 65535).astype(np.int64), np.concatenate(C)], axis=0, return_inverse=True); f = inv.reshape(-1, 3)
    A['bp'] = u[:, :3].astype('u2').ravel(); A['bc'] = u[:, 3].astype('u1'); A['bi'] = f.ravel().astype('u4' if len(u) > 65535 else 'u2')

def check():
    """Metres of each mapped bridge way with its own class on the ground below, where no other way runs on that ground."""
    ways = [(e['id'], sh.LineString(np.c_[ll2xz(np.array([q['lon'] for q in g]), np.array([q['lat'] for q in g]))])) for e in json.load(open(f'{RAW}/osm.json'))['elements'] if e['type'] == 'way' and (e.get('tags') or {}).get('highway') for g in [[q for q in e.get('geometry', []) if q]] if len(g) > 1]
    D = list(decks()); ids = {d[0] for d in D}; mapped = dict(ways); ways = [w for w in ways if w[0] not in ids]; tree = sh.STRtree([w[1] for w in ways]); C = {}; n = 0
    def sf(x, z):
        k = f'{int(x // T)}_{int(z // T)}'
        if k not in C: p = f'{DATA}t/{k}.cut'; g = Ground(p) if os.path.exists(p) else None; C[k] = g and (sh.STRtree(g.poly[g.flat]), g.L[g.flat])
        if C[k] is None: return -1
        i = C[k][0].query(sh.Point(x % T, z % T), 'intersects'); return int(C[k][1][i[0]]) if len(i) else -1
    for i, cls, w, l in D:
        l = mapped.get(i, l); q = [l.interpolate(s) for s in np.arange(1.5, l.length - 1.5, 1.)]
        m = sum(sf(p.x, p.y) == cls and not len(tree.query(p, 'dwithin', 1.5 if cls else 12.)) for p in q)
        if m > 2: n += 1; print(f'deck {i} class {cls}: {m} of {l.length:.0f} m painted below, tiles {" ".join(tiles_of(l.buffer(w)))}')
    print(f'{n} of {len(D)} decks have their own way on the ground below'); return n

if __name__ == '__main__':
    if '--check' in sys.argv:
        from common import RAW, ll2xz
        sys.exit(1 if check() else 0)
    if '--apply' not in sys.argv: sys.exit(__doc__)
    a = sys.argv[sys.argv.index('--apply') + 1:]; want = set(map(int, a[1:])); by = {}
    for i, cls, w, l in decks():
        if want and i not in want: continue
        c = l.buffer(w / 2 + 1., cap_style='flat')
        for k in tiles_of(c):
            if os.path.exists(f'{a[0]}/{k}.cut'): by.setdefault(k, []).append((c, cls))
    done = [(k, m) for k, own in sorted(by.items()) for m in [patch(k, own, a[0])] if m]
    print(f'{len(done)} tiles, {sum(m for _, m in done):.0f} m2:', *(f'{k}:{m:.0f}' for k, m in done)); print('next: pipeline/seams.py --apply', *(k for k, _ in done))
