"""Siebel Center for Computer Science (Bohlin Cywinski Jackson, 2004). See siebel.md. Run on the M2."""
from quadc_lib import *
BR, ST, CU, RF, AL, SL, RD, FL = 'brick_orange', 'limestone_pale', 'copper_sheet', 'zinc', 'alu_panel', 'steel', 'paint_red', 'roof_flat'
YF = -5.0
WX, WE, WN, WS = -58.4, -39.9, -36.9, 28.3; SX, SN, SS = 46.9, 7.2, 26.8          # west wing, south wing
F1, F3, EV = 5.0, 15.2, 20.3

def win(u, v, w=1.45, h=1.85): return W(u, v, w, h, cols=2, hb=[.72], frame='alu_panel', fw=.07, bar=.05, depth=.22, sill=ST, sill_h=.1, sill_out=.07, lit=.38)
def brick_side(m, p0, p1, pitch=3.2, top=EV - .35, f3=F3, base=True):
    """Stone ground storey, two brick storeys with square windows, a glazed top storey under the eaves."""
    L = float(np.hypot(p1[0] - p0[0], p1[1] - p0[1])); us = bays(L, max(1, int(round(L / pitch))), .4)
    F = face(m, ST, p0, p1, YF, F1, [win(u, 1.3) for u in us] if base else ()); face(m, BR, p0, p1, F1, f3, [win(u, v) for u in us for v in (6.35, f3 - 4.05)])
    curtain(m, p0, p1, [0] + [u + pitch / 2 for u in us[:-1]] + [L] if m.lod else grid(0, L, L / (2 * len(us))), [f3 + .35, f3 + 1.5, top], AL, md=.1, lit=.5)
    if m.lod < 2: bx(m, ST, F, 0, L, F1 - .2, F1, 0, .08); bx(m, AL, F, 0, L, f3, f3 + .35, 0, .14); [bx(m, SL, F, u - .05, u + .05, top - 1.0, top, 0, .9, 'FBLR') for u in us]
    return F
def glazed(m, p0, p1, y0, y1, step=1.6, rise=1.25, lit=.55, fins=.34):
    L = float(np.hypot(p1[0] - p0[0], p1[1] - p0[1])); vs = grid(y0, y1, rise)
    F = curtain(m, p0, p1, grid(0, L, step), vs, AL, mw=.06, md=.12, lit=lit, sun=fins if m.lod == 0 else 0, sun_v=vs[1::1])
    if m.lod < 2: [bx(m, AL, F, 0, L, v, v + .45, 0, .16, 'FTB') for v in (9.9, 14.7) if y0 + 1 < v < y1 - 1]
    return F
def panels(m, p0, p1, y0, y1, slot=AL):
    F = face(m, slot, p0, p1, y0, y1)
    if m.lod == 0:
        for v in grid(y0, y1, 1.25)[1:-1]: bx(m, SL, F, 0, F.L, v - .012, v + .012, 0, .008, 'F')
        for u in grid(0, F.L, 1.6)[1:-1]: bx(m, SL, F, u - .012, u + .012, y0, y1, 0, .008, 'F')
    return F
def P2(r): return [tuple(p) for p in r]

def tower(m, r, up, slit, wide=2.0):
    """Limestone stair tower with a lit slit, a glazed lantern and a dark tilted roof that flies out. up = outward direction the roof rises to; slit = index of the edge that carries it."""
    r = ccw(r); n = len(r); top = 19.3
    for i in range(n):
        a, b = r[i], r[(i + 1) % n]; L = float(np.hypot(*(b - a))); w = [W(L / 2, .6, .75, 18.4, depth=.35, hb=[k / 9 for k in range(1, 9)], frame=SL, fw=.05, bar=.12, lit=1)] if i == slit else []
        F = face(m, ST, a, b, YF, top, w)
        if m.lod == 0: [bx(m, ST, F, 0, L, v, v + .03, 0, .015, 'FTB') for v in ((3.2, 6.4, 9.6, 12.8, 16.0) if i != slit else ())]
        q = offset_ring(r, -.25); curtain(m, tuple(q[i]), tuple(q[(i + 1) % n]), grid(0, float(np.hypot(*(q[(i + 1) % n] - q[i]))), 1.5), [top, 21.4], SL, mw=.09, md=.08, lit=.95)
    m.poly(ST, [(p[0], top, p[1]) for p in r], normal=(0, 1, 0)); c = r.mean(0); u = unit(np.array(up, float)); d = lambda x, z: (x - c[0]) * u[0] + (z - c[1]) * u[1]
    o = offset_ring(r, wide); slab(m, RF, RF, 'steel', o, lambda x, z: 22.35 + .085 * d(x, z), .32); m.poly(FL, [(p[0], 21.4, p[1]) for p in offset_ring(r, -.3)], normal=(0, 1, 0))

