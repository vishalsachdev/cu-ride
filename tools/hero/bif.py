"""Business Instructional Facility (Pelli Clarke Pelli, 2008). See bif.md. Run on the M2."""
from quadc_lib import *
BR, ST, ZN, AL, WD, RW, RK = 'brick_quad_low', 'limestone_buff', 'zinc', 'alu_panel', 'wood_soffit', 'roof_white', 'limestone_rock'
YF = -2.4
NX0, NX1, NZ0, NZ1 = -28.2, 47.9, -51.2, -38.5          # north wing
WX1, WZ1 = -12.6, 1.4                                     # west wing: ridge line and south end
EX0, EX1, EZ0, EZ1 = 29.4, 49.6, -38.5, 39.4              # east wing
GZ = -15.9; AX0, AX1 = -7.6, 29.4                         # south glass of the atrium
S = .215
yN = lambda x, z: 13.45 + S * (z + 52.6); yW = lambda x, z: 13.45 + S * (x + 29.7); yE = lambda x, z: 18.75 + .23 * (51.0 - x)
yA = lambda x, z: 23.05 - 1.25 * (z + 40) / 32            # atrium roof, highest at the north

def small(u, v, h=1.65, w=1.0): return W(u, v, w, h, cols=2, hb=[.3], frame=AL, fw=.06, bar=.05, depth=.2, lit=.35)
def bay_wall(m, p0, p1, n, rows, top, y0=YF, margin=.6, ground=1.05, skip=()):
    """Brick wall of n equal bays, two windows per bay; rows = [(v of the sill, transom light?)]."""
    L = float(np.hypot(p1[0] - p0[0], p1[1] - p0[1])); us = bays(L, n, margin); w = []; dx = min(1.28, L / n * .24)
    for i, u in enumerate(us):
        if ground is not None and i not in skip: w += [small(u - dx, ground), small(u + dx, ground)]
        for k, (v, tr) in enumerate(rows):
            if k == 0 and i in skip: continue
            for s in (-1, 1): w.append(W(u + s * dx, v, 1.05, 2.6, cols=2, hb=[.3], frame=AL, fw=.06, bar=.05, depth=.2, lit=.4))
            if tr: w.append(W(u, v + 3.0, dx * 2 + 1.05, .62, cols=4, frame=AL, fw=.06, bar=.05, depth=.2, lit=.4))
    F = face(m, BR, p0, p1, y0, top, w); bw = dx + .75
    if m.lod < 2:
        for i, u in enumerate(us):
            for k, (v, tr) in enumerate(rows):
                if k == 0 and i in skip: continue
                bx(m, ST, F, u - bw, u + bw, v - .18, v, 0, .1); bx(m, ST, F, u - bw, u + bw, v + 3.62, v + 3.84, 0, .1)
            if ground is not None and i not in skip:
                for s in (-1, 1): bx(m, ST, F, u + s * dx - .62, u + s * dx + .62, ground + 1.65, ground + 1.83, 0, .07)
                bx(m, ST, F, u - bw, u + bw, ground - .14, ground, 0, .1); bx(m, ST, F, u - bw + .05, u + bw - .05, ground - .75, ground - .14, 0, .02, 'F')
    return F, us, dx
def zinc_wall(m, p0, p1, y0, y1, us, dx, v, top=None, band=True, h=1.55):
    F = face(m, ZN, p0, p1, y0, y1, [small(u + s * dx, v, h) for u in us for s in (-1, 1)], top=top)
    if m.lod < 2:
        if band: bx(m, ST, F, 0, F.L, y0 - .02, y0 + .26, 0, .16, 'FTBLR')
        if m.lod == 0 and top is None: [bx(m, ZN, F, u - .012, u + .012, y0 + .26, y1, 0, .03, 'FLR') for u in grid(0, F.L, 1.2)]
    return F

