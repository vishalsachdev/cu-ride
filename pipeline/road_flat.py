"""Roads that dip or hump where the lidar's own ground points do not. The 8 m grid starts from a smoothed DEM that can hold a
building pit (Green Street at Sixth: 1.2 m, under the 1.5 m repair limit). A stretch over 30 m of a street, away from bridges and
cuts, where the grid leaves the raw points by more than 0.6 m and comes back, takes the raw profile. build_tiles.py calls correct()
on a rebuild.
  .venv/bin/python pipeline/road_flat.py           dry run: stretches found
  .venv/bin/python pipeline/road_flat.py --apply   patch heights.cut and the y of ground, paint and buildings in the tiles"""
import glob, gzip, json, math, os, sys
import numpy as np
from shapely import LineString, MultiLineString, Point, STRtree
from shapely.ops import linemerge
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import RAW, ll2xz
ROADS = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street'}

def lattice(h, hx, hz, s, x, z):
    u, v = (x - hx) / s, (z - hz) / s; i = np.clip(u.astype(int), 0, h.shape[1] - 2); k = np.clip(v.astype(int), 0, h.shape[0] - 2); a, b = np.clip(u - i, 0, 1), np.clip(v - k, 0, 1)
    return (h[k, i] * (1 - a) + h[k, i + 1] * a) * (1 - b) + (h[k + 1, i] * (1 - a) + h[k + 1, i + 1] * a) * b

def raw_at(ground, X0, Z0, x, z, r, need):
    i, k = int(round(x - X0)), int(round(z - Z0)); w = ground[max(k - r, 0):k + r + 1, max(i - r, 0):i + r + 1]; w = w[np.isfinite(w)]
    return float(np.median(w)) if len(w) >= need else math.nan

def streets():
    by = {}
    for e in json.load(open(f'{RAW}/osm.json'))['elements']:
        t = e.get('tags') or {}
        if e['type'] != 'way' or t.get('highway') not in ROADS or t.get('bridge') or t.get('tunnel'): continue
        g = [q for q in e.get('geometry', []) if q]
        if len(g) < 2: continue
        x, z = ll2xz(np.array([q['lon'] for q in g]), np.array([q['lat'] for q in g]))
        by.setdefault(t.get('name') or f"#{e['id']}", []).append(LineString(np.c_[x, z]))
    for name, ls in by.items():
        m = linemerge(MultiLineString(ls)) if len(ls) > 1 else ls[0]
        for part in getattr(m, 'geoms', [m]): yield name, part

def structures():
    """Points within reach of a bridge deck or underpass cut: those profiles are meant to leave the straight line."""
    D = json.load(open('public/data/structures_ride.json')); pts = []
    for d in D['decks']:
        p = np.asarray(d['p'], float).reshape(-1, 3)[:, :2]; pts.append(LineString(p))
    for c in D['cuts']:
        p = np.asarray(c['p'], float); p = p.reshape(-1, 3)[:, :2] if p.ndim == 1 else p[:, :2]
        if len(p) > 1: pts.append(LineString(p))
    return STRtree(pts)