def main_wings(m):
    brick_side(m, (WX, WN), (WX, WS)); brick_side(m, (-40.0, WN), (WX, WN)); brick_side(m, (WX, WS), (-45.2, WS)); brick_side(m, (36.0, SS), (SX, SS)); brick_side(m, (SX, SS), (SX, SN))
    face(m, BR, (SX, SN), (12, SN), 17, EV - .35); face(m, AL, (WE, 7), (WE, WN), 17, EV - .3)
    # hipped standing seam roof on the L plan
    o = 1.5; y = EV; A, B, C, D, E, F = (WX - o, y, WN - o), (WX - o, y, WS + o), (SX + o, y, SS + 1.6), (SX + o, y, SN - .9), (WE + o, y, SN - .9), (WE + o, y, WN - o); R1, R2, R3 = (-49.2, 25.05, -27.6), (-49.2, 25.2, 17.8), (36.6, 25.35, 17.3)
    for q in ((A, F, R1), (A, B, R2, R1), (B, C, R3, R2), (C, D, R3), (D, E, R2, R3), (E, F, R1, R2)):
        for i in range(1, len(q) - 1): m.tri(RF, q[0], q[i], q[i + 1], normal=(0, 1, 0))
    ring = [A, B, C, D, E, F]; dn = lambda p, t: (p[0], p[1] - t, p[2])
    m.poly(SL, [dn(p, .35) for p in ring], normal=(0, -1, 0))
    for i in range(6):
        a, b = ring[i], ring[(i + 1) % 6]; e = right_of(unit(np.array([b[0] - a[0], b[2] - a[2]]))); m.poly(RF, [dn(a, .35), dn(b, .35), b, a], normal=(e[0], 0, e[1]))
    if m.lod == 0:       # seams
        for x in grid(-46, 34, 2.0): zr = 17.8 - .5 * (x + 49.2) / 85.8; m.beam(RF, (x, y + .03, SS + 1.7 + (WS - SS) * 0), (x, 25.27, zr), .05); (x < -4 or x > 18) and m.beam(RF, (x, y + .03, SN - .8), (x, 25.27, zr), .05)
        for z in grid(-26, 16, 2.0): m.beam(RF, (WX - o + .1, y + .03, z), (-49.2, 25.12, z), .05); z < 5 and m.beam(RF, (WE + o - .1, y + .03, z), (-49.2, 25.12, z), .05)
    # east strip of the west wing with a flat roof, brick toward the court, low stone terrace in front
    x = -32.9; brick_side(m, (x, SN), (x, -30.6), top=18.25, f3=14.1, base=False); m.poly(FL, [(WE - .5, 18.6, -31.5), (WE - .5, 18.6, SN + 1), (x + .7, 18.6, SN + 1), (x + .7, 18.6, -31.5)], normal=(0, 1, 0)); m.box(AL, x - .1, 18.25, -31, x + .75, 18.65, SN)
    t = [(x, -17.2), (x, SN), (-28.7, SN), (-28.7, -17.2)]; face(m, ST, (-28.7, SN), (-28.7, -17.2), YF, 4.9, [W(u, 1.0, 2.6, 2.3, cols=3, frame=AL, lit=.6) for u in bays(24.4, 6)]); face(m, ST, (-28.7, -17.2), (x, -17.2), YF, 4.9); m.poly('concrete', [(a, 4.9, b) for a, b in t], normal=(0, 1, 0))
    if m.lod == 0: rail(m, SL, (-28.9, 4.9, SN), (-28.9, 4.9, -17), 1.05, 14)