def north_west(m):
    n0 = bay_wall(m, (NX1, NZ0), (NX0, NZ0), 14, [(4.95, False)], 10.25); zinc_wall(m, (NX1, NZ0), (NX0, NZ0), 10.25, 13.6, n0[1], n0[2], 10.95)
    n1 = bay_wall(m, (NX1, -43.2), (NX1, NZ0), 1, [(4.95, False)], 10.25); L = NZ1 - NZ0
    zinc_wall(m, (NX1, NZ1), (NX1, NZ0), 10.25, 13, [L - 4.0], .0, 10.95, top=[(L, yN(0, NZ0) - .3), (0, yN(0, NZ1) - .3)]); face(m, BR, (NX1, NZ1), (NX1, -43.2), 9.4, 10.25)
    Lw = WZ1 - NZ0; w0 = bay_wall(m, (NX0, NZ0), (NX0, WZ1), 10, [(4.95, False)], 10.25); zinc_wall(m, (NX0, NZ0), (NX0, WZ1), 10.25, 13.6, w0[1], w0[2], 10.95)
    # south end of the west wing: zinc gable with a tall glazed slot, then the brick block beside the atrium
    F = face(m, ZN, (NX0, WZ1), (WX1, WZ1), 4.9, 10, [W(12.6, 5.3, 1.9, 9.2, cols=2, hb=[.2, .4, .6, .8], frame=AL, lit=.9)], top=[(WX1 - NX0, yW(WX1, 0) - .3), (0, yW(NX0, 0) - .3)]); face(m, ST, (NX0, WZ1), (WX1, WZ1), YF, 4.9)
    face(m, BR, (WX1, WZ1), (AX0, WZ1), YF, 15.3, [W(2.5, 1.0, 1.2, 1.7, cols=2, frame=AL)] ); face(m, BR, (AX0, WZ1), (AX0, GZ), YF, 15.3, [small(u, v) for u in (4, 8, 12) for v in (1.05, 5.4, 9.8)])
    parapet(m, BR, [(WX1, NZ1), (WX1, WZ1), (AX0, WZ1), (AX0, NZ1)], 15.3, 15.3, 14.9, RW, cope=ST)
    face(m, ZN, (WX1, WZ1), (WX1, NZ1), 14.9, yW(WX1, 0) - .25)
    # sheet metal roofs
    m.poly(ZN, [(x, yN(x, z), z) for x, z in ((-29.7, -52.6), (NX1 + .9, -52.6), (NX1 + .9, NZ1), (-15.6, NZ1))], normal=(0, 1, 0)); m.poly(ZN, [(x, yW(x, z), z) for x, z in ((-29.7, -52.6), (-29.7, WZ1 + .9), (WX1 + .3, WZ1 + .9), (WX1 + .3, NZ1), (-15.6, NZ1))], normal=(0, 1, 0))
    for r, f in (([(-29.7, -52.6), (NX1 + .9, -52.6)], yN), ([(-29.7, -52.6), (-29.7, WZ1 + .9)], yW), ([(NX1 + .9, -52.6), (NX1 + .9, NZ1)], yN), ([(-29.7, WZ1 + .9), (WX1 + .3, WZ1 + .9)], yW)):
        (a, b), (c, d) = r; o = (0, -1) if b == d and b < 0 else (0, 1) if b == d else (-1, 0) if a < 0 else (1, 0)
        A, B = (a, f(a, b), b), (c, f(c, d), d); lo = lambda p, t: (p[0], p[1] - t, p[2]); m.poly(ZN, [lo(A, .5), lo(B, .5), B, A], normal=(o[0], 0, o[1]))
        i = 1.5 if f is yN and o == (0, -1) or f is yW and o == (-1, 0) else .9; q = lambda p: (p[0] - o[0] * i, p[1] - .5 + (S * i if i == 1.5 else 0), p[2] - o[1] * i); m.poly(ZN, [lo(A, .5), lo(B, .5), q(B), q(A)], normal=(0, -1, 0))
    if m.lod == 0:
        for x in grid(-14, NX1, 1.6): m.beam(ZN, (x, yN(x, -52.5) + .02, -52.5), (x, yN(x, NZ1) + .02, NZ1), .04)
        for z in grid(-37, WZ1, 1.6): m.beam(ZN, (-29.6, yW(-29.6, z) + .02, z), (WX1, yW(WX1, z) + .02, z), .04)

