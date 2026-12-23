"""Fill construction pits that the 2019 elevation survey caught. A building finished later must not stand in its own pit.
Found 2026-12-23: 1 of 16,293 buildings over 150 m2 (Siebel Center for Design, up to 6.5 m deep).
Grid nodes inside the outline + REACH take the smooth surface spanned by the ground around it (Laplace), never lower than today.
  .venv/bin/python pipeline/pit_fill.py            dry run
  .venv/bin/python pipeline/pit_fill.py --apply    heights.cut, the tiles' ground, paint and buildings, far.cut
Afterwards run seams.py --apply, then --check. A second run changes nothing."""
import glob, sys
import numpy as np, shapely as sh
import paint_flat
from road_flat import apply, lattice
SITES = ['Siebel Center for Design']; REACH = 26.; T = 256

def outlines():
    out = {}
    for f in glob.glob('public/data/t/*.cut'):
        if f.endswith('.cut'):
            m = paint_flat.read(f)[0]['m']
            for b in m.get('b', []):
                if b.get('n') in SITES: out.setdefault(b['n'], []).append(sh.Polygon(np.asarray(b['p'], float).reshape(-1, 2) / 100. + [m['x'] * T, m['z'] * T]))
    return out

def main():
    j, A = paint_flat.read('public/data/heights.cut'); m = j['m']; h = A['h'].reshape(m['h'], m['w']) / 100. + m['base']; new = h.copy(); shapes = outlines()
    assert set(shapes) == set(SITES), 'site not found'
    for name, ps in shapes.items():
        area = sh.unary_union(ps).buffer(REACH); x0, z0, x1, z1 = area.bounds; s = m['step']
        i0, i1, k0, k1 = int((x0 - m['x0']) / s) - 1, int((x1 - m['x0']) / s) + 3, int((z0 - m['z0']) / s) - 1, int((z1 - m['z0']) / s) + 3
        X, Z = np.meshgrid(m['x0'] + s * np.arange(i0, i1), m['z0'] + s * np.arange(k0, k1)); inside = sh.contains_xy(area, X, Z); old = h[k0:k1, i0:i1]; g = old.copy(); g[inside] = np.median(old[~inside])
        for _ in range(6000): q = (np.roll(g, 1, 0) + np.roll(g, -1, 0) + np.roll(g, 1, 1) + np.roll(g, -1, 1)) / 4; g[inside] = q[inside]
        up = inside & (g - old > .1); new[k0:k1, i0:i1] = np.where(up, np.round(g, 2), old)
        print(name, int(up.sum()), 'nodes, up to %.2f m, ground now %.2f to %.2f' % ((g - old)[up].max() if up.any() else 0, g[inside].min(), g[inside].max()))
    if '--apply' not in sys.argv: return
    apply(j, A, h, new)
    grid = lambda x, z: lattice(new, m['x0'], m['z0'], m['step'], x, z)
    for f in sorted(glob.glob('public/data/t/*.cut')):       # base of the building: median of the ground along its outline, as in terrain_bake.pad
        jj, B = paint_flat.read(f); mm = jj['m']; hit = False
        for b in mm.get('b', []):
            if b.get('n') in SITES:
                ring = sh.Polygon(np.asarray(b['p'], float).reshape(-1, 2) / 100. + [mm['x'] * T, mm['z'] * T]).exterior
                p = sh.get_coordinates(sh.line_interpolate_point(ring, np.arange(0, ring.length, 4.))); y = round(float(np.median(grid(p[:, 0], p[:, 1]))), 2)
                if y != b['y']: print(b['n'], 'base', b['y'], '->', y); b['y'] = y; hit = True
        if hit: paint_flat.write(f, jj, B)
    jf, F = paint_flat.read('public/data/far.cut'); n = 0     # far view: rows [height, ground, r, g, b, x, z, ...] in dm of a 1024 m block
    for key, rows in jf['m'].items():
        if '_' not in key: continue
        ox, oz = (int(v) * 1024 for v in key.split('_'))
        for r in rows:
            if r[0] == 0 or len(r) < 11: continue
            p = np.asarray(r[5:], float).reshape(-1, 2) / 10. + [ox, oz]
            if any(sh.Polygon(p).centroid.distance(q.centroid) < 3 for ps in shapes.values() for q in ps):
                y = round(float(np.median(grid(p[:, 0], p[:, 1]))), 1)
                if y - r[1] > .1: print('far', r[1], '->', y); r[1] = y; n += 1
    if n: paint_flat.write('public/data/far.cut', jf, F)
    print('done')
if __name__ == '__main__': main()
