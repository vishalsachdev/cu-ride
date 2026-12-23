"""Champaign City Building (slug citybldg), 102 N Neil St, 1937, architect George Ramey, art deco.

Data: outline (venues.json / OSM), live ground, lidar roof heights: low west and north wing 10 m, main wing 13.6 m, tower corner caps 21-22 m, central bays 22.4 m,
crown wall 25 m, pyramid 30 m, lantern 34 m. Look: photographs named in citybldg.md (looked at, facts written down, modelled by hand).
Local metres around the anchor, x east, z south. Run on the M2: .venv/bin/python tools/hero/citybldg.py   (CH_FAST=1 for a quick look, never ship it)
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from civic_lib import *

SLUG = 'citybldg'
BRICK = os.environ.get('CB_BRICK', 'brick_city' if 'brick_city' in SLOTS else 'brick_blond')
ST = 'stone_city' if 'stone_city' in SLOTS else 'limestone_beige'
LIME = alias('@lime', ST, 0); ASH = LIME
TEAL, CU, ROOF = 'paint_teal', 'copper', 'roof_brown'; BLIND = alias('@blind', 'limestone', 0)
HB = 13.6; HL = 10.0


def build(lod=0):
    site = Site('Champaign City Building'); B0 = fit(site, -1279.0, -734.0, .12); m = Model(SLUG, lod=lod, seed=7); near = lod == 0; Face.BLIND = BLIND
    brng = np.random.default_rng(5)
    A = np.array(site.anchor); GY = lambda f, u: max(0.0, round(site.ground(*(f.P(u, 0, .3)[[0, 2]] + A)), 2))      # live ground at a door: its sill follows the terrain

    def tw(f, u, w, h, sill, blind=None, lit=None):
        """Teal metal window: a fixed low light under a pair of casements."""
        if blind is None and brng.random() < .6: blind = 0          # the photographs show few drawn blinds
        f.win(u, w, h, sill, frame=TEAL, reveal=.28, grid=(1, 1), blind=blind, fw=.08)
        if near:
            f.after.append(lambda: f.slab(TEAL, u - w / 2 + .05, u + w / 2 - .05, sill + h * .24, sill + h * .24 + .09, -.18, -.27)); f.after.append(lambda: f.slab(TEAL, u - .035, u + .035, sill + h * .24, sill + h - .05, -.19, -.27))
    def spandrel(f, u, w, y0, y1, disc=False):
        """Recessed panel with a small T in low relief, or a roundel."""
        if lod: return
        f.after.append(lambda: f.slab(LIME, u - w / 2, u + w / 2, y1 - .1, y1, .06)); f.after.append(lambda: f.slab(LIME, u - w / 2, u + w / 2, y0, y0 + .1, .06))
        ym = (y0 + y1) / 2
        if disc:
            def d():
                with m.open_ok():
                    n = 16; pr = [[f.P(u + r * math.cos(t), ym + r * math.sin(t), o) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)] for r, o in ((.3, .0), (.3, .07), (.22, .09))]
                    for a, b in zip(pr[:-1], pr[1:]):
                        for i in range(n): j = (i + 1) % n; q = [a[i], a[j], b[j], b[i]]; m.poly(LIME, q, normal=np.mean(q, 0) - f.P(u, ym, -.4))
                    m.poly(LIME, pr[-1], normal=f.F.n)
            f.after.append(d)
        else:
            f.after.append(lambda: (f.slab(BRICK, u - .19, u - .12, ym - .3, ym + .22, .05), f.slab(BRICK, u + .12, u + .19, ym - .3, ym + .22, .05), f.slab(BRICK, u - .19, u + .19, ym + .16, ym + .24, .05), f.slab(LIME, u - .05, u + .05, ym - .12, ym + .02, .06)))
    def flutes(f, u0, u1, y0, y1, out, n, slot=LIME):
        if lod == 2: return
        f.slab(slot, u0, u1, y0, y1, out)
        if near:
            w = (u1 - u0) / n
            for k in range(n): f.slab(slot, u0 + (k + .22) * w, u0 + (k + .78) * w, y0, y1 + .05, out + .07, out - .01, bevel=.02)
    def leaves(f, u, y0, y1, out, n=3):
        """Chain of pointed leaves above a window column."""
        if lod: return
        h = (y1 - y0) / n
        for k in range(n):
            y = y0 + k * h
            for sg in (-1, 1): m.relief(LIME, f.F, [(u, y + .04), (u + sg * .16, y + h * .42), (u + sg * .13, y + h * .82), (u, y + h * .98)][::sg], out + .1, d0=0.0)
            f.slab(LIME, u - .025, u + .025, y, y + h, out + .14)
    def dentils(f, y, h, u0=None, u1=None, out=.12, p=.36, slot=LIME):
        u0 = 0 if u0 is None else u0; u1 = f.L if u1 is None else u1
        if lod == 2: return
        f.slab(slot, u0, u1, y, y + h, out)
        if near:
            n = max(1, int((u1 - u0) / p))
            for k in range(n): u = u0 + (k + .5) * (u1 - u0) / n; f.slab(slot, u - .09, u + .09, y + h * .15, y + h * .8, out + .07, out - .01)
    def base(f, y=.95): 
        if lod < 2: f.slab(LIME, -.06, f.L + .06, B0, y, .1, bevel=.03 if near else 0)
    def line(f, y, h=.12, out=.05, u0=0, u1=None): 
        if lod < 2: f.slab(LIME, u0, f.L if u1 is None else u1, y, y + h, out)

    # ================================================================ the tower
    X0, X1, Z0, Z1 = -25.75, -12.15, -2.95, 10.4; CW = 3.65; PJ = .42
    FL = ((6.25, 3.0), (10.65, 2.35), (14.05, 2.35), (17.35, 2.25))       # window sills and heights of the four upper floors
    r = ccw(rect_ring(X0, Z0, X1, Z1))
    with m.part('tower'):
        for i in range(4):
            a, b = r[i], r[(i + 1) % 4]; nm = edge_name(a, b); F0 = Face(m, a, b); L = F0.L; low = {'W': B0, 'S': B0, 'N': HL - .6, 'E': HB - .6}[nm]; c = L / 2
            pt = lambda u, d=0.0: F0.P(u, 0, d)[[0, 2]]
            # corner blocks
            for k, (u0, u1) in enumerate(((0, CW), (L - CW, L))):
                f = Face(m, pt(u0), pt(u1)); uc = CW / 2 + (-.12 if k == 0 else .12) * 0
                louvre = nm == 'S' and k == 1
                for j, (s, h) in enumerate(FL):
                    if s < low + .3: continue
                    if louvre and j in (0, 1, 2) and lod < 2:
                        f.op(Op(uc, 1.15, h, sill=s, fill='void', reveal=.28, cap_slot=TEAL))
                        if near: f.after.append(lambda s=s, h=h: [m.poly(LIME, [f.P(uc - .55, s + y, -.2), f.P(uc + .55, s + y, -.2), f.P(uc + .55, s + y + .16, -.08), f.P(uc - .55, s + y + .16, -.08)][::1], normal=f.F.n * .6 + np.array([0, -.8, 0]) * -1) for y in np.arange(.08, h - .1, .23)])
                    else: tw(f, uc, 1.2, h, s)
                    if j: spandrel(f, uc, 1.15, FL[j - 1][0] + FL[j - 1][1] + .12, s - .06, disc=(j == 1))
                if low < 1:
                    tw(f, uc, 1.2, 2.5, 1.95)
                f.build([(BRICK, low, 19.95)], thick=.5)
                if low < 1: base(f); line(f, 5.0, .14, .07); line(f, 5.75, .14, .05)
                if near:                                            # soldier line under the frieze and thin stone jambs beside the window column
                    dentils(f, 19.6, .22, uc - .6, uc + .6, out=.04, p=.2, slot=BRICK)
                    for u in (uc - .78, uc + .7): f.slab(BRICK, u, u + .08, max(low, 6.0), 19.6, .045)
            # central bay
            f = Face(m, pt(CW, PJ), pt(L - CW, PJ)); cc = f.L / 2; us = (cc - 1.78, cc, cc + 1.78)
            for j, (s, h) in enumerate(FL):
                if s < low + .3: continue
                for u in us: tw(f, u, 1.22, h, s)
                if j:
                    for u in us: spandrel(f, u, 1.2, FL[j - 1][0] + FL[j - 1][1] + .12, s - .06)
            if nm == 'S':
                for u in us: tw(f, u, 1.0, 2.7, 1.95)
            if nm == 'W':
                if lod < 2: f.op(Op(cc, 2.7, 3.95, sill=0, fill='void', reveal=1.5, cap_slot='steel'))
                else: f.flat.append((cc, 2.7, 3.9, .05))
            f.build([(ASH, low, 5.25), (BRICK, 5.25, 19.95), (LIME, 19.95, 22.4)] if low < 1 else [(BRICK, low, 19.95), (LIME, 19.95, 22.4)], thick=.5 if nm != 'W' else 1.6)
            with m.open_ok():
                for u, sg in ((CW, -1), (L - CW, 1)): p0, p1 = F0.P(u, 0, 0), F0.P(u, 0, PJ); m.poly(BRICK, [p0 + V3(0, low, 0), p1 + V3(0, low, 0), p1 + V3(0, 22.4, 0), p0 + V3(0, 22.4, 0)], normal=F0.F.t * sg)
                q = [F0.P(CW, 22.4, PJ), F0.P(L - CW, 22.4, PJ), F0.P(L - CW, 22.4, -2.2), F0.P(CW, 22.4, -2.2)]; m.poly(LIME, q, normal=(0, 1, 0))
                for u, sg in ((CW, -1), (L - CW, 1)): m.poly(LIME, [F0.P(u, 19.9, 0), F0.P(u, 22.4, 0), F0.P(u, 22.4, -2.2), F0.P(u, 19.9, -2.2)], normal=F0.F.t * sg)
            if lod < 2:
                y0 = max(low, 5.95)
                for u in (cc - .89, cc + .89): f.slab(BRICK, u - .13, u + .13, y0, 19.95, .12); f.slab(LIME, u - .07, u + .07, 19.9, 22.62, .2)
                for u in (cc - 2.58, cc + 2.58): f.slab(BRICK, u - .1, u + .1, y0, 19.95, .1)
                flutes(f, .06, .62, 20.0, 22.3, .05, 4); flutes(f, f.L - .62, f.L - .06, 20.0, 22.3, .05, 4)
                for u in us: leaves(f, u, 19.95, 22.15, .02)
                for u, h in ((cc - 2.58, 22.62), (cc + 2.58, 22.62)): f.slab(LIME, u - .06, u + .06, 19.9, h, .18)
            if low < 1 and lod < 2:                                 # rusticated ground floor, balcony on small brackets
                for u0, u1 in (((-.04, cc - 1.36), (cc + 1.36, f.L + .04)) if nm == 'W' else ((-.04, f.L + .04),)): f.slab(LIME, u0, u1, B0, .95, .12, bevel=.03 if near else 0)
                if near:
                    for y in (1.65, 2.3, 2.95, 3.6, 4.25):
                        for u0, u1 in (((.0, .85), (f.L - .85, f.L)) if nm == 'S' else ((0, cc - 1.45), (cc + 1.45, f.L))): f.slab(ASH, u0, u1, y - .56, y, .07, bevel=.025)
                f.slab(LIME, cc - 2.65, cc + 2.65, 5.02, 5.3, 1.0, bevel=.04 if near else 0); f.slab(LIME, cc - 2.65, cc + 2.65, 5.3, 6.0, .98, .82); f.slab(LIME, cc - 2.72, cc + 2.72, 6.0, 6.14, 1.05, .74, bevel=.02 if near else 0)
                for u in (cc - 2.65, cc + 2.49): f.slab(LIME, u, u + .16, 5.3, 6.0, .85)
                if near:
                    for k in range(11): u = cc - 2.3 + k * .46; f.slab(LIME, u - .09, u + .09, 4.78, 5.02, .7, bevel=.02)
                    for k in range(5): u = cc - 2.0 + k * 1.0; flutes(f, u - .22, u + .22, 5.38, 5.92, .98, 3)
            if nm == 'W' and lod < 2:
                p = f.P(cc, 4.28, .02); 
                if near: m.lettering('steel', 'CITY BUILDING', p, (f.F.n[0], f.F.n[2]), height=.34, depth=.05, weight=.16)
                g = Face(m, f.P(cc - 1.35, 0, -1.3)[[0, 2]], f.P(cc + 1.35, 0, -1.3)[[0, 2]]); g.pane('glass', 0, 2.7, .1, 3.9, 0, lit=.1)
                for u in (0, .62, 1.32, 2.02, 2.62): g.slab(TEAL, u, u + .07, .1, 3.9, .08)
                for y in (.1, 2.45, 3.82): g.slab(TEAL, 0, 2.7, y, y + (.22 if y < 1 else .1), .09)
                if near:
                    for u in (1.2, 1.46): g.slab('steel', u, u + .04, .95, 1.75, .16, .1)
                    q = f.P(cc, 3.86, -.7); m.lathe('lamp', [(.2, 3.6), (.26, 3.78), (0, 3.86)], centre=(q[0], 0, q[2]), segs=10)
                    for u in (cc - 1.42, cc + 1.32): f.slab(LIME, u, u + .1, .1, 4.05, .1)
                q0 = f.P(cc - 1.9, 0, 0); q1 = f.P(cc + 1.9, 0, .9); m.box(LIME, q0[0], B0, q0[2], q1[0], .1, q1[2])
        for sx in (0, 1):                                           # stepped stone caps on the four corners
            for sz in (0, 1):
                xa, xb = (X0, X0 + CW) if sx == 0 else (X1 - CW, X1); za, zb = (Z0, Z0 + CW) if sz == 0 else (Z1 - CW, Z1); ox, oz = (0, 1) if sx == 0 else (1, 0), (0, 1) if sz == 0 else (1, 0)
                for k, (ins, y0, y1) in enumerate(((-.05, 19.95, 20.62), (.16, 20.62, 20.86), (.5, 20.86, 21.12), (.95, 21.12, 21.42))):
                    x0 = xa + (ins if sx == 0 else 0); x1 = xb - (ins if sx else 0); z0 = za + (ins if sz == 0 else 0); z1 = zb - (ins if sz else 0); m.box(LIME, x0, y0, z0, x1, y1, z1, bevel=.05 if near else 0)
        if near:
            for i in range(4):
                f = Face(m, r[i], r[(i + 1) % 4])
                for u0 in (.15, f.L - CW + .15):
                    for k in range(9): u = u0 + k * .4; f.slab(LIME, u, u + .22, 20.08, 20.48, .11, .04, bevel=.02)

    # ---------------------------------------------------------------- crown, copper pyramid, lantern, mast
    cx, cz = (X0 + X1) / 2, (Z0 + Z1) / 2
    with m.part('crown'):
        h = 5.75; ch = 1.75; st = .4; ring = []
        for (sx, sz, order) in ((1, 1, 0), (1, -1, 1), (-1, -1, 0), (-1, 1, 1)):      # counter-clockwise on the map: SE, NE, NW, SW
            q = [(h - ch - st, h), (h - ch - st, h - st), (h - st, h - ch - st), (h, h - ch - st)]; q = q if order == 0 else q[::-1]; ring += [(cx + sx * a, cz + sz * b) for a, b in q]
        ring = ccw(np.array(ring)); H0, H1 = 21.0, 25.0
        for i in range(len(ring)):
            f = Face(m, ring[i], ring[(i + 1) % len(ring)])
            if f.L > 5:
                c = f.L / 2; us = (c - 1.55, c, c + 1.55)
                for u in us:
                    if near or lod == 1: tw(f, u, .72, 1.55, 22.62, blind=0)
                    else: f.flat.append((u, .7, 1.5, 22.6))
                f.build([(BRICK, H0, H1)], thick=.35)
                if lod < 2:
                    for u in us: leaves(f, u, 24.2, 24.95, .0, n=2)
                    for u in (c - 2.35, c - .78, c + .78, c + 2.35): f.slab(LIME, u - .05, u + .05, 23.4, 25.05, .1)
                    flutes(f, .1, .75, 23.3, 24.95, .02, 4); flutes(f, f.L - .75, f.L - .1, 23.3, 24.95, .02, 4)
            else:
                f.build([(BRICK, H0, H1)], thick=.0, ends=False) if lod == 2 else f.build([(BRICK, H0, H1)], thick=.2, ends=False)
                if f.L > 2 and lod < 2: flutes(f, f.L / 2 - .5, f.L / 2 + .5, 21.4, 24.75, .06, 5); flutes(f, f.L / 2 - .46, f.L / 2 + .46, 21.3, 23.0, .3, 4); f.slab(LIME, f.L / 2 - .8, f.L / 2 + .8, 21.3, 22.45, .24, bevel=.04 if near else 0); f.slab(LIME, f.L / 2 - 1.0, f.L / 2 + 1.0, 21.3, 21.95, .45)
        o = h + .12; k = ch + st; oct_ = ccw(np.array([(cx + a, cz + b) for a, b in ((o - k, o), (o, o - k), (o, -o + k), (o - k, -o), (-o + k, -o), (-o, -o + k), (-o, o - k), (-o + k, o))]))
        m.prism(CU, oct_, 24.98, 25.14)
        P = [(0.0, 0.0)]; N = 11
        for i in range(N):                                          # terraced sheets: a flat run and a small riser each
            d0, d1 = i * 4.75 / N, (i + 1) * 4.75 / N; y = lambda d: 5.05 * (d / 4.75) ** .86
            P += [(d1 - .05, y(d0) + (y(d1) - y(d0)) * .72), (d1, y(d1))] if near else ([(d1, y(d1))] if i % 3 == 2 or i == N - 1 else [])
        with m.open_ok(): m.roof_hip(CU, oct_, 25.12, profile=P, overhang=0, thick=.05)
        for w, y0, y1 in ((1.0, 29.5, 31.1), (.72, 31.1, 32.55), (.46, 32.55, 33.75)):
            m.box(CU, cx - w, y0, cz - w * .62, cx + w, y1, cz + w * .62, bevel=.03 if near else 0); m.box(CU, cx - w * .62, y0, cz - w, cx + w * .62, y1, cz + w, bevel=.03 if near else 0)
            if lod < 2: m.box(CU, cx - w * .8, y0, cz - w * .8, cx + w * .8, y1 + .16, cz + w * .8)
        if near:
            for ox, oz in ((1, 0), (-1, 0), (0, 1), (0, -1)): m.box('steel', cx + ox * .72 - (.02 if ox else .13), 31.6, cz + oz * .72 - (.02 if oz else .13), cx + ox * .74 + (.02 if ox else .13), 32.15, cz + oz * .74 + (.02 if oz else .13))
        m.box(CU, cx - .34, 33.7, cz - .34, cx + .34, 34.15, cz + .34)
        with m.open_ok(): m.lathe('steel', [(.1, 34.1), (.085, 41), (.05, 41.1), (.03, 47.5), (0, 47.5)], centre=(cx, 0, cz), segs=(8, 5, 3)[lod])
        if lod < 2:
            m.beam('steel', (cx - 1.0, 35.2, cz), (cx + 1.0, 35.9, cz), .06)
            for x, y in ((cx - 1.0, 35.2), (cx + 1.0, 35.9)): m.box('steel', x - .05, y - .5, cz - .05, x + .05, y + 1.2, cz + .05)
            for i, (ox, oz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):                  # floodlights on the eave and the corner caps
                m.box('steel', cx + ox * 5.9 - .14, 25.2, cz + oz * 3.9 - .14, cx + ox * 5.9 + .14, 25.5, cz + oz * 3.9 + .14)
        if near:
            for i in range(4):
                f = Face(m, r[i], r[(i + 1) % 4])
                for u in (f.L / 2 - 2.4, f.L / 2, f.L / 2 + 2.4): p = f.P(u, 22.4, -.25); m.box('lamp', p[0] - .1, 22.4, p[2] - .1, p[0] + .1, 22.52, p[2] + .1)

    # ================================================================ low wing: west front, north-west pavilion with its bow, Chester Street front
    XW = -25.45; ZN = -10.6; bend = np.array([-6.18, -10.81]); ne = np.array([30.15, .87]); dN = unit(bend - ne); hi_end = bend - dN * 4.9       # the main wing starts where lidar jumps from 10 to 13.6 m
    def frieze(f, y, u0=0, u1=None):
        """Scalloped stone band below the parapet."""
        u1 = f.L if u1 is None else u1
        if lod < 2: f.slab(LIME, u0, u1, y, y + .26, .07)
        if near:
            n = max(1, int((u1 - u0) / .42)); w = (u1 - u0) / n
            for k in range(n): u = u0 + k * w; m.relief(LIME, f.F, [(u + .02, y + .22), (u + w * .22, y + .02), (u + w * .5, y - .05), (u + w * .78, y + .02), (u + w - .02, y + .22)], .13)
    def coping(f, y, back=.5):
        if lod < 2: f.slab(LIME, -.05, f.L + .05, y - .02, y + .12, .08, -back)
    with m.part('west wing'):
        f = Face(m, (XW, ZN + 1.3), (XW, Z0)); us = [f.L * k for k in (.2, .52, .84)]
        for u in us:
            tw(f, u, 1.0, 2.0, 6.35)
            for d in (-.52, .52): tw(f, u + d, .72, 2.75, 1.75)
        f.build([(BRICK, B0, HL)]); base(f); line(f, 4.95); line(f, 5.6); line(f, 9.35, .1); coping(f, HL)
        for u in us: dentils(f, 8.62, .34, u - .62, u + .62, out=.05, p=.24)
        f = Face(m, (XW + 1.3, ZN), (XW, ZN + 1.3)); tw(f, f.L / 2, .8, 2.0, 6.35); tw(f, f.L / 2, .8, 2.75, 1.75); f.build([(BRICK, B0, HL)]); base(f); line(f, 4.95); line(f, 5.6); line(f, 9.35, .1); coping(f, HL)
    def frame(f, u0, u1, y0, y1):
        """Fluted stone border of a bay with a dentilled head."""
        if lod == 2: return
        for a, b in ((u0, u0 + .3), (u1 - .3, u1)): f.after.append(lambda a=a, b=b: flutes(f, a, b, y0, y1, .07, 2))
        f.after.append(lambda: dentils(f, y1 - .3, .3, u0 + .3, u1 - .3, out=.05, p=.3))
    def triple(f, c, sill, h, w=1.12, gap=1.42, brown=0.0, rel=True):
        for d in (-gap, 0, gap):
            tw(f, c + d, w, h, sill)
            if brown and lod < 2: f.after.append(lambda d=d: f.slab(ROOF, c + d - w / 2, c + d + w / 2, sill + h + .04, sill + h + brown, .02))
            if rel: spandrel(f, c + d, w, sill - 1.3, sill - .1)
    with m.part('chester front'):
        # bow in the middle of the pavilion
        f = Face(m, (-16.7, ZN - .15), (XW + 1.3, ZN)); L = f.L; bw = 3.3; c = L / 2
        for u in (.95, L - .95): tw(f, u, .85, 2.1, 6.25); tw(f, u, .85, 2.75, 1.75)
        f.build([(BRICK, B0, HL)]); base(f); line(f, 4.95); line(f, 5.6); line(f, 9.35, .1); coping(f, HL)
        for u in (.95, L - .95): dentils(f, 8.55, .34, u - .5, u + .5, out=.05, p=.24)
        n = (7, 5, 3)[lod]; th = np.linspace(-1, 1, n + 1); pts = [f.P(c + t * bw / 2 * 1.02, 0, .95 * (1 - t * t) ** .6)[[0, 2]] for t in th]
        for k, (a, b) in enumerate(zip(pts[:-1], pts[1:])):
            g = Face(m, a, b)
            if k in ((1, 3, 5) if n == 7 else (1, 2, 3) if n == 5 else (1,)): tw(g, g.L / 2, min(.6, g.L * .85), 2.6, 5.95); 
            elif near: g.after.append(lambda g=g: flutes(g, .04, g.L - .04, 5.8, 8.6, .02, 3))
            if k == n // 2: tw(g, g.L / 2, min(.6, g.L * .85), 2.6, 1.75)
            g.build([(BRICK, B0, 9.05)], thick=.25, ends=False); base(g); line(g, 4.95); line(g, 5.6, .16, .1); dentils(g, 8.65, .32, p=.24, out=.05)
        with m.open_ok(): m.poly(LIME, [(p[0], 9.05, p[1]) for p in pts], normal=(0, 1, 0))
        # straight part with the entrance under a triple window, narrow stone panel
        f = Face(m, (bend[0], bend[1]), (-16.7, ZN - .15)); bx = lambda x: f.u(x, f.a[1]); cb = bx(-12.9); cp = bx(-8.45)
        triple(f, cb, 5.75, 2.1, brown=.85)
        if lod < 2:
            f.op(Op(cb, 3.9, 3.05 - GY(f, cb), sill=GY(f, cb), fill='void', reveal=1.0, cap_slot=BRICK)); 
        else: f.flat.append((cb, 3.8, 3, .05))
        tw(f, cp, 1.0, 2.6, 1.0); f.build([(BRICK, B0, HL)], thick=1.1); base(f, .55); frieze(f, 9.05); coping(f, HL); line(f, 3.6, .2, .05, cb - 2.0, cb + 2.0); frame(f, cb - 2.45, cb + 2.45, .55, 8.95)
        if lod < 2:
            f.slab(LIME, cp - .48, cp + .48, 3.9, 8.55, .03); flutes(f, cp - .85, cp - .55, .6, 8.8, .06, 2); flutes(f, cp + .55, cp + .85, .6, 8.8, .06, 2); dentils(f, 8.5, .3, cp - .55, cp + .55, out=.05, p=.3)
            g = Face(m, f.P(cb - 1.95, 0, -.95)[[0, 2]], f.P(cb + 1.95, 0, -.95)[[0, 2]]); g.pane('glass', .25, 2.35, .1, 2.75, .02, lit=.1)
            for u in (.2, 1.25, 2.3): g.slab(TEAL, u, u + .08, .1, 2.8, .08)
            g.slab(TEAL, .2, 2.38, 2.1, 2.2, .08); g.slab(TEAL, .2, 2.38, 2.75, 2.85, .08); g.slab('steel', 2.65, 3.35, 1.1, 2.0, .06)
            for u in (cb - 1.0, cb + 1.0): p = f.P(u, 3.02, -.5); m.box('lamp', p[0] - .22, 3.0, p[2] - .22, p[0] + .22, 3.05, p[2] + .22)
        # first diagonal piece: the framed bay with triple windows on both floors
        for g_, (a, b) in enumerate(((hi_end, bend),)):
            f = Face(m, a, b); c = f.L / 2; triple(f, c, 5.75, 2.1, brown=.85); triple(f, c, 1.0, 2.35, rel=False); f.build([(BRICK, B0, HL)]); base(f, .55); frieze(f, 9.05); coping(f, HL); dentils(f, 4.05, .26, c - 2.0, c + 2.0, out=.05, p=.5); frame(f, .05, f.L - .05, .55, 8.95)
        if lod < 2:
            p = Face(m, (bend[0], bend[1]), (-16.7, ZN - .15)); q = p.P(p.L - .25, 0, .12); m.lathe('steel', [(.07, B0), (.07, 8.6)], centre=(q[0], 0, q[2]), segs=6); m.box('steel', q[0] - .2, 8.6, q[2] - .2, q[0] + .2, 9.0, q[2] + .2)

    # ================================================================ main wing, 13.6 m: Chester Street side, rounded east end, University Avenue side
    XE = 27.2; ZS = 10.25
    with m.part('main wing north'):
        f = Face(m, ne + dN * 1.6, hi_end); n = 6; w = f.L / n
        for k in range(n):
            c = (k + .5) * w; triple(f, c, 10.35, 1.75, rel=False); triple(f, c, 6.2, 2.1)
            if k == 2 and lod < 2: f.op(Op(c, 3.6, 3.7 - GY(f, c) * .5, sill=GY(f, c), fill='void', reveal=.35, cap_slot='steel'))
            elif k == 2: f.flat.append((c, 3.6, 3.6, .05))
            elif lod < 2: f.panel(c, 3.9, 2.7, 1.0, depth=.1); 
        f.build([(BRICK, B0, HB)]); base(f, .55); line(f, 9.75, .14); line(f, 4.6, .14); frieze(f, HB - .75); coping(f, HB)
        for k in range(n + 1): flutes(f, max(.0, k * w - .22), min(f.L, k * w + .22), .6, 9.7, .08, 2)
        if near:
            c = 2.5 * w
            for y in np.arange(.3, 3.5, .32): f.slab('steel', c - 1.75, c + 1.75, y, y + .27, -.24, -.33)
        f = Face(m, hi_end, hi_end + right_of(dN) * -6.0); f.build([(BRICK, HL - .6, HB)])              # step up from the low roof
    with m.part('east end'):
        # rounded corners: short facets between the diagonal and the south front
        a = ne + dN * 1.6; pts = [np.array([XE - 1.4, ZS]), np.array([XE - .45, ZS - .4]), np.array([XE + .05, ZS - 1.4]), np.array([30.0, 2.1]), np.array([29.75, 1.15]), a]
        for k, (p, q) in enumerate(zip(pts[:-1], pts[1:])):
            f = Face(m, p, q)
            if f.L > 5:
                for u in (f.L * .27, f.L * .73):
                    for d in (-.6, .6): tw(f, u + d, .95, 1.75, 10.35); tw(f, u + d, .95, 2.1, 6.2)
                if lod < 2: f.op(door(f.L * .5, 1.1, 2.3, sill=.05, door_slot='steel', reveal=.25)); f.panel(f.L * .22, 1.7, 2.6, 1.1, depth=.1); f.panel(f.L * .78, 1.7, 2.6, 1.1, depth=.1)
            f.build([(BRICK, B0, HB)]); base(f, .55); line(f, 9.75, .14); line(f, 4.6, .14); line(f, HB - .7, .22, .06); coping(f, HB)
    with m.part('university front'):
        f = Face(m, (X1, ZS), (XE - 1.4, ZS)); U = lambda x: x - X1; G = [1.75, 6.55, 11.15, 15.75, 20.35]         # x of the triple windows east of the portal
        for x in [-9.35, -4.1] + G[:4] + [24.0]: triple(f, U(x), 10.35, 1.75, w=1.05, gap=1.3, rel=False)
        for x in G[:3] + [15.1]: triple(f, U(x), 6.2, 2.1, w=1.05, gap=1.3)
        for x in (23.3, 24.7): tw(f, U(x), 1.0, 2.1, 6.2); tw(f, U(x), 1.0, 2.3, 1.7)
        if lod < 2:
            for x in G[:3] + [15.1]: f.panel(U(x), 3.7, 3.0, 1.0, depth=.12)
        f.build([(BRICK, B0, HB)]); base(f, .8); line(f, 9.75, .14, .07, U(-1.0)); line(f, 4.75, .14, .05, U(-1.0)); line(f, HB - .72, .2, .06); coping(f, HB)
        if near:
            for x in G[:3] + [15.1]:
                for k in range(7): u = U(x) - 1.6 + k * .53; f.slab('steel', u - .05, u + .05, 3.0, 3.5, -.1, -.12)
                for d in (-1.95, 1.95): f.slab(BRICK, U(x) + d - .16, U(x) + d + .16, .8, 9.6, .08)
        # the two-bay portal beside the tower
        g = Face(m, f.P(.05, 0, .55)[[0, 2]], f.P(11.2, 0, .55)[[0, 2]]); T = 9.75; c1, c2 = 2.95, 8.25
        for c in (c1, c2):
            triple(g, c, 6.1, 2.15, w=1.1, gap=1.36)
            if lod < 2: g.after.append(lambda c=c: [g.slab(ROOF, c + d - .55, c + d + .55, 8.32, 9.0, .03) for d in (-1.36, 0, 1.36)])
        if lod < 2: g.op(Op(c1, 4.0, 4.35 - GY(g, c1), sill=GY(g, c1), fill='void', reveal=1.3, cap_slot=BRICK)); g.panel(c2, 4.0, 3.2, .95, depth=.2)
        else: g.flat.append((c1, 4, 4.3, .05))
        g.build([(BRICK, B0, T)], thick=1.4); 
        with m.open_ok(): m.poly(LIME, [g.P(0, T), g.P(g.L, T), g.P(g.L, T, -.6), g.P(0, T, -.6)], normal=(0, 1, 0))
        line(g, T - .16, .2, .08); line(g, 4.45, .16, .05, c2 - 2.1, c2 + 2.1)
        for a, b in ((.1, .75), (5.2, 6.0), (g.L - .75, g.L - .1)): flutes(g, a, b, .8, T - .16, .1, 4); 
        if lod < 2:
            for a, b in ((.1, .75), (5.2, 6.0), (g.L - .75, g.L - .1)): g.slab(LIME, a - .06, b + .06, B0, .85, .2)
            dentils(g, 4.42, .3, c1 - 2.0, c1 + 2.0, out=.08, p=.3); dentils(g, 9.05, .3, c1 - 2.0, c1 + 2.0, out=.05, p=.3); dentils(g, 9.05, .3, c2 - 2.0, c2 + 2.0, out=.05, p=.3)
            for k in range(3): p = g.P(c1 - 1.3 + k * 1.3, 4.3, -.65); m.box('lamp', p[0] - .3, 4.26, p[2] - .12, p[0] + .3, 4.32, p[2] + .12)
        # projecting pier block near the east end
        e = Face(m, f.P(U(18.0), 0, .6)[[0, 2]], f.P(U(21.9), 0, .6)[[0, 2]])
        for u in (1.25, 2.65): tw(e, u, .95, 2.1, 6.2); tw(e, u, .95, 2.3, 1.7)
        e.build([(BRICK, B0, 11.6)], thick=.62); base(e, .8); line(e, 11.35, .3, .06); line(e, 4.75, .14); flutes(e, .1, .45, 4.95, 11.3, .05, 2); flutes(e, e.L - .45, e.L - .1, 4.95, 11.3, .05, 2)

    # ---------------------------------------------------------------- roofs, roof boxes from lidar
    with m.part('roofs'), m.open_ok():
        lowr = [(XW, Z0), (XW, ZN + 1.3), (XW + 1.3, ZN), (-16.7, ZN - .15), tuple(bend), tuple(hi_end), tuple(hi_end + right_of(dN) * -6), (X1, Z0)]; m.poly(ROOF, [(p[0], HL - .5, p[1]) for p in lowr], normal=(0, 1, 0))
        a = ne + dN * 1.6; hir = [(X1, ZS), (XE - 1.4, ZS), (XE + .05, ZS - 1.4), (30.0, 2.1), tuple(a), tuple(hi_end), tuple(hi_end + right_of(dN) * -6), (X1, Z0)]; m.poly(ROOF, [(p[0], HB - .5, p[1]) for p in hir], normal=(0, 1, 0)); m.box(ROOF, X0 + 1, 20.6, Z0 + 1, X1 - 1, 21.3, Z1 - 1)
        for x0, z0, x1, z1, y in ((-1.7, 2.8, 1.8, 7.0, 16.1), (18.2, 4.1, 22.8, 7.2, 15.2), (27.3, .8, 29.2, 5.0, 15.4)): m.box(BRICK, x0, HB - .6, z0, x1, y, z1); m.box(LIME, x0 - .06, y, z0 - .06, x1 + .06, y + .12, z1 + .06)
        if near: m.box('steel', 6, HB - .5, 2.5, 9, HB + 1.1, 5, bevel=.05); m.box('steel', -7, HB - .5, 4, -5, HB + .9, 6, bevel=.05)
    # ---------------------------------------------------------------- pavement: globe lamps, flagpoles, planters, bench, trees are the app's
    with m.part('grounds'):
        g = site.ground
        def globe(x, z):
            if lod == 2: return
            y = g(x, z) - .05; lx, lz = x - A[0], z - A[1]; m.lathe('steel', [(.2, y), (.2, y + .22), (.12, y + .4), (.09, y + .9), (.055, y + 1.0), (.05, y + 3.3), (.12, y + 3.36), (.12, y + 3.44), (0, y + 3.44)], centre=(lx, 0, lz), segs=8 if near else 4)
            m.lathe('lamp', [(.1, y + 3.42), (.22, y + 3.56), (.25, y + 3.7), (.2, y + 3.86), (0, y + 3.95)], centre=(lx, 0, lz), segs=10 if near else 5)
        for x, z in ((-1282.0, -727.2), (-1282.0, -742.5), (-1265.0, -723.9), (-1250.0, -723.9), (-1236.0, -723.9), (-1223.5, -724.2), (-1270.5, -751.6), (-1256.5, -751.8)): globe(x, z)
        for i, (x, z) in enumerate(((-1281.6, -752.2), (-1279.6, -752.9), (-1277.6, -753.6))): flagpole(m, x - A[0], g(x, z), z - A[1], 8.5, flag=BLIND if i != 1 else TEAL, yaw=10 + 9 * i, size=(1.6, .95))
    return m, site


def patch(d, site):
    d['name'] = 'Champaign City Building'; d['skip'] = ['Champaign City Building', 'citybldg']; d['hide']['names'] = ['Champaign City Building']; d['hide']['pad'] = 1.6; d['lod'] = [120, 380, 3600]
    d['flood'] = [{'pos': [-19.0, 12.0, 21.0], 'aim': [-19.0, 26.0, 7.0], 'power': 3.4, 'cone': 24}, {'pos': [-37.0, 12.0, 3.7], 'aim': [-22.5, 26.0, 3.7], 'power': 3.4, 'cone': 24}, {'pos': [-15.0, 12.0, -15.0], 'aim': [-18.0, 26.0, 0.5], 'power': 3.4, 'cone': 24}, {'pos': [-36.0, 1.0, 19.0], 'aim': [-23.0, 8.0, 7.0], 'power': 1.6, 'cone': 46}]
    for q in d['flood']: q['color'] = [.86, .9, 1.0]
    d['circles'] = [[-1281.6, -752.2, .2], [-1279.6, -752.9, .2], [-1277.6, -753.6, .2]]


if __name__ == '__main__': finish(SLUG, build, patch, fast=os.environ.get('CH_FAST') == '1', subst={'interior': 'steel', 'paint_black': 'steel', 'roof_flat': ROOF, 'wood_dark': 'steel'})
