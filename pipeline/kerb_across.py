"""Take out kerb lines that run across a carriageway: a public road goes on there (mostly onto a drawn bridge deck, where the ground class of the road ends), so no kerb can stand in it.
  .venv/bin/python pipeline/kerb_across.py --check        lists them, changes nothing; exit 1 when one is left
  .venv/bin/python pipeline/kerb_across.py --apply        writes kb of the tiles concerned (SEAM_DATA=raw/x/ for a staged copy). Only kb changes; run before seams.py"""
import glob, os, sys
import numpy as np, shapely
from shapely import STRtree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_tiles as B, paint_flat, seams
ROAD = {'motorway': 7, 'trunk': 7, 'primary': 7, 'secondary': 7, 'tertiary': 6, 'residential': 5, 'unclassified': 5, 'motorway_link': 5, 'trunk_link': 5, 'primary_link': 5, 'secondary_link': 5, 'tertiary_link': 5}

def main():
    W, N, R = B.load_osm(); L = []; H = []; deg = {}
    for id, t, a, nd in W:
        if t.get('highway'):
            for i, n in enumerate(nd): deg[n] = deg.get(n, 0) + (1 if i in (0, len(nd) - 1) else 2)
    for id, t, a, nd in W:
        if t.get('highway') in ROAD and not t.get('tunnel') and t.get('area') != 'yes' and len(a) > 1: 
            for i, (p, q) in enumerate(zip(a[:-1], a[1:])):
                if len(nd) and (i == 0 and deg[nd[0]] == 1 or i == len(a) - 2 and deg[nd[-1]] == 1): continue      # a dead end: the kerb closes it, rightly
                L.append((p, q)); H.append(ROAD[t['highway']])
    L = np.array(L); tree = STRtree(shapely.linestrings(L)); found = []; left = 0
    for f in sorted(glob.glob(seams.D + 't/*.cut')):
        j, A = paint_flat.read(f)
        if 'kb' not in A or not len(A['kb']): continue
        key = os.path.basename(f)[:-4]; off = np.array([*map(int, key.split('_'))]) * 256; k = A['kb'].reshape(-1, 2, 2) / 100. + off; seg = shapely.linestrings(k); drop = np.zeros(len(k), bool); d = k[:, 1] - k[:, 0]; ln = np.maximum(np.hypot(*d.T), 1e-6)
        for i, r in zip(*tree.query(seg, 'intersects')):
            e = L[r, 1] - L[r, 0]; e = e / max(np.hypot(*e), 1e-6)
            if abs(d[i] @ e) / ln[i] > .7: continue                      # runs along the road
            c = np.array(shapely.intersection(seg[i], tree.geometries[r]).centroid.coords[0]); n = np.array([-e[1], e[0]]); m = k.mean(1) - c
            q = (np.abs(d @ e) / ln < .7) & (np.abs(m @ e) < 1.5) & (np.abs(m @ n) < H[r] + ln / 2)      # the rest of the same line across this road
            q[i] = True; drop |= q; found.append((key, round(float(c[0]), 1), round(float(c[1]), 1)))
        if drop.any():
            left += int(drop.sum())
            if '--apply' in sys.argv: A = dict(A); A['kb'] = A['kb'].reshape(-1, 4)[~drop].ravel(); paint_flat.write(f, j, A)
    print(len(found), 'kerb lines across a public road,', left, 'pieces in', len({k for k, *_ in found}), 'tiles', found[:40]); return len(found)
if __name__ == '__main__': n = main(); sys.exit(1 if n and '--check' in sys.argv else 0)
