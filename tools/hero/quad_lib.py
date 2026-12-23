"""Shared parts for the four Main Quad halls (lincoln, english, davenport, noyes): walls as a conforming grid of quads (no long thin triangles, no cracks), cheap sash windows,
stone boxes in wall coordinates, flat carved lettering and simple figure relief, and one export call for all levels.

Levels: 0 near (true openings, sashes, glazing bars), 1 middle (windows are quads in the wall plane: frame, glass), 2 far (glass quads only), 3 shadow proxy (bare walls and roofs).
Wall coordinates: u to the right seen from outside, v = height above the model's ground, d = metres out from the wall face (negative = into the wall)."""
import sys, os, json, math, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from kit import _FONT

class Q:
    """Collects flat quads per slot and emits them as one mesh piece."""
    def __init__(s, m, F): s.m, s.F, s.d = m, F, {}
    def raw(s, slot, pts, n, ao=1.0, lit=0.0):
        pts = np.asarray(pts, float); n = np.asarray(n, float)
        if np.dot(np.cross(pts[1] - pts[0], pts[2] - pts[0]), n) < 0: pts = pts[::-1]
        s.d.setdefault(slot, []).append((pts, unit(n), ao, lit))
    def rect(s, slot, u0, u1, v0, v1, d=0.0, ao=1.0, lit=0.0):
        s.raw(slot, s.F.P(np.array([u0, u1, u1, u0]), np.array([v0, v0, v1, v1]), -d), s.F.n, ao, lit)
    def box(s, slot, u0, u1, v0, v1, d1, d0=0.0, faces='flrtb', ao=1.0):
        """box standing on the wall from d0 to d1 outward; faces: f front, l r sides, t top, b underside, k back"""
        F = s.F; P = lambda u, v, d: F.P(u, v, -d); t = F.t; up = np.array([0, 1.0, 0])
        f = {'f': ([P(u0, v0, d1), P(u1, v0, d1), P(u1, v1, d1), P(u0, v1, d1)], F.n), 'k': ([P(u0, v0, d0), P(u1, v0, d0), P(u1, v1, d0), P(u0, v1, d0)], -F.n),
             'l': ([P(u0, v0, d0), P(u0, v0, d1), P(u0, v1, d1), P(u0, v1, d0)], -t), 'r': ([P(u1, v0, d0), P(u1, v0, d1), P(u1, v1, d1), P(u1, v1, d0)], t),
             't': ([P(u0, v1, d0), P(u1, v1, d0), P(u1, v1, d1), P(u0, v1, d1)], up), 'b': ([P(u0, v0, d0), P(u1, v0, d0), P(u1, v0, d1), P(u0, v0, d1)], -up)}
        for c in faces: s.raw(slot, *f[c], ao)
    def flush(s):
        for slot, L in s.d.items():
            P = np.concatenate([a[0] for a in L]); N = np.repeat(np.array([a[1] for a in L]), 4, 0); n = len(L); b = np.arange(n)[:, None] * 4
            T = np.concatenate([b + [0, 1, 2], b + [0, 2, 3]], 1).reshape(-1, 3); s.m._emit(slot, P, N, None, np.repeat([a[2] for a in L], 4), np.repeat([a[3] for a in L], 4), T)
        s.d = {}

class W:
    """A sash window or door in wall coordinates. head: rect | round | seg. grid = panes across, panes up. rail = meeting rail at mid height."""
    def __init__(s, u, w, v0, v1, head='rect', rise=None, grid=(1, 1), rail=True, fw=.075, frame='wood_white', rv=.2, sill='limestone', rvs=None, bar=.035, glass='glass', kind='window', lit=None, blind=.5, sillw=.1):
        s.u, s.w, s.v0, s.v1, s.head, s.grid, s.rail, s.fw, s.frame, s.rv, s.sill, s.rvs, s.bar, s.glass, s.kind, s.lit, s.blind, s.sillw = u, w, v0, v1, head, grid, rail, fw, frame, rv, sill, rvs, bar, glass, kind, lit, blind, sillw
        s.u0, s.u1 = u - w / 2, u + w / 2; s.rise = w / 2 if head == 'round' else (rise or w * .16) if head == 'seg' else 0.0; s.vs = v1 - s.rise
    def arc(s, n=8, inset=0.0):
        """points of the head from the right spring to the left spring"""
        r = s.rise; R = (r * r + (s.w / 2) ** 2) / (2 * r); cv = s.v1 - R; a = math.asin(min(1, (s.w / 2) / R)); a = a if s.head != 'round' else math.pi / 2; R2 = R - inset
        return [(s.u + R2 * math.sin(t), cv + R2 * math.cos(t)) for t in np.linspace(a, -a, n + 1)]

