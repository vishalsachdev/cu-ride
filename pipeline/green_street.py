"""Shop fronts and storeys of Green Street from the cited table pipeline/green_street.json: writes public/data/fronts.json for the buildings system
and takes the shops of those buildings out of uses.json (the table replaces them) and closed ones out of places.json. A second run changes nothing.
  python3 pipeline/green_street.py [--check]     run after changes_2025.py and use_owners.py (docs/DATA.md). --check: every unit on its side, in order, on a wall; exit 1 if not.
Buildings are found by a point in the outline, never by number, so a rebuild with new numbers gives the same fronts."""
import gzip, json, math, os, struct, sys
D = 'public/data'; T = 256; HERE = os.path.dirname(os.path.abspath(__file__)); J = json.load(open(f'{HERE}/green_street.json'))
KIND = dict(retail=1, restaurant=2, office=3, bank=3, clinic=3, bar=4, salon=5, cafe=6, convenience=7, clothing=8, empty=9)
AX = [(-1000, -39.5), (-878, -40.9), (-807, -41.6), (-697, -42.8), (-587, -44), (-439, -45.7), (-347, -47), (-303, -48.2), (-170, -48.5), (-76, -50.1), (0, -51)]
def axis(x):
    for (a, p), (b, q) in zip(AX, AX[1:]):
        if a <= x <= b: return p + (q - p) * (x - a) / (b - a)
    return -51
def tiles():
    for f in sorted(os.listdir(f'{D}/t')):
        tx, tz = map(int, f[:-4].split('_'))
        if -5 <= tx <= 0 and -2 <= tz <= 1:
            raw = gzip.decompress(open(f'{D}/t/{f}', 'rb').read()); n = struct.unpack('<I', raw[:4])[0]
            for b in json.loads(raw[4:4 + n])['m']['b']:
                if b['c'] in ('roof', 'carport') or b['h'] < 2.5: continue
                p = [(tx * T + b['p'][k] / 100, tz * T + b['p'][k + 1] / 100) for k in range(0, len(b['p']) - 1, 2)]
                a = sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))); yield b, (p if a > 0 else p[::-1])
BL = list(tiles())
def inside(x, z, p):
    c = False
    for i in range(len(p)):
        (a, b), (d, e) = p[i], p[i - 1]
        if (b > z) != (e > z) and x < (d - a) * (z - b) / (e - b) + a: c = not c
    return c
def walls(face):
    """outer wall pieces that look to `face` (a unit vector): building, left end, right end as seen from the street"""
    for b, p in BL:
        for i in range(len(p)):
            (ax, az), (bx, bz) = p[i], p[(i + 1) % len(p)]; l = math.hypot(bx - ax, bz - az)
            if l < 1: continue
            nx, nz = (bz - az) / l, -(bx - ax) / l
            if nx * face[0] + nz * face[1] > .93: yield b, (bx, bz), (ax, az), l
FACE = dict(N=(0, 1), S=(0, -1), E=(-1, 0), W=(1, 0), NW=(-.7071, -.7071)); err = []; units = []
for u in J['units']:
    f = FACE[u['side']]; al = 1 if f[1] == 0 else 0; a0, a1 = u['x0'], u['x1']; best = None   # al: axis along the street
    for b, L, R, l in walls(f):
        lo, hi = sorted((L[al], R[al])); ov = min(hi, a1) - max(lo, a0)
        depth = (L[1 - al] + R[1 - al]) / 2; near = u.get('z', axis((a0 + a1) / 2)) if al == 0 else u['z']; d = abs(depth - near)
        if ov < 1 or d > (22 if 'z' not in u else 4): continue
        k = (-round(ov / (a1 - a0), 1), d, -b['h'])
        if best is None or k < best[0]: best = (k, b, L, R, ov)
    if not best: err.append(f"no wall for {u['address']} {u['name']}"); continue
    _, b, L, R, ov = best
    if ov < .8 * (a1 - a0): err.append(f"only {ov:.1f} of {a1 - a0:.1f} m on the wall: {u['address']} {u['name']}")
    at = lambda v: [round(L[k] + (R[k] - L[k]) * (v - L[al]) / (R[al] - L[al]), 2) for k in (0, 1)]
    l, r = sorted((a0, a1), key=lambda v: abs(v - L[al])); q = dict(b=b['i'], r=at(l) + at(r), k=KIND[u['kind']])
    if u['name']: q['n'] = u.get('sign', u['name'])
    if 'T' in u: q['T'] = u['T']
    if 'front' in u: q['f'] = u['front']
    units.append(q); u['_b'] = b['i']
