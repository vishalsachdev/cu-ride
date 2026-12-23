"""Memorial Stadium, what a rider sees at 5 to 40 m (round 5): coursed limestone base and corner pylons, cornice hoods on scroll consoles, terraces and steps that follow the live ground,
the west suite block as it is today, gate numbers on the east side, the Grange statue (position from OSM node 1579076639). Facts: memorial.md, round 5."""
from memorial_common import *
from live_ground import ground

_c, _s = math.cos(math.radians(YAW)), math.sin(math.radians(YAW))
def gy(a, b):
    """live ground height in the stadium frame"""
    return ground(OW[0] + a * _c + b * _s, OW[1] - a * _s + b * _c) - SITE.y
def low(sgn, b, out=(0, 1.5, 3)): return min(gy(sgn * (AO_ + d), b + e) for d in out for e in (-.8, 0, .8))
def lohi(x, y): return (x, y) if x < y else (y, x)


def slab_out(m, slot, sgn, d0, d1, y0, y1, b0, b1, bevel=0.0, base=AO_, **kw):
    """box on an east or west wall: d0..d1 metres out from the wall plane"""
    lo, hi = lohi(sgn * (base + d0), sgn * (base + d1)); m.box(slot, lo, y0, b0, hi, y1, b1, bevel=bevel, **kw)


def extrude(m, slot, sgn, prof, b0, b1):
    """profile (out, y) extruded along the wall between b0 and b1"""
    A = [(sgn * (AO_ + o), y, b0) for o, y in prof]; B = [(x, y, b1) for x, y, _ in A]; c = np.mean(A + B, 0)
    m.poly(slot, A, normal=(0, 0, -1)); m.poly(slot, B, normal=(0, 0, 1)); n = len(prof)
    ar = sum(prof[i][0] * prof[(i + 1) % n][1] - prof[(i + 1) % n][0] * prof[i][1] for i in range(n))
    for i in range(n):
        j = (i + 1) % n; e = (prof[j][0] - prof[i][0], prof[j][1] - prof[i][1]); nr = (e[1], -e[0]) if ar > 0 else (-e[1], e[0])
        if math.hypot(*e) > 1e-4 and prof[i][0] + prof[j][0] > 1e-4: m.poly(slot, [A[i], A[j], B[j], B[i]], normal=(sgn * nr[0], nr[1], 0))


def base_course(m, sgn, gates):
    """Limestone base of two to five courses of true blocks (0.5 m high, 1.5 m long, joints broken): as many courses as the live ground leaves bare."""
    top = G_EW + 0.95; h = .5; L = 1.5; nb = int(2 * (CB - 2.4) / L)
    for i in range(nb):
        b0 = -CB + 2.4 + i * L; g = low(sgn, b0 + L / 2) - .25; k = 0
        while top - k * h > g:
            y1 = top - k * h; o = (k % 2) * L / 2; lo, hi = b0 + o + .006, b0 + o + L - .006
            for c in gates:
                if y1 - h > G_EW - .3 and lo < c + 1.82 and hi > c - 1.82:
                    if lo < c - 1.82: hi = min(hi, c - 1.82)
                    elif hi > c + 1.82: lo = max(lo, c + 1.82)
                    else: lo = hi
            if hi - lo > .12: slab_out(m, LIME, sgn, -.05, .15 if k else .13, y1 - h + .004, y1 - .004, lo, min(hi, CB - 2.3), bevel=.018)
            k += 1
    slab_out(m, LIME, sgn, -.02, .09, G_EW - 2.8, top - .02, -CB + 2.3, CB - 2.3)                                   # the joint face behind the blocks
    y = top
    for c0, c1 in zip([-CB + 2.3 - 1.85] + list(gates), list(gates) + [CB - 2.3 + 1.85]):                        # weathered top
        lo, hi = c0 + 1.85, c1 - 1.85
        if hi > lo: extrude(m, LIME, sgn, [(0, y - .02), (.15, y - .02), (.15, y + .02), (0, y + .12)], lo, hi)


