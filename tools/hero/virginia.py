"""Virginia Theatre (slug virginia), 203 W Park Ave, Champaign. 1921, C. Howard Crane with George Ramey; replica of the first marquee 2011.

Data: outline (venues.json / OSM), live ground, lidar roof heights: front block 7 m to the cornice, pavilion eave 12 m, auditorium 11.3 m at the sides to 15 m, stage house
18 m, chimney 18 m, marquee front edge 4.7 m out. Look: photographs named in virginia.md (looked at, facts written down, modelled by hand).
Local metres around the anchor, x east, z south (the front looks north). Run on the M2: .venv/bin/python tools/hero/virginia.py   (CH_FAST=1 for a quick look, never ship it)
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from civic_lib import *

SLUG = 'virginia'
T0 = os.environ.get('VG_TC', 'terra_virginia' if 'terra_virginia' in SLOTS else 'terra_glaze'); BRICK = 'brick_tan'; BLUE = 'tile_blue' if 'tile_blue' in SLOTS else 'slate_blue'
TC = alias('@tc', T0, 0); TRIM = alias('@tr', T0, 0); DOOR = 'wood_dark'          # smooth glazed terra cotta; joints() draws the 0.9 x 0.43 m blocks
BLIND = alias('@bl', BRICK, 0); RED = alias('@red', 'clay_tile', 0); GREEN, DARK, PL, TILE, ROOF, W = 'paint_teal', 'steel', 'stone_dark', 'clay_tile', 'roof_flat', 'wood_white'
AUD = [(-12.4, 11.2), (-9.0, 12.1), (-7.0, 12.8), (-4.0, 13.7), (1.0, 14.5), (1.6, 14.85), (8.9, 15.1), (16.2, 14.85), (16.8, 14.5), (20.5, 13.3), (24.0, 12.2), (26.9, 11.2)]
STAGE = [(-6.9, 17.2), (2.0, 17.95), (8.0, 18.2), (14.0, 17.95), (22.2, 17.2)]


def build(lod=0):
    site = Site('virginia'); B0 = fit(site, -1458.6, -815.5, .08); m = Model(SLUG, lod=lod, seed=11); near = lod == 0; A = np.array(site.anchor)
    XE, XW, ZF, ZB = 27.5, -12.4, -17.85, -11.8; PX0, PX1 = 3.15, 14.6; PC = (PX0 + PX1) / 2; CT = 6.95; gd = lambda x, z: site.ground(x + A[0], z + A[1])
    N = lambda z, xe, xw: Face(m, (xe, z), (xw, z))

    # ---------------------------------------------------------------- storefront bay: green frame, transom lights, blinds, recessed red-brown door
    def bay(f, u0, u1, door=None, lit0=.1):
        w = u1 - u0; ys, yt, yh = .75, 3.1, 4.14
        if lod == 2: f.flat.append(((u0 + u1) / 2, w, yh - ys, ys)); return
        f.op(Op((u0 + u1) / 2, w, yh - ys, sill=ys, fill='void', reveal=.42, cap_slot=DARK))
        du = None if door is None else u0 + w * door; cols = [u0 + .1, u0 + w / 2, u1 - .1] if du is None else [u0 + .1] + ([du - .68] if du - u0 > 1.2 else []) + ([du + .68] if u1 - du > 1.2 else []) + [u1 - .1]
        def fill():
            d = -.26
            for a, b in zip(cols[:-1], cols[1:]):
                isdoor = du is not None and a < du < b; lit = [.11, .22, .305][int(m.rng.integers(3))]
                f.pane('glass', a, b, yt, yh - .08, d, lit=lit)
                if isdoor:
                    f.pane(DARK, a, b, ys, yt, d - .1, lit=0); f.slab(DOOR, du - .5, du + .5, ys, yt - .1, d + .02, d - .1); f.pane('glass', du - .34, du + .34, ys + .95, yt - .35, d + .03, lit=.11)
                    if near: f.slab(DOOR, du - .36, du + .36, ys + .15, ys + .75, d + .05, d); f.slab(DARK, du + .38, du + .43, ys + .8, ys + 1.2, d + .1, d)
                else:
                    f.pane('glass', a, b, ys + .05, yt, d, lit=lit)
                    if near and m.rng.random() < .45: f.pane(BLIND, a + .05, b - .05, ys + .5 + 1.2 * m.rng.random(), yt - .05, d + .012)
            for c in cols: f.slab(GREEN, c - .045, c + .045, ys, yh, d + .1, d)
            for y in (ys, yt - .04, yh - .1): f.slab(GREEN, u0, u1, y, y + (.09 if y != yh - .1 else .1), d + .1, d)
            if du is not None: f.slab(TRIM, du - .62, du + .62, -.05, ys + .02, d, -.6); f.slab(DARK, du - .62, du + .62, .06, ys, .015)
        f.after.append(fill)
        # green moulded surround and scalloped cresting
        for a, b in ((u0 - .14, u0), (u1, u1 + .14)): f.slab(GREEN, a, b, ys, yh + .16, .07, bevel=.02)
        f.slab(GREEN, u0 - .14, u1 + .14, yh, yh + .2, .1, bevel=.03 if near else 0)
        if near:
            n = max(3, int(w / .34)); p = w / n
            for k in range(n):
                c = u0 + (k + .5) * p; m.relief(GREEN, f.F, [(c + .15 * math.cos(t), yh + .2 + .19 * math.sin(t)) for t in np.linspace(0, math.pi, 6)], .07); f.slab(GREEN, c + p / 2 - .02, c + p / 2 + .02, yh + .2, yh + .3, .07)
    def joints(f, y0, y1, skip=(), bw=.92, bh=.434):
        """Thin joint lines of the ashlar, left out inside the openings (skip: boxes or shapely areas in u, y)."""
        if lod: return
        from shapely.geometry import LineString, box as sbox
        from shapely.ops import unary_union
        hole = unary_union([q if hasattr(q, 'area') else sbox(*q) for q in skip]) if skip else None; ny = int((y1 - y0) / bh); e = .009
        def put(a, b, vert):
            L = LineString([a, b]); L = L.difference(hole) if hole is not None else L
            for g in getattr(L, 'geoms', [L]):
                if g.is_empty or g.length < .06: continue
                (ua, ya), (ub, yb) = g.coords[0], g.coords[-1]; q = [(ua - e, ya), (ua + e, ya), (ua + e, yb), (ua - e, yb)] if vert else [(ua, ya - e), (ub, ya - e), (ub, ya + e), (ua, ya + e)]
                m.poly(BLIND, [f.P(u, y, .008) for u, y in q], normal=f.F.n)
        with m.open_ok():
            for k in range(ny + 1): put((0, y0 + k * bh), (f.L, y0 + k * bh), False)
            for k in range(ny):
                for u in np.arange(bw * (.5 if k % 2 else 1), f.L - .1, bw): put((u, y0 + k * bh), (u, min(y1, y0 + (k + 1) * bh)), True)
    def rosette(f, u, y, r=.48, slot=TRIM):
        if lod == 2: return
        with m.open_ok():
            n = 20 if near else 10; t = np.linspace(0, 2 * math.pi, n, endpoint=False); C = f.P(u, y, -1)
            pr = [(r, 0), (r, .08), (r * .82, .1), (r * .76, .04), (r * .3, .04), (r * .26, .12), (0.02, .12)] if near else [(r, 0), (r, .08), (.02, .08)]
            rg = [[f.P(u + a * math.cos(k), y + a * math.sin(k), o) for k in t] for a, o in pr]
            for a, b in zip(rg[:-1], rg[1:]):
                for i in range(n): j = (i + 1) % n; q = np.array([a[i], a[j], b[j], b[i]]); m.poly(slot, q, normal=(q.mean(0) - C) * .3 + f.F.n * .7)
            if near:
                for k in range(8): a = k * math.pi / 4; c, s_ = math.cos(a), math.sin(a); q = lambda rr, w: (u + rr * c - w * s_, y + rr * s_ + w * c); m.relief(slot, f.F, [q(r * .3, -.03), q(r * .62, -.075), q(r * .74, 0), q(r * .62, .075), q(r * .3, .03)], .085)
    def urn(x, y, z, k=1.0):
        if lod == 2: m.lathe(TRIM, [(.3, y), (.36, y + .6), (0, y + .9)], centre=(x, 0, z), segs=4); return
        pr = [(.26, 0), (.26, .1), (.12, .18), (.12, .3), (.3, .42), (.42, .66), (.46, .74), (.46, .8), (.34, .84), (.26, 1.0), (.1, 1.12), (.1, 1.2), (0, 1.24)]
        m.box(TRIM, x - .36, y - .12, z - .36, x + .36, y, z + .36); m.lathe(TRIM, [(a * k, y + b * k) for a, b in pr], centre=(x, 0, z), segs=14 if near else 6)

    def ends(f, y0, y1):  # plain plinth and joint lines
        if lod < 2: f.slab(PL, -.05, f.L + .05, B0, .75, .09, bevel=.02 if near else 0)
    with m.part('front wings'):
        fe = N(ZF, XE, PX1); fw = N(ZF, PX0, XW); ue = lambda u: u; uw = lambda u: u - (XE - PX0)
        bay(fe, .85, 6.55, .56); bay(fe, 7.3, 12.45, .52); bay(fw, uw(24.8), uw(29.85), .42); bay(fw, uw(30.7), uw(34.55)); bay(fw, uw(35.3), uw(39.15), .22)
        for f in (fe, fw): f.build([(TC, B0, CT)], thick=.6); ends(f, 0, 0)
        bays = lambda *q: [(a - .15, .5, b + .15, 4.5) for a, b in q]
        joints(fe, .75, CT - .6, bays((.85, 6.55), (7.3, 12.45))); joints(fw, .75, CT - .6, bays((uw(24.8), uw(29.85)), (uw(30.7), uw(34.55)), (uw(35.3), uw(39.15))))
        for u in (3.69, 10.1): rosette(fe, u, 5.45)
        for u in (27.1, 32.6, 37.3): rosette(fw, uw(u), 5.45)
        # east return of the front block: one more storefront bay (photograph from the north-east)
        fr = Face(m, (XE, ZB), (XE, ZF)); bay(fr, .95, 5.15); fr.build([(TC, B0, CT)], thick=.6); ends(fr, 0, 0); joints(fr, .75, CT - .6, bays((.95, 5.15))); rosette(fr, 3.05, 5.45)
        fl = Face(m, (XW, ZF), (XW, ZB)); fl.build([(TC, B0, CT)], thick=.6); ends(fl, 0, 0); joints(fl, .75, CT - .6)
        SEC = [(0, -.62), (.06, -.62), (.06, -.5), (.12, -.48), (.12, -.3), (.3, -.22), (.38, -.1), (.42, -.08), (.42, .04), (0, .04)] if lod < 2 else [(0, -.4), (.4, -.1), (.4, .04), (0, .04)]
        for path in ([(XE, ZB), (XE, ZF), (PX1, ZF)], [(PX0, ZF), (XW, ZF), (XW, ZB)]):
            with m.open_ok(): m.sweep(TRIM, SEC, path, y=CT)
            if near:
                for a, b in zip(path[:-1], path[1:]):
                    f = Face(m, a, b); n = int(f.L / .22)
                    for k in range(n): u = (k + .5) * f.L / n; f.slab(TRIM, u - .06, u + .06, CT - .46, CT - .32, .19, .1)
        with m.open_ok(): m.poly(ROOF, [(XW, CT - .3, ZF), (XW, CT - .3, ZB), (XE, CT - .3, ZB), (XE, CT - .3, ZF)], normal=(0, 1, 0))
    with m.part('balustrade'):
        def rail(f, peds, us):
            """Solid pedestals with a sunk panel, balusters between, urns on top."""
            y0, y1 = CT + .04, 8.28; edge = [0.0] + [v for u, w in peds for v in (u - w / 2, u + w / 2)] + [f.L]
            f.slab(TRIM, 0, f.L, y0, y0 + .2, -.06, -.46); f.slab(TRIM, 0, f.L, y1 - .2, y1, -.02, -.5, bevel=.03 if near else 0)
            for u, w in peds:
                u0, u1 = max(0, u - w / 2), min(f.L, u + w / 2); f.slab(TRIM, u0, u1, y0, y1 + .02, .0, -.52, bevel=.02 if near else 0)
                if near: f.slab(TRIM, u0 + .16, u1 - .16, y0 + .34, y1 - .34, .035, -.01); f.slab(TRIM, u0 - .04, u1 + .04, y1 + .02, y1 + .1, .05, -.56, bevel=.02)
            for a, b in zip(edge[::2], edge[1::2]):
                if b - a < .3: continue
                if lod == 2: f.pane(TRIM, a, b, y0, y1, -.2, lit=0); continue
                if lod == 1:
                    n = max(1, int((b - a) / .62))
                    for k in range(n): u = a + (k + .5) * (b - a) / n; f.pane(TRIM, u - .13, u + .13, y0 + .2, y1 - .2, -.18, lit=0)
                    continue
                n = max(1, int((b - a) / .31)); h = y1 - y0 - .4; bl = Model('b'); bl.lathe(TRIM, [(.075, 0), (.075, .06), (.05, .1), (.095, .3), (.09, .38), (.045, h * .62), (.05, h - .12), (.075, h - .07), (.075, h)], segs=7)
                for k in range(n): p = f.P(a + (k + .5) * (b - a) / n, y0 + .2, -.26); m.add(bl, at=p)
            for u in us: p = f.P(u, y1 + .2, -.27); urn(*p)
        rail(fe, [(.72, 1.44), (3.9, .5), (7.1, 1.7), (10.2, .5), (fe.L - .3, .6)], [.78, 7.1]); rail(fw, [(.3, .6), (uw(27.2), .5), (uw(30.2), 1.6), (uw(32.6), .5), (uw(34.8), 1.5), (fw.L - .72, 1.44)], [uw(30.2), uw(34.8), fw.L - .78])
        rail(fr, [(.6, 1.2), (3.0, .5)], [.6]); rail(fl, [(fl.L - .5, 1.0), (3.0, .5)], [])

    # ---------------------------------------------------------------- pavilion
    ZP = ZF - .22; PW = PX1 - PX0
    with m.part('pavilion'):
        f = N(ZP, PX1, PX0); c = PW / 2; W3 = (c - 2.91, c, c + 2.91); SP = 8.05
        if lod < 2:
            f.op(Op(c, 7.0, 2.85, sill=0, fill='void', reveal=.75, cap_slot=DARK))
            for u in (c - 4.55, c + 4.55): f.op(Op(u, 1.25, 1.85, sill=.95, fill='void', reveal=.16, cap_slot=DARK))
        else: f.flat += [(c, 7.0, 2.8, .05)] + [(u, 1.8, 2.7, 4.5) for u in W3]
        for u in W3:
            if lod < 2:
                f.win(u, 1.8, 2.75, 4.5, frame=W, reveal=.45, grid=(4, 5), blind=0, fw=.09); f.op(Op(u, 2.1, 1.05, sill=SP, head='round', fill='blank', reveal=.28))
        f.build([(TC, B0, 11.25)], thick=.8)
        if near:
            from shapely.geometry import Point
            joints(f, .75, 10.95, [(c - 3.52, 0, c + 3.52, 2.95), (c - 5.2, .85, c - 3.9, 2.9), (c + 3.9, .85, c + 5.2, 2.9), (W3[0] - 1.5, 4.2, W3[2] + 1.5, SP)] + [Point(u, SP).buffer(1.46) for u in W3])
        if lod == 2:
            for u in W3: m.poly(BLUE, [f.P(u + math.cos(t), SP + math.sin(t), .05) for t in np.linspace(0, math.pi, 6)], normal=f.F.n)
        else:
            f.slab(PL, -.05, c - 3.55, B0, .75, .1); f.slab(PL, c + 3.55, f.L + .05, B0, .75, .1)
            for u in W3:                                             # figured faience lunettes in blue, white and red-brown
                d = -.24; P2 = lambda x, y, o=0: f.P(u + x, SP + y, d + o); arc = np.linspace(0, math.pi, 15 if near else 7); n_ = f.F.n
                m.poly(BLUE, [P2(1.04 * math.cos(t), 1.03 * math.sin(t)) for t in arc], normal=n_)
                if near:
                    disc = lambda x, y, r, sl, o, sq=1.0, k=9: m.poly(sl, [P2(x + r * math.cos(t), y + r * sq * math.sin(t), o) for t in np.linspace(0, 2 * math.pi, k, endpoint=False)], normal=n_)
                    disc(0, .5, .26, W, .012, 1.45, 12); disc(0, .5, .19, TRIM, .02, 1.5, 10); m.poly(RED, [P2(0, .28, .028), P2(.07, .52, .028), P2(0, .72, .028), P2(-.07, .52, .028)], normal=n_)
                    for sg in (-1, 1):
                        disc(sg * .47, .42, .11, RED, .012, 2.3); disc(sg * .45, .74, .075, RED, .014); m.poly(RED, [P2(sg * .5, .1, .013), P2(sg * .66, .12, .013), P2(sg * .5, .4, .013), P2(sg * .42, .36, .013)], normal=n_)
                        for x, y, r in ((.74, .2, .09), (.84, .38, .06), (.66, .55, .07), (.28, .14, .08), (.2, .9, .06), (.36, .92, .045), (.9, .12, .06)): disc(sg * x, y, r, W, .012); disc(sg * x, y, r * .5, BLUE, .02)
                    for t in np.linspace(.12, math.pi - .12, 15): disc(.96 * math.cos(t), .95 * math.sin(t), .032, W, .012, k=6)
                f.slab(TRIM, u - 1.12, u + 1.12, SP - .16, SP + .03, .12, -.2, bevel=.03 if near else 0); f.slab(TRIM, u - 1.05, u + 1.05, 7.25, 7.42, .09); f.slab(TRIM, u - .98, u + .98, 4.28, 4.5, .14)
                rosette(f, u, 7.66, .17)
                for a, b in ((u - 1.05, u - .9), (u + .9, u + 1.05)): f.slab(TRIM, a, b, 4.5, 7.3, .06)
                f.arch(TRIM, u, SP, 1.05, 1.14, .1, n=16); f.arch(TRIM, u, SP, 1.14, 1.34, .05, n=16); f.arch(TRIM, u, SP, 1.34, 1.45, .13, n=16)
                if near:
                    for t in np.linspace(.1, math.pi - .1, 21): x, y = u + 1.24 * math.cos(t), SP + 1.24 * math.sin(t); m.relief(TRIM, f.F, [(x + .06 * math.cos(q), y + .06 * math.sin(q)) for q in np.linspace(0, 6.283, 6)[:-1]], .1)
            for u, dbl in ((W3[0] - 1.32, 0), (c - 1.455, 1), (c + 1.455, 1), (W3[2] + 1.32, 0)):          # spiral colonnettes with leafy capitals; consoles at the ends
                for du in ((-.17, .17) if dbl else (0,)):
                    p = f.P(u + du, 0, .1); r = .125
                    with m.open_ok():
                        if near: m.surface(TRIM, lambda a, b, p=p: tuple(np.broadcast_arrays(p[0] + r * (1 + .17 * np.cos(3 * a * 6.2832 - b * 34)) * np.cos(a * 6.2832), 4.72 + 2.72 * b, p[2] - r * (1 + .17 * np.cos(3 * a * 6.2832 - b * 34)) * np.sin(a * 6.2832))), 12, 26)
                        else: m.lathe(TRIM, [(r, 4.7), (r, 7.45)], centre=(p[0], 0, p[2]), segs=5)
                w = .36 if dbl else .2; f.slab(TRIM, u - w, u + w, 4.3, 4.6, .26, bevel=.03 if near else 0); f.slab(TRIM, u - w + .05, u + w - .05, 4.6, 4.72, .22); f.slab(TRIM, u - w + .04, u + w - .04, 7.44, 7.62, .24, bevel=.04 if near else 0); f.slab(TRIM, u - w - .02, u + w + .02, 7.62, 7.85, .28, bevel=.05 if near else 0); f.slab(TRIM, u - w - .06, u + w + .06, 7.85, 8.05, .33, bevel=.03 if near else 0)
                if near:
                    for k in (-1, 0, 1): m.relief(TRIM, f.F, [(u + k * w * .7 - .08, 7.46), (u + k * w * .7 + .08, 7.46), (u + k * w * .7 + .1, 7.74), (u + k * w * .7, 7.84), (u + k * w * .7 - .1, 7.74)], .32)
            for u in (W3[0] - 1.62, c - 1.455, c + 1.455, W3[2] + 1.62):                                  # coloured shields
                rosette(f, u, 10.25, .42)
                if near:
                    q = lambda r, o, sl, k=14, sy=1.0: m.poly(sl, [f.P(u + r * math.cos(t), 10.25 + r * sy * math.sin(t), o) for t in np.linspace(0, 2 * math.pi, k, endpoint=False)], normal=f.F.n)
                    q(.33, .125, BLUE); q(.17, .135, W, 8, 1.25); q(.09, .142, RED, 6, 1.4)
                    for k in range(8): a = k * math.pi / 4 + .2; m.poly(W if k % 2 else RED, [f.P(u + .255 * math.cos(a) + .045 * math.cos(t), 10.25 + .255 * math.sin(a) + .045 * math.sin(t), .134) for t in np.linspace(0, 6.283, 7)[:-1]], normal=f.F.n)
            f.slab(TRIM, 0, f.L, 10.95, 11.1, .1); f.slab(TRIM, 0, f.L, 11.1, 11.25, .16)
            # glass doors in bronze frames
            g = Face(m, f.P(c - 3.5, 0, -.6)[[0, 2]], f.P(c + 3.5, 0, -.6)[[0, 2]]); g.pane('glass', 0, 7, .08, 2.85, 0, lit=.11)
            for k in range(9): u = k * 7 / 8; g.slab(BLIND, u - .05, u + .05, .05, 2.85, .09)
            for y in (.05, 2.2, 2.75): g.slab(BLIND, 0, 7, y, y + (.2 if y < 1 else .1), .1)
            if near:
                for k in (1, 3, 5, 7): u = k * 7 / 8; [g.slab(W, u + s_ - .02, u + s_ + .02, .9, 1.35, .16, .09) for s_ in (-.1, .1)]
                for u in (c - 4.55, c + 4.55): f.slab(GREEN, u - .68, u + .68, .88, .96, .05); f.slab(GREEN, u - .68, u + .68, 2.8, 2.88, .05); f.slab(GREEN, u - .68, u - .6, .9, 2.85, .05); f.slab(GREEN, u + .6, u + .68, .9, 2.85, .05)
                for u in (c - 4.55, c + 4.55):
                    for k in range(6): x, y = u - .28 + .56 * (k % 2), 1.35 + .52 * (k // 2); f.pane((RED, W, BLIND)[k % 3], x - .22, x + .22, y - .21, y + .21, -.14, lit=0)
        # side walls above the wings: ashlar at the front, ribbed cream panels behind
        for a, b, sg in (((PX0, ZP), (PX0, ZB), -1), ((PX1, ZB), (PX1, ZP), 1)):
            s = Face(m, a, b); s.build([(TC, 6.5, 11.25)], thick=.3); u0, u1 = (1.9, s.L) if sg < 0 else (0, s.L - 1.9); joints(s, 7.0, 11.2, [(u0, 8.6, u1, 11.3)])
            if lod < 2:
                s.slab(TRIM, u0, u1, 8.6, 11.2, .05)
                if near:
                    for k in range(int((u1 - u0) / .22)): s.slab(TRIM, u0 + k * .22, u0 + k * .22 + .1, 8.6, 11.2, .08, .04)
                if sg > 0: s.slab(W, .9, 1.9, 8.8, 10.3, .1); s.pane('glass', 1.0, 1.8, 8.9, 10.2, .11, lit=.5); s.slab(DARK, 1.0, 1.8, 9.5, 9.56, .13); q = s.P(u1 + .1, 0, .12); m.lathe(W, [(.06, 7), (.06, 11.2)], centre=(q[0], 0, q[2]), segs=6)
        # wide eave on paired brackets, green gutter, tile roof
        with m.open_ok(): m.roof_hip(TILE, rect_ring(PX0, ZP, PX1, ZB + 3.5), 12.0, pitch=15, overhang=1.2, thick=.16, fascia_slot=GREEN, soffit_slot=TRIM)
        if lod < 2:
            rr = [(PX1 + 1.2, ZB), (PX1 + 1.2, ZP - 1.2), (PX0 - 1.2, ZP - 1.2), (PX0 - 1.2, ZB)]
            with m.open_ok(): m.sweep(GREEN, rect_section(-.02, .14, -.2, .12), rr, y=11.68)
            m.box(TRIM, PX0 - .06, 11.25, ZP - .06, PX1 + .06, 11.55, ZB)
            for s, n in ((f, 21), (Face(m, (PX1, ZB), (PX1, ZP)), 10), (Face(m, (PX0, ZP), (PX0, ZB)), 10)):
                for k in range(n if near else n // 2):
                    u = (k + .5) * s.L / (n if near else n // 2); s.slab(TRIM, u - .09, u + .09, 11.2, 11.5, 1.0, bevel=.03 if near else 0); 
                    if near: s.slab(TRIM, u - .08, u + .08, 11.0, 11.22, .5, bevel=.03)
        if near:                                                     # tile rolls on the front slope
            for k in range(46): x = PX0 - 1.0 + k * (PW + 2.0) / 45; d = min(k, 45 - k) * (PW + 2) / 45 + .2; z1 = min(5.4, d); y = lambda z: 11.72 + z * math.tan(math.radians(15)); m.beam(TILE, (x, y(0) + .02, ZP - 1.2), (x, y(z1) + .02, ZP - 1.2 + z1), .13, .09)

    # ---------------------------------------------------------------- marquee
    with m.part('marquee'):
        x0, x1 = PC - 5.35, PC + 5.35; z0 = ZP - 4.55; YA, YB = 3.0, 4.62; zb = ZP
        m.box(DARK, x0 + .1, YA + .1, z0 + .1, x1 - .1, YB - .15, zb)
        m.box(TRIM, x0 + .05, YA, z0 + .05, x1 - .05, YA + .1, zb)
        sides = [Face(m, (x1, zb), (x1, z0)), Face(m, (x1, z0), (x0, z0)), Face(m, (x0, z0), (x0, zb))]
        for i, s in enumerate(sides):
            s.pane('lamp', .22, s.L - .22, YA + .2, YB - .34, .02, lit=0)
            s.slab(GREEN, -.08, s.L + .08, YA - .02, YA + .2, .12, -.1, bevel=.03 if near else 0); s.slab(GREEN, -.08, s.L + .08, YB - .34, YB - .08, .14, -.1, bevel=.03 if near else 0); s.slab(GREEN, -.14, s.L + .14, YB - .08, YB, .22, -.1)
            for u in (0, s.L - .24): s.slab(GREEN, u, u + .24, YA, YB, .1, -.1)
            if near:
                n = int(s.L / 1.07)
                for k in range(1, n): u = k * s.L / n; s.slab(DARK, u - .012, u + .012, YA + .2, YB - .34, .035, .02)
                for k in range(1, 4): y = YA + .2 + k * (YB - YA - .54) / 4; s.slab(DARK, .24, s.L - .24, y - .01, y + .01, .035, .02)
                n = int(s.L / .3)
                for k in range(n): u = (k + .5) * s.L / n; m.relief(GREEN, s.F, [(u + .13 * math.cos(t), YB + .17 * math.sin(t)) for t in np.linspace(0, math.pi, 6)], .16)
                t1, t2 = (('THE VIRGINIA', 'THEATRE 1921'), ('THE VIRGINIA THEATRE', 'CHAMPAIGN ILLINOIS'), ('THE VIRGINIA', 'THEATRE 1921'))[i]
                for t, y in ((t1, YA + .78), (t2, YA + .29)): m.lettering(DARK, t, s.P(s.L / 2, y, .025), (s.F.n[0], s.F.n[2]), height=.36, depth=.03, weight=.27, spacing=.26 if i == 1 else .2)
            if lod < 2: p = s.P(0, 0, 0); m.lathe(GREEN, [(.17, YA - .1), (.17, YB + .02), (.1, YB + .06), (.15, YB + .2), (.1, YB + .33), (0, YB + .37)], centre=(p[0], 0, p[2]), segs=8 if near else 4)
        # bulbs under the soffit and along the lower edge
        if near:
            bl = Model('bulb'); bl.lathe('lamp', [(.0, -.1), (.045, -.06), (.05, -.02), (.02, 0)], segs=5)
            for z in np.linspace(z0 + .28, zb - .35, 11):
                for x in np.arange(x0 + .3, x1 - .2, .3): m.add(bl, at=(x, YA, z))
            for s in sides:
                for u in np.arange(.15, s.L - .1, .25): m.add(bl, at=s.P(u, YA - .02, .06))
        elif lod == 1:
            for z in np.linspace(z0 + .3, zb - .4, 6): m.box('lamp', x0 + .3, YA - .05, z - .05, x1 - .3, YA, z + .05)
        # arched VIRGINIA sign standing on each end
        for x, sg in ((x1 - .25, 1), (x0 + .25, -1)):
            zc = (z0 + zb) / 2 - .1; s = Face(m, (x + sg * .16, zc + 1.75 * sg), (x + sg * .16, zc - 1.75 * sg)); hw = 1.75
            shape = lambda k, dy=0: [(hw + hw * k * .98, YB)] + [(hw + hw * k * math.copysign(abs(math.cos(t)) ** .45, math.cos(t)), YB + .42 + dy + .78 * k * math.sin(t) ** .7 if 0 < t < math.pi else YB + .42) for t in np.linspace(0, math.pi, 17 if near else 7)] + [(hw - hw * k * .98, YB)]
            o = shape(1.0); q = [s.P(a, b, 0) for a, b in o]; bk = [s.P(a, b, -.32) for a, b in o]
            with m.open_ok():
                m.poly(GREEN, q, normal=s.F.n); m.poly(GREEN, bk, normal=-s.F.n); C = s.P(hw, YB + .3, -.16)
                for i in range(len(o) - 1): qq = [q[i], q[i + 1], bk[i + 1], bk[i]]; m.poly(GREEN, qq, normal=np.mean(qq, 0) - C)
            if lod < 2:
                m.lettering('lamp', 'VIRGINIA', s.P(hw, YB + .3, .03), (s.F.n[0], s.F.n[2]), height=.44, depth=.05, weight=.2, spacing=.17)
                if near:
                    for (a, b) in shape(.93, .02)[1:-1]: p = s.P(a, b, .04); m.box('lamp', p[0] - .035, p[1] - .035, p[2] - .035, p[0] + .035, p[1] + .035, p[2] + .035)
        if lod < 2:
            for u in (PC - 4.6, PC - 1.455, PC + 1.455, PC + 4.6): m.beam(DARK, (u, 5.6, zb), (u, YB - .05, zb - 2.2), .05); m.box(DARK, u - .1, 5.45, zb - .12, u + .1, 5.75, zb, bevel=.03 if near else 0)

    # ---------------------------------------------------------------- auditorium: raked front, side walls, roof
    prof = lambda k, x: float(np.interp(x, [a for a, b in k], [b for a, b in k]))
    ZS0, ZS1 = 13.2, 21.4
    with m.part('auditorium'):
        ax0, ax1 = AUD[0][0], AUD[-1][0]; f = N(ZB, ax1, ax0); top = [(f.u(x, ZB), y) for x, y in AUD][::-1]
        with m.open_ok():
            m.poly(BRICK, [f.P(0, 6.3), f.P(f.L, 6.3)] + [f.P(u, y) for u, y in top[::-1]], normal=f.F.n)
            m.sweep(TRIM, rect_section(-.35, .16, -.08, .2), [f.P(u, y) for u, y in top], up='perp')
            if lod < 2: m.sweep(TRIM, rect_section(-.02, .07, 0, .16), [f.P(u, y - 1.0) for u, y in top], up='perp')
        if lod < 2:                                                  # sunk brick panels, thin piers at the breaks of the rake
            for x in (1.3, 16.5): u = f.u(x, ZB); f.slab(BRICK, u - .35, u + .35, 6.3, 14.6, .16); f.slab(TRIM, u - .42, u + .42, 14.6, 14.95, .24)
            for a, b in ((25.6, 21.6), (20.9, 17.4), (.4, -3.6), (-4.4, -8.4)):
                u0, u1 = f.u(a, ZB), f.u(b, ZB); y0 = 8.6; ya, yb = prof(AUD, a) - 1.75, prof(AUD, b) - 1.75
                for q0, q1 in (((u0, y0), (u0, ya)), ((u0, ya), (u1, yb)), ((u1, yb), (u1, y0)), ((u1, y0), (u0, y0))): m.beam(BRICK, f.P(*q0, .02), f.P(*q1, .02), .16, .14, up=tuple(f.F.n))
        with m.open_ok():
            for (xa, ya), (xb, yb) in zip(AUD[:-1], AUD[1:]): m.poly(ROOF, [(xa, ya - .1, ZB), (xb, yb - .1, ZB), (xb, yb - .1, ZS0), (xa, ya - .1, ZS0)], normal=(0, 1, 0))
            for xa, xb, y0 in ((STAGE[-1][0], ax1, 5.8), (ax0, STAGE[0][0], 3.0)):            # south ends of the auditorium beside the stage house
                k = [xa] + [x for x, _ in AUD if xa < x < xb] + [xb]; m.poly(BRICK, [(xa, y0, ZS0), (xb, y0, ZS0)] + [(x, prof(AUD, x), ZS0) for x in k[::-1]], normal=(0, 0, 1))
        # east wall on Randolph Street: iron landing with a door, lamps, downpipes as in the photograph; brick piers and panels are assumed
        fe2 = Face(m, (ax1, ZS0), (ax1, ZB)); L = fe2.L; U = lambda z: ZS0 - z
        if lod < 2:
            fe2.op(door(U(-9.4), 1.7, 2.35, sill=max(.05, round(gd(ax1 + .5, -9.4), 2)), leaves=2, door_slot=DARK, reveal=.3)); fe2.op(door(U(-6.6), 1.15, 2.2, sill=4.05, door_slot=DARK, reveal=.25)); fe2.op(door(U(2.6), 1.9, 2.4, sill=max(.05, round(gd(ax1 + .5, 2.6), 2)), leaves=2, door_slot=DARK, reveal=.3)); fe2.op(door(U(10.6), 2.6, 2.9, sill=max(.05, round(gd(ax1 + .5, 10.6), 2)), leaves=2, door_slot=DARK, reveal=.3))
            for z in (-3.4, 6.4): fe2.win(U(z), .9, 1.1, 6.4, frame=GREEN, blind=0)
        fe2.build([(BRICK, B0, 11.2)], thick=.45); fw2 = Face(m, (XW, ZB), (XW, ZS0)); fw2.build([(BRICK, B0, 11.2)], thick=.45)
        def side(s, n, hi):
            if lod == 2: return
            s.slab(PL, 0, s.L, B0, .55, .08); s.slab(TRIM, -.02, s.L, hi - .06, hi + .16, .14, -.4)
            for k in range(n + 1): u = min(max(k * s.L / n, .3), s.L - .3); s.slab(BRICK, u - .3, u + .3, .55, hi - .95, .14)
            s.slab(BRICK, 0, s.L, hi - .95, hi - .6, .14); s.slab(BRICK, 0, s.L, hi - .6, hi - .06, .07)
            if near:
                w = s.L / n
                for k in range(n):
                    for j in range(int((w - .6) / .3)): u = k * w + .45 + j * .3; s.slab(BRICK, u - .07, u + .07, hi - 1.12, hi - .95, .12)
        side(fe2, 5, 11.2); side(fw2, 5, 11.2)
        if lod < 2:
            for s, u in ((fe2, U(-11.3)), (fe2, U(1.0)), (fe2, U(12.6)), (fw2, 6.0), (fw2, 15.0)): p = s.P(u, 0, .22); m.lathe(DARK, [(.07, B0), (.07, 10.4)], centre=(p[0], 0, p[2]), segs=6 if near else 4); m.box(DARK, p[0] - .17, 10.3, p[2] - .17, p[0] + .17, 10.7, p[2] + .17)
            u = U(-6.6); fe2.slab(DARK, u - 1.7, u + 1.7, 3.9, 4.02, 1.3)
            for x_, d in ((u - 1.6, 0), (u + 1.6, 0)): m.beam(DARK, fe2.P(x_, 2.9, .02), fe2.P(x_, 3.9, 1.1), .07)
            for y in (4.5, 5.0): m.beam(DARK, fe2.P(u - 1.68, y, 1.27), fe2.P(u + 1.68, y, 1.27), .045); [m.beam(DARK, fe2.P(u + q, y, 0), fe2.P(u + q, y, 1.27), .045) for q in (-1.68, 1.68)]
            if near:
                for k in range(15): q = u - 1.68 + k * .24; m.beam(DARK, fe2.P(q, 4.0, 1.27), fe2.P(q, 5.0, 1.27), .025)
            a, b = fe2.P(u + 1.7, 3.95, .7), fe2.P(u + 1.7 + 5.2, max(.1, float(gd(ax1 + .7, -13.0))), .7)            # stair down along the wall
            if near:
                n = 17
                for off in (-.45, .45): m.beam(DARK, a + V3(off, 0, 0), b + V3(off, 0, 0), .05, .2); m.beam(DARK, a + V3(off, 1.0, 0), b + V3(off, 1.0, 0), .045)
                for k in range(n): q = a + (b - a) * (k + .5) / n; m.box(DARK, q[0] - .45, q[1] - .02, q[2] - .13, q[0] + .45, q[1] + .02, q[2] + .13)
                for k in range(0, n, 3): q = a + (b - a) * k / n; [m.box(DARK, q[0] + o - .02, q[1], q[2] - .02, q[0] + o + .02, q[1] + 1.0, q[2] + .02) for o in (-.45, .45)]
            for z in (-10.7, -8.1, 1.2, 4.0): p = fe2.P(U(z), 2.65, .16); m.box(DARK, p[0] - .14, 2.8, p[2] - .1, p[0] + .14, 2.9, p[2] + .1); m.box('lamp', p[0] - .09, 2.55, p[2] - .08, p[0] + .09, 2.8, p[2] + .08)
        # chimney: square, slightly tapered, corbelled top; caged ladder
        cx, cz = -10.4, -8.3
        with m.open_ok(): m.lathe(BRICK, [(1.12 * 2 ** .5, 6.3), (.98 * 2 ** .5, 17.4), (1.06 * 2 ** .5, 17.45), (1.06 * 2 ** .5, 17.8)], centre=(cx, 0, cz), segs=4, a0=45, a1=405, crease=20)
        m.box(TRIM, cx - 1.12, 17.8, cz - 1.12, cx + 1.12, 18.0, cz + 1.12); m.box(DARK, cx - .7, 18.0, cz - .7, cx + .7, 18.03, cz + .7)
        if near:
            for q in (-.22, .22): m.beam(DARK, (cx - 1.35, 7, cz + q + 1.6), (cx - 1.35, 13.2, cz + q + 1.6), .04)
            for y in np.arange(7.2, 13.2, .35): m.beam(DARK, (cx - 1.35, y, cz + 1.38), (cx - 1.35, y, cz + 1.82), .025)
            for y in np.arange(9.5, 13.3, .9): 
                p = [(cx - 1.35 - .62 * math.sin(t), y, cz + 1.6 - .36 * math.cos(t)) for t in np.linspace(0, math.pi, 7)]; [m.beam(DARK, a, b, .03) for a, b in zip(p[:-1], p[1:])]

    # ---------------------------------------------------------------- stage house and low rear buildings (no photograph found: plain brick with piers, a loading door, ladder and pipes)
    with m.part('stage house'):
        sx0, sx1 = STAGE[0][0], STAGE[-1][0]; r = [(sx0, ZS1), (sx1, ZS1), (sx1, ZS0), (sx0, ZS0)]
        fs = Face(m, (sx0, ZS1), (sx1, ZS1)); gs = max(.05, round(gd(8, ZS1 + .5), 2))
        if lod < 2:
            fs.op(Op(9.5, 3.0, 4.2, sill=gs, fill='void', reveal=.3, cap_slot=DARK)); fs.op(door(15.2, 1.1, 2.3, sill=gs, door_slot=DARK, reveal=.25)); fs.op(door(22.6, 1.8, 2.3, sill=gs, leaves=2, door_slot=DARK, reveal=.25))
            for u in (3.0, 6.2, 18.6): fs.win(u, 1.0, 1.4, 6.0, frame=GREEN, blind=0)
        fs.build([(BRICK, B0, 17.2)], thick=.45); es = Face(m, (sx1, ZS1), (sx1, ZS0)); es.build([(BRICK, B0, 17.2)], thick=.45); ws = Face(m, (sx0, ZS0), (sx0, ZS1)); ws.build([(BRICK, B0, 17.2)], thick=.45); ns = Face(m, (sx1, ZS0), (sx0, ZS0)); ns.build([(BRICK, 11, 17.2)], thick=.3)
        with m.open_ok():
            for s, sg in ((fs, 1), (ns, -1)): m.poly(BRICK, [s.P(s.u(x, 0), y) for x, y in ([(sx0, 17.1), (sx1, 17.1)] + STAGE[::-1])], normal=s.F.n); m.sweep(TRIM, rect_section(-.35, .14, -.05, .2), [s.P(s.u(x, 0), y) for x, y in (STAGE if sg > 0 else STAGE[::-1])], up='perp')
            for (xa, ya), (xb, yb) in zip(STAGE[:-1], STAGE[1:]): m.poly(ROOF, [(xa, ya - .1, ZS0), (xb, yb - .1, ZS0), (xb, yb - .1, ZS1), (xa, ya - .1, ZS1)], normal=(0, 1, 0))
        side(fs, 6, 17.15); side(es, 2, 17.15); side(ws, 2, 17.15)
        if lod < 2:
            for y in (5.4, 11.3): fs.slab(BRICK, 0, fs.L, y, y + .32, .15)
            fs.slab(TRIM, 7.8, 11.2, gs + 4.2, gs + 4.5, .1); fs.slab(DARK, 7.6, 11.4, gs + 4.75, gs + 4.9, 1.4)
            for u in (.7, 12.6, fs.L - .7): p = fs.P(u, 0, .24); m.lathe(DARK, [(.08, B0), (.08, 16.2)], centre=(p[0], 0, p[2]), segs=6 if near else 4)
            for u in (14.0, 16.4, 21.2): p = fs.P(u, gs + 2.75, .12); m.box('lamp', p[0] - .1, p[1], p[2] - .08, p[0] + .1, p[1] + .22, p[2] + .08)
        if near:
            for y in np.arange(gs + .4, gs + 4.2, .3): fs.slab(DARK, 8.0, 11.0, y - .02, y + .02, -.26, -.31)
            for q in (-.22, .22): m.beam(DARK, fs.P(19.9 + q, 3.0, .3), fs.P(19.9 + q, 18.2, .3), .04)
            for y in np.arange(3.2, 18, .4): m.beam(DARK, fs.P(19.7, y, .3), fs.P(20.1, y, .3), .025)
            for y in (3.4, 8.0, 12.6, 16.8): fs.slab(DARK, 19.66, 20.14, y, y + .05, .32, -.02)          # ladder brackets
            m.box(DARK, 2, 17.9, 15, 4.2, 19.0, 17, bevel=.05)
        with m.open_ok(): m.box(BRICK, -4.4, 14, 7.6, 11.4, 16.1, ZS0); m.box(BRICK, -1.6, 16, 8.0, 2.6, 19.8, 12.8); m.box(TRIM, -1.7, 19.8, 7.9, 2.7, 19.95, 12.9)      # raised roofs seen by the lidar
        # low annexes at both rear corners
        for x0, x1, h in ((sx1, ax1, 6.2), (XW + .5, sx0, 3.4)):
            fa = Face(m, (x0, ZS1 - .2), (x1, ZS1 - .2)); 
            if lod < 2: fa.op(door(fa.L * .5, 1.2, 2.25, sill=gs, door_slot=DARK, reveal=.25)); 
            fa.build([(BRICK, B0, h)], thick=.35); (e := Face(m, (x1, ZS1 - .2), (x1, ZS0)) if x1 > 0 else Face(m, (x0, ZS0), (x0, ZS1 - .2)))
            if lod < 2: e.win(2.4, .9, 1.2, 1.5, frame=GREEN, blind=0); e.win(5.4, .9, 1.2, 1.5, frame=GREEN, blind=0)
            e.build([(BRICK, B0, h)], thick=.35)
            for s in (fa, e):
                if lod < 2: s.slab(TRIM, -.05, s.L + .05, h - .12, h + .06, .1, -.35); s.slab(PL, 0, s.L, B0, .55, .07); s.slab(BRICK, 0, s.L, h - .75, h - .5, .08)
            with m.open_ok(): m.poly(ROOF, [(x0, h - .2, ZS0), (x1, h - .2, ZS0), (x1, h - .2, ZS1 - .2), (x0, h - .2, ZS1 - .2)], normal=(0, 1, 0))
    # the outline in the data runs 2.9 m past the real west end of the theatre, into the neighbour: a plain low front closes that gap
    with m.part('west gap'):
        f = N(ZF + .35, XW, -15.3); 
        if lod < 2: f.op(window(f.L / 2, 2.2, 3.4, sill=.5, grid=(2, 2), frame_slot=W, reveal=.3))
        f.build([(TRIM, B0, 5.6)], thick=.5); g = Face(m, (-15.3, ZF + .35), (-15.3, -4.0)); g.build([(BRICK, B0, 5.6)], thick=.3); g = Face(m, (-15.3, -4.0), (XW, -4.0)); g.build([(BRICK, B0, 5.6)], thick=.3)
        with m.open_ok(): m.poly(ROOF, [(-15.3, 5.5, ZF + .35), (XW, 5.5, ZF + .35), (XW, 5.5, -4.0), (-15.3, 5.5, -4.0)], normal=(0, 1, 0))

    # ---------------------------------------------------------------- pavement
    with m.part('grounds'):
        if lod < 2:
            y = lambda x, z: gd(x, z)
            for k in range(4): x = PC - 3.6 + k * 2.4; z = -23.6; h = y(x, z); m.lathe(DARK, [(.2, h - .05), (.2, h + .14), (.14, h + .22), (.1, h + .75), (.13, h + .8), (.13, h + .86), (.06, h + .93), (.09, h + 1.0), (0, h + 1.08)], centre=(x, 0, z), segs=10 if near else 5)
            for x in (25.6, 1.4, -11.0):
                z = -23.4; h = y(x, z); m.lathe(DARK, [(.22, h - .05), (.22, h + .25), (.13, h + .45), (.1, h + .95), (.06, h + 1.05), (.055, h + 3.35), (.13, h + 3.42), (.13, h + 3.5), (0, h + 3.5)], centre=(x, 0, z), segs=8 if near else 4); m.lathe('lamp', [(.1, h + 3.48), (.23, h + 3.62), (.26, h + 3.76), (.2, h + 3.94), (0, h + 4.02)], centre=(x, 0, z), segs=10 if near else 5)
            for x, r_ in ((17.6, .85), (22.9, .6)):
                z = -22.0; h = y(x, z); m.lathe(TRIM, [(r_ * .6, h - .1), (r_, h + .42), (r_, h + .52), (r_ * .85, h + .5)], centre=(x, 0, z), segs=14 if near else 7); [m.lathe((RED, GREEN, RED, DOOR)[q % 4], [(.07, h + .44 + dy), (.12, h + .52 + dy), (.08, h + .61 + dy), (0, h + .65 + dy)], centre=(x + a, 0, z + b), segs=6 if near else 4) for q, (a, b, dy) in enumerate([(r_ * .62 * math.cos(t), r_ * .62 * math.sin(t), .0) for t in np.linspace(0, 6.283, 14)[:-1]] + [(r_ * .32 * math.cos(t), r_ * .32 * math.sin(t), .1) for t in np.linspace(0, 6.283, 8)[:-1]] + [(0, 0, .17)])]
            x, z = 20.4, -21.4; h = y(x, z)                           # bench
            m.box(DARK, x - .75, h + .42, z - .22, x + .75, h + .47, z + .22); m.box(DARK, x - .75, h + .5, z + .2, x + .75, h + .95, z + .25)
            for q in (-.68, .68): m.box(DARK, x + q - .03, h, z - .2, x + q + .03, h + .65, z + .24)
            if near:                                                 # railing of the basement stair at the east return
                for a, b in (((27.9, -11.2), (29.3, -11.2)), ((29.3, -11.2), (29.3, -14.6)), ((29.3, -14.6), (27.9, -14.6))):
                    pa, pb = np.array(a), np.array(b); h0 = y(*a)
                    for q in (.12, 1.0): m.beam(DARK, (a[0], h0 + q, a[1]), (b[0], h0 + q, b[1]), .045)
                    n = max(2, int(np.linalg.norm(pb - pa) / .2))
                    for k in range(n + 1): q = pa + (pb - pa) * k / n; m.beam(DARK, (q[0], h0, q[1]), (q[0], h0 + 1.0, q[1]), .022)
    return m, site


def patch(d, site):
    d['name'] = 'Virginia Theatre'; d['skip'] = ['Virginia Theatre', 'virginia']; d['hide']['names'] = ['Virginia Theatre']; d['hide']['pad'] = 1.6; d['lod'] = [110, 360, 3500]
    d['flood'] = [{'pos': [8.9, 5.2, -29.5], 'aim': [8.9, 8.6, -18], 'power': 1.7, 'cone': 44}, {'pos': [8.9, 2.7, -22.0], 'aim': [8.9, 1.0, -17.5], 'power': 1.5, 'cone': 68}, {'pos': [22.5, 1.0, -28], 'aim': [21.0, 5.0, -17.9], 'power': 1.0, 'cone': 50}, {'pos': [-5.0, 1.0, -28], 'aim': [-4.5, 5.0, -17.9], 'power': 1.0, 'cone': 50}]
    for q in d['flood']: q['color'] = [1, .66, .36]
    A = site.anchor; d['circles'] = [[round(x + A[0], 2), round(z + A[1], 2), r] for x, z, r in [(8.875 - 3.6 + k * 2.4, -23.6, .2) for k in range(4)] + [(25.6, -23.4, .25), (1.4, -23.4, .25), (-11.0, -23.4, .25), (17.6, -22, .9), (22.9, -22, .65), (20.4, -21.4, .7)]]


if __name__ == '__main__': finish(SLUG, build, patch, fast=os.environ.get('CH_FAST') == '1', subst={'interior': DARK, 'paint_black': DARK, 'roof_flat': PL})
