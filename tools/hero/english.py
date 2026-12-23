"""English Building (the old Woman's Building), 608 S Wright St, Urbana. Facts and sources: english.md.   .venv/bin/python tools/hero/english.py [--dry]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quad_lib import *
B, ST, WH, SL, IR = 'brick_quad', 'limestone', 'wood_white', 'slate', 'copper_dark'
YAW = .97                               # the outline is turned by this much; everything below is square to it
site = Site('English Building'); T = Terrain(site, .08, YAW); LO = T.low
X0, X1, Z0, Z1 = 10.2, 28.9, -37.0, 23.5; ZC = -6.6; XT = 31.4; TW = 7.4; TZ = (ZC - 16.3, ZC + 16.3); XB = 27.0; FL = 1.25   # east block, tower fronts, tower centres (lidar), wall behind the colonnade, terrace
CZ0, CZ1 = TZ[0] + TW / 2, TZ[1] - TW / 2

def lintel(q, w):
    """splayed brick lintel with a stone key and a stone sill"""
    for k in range(5): a = w.u + (k - 2) * (w.w + .3) / 5; q.box(ST if k == 2 else B, a - (w.w + .3) / 10 + .01, a + (w.w + .3) / 10 - .01, w.v1 + .02, w.v1 + .36, .05 if k == 2 else .025, 0, 'flrtb')
def win(u, v0, v1, w=1.15, **kw): return W(u, w, v0, v1, **{**dict(grid=(3, 4), fw=.1, rv=.14), **kw})
def storeys(us, rows, w=1.15): return [win(u, a, b, w, grid=(3, 4) if b - a > 1.7 else (3, 2)) for u in us for a, b in rows]
def facade(m, p0, p1, y1, us, rows, extra=(), paint=(), keys=True, y0=LO):
    if m.lod == 2: rows = [q for q in rows if q[1] - q[0] > 1.7]
    ws = storeys(us, rows); F = gwall(m, p0, p1, y0, y1, B, [(0, 99, y0, 1.15, ST), *paint], ws + list(extra), big=5)
    if m.lod == 0 and keys: q = Q(m, F); [lintel(q, w) for w in ws if w.v1 - w.v0 > 1.7]; q.flush()
    return F
def eaves(m, F, u0, u1, y, d=.62, frieze=.75):
    """white wooden cornice: frieze, dentils, brackets, crown"""
    if m.lod > 1: return
    q = Q(m, F); q.box(WH, u0, u1, y - frieze, y - .28, .06, 0, 'fblr'); q.box(WH, u0 - .0, u1 + .0, y - .3, y - .12, d * .8, 0, 'fblr'); q.box(WH, u0, u1, y - .12, y + .1, d, 0, 'fblr'); q.flush(); dentils(m, F, WH, u0, u1, y - .42, y - .3, .06, d * .7, .62, .2)

def tower(m, zc):
    x0, x1, z0, z1 = 24.6, XT, zc - TW / 2, zc + TW / 2; lod = m.lod; c = TW / 2; top = 16.6
    r = rect_ring(x0, z0, x1, z1)
    for i in range(4):
        s, L = side(r, i); a, b = r[i], r[(i + 1) % 4]; ex, pt = [], []
        if s == 'E':
            ex = [W(c, 2.5, FL, 4.75, head='round', kind='door', grid=(2, 1), frame=WH, sill=None, rv=.35, lit=.1), W(c, 1.25, 12.75, 15.1, head='round', grid=(3, 4), sill=None, rv=.14)]
            pt = [(c - 1.45, c + 1.45, 5.95, 10.4, WH)]
        elif s in 'NS': ex = [W(L / 2 + (.9 if s == 'N' else -.9), 1.35, 14.1, 15.45, head='round', rail=False, grid=(2, 2), sill=None, rv=.14)]; ex[0].vs = 14.1 + .675
        F = gwall(m, a, b, LO if s == 'E' else 0, top, B, [(0, 9, LO, 1.15, ST), *pt], ex if s not in 'NS' else [])
        if s in 'NS' and lod < 2:      # round window: a white ring standing on the wall
            u = L / 2 + (1.2 if s == 'S' else -1.2); disc(m, F, WH, u, 14.9, .78, .78, .1, n=18); disc(m, F, 'glass', u, 14.9, .58, .58, .12, n=16); q = Q(m, F)
            for k in range(4):
                t = math.pi * k / 4; n = np.array([-math.sin(t), math.cos(t)]) * .02; e = np.array([math.cos(t), math.sin(t)]) * .6; q.raw(WH, [F.P(u - e[0] - n[0], 14.9 - e[1] - n[1], -.135), F.P(u + e[0] - n[0], 14.9 + e[1] - n[1], -.135), F.P(u + e[0] + n[0], 14.9 + e[1] + n[1], -.135), F.P(u - e[0] + n[0], 14.9 - e[1] + n[1], -.135)], F.n)
            for du, dv in ((0, .9), (0, -.9), (.9, 0), (-.9, 0)): q.box(ST, u + du - .13, u + du + .13, 14.9 + dv - .13, 14.9 + dv + .13, .07)
            q.flush()
        if lod < 2 and s != 'W':       # corner strips with stone capitals, white entablature
            q = Q(m, F); ends = ((0, 1.35), (L - 1.35, L)) if s == 'E' else ((L - 1.35, L),) if s == 'S' else ((0, 1.35),)
            for a1, b1 in ends:
                q.box(B, a1, b1, 1.15, 15.75, .12, 0, 'flr')
                if lod == 0:
                    for k in (-1, 1): q.box(B, (a1 + b1) / 2 + k * .56 - .09, (a1 + b1) / 2 + k * .56 + .09, 1.15, 15.7, .17, .12, 'flr')
                q.box(ST, a1 + .1, b1 - .1, 15.7, 16.0, .2); q.box(ST, a1 - .04, b1 + .04, 16.0, 16.5, .3)
                if lod == 0:
                    for k in (-1, 1): G = WallFrame(F.P(0, 0, -.28)[[0, 2]], F.P(F.L, 0, -.28)[[0, 2]]); disc(m, G, ST, (a1 + b1) / 2 + k * .5, 16.08, .22, .26, .1, n=9)
            q.flush()
        if s == 'E' and lod < 2: tower_front(m, F, c)
    # entablature and cornice all round, four pediments, cross-gabled slate, octagon drum and ribbed dome
    if lod < 3:
        m.box(WH, x0 - .1, top, z0 - .1, x1 + .1, 17.3, z1 + .1, faces='xXzZy')
        m.sweep(WH, [(.08, 0), (.6, .18), (.62, .4), (.78, .62), (0, .62)] if lod == 0 else rect_section(0, .7, .05, .6), r, closed=True, y=17.25)
        if lod == 0:
            for i in range(4): F = WallFrame(r[i], r[(i + 1) % 4]); dentils(m, F, WH, 0, F.L, 17.12, 17.3, .08, .55, .5, .2)
    hw = TW / 2 + .72; cx, cz = (x0 + x1) / 2, zc; hx = (x1 - x0) / 2 + .72; ya, yr = 17.85, 20.1; q4 = [((cx - hx, cz - hw), (cx - hx, cz + hw), (cx, cz)), ((cx + hx, cz + hw), (cx + hx, cz - hw), (cx, cz)), ((cx - hx, cz + hw), (cx + hx, cz + hw), (cx, cz)), ((cx + hx, cz - hw), (cx - hx, cz - hw), (cx, cz))]
    for a, b, o in q4:
        a, b, o = np.array(a), np.array(b), np.array(o); mid = (a + b) / 2; n = unit(mid - o); V = lambda p, y: (p[0], y, p[1]); N = (n[0], 0, n[1]); rc = mid - n * .5; a2, b2 = a - n * .5 , b - n * .5
        for e in (a, b): roof(m, SL, [V(e, ya), V(mid, yr), V(o, yr)])
        m.poly(B if abs(n[1]) > .5 else WH, [V(a2 + unit(b - a) * .5, ya), V(b2 - unit(b - a) * .5, ya), V(rc, yr - .3)], normal=N)
        if lod < 2:
            for e in (a, b): m.poly(WH, [V(e, ya - .02), V(e + unit(mid - e) * .95, ya - .02), V(mid, yr - .42), V(mid, yr)], normal=N); m.poly(WH, [V(e, ya), V(mid, yr - .42), V(mid - n * .5, yr - .42), V(e - n * .5, ya)], normal=(0, -1, 0))
            m.poly(WH, [V(a, ya), V(b, ya), V(b2, ya), V(a2, ya)], normal=(0, 1, 0))
            if lod == 0 and n[0] > .5:
                G = WallFrame(rc + np.array([0, 2.0]), rc - np.array([0, 2.0])); disc(m, G, WH, 2.0, ya + .85, .42, .55, .18, n=12); [disc(m, G, WH, 2.0 + k * .8, ya + .5, .4, .26, .12, n=8) for k in (-1, 1)]      # carved shield with scrolls
    if lod < 3:
        sg = 8 if lod == 0 else 6; oc = 24 if lod == 0 else 8
        m.lathe(SL, [(1.95, 19.2), (1.95, 20.35), (2.1, 20.4), (2.1, 20.6), (1.75, 20.62)], centre=(cx, 0, cz), segs=sg)
        t = np.linspace(0, math.pi / 2, 7 if lod == 0 else 4); m.lathe(SL, [(1.72 * math.cos(k), 20.6 + 1.55 * math.sin(k)) for k in t], centre=(cx, 0, cz), segs=oc)
        if lod == 0:
            for k in range(8):
                a = math.pi * 2 * k / 8 + .39; pts = [(cx + 1.75 * math.cos(p) * math.cos(a), 20.6 + 1.58 * math.sin(p), cz + 1.75 * math.cos(p) * math.sin(a)) for p in np.linspace(0, 1.45, 5)]
                for p, q_ in zip(pts, pts[1:]): m.beam(ST, p, q_, .1, .08)
        m.lathe(IR, [(.3, 22.1), (.16, 22.25), (.3, 22.5), (.22, 22.8), (0, 23.0)], centre=(cx, 0, cz), segs=8 if lod == 0 else 4)
    elif lod == 3: m.box(SL, cx - 1.4, 19, cz - 1.4, cx + 1.4, 21.8, cz + 1.4)

def tower_front(m, F, c):
    q = Q(m, F); lod = m.lod
    # door surround: stone arch, white frame, lanterns
    if lod == 0:
        t = np.linspace(0, math.pi, 13); R = 1.25; v = 4.75 - R
        with m.open_ok(): m.relief(ST, F, np.vstack([np.stack([c + (R + .26) * np.cos(t), v + (R + .26) * np.sin(t)], 1), np.stack([c + (R + .02) * np.cos(t[::-1]), v + (R + .02) * np.sin(t[::-1])], 1)]), .07)
        q.box(ST, c - .16, c + .16, 4.72, 5.3, .16); q.box(ST, c - 1.75, c - 1.25, v - .18, v + .06, .1); q.box(ST, c + 1.25, c + 1.75, v - .18, v + .06, .1); q.box(WH, c - 1.25, c + 1.25, v - .12, v + .05, -.12, -.35, 'ftb')
        for s in (-1, 1): q.box(IR, c + s * 2.1 - .16, c + s * 2.1 + .16, 3.0, 3.75, .42, .12); q.box('lamp', c + s * 2.1 - .1, c + s * 2.1 + .1, 3.12, 3.55, .44, .42, 'f')
    # stone balcony on brackets
    q.box(ST, c - 2.35, c + 2.35, 5.72, 5.95, 1.15); q.box(ST, c - 2.2, c + 2.2, 5.55, 5.72, .95)
    for s in (-1, 1):
        q.box(ST, c + s * 1.9 - .2, c + s * 1.9 + .2, 5.0, 5.55, .6); q.box(ST, c + s * 2.15 - .2, c + s * 2.15 + .2, 5.95, 6.95, 1.15, .75, 'flrtk'); q.box(ST, *sorted((c + s * 2.3, c + s * 2.12)), 6.75, 6.92, .75, 0, 'lrtb')
    q.flush(); rail(m, F, ST, c - 1.95, c + 1.95, 5.95, .95, .98, 'baluster', .3)
    # tall white bay window with a carved swag above, small balcony with crossed bars under the arched window
    q = Q(m, F); q.box(WH, c - 1.0, c + 1.0, 5.95, 10.45, .5, 0, 'flrt')
    for a, b, vv0, vv1 in ((c - .62, c + .62, 6.1, 8.2), (c - .62, c + .62, 8.5, 10.2)):
        q.rect('glass', a, b, vv0, vv1, .515, .8, .3)
        if lod == 0:
            for k in (1, 2): u = a + (b - a) * k / 3; q.rect(WH, u - .03, u + .03, vv0, vv1, .53)
            for k in range(1, 4): v = vv0 + (vv1 - vv0) * k / 4; q.rect(WH, a, b, v - .025, v + .025, .53)
    q.box(ST, c - 1.35, c + 1.35, 10.95, 11.2, .4); q.box(ST, c - 1.25, c + 1.25, 10.5, 10.95, .16)
    if lod == 0:
        for k in range(7): u = c + (k - 3) * .33; disc(m, F, ST, u, 10.72 - .16 * math.cos((k - 3) / 3 * math.pi / 2 * 1.9), .15, .15, .3, n=7)
        for s in (-1, 1): q.box(ST, c + s * 1.18 - .12, c + s * 1.18 + .12, 10.15, 10.7, .24)
    q.box(WH, c - 1.35, c + 1.35, 12.2, 12.45, .95); q.box(WH, c - 1.15, c + 1.15, 12.05, 12.2, .7)
    for s in (-1, 1): q.box(WH, c + s * .95 - .1, c + s * .95 + .1, 11.6, 12.05, .45); q.box(WH, c + s * 1.27 - .08, c + s * 1.27 + .08, 12.45, 13.5, .95, .79, 'flrtk'); q.box(WH, *sorted((c + s * 1.33, c + s * 1.25)), 13.36, 13.48, .8, 0, 'lrtb')
    q.box(ST, c - .12, c + .12, 15.1, 15.5, .1)
    for s in (-1, 1): q.box(ST, c + s * .95 - .16, c + s * .95 + .16, 14.35, 14.6, .06)
    q.flush(); rail(m, F, WH, c - 1.2, c + 1.2, 12.45, 1.02, .87, 'lattice')
    T.stairs(m, F, ST, c - 1.9, c + 1.9, FL, .3, d0=1.5, cheek=.4)
    if lod == 0:
        for s in (-1, 1): p = F.P(c + s * 2.1, 0, -1.0); m.lathe(ST, [(.3, 1.3), (.3, 1.5), (.14, 1.6), (.16, 1.75), (.4, 2.1), (.46, 2.4), (.52, 2.45), (.45, 2.5), (0, 2.4)], centre=(p[0], 0, p[2]), segs=10)

def colonnade(m):
    lod = m.lod; F = WallFrame((XB, CZ1), (XB, CZ0)); L = F.L; n = 7; w = L / n; dc = 30.35 - XB; us = [w * (k + .5) for k in range(n)]; EN0, EN1 = 10.45, 12.2
    lo = [W(u, 1.35, FL, 4.75, head='round', kind='window', rail=False, grid=(2, 4), frame=WH, sill=None, rv=.18, blind=0) for u in us]; up = [W(u, 1.5, 6.35, 9.75, grid=(4, 5), rail=False, frame=WH, sill=None, rv=.18, fw=.11, blind=.25) for u in us]
    gwall(m, F.p0, F.p1, LO, EN0 + .2, B, [(0, L, LO, FL, ST)], lo + up)
    if lod == 3: m.box(ST, XB, -1, CZ0, 31.0, FL, CZ1); m.box(WH, XB, EN0, CZ0, 30.9, 12.4, CZ1); [fcol(m, F, WH, w * k, dc, FL, EN0, .5) for k in range(1, n)]; return
    q = Q(m, F); dt = 33.2 - XB - 1.35
    q.box(ST, -.02, L + .02, LO, FL, dt, 0, 'flrt'); q.box(ST, -.02, L + .02, FL - .22, FL + .0, dt + .08, dt - .1, 'fbt')
    for a, b, d0, d1 in ((0, L, dc - .45, dc + .45),): q.box(WH, a, b, EN0, EN1, d1, d0, 'fbk')
    q.box(WH, 0, L, EN0 + .05, EN0 + .1, dc - .4, 0, 'b')     # porch ceiling
    q.box(WH, 0, L, EN0 + .5, EN0 + .58, dc + .5, dc + .45, 'ftb'); q.box(WH, 0, L, EN1 - .05, EN1 + .12, dc + .75, dc, 'fb'); q.box(WH, 0, L, EN1 + .12, EN1 + .42, dc + .95, dc, 'fbt')
    q.flush(); dentils(m, F, WH, 0, L, EN1 - .22, EN1 - .05, dc + .45, dc + .68, .5, .2)
    for k in range(1, n): fcol(m, F, WH, w * k, dc, FL, EN0, .5, flutes=20)
    for u in (.12, L - .12): q = Q(m, F); q.box(WH, u - .3, u + .3, FL, EN0, dc + .4, dc - .4, 'flrk'); q.box(WH, u - .42, u + .42, EN0 - .5, EN0, dc + .5, dc - .5, 'flrkb'); q.flush()
    if lod == 0:
        G = WallFrame(F.P(0, 0, -(dc + .45))[[0, 2]], F.P(L, 0, -(dc + .45))[[0, 2]])
        for k in range(n): u = us[k]; [disc(m, G, WH, u + s * w * .5, (EN0 + .58 + EN1) / 2 - .05, .3, .3, .06, n=12) for s in ((-1, 1) if k == 0 else (1,))]; q = Q(m, G); v = (EN0 + .58 + EN1) / 2 - .05; q.box(WH, u - w * .5 + .5, u + w * .5 - .5, v + .3, v + .36, .04); q.box(WH, u - w * .5 + .5, u + w * .5 - .5, v - .36, v - .3, .04); q.flush()
        for k in range(n): u0, u1 = w * k + .62, w * (k + 1) - .62; rail(m, F, IR, u0, u1, FL, 1.05, dc, 'bars', .19)
        q = Q(m, F)
        for u in us: q.box(WH, u - .95, u + .95, 6.05, 6.25, .55); q.box(ST, u - .1, u + .1, 4.75, 5.05, .06); [q.box(WH, u + s * .75 - .07, u + s * .75 + .07, 5.8, 6.05, .4) for s in (-1, 1)]; q.box(WH, u - .95, u + .95, 9.75, 9.95, .14)
        q.flush(); [rail(m, F, IR, u - .92, u + .92, 6.25, .95, .5, 'bars', .17) for u in us]
    R = WallFrame((X1, CZ1), (X1, CZ0))
    for u in us: dormer2(m, R, u, -.45, 13.35, 1.8, 2.05, 3.6)

def east_block(m):
    lod = m.lod; rows = [(2.3, 4.75), (6.55, 8.75), (10.05, 11.5)]; top = 12.65; rc, yr = 20.6, 18.4
    for z0, z1 in ((Z0, TZ[0] - TW / 2), (TZ[1] + TW / 2, Z1)):
        L = z1 - z0; F = facade(m, (X1, z1), (X1, z0), top, [L * .2, L * .5, L * .8], rows, [W(u, .9, .25, .85, rail=False, grid=(2, 1), sill=None, blind=0) for u in (L * .2, L * .5, L * .8)] if lod == 0 else ()); eaves(m, F, 0, L, 12.75)
        if lod < 2: q = Q(m, F); q.box(ST, 0, L, 5.35, 5.6, .06); q.box(ST, 0, L, 1.02, 1.2, .08); q.flush()
    for z, p0, p1 in ((Z1, (X0, Z1), (X1, Z1)), (Z0, (X1, Z0), (X0, Z0))):
        L = X1 - X0; us = [2.6, 7.0, L - 7.0, L - 2.6]; F = facade(m, p0, p1, top, us, rows)
        if lod < 2: q = Q(m, F); q.box(ST, 0, L, 5.35, 5.6, .06); q.flush(); disc(m, F, WH, L / 2 + (-1 if z == Z0 else 1) * 1.0, 14.6, .8, .8, .08, n=14); disc(m, F, 'glass', L / 2 + (-1 if z == Z0 else 1) * 1.0, 14.6, .6, .6, .1, n=12)
        s = 1 if z == Z1 else -1; stack(m, B, 20.6, z - s * .5, 16.5, 20.6, 2.4, 1.1)
    gable_roof(m, SL, X0, X1, Z0, Z1, 13.0, yr, rc=rc, ye2=12.95, over=.7, gover=.55, gable=B)
    gwall(m, (X0, Z0), (X0, Z1), 0, 13, B, (), storeys(np.arange(14, 46, 4.4), [(7.0, 9.0), (10.3, 11.7)]) if lod == 0 else (), big=8)
    # roof slope carried out over the colonnade
    roof(m, SL, [(X1 - .8, 13.55, CZ0), (X1 - .8, 13.55, CZ1), (31.32, 12.6, CZ1), (31.32, 12.6, CZ0)])

def link(m, z0, z1, out):
    """two-storey link with dormers on its outer slope (north or south side)"""
    x0, x1 = -22.0, X0; L = x1 - x0; rows = [(2.2, 4.6), (6.3, 8.5)]; us = list(np.linspace(2.2, L - 2.2, 9)); port = out > 0
    p = ((x0, z1), (x1, z1)) if out > 0 else ((x1, z0), (x0, z0)); sk = (4.4, 17.7) if port else (99, 99)
    F = facade(m, *p, 9.8, [u for u in us if not sk[0] - .3 < u < sk[1] + .3], rows); eaves(m, F, 0, L, 10.05, .55)
    if m.lod < 2: q = Q(m, F); q.box(ST, 0, L, 5.2, 5.45, .06); q.flush()
    if port: portico(m, F, *sk)
    gwall(m, *(((x1, z0), (x0, z0)) if out > 0 else ((x0, z1), (x1, z1))), 0, 9.8, B, (), storeys(us[2:7], [(6.3, 8.5)]) if m.lod == 0 else (), big=9); a, b = ((x0, z0), (x0, z1)); G = facade(m, a, b, 9.8, [2.6, 6, 9.4], rows); eaves(m, G, 0, 11.9, 10.05, .55)
    gable_roof(m, SL, x0, x1 + 3, z0, z1, 10.1, 13.3, axis='x', over=.6, hip=(4.5, 0), gable=B)
    for k in range(5 if m.lod < 2 else 0): dormer2(m, F, 3.6 + k * (L - 7.2) / 4, -.9, 10.55, 1.45, 1.55, 2.6)

def portico(m, F, a, b):
    """south porch of 1905: four Doric columns two storeys high, a gallery with crossed white bars, steps between the middle columns"""
    lod = m.lod; d = 3.7; c = (a + b) / 2; W4 = [a + .5 + (b - a - 1) * k / 3 for k in range(4)]; q = Q(m, F); y0, yt = 1.15, 8.0; gwall(m, F.P(a, 0, -.2)[[0, 2]], F.P(b, 0, -.2)[[0, 2]], 0, yt, B, (), [win(2.0, 2.2, 4.6), win(b - a - 2, 2.2, 4.6), win(2, 5.6, 7.8), win(b - a - 2, 5.6, 7.8), W(c - a, 2.8, y0, 4.1, kind='door', grid=(2, 1), frame=WH, sill=None, lit=.1), win(c - a - 1.3, 5.45, 7.8), win(c - a + 1.3, 5.45, 7.8)])
    if lod == 3: q.box(WH, a, b, yt, 9.2, d + .5); q.flush(); return
    q.box(ST, a, b, LO, y0, d + .55, 0, 'flrt'); q.box(WH, a, b, yt, 8.9, d + .42, 0, 'flrb'); q.box(WH, a - .3, b + .3, 8.9, 9.05, d + .7, 0, 'flrb'); q.box(WH, a - .42, b + .42, 9.05, 9.35, d + .85, 0, 'flr'); q.box('roof_flat', a - .42, b + .42, 9.3, 9.35, d + .85, 0, 't')
    q.box(WH, a + .1, b - .1, 4.55, 4.95, d + .2, 0, 'flrtb'); q.flush(); dentils(m, F, WH, a, b, 8.72, 8.9, d + .42, d + .6, .34, .16)
    for u in W4: fcol(m, F, WH, u, d, y0, yt, .4, 'doric', 0)
    q = Q(m, F); [q.box(WH, u - .32, u + .32, y0, yt, .4, 0, 'flr') for u in (a + .4, b - .4)]; q.flush()
    for u, v in zip(W4, W4[1:]): rail(m, F, WH, u + .38, v - .38, 4.95, 1.0, d, 'lattice')
    rail(m, F, WH, W4[0] + .4, W4[0] + 1.9, y0, .95, d, 'lattice'); rail(m, F, WH, W4[3] - 1.9, W4[3] - .4, y0, .95, d, 'lattice')
    for u in (a + .5, b - .5): p, r = F.P(u, 0, -.4)[[0, 2]], F.P(u, 0, -(d - .4))[[0, 2]]; G = WallFrame(p, r) if u > c else WallFrame(r, p); rail(m, G, WH, 0, G.L, 4.95, 1.0, 0, 'lattice'); rail(m, G, WH, 0, G.L, y0, .95, 0, 'lattice')
    nst, gs = T.stairs(m, F, ST, a + 2.7, b - 2.0, y0, .32, d0=d + .55, cheek=.35)
    if lod == 0:
        for u in (c - 1.7, c + 1.7):
            p = [F.P(u, y0 + .95, -(d + .6)), F.P(u, gs + .95, -(d + .6 + .32 * nst))]; m.beam(IR, p[0], p[1], .05); [m.beam(IR, x, x - np.array([0, .95, 0]), .05) for x in p]

def west_block(m):
    x0, x1, z0, z1 = -25.0, -8.6, -20.9, 8.7; L = z1 - z0; lod = m.lod; rows = [(2.2, 4.7), (6.2, 8.4), (9.7, 11.2)]; us = list(np.linspace(2.4, L - 2.4, 9)); c = L / 2
    F = facade(m, (x0, z0), (x0, z1), 11.9, us[:4] + us[5:], rows, storeys([us[4]] if lod < 2 else [], rows[1:]) + [W(c, 2.0, FL, 4.3, kind='door', grid=(2, 1), frame=WH, sill=None, lit=.1)]); eaves(m, F, 0, L, 12.15)
    if lod < 2:
        q = Q(m, F); q.box(ST, 0, L, 5.35, 5.6, .06); [q.box(ST, c + s * 1.35 - .25, c + s * 1.35 + .25, FL, 4.5, .4) for s in (-1, 1)]; q.box(ST, c - 1.8, c + 1.8, 4.5, 5.0, .55); m.poly(ST, [F.P(c - 1.9, 5.0, -.5), F.P(c + 1.9, 5.0, -.5), F.P(c, 5.75, -.5)], normal=F.n); [roof(m, ST, [F.P(c + s * 1.9, 5.0, -.5), F.P(c, 5.75, -.5), F.P(c, 5.75, 0), F.P(c + s * 1.9, 5.0, 0)]) for s in (-1, 1)]; q.flush(); T.stairs(m, F, ST, c - 1.9, c + 1.9, FL, .32, d0=1.2)
    for a, b in (((x0, z1), (x1, z1)), ((x1, z0), (x0, z0))): facade(m, a, b, 11.9, [2.4, 6.0, 10.4, 14.0], rows if lod < 3 else [])
    gwall(m, (x1, z1), (x1, z0), 4, 11.9, B, (), storeys(np.arange(3, L - 2, 4), [(8.6, 10.8)]) if lod == 0 else (), big=9)
    gable_roof(m, SL, x0, x1, z0, z1, 12.2, 17.9, over=.65, gover=.5, gable=B)
    for z, s in ((z1, 1), (z0, -1)): stack(m, B, (x0 + x1) / 2, z - s * .5, 15.5, 19.6, 2.6, 1.1)
    if lod < 2: [dormer2(m, F, u, -.8, 12.85, 1.5, 1.7, 3.0) for u in us[1:8:2]]
    # roof lantern (lidar: 28 m at its tip)
    x, z = (x0 + x1) / 2, -6.1; h = 1.45
    if lod == 3: m.box(WH, x - 1.2, 16, z - 1.2, x + 1.2, 23, z + 1.2); return
    m.box(WH, x - h - .3, 16.3, z - h - .3, x + h + .3, 18.9, z + h + .3); r = rect_ring(x - h, z - h, x + h, z + h)
    for i in range(4):
        G = gwall(m, r[i], r[(i + 1) % 4], 18.9, 22.0, WH, (), [W(h, 1.35, 19.3, 21.5, head='round', grid=(3, 4), rail=False, sill=None, rv=.12)])
        if lod == 0: q = Q(m, G); [q.box(WH, a, b, 18.9, 21.8, .12, 0, 'flr') for a, b in ((0, .4), (2 * h - .4, 2 * h))]; q.flush()
    m.sweep(WH, rect_section(-.2, .4, 0, .35), r, closed=True, y=21.8); m.lathe(SL, [(2.0, 22.1), (1.7, 22.7), (1.35, 23.9), (.75, 24.8), (.3, 25.2), (.2, 25.9), (.28, 26.1), (.06, 26.4), (.04, 28.0)], centre=(x, 0, z), segs=8 if lod == 0 else 5)

def build(lod):
    m = Model('english', lod=lod, seed=7)
    with m.at((0, 0, 0), YAW):
        with m.part('east'): east_block(m)
        with m.part('colonnade'): colonnade(m)
        for z in TZ:
            with m.part('tower'): tower(m, z)
        with m.part('links'): link(m, -36.6, -24.7, -1); link(m, 11.9, 23.9, 1)
        with m.part('west'): west_block(m)
        with m.part('atrium'):          # glazed hall over the old court
            a, b, z0, z1 = -7.6, 9.3, -21.4, 8.9; roof(m, 'roof_flat', [(a - 1, 5.6, -24.7), (X0, 5.6, -24.7), (X0, 5.6, 11.9), (a - 1, 5.6, 11.9)]); g = lambda x: 6.2 + (1 - abs(x - .85) / 8.45) * 4.0
            for s0, s1, sl in ((a, -2.4, SL), (-2.4, .85, 'glass'), (.85, 4.1, 'glass'), (4.1, b, SL)): roof(m, sl if lod < 3 else SL, [(s0, g(s0), z0), (s1, g(s1), z0), (s1, g(s1), z1), (s0, g(s0), z1)])
            for z, s in ((z0, -1), (z1, 1)): m.poly(B, [(a, 5.5, z), (b, 5.5, z), (b, 6.2, z), (.85, 10.2, z), (a, 6.2, z)], normal=(0, 0, s))
    return m

if __name__ == '__main__':
    R = rot_y(YAW); A = np.array(site.anchor); wd = lambda pts: [round(float(v), 2) for p in pts for v in ((R @ np.array([p[0], 0, p[1]]))[[0, 2]] + A)]; loc = lambda x, y, z: [round(float(v), 2) for v in R @ np.array([x, y, z])]
    info = site.info(); t0, t1 = TZ; h = TW / 2
    info['collide'] = [wd([(-22, -36.6), (X1, Z0), (X1, t0 - h), (XT, t0 - h), (XT, t0 + h), (31.6, t0 + h), (31.6, t1 - h), (XT, t1 - h), (XT, t1 + h), (X1, t1 + h), (X1, Z1), (-22, 23.9), (-22, 8.7), (-25, 8.7), (-25, -20.9), (-22, -20.9)])]
    # the outline of the map stops its bay at the wrong place; the ring that hides the plain building takes in both
    info['collide'] += [wd([(-17.6, 23.9), (-17.6, 28.1), (-4.3, 28.1), (-4.3, 23.9)])]; info['collideLines'] = [wd([(XT, z + s * 2.3), (XT + 3.6, z + s * 2.3)]) for z in TZ for s in (-1, 1)]
    fl = [{'pos': loc(33.2, 1.4, z), 'aim': loc(28.5, 9, z), 'power': .55, 'cone': 62} for z in (ZC - 7, ZC + 7)] + [{'pos': loc(35.6, .8, z), 'aim': loc(31.4, 11, z), 'power': .6, 'cone': 32} for z in TZ]
    finish('english', build, info, dict(name='English Building', lod=[110, 360, 3500], skip=['English Building'], flood=fl), '--dry' not in sys.argv)
