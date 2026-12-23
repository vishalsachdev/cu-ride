"""Harker Hall (Chemical Laboratory, 1878). Facts and sources: harker.md.  .venv/bin/python tools/hero/harker.py [--preview]"""
from quadb_lib import *; from quadb_lib import _head, _grow
site = Site('Harker Hall'); BR, RK, ST, CR, SL, BK, HO = 'brick_red', 'limestone_rock', 'limestone', 'paint_cream', 'slate', 'paint_black', 'stone_trim_warm'
# OSM outline, the two halves of the south pavilion front straightened (kink of 0.2 m). Edges: 1 W body, 3 W south block, 4 S left, 6 S pavilion, 8 S right, 9 E south block, 11 E body, 13 E north block, 14 N right, 16 N pavilion, 18 N left, 19 W north block
R = np.array([(-12.4, -9.38), (-10.6, -9.38), (-10.6, 7.08), (-11.78, 7.08), (-11.77, 16.8), (-4.62, 16.8), (-4.62, 18.48), (5.04, 18.48), (5.04, 16.8), (12.04, 16.8), (12.03, 6.74), (10.85, 6.74), (10.83, -7.76), (12.02, -7.76), (12.0, -18.48), (5.0, -18.48), (5.0, -21.36), (-5.39, -21.36), (-5.39, -18.48), (-12.4, -18.48)])
LO = lowest(site, R); PAV = {5, 6, 7, 15, 16, 17}; EA = 14.0; UP = .55
def win(u, v0, w=1.12, h=2.95, **k): return W(u, v0, w, h, 'round', grid=(2, 4), frame=CR, bars=BK, hood=(HO, .27, .3), sill=HO, **k)
def base(u, w=1.12): return W(u, .8, w, 1.8, 'seg', rise=.16, grid=(2, 2), frame=CR, bars=BK, rv=.3)
def col(u, w=1.12): return [win(u, 4.15, w), win(u, 8.7, w), base(u, w)]
def zones(up=0): return [(LO, 3.15, RK, .14), (3.15, 3.42, HO, .2), (3.42, 12.6 + up, BR, 0), (12.6 + up, 13.3 + up, CR, .05)]