def pylon(m, sgn, bs):
    """Ashlar limestone pylon at each end of the brick wall, ground to cornice (photographs West Exterior 2013, August 2004): smooth blocks 0.61 m high with open V joints."""
    b0, b1 = lohi(bs * (CB - 2.35), bs * (CB + .02)); top = Y_COL1 + 2.18; h = .61; g = low(sgn, (b0 + b1) / 2) - .3; n = int((top - g) / h); y = top; W = b1 - b0
    slab_out(m, LIME, sgn, -1.2, .09, g, top, b0 + .03, b1 - .03)
    for k in range(n):
        cut = b0 + W * (.62 if k % 2 else .36); y0 = max(y - h, g)
        for lo, hi in ((b0, cut), (cut, b1)): slab_out(m, LIME, sgn, -.02, .14 + (.1 if y < G_EW + 1.0 else 0), y0 + .006, y - .006, lo + .006, hi - .006, bevel=.02)
        y = y0


def gate(m, sgn, b, num=None):
    """Limestone gate head: architrave, frieze, cornice hood in four steps on two scrolled consoles (photographs of both walls), panel joints, number board on the east side."""
    yh = G_EW + 5.4
    slab_out(m, LIME, sgn, 0, .13, G_EW + 4.62, yh, b - 1.78, b + 1.78, bevel=.01)
    for i, (o, h) in enumerate(((.3, .1), (.5, .09), (.62, .15), (.74, .1))):
        y = yh + sum(q[1] for q in ((.3, .1), (.5, .09), (.62, .15), (.74, .1))[:i]); slab_out(m, LIME, sgn, 0, o, y, y + h, b - 1.72 - o, b + 1.72 + o, bevel=.018)
    slab_out(m, 'steel', sgn, 0, .7, yh + .44, yh + .47, b - 2.4, b + 2.4)                                           # lead flashing
    pr = [(0, yh - 1.15), (.12, yh - 1.15), (.2, yh - 1.08), (.24, yh - .98), (.2, yh - .86), (.17, yh - .7), (.2, yh - .52), (.31, yh - .4), (.42, yh - .3), (.47, yh - .18), (.45, yh - .05), (.4, yh), (0, yh)]
    for s_ in (-1, 1): extrude(m, LIME, sgn, pr, b + s_ * 1.55 - .15, b + s_ * 1.55 + .15)
    for s_ in (-1, 1):                                                                                                # inner bead of the door frame
        slab_out(m, LIME, sgn, .12, .17, G_EW + .1, G_EW + 4.56, b + s_ * 1.3 - .06, b + s_ * 1.3 + .06, bevel=.012)
    if num is not None:
        slab_out(m, 'white_smooth', sgn, .02, .09, G_EW + 3.35, G_EW + 4.35, b - 3.15, b - 2.05, bevel=.01); lettering(m, 'paint_black', str(num), (sgn * (AO_ + .1), G_EW + 3.55, b - 2.6), (sgn, 0), height=.55, depth=.012, weight=.17)


def terrace(m, sgn, gates):
    """In front of every gate: a landing at door level and as many steps as the live ground asks for, low concrete cheeks, black pipe rails (photographs of the west front)."""
    for b in gates:
        g = min(gy(sgn * (AO_ + d), b + e) for d in (3, 5) for e in (-2, 0, 2)); drop = G_EW + .05 - g
        if drop < .22: slab_out(m, 'concrete', sgn, .1, 1.5, g - .5, G_EW + .05, b - 1.75, b + 1.75, bevel=.015); continue
        n = max(1, math.ceil(drop / .165)); r = drop / n; land = 1.9; hw = 2.3; slab_out(m, 'concrete', sgn, .1, land, g - .6, G_EW + .05, b - hw, b + hw, bevel=.015)
        for i in range(1, n): slab_out(m, 'concrete', sgn, land + (i - 1) * .33, land + i * .33, g - .6, G_EW + .05 - i * r, b - hw, b + hw, bevel=.012)
        run = land + (n - 1) * .33
        for s_ in (-1, 1):
            bb = b + s_ * (hw + .16); pr = [(.1, g - .6), (run + .3, g - .6), (run + .3, g + .32), (land, G_EW + .3), (.1, G_EW + .3)]; extrude(m, 'concrete', sgn, pr, bb - .16, bb + .16)
            if drop > .45:
                P = lambda o, y: (sgn * (AO_ + o), y, bb); q = [P(.35, G_EW + 1.2), P(land, G_EW + 1.2), P(run + .2, g + 1.25)]
                for u, v in zip(q, q[1:]): m.beam('paint_black', u, v, .05); m.beam('paint_black', (u[0], u[1] - .42, bb), (v[0], v[1] - .42, bb), .035)
                for u, f in zip(q, (G_EW + .28, G_EW + .28, g + .3)): m.beam('paint_black', (u[0], f, bb), u, .05)