def breaks(vals, lo, hi, big):
    v = sorted(x for x in vals if lo - 1e-6 <= x <= hi + 1e-6); out = [lo]
    for x in v:
        if x - out[-1] > .012: out.append(x)
    if hi - out[-1] > .012: out.append(hi)
    else: out[-1] = hi
    r = [out[0]]
    for a, b in zip(out, out[1:]):
        k = max(1, int(math.ceil((b - a) / big))); r += [a + (b - a) * (i + 1) / k for i in range(k)]
    return r

def gwall(m, p0, p1, y0, y1, base, paint=(), wins=(), big=4.5, bands=None):
    """Wall from p0 to p1 (outside on the right), y0..y1, slot `base`; paint = (u0, u1, v0, v1, slot[, ao]) stretches of another material in the wall plane (later wins)."""
    F = WallFrame(p0, p1, y0); L = F.L; lod = m.lod; q = Q(m, F); paint = [tuple(p) + (1.0,) * (6 - len(p)) for p in paint]; wins = [w for w in wins if w.u0 > .02 and w.u1 < L - .02] if lod < 3 else []
    if lod == 3: paint = []
    if lod == 2: big = 40; paint = [p for p in paint if (p[1] - p[0]) * (p[3] - p[2]) > 1.2]
    if lod == 1: big = 9
    lits = [float(m.rng.random()) if w.lit is None else w.lit for w in wins]; holes = []; over = []
    for w, li in zip(wins, lits):
        if lod == 0: holes.append((w.u0, w.u1, w.v0, w.v1 + (.04 if w.rise else 0)))
        else:
            top = w.v1 - w.rise * .25; g = w.glass if w.kind != 'door' else w.frame
            if lod == 1 and w.kind != 'door' and w.fw > 0: f = w.fw + .02; over += [(w.u0, w.u1, w.v0, top, w.frame, 1.0, 0.0), (w.u0 + f, w.u1 - f, w.v0 + f, top - f, g, .8, li)]
            else: over.append((w.u0, w.u1, w.v0, top, g, .8, li))
    all_ = [p + (0.0,) for p in paint] + over
    us = breaks([x for p in all_ for x in p[:2]] + [x for h in holes for x in h[:2]], 0.0, L, big); vs = breaks([x for p in all_ for x in p[2:4]] + [x for h in holes for x in h[2:]], y0, y1, big)
    for a, b in zip(us, us[1:]):
        cu = (a + b) / 2; pu = [p for p in all_ if p[0] - .007 <= cu <= p[1] + .007]; hu = [h for h in holes if h[0] < cu < h[1]]
        for c, e in zip(vs, vs[1:]):
            cv = (c + e) / 2
            if any(h[2] < cv < h[3] for h in hu): continue
            sl, ao, li = base, 1.0, 0.0
            for p in pu:
                if p[2] < cv < p[3]: sl, ao, li = p[4], p[5], p[6]
            q.rect(sl, a, b, c, e, 0, ao, li)
    if lod == 0:
        for w, li in zip(wins, lits): opening(m, q, w, li, next((p[4] for p in reversed(paint) if p[0] <= w.u0 + .05 and p[1] >= w.u1 - .05 and p[2] < (w.v0 + w.v1) / 2 < p[3]), base))
    q.flush(); return F