def east(m):
    L = EZ1 + 43.0; n = 15; us = bays(L, n, .6)
    F, us, dx = bay_wall(m, (EX1, EZ1), (EX1, -43.0), n, [(5.2, True), (9.75, True)], 14.95, skip=(12, 13, 14)); zinc_wall(m, (EX1, EZ1), (EX1, EZ0), 14.95, 18.9, [u for u in us if u < EZ1 - EZ0 - 2], dx, 15.75, h=1.7)
    # buff stone entrance volume with timber doors
    a, b = -29.2, -43.1; x = EX1 + .55; Ln = a - b; bt = 9.55
    G = face(m, ST, (x, a), (x, b), YF, bt, [W(2.0, .1, 2.6, 2.9, 'door', depth=.42, cols=2, hb=[.78], frame=WD, fw=.12, bar=.3, kick=.3, lit=1)] + [W(u, 1.0, 1.05, 1.75, cols=2, hb=[.3], frame=AL, depth=.25, sill=ST) for u in (6.0, 8.1, 10.2, 12.2)] + [W(u, 5.3, 1.05, 1.75, cols=2, hb=[.3], frame=AL, depth=.25, sill=ST) for u in (2.0, 5.0, 8.1)])
    face(m, ST, (EX1, a), (x, a), YF, bt); face(m, ST, (x, b), (NX1, b), YF, bt); m.poly(ST, [(NX1, bt, b), (NX1, bt, a), (x, bt, a), (x, bt, b)], normal=(0, 1, 0)); bx(m, ST, G, 0, G.L, bt - .3, bt, 0, .12); bx(m, ZN, G, .5, 3.5, 3.15, 3.35, 0, 1.3)
    # south end
    w = bay_wall(m, (EX0, EZ1), (EX1, EZ1), 4, [(5.2, True), (9.75, True)], 14.95); Lz = EX1 - EX0 - 6.6; zinc_wall(m, (36, EZ1), (EX1, EZ1), 14.95, 18, [3.5, 9.5], 1.28, 15.75, top=[(EX1 - 36, yE(EX1, 0) - .35), (0, yE(36, 0) - .35)])
    # courtyard side: brick to the third floor, a stepped back metal storey above
    c = bay_wall(m, (EX0, GZ), (EX0, EZ1), 10, [(5.2, False), (9.75, False)], 14.95)
    if m.lod < 2: bx(m, ST, WallFrame((EX0, GZ), (EX0, EZ1), 0.0), 0, EZ1 - GZ, 14.8, 15.1, 0, .14)
    m.poly(RW, [(EX0, 14.95, EZ0), (EX0, 14.95, EZ1), (EX0 + 1.4, 14.95, EZ1), (EX0 + 1.4, 14.95, EZ0)], normal=(0, 1, 0)); zinc_wall(m, (EX0 + 1.4, EZ0), (EX0 + 1.4, EZ1), 14.95, 18.9, [u + (GZ - EZ0) for u in c[1]], 1.28, 15.75, band=False)
    face(m, ZN, (EX0 + 1.4, EZ1), (36, EZ1), 14.95, 18.9); m.poly(RW, [(EX0 + 1.1, 18.95, EZ0), (EX0 + 1.1, 18.95, EZ1 + .2), (36, 18.95, EZ1 + .2), (36, 18.95, EZ0)], normal=(0, 1, 0)); face(m, ZN, (36, EZ0), (36, EZ1), 18.95, yE(36, 0) - .3)
    face(m, ZN, (EX1, EZ0), (36, EZ0), 13, 18, top=[(EX1 - 36, yE(36, 0) - .35), (0, yE(EX1, 0) - .35)]); face(m, ZN, (36, EZ0), (EX0 + 1.4, EZ0), 13, 18.95)
    slab(m, ZN, ZN, ZN, rect(35.6, EZ0 - .9, 51.1, EZ1 + .9), yE, .5)
    if m.lod == 0:
        for z in grid(EZ0 - .5, EZ1 + .5, 1.8): m.beam(ZN, (35.7, yE(35.7, z) + .02, z), (51, yE(51, z) + .02, z), .04)

