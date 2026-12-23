"""Helpers shared by the three civic landmarks (courthouse, citybldg, virginia): material aliases with their own texture scale, wall faces addressed by world
coordinates, arches, sash windows with blinds, clock dials, lamps, flagpoles, finials. Levels: lod 0 near, 1 middle, 2 far (flat panes, no recesses)."""
import sys, os, copy, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import kit
from courthouse_lib import wall_chunks, frame_box, edge_name, rect_ring

ALIAS = {}
if os.environ.get('CIVIC_SLOTS') == '1': SLOTS.update(json.load(open(os.path.join(HERE, 'civic_slots.json'))))      # proposed new slots, for a test build only
def alias(name, slot, k):
    """A second use of a slot with its texture enlarged 1/k times: brick courses become ashlar courses (k = .25), or a nearly plain dressed stone (k = .06)."""
    SLOTS[name] = SLOTS[slot]; ALIAS[name] = (slot, k); return name
#: a small even patch of each texture (share of the tile): k = 0 puts a whole surface on it, which gives plain dressed stone in the colour of the slot
SPOT = {'brick': (.6855, .6797), 'h_sandstone': (.2715, .0605), 'h_brickbuff': (.2109, .4766), 'limestone': (.9785, .2109), 'stucco': (.7695, .707)}
def resolve(m, subst=None):
    for c in m.chunks:
        if subst and c.slot in subst: c.slot = subst[c.slot]
        if c.slot in ALIAS: s, k = ALIAS[c.slot]; c.slot = s; c.UV = c.UV * k if k else np.tile(np.array(SPOT.get(SLOTS[s]['tex'], (.5, .5))) * SLOTS[s]['tile'], (len(c.P), 1))
    return m

_HG = {}
def live_ground(x, z):
    """Ground height (m above sea level) exactly as the app reads it (src/core/world.ts loadHeights): bilinear on public/data/heights.cut, read from disk at build time."""
    if not _HG:
        import gzip, struct
        b = gzip.decompress(open(os.path.join(ROOT, 'public', 'data', 'heights.cut'), 'rb').read()); n = struct.unpack('<I', b[:4])[0]; j = json.loads(b[4:4 + n]); d, o, c = j['a']['h']
        _HG.update(m=j['m'], h=np.frombuffer(b[4 + n:], '<' + d, c, o).astype(float))
    m, h = _HG['m'], _HG['h']; u = max(0, min(m['w'] - 1.001, (x - m['x0']) / m['step'])); v = max(0, min(m['h'] - 1.001, (z - m['z0']) / m['step'])); i, j = int(u), int(v); p, q = u - i, v - j; k = j * m['w'] + i; w = m['w']
    return m['base'] + ((h[k] * (1 - p) + h[k + 1] * p) * (1 - q) + (h[k + w] * (1 - p) + h[k + w + 1] * p) * q) / 100
def fit(site, x, z, above=.2):
    """Set the model's zero height so that the live ground at (x, z), the main door, is `above` metres up. Returns the depth the walls must reach (0.6 m under the lowest ground on the outline)."""
    site.y = round(live_ground(x, z) - above, 2); site.ground = lambda a, b: live_ground(a, b) - site.y; r = site.ring; g = [site.ground(*(r[i - 1] + (r[i] - r[i - 1]) * t)) for i in range(len(r)) for t in (0, .33, .67)]
    site.lo, site.hi = min(g), max(g); return round(min(-.9, site.lo - .6), 2)

