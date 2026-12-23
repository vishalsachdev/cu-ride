"""Henry Administration Building (1912-13, enlarged 1914). Facts and sources: henry.md.  .venv/bin/python tools/hero/henry.py [--preview]"""
from quadb_lib import *; from quadb_lib import _head, _grow
site = Site('Henry Administration Building'); BR, ST, SL, WW, BK, CU, GR, LA, WD, RF = 'brick_red', 'limestone_pale', 'slate_green', 'wood_white', 'paint_black', 'verdigris_dark', 'concrete', 'lamp', 'wood_dark', 'roof_flat'
R = np.array([(-32.86, -20.95), (-31.98, 24.17), (-33.59, 24.19), (-33.3, 38.68), (35.04, 37.39), (34.77, 23.15), (30.65, 23.23), (29.8, -21.67), (13.48, -21.37), (13.61, -14.16), (12.29, -14.14), (12.49, -3.9), (3.49, -3.72), (3.43, -6.55), (-1.79, -6.45), (-1.75, -4.27), (-11.93, -4.07), (-12.13, -14.13), (-14.46, -14.08), (-14.6, -21.15)])
W_, WP, SO, EP, E_ = 0, 2, 3, 4, 6; LO = lowest(site, R); N = len(R)
# storeys above the datum (ground +0.6 west and south, -0.2 east): stone ground floor to 5.2, second floor, third floor, entablature 13.6 - 15.1
G1, F2, F3, EN, CO = 1.55, 6.05, 10.05, 13.55, 14.55; BAYS = 15
Z = [(LO, .75, ST, .22), (.75, 5.1, ST, .14), (5.1, 5.45, ST, .3), (5.45, EN, BR, 0), (EN, CO, ST, .06)]
def gwin(u, w=1.45): return W(u, G1, w, 2.6, grid=(1, 2), frame=WW, sill=ST, rv=.3, fw=.09, bar=.05)
def uwin(u, w=1.45): return [W(u, F2, w, 2.55, grid=(1, 2), frame=WW, sill=ST, rv=.28, fw=.09, bar=.05), W(u, F3, w, 2.35, grid=(1, 2), frame=WW, sill=ST, lintel=(ST, .3, .12), rv=.28, fw=.09, bar=.05)]

