"""Shop fronts and storeys of downtown Champaign, downtown Urbana and the side streets of Campustown from the cited table pipeline/downtown_units.json.
Adds them to public/data/fronts.json behind the part of green_street.py ("dt":[units, buildings] counts them from the end), takes the shops of those buildings out of uses.json and closed names out of places.json.
  python3 pipeline/downtown_fronts.py [--check]     run after green_street.py (docs/DATA.md). A second run changes nothing. --check: walls, overlaps, sources, address side; writes nothing; exit 1 on a fault.
Buildings are found by a point in the outline, never by number."""
import gzip, json, math, os, struct, sys
D = 'public/data'; T = 256; HERE = os.path.dirname(os.path.abspath(__file__)); J = json.load(open(f'{HERE}/downtown_units.json'))
KIND = dict(retail=1, restaurant=2, office=3, bank=3, clinic=3, bar=4, salon=5, cafe=6, convenience=7, clothing=8, empty=9)
FACE = dict(N=(0, -1), S=(0, 1), E=(1, 0), W=(-1, 0)); AREAS = [(-1440, -1100, -980, -610), (1560, -500, 1880, -100), (-480, -190, -40, 260)]
def tiles():
    for f in sorted(os.listdir(f'{D}/t')):
        tx, tz = map(int, f[:-4].split('_')); a = (tx * T, tz * T, tx * T + T, tz * T + T)
        if not any(a[0] < q[2] and a[2] > q[0] and a[1] < q[3] and a[3] > q[1] for q in AREAS): continue
        raw = gzip.decompress(open(f'{D}/t/{f}', 'rb').read()); n = struct.unpack('<I', raw[:4])[0]
        for b in json.loads(raw[4:4 + n])['m']['b']:
            if b['c'] in ('roof', 'carport') or b['h'] < 2.5: continue
            p = [(tx * T + b['p'][k] / 100, tz * T + b['p'][k + 1] / 100) for k in range(0, len(b['p']) - 1, 2)]
            s = sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))); yield b, (p if s > 0 else p[::-1])
def inside(x, z, p):
    c = False
    for i in range(len(p)):
        (a, b), (d, e) = p[i], p[i - 1]
        if (b > z) != (e > z) and x < (d - a) * (z - b) / (e - b) + a: c = not c
    return c
def run(p, side):
    """the longest straight stretch of outer wall that looks to `side`: left end, unit vector to the right (seen from the street), length, share of the length that is wall"""
    f = FACE[side]; c = []; best = None
    for i in range(len(p)):
        (ax, az), (bx, bz) = p[i], p[(i + 1) % len(p)]; l = math.hypot(bx - ax, bz - az)
        if l < .3: continue
        n = ((bz - az) / l, -(bx - ax) / l)
        if n[0] * f[0] + n[1] * f[1] > .7: c.append((n, (bx, bz), (ax, az)))
    for n, L, _ in c:
        r = (n[1], -n[0]); e = []
        for m, L2, R2 in c:
            if m[0] * n[0] + m[1] * n[1] > .97 and abs((L2[0] - L[0]) * n[0] + (L2[1] - L[1]) * n[1]) < 1.2: e.append(sorted((q[0] - L[0]) * r[0] + (q[1] - L[1]) * r[1] for q in (L2, R2)))
        tot = sum(b - a for a, b in e); a, b = min(q[0] for q in e), max(q[1] for q in e)
        if best is None or tot > best[0] + .01: best = (tot, (L[0] + r[0] * a, L[1] + r[1] * a), r, b - a)
    return best and (best[1], best[2], best[3], best[0] / best[3])
