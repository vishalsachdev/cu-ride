"""Parts of the Altgeld Hall model, second version (see altgeld.py and altgeld.md). WORLD x,z metres (x east, z south); y above site y (the lawn is about y 0.5).
Heights: lidar for eaves, tower stage tops, turret and roof peaks; levels between them measured on the photographs with the lidar heights as the scale."""
import math
import numpy as np
from kit import *
from altgeld_stone import *
S, W, D, C = 'altstone', 'altstone_warm', 'altstone_dress', 'altstone_trim'      # rock face (front, tower), rock face (later wings), dressed dark stone, dressed pale stone
TILE_ = 'clay_tile'
from live_ground import ground
Y0 = 221.94; GL = -1.0; FT = -1.4      # set by altgeld.py from the live data: site y, lowest ground round the building, foot of the walls
def gy(x, z): return ground(x, z) - Y0
RNG = np.random.default_rng(11)
def on(F, u, d):
    p = F.P(u, 0, -d); return float(p[0]), float(p[2])
def cyl(m, slot, x, z, y0, y1, r, segs=8, rings=(), cap=1.55, a=None):
    """Colonnette: base, shaft with annulets, carved capital (a cushion under a slab)."""
    p = [(r * 1.5, y0), (r * 1.5, y0 + .07), (r, y0 + .14)]
    for q in rings: p += [(r, q - .05), (r * 1.28, q - .03), (r * 1.28, q + .03), (r, q + .05)]
    h = min(.34, (y1 - y0) * .16); p += [(r, y1 - h), (r * 1.2, y1 - h + .02), (r * 1.05, y1 - h + .05), (r * cap, y1 - .09), (r * cap * 1.08, y1 - .08), (r * cap * 1.08, y1)]
    with m.open_ok(): m.lathe(slot, p, centre=(x, 0, z), segs=segs, crease=40, **(dict(a0=a[0], a1=a[1]) if a else {}))
def slab(m, F, slot, u0, u1, v0, v1, out, d0=0.0, bevel=.02): m._slab(F, slot, u0, u1, v0, v1, d0 - out, out, bevel=bevel)
def ledge(m, slot, path, y, out=.2, h=.28, closed=False):
    """Weathered string course: sloped top, square nose, small drip."""
    m.sweep(slot, [(-.02, -.06), (out * .6, -.06), (out, 0), (out, h * .55), (-.02, h)], path, closed=closed, y=y)
def cross(m, x, y, z, h=1.0, w=.6, t=.12, slot=D):
    m.box(slot, x - t / 2, y, z - t / 2, x + t / 2, y + h, z + t / 2); m.box(slot, x - w / 2, y + h * .55, z - t / 2, x + w / 2, y + h * .55 + t, z + t / 2)
    m.box(slot, x - t / 2, y + h * .55, z - w / 2, x + t / 2, y + h * .55 + t, z + w / 2)
def dentils(m, F, slot, u0, u1, y, w=.17, gap=.17, h=.2, out=.16):
    n = int((u1 - u0) / (w + gap)); s = (u1 - u0) / n
    for i in range(n): m._slab(F, slot, u0 + i * s + (s - w) / 2, u0 + i * s + (s + w) / 2, y, y + h, -out, out)
def lights(m, F, uc, sill, spring, w, slot_plate=C, depth=.42, seed=0, head=True, k=2):
    """The paired lights of the 1897 building: a pale plate with two round-headed lights, a round sunk disc above them, a colonnette between."""
    r = w / 2; lw = (w - .16 - .2 * (k - 1)) / k; plate = disc(uc, spring, r, sill) if head else rect(uc - r, sill, uc + r, spring); hs = []; ops = []
    for i in range(k):
        u = uc - w / 2 + .08 + lw / 2 + i * (lw + .2); o = window(u, lw, (spring - sill) + lw * .32 if head else spring - sill - .1, sill=sill + .02, head='round' if head else 'rect', grid=(1, 2), frame=.055, sash=.05, frame_slot='wood_white'); ops.append(o); hs.append(o.outline(10))
    if head: t = np.linspace(0, 2 * math.pi, 14, endpoint=False); oc = np.stack([uc + r * .17 * np.cos(t), spring + r * .62 + r * .17 * np.sin(t)], 1); hs.append(oc)
    R = np.array(plate.exterior.coords)[:-1]; m.relief(slot_plate, F, R, .16, holes=[h[::-1] for h in hs], d0=depth + .16)
    for o in ops: m._fill(F, o, o.outline(10), depth + .16, slot_plate)
    if head:
        m.poly(slot_plate, F.P(oc[:, 0], oc[:, 1], depth + .08), normal=F.n); t2 = np.linspace(0, 2 * math.pi, 14, endpoint=False); a = np.stack([uc + r * .27 * np.cos(t2), spring + r * .62 + r * .27 * np.sin(t2)], 1); m.relief(slot_plate, F, a, .05, holes=[oc[::-1]], d0=depth)
    if not head:
        for i in range(k - 1): c = uc - w / 2 + .08 + lw * (i + 1) + .2 * i + .1; m._slab(F, slot_plate, c - .07, c + .07, sill, spring, depth - .1, .12)
        return
    for i in range(k - 1):
        x, z = on(F, uc - w / 2 + .08 + lw * (i + 1) + .2 * i + .1, -(depth - .06)); cyl(m, slot_plate, x, z, sill, spring + .02, .075, 8, cap=1.9)
    for sd in (-1, 1): x, z = on(F, uc + sd * (r - .07), -(depth - .07)); cyl(m, slot_plate, x, z, sill, spring + .02, .06, 6, cap=1.7)
def blank_op(u, w, h, sill, head='round', reveal=.58): o = Op(u, w, h, sill=sill, head=head, reveal=reveal, fill='blank', frame=0); return o

