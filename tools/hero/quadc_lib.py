"""Shared parts of the quadC landmarks (smith, languages, chemannex, bif, siebel): flat faces with cheap windows, curtain walls, sloped slabs, three hand-built levels, staged export.

Local axes: u = x, v = z (south) after turning the building by its yaw, y up, metres; origin = the outline anchor, y = 0 is the ground at the walls (JSON "y").
m.lod: 0 near, 1 middle, 2 far, 3 shadow proxy (as far, without panes and trim). Every level is built by the same code, nothing is decimated.
Export goes to raw/quadc_stage (never straight into public/), quadc_install.py copies it from there."""
import sys, os, json, math, gzip, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import *
kit.HERE = '/nonexistent'          # export() must not rebuild the shared index.json from here
STAGE = os.path.join(ROOT, 'raw', 'quadc_stage')
# slots these five need and slots.json did not have (flat colours, no new textures except a retint of the brick already loaded)
NEW_SLOTS = {
    'stone_tan': {'tex': 'limestone', 'tile': 3.0, 'tint': [1.66, 1.4, 1.42], 'rgb': '#b19c84', 'rough': [1, 0.0], 'metal': 0, 'ns': 0.8},
    'copper_sheet': {'tex': None, 'tile': 1, 'tint': [1, 1, 1], 'rgb': '#a3b8ac', 'rough': [0, 0.7], 'metal': 0, 'ns': 0},
    'zinc': {'tex': None, 'tile': 1, 'tint': [1, 1, 1], 'rgb': '#74736e', 'rough': [0, 0.58], 'metal': 0.12, 'ns': 0},
    'alu_panel': {'tex': None, 'tile': 1, 'tint': [1, 1, 1], 'rgb': '#b4b9b9', 'rough': [0, 0.45], 'metal': 0.25, 'ns': 0},
    'brick_orange': {'tex': 'brick', 'tile': 2.0, 'tint': [0.74, 0.56, 0.62], 'rgb': '#97604b', 'rough': [1, 0.0], 'metal': 0, 'ns': 1.0},
    'limestone_buff': {'tex': 'limestone', 'tile': 3.0, 'tint': [2.25, 2.16, 2.4], 'rgb': '#cbbfa8', 'rough': [1, 0.0], 'metal': 0, 'ns': 0.8},
    'roof_white': {'tex': None, 'tile': 1, 'tint': [1, 1, 1], 'rgb': '#d3d6d6', 'rough': [0, 0.7], 'metal': 0, 'ns': 0},
    'timber_dark': {'tex': None, 'tile': 1, 'tint': [1, 1, 1], 'rgb': '#5b4030', 'rough': [0, 0.6], 'metal': 0, 'ns': 0},
    'wood_soffit': {'tex': None, 'tile': 1, 'tint': [1, 1, 1], 'rgb': '#a87848', 'rough': [0, 0.6], 'metal': 0, 'ns': 0},
}
kit.SLOTS.update(NEW_SLOTS)

# ---------------------------------------------------------------- pane values: the shader lights a pane when value <= .34 and takes brightness and blinds from the same number
def _fr(x): return x - math.floor(x)
_K = [k for k in range(2, 86) if _fr(k * .754877 + .41) > .46 and .55 < _fr(k * .438579 + .29) < .97]
def pane(m, p=.33):
    """Random pane value: lit with probability p (a warm room, no blinds), else dark."""
    return float(_K[int(m.rng.integers(len(_K)))]) / 255 if m.rng.random() < p else float(.38 + .6 * m.rng.random())

class W:
    """Opening: u centre, v bottom (absolute height), w x h. cols/rows = panes; vb/hb = explicit bar places (0..1). kind: win | door | void | blank."""
    def __init__(s, u, v, w, h, kind='win', depth=.18, cols=1, rows=1, frame='wood_white', fw=.07, bar=.045, sill=None, sill_h=.12, sill_out=.1, head=None, head_h=.2, lit=.33, vb=None, hb=None, slot='glass', reveal=None, kick=0, sun=0):
        s.__dict__.update(locals()); del s.__dict__['s']
        s.vb = vb if vb is not None else [i / cols for i in range(1, cols)]; s.hb = hb if hb is not None else [i / rows for i in range(1, rows)]