def find(h, hx, hz, s, ground, X0, Z0):
    near = structures(); out = []
    for name, line in streets():
        if line.length < 40: continue
        d = np.arange(0, line.length, 4.); P = np.array([line.interpolate(v).coords[0] for v in d])
        st = lattice(h, hx, hz, s, P[:, 0], P[:, 1]); r = np.array([raw_at(ground, X0, Z0, x, z, 3, 12) for x, z in P]); r[(P[:, 0] < hx) | (P[:, 0] > hx + (h.shape[1] - 1) * s) | (P[:, 1] < hz) | (P[:, 1] > hz + (h.shape[0] - 1) * s)] = math.nan; e = st - r      # outside the grid there is no height to compare
        i, n = 0, len(d)
        while i < n:
            if not (abs(e[i]) > .6): i += 1; continue
            sg = np.sign(e[i]); a = b = i
            while a > 0 and not (e[a - 1] * sg < .25): a -= 1            # nan (no raw ground) does not end a stretch
            while b < n - 1 and not (e[b + 1] * sg < .25): b += 1
            i = b + 1
            lo, hi = max(a - 1, 0), min(b + 1, n - 1); q = slice(lo, hi + 1); ok = np.isfinite(r[q])
            if not 30 < d[hi] - d[lo] <= 250 or ok.mean() < .85 or not np.isfinite([r[lo], r[hi]]).all(): continue
            if max(abs(e[lo]), abs(e[hi])) > .3: continue               # the grid must come back to the raw points at both ends
            if np.abs(st[q] - np.interp(d[q], [d[lo], d[hi]], [st[lo], st[hi]])).max() <= .6: continue   # and must leave a straight line itself
            chord = np.interp(d[q], [d[lo], d[hi]], [r[lo], r[hi]])
            if np.nanmax(np.abs(r[q] - chord)) > .45: continue          # the raw points show it too: it is real
            if len(near.query(LineString(P[q]), 'dwithin', 40)): continue
            prof = np.interp(d[q], d[q][ok], r[q][ok]); worst = float(np.nanmax(np.abs(e[q])))
            out.append(dict(name=name, len=float(d[hi] - d[lo]), worst=round(worst, 2) * float(sg), at=(round(float(P[a + np.nanargmax(np.abs(e[a:b + 1])), 0])), round(float(P[a + np.nanargmax(np.abs(e[a:b + 1])), 1]))), p=P[q], prof=prof))
    return sorted(out, key=lambda o: -abs(o['worst']))

def correct(h, hx, hz, s, ground, X0, Z0, only=None):
    """Returns (new grid, stretches). Nodes within 14 m of a found stretch take the raw ground there, or the road's raw profile
    near the axis where there is none."""
    found = find(h, hx, hz, s, ground, X0, Z0); out = h.copy()
    for o in [o for o in found if only is None or only(o)]:
        line = LineString(o['p']); x0, z0 = o['p'].min(0) - 14; x1, z1 = o['p'].max(0) + 14; d = np.r_[0, np.cumsum(np.hypot(*np.diff(o['p'], axis=0).T))]
        for k in range(max(int((z0 - hz) / s), 0), min(int((z1 - hz) / s) + 2, h.shape[0])):
            for i in range(max(int((x0 - hx) / s), 0), min(int((x1 - hx) / s) + 2, h.shape[1])):
                pt = Point(hx + i * s, hz + k * s); off = line.distance(pt)
                if off > 14: continue
                axis = float(np.interp(line.project(pt), d, o['prof'])); raw = raw_at(ground, X0, Z0, pt.x, pt.y, 4, 12)
                new = raw if abs(raw - axis) < .5 else (axis if off < 9 else math.nan)
                if np.isfinite(new) and (h[k, i] - new) * math.copysign(1, o['worst']) > .15: out[k, i] = new
    for _ in range(20):   # the grid's slope limit (K23, 2.4 m a cell) still holds: ground beside a raised road comes up with it
        low = out.copy()
        for ax in (0, 1):
            d = np.diff(out, axis=ax)
            a, b = (slice(None, -1), slice(None)) if ax == 0 else (slice(None), slice(None, -1)); c, e = (slice(1, None), slice(None)) if ax == 0 else (slice(None), slice(1, None))
            low[a, b] = np.maximum(low[a, b], low[a, b] + np.where(d > 2.415, d - 2.4, 0)); low[c, e] = np.maximum(low[c, e], low[c, e] + np.where(d < -2.415, -d - 2.4, 0))
        if np.array_equal(low, out): break
        out = low
    return out, found