def opening(m, q, w, li, wall):
    F = q.F; rv = w.rv; rs = w.rvs or wall; P = lambda u, v, d: F.P(u, v, -d); up = np.array([0, 1.0, 0]); arc = w.arc() if w.rise else None; vt = w.vs
    for u, s in ((w.u0, 1), (w.u1, -1)): q.raw(rs, [P(u, w.v0, 0), P(u, vt, 0), P(u, vt, -rv), P(u, w.v0, -rv)], F.t * s, .8)
    q.raw(rs, [P(w.u0, w.v0, 0), P(w.u1, w.v0, 0), P(w.u1, w.v0, -rv), P(w.u0, w.v0, -rv)], up)
    if arc is None: q.raw(rs, [P(w.u0, vt, 0), P(w.u1, vt, 0), P(w.u1, vt, -rv), P(w.u0, vt, -rv)], -up, .7)
    else:
        top = w.v1 + .04; mid = len(arc) // 2
        for (a, b), (c, e) in zip(arc, arc[1:]):
            nn = P(w.u, vt, 0) - P((a + c) / 2, (b + e) / 2, 0); q.raw(rs, [P(a, b, 0), P(c, e, 0), P(c, e, -rv), P(a, b, -rv)], nn, .75)
        with m.open_ok():     # the wall between the arch and its box
            m.poly(wall, [P(w.u1, top, 0), P(w.u, top, 0)] + [P(a, b, 0) for a, b in arc[:mid + 1]][::-1], normal=F.n); m.poly(wall, [P(w.u0, top, 0), P(w.u, top, 0)] + [P(a, b, 0) for a, b in arc[mid:]], normal=F.n)
    fw = w.fw; d = -rv; df = d + .045; ia = .85
    if w.kind == 'door':
        q.rect(w.frame, w.u0, w.u1, w.v0, vt, d, ia); k, n = w.grid; lw = w.w / k
        for i in range(k):
            a, b = w.u0 + lw * i + .1, w.u0 + lw * (i + 1) - .1; h = vt - w.v0
            q.rect(w.glass, a + .05, b - .05, w.v0 + h * .45, vt - .16, d + .02, ia, li); q.rect(w.frame, a, b, w.v0 + .12, w.v0 + h * .36, d + .03, .7)
            if i: q.rect('verdigris_dark' if w.frame == 'wood_dark' else 'glass', w.u0 + lw * i - .012, w.u0 + lw * i + .012, w.v0, vt, d + .025, .5)
    else: q.rect(w.glass, w.u0, w.u1, w.v0, vt, d, ia, li)
    if arc is not None:
        with m.open_ok(): m.poly(w.glass, [P(a, b, d) for a, b in arc], normal=F.n, lit=li, ao=ia)
    if w.kind != 'door' and w.glass == 'glass' and w.blind:       # a roller blind drawn part of the way, a different one in every window
        z = (li * 7.31) % 1
        if z < w.blind: h = (vt - w.v0) * (.18 + .5 * ((li * 23.7) % 1)); q.rect('wood_white', w.u0 + fw, w.u1 - fw, vt - h, vt, d + .012, .42 + .3 * ((li * 5.3) % 1))
    if fw > 0 and w.kind != 'door':
        fr = w.frame; r = lambda a, b, c, e: q.rect(fr, a, b, c, e, df, ia)
        r(w.u0, w.u1, w.v0, w.v0 + fw * 1.3); r(w.u0, w.u0 + fw, w.v0 + fw, vt); r(w.u1 - fw, w.u1, w.v0 + fw, vt)
        if arc is None: r(w.u0, w.u1, vt - fw, vt)
        else:
            ins = w.arc(inset=fw)
            for (a, b), (c, e), (a2, b2), (c2, e2) in zip(arc, arc[1:], ins, ins[1:]): q.raw(fr, [P(a, b, df), P(c, e, df), P(c2, e2, df), P(a2, b2, df)], F.n, ia)
        if w.rail: v = w.v0 + (vt - w.v0) * (.5 if arc is None else .56); r(w.u0 + fw, w.u1 - fw, v - fw * .45, v + fw * .45)
        nx, ny = w.grid; bw = w.bar / 2; db = d + .03
        for i in range(1, nx):
            u = w.u0 + w.w * i / nx; tp = vt if arc is None else float(np.interp(u, [p[0] for p in arc[::-1]], [p[1] for p in arc[::-1]])); q.rect(fr, u - bw, u + bw, w.v0 + fw, tp, db, ia)
        for j in range(1, ny):
            v = w.v0 + (vt - w.v0) * j / ny
            if not (w.rail and abs(v - (w.v0 + vt) / 2) < .1): q.rect(fr, w.u0 + fw, w.u1 - fw, v - bw, v + bw, db, ia)
    if w.sill: q.box(w.sill, w.u0 - w.sillw, w.u1 + w.sillw, w.v0 - .16, w.v0, .09)

