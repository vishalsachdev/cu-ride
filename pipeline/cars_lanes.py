"""Lanes, turn lanes and bus routes for the traffic system, all from OpenStreetMap (ODbL).
Reads raw/osm.json and public/data/graph.cut, writes public/models/cars/lanes.json:
 lanes: {edge: [forward, backward, both-ways, turns forward, turns backward]}  turns = one code per lane, leftmost in the direction of travel first
        (a letter set out of l, t, r joined by nothing, lanes parted by '|'); only edges whose way carries lane tags
 routes: [{ref, name, ap: [directed approaches edge*2+dir in driving order], len, stops: [index into ap, metres from the start of that approach, ...]}]
A route relation with gaps gives one record per unbroken piece of at least 500 m.
Run: .venv/bin/python pipeline/cars_lanes.py"""
import json, gzip, os, math, struct, collections, sys
from common import RAW, ROOT, ll2xz, OUT
osm = json.load(open(os.path.join(RAW, 'osm.json')))['elements']
raw = gzip.open(os.path.join(OUT, 'graph.cut')).read(); n = struct.unpack('<I', raw[:4])[0]; G = json.loads(raw[4:4 + n])['m']; E = G['edges']
DRIVE = {'residential', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street', 'secondary_link', 'primary_link', 'tertiary_link', 'busway', 'service'}
num = lambda s: int(float(str(s).split(';')[0])) if s and str(s).split(';')[0].replace('.', '').isdigit() else 0
# ---- which way does an edge come from: its first two and last two vertices are a segment of the way (graph vertices are rounded to 1 cm)
K = lambda x, z: (round(float(x) * 10), round(float(z) * 10))
seg = collections.defaultdict(list); ways = {}
for e in osm:
    if e['type'] != 'way' or e.get('tags', {}).get('highway') not in DRIVE or len(e.get('geometry') or []) < 2: continue
    P = [ll2xz(p['lon'], p['lat']) for p in e['geometry']]; ways[e['id']] = e
    for i in range(len(P) - 1): seg[K(*P[i])].append((e['id'], i, P[i], P[i + 1]))
def origin(ed):
    p = ed['p']; a, b = (p[0], p[1]), (p[2], p[3]); best = None
    for dx in (-1, 0, 1):
        for dz in (-1, 0, 1):
            k = K(*a)
            for w, i, q0, q1 in seg.get((k[0] + dx, k[1] + dz), ()):
                h = abs(math.remainder(math.atan2(b[1] - a[1], b[0] - a[0]) - math.atan2(q1[1] - q0[1], q1[0] - q0[0]), 2 * math.pi)); d = math.hypot(q0[0] - a[0], q0[1] - a[1]) + h * 2
                if h < .06 and (best is None or d < best[0]): best = (d, w, i)
    return best and (best[1], best[2])
org = {}
for i, ed in enumerate(E):
    if ed['h'] in DRIVE:
        o = origin(ed)
        if o: org[i] = o
nd = sum(1 for e in E if e['h'] in DRIVE); print('edges matched to their way', len(org), 'of', nd); assert len(org) > .97 * nd
# ---- lanes
def code(s, n):
    if not s: return ''
    out = []
    for tk in s.split('|'):
        f = set(tk.replace('slight_', '').replace('sharp_', '').split(';')); out.append(('l' if 'left' in f else '') + ('t' if f & {'through', 'none', '', 'merge_to_left', 'merge_to_right'} else '') + ('r' if 'right' in f else '') or 't')
    return '|'.join(out) if len(out) == n else ''
lanes = {}; cnt = collections.Counter()
for i, (w, _) in org.items():
    t = ways[w]['tags']; L = num(t.get('lanes')); one = t.get('oneway') in ('yes', '-1'); nf, nb, nw = num(t.get('lanes:forward')), num(t.get('lanes:backward')), num(t.get('lanes:both_ways'))
    if E[i]['h'] == 'service' or not (L or nf or nb): continue
    if one: nf, nb, nw = L or 1, 0, 0
    elif not (nf or nb): nw = L % 2 if L > 1 else 0; nf = nb = max(1, (L - nw) // 2)
    tf = code(t.get('turn:lanes:forward') or (t.get('turn:lanes') if one else ''), nf); tb = code(t.get('turn:lanes:backward'), nb)
    if (nf, nb, nw) == (1, 1, 0) and not tf and not tb: continue
    lanes[i] = [nf, nb, nw, tf, tb]; cnt['lanes'] += 1; cnt['turn'] += bool(tf or tb); cnt['middle'] += nw > 0
print(dict(cnt))
# ---- bus routes
by = collections.defaultdict(list)
for i, (w, k) in org.items(): by[w].append((k, i))
for l in by.values(): l.sort(key=lambda q: (q[0], q[1]))
length = lambda ed: sum(math.hypot(ed['p'][k] - ed['p'][k - 2], ed['p'][k + 1] - ed['p'][k - 1]) for k in range(2, len(ed['p']), 2))
def project(ap, x, z):
    p = E[ap >> 1]['p']; q = [(p[k], p[k + 1]) for k in range(0, len(p), 2)]; q = q[::-1] if ap & 1 else q; s = 0; best = (1e9, 0, 0)
    for (ax, az), (bx, bz) in zip(q, q[1:]):
        dx, dz = bx - ax, bz - az; L = math.hypot(dx, dz) or 1e-9; t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / L / L)); px, pz = ax + dx * t, az + dz * t; d = math.hypot(x - px, z - pz); side = ((x - ax) * -dz + (z - az) * dx) / L
        if d < best[0]: best = (d, s + t * L, side)
        s += L
    return best
