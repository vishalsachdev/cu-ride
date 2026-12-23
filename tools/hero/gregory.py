"""Gregory Hall (1939-40). Facts and sources: gregory.md.  .venv/bin/python tools/hero/gregory.py [--preview]"""
from quadb_lib import *; from quadb_lib import _head, _grow
# The tile holds the building as parts without a joined outline, so the outline is the union of those parts (OSM way 49898797), anchor = its box centre.
A = np.array([19.8, 462.1]); BR, ST, SL, WW, DR, BK, CP, RF, LA = 'brick_red_deep', 'limestone', 'slate_green', 'wood_white', 'concrete', 'paint_black', 'limestone_pale', 'roof_flat', 'lamp'
R = np.array([(-28.9, 1.5), (-29.55, 1.75), (-29.47, 17.2), (-28.9, 17.25), (-28.9, 22.25), (-13.68, 22.15), (-13.68, 17.3), (24.2, 17.0), (24.23, 21.9), (39.95, 21.75), (39.95, 17.0), (40.55, 17.0), (40.55, 1.6), (39.95, 1.6), (39.95, -21.4), (23.8, -21.25), (23.9, .85), (14.43, .87), (14.24, -21.01), (-3.28, -20.85), (-3.07, 2.09), (-12.25, 2.15), (-12.45, -21.7), (-28.9, -21.6)])
site = Site('Gregory Hall', ring=(R + A).tolist(), y=224.41); site.anchor = (19.8, 462.1); LO = lowest(site, R); N = len(R)
WPV, WS, SW, BAR, SE, ES, EPV, EN_, NE, NW, WN = 1, 3, 4, 6, 8, 9, 11, 13, 14, 22, 23
F1, F2, F3, EV = 2.35, 7.0, 12.35, 15.75                    # sills and wall top above the datum; ground is 1.3 up on the south, 0.7 down on the north
Z = [(LO, 1.75, BR, .1), (1.75, 1.95, ST, .12), (1.95, EV - .75, BR, 0), (EV - .75, EV, ST, .08)]; AU = {17, 18, 19}
def win(u, w=1.45): return [W(u, F1, w, 2.75, grid=(4, 4), frame=WW, bar=.03, sill=ST, key=ST, brow=None), W(u, F2, w, 3.7, 'seg', rise=.32, grid=(4, 6), frame=WW, bar=.03, sill=ST, brow=BR), W(u, F3, w, 1.7, grid=(4, 2), frame=WW, bar=.03, sill=ST)]
def base(u): return W(u, .25, 1.3, 1.15, grid=(3, 1), frame=WW, rv=.25)

