"""Huff Hall, the Armory, Illinois Terminal and Japan House: modelled buildings in place of the lidar-grid versions of src/landmarks/venue_*.ts (holes in the roof, cut windows).

  .venv/bin/python tools/hero/brick3.py [huff] [armory] [terminal] [japan] [--export]

Truth from data: outlines (public/data/venues.json, OSM), ground, USGS lidar roof heights read at 1 m (profiles below are those readings).
Architecture from public photographs on Wikimedia Commons, looked at on 2026-12-22, none stored:
  Armory    Armory University of Illinois at Urbana-Champaign from north.jpg / from east.jpg, Armory University if Illinois at Urbana-Champaign from west.jpg:
            a brick arcade one tall storey high all round (round-headed windows, stone impost band, keystones, stone cornice), corner blocks, and the vaulted
            drill hall behind it with a broad cream arch at each end and a glazed screen between upright fins under it.
  Huff      Huff Hall.jpg (the west, Fourth Street front): red brick, two end pavilions with slate gables and big chimneys, a slate slope with dormers between
            them, tall round-headed windows, a limestone portal.
  Terminal  Illinois Terminal Champaign Illinois.jpg, Illinois Terminal 2005.jpg, Champaign Illinois 20080301 4108.jpg, Amtrak 517 ...jpg: cream stone ground
            floor, brick above with tall round-headed windows in groups, a stone entrance bay with a clock, a glazed top storey between cream piers, a pale metal hip roof.
NOT confirmed, kept plain and regular: the north, south and east walls of Huff Hall, the south side of the Armory, the vault covering, the exact count of windows per wall.
"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

STONE = 'limestone'

def glassy(m, lod, slot, p0, p1, y0, y1, ops=(), thick=0.45):
    """wall() for the near level, plain panes for the middle level, flat panes on a closed wall for the far level."""
    import copy
    if np.linalg.norm(np.subtract(p1, p0)) < .05: return None
    if lod == 0: return m.wall(slot, p0, p1, y0, y1, thick, ops)
    if lod == 1:
        o2 = []
        for o in ops: o = copy.copy(o); o.grid = (1, 1); o.frame = 0; o.surround = None; o.keystone = None; o.sill_slot = None; o2.append(o)
        return m.wall(slot, p0, p1, y0, y1, thick, o2, arc_n=5)
    F = WallFrame(p0, p1, y0); m.poly(slot, F.P(np.array([0, F.L, F.L, 0]), np.array([y0, y0, y1, y1])), normal=F.n)
    for o in ops:
        r = o.outline(4); m.poly('glass' if o.fill != 'door' else 'wood_dark', F.P(r[:, 0], r[:, 1], -.06), normal=F.n, lit=float(m.rng.random()))
    return F

def row(L, pitch, margin, make, skip=()):
    """evenly spaced openings on a wall of length L; skip = (from, to) stretches kept free"""
    n = int((L - 2 * margin) / pitch) + 1
    if n < 1 or L < 2 * margin: return []
    us = [L / 2] if n == 1 else list(np.linspace(L / 2 - (n - 1) * pitch / 2, L / 2 + (n - 1) * pitch / 2, n))
    return [o for u in us if not any(a < u < b for a, b in skip) for o in make(u)]

def block(m, lod, slot, x0, z0, x1, z1, y0, y1, ops=None, cap='roof_flat', trim=STONE):
    """rectangular block with a stone cornice and a flat roof"""
    r = ccw([(x0, z0), (x1, z0), (x1, z1), (x0, z1)])
    for i in range(4): glassy(m, lod, slot, r[i], r[(i + 1) % 4], y0, y1, (ops or {}).get(i, ()), .3)
    m.poly(cap, [(p[0], y1 - .3, p[1]) for p in r], normal=(0, 1, 0))
    if lod < 2: m.sweep(trim, rect_section(-.3, .3, -.75, .05), r, closed=True, y=y1)

# ------------------------------------------------------------------ Armory
VAULT = [(0, 29.4), (5, 29.0), (9, 28.4), (13, 27.4), (17, 25.9), (21, 23.9), (25, 21.2), (27, 19.4), (29, 17.3), (31, 14.6), (33.2, 11.6)]   # half width from the ridge (z = 565.2), height: lidar
def armory(lod):
    site = Site('armory'); ax, az = site.anchor; m = Model('armory', lod=lod, seed=5); ring = ccw(site.local(site.ring)); B = 'brick_red_deep'; CR = 'stone_cream'; n = len(ring)
    X = lambda x: x - ax; Z = lambda z: z - az
    def arch(u): return [window(u, 2.1, 3.7, sill=1.25, head='round', grid=(3, 4), frame=.09, sash=.05, reveal=.32, sill_slot=STONE, surround=(.24, .04, STONE) if False else None, keystone=(.42, .75, .1, STONE))]
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]; L = float(np.linalg.norm(b - a)); long_ = L > 30; ops = []
        if long_:
            ops = row(L, 4.35, 2.4, arch, [(L / 2 - 3, L / 2 + 3)]) + [door(L / 2, 2.6, 4.6, head='round', leaves=2, door_slot='steel', keystone=(.42, .75, .1, STONE))]
        elif L > 8: ops = row(L, 4.35, 2.0, arch)
        glassy(m, lod, B, a, b, -.9, 7.0, ops)
        if lod == 0 and L > 8:      # stone impost band between the arches and brick piers' plinth
            F = WallFrame(a, b); us = sorted((o.u - o.w / 2 - .05, o.u + o.w / 2 + .05) for o in ops); cur = 0.0
            for q0, q1 in us + [(L, L)]:
                if q0 - cur > .12: m.relief(STONE, F, [(cur, 3.72), (q0, 3.72), (q0, 3.98), (cur, 3.98)], .05)
                cur = q1
    m.sweep(STONE, rect_section(-.3, .38, 0, .32) if lod else [(-.3, 0), (.12, 0), (.2, .12), (.42, .2), (.42, .36), (-.3, .36)], ring, closed=True, y=6.7)
    m.sweep('stone_dark', rect_section(-.35, .1, 0, .75), ring, closed=True, y=7.0)     # parapet
    if lod < 2: m.sweep(STONE, rect_section(-.02, .1, -.9, .55), ring, closed=True, y=0)
    m.poly('roof_flat', [(p[0], 7.35, p[1]) for p in ring], normal=(0, 1, 0))
    for x0, z0, x1, z1 in ((-370.6, 527.4, -359.4, 534.6), (-246.4, 527.4, -234, 534), (-370.6, 596, -359.4, 605.4), (-246.4, 595, -233.6, 603.4), (-309.4, 525.4, -294.4, 534.6), (-309.4, 596, -294.4, 606.4)):
        o = [window(u, 1.0, 1.7, sill=8.9, grid=(2, 3), sill_slot=STONE) for u in (2.6, 5.6, 8.6)]
        block(m, lod, B, X(x0), Z(z0), X(x1), Z(z1), 7.2, 12.1, {i: [q for q in o if q.u < (min(x1 - x0, z1 - z0) - 1)] for i in range(4)} if lod < 2 else None)
    # vault
    pr = [(-d, y) for d, y in VAULT[::-1]] + VAULT[1:]; zc = 565.2; xa, xb = -363.6, -242.4
    if lod == 2: pr = pr[::2]
    for (d0, y0), (d1, y1) in zip(pr, pr[1:]):
        nx = 6 if lod == 0 else 1
        for k in range(nx):
            s0, s1 = xa + (xb - xa) * k / nx, xa + (xb - xa) * (k + 1) / nx
            m.poly('roof_flat', [(X(s0), y0, Z(zc + d0)), (X(s1), y0, Z(zc + d0)), (X(s1), y1, Z(zc + d1)), (X(s0), y1, Z(zc + d1))], normal=(0, 1, (d0 + d1) * .02))
    for s in (-1, 1): m.poly(CR, [(X(xa), 7.2, Z(zc + s * 33.2)), (X(xb), 7.2, Z(zc + s * 33.2)), (X(xb), 11.6, Z(zc + s * 33.2)), (X(xa), 11.6, Z(zc + s * 33.2))], normal=(0, 0, s))
    m.box('roof_flat', X(xa), 29.0, Z(zc - 1.7), X(xb), 30.4, Z(zc + 1.7))       # ridge ventilator (lidar: 1 m above the vault)
    # the two arched end walls
    for xf, xi, sgn, edge in ((-368.8, xa, -1, 'steel'), (-237.6, xb, 1, 'copper')):
        p0, p1 = ((X(xf), Z(zc - 36)), (X(xf), Z(zc + 36))) if sgn < 0 else ((X(xf), Z(zc + 36)), (X(xf), Z(zc - 36))); F = WallFrame(p0, p1)
        top = [(36 + d, y + .75) for d, y in pr]; out = [(36 - 33.2, 7.2), (36 + 33.2, 7.2)] + top[::-1]
        hw, y0, rise = 25.6, 9.9, 14.4; R = (rise ** 2 + hw ** 2) / (2 * rise); yin = lambda d: y0 + rise - R + math.sqrt(max(0, R * R - d * d))
        k = 28 if lod == 0 else 14 if lod == 1 else 7; inn = [(36 - hw, y0), (36 + hw, y0)] + [(36 + d, yin(d)) for d in np.linspace(hw, -hw, k + 1)[1:-1]]; inn = np.array(inn); out = np.array(out); dep = 2.3
        m.poly(CR, F.P(out[:, 0], out[:, 1]), holes=[F.P(inn[::-1, 0], inn[::-1, 1])], normal=F.n)
        for i in range(len(inn)):
            a, b = inn[i], inn[(i + 1) % len(inn)]; q = [F.P(*a, 0), F.P(*b, 0), F.P(*b, dep), F.P(*a, dep)]; m.poly(CR, q, normal=F.P(36, 14, dep / 2) - np.mean(q, 0))
        m.poly(CR, F.P(inn[:, 0], inn[:, 1], dep), normal=F.n)
        nb = 11; edges = np.linspace(-hw + 1.2, hw - 1.2, nb + 1)
        for a, b in zip(edges, edges[1:]):
            a, b = a + .45, b - .45; t = np.linspace(b, a, 5); pts = [(36 + a, 12.4), (36 + b, 12.4)] + [(36 + d, yin(d) - .35) for d in t]
            if min(p[1] for p in pts[2:]) < 13.2: continue
            pts = np.array(pts); m.poly('glass', F.P(pts[:, 0], pts[:, 1], dep - .06), normal=F.n, lit=float(m.rng.random()))
            if lod == 0:
                for j in range(1, 4): u = 36 + a + (b - a) * j / 4; m.poly('wood_white', F.P(np.array([u - .05, u + .05, u + .05, u - .05]), np.array([12.4, 12.4, yin(u - 36) - .4, yin(u - 36) - .4]), dep - .12), normal=F.n)
                v = 14.0
                while v < yin(max(abs(a), abs(b))) - .8: m.poly('wood_white', F.P(np.array([36 + a, 36 + b, 36 + b, 36 + a]), np.array([v - .05, v - .05, v + .05, v + .05]), dep - .13), normal=F.n); v += 1.5
        for e in edges:
            y = yin(e) - .02
            if y > 12.5 and lod < 2: q = F.P(36 + e, 0, dep); s = .28; m.box(CR, q[0] - (1.5 if sgn > 0 else 0) if False else min(q[0], q[0] + sgn * 1.7), y0, q[2] - s, max(q[0], q[0] + sgn * 1.7), y - .1, q[2] + s)
        # thickness of the arch: top strip, metal edge, back face above the vault
        for (u0, v0), (u1, v1) in zip(top, top[1:]):
            m.poly('roof_flat', [F.P(u0, v0, 0), F.P(u1, v1, 0), F.P(u1, v1, 5.2), F.P(u0, v0, 5.2)], normal=(0, 1, 0)); m.poly(CR, [F.P(u0, v0 - 1.4, 5.2), F.P(u1, v1 - 1.4, 5.2), F.P(u1, v1, 5.2), F.P(u0, v0, 5.2)], normal=-F.n)
            if lod < 2: m.poly(edge, [F.P(u0, v0 - .5, -.12), F.P(u1, v1 - .5, -.12), F.P(u1, v1 + .06, -.12), F.P(u0, v0 + .06, -.12)], normal=F.n); m.poly(edge, [F.P(u0, v0 + .06, -.12), F.P(u1, v1 + .06, -.12), F.P(u1, v1 + .06, .4), F.P(u0, v0 + .06, .4)], normal=(0, 1, 0)); m.poly(edge, [F.P(u0, v0 - .5, -.12), F.P(u1, v1 - .5, -.12), F.P(u1, v1 - .5, 0), F.P(u0, v0 - .5, 0)], normal=(0, -1, 0))
        for u in (36 - 33.2, 36 + 33.2): m.poly(CR, [F.P(u, 7.2, 0), F.P(u, 7.2, 5.2), F.P(u, 12.35, 5.2), F.P(u, 12.35, 0)], normal=F.t * (1 if u > 36 else -1))
    return m, site

# ------------------------------------------------------------------ Huff Hall
GYM = [(-401.4, 12.5), (-393, 18.4), (-385, 19.0), (-377, 19.6), (-371.5, 20.0), (-365, 19.7), (-357, 19.0), (-349, 18.5), (-347.4, 18.3), (-341.8, 13.4)]    # lidar across the hall
def huff(lod):
    site = Site('huff'); ax, az = site.anchor; m = Model('huff', lod=lod, seed=8); ring = ccw(site.local(site.ring)); n = len(ring); B = 'brick_red_deep'; EV = 12.5
    X = lambda x: x - ax; Z = lambda z: z - az
    rect = dict(grid=(3, 4), frame=.08, sash=.04, sill_slot=STONE, keystone=None)
    tall = lambda u: [window(u, 2.3, 4.6, sill=4.2, head='round', grid=(4, 5), frame=.1, sash=.05, sill_slot=STONE, keystone=(.4, .6, .09, STONE)), window(u, 1.5, 1.6, sill=1.2, grid=(2, 2), frame=.08, sill_slot=STONE)]
    two = lambda u: [window(u, 1.4, 2.3, sill=1.5, **rect), window(u, 1.4, 2.3, sill=6.2, **rect)]
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]; L = float(np.linalg.norm(b - a)); d = (b - a) / L; ops = []; west = a[0] < X(-398) and b[0] < X(-398); east = a[0] > X(-345) and b[0] > X(-345)
        if L > 40 and (west or east):
            ops = row(L, 5.7, 3.2, tall, [(L / 2 - 5.4, L / 2 + 5.4)] if west else [])
            if west: ops += [door(L / 2, 2.7, 4.4, head='round', leaves=2), door(L / 2 - 4.2, 1.5, 2.7), door(L / 2 + 4.2, 1.5, 2.7), window(L / 2 + 4.2, 1.7, 1.7, sill=6.2, head='circle', grid=(2, 2), surround=(.3, .06, STONE)), window(L / 2 - 4.2, 1.7, 1.7, sill=6.2, head='circle', grid=(2, 2), surround=(.3, .06, STONE))]
        elif L > 14 and (west or east): ops = row(L, 4.6, 2.6, two) + [window(L / 2, 3.6, 2.1, sill=9.6, head='round', grid=(4, 1), frame=.1)]
        elif L > 9: ops = row(L, 4.6, 2.6, two)
        F = glassy(m, lod, B, a, b, -.9, EV, ops)
        if west and L > 40 and lod < 2:       # limestone portal with a carved panel above the door
            c = L / 2; o = ops[-5].outline(10)
            m.relief(STONE, F, [(c - 2.6, 0), (c - 1.36, 0)] + [tuple(p) for p in o[2:][::-1]] + [(c + 1.36, 0), (c + 2.6, 0), (c + 2.6, 6.0), (c - 2.6, 6.0)] if False else [(c - 2.7, 5.0), (c + 2.7, 5.0), (c + 2.7, 6.1), (c - 2.7, 6.1)], .3)
            for s in (-1, 1): m.relief(STONE, F, [(c + s * 2.05 - .65, -.3), (c + s * 2.05 + .65, -.3), (c + s * 2.05 + .65, 5.0), (c + s * 2.05 - .65, 5.0)], .22)
            m.relief(STONE, F, [(c - 1.7, 6.1), (c + 1.7, 6.1), (c + 1.7, 9.6), (c + 1.1, 10.3), (c, 10.9), (c - 1.1, 10.3), (c - 1.7, 9.6)], .16); m.relief(STONE, F, [(c - 1.0, 6.9), (c + 1.0, 6.9), (c + 1.0, 9.0), (c - 1.0, 9.0)], .24)
            for u in [q.u for q in ops if q.h == 4.6]: m.relief(STONE, F, [(u - .75, 9.7), (u + .75, 9.7), (u + .75, 10.5), (u - .75, 10.5)], .05)
    m.sweep(STONE, rect_section(-.3, .32, -.45, .05), ring, closed=True, y=EV)
    if lod < 2: m.sweep(STONE, rect_section(-.02, .09, -.9, .7), ring, closed=True, y=0)
    # hall roof: slate slopes at the sides (the west one carries the dormers), low vault between; ends closed in brick behind the pavilions
    z0, z1 = Z(664.6), Z(727.6)
    for (xa, ya), (xb, yb) in zip(GYM, GYM[1:]): m.poly('slate_grey' if abs(yb - ya) > 3 else 'roof_flat', [(X(xa), ya, z0), (X(xb), yb, z0), (X(xb), yb, z1), (X(xa), ya, z1)], normal=(0, 1, 0))
    for z, s in ((z0, -1), (z1, 1)): m.poly(B, [(X(GYM[0][0]), 11.5, z)] + [(X(x), y, z) for x, y in GYM] + [(X(GYM[-1][0]), 11.5, z)], normal=(0, 0, s))
    m.box('roof_flat', X(-371.4), 19.6, z0 + 9, X(-368.2), 21.5, z1 - 9)
    if lod < 2:
        for k in range(8):
            z = Z(696.6) + (k - 3.5) * 6.4
            for xf, yaw in ((-398.9, -90), (-343.9, 90)):
                m.dormer('wood_white', 'slate_grey', X(xf), z, 14.1, yaw, w=2.0, wall_h=1.75, depth=2.4, pitch=16, op=window(0, 1.35, 1.2, sill=14.4, head='seg', grid=(3, 3), frame=.06, sash=.03) if lod == 0 else window(0, 1.35, 1.2, sill=14.4, grid=(1, 1), frame=0))
    # end pavilions: slate gables to west and east, a higher middle part, two chimneys each
    for zc, wd, zs in ((660.2, 16.6, -1), (732.6, 16.8, 1)):
        m.roof_gable('slate_grey', (X(-371.9), Z(zc)), 61.0, wd, 0, EV, rise=8.6, overhang=.35, gable_overhang=.35, gable_slot=B, fascia_slot=STONE)
        yr = 11.2; zq0, zq1 = zc - wd / 2 - (0.12 if zs < 0 else 0), zc + wd / 2 + (1.7 if zs > 0 else 0)
        r = ccw([(X(-385.5), Z(zq0)), (X(-358.5), Z(zq0)), (X(-358.5), Z(zq1)), (X(-385.5), Z(zq1))])
        for i in range(4): glassy(m, lod, B, r[i], r[(i + 1) % 4], 11.5, 15.2, row(27.0, 4.5, 2.6, lambda u: [window(u, 1.3, 1.5, sill=13.0, grid=(2, 2))]) if abs(r[i][1] - r[(i + 1) % 4][1]) < .1 else (), .3)
        m.roof_gable('slate_grey', (X(-372), Z((zq0 + zq1) / 2)), 27, zq1 - zq0, 0, 15.2, rise=8.6, overhang=.35, gable_overhang=.3, gable_slot=B, fascia_slot=STONE)
        for xc in (-389.4, -353.4):
            m.box(B, X(xc) - 1.4, 12, Z(zc) - 2.3, X(xc) + 1.4, 26.6, Z(zc) + 2.3); m.box(STONE, X(xc) - 1.5, 26.6, Z(zc) - 2.4, X(xc) + 1.5, 26.9, Z(zc) + 2.4); m.box(B, X(xc) - 1.4, 26.9, Z(zc) - 2.3, X(xc) + 1.4, 27.6, Z(zc) + 2.3)
            if lod < 2: m.box(STONE, X(xc) - 1.46, 23.4, Z(zc) - 2.36, X(xc) + 1.46, 23.65, Z(zc) + 2.36)
    return m, site

# ------------------------------------------------------------------ Illinois Terminal
def terminal(lod):
    site = Site('terminal'); m = Model('terminal', lod=lod, seed=3); ring = ccw(site.local(site.ring)); n = len(ring); B = 'brick_red_deep'; S = 'limestone_pale'
    shop = lambda u, w=3.0: window(u, w, 2.5, sill=.9, grid=(3, 2), frame=.08, sash=.06, frame_slot='steel')
    arch = lambda u: window(u, 2.9, 6.3, sill=5.3, head='round', grid=(3, 6), frame=.12, sash=.06, frame_slot='steel', reveal=.35, surround=(.3, .07, S), sill_slot=S)
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]; L = float(np.linalg.norm(b - a)); F = WallFrame(a, b); lo, hi, top = [], [], []; bay = None; west = L > 50
        if west:
            bay = (L / 2 - 4.6, L / 2 + 4.6); us = [L / 2 + s * (7.6 + 4.05 * k) for s in (-1, 1) for k in range(4)] + [L / 2 + s * 24.4 for s in ()]
            lo = [shop(u) for u in us] + [door(L / 2 + d, 1.8, 2.7, leaves=2, door_slot='steel') for d in (-2.4, 0, 2.4)]; hi = [arch(u) for u in us]
        elif L > 30: us = [L / 2 + (k - 4) * 4.5 for k in range(9)]; lo = [shop(u) for u in us]; hi = [arch(u) for u in us]
        elif L > 9: us = [L / 2 + (k - 1) * 3.9 for k in range(3)]; lo = [shop(u, 2.6) for u in us]; hi = [arch(u) for u in us]
        top = row(L, 4.9 if L > 20 else 4.2, 2.4 if L > 9 else 1.9, lambda u: [window(u, min(4.3 if L > 20 else 3.7, L - 1), 1.9, sill=13.45, grid=(4, 1), frame=.07, frame_slot='steel', reveal=.4)])
        glassy(m, lod, S, a, b, -.9, 4.4, lo); 
        if bay:
            q = lambda u: tuple(np.asarray(a) + (np.asarray(b) - a) / L * u)
            sh = lambda ops, u0, u1: [(setattr(o, 'u', o.u - u0), o)[1] for o in ops if u0 < o.u < u1]
            glassy(m, lod, B, a, q(bay[0]), 4.4, 12.3, sh(hi, 0, bay[0])); glassy(m, lod, B, q(bay[1]), b, 4.4, 12.3, sh(hi, bay[1], L))
            f = F.P(np.array([bay[0], bay[1]]), 0., -.45); p0, p1 = (f[0][0], f[0][2]), (f[1][0], f[1][2])
            G = glassy(m, lod, S, p0, p1, 4.4, 12.3, [window(4.6, 5.0, 6.6, sill=4.95, head='round', grid=(5, 6), frame=.14, sash=.06, frame_slot='steel', reveal=.5, surround=(.4, .1, S))], .9)
            if lod < 2:
                t = np.linspace(0, 2 * math.pi, 25)[:-1]; m.relief(S, G, np.array([(4.6 + .8 * math.cos(k), 9.0 + .8 * math.sin(k)) for k in t]), .1, d0=.36)
                for w_, h_, an in ((.07, .5, .9), (.05, .66, -1.1)): c, s = math.cos(an), math.sin(an); m.relief('steel', G, np.array([(4.6 - w_ * s, 9 - w_ * c * -1), (4.6 + w_ * s, 9 - w_ * c), (4.6 + h_ * c + w_ * s, 9 + h_ * s - w_ * c), (4.6 + h_ * c - w_ * s, 9 + h_ * s + w_ * c)])[::1], .04, d0=.26)
                g = [F.P(bay[0] - 1.4, 3.45, -.05), F.P(bay[1] + 1.4, 3.45, -.05), F.P(bay[1] + 1.4, 3.45, -5.2), F.P(bay[0] - 1.4, 3.45, -5.2)]; m.prism(S, [(p[0], p[2]) for p in g], 3.45, 4.2)      # entrance canopy on four posts
                for u in (bay[0] - .9, L / 2 - 2.2, L / 2 + 2.2, bay[1] + .9): c = F.P(u, 0, -4.7); m.box(S, c[0] - .28, -.6, c[2] - .28, c[0] + .28, 3.45, c[2] + .28)
        else: glassy(m, lod, B, a, b, 4.4, 12.3, hi)
        glassy(m, lod, S, a, b, 12.3, 15.9, top)
    m.sweep(S, rect_section(-.3, .16, -.2, .2), ring, closed=True, y=4.4); m.sweep(S, [(-.3, 0), (.15, 0), (.5, .35), (.5, .6), (-.3, .6)], ring, closed=True, y=12.3)
    m.prism(S, offset_ring(ring, 1.05), 15.9, 16.5)
    from shapely.geometry import MultiPoint
    hull = np.array(MultiPoint([tuple(p) for p in offset_ring(ring, .85)]).convex_hull.simplify(.4).exterior.coords)[:-1]
    m.roof_hip('concrete', hull, 16.5, pitch=19.5, overhang=0, thick=.05)
    return m, site

# ------------------------------------------------------------------ Japan House
def japan(lod):
    """Only the outline and the roof are known (lidar: eaves 3 m, one ridge at 7 m along the long axis, hipped ends). No openly licensed photograph was found: the walls are plain
    pale panels with dark frames, a guess kept as quiet as possible."""
    site = Site('Japan House'); m = Model('japan', lod=lod, seed=2); o = site.obb(); c = np.array(o['centre']) - np.array(site.anchor); a = math.radians(o['yaw']); A = np.array([math.cos(a), -math.sin(a)]); W = np.array([math.sin(a), math.cos(a)])
    rect = lambda hl, hw: ccw([c + A * hl + W * hw, c + A * hl - W * hw, c - A * hl - W * hw, c - A * hl + W * hw]); r = rect(12.6, 6.3)
    for i in range(4):
        p, q = r[i], r[(i + 1) % 4]; L = float(np.linalg.norm(q - p))
        glassy(m, lod, 'stone_cream', p, q, .3, 3.3, row(L, 3.1, 1.9, lambda u: [window(u, 2.3, 2.0, sill=.75, grid=(3, 3), frame=.09, sash=.04, frame_slot='wood_dark', reveal=.15)]), .3)
    m.prism('stone_dark', rect(13.0, 6.7), -.8, .42)
    m.roof_hip('slate_grey', rect(12.9, 6.6), 3.3, pitch=27.5, overhang=1.1, thick=.18, fascia_slot='wood_dark')
    return m, site

SKIP = dict(japan='Japan House', armory='Armory', huff='Huff Hall', terminal='Illinois Terminal')
def dim_glass(m):
    """night panes: keep which rooms are lit, pin the strength to a dim warm interior (see virginia.py)"""
    for c in m.chunks:
        if c.slot != 'glass': continue
        on = c.L < .34; pick = np.array([28, 56, 84])[(np.floor(c.P[:, 0] * .4 + c.P[:, 2] * .4).astype(int)) % 3] / 255.0; c.L = np.where(on, pick, c.L)

if __name__ == '__main__':
    for slug, fn in (('armory', armory), ('huff', huff), ('terminal', terminal), ('japan', japan)):
        if not any(a == slug for a in sys.argv) and any(a in SKIP for a in sys.argv): continue
        m, site = fn(0); print(slug, 'near', m.tris()); check(m)
        if '--export' in sys.argv:
            bake_ao(m, max_edge=3.0); dim_glass(m); mid, _ = fn(1); bake_ao(mid, max_edge=8.0); dim_glass(mid); far, _ = fn(2); bake_ao(far, max_edge=30.0); dim_glass(far); print('mid', mid.tris(), 'far', far.tris())
            if mid.tris() > LIMITS[1]: mid = simplify(mid, LIMITS[1] * .93, name=slug + '-mid')
            if far.tris() > LIMITS[2]: far = simplify(far, LIMITS[2] * .93, lock_border=False, crease=60, name=slug + '-far')
            export(slug, levels(m, mid=mid, far=far, shadow=simplify(far, LIMITS[3] * .9, lock_border=False, crease=90, name=slug + '-shadow'), bake=False), info=site.info())
            d = site.info(); d['model'] = slug + '.bin'; d['name'] = SKIP[slug]; d['skip'] = [SKIP[slug], slug]; d['hide']['names'] = [SKIP[slug]]; d['hide']['pad'] = 1.6; d['lod'] = [120, 380, 3600]
            if slug == 'terminal': d['hide']['ids'] = [22631]     # the entrance canopy's own footprint: the model has it
            json.dump(d, open(os.path.join(OUTDIR, slug + '.json'), 'w'), indent=1)
            import subprocess; subprocess.run([sys.executable, os.path.join(HERE, 'build_index.py')], check=True)
        if '--preview' in sys.argv: preview(m, slug)
