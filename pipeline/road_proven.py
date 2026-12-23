"""The ten worst road stretches of road_flat.find(), each checked by eye against the raw lidar ground (OPEN-FINDINGS R6): the raw points on the road are flat to 0.3 m,
cover it, and the ground 12 m to both sides agrees with them. Corrects the 8 m grid there, and from there outwards for as long as raw points prove the same error
(at least half of the cells of a 9 m window, spread under 0.6 m, error over 0.25 m, at most 120 m away, not within 40 m of a bridge or underpass). Nodes without raw
ground (under a house) take the correction of the nodes around them. Run after road_flat.py --apply.
  .venv/bin/python pipeline/road_proven.py [--apply]     a second run changes nothing"""
import math, os, sys
import numpy as np
from shapely import LineString, Point
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat, road_flat as R
from common import RAW
CHECKED = [(-857, 3448), (1199, 1137), (-5400, -1711), (-2544, 293), (-2329, -1482), (2791, 2064), (-2050, -203), (-2592, -408), (-987, 497), (-4648, -960)]
def main():
    j, A = paint_flat.read('public/data/heights.cut'); m = j['m']; h = A['h'].reshape(m['h'], m['w']) / 100. + m['base']; hx, hz, s = m['x0'], m['z0'], m['step']
    Z = np.load(f'{RAW}/lidar.npz'); g, X0, Z0 = Z['grnd'], int(Z['X0']), int(Z['Z0']); near = R.structures(); new = h.copy()
    found = [o for o in R.find(h, hx, hz, s, g, X0, Z0) if any(math.hypot(o['at'][0] - a, o['at'][1] - b) < 30 for a, b in CHECKED)]
    for o in found:
        line = LineString(o['p']); x0, z0 = o['p'].min(0) - 120; x1, z1 = o['p'].max(0) + 120
        K = range(max(int((z0 - hz) / s), 0), min(int((z1 - hz) / s) + 2, h.shape[0])); I = range(max(int((x0 - hx) / s), 0), min(int((x1 - hx) / s) + 2, h.shape[1]))
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(o['p'], axis=0).T))]; err, free, seed = {}, set(), []
        for k in K:
            for i in I:
                x, z = hx + i * s, hz + k * s; pt = Point(x, z); off = line.distance(pt)
                if off > 120 or len(near.query(pt, 'dwithin', 40)): continue
                a, b = int(round(x - X0)), int(round(z - Z0)); w = g[max(b - 4, 0):b + 5, max(a - 4, 0):a + 5]; f = np.isfinite(w); v = w[f]
                if f.mean() > .5 and np.ptp(np.percentile(v, [10, 90])) < .6: err[k, i] = float(np.median(v)) - h[k, i]
                elif off < 6: err[k, i] = float(np.interp(line.project(pt), d, o['prof'])) - h[k, i]
                else: free.add((k, i))
                if off < 12 and (k, i) in err: seed.append((k, i))
        sg = -math.copysign(1, o['worst']); on = {q for q in seed if err[q] * sg > .15}; todo = list(on)
        while todo:                                          # grow over nodes with the same proven error, and through nodes without raw ground
            k, i = todo.pop()
            for q in ((k + 1, i), (k - 1, i), (k, i + 1), (k, i - 1)):
                if q not in on and (q in free and (k, i) in err or q in err and err[q] * sg > .25): on.add(q); todo.append(q)
        val = {q: err.get(q, 0.) for q in on}; blank = [q for q in on if q not in err]
        for _ in range(300):
            for k, i in blank: val[k, i] = sum(val.get(q, 0.) for q in ((k + 1, i), (k - 1, i), (k, i + 1), (k, i - 1))) / 4
        for (k, i), v in val.items(): new[k, i] = h[k, i] + v
        print(f"{o['name']} {o['worst']:+.2f} m at {o['at']}: {len(on)} grid nodes, {len(blank)} of them without raw ground")
    left = [o for o in R.find(new, hx, hz, s, g, X0, Z0)]; print(len(found), 'stretches corrected;', int((np.abs(new - h) > .005).sum()), 'grid nodes;', len(left), 'other stretches stay as they are')
    st = max(np.abs(np.diff(new, axis=a)).max() for a in (0, 1)); print(f'steepest grid step {st:.2f} m (before {max(np.abs(np.diff(h, axis=a)).max() for a in (0, 1)):.2f})')
    if '--apply' in sys.argv: R.apply(j, A, h, new)
if __name__ == '__main__': main()
