"""Champaign County Courthouse, Urbana (slug courthouse), 101 E Main St. 1901, Joseph W. Royer; tower spire rebuilt 2009; east addition 2002.

Data: OSM outline (way 236498117), ground, lidar roof heights (eave 16 m, deck 21-22 m, taller south eave, gables 19-20 m, balcony 27 m, belfry top 32-33 m;
addition eave 16 m with a ridge ring at 19 m, tall entrance wall 10 m, outer curved wall 6 m, covered walk 4 m).
Look: public photographs named in courthouse.md (looked at, facts written down, modelled by hand). World coordinates below are x east, z south; L() makes them local.
Run on the M2: .venv/bin/python tools/hero/courthouse.py   (CH_FAST=1 for a quick look, never ship it)
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from civic_lib import *
from shapely.geometry import Polygon

SLUG = 'courthouse'
BRICK = 'brick_courthouse' if 'brick_courthouse' in SLOTS else 'brick_red'      # the orange-red slot proposed in courthouse.md is used as soon as slots.json has it
RED = 'brick_red_deep'; ROOF = 'roof_brown'; DARK = 'wood_dark'
STONE = alias('@stone', RED, .26)       # the red sandstone of base and trim: courses of about 27 cm
SMOOTH = alias('@smooth', RED, 0)     # dressed sandstone: mouldings, shafts, copings
NEW = alias('@new', RED, 1.0)           # brick of the 2002 addition
TRIM2 = alias('@trim2', BRICK, 0)  # its lighter cast stone
PALE = 'limestone'; BLIND = alias('@blind', 'limestone', 0); BLACK = 'paint_black'


def build(lod=0):
    site = Site('Champaign County Courthouse'); A = np.array(site.anchor); B0 = fit(site, 1826.5, -268.0, .2); m = Model(SLUG, lod=lod, seed=11)
    L = lambda x, z: np.array([x - A[0], z - A[1]], float)
    near = lod == 0; Face.BLIND = BLIND
    N = lambda z, xe, xw: Face(m, L(xe, z), L(xw, z))          # north wall, travelling west
    S = lambda z, xw, xe: Face(m, L(xw, z), L(xe, z))
    WW = lambda x, zn, zs: Face(m, L(x, zn), L(x, zs))         # west wall, travelling south
    E = lambda x, zs, zn: Face(m, L(x, zs), L(x, zn))
    HE = 16.0                                                   # wall top under the eave cornice

    # ---------------------------------------------------------------- one bay column of the 1901 building
    def old_col(f, u, w=1.1, w2=None, arch2=True, base=True, first=True):
        if base:
            f.win(u, w, 2.75, 1.75, bar=(1.85, STONE, .24), reveal=.38); 
            if near: f.op(Op(u, .9, .5, sill=.3, fill='void', reveal=.25))
        if first: f.win(u, w, 2.9, 6.05, reveal=.32)
        if first and arch2: f.panel(u, w + .1, 1.05, 9.2)
        if arch2: f.win(u, w2 or w, 3.3, 10.5, head='round', reveal=.34)
    def old_mould(f, us, w=1.1, join=True, u0=None, u1=None):
        """Arch mouldings that run on as one band at the springing line."""
        if lod == 2: return
        sp = 10.5 + 3.3 - w / 2; edge = sorted(us); lo, hi = (u0 if u0 is not None else edge[0] - w / 2 - .55), (u1 if u1 is not None else edge[-1] + w / 2 + .55)
        gaps = [lo] + [v for u in edge for v in (u - w / 2 - .02, u + w / 2 + .02)] + [hi]
        for a, b in zip(gaps[::2], gaps[1::2]):
            if b - a > .08: f.slab(SMOOTH, a, b, sp - .38, sp + .02, .07)
        for u in edge: f.arch(SMOOTH, u, sp + .02, w / 2 + .3, w / 2 + .46, .1, n=14); 
        if near:
            for u in edge: f.arch(STONE, u, sp + .02, w / 2 + .01, w / 2 + .3, .035, n=9)
    def old_bands(f, top=HE):
        f.build([(STONE, B0, 5.0), (BRICK, 5.0, top)])
        if lod == 2: return
        f.slab(STONE, -.12, f.L + .12, B0, 1.35, .14, bevel=.05); f.slab(SMOOTH, 0, f.L, 5.0, 5.28, .1, bevel=.03); f.slab(SMOOTH, 0, f.L, 5.78, 6.0, .07, bevel=.02)
        if near: f.slab(SMOOTH, 0, f.L, 10.24, 10.4, .04)
    def cornice(path, y=HE, closed=False, d=.62):
        """Dark bracketed copper eave: frieze, a row of small brackets, projecting gutter."""
        P = np.asarray(path, float)
        with m.open_ok():
            m.sweep(DARK, [(0, -.95), (.1, -.95), (.12, -.6), (d - .12, -.34), (d, -.3), (d, .08), (0, .08)] if lod < 2 else [(0, -.6), (d, -.3), (d, .1), (0, .1)], P, closed=closed, y=y)
        if near:
            for a, b in zip(P[:-1], P[1:]):
                ln = np.linalg.norm(b - a); n = int(ln / .52); f = Face(m, a, b)
                for k in range(n): u = (k + .5) * ln / n; f.slab(DARK, u - .09, u + .09, y - .78, y - .36, .4)

    # ---------------------------------------------------------------- 1901 walls
    X0, X1 = 1809.5, 1844.1; ZN, ZP = -263.6, -264.3; PW = 7.7; PWX = 1809.1; ZW0, ZW1 = -248.0, -240.2
    ZS1, ZS2 = -227.9, -227.2; XS = 1815.6; BX1 = 1851.3
    pav = []                                                    # (face, centre u, half width) of the three gabled pavilions
    with m.part('old north'):
        for xe, xw in ((X1, X1 - PW), (X0 + PW, X0)):
            f = N(ZP, xe, xw); c = f.L / 2; us = [c - 1.95, c, c + 1.95]
            for u in us: old_col(f, u, 1.12)
            old_bands(f); old_mould(f, us, 1.12, u0=.55, u1=f.L - .55); pav.append((f, c))
        for xe, xw, xs in ((X1 - PW, 1829.6, (1834.7, 1831.6)), (1823.4, X0 + PW, (1821.6, 1818.9))):
            f = N(ZN, xe, xw); us = [f.u(*L(x, ZN)) for x in xs]
            for u in us: old_col(f, u, 1.12)
            old_bands(f); old_mould(f, us, 1.12, u0=.1, u1=f.L - .1); cornice([f.a, f.b])
    with m.part('old west'):
        f = WW(X0, ZP, ZW0); us = [f.u(*L(X0, z)) for z in (-261.9, -259.9, -257.3, -255.3, -252.4, -250.4)]
        for u in us: old_col(f, u, 1.12)
        old_bands(f)
        for k in (0, 2, 4): old_mould(f, us[k:k + 2], 1.12, u0=(.55 if k == 0 else (us[k - 1] + us[k]) / 2), u1=((us[k + 1] + us[k + 2]) / 2 if k < 4 else f.L - .1))
        cornice([f.a + np.array([0, .6]), f.b])
        f = WW(PWX, ZW0, ZW1); c = f.L / 2; us = [c - 1.95, c, c + 1.95]
        for u in us: old_col(f, u, 1.12, base=False)
        f.win(c - 2.55, .95, 2.4, 1.9, bar=(1.6, STONE, .22)); f.win(c + 2.55, .95, 2.4, 1.9, bar=(1.6, STONE, .22))
        if lod < 2: f.op(door(c, 1.9, 3.5, sill=.25, head='round', leaves=2, reveal=.55, door_slot=DARK))
        else: f.flat.append((c, 1.9, 3.3, .25))
        old_bands(f); f.arch(SMOOTH, c, 2.8, .97, 1.4, .16, legs=.9); old_mould(f, us, 1.12, u0=.55, u1=f.L - .55); pav.append((f, c))
        if lod < 2: m.box(PALE, *(f.P(c - 1.6, -.5, 0) * [1, 1, 1] + [-1.5, 0, 0]), *(f.P(c + 1.6, .25, 0)), bevel=.02)
        f = WW(X0, ZW1, ZS1); us = [f.u(*L(X0, z)) for z in (-238.0, -236.0, -232.1, -230.1)]
        for u in us: old_col(f, u, 1.12)
        old_bands(f); old_mould(f, us[:2], 1.12, u0=.1, u1=(us[1] + us[2]) / 2); old_mould(f, us[2:], 1.12, u0=(us[1] + us[2]) / 2, u1=f.L); cornice([f.a, f.b, L(XS, ZS1)])
    HS = 17.1
    with m.part('old south'):
        f = S(ZS1, X0, XS); old_col(f, 3.0, 1.15); old_bands(f); old_mould(f, [3.0], 1.15)
        f = S(ZS2, XS, 1843.6); U = lambda x: x - XS
        for x in (1819.3, 1823.7, 1828.0):
            u = U(x); f.win(u, 1.15, 2.75, 1.75, bar=(1.85, STONE, .24), reveal=.38); f.win(u, 1.15, 2.9, 6.05); f.win(u, 1.45, 4.3, 10.6, head='round', reveal=.36)
            if near: f.op(Op(u, .9, .5, sill=.3, fill='void', reveal=.25))
        if near:
            for x in (1832.2, 1835.8): f.panel(U(x), 1.45, 3.6, 10.6, head='round', depth=.09)
        for x in (1832.6, 1834.5): f.win(U(x), 1.0, 2.7, 1.75, bar=(1.85, STONE, .24)); f.win(U(x), 1.0, 2.9, 6.05)
        f.win(U(1839.6), 1.12, 2.7, 1.75, bar=(1.85, STONE, .24)); f.win(U(1839.6), 1.12, 2.9, 6.05); f.win(U(1839.6), 1.25, 3.7, 10.6, head='round')
        f.build([(STONE, B0, 5.0), (BRICK, 5.0, HS)])
        if lod < 2:
            f.slab(STONE, -.1, f.L + .1, B0, 1.35, .14, bevel=.05); f.slab(SMOOTH, 0, f.L, 5.0, 5.28, .1, bevel=.03); f.slab(SMOOTH, 0, f.L, 5.78, 6.0, .07, bevel=.02)
            for x, w, h in ((1819.3, 1.45, 4.3), (1823.7, 1.45, 4.3), (1828.0, 1.45, 4.3), (1832.2, 1.45, 3.6), (1835.8, 1.45, 3.6), (1839.6, 1.25, 3.7)):
                sp = 10.6 + h - w / 2; f.arch(STONE, U(x), sp, w / 2 + .01, w / 2 + .42, .05, n=11)
            xs = [XS] + [v for x, w in ((1819.3, 1.45), (1823.7, 1.45), (1828.0, 1.45), (1832.2, 1.45), (1835.8, 1.45), (1839.6, 1.25)) for v in (x - w / 2 - .03, x + w / 2 + .03)] + [1843.6]
            for a, b in zip(xs[::2], xs[1::2]): f.slab(SMOOTH, U(a), U(b), 13.35, 13.75, .06)
            # white service door on its brick landing with a rail, wooden ramp to the paired windows
            f.slab('wood_white', U(1829.9), U(1831.0), 1.35, 3.5, .17); m.box(RED, *L(1828.6, ZS2)[:1], -.5, L(0, ZS2)[1] + .14, *L(1832.4, 0)[:1], 1.35, L(0, ZS2)[1] + 2.0); 
            m.box(PALE, L(1828.5, 0)[0], 1.35, L(0, ZS2)[1] + .14, L(1832.5, 0)[0], 1.47, L(0, ZS2)[1] + 2.1)
            for k in range(5): m.box(PALE, L(1832.4 + k * .3, 0)[0], -.3, L(0, ZS2)[1] + .5, L(1832.7 + k * .3, 0)[0], 1.2 - .2 * k, L(0, ZS2)[1] + 1.9)
        if near:
            for x in (1828.6, 1830.0, 1831.2, 1832.4): m.box('steel', L(x, 0)[0] - .025, 1.45, L(0, ZS2)[1] + 1.95, L(x, 0)[0] + .025, 2.45, L(0, ZS2)[1] + 2.0)
            m.beam('steel', (*L(1828.6, 0)[:1], 2.45, L(0, ZS2)[1] + 1.97), (*L(1832.4, 0)[:1], 2.45, L(0, ZS2)[1] + 1.97), .05); m.beam('steel', (L(1832.4, 0)[0], 2.45, L(0, ZS2)[1] + 1.97), (L(1834, 0)[0], 1.3, L(0, ZS2)[1] + 1.97), .05)
        cornice([L(XS, ZS1 - 1.0), L(XS, ZS2), L(1843.6, ZS2), L(1843.6, ZS1 - 1.0)], y=HS)
        f = E(1843.6, ZS2, ZS1); f.build([(STONE, B0, 5.0), (BRICK, 5.0, HS)]); f = WW(XS, ZS1, ZS2); f.build([(STONE, B0, 5.0), (BRICK, 5.0, HS)])
        f = S(ZS1, 1843.6, BX1); us = [2.0, 5.4]
        for u in us: old_col(f, u, 1.1)
        old_bands(f); old_mould(f, us, 1.1, u0=.1, u1=f.L); cornice([f.a, f.b])
    with m.part('old east'):
        f = E(X1, -248.6, ZP); us = [f.u(*L(X1, z)) for z in (-250.9, -253.2, -257.2, -259.5)]
        for u in us: old_col(f, u, 1.12)
        old_bands(f); old_mould(f, us[:2], 1.12, u0=.1, u1=(us[1] + us[2]) / 2); old_mould(f, us[2:], 1.12, u0=(us[1] + us[2]) / 2, u1=f.L - .5); cornice([f.a, f.b - np.array([0, -.6])])
        f = N(-248.6, 1853.0, X1); us = [2.6, 6.2]
        for u in us: old_col(f, u, 1.1)
        old_bands(f); old_mould(f, us, 1.1, u0=.1, u1=f.L); cornice([f.a, f.b])

    # ---------------------------------------------------------------- roofs of the old building
    with m.part('old roof'), m.open_ok():
        PR = [(0, 0), (6.6, 5.5)]; rr = lambda x0, z0, x1, z1: ccw(rect_ring(*L(x0, z0), *L(x1, z1)))
        m.roof_hip(ROOF, rr(X0, ZN, X1, ZS1), HE + .1, profile=PR, overhang=.55, thick=.12, flat_top=True, fascia_slot=DARK)
        m.roof_hip(ROOF, rr(1832, -248.6, BX1 + 3, ZS1), HE + .1, profile=PR, overhang=.55, thick=.12, flat_top=True, fascia_slot=DARK)
        m.roof_hip(ROOF, rr(XS, -244, 1843.6, ZS2), HS + .1, profile=[(0, 0), (6.2, 4.5)], overhang=.55, thick=.12, flat_top=True, fascia_slot=DARK)
        if near:
            m.box('steel', *(L(1826, -238)[0], 21.5, L(0, -240)[1]), *(L(1831, 0)[0], 22.7, L(0, -236.5)[1]), bevel=.05); m.box('steel', L(1817.5, 0)[0], 21, L(0, -236)[1], L(1817.6, 0)[0], 23.4, L(0, -235.9)[1])

    # ---------------------------------------------------------------- gabled pavilions: raking coping, triple window, ringed corner shafts with finials
    def pavilion(f, c, depth):
        hw = f.L / 2; y0 = HE; yp = y0 + 4.05; sl = (yp - y0) / hw
        gable(m, BRICK, f, c - hw, c + hw, y0, yp, ops=[(c - 1.18, .62, y0 + .55, 1.1), (c, .98, y0 + .55, 1.3), (c + 1.18, .62, y0 + .55, 1.1)])
        f.slab(SMOOTH, 0, f.L, y0 - .16, y0 + .1, .08, bevel=.03)
        if lod < 2: f.slab(SMOOTH, c - 1.75, c + 1.75, y0 + .3, y0 + .5, .1, bevel=.02); f.slab(STONE, c - 1.6, c + 1.6, y0 + 1.9, y0 + 2.12, .07)
        with m.open_ok():
            pts = [f.P(c - hw + .1, y0 + .12), f.P(c, yp + .1), f.P(c + hw - .1, y0 + .12)]; m.sweep(SMOOTH, rect_section(-.42, .16, -.1, .24), pts, up='perp')
            t = f.F.t; n = f.F.n
            for sg in (-1, 1):                                  # the two slopes run back into the main roof
                a0, a1 = f.P(c + sg * hw, y0 + .1, -.2), f.P(c, yp + .1, -.2); m.poly(ROOF, [a0, a1, a1 - n * depth, a0 - n * depth], normal=np.array([0, 1, 0]) + t * sg)
        k = f.P(c, yp + .18, -.14); finial(m, SMOOTH, *k, k=.95)
        for u in (.22, f.L - .22):
            p = f.P(u, 0, .02); shaft(m, BRICK if lod < 2 else BRICK, p[0], p[2], .56, 5.2, HE + .95, bands=[(5.2, .3, .08), (10.24, .18, .05), (12.83, .4, .07), (HE - .2, .22, .1)]); shaft(m, STONE, p[0], p[2], .62, B0, 5.2, bands=[(1.1, .25, .09)])
            with m.open_ok(): m.lathe(SMOOTH, [(.56, HE + .95), (.74, HE + 1.1), (.74, HE + 1.34), (.5, HE + 1.42), (.2, HE + 1.75), (0, HE + 1.75)], centre=(p[0], 0, p[2]), segs=(14, 7, 4)[lod])
            finial(m, SMOOTH, p[0], HE + 1.68, p[2], k=.92)
    with m.part('pavilions'):
        for f, c in pav: pavilion(f, c, 6.6)
    with m.part('downpipes'):
        if lod < 2:
            for x, z, h in ((X0 + PW + .25, ZN - .1, HE), (X1 - PW - .25, ZN - .1, HE), (1823.0, ZN - .1, HE), (1830.2, ZN - .1, HE), (X0 - .1, ZP + 1.0, HE), (X0 - .1, ZW1 + .35, HE), (X0 - .1, ZS1 - .3, HE), (1829.0, ZS2 + .1, HS), (1843.9, ZS1 + .1, HE)):
                p = L(x, z); m.lathe('steel', [(.07, -.3), (.07, h - .5)], centre=(p[0], 0, p[1]), segs=6 if near else 4); 
                if near:
                    for y in (3, 8, 13): m.lathe('steel', [(.1, y), (.1, y + .1)], centre=(p[0], 0, p[1]), segs=6)
                    m.box('steel', p[0] - .16, h - 1.0, p[1] - .16, p[0] + .16, h - .6, p[1] + .16)

    # ---------------------------------------------------------------- clock tower
    clocks = []
    with m.part('tower'):
        cx, cz = L(1826.55, -261.55); hw = 3.35; r = ccw(rect_ring(cx - hw, cz - hw, cx + hw, cz + hw)); YB = 27.0; YT = 32.3; YC = 24.55
        for i in range(4):
            f = Face(m, r[i], r[(i + 1) % 4]); nm = edge_name(f.a, f.b); c = f.L / 2; low = nm == 'N'
            for du in (-.86, .86):
                if low: f.win(c + du, 1.02, 2.9, 6.15, reveal=.35); f.panel(c + du, 1.1, .95, 9.3); f.win(c + du, 1.02, 2.95, 10.5, reveal=.35)
                if low or lod < 2 or True:
                    y0 = 16.3 if low else (17.6 if nm in 'EW' else 20.0)
                    f.win(c + du, 1.08, 22.55 - y0, y0, head='round', blind=0, reveal=.42, grid=(1, 1) if near else (1, 1))
                    if near:
                        for yb in (19.55, 20.95):
                            if yb > y0 + .3: f.after.append(lambda du=du, yb=yb, f=f, c=c: f.slab(SMOOTH, c + du - .54, c + du + .54, yb, yb + .22, -.08, -.42))
            f.build([(STONE, B0, 6.05), (BRICK, 6.05, YB)], thick=.7)
            if lod < 2:
                for y, h, p in ((6.0, .16, .05), (10.24, .16, .05), (14.0, .14, .04)): 
                    if low: f.slab(SMOOTH, 0, f.L, y, y + h, p)
                sp = 22.55 - .54
                for a, b in ((.4, c - .86 - .56), (c - .30, c + .30), (c + .86 + .56, f.L - .4)): f.slab(SMOOTH, a, b, sp - .3, sp + .02, .07)
                for du in (-.86, .86): f.arch(SMOOTH, c + du, sp + .02, .72, .86, .1, n=12); f.arch(STONE, c + du, sp + .02, .55, .72, .04, n=9)
            # dial in a red stone ring
            p = f.P(c, YC, .04); yaw = math.degrees(math.atan2(f.F.n[0], f.F.n[2])); dial(m, *p, yaw, 1.2); f.arch(SMOOTH, c, YC, 1.2, 1.42, .1, n=20); clocks.append([round(float(p[0]), 3), YC, round(float(p[2]), 3), round(yaw, 1), 1.2])
            if lod < 2:
                n = 20 if near else 6; t = np.linspace(math.pi, 2 * math.pi, n + 1)
                with m.open_ok():
                    for t0, t1 in zip(t[:-1], t[1:]):
                        q = lambda t_, r_, d: f.P(c + r_ * math.cos(t_), YC + r_ * math.sin(t_), d)
                        m.poly(SMOOTH, [q(t0, 1.2, .1), q(t0, 1.42, .1), q(t1, 1.42, .1), q(t1, 1.2, .1)], normal=f.F.n); m.poly(SMOOTH, [q(t0, 1.42, 0), q(t0, 1.42, .1), q(t1, 1.42, .1), q(t1, 1.42, 0)], normal=f.P(c + math.cos(t0) * 5, YC + math.sin(t0) * 5) - f.P(c, YC)); m.poly(SMOOTH, [q(t0, 1.2, 0), q(t0, 1.2, .1), q(t1, 1.2, .1), q(t1, 1.2, 0)], normal=f.P(c, YC) - f.P(c + math.cos(t0) * 5, YC + math.sin(t0) * 5))
            # balcony between the corner shafts on heavy corbels
            f.slab(SMOOTH, .62, f.L - .62, YB, YB + .28, 1.05, bevel=.04); f.slab(SMOOTH, .62, f.L - .62, YB + .28, YB + 1.12, 1.0, .8); f.slab(SMOOTH, .56, f.L - .56, YB + 1.12, YB + 1.3, 1.08, .72, bevel=.03)
            for u in (.62, f.L - .8): f.slab(SMOOTH, u, u + .18, YB + .28, YB + 1.12, .85)
            if lod < 2:
                for k in range(3):
                    u = 1.35 + k * (f.L - 2.7) / 2
                    for q, (d, y0, y1) in enumerate(((.38, YB - 1.35, YB - .9), (.66, YB - .9, YB - .45), (.95, YB - .45, YB))): f.slab(SMOOTH, u - .2, u + .2, y0, y1, d, bevel=.05 if near else 0)
            if near:
                for k in range(9): u = .95 + k * (f.L - 1.9) / 8; f.slab(SMOOTH, u - .16, u + .16, YB + .5, YB + .92, 1.04, .99)
            # belfry: three louvred round arches, checker band, coping
            g = Face(m, f.P(0, 0, -.12)[[0, 2]], f.P(f.L, 0, -.12)[[0, 2]]); us = [c - 1.38, c, c + 1.38]
            for u in us:
                if lod == 2: g.flat.append((u, .9, 2.5, YB + .9))
                else: g.op(Op(u, .92, 2.55, sill=YB + .9, head='round', fill='void', reveal=.45))
            g.build([(BRICK, YB, YT)], thick=.6)
            if lod < 2:
                for u in us:
                    g.arch(SMOOTH, u, YB + .9 + 2.55 - .46, .47, .66, .08, n=10)
                    for k in range(9 if near else 4):
                        y = YB + 1.0 + k * (.25 if near else .56); w = .44 if y < YB + 2.95 else .3
                        m.poly('steel' if True else DARK, [g.P(u - w, y, -.12), g.P(u + w, y, -.12), g.P(u + w, y + .24, -.36), g.P(u - w, y + .24, -.36)], normal=g.F.n + np.array([0, .8, 0]))
                g.slab(SMOOTH, 0, g.L, YB + 3.72, YB + 3.9, .1); g.slab(SMOOTH, 0, g.L, YB + 4.5, YB + 4.66, .12); g.slab(SMOOTH, 0, g.L, YT - .3, YT + .1, .22, bevel=.05)
            if near:
                for row in range(2):
                    for k in range(12): u = .75 + (k + .5 * row) * (g.L - 1.5) / 12; g.slab(SMOOTH, u, u + .22, YB + 3.95 + row * .27, YB + 4.2 + row * .27, .07)
        for sx in (-1, 1):
            for sz in (-1, 1):
                x, z = cx + sx * (hw - .08), cz + sz * (hw - .08)
                shaft(m, STONE, x, z, .64, B0, 6.05, bands=[(1.1, .25, .1), (5.5, .3, .1)]); shaft(m, BRICK, x, z, .58, 6.05, YT + .2, bands=[(10.24, .16, .06), (14.0, .14, .05), (21.7, .34, .07), (26.4, .2, .06), (YB + 1.1, .2, .08), (YB + 3.72, .2, .08), (YT - .5, .25, .1)], segs=16)
                with m.open_ok(): m.lathe(SMOOTH, [(.6, YT + .2), (.72, YT + .3), (.72, YT + .5), (.5, YT + .6), (.62, YT + .75), (.62, YT + .9), (.4, YT + 1.05), (.5, YT + 1.2), (.5, YT + 1.32), (.26, YT + 1.7), (0, YT + 1.7)], centre=(x, 0, z), segs=(14, 6, 4)[lod])
                finial(m, SMOOTH, x, YT + 1.6, z, k=1.0)
                if near:                                         # dark horn-like spouts at the corners
                    d = np.array([sx, 0, sz]) / 2 ** .5; o = V3(x, YT - .55, z) + d * .5; s_ = np.array([-d[2], 0, d[0]]); tip = o + d * 1.15 + V3(0, .12, 0); q = [o + s_ * .3, o - s_ * .3, o + V3(0, .5, 0)]
                    with m.open_ok(): m.mesh('steel', q + [tip], [(0, 1, 3), (1, 2, 3), (2, 0, 3)], out_of=o + d * .3 + V3(0, .15, 0))
        # spire: steep, slightly concave, standing seams, stepped bands, cross
        with m.open_ok():
            hs = [(3.05, YT + .05), (2.25, YT + 1.9), (1.5, YT + 4.2), (.92, YT + 6.3), (.55, YT + 7.7)] ; prof = [(a * 2 ** .5, y) for a, y in hs]
            m.lathe('steel', prof if lod < 2 else [prof[0], prof[2], prof[-1]], centre=(cx, 0, cz), segs=4, a0=45, a1=405, crease=30)
            yt = hs[-1][1]
            for k, (a, h) in enumerate(((.78, .16), (.66, .16), (.54, .16), (.42, .16), (.3, .5))):
                if lod == 2 and k not in (0, 4): continue
                m.box('steel', cx - a, yt + k * .24, cz - a, cx + a, yt + k * .24 + h, cz + a)
            y2 = yt + 1.4; m.box('steel', cx - .09, y2, cz - .09, cx + .09, y2 + 2.0, cz + .09); m.box('steel', cx - .5, y2 + 1.15, cz - .08, cx + .5, y2 + 1.36, cz + .08); m.box('steel', cx - .08, y2 + 1.15, cz - .5, cx + .08, y2 + 1.36, cz + .5)
            if near:
                for (ox, oz) in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                    for k in range(-3, 4):
                        for (a0, y0), (a1, y1) in zip(hs[:-1], hs[1:]):
                            fr = k / 3.6; p0 = (cx + ox * a0 + oz * a0 * fr, y0, cz + oz * a0 + ox * a0 * fr); p1 = (cx + ox * a1 + oz * a1 * fr, y1, cz + oz * a1 + ox * a1 * fr); m.beam('steel', p0, p1, .05, .07)
        # gabled louvred dormer on each side of the spire
        for i in range(4):
            f = Face(m, r[i], r[(i + 1) % 4]); c = f.L / 2; d = -.55
            q = Face(m, f.P(c - .85, 0, d)[[0, 2]], f.P(c + .85, 0, d)[[0, 2]])
            if lod < 2: q.op(Op(.85, .8, 1.75, sill=YT + .35, fill='void', reveal=.3))
            q.build([(BRICK, YT, YT + 2.35)], thick=.4); gable(m, BRICK, q, 0, 1.7, YT + 2.35, YT + 4.0, thick=.4)
            if lod < 2:
                for k in range(7 if near else 3): y = YT + .4 + k * (.25 if near else .6); m.poly('steel', [q.P(.46, y, -.08), q.P(1.24, y, -.08), q.P(1.24, y + .22, -.26), q.P(.46, y + .22, -.26)], normal=q.F.n + np.array([0, .8, 0]))
                with m.open_ok(): m.sweep(SMOOTH, rect_section(-.3, .1, -.06, .14), [q.P(-.08, YT + 2.25), q.P(.85, YT + 4.05), q.P(1.78, YT + 2.25)], up='perp')
                k = q.P(.85, YT + 4.05, -.1); finial(m, SMOOTH, *k, k=.5)
                for u in (0, 1.7): shaft(m, SMOOTH, *q.P(u, 0, 0)[[0, 2]], .16, YT, YT + 2.7, segs=8); k = q.P(u, YT + 2.7); m.lathe(SMOOTH, [(.2, k[1]), (0, k[1] + .7)], centre=(k[0], 0, k[2]), segs=6)
            with m.open_ok():
                n = f.F.n
                for u, sg in ((0, -1), (1.7, 1)): a = q.P(u, YT, 0); b = q.P(u, YT + 2.35, 0); m.poly(BRICK, [a, b, b - n * 1.6, a - n * 1.6], normal=f.F.t * sg)
                for u, sg in ((-.05, -1), (1.75, 1)): a = q.P(u, YT + 2.3, .02); b = q.P(.85, YT + 4.0, .02); m.poly('steel', [a, b, b - n * 2.3, a - n * 2.3], normal=np.array([0, 1, 0]) + f.F.t * sg)

    # ---------------------------------------------------------------- stone portal
    with m.part('portal'):
        zp = -266.35; f = N(zp, 1830.75, 1822.35); c = f.L / 2
        if lod < 2: f.op(Op(c, 3.5, 4.35, sill=.12, head='round', fill='void', reveal=1.3, cap_slot='steel'))
        else: f.flat.append((c, 3.4, 4.2, .1))
        f.build([(STONE, B0, 5.35)], thick=1.4); b = L(1830.75, 0)[0]; a = L(1822.35, 0)[0]; z0 = L(0, zp)[1]; z1 = L(0, -264.7)[1]
        with m.open_ok():
            for x, sg in ((a, -1), (b, 1)): m.poly(STONE, [(x, B0, z0), (x, 5.35, z0), (x, 5.35, z1), (x, B0, z1)], normal=(sg, 0, 0))
            for k, (dz, y0, y1) in enumerate(((-.12, 5.05, 5.4), (.22, 5.4, 5.62), (.6, 5.62, 5.84), (1.0, 5.84, 6.05))): m.box(SMOOTH, a - .12 + k * .16, y0, z0 + dz, b + .12 - k * .16, y1, z1 + .1, bevel=.03 if near else 0)
        for r0, r1, p in ((1.76, 2.05, .02), (2.05, 2.38, .09), (2.38, 2.62, .17)): f.arch(SMOOTH if p != .09 else STONE, c, 2.72, r0, r1, p, n=18, legs=0)
        if lod < 2:
            f.slab(SMOOTH, c - 2.62, c - 1.75, 2.42, 2.74, .2, bevel=.03); f.slab(SMOOTH, c + 1.75, c + 2.62, 2.42, 2.74, .2, bevel=.03); f.slab(STONE, -.1, c - 1.75, B0, .95, .14, bevel=.04); f.slab(STONE, c + 1.75, f.L + .1, B0, .95, .14, bevel=.04)
        if lod == 0:                                             # glazed doors deep in the arch, fanlight lit from inside
            g = Face(m, f.P(0, 0, -1.15)[[0, 2]], f.P(f.L, 0, -1.15)[[0, 2]]); t = np.linspace(0, math.pi, 13)
            m.poly('glass', [g.P(c - 1.7, .15), g.P(c + 1.7, .15)] + [g.P(c + 1.7 * math.cos(k), 2.72 + 1.7 * math.sin(k)) for k in t], normal=g.F.n, lit=.11)
            for u in (-1.72, -.86, -.04, .78, 1.64): g.slab(DARK, c + u, c + u + .09, .15, 2.72 + (1.2 if abs(u) > .5 and abs(u) < 1.5 else (0 if abs(u) > 1.5 else 1.65)), .1)
            for y in (.15, 2.5): g.slab(DARK, c - 1.7, c + 1.7, y, y + (.3 if y < 1 else .16), .11)
            for s_ in (-.14, .1): g.slab('steel', c + s_, c + s_ + .04, .95, 1.7, .17, .1)
            f.slab(SMOOTH, c - 1.5, c + 1.5, 5.08, 5.32, .16, .1)
        for k in range(2 if lod < 2 else 0): m.box(PALE, a + 1.4 - k * .4, -.5, z0 - .5 - k * .36, b - 1.4 + k * .4, .13 - k * .1 + .02, z0 + .2)

    # ================================================================ the 2002 addition
    H2 = 15.9; pts = [(1853, -251.7), (1862.4, -251.7), (1862.4, -249.4), (1918, -249.4), (1918, -252.4), (1925.6, -252.4), (1925.6, -235.2), (1919.1, -235.2), (1919.1, -218.5), (1909.4, -218.5), (1909.4, -213.9), (1871, -213.9), (1871, -218.4), (1860.8, -218.4), (1860.8, -229), (1851.3, -229), (1851.3, -248.7), (1853, -248.7)]
    ring = ccw(np.array([L(*p) for p in pts])); GN = {}
    def new_bands(f):
        f.build([(STONE, B0, 1.5), (NEW, 1.5, H2)])
        if lod == 2: return
        for y, h, p, s_ in ((1.38, .22, .1, TRIM2), (5.2, .24, .08, TRIM2), (9.55, .16, .05, TRIM2), (12.55, .2, .05, TRIM2), (15.35, .5, .16, TRIM2)): f.slab(s_, 0, f.L, y, y + h, p, bevel=.02 if near else 0)
        if near:
            for y in (2.6, 3.8): f.slab(STONE, 0, f.L, y, y + .14, .02)
    def new_col(f, u, w=1.1):
        f.win(u, w, 2.6, 1.9, blind=0 if near and m.rng.random() < .5 else None); f.win(u, w, 2.7, 6.1); f.win(u, w, 2.75, 10.6, head='round')
    def new_pair(f, c, big=True):
        for du in (-1.0, 1.0): new_col(f, c + du)
        if lod < 2: 
            for du in (-1.0, 1.0): f.arch(TRIM2, c + du, 12.8, .56, .74, .06, n=9)
            if big: f.arch(TRIM2, c, 12.3, 2.45, 2.72, .07, n=18, legs=2.0)
    with m.part('addition walls'):
        for i in range(len(ring)):
            a, b = ring[i], ring[(i + 1) % len(ring)]; f = Face(m, a, b); nm = edge_name(a, b); wx, wz = a[0] + A[0], a[1] + A[1]
            if nm == 'N' and f.L > 40:
                for x in (1909.5, 1896.7): new_pair(f, f.u(*L(x, wz)))
                for x in (1915.3, 1903.1): new_col(f, f.u(*L(x, wz)))
                for x in (1889.6, 1886.2, 1872.4, 1869.0): f.win(f.u(*L(x, wz)), 1.05, 2.4, 11.2, head='round')
                u = f.u(*L(1879.3, wz)); f.win(u, 3.7, 1.85, 11.3, head='round', grid=(4, 1))
                if lod < 2: f.arch(TRIM2, u, 11.3, 1.87, 2.1, .08, n=16)
                f.gab = [(f.u(*L(x, wz)), 3.7) for x in (1909.5, 1896.7)]
            elif nm == 'N' and f.L > 5: new_pair(f, f.L / 2); f.gab = [(f.L / 2, f.L / 2)]
            elif f.L > 6:                                         # sides and rear: paired bays between brick piers (not seen in a photograph)
                n = max(1, round(f.L / 5.6)); f.gab = []
                for k in range(n):
                    c = (k + .5) * f.L / n; new_pair(f, c, big=False)
                    if k and lod < 2: f.after.append(lambda u=k * f.L / n, f=f: (f.slab(NEW, u - .38, u + .38, 1.5, 15.3, .16), f.slab(TRIM2, u - .44, u + .44, 14.7, 14.95, .22)))
            elif f.L > 2.4: new_col(f, f.L / 2); f.gab = []
            else: f.gab = []
            new_bands(f)
            for (c, hw) in f.gab:                                 # stone-coped gables with a round medallion
                yp = H2 + hw * .95; gable(m, NEW, Face(m, f.P(0, 0, .12)[[0, 2]], f.P(f.L, 0, .12)[[0, 2]]), c - hw, c + hw, H2, yp)
                with m.open_ok():
                    pp = [f.P(c - hw - .1, H2 - .12, .1), f.P(c, yp + .06, .1), f.P(c + hw + .1, H2 - .12, .1)]; m.sweep(TRIM2, rect_section(-.5, .14, -.12, .26), pp, up='perp')
                    for sg in (-1, 1): a0, a1 = f.P(c + sg * hw, H2, 0), f.P(c, yp, 0); m.poly(ROOF, [a0, a1, a1 - f.F.n * 6, a0 - f.F.n * 6], normal=np.array([0, 1, 0]) + f.F.t * sg)
                f.slab(TRIM2, c - .28, c + .28, yp - .1, yp + .5, .28, -.4); 
                if lod < 2 and nm == 'N':
                    for sg in (-1, 1): f.slab(NEW, c + sg * (hw - .3) - .3, c + sg * (hw - .3) + .3, 1.5, H2 - .4, .3); f.slab(TRIM2, c + sg * (hw - .3) - .34, c + sg * (hw - .3) + .34, 9.5, 9.75, .36); f.slab(STONE, c + sg * (hw - .3) - .36, c + sg * (hw - .3) + .36, -.8, 1.5, .38)
                if lod < 2:
                    for sg in (-1, 1): f.slab(TRIM2, c + sg * hw - .3, c + sg * hw + .3, H2 - .5, H2 + .35, .3, -.4)
                    yaw = math.degrees(math.atan2(f.F.n[0], f.F.n[2])); p = f.P(c, H2 + 1.35, .12)
                    with m.at(p, yaw), m.open_ok(): m.poly(TRIM2, [(.52 * math.cos(t), .52 * math.sin(t), .06) for t in np.linspace(0, 6.283, 17)[:-1]], normal=(0, 0, 1)); m.poly(STONE, [(.36 * math.cos(t), .36 * math.sin(t), .09) for t in np.linspace(0, 6.283, 17)[:-1]], normal=(0, 0, 1))
    with m.part('addition roof'), m.open_ok():
        m.sweep(ROOF, [(.42, 15.75), (.42, 15.9), (-3.65, 18.95), (-3.95, 18.95), (-4.1, 15.2), (0, 15.2)], ring, closed=True, y=0.0)
        m.poly('roof_flat', [(p[0], 15.3, p[1]) for p in ring], normal=(0, 1, 0))
        if near:
            for x, z in ((1880, -232), (1895, -228), (1903, -238)): q = L(x, z); m.box('steel', q[0] - 2, 15.3, q[1] - 1.6, q[0] + 2, 17.3, q[1] + 1.6, bevel=.05)

    # ---------------------------------------------------------------- curved entrance: tall wall, lower colonnade, glazed walk
    def arcf(cx, cz, R, x):  return -math.sqrt(max(R * R - (x - cx) ** 2, 0)) + cz
    def arc(cx, cz, R, xe, xw, n): t = np.linspace(math.asin((xe - cx) / R), math.asin((xw - cx) / R), n + 1); return [L(cx + R * math.sin(k), cz - R * math.cos(k)) for k in t]
    CI, CO = (1878.6, -237.9, 19.8), (1879.6, -231.7, 32.9)
    with m.part('entrance'):
        n = (18, 9, 5)[lod]; p = arc(*CI, 1894.6, 1862.6, n)
        for a, b in zip(p[:-1], p[1:]): f = Face(m, a, b); f.build([(NEW, B0, 9.7)], thick=.45, ends=False)
        with m.open_ok():
            m.sweep(PALE, rect_section(-.5, .14, 0, .5), p, y=9.6); m.sweep(PALE, rect_section(-.1, .06, 0, .22), p, y=6.4); m.poly('roof_flat', [(q[0], 9.3, q[1]) for q in p], normal=(0, 1, 0))
        if near:
            word = 'CHAMPAIGN COUNTY COURTHOUSE'; cxl, czl = L(CI[0], CI[1]); R = CI[2] + .07; adv = .56; th0 = math.asin((1876.6 - CI[0]) / R)
            for i, ch in enumerate(word):                        # letters follow the curve, reading left to right from Main Street (east to west)
                t = th0 - (i + .5) * adv / R; nn = (math.sin(t), -math.cos(t))
                if ch != ' ': m.lettering('steel', ch, (cxl + R * nn[0], 8.35, czl + R * nn[1]), nn, height=.6, depth=.06, weight=.2)
            for t in (.62, .36, .1, -.16):
                nn = (math.sin(t), -math.cos(t)); q = np.array([cxl, czl]) + np.array(nn) * (CI[2] - .02)
                with m.at((q[0], 7.35, q[1]), math.degrees(math.atan2(nn[0], nn[1]))): m.box(PALE, -.52, -.45, 0, .52, .5, .12, bevel=.03); m.box(SMOOTH, -.36, -.3, .1, .36, .34, .15, bevel=.02)
        # outer curved wall
        nb = 11; q = arc(*CO, 1897.6, 1861.6, nb)
        for k, (a, b) in enumerate(zip(q[:-1], q[1:])):
            f = Face(m, a, b); mid = (a + b) / 2 + A; entr = abs(mid[0] - 1877.7) < 3.2
            if lod == 2: f.flat.append((f.L / 2, f.L - 1.2, 2.9, .5))
            elif not entr: f.op(window(f.L / 2, f.L - 1.25, 2.75, sill=.75, grid=(3, 2), frame_slot='steel', frame=.08, reveal=.32)) if near else f.win(f.L / 2, f.L - 1.25, 2.75, .75)
            else: f.op(window(f.L / 2, f.L - .7, 3.4, sill=.08, grid=(4, 2), frame_slot='steel', frame=.09, reveal=.32)) if near else f.win(f.L / 2, f.L - .7, 3.4, .08)
            f.build([(NEW, B0, 5.6)], thick=.45, ends=False)
            if lod < 2 and not entr:
                for u0, u1 in ((0, .62), (f.L - .62, f.L)): f.slab(PALE, u0, u1, 3.5, 3.8, .09, bevel=.02); f.slab(NEW, u0, u1, -.5, 3.5, .06)
        with m.open_ok():
            m.sweep(PALE, rect_section(-.5, .16, 0, .3), q, y=5.55); m.sweep(PALE, rect_section(-.1, .06, 0, .16), q, y=4.5)
            inn = arc(*CI, 1894.6, 1862.6, 11); 
            for a, b, c_, d in zip(q[:-1], q[1:], inn[1:], inn[:-1]): m.poly('steel', [(a[0], 5.5, a[1]), (b[0], 5.5, b[1]), (c_[0], 5.5, c_[1]), (d[0], 5.5, d[1])], normal=(0, 1, 0)); m.poly('steel', [(a[0], 5.3, a[1]), (b[0], 5.3, b[1]), (c_[0], 5.3, c_[1]), (d[0], 5.3, d[1])], normal=(0, -1, 0))
        for e in (q[0], q[-1]):
            m.box(NEW, e[0] - .75, B0, e[1] - .75, e[0] + .75, 6.5, e[1] + .75); m.box(PALE, e[0] - .9, 6.5, e[1] - .9, e[0] + .9, 6.85, e[1] + .9, bevel=.04)
        for a, b in ((q[-1], p[-1]), (p[0], q[0])): Face(m, a, b).build([(NEW, B0, 5.5)], thick=.3)
    with m.part('walk'):
        x0, x1 = L(1874.0, 0)[0], L(1881.0, 0)[0]; z0, z1 = L(0, -270)[1], L(0, -263.6)[1]
        m.box('steel', x0, 3.72, z0, x1, 4.02, z1, bevel=.04 if near else 0)
        if lod < 2:
            m.box(DARK, x0 + .3, 3.66, z0 + .3, x1 - .3, 3.72, z1)
            for x in (x0 + .35, x1 - .35):
                for k in range(3): z = z0 + .5 + k * 2.6; m.box('steel', x - .09, -.4, z - .09, x + .09, 3.72, z + .09); m.box(PALE, x - .22, -.4, z - .22, x + .22, .35, z + .22, bevel=.03)
            for x in np.linspace(x0 + 1.2, x1 - 1.2, 4):
                for z in (z0 + 1.6, z0 + 4.4): m.box('lamp', x - .14, 3.63, z - .14, x + .14, 3.67, z + .14)

    # ================================================================ forecourt
    with m.part('grounds'):
        g = site.ground
        for x, z in ((1804.2, -270.0), (1817.0, -271.6), (1838.5, -271.6), (1859.0, -271.5), (1884.8, -271.5), (1901.5, -271.0), (1918.5, -270.0), (1803.6, -254.5), (1803.6, -243.8), (1803.6, -231.0)): p = L(x, z); acorn_lamp(m, p[0], g(x, z) - .05, p[1])
        if lod < 2:
            def low_wall(x0, z0, x1, z1): a = L(x0, z0); b = L(x1, z1); y = g((x0 + x1) / 2, (z0 + z1) / 2); m.box(NEW, a[0], y - .5, a[1], b[0], y + .42, b[1]); m.box(PALE, a[0] - .06, y + .42, a[1] - .06, b[0] + .06, y + .56, b[1] + .06, bevel=.03)
            low_wall(1865.0, -268.9, 1871.5, -268.2); low_wall(1884.0, -268.9, 1890.5, -268.2); low_wall(1896.5, -266.2, 1902.5, -265.5)
            for x, z in ((1872.8, -267.2), (1882.4, -267.2), (1893.8, -265.8)):
                p = L(x, z); y = g(x, z); m.lathe(SMOOTH, [(.38, y - .1), (.5, y + .7), (.55, y + .72), (.55, y + .82), (0, y + .8)], centre=(p[0], 0, p[1]), segs=10 if near else 6); m.lathe('juniper', [(.42, y + .8), (.5, y + 1.05), (.3, y + 1.35), (0, y + 1.42)], centre=(p[0], 0, p[1]), segs=8 if near else 5)
        # war memorial at the north-west corner: dark granite panels in a shallow arc, taller centre, flagpoles, hedges
        mx, mz = 1809.6, -271.2; c = L(mx, mz); y = g(mx, mz); ang = math.degrees(math.atan2(-.72, -.7))
        with m.at((c[0], y, c[1]), ang):
            for x, w, h, z in ((0, 1.7, 2.7, 0), (-1.75, 1.7, 1.95, .12), (1.75, 1.7, 1.95, .12), (-3.4, 1.55, 1.8, .42), (3.4, 1.55, 1.8, .42)):
                if lod < 2: m.box(BLACK, x - w / 2, -.4, z - .14, x + w / 2, h, z + .14, bevel=.02)
            if lod < 2:
                m.box(PALE, -4.6, -.4, -.5, 4.6, .12, 2.6, bevel=.03); m.box(BLACK, -2.4, -.3, 1.7, -.7, .5, 2.2, bevel=.03); m.box(BLACK, .7, -.3, 1.7, 2.4, .5, 2.2, bevel=.03)
                hedge(m, -4.4, .9, -2.7, 2.2, .1, .75); hedge(m, 2.7, .9, 4.4, 2.2, .1, .75)
            if near: m.box(PALE, -.62, 1.55, .14, .62, 2.35, .17)
            for i, x in enumerate((-3.6, -2.2, 0, 2.2, 3.6)): flagpole(m, x, 0, -.95, 8.2 if x else 10.2, flag=('wood_white', RED, 'wood_white', RED, 'wood_white')[i], yaw=-ang + 14 + 6 * i, size=(1.45, .85) if x else (2.1, 1.2))
        if lod < 2:                                              # brick path from the portal and the west door to the public walks
            for k in range(6): z = -267.2 - k * 1.45; a, b = L(1824.6, z - 1.45), L(1828.5, z); y = g(1826.5, z - .7); m.box(PALE, a[0], y - .3, a[1], b[0], y + .05, b[1])
        # beds along the north front
        if near:
            rng = np.random.default_rng(5); P = []
            for x0, x1, z0, z1 in ((1812.5, 1821.2, -268.2, -266.4), (1832.2, 1843.0, -268.2, -266.4)):
                for _ in range(16): x, z = rng.uniform(x0, x1), rng.uniform(z0, z1); q = L(x, z); P.append((q[0], q[1]))
            grass_bed(m, P, .15, BRICK if False else 'juniper')
        for x0, z0, x1, z1 in ((1845.5, -262.5, 1846.6, -252.0), (1806.6, -238.6, 1807.6, -229.0), (1806.6, -262.5, 1807.6, -250.5)): a, b = L(x0, z0), L(x1, z1); hedge(m, a[0], a[1], b[0], b[1], .2, .75)
    build.clocks = clocks
    return m, site


def patch(d, site):
    A = np.array(site.anchor); L = lambda x, z: [round(x - A[0], 2), round(z - A[1], 2)]
    d['name'] = 'Champaign County Courthouse'; d['skip'] = ['Champaign County Courthouse', 'courthouse']; d['hide']['names'] = ['Champaign County Courthouse']; d['hide']['pad'] = 1.5; d['lod'] = [110, 380, 3800]
    f = lambda p, y0, a, y1, pw, c: {'pos': [L(*p)[0], y0, L(*p)[1]], 'aim': [L(*a)[0], y1, L(*a)[1]], 'power': pw, 'cone': c}
    d['flood'] = [f((1812, -284), 1.0, (1826.5, -262), 18.0, 5.0, 40), f((1842, -284), 1.0, (1828, -262), 13.0, 4.0, 44), f((1797, -236), 1.0, (1812, -244), 10.0, 2.6, 42), f((1893, -277), 1.0, (1886, -250), 9.0, 3.0, 44)]
    for q in d['flood']: q['color'] = [1, .84, .62]
    d['clocks'] = build.clocks
    ring = d['collide'][:1]; arc = [(1861.6, -259.2), (1866.5, -262.0), (1873.0, -264.1), (1874, -264.3)]; arc2 = [(1881, -264.5), (1886, -264.0), (1892, -262.2), (1897.6, -259.2)]
    d['collide'] = ring; d['collideLines'] = [[v for p in a for v in p] for a in (arc, arc2)] + [[1822.35, -264.5, 1822.35, -266.35, 1824.8, -266.35], [1828.3, -266.35, 1830.75, -266.35, 1830.75, -264.5]]
    d['circles'] = [[1809.6, -271.2, 1.2], [1811.6, -272.9, 1.0], [1807.6, -269.5, 1.0]]


if __name__ == '__main__': finish(SLUG, build, patch, fast=os.environ.get('CH_FAST') == '1', subst={'interior': 'steel', 'roof_flat': 'roof_brown'})