def bend(p, a):
    P, A = E[p >> 1]['p'], E[a >> 1]['p']; h = lambda x0, z0, x1, z1: math.atan2(z1 - z0, x1 - x0)
    e = h(P[2], P[3], P[0], P[1]) if p & 1 else h(*P[-4:]); s = h(A[-2], A[-1], A[-4], A[-3]) if a & 1 else h(*A[:4]); return abs(math.remainder(s - e, 2 * math.pi))
routes = []; pos = {e['id']: (e['lon'], e['lat']) for e in osm if e['type'] == 'node'}
for r in osm:
    t = r.get('tags', {})
    if r['type'] != 'relation' or t.get('route') != 'bus': continue
    seq = [m for m in r['members'] if m['type'] == 'way' and not m.get('role', '').startswith('platform')]; stops = []
    for m in r['members']:
        if m.get('role', '').startswith(('platform', 'stop')) or m['type'] == 'node':
            ll = (m['lon'], m['lat']) if 'lon' in m else pos.get(m['ref']) if m['type'] == 'node' else None
            if ll: stops.append(ll2xz(*ll))
    chunks = [[]]; end = None
    for q, m in enumerate(seq):
        es = [i for _, i in by.get(m['ref'], [])]
        if not es: end = None; chunks.append([]); continue
        opts = [[i * 2 for i in es], [i * 2 + 1 for i in es[::-1]]]; st = lambda ap: E[ap >> 1]['b' if ap & 1 else 'a']; en = lambda ap: E[ap >> 1]['a' if ap & 1 else 'b']
        legal = lambda o: not any((E[a >> 1].get('o') == 1 and a & 1) or (E[a >> 1].get('o') == -1 and not a & 1) for a in o)
        pick = None
        for o in opts:
            if not legal(o): continue
            for c in range(len(o)):       # a route may join a way at a node in its middle
                if end is not None and st(o[c]) == end: pick = o[c:]; break
            if pick: break
        if pick is None:
            chunks.append([]); nxt = {st(o[c]) for mm in seq[q + 1:q + 2] for o in ([i * 2 for _, i in by.get(mm['ref'], [])], [i * 2 + 1 for _, i in by.get(mm['ref'], [])]) for c in range(len(o))}
            ok = [o for o in opts if legal(o)]
            if not ok: end = None; continue
            role = m.get('role'); pick = ok[0]
            for o in ok:
                if any(en(a) in nxt for a in o): pick = o
            if role == 'forward' and opts[0] in ok: pick = opts[0]
            if role == 'backward' and opts[1] in ok: pick = opts[1]
        # leave the way where the next one starts
        if q + 1 < len(seq):
            nn = {E[i][k] for _, i in by.get(seq[q + 1]['ref'], []) for k in 'ab'}; cut = [c for c in range(len(pick)) if en(pick[c]) in nn]
            if cut and en(pick[-1]) not in nn: pick = pick[:cut[0] + 1]
        chunks[-1] += pick; end = en(pick[-1])
    whole = [[]]
    for c in chunks:   # a bus cannot turn round in the road: part the piece where the relation does
        for a in c + [None]:
            p = whole[-1][-1] if whole[-1] else None
            if a is None or (p is not None and (a == p ^ 1 or bend(p, a) > 2.4)): whole.append([])
            if a is not None and a != p: whole[-1].append(a)
    for c in whole:
        L = sum(length(E[a >> 1]) for a in c)
        if L < 500 or any(E[a >> 1]['h'] not in DRIVE for a in c): continue
        st_ = {}
        for x, z in stops:
            best = None
            for k, a in enumerate(c):
                p = E[a >> 1]['p']
                if min(abs(p[j] - x) + abs(p[j + 1] - z) for j in range(0, len(p), 2)) > length(E[a >> 1]) + 40: continue
                d, s, side = project(a, x, z)
                if d < 16 and side > .5 and (best is None or d < best[0]): best = (d, k, s)
            if best: st_[best[1], round(best[2], 1)] = 1
        routes.append(dict(ref=t.get('ref', ''), name=t.get('name', ''), ap=c, len=round(L), stops=[v for k in sorted(st_) for v in k]))
        print(f"{t.get('ref'):5} {t.get('name','')[:48]:50} {round(L):6} m {len(c):4} parts {len(st_):3} stops")
json.dump(dict(lanes=lanes, routes=routes), open(os.path.join(ROOT, 'public/models/cars/lanes.json'), 'w'), separators=(',', ':'))
print('routes', len(routes), os.path.getsize(os.path.join(ROOT, 'public/models/cars/lanes.json')) // 1024, 'KB')
