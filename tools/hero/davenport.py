"""Davenport Hall (the old Agriculture Building), 607 S Mathews Ave, Urbana. Facts and sources: davenport.md.   .venv/bin/python tools/hero/davenport.py [--dry]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quad_lib import *
B, TB, ST, WH, SL, IR = 'brick_plum', 'terracotta_buff', 'limestone', 'wood_white', 'slate', 'copper_dark'
site = Site('Davenport Hall'); T = Terrain(site, .05); LO = T.low
XP, XR, XE = -24.8, -21.6, -4.4; ZN0, ZN1, ZS0, ZS1 = -35.0, -21.4, 26.2, 39.3; PZ0, PZ1, XF = -5.2, 10.7, -25.2     # end pavilions, recess, back; portico block
BASE, R1, R2, R3, BD0, BD1, TOP = 2.0, (2.15, 4.7), (5.45, 8.15), (10.2, 12.3), 8.45, 9.85, 13.2
WW = 1.24; PITCH = 1.74

def grp(c, n): return [c + (k - (n - 1) / 2) * PITCH for k in range(n)]
def sash(u, r, w=WW, **kw): return W(u, w, *r, **{**dict(grid=(1, 1), fw=.09, sill=None, rv=.2, blind=.6), **kw})

def front(m, p0, p1, groups, inscription=None, y0=LO, caps=(), basement=True):
    """one stretch of the main block: limestone base, brick with paired sashes, buff terra-cotta frieze with the motto, third floor, buff cornice"""
    us = [u for g in groups for u in g]; lod = m.lod; F = WallFrame(p0, p1); L = F.L
    if lod < 2: ws = [sash(u, r) for u in us for r in (R1, R2, R3)]
    else: ws = [sash((g[0] + g[-1]) / 2, r, len(g) * PITCH - .7) for g in groups for r in (R1, R2, R3)]
    if lod == 0 and basement: ws += [W(g[k], .8, .55, 1.15, rail=False, sill=None, rv=.15, fw=.05, blind=0) for g in groups for k in (0, -1)]
    pt = [(0, L, y0, BASE, ST), (0, L, BD0 - .25, BD1, TB), (0, L, R3[1], TOP, TB)]
    gwall(m, p0, p1, y0, TOP, B, pt, ws, big=5)
    if lod > 1: return F
    q = Q(m, F); q.box(ST, 0, L, BASE - .2, BASE, .12); q.box(TB, 0, L, BD1, BD1 + .14, .3); q.box(TB, 0, L, BD1 + .14, BD1 + .32, .42); q.box(TB, 0, L, 12.62, 12.86, .16, 0, 'fb'); q.box(TB, 0, L, 12.86, TOP, .42, 0, 'fbt')
    if lod == 0:
        q.box(TB, 0, L, BD1 - .16, BD1, .14, 0, 'fb'); q.box(TB, 0, L, BD0, BD0 + .1, .1, 0, 'fbt'); q.box(TB, 0, L, BD0 + .16, BD0 + .22, .06, 0, 'fbt'); q.box(ST, 0, L, .28, .42, .1, 0, 'ft')
        for g in groups:
            a, b = g[0] - WW / 2 - .12, g[-1] + WW / 2 + .12; q.box(TB, a, b, R2[0] - .18, R2[0], .1)
            for u in g: q.box(TB, u - WW / 2, u + WW / 2, R1[1] + .02, R1[1] + .3, .03)
            for v in (3.6,): pass
        for a, b in zip(groups, groups[1:]):       # terra-cotta cartouche on the pier between two groups
            u = (a[-1] + b[0]) / 2; q.box(TB, u - .24, u + .24, 6.55, 7.65, .06); disc(m, F, TB, u, 7.1, .2, .3, .14, n=10); disc(m, F, TB, u, 7.62, .16, .14, .12, n=7)
    q.flush()
    if inscription and lod == 0: text(m, F, inscription, L / 2, 8.88, .4, B, d=.012, ao=.5, weight=.17, width=L - .9)
    for u, s in caps: pilaster(m, F, u, s)
    return F

def pilaster(m, F, u, s):
    """plain brick corner strip with an Ionic cap in buff terra-cotta"""
    q = Q(m, F); q.box(B, u - .55, u + .55, BASE, 7.75, .12, 0, 'flr'); q.box(TB, u - .62, u + .62, 8.1, 8.25, .24); q.box(TB, u - .55, u + .55, 7.72, 8.1, .17); q.box(ST, u - .62, u + .62, BASE, BASE + .3, .2)
    if m.lod == 0: [disc(m, F, TB, u + k * .55, 7.92, .2, .2, .27, n=10) for k in (-1, 1)]
    q.flush()

def eave(m, ring):
    if m.lod < 2: m.sweep(IR, [(.38, 0), (.55, .02), (.58, .2), (.38, .2)], ring, closed=True, y=TOP - .02)

def portico(m):
    lod = m.lod; F = WallFrame((XF, PZ0), (XF, PZ1)); L = F.L; c = L / 2; hv = 4.0; D = 3.45; FL = .6; CB, CT, E1 = 2.1, 8.3, 9.9
    if lod == 3: m.box(B, XF, -1, PZ0, XE, 14.9, PZ1); return
    # side piers (hollow behind the front), upper wall
    for a, b in ((0, c - hv), (c + hv, L)):
        u = (b - a) / 2; gwall(m, F.P(a, 0)[[0, 2]], F.P(b, 0)[[0, 2]], LO, CT, B, [(0, 9, LO, BASE, ST), (u - .42, u + .42, 7.75, 8.1, TB), (u - .42, u + .42, 4.6, 4.9, TB)], [W(u, .62, 2.7, 4.6, sill=TB, grid=(1, 2)), W(u, .62, 5.9, 7.75, sill=TB, grid=(1, 2))])
    for z, s in ((PZ0, -1), (PZ1, 1)):
        p, r = ((XR, z), (XF, z)) if s < 0 else ((XF, z), (XR, z)); u = 1.8; gwall(m, p, r, LO, TOP + 1.7, B, [(0, 9, LO, BASE, ST), (0, 9, CT, 9.6, TB)], [W(u, .62, 2.7, 4.6, sill=TB, grid=(1, 2)), W(u, .62, 5.9, 7.75, sill=TB, grid=(1, 2)), W(u, .95, 10.75, 11.9, sill=TB, surround=None) if 0 else W(u, .95, 10.75, 11.9, sill=TB)])
        zi = F.P(c + s * hv, 0)[2]; a, b = ((XF, zi), (XF + D, zi)); a, b = (a, b) if s < 0 else (b, a); gwall(m, a, b, -.5, CT, B, [(0, 9, -.5, BASE, ST)])      # inner faces of the porch
    up = [W(u, .95, 10.75, 11.9, sill=None) for u in (1.95, L - 1.95)]; gwall(m, F.p0, F.p1, CT, 14.75, B, [(0, L, CT, 9.6, TB), (0, L, 12.4, 13.0, TB)], up)
    BK = WallFrame(F.P(c - hv, 0, D)[[0, 2]], F.P(c + hv, 0, D)[[0, 2]]); w = 2 * hv; m2 = w / 2; sd = 2.72
    gwall(m, BK.p0, BK.p1, FL - .3, CT, B, [(m2 - .95, m2 + .95, 2.1, 7.4, TB), (0, w, 0, 2.05, ST)], [W(m2 + s * sd, 1.6, FL, 3.35, kind='door', grid=(2, 1), frame=WH, sill=None, rv=.2, lit=.1) for s in (-1, 1)] + [W(m2 + s * sd, 1.45, 5.55, 7.1, grid=(2, 2), rail=False, sill=TB, rv=.18) for s in (-1, 1)] + [W(m2, 1.35, 4.55, 7.1, grid=(2, 3), rail=False, sill=TB, rv=.18)])
    q = Q(m, F); q.box(ST, c - hv - .0, c + hv + .0, LO, FL, .5, -D, 'ft'); q.box(TB, c - hv, c + hv, CT, CT + .1, 0, -D, 'b'); q.box(TB, 0, L, BASE - .02, BASE + .02, .02) if 0 else None
    q.box(TB, -.1, L + .1, CT + .55, CT + .68, .1); q.box(TB, -.4, L + .4, 9.6, 9.75, .38); q.box(TB, -.5, L + .5, 9.75, 10.02, .5); q.box(ST, -.1, c - hv, BASE - .2, BASE, .12); q.box(ST, c + hv, L + .1, BASE - .2, BASE, .12)
    q.box(TB, -.1, L + .1, 12.55, 12.7, .1); q.box(TB, -.35, L + .35, 12.7, 13.0, .35); q.box(TB, -.12, L + .12, 14.6, 14.8, .14); q.box(IR, -.18, L + .18, 14.8, 14.9, .2, -.4)
    for z, s in ((PZ0, -1), (PZ1, 1)):      # the same bands on the two flanks
        G = WallFrame(*(((XR, z), (XF, z)) if s < 0 else ((XF, z), (XR, z)))); g = Q(m, G); [g.box(sl, 0, G.L, a, b, d) for sl, a, b, d in ((TB, 9.6, 9.75, .38), (TB, 9.75, 10.02, .5), (TB, 12.7, 13.0, .35), (TB, 12.4, 12.7, .08), (TB, 14.6, 14.8, .12), (ST, BASE - .2, BASE, .12), (IR, 14.8, 14.9, .18))]; g.flush()
    m.box('roof_flat', XF + .3, 14.2, PZ0 + .3, XR + 4, 14.3, PZ1 - .3, faces='Y'); m.poly(B, [(XF + .35, 14.2, PZ0), (XF + .35, 14.2, PZ1), (XF + .35, 14.75, PZ1), (XF + .35, 14.75, PZ0)], normal=(1, 0, 0))
    if lod < 2:
        q.box(TB, c - 3.75, c + 3.75, 10.5, 12.0, .08); q.box(TB, c - 3.5, c + 3.5, 10.65, 11.85, .14)
        for s in (-1, 1): q.box(TB, c + s * 3.72 - .12, c + s * 3.72 + .12, 10.4, 12.1, .18); [q.box(B, c + s * k - .16, c + s * k + .16, 10.05, 12.4, .1, 0, 'flr') for k in (4.35, 4.95)]
        for u in (1.95, L - 1.95):
            for a, b, e, f in ((u - .72, u + .72, 11.9, 12.1), (u - .72, u + .72, 10.5, 10.75), (u - .72, u - .48, 10.75, 11.9), (u + .48, u + .72, 10.75, 11.9)): q.box(TB, a, b, e, f, .07)
    q.flush(); dentils(m, F, TB, -.1, L + .1, 9.42, 9.6, .02, .26, .3, .15)
    if lod == 0:
        G = WallFrame(F.P(0, 0, -.14)[[0, 2]], F.P(L, 0, -.14)[[0, 2]]); text(m, G, 'COLLEGE OF AGRICULTURE', c, 11.02, .56, B, d=.012, ao=.5, weight=.17, width=6.3)
        for u in (1.5, c, L - 1.5): disc(m, F, TB, u, 13.8, .28, .4, .14, n=12); disc(m, F, TB, u, 13.8, .16, .24, .2, n=9); [disc(m, F, TB, u + a, 13.8 + b, .14, .14, .12, n=7) for a, b in ((-.26, .3), (.26, .3), (-.24, -.32), (.24, -.32), (0, .5))]
    for u in (.6, c - hv - .6, c + hv + .6, L - .6): pilaster(m, F, u, 0) if lod < 2 else None
    for s in (-1, 1):
        u = c + s * 1.42; q = Q(m, F); q.box(ST, u - .62, u + .62, FL - .6, CB, .1, -1.15, 'flrkt'); q.box(ST, u - .7, u + .7, FL - .6, FL + .25, .18, -1.23, 'flrkt'); q.flush(); fcol(m, F, TB, u, -.52, CB, CT, .44, flutes=22)
    if lod == 0:       # surrounds of the porch doors and windows
        q = Q(m, BK)
        for s in (-1, 1):
            u = m2 + s * sd
            for a, b, e, f in ((u - 1.08, u - .8, FL, 3.35), (u + .8, u + 1.08, FL, 3.35), (u - 1.08, u + 1.08, 3.35, 3.72), (u - .98, u - .73, 5.45, 7.1), (u + .73, u + .98, 5.45, 7.1), (u - .98, u + .98, 7.1, 7.32)): q.box(TB, a, b, e, f, .1)
            q.box(TB, u - 1.2, u + 1.2, 3.72, 3.95, .3); disc(m, BK, TB, u, 4.05, .16, .2, .2, n=7)
        q.box(TB, m2 - .8, m2 + .8, 2.35, 4.2, .06); q.box(TB, m2 - .95, m2 + .95, 7.1, 7.32, .1)
        for u, w2 in ((m2 - sd, 1.2), (m2, 1.15), (m2 + sd, 1.2)):
            q.box(TB, u - w2, u + w2, 7.32, 7.48, .28); q.box('interior' if 0 else TB, u - .1, u + .1, 7.5, 7.7, .14)
            for k in (-1, 1): a = [BK.P(u + k * w2, 7.48, -.28), BK.P(u, 7.98, -.28), BK.P(u, 7.82, -.28), BK.P(u + k * (w2 - .35), 7.48, -.28)]; q.raw(TB, a, BK.n); q.raw(TB, [a[0], a[1], BK.P(u, 7.98, 0), BK.P(u + k * w2, 7.48, 0)], (0, 1, 0)); q.raw(TB, [a[3], a[2], BK.P(u, 7.82, 0), BK.P(u + k * (w2 - .35), 7.48, 0)], (0, -1, 0))
        for k in range(3): q.box(TB, m2 + (k - 1) * 2.72 - .12 + 1.36 * 0, m2 + (k - 1) * 2.72 + .12, 8.05, CT, D - .1, 0, 'flrb')
        for s in (-1, 1): p = BK.P(m2 + s * 2.72, 7.7, -1.7); m.lathe('lamp', [(0, 7.5), (.16, 7.6), (.16, 7.75), (0, 7.8)], centre=(p[0], 0, p[2]), segs=8); m.beam(IR, (p[0], 7.75, p[2]), (p[0], 8.3, p[2]), .04)
        q.flush()
    nst, gs = T.stairs(m, F, ST, c - hv - .1, c + hv + .1, FL, .33, d0=1.4)
    if lod == 0:
        for s in (-1, 1):
            u = c + s * (hv - .5); a, b = F.P(u, FL + .95, -1.5), F.P(u, gs + .95, -1.45 - .33 * nst); m.beam(IR, a, b, .06); [m.beam(IR, x, x - np.array([0, .95, 0]), .06) for x in (a, (a + b) / 2, b)]; m.beam(IR, a - np.array([0, .6, 0]), b - np.array([0, .6, 0]), .04)

def main_block(m):
    lod = m.lod; r3 = lambda L: [grp(L / 2 - 3.05, 3), grp(L / 2 + 3.05, 3)]; r4 = lambda L: [grp(L / 2 - 3.85, 4), grp(L / 2 + 3.85, 4)]; e = .62
    front(m, (XP, ZN0), (XP, ZN1), r3(13.6), caps=[(e, 0), (13.6 - e, 0)]); front(m, (XP, ZS0), (XP, ZS1), r3(13.1), caps=[(e, 0), (13.1 - e, 0)])
    front(m, (XR, ZN1), (XR, PZ0), r4(16.2), 'INDUSTRIAL EDUCATION PREPARES THE WAY FOR A MILLENIUM OF LABOR - TURNER'); front(m, (XR, PZ1), (XR, ZS0), r4(15.5), 'THE WEALTH OF ILLINOIS IS IN HER SOIL AND HER STRENGTH LIES IN ITS INTELLIGENT DEVELOPMENT - DRAPER')
    for z, p0, p1 in ((ZN1, (XP, ZN1), (XR, ZN1)), (ZS0, (XR, ZS0), (XP, ZS0))): front(m, p0, p1, [])
    L = XE - XP; three = [grp(L * .19, 3), grp(L * .5, 3), grp(L * .81, 3)]; front(m, (XE, ZN0), (XP, ZN0), three, caps=[(e, 0), (L - e, 0)]); front(m, (XP, ZS1), (XE, ZS1), three, caps=[(e, 0), (L - e, 0)])
    for a, b in ((ZS1, PZ1), (PZ0, ZN0)): L = a - b; front(m, (XE, a), (XE, b), [grp(L * (k + .5) / 4, 3) for k in range(4)], basement=False)
    X2 = 7.0; Lc = PZ1 - PZ0
    for z, p0, p1 in ((PZ0, (X2, PZ0), (XE, PZ0)), (PZ1, (XE, PZ1), (X2, PZ1)), (0, (X2, PZ1), (X2, PZ0))): front(m, p0, p1, [grp(np.linalg.norm(np.subtract(p0, p1)) / 2, 3)], basement=False)
    f = IR if lod < 2 else None; kw = dict(over=.5, thick=.12, fascia=f)
    gable_roof(m, SL, XR, XE, ZN0 + 3, ZS1 - 3, TOP, 16.7, **kw, hip=(7, 7)); [gable_roof(m, SL, XP, XE, a, b, TOP, 16.7, axis='x', **kw, hip=(6.8, 6.8)) for a, b in ((ZN0, ZN1), (ZS0, ZS1))]; gable_roof(m, SL, XR - 1, X2, PZ0, PZ1, TOP + .1, 17.8, axis='x', **kw, hip=(7.4, 7.4))
    for x, z in ((-11.5, -24.6), (-13.4, 30.2)): stack(m, B, x, z, 14.5, 18.7, 1.5, .95, TB)
    if lod < 2: m.box('roof_flat', -16.5, 16.2, -17.5, -13.9, 17.6, -15.9, faces='xXzZY'); m.lathe('limestone', [(.35, 16), (.35, 18.1), (.5, 18.1), (.5, 18.4), (0, 18.5)], centre=(-12.6, 0, 11.6), segs=8)
    if lod == 0:
        for x, z in ((XR - .14, ZN1 + .3), (XR - .14, PZ0 - .3), (XR - .14, PZ1 + .3), (XR - .14, ZS0 - .3)): m.box(IR, x - .08, 0, z - .08, x + .08, 12.7, z + .08); m.box(IR, x - .2, 12.1, z - .2, x + .16, 12.7, z + .2)

def wings(m):
    """rear wings: two storeys on a stone base under slate; heights from lidar, windows regular (no public photograph of these sides seen)"""
    lod = m.lod; rows = ((2.0, 4.3), (5.9, 8.1)); f = WH if lod < 2 else None
    for x0, x1, z0, z1, ye, yr, sides in ((7.4, 22.6, -58.1, -17.7, 9.7, 13.2, 'EWS'), (7.9, 22.5, 24.0, 59.9, 9.7, 13.2, 'EWNS'), (21.8, 35.4, -15.6, 20.1, 10.1, 13.6, 'EWNS')):
        r = rect_ring(x0, z0, x1, z1)
        for i in range(4):
            s, L = side(r, i)
            if s == 'N' and z0 < -50: gwall(m, r[i], r[(i + 1) % 4], LO, ye, B); continue
            n = max(2, int((L - 2) / 2.9)); us = np.linspace(2.0, L - 2.0, n) if L > 20 else np.linspace(2.4, L - 2.4, 4); F = gwall(m, r[i], r[(i + 1) % 4], LO, ye, B, [(0, L, LO, 1.3, ST)] if lod < 3 else (), [W(u, 1.2, a, b, head='seg' if a < 3 else 'rect', grid=(2, 2), sill=TB) for u in us for a, b in rows] if lod == 0 else [W(u, 1.2, a, b, frame='glass', fw=0) for u in us for a, b in rows] if lod == 1 else [W(u, 1.4, a, b) for u in us[::3] for a, b in rows], big=6)
            if lod < 2: q = Q(m, F); q.box(TB, 0, L, 5.1, 5.35, .07); q.box(TB, 0, L, ye - .55, ye - .1, .2, 0, 'fb'); q.flush()
        gable_roof(m, SL, x0, x1, z0, z1, ye, yr, over=.55, hip=(6.5, 6.5), fascia=f, thick=.14)
    for x0, z0, x1, z1, y in ((XE, -21.8, 7.4, -8.6, 5.2), (XE, 14.8, 7.9, 25.9, 5.1), (7.0, -17.7, 21.8, 24.0, 5.6), (22.6, -24.6, 31.0, -15.6, 4.3), (13.9, 15.2, 22.0, 24.2, 9.5)):
        m.box(B, x0, LO, z0, x1, y, z1, faces='xXzZY', slots={'Y': 'roof_flat'})
        if lod < 2: m.sweep(TB, rect_section(-.2, .08, 0, .3), rect_ring(x0, z0, x1, z1), closed=True, y=y - .1)
    if lod == 0: F = gwall(m, (31.05, -15.6), (31.05, -24.6), LO, 4.2, B, (), [W(4.5, 2.0, .2, 2.6, kind='door', grid=(2, 1), frame=WH, sill=None, lit=.1), W(1.6, 1.2, 1.2, 3.0, sill=TB), W(7.4, 1.2, 1.2, 3.0, sill=TB)])

def build(lod):
    m = Model('davenport', lod=lod, seed=11)
    with m.part('main'): main_block(m)
    with m.part('portico'): portico(m)
    with m.part('wings'): wings(m)
    return m

if __name__ == '__main__':
    info = site.info(); A = np.array(site.anchor); c = (PZ0 + PZ1) / 2; w = lambda pts: [round(float(v), 2) for p in pts for v in np.array(p) + A]
    ring = ccw(site.local(site.ring)); info['collideLines'] = [w([(XF, c + s * 4.1), (XF - 1.2, c + s * 4.1)]) for s in (-1, 1)]
    fl = [{'pos': [XF + 1.2, 7.4, c + s * 2.7], 'aim': [XF + 3.4, 1.0, c + s * 1.6], 'power': .8, 'cone': 75} for s in (-1, 1)] + [{'pos': [XF - 5.5, .8, c + s * 3], 'aim': [XF, 10.5, c + s * 2.5], 'power': .5, 'cone': 42} for s in (-1, 1)]
    finish('davenport', build, info, dict(name='Davenport Hall', lod=[110, 360, 3500], skip=['Davenport Hall'], flood=fl, views=((250, 20), (290, 25), (70, 30), (200, 55))), '--dry' not in sys.argv)