# ---------------------------------------------------------------------------------------------------------------- TOWER
def tower(m, st, cx=12.0, cz=35.0, hh=3.7):
    base = hh + 1.35; yw, L = 8.0, 2 * hh
    sides = {'N': ((1, -1), (-1, -1)), 'E': ((1, 1), (1, -1)), 'S': ((-1, 1), (1, 1)), 'W': ((-1, -1), (-1, 1))}
    def F_(sd, h): (a, b), (c, d) = sides[sd]; return WallFrame((cx + a * h, cz + b * h), (cx + c * h, cz + d * h))
    # ---- battered ground stage of big stones, with the weathered steps on which the four round shafts stand (lidar: a ledge at 8.6 m, 1.3 m deep)
    for sd in 'NEW':
        F = F_(sd, base); LL = 2 * base; u = LL / 2; ops = []
        for s2 in (-1, 1): ops += [window(u + s2 * .95, .8, 2.3, sill=4.9, grid=(1, 2), reveal=.45, frame=.06), window(u + s2 * .95, .8, 1.5, sill=1.7, grid=(1, 2), reveal=.45, frame=.06)] if sd != 'W' else []
        ex = [rect(o.u - o.w / 2 - .12, o.sill - .22, o.u + o.w / 2 + .12, o.sill + o.h + .3) for o in ops]
        swall(m, st, S, F, rect(0, FT, LL, yw), ops, .9, k=1.35, vb=.0, geo=(GL, yw - .05), excl=ex, seed=ord(sd), proud=.085)
        for o in ops: slab(m, F, D, o.u - o.w / 2 - .12, o.u + o.w / 2 + .12, o.sill + o.h, o.sill + o.h + .3, .05); slab(m, F, D, o.u - o.w / 2 - .12, o.u + o.w / 2 + .12, o.sill - .22, o.sill, .1)
        if sd == 'N': slab(m, F, D, u - 1.3, u + 1.3, 3.75, 4.35, .16)      # the green panel between the two window rows
    R = ring_(cx, cz, base); sec = [(-1.5, 0), (.14, 0), (.14, .2), (-.12, .28), (-.12, .42), (-.44, .52), (-.44, .66), (-.78, .78), (-.78, .92), (-1.5, 1.0)]
    m.sweep(D, sec, R, closed=True, y=yw - .02)
    # ---- second stage: paired light under a big arch
    y1, y2, y3, y4 = 8.9, 14.1, 26.6, 31.0
    for sd in 'NESW':
        F = F_(sd, hh); u = L / 2; g = sd != 'S'; op = blank_op(u, 2.1, 3.3, 9.05); spr = 9.05 + 3.3 - 1.05
        swall(m, st, S, F, rect(0, y1 - .6, L, y2), [op], 1.0, k=1.0, vb=y1, geo=(y1 + .05, y2 - .1) if g else None, excl=[disc(u, spr, 2.02, spr - .02), rect(u - 1.25, y1, u + 1.25, spr)], seed=ord(sd) + 7)
        lights(m, F, u, 9.05, spr, 2.1, seed=ord(sd)); arch(st, F, S, u, spr, 1.08, 1.98, 13, .11)
        lab = np.array(disc(u, spr, 2.12).exterior.coords)[:-1]; inn = np.array(disc(u, spr, 2.0).exterior.coords)[:-1]; m.sweep(D, rect_section(0, .13, -.06, .06), [F.P(u + 2.08 * math.cos(a), spr + 2.08 * math.sin(a), 0) for a in np.linspace(0, math.pi, 15)][::-1], up='world') if False else rib(m, F, D, u, spr, 2.06, .06, .14)
        # ---- belfry: three tall bays right through the wall
        bw, sp, sill, top = 1.22, 1.70, 15.0, 24.5; bays = [Op(u + k * sp, bw, top - sill, sill=sill, head='round', fill='blank', reveal=1.0) for k in (-1, 0, 1)]; vs = top - bw / 2
        arcs = [Op(u + k * .98, .68, 2.35, sill=27.25, head='round', fill='blank', reveal=.9) for k in range(-2, 3)]; va = 27.25 + 2.35 - .34
        ex = [disc(u + k * sp, vs, 1.02, vs - .02) for k in (-1, 0, 1)] + [rect(u - 2.7, sill - .1, u + 2.7, vs)] + [disc(u + k * .98, va, .62, va - .02) for k in range(-2, 3)] + [rect(u - 2.4, 27.1, u + 2.4, va)]
        swall(m, st, S, F, rect(0, y2, L, y4), bays + arcs, .95, k=.85, vb=y2, geo=None, excl=ex, seed=ord(sd) + 13, through=True)
        for k in (-1, 0, 1):
            uu = u + k * sp; arch(st, F, S, uu, vs, .64, .985, 9, .10); rib(m, F, D, uu, vs, .60, .05, .10)
            hole = [np.array(disc(uu + s2 * .29, vs - .25, .235, vs - .75, 8).exterior.coords)[:-1] for s2 in (-1, 1)]; t = np.linspace(0, 2 * math.pi, 10, endpoint=False); hole.append(np.stack([uu + .14 * np.cos(t), vs + .28 + .14 * np.sin(t)], 1))
            for d0, nn in ((.55, 1),): m.relief(D, F, np.array(disc(uu, vs, bw / 2 - .01, vs - .75).exterior.coords)[:-1], .14, holes=[h if ring_area(h) > 0 else h[::-1] for h in hole], d0=d0); m.poly(D, F.P(*np.array(disc(uu, vs, bw / 2 - .01, vs - .75).exterior.coords)[:-1].T, .55), holes=[F.P(h[:, 0], h[:, 1], .55) for h in hole], normal=-F.n)
            m._slab(F, D, uu - .06, uu + .06, sill, vs - .7, .43, .12)
            for yy in (17.1, 19.3, 21.5): m._slab(F, D, uu - bw / 2, uu + bw / 2, yy, yy + .13, .43, .12)
            for s2 in (-1, 1): x, z = on(F, uu + s2 * (bw / 2 - .085), -.2); cyl(m, D, x, z, sill, vs + .02, .085, 8, (17.9, 20.6), 1.5)
        for k in (-1.5, -.5, .5, 1.5):
            for d, rr, o in ((0, .125, .1),): x, z = on(F, u + k * sp + d, o); cyl(m, D, x, z, sill - .1, vs + .04, rr, 10, (17.9, 20.6), 1.5)
        for k in range(-2, 3): arch(st, F, S, u + k * .98, va, .36, .60, 7, .08)
        for k in (-1.5, -.5, .5, 1.5):
            for dd in (.05, -.3): x, z = on(F, u + k * .98, dd); cyl(m, D, x, z, 27.25, va + .02, .085, 8, (), 1.7)
        for k in (-2.5, 2.5): x, z = on(F, u + k * .98, .03); cyl(m, D, x, z, 27.25, va + .02, .075, 8, (), 1.6)
        ledge(m, D, [F.P(0, 0, 0)[[0, 2]], F.P(L, 0, 0)[[0, 2]]], 26.75, .2, .42); m._slab(F, D, .6, L - .6, 14.15, 14.55, -.34, .34, bevel=.05); m._slab(F, D, .6, L - .6, 14.55, 14.95, -.2, .3, bevel=.05)
        # ---- dentils, crocket corbels and the coping
        dentils(m, F, D, 1.0, L - 1.0, 30.02, .13, .13, .17, .16); m._slab(F, D, .8, L - .8, 30.19, 30.27, -.2, .2)
        n = 13; s1 = (L - 2.0) / n
        for i in range(n):
            uc = 1.0 + (i + .5) * s1; q = [(uc - .1, 30.27), (uc + .1, 30.27), (uc + .1, 30.92), (uc - .1, 30.92)]; a = [F.P(x, y, 0) for x, y in q]; b = [F.P(x, y, -(.1 if y < 30.5 else .46)) for x, y in q]
            for f in ((b[0], b[1], b[2], b[3]), (a[0], b[0], b[3], a[3]), (b[1], a[1], a[2], b[2]), (a[0], a[1], b[1], b[0])): m.poly(D, f, out_of=np.mean(a + b, 0))
            x, z = on(F, uc, .47); m.lathe(D, [(.01, 30.6), (.085, 30.64), (.115, 30.73), (.085, 30.83), (.01, 30.87)], centre=(x, 0, z), segs=7)
        m._slab(F, D, .3, L - .3, 30.92, 31.2, -.6, .7, bevel=.05)
    # floors and ceilings of the open bell chamber, and the four round shafts
    for y, sl in ((14.95, D), (26.7, D), (30.9, D)): m.box(sl, cx - hh + .4, y - .25, cz - hh + .4, cx + hh - .4, y, cz + hh - .4)
    for (sx, sz), h in zip(((1, 1), (-1, 1), (-1, -1), (1, -1)), ((180, 270), (270, 360), (0, 90), (90, 180))):
        x, z = cx + sx * hh, cz + sz * hh; r = 1.12; shaft(m, st, S, x, z, r, 8.75, 31.0, 1.02, 18, geo=True, seed=int(x * 9 + z), hide=h, geo_to=22.0)
        with m.open_ok(): m.lathe(D, [(r + .12, 8.7), (r + .12, 8.95), (r, 9.05)], centre=(x, 0, z), segs=18); m.lathe(D, [(r, 14.1), (r + .1, 14.15), (r + .1, 14.4), (r, 14.5)], centre=(x, 0, z), segs=18)
        cap(m, x, z, r)
    m.roof_hip(TILE_, ring_(cx, cz, hh + .25), 31.2, pitch=68.5, overhang=0, thick=.1, fascia_slot=D)
    tip = 31.2 + (hh + .25) * math.tan(math.radians(68.5)); cross(m, cx, tip - .15, cz, 1.0, .62, .12, TILE_)
    for sx in (-1, 1):
        for sz in (-1, 1): beads(m, (cx + sx * (hh + .25), 31.25, cz + sz * (hh + .25)), (cx, tip, cz), .13, .33)
    bells(m, cx, cz)
