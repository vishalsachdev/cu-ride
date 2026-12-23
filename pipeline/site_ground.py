"""Altgeld Hall's building site (OSM way 1206979601, landuse=construction since September 2023) is a fenced working area laid over lawn and walks, not a ground surface.
OSM still maps the lawn (way 616010436, landuse=grass) and the concrete walks inside it, and the USDA NAIP picture shows lawn, trees and those walks. So the bare
"building ground" (class gravel) inside the site becomes lawn; the walks, which have their own class, stay. The new Illini Hall next door (way 1206979600) is a
real building pit until 2027 and stays. Changes gl and sf only. Run after pave_shops.py and before repaint.py.
  .venv/bin/python pipeline/site_ground.py     a second run changes 0 m2"""
import os, sys
import numpy as np, shapely
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_tiles as B, paint_flat
SITES = (1206979601,); GRAVEL, LAWN, T = 15, 8, 256
def main():
    total = 0.
    for id, t, a, nd in B.load_osm()[0]:
        if id not in SITES: continue
        site = shapely.Polygon(a).buffer(.05); x0, z0, x1, z1 = site.bounds
        for tx in range(int(x0 // T), int(x1 // T) + 1):
            for tz in range(int(z0 // T), int(z1 // T) + 1):
                path = f'public/data/t/{tx}_{tz}.cut'; j, A = paint_flat.read(path); g = A['gp'].reshape(-1, 3); i = A['gi'].reshape(-1, 3).astype(np.int64); p = g[:, [0, 2]] / 100. + (tx * T, tz * T)
                q = p[i]; hit = (A['gl'][i[:, 0]] == GRAVEL) & shapely.contains_xy(site, *q.mean(1).T); u, v = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]; m2 = float(np.abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0])[hit].sum() / 2)
                X, Z = np.meshgrid(np.arange(T) + .5 + tx * T, np.arange(T) + .5 + tz * T); s = (A['sf'] == GRAVEL) & shapely.contains_xy(site, X.ravel(), Z.ravel())
                if not hit.any() and not s.any(): continue
                own = np.zeros(len(g), bool); own[i[hit].ravel()] = True; own[i[~hit].ravel()] = False; assert own[i[hit]].all(), 'a corner is shared with ground outside the site'
                gl = A['gl'].copy(); gl[own] = LAWN; sf = A['sf'].copy(); sf[s] = LAWN; paint_flat.write(path, j, {**A, 'gl': gl, 'sf': sf}); total += m2
    print(f'building ground turned back to lawn: {total:.0f} m2')
if __name__ == '__main__': main()
