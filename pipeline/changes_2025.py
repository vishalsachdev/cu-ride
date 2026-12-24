"""Buildings of September 2025 that the source data does not show: new, gone, replaced, or with a height of 2019. The table is pipeline/changes_2025.json:
every row has its outline, height, source, error, year and reason. Changes the finished tiles, far.cut, graph.cut, uses.json, places.json and trees.bin; a second run changes 0.
  .venv/bin/python pipeline/changes_2025.py [--apply]     default is a dry run; then pipeline/use_owners.py and the rest of the order in docs/DATA.md
build_tiles.py calls rebuild() with the same table, so a rebuild gives the same buildings."""
import collections, glob, gzip, json, math, os, struct, sys
import numpy as np, shapely
from shapely import Polygon
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat
T = 256; BLOCK = 1024; D = 'public/data'
TABLE = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'changes_2025.json')))['changes']
rings = lambda r: Polygon(np.reshape(r['ring'], (-1, 2)), [np.reshape(q, (-1, 2)) for q in r.get('holes', [])])
GEOM = {r['id']: shapely.geometry.polygon.orient(rings(r)) for r in TABLE if 'ring' in r}
def source(r):
    s = r.get('height', ''); return 'levels' if s.startswith('OSM building:levels') else 'lidar' if s.startswith('USGS') else 'photo'

# ---- finished tiles
class Heights:
    def __init__(s):
        j, a = paint_flat.read(f'{D}/heights.cut'); m = j['m']; s.m = m; s.h = a['h'].reshape(m['h'], m['w']) / 100. + m['base']
    def base(s, g):
        """median ground along the outline, the same sampling as build_tiles.building_base"""
        p = g.exterior; x, z = shapely.get_coordinates(shapely.line_interpolate_point(p, np.linspace(0, p.length, max(8, math.ceil(p.length / 4)), endpoint=False))).T
        u, v = (x - s.m['x0']) / s.m['step'], (z - s.m['z0']) / s.m['step']; i, j = np.floor(u).astype(int), np.floor(v).astype(int); a, b = u - i, v - j; h = s.h
        return round(float(np.median(h[j, i] * (1 - a) * (1 - b) + h[j, i + 1] * a * (1 - b) + h[j + 1, i] * (1 - a) * b + h[j + 1, i + 1] * a * b)), 2)
def world(b, tx, tz): return Polygon(np.reshape(b['p'], (-1, 2)) / 100. + (tx * T, tz * T), [np.reshape(o, (-1, 2)) / 100. + (tx * T, tz * T) for o in b.get('o', [])])
def cm(c, tx, tz): return [int(round(v * 100)) for x, z in list(c.coords)[:-1] for v in (x - tx * T, z - tz * T)]
def home(g): c = g.centroid; return math.floor(c.x / T), math.floor(c.y / T)
def dress(o, r, g, k, H):
    """the record o with the values of row r"""
    o = dict(o)
    if g is not None:
        o['p'] = cm(g.exterior, *k); o['y'] = H.base(g); o['k'] = r['k']; o.pop('o', None); o.pop('mu', None)
        if g.interiors: o['o'] = [cm(q, *k) for q in g.interiors]
    if 'h' in r:
        o['h'] = r['h']; o['hs'] = source(r)
        for q in ('r', 'rh', 'ra'): o.pop(q, None)
        for q in ('r', 'rh', 'ra'):
            if q in r: o[q] = r[q]
    if 'l' in r: o['l'] = r['l']
    return o
def same(b, m, tx, tz):
    if b['i'] != m['i'] or b['c'] != m['c']: return False
    c = world(b, tx, tz); return abs(c.area - m['a']) <= max(4, .03 * m['a']) and math.hypot(c.centroid.x - m['x'], c.centroid.y - m['z']) < 3