def ring_(cx, cz, h): return ccw(np.array([(cx - h, cz - h), (cx + h, cz - h), (cx + h, cz + h), (cx - h, cz + h)], float))
def rib(m, F, slot, uc, vc, r, w, out, a0=0, a1=180, n=14, d0=0.0):
    """Moulding that follows an arch on a wall: band from r - w to r + w standing `out` proud."""
    t = np.radians(np.linspace(a0, a1, n + 1)); o = [(uc + (r + w) * math.cos(a), vc + (r + w) * math.sin(a)) for a in t]; i = [(uc + (r - w) * math.cos(a), vc + (r - w) * math.sin(a)) for a in t[::-1]]
    P = lambda q, d: F.P(q[0], q[1], d); k = n + 1
    for j in range(n):
        a, b, c, d = o[j], o[j + 1], i[k - 2 - j], i[k - 1 - j]
        m.poly(slot, [P(a, d0 - out), P(b, d0 - out), P(c, d0 - out), P(d, d0 - out)], normal=F.n); mid = ((a[0] + b[0]) / 2 - uc, (a[1] + b[1]) / 2 - vc); nn = F.P(mid[0], mid[1], 0) - F.P(0, 0, 0)
        m.poly(slot, [P(a, d0), P(b, d0), P(b, d0 - out), P(a, d0 - out)], normal=nn); m.poly(slot, [P(c, d0), P(d, d0), P(d, d0 - out), P(c, d0 - out)], normal=-nn)
def beads(m, a, b, r, step):
    """Hip or ridge tiles: a row of overlapping round tiles, the knobbly edge seen against the sky."""
    a, b = np.array(a, float), np.array(b, float); L = np.linalg.norm(b - a); n = int(L / step); d = (b - a) / L
    for i in range(n): p = a + d * (i * step); m.beam(TILE_, p, p + d * step * 1.08, r * 1.5, r * 1.5, bevel=r * .4) if False else _tile(m, p, d, step, r)
def _tile(m, p, d, L, r):
    s = unit(np.cross(d, [0, 1, 0])); u = np.cross(s, d); V = []
    for t, k in ((0, 1.25), (L * 1.05, .85)):
        for ang in (-100, -40, 40, 100): a = math.radians(ang); V.append(p + d * t + (s * math.sin(a) + u * math.cos(a)) * r * k)
    F = [(i, i + 1, 5 + i) for i in range(3)] + [(i, 5 + i, 4 + i) for i in range(3)] + [(0, 2, 1), (0, 3, 2)]
    V = np.array(V); fn, _ = face_normals(V, np.array(F[1:2])); F = np.array(F)
    if fn[0] @ u < 0: F = F[:, ::-1]
    with m.open_ok(): m.mesh(TILE_, V, F, crease=70, fix=False)
def cap(m, x, z, r):
    """Shaft head: a ring of crocket corbels, then the cone of overlapping stone courses, ball and cross."""
    with m.open_ok(): m.lathe(D, [(r, 30.95), (r + .1, 31.0), (r + .1, 31.12), (r, 31.16), (r + .02, 31.3), (r + .34, 31.85), (r + .34, 32.0), (.2, 32.0)], centre=(x, 0, z), segs=20, crease=35)
    for i in range(14): a = 2 * math.pi * i / 14; m.lathe(D, [(.01, 31.5), (.075, 31.55), (.1, 31.63), (.07, 31.72), (.01, 31.75)], centre=(x + (r + .27) * math.cos(a), 0, z + (r + .27) * math.sin(a)), segs=6)
    y, R, p = 32.0, r + .34, []
    for h, r2 in ((.42, 1.12), (.42, .84), (.42, .60), (.42, .41), (.4, .27)): p += [(R, y), (R, y + .09), (r2 + .045, y + h)]; y += h; R = r2 + .1 if r2 > .3 else .26
    p += [(.26, y), (.26, y + .1), (.15, y + .16), (.13, y + .34), (.24, y + .42), (.24, y + .52), (.02, y + .62)]
    with m.open_ok(): m.lathe(D, p, centre=(x, 0, z), segs=20, crease=32)
    cross(m, x, y + .55, z, .55, .42, .12)
