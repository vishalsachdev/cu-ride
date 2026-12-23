"""Side file public/data/paths.json for the ground shader and the kerbs (ground.ts), from raw/osm.json and the finished tiles. No tile is changed.
  walk   [[code, width, x,z, ...]]  walks whose OSM surface differs from the look of their class: 40 asphalt footway, 85 concrete cycleway (metres)
  plaza  [[code, angle, x,z, ...]]  pedestrian areas: 120 concrete, 40 asphalt, 210 stone paving; angle (degrees) of the long side, so one plaza has one joint pattern
  ramp   [x, z, half width, ...]    where a crossing, walk or cycleway meets a drawn kerb line: the kerb is lowered there. Left out where OSM has kerb=raised within 3 m
Run after build_tiles.py and pave_shops.py:  .venv/bin/python pipeline/paths.py"""
import collections, glob, json, os, sys
import numpy as np, shapely
from shapely.geometry import LineString
from shapely import STRtree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_tiles as B, paint_flat
WALK = {'footway', 'path', 'cycleway', 'pedestrian'}; STONE = {'paving_stones', 'paving_stones:lanes', 'sett', 'unhewn_cobblestone', 'paved'}

def low(sf, x, z):
    return bool(sf[int(z) * 256 + int(x)] <= 3) if 0 <= x < 256 and 0 <= z < 256 else None

def main():
    W, N, R = B.load_osm(); walk = []; plaza = []; lines = []; n = collections.Counter()
    for id, t, a, nd in W:
        hw = t.get('highway'); s = t.get('surface')
        if hw not in WALK or len(a) < 2: continue
        if t.get('area') == 'yes' and len(a) > 3:
            p = B.poly(a)
            if p is None or p.is_empty: continue
            r = np.array(shapely.minimum_rotated_rectangle(p).exterior.coords); e = np.diff(r, axis=0); e = e[np.hypot(*e.T).argmax()]
            code = 40 if s == 'asphalt' else 210 if s in STONE else 120
            for g in getattr(p, 'geoms', [p]): plaza.append([code, round(float(np.degrees(np.arctan2(e[1], e[0]))) % 180, 1), *np.array(g.exterior.coords).round(1).ravel().tolist()])
            n[f'plaza {code}'] += 1; continue
        if B.lvl(t) > 0 and t.get('bridge') or t.get('tunnel'): continue
        cyc = hw == 'cycleway' or (hw == 'path' and t.get('bicycle') == 'designated'); w = B.num(t.get('width')) or {'cycleway': 3., 'path': 2.4, 'pedestrian': 5}.get(hw, 1.8 if t.get('footway') == 'sidewalk' else 2.1); w = min(max(w, 1.2), 14)
        crossing = 'crossing' in (t.get('footway'), t.get('cycleway'), t.get('path'))   # its surface tag is the road's; the end on the walk is concrete
        code = 0 if crossing else 85 if cyc and s and s.startswith('concrete') else 40 if not cyc and s == 'asphalt' else 0
        if code: walk.append([code, round(w + .6, 1), *np.asarray(a).round(1).ravel().tolist()]); n[f'walk {code}'] += 1
        lines.append((LineString(a), w))
    raised = np.array([(x, z) for id, t, x, z in N if t.get('kerb') in ('raised', 'no')], float); RT = STRtree(shapely.points(raised)); tree = STRtree([l for l, w in lines]); ramp = []
    for f in sorted(glob.glob('public/data/t/*.cut')):
        A = paint_flat.read(f)[1]
        if 'kb' not in A: continue
        tx, tz = map(int, os.path.basename(f)[:-4].split('_')); k = A['kb'].reshape(-1, 2, 2) / 100. + (tx * 256, tz * 256); seg = shapely.linestrings(k); a, b = tree.query(seg, 'intersects')
        for i, j in zip(a, b):
            q = shapely.intersection(seg[i], lines[j][0])
            if q.is_empty: continue
            c = q.centroid; d = k[i, 1] - k[i, 0]; l = np.array(lines[j][0].interpolate(min(lines[j][0].length, lines[j][0].project(c) + .5)).coords[0]) - np.array(lines[j][0].interpolate(max(0, lines[j][0].project(c) - .5)).coords[0])
            sn = abs(d[0] * l[1] - d[1] * l[0]) / (np.hypot(*d) * np.hypot(*l) + 1e-9)
            if len(RT.query(c, 'dwithin', 3.)): n['left: mapped as a full step'] += 1; continue
            if sn < .35:      # nearly along the kerb: a crossing only if the way is on the road at one end and off it at the other
                s0 = lines[j][0].project(c); side = [low(A['sf'], *(np.array(lines[j][0].interpolate(min(max(s0 + o, 0), lines[j][0].length)).coords[0]) - (tx * 256, tz * 256))) for o in (-2.5, 2.5)]
                if None in side or side[0] == side[1]: n['left: runs along the kerb'] += 1; continue
                n['ramp, slanting'] += 1
            ramp += [round(c.x, 1), round(c.y, 1), round(min(3., lines[j][1] / 2 / sn), 1)]; n['ramp'] += 1
    json.dump(dict(walk=walk, plaza=plaza, ramp=ramp), open('public/data/paths.json', 'w'), separators=(',', ':')); print(dict(n), os.path.getsize('public/data/paths.json'))
if __name__ == '__main__': main()