def tiles(apply, cnt):
    """buildings, and the trees, props and fences that stand inside a new outline"""
    H = Heights(); touch = set(); old = {}
    for r in TABLE:
        if 'match' in r: touch.add((math.floor(r['match']['x'] / T), math.floor(r['match']['z'] / T)))
        if r['id'] in GEOM: x0, z0, x1, z1 = GEOM[r['id']].buffer(1).bounds; touch |= {(a, b) for a in range(math.floor(x0 / T), math.floor(x1 / T) + 1) for b in range(math.floor(z0 / T), math.floor(z1 / T) + 1)}; touch.add(home(GEOM[r['id']]))
    J = {k: paint_flat.read(f'{D}/t/{k[0]}_{k[1]}.cut') for k in touch if os.path.exists(f'{D}/t/{k[0]}_{k[1]}.cut')}; dirty = set(); far = []
    ids = {b['i']: (k, b) for k, (j, _) in J.items() for b in j['m']['b']}
    for r in TABLE:
        g = GEOM.get(r['id'])
        if r['op'] == 'add':
            k = home(g); new = dress(dict(i=r['i'], c=r['c'], **({'sid': r['sid']} if 'sid' in r else {})), r, g, k, H); far.append((None, new, k)); at = ids.get(r['i'])
            if at and at[1] == new: continue
            if at: J[at[0]][0]['m']['b'].remove(at[1]); dirty.add(at[0])
            J[k][0]['m']['b'].append(new); ids[r['i']] = (k, new); dirty.add(k); cnt['added'] += 1; continue
        m = r['match']; at = ids.get(m['i'])
        if r['op'] == 'remove':
            far.append((m, None, None))
            if at and same(at[1], m, *at[0]): J[at[0]][0]['m']['b'].remove(at[1]); ids.pop(m['i']); dirty.add(at[0]); cnt['removed'] += 1
            elif at: cnt['NOT MATCHED ' + r['id']] += 1
            continue
        if not at: cnt['NOT FOUND ' + r['id']] += 1; continue
        k = home(g) if g is not None else at[0]; new = dress(at[1], r, g, k, H); far.append((m, new, k))
        if new == at[1] and k == at[0]: continue
        if not same(at[1], m, *at[0]) and not (g is not None and world(at[1], *at[0]).symmetric_difference(g).area < 5): cnt['NOT MATCHED ' + r['id']] += 1; continue
        L = J[at[0]][0]['m']['b']
        if k == at[0]: L[L.index(at[1])] = new
        else: L.remove(at[1]); J[k][0]['m']['b'].append(new)
        ids[m['i']] = (k, new); dirty.add(k); dirty.add(at[0]); cnt['set'] += 1
    clear_inside(J, list(GEOM.values()), dirty, cnt)
    if apply:
        for k in dirty: paint_flat.write(f'{D}/t/{k[0]}_{k[1]}.cut', *J[k])
    cnt['tiles'] = len(dirty); return far, sorted(dirty)

def clear_inside(J, geoms, dirty, cnt):
    """Trees, props and fence parts that stand inside one of the outlines `geoms` are taken out of the tiles in J {(tx, tz): (meta, arrays)}; changed tiles go into `dirty`. Also used by edge_buildings.py."""
    out = shapely.STRtree(geoms); G = geoms
    inside = lambda x, z, d=.4: np.isin(np.arange(len(x)), out.query(shapely.points(x, z), 'dwithin', d)[0])
    for k, (j, A) in list(J.items()):
        ox, oz = k[0] * T, k[1] * T; m = j['m']
        if 'tr' in A and len(A['tr']):
            q = A['tr'].reshape(-1, 6); bad = inside(q[:, 0] / 100. + ox, q[:, 1] / 100. + oz)
            if bad.any(): J[k] = (j, {**A, 'tr': q[~bad].ravel()}); dirty.add(k); cnt['trees'] += int(bad.sum())
        P = m.get('p') or []
        if P:
            bad = inside(np.array([p[1] for p in P]) + ox, np.array([p[2] for p in P]) + oz, .05)
            if bad.any(): m['p'] = [p for p, b in zip(P, bad) if not b]; dirty.add(k); cnt['props'] += int(bad.sum())
        F = m.get('f') or []; keep = []
        for f in F:
            l = shapely.LineString(np.reshape(f[2:], (-1, 2)) + (ox, oz)); hit = [G[n] for n in out.query(l, 'intersects')]
            rest = l.difference(shapely.union_all(hit).buffer(.1)) if hit and sum(l.intersection(g).length for g in hit) > .5 else None
            if rest is None: keep.append(f); continue
            cnt['fences'] += 1; dirty.add(k)
            keep += [[f[0], f[1], *[round(float(v), 2) for p in q.coords for v in (p[0] - ox, p[1] - oz)]] for q in shapely.get_parts(rest) if q.length > 1]
        if len(keep) != len(F) or keep != F: m['f'] = keep

