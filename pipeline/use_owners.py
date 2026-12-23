"""Adds to every entry of public/data/uses.json the id of the building that owns the place and an alternative: [name,class,x,z,owner,alt] (-1 for none).
Owner: the footprint that holds the point or the nearest one within 8 m (16 m for retail / commercial / office / unclassified); among footprints within 3 m of the nearest, the tallest owns it and the lowest is the alternative
(a tower and its podium: the tower's wall may hide the podium's, the worker falls back to the alternative when a unit cannot be drawn). Buildings under 2.5 m, roofs and carports never own a place.
Run after uses.py: .venv/bin/python pipeline/use_owners.py"""
import gzip, json, glob, os, struct
from shapely.geometry import Polygon, Point
from shapely.strtree import STRtree
T = 256; D = 'public/data'
polys, meta = [], []
for f in glob.glob(f'{D}/t/*.cut'):
    tx, tz = map(int, os.path.basename(f)[:-4].split('_'))
    raw = gzip.decompress(open(f, 'rb').read()); n = struct.unpack('<I', raw[:4])[0]; j = json.loads(raw[4:4 + n])
    for b in j['m']['b']:
        if b['c'] in ('roof', 'carport') or b['h'] < 2.5 or len(b['p']) < 6: continue
        pts = [(tx * T + b['p'][k] / 100, tz * T + b['p'][k + 1] / 100) for k in range(0, len(b['p']) - 1, 2)]
        try: g = Polygon(pts).buffer(0)
        except Exception: continue
        if g.is_empty or g.area < 4: continue
        polys.append(g); meta.append((b['i'], b['h'], b['c']))
tree = STRtree(polys)
COM = {'yes', 'retail', 'commercial', 'office', 'supermarket', 'shop', ''}
uses = json.load(open(f'{D}/uses.json')); out = []
for u in uses:
    p = Point(u[2], u[3]); c = []
    for i in tree.query(p.buffer(16)):
        d = polys[i].distance(p); lim = 16 if meta[i][2] in COM else 8
        if d <= lim: c.append((d, meta[i][1], meta[i][0]))
    own = alt = -1
    if c:
        dm = min(x[0] for x in c); near = [x for x in c if x[0] <= dm + 3]
        near.sort(key=lambda x: -x[1]); own = near[0][2]
        rest = [x for x in near if x[2] != own]
        if rest: alt = min(rest, key=lambda x: x[1])[2]
    out.append([u[0], u[1], u[2], u[3], own, alt])
for u in out:  # two records of one address: the tenant is not decided
    if u[0] == 'Fernie’s High Horse' and u[4] >= 0 and any(v[0] == 'Embassy Tavern' and v[4] == u[4] for v in out): u[4:] = [-1, -1]
json.dump(out, open(f'{D}/uses.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print('uses', len(out), 'with owner', sum(o[4] >= 0 for o in out), 'with alternative', sum(o[5] >= 0 for o in out))