def atrium(m):
    """Five storeys of glass under one big tilted roof with a timber soffit."""
    L = AX1 - AX0; us = grid(0, L, 1.54); vs = [YF] + grid(.3, 21.0, 1.48)
    curtain(m, (AX0, GZ), (AX1, GZ), us, vs, AL, mw=.085, md=.14, lit=1.0); F = WallFrame((AX0, GZ), (AX1, GZ), 0.0)
    if m.lod < 2:
        for i in range(5): u = L * (i + .5) / 5; bx(m, RW, F, u - .26, u + .26, .3, 21.0, 0, .05, 'FLR')          # the white round columns stand right behind the glass
        bx(m, AL, F, 0, L, 4.6, 4.95, 0, .3); W0 = W(L * .62, .05, 3.8, 2.6)
        bx(m, AL, F, W0.u - 2.1, W0.u + 2.1, 2.75, 3.0, 0, 1.2); [bx(m, AL, F, W0.u + k - .05, W0.u + k + .05, 0, 2.75, 0, .2) for k in (-1.95, -.95, 0, .95, 1.95)]
    r = rect(-9.0, -40.0, 31.6, -8.0)
    # clerestories above the wings
    top = lambda z: yA(0, z) - .75
    def cl(p0, p1, y0, f):
        G = WallFrame(p0, p1, 0.0); n = max(1, int(G.L / 1.9)); g = grid(0, G.L, G.L / n)
        for a, b in zip(g[:-1], g[1:]): m.poly('glass', [G.P(a, y0), G.P(b, y0), G.P(b, f(b)), G.P(a, f(a))], normal=G.n, lit=pane(m, .9))
        if m.lod < 2: [bx(m, AL, G, max(0, u - .04), min(G.L, u + .04), y0, min(f(u), f(max(0, u - .04))), 0, .1, 'FLR' if m.lod == 0 else 'F') for u in (g if m.lod == 0 else g[::3])]; bx(m, AL, G, 0, G.L, y0, y0 + .12, 0, .16); bx(m, AL, G, 0, G.L, y0 + 1.1, y0 + 1.16, 0, .1, 'F')
    cl((AX1, NZ1), (AX0, NZ1), 16.4, lambda u: top(NZ1)); cl((AX0, NZ1), (AX0, GZ), 15.2, lambda u: top(NZ1 + u)); cl((AX1 + 1.0, GZ), (AX1 + 1.0, NZ1), 18.9, lambda u: top(GZ - u))
    face(m, ZN, (AX1, GZ), (AX1 + 1.4, GZ), 14.9, 21.0)
    # roof: thin front edge, thicker toward the building
    Tt = [(x, yA(x, z), z) for x, z in ccw(r)]; m.poly(RW, Tt, normal=(0, 1, 0)); f = lambda x, z: yA(x, z) - (.45 + .55 * min(1, max(0, (-8 - z) / 8)))
    x0, x1 = -9.0, 31.6
    for za, zb in ((-8.0, -16.0), (-16.0, -40.0)):
        for i, (a, b) in enumerate(zip(*(lambda g: (g[:-1], g[1:]))(grid(x0, x1, 2.9 if m.lod == 0 else 40)))): m.poly(WD, [(a, f(a, za), za), (b, f(b, za), za), (b, f(b, zb), zb), (a, f(a, zb), zb)], normal=(0, -1, 0))
        for x, k in ((x0, -1), (x1, 1)): m.poly(ZN, [(x, f(x, za), za), (x, f(x, zb), zb), (x, yA(x, zb), zb), (x, yA(x, za), za)], normal=(k, 0, 0))
    for z, k in ((-8.0, 1), (-40.0, -1)): m.poly(ZN, [(x0, f(0, z), z), (x1, f(0, z), z), (x1, yA(0, z), z), (x0, yA(0, z), z)], normal=(0, 0, k))
    if m.lod == 0:
        for x in grid(x0, x1, 2.9)[1:-1]: m.poly(ZN, [(x - .04, f(x, -8.1) - .01, -8.1), (x + .04, f(x, -8.1) - .01, -8.1), (x + .04, f(x, -15.9) - .01, -15.9), (x - .04, f(x, -15.9) - .01, -15.9)], normal=(0, -1, 0))