class Face:
    """One wall. a -> b in local metres with the outside on the right. Collect openings with win()/op(), then build(). u(x, z) gives the distance along the wall of a point."""
    BLIND = 'wood_white'
    def __init__(s, m, a, b):
        s.m, s.a, s.b = m, np.asarray(a, float), np.asarray(b, float); s.F = WallFrame(s.a, s.b); s.L = s.F.L; s.ops = []; s.flat = []; s.after = []
    def u(s, x, z): return float((np.array([x, z]) - s.a) @ np.array([s.F.t[0], s.F.t[2]]))
    def P(s, u, v, out=0.0): return s.F.P(u, v, -out)
    def slab(s, slot, u0, u1, v0, v1, out, back=0.0, bevel=0.0):
        if s.m.lod:                                             # coarse levels: front, and top and bottom where it stands out enough to see
            s.pane(slot, u0, u1, v0, v1, out, lit=0)
            if out - back > .15:
                with s.m.open_ok():
                    for v, d in ((v1, 1), (v0, -1)): s.m.poly(slot, [s.P(u0, v, back), s.P(u1, v, back), s.P(u1, v, out), s.P(u0, v, out)], normal=(0, d, 0))
            return
        kit._slab(s.m, s.F, slot, u0, u1, v0, v1, -out, out - back, bevel)
    def pane(s, slot, u0, u1, v0, v1, out, lit=0.9): s.m.poly(slot, [s.P(u0, v0, out), s.P(u1, v0, out), s.P(u1, v1, out), s.P(u0, v1, out)], normal=s.F.n, lit=lit)
    def op(s, o): s.ops.append(o); return o
    def win(s, u, w, h, sill, head='rect', frame='wood_dark', blind=None, bar=None, reveal=0.3, sill_slot=None, grid=(1, 2), blind_slot=None, rise=None, fw=0.07):
        """Sash window. blind = share of the height covered from the top by a pale blind (None = by chance). bar = (height above the sill, slot): a stone cross-bar (transom)."""
        lod = s.m.lod
        if lod == 2:
            s.flat.append((u, w, h, sill)); return
        o = window(u, w, h, sill=sill, head=head, grid=grid if lod == 0 else (1, 1), frame=fw if lod == 0 else 0, frame_slot=frame, sash=0.05, reveal=reveal, sill_slot=sill_slot if lod == 0 else None, rise=rise)
        s.ops.append(o)
        if lod == 1: return
        if blind is None: r = float(s.m.rng.random()); blind = 0 if r < .3 else (.28 + .3 * float(s.m.rng.random()))
        spr = sill + h - (o.rise or 0)
        if blind and blind > 0.05:
            top = spr - 0.02 if head != 'rect' else sill + h - fw
            s.after.append(lambda: s.pane(blind_slot or s.BLIND, u - w / 2 + fw, u + w / 2 - fw, max(sill + fw, top - blind * h), top, -(reveal - 0.02)))
        if bar: s.after.append(lambda: s.slab(bar[1], u - w / 2, u + w / 2, sill + bar[0], sill + bar[0] + bar[2], -0.06, -reveal))
    def panel(s, u, w, h, sill, depth=0.07, head='rect'):
        """Shallow blind recess in the wall's own material."""
        if s.m.lod == 0: s.ops.append(Op(u, w, h, sill=sill, fill='blank', reveal=depth, head=head))
    def arch(s, slot, u, spring, r0, r1, proud, n=12, back=0.0, legs=0.0):
        """Half-round band around an arch head, optionally with straight legs."""
        if s.m.lod == 2: return
        n = n if s.m.lod == 0 else 5; t = np.linspace(0, math.pi, n + 1); m = s.m; pts = [(1.0, 0.0, -legs)] if legs else []
        A = [(math.cos(k), math.sin(k), 0.0) for k in t]; A = ([(1, 0, -legs)] if legs else []) + A + ([(-1, 0, -legs)] if legs else [])
        for (c0, s0, l0), (c1, s1, l1) in zip(A[:-1], A[1:]):
            q = lambda c, sn, l, r, d: s.P(u + r * c, spring + r * sn + l, d); mid = np.array([(c0 + c1) / 2, (s0 + s1) / 2]); nn = s.F.t * mid[0] + np.array([0, 1, 0]) * mid[1]
            m.poly(slot, [q(c0, s0, l0, r0, proud), q(c0, s0, l0, r1, proud), q(c1, s1, l1, r1, proud), q(c1, s1, l1, r0, proud)], normal=s.F.n)
            if m.lod: continue
            m.poly(slot, [q(c0, s0, l0, r1, back), q(c0, s0, l0, r1, proud), q(c1, s1, l1, r1, proud), q(c1, s1, l1, r1, back)], normal=nn)
            m.poly(slot, [q(c0, s0, l0, r0, back), q(c0, s0, l0, r0, proud), q(c1, s1, l1, r0, proud), q(c1, s1, l1, r0, back)], normal=-nn)
    def build(s, bands, thick=0.6, ends=True, maxw=7.5):
        """bands = [(slot, y0, y1), ...]: openings go to the band that holds their sill (they must not cross a band line)."""
        with s.m.open_ok():
            for slot, y0, y1 in bands:
                ops = [o for o in s.ops if y0 - 1e-6 <= o.sill < y1 - 1e-6 or (o.sill < y0 and slot is bands[0][0] and y0 == bands[0][1])]
                if s.m.lod == 2: s.m.poly(slot, [s.P(0, y0), s.P(s.L, y0), s.P(s.L, y1), s.P(0, y1)], normal=s.F.n)
                else: wall_chunks(s.m, slot, s.a, s.b, y0, y1, thick, ops, maxw=maxw, back_slot=slot, arc_n=11 if s.m.lod == 0 else 5, ends=ends)
            for (u, w, h, sill) in s.flat: s.pane('glass', u - w / 2, u + w / 2, sill, sill + h, 0.04, lit=float(s.m.rng.random()))
            for f in s.after: f()
        return s