def south_strip(m):
    a, b, z = -45.1, 36.0, 33.1; zb = z - 1.0
    glazed(m, (a, z), (b, z), F1 + .3, 18.25, 1.62, 1.3); us = bays(b - a, 24, .5); face(m, ST, (a, zb), (b, zb), YF, F1 + .3, [W(u, 1.1, 2.2, 1.9, cols=2, frame=AL, lit=.4) for i, u in enumerate(us) if i not in (11, 12)] + [W((us[11] + us[12]) / 2, .1, 4.4, 3.4, 'door', depth=.5, vb=[.25, .5, .75], hb=[.72], frame=SL, bar=.1, lit=1)])
    m.poly(AL, [(a, F1 + .3, zb), (b, F1 + .3, zb), (b, F1 + .3, z), (a, F1 + .3, z)], normal=(0, -1, 0))
    for x, p0, p1 in ((a, (a, WS), (a, z)), (b, (b, z), (b, SS))): glazed(m, p0, p1, F1 + .3, 18.25, 1.5, 1.3); face(m, ST, p0, p1, YF, F1 + .3)
    slab(m, FL, RF, SL, rect(a - 1.0, 27, b + 1.0, z + 1.1), lambda x, z: 18.7, .35); curtain(m, (a, 28.0), (b, 28.0), grid(0, b - a, 2.4), [18.7, EV - .3], AL, lit=.4)
    m.box(RF, -8.6, 4.95, zb, -1.0, 5.3, z + 2.8); [m.box(SL, x - .09, YF, z + 2.4, x + .09, 4.95, z + 2.58) for x in (-8.2, -1.4)]