BL = list(tiles()); err = []; units = []; blds = {}
for g in J['buildings']:
    hit = [(b, p) for b, p in BL if inside(*g['at'], p)]
    if not hit: err.append(f"no building at {g['at']} {g['name']}"); continue
    b, p = max(hit, key=lambda q: q[0]['h'])
    if b['i'] in blds: err.append(f"two rows for building {b['i']}: {g['name']}"); continue
    q = dict(b=b['i'], gf=g['ground_floor'], up=g['bands'], fs=g['faces'])
    for k, v in dict(g='ground', sd='side_walls', cr='cornice', pd='gables', tx='lettering', bw='bay_windows').items():
        if v in g: q[k] = g[v]
    import facts_rules; facts_rules.frontage(q, b)   # corrected heights of low sections: no more storeys than fit
    blds[b['i']] = q; ends = {}
    if g['ground_floor'] > b['h'] - .25: err.append(f"ground floor {g['ground_floor']} m in a building of {b['h']} m: {g['name']}")
    for u in g['units']:
        w = run(p, u['side']); who = f"{u['address']} {u['name']}"
        if not w: err.append('no wall for ' + who); continue
        L, r, l, full = w; a, c = u['w'][0] * l, u['w'][1] * l; ends.setdefault(u['side'], []).append((a, c, who))
        if full < .8: err.append(f'wall to {u["side"]} has gaps ({full:.2f}): {who}')
        if c - a < 2.4: err.append(f'only {c - a:.1f} m wide: {who}')
        if u['side'] not in g['faces']: err.append('side is not a street face: ' + who)
        if u['name'] and not (u.get('source') and u.get('date') and u.get('confidence')): err.append('no source: ' + who)
        e = dict(b=b['i'], r=[round(L[0] + r[0] * a, 2), round(L[1] + r[1] * a, 2), round(L[0] + r[0] * c, 2), round(L[1] + r[1] * c, 2)], k=KIND[u['kind']])
        if u['name']: e['n'] = u['name']
        if 'T' in u: e['T'] = u['T']
        if u.get('front'): e['f'] = u['front']
        units.append(e)
    for s in ends.values():
        s.sort()
        for x, y in zip(s, s[1:]):
            if x[1] > y[0] + .05: err.append(f'overlap: {x[2]} and {y[2]}')
gone = {r['name']: r.get('near') for r in J['removed']}   # near: only the record within 60 m of this point
for u in units:
    if gone.get(u.get('n'), 1) is None: err.append('closed and open at once: ' + u['n'])
print('units', len(units), 'named', sum('n' in q for q in units), 'buildings', len(blds)); print('\n'.join(err) or 'table ok')
if '--check' in sys.argv: sys.exit(bool(err))
f = f'{D}/fronts.json'; old = open(f).read(); F = json.loads(old); n = F.pop('dt', [0, 0])
if n[0]: F['units'] = F['units'][:-n[0]]
if n[1]: F['buildings'] = F['buildings'][:-n[1]]
both = {b['b'] for b in F['buildings']} & set(blds)
if both: sys.exit(f'buildings in both tables: {both}')
out = json.dumps(dict(units=F['units'] + units, buildings=F['buildings'] + list(blds.values()), dt=[len(units), len(blds)]), separators=(',', ':'), ensure_ascii=False)
def write(path, text): open(path + '.tmp', 'w').write(text); os.replace(path + '.tmp', path)
if out != old: write(f, out)
out_ = lambda n, x, z: n in gone and (math.hypot(x - gone[n][0], z - gone[n][1]) < 60 if gone[n] else any(a < x < c and b < z < d for a, b, c, d in AREAS)); own = set(blds)
uses = json.load(open(f'{D}/uses.json')); keep = [v for v in uses if not (len(v) > 4 and v[4] in own) and not out_(v[0], v[2], v[3])]
if len(keep) != len(uses): write(f'{D}/uses.json', json.dumps(keep, separators=(',', ':'), ensure_ascii=False))
pl = json.load(open(f'{D}/places.json')); kp = [q for q in pl if not out_(q[0], q[2], q[3])]
if len(kp) != len(pl): write(f'{D}/places.json', json.dumps(kp, ensure_ascii=False, separators=(',', ':')))
print('changes', int(out != old), len(uses) - len(keep), len(pl) - len(kp), '· fronts.json', len(old.encode()), '->', len(out.encode()), 'bytes'); sys.exit(bool(err))
