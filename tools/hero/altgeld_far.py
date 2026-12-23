"""Far level and shadow proxy of Altgeld Hall, built by hand (simplify() turned them into shards, and the far level stands in for the first seconds at the start point)."""
import math
import numpy as np
from kit import *
import altgeld_parts as A
def quad(m, F, slot, u0, u1, v0, v1, out=.1): m.poly(slot, [F.P(u0, v0, -out), F.P(u1, v0, -out), F.P(u1, v1, -out), F.P(u0, v1, -out)], normal=F.n)
def arched(m, F, slot, u, w, v0, v1, out=.1, n=6):
    r = w / 2; p = [(u - r, v0), (u + r, v0)] + [(u + r * math.cos(a), v1 - r + r * math.sin(a)) for a in np.linspace(0, math.pi, n)]; m.poly(slot, [F.P(a, b, -out) for a, b in p], normal=F.n)
def coarse(m, ring, detail=True):
    S, W, D, C, T = A.S, A.W, A.D, A.C, A.TILE_; cx, cz, hh = 12.0, 35.0, 3.7; b = hh + 1.35
    m.prism(S, A.ring_(cx, cz, b), A.FT, 8.0, cap_bottom=False); m.prism(S, A.ring_(cx, cz, hh), 7.9, 31.0, cap_bottom=False)
    m.roof_hip(T, A.ring_(cx, cz, hh + .3), 31.2, pitch=68.3, overhang=0, thick=.3, fascia_slot=D)
    for sx in (-1, 1):
        for sz in (-1, 1):
            c = (cx + sx * hh, 0, cz + sz * hh)
            with m.open_ok(): m.lathe(S, [(1.16, 7.9), (1.16, 31.0)], centre=c, segs=8); m.lathe(D, [(1.16, 31.0), (1.5, 31.8), (1.5, 32.05), (.8, 33.1), (.2, 34.2), (.02, 35.1)], centre=c, segs=8)
    pts = ccw(np.array([(-5.2, 31.5), (-7.5, 29.9), (-9.4, 30.6), (-11.2, 33.8), (-7.9, 36.3)])); m.prism(S, pts, A.FT, 15.1, cap_bottom=False); c = pts.mean(0); E = offset_ring(pts, .4)
    for i in range(len(E)): a, e = E[i], E[(i + 1) % len(E)]; m.poly('slate_grey', [(a[0], 15.1, a[1]), (e[0], 15.1, e[1]), (c[0], 19.4, c[1])], normal=((a + e)[0] / 2 - c[0], 1, (a + e)[1] / 2 - c[1]))
    F = WallFrame((A.XE, A.ZF), (A.XW, A.ZF)); L = F.L; uc = A.XE - A.XC; g = [(0, A.FT), (L, A.FT), (L, 14.7), (uc, 21.0), (0, 14.7)]; m.poly(S, [F.P(u, v) for u, v in g], normal=F.n); m.poly(S, [F.P(u, v, .8) for u, v in g], normal=-F.n)
    for i in range(5): p, q = g[i], g[(i + 1) % 5]; m.poly(D if 1 < i < 4 else S, [F.P(*p, 0), F.P(*q, 0), F.P(*q, .8), F.P(*p, .8)], normal=np.mean([F.P(*p), F.P(*q)], 0) - F.P(uc, 8))
    keep = A.beads; A.beads = lambda *a: None
    try: A.roofs(m)
    finally: A.beads = keep
    n = len(ring)
    for i in range(n):
        a, e = ring[i], ring[(i + 1) % n]; mid = (a + e) / 2; L = float(np.linalg.norm(e - a))
        if mid[1] < 35.5 and mid[0] < 21 and not (15.8 < mid[0] < 16 and mid[1] > 34): continue      # front, tower and turret are above
        warm = mid[0] > 15 or mid[1] > 77; low = mid[1] > 77; eave = 12.8 if low else 14.4; parts = [(a, e, eave)]
        if L > 36 and mid[0] > 20: c_ = a + (e - a) * ((a[1] - 77.0) / (a[1] - e[1])); parts = [(a, c_, 12.8), (c_, e, 14.4)]
        for p, q, h in parts:
            G = WallFrame(p, q); LL = G.L; sl = W if warm else S; quad(m, G, sl, 0, LL, A.FT, h, 0); quad(m, G, D, 0, LL, h - .5, h, .25); quad(m, G, D, 0, LL, 3.9, 4.2, .15)
            if not detail or LL < 5: continue
            k = int((LL - 2.2) // 2.95) + 1; u0 = LL / 2 - 2.95 * (k - 1) / 2; three = mid[0] > 20 and mid[0] < 21 and h > 14
            for j in range(k):
                u = u0 + 2.95 * j
                for v0, v1, arch in (((4.55, 6.3, 0), (7.35, 10.1, 1), (11.0, 12.95, 0)) if three else ((4.5, 8.0, 1), (9.0, 11.2, 0)) if h < 13 else ((4.55, 8.25, 1), (9.35, 11.85, 0))): (arched(m, G, 'glass', u, 1.3, v0, v1, .1, 5) if arch else quad(m, G, 'glass', u - .7, u + .7, v0, v1))
    if not detail: return m
    for x in (-3.72, 0, 3.72): arched(m, F, C, uc + x, 2.36, 8.75, 13.1, .06, 7); [arched(m, F, 'glass', uc + x + s * .52, .82, 8.85, 12.2, .12, 5) for s in (-1, 1)]
    arched(m, F, C, uc, 3.5, 1.1, 5.75, .08, 9); arched(m, F, 'paint_black', uc, 2.6, 1.1, 5.35, .16, 9); quad(m, F, C, 0, L, 7.5, 8.35, .1); quad(m, F, 'glass', uc - 1.6, uc + 1.6, 15.2, 17.3)
    for x in (-4.45, 4.45): arched(m, F, 'glass', uc + x, .82, 3.05, 4.6, .1, 5)
    zl, k, rise, run = A.steps(); y0 = 1.1 - rise * k
    m.poly(D, [(A.XC - 2.7, y0, zl - run - .3), (A.XC + 2.7, y0, zl - run - .3), (A.XC + 2.7, 1.1, zl), (A.XC - 2.7, 1.1, zl)], normal=(0, 1, -1)); m.box(D, A.XC - 2.7, A.FT, zl, A.XC + 2.7, 1.1, A.ZF)
    for s in (-1, 1): m.poly(D, [(A.XC + s * 2.7, y0 - .4, zl - run - .3), (A.XC + s * 2.7, y0 - .4, zl), (A.XC + s * 2.7, 1.1, zl), (A.XC + s * 2.7, y0, zl - run - .3)], normal=(s, 0, 0))
    for (p, q), base in ((((1, -1), (-1, -1)), 1), (((1, 1), (1, -1)), 1), (((-1, 1), (1, 1)), 0), (((-1, -1), (-1, 1)), 0)):
        G = WallFrame((cx + p[0] * hh, cz + p[1] * hh), (cx + q[0] * hh, cz + q[1] * hh)); u = G.L / 2
        arched(m, G, C, u, 2.1, 9.05, 12.35, .06, 7); [arched(m, G, 'glass', u + s * .47, .75, 9.1, 11.6, .12, 5) for s in (-1, 1)]; quad(m, G, D, .9, 6.5, 14.1, 14.8, .25); quad(m, G, D, .9, 6.5, 26.7, 27.1, .15); quad(m, G, D, .5, 6.9, 30.2, 31.2, .5)
        for x in (-1, 0, 1): arched(m, G, 'paint_black', u + x * 1.7, 1.2, 15, 24.5, .08, 6)
        for x in range(-2, 3): arched(m, G, 'paint_black', u + x * .98, .66, 27.25, 29.6, .08, 5)
        if base:
            H = WallFrame((cx + p[0] * b, cz + p[1] * b), (cx + q[0] * b, cz + q[1] * b)); [quad(m, H, 'glass', b + s * .95 - .4, b + s * .95 + .4, v, v + h, .08) for s in (-1, 1) for v, h in ((4.9, 2.3), (1.7, 1.5))]
    for i in range(len(pts)):
        a, e = pts[i], pts[(i + 1) % len(pts)]; G = WallFrame(a, e)
        if G.L < 1.5 or np.allclose(a, (-7.9, 36.3)): continue
        for v, h in ((2.0, 2.9), (5.5, 1.3), (9.1, 2.6)): quad(m, G, 'glass', G.L / 2 - .4, G.L / 2 + .4, v, v + h)
        quad(m, G, D, 0, G.L, 8.3, 8.75, .2)
    r = ellipse_ring(-8.45, 72.7, 2.85, 2.85, 8, 22.5); m.prism(S, r, A.FT, 17, cap_bottom=False); m.roof_hip(T, r, 17.0, pitch=63.5, overhang=.25, thick=.12, fascia_slot=D)
    return m