blds = {}
for g in J['buildings']:
    hit = [b for b, p in BL if inside(*g['at'], p)] or None
    if not hit: err.append('no building at %s %s' % (g['at'], g['name'])); continue
    sid = {b.get('sid') for b in hit} - {None}; ids = [b for b, _ in BL if b in hit or b.get('sid') in sid]
    for b in ids:
        q = dict(b=b['i'], gf=g['ground_floor'], up=g['bands'])
        if 'ground' in g: q['g'] = g['ground']
        import facts_rules; facts_rules.frontage(q, b)
        blds[b['i']] = q
for q in units:
    if q['b'] not in blds: err.append(f"unit on building {q['b']} {q.get('n')} that has no storeys in the table")
# house numbers: odd south, even north; order along the street follows the numbers
for s in 'NS':
    num = [(u['x0'], int(''.join(c for c in u['address'].split()[0] if c.isdigit())), u) for u in J['units'] if u['side'] == s and 'Green' in u['address']]; num.sort(key=lambda t: t[0])
    for (x, a, u), (y, b, v) in zip(num, num[1:]):
        if b < a: err.append(f"order: {u['address']} at {x} before {v['address']} at {y}")
        if u['x1'] > v['x0'] + .05: err.append(f"overlap: {u['address']} {u['name']} and {v['address']} {v['name']}")
    for x, a, u in num:
        if a % 2 != (s == 'S'): err.append('wrong side ' + u['address'])
for u in J['units']:
    if u['name'] and not (u.get('source') and u.get('date') and u.get('confidence')): err.append('no source: ' + u['name'])
print('units', len(units), 'named', sum('n' in q for q in units), 'buildings', len(blds)); print('\n'.join(err) or 'table ok')
if '--check' in sys.argv: sys.exit(bool(err))
f = f'{D}/fronts.json'; F = json.load(open(f)) if os.path.exists(f) else {}; tail = F.get('dt')   # the part of downtown_fronts.py stands at the end and stays as it is
F = dict(units=units, buildings=list(blds.values())) if not tail else dict(units=units + F['units'][len(F['units']) - tail[0]:], buildings=list(blds.values()) + F['buildings'][len(F['buildings']) - tail[1]:], dt=tail)
out = json.dumps(F, separators=(',', ':'), ensure_ascii=False)
new = not os.path.exists(f) or open(f).read() != out
if new: open(f, 'w').write(out)
uses = json.load(open(f'{D}/uses.json')); own = set(blds); gone = {(r['name']) for r in J['removed']}
box = lambda x, z: -1000 < x < 20 and -120 < z < 25
keep = [v for v in uses if not (len(v) > 4 and v[4] in own) and not (v[0] in gone and box(v[2], v[3]))]
if len(keep) != len(uses): json.dump(keep, open(f'{D}/uses.json', 'w'), separators=(',', ':'), ensure_ascii=False)
pl = json.load(open(f'{D}/places.json')); kp = [p for p in pl if not (p[0] in gone and box(p[2], p[3]))]
if len(kp) != len(pl): json.dump(kp, open(f'{D}/places.json', 'w'), ensure_ascii=False)
print('changes', int(new) + len(uses) - len(keep) + len(pl) - len(kp), 'fronts.json', len(out), 'bytes'); sys.exit(bool(err))