def gable(m, slot, face, u0, u1, y0, yp, thick=0.4, ops=(), stop=None):
    """Triangular gable on a wall face between u0 and u1, from y0 to the peak yp, with holes for ops (rectangles as (u, w, sill, h)); recessed panes behind them."""
    uc = (u0 + u1) / 2; tri = [face.P(u0, y0), face.P(u1, y0), face.P(uc, yp)]; holes = []
    if m.lod < 2:
        for (u, w, sl, h) in ops: holes.append([face.P(u - w / 2, sl), face.P(u - w / 2, sl + h), face.P(u + w / 2, sl + h), face.P(u + w / 2, sl)])
    with m.open_ok():
        m.poly(slot, tri, holes=holes, normal=face.F.n)
        m.poly(slot, [face.P(u0, y0, -thick), face.P(u1, y0, -thick), face.P(uc, yp, -thick)], normal=-face.F.n)
        for (u, w, sl, h) in ops:
            d = 0.22 if m.lod < 2 else -0.03
            face.pane('glass', u - w / 2, u + w / 2, sl, sl + h, -d, lit=float(m.rng.random()))
            if m.lod < 2:
                for a, b, nn in (((u - w / 2, sl), (u - w / 2, sl + h), face.F.t), ((u + w / 2, sl), (u + w / 2, sl + h), -face.F.t), ((u - w / 2, sl), (u + w / 2, sl), np.array([0, 1, 0])), ((u - w / 2, sl + h), (u + w / 2, sl + h), np.array([0, -1, 0]))):
                    m.poly(slot, [face.P(*a), face.P(*b), face.P(*b, -d), face.P(*a, -d)], normal=nn)
                if m.lod == 0:
                    for uu in (u - w / 2, u + w / 2 - 0.07): face.slab('wood_dark', uu, uu + 0.07, sl, sl + h, -d + 0.08, -d)
                    for vv in (sl, sl + h / 2 - 0.03, sl + h - 0.07): face.slab('wood_dark', u - w / 2, u + w / 2, vv, vv + 0.07, -d + 0.08, -d)

def shaft(m, slot, x, z, r, y0, y1, bands=(), segs=14):
    pr = [(r, y0)]
    for yb, hb, pb in bands: pr += [(r, yb), (r + pb, yb + 0.03), (r + pb, yb + hb), (r, yb + hb + 0.03)]
    pr += [(r, y1)]
    with m.open_ok(): m.lathe(slot, pr if m.lod == 0 else [(r, y0), (r, y1)], centre=(x, 0, z), segs=(segs, 7, 4)[m.lod], crease=60)