def bells(m, cx, cz):
    """Fifteen bells in a painted timber frame (count and frame from sources; the exact places are not known)."""
    def bell(x, y, z, d):
        r = d / 2; pr = [(r * .5, y - .02 * d), (r * .86, y), (r, y + .02 * d), (r * .97, y + .09 * d), (r * .72, y + .3 * d), (r * .58, y + .55 * d), (r * .52, y + .74 * d), (r * .4, y + .82 * d), (.01, y + .85 * d)]
        with m.open_ok(): m.lathe('bell_bronze', pr, centre=(x, 0, z), segs=14, crease=40)
        m.box('wood_dark', x - .06, y + .82 * d, z - .06, x + .06, y + d + .1, z + .06); m.lathe('bell_bronze', [(.01, y - .12 * d), (.07 * d, y - .08 * d), (.07 * d, y + .02 * d), (.01, y + .06 * d)], centre=(x, 0, z), segs=6)
    for y in (18.3, 21.6):
        for o in (-1.75, 0, 1.75): m.box('wood_dark', cx - 2.7, y, cz + o - .11, cx + 2.7, y + .26, cz + o + .11); m.box('wood_dark', cx + o - .11, y + .26, cz - 2.7, cx + o + .11, y + .48, cz + 2.7)
    for sx in (-1, 1):
        for sz in (-1, 1): m.box('wood_dark', cx + sx * 2.5 - .14, 14.9, cz + sz * 2.5 - .14, cx + sx * 2.5 + .14, 22.1, cz + sz * 2.5 + .14)
    low = [(-1.75, -1.7, 1.36), (1.75, -1.7, 1.24), (-1.75, 1.7, 1.16), (1.75, 1.7, 1.08), (0, 0, 1.02)]; up = [(-1.75, -1.9, .94), (0, -1.9, .88), (1.75, -1.9, .82), (-1.75, 1.9, .76), (0, 1.9, .72), (1.75, 1.9, .68), (-1.9, 0, .64), (1.9, 0, .6), (-.6, 0, .54), (.6, 0, .5)]
    for x, z, d in low: bell(cx + x, 18.2 - d, cz + z, d)
    for x, z, d in up: bell(cx + x, 21.5 - d, cz + z, d)

# ---------------------------------------------------------------------------------------------------------------- FRONT (Green Street gable)
XE, XW, ZF = 8.3, -5.2, 31.4; XC = 1.55
def steps(sill=1.1):
    """(first riser z, number of risers, rise, length of the flight): as many steps as the live ground asks for."""
    zl = ZF - .75; drop = sill - gy(XC, zl - 2.4); n = max(3, math.ceil(drop / .175)); return zl, n, drop / n, (n - 2) * .31