def court(m):
    """North court: glazed south wing, the glass hall on concrete columns, the copper drum above it."""
    glazed(m, (-4.9, SN), (-32.9, SN), -.2, EV - .35, 1.6, 1.25, .6); face(m, ST, (-4.9, SN + .02), (-32.9, SN + .02), YF, -.2)
    lo = [(-19.0, 7.1), (-19.1, 6.0), (-5.8, 1.9), (-4.9, 4.9), (-4.9, 7.1)]        # low glazed passage
    for i in range(1, 3): glazed(m, lo[(i + 1) % 5], lo[i], -.4, 4.9, 1.5, 1.3, .8, 0)
    face(m, ST, lo[2], lo[1], YF, -.4); m.poly(FL, [(x, 5.2, z) for x, z in lo], normal=(0, 1, 0)); F = WallFrame(lo[2], lo[1], 0.0); bx(m, RF, F, -.4, F.L + .4, 4.9, 5.2, 0, .5, 'FTBLR')
    A, B = (12.4, -.2), (-4.9, 4.9); F = WallFrame(A, B, 0.0); L = F.L; q = lambda u, d: (F.P(u, 0, d)[0], F.P(u, 0, d)[2])
    glazed(m, A, B, 5.0, 14.2, 1.5, 1.15, .95, 0); glazed(m, q(0, 2.6), q(L, 2.6), YF, 4.5, 1.5, 1.4, .95, 0); face(m, ST, q(L, 2.6), B, YF, 4.5)     # end wall of the recess
    m.poly(AL, [F.P(0, 4.5, 0), F.P(L, 4.5, 0), F.P(L, 4.5, 2.6), F.P(0, 4.5, 2.6)], normal=(0, -1, 0)); bx(m, AL, F, -.1, L + .1, 4.45, 5.05, 0, .28, 'FTBLR')
    glazed(m, B, (-4.9, SN), 5.0, 14.2, 1.3, 1.15, .9, 0)
    if m.lod < 2:
        for u in grid(.8, L - .8, L / 3.6): bx(m, RD, F, u - .13, u + .13, 5.05, 14.0, 0, .16, 'FLR'); p = F.P(u, 0, .7); m.lathe('concrete', [(.42, YF), (.42, 4.45)], centre=(p[0], 0, p[2]), segs=14 if m.lod == 0 else 8)
        bx(m, RD, F, 0, L, 14.0, 14.35, 0, .3, 'FTB')
    r = [A, B, (-4.9, 9), (12.4, 9)]; m.poly(FL, [(x, 14.6, z) for x, z in r], normal=(0, 1, 0)); bx(m, RF, F, -.5, L + .5, 14.3, 14.65, 0, .8, 'FTBLR')
    # drum: an ellipse turned a little, sheathed in green copper with narrow lights set at random heights
    c = (6.3, 8.0); n = (40, 20, 12, 10)[m.lod]; rg = ccw(ellipse_ring(c[0], c[1], 10.2, 4.9, n, 0)); a = math.radians(14); R = np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]); rg = (rg - c) @ R.T + c
    V = [(p[0], y, p[1]) for y in (14.0, 25.75) for p in rg]; m.mesh(CU, V, [t for i in range(n) for t in ((i, (i + 1) % n, n + (i + 1) % n), (i, n + (i + 1) % n, n + i))], crease=40, out_of=(c[0], 20, c[1])); m.poly(FL, [(p[0], 25.4, p[1]) for p in rg], normal=(0, 1, 0)); m.sweep(CU, rect_section(-.12, .1, 0, .22), [tuple(p) for p in rg], closed=True, y=25.65)
    if m.lod < 2:
        for i in range(n):
            p0, p1 = rg[i], rg[(i + 1) % n]; G = WallFrame(p0, p1, 0.0)
            if m.lod == 0:
                for u in grid(0, G.L, .62)[:-1]: bx(m, CU, G, u, u + .045, 14.6, 25.65, 0, .06, 'FLR')
        mid = [i for i in range(n) if WallFrame(rg[i], rg[(i + 1) % n], 0.0).n[2] < -.75]
        for k, (f, v, h) in enumerate(((.12, 19.6, 2.6), (.27, 17.4, 2.2), (.4, 20.6, 2.2), (.55, 18.2, 2.6), (.7, 21.0, 1.6), (.84, 19.0, 2.4))):
            i = mid[int(f * len(mid))]; G = WallFrame(rg[i], rg[(i + 1) % n], 0.0); u = G.L * .5; bx(m, SL, G, u - .24, u + .24, v - .05, v + h + .05, 0, .075); m.poly('glass', [G.P(u - .18, v, -.085), G.P(u + .18, v, -.085), G.P(u + .18, v + h, -.085), G.P(u - .18, v + h, -.085)], normal=G.n, lit=pane(m, 1))

SAW = [((12.4, -.3), (28.6, -8.4)), ((29.3, -5.9), (35.8, -8.6)), ((36.5, -6.0), (43.4, -7.2))]
def saw(m):
    """Three glass bays that step like saw teeth, each with a light metal cheek on its east end."""
    for (a, b) in SAW: glazed(m, b, a, 4.6, 19.1, 1.6, 1.2, .55)
    nxt = [SAW[1][0], SAW[2][0], (44.4, -1.6)]
    for (a, b), c in zip(SAW, nxt): panels(m, c, b, 4.6, 19.1)
    r = [SAW[0][0], SAW[0][1], SAW[1][0], SAW[1][1], SAW[2][0], SAW[2][1], (44.4, -1.6), (44.4, SN), (12.4, SN)]; m.poly(FL, [(x, 19.0, z) for x, z in r], normal=(0, 1, 0))
    curtain(m, SAW[0][0], (12.4, SN), [0, 2.5, 5, 7.5], [14.6, 16.8, 19.1], AL, lit=.5); face(m, BR, (44.6, SN), (44.6, 4.0), YF, 20)