def wall_details(m, sgn, gates):
    """movement joints in the brick, wall lights under the string course (photographs of both walls)"""
    for k in range(len(gates) + 1):
        b = gates[0] - GATE_P / 2 + k * GATE_P
        if abs(b) < CB - 3: slab_out(m, 'interior', sgn, -.02, .006, G_EW + 1.05, Y_STR - .56, b - .016, b + .016)
        b += GATE_P / 2 - 1.0
        if abs(b) < CB - 3: slab_out(m, 'white_smooth', sgn, 0, .3, Y_STR - 1.05, Y_STR - .7, b - .25, b + .25, bevel=.02); slab_out(m, 'lamp', sgn, .04, .26, Y_STR - 1.07, Y_STR - 1.04, b - .2, b + .2)


def limb(m, slot, pts, rad, segs=9):
    """tapered tube through points, closed ends"""
    P = [V3(p) for p in pts]; n = len(P); R = []
    for i, p in enumerate(P):
        t = unit(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]); u = unit(np.cross(t, (0.13, 0.21, 1.0))); w = np.cross(t, u); r = rad[i]; r = (r, r) if np.isscalar(r) else r
        R.append([p + u * r[0] * math.cos(a) + w * r[1] * math.sin(a) for a in np.linspace(0, 2 * math.pi, segs, endpoint=False)])
    V = [q for r in R for q in r] + [P[0], P[-1]]; F = []
    for i in range(n - 1):
        for j in range(segs): a, b, c, d = i * segs + j, i * segs + (j + 1) % segs, (i + 1) * segs + (j + 1) % segs, (i + 1) * segs + j; F += [(a, b, c), (a, c, d)]
    for j in range(segs): F += [(len(V) - 2, (j + 1) % segs, j), (len(V) - 1, (n - 1) * segs + j, (n - 1) * segs + (j + 1) % segs)]
    m.mesh(slot, np.array(V), np.array(F), crease=60, fix=True)