def front_gable(m, st):
    F = WallFrame((XE, ZF), (XW, ZF)); L = XE - XW; U = lambda x: XE - x; uc = U(XC); apex, foot = 21.0, 14.7
    face = Polygon([(0, FT), (L, FT), (L, foot), (uc, apex), (0, foot)]); sill, r0, spr = 1.1, 1.55, 4.0
    portal = Op(uc, 2 * r0, spr + r0 - sill, sill=sill, head='round', reveal=1.25, fill='blank', frame=0); side = [U(XC + 4.45), U(XC - 4.45)]
    sm = [window(u, .82, 1.55, sill=3.05, head='round', grid=(1, 2), reveal=.5, frame=.06) for u in side]; vs = 3.05 + 1.55 - .41
    ups = [uc - 3.72, uc, uc + 3.72]; big = [blank_op(u, 2.36, 4.35, 8.75) for u in ups]; vb = 8.75 + 4.35 - 1.18
    slits = [window(uc + k * .92, .42, 2.1, sill=15.2, grid=(1, 5), reveal=.3, frame=.04, sash=.025, frame_slot=D) for k in (-1.5, -.5, .5, 1.5)]
    ex = [disc(uc, spr, 3.04, spr), rect(uc - 2.45, 0, uc + 2.45, spr + .02), rect(0, 7.35, L, 8.75)] + [disc(u, vs, 1.27, vs) for u in side] + [rect(u - .55, 1.35, u + .55, vs) for u in side] + [disc(u, vb, 2.0, vb) for u in ups] + [rect(u - 1.3, 8.7, u + 1.3, vb) for u in ups] + [rect(uc - 1.75, 15.0, uc + 1.75, 17.5), disc(uc, 19.1, .5, 18.6)] + [rect(0, 3.98, uc - 1.5, 4.24), rect(uc + 1.5, 3.98, L, 4.24)]
    swall(m, st, S, F, rect(0, FT, L, 7.4), [portal] + sm, 1.3, k=1.12, vb=.0, geo=(GL, 7.38), excl=ex, seed=5, proud=.075)
    swall(m, st, S, F, face.intersection(rect(0, 7.4, L, 30)), big + slits, 1.0, k=1.0, vb=8.7, geo=(8.75, 21.0), excl=ex, seed=6, proud=.06)
    # portal: arch of long stones, two orders of roll mouldings on colonnettes, door screen set back
    arch(st, F, S, uc, spr, 1.74, 3.0, 21, .13); rib(m, F, D, uc, spr, 3.06, .06, .17); rib(m, F, C, uc, spr, 1.62, .1, .12)
    for sd in (-1, 1):
        for i in range(5): h = (spr - .25 - sill) / 5; v0 = sill + i * h; a, b = sorted((uc + sd * 1.98, uc + sd * (2.42 if i % 2 else 2.3))); st.block(S, F, [(a, v0 + .01), (b, v0 + .01), (b, v0 + h - .01), (a, v0 + h - .01)], .1)
        x, z = on(F, uc + sd * 1.76, .1); cyl(m, C, x, z, sill, spr - .2, .13, 12, (), 1.45); a, b = sorted((uc + sd * 1.5, uc + sd * 2.5)); slab(m, F, C, a, b, spr - .2, spr + .04, .3); a, b = sorted((uc + sd * 1.5, uc + sd * 2.05)); slab(m, F, D, a, b, sill - .5, sill, .28)
        for r, d in ((1.42, .22), (1.27, .5), (1.12, .78)): x, z = on(F, uc + sd * r, -d); cyl(m, C, x, z, sill, spr, .1, 10, (), 1.5)
    for r, d in ((1.42, .22), (1.27, .5), (1.12, .78)):
        path = [F.P(uc + r * math.cos(a), spr + r * math.sin(a), d) for a in np.linspace(0, math.pi, 17)]; tube(m, C, path, .1, F.n, 6)
        full = lambda q: [(uc + q * math.cos(a), spr + q * math.sin(a)) for a in np.linspace(0, math.pi, 17)] + [(uc - q, sill), (uc + q, sill)]
        o, i = np.array(full(r + .15)), np.array(full(r - .02)); m.poly(D, F.P(o[:, 0], o[:, 1], d + .1), holes=[F.P(i[::-1, 0], i[::-1, 1], d + .1)], normal=F.n)
    scr = 1.02; hd = 3.45; m._slab(F, 'paint_black', uc - 1.12, uc + 1.12, hd, hd + .16, scr - .06, .12)
    half = [(uc + 1.08 * math.cos(a), hd + .1 + (spr + 1.08 - hd - .1) * math.sin(a)) for a in np.linspace(0, math.pi, 15)]; m.poly('glass', [F.P(a, b, scr) for a, b in half], normal=F.n, lit=.2)
    for a in np.radians((36, 72, 108, 144)): m.beam('paint_black', F.P(uc, hd + .1, scr - .02), F.P(uc + 1.08 * math.cos(a), hd + .1 + (spr + .98 - hd) * math.sin(a), scr - .02), .05, .05)
    rib(m, F, 'paint_black', uc, spr, 1.08, .06, .06, d0=scr)
    for a, b in ((-1.12, -.86), (.86, 1.12)): m._slab(F, 'wood_dark', uc + a, uc + b, sill, hd, scr - .04, .08); 
    for sd in (-1, 1):
        a, b = sorted((uc + sd * .015, uc + sd * .85)); g0, g1, h0, h1 = a + .15, b - .15, sill + .95, hd - .22; fr = [(a, sill + .02), (b, sill + .02), (b, hd), (a, hd)]; hl = [(g0, h0), (g1, h0), (g1, h1), (g0, h1)]
        m.relief('wood_dark', F, fr, .07, holes=[hl[::-1]], d0=scr + .02); m.poly('glass', [F.P(x, y, scr) for x, y in hl], normal=F.n, lit=.12); m._slab(F, 'wood_dark', g0, g1, sill + .2, h0 - .15, scr - .08, .03, bevel=.01)
        c = uc + sd * .09; m._slab(F, 'bell_bronze', c - .02, c + .02, sill + .95, sill + 1.45, scr - .13, .03)
    lx, lz = on(F, uc, -.35); m.beam('paint_black', (lx, spr + 1.35, lz), (lx, spr + .75, lz), .03); m.box('lamp', lx - .13, spr + .35, lz - .13, lx + .13, spr + .7, lz + .13); m.lathe('paint_black', [(.2, spr + .7), (.2, spr + .74), (.02, spr + .9)], centre=(lx, 0, lz), segs=6)
    # impost ledge, side windows with their own arches and a sunk panel with a bronze plate
    for a, b in ((0, uc - 2.5), (uc + 2.5, L)):
        w = side[0] if a == 0 else side[1]
        for p, q in ((a, w - .5), (w + .5, b)): slab(m, F, D, p, q, 4.0, 4.22, .11)
    for u in side: arch(st, F, S, u, vs, .47, 1.22, 11, .1); rib(m, F, D, u, vs, 1.27, .05, .13); slab(m, F, D, u - .6, u + .6, 2.85, 3.05, .13); slab(m, F, C, u - .5, u + .5, 1.45, 2.8, .03); slab(m, F, D, u - .32, u + .32, 1.75, 2.35, .055, bevel=.01)
    # frieze: plaque with the carved words, chequer of small stones each side, ledges
    slab(m, F, D, 0, L, 7.36, 7.52, .16); m.relief(C, F, [(uc - 2.5, 7.56), (uc + 2.5, 7.56), (uc + 2.5, 8.3), (uc - 2.5, 8.3)], .08); m.relief(D, F, [(uc - 2.62, 7.52), (uc + 2.62, 7.52), (uc + 2.62, 8.36), (uc - 2.62, 8.36)], .11, holes=[np.array([(uc - 2.5, 7.58), (uc + 2.5, 7.58), (uc + 2.5, 8.3), (uc - 2.5, 8.3)])[::-1]])
    p = F.P(uc, 7.74, -.08); m.lettering(D, 'LAW BUILDING', (p[0], p[1], p[2]), (0, -1), height=.4, depth=.035, weight=.13)
    q = .272
    for a, b in ((0, uc - 2.62), (uc + 2.62, L)):
        for i in range(int((b - a) / q)):
            for j in range(3): slab(m, F, C if (i + j) % 2 else D, a + i * q + .01, a + (i + 1) * q - .01, 7.54 + j * q + .01, 7.54 + (j + 1) * q - .01, .1 if (i + j) % 2 else .04, bevel=.012)
    ledge(m, D, [F.P(0, 0, 0)[[0, 2]], F.P(L, 0, 0)[[0, 2]]], 8.42, .26, .34)
    for i, u in enumerate(ups): lights(m, F, u, 8.77, vb, 2.36); arch(st, F, S, u, vb, 1.21, 1.84 if i != 1 else 1.96, 15, .11); rib(m, F, D, u, vb, 1.9 if i != 1 else 2.02, .05, .15)
    for i in range(4): pass
    slab(m, F, D, uc - 1.8, uc + 1.8, 14.98, 15.18, .12); slab(m, F, D, uc - 1.8, uc + 1.8, 17.32, 17.55, .08)
    for k in (-2, -1, 0, 1, 2): x, z = on(F, uc + k * .92, .03); cyl(m, D, x, z, 15.18, 17.32, .07, 7, (), 1.6)
    rib(m, F, D, uc, 19.1, .33, .09, .1, 0, 360, 16); t = np.linspace(0, 2 * math.pi, 14, endpoint=False); m.relief(C, F, np.stack([uc + .24 * np.cos(t), 19.1 + .24 * np.sin(t)], 1), .03)
    # raking coping in long stones, apex stone, corbel stones at the feet
    for sd in (-1, 1):
        a = np.array([XC + sd * (L / 2 + .12), foot - .02, ZF]); b = np.array([XC, apex + .02, ZF]); n = 9
        for i in range(n): p, q_ = a + (b - a) * (i + .008) / n, a + (b - a) * (i + .992) / n; up = unit(np.cross([0, 0, 1], b - a)); up = up if up[1] > 0 else -up; m.beam(D, p + up * .1 + [0, 0, .28], q_ + up * .1 + [0, 0, .28], .9, .26, bevel=.035)
        m.box(D, a[0] - .35, foot - .55, ZF - .3, a[0] + .35, foot + .06, ZF + .6, bevel=.05)
    m.box(D, XC - .32, apex - .1, ZF - .3, XC + .32, apex + .42, ZF + .4, bevel=.06)
    with m.open_ok(): m.lathe(D, [(.24, apex + .4), (.16, apex + .5), (.3, apex + .68), (.36, apex + .86), (.28, apex + 1.05), (.02, apex + 1.15)], centre=(XC, 0, ZF), segs=12)
    # landing, seven steps, cheek walls, slim rails
    zl, n, rise, run = steps(sill); m.box(D, XC - 2.45, FT, zl, XC + 2.45, sill, ZF + 1.2, bevel=.02)
    for i in range(1, n): m.box(D, XC - 2.45, FT, zl - i * .31, XC + 2.45, sill - i * rise, zl - (i - 1) * .31, bevel=.02)
    for sd in (-1, 1):
        x = XC + sd * 2.75; [(m.box(S, x - .3, FT, z0, x + .3, t - .2, z1), m.box(D, x - .36, t - .2, z0 - .06, x + .36, t, z1, bevel=.04)) for z0, z1, t in ((zl - .6, ZF, sill - .1), (zl - run - .1, zl - .6, max(sill - .95, gy(XC, zl - run) + .75)))]
        xr = XC + sd * 1.0; a, b = (xr, sill + .92, zl + .1), (xr, sill - (n - 2) * rise + .92, zl - run); m.beam('paint_black', a, b, .045)
        for p in (a, b): m.beam('paint_black', (p[0], p[1] - .95, p[2]), p, .045)