def finial(m, slot, x, y, z, k=1.0):
    """Bulbous stone finial with four small leaves, on a ringed neck."""
    if m.lod == 2: m.lathe(slot, [(.18 * k, y), (0, y + 1.1 * k)], centre=(x, 0, z), segs=4); return
    pr = [(0, 0), (.24, 0), (.24, .1), (.13, .16), (.12, .42), (.2, .5), (.24, .66), (.17, .86), (.1, .98), (.13, 1.06), (.06, 1.2), (0, 1.26)]
    m.lathe(slot, [(a * k, y + b * k) for a, b in pr], centre=(x, 0, z), segs=8 if m.lod == 0 else 5)
    if m.lod == 0:
        for q in range(4): m.box(slot, *(x + (.2 * (q == 0) - .34 * (q == 1) - .07 * (q > 1)) * k, y + .55 * k, z + (.2 * (q == 2) - .34 * (q == 3) - .07 * (q < 2)) * k), *(x + (.34 * (q == 0) - .2 * (q == 1) + .07 * (q > 1)) * k, y + .74 * k, z + (.34 * (q == 2) - .2 * (q == 3) + .07 * (q < 2)) * k), bevel=.02)

def dial(m, x, y, z, yaw, r, face='wood_white', ring='paint_black', mark='wood_white', hands=(10, 9)):
    """Clock dial: pale centre, dark hour ring with twelve pale marks, fixed hands. The app covers it with a running dial (src/landmarks_hero/clock.ts) from the `clocks` entry of the JSON."""
    n = (40, 16, 8)[m.lod]
    with m.at((x, y, z), yaw), m.open_ok():
        c = lambda rr, d: [(rr * math.cos(t), rr * math.sin(t), d) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]
        m.poly(ring, c(r, 0.03), normal=(0, 0, 1)); m.poly(face, c(r * .6, 0.045), normal=(0, 0, 1))
        if m.lod == 0:
            for k in range(12):
                a = math.radians(90 - 30 * k); d = np.array([math.cos(a), math.sin(a), 0]); m.beam(mark, d * r * .66 + V3(0, 0, .04), d * r * .95 + V3(0, 0, .04), r * (.13 if k % 3 else .2), .02, up=(0, 0, 1))
        if m.lod < 2:
            hh, mm = hands
            for a, ln, w in ((90 - 30 * (hh + mm / 60), .52, .1), (90 - 6 * mm, .82, .07)):
                a = math.radians(a); d = np.array([math.cos(a), math.sin(a), 0]); m.beam(ring, -d * r * .12 + V3(0, 0, .07), d * r * ln + V3(0, 0, .07), r * w, .02, up=(0, 0, 1))

def acorn_lamp(m, x, y, z, h=3.9, post='steel'):
    """Black ornamental street lamp: fluted base, slim shaft, glazed lantern with a cap."""
    if m.lod == 2: return
    sg = 8 if m.lod == 0 else 4
    m.lathe(post, [(.24, y), (.24, y + .25), (.15, y + .4), (.12, y + .9), (.07, y + 1.05), (.055, y + h - .75), (.12, y + h - .68), (.12, y + h - .6), (0, y + h - .6)], centre=(x, 0, z), segs=sg)
    m.lathe('lamp', [(.1, y + h - .6), (.19, y + h - .2), (0, y + h - .2)], centre=(x, 0, z), segs=6)
    m.lathe(post, [(.25, y + h - .2), (.12, y + h - .04), (.05, y + h + .1), (0, y + h + .16)], centre=(x, 0, z), segs=sg)
def flagpole(m, x, y, z, h, flag=None, yaw=20, size=(1.5, .9), pole='steel'):
    if m.lod == 2: return
    m.lathe(pole, [(.07, y), (.05, y + h * .6), (.035, y + h), (.08, y + h + .02), (.08, y + h + .14), (0, y + h + .16)], centre=(x, 0, z), segs=6)
    if flag:
        w, hh = size
        with m.at((x, y + h - .15 - hh, z), yaw), m.open_ok(): m.surface(flag, lambda u, v: (.05 + w * u, hh * v - .22 * u * u * w, .13 * np.sin(u * 7) * u), 8 if m.lod == 0 else 3, 1, thick=.012)
def hedge(m, x0, z0, x1, z1, y, h=.7, slot='juniper'):
    if m.lod < 2: m.box(slot, x0, y, z0, x1, y + h, z1, bevel=.12)