def text(m, F, s, u, v, h, slot, d=.02, ao=.5, weight=.17, spacing=.34, width=None, align='c'):
    """carved capitals as flat strokes on a wall; width squeezes the line to a given length"""
    if m.lod: return
    q = Q(m, F); w = h * .6; adv = w * (1 + spacing); tot = adv * len(s) - w * spacing; k = 1.0 if not width else min(1.0, width / tot) if width else 1.0; w *= k; adv *= k; tot *= k; u0 = u - tot / 2 if align == 'c' else u; lw = h * weight / 2
    for i, c in enumerate(s.upper()):
        for st in _FONT.get(c, ()) if c != ' ' else ():
            p = [(u0 + i * adv + a * w, v + b * h) for a, b in st]
            if len(p) < 2: continue
            for a, b in zip(p, p[1:]):
                a, b = np.array(a), np.array(b); t = b - a; l = np.linalg.norm(t)
                if l < 1e-6: continue
                t = t / l; n = np.array([-t[1], t[0]]) * lw; e = t * lw * .6; c4 = np.array([a - e - n, b + e - n, b + e + n, a - e + n]); q.raw(slot, F.P(c4[:, 0], c4[:, 1], -d), F.n, ao)
    with m.open_ok(): q.flush()

def disc(m, F, slot, u, v, ru, rv, d, d0=0.0, n=12, ao=1.0):
    t = np.linspace(0, 2 * math.pi, n, endpoint=False)
    with m.open_ok(): m.relief(slot, F, np.stack([u + ru * np.cos(t), v + rv * np.sin(t)], 1), d, d0=-d0, ao=ao)

def figure(m, F, slot, u, v, h, lean=0.0, arm=0.0, seated=False, d=.1, ao=1.0):
    """a small standing or seated person in low relief: legs, coat with shoulders, head, one raised arm"""
    k = h; hh = .7 if seated else 1.0; x = lambda a, b: (u + a * k + lean * b * k, v + b * k)
    P = lambda pts, dd: m.relief(slot, F, np.array([x(*p) for p in pts]), dd, ao=ao)
    with m.open_ok():
        if seated: P([(-.12, 0), (.02, 0), (.02, .2), (.2, .2), (.2, 0), (.3, 0), (.3, .32), (-.12, .34)], d); P([(-.15, .3), (.12, .3), (.14, .56), (.05, .62), (-.07, .62), (-.17, .55)], d + .03); top = .62
        else: P([(-.12, 0), (-.02, 0), (0, .28), (.02, 0), (.12, 0), (.13, .45), (-.13, .45)], d); P([(-.16, .3), (.16, .3), (.14, .5), (.19, .72), (.1, .8), (-.1, .8), (-.19, .72), (-.14, .5)], d + .03); top = .8
        if arm: s = 1 if arm > 0 else -1; a = (abs(arm) - .5) * .6; y = top - .1; P([(s * .1, y - .05), (s * .42, y - .02 + a), (s * .42, y + .07 + a), (s * .1, y + .07)][::s], d + .05)
    c = x(0, top + .1); disc(m, F, slot, c[0], c[1], .085 * k, .11 * k, d + .05, n=8, ao=ao)

def belt(m, slot, ring, y, sec, closed=True):
    if m.lod < 3: m.sweep(slot, sec if m.lod < 2 else rect_section(-.05, max(p[0] for p in sec), min(p[1] for p in sec), max(p[1] for p in sec)), ring, closed=closed, y=y)

def steps(m, F, slot, u0, u1, v_top, v_bot, n, tread=.32, d0=0.0, cheek=None):
    """straight flight down from the wall, outward; d0 = depth of the landing"""
    if m.lod > 1: n = 1
    q = Q(m, F); r = (v_top - v_bot) / n
    for i in range(n): d = d0 + tread * (i + (n > 1)); q.box(slot, u0, u1, v_top - r * (i + 1), v_top - r * i, d if d > .02 else .3, 0, 'flrt')
    if cheek:
        dm = d0 + tread * n
        for a, b in ((u0 - cheek, u0), (u1, u1 + cheek)): q.box(slot, a, b, v_bot - .3, v_top + .12, dm * .62, 0, 'flrt')
    q.flush()

def side(ring, i):
    a, b = np.asarray(ring[i]), np.asarray(ring[(i + 1) % len(ring)]); d = unit(b - a); n = (-d[1], d[0]); return ('E' if n[0] > .7 else 'W' if n[0] < -.7 else 'S' if n[1] > .7 else 'N'), float(np.linalg.norm(b - a))

def roof(m, slot, pts, **kw):
    m.poly(slot, [tuple(p) for p in pts], normal=(0, 1, 0), **kw)
    if m.lod == 3: m.poly(slot, [tuple(p) for p in pts], normal=(0, -1, 0), **kw)      # shadows are drawn from faces turned away from the sun: without an underside the sun shines through the roof
