"""Data for the traffic system: bus-route edges and parking-lot stalls, both from OpenStreetMap (ODbL).
Writes public/models/cars/bus.json (graph edge indices on a bus route) and public/models/cars/lots/<tx>_<tz>.json
(stalls as flat [x dm, z dm, yaw deg*10, lot id]; world frame, +z south, yaw = direction the car nose points, radians*1800/pi... see below).
Run: .venv/bin/python pipeline/cars_data.py"""
import json, gzip, os, math, struct, random
from collections import defaultdict
from shapely.geometry import LineString, Polygon, MultiLineString, box, Point
from shapely.prepared import prep
from shapely.strtree import STRtree
from shapely.ops import unary_union
from shapely import affinity
from common import RAW, ROOT, ll2xz, OUT

CARS = os.path.join(ROOT, 'public', 'models', 'cars'); os.makedirs(os.path.join(CARS, 'lots'), exist_ok=True)
T = 256
osm = json.load(open(os.path.join(RAW, 'osm.json')))['elements']
raw = gzip.open(os.path.join(OUT, 'graph.cut')).read(); n = struct.unpack('<I', raw[:4])[0]; G = json.loads(raw[4:4 + n])['m']
edges = G['edges']
ROAD = {'residential', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street', 'secondary_link', 'primary_link', 'tertiary_link', 'busway'}

# ---- bus routes: graph edges whose centreline lies on a bus-route member way
lines = []
for e in osm:
    if e['type'] == 'relation' and e.get('tags', {}).get('route') == 'bus':
        for m in e['members']:
            g = m.get('geometry')
            if m['type'] == 'way' and g and len(g) > 1: lines.append(LineString([ll2xz(p['lon'], p['lat']) for p in g]))
bus_area = prep(unary_union(lines).buffer(3.5)) if lines else None
bus = []
for i, ed in enumerate(edges):
    if ed['h'] not in ROAD or not bus_area: continue
    p = ed['p']; L = LineString([(p[k], p[k + 1]) for k in range(0, len(p), 2)])
    if all(bus_area.contains(L.interpolate(f, normalized=True)) for f in (0.1, 0.35, 0.5, 0.65, 0.9)): bus.append(i)
json.dump(bus, open(os.path.join(CARS, 'bus.json'), 'w')); print('bus edges', len(bus), 'from', len(lines), 'member ways')

# ---- parking lots
aisles = []
for ed in edges:
    if ed.get('sv') == 'parking_aisle':
        p = ed['p']; aisles.append(LineString([(p[k], p[k + 1]) for k in range(0, len(p), 2)]))
atree = STRtree(aisles)
bldg = []  # keep stalls out of buildings drawn from the same OSM data
for e in osm:
    t = e.get('tags', {}) if e['type'] == 'way' else {}
    if 'building' in t and 'geometry' in e and len(e['geometry']) > 3:
        try: bldg.append(Polygon([ll2xz(p['lon'], p['lat']) for p in e['geometry']]).buffer(0))
        except Exception: pass
btree = STRtree(bldg)
W, D, LANE = 2.6, 5.2, 6.2  # stall width along the aisle, depth, aisle width (m)
stalls = defaultdict(list); lot_id = 0; nl = 0
for e in osm:
    t = e.get('tags', {}) if e['type'] == 'way' else {}
    if t.get('amenity') != 'parking' or t.get('parking') in ('multi-storey', 'underground', 'rooftop') or t.get('access') == 'private' and False: continue
    g = e.get('geometry');
    if not g or len(g) < 4: continue
    try: P = Polygon([ll2xz(p['lon'], p['lat']) for p in g]).buffer(0)
    except Exception: continue
    if P.is_empty or P.geom_type != 'Polygon' or P.area < 70: continue
    inner = P.buffer(-0.35)
    if inner.is_empty: continue
    pin = prep(inner); mine = [aisles[i] for i in atree.query(P.buffer(1)) if aisles[i].intersection(P).length > 3]
    placed = []; ptree = []
    def ok(rect):
        if not pin.contains(rect): return False
        for a in mine:
            if rect.distance(a) < 2.6: return False
        for j in btree.query(rect):
            if bldg[j].intersects(rect): return False
        for r in placed:
            if r.intersects(rect): return False
        return True
    res = []
    def add(cx, cz, yaw):  # yaw: direction of the stall's depth axis, radians
        c, s = math.cos(yaw), math.sin(yaw)
        # stall rectangle: depth along (c,s), width across
        pts = [(cx + c * a - s * b, cz + s * a + c * b) for a, b in ((-D / 2, -W / 2), (D / 2, -W / 2), (D / 2, W / 2), (-D / 2, W / 2))]
        r = Polygon(pts).buffer(-0.05)
        if ok(r): placed.append(r); res.append((cx, cz, yaw))
    if mine:
        # rows follow the real aisles: stalls stand square to the aisle on both sides
        for a in mine:
            c = list(a.coords)
            for (x0, z0), (x1, z1) in zip(c, c[1:]):
                L = math.hypot(x1 - x0, z1 - z0)
                if L < 5: continue
                ux, uz = (x1 - x0) / L, (z1 - z0) / L
                for side in (-1, 1):
                    nx, nz = -uz * side, ux * side; yaw = math.atan2(-nz, -nx)  # nose toward the aisle
                    k = 0
                    while (k + 1) * W <= L:
                        d = (k + .5) * W; add(x0 + ux * d + nx * (LANE / 2 + D / 2), z0 + uz * d + nz * (LANE / 2 + D / 2), yaw); k += 1
    else:
        # no aisles mapped: double-loaded rows along the lot's long axis; pick the phase that fits most stalls
        mr = P.minimum_rotated_rectangle; xs, zs = mr.exterior.coords.xy
        e0 = math.hypot(xs[1] - xs[0], zs[1] - zs[0]); e1 = math.hypot(xs[2] - xs[1], zs[2] - zs[1])
        th = math.atan2(zs[1] - zs[0], xs[1] - xs[0]) if e0 >= e1 else math.atan2(zs[2] - zs[1], xs[2] - xs[1])
        c0 = P.centroid; Pr = affinity.rotate(inner, -th, origin=c0, use_radians=True); minx, minz, maxx, maxz = Pr.bounds
        best = []
        for ph in (0, 3, 6, 9, 12, 15):
            for aisle_first in (0, 1):
                placed.clear(); res.clear()
                v = minz + ph * 0.3 - (0 if not aisle_first else 0); per = 2 * D + LANE
                v0 = minz - (per * (ph / 15.0))
                while v0 < maxz:
                    for row_v, face in ((v0, +1), (v0 + D, +1), (v0 + 2 * D + LANE, -1)):
                        pass
                    # module: [row A][row B] back to back, then an aisle; rows A face +v, B face -v ... use stalls pairs on both sides of the aisle
                    for rv, yawf in ((v0 + D / 2, math.pi / 2), (v0 + D + LANE + D / 2, -math.pi / 2)):
                        u = minx + 1.0
                        while u < maxx:
                            # un-rotate the centre
                            cx, cz = u + W / 2, rv
                            ca, sa = math.cos(th), math.sin(th)
                            X = c0.x + (cx - c0.x) * ca - (cz - c0.y) * sa; Z = c0.y + (cx - c0.x) * sa + (cz - c0.y) * ca
                            # rotate() above rotated about c0 by -th, so rotate back by +th
                            add(X, Z, th + yawf); u += W
                    v0 += 2 * D + LANE
                if len(res) > len(best): best = list(res)
        res = best
    if not res: continue
    lot_id += 1; nl += 1
    for cx, cz, yaw in res:
        stalls[(math.floor(cx / T), math.floor(cz / T))].append([round(cx * 10), round(cz * 10), round(math.degrees(yaw) * 10) % 3600, lot_id])
for (tx, tz), s in stalls.items():
    json.dump({'s': [v for r in s for v in r]}, open(os.path.join(CARS, 'lots', f'{tx}_{tz}.json'), 'w'), separators=(',', ':'))
json.dump(sorted(f'{a}_{b}' for a, b in stalls), open(os.path.join(CARS, 'lots', 'index.json'), 'w'))
print('lots', nl, 'stalls', sum(len(v) for v in stalls.values()), 'tiles', len(stalls))