def far_row(b, k):
    """(block key, row of far.cut) of the tile record b of tile k; (None, None) when it is under 45 m2"""
    g = world(b, *k)
    if g.area < 45: return None, None
    s = g.simplify(.8); s = s if s.geom_type == 'Polygon' and len(s.exterior.coords) > 3 else g; c = s.centroid; q = (math.floor(c.x / BLOCK), math.floor(c.y / BLOCK))
    return '%d_%d' % q, [round(b['h'] + b.get('rh', 0) * .5, 1), round(b['y'], 1), *b['k'], *[int(round(v * 10)) for x, z in list(shapely.geometry.polygon.orient(s).exterior.coords)[:-1] for v in (x - q[0] * BLOCK, z - q[1] * BLOCK)]]

def massing(apply, far, cnt):
    """far.cut: a row is never taken out (venues.json and the hero list name rows by number): a building that is gone leaves an empty row, which far.ts skips"""
    j, A = paint_flat.read(f'{D}/far.cut'); M = j['m']; n = 0
    geo = lambda key, b: Polygon(np.reshape(b[5:], (-1, 2)) / 10. + np.array([int(v) for v in key.split('_')]) * BLOCK)
    want = [(m, *(far_row(b, k) if b else (None, None))) for m, b, k in far]; done = {(k, tuple(b)) for _, k, b in want if b}
    for m, key, new in want:
        if new and new in M.get(key, []): continue
        at = None
        if m and m['a'] >= 40:
            a, b = math.floor(m['x'] / BLOCK), math.floor(m['z'] / BLOCK); best = 3.
            for kk in {f'{math.floor((m["x"] + u) / BLOCK)}_{math.floor((m["z"] + v) / BLOCK)}' for u in (-3, 3) for v in (-3, 3)}:
                for i, q in enumerate(M.get(kk, [])):
                    if len(q) < 11 or (kk, tuple(q)) in done or math.hypot(q[5] / 10 + int(kk.split('_')[0]) * BLOCK - m['x'], q[6] / 10 + int(kk.split('_')[1]) * BLOCK - m['z']) > 200: continue
                    g = geo(kk, q); d = g.centroid.distance(shapely.Point(m['x'], m['z']))
                    if d < best and abs(g.area - m['a']) < .25 * m['a'] + 12: best, at = d, (kk, i)
        if at and new and at[0] == key: M[key][at[1]] = new; n += 1; continue
        if at: M[at[0]][at[1]] = [0, 0, 0, 0, 0]; n += 1
        if new: M.setdefault(key, []).append(new); n += 1
    cnt['far rows'] = n
    if apply and n: paint_flat.write(f'{D}/far.cut', j, A)

def shops(apply, cnt):
    """a shop goes with its building"""
    gone = {r['match']['i'] for r in TABLE if r['op'] == 'remove'}; f = f'{D}/uses.json'; U = json.load(open(f)); dead = [u for u in U if len(u) > 4 and u[4] in gone]
    names = {(u[0], u[2], u[3]) for u in dead}; names |= {(u['name'], u['x'], u['z']) for r in TABLE for u in r.get('shops_gone', [])}
    P = json.load(open(f'{D}/places.json')); left = [p for p in P if (p[0], p[2], p[3]) not in names]; use = [u for u in U if (u[0], u[2], u[3]) not in names]
    cnt['shops'] = len(U) - len(use); cnt['places'] = len(P) - len(left)
    if apply and len(use) < len(U): json.dump(use, open(f, 'w'), separators=(',', ':'), ensure_ascii=False)
    if apply and len(left) < len(P): json.dump(left, open(f'{D}/places.json', 'w'), ensure_ascii=False)

def far_trees(apply, cnt, geoms=None):
    f = 'public/models/trees/trees.bin'; b = open(f, 'rb').read(); n = struct.unpack('<I', b[:4])[0]; o = 4; A = []
    for t in ('<f4', '<f4', '<u2', '<u2', 'u1', 'u1'): a = np.frombuffer(b, t, n, o); A.append(a); o += a.nbytes
    assert o == len(b); bad = np.zeros(n, bool); bad[np.unique(shapely.STRtree(list(GEOM.values()) if geoms is None else geoms).query(shapely.points(A[0].astype(float), A[1].astype(float)), 'dwithin', .4)[0])] = True
    cnt['far trees'] = int(bad.sum())
    if apply and bad.any():
        with open(f + '.n', 'wb') as h: h.write(struct.pack('<I', int((~bad).sum())) + b''.join(a[~bad].tobytes() for a in A))
        os.replace(f + '.n', f)