def lecture(m):
    """Low brick lecture wing with a roof terrace, an outside stair along its slanted wall, entrance court with a steel pergola."""
    a, b = np.array([8.0, -11.7]), np.array([31.7, -24.3]); t = unit(b - a); out = np.array([t[1], -t[0]]); inn = -out * 2.5; a2, b2 = a + inn, b + inn
    H, H2 = 5.2, 8.6
    body = [tuple(a2), (9.8, -6.0), (11.4, -6.1), (12.4, -.2), (46.7, -.8), (46.6, -17.5), (43.2, -17.5), (43.2, -12.7), (37.6, -12.6), tuple(b2 + t * .0), ]
    face(m, BR, b2, a2, YF, H + 1.0); face(m, BR, a2, (9.8, -6.0), YF, H + 1.0); face(m, BR, (9.8, -6.0), (11.4, -6.1), YF, H); glazed(m, (11.4, -6.1), (12.4, -.2), YF, H, 1.5, 1.3, .8, 0)
    m.poly('concrete', [(x, H, z) for x, z in body], normal=(0, 1, 0))
    # raised end toward the entrance court
    e0, e1 = b2, np.array([37.6, -12.6]); d = unit(e1 - e0); w = np.array([-d[1], d[0]]); w = w if w[0] < 0 else -w; k = [tuple(e1), tuple(e0), tuple(e0 + w * 4.8), tuple(e1 + w * 4.8)]
    for p, q in edges(k): face(m, BR, p, q, H - 2 if p[0] < 30 and q[0] < 33.5 else YF, H2)
    m.poly('concrete', [(x, H2, z) for x, z in k], normal=(0, 1, 0))
    # entrance recess
    face(m, BR, (43.2, -12.7), (37.6, -12.6), YF, H + .9, [W(2.8, .02, 4.6, 2.9, 'door', depth=.7, vb=[.2, .4, .6, .8], hb=[.74], frame=SL, fw=.09, bar=.09, lit=1)]); face(m, BR, (43.2, -17.5), (43.2, -12.7), YF, H + .9); face(m, ST, (46.6, -17.5), (43.2, -17.5), YF, H); F = face(m, ST, (46.7, -.8), (46.6, -17.5), YF, 3.4, [W(u, 1.2, 1.0, 1.5, frame=SL, depth=.3) for u in (4, 7, 10, 13)]); face(m, BR, (46.68, -.8), (46.58, -17.5), 3.4, H + .9)
    # outside stair: from the lawn at the west up to the terrace
    if m.lod < 3:
        n = 28 if m.lod == 0 else 6; L = float(np.linalg.norm(b - a)); s0, s1, y0, y1 = 3.0, 14.5, -.6, H; pt = lambda s, o: a2 + t * s + out * o
        for i in range(n):
            u0, u1 = s0 + (s1 - s0) * i / n, s0 + (s1 - s0) * (i + 1) / n; y = y0 + (y1 - y0) * (i + 1) / n; q = [pt(u0, 0), pt(u1, 0), pt(u1, 1.7), pt(u0, 1.7)]; m.poly('concrete', [(p[0], y, p[1]) for p in q], normal=(0, 1, 0)); m.poly('concrete', [(q[0][0], y - (y1 - y0) / n, q[0][1]), (q[3][0], y - (y1 - y0) / n, q[3][1]), (q[3][0], y, q[3][1]), (q[0][0], y, q[0][1])], normal=(-t[0], 0, -t[1]))
        p0, p1, p2 = pt(s0, 1.7), pt(s1, 1.7), pt(L, 1.7); m.poly(BR, [(p0[0], YF, p0[1]), (p2[0], YF, p2[1]), (p2[0], y1, p2[1]), (p1[0], y1, p1[1]), (p0[0], y0, p0[1])], normal=(out[0], 0, out[1]))
        q = [pt(s1, 0), pt(L, 0), pt(L, 1.7), pt(s1, 1.7)]; m.poly('concrete', [(p[0], y1, p[1]) for p in q], normal=(0, 1, 0)); face(m, BR, tuple(pt(L, 0)), tuple(pt(L, 1.7)), YF, y1)
        if m.lod == 0: rail(m, SL, (p0[0], y0, p0[1]), (p1[0], y1, p1[1]), 1.0, 9); rail(m, SL, (p1[0], y1, p1[1]), (p2[0], y1, p2[1]), 1.0, 9)
    # long limestone wall along Goodwin Avenue with the name of the building
    m.box(ST, 46.3, YF, -38.0, 47.1, 4.3, -17.5)
    if m.lod < 2:
        F = WallFrame((47.1, -17.5), (47.1, -38.0), 0.0); [bx(m, 'glass', F, u, u + .8, 1.6, 3.0, 0, .02, 'F') for u in (5.2, 6.4)]
        if m.lod == 0: m.lettering(SL, 'SIEBEL CENTER FOR COMPUTER SCIENCE', (47.1, 2.6, -31.6), (1, 0), height=.36, depth=.04, weight=.15); [bx(m, ST, F, 0, F.L, v, v + .03, 0, .012, 'FTB') for v in (1.0, 2.2, 3.4)]
        # pergola
        posts = [np.array([35.6, -15.8]) + np.array([.1, -4.1]) * i for i in range(5)]
        for p in posts:
            for s in (-.22, .22): m.box(AL, p[0] + s - .08, YF, p[1] - .12, p[0] + s + .08, 4.35, p[1] + .12)
            m.box(AL, p[0] - 1.0, 4.35, p[1] - .1, 46.4, 4.72, p[1] + .1)
        m.box(AL, 35.5, 4.0, -33.4, 35.8, 4.35, -13); [m.beam(AL, (36.6 + i * 1.7, 4.86, -33.4), (38.6 + i * .85, 4.86, -13.2), .12, .24) for i in range(6)]