def build(m):
    ops = {i: [] for i in range(N)}; L = [float(np.linalg.norm(R[(i + 1) % N] - R[i])) for i in range(N)]; us = {}
    def bays(i, n, a=1.0, skip=()):
        st = (L[i] - 2 * a) / n; us[i] = [a + st * (k + .5) for k in range(n)]
        for k, u in enumerate(us[i]): ops[i] += win(u) if k not in skip else []
    for i in (SW, SE): bays(i, 3, 1.3)
    for i in (NE, NW): bays(i, 3, 1.4)
    bays(BAR, 11, .9); bays(WN, 6, 1.2); bays(EN_, 6, 1.2)
    for i in (WS, ES): bays(i, 1, .8)
    bays(15, 5, 1.2); bays(21, 5, 1.2); bays(16, 2, 1.6); bays(20, 2, 1.4)
    for i in (WPV, EPV): bays(i, 5, .9, (2,)); c = L[i] / 2; ops[i] += [W(c, 1.3, 2.3, 4.2, 'round', kind='void', grid=(1, 1), rv=.75, frame=None, jamb=ST), W(c, F2 + .55, 1.6, 3.1, grid=(4, 5), frame=WW, bar=.03), W(c, F3 + .15, 1.45, 1.55, grid=(4, 2), frame=WW, bar=.03, sill=ST)]
    zl = [(LO, 1.0, ST, .1), (1.0, 11.2, BR, 0), (11.2, 11.9, ST, .1)]; ops[18] = [W(u, 2.6, 1.7, 6.2, 'round', grid=(4, 7), frame=WW, bar=.035, sill=ST, hood=(ST, .25, 0)) for u in (3.3, 6.1, 8.75, 11.4, 14.2)]
    F = walls(m, R, Z, ops, zones_by={i: zl for i in AU}); flat(m, RF, -3.3, -21, 14.4, 2, 11.6); face(m, (14.43, 1.0), (-3.1, 1.0), [(11, EV - .75, BR, 0), (EV - .75, EV, ST, .08)], [W(u, F3, 1.45, 1.7, grid=(4, 2), frame=WW, bar=.03, sill=ST) for u in (2, 5.4, 8.8, 12.2, 15.6)])
    run(m, ST, [(0, 0), (.3, .04), (.4, .2), (.5, .28), (0, .34)], R[17:21], 11.6)
    for i in range(N):
        f = F[i]
        if i in AU or f.L < 1.5: continue
        slab(m, f, ST, 0, f.L, F2 - .95, F2 - .62, .09); slab(m, f, ST, 0, f.L, F3 - .72, F3 - .5, .07)
        dentils(m, f, ST, EV - .02, EV + .2, .3, step=.42, w=.2)
        if f.L > 14 or i in (WPV, EPV):                                   # brick quoins at the ends
            if m.lod < 2:
                for s in (0, 1):
                    for k in range(17 if m.lod == 0 else 0): w = .75 if k % 2 else .5; a, b = (0, w) if s == 0 else (f.L - w, f.L); slab(m, f, BR, a, b, 2.0 + k * .76, 2.0 + k * .76 + .64, .07)
    cor = [(0, 0), (.3, .04), (.36, .2), (.62, .26), (.68, .5), (.8, .58), (.8, .72), (0, .78)]
    run(m, ST, cor, np.vstack([R[21:], R[:17], R[21:22]]), EV + .02)
    # roofs: green slate, eave 16.5, ridges at 24
    ye = EV + .74
    hip(m, SL, -28.9, -21.65, -12.4, 22.2, ye, [(-.72, -.6), (0, 0), (8.25, 7.35)]); hip(m, SL, 23.85, -21.35, 39.95, 21.85, ye, [(-.72, -.6), (0, 0), (8.05, 7.35)])
    zc = 9.35
    for sx, x0, i in ((-1, -29.55, WPV), (1, 40.55, EPV)):
        gable(m, SL, (x0, zc), (x0 - sx * 18 if False else 5.5, zc), 7.75, ye + .05, 24.0, over=.5, eave=.62)
        f = F[i]; l = f.L; c = l / 2; ap = 23.55; w0 = W(c, ye + 1.3, 1.6, 2.5, 'round', grid=(4, 4), frame=WW, bar=.03, hood=(BR, .25, 0), sill=ST, key=ST); w1 = [W(c + s * 3.1, ye + 1.25, 1.0, 1.0, 'circle', grid=(2, 2), frame=WW, bar=.03, ring=(ST, .2)) for s in (-1, 1)]
        g = face(m, f.p0 if hasattr(f, 'p0') else R[i], R[(i + 1) % N], [(EV, 24, BR, 0)], [w0] + w1, outline=[(0, EV), (l, EV), (l, ye), (c, ap), (0, ye)])
        if m.lod < 2:                                                       # raking cornice
            for s in (-1, 1):
                q = np.array([(c + s * (l / 2 + .55), ye - .42), (c, ap + .02)]); q = q if s < 0 else q[::-1]; band(m, g, ST, q, q + [0, .62], .62, inside=True); band(m, g, ST, q - [0, .3], q, .3, inside=True)
        else: [m.poly(ST, [g.P(c + s * (l / 2 + .5), ye - .4, -.6), g.P(c, ap - .1, -.6), g.P(c, ap + .55, -.6), g.P(c + s * (l / 2 + .5), ye + .2, -.6)], normal=g.n) for s in (-1, 1)] if m.lod == 2 else None
        # limestone portal: rusticated round arch, consoles, name panel, framed window with a broken scroll pediment
        w = W(c, 1.3, 2.3, 4.2, 'round')
        if m.lod < 3:
            H = Polygon(w.out(m)); q = sbox(c - 2.35, -1, c + 2.35, 6.25).difference(H); m.poly(ST, f.P(*np.array(q.exterior.coords)[:-1].T, -.4), holes=[f.P(*np.array(h.coords)[:-1].T, -.4) for h in q.interiors], normal=f.n)
            for s in (-1, 1): m.poly(ST, [f.P(c + s * 2.35, -1, 0), f.P(c + s * 2.35, -1, -.4), f.P(c + s * 2.35, 6.25, -.4), f.P(c + s * 2.35, 6.25, 0)], normal=f.t * s)
        if m.lod < 2:
            o = w.out(m); cc = o.mean(0)
            for k in range(len(o)): a, b = o[k], o[(k + 1) % len(o)]; m.poly(ST, [f.P(*a, -.4), f.P(*b, -.4), f.P(*b, 0), f.P(*a, 0)], normal=f.P(*cc, 0) - f.P(*((a + b) / 2), 0))
            for s in (-1, 1):
                for k in range(6): slab(m, f, ST, *sorted((c + s * 1.45, c + s * 2.3)), 1.4 + k * .56, 1.4 + k * .56 + .46, .47, back=.4)
                slab(m, f, ST, c + s * 1.95 - .2, c + s * 1.95 + .2, 5.35, 6.25, .7, back=.4); slab(m, f, ST, c + s * 1.95 - .2, c + s * 1.95 + .2, 5.85, 6.25, .92, back=.4)
            n = 9; cen = (c, w.v1 - 1.15)
            for k in range(n):
                a = np.linspace(math.pi * (k + .06) / n, math.pi * (k + .94) / n, 3)[::-1]; band(m, f, ST, [(cen[0] + 1.17 * math.cos(t), cen[1] + 1.17 * math.sin(t)) for t in a], [(cen[0] + 1.85 * math.cos(t), cen[1] + 1.85 * math.sin(t)) for t in a], .48 + (.12 if k == n // 2 else 0), back=.4)
            slab(m, f, ST, c - 2.6, c + 2.6, 6.25, 6.6, 1.05); slab(m, f, ST, c - 2.1, c + 2.1, 6.6, 7.4, .4)
            m.lettering(BK, 'GREGORY HALL', f.P(c, 6.85, -.41), f.n[[0, 2]], height=.3, depth=.015)
            for s in (-1, 1): slab(m, f, ST, *sorted((c + s * .82, c + s * 1.25)), 7.4, 10.75, .32); slab(m, f, ST, *sorted((c + s * 1.25, c + s * 1.75)), 7.4, 8.3, .25)
            slab(m, f, ST, c - 1.5, c + 1.5, 10.75, 11.15, .5)
            for s in (-1, 1):
                t = np.linspace(0, 1, 7); q = np.array([(c + s * (1.45 - 1.05 * a), 11.15 + .95 * a ** 1.5) for a in t]); q = q if s < 0 else q[::-1]; band(m, f, ST, q, q + [0, .24], .42); p = f.P(c + s * .42, 12.0, -.2)
                th = np.linspace(0, 2 * math.pi, 9)[:-1]; m.poly(ST, [f.P(c + s * .42 + .2 * math.cos(a), 12.05 + .2 * math.sin(a), -.46) for a in th], normal=f.n)
            m.lathe(ST, [(.16, 11.15), (.1, 11.35), (.22, 11.65), (.14, 11.95), (0, 12.3)], centre=tuple(f.P(c, 0, -.25)), segs=8)
            doors(m, f, c, 1.3, 2.05, 2.55, DR, d=.6, glaze=.6); slab(m, f, DR, c - 1.13, c + 1.13, 3.85, 4.05, -.5, back=-.7)
            for a in (-.55, 0, .55): m.poly(DR, [f.P(c + a - .03, 4.05, .66), f.P(c + a + .03, 4.05, .66), f.P(c + a + .03, 5.3, .66), f.P(c + a - .03, 5.3, .66)], normal=f.n)
            p = f.P(c, 4.75, .05); m.beam(BK, p, p + [0, .7, 0], .03); m.lathe(LA, [(.0, 4.2), (.13, 4.25), (.17, 4.65), (0, 4.72)], centre=(p[0], 0, p[2]), segs=6); m.lathe(BK, [(.2, 4.64), (.06, 4.86), (0, 4.9)], centre=(p[0], 0, p[2]), segs=6)
            m.poly(ST, [f.P(c - 1.15, 1.3, 0), f.P(c + 1.15, 1.3, 0), f.P(c + 1.15, 1.3, .7), f.P(c - 1.15, 1.3, .7)], normal=(0, 1, 0))
        y1 = 1.32; yb = foot(site, f, c, 3.6 if i == WPV else 2.6) - .02; n = risers(y1, yb); steps(m, ST, f, c - 2.3, c + 2.3, 1.5, y1, n, yb, tread=.36)
        if m.lod == 0:
            for s in (-2.1, 2.1):
                a, b = f.P(c + s, y1, -1.5), f.P(c + s, yb, -1.5 - n * .36); up = np.array([0, .95, 0]); m.beam(BK, a + up, b + up, .05); m.beam(BK, f.P(c + s, y1, -.45) + up, a + up, .05)
                for t in np.linspace(0, 1, 6): q = a + (b - a) * t; m.beam(BK, q - [0, .1, 0], q + up, .035)
    flat(m, RF, .2, 2, 12.2, 8, 23.0); bx(m, BR, .2, 17, 1.6, 12.2, 23.0, 8.6, faces='xXzZ')
    # chimneys (lidar), brick with stone caps
    for x, z, y1, w, d in ((-13.3, 13.4, 27.2, 2.6, 1.5), (-2.3, 13.9, 27.2, 1.5, 2.6), (25.2, 14.0, 27.1, 1.5, 2.4), (-20.6, -11.8, 26.5, 1.5, 2.2)): stack(m, BR, x, z, 18, y1, w, d, cap=CP)
    # white dormers with curved hoods
    def dm(i, u, back=1.5):
        f = F[i]; p = f.P(u, 0, back); y = ye + back * .89 - .15; w, h, dp = 1.75, 2.0, 3.4
        with m.at((p[0], y, p[2]), math.degrees(math.atan2(f.n[0], f.n[2]))):
            hw = w / 2; t = np.linspace(-1, 1, (7, 5, 3, 3)[m.lod]); q = [(a * hw, h + .38 * (1 - a * a)) for a in t]
            face(m, (-hw, 0), (hw, 0), [(0, 9, WW, 0)], [W(hw, .3, 1.1, 1.6, grid=(3, 4), frame=WW, bar=.028, rv=.1, fw=.05)], outline=[(0, 0), (w, 0)] + [(a + hw, b) for a, b in q][::-1])
            for s in (-1, 1): m.poly(SL, [(s * hw, 0, 0), (s * hw, h, 0), (s * hw, h, -dp), (s * hw, 0, -dp)], normal=(s, 0, 0))
            o = [(a * (hw + .2), b + .12) for a, b in q]
            for a, b in zip(o[:-1], o[1:]):
                nn = (-(b[1] - a[1]), b[0] - a[0], 0); m.poly(WW, [(a[0], a[1], .22), (b[0], b[1], .22), (b[0], b[1], -dp), (a[0], a[1], -dp)], normal=nn)
                if m.lod < 2: m.poly(WW, [(a[0], a[1] - .24, .22), (b[0], b[1] - .24, .22), (b[0], b[1], .22), (a[0], a[1], .22)], normal=(0, 0, 1)); m.poly(WW, [(a[0], a[1] - .24, .22), (b[0], b[1] - .24, .22), (b[0], b[1] - .24, -.02), (a[0], a[1] - .24, -.02)], normal=(-nn[0], -nn[1], 0))
            if m.lod < 2:
                for s in (-1, 1): m.poly(WW, [(s * (hw + .2), h - .12, .22), (s * (hw + .2), h + .12, .22), (s * (hw + .2), h + .12, -dp), (s * (hw + .2), h - .12, -dp)], normal=(s, 0, 0))
    zu = lambda i, z: abs(z - R[i][1])                                  # dormer positions along the long walls as lidar shows them
    for i in (WN, 21): [dm(i, zu(i, z)) for z in (-12.6, -6.6, -.8 if i == 21 else -1.2)]
    for i in (EN_, 15): [dm(i, zu(i, z)) for z in (-13.4, -6.6, -.8 if i == 15 else -1.2)]
    for x in (-9.8, -5.3, .2, 5.7, 12.0, 17.0, 21.4): dm(BAR, x - R[BAR][0])
    for i in (SW, SE, NE, NW): dm(i, L[i] / 2)

if __name__ == '__main__':
    fl = lambda p, q, w=1.3: dict(pos=[p[0], 1.8, p[1]], aim=[q[0], 10, q[1]], power=round(w * .5, 2), cone=46)
    finish('gregory', build, site, dict(source='OSM way 49898797', flood=[fl((-40, 9.3), (-29, 9.3), 1.5), fl((-38, -10), (-29, -10)), fl((-4, 27), (-4, 17)), fl((14, 27), (14, 17))]), ring=R)