def main():
    import paint_flat
    j, A = paint_flat.read('public/data/heights.cut'); m = j['m']; h = A['h'].reshape(m['h'], m['w']) / 100. + m['base']
    Z = np.load(f'{RAW}/lidar.npz'); ground, X0, Z0 = Z['grnd'], int(Z['X0']), int(Z['Z0'])
    only = None
    if '--only' in sys.argv:   # --only NAME X Z: that street's stretches within 100 m of x, z
        name, ox_, oz_ = sys.argv[sys.argv.index('--only') + 1:][:3]; only = lambda o: o['name'] == name and math.hypot(o['at'][0] - float(ox_), o['at'][1] - float(oz_)) < 100
    new, found = correct(h, m['x0'], m['z0'], m['step'], ground, X0, Z0, only)
    for o in found:
        if only and only(o): print('  chosen', o['name'], f"{o['len']:.0f} m {o['worst']:+.2f} m at", o['at'])
    print(sum(o['worst'] < 0 for o in found), 'dips,', sum(o['worst'] > 0 for o in found), 'humps;', sum(abs(o['worst']) > 1.5 for o in found), 'over 1.5 m')
    print(len(found), 'stretches;', int((np.abs(new - h) > .005).sum()), 'grid nodes change')
    for o in found[:10]: print(' ', o['name'], f"{o['len']:.0f} m, {o['worst']:+.2f} m at", o['at'])
    if '--apply' not in sys.argv: return
    apply(j, A, h, new)

def apply(j, A, h, new):
    """Writes the new grid to heights.cut and moves ground, paint and buildings of the tiles by the difference."""
    import paint_flat
    m = j['m']
    delta = new - h
    if not (np.abs(delta) > .005).any(): print('nothing to apply'); return
    D = lambda x, z: lattice(delta, m['x0'], m['z0'], m['step'], x, z); T = 256; tiles = 0
    for path in sorted(glob.glob('public/data/t/*.cut')):
        tx, tz = map(int, os.path.basename(path)[:-4].split('_')); ox, oz = tx * T, tz * T
        i0, i1 = int((ox - 40 - m['x0']) // m['step']), int((ox + T + 40 - m['x0']) // m['step']) + 2; k0, k1 = int((oz - 40 - m['z0']) // m['step']), int((oz + T + 40 - m['z0']) // m['step']) + 2
        if not (np.abs(delta[max(k0, 0):max(k1, 0), max(i0, 0):max(i1, 0)]) > .005).any(): continue
        j2, B = paint_flat.read(path); base = j2['m'].get('base'); touched = 0
        for key in ('gp', 'bp'):
            if key not in B: continue
            p = B[key].copy().reshape(-1, 3).astype(np.int64); dy = D(p[:, 0] / 100. + ox, p[:, 2] / 100. + oz)
            p[:, 1] = np.round(p[:, 1] + dy * 100); touched += int((np.abs(dy) > .005).sum()); B[key] = p
        low = min(int(B[k][:, 1].min()) for k in ('gp', 'bp') if k in B); drop = -(low // 100) if low < 0 else 0      # lowered ground can go below the tile's base: the base goes down with it
        if drop: j2['m']['base'] = base - drop
        for key in ('gp', 'bp'):
            if key in B: B[key][:, 1] += drop * 100; B[key] = B[key].astype('u2').ravel()
        for b in j2['m'].get('b', []):
            q = np.asarray(b['p'], float).reshape(-1, 2) / 100.; dy = float(np.median(D(q[:, 0] + ox, q[:, 1] + oz)))
            if abs(dy) > .005: b['y'] = round(b['y'] + dy, 2); touched += 1
        if touched: paint_flat.arrays(B); paint_flat.write(path, j2, B); tiles += 1
    A = dict(A); A['h'] = np.round((new - m['base']) * 100).astype(A['h'].dtype).ravel()
    paint_flat.write('public/data/heights.cut', j, A); print('patched heights.cut and', tiles, 'tiles')

if __name__ == '__main__': main()