def grass_bed(m, pts, y, slot, seed=3, n=9, h=.95):
    """Clumps of ornamental grass: fans of thin blades."""
    if m.lod: return
    rng = np.random.default_rng(seed)
    with m.open_ok():
        for (x, z) in pts:
            for k in range(n):
                a = rng.random() * 6.283; r = .25 + .3 * rng.random(); hh = h * (.7 + .5 * rng.random()); c, s_ = math.cos(a), math.sin(a); p0 = V3(x + .06 * c, y, z + .06 * s_); w = V3(-s_, 0, c) * .05; p1 = p0 + V3(c * r * .45, hh * .8, s_ * r * .45); p2 = p0 + V3(c * r, hh, s_ * r)
                for sg in (1, -1): m.poly(slot, [p0 - w, p0 + w, p1 + w, p1 - w], normal=(sg * c, .3 * sg, sg * s_)); m.poly(slot, [p1 - w, p1 + w, p2], normal=(sg * c, .3 * sg, sg * s_))

def finish(slug, build, patch, fast=False, edge0=2.4, subst=None):
    """Export near / middle / far / shadow from build(lod) and write the registry entry; then pack this one model (tools/hero/pack_one.mjs)."""
    import subprocess
    n, site = build(0); resolve(n, subst); print(slug, 'zero height', site.y, 'ground on the outline', round(site.lo, 2), '..', round(site.hi, 2), 'near', n.tris(), n.slots_used())
    if fast: lv = {k: n for k in ('near', 'mid', 'far', 'shadow')}
    else:
        check(n); bake_ao(n, max_edge=edge0)
        mid, _ = build(1); resolve(mid, subst); print('mid', mid.tris())
        if mid.tris() > LIMITS[1]: mid = simplify(mid, LIMITS[1] * .93, name=slug + '-mid')
        bake_ao(mid, max_edge=0)
        far, _ = build(2); resolve(far, subst); print('far', far.tris())
        if far.tris() > LIMITS[2]: far = simplify(far, LIMITS[2] * .93, lock_border=False, crease=60, name=slug + '-far')
        bake_ao(far, max_edge=0); sh = Model(slug + '-shadow', lod=2); sh.chunks = [c for c in far.chunks if c.slot not in ('glass', 'lamp')]
        if sh.tris() > LIMITS[3]: sh = simplify(sh, LIMITS[3] * .9, lock_border=False, crease=90, name=slug + '-shadow')
        lv = levels(n, mid=mid, far=far, shadow=sh, bake=False)
    run = subprocess.run; subprocess.run = lambda *a, **k: None      # kit.export() would rebuild the whole index.json: other landmarks belong to other people
    try: export(slug, lv, info=site.info())
    finally: subprocess.run = run
    jp = os.path.join(OUTDIR, slug + '.json'); d = json.load(open(jp)); d['y'] = site.y; patch(d, site); d['pack'] = slug + '.hp'; json.dump(d, open(jp, 'w'), indent=1)
    pack_one(slug); d['slug'] = slug; ip = os.path.join(OUTDIR, 'index.json'); idx = json.load(open(ip))
    idx['landmarks'] = sorted([e for e in idx['landmarks'] if e['slug'] != slug] + [d], key=lambda e: e['slug']); tmp = ip + '.civic2'
    json.dump(idx, open(tmp, 'w'), separators=(',', ':'), sort_keys=True); os.replace(tmp, ip)

def pack_one(slug):
    """The same file as tools/hero_pack.mjs makes, for this model only: header, chunk table, one gzip blob per level."""
    import gzip, struct
    b = open(os.path.join(OUTDIR, slug + '.bin'), 'rb').read(); n = struct.unpack('<I', b[8:12])[0]; h = json.loads(b[12:12 + n]); off = 8192; ch = []; blobs = []
    for l in h['levels']:
        ib = l['idx'][1] * (4 if l['idx32'] else 2); a, e = l['pos'][0], l['idx'][0] + ib + (4 - ib % 4) % 4; z = gzip.compress(b[a:e], 9, mtime=0); assert gzip.decompress(z) == b[a:e]
        ch.append([a, e, off, off + len(z)]); blobs.append(z); off += len(z)
    t = json.dumps(dict(hp=1, c=ch), separators=(',', ':')).encode(); assert len(t) < 4096
    open(os.path.join(OUTDIR, slug + '.hp'), 'wb').write(b[:4096] + t + b' ' * (4096 - len(t)) + b''.join(blobs)); print('packed', slug, off)