def grange(m):
    """Red Grange statue, 12 ft, 2009 (source 2): a running figure, ball under the left arm, right arm stretched out, on a round pale drum behind a brick wall with a stone coping
    (photograph of the west front). Place: OSM node 1579076639. Own figure from limbs: a likeness is not attempted."""
    a, b = -112.7, -.4; g = min(gy(a + x, b + z) for x in (-2, 0, 2) for z in (-7, 0, 7)); w0, w1 = a - 1.9, a - 1.5
    with m.part('grange'):
        m.box(BRICK, w0, g - .5, b - 7.5, w1, g + 1.75, b + 7.5); m.box(LIME, w0 - .08, g + 1.75, b - 7.6, w1 + .08, g + 1.95, b + 7.6, bevel=.02)
        for s_ in (-1, 1): z0, z1 = lohi(b + s_ * 7.1, b + s_ * 7.5); m.box(BRICK, w1, g - .5, z0, a + 1.4, g + 1.75, z1); z0, z1 = z0 - .08, z1 + .08; m.box(LIME, w1, g + 1.75, z0, a + 1.5, g + 1.95, z1, bevel=.02)
        m.box('bronze_dark', w0 - .05, g + .75, b - 1.5, w0 + .02, g + 1.3, b + 1.5, bevel=.015)
        m.lathe(LIME, [(0, g - .5), (1.5, g - .5), (1.5, g + 2.05), (1.4, g + 2.15), (1.4, g + 2.6), (0, g + 2.6)], centre=(a, 0, b), segs=m.q(28)); S = 2.0; T = 'bronze_dark'
        m.lathe(T, [(0, g + 2.6), (.95, g + 2.6), (.9, g + 2.74), (0, g + 2.76)], centre=(a, 0, b), segs=m.q(18))
        if m.lod: limb(m, T, [(a, g + 2.7, b - .3), (a, g + 4.7, b), (a, g + 6.3, b + .4)], (.3, .42, .2), 6); return
        with m.at((a, g + 2.74, b), yaw=-90, scale=S):                       # local +x = running direction (south), z = side
            limb(m, T, [(-.03, .9, 0), (0, 1.02, 0), (.05, 1.2, 0), (.1, 1.38, 0), (.13, 1.5, 0), (.15, 1.56, 0)], [(.13, .17), (.14, .18), (.12, .16), (.14, .21), (.12, .2), (.06, .08)], 12)
            limb(m, T, [(.15, 1.52, 0), (.18, 1.62, 0)], (.06, .06)); limb(m, T, [(.14, 1.62, 0), (.17, 1.66, 0), (.2, 1.75, 0), (.19, 1.83, 0), (.17, 1.86, 0)], (.06, .1, .125, .09, .03), 12)
            limb(m, T, [(0, .98, .1), (.2, .86, .11), (.4, .76, .1), (.34, .58, .1), (.24, .36, .1)], (.11, .1, .075, .07, .045)); limb(m, T, [(.2, .36, .1), (.3, .31, .1), (.42, .27, .1)], (.05, .055, .03))
            limb(m, T, [(0, .98, -.1), (.0, .74, -.1), (-.02, .52, -.1), (-.14, .32, -.1), (-.24, .1, -.1)], (.11, .095, .07, .068, .045)); limb(m, T, [(-.27, .05, -.1), (-.14, .04, -.1), (0, .02, -.1)], (.05, .05, .035))
            limb(m, T, [(.12, 1.46, .19), (.3, 1.4, .27), (.46, 1.42, .3), (.62, 1.5, .31), (.74, 1.55, .31), (.84, 1.6, .31)], (.075, .062, .05, .045, .032, .03))
            limb(m, T, [(.12, 1.46, -.19), (-.02, 1.3, -.29), (-.12, 1.18, -.32), (.02, 1.13, -.3), (.18, 1.12, -.22)], (.075, .062, .05, .045, .03)); limb(m, T, [(-.12, 1.21, -.24), (-.05, 1.22, -.24), (.05, 1.23, -.24), (.15, 1.24, -.24), (.22, 1.25, -.24)], (.02, .07, .088, .07, .02), 10)