def gable_roof(m, slot, x0, x1, z0, z1, ye, yr, axis='z', over=.5, thick=.18, hip=(0, 0), fascia='wood_white', gable=None, rc=None, ye2=None, gover=None):
    """roof of a block between walls x0..x1, z0..z1: ridge along axis at yr (at coordinate rc, default the middle), eave height ye at the wall (ye2 = on the plus side);
    hip = run of the hipped end (0 = gable wall in slot `gable`)"""
    sw = axis == 'x'; T = (lambda a, y, b: (b, y, a)) if sw else (lambda a, y, b: (a, y, b)); a0, a1, b0, b1 = (z0, z1, x0, x1) if sw else (x0, x1, z0, z1)
    c = (a0 + a1) / 2 if rc is None else rc; ye2 = ye if ye2 is None else ye2; go = over if gover is None else gover; ya, yb = ye - over * (yr - ye) / (c - a0), ye2 - over * (yr - ye2) / (a1 - c)
    e0, e1 = b0 - (over if hip[0] else go), b1 + (over if hip[1] else go); r0 = b0 + hip[0] if hip[0] else e0; r1 = b1 - hip[1] if hip[1] else e1; A0, A1 = a0 - over, a1 + over; pf = lambda *a, **k: m.lod < 3 and fascia and m.poly(fascia, *a, **k)
    for A, w, yt, s in ((A0, a0, ya, -1), (A1, a1, yb, 1)):
        roof(m, slot, [T(A, yt, e0), T(A, yt, e1), T(c, yr, r1), T(c, yr, r0)])
        pf([T(A, yt - thick, e0), T(A, yt - thick, e1), T(A, yt, e1), T(A, yt, e0)], normal=T(s, 0, 0)); pf([T(A, yt - thick, e0), T(A, yt - thick, e1), T(w, yt - thick, e1), T(w, yt - thick, e0)], normal=(0, -1, 0))
    for h, e, b, r, s in ((hip[0], e0, b0, r0, -1), (hip[1], e1, b1, r1, 1)):
        if h:
            roof(m, slot, [T(A0, ya, e), T(A1, yb, e), T(c, yr, r)]); pf([T(A0, ya - thick, e), T(A1, yb - thick, e), T(A1, yb, e), T(A0, ya, e)], normal=T(0, 0, s)); pf([T(A0, ya - thick, e), T(A1, yb - thick, e), T(A1, yb - thick, b), T(A0, ya - thick, b)], normal=(0, -1, 0)); continue
        low = min(ye, ye2) - .3; m.poly(gable or fascia, [T(a0, low, b), T(a1, low, b), T(a1, ye2, b), T(c, yr - .02, b), T(a0, ye, b)], normal=T(0, 0, s))
        for A, yt in ((A0, ya), (A1, yb)):
            k = thick * 2.4; pf([T(A, yt - k, e), T(A, yt, e), T(c, yr, e), T(c, yr - k, e)], normal=T(0, 0, s)); pf([T(A, yt - k, e), T(c, yr - k, e), T(c, yr - k, b), T(A, yt - k, b)], normal=(0, -1, 0))
def dentils(m, F, slot, u0, u1, v0, v1, d0, d1, pitch, w):
    if m.lod: return
    q = Q(m, F); n = max(1, int((u1 - u0) / pitch))
    for i in range(n): u = u0 + (u1 - u0) * (i + .5) / n; q.box(slot, u - w / 2, u + w / 2, v0, v1, d1, d0, 'flrb')
    q.flush()