def build(m):
    L = [float(np.linalg.norm(R[(i + 1) % 20] - R[i])) for i in range(20)]; ops = {i: [] for i in range(20)}; c6, c16 = L[6] / 2, L[16] / 2
    for i, us in ((4, (2.6, 4.55)), (8, (2.45, 4.4)), (14, (2.45, 4.4)), (18, (2.6, 4.55)), (3, (2.7, 7.0)), (9, (3.1, 7.4)), (13, (3.1, 7.6)), (19, (2.6, 6.6)), (11, (1.85, 5.45, 9.05, 12.65)), (1, (1.95, 6.1, 10.3, 14.5))):
        for u in us: ops[i] += col(u)
    ops[6] = [win(c6 + s, 9.2) for s in (-1.0, 1.0)] + [win(c6 + s, 4.15, .62) for s in (-2.85, 2.85)] + [base(c6 + s, .62) for s in (-2.85, 2.85)] + [W(c6, 3.5, 1.75, 3.25, 'round', kind='door', grid=(1, 1), rv=.3, frame=CR)]
    ops[16] = [win(c16 + s, 9.55, .85, 2.6 + (.25 if s == 0 else 0)) for s in (-1.22, 0, 1.22)] + [W(c16, 3.35, 2.9, 4.1, 'round', grid=(6, 3), rv=.42, frame=CR, fw=.12, bar=.09, mull=(2, 4), jamb=ST), W(c16, .25, 1.75, 2.35, kind='door', grid=(1, 1), rv=.42, frame=CR, jamb=ST)]
    F = walls(m, R, zones(), ops, zones_by={i: zones(UP) for i in PAV})
    # brick piers at the corners, corbel table, brackets, cornice
    for i in range(20):
        up = UP if i in PAV else 0; f = F[i]; l = f.L
        if l > 5:
            for a, b in ((0, .8), (l - .8, l)): slab(m, f, BR, a, b, 3.42, 12.6 + up, .1)
            slab(m, f, BR, .8, l - .8, 12.36 + up, 12.6 + up, .1); dentils(m, f, BR, 12.06 + up, 12.36 + up, .1, step=.44, w=.22, u0=.9, u1=l - .9)
            dentils(m, f, CR, 13.02 + up, 13.24 + up, .32, step=.4, w=.15)
            n = max(1, round(l / 3.6)); at = [.24, .62, l - .62, l - .24] + [l * k / n + s for k in range(1, n) for s in (-.19, .19)]
            for u in at:
                if m.lod < 2: slab(m, f, CR, u - .09, u + .09, 12.95 + up, 13.26 + up, .62, back=.05)
                if m.lod == 0: slab(m, f, CR, u - .09, u + .09, 12.5 + up, 12.95 + up, .26, back=.05)
    cor = [(0, 0), (.42, .02), (.5, .14), (.74, .2), (.84, .42), (.9, .66), (.9, .74), (0, .82)]
    s = [R[k] for k in (5, 5)]; run(m, CR, cor, np.vstack([R[8:16]]), 13.24); run(m, CR, cor, np.vstack([R[18:], R[:6]]), 13.24)
    for a, b in ((5, 9), (15, 19)):
        run(m, CR, cor, R[a:b], 13.24 + UP)
    # mansards: three blocks, two pavilions, low deck
    P0 = [(0, 0), (1.15, 3.1)]
    for x0, z0, x1, z1, dy in ((-11.78, 6.9, 12.04, 16.8, 0), (-12.4, -18.48, 12.0, -8.5, 0), (-10.6, -12, 10.84, 11, -.05)): hip(m, SL, x0, z0, x1, z1, EA + dy, P0, flat=True)
    hip(m, SL, -4.62, 9, 5.04, 18.48, EA + UP, P0, flat=True); hip(m, SL, -5.39, -21.36, 5.0, -11.2, EA + UP - .05, [(0, 0), (2.0, 4.6)], flat=True)
    hip(m, SL, -10.5, -17.2, 10.6, 15.6, 17.08, [(0, 0), (10, 1.85)])
    if m.lod < 3: bx(m, SL, 1.2, 18.4, 2.4, 4.2, 22.4, 5.4, faces='xXYzZ')           # lidar: 3 x 3 m box on the roof
    for (x0, z0, x1, z1, y, s) in ((-4.62, 9, 5.04, 18.48, EA + UP + 3.1, 1.15), (-5.39, -21.36, 5.0, -11.2, EA + UP + 4.55, 2.0), (-11.78, 6.9, 12.04, 16.8, 17.1, 1.15), (-12.4, -18.48, 12.0, -8.5, 17.1, 1.15)):
        if m.lod < 2: run(m, 'slate_blue', rect_section(-.12, .1, -.08, .1), rect(x0 + s, z0 + s, x1 - s, z1 - s), y, closed=True)
    def dm(i, u, kind='gable', w=1.55, up=0.0):
        f = F[i]; p = f.P(u, 0, .2); ang = math.degrees(math.atan2(f.n[0], f.n[2])); wide = w > 2
        op = [W(w / 2 + s, .3, .8, 1.65, 'round', grid=(2, 2), frame=CR, bars=BK, rv=.12, fw=.05) for s in ((-.5, .5) if wide else (0,))]
        with m.at((p[0], EA + up - .05, p[2]), ang):
            hw = w / 2; r = {'gable': .6, 'round': .8}[kind]; h = 1.75 if kind == 'gable' else 1.45; h += .25 if wide else 0; dp = 2.0
            t = np.linspace(-1, 1, (11, 5, 3, 3)[m.lod]); prof = [(-hw, h), (0, h + r), (hw, h)] if kind == 'gable' else [(a * hw, h + r * math.sqrt(max(0, 1 - a * a))) for a in t]
            face(m, (-hw, 0), (hw, 0), [(0, 9, CR, 0)], op, outline=[(0, 0), (w, 0)] + [(a + hw, b) for a, b in prof][::-1])
            for sg in (-1, 1): m.poly(SL, [(sg * hw, 0, 0), (sg * hw, h, 0), (sg * hw, h, -dp), (sg * hw, 0, -dp)], normal=(sg, 0, 0))
            o = _grow_flat(prof, .2, h if kind == 'gable' else None)
            for a, b in zip(o[:-1], o[1:]):
                nn = (-(b[1] - a[1]), b[0] - a[0], 0); m.poly(CR if kind == 'round' else SL, [(a[0], a[1], .28), (b[0], b[1], .28), (b[0], b[1], -dp), (a[0], a[1], -dp)], normal=nn)
            if m.lod < 2:
                for (a, b), (c, d) in zip(zip(o[:-1], o[1:]), zip(prof[:-1], prof[1:])):
                    m.poly(CR, [(c[0], c[1] - .06, .28), (d[0], d[1] - .06, .28), (b[0], b[1], .28), (a[0], a[1], .28)], normal=(0, 0, 1)); m.poly(CR, [(c[0], c[1] - .06, .28), (d[0], d[1] - .06, .28), (d[0], d[1] - .06, 0), (c[0], c[1] - .06, 0)], normal=(a[1] - b[1] and (b[1] - a[1]), -(b[0] - a[0]), 0))
    for i, us in ((4, (3.58,)), (8, (3.42,)), (14, (3.42,)), (18, (3.58,)), (3, (2.7, 7.0)), (9, (3.1, 7.4)), (13, (3.1, 7.6)), (19, (2.6, 6.6)), (11, (1.85, 5.45, 9.05, 12.65)), (1, (1.95, 6.1, 10.3, 14.5))):
        for u in us: dm(i, u)
    dm(6, c6, 'round', 1.75, UP); dm(16, c16, 'round', 2.7, UP)
    # slate diamonds: red heart, pale green rim
    def dia(i, u, up=0.0, ins=1.15, rise=3.1, t=.5):
        if m.lod > 1: return
        f = F[i]; sl = unit(np.array([ins, rise])); nx = unit(f.n * rise + np.array([0, ins, 0])); up3 = unit(np.array([0, rise, 0]) - f.n * ins); c0 = f.P(u, EA + up + rise * t, ins * t)
        for s, slot, o in ((.42, HO, .035), (.24, 'terracotta', .05)):
            c = c0 + nx * o; m.poly(slot, [c - f.t * s * .95, c - up3 * s, c + f.t * s * .95, c + up3 * s], normal=nx)
    for s in (-3.0, -1.7, 1.7, 3.0): dia(6, c6 + s, UP); dia(16, c16 + s * 1.15, UP, 2.0, 4.6, .36)
    for i, us in ((4, (1.5, 5.3, 6.4)), (8, (.6, 1.7, 5.5)), (14, (5.3,)), (18, (1.6,)), (3, (.9, 8.7)), (9, (1.5, 9.1)), (13, (1.4, 9.4)), (19, (.9, 8.2)), (11, (7.25, 10.85)), (1, (4.0, 8.2, 12.4))):
        for u in us: dia(i, u)
    # chimneys on the long walls (four each side seen on the east, mirrored west)
    for x in (-1, 1):
        for z, y1, w, xx in ((11.6, 20.1, 1.15, 11.05), (3.1, 19.4, .85, 10.0), (-4.1, 19.2, .85, 10.0), (-13.0, 19.2, 1.0, 11.1)): stack(m, 'terracotta' if m.lod < 2 else BR, x * xx, z, 14.2, y1, w * .8, w)
    # cresting on the north pavilion
    if m.lod == 0:
        q = rect(-3.39, -19.36, 3.0, -13.2); y = EA + UP + 4.62
        run(m, BK, rect_section(-.02, .02, .12, .16), q, y, closed=True); run(m, BK, rect_section(-.02, .02, .34, .38), q, y, closed=True)
        for a, b in zip(q, np.roll(q, -1, 0)):
            n = int(np.linalg.norm(b - a) / .42)
            for k in range(n): p = a + (b - a) * k / n; m.lathe(BK, [(.03, y), (.03, y + .45), (.075, y + .5), (0, y + .72)], centre=(p[0], 0, p[1]), segs=3)
    f = F[6]; P = lambda u, v, d: f.P(u, v, -d); u = c6                                     # south door, hood porch, great stair
    doors(m, f, u, 3.5, 1.7, 2.35, 'wood_dark', glaze=0, d=.22); 
    if m.lod < 2:
        band(m, f, CR, _head(W(u, 3.5, 1.75, 3.25, 'round'), m, .2), _grow(_head(W(u, 3.5, 1.75, 3.25, 'round'), m, .2), .3), .1); slab(m, f, 'wood_dark', u - .87, u + .87, 5.85, 5.97, -.12, back=-.3)
        for s in (-1, 1): slab(m, f, CR, u + s * 1.42 - .2, u + s * 1.42 + .2, 3.42, 6.05, .24); slab(m, f, CR, u + s * 1.42 - .13, u + s * 1.42 + .13, 6.05, 6.55, .45); slab(m, f, CR, u + s * 1.42 - .13, u + s * 1.42 + .13, 6.55, 7.05, .95)
        slab(m, f, CR, u - 1.75, u + 1.75, 7.05, 7.4, 1.05); slab(m, f, CR, u - 1.95, u + 1.95, 7.4, 7.62, 1.3)
    q = [(1.9, 1.26, 7.62), (1.45, .85, 7.85), (1.2, .6, 8.2), (1.1, .5, 8.62)]
    for (a, da, ya), (b, db, yb) in zip(q[:-1], q[1:]):
        if m.lod > 2: break
        m.poly('slate_blue', [P(u - a, ya, da), P(u + a, ya, da), P(u + b, yb, db), P(u - b, yb, db)], normal=f.n + [0, .5, 0])
        for s in (-1, 1): m.poly('slate_blue', [P(u + s * a, ya, 0), P(u + s * a, ya, da), P(u + s * b, yb, db), P(u + s * b, yb, 0)], normal=f.t * s + [0, .5, 0])
    if m.lod < 3: m.poly('slate_blue', [P(u - 1.1, 8.62, 0), P(u + 1.1, 8.62, 0), P(u + 1.1, 8.62, .5), P(u - 1.1, 8.62, .5)], normal=(0, 1, 0))
    tr, y1, d0 = .3, 3.4, 1.5; y0 = foot(site, f, c6, 8.2); n = risers(y1, y0, .175); steps(m, ST, f, u - 1.35, u + 1.35, d0, y1, n, y0, tread=tr)
    for s in (-1, 1):
        a, b = sorted((u + s * 1.35, u + s * 1.72)); D = d0 + n * tr
        if m.lod < 3:
            side = lambda uu, sg: m.poly(RK, [P(uu, LO, 0), P(uu, LO, D), P(uu, y0 + .1, D), P(uu, y1 + .05, d0), P(uu, y1 + .05, 0)], normal=f.t * sg); side(a, -1); side(b, 1)
            m.poly(ST, [P(a, y1 + .05, d0), P(b, y1 + .05, d0), P(b, y0 + .1, D), P(a, y0 + .1, D)], normal=(0, 1, .5)); m.poly(ST, [P(a, y1 + .05, 0), P(b, y1 + .05, 0), P(b, y1 + .05, d0), P(a, y1 + .05, d0)], normal=(0, 1, 0)); m.poly(RK, [P(a, LO, D), P(b, LO, D), P(b, y0 + .1, D), P(a, y0 + .1, D)], normal=f.n)
        if m.lod < 2:
            c = (a + b) / 2; m.beam(ST, P(c, y1 + .98, d0), P(c, y0 + 1.03, D), .4, .16); m.beam(ST, P(c, y1 + .98, 0), P(c, y1 + .98, d0 + .1), .4, .16)
            for d, yy, hh in ((d0, y1, 1.2), (D, y0, 1.25), (d0 + .7 * n * tr, y1 - .7 * (y1 - y0), 1.12)): p = P(c, 0, d); bx(m, ST, p[0] - .24, yy - .2, p[2] - .24, p[0] + .24, yy + hh, p[2] + .24)
        if m.lod == 0:
            c = (a + b) / 2; N = 24; bal = Model('b'); bal.lathe(ST, [(.06, 0), (.085, .22), (.05, .5), (.07, .86)], segs=6)
            pts = [P(c, y1 + .05 - (y1 - y0) * k / N, d0 + n * tr * k / N) for k in range(1, N)] + [P(c, y1 + .05, .3 * k) for k in range(1, 5)]
            with m.open_ok(): m.array(bal, pts)
    if m.lod == 0:
        m.beam(BK, P(u, y1 + .9, d0), P(u, y0 + .9, d0 + n * tr), .05)
        for k in range(0, n + 1, 4): m.beam(BK, P(u, y1 - (y1 - y0) * k / n, d0 + k * tr), P(u, y1 + .9 - (y1 - y0) * k / n, d0 + k * tr), .04)
    f = F[16]; u = c16                                                                          # north portal of the Law School years
    outer = [(u - 2.6, LO), (u + 2.6, LO), (u + 2.6, 8.55), (u - 2.6, 8.55)]
    hole = [Polygon(W(u, 3.35, 2.9, 4.1, 'round').out(m)), Polygon(W(u, .25, 1.75, 2.35).out(m))]
    if m.lod < 3:
        g = Polygon(outer).difference(unary_union(hole)) if m.lod < 2 else Polygon(outer).difference(hole[0]); fx = lambda c: f.P(*np.array(c.coords)[:-1].T, -.3); m.poly(ST, fx(g.exterior), holes=[fx(h) for h in g.interiors], normal=f.n)
        for s in (-1, 1): m.poly(ST, [f.P(u + s * 2.6, LO, 0), f.P(u + s * 2.6, LO, -.3), f.P(u + s * 2.6, 8.55, -.3), f.P(u + s * 2.6, 8.55, 0)], normal=f.t * s)
    if m.lod < 2:
        for w in (W(u, 3.35, 2.9, 4.1, 'round'), W(u, .25, 1.75, 2.35)):
            o = w.out(m)
            for i in range(len(o)):
                a, b = o[i], o[(i + 1) % len(o)]; m.poly(ST, [f.P(*a, -.3), f.P(*b, -.3), f.P(*b, 0), f.P(*a, 0)], normal=f.P(u, w.v0 + w.h / 2, 0) - f.P(*((a + b) / 2), 0))
        aw = W(u, 3.35, 2.9, 4.1, 'round'); h = _head(aw, m, 0); band(m, f, ST, _grow(h, .28), _grow(h, .5), .38, back=.3); slab(m, f, CR, u - 1.6, u + 1.6, 2.95, 3.2, .42, back=.3)
        slab(m, f, ST, u - .22, u + .22, 7.2, 7.95, .55, back=.3); slab(m, f, ST, u - .95, u + .95, 7.85, 8.45, .4, back=.3)
        run(m, ST, [(0, 0), (.38, .05), (.5, .22), (.75, .3), (.8, .5), (0, .6)], [f.P(u - 2.6, 0, 0)[[0, 2]], f.P(u + 2.6, 0, 0)[[0, 2]]], 8.5)
        doors(m, f, u, .25, 1.7, 2.3, BK, glaze=.8, d=.36)
    if m.lod == 0: m.lettering(BK, 'LAW', f.P(u, 7.97, -.4), f.n[[0, 2]], height=.36, depth=.015)
    if m.lod < 2:
        for i, e in ((4, 7.05), (8, .1), (14, 6.9), (18, .1), (11, .12), (11, 14.38), (1, .12), (1, 16.3)): slab(m, F[i], 'slate_blue', e - .06, e + .06, .3, 13.2, .22)

def _grow_flat(prof, d, flat_y):
    if flat_y is not None: (a, y), (b, yy), (c, _) = prof; s = (yy - y) / (b - a); e = .28; return [(a - e, y - s * e + d), (b, yy + d), (c + e, y - s * e + d)]
    return [(p[0] * 1.13, flat0 + (p[1] - flat0) * 1.1) for flat0 in [prof[0][1]] for p in prof]
if __name__ == '__main__':
    c = (R[6][0] + R[7][0]) / 2; finish('harker', build, site, dict(flood=[dict(pos=[-7.5, .8, 26], aim=[-6, 8, 17], power=.55, cone=40), dict(pos=[8, .8, 26], aim=[7, 8, 17], power=.55, cone=40), dict(pos=[-.2, .8, -29], aim=[-.2, 8, -21], power=.55, cone=42)],
        collideLines=[[round(float(v), 2) for p in ((c - 1.75, 18.5), (c - 1.75, 26.6), (c + 1.75, 26.6), (c + 1.75, 18.5)) for v in np.array(p) + site.anchor]]), ring=R)