def tube(m, slot, path, r, up, segs=6):
    """Round moulding along a path that lies in a plane with normal `up`."""
    P = np.array(path, float); n = len(P); t = np.gradient(P, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]; b = np.array(up, float); a = np.cross(t, b); V = []; F = []
    for i in range(n):
        for j in range(segs): c = 2 * math.pi * j / segs; V.append(P[i] + a[i] * r * math.cos(c) + b * r * math.sin(c))
    for i in range(n - 1):
        for j in range(segs): k = (j + 1) % segs; A, B, C_, D_ = i * segs + j, i * segs + k, (i + 1) * segs + k, (i + 1) * segs + j; F += [(A, B, C_), (A, C_, D_)]
    V = np.array(V); F = np.array(F); fn, _ = face_normals(V, F[:1])
    if fn[0] @ (V[F[0]].mean(0) - P[:2].mean(0)) < 0: F = F[:, ::-1]
    with m.open_ok(): m.mesh(slot, V, F, crease=70, fix=False)

# ---------------------------------------------------------------------------------------------------------------- NW TURRET
def nw_turret(m, st):
    pts = ccw(np.array([(-5.2, 31.5), (-7.5, 29.9), (-9.4, 30.6), (-11.2, 33.8), (-7.9, 36.3)])); n = len(pts); eave = 15.0
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]; F = WallFrame(a, b); L = F.L
        if L < 1.5: continue
        inner = i in [j for j in range(n) if np.allclose(pts[j], (-7.9, 36.3))]; ops = []; ex = []; u = L / 2
        if not inner:
            w = .78 if L < 3 else .95; ops = [window(u, w, 2.9, sill=2.0, grid=(1, 2), reveal=.45, frame=.06), window(u, w, 1.3, sill=5.5, grid=(1, 1), reveal=.45, frame=.06), window(u, w, 2.6, sill=9.1, grid=(1, 2), reveal=.45, frame=.06), window(u, w, .55, sill=12.25, head='round', grid=(1, 1), reveal=.3, frame=.05)]
            ops[3].h = w / 2 + .12; vv = 12.25 + .12; ex = [rect(u - w / 2 - .16, s - .2, u + w / 2 + .16, t) for s, t in ((2.0, 5.2), (5.5, 7.05), (9.1, 12.2))] + [disc(u, vv, w / 2 + .56, 12.2)]
        swall(m, st, S, F, rect(0, FT, L, 8.3), [o for o in ops if o.sill < 8], .7, k=1.12, vb=0, geo=None if inner else (.2, 8.25), excl=ex, seed=40 + i, proud=.07)
        swall(m, st, S, F, rect(0, 8.3, L, eave), [o for o in ops if o.sill > 8], .7, k=.95, vb=8.7, geo=None if inner else (8.72, eave - .45), excl=ex, seed=50 + i, proud=.055)
        for o in ops[:3]: slab(m, F, D, u - o.w / 2 - .14, u + o.w / 2 + .14, o.sill - .2, o.sill, .1); slab(m, F, D, u - o.w / 2 - .14, u + o.w / 2 + .14, o.sill + o.h, o.sill + o.h + .24, .05)
        if ops: arch(st, F, S, u, vv, w / 2 + .03, w / 2 + .5, 9, .09); dentils(m, F, D, .1, L - .1, eave - .42, .13, .15, .2, .13)
    ledge(m, D, pts, 8.35, .24, .36, True); m.sweep(D, [(0, 0), (.3, .1), (.38, .16), (.38, .34), (0, .34)], pts, closed=True, y=eave - .2)
    m.sweep('verdigris_dark', rect_section(.3, .46, .3, .4), pts, closed=True, y=eave - .2)
    # stepped stone slates, each course over the one below
    from shapely.geometry import Polygon as PG
    c = np.array(PG(pts).centroid.coords[0]); E = offset_ring(pts, .42); N = 13; y = eave + .16; top = 19.0
    for i in range(N):
        s0, s1 = 1 - i / N, 1 - (i + 1) / N; y0, y1 = y + (top - y) * i / N, y + (top - y) * (i + 1) / N; A = c + (E - c) * (s0 + .035); B = c + (E - c) * max(s1, .02)
        for j in range(n):
            k = (j + 1) % n; a, b, d, e = A[j], A[k], B[k], B[j]; nn = unit(np.array([(a + b)[0] / 2 - c[0], 0, (a + b)[1] / 2 - c[1]]))
            m.poly('slate_matte', [(a[0], y0 + .055, a[1]), (b[0], y0 + .055, b[1]), (d[0], y1 + .02, d[1]), (e[0], y1 + .02, e[1])], normal=nn + [0, .8, 0]); m.poly('slate_matte', [(a[0], y0 - .01, a[1]), (b[0], y0 - .01, b[1]), (b[0], y0 + .055, b[1]), (a[0], y0 + .055, a[1])], normal=nn)
    with m.open_ok(): m.lathe(D, [(.3, top - .25), (.3, top - .05), (.12, top + .1), (.1, top + .35), (.22, top + .5), (.2, top + .65), (.02, top + .85)], centre=(c[0], 0, c[1]), segs=10)