def fcol(m, F, slot, u, d, y0, y1, r, order='ionic', flutes=18, base=None):
    """free-standing column in front of a wall: centre u along, d out. Fluted shaft with entasis, base, Ionic scrolls or Doric cushion facing outward."""
    c = F.P(u, 0, -d); lod = m.lod
    if lod > 1:
        q = Q(m, F); q.box(slot, u - r * .85, u + r * .85, y0, y1, d + r * .85, d - r * .85, 'flr'); q.flush(); return
    hc = r * (1.15 if order == 'ionic' else .9); hb = r * .75; n = (flutes * 2 if flutes else 14) if lod == 0 else 8; ys = [0, .35, .7, 1] if lod == 0 else [0, 1]; V = []; f = []
    for t in ys:
        rr = r * (1 - .16 * t + .03 * math.sin(math.pi * t))
        for k in range(n): a = 2 * math.pi * k / n; e = rr * (.9 if (flutes and lod == 0 and k % 2) else 1); V.append((c[0] + e * math.cos(a), y0 + hb + (y1 - hc - y0 - hb) * t, c[2] + e * math.sin(a)))
    for i in range(len(ys) - 1):
        for k in range(n): a, b = i * n + k, i * n + (k + 1) % n; f += [(a, a + n, b + n), (a, b + n, b)]
    with m.open_ok():
        m.mesh(slot, V, f, crease=20 if flutes and lod == 0 else 60, out_of=(c[0], (y0 + y1) / 2, c[2]))
        if lod == 0: m.lathe(slot, [(r * 1.3, y0 + .02), (r * 1.3, y0 + hb * .45), (r * 1.08, y0 + hb * .6), (r * 1.15, y0 + hb * .8), (r * 1.0, y0 + hb)], centre=(c[0], 0, c[2]), segs=14)
    q = Q(m, F); q.box(base or slot, u - r * 1.4, u + r * 1.4, y0 - .02, y0 + hb * (.25 if lod == 0 else 1), d + r * 1.4, d - r * 1.4, 'flrt'); a = r * (1.5 if order == 'ionic' else 1.35)
    q.box(slot, u - a, u + a, y1 - hc * .28, y1, d + r * 1.2, d - r * 1.2, 'flrbk')
    if order == 'ionic':
        q.box(slot, u - r * 1.1, u + r * 1.1, y1 - hc * .7, y1 - hc * .28, d + r * 1.02, d - r * 1.02, 'flrbk')
        if lod == 0:
            G = WallFrame(F.P(0, 0, -(d + r * .72))[[0, 2]], F.P(F.L, 0, -(d + r * .72))[[0, 2]])
            for s in (-1, 1): disc(m, G, slot, u + s * r * 1.12, y1 - hc * .62, r * .44, r * .44, r * .4, n=10); disc(m, G, slot, u + s * r * 1.12, y1 - hc * .62, r * .2, r * .2, r * .48, n=6, ao=.6)
    elif lod == 0: m.lathe(slot, [(r * .86, y1 - hc), (r * .98, y1 - hc * .8), (r * .92, y1 - hc * .7), (r * 1.3, y1 - hc * .28)], centre=(c[0], 0, c[2]), segs=14)
    q.flush()
def rail(m, F, slot, u0, u1, y, h, d, kind='bars', pitch=.16, post=True):
    """railing parallel to the wall at depth d: bars (iron), lattice (white crossed bars) or baluster (stone)"""
    if m.lod > 1: return
    q = Q(m, F); t = .03 if kind == 'bars' else .05
    for a, b in ((y + h - 2 * t, y + h), (y + .08, y + .08 + 2 * t)): q.box(slot, u0, u1, a, b, d + t, d - t, 'ftkb')
    L = u1 - u0
    if m.lod == 1: q.rect(slot, u0, u1, y + .1, y + h, d, .8) if kind == 'baluster' else None; q.flush(); return
    X = lambda ua, va, ub, vb, w: (lambda n: [q.raw(slot, [F.P(ua - n[0], va - n[1], -dd), F.P(ub - n[0], vb - n[1], -dd), F.P(ub + n[0], vb + n[1], -dd), F.P(ua + n[0], va + n[1], -dd)], F.n * s) for s, dd in ((1, d + .02), (-1, d - .02))])(np.array([-(vb - va), ub - ua]) / math.hypot(ub - ua, vb - va) * w / 2)
    if kind == 'bars':
        n = max(1, int(L / pitch))
        for i in range(n + 1): u = u0 + L * i / n; X(u, y + .1, u, y + h, .025)
    elif kind == 'lattice':
        n = max(1, round(L / (h * 1.25))); w = L / n
        for i in range(n): a = u0 + w * i; X(a, y + .15, a + w, y + h - .08, .06); X(a, y + h - .08, a + w, y + .15, .06); X(a + w / 2, y + .15, a + w, (2 * y + h) / 2, .045); X(a, (2 * y + h) / 2, a + w / 2, y + h - .08, .045); X(a + w / 2, y + .15, a, (2 * y + h) / 2, .045); X(a + w, (2 * y + h) / 2, a + w / 2, y + h - .08, .045); q.box(slot, a + w - .04, a + w + .04, y, y + h, d + .05, d - .05, 'flrk')
    else:
        n = max(1, int(L / pitch))
        for i in range(n): u = u0 + L * (i + .5) / n; q.box(slot, u - .05, u + .05, y + .14, y + h - .1, d + .05, d - .05, 'flrk'); q.box(slot, u - .08, u + .08, y + .24, y + h * .5, d + .08, d - .08, 'flr')
    q.flush()