OV = [(-25.5, 7.2), (-26.9, 8.8), (-28.4, 11.2), (-29.7, 14.8), (-30.4, 17.2), (-30.9, 19.1), (-31.0, 21.1), (-31.1, 23.0), (-31.0, 25.6), (-30.7, 28.0), (-29.8, 30.6), (-28.9, 32.1), (-27.4, 33.3), (-25.7, 34.4), (-23.9, 35.1), (-21.6, 35.5), (-19.3, 35.5), (-17.1, 34.8), (-15.4, 33.8), (-13.9, 32.3), (-12.5, 30.5), (-11.0, 28.2), (-9.6, 25.4), (-8.6, 22.4), (-7.8, 19.0), (-7.5, 16.7), (-7.5, 13.3), (-8.4, 10.8), (-9.7, 9.0), (-13.0, 7.2)]
yO = lambda z: 10.4 - .0082 * max(0, z - 10) ** 2
def auditorium(m):
    """The 300 seat oval at the south-west: buff stone, a falling roof with rows of solar panels."""
    r = ccw(OV); 
    for i in range(len(r)):
        a, b = r[i], r[(i + 1) % len(r)]; L = float(np.hypot(*(b - a))); w = []
        if L > 2.2 and 13 < (a[1] + b[1]) / 2 < 29: w = [W(L / 2, 1.5, L - .5, .75, frame=AL, depth=.3, lit=.8)]
        F = face(m, ST, a, b, YF, 5, w, top=[(L, yO(b[1])), (0, yO(a[1]))])
        if m.lod == 0:
            for v in (3.2, 4.9): bx(m, ST, F, 0, L, v, v + .05, 0, .025, 'FTB')
        if m.lod < 2: q = [F.P(0, yO(a[1]) - .3, -.15), F.P(L, yO(b[1]) - .3, -.15), F.P(L, yO(b[1]) + .05, -.15), F.P(0, yO(a[1]) + .05, -.15)]; m.poly(ZN, q, normal=F.n); m.poly(ZN, [q[3], q[2], F.P(L, yO(b[1]) + .05, .3), F.P(0, yO(a[1]) + .05, .3)], normal=(0, 1, 0))
    zs = [7.2, 11, 15, 19, 23, 27, 30, 33, 35.5]
    from kit import _clip
    for a, b in zip(zs[:-1], zs[1:]):
        p = _clip(_clip([np.array(q, float) for q in r], 0, 1, -a), 0, -1, b)
        if len(p) > 2: m.poly(RW if False else ZN, [(x, yO(z), z) for x, z in p], normal=(0, 1, .1))
    if m.lod < 3:
        for z in (11.0, 14.0, 17.0, 20.0, 23.0, 26.0, 29.0):
            xs = [x for x in np.arange(-31, -7, .5) if _in(r, x, z + .7) and _in(r, x, z - .7)]
            if not xs: continue
            for sg in range(2):
                a, b = xs[0] + .8 + sg * (xs[-1] - xs[0]) / 2, xs[0] + (sg + 1) * (xs[-1] - xs[0]) / 2 - .4; tilt = lambda x: (x - (xs[0] + xs[-1]) / 2) * .16; y = yO(z) + .15
                q = [(a, y, z + .9 + tilt(a)), (b, y, z + .9 + tilt(b)), (b, y + .75, z - .9 + tilt(b)), (a, y + .75, z - .9 + tilt(a))]; m.poly('steel', q, normal=(0, 1, .4))
                if m.lod < 2: m.poly('steel', q, normal=(0, -1, -.4)); [m.beam(AL, (x, y - .3, z - .85 + tilt(x)), (x, y + .72, z - .85 + tilt(x)), .06) for x in grid(a + .1, b - .1, 3)]
    # glazed link between the oval and the west wing, with the courtyard door
    k = [(-25.6, WZ1), (-25.6, 8.0), (-9.8, 9.5), (-9.8, WZ1)]
    face(m, ST, k[0], k[1], YF, 4.9, [W(3.2, .8, 3.5, 2.6, cols=3, frame=AL, lit=.8)]); L = 9.5 - WZ1
    F = face(m, ST, k[2], k[3], YF, 4.9, [W(L / 2, .1, 4.4, 3.0, 'door', depth=.4, vb=[.25, .5, .75], hb=[.76], frame=WD, fw=.12, bar=.14, lit=1)]); bx(m, ZN, F, .4, L - .4, 3.5, 3.85, 0, 2.4)
    if m.lod < 2: q = F.P(L / 2, 3.44, -1.2); m.box('lamp', q[0] - .4, 3.42, q[2] - .4, q[0] + .4, 3.49, q[2] + .4)
    m.poly(RW, [(x, 4.9, z) for x, z in k], normal=(0, 1, 0))
def _in(r, x, z):
    c = False; n = len(r)
    for i in range(n):
        a, b = r[i], r[(i + 1) % n]
        if (a[1] > z) != (b[1] > z) and x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]: c = not c
    return c
def planters(m):
    """Low walls of split-face stone in the south court (place from the aerial picture)."""
    if m.lod > 1: return
    for r, h in ((rect(8.6, -5.0, 13.2, 18.0), .72), (rect(21.4, 2.0, 25.6, 22.0), .5)):
        o, i = ccw(r), offset_ring(ccw(r), -.45); n = len(o)
        for a in range(n):
            b = (a + 1) % n; face(m, RK, o[a], o[b], -.6, h); face(m, RK, i[b], i[a], -.6, h); m.poly(RK, [(o[a][0], h, o[a][1]), (o[b][0], h, o[b][1]), (i[b][0], h, i[b][1]), (i[a][0], h, i[a][1])], normal=(0, 1, 0))

def build(m): north_west(m); east(m); atrium(m); auditorium(m); planters(m)

pl = Place('bif', 'Business Instructional Facility', 0, (53, -31))
if __name__ == '__main__':
    finish(pl, build, ['Business Instructional Facility'], [20694, 34315, 34316],
           [rect(NX0, NZ0, NX1, NZ1), rect(NX0, NZ1, AX0, WZ1), rect(AX0, NZ1, AX1, GZ), rect(EX0, EZ0 - 4.5, EX1 + .5, EZ1), rect(-25.6, WZ1, -9.8, 9), OV, rect(8.6, -5, 13.2, 18), rect(21.4, 2, 25.6, 22)], lod=(130, 400, 3500))