def build(m):
    main_wings(m); south_strip(m); court(m); saw(m); lecture(m)
    # glass block and stair tower at the north end of the west wing
    g = [(-31.4, -39.7), (-24.6, -38.9), (-25.8, -30.2), (-32.9, -31.0)]
    glazed(m, g[2], g[1], F1 + .2, 18.9, 1.5, 1.2, .55); panels(m, g[1], g[0], F1 + .2, 18.9); panels(m, g[3], g[2], F1 + .2, 18.9)
    for a, b in ((g[2], g[1]), (g[1], g[0]), (g[3], g[2])): face(m, ST, a, b, YF, F1 + .2, [W(3, 1.0, .5, 2.6, frame=SL, lit=.7), W(4.1, 1.0, .5, 2.6, frame=SL, lit=.7)] if a == g[2] else ())
    m.poly(FL, [(x, 18.9, z) for x, z in g], normal=(0, 1, 0))
    tower(m, [(-31.2, -42.4), (-37.1, -43.1), (-38.2, -33.4), (-32.3, -32.7)], (.1, -1), 3 if False else _edge([(-31.2, -42.4), (-37.1, -43.1), (-38.2, -33.4), (-32.3, -32.7)], (0, -1)))
    e = [(44.6, 4.2), (51.3, 2.6), (50.3, -1.7), (43.6, -.1)]; tower(m, e, (1, -.2), _edge(e, (1, 0)))
def _edge(r, d):
    r = ccw(r); return int(np.argmax([np.dot(right_of(unit(r[(i + 1) % len(r)] - r[i])), d) for i in range(len(r))]))

pl = Place('siebel', 'Siebel Center for Computer Science', .3, (40, -15), .05)
if __name__ == '__main__':
    finish(pl, build, ['Siebel Center for Computer Science', 'Thomas M. Siebel Center for Computer Science'], [22108, 34437, 34438],
           [rect(WX, WN, -32.9, WS), rect(-45, SN, SX, SS), rect(-45.1, WS, 36, 32.1), rect(-32.9, -17.2, -28.7, SN), [(-31.4, -39.7), (-24.6, -38.9), (-25.8, -30.2), (-32.9, -31.0)], [(-31.2, -42.4), (-37.1, -43.1), (-38.2, -33.4), (-32.3, -32.7)],
            [(44.6, 4.2), (51.3, 2.6), (50.3, -1.7), (43.6, -.1)], [(9.2, -9.5), (32.9, -22.1), (37.6, -12.6), (43.2, -12.7), (43.2, -17.5), (46.6, -17.5), (46.7, SN), (-4.9, SN), (-4.9, 4.9), (12.4, -.2), (9.8, -6)], rect(46.3, -38, 47.1, -17.5), [(-19, 7.1), (-19.1, 6), (-5.8, 1.9), (-4.9, 7.1)]], lod=(130, 420, 3500))