def dormer2(m, F, u, d, y, w, h, back, slate='slate', white='wood_white', cheek=None, head='round', grid=(3, 3)):
    """gabled dormer: front at depth d in front of wall frame F, floor at y, running back into the roof by `back`"""
    p0, p1 = F.P(u - w / 2, 0, -d)[[0, 2]], F.P(u + w / 2, 0, -d)[[0, 2]]; G = WallFrame(p0, p1); rise = w * .36; yt = y + h
    if m.lod < 3: gwall(m, p0, p1, y, yt, white, (), [W(w / 2, w * .54, y + .2, yt - .12, head=head, grid=grid, sill=None, rv=.1, fw=.05, blind=0)])
    P = lambda uu, v, dd: G.P(uu, v, dd); ov = .14; q = Q(m, G)
    for uu, s in ((0, -1), (w, 1)): m.poly(cheek or slate, [P(uu, y - .8, 0), P(uu, yt, 0), P(uu, yt, back), P(uu, y - .8, back)], normal=G.t * s)
    m.poly(white, [P(0, yt, 0), P(w, yt, 0), P(w / 2, yt + rise, 0)], normal=G.n)
    for s in (-1, 1): a = w / 2 + s * (w / 2 + ov); yb = yt - ov * .72; roof(m, slate, [P(a, yb, -.2), P(a, yb, back + .6), P(w / 2, yt + rise, back + 1.0), P(w / 2, yt + rise, -.2)]); m.lod < 2 and m.poly(white, [P(a, yb - .14, -.2), P(a, yb, -.2), P(w / 2, yt + rise, -.2), P(w / 2, yt + rise - .2, -.2)], normal=G.n)
    if m.lod == 0: q.box(white, -.08, w + .08, yt - .12, yt, .12); q.flush()
def rect_ring(x0, z0, x1, z1): return ccw([(x0, z0), (x1, z0), (x1, z1), (x0, z1)])
def stack(m, slot, x, z, y0, y1, w, d, cap='limestone'):
    if m.lod == 3: return
    m.box(slot, x - w / 2, y0, z - d / 2, x + w / 2, y1 - .18, z + d / 2, faces='xXzZ' if m.lod == 0 else 'xXzZY')
    if m.lod == 0: m.box(slot, x - w / 2 - .08, y1 - .55, z - d / 2 - .08, x + w / 2 + .08, y1 - .35, z + d / 2 + .08); m.box(cap, x - w / 2 - .1, y1 - .18, z - d / 2 - .1, x + w / 2 + .1, y1, z + d / 2 + .1)

def finish(slug, build, info, extra, export_=True, near_max=54000, max_edge=5.0):
    """build(lod) for the four levels, shade, checks, export, JSON fields"""
    lv = {}
    for k, kind in enumerate(('near', 'mid', 'far', 'shadow')):
        m = build(k); m.name = slug + ('' if k == 0 else '-' + kind)
        if k == 0: check(m); subdivide(m, max_edge, near_max)
        if k < 3: bake_ao(m, rays=20 if k == 0 else 12, max_edge=None)
        lv[kind] = m; print(f'  {kind}: {m.tris()} tris, slots {len(m.slots_used())}')
    preview(lv['near'], slug, views=extra.pop('views', ((60, 22), (120, 25), (250, 30), (20, 55))))
    if not export_: return lv
    jp = os.path.join(OUTDIR, slug + '.json')
    if os.path.exists(jp): os.remove(jp)      # our own generated file: the fields below are the source
    d = dict(info); d.update(extra); K = sys.modules['kit']; h, K.HERE = K.HERE, '/nonexistent'      # export() would rebuild the shared index.json: ours is touched only by --list, below
    try: export(slug, lv, info=d)
    finally: K.HERE = h
    pack(slug); return lv

