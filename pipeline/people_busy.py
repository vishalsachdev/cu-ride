"""Foot-traffic weight field for the pedestrian system -> public/data/people_busy.json.
Sources (all already in the repo's open data): Overture places (cafes, bars, shops, campus buildings) and OSM/Overture building classes
from the tiles (university, dormitory, library, retail, commercial, office, apartments). Weights are an editorial guess at how many people walk
past, not a measurement; the field only decides where the crowd is thicker. Run: .venv/bin/python pipeline/people_busy.py"""
import gzip, json, struct, base64, os, math
import numpy as np
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D = R + '/public/data'
CELL = 32; T = 256
idx = json.load(open(D + '/index.json')); x0, z0, x1, z1 = idx['x0'] * T, idx['z0'] * T, idx['x1'] * T, idx['z1'] * T
W, H = (x1 - x0) // CELL, (z1 - z0) // CELL; g = np.zeros((H, W), np.float32)
def add(x, z, w):
    i, j = int((x - x0) // CELL), int((z - z0) // CELL)
    if 0 <= i < W and 0 <= j < H: g[j, i] += w
PLACE = dict(college_university=2.2, campus_building=1.8, library=1.6, coffee_shop=2, bar=1.6, casual_eatery=1.5, restaurant=1.2, fast_food_restaurant=1.3, food_and_beverage_store=.8, fashion_and_apparel_store=.8, electronics_store=.6, park=1.2, sport_or_fitness_facility=.9, hotel=.5, historic_site=.6, bank_or_credit_union=.3, health_care=.3)
for n, c, x, z in json.load(open(D + '/places.json')): add(x, z, PLACE.get(c, .08))
# buildings: class weight times a footprint factor (bigger lecture halls and union buildings put more people on the paths)
BLD = dict(university=3.0, college=3.0, dormitory=2.0, library=2.0, retail=.9, commercial=.8, office=.5, apartments=.7, church=.3, civic=.8, public=1.2, hospital=.5, school=.8, sports_hall=1.0, stadium=1.5)
def cut(path):
    b = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', b[:4])[0]; return json.loads(b[4:4 + n])['m']
for f in os.listdir(D + '/t'):
    m = cut(D + '/t/' + f); tx, tz = map(int, f[:-4].split('_'))
    for b in m['b']:
        w = BLD.get(b.get('c', ''), 0)
        if not w: continue
        p = b['p']; xs, zs = p[0::2], p[1::2]; area = 0.5 * abs(sum(xs[i] * zs[(i + 1) % len(xs)] - xs[(i + 1) % len(xs)] * zs[i] for i in range(len(xs)))) / 1e4
        add(tx * T + sum(xs) / len(xs) / 100, tz * T + sum(zs) / len(zs) / 100, w * min(2.5, 0.5 + area / 1500))
# spread each weight about 100 m (three box blurs), then scale so the busiest 1.5 % of occupied cells = 1
for _ in range(3):
    p = np.pad(g, 1); g = sum(p[1 + dj:1 + dj + H, 1 + di:1 + di + W] for dj in (-1, 0, 1) for di in (-1, 0, 1)) / 9
hi = np.percentile(g[g > 0.01], 98.5); q = np.clip(g / hi * 255, 0, 255).astype(np.uint8)
json.dump(dict(x0=x0, z0=z0, cell=CELL, w=W, h=H, data=base64.b64encode(gzip.compress(q.tobytes())).decode()), open(D + '/people_busy.json', 'w'))
for name, x, z in [('Alma Mater', 0, -7), ('Main Quad centre', 100, 255), ('Union', 97, 50), ('Green/Wright', -14, -42), ('South Quad', 111, 787), ('Bardeen Quad', 111, -230), ('west Champaign', -2500, 2200), ('airport side', 3500, 3000)]:
    print(f'{name:18s}', int(q[int((z - z0) // CELL), int((x - x0) // CELL)]))