def ways(apply, cnt, items=None):
    """graph.cut: a mapped way that runs through one of these buildings ends at the wall. Numbers of ways and nodes stay, the far part and the wall points come at the end of the lists."""
    j, A = paint_flat.read(f'{D}/graph.cut'); E, N = j['m']['edges'], j['m']['nodes']; G = items if items is not None else [(i, g) for i, g in GEOM.items() if next(r for r in TABLE if r['id'] == i).get('c') != 'roof']
    L = [shapely.LineString(np.reshape(e['p'], (-1, 2))) for e in E]; tr = shapely.STRtree(L); hit = collections.defaultdict(list)
    for i, g in G:
        for n in tr.query(g, 'intersects'):
            if (E[n]['h'] == 'service' or E[n]['h'] in ('footway', 'path', 'cycleway', 'pedestrian', 'track', 'steps')) and not E[n].get('grade') and L[n].intersection(g).length > 1: hit[int(n)].append(g)
    for n, gs in sorted(hit.items()):
        e = E[n]; l = L[n]; q = [w for w in shapely.get_parts(l.difference(shapely.union_all(gs).buffer(.3))) if w.length > 1]; new = []
        for w in q:
            if l.project(shapely.Point(w.coords[0])) > l.project(shapely.Point(w.coords[-1])): w = w.reverse()
            c = [[round(float(a), 2), round(float(b), 2)] for a, b in w.coords]; f = dict(e, p=[v for u in c for v in u])
            for end, at in (('a', 0), ('b', -1)):
                if math.hypot(c[at][0] - e['p'][0 if end == 'a' else -2], c[at][1] - e['p'][1 if end == 'a' else -1]) > .05: N.append(c[at]); f[end] = len(N) - 1
            new.append(f)
        if not new:     # wholly inside: a stub of 0.3 m at its first node, so that no number moves and nobody walks through the building
            c = [round(float(v), 2) for v in l.interpolate(min(.3, l.length / 2)).coords[0]]; N.append(c); new = [dict(e, p=[*e['p'][:2], *c], b=len(N) - 1)]
        E[n] = new[0]; E += new[1:]; cnt['ways cut'] += 1
    if apply and hit: paint_flat.write(f'{D}/graph.cut', j, A)

# ---- rebuild
def rebuild(B, base):
    """B: the measured buildings of build_tiles.py. Building numbers may differ after a new download, so a row finds its building by place, area and class first."""
    pt = shapely.STRtree([b['g'].centroid for b in B]); gone = set(); new = []; lost = []
    for r in TABLE:
        g = GEOM.get(r['id'])
        if r['op'] == 'add': new.append((r, g, dict(i=r['i'], c=r['c'], parts=0, r=0, id='changes2025:' + r['id']))); continue
        m = r['match']; c = [k for k in pt.query(shapely.Point(m['x'], m['z']), 'dwithin', 3) if B[k]['c'] == m['c'] and abs(B[k]['g'].area - m['a']) <= max(4, .1 * m['a'])]
        if not c: lost.append(r['id']); continue
        k = min(c, key=lambda k: (B[k]['i'] != m['i'], B[k]['g'].centroid.distance(shapely.Point(m['x'], m['z']))))
        if r['op'] == 'remove': gone.add(k)
        else: new.append((r, g, B[k]))
    for r, g, b in new:
        if g is not None: b['g'] = g; b['y'] = base(g); b['col'] = r['k']; b.pop('multi', None)
        if 'h' in r:
            b['h_'] = r['h']; b['hsrc'] = source(r); b['r'] = r.get('r', 0); b.pop('rh', None)
            if b['r']: b['rh'], b['ra'] = r['rh'], r['ra']
        if 'l' in r: b['f'] = r['l']
    out = [b for k, b in enumerate(B) if k not in gone] + [b for r, _, b in new if r['op'] == 'add']
    print('changes 2025: removed', len(gone), 'added or set', len(new), 'rows without a building in the new data', lost, flush=True); return sorted(out, key=lambda b: b['i'])

if __name__ == '__main__':
    go = '--apply' in sys.argv; cnt = collections.Counter(); far, dirty = tiles(go, cnt); massing(go, far, cnt); shops(go, cnt); far_trees(go, cnt); ways(go, cnt)
    print('apply' if go else 'dry run', dict(cnt)); print('changes', sum(v for v in cnt.values()))
    if dirty: print('tiles', ' '.join(f'{a}_{b}' for a, b in dirty))