def build(m):
    L = [float(np.linalg.norm(R[(i + 1) % N] - R[i])) for i in range(N)]; ops = {i: [] for i in range(N)}
    def bays(i, n, skip=(), a=1.0):
        l = L[i]; st = (l - 2 * a) / n; us = [a + st * (k + .5) for k in range(n)]
        for k, u in enumerate(us): ops[i] += uwin(u) + ([] if k in skip else [gwin(u)])
        return us, st
    B = {}; mid = BAYS // 2; B[E_] = bays(E_, BAYS, (mid - 1, mid, mid + 1)); B[W_] = bays(W_, BAYS, (mid - 1, mid, mid + 1)); B[SO] = bays(SO, 22); B[EP] = bays(EP, 3); B[WP] = bays(WP, 3)
    for i in (7, 19): B[i] = bays(i, 4, a=1.6)
    for i, n in ((8, 2), (10, 3), (17 - 1, 3), (18, 2)): B[i] = bays(i, n, a=.8)
    for i in (E_, W_):                                                         # three double doors
        us, st = B[i]; ops[i] += [W(us[mid + k], .75, 1.95, 3.75, kind='door', grid=(1, 1), rv=.45, frame=BK, fw=.09, jamb=ST) for k in (-1, 0, 1)]
    low = {11, 12, 13, 14, 15}; zlow = [(LO, 5.4, BR, 0), (5.4, 5.9, ST, .12)]; court = {8, 9, 10, 16, 17, 18}
    F = walls(m, R, Z, ops, skip=low, zones_by={i: [(LO, 5.1, BR, 0), (5.1, 5.45, ST, .12)] + Z[3:] for i in court})
    walls(m, np.array([(12.49, 10.4), (12.49, -3.9), (3.49, -3.72), (3.43, -6.55), (-1.79, -6.45), (-1.75, -4.27), (-11.93, -4.07), (-11.7, 10.4)]), zlow, skip=(7,), ops={k: [W(u, 1.2, 1.6, 2.6, grid=(2, 3), frame=WW, sill=ST) for u in us] for k, us in {1: (2, 4.5, 7), 3: (1.3, 3.9), 5: (2.2, 5, 7.8)}.items()})
    flat(m, RF, -12, -6.5, 12.5, 10.5, 5.75); 
    for x0, x1, z in ((-11.9, 12.4, 10.4),): face(m, (x0, z), (x1, z), zlow)
    face(m, (12.3, 17.9), (-11.8, 17.9), [(LO, EN, BR, 0), (EN, CO, ST, .06)], [w for u in np.linspace(2.4, 21.7, 7) for w in uwin(u) + [gwin(u)]]); face(m, (12.4, 10), (12.4, 17.9), [(LO, EN, BR, 0), (EN, CO, ST, .06)]); face(m, (-11.8, 17.9), (-11.8, 10), [(LO, EN, BR, 0), (EN, CO, ST, .06)])
    for x, x1 in ((12.4, 12.45), (-11.85, -11.8)):
        a, b = ((x, -4), (x, 10)) if x > 0 else ((x, 10), (x, -4)); face(m, a, b, [(5.4, EN, BR, 0), (EN, CO, ST, .06)], [w for u in (2.5, 6.0, 9.5) for w in uwin(u)])
    # brick piers with stone caps, spandrels recessed between floors, cartouches, dentils
    for i, (us, st) in B.items():
        f = F[i]; grand = i in (W_, WP, SO, EP, E_, 7, 19)
        if not grand: continue
        ed = [us[0] - st / 2] + [u + st / 2 for u in us]
        for k, e in enumerate(ed):
            w = .52 if 0 < k < len(ed) - 1 else .62; e = min(max(e, w), f.L - w); slab(m, f, BR, e - w, e + w, 5.45, EN - .55, .16); slab(m, f, ST, e - w - .05, e + w + .05, EN - .55, EN, .24)
            if m.lod < 2: slab(m, f, ST, e - w - .05, e + w + .05, 5.45, 5.85, .22)
            if m.lod == 0: slab(m, f, ST, e - .2, e + .2, EN - 1.25, EN - .55, .27); slab(m, f, ST, e - .32, e + .32, EN - .42, EN - .12, .32)
        if m.lod < 2:
            for u in us: slab(m, f, ST, u - .62, u + .62, F2 + 2.95, F2 + 3.3, .05) if m.lod == 0 else None; slab(m, f, ST, u - .85, u + .85, F2 + 2.55, F2 + 2.72, .06)
            for v in (1.75, 2.6, 3.45, 4.3):                                     # rusticated joints of the stone floor: thin raised courses between the windows
                if m.lod == 0 and i in (E_, W_, EP, WP, SO):
                    for e in ed:
                        a, b = max(0, e - st / 2 + .85), min(f.L, e + st / 2 - .85)
                        if i in (E_, W_) and abs(e - us[mid]) < st * 2: continue
                        slab(m, f, ST, a, b, v - .36, v + .36, .22, back=.14)
        dentils(m, f, ST, CO + .02, CO + .26, .62, step=.62, w=.3); dentils(m, f, ST, EN + .5, EN + .7, .16, step=.36, w=.2) if i in (E_, W_, EP, WP) else None
    cor = [(0, 0), (.16, .02), (.22, .22), (.72, .28), (.78, .52), (.92, .6), (.92, .74), (0, .8)]
    p = np.vstack([R[18:], R[:9]]); run(m, ST, cor, p, CO)
    ant = []                                                                       # antefixes along the eaves
    if m.lod < 2:
        for i in (E_, EP, SO, WP, W_, 7, 19):
            f = F[i]; n = int(f.L / (1.45 if m.lod == 0 else 2.9))
            for k in range(n): u = f.L * (k + .5) / n; m.poly(ST, [f.P(u - .2, CO + .78, -.86), f.P(u + .2, CO + .78, -.86), f.P(u + .13, CO + 1.12, -.86), f.P(u, CO + 1.24, -.86), f.P(u - .13, CO + 1.12, -.86)], normal=f.n)
    # tile roofs: gabled wings north, hipped south bar
    ye = CO + .8
    for x0, x1 in ((-33.0, -12.0), (12.3, 30.6)):
        c = (x0 + x1) / 2 if x0 > 0 else -22.6; hw = (x1 - x0) / 2; z0 = -21.5 if x0 > 0 else -21.0
        gable(m, SL, (c, z0), (c, 28), min(c - x0, x1 - c) if x0 > 0 else 11.0, ye, 19.1, over=.35, eave=.7, board=ST, bw=.4)
        a = 9.0; m.poly(BR, [(c - a, CO + .8, z0 + .02), (c + a, CO + .8, z0 + .02), (c, 19.0, z0 + .02)], normal=(0, 0, -1))
        if m.lod < 2:
            f = WallFrame((c + 3, z0), (c - 3, z0)); w = W(3, CO + 1.35, 1.6, 1.6, 'round', grid=(2, 2), frame=WW, hood=(ST, .25, 0), sill=ST); o = w.out(m); m.poly('glass', f.P(o[:, 0], o[:, 1], -.05), normal=f.n, lit=.2); band(m, f, WW, kit._offset2(o, -.1), o, .09, closed=True); h = _head(w, m, 0); band(m, f, ST, h, _grow(h, .28), .12); slab(m, f, ST, 2, 4, w.v0 - .2, w.v0, .15)
        else: m.poly('glass', [(c - .7, CO + 1.4, z0 - .06), (c + .7, CO + 1.4, z0 - .06), (c + .7, CO + 2.8, z0 - .06), (c - .7, CO + 2.8, z0 - .06)], normal=(0, 0, -1), lit=.2)
    hip(m, SL, -33.4, 23.6, 34.9, 38.0, ye, [(-.75, -.45), (0, 0), (7.2, 4.6)]); flat(m, RF, -12, 17.9, 12.4, 28, 18.0); m.poly(BR, [(-12, CO, 17.9), (12.4, CO, 17.9), (12.4, 18, 17.9), (-12, 18, 17.9)], normal=(0, 0, -1))
    for x, z, h in ((-17.6, -11.3, 1.2), (15.0, -8.5, 1.2), (20.5, 21.0, 1.5)):
        if m.lod < 3: bx(m, SL, x - .9, 17, z - 1.4, x + .9, 18.9, z + 1.4, faces='xXYzZ')
    # entrances: three double doors between four stone piers topped with winged globes
    for i in (E_, W_):
        f = F[i]; us, st = B[i]; u = us[mid]; east = i == E_; yg = foot(site, f, us[mid], 4.2 if east else 2.6) - .02; hw = 1.5 * st
        for k in (-1, 0, 1):
            c = us[mid + k]
            if m.lod < 2:
                doors(m, f, c, .75, 1.78, 2.35, WD, d=.4, glaze=.62); slab(m, f, BK, c - .95, c + .95, 3.1, 3.28, -.3, back=-.45)
                q = lambda a, b, w=.045: m.poly(BK, [f.P(a[0] - w * (b[1] - a[1]) / max(1e-6, np.hypot(b[0] - a[0], b[1] - a[1])) / 2, a[1] + w * (b[0] - a[0]) / max(1e-6, np.hypot(b[0] - a[0], b[1] - a[1])) / 2, .36), f.P(b[0] - w * (b[1] - a[1]) / np.hypot(b[0] - a[0], b[1] - a[1]) / 2, b[1] + w * (b[0] - a[0]) / np.hypot(b[0] - a[0], b[1] - a[1]) / 2, .36), f.P(b[0] + w * (b[1] - a[1]) / np.hypot(b[0] - a[0], b[1] - a[1]) / 2, b[1] - w * (b[0] - a[0]) / np.hypot(b[0] - a[0], b[1] - a[1]) / 2, .36), f.P(a[0] + w * (b[1] - a[1]) / np.hypot(b[0] - a[0], b[1] - a[1]) / 2, a[1] - w * (b[0] - a[0]) / np.hypot(b[0] - a[0], b[1] - a[1]) / 2, .36)], normal=f.n)
                if m.lod == 0:                                                                   # geometric grille over the doors
                    for a in (-.88, 0): q((c + a, 3.3), (c + a + .88, 4.4)); q((c + a + .88, 3.3), (c + a, 4.4)); q((c + a + .44, 3.3), (c + a + .44, 4.4)); q((c + a, 3.85), (c + a + .88, 3.85))
        for k in range(4):
            c = u - hw + st * k; slab(m, f, ST, c - .42, c + .42, -.6, 4.75, .5); slab(m, f, ST, c - .52, c + .52, 4.75, 5.05, .62)
            if m.lod < 2:
                slab(m, f, ST, c - .5, c + .5, -.6, .95, .6); slab(m, f, ST, c - .22, c + .22, 3.6, 4.6, .58); p = f.P(c, 0, -.3); ball(m, ST, (p[0], 5.42, p[2]), .33, segs=10 if m.lod == 0 else 6, rings=6 if m.lod == 0 else 4)
                for s in (-1, 1): m.poly(ST, [f.P(c + s * .2, 5.1, -.42), f.P(c + s * .75, 5.25, -.36), f.P(c + s * .95, 5.85, -.36), f.P(c + s * .3, 5.5, -.42)], normal=f.n); m.poly(ST, [f.P(c + s * .2, 5.1, -.3), f.P(c + s * .75, 5.25, -.3), f.P(c + s * .95, 5.85, -.3), f.P(c + s * .3, 5.5, -.3)], normal=-f.n)
        slab(m, f, ST, u - hw - .6, u + hw + .6, 5.05, 5.45, .5); 
        if m.lod < 2: m.poly(GR, [f.P(u - hw, .75, 0), f.P(u + hw, .75, 0), f.P(u + hw, .75, .45), f.P(u - hw, .75, .45)], normal=(0, 1, 0)) if False else None
        n = risers(.75, yg); steps(m, GR, f, u - hw - .9, u + hw + .9, 1.6, .75, n, yg, tread=.36)
        if m.lod == 0:
            for s in (-1.5, 1.5):
                a, b = f.P(u + s, .75, -1.6), f.P(u + s, yg, -1.6 - n * .36); up = np.array([0, .92, 0]); m.beam('gold' if False else BK, a + up, b + up, .05); m.beam(BK, a, a + up, .045); m.beam(BK, b, b + up, .045)
        if east:
            for s in (-1, 1):                                                        # flared concrete pylons with bronze brackets and globes
                p = f.P(u + s * (hw + 1.9), 0, -3.3); x, z = p[0], p[2]
                if m.lod >= 2: m.box(GR, x - .55, -1, z - .55, x + .55, 4.6, z + .55, faces='xXYzZ'); continue
                m.lathe(GR, [(1.15, -1.0), (1.15, .35), (.95, .5), (.72, .75), (.55, 2.6), (.6, 3.6), (.85, 4.25), (.95, 4.3), (.95, 4.55), (0, 4.6)], centre=(x, 0, z), segs=4 if m.lod else 8)
                for a in ((0, 90, 180, 270) if m.lod == 0 else (0, 180)):
                    d = np.array([math.sin(math.radians(a)), 0, math.cos(math.radians(a))]); q0 = np.array([x, 3.7, z]) + d * .55; q1 = np.array([x, 4.0, z]) + d * 1.25; m.beam(CU, q0, q1, .12, .16); m.beam(CU, q1, q1 + [0, .45, 0], .12); ball(m, LA, tuple(q1 + [0, .68, 0]), .24, segs=8, rings=6)
                ball(m, LA, (x, 5.0, z), .3, segs=8, rings=6)
        elif m.lod < 3:                                                             # iron canopy on chains
            d = 2.9; P = lambda a, b, c: f.P(a, b, -c); a, b = u - hw - .3, u + hw + .3
            slab(m, f, BK, a, b, 4.75, 5.05, d); 
            if m.lod < 2:
                for t in np.linspace(a + .3, b - .3, 7): m.beam(BK, P(t, 7.6, .16), P(t, 5.05, d - .15), .05) if abs((t - a) % 3) < 9 and round((t - a) / ((b - a - .6) / 6)) % 2 == 0 else None
                k = int((b - a) / .42) if m.lod == 0 else 8
                for j in range(k): t = a + (b - a) * (j + .5) / k; m.poly(BK, [P(t - .15, 5.05, d), P(t + .15, 5.05, d), P(t + .08, 5.2, d), P(t - .08, 5.2, d)], normal=f.n); m.poly(BK, [P(t - .15, 4.75, d), P(t + .15, 4.75, d), P(t + .08, 4.62, d), P(t - .08, 4.62, d)], normal=f.n)
                for t in np.linspace(a + .5, b - .5, 4): q = P(t, 4.6, d - .35); ball(m, LA, tuple(q), .2, segs=8, rings=6)
    if m.lod < 2:
        for i in (E_, W_):
            f = F[i]; us, st = B[i]
            for s in (-1, 1):                                                       # vases on pedestals beside the steps
                p = f.P(us[mid] + s * 1.5 * st + s * (4.6 if i == E_ else 2.6), 0, -2.6); x, z = p[0], p[2]; y = live(site, x, z); bx(m, ST, x - .45, y - .5, z - .45, x + .45, y + .9, z + .45); bx(m, ST, x - .55, y + .9, z - .55, x + .55, y + 1.05, z + .55, faces='xXyYzZ'); m.lathe(ST, [(.28, y + 1.05), (.12, y + 1.2), (.2, y + 1.35), (.46, y + 1.75), (.42, y + 1.95), (.55, y + 2.15), (0, y + 2.1)], centre=(x, 0, z), segs=10 if m.lod == 0 else 6)

if __name__ == '__main__':
    fl = lambda p, q, w=1.3: dict(pos=[p[0], .8, p[1]], aim=[q[0], 9, q[1]], power=round(w * .5, 2), cone=48)
    finish('henry', build, site, dict(flood=[fl((40, -10), (30, -10)), fl((40, 12), (30, 12)), fl((-42, -8), (-33, -8)), fl((-42, 12), (-33, 12))]), ring=R)
