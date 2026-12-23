"""A dead-end street, drive or lot aisle stops where the mapped line stops. build_tiles.py lets it run on in a round cap of half its width, which lay as a dark tongue
on lawns. Takes the cap back in the finished tiles (gl, gp, gi, sf, kb) where it meets no other carriageway or lot; the ground there becomes what is around it.
Run after pave_shops.py and before repaint.py.   .venv/bin/python pipeline/flat_ends.py [--dry]   a second run changes 0 ends"""
import collections, glob, os, sys
import numpy as np, shapely, mapbox_earcut as earcut
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon, box
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_tiles as B, paint_flat, road_flat
T, KERB, LOW, SOFT = 256, .12, (0, 1, 2, 3), (5, 6, 7, 8, 9, 14, 15, 16)
CAR = {'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street', 'busway', 'service'}

def ends():
    """(cap polygon, line across the end with the street on its left, probe ring) for every end of a drivable way that joins nothing drivable."""
    W, _, _ = B.load_osm(); use = collections.Counter(); ways = []
    for id, t, a, nd in W:
        if t.get('highway') not in CAR or t.get('area') == 'yes': continue
        for n in nd: use[n] += 1
        if t.get('bridge', 'no') != 'no' or t.get('tunnel') in ('yes', 'building_passage') or len(a) < 2: continue
        ways.append((id, t, np.asarray(a, float), nd))
    st = road_flat.structures(); out = []
    for id, t, a, nd in ways:
        w = B.road_width(t, id) if t['highway'] != 'service' else B.road_width(t); r = w / 2
        for n, q in ((nd[0], a), (nd[-1], a[::-1])):
            if use[n] > 1 or nd[0] == nd[-1]: continue
            u = q[0] - q[1]; L = np.hypot(*u)
            if L < .3 or LineString(a).length < w: continue
            u /= L; v = np.array([-u[1], u[0]]); p = q[0]
            if len(st.query(Point(p), 'dwithin', 12)): continue
            m = r + .15; out.append((Polygon([p - v * m, p + v * m, p + v * m + u * m, p - v * m + u * m]), p, u, v, r))
    return out

