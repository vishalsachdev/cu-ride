"""Draws the road paint of the finished tiles again from raw/osm.json with paint.py, on the tiles' own ground. Replaces bp/bi/bc and wg (wild ground) only; every other array and the meta data stay.
Run after build_tiles.py, road_flat.py and pave_shops.py.   .venv/bin/python pipeline/repaint.py [--dry]   a second run changes 0 tiles"""
import glob, os, sys
import numpy as np, shapely
from shapely.geometry import box
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_tiles as B, paint_flat
def cells(g, bx, s):
    """The parts of g in the tile, cut on a grid of s metres. (Points added along a long straight line are collinear: earcut makes slivers of its whole length from them.)"""
    if not bx.contains(g): g = g.intersection(bx)
    if g.is_empty: return
    x0, z0, x1, z1 = g.bounds
    if x1 - x0 <= s and z1 - z0 <= s: yield from B.polys(g); return
    for a in np.arange(np.floor(x0 / s) * s, x1, s):
        c = shapely.clip_by_rect(g, a, z0 - 1, a + s, z1 + 1)
        if c.is_empty: continue
        _, u, _, v = c.bounds
        for b in np.arange(np.floor(u / s) * s, v, s): yield from B.polys(shapely.clip_by_rect(c, a, b, a + s, b + s))

def main():
    B.prepare(); T = 256; ms, mt = B.G['marks']; col = B.G['mcol']; changed = 0; a0 = a1 = 0
    def area(A):
        if 'bp' not in A: return 0
        q = (A['bp'].reshape(-1, 3)[:, [0, 2]] / 100.)[A['bi'].reshape(-1, 3)]; u, v = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]; return float(np.abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]).sum() / 2)
    for path in sorted(glob.glob('public/data/t/*.cut')):
        j, A0 = paint_flat.read(path); tx, tz = map(int, os.path.basename(path)[:-4].split('_')); ox, oz = tx * T, tz * T; bx = box(ox, oz, ox + T, oz + T); base = j['m']['base']
        V, F, C, n = [], [], [], 0
        for i in np.sort(mt.query(bx, 'intersects')):
            fine = B.G['fine_t'] is not None and len(B.G['fine_t'].query(ms[i], 'intersects'))      # as fine as the ground near a deck or cut, or it sinks into the lowered road
            for p in cells(ms[i], bx, 2. if fine else 8.):
                if p.area < .002: continue
                v, f = B.tri(p); V.append(v); F.append(f + n); C.append(np.full(len(v), col[i][0], 'u1')); n += len(v)
        A = {k: v for k, v in A0.items() if k not in ('bp', 'bi', 'bc')}
        if V:
            x, z = np.concatenate(V).T; y = paint_flat.Ground(A['gp'], A['gi'], A['gl']).at(x - ox, z - oz); bad = np.isnan(y); y[bad] = B.ht(x[bad], z[bad]) - base
            A['bp'] = np.clip(np.round(np.c_[x - ox, y, z - oz] * 100), 0, 65535).astype('u2').ravel(); A['bi'] = np.concatenate(F).astype('u4' if n > 65535 else 'u2'); A['bc'] = np.concatenate(C); paint_flat.arrays(A)
        here = [B.G['wild'][0][i] for i in B.G['wild'][1].query(bx, 'intersects')]; A.pop('wg', None)      # the mask of wild ground follows classes changed since the build (flat_ends.py)
        if here:
            wg = B.rasterize(((g, 1) for g in here), out_shape=(T, T), transform=B.from_origin(ox, oz, 1, -1), dtype='uint8'); wg[~np.isin(A['sf'].reshape(T, T), B.WILD_SURFACES)] = 0
            if wg.any(): A['wg'] = wg.ravel()
        a0 += area(A0); a1 += area(A)
        if all(np.array_equal(A.get(k, []), A0.get(k, [])) for k in ('bp', 'bi', 'bc', 'wg')): continue
        changed += 1
        if '--dry' not in sys.argv: paint_flat.write(path, j, {**{k: A.get(k, v) for k, v in A0.items() if k in A}, **{k: v for k, v in A.items() if k not in A0}})
    print(f'repaint: {changed} tiles changed; paint {a0:.0f} to {a1:.0f} m2')
if __name__ == '__main__': main()