class Terrain:
    """the live ground of the app (public/data/heights.cut, the same sampling as src/core/world.ts), read when the model is built. No ground height is typed in the model files.
    T = Terrain(site, above, yaw): moves site.y to `above` metres over the middle ground height round the outline (above = height of the model's zero over the lawn);
    T(x, z) = ground at a point of the model, relative to that zero; T.low = where walls must end to stay in the ground everywhere."""
    def __init__(s, site, above, yaw=0.0):
        import gzip
        d = gzip.open(os.path.join(ROOT, 'public', 'data', 'heights.cut')).read(); n = struct.unpack('<I', d[:4])[0]; J = json.loads(d[4:4 + n]); t, o, c = J['a']['h']; s.m = J['m']; pad = 4 + n; pad += -pad % 4 if len(d) - pad - o != c * 2 else 0
        s.h = np.frombuffer(d, '<u2', c, len(d) - c * 2).astype(float); s.site, s.R = site, rot_y(yaw); out = offset_ring(np.asarray(site.ring), 1.5); P = []
        for a, b in zip(out, np.roll(out, -1, 0)): k = max(1, int(np.linalg.norm(b - a) / 2)); P += [a + (b - a) * i / k for i in range(k)]
        g = np.array([s.world(*p) for p in P]); old = site.y; site.y = round(float(np.median(g)) + above, 2); s.low = float(g.min()) - site.y - .5; print(f'terrain: ground {g.min():.2f} / {np.median(g):.2f} / {g.max():.2f}, model zero {site.y:.2f} (outline file says {old:.2f}), walls end at {s.low:.2f}')
    def world(s, x, z):
        m = s.m; u = max(0, min(m['w'] - 1.001, (x - m['x0']) / m['step'])); v = max(0, min(m['h'] - 1.001, (z - m['z0']) / m['step'])); i, j = int(u), int(v); p, q = u - i, v - j; k = j * m['w'] + i; h = s.h
        return m['base'] + ((h[k] * (1 - p) + h[k + 1] * p) * (1 - q) + (h[k + m['w']] * (1 - p) + h[k + m['w'] + 1] * p) * q) / 100
    def __call__(s, x, z): p = s.R @ np.array([x, 0, z]); return s.world(p[0] + s.site.anchor[0], p[2] + s.site.anchor[1]) - s.site.y
    def at(s, F, u, d): p = F.P(u, 0, -d); return s(p[0], p[2])
    def stairs(s, m, F, slot, u0, u1, v_top, tread=.32, d0=0.0, cheek=None, rise=.165):
        """a flight from v_top down to the live ground in front of the wall; the number of steps follows from the height"""
        n = 6
        for _ in range(3): g = s.at(F, (u0 + u1) / 2, d0 + tread * n) - .02; n = max(1, int(math.ceil((v_top - g) / rise - .3)))
        steps(m, F, slot, u0, u1, v_top, g, n, tread, d0, cheek); return n, g

def pack(slug):
    """<slug>.hp in the layout of tools/hero_pack.mjs (header, table, one gzip blob per level), for this landmark only"""
    import gzip
    b = open(os.path.join(OUTDIR, slug + '.bin'), 'rb').read(); n = struct.unpack('<I', b[8:12])[0]; h = json.loads(b[12:12 + n]); off = 8192; c = []; z = []
    for l in h['levels']:
        i = l['idx'][1] * (4 if l['idx32'] else 2); a, e = l['pos'][0], l['idx'][0] + i + (4 - i % 4) % 4; g = gzip.compress(b[a:e], 9, mtime=0); assert gzip.decompress(g) == b[a:e]; c.append([a, e, off, off + len(g)]); z.append(g); off += len(g)
    t = json.dumps(dict(hp=1, c=c), separators=(',', ':')).encode(); open(os.path.join(OUTDIR, slug + '.hp'), 'wb').write(b[:4096] + t.ljust(4096) + b''.join(z)); print(f'  packed {off / 1e6:.2f} MB')

def add_to_index(slugs):
    """puts only these landmarks into the shared index.json (read again right before the write, all other entries kept as they are)"""
    p = os.path.join(OUTDIR, 'index.json'); idx = json.load(open(p)); new = []
    for s in slugs: d = json.load(open(os.path.join(OUTDIR, s + '.json'))); d.update(slug=s, pack=s + '.hp'); new.append(d)
    idx['landmarks'] = sorted([l for l in idx['landmarks'] if l['slug'] not in slugs] + new, key=lambda l: l['slug']); open(p + '.quad', 'w').write(json.dumps(idx, separators=(',', ':'))); os.replace(p + '.quad', p); print('index.json:', [l['slug'] for l in idx['landmarks']])
if __name__ == '__main__' and len(sys.argv) > 2 and sys.argv[1] == '--list': add_to_index(sys.argv[2:])