def seams(E):
    """Caps that lie on a tile border: index -> class of the ground around, or None where the cap stays. Judged on the tiles on both sides together."""
    cache, out = {}, {}
    def tile(a, b):
        if (a, b) not in cache:
            f = f'public/data/t/{a}_{b}.cut'
            if not os.path.exists(f): cache[a, b] = None
            else:
                A = paint_flat.read(f)[1]; g = A['gp'].reshape(-1, 3)[:, [0, 2]] / 100. + (a * T, b * T); t = A['gi'].reshape(-1, 3).astype(np.int64); P = shapely.polygons(g[t]); cache[a, b] = P, A['gl'][t[:, 0]], STRtree(P)
        return cache[a, b]
    for i, e in enumerate(E):
        x0, z0, x1, z1 = e[0].buffer(1.5).bounds; ks = [(a, b) for a in range(int(x0 // T), int(x1 // T) + 1) for b in range(int(z0 // T), int(z1 // T) + 1)]
        if len(ks) < 2: continue
        P, C = [], []
        for t in ks:
            q = tile(*t)
            if q: h = q[2].query(e[0].buffer(1.5), 'intersects'); P.extend(q[0][h]); C.extend(q[1][h])
        out[i] = judge(e, np.array(P, object), np.array(C, int), e[1])
    return out

def judge(e, P, C, p):
    """(what the ground becomes or None, m2 of the cap, whether it meets another lane) from the triangles P of class C around it; p: the end of the line in their coordinates."""
    u, v, r = e[2:]; cap = shapely.affinity.translate(e[0], *(p - e[1])); low = np.isin(C, LOW); a = float(shapely.area(shapely.intersection(P[low], cap)).sum())
    if a < .3: return None, a, False
    ring = Polygon([p - v * (r + 1.2) + u * .3, p + v * (r + 1.2) + u * .3, p + v * (r + 1.2) + u * (r + 1.2), p - v * (r + 1.2) + u * (r + 1.2)]).difference(Point(p).buffer(r + .3))
    if shapely.area(shapely.intersection(P[low], ring)).sum() > .15: return None, a, True         # another lane, lot or street: the cap closes a gap there and stays
    near = collections.Counter()
    for z in np.nonzero(np.isin(C, SOFT))[0]: near[int(C[z])] += float(shapely.intersection(P[z], ring).area)
    return (near.most_common(1)[0][0] if near and near.most_common(1)[0][1] > 0 else None), a, False

def main():
    dry = '--dry' in sys.argv; E = ends(); j0, H = paint_flat.read('public/data/heights.cut'); m = j0['m']
    grid = (H['h'].reshape(m['h'], m['w']) / 100. + m['base'], m['x0'], m['z0'], m['step']); done = touching = seam = seam_done = 0; area = 0.; tiles = 0; tree = STRtree([e[0] for e in E])
    S = seams(E); touching = sum(v[2] for v in S.values()); seam_done = sum(v[0] is not None for v in S.values()); seam = len(S);
    for path in sorted(glob.glob('public/data/t/*.cut')):
        tx, tz = map(int, os.path.basename(path)[:-4].split('_')); ox, oz = tx * T, tz * T; hit = tree.query(box(ox, oz, ox + T, oz + T), 'intersects')
        if not len(hit): continue
        j, A = paint_flat.read(path); base = j['m']['base']; g = A['gp'].reshape(-1, 3) / 100.; t = A['gi'].reshape(-1, 3).astype(np.int64); c = A['gl'][t[:, 0]].copy()
        P = shapely.polygons(g[t][:, :, [0, 2]]); PT = STRtree(P); dead = np.zeros(len(t), bool); ev, ec = [], []; sf = A['sf'].copy(); kb = A['kb'].reshape(-1, 4) / 100. if 'kb' in A else np.zeros((0, 4)); n0 = done
        for i in hit:
            cap, p, u, v, r = E[i]; p = p - (ox, oz); cap = shapely.affinity.translate(cap, -ox, -oz); k = PT.query(cap.buffer(1.5), 'intersects')
            if i in S: new = S[i][0]
            else: new, _, meets = judge(E[i], P[k], c[k], p); touching += meets
            if new is None: continue
            k = PT.query(cap, 'intersects'); low = k[np.isin(c[k], LOW) & ~dead[k]]; a = float(shapely.area(shapely.intersection(P[low], cap)).sum())
            if a < .01: continue
            for z in low:
                inside = shapely.intersection(P[z], cap, grid_size=.01)
                if inside.area < .002: continue
                dead[z] = True
                for geom, lab in ((inside, new), (shapely.difference(P[z], cap, grid_size=.01), int(c[z]))):
                    for s in shapely.get_parts(geom):
                        if s.geom_type != 'Polygon' or s.area < .002: continue
                        co = np.asarray(s.exterior.coords)[:-1]; f = earcut.triangulate_float64(co, np.array([len(co)], 'u4')).reshape(-1, 3)
                        y = road_flat.lattice(*grid, co[:, 0] + ox, co[:, 1] + oz) - base + (KERB if lab not in LOW else 0)
                        u1, u2 = co[f[:, 1]] - co[f[:, 0]], co[f[:, 2]] - co[f[:, 0]]; flip = u1[:, 0] * u2[:, 1] - u1[:, 1] * u2[:, 0] > 0; f[flip] = f[flip][:, [0, 2, 1]]
                        ev.append(np.c_[co[:, 0], y, co[:, 1]][f].reshape(-1, 3)); ec.append(np.full(f.size, lab))
            if len(kb):
                mid = shapely.points((kb[:, :2] + kb[:, 2:]) / 2); kb = kb[~shapely.contains(cap.buffer(.06), mid)]
            e0, e1 = p + v * r, p - v * r
            if u[0] * (e1 - e0)[1] - u[1] * (e1 - e0)[0] < 0: e0, e1 = e1, e0      # the street (against u) on the left, as build_tiles.py has it
            q = LineString([e0, e1]).intersection(box(0, 0, T, T))      # only the part in this tile
            if not q.is_empty and q.geom_type == 'LineString': kb = np.r_[kb, [np.asarray(q.coords).ravel()]]
            X, Z = np.meshgrid(np.arange(T) + .5, np.arange(T) + .5); s = shapely.contains_xy(cap, X.ravel(), Z.ravel()) & np.isin(sf, LOW); sf[s] = new; area += a; done += 1
        if done == n0: continue
        tiles += 1; V = np.concatenate([g[t[~dead]].reshape(-1, 3)] + ev); C = np.concatenate([np.repeat(c[~dead], 3)] + ec)
        key = np.c_[np.clip(np.round(V * 100), 0, 65535).astype(np.int64), C]; un, inv = np.unique(key, axis=0, return_inverse=True)
        out = dict(A); out['gp'] = un[:, :3].astype('u2').ravel(); out['gl'] = un[:, 3].astype('u1'); out['gi'] = inv.ravel().astype('u4' if len(un) > 65535 else 'u2'); out['sf'] = sf; out['kb'] = np.clip(np.round(kb * 100), 0, 65535).astype('u2').ravel()
        if not dry: paint_flat.write(path, j, out)
    print(f'{len(E)} dead ends: {done} caps or parts of caps taken back ({area:.0f} m2) in {tiles} tiles; {seam_done} of them on a tile edge; {touching} stay because they meet another lane or lot')
if __name__ == '__main__': main()