# ---------------------------------------------------------------------------------------------------------------- WINGS
def wings(m, st, ring):
    """Edges of the outline (counter-clockwise). Rows of windows as photographed on the east side: a solid base of big stones, tall round-headed windows, paired sashes, dentil cornice."""
    n = len(ring); E = {}
    for i in range(n): a, b = ring[i], ring[(i + 1) % n]; E[i] = (a, b)
    def edge(p, q): return next(i for i, (a, b) in E.items() if np.hypot(*(a - p)) < .3 and np.hypot(*(b - q)) < .3)
    A = {'ww': edge((-24.51, 36.4), (-24.41, 51.58)), 'ws': edge((-24.41, 51.58), (-8.29, 51.47)), 'court': edge((-8.29, 51.47), (-8.1, 77.15)), 'sn': edge((-8.1, 77.15), (-16.67, 77.21)), 'sw': edge((-16.67, 77.21), (-16.58, 88.72)), 'ss': edge((-16.58, 88.72), (20.79, 88.45)),
         'e': edge((20.79, 88.45), (20.53, 51.27)), 'es': edge((20.53, 51.27), (26.22, 51.23)), 'ee': edge((26.22, 51.23), (26.12, 37.85)), 'en': edge((26.12, 37.85), (15.87, 37.92)), 'wn': edge((-7.92, 36.28), (-24.51, 36.4))}
    # the east face runs past the lower south block (lidar: eaves 12.8 south of z 77, 14.6 north of it): two walls
    a, b = E[A['e']]; c = a + (b - a) * ((a[1] - 77.0) / (a[1] - b[1])); E['e_s'] = (a, c); E[A['e']] = (c, b); A['e_s'] = 'e_s'
    tall, low = 14.6, 12.8; three = [(4.55, 1.75, 'pair'), (7.35, 2.75, 'arch'), (11.0, 1.95, 'pair')]; two = [(4.55, 3.7, 'arch'), (9.35, 2.5, 'pair')]; two_l = [(4.4, 3.4, 'arch'), (8.75, 2.2, 'pair')]
    spec = {'ww': (tall, two, S, 9.0), 'ws': (tall, two, S, 4.0), 'court': (tall, two, S, 4.0), 'sn': (low, two_l, W, 4.0), 'sw': (low, two_l, W, 8.3), 'ss': (low, two_l, W, 4.0), 'e': (tall, three, W, 7.0), 'e_s': (low, two_l, W, 8.3), 'es': (14.2, two, W, 4.0), 'ee': (14.2, two, W, 8.9), 'en': (14.2, two, W, 8.9), 'wn': (tall, two, S, 14.0)}
    for no, (key, i) in enumerate(A.items()):
        a, b = E[i]; F = WallFrame(a, b); L = F.L; eave, rows, slot, gtop = spec[key]; nb = max(1, int((L - 2.2) // 2.95) + (1 if L > 5 else 0)); sp = 2.95 if nb > 1 else 0; u0 = L / 2 - sp * (nb - 1) / 2; lo, up, ex, after = [], [], [], []
        for k in range(nb):
            u = u0 + sp * k
            if key == 'court' and 17.6 < u < 25.7: continue
            if key == 'en' and u > L - 1.6: continue
            if k % 2 == 0 and nb > 2: o = window(u, 1.05, 1.55, sill=1.55, grid=(2, 1), reveal=.45, frame=.06); lo.append(o); ex.append(rect(u - .68, 1.35, u + .68, 3.4)); after.append(('lintel', o))
            for sill, h, kind in rows:
                if kind == 'arch':
                    w = 1.3; o = window(u, w, h, sill=sill, head='round', grid=(1, 3), reveal=.4, frame=.075, sash=.06); v = sill + h - w / 2; ex += [disc(u, v, w / 2 + .56, v), rect(u - w / 2 - .14, sill - .22, u + w / 2 + .14, v)]; after.append(('arch', o, v))
                else:
                    o = blank_op(u, 1.55, h, sill, 'rect', .5); ex.append(rect(u - .95, sill - .2, u + .95, sill + h + .3)); after.append(('pair', o))
                up.append(o)
        big = 3.9; swall(m, st, slot, F, rect(0, FT, L, big), lo, .9, k=1.35, vb=0, geo=(GL, big - .02), excl=ex, seed=70 + no, proud=.09)
        swall(m, st, slot, F, rect(0, big, L, eave), up, .8, k=1.0, vb=big + .3, geo=(big + .3, gtop) if gtop > 5 else None, excl=ex, seed=90 + no, proud=.055)
        near = gtop > 5
        for it in after:
            o = it[1]
            if it[0] == 'arch':
                v = it[2]; w = o.w; slab(m, F, C, o.u - w / 2 - .12, o.u + w / 2 + .12, o.sill - .2, o.sill, .1, bevel=0)
                if o.sill + o.h < gtop + 1.5 or near: arch(st, F, slot, o.u, v, w / 2 + .03, w / 2 + .52, 9, .08)
                else: rib(m, F, C, o.u, v, w / 2 + .09, .06, .05)
                for s2 in (-1, 1): x = o.u + s2 * (w / 2 + .05); slab(m, F, C, x - .05, x + .05, o.sill, v, .04, bevel=0)
            elif it[0] == 'pair': lights(m, F, o.u, o.sill, o.sill + o.h, 1.55, C, .3, head=False); slab(m, F, C, o.u - .92, o.u + .92, o.sill + o.h, o.sill + o.h + .28, .05, bevel=0); slab(m, F, C, o.u - .92, o.u + .92, o.sill - .2, o.sill, .1, bevel=0)
            else: slab(m, F, D, o.u - .66, o.u + .66, o.sill + o.h, o.sill + o.h + .3, .07, bevel=0); slab(m, F, D, o.u - .62, o.u + .62, o.sill - .2, o.sill, .1, bevel=0)
        path = [a, b]; ledge(m, D, path, big, .2, .32)
        for y in ([rows[1][0] - .55] if len(rows) == 2 else [6.85, 10.45]): ledge(m, D, path, y, .14, .24)
        dentils(m, F, D, .1, L - .1, eave - .75, .16, .2, .2, .15); m.sweep(D, [(0, -.12), (.18, -.12), (.18, .08), (.42, .3), (.42, .5), (0, .5)], path, y=eave - .4)
        if L > 9 and key != 'court':      # rain pipes with green copper heads
            for u in ((.5, L - .5) if L < 20 else (.5, L / 3, 2 * L / 3, L - .5)):
                x, z = on(F, u, .16); m.lathe('paint_black', [(.06, .3), (.06, eave - 1.5)], centre=(x, 0, z), segs=7) if False else m.box('paint_black', x - .055, .3, z - .055, x + .055, eave - 1.4, z + .055); m.box('verdigris_dark', x - .14, eave - 1.45, z - .14, x + .14, eave - 1.0, z + .14, bevel=.05)
def roofs(m):
    kw = dict(fascia_slot=D, soffit_slot=D); R = lambda a, b, c, d: ccw(np.array([(a, c), (b, c), (b, d), (a, d)], float))
    m.roof_hip(TILE_, R(-24.8, -5.0, 36.2, 51.8), 14.6, pitch=30, overhang=.4, thick=.22, **kw); m.roof_hip(TILE_, R(-8.5, 8.4, 44.0, 77.4), 14.6, pitch=30, overhang=.4, thick=.22, **kw)
    m.roof_hip(TILE_, R(8.3, 20.8, 39.4, 77.4), 14.6, profile=[(0, 0), (3.0, 3.0)], flat_top=True, overhang=.4, thick=.22, **kw); m.roof_hip(TILE_, R(16.4, 26.4, 37.7, 51.4), 14.2, pitch=24, overhang=.4, thick=.22, **kw)
    m.roof_hip(TILE_, R(-16.9, 21.0, 77.0, 88.9), 12.8, pitch=22, overhang=.4, thick=.22, **kw)
    m.roof_gable(TILE_, (XC, ZF + .35 + 6.0), 12.0, 13.4, 90, 14.75, rise=5.9, overhang=.15, gable_overhang=0, gable_slot=S, fascia_slot=D)
    def ridge(a, b): beads(m, a, b, .13, .36)
    k = math.tan(math.radians(30)); h = 7.8 * k; ya = 14.6
    e = .4; x0, x1, z0, z1 = -24.8 - e, -5.0 + e, 36.2 - e, 51.8 + e; hw = (z1 - z0) / 2; yb = ya - e * k; yt = yb + hw * k; zc = (z0 + z1) / 2
    ridge((x0 + hw, yt, zc), (x1 - hw, yt, zc)); [ridge((x0, yb, z), (x0 + hw, yt, zc)) for z in (z0, z1)]
    ridge((XC, 14.75 - .15 * .87 + 5.95, ZF + .4), (XC, 14.75 - .13 + 5.95, ZF + 12))
    k = math.tan(math.radians(22)); x0, x1, z0, z1 = -16.9 - e, 21.0 + e, 77.0 - e, 88.9 + e; hw = (z1 - z0) / 2; yb = 12.8 - e * k; yt = yb + hw * k; zc = (z0 + z1) / 2
    ridge((x0 + hw, yt, zc), (x1 - hw, yt, zc)); [ridge((x, yb, z), (xx, yt, zc)) for x, xx in ((x0, x0 + hw), (x1, x1 - hw)) for z in (z0, z1)]
    k = math.tan(math.radians(24)); x0, x1, z0, z1 = 16.4 - e, 26.4 + e, 37.7 - e, 51.4 + e; hw = (x1 - x0) / 2; yb = 14.2 - e * k; yt = yb + hw * k; xc = (x0 + x1) / 2
    ridge((xc, yt, z0 + hw), (xc, yt, z1 - hw)); [ridge((x, yb, z), (xc, yt, zz)) for z, zz in ((z0, z0 + hw), (z1, z1 - hw)) for x in (x0, x1)]
def stair_turret(m, st):
    """Eight-sided stair tower in the west court with a red tile spire; place, width and heights from lidar (eave 17.0, tip 22.5, about 5.4 m across)."""
    c = (-8.45, 72.7); r = 2.85; pts = ellipse_ring(c[0], c[1], r, r, 8, 22.5); ye = 17.0
    for i in range(8):
        F = WallFrame(pts[i], pts[(i + 1) % 8]); L = F.L; mid = (pts[i] + pts[(i + 1) % 8]) / 2; vis = mid[0] < c[0] + .5; o1 = window(L / 2, .62, 1.6, sill=14.0, head='round', grid=(1, 2), reveal=.35, frame=.05); v = 14.0 + 1.6 - .31
        lo = [window(L / 2, .6, 1.7, sill=[5.6, 7.4, 9.6][i % 3], grid=(1, 2), reveal=.35, frame=.05)] if vis and i % 2 == 0 else []; ex = [disc(L / 2, v, .75, v), rect(L / 2 - .4, 13.8, L / 2 + .4, v)] + [rect(o.u - .42, o.sill - .2, o.u + .42, o.sill + o.h + .25) for o in lo]
        swall(m, st, S, F, rect(0, FT, L, 4.2), [], .5, k=1.35, vb=0, geo=(GL, 4.2) if vis else None, seed=120 + i, proud=.09); swall(m, st, S, F, rect(0, 4.2, L, 13.2), lo, .5, k=1.0, vb=4.4, geo=(4.4, 13.0) if vis else None, excl=ex, seed=130 + i); swall(m, st, S, F, rect(0, 13.2, L, ye), [o1], .5, k=.9, vb=13.5, geo=(13.5, ye - .4) if vis else None, excl=ex, seed=140 + i)
        arch(st, F, S, L / 2, v, .34, .7, 7, .08) if vis else None; [slab(m, F, D, o.u - .4, o.u + .4, o.sill - .18, o.sill, .08) for o in lo + [o1]]; dentils(m, F, D, .05, L - .05, ye - .5, .13, .14, .18, .1)
    ledge(m, D, pts, 4.2, .2, .32, True); ledge(m, D, pts, 13.1, .24, .4, True); m.sweep(D, [(0, 0), (.25, .1), (.3, .34), (0, .34)], pts, closed=True, y=ye - .3)
    m.roof_hip(TILE_, pts, ye, pitch=63.5, overhang=.25, thick=.12, fascia_slot=D); tip = ye - .25 * 2 + (r * math.cos(math.pi / 8) + .25) * math.tan(math.radians(63.5)); cross(m, c[0], tip - .1, c[1], .7, .4, .1, TILE_)
    for p in offset_ring(pts, .25): beads(m, (p[0], ye - .45, p[1]), (c[0], tip, c[1]), .1, .3)
    # gabled porch of the arched passage between the stair tower and the south block (lidar: 6.6 m high)
    F = WallFrame((-11.3, 75.0), (-11.3, 77.4)); L = F.L; o = Op(L / 2, 1.5, 3.1, sill=.75, head='round', fill='void', cap_slot='paint_black', reveal=1.6); v = .75 + 3.1 - .75
    swall(m, st, S, F, Polygon([(0, FT), (L, FT), (L, 5.2), (L / 2, 6.5), (0, 5.2)]), [o], 1.8, k=1.1, vb=0, geo=(GL, 6.3), excl=[disc(L / 2, v, 1.12, -1)], seed=150); arch(st, F, S, L / 2, v, .79, 1.1, 11, .1)
    for s2 in (0, 1): a = np.array([-11.4, 5.15, 74.9 if s2 == 0 else 77.5]); m.beam(D, a + [.5, .1, 0], (-10.9, 6.68, 76.2), 1.0, .2, bevel=.03)