def west_suites(m):
    """West side as it is since 2008 (photograph of the west front; boxes from the lidar: roof 42.3 over b -58..58, 47.2 and 49 over the middle, pale frame a -97.4..-93.4, b -16..12, top 38.5):
    dark glass walls in a pale grey metal grid of 3.9 m bays, two storeys each; recessed plain glass beside the middle; two lower glass towers and a higher one; in front a white portal
    of five round columns with pale panels. The big word on the panels is a wordmark and is left out."""
    G, M, W = 'glass', 'white_smooth', 'white_smooth'; ax = -91.7; near = m.lod == 0; bc = -2.0
    with m.part('west suites'):
        for a0, a1, b0, b1, y1 in ((ax, -72, -58, 58, 42.0), (-84, -75, -22, 20, 47.0), (-88.5, -75, bc - 17.3, bc - 10, 47.0), (-88.5, -75, bc + 10, bc + 17.3, 47.0), (-90.5, -75, bc - 7.4, bc + 7.4, 48.8)):
            m.box(M, a0, Y_ATTIC_W if y1 < 43 else 41.9, b0, a1, y1, b1); m.box(M, a0 - .12, y1, b0 - .12, a1 + .12, y1 + .3, b1 + .12, bevel=.03 if near else 0)
        def glaz(a, b0, b1, y0, y1, nb, ny, bar, thick):
            """glass skin with a grid standing proud, on a face that looks west"""
            m.box(G, a - .06, y0, b0, a, y1, b1, faces='x')
            if m.lod >= 2: return
            for b in np.linspace(b0, b1, nb + 1): m.box(bar, a - .06 - thick, y0, b - thick / 2, a, y1, b + thick / 2, faces='xzZ')
            for y in np.linspace(y0, y1, ny + 1): m.box(bar, a - .05 - thick, y - thick / 2, b0, a, y + thick / 2, b1, faces='xyY')
        for b0, b1 in ((-57.8, bc - 22), (bc + 22, 57.8)):
            nb = round((b1 - b0) / 3.9)
            if near: glaz(ax, b0, b1, 30.5, 41.6, nb * 3, 9, 'paint_black', .05)
            m.box(G, ax - .06, 30.5, b0, ax, 41.6, b1, faces='x')
            for b in np.linspace(b0, b1, nb + 1): m.box(M, ax - .42, 30.0, b - .24, ax, 42.0, b + .24, faces='xzZ')
            for y in (30.3, 34.2, 38.0, 41.8): m.box(M, ax - .36, y - .22, b0, ax, y + .22, b1, faces='xyY')
        for s_ in (-1, 1): lo, hi = lohi(bc + s_ * 17.4, bc + s_ * 21.7); glaz(ax, lo, hi, 30.5, 41.4, 3, 7, 'paint_black', .07)
        glaz(ax, bc - 17.2, bc + 17.2, 30.5, 41.6, 24, 8, M if near else 'paint_black', .07)
        for b0, b1, a, y1, n in ((bc - 17.2, bc - 10.1, -88.5, 46.7, 5), (bc + 10.1, bc + 17.2, -88.5, 46.7, 5), (bc - 7.3, bc + 7.3, -90.5, 48.5, 10)): glaz(a, b0, b1, 42.4, y1, n, 4, 'paint_black' if near else M, .07)
        # white portal
        b0, b1, a0, a1, y0, y1 = -16.0, 12.0, -97.4, -93.4, Y_ENT + .6, 38.5; bv = .06 if near else 0
        m.box(W, a0, y1 - .55, b0, a1 + 1.7, y1, b1, bevel=bv); m.box(W, a0 + .5, y1 - 2.1, b0 + .5, a1 + 1.7, y1 - .55, b1 - .5, bevel=bv)
        for b in (b0 + .75, b1 - .75): m.box(W, a0 + .4, y0 - .6, b - .75, a1 + 1.7, y1 - .5, b + .75, bevel=bv)
        m.box('concrete', a0 + .3, y0 - .6, b0, a1 + 1.7, y0, b1); ap = a1 - .6
        m.box(W, ap, y0, b0 + 1.4, a1, y1 - 2, b1 - 1.4, faces='x')
        if m.lod < 2:
            cs = np.linspace(b0 + 1.5, b1 - 1.5, 7)
            for c in cs[1:-1]: m.lathe(W, [(.42, y0), (.42, y1 - 2.05)], centre=(a0 + 1.4, 0, c), segs=m.q(16), crease=50) if False else tube(m, W, a0 + 1.4, c, .42, y0, y1 - 2.05, m.q(16))
            for i in range(6):
                lo, hi = cs[i] + .1, cs[i + 1] - .1; m.box(G, ap - .05, y0 + .1, lo, ap, y0 + 1.5, hi, faces='x')
                if near:
                    for y in np.linspace(y0 + 1.6, y1 - 2.2, 5): m.box('concrete', ap - .09, y - .04, lo, ap, y + .04, hi, faces='xyY')
                    for b in np.linspace(lo, hi, 5): m.box('concrete', ap - .08, y0 + .1, b - .03, ap, y1 - 2.1, b + .03, faces='xzZ')
        # field side: three floors of blue-dark glass between pale bands, pushed out over the club level (photographs from the field)
        for y0_, y1_ in ((31.0, 33.0), (34.2, 36.6), (37.8, 40.2)): m.box(G, -72.0, y0_, -57.5, -71.92, y1_, 57.5, faces='X')
        m.box(G, -75, 42.6, -21, -74.92, 45.8, 19, faces='X')
        if near:
            for b in np.linspace(-57.5, 57.5, 60): m.box(M, -72, 30.9, b - .05, -71.84, 40.3, b + .05, faces='XzZ')


def tube(m, slot, a, b, r, y0, y1, segs):
    with m.open_ok(): m.lathe(slot, [(r, y0), (r, y1)], centre=(a, 0, b), segs=segs, crease=50)