def bx(m, slot, F, u0, u1, v0, v1, d, proud, faces='FTBLR'):
    """Box on a wall: back at depth d, standing out by `proud`; the back is left open (it rests on the surface behind)."""
    a, b = d, d - proud; P = F.P
    if 'F' in faces: m.poly(slot, [P(u0, v0, b), P(u1, v0, b), P(u1, v1, b), P(u0, v1, b)], normal=F.n)
    if 'T' in faces: m.poly(slot, [P(u0, v1, b), P(u1, v1, b), P(u1, v1, a), P(u0, v1, a)], normal=(0, 1, 0))
    if 'B' in faces: m.poly(slot, [P(u0, v0, b), P(u1, v0, b), P(u1, v0, a), P(u0, v0, a)], normal=(0, -1, 0))
    if 'L' in faces: m.poly(slot, [P(u0, v0, a), P(u0, v0, b), P(u0, v1, b), P(u0, v1, a)], normal=-F.t)
    if 'R' in faces: m.poly(slot, [P(u1, v0, a), P(u1, v0, b), P(u1, v1, b), P(u1, v1, a)], normal=F.t)

def face(m, slot, p0, p1, y0, y1, wins=(), top=None):
    """A wall seen from outside (outside = right of p0 -> p1) with rectangular openings. top = optional [(u, y), ...] upper edge from right to left instead of y1."""
    F = WallFrame(p0, p1, 0.0); L = F.L; P = F.P; far = m.lod >= 2
    out = [(0, y0), (L, y0)] + ([(L, y1), (0, y1)] if top is None else list(top)); O = np.array(out, float)
    R = lambda w: np.array([(w.u - w.w / 2, w.v), (w.u + w.w / 2, w.v), (w.u + w.w / 2, w.v + w.h), (w.u - w.w / 2, w.v + w.h)], float)
    if far:
        m.poly(slot, P(O[:, 0], O[:, 1]), normal=F.n)
        if m.lod == 2:
            for w in wins:
                if w.kind == 'blank': continue
                r = R(w); m.poly('interior' if w.kind == 'void' else w.slot, P(r[:, 0], r[:, 1], -.06), normal=F.n)
        return F
    # openings that start at the wall's foot are notched a millimetre above it (keeps the outline simple)
    for w in wins:
        if w.v < y0 + .001: w.h -= y0 + .001 - w.v; w.v = y0 + .001
    m.poly(slot, P(O[:, 0], O[:, 1]), holes=[P(R(w)[:, 0], R(w)[:, 1]) for w in wins], normal=F.n)
    for w in wins: opening(m, F, w, slot)
    return F

