"""Trunks that stand where cars drive or park along the street move under their own crown to the nearest planted ground. The trunk positions come from
crowns seen by lidar, so a trunk may stand anywhere under its crown; build_tiles.py keeps them off roads but not off parking strips.
  who    trunks without a survey record on a road, service road or driveway cell, or on a parking cell with a road or service road within NEAR
  where  the nearest cell of lawn, park, wood, field or garden, at most crown radius + SLACK away
  else   on the road itself: left out (reported); on parking: kept, it stands in an island the map does not have
paths(): the same for foot and cycle paths. A trunk on a path cell that stands within the width of a mapped path (street graph: centre line and width) goes to the nearest planted
ground outside every path, or, where all is paved, to the nearest paved spot beside the path (a tree pit). Trunks on wide paving outside the path's width stay.
surveyed(): a surveyed trunk within a mapped path's width moves straight out to the nearest planted ground, at most NUDGE away (tree survey and path map each carry about that error). It never
goes into a road, drive, parking, water, building or prop, or closer than APART to another trunk; one at a memorial or named tree of the map (raw/osm.json) stays. What needs more stays and is listed.
extract_trees.py calls apply(), paths() and surveyed() on its list, so a rebuild keeps this. Run this file to correct the list that exists; the tiles are not changed.
  .venv/bin/python pipeline/tree_road_fix.py [--apply]"""
import os, sys, struct, gzip, json, numpy as np
NEAR = 3.; SLACK = 2.; ROAD = (0, 1); DRIVE = (0, 1, 3); PARK = 2; SOFT = (7, 8, 9, 10, 16); W = 13
def tiles(data='public/data'):
    C = {}
    def get(tx, tz):
        if (tx, tz) not in C:
            f = f'{data}/t/{tx}_{tz}.cut'; g = None
            if os.path.exists(f):
                d = open(f, 'rb').read(); d = gzip.decompress(d) if d[:2] == b'\x1f\x8b' else d; k = struct.unpack('<I', d[:4])[0]; t, o, c = json.loads(d[4:4 + k])['a']['sf']; g = np.frombuffer(d, 'u1', c, 4 + k + o).reshape(256, 256)
            C[tx, tz] = np.full((256, 256), 255, 'u1') if g is None else g
        return C[tx, tz]
    return get
