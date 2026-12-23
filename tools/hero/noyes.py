"""Noyes Laboratory of Chemistry, 505 S Mathews Ave, Urbana. Facts and sources: noyes.md.   .venv/bin/python tools/hero/noyes.py [--dry]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quad_lib import *
B, ST, WH, SL, IR, TB, OK = 'brick_noyes', 'limestone', 'wood_white', 'slate', 'copper_dark', 'terracotta_buff', 'wood_dark'; RK = 'limestone_beige'
site = Site('Noyes Laboratory'); T = Terrain(site, .33)       # zero of the model = .33 m over the lawn (sill of the photographs' ground course)
XW, XR, XC, XE, XQ = -29.5, -26.8, -28.8, 33.0, 28.4; ZN, ZS = -35.0, 35.7; TOP = 15.2; BOT = T.low
ZA, ZB, ZC0, ZC1, ZD = -19.9, 20.6, -11.1, 10.8, 20.2                 # west: pavilion | recess | centre | recess | pavilion
ROWS = ((2.75, 5.0), (7.2, 9.35), (11.55, 13.6)); BAS = (.45, 1.3)
RN, RS = -26.3, 27.0; RW, RE = -19.4, 22.5; YR = 19.7; CW, CE, CN, CS = -10.0, 10.0, -20.0, 20.0

def sash(u, r, w=1.25, **kw): return W(u, w, *r, **{**dict(grid=(1, 1), fw=.1, sill=None, rv=.2, blind=.5), **kw})
def bands(m, F, u0, u1, top=TOP, corners=()):
    """stone belts at sill height, brick corbel table, dark eaves board; channelled brick on the corners"""
    if m.lod > 1: return
    q = Q(m, F)
    for a, b, d in ((2.45, 2.7, .1), (7.0, 7.2, .08), (11.38, 11.55, .08)): q.box(ST, u0, u1, a, b, d, 0, 'fbtlr')
    q.box(B, u0, u1, top - .62, top - .3, .14, 0, 'fb'); q.box(B, u0, u1, top - .3, top, .3, 0, 'fb')
    if m.lod == 0:
        q.box(B, u0, u1, 10.5, 10.62, .07, 0, 'fbt'); q.box(B, u0, u1, top - 1.0, top - .9, .06, 0, 'fbt')
        for c in corners:
            y = 2.85
            while y < top - 1.2: q.box(B, c - .62, c + .62, y, y + .5, .07); y += .62
    q.flush(); dentils(m, F, B, u0, u1, top - .85, top - .62, 0, .13, .5, .24)
def wall(m, p0, p1, us, rows=ROWS, corners=(), extra=(), w=1.25, bas=True, base=B):
    ws = [sash(u, r, w) for u in us for r in rows]
    if m.lod == 2: ws = [sash((a + b) / 2, r, abs(b - a) + 1.0) for a, b in zip(us[::2], us[1::2]) for r in rows]
    if m.lod == 0 and bas: ws += [W(u, 1.0, *BAS, rail=False, sill=None, rv=.2, fw=.06, blind=0) for u in us]
    F = gwall(m, p0, p1, BOT, TOP, base, (), ws + list(extra), big=6); bands(m, F, 0, F.L, corners=corners)
    if m.lod == 0:
        q = Q(m, F)
        for u in us:      # flat brick arch with a stone key over each window
            for r in rows: q.box(B, u - w / 2 - .14, u + w / 2 + .14, r[1] + .02, r[1] + .3, .05, 0, 'flrtb')
        q.flush()
    return F
def arcs(m, F, slot, u, v, r0, r1, d, n=9, wedge=False, a0=0.0, a1=math.pi):
    """arch ring on a wall; wedge = separate rough stones"""
    if m.lod > 1: return
    n = n if m.lod == 0 else 5; t = np.linspace(a0, a1, n + 1)
    with m.open_ok():
        for i, (a, b) in enumerate(zip(t, t[1:])):
            g = .025 if wedge and m.lod == 0 else 0; k = d * (1 + (.35 * (i % 2) if wedge else 0)); m.relief(slot, F, np.array([(u + r * math.cos(x), v + r * math.sin(x)) for r, x in ((r0, b - g), (r0, a + g), (r1, a + g), (r1, b - g))][::-1]), k)

def centre_west(m):
    lod = m.lod; F = WallFrame((XC, ZC0), (XC, ZC1)); L = F.L; c = L / 2; top = 17.1; gs = (c - 7.05, c, c + 7.05); hw = 3.0; FL = 1.9; SP = 2.7
    ws, trip = [], []
    for g in gs:
        p, w = (2.05, 1.5) if g == c else (1.52, 1.16)
        for k in (-1, 0, 1):
            ws += [W(g + k * p, w, *(r if g != c or r[0] > 9 else (8.55, 10.6)), head='round', grid=(1, 1), fw=.1, sill=None, rv=.22) for r in ((7.8, 10.5), (12.2, 14.7))]
            trip += [(g + k * p, (10.6 if g == c else 10.5) - w / 2, w / 2), (g + k * p, 14.7 - w / 2, w / 2)]
            if g != c: ws.append(W(g + k * 1.42, 1.0, 3.3, 5.85, head='round', grid=(1, 1), fw=.09, sill=None, rv=.3, blind=.2))
    if lod == 2: ws = [W(g, 4.2, a, b) for g in gs for a, b in ((7.8, 10.3), (12.2, 14.5))]
    if lod < 3: ws.append(W(c, hw * 2, -.3, SP + hw, head='round', rail=False, fw=0, sill=None, rv=2.6, glass=OK, blind=0, rvs=ST, lit=0))
    gwall(m, F.p0, F.p1, BOT, top, B, [(0, L, BOT, 6.05, RK), (c - 4.9, c + 4.9, 6.05, 8.5, ST)], ws, big=5)
    for z, p, r in ((ZC0, (XR + 0, ZC0), (XC, ZC0)), (ZC1, (XC, ZC1), (XR, ZC1))): gwall(m, p, r, BOT, top, B, [(0, 9, BOT, 6.05, RK)])
    q = Q(m, F)
    if lod < 3:
        q.box(ST, 0, c - 4.2, 7.55, 7.78, .1); q.box(ST, c + 4.2, L, 7.55, 7.78, .1); q.box(ST, 0, L, 11.98, 12.18, .1); q.box(B, 0, L, 16.1, 16.4, .16, 0, 'fb'); q.box(B, 0, L, 16.4, 16.75, .34, 0, 'fb'); q.box(IR, -.2, L + .2, 16.75, top, .62, 0, 'flrb')
        q.box(ST, c - 4.35, c + 4.35, 6.85, 8.35, .3); q.box(ST, c - 4.45, c + 4.45, 6.72, 6.87, .42); q.box(ST, c - 4.5, c + 4.5, 8.35, 8.55, .46)
    if lod == 0:
        # rock-faced courses: blocks that stand out by different amounts
        for i in range(int(math.floor(BOT / .58)), 11):
            y = -.35 + i * .58
            for a, b in ((0, c - 4.15), (c + 4.15, L)):
                u = a + (.0 if i % 2 else -.45)
                while u < b - .1:
                    e = min(b, u + .75 + .5 * float(m.rng.random())); x0 = max(a, u)
                    if e - x0 > .2 and not (3.1 < y + .56 and any(abs((x0 + e) / 2 - g) < 2.35 for g in (gs[0], gs[2])) and y > 2.7): q.box(RK, x0 + .02, e - .02, y + .02, y + .56, .06 + .09 * float(m.rng.random()), 0, 'flrtb')
                    u = e
        for g in (gs[0], gs[2]):
            q.box(ST, g - 2.35, g + 2.35, 3.08, 3.3, .18)
            for k in (-.5, .5): q.box(ST, g + k * 1.42 - .24, g + k * 1.42 + .24, 5.05, 5.35, .22); p = F.P(g + k * 1.42, 0, -.12); m.lathe(ST, [(.17, 3.3), (.17, 3.42), (.11, 3.5), (.1, 4.8), (.2, 5.06)], centre=(p[0], 0, p[2]), segs=8)
            for k in (-1, 0, 1): arcs(m, F, RK, g + k * 1.42, 5.35, .55, .71 if 0 else .98, .16, 7, True, *(((.76, math.pi) if k == -1 else (0, math.pi - .76) if k == 1 else (.76, math.pi - .76))))
        q.box(B, 0, .9, 6.1, 15.9, .1, 0, 'flr'); q.box(B, L - .9, L, 6.1, 15.9, .1, 0, 'flr')
        for a in (c - 3.75, c + 3.75): q.box(B, a - .3, a + .3, 8.6, 15.9, .1, 0, 'flr')
        dentils(m, F, B, 0, L, 15.85, 16.1, 0, .15, .5, .24); dentils(m, F, ST, c - 4.3, c + 4.3, 8.2, 8.35, .3, .4, .22, .11)
        G = WallFrame(F.P(0, 0, -.3)[[0, 2]], F.P(L, 0, -.3)[[0, 2]]); text(m, G, 'WILLIAM ALBERT NOYES', c, 7.62, .42, TB, d=.012, ao=.2, weight=.2, width=6.0); text(m, G, 'LABORATORY OF CHEMISTRY', c, 7.02, .42, TB, d=.012, ao=.2, weight=.2, width=6.9)
    q.flush()
    if lod < 2:
        for u, v, r in trip: arcs(m, F, B, u, v, r + .04, r + .3, .09, 8)
        for a, b, d in ((hw + .02, hw + .34, .1), (hw + .34, hw + .72, .22), (hw + .72, hw + 1.05, .32)): arcs(m, F, ST, c, SP, a, b, d, 20)
        for s in (-1, 1):
            q = Q(m, F); q.box(ST, *sorted((c + s * hw, c + s * (hw + 1.15))), 2.45, 2.7, .4); q.box(ST, *sorted((c + s * (hw + .04), c + s * (hw + 1.1))), BOT, 2.45, .3); q.flush()
            p = F.P(c + s * 4.75, 0, -.3); m.lathe(ST, [(0, 5.2), (.3, 5.35), (.52, 5.65), (.52, 5.95), (.47, 6.0), (.47, 8.5), (.53, 8.55), (.53, 8.95), (.38, 9.2), (0, 9.32)] if lod == 0 else [(.5, 5.5), (.5, 9.1), (0, 9.3)], centre=(p[0], 0, p[2]), segs=16 if lod == 0 else 6)
        # wooden doors and side lights at the back of the arch, granite steps with black rails
        d = -2.58; q = Q(m, F); g = T.at(F, c, 2.7) - .02; q.box(ST, c - hw, c + hw, g, FL, -.6, -2.6, 'ft')
        for a, b, v0, v1, k in ((c - 1.05, c - .08, FL + .75, 3.95, .85), (c + .08, c + 1.05, FL + .75, 3.95, .85), (c - 2.55, c - 1.5, FL + .8, 3.95, .7), (c + 1.5, c + 2.55, FL + .8, 3.95, .7), (c - 1.35, c + 1.35, 4.4, 5.2, .4)): q.rect('glass', a, b, v0, v1, .03 + d, .9, k); q.box(OK, a - .1, b + .1, v0 - .1, v0, d + .1, d); q.box(OK, a - .1, b + .1, v1, v1 + .1, d + .1, d); q.box(OK, a - .1, a, v0, v1, d + .1, d); q.box(OK, b, b + .1, v0, v1, d + .1, d)
        for u in (c - 1.28, c + 1.28): q.box(OK, u - .12, u + .12, FL, 5.25, d + .2, d)
        q.box(OK, c - 2.9, c + 2.9, 4.08, 4.3, d + .2, d); q.box('lamp', c - .18, c + .18, 5.3, 5.5, d + 1.4, d + 1.04)
        n = 10 if lod == 0 else 3; r = (FL - g) / n
        for i in range(n): w = hw - .02 if i < 5 * n / 10 else hw + .45; f = -.6 + (i + 1) * 3.2 / n; q.box(ST, c - w, c + w, FL - r * (i + 1) - .02, FL - r * i - (r if i == 0 else 0) * 0, f, -.7 if w < hw else .25, 'flrt')
        q.flush()
        if lod == 0:
            for s in (-1, 1):
                a, b = F.P(c + s * 1.75, FL + .95, .5), F.P(c + s * 1.75, g + 1.0, -2.7); m.beam(IR, a, b, .06); m.beam(IR, a - np.array([0, .45, 0]), b - np.array([0, .45, 0]), .04); [m.beam(IR, x, x - np.array([0, .95, 0]), .06) for x in (a, (a + b) / 2, b)]
    # pale urns on pedestals at the path (photographs)
    if lod < 2:
        for s in (-1, 1):
            p = F.P(c + s * 5.4, 0, -8.2); g = T(p[0], p[2])
            m.box(ST, p[0] - .55, g - .3, p[2] - .55, p[0] + .55, g + .25, p[2] + .55, faces='xXzZY'); m.box(ST, p[0] - .43, g + .25, p[2] - .43, p[0] + .43, g + 1.15, p[2] + .43, faces='xXzZY'); m.box(ST, p[0] - .52, g + 1.15, p[2] - .52, p[0] + .52, g + 1.27, p[2] + .52, faces='xXzZyY')
            m.lathe(ST, [(.3, g + 1.27), (.2, g + 1.38), (.18, g + 1.45), (.36, g + 1.6), (.5, g + 1.85), (.46, g + 2.05), (.58, g + 2.15), (.5, g + 2.18), (0, g + 2.05)], centre=(p[0], 0, p[2]), segs=16 if lod == 0 else 6)

def centre_east(m):
    lod = m.lod; F = WallFrame((XE, 9.5), (XE, -11.5)); L = F.L; c = L / 2; top = 18.7; bays = (c - 6.3, c, c + 6.3); ws = [sash(b + k * 1.36, r, 1.26, blind=.7) for b in bays for k in (-1, 0, 1) for r in ROWS] if lod < 2 else [sash(b, r, 4.0) for b in bays for r in ROWS]
    ws += [W(b + k * 1.2, 1.0, 16.35, 17.75, grid=(1, 1), fw=.08, sill=None, rv=.12) for b in bays for k in (-1.5, -.5, .5, 1.5)] if lod < 2 else [W(c, 17, 16.35, 17.75)]
    if lod == 0: ws += [W(u, 1.2, -.1, 1.3, sill=None, rv=.2, fw=.08) for u in (1.6, 3.9, 6.2, L - 6.2, L - 3.9, L - 1.6)]
    gwall(m, F.p0, F.p1, BOT, top, B, [(0, L, 15.6, top, TB)], ws, big=6)
    for p, r in (((XE, -11.5), (XQ, -11.5)), ((XQ, 9.5), (XE, 9.5))): gwall(m, p, r, BOT, top, B, [(0, 9, 15.6, top, TB)])
    if lod > 1: return
    q = Q(m, F)
    for a, b, d in ((2.45, 2.7, .1), (7.0, 7.2, .08), (11.38, 11.55, .08), (15.5, 15.75, .14), (15.75, 15.9, .22)): q.box(ST if a < 15 else TB, 0, L, a, b, d)
    q.box(B, 0, L, 5.9, 6.3, .16)
    for u in (.45, c - 3.15, c + 3.15, L - .45): q.box(B, u - .42, u + .42, 6.3, 15.5, .1, 0, 'flr')
    # stone doorway with a balustrade
    ge = T.at(F, c, 1.5); q.box(ST, c - 3.1, c + 3.1, BOT, 3.0, .5, 0, 'flr'); q.box(ST, c - 3.3, c + 3.3, 3.0, 3.3, .78); q.box(ST, c - 3.0, c + 3.0, 2.6, 2.75, .58)
    q.rect(WH, c - 1.2, c + 1.2, ge, 1.5, .52)
    for a, b in ((c - 1.1, c - .05), (c + .05, c + 1.1)): q.rect('glass', a + .12, b - .12, -.1, 1.3, .54, .8, .6)
    for s in (-1, 1): q.box(ST, c + s * 1.65 - .3, c + s * 1.65 + .3, BOT, 1.75, .72, .5, 'flr'); q.box(ST, c + s * 2.7 - .32, c + s * 2.7 + .32, BOT, 2.6, .66, .5, 'flr'); q.box(ST, c + s * 2.95 - .25, c + s * 2.95 + .25, 3.3, 4.15, .74, .3, 'flrtk'); q.box('lamp', c + s * 2.7 - .1, c + s * 2.7 + .1, .7, 1.1, .8, .66)
    q.box(ST, c - 2.0, c + 2.0, 1.7, 1.95, .8, .5); q.flush(); rail(m, F, ST, c - 2.7, c + 2.7, 3.3, .8, .55, 'baluster', .3); G = WallFrame(F.P(0, 0, -.5)[[0, 2]], F.P(L, 0, -.5)[[0, 2]]); text(m, G, 'CHEMISTRY', c, 2.08, .4, TB, d=.012, ao=.2)

def walls(m):
    lod = m.lod; four = lambda L: list(L / 2 + np.array([-4.95, -1.75, 1.75, 4.95])); rec = lambda L: list(L / 2 + np.array([-3.2, -1.1, 1.1, 3.2])); e = .72
    for a, b in ((ZN, ZA), (ZB, ZS)): L = b - a; wall(m, (XW, a), (XW, b), four(L), corners=(e, L - e))
    for a, b in ((ZA, ZC0), (ZC1, ZB)): wall(m, (XR, a), (XR, b), rec(b - a))
    for z, s in ((ZA, 1), (ZB, -1)): p, r = (XR, z), (XW, z); wall(m, *((p, r) if s < 0 else (r, p)), [])
    L = XE - XW; us = list(np.linspace(2.5, L - 2.5, 14)); door = L / 2 + (us[1] - us[0]) / 2 * 0
    N = wall(m, (XE, ZN), (XW, ZN), us, corners=(e, L - e)); S = wall(m, (XW, ZS), (XE, ZS), us, corners=(e, L - e))
    if lod < 2:        # side entrance on the south side: stone surround with the name
        F, c = S, (us[6] + us[7]) / 2; q = Q(m, F); q.box(ST, c - 1.6, c + 1.6, BOT, 3.6, .3, 0, 'flr'); q.box(ST, c - 1.85, c + 1.85, 3.6, 3.95, .6); q.rect(OK, c - 1.0, c + 1.0, -.15, 2.3, .32); q.rect('glass', c - .8, c - .1, .8, 2.1, .34, .8, .6); q.rect('glass', c + .1, c + .8, .8, 2.1, .34, .8, .6)
        for s in (-1, 1): q.box(ST, c + s * 1.3 - .22, c + s * 1.3 + .22, -.3, 2.75, .46, .3, 'flr')
        q.box(ST, c - 1.6, c + 1.6, 2.65, 2.8, .5, .3); q.flush(); G = WallFrame(F.P(0, 0, -.3)[[0, 2]], F.P(L, 0, -.3)[[0, 2]]); text(m, G, 'NOYES LABORATORY', c, 3.02, .32, TB, d=.012, ao=.3, width=2.8); T.stairs(m, F, ST, c - 1.5, c + 1.5, -.15, .32, d0=1.1, cheek=.3)
    for a, b in ((-18.9, ZN), (ZS, ZD)): wall(m, (XE, max(a, b)), (XE, min(a, b)), four(abs(a - b)), corners=(e, abs(a - b) - e))
    for a, b in ((-11.5, -18.9), (ZD, 9.5)): wall(m, (XQ, a), (XQ, b), rec(a - b) if a - b > 8 else [1.2, 3.7, 6.2])
    wall(m, (XQ, -18.9), (XE, -18.9), []); wall(m, (XE, ZD), (XQ, ZD), [])
    # courtyard of white enamelled brick
    r = rect_ring(CW, CN, CE, CS)[::-1]
    for i in range(4):
        a, b = r[i], r[(i + 1) % 4]; L = float(np.linalg.norm(np.subtract(b, a))); t = 18.5 if a[0] == b[0] == CE else 15.5; n = 5 if L < 25 else 10; gwall(m, a, b, -.5, t, WH if lod < 3 else B, (), [W(u, 1.2, *q_, fw=.08, sill=None, blind=0) for u in np.linspace(2, L - 2, n) for q_ in ROWS[1:]] if lod < 2 else (), big=9)

def roofs(m):
    lod = m.lod; o = .6; P = lambda x, y, z: (x, y, z); f = IR if lod < 2 else None; ye = TOP - .1
    yw = lambda x: ye + (YR - ye) * (x - XR) / (RW - XR)
    roof(m, SL, [P(XR - o, yw(XR - o), ZA - 2), P(XR - o, yw(XR - o), ZB + 2), P(RW, YR, RS), P(RW, YR, RN)]); ko = o * (YR - ye) / (XQ - RE); roof(m, SL, [P(XQ + o, ye - ko, ZD + 2), P(XQ + o, ye - ko, -21), P(RE, YR, RN), P(RE, YR, RS)])
    for a, b, rc in ((ZN, ZA, RN), (ZB, ZS, RS)): gable_roof(m, SL, XW, XE, a, b, ye, YR, axis='x', rc=rc, over=o, hip=(8.6, 8.6), fascia=f, thick=.16)
    for a, b, x in ((ZA, ZC0, XR), (ZC1, ZB, XR)):
        if lod < 2: m.poly(IR, [(x - o, ye - .55, a), (x - o, ye - .55, b), (x - o, ye - .28, b), (x - o, ye - .28, a)], normal=(-1, 0, 0))
    for a, b in ((-18.9, -11.5), (9.5, ZD)):
        if lod < 2: m.poly(IR, [(XQ + o, ye - .62, a), (XQ + o, ye - .62, b), (XQ + o, ye - .3, b), (XQ + o, ye - .3, a)], normal=(1, 0, 0))
    roof(m, SL, [(RW, YR, RN), (RW, YR, RS), (CW, 15.5, CS), (CW, 15.5, CN)])
    for z, c in ((RN, CN), (RS, CS)): roof(m, SL, [(RW, YR, z), (RE, YR, z), (CW, 15.5, c)]); roof(m, SL, [(RE, YR, z), (CE, 18.5, c), (CW, 15.5, c)]); m.poly(WH, [(CW, 15.5, c), (CE, 15.5, c), (CE, 18.5, c)], normal=(0, 0, 1 if c < 0 else -1))
    roof(m, SL, [(RE, YR, RN), (RE, YR, RS), (CE, 18.5, CS), (CE, 18.5, CN)])
    gable_roof(m, SL, XC, -8.5, ZC0, ZC1, 17.1, 21.9, axis='x', over=.75, hip=(9.0, 0), fascia=f, thick=.16, gable=B)
    gable_roof(m, SL, 13.5, XE, -11.5, 9.5, 18.7, 23.6, axis='x', over=.9, hip=(8, 8), fascia=f, thick=.2)
    if lod < 3: m.box(TB, 13.6, 17, -11.4, 14, 18.7, 9.4, faces='x')
    # lecture amphitheatre in the court (lidar), lift towers, chimneys in rows, vents
    m.lathe(B, [(8.3, -.4), (8.3, 10.0)], centre=(-1.2, 0, .5), segs=8); m.lathe(SL, [(8.8, 9.9), (2.2, 15.2), (2.2, 16.0), (0, 16.6)], centre=(-1.2, 0, .5), segs=8)
    for x, z, y in ((20, -13.4, 22.6), (20, 12, 22.6), (-9, 25, 24.2)): m.box(B, x - 1.7, 15.5, z - 1.7, x + 1.7, y, z + 1.7, faces='xXzZY', slots={'Y': 'roof_flat'})
    if lod < 3:
        for x in np.linspace(XW + 3.6, XE - 3.6, 11):
            for z in (ZN + 1.0, ZS - 1.0): stack(m, B, float(x), z, 15.0, 17.7, 1.0, .62) if lod < 2 else m.box(B, x - .5, 15, z - .3, x + .5, 17.7, z + .3, faces='xXzZY')
        for z in (ZN + 3.0, ZN + 6.6, ZN + 10.2, ZS - 3.0, ZS - 6.6, ZS - 10.2): stack(m, B, XW + 1.0, z, 15.0, 17.6, .62, 1.0) if lod < 2 else m.box(B, XW + .7, 15, z - .5, XW + 1.3, 17.6, z + .5, faces='xXzZY')
        for z in (ZN + 3, ZN + 8, ZS - 3, ZS - 8) if lod < 2 else (): stack(m, B, XE - 1.0, z, 15.0, 17.6, .62, 1.0)
        for x, z, y, r in ((2, 28, 24.5, .55), (8, 26, 22.5, .22), (16, -25, 22, .25), (-4, -27, 21.6, .2), (24, 3, 25.2, .25), (24, -5, 25, .2)) if lod < 2 else (): m.lathe('roof_flat', [(r, 17.5), (r, y), (r * .8, y)], centre=(x, 0, z), segs=10 if lod == 0 else 5)

def build(lod):
    m = Model('noyes', lod=lod, seed=5)
    with m.part('walls'): walls(m)
    with m.part('west'): centre_west(m)
    with m.part('east'): centre_east(m)
    with m.part('roofs'): roofs(m)
    return m

if __name__ == '__main__':
    info = site.info(); A = np.array(site.anchor); w = lambda pts: [round(float(v), 2) for p in pts for v in np.array(p) + A]; c = (ZC0 + ZC1) / 2
    info['circles'] = [[*w([(XC - 8.2, c + s * 5.4)]), .6] for s in (-1, 1)]; info['collideLines'] = [w([(XC, c + s * 3.45), (XC - 2.6, c + s * 3.45)]) for s in (-1, 1)]
    fl = [{'pos': [XC + 1.4, 5.2, c], 'aim': [XC + .6, .6, c], 'power': .8, 'cone': 80}] + [{'pos': [XC - 6.5, .9, c + s * 5], 'aim': [XC, 8, c + s * 4.5], 'power': .5, 'cone': 45} for s in (-1, 1)] + [{'pos': [XE + 3, 2.6, -1], 'aim': [XE, 0, -1], 'power': .5, 'cone': 70}]
    finish('noyes', build, info, dict(name='Noyes Laboratory', lod=[110, 360, 3500], skip=['Noyes Laboratory'], flood=fl, views=((250, 20), (290, 25), (70, 30), (200, 55))), '--dry' not in sys.argv)