def opening(m, F, w, wall_slot):
    P = F.P; u0, u1, v0, v1 = w.u - w.w / 2, w.u + w.w / 2, w.v, w.v + w.h; d = w.depth; near = m.lod == 0; rs = w.reveal or wall_slot
    for a, b, n in (((u0, v0), (u0, v1), F.t), ((u1, v0), (u1, v1), -F.t), ((u0, v1), (u1, v1), V3(0, -1, 0)), ((u0, v0), (u1, v0), V3(0, 1, 0))):
        m.poly(rs, [P(*a, 0), P(*b, 0), P(*b, d), P(*a, d)], normal=n)
    q = [P(u0, v0, d), P(u1, v0, d), P(u1, v1, d), P(u0, v1, d)]
    if w.kind == 'blank': m.poly(w.slot, q, normal=F.n)
    elif w.kind == 'void': m.poly('interior', q, normal=F.n)
    else:
        m.poly(w.slot, q, normal=F.n, lit=pane(m, w.lit))
        f = w.fw; pr = min(.07, d * .6) if near else .03; fc = 'FTBLR' if near else 'F'
        bx(m, w.frame, F, u0, u0 + f, v0, v1, d, pr, 'FR' if near else 'F'); bx(m, w.frame, F, u1 - f, u1, v0, v1, d, pr, 'FL' if near else 'F')
        bx(m, w.frame, F, u0 + f, u1 - f, v1 - f, v1, d, pr, 'FB' if near else 'F'); bx(m, w.frame, F, u0 + f, u1 - f, v0, v0 + f + w.kick, d, pr, 'FT' if near else 'F')
        b = w.bar / 2; hb = w.hb if near else w.hb[:3]; vb = w.vb if near else (w.vb if len(w.vb) < 3 else w.vb[len(w.vb) // 2:len(w.vb) // 2 + 1])
        for t in vb: c = u0 + w.w * t; bx(m, w.frame, F, c - b, c + b, v0 + f + w.kick, v1 - f, d, pr * .8, 'FLR' if near else 'F')
        for t in hb: c = v0 + w.h * t; bx(m, w.frame, F, u0 + f, u1 - f, c - b, c + b, d, pr * .7, 'FTB' if near else 'F')
    if w.sill: bx(m, w.sill, F, u0 - .1, u1 + .1, v0 - w.sill_h, v0, .0, w.sill_out, 'FTBLR' if near else 'FT')
    if w.head: bx(m, w.head, F, u0 - .1, u1 + .1, v1, v1 + w.head_h, .0, .06, 'FTBLR' if near else 'F')

def curtain(m, p0, p1, us, vs, slot='alu_panel', glass='glass', mw=.07, md=.14, lit=.4, sun=0, sun_v=None, back=True, hs=None):
    """Glazed curtain wall: panes between the u lines and v lines (absolute heights), mullions standing out by md; sun = depth of horizontal sun shades at sun_v."""
    F = WallFrame(p0, p1, 0.0); P = F.P; us = sorted(us); vs = sorted(vs)
    if m.lod == 3: m.poly(glass, [P(us[0], vs[0]), P(us[-1], vs[0]), P(us[-1], vs[-1]), P(us[0], vs[-1])], normal=F.n); return F
    U, Vv = (us, vs) if m.lod == 0 else (thin(us, 2 if m.lod == 1 else 5), thin(vs, 2 if m.lod == 1 else 3))
    rooms = {}                    # lights go on by room (about 5 m wide, one storey high), not pane by pane
    for a, b in zip(U[:-1], U[1:]):
        for c, d in zip(Vv[:-1], Vv[1:]): 
            r = rooms.setdefault(0 if lit >= 1 else (int((a + b) / 10), int(((c + d) / 2 - vs[0]) / 4.3)), pane(m, lit)); m.poly(glass, [P(a, c), P(b, c), P(b, d), P(a, d)], normal=F.n, lit=r if r <= .34 else pane(m, 0))
    if m.lod < 2:
        fv = 'FLR' if m.lod == 0 else 'F'; fh = 'FTB' if m.lod == 0 else 'F'
        for u in U: bx(m, slot, F, max(us[0], u - mw / 2), min(us[-1], u + mw / 2), vs[0], vs[-1], 0, md, fv)
        for v in (hs or vs): bx(m, slot, F, us[0], us[-1], max(vs[0], v - mw / 2), min(vs[-1], v + mw / 2), 0, md * .7, fh)
    if sun and m.lod < 2:
        for v in sun_v: bx(m, slot, F, us[0], us[-1], v - .03, v + .03, 0, sun, 'FTB')
    return F
def thin(a, k): return a if k <= 1 or len(a) < 3 else sorted(set(a[::k]) | {a[-1]})
def grid(a, b, step): n = max(1, int(round((b - a) / step))); return [a + (b - a) * i / n for i in range(n + 1)]
def bays(L, n, margin=0.0): s = (L - 2 * margin) / n; return [margin + s * (i + .5) for i in range(n)]

def slab(m, top, edge, soffit, ring, yf, t=.3, bottom=True):
    """Flat or sloped roof slab over a ring of (x, z): yf(x, z) = top height (a plane), t = thickness."""
    r = ccw(ring); T = [(p[0], yf(*p), p[1]) for p in r]; B = [(p[0], yf(*p) - t, p[1]) for p in r]; n = len(r)
    m.poly(top, T, normal=(0, 1, 0))
    if bottom: m.poly(soffit, B, normal=(0, -1, 0))
    for i in range(n):
        j = (i + 1) % n; e = unit(r[j] - r[i]); o = right_of(e); m.poly(edge, [B[i], B[j], T[j], T[i]], normal=(o[0], 0, o[1]))
def rect(x0, z0, x1, z1): return [(x0, z0), (x0, z1), (x1, z1), (x1, z0)]     # counter-clockwise on the map
def edges(ring): r = ccw(ring); return [(r[i], r[(i + 1) % len(r)]) for i in range(len(r))]
def block(m, slot, ring, y0, y1, cap=None, bottom=False, bevel=None):
    """Plain vertical mass."""
    for a, b in edges(ring): face(m, slot, a, b, y0, y1)
    r = ccw(ring)
    if cap: m.poly(cap, [(p[0], y1, p[1]) for p in r], normal=(0, 1, 0))
    if bottom: m.poly(slot, [(p[0], y0, p[1]) for p in r], normal=(0, -1, 0))
def parapet(m, slot, ring, y0, y1, roof_y, roof='roof_flat', t=.35, cope=None):
    """Inner side and top of a parapet plus the roof deck (outer faces come from the walls)."""
    r = ccw(ring); q = offset_ring(r, -t)
    if m.lod < 2:
        for i in range(len(r)):
            j = (i + 1) % len(r); m.poly(cope or slot, [(r[i][0], y1, r[i][1]), (r[j][0], y1, r[j][1]), (q[j][0], y1, q[j][1]), (q[i][0], y1, q[i][1])], normal=(0, 1, 0))
            a, b = q[j], q[i]; o = right_of(unit(b - a)); m.poly(slot, [(a[0], roof_y, a[1]), (b[0], roof_y, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], normal=(o[0], 0, o[1]))
        m.poly(roof, [(p[0], roof_y, p[1]) for p in q], normal=(0, 1, 0))
    else: m.poly(roof, [(p[0], y1, p[1]) for p in r], normal=(0, 1, 0))
def moulding(m, slot, sec, path, y, closed=True, side=1):
    """Cornice or belt: the full section near, a plain band in the middle distance, nothing far away unless it is deep."""
    s = np.array(sec, float); d = s[:, 0].max(); lo, hi = s[:, 1].min(), s[:, 1].max()
    if m.lod == 3: return
    if m.lod == 2:
        if d < .3: return
        sec = [(0, lo), (d, hi - (hi - lo) * .35), (d, hi), (0, hi)]
    elif m.lod == 1: sec = [(0, lo), (d * .45, lo), (d, hi - (hi - lo) * .3), (d, hi), (0, hi)] if d > .25 else rect_section(0, d, lo, hi)
    m.sweep(slot, sec, path, closed=closed, y=y, side=side, crease=18)

def disc(m, slot, F, u, v, r, proud=.08, ring=.28, segs=16):
    """Carved wreath: a round ring standing out of the wall."""
    if m.lod > 1: return
    n = segs if m.lod == 0 else 8; t = np.linspace(0, 2 * math.pi, n, endpoint=False); o = np.stack([u + r * np.cos(t), v + r * np.sin(t)], 1); i = np.stack([u + r * (1 - ring) * np.cos(t), v + r * (1 - ring) * np.sin(t)], 1)
    m.relief(slot, F, o, proud, holes=[i[::-1]])
def flight(m, slot, x0, x1, z0, y_top, n, rise, tread, axis='z', sgn=1):
    """Steps going down away from the wall: across x0..x1, starting at z0, outward = sgn along the axis."""
    if m.lod >= 2: n, rise, tread = max(1, n // 3), rise * 3, tread * 3
    for i in range(n):
        yt = y_top - i * rise; a, b = z0 + sgn * i * tread, z0 + sgn * (i + 1) * tread; yb = y_top - n * rise - .5
        q = (lambda u, y, w: (u, y, w)) if axis == 'z' else (lambda u, y, w: (w, y, u)); nrm = (0, 0, sgn) if axis == 'z' else (sgn, 0, 0)
        m.poly(slot, [q(x0, yt, a), q(x1, yt, a), q(x1, yt, b), q(x0, yt, b)], normal=(0, 1, 0)); m.poly(slot, [q(x0, yt - rise if i < n - 1 else yb, b), q(x1, yt - rise if i < n - 1 else yb, b), q(x1, yt, b), q(x0, yt, b)], normal=nrm)
        for x, k in ((x0, -1), (x1, 1)): m.poly(slot, [q(x, yb, a), q(x, yb, b), q(x, yt, b), q(x, yt, a)], normal=(k, 0, 0) if axis == 'z' else (0, 0, k))
def rail(m, slot, a, b, h=.95, posts=2, t=.045):
    """Handrail from a to b (x, y, z), y = the floor."""
    if m.lod > 0: return
    a, b = V3(a), V3(b); up = V3(0, h, 0); m.beam(slot, a + up, b + up, t); m.beam(slot, a + up * .55, b + up * .55, t * .7)
    for i in range(posts): p = a + (b - a) * (i / max(1, posts - 1)); m.beam(slot, p, p + up, t, up=(1, 0, 0))
def lamp_post(m, x, z, y0, h=2.4, slot='paint_black'):
    n = 10 if m.lod == 0 else 5
    if m.lod > 1: return
    m.box(slot, x - .28, y0, z - .28, x + .28, y0 + .7, z + .28); m.lathe(slot, [(.1, y0 + .7), (.06, y0 + 1.1), (.05, y0 + h)], centre=(x, 0, z), segs=n)
    m.lathe('lamp', [(.08, y0 + h), (.24, y0 + h + .18), (.22, y0 + h + .42), (.05, y0 + h + .68), (0, y0 + h + .8)], centre=(x, 0, z), segs=n)

def dentils(m, slot, F, u0, u1, y, h=.2, w=.2, gap=.2, proud=.18):
    if m.lod: return
    n = max(1, int((u1 - u0) / (w + gap)));  s = (u1 - u0) / n
    for i in range(n): bx(m, slot, F, u0 + s * i + (s - w) / 2, u0 + s * i + (s + w) / 2, y, y + h, 0, proud, 'FBLR')
def shaft(m, slot, x, z, y0, h, r, face_yaw=0.0, flutes=20):
    """Fluted Ionic column: near with flutes and volutes, middle distance a plain round one, far away an eight sided post."""
    if m.lod == 0:
        m.column(slot, x, z, y0, h, r, order='ionic', flutes=flutes, yaw=face_yaw); a = math.radians(face_yaw); n = np.array([math.sin(a), math.cos(a)]); t = np.array([n[1], -n[0]]); rt = r * .84
        for s in (1, -1):         # the volutes, on both faces of the cushion
            c = np.array([x, z]) + n * s * rt * 1.22; F = WallFrame(tuple(c - t * s * 2), tuple(c + t * s * 2), 0.0); v = y0 + h - 1.24 * rt * .56
            for k in (-1, 1): disc(m, slot, F, 2 + k * rt * 1.42, v, rt * .62, .13, .3, 14); disc(m, slot, F, 2 + k * rt * 1.42, v, rt * .24, .16, .95, 8)
    else:
        n = 10 if m.lod == 1 else 6; m.lathe(slot, [(r * 1.2, y0), (r * 1.2, y0 + .3), (r, y0 + .5), (r * .86, y0 + h - .6), (r * .86, y0 + h)], centre=(x, 0, z), segs=n)
        m.box(slot, x - r * 1.2, y0 + h - .6, z - r * 1.2, x + r * 1.2, y0 + h, z + r * 1.2)

# ---------------------------------------------------------------- data and output
_GR = {}
def live_ground(x, z):
    """Ground height of the running app (public/data/heights.cut, read at build time)."""
    if not _GR:
        b = gzip.open(os.path.join(ROOT, 'public', 'data', 'heights.cut')).read(); n = struct.unpack('<I', b[:4])[0]; d = json.loads(b[4:4 + n]); m = d['m']
        cnt = m['w'] * m['h']; _GR.update(m, h=np.frombuffer(b[len(b) - cnt * 2:], '<u2').reshape(m['h'], m['w']) / 100 + m['base'])
    g = _GR; u, v = (x - g['x0']) / g['step'], (z - g['z0']) / g['step']; i, j = int(u), int(v); f, k = u - i, v - j; h = g['h']
    return float((h[j, i] * (1 - f) + h[j, i + 1] * f) * (1 - k) + (h[j + 1, i] * (1 - f) + h[j + 1, i + 1] * f) * k)
class Place:
    """Outline and lidar crop made by quadc_dump.py from Site (kit.py). Zero of the model = the live ground at ref (a point in building axes, normally the foot of the main entrance) + off."""
    def __init__(s, slug, name, yaw, ref, off=0.0):
        z = np.load(os.path.join(ROOT, 'raw', f'quadc_{slug}.npz')); s.slug, s.name, s.yaw = slug, name, yaw; s.anchor = tuple(float(v) for v in z['anchor']); s.ring = z['ring']; q = offset_ring(ccw(s.ring), 3.0); P = [a + (b - a) * t for a, b in zip(q, np.roll(q, -1, 0)) for t in np.linspace(0, 1, max(2, int(np.hypot(*(b - a)) / 3)), endpoint=False)]
        g = [live_ground(*p) for p in P]; s.y = round(live_ground(*s.world([ref])[0]) + off, 2); print(f'{slug}: live ground outside {min(g):.2f} .. {np.median(g):.2f} .. {max(g):.2f}, model zero {s.y}')
    def g(s, x, z):
        """Live ground at a point in building axes, relative to the model's zero."""
        return live_ground(*s.world([(x, z)])[0]) - s.y
    def world(s, pts):
        a = math.radians(s.yaw); c, k = math.cos(a), math.sin(a); p = np.asarray(pts, float).reshape(-1, 2); return np.stack([c * p[:, 0] + k * p[:, 1] + s.anchor[0], -k * p[:, 0] + c * p[:, 1] + s.anchor[1]], 1)

def finish(pl, build, names, skip, collide, lines=(), circles=(), flood=(), lod=(110, 360, 3500), hide=None, seeds=7):
    os.makedirs(STAGE, exist_ok=True); lv = {}
    for k, kind in enumerate(('near', 'mid', 'far', 'shadow')):
        m = Model(f'{pl.slug}' + ('' if not k else '-' + kind), lod=k, seed=seeds)
        with m.at((0, 0, 0), yaw=pl.yaw): build(m)
        if k == 0: check(m)
        t0 = m.tris()
        if k < 3 and '--fast' not in sys.argv: bake_ao(m, max_edge=(7.5, 26, 0)[k], dist=6, strength=.7)
        lv[kind] = m; print(kind, t0, '->', m.tris(), 'slots', len(m.slots_used()))
    size = export(pl.slug, lv, outdir=STAGE, write_json=False)
    f = lambda q: [[round(float(v), 2) for v in pl.world(r).reshape(-1)] for r in q]
    hr = hide if hide is not None else [round(float(v), 2) for v in pl.ring.reshape(-1)]; P = np.vstack([c.P for c in lv['near'].chunks])
    d = dict(name=pl.name, model=pl.slug + '.bin', x=pl.anchor[0], z=pl.anchor[1], y=round(pl.y, 2), yaw=0, radius=round(float(np.linalg.norm(P[:, [0, 2]], axis=1).max()) + 2, 1), lod=list(lod),
             hide=dict(names=names, ring=hr, pad=1.5), skip=names, collide=f(collide), source='map outline and lidar through Site; see tools/hero/' + pl.slug + '.md')
    if lines: d['collideLines'] = f(lines)
    if circles: d['circles'] = [[*[round(float(v), 2) for v in pl.world([c[:2]])[0]], c[2]] for c in circles]
    if flood:
        a = math.radians(pl.yaw); c, k = math.cos(a), math.sin(a); R = lambda p: [round(c * p[0] + k * p[2], 2), p[1], round(-k * p[0] + c * p[2], 2)]
        d['flood'] = [dict(pos=R(q['pos']), aim=R(q['aim']), power=q.get('power', 1), cone=q.get('cone', 40)) for q in flood]
    json.dump(d, open(os.path.join(STAGE, pl.slug + '.json'), 'w'), indent=1); json.dump(NEW_SLOTS, open(os.path.join(STAGE, 'slots_new.json'), 'w'), indent=1)
    items = []
    for s in ('smith', 'languages', 'chemannex', 'bif', 'siebel'):
        p = os.path.join(STAGE, s + '.json')
        if os.path.exists(p): items.append({**json.load(open(p)), 'slug': s})
    json.dump(dict(v=1, landmarks=items), open(os.path.join(STAGE, 'index.json'), 'w')); return lv