def window(get, x, z, r=W):
    i0, j0 = int(np.floor(x)) - r, int(np.floor(z)) - r; xs, zs = np.arange(i0, i0 + 2 * r + 1), np.arange(j0, j0 + 2 * r + 1); o = np.zeros((2 * r + 1,) * 2, 'u1')
    for tx in set(xs // 256):
        for tz in set(zs // 256): a, c = xs // 256 == tx, zs // 256 == tz; o[np.ix_(c, a)] = get(tx, tz)[np.ix_(zs[c] % 256, xs[a] % 256)]
    return o, xs + .5, zs + .5
def apply(x, z, r, fl, data='public/data'):
    """x, z m, r crown radius m, fl flags (2 = surveyed). Returns new x, z, keep mask, and a report."""
    get = tiles(data); x, z = np.array(x, 'f8'), np.array(z, 'f8'); keep = np.ones(len(x), bool); rep = dict(road=0, strip=0, surveyed=0, moved=0, out=0, kept=0, far=0.); done = []
    order = np.lexsort((np.floor(z / 256), np.floor(x / 256)))
    for i in order:
        c = get(int(np.floor(x[i] / 256)), int(np.floor(z[i] / 256)))[int(np.floor(z[i])) % 256, int(np.floor(x[i])) % 256]
        if c > 3: continue
        w, xs, zs = window(get, x[i], z[i]); d = np.hypot(xs[None] - x[i], zs[:, None] - z[i])
        if c == PARK and not (np.isin(w, ROAD) & (d <= NEAR)).any(): continue
        rep['strip' if c == PARK else 'road'] += 1
        if fl[i] & 2: rep['surveyed'] += 1; continue
        ok = np.isin(w, SOFT); ok[:, :] &= d <= r[i] + SLACK
        if ok.any():
            q = np.unravel_index(np.argmin(np.where(ok, d, 1e9)), d.shape); done.append((x[i], z[i], xs[q[1]], zs[q[0]], d[q])); x[i], z[i] = xs[q[1]], zs[q[0]]; rep['moved'] += 1; rep['far'] = max(rep['far'], float(d[q]))
        elif c != PARK: keep[i] = False; rep['out'] += 1
        else: rep['kept'] += 1
    rep['median_move'] = float(np.median([q[4] for q in done])) if done else 0; return x, z, keep, rep
WALK = {'footway', 'path', 'cycleway', 'pedestrian', 'track', 'steps', 'bridleway'}; ONPATH = (4, 5); FREE = .35
def lines(data='public/data', cell=32):
    d = open(f'{data}/graph.cut', 'rb').read(); d = gzip.decompress(d) if d[:2] == b'\x1f\x8b' else d
    try: g = json.loads(d)
    except ValueError: g = json.loads(d[4:4 + struct.unpack('<I', d[:4])[0]])
    G = {}
    for e in g.get('m', g)['edges']:
        if e['h'] not in WALK: continue
        q = np.array(e['p'], 'f8').reshape(-1, 2)
        for a, b in zip(q[:-1], q[1:]):
            for i in range(int(min(a[0], b[0]) // cell) - 1, int(max(a[0], b[0]) // cell) + 2):
                for j in range(int(min(a[1], b[1]) // cell) - 1, int(max(a[1], b[1]) // cell) + 2): G.setdefault((i, j), []).append((*a, *b, e.get('w', 1.8) / 2))
    G = {k: np.array(v) for k, v in G.items()}; none = np.zeros((0, 5))
    def inside(px, pz):
        """metres from the edge of the nearest path, negative = on it; valid to one cell size"""
        S = G.get((int(np.floor(np.mean(px) / cell)), int(np.floor(np.mean(pz) / cell))), none); px, pz = np.atleast_1d(px)[..., None], np.atleast_1d(pz)[..., None]
        if not len(S): return np.full(px.shape[:-1], 99.)
        ax, az, bx, bz, w = S.T; ux, uz = bx - ax, bz - az; t = np.clip(((px - ax) * ux + (pz - az) * uz) / np.maximum(1e-9, ux * ux + uz * uz), 0, 1); return (np.hypot(px - ax - t * ux, pz - az - t * uz) - w).min(-1)
    return inside
def paths(x, z, h, r, fl, data='public/data'):
    """x, z m, h height m, r crown radius m, fl flags. Returns new x, z and a report."""
    get, inside = tiles(data), lines(data); x, z = np.array(x, 'f8'), np.array(z, 'f8'); rep = dict(on_path_cells=0, in_width=0, surveyed=0, moved=0, to_planted=0, to_paving=0, kept=0, far=0.); done = []
    for i in np.lexsort((np.floor(z / 256), np.floor(x / 256))):
        if get(int(np.floor(x[i] / 256)), int(np.floor(z[i] / 256)))[int(np.floor(z[i])) % 256, int(np.floor(x[i])) % 256] not in ONPATH: continue
        rep['on_path_cells'] += 1
        if inside(x[i], z[i])[0] >= 0: continue
        rep['in_width'] += 1
        if fl[i] & 2: rep['surveyed'] += 1; continue
        w, xs, zs = window(get, x[i], z[i], 8); xx, zz = np.meshgrid(xs, zs); d = np.hypot(xx - x[i], zz - z[i]); tr = .00557 / 2 * max(1, h[i] * 2 * r[i]) ** .809 # trunk radius as drawn
        room = (inside(xx, zz) >= tr + FREE) & (d <= min(7.5, r[i] + SLACK))
        for kind, ok in (('to_planted', room & np.isin(w, SOFT)), ('to_paving', room & np.isin(w, (4, 5, 6, 15)))):
            if ok.any(): break
        else: rep['kept'] += 1; continue
        q = np.unravel_index(np.argmin(np.where(ok, d, 1e9)), d.shape); x[i], z[i] = xx[q], zz[q]; rep['moved'] += 1; rep[kind] += 1; done.append(d[q])
    rep['far'] = float(max(done, default=0)); rep['median_move'] = float(np.median(done)) if done else 0; return x, z, rep
NUDGE = 1.5; APART = .8; HARD = (0, 1, 2, 3, 11, 13, 18)
def fixed(data='public/data'):
    """buildings and props of the finished tiles, metres"""
    import glob, shapely
    B, P = [], []
    for f in glob.glob(data + '/t/*.cut'):
        tx, tz = map(int, os.path.basename(f)[:-4].split('_')); d = open(f, 'rb').read(); d = gzip.decompress(d) if d[:2] == b'\x1f\x8b' else d; m = json.loads(d[4:4 + struct.unpack('<I', d[:4])[0]])['m']
        for b in m.get('b', []): g = shapely.make_valid(shapely.Polygon(np.array(b['p']).reshape(-1, 2) / 100 + (tx * 256, tz * 256))); B.append(g)
        P += [(p[1], p[2], tx, tz) for p in m.get('p', [])]
    return shapely.STRtree(B), np.array(P, 'f8')
def memorials(raw='raw/osm.json'):
    """places of the map that honour somebody or carry a name as a tree; a trunk within 5 m of one stays"""
    import shapely
    if not os.path.exists(raw): raise SystemExit(raw + ' is needed: memorial trees must not move')
    E = json.load(open(raw))['elements']; out = []
    from common import ll2xz
    for e in E:
        t = e.get('tags', {})
        if not (t.get('historic') in ('memorial', 'monument') or 'memorial' in t or t.get('natural') == 'tree' and any(k == 'name' or k.startswith(('name:', 'memorial', 'inscription', 'historic', 'denotation')) and t[k] != 'urban' for k in t)): continue
        g = [(e['lon'], e['lat'])] if 'lon' in e else [(p['lon'], p['lat']) for p in e.get('geometry', []) if p]
        if g: xy = [ll2xz(*p) for p in g]; out.append((shapely.Point(xy[0]) if len(xy) < 3 else shapely.Polygon(xy) if xy[0] == xy[-1] and len(xy) > 3 else shapely.LineString(xy), t.get('name', '')))
    return out
def surveyed(x, z, h, r, fl, data='public/data'):
    """as paths(), for the surveyed trunks. Returns new x, z, a report and the list of those that stay: (x, z, needed m or None, why)"""
    import shapely
    from scipy.spatial import cKDTree
    get, inside = tiles(data), lines(data); x, z = np.array(x, 'f8'), np.array(z, 'f8'); T, props = fixed(data); M = memorials(); mt = shapely.STRtree([g for g, _ in M]); tr = .00557 / 2 * np.maximum(1, h * 2 * r) ** .809
    near = cKDTree(np.c_[x, z]); pt = cKDTree(props[:, :2]); g = np.arange(-120, 121) * .05; gx, gz = np.meshgrid(g, g); gd = np.hypot(gx, gz); o = np.argsort(gd.ravel(), kind='stable'); o = o[gd.ravel()[o] <= 6]; gx, gz, gd = gx.ravel()[o], gz.ravel()[o], gd.ravel()[o]
    rep = dict(in_width=0, moved=0, memorial=0, too_far=0, far=0.); done, stay = [], []; a16 = np.arange(16) / 16 * 2 * np.pi; ca, sa = np.r_[0, np.cos(a16)], np.r_[0, np.sin(a16)]
    for i in np.lexsort((np.floor(z / 256), np.floor(x / 256))):
        if not fl[i] & 2 or get(int(np.floor(x[i] / 256)), int(np.floor(z[i] / 256)))[int(np.floor(z[i])) % 256, int(np.floor(x[i])) % 256] not in ONPATH or inside(x[i], z[i])[0] >= 0: continue
        rep['in_width'] += 1; hit = mt.query(shapely.Point(x[i], z[i]), 'dwithin', distance=5)
        if len(hit): rep['memorial'] += 1; stay.append((x[i], z[i], None, 'memorial ' + M[hit[0]][1])); continue
        w, xs, zs = window(get, x[i], z[i], 9); X, Z = x[i] + gx, z[i] + gz
        cell = lambda a, b: w[np.floor(b).astype(int) - int(zs[0] - .5), np.floor(a).astype(int) - int(xs[0] - .5)]
        ok = np.isin(cell(X, Z), SOFT) & (inside(X, Z) >= tr[i]); q = np.flatnonzero(ok) # planted ground, the whole trunk beside the path
        if len(q): c = cell(X[q, None] + ca * tr[i], Z[q, None] + sa * tr[i]); q = q[~np.isin(c, HARD).any(1)]
        if len(q):
            p = np.c_[X[q], Z[q]]; k = [j for j in near.query_ball_point((x[i], z[i]), 9) if j != i]; good = np.ones(len(q), bool)
            if k: good &= (np.hypot(p[:, :1] - x[k], p[:, 1:] - z[k]) >= np.maximum(APART, tr[i] + tr[k] + .2)).all(1) # x, z: trunks moved before count where they stand now
            k = pt.query_ball_point((x[i], z[i]), 9)
            if k: good &= (np.hypot(p[:, :1] - props[k, 0], p[:, 1:] - props[k, 1]) >= tr[i] + .3).all(1)
            q = q[good]; b = shapely.points(X[q], Z[q]); bad = T.query(b, 'dwithin', distance=tr[i] + .3)[0]; q = np.delete(q, np.unique(bad))
        if not len(q) or gd[q[0]] > NUDGE: rep['too_far'] += 1; stay.append((x[i], z[i], float(gd[q[0]]) if len(q) else None, 'needs more than %.1f m' % NUDGE)); continue
        q = q[0]; x[i], z[i] = X[q], Z[q]; rep['moved'] += 1; done.append(gd[q])
    rep['far'] = float(max(done, default=0)); rep['median_move'] = float(np.median(done)) if done else 0; return x, z, rep, stay
if __name__ == '__main__':
    p = 'public/models/trees/trees.bin'; b = open(p, 'rb').read(); n = struct.unpack('<I', b[:4])[0]; o = 4; A = []
    for t, s in (('<f4', 4), ('<f4', 4), ('<u2', 2), ('<u2', 2), ('u1', 1), ('u1', 1)): A.append(np.frombuffer(b, t, n, o)); o += s * n
    x, z, k, rep = apply(A[0], A[1], A[3] / 100, A[5]); print('before', n, rep); _, _, _, again = apply(x[k], z[k], A[3][k] / 100, A[5][k]); print('after', int(k.sum()), again)
    x[k], z[k], rep = paths(x[k], z[k], A[2][k] / 100, A[3][k] / 100, A[5][k]); print('paths before', rep); print('paths after', paths(x[k], z[k], A[2][k] / 100, A[3][k] / 100, A[5][k])[2])
    x[k], z[k], rep, stay = surveyed(x[k], z[k], A[2][k] / 100, A[3][k] / 100, A[5][k]); print('surveyed trunks in the width of a path', rep); print('stay:', *['x=%.1f z=%.1f %s %s' % (a, b, '' if c is None else '%.2f m' % c, d) for a, b, c, d in stay], sep='\n  ')
    print('second pass', surveyed(x[k], z[k], A[2][k] / 100, A[3][k] / 100, A[5][k])[2])
    if '--apply' in sys.argv:
        out = struct.pack('<I', int(k.sum())) + b''.join(v[k].astype(t).tobytes() for v, t in ((x, '<f4'), (z, '<f4'), (A[2], '<u2'), (A[3], '<u2'), (A[4], 'u1'), (A[5], 'u1')))
        for f, d in ((p, out), (p + '.pk', gzip.compress(out, 9))): open(f + '.new', 'wb').write(d); os.replace(f + '.new', f)
        print('written', len(out))
