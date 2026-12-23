"""Lincoln Hall, 702 S Wright St, Urbana. Facts and sources: lincoln.md.   .venv/bin/python tools/hero/lincoln.py [--dry]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quad_lib import *
BR, BB, TC, SL, CU, CD = 'brick_quad', 'brick_quad_low', 'limestone_pale', 'slate', 'copper', 'copper_dark'
INSET, OVER = 1.1, 1.9                 # walls stand 1.1 m inside the roof outline of the map: east front 70.4 m = the documented 230 ft
PL, BELT0, BELT1, EAVE, GUT = .95, 4.45, 5.2, 15.5, 16.2
RIDGE, GR = 20.1, .41
QUOTES = {'N': [["WITH MALICE TOWARD NONE", "WITH CHARITY FOR ALL"], ["IN GIVING FREEDOM TO THE SLAVE", "WE ASSURE FREEDOM TO THE FREE", "HONORABLE ALIKE IN WHAT WE GIVE", "AND WHAT WE PRESERVE"]],
          'S': [["THAT THIS NATION UNDER GOD", "SHALL HAVE A NEW BIRTH OF FREEDOM"], ["SLAVERY IS FOUNDED IN THE", "SELFISHNESS OF MANS NATURE", "OPPOSITION TO IT", "IN HIS LOVE OF JUSTICE"]],
          'W': [["NO MAN IS GOOD ENOUGH", "TO GOVERN ANOTHER MAN", "WITHOUT THAT OTHERS CONSENT"]]}
site = Site('Lincoln Hall'); T = Terrain(site, .05); LO = T.low; ring0 = ccw(site.local(site.ring)); wall = offset_ring(ring0, -INSET)

def scene(m, F, u, k):
    """ten original low-relief compositions (not copies of the terra-cotta panels): people, tools, water, a desk, a crowd"""
    v = 9.0; f = lambda du, h=1.06, **kw: figure(m, F, TC, u + du, v, h, **kw)
    def bar(a, b, c, e, d=.05):
        with m.open_ok(): m.relief(TC, F, np.array([(u + a, v + b), (u + c, v + b), (u + c, v + e), (u + a, v + e)]), d)
    if k == 0: f(-.45, arm=.95, lean=.1); f(.55, arm=-.6); bar(-.1, 0, .35, .22); bar(-1.1, 0, -.75, .5); bar(.95, 0, 1.15, .7)
    elif k == 1: bar(-1.1, .02, 1.1, .17); f(-.6, .85, arm=.4); f(.1, .75, seated=True); f(.75, .85, lean=.12, arm=.8); bar(-1.2, 0, 1.2, .05)
    elif k == 2: bar(-.5, 0, .5, .3); f(0, .8, arm=.9); f(-.95, .8); f(-.68, .72); f(.75, .75, arm=-.6); f(1.02, .8)
    elif k == 3: f(-.5, arm=.6); f(.45, arm=-.6); bar(-.12, 0, .1, .55); bar(-1.15, 0, -.95, 1.0); bar(.95, 0, 1.15, 1.0)
    elif k == 4: bar(-.6, 0, .6, .25); f(-.25, .85, arm=1.0); f(.28, .82); f(-.95, .8, arm=.4); f(.95, .8, arm=-.4)
    elif k == 5: bar(-.45, 0, .3, .42); f(-.72, seated=True); f(.6, arm=-.5); f(1.0, .92); bar(-1.15, .5, -.95, 1.02)
    elif k == 6: f(-.8, arm=.7); f(-.35, .9); f(.1, .9); f(.5, .9); f(.92, arm=-.7)
    elif k == 7: bar(-1.05, 0, -.85, 1.05); bar(-.35, 0, -.17, 1.05); bar(.35, 0, .53, 1.05); f(-.6, .85); f(.08, .85, arm=.6); f(.82, .9, arm=-.4)
    elif k == 8: bar(-.2, 0, .9, .35); f(-.55, arm=.5); f(.35, .8, lean=-.1); f(1.05, .88)
    else: f(-1.0, .82); f(-.6, .86, arm=.5); f(0, 1.0, arm=.9); f(.6, .86, arm=-.5); f(1.0, .82)

def cartouche(m, F, q, u, v):
    """oval portrait or shield at each end of a panel"""
    disc(m, F, TC, u, v, .24, .36, .07); disc(m, F, TC, u, v + .06, .13, .17, .13, n=8); q.box(TC, u - .16, u + .16, v + .36, v + .46, .1); q.box(TC, u - .06, u + .06, v - .66, v - .36, .07)

def bay_ops(us, lod):
    lo, up, pt = [], [], []
    if lod > 1: return [W(u, 3.5, .99, 3.3) for u in us], [W(u, 3.5, a, b) for u in us for a, b in ((5.45, 8.45), (10.45, 13.5))], [(u - 1.75, u + 1.75, BELT1, 13.86, TC) for u in us]
    for i, u in enumerate(us):
        for k in (-1, 0, 1):
            c = u + k * 1.17
            if lod == 1: lo.append(W(c, .9, 1.1, 3.2, fw=0)); up += [W(c, .9, 5.55, 8.35, fw=0), W(c, .9, 10.55, 13.4, fw=0)]; continue
            lo.append(W(c, .99, 1.12, 3.3, sill=None, rvs='wood_white'))
            up += [W(c, .99, 5.45, 8.45, sill=None), W(c, .99, 10.45, 13.5, sill=None)]
        pt.append((u - 1.95, u + 1.95, BELT1 - .1, 13.86, TC))
    return lo, up, pt

def bays(m, F, us, what):
    if m.lod > 1: return
    q = Q(m, F)
    for i, u in enumerate(us):
        w = 1.95
        if m.lod == 0:
            for a, b in ((-w, -w + .2), (w - .2, w)): q.box(TC, u + a, u + b, BELT1, 13.86, .1)
            for k in (-.585, .585): q.box(TC, u + k - .07, u + k + .07, 5.35, 8.5, .07, faces='flr'); q.box(TC, u + k - .07, u + k + .07, 10.45, 13.55, .07, faces='flr')
            q.box(TC, u - w - .04, u + w + .04, 13.72, 13.94, .16); q.box(TC, u - w, u + w, 5.2, 5.42, .12)
            q.box(TC, u - 1.75, u + 1.75, 8.66, 8.86, .1); q.box(TC, u - 1.8, u + 1.8, 10.2, 10.42, .17)
            for j in range(16): q.rect(TC, u - 1.72 + j * .215, u - 1.6 + j * .215, 10.1, 10.2, .05, .55)
            for k in range(7): q.box(BR, u + (k - 3) * .5 - .22, u + (k - 3) * .5 + .22, 3.32, 3.95, .035)      # flat brick arch over the ground-floor windows
            q.box(TC, u - 1.9, u + 1.9, .98, 1.12, .1)
            for k in (-1, 1): cartouche(m, F, q, u + k * 1.42, 9.5)
            c = what[i]
            if isinstance(c, int): q.rect(TC, u - 1.16, u + 1.16, 8.95, 10.06, .012, .68); q.box(TC, u - 1.16, u + 1.16, 8.88, 9.0, .1); scene(m, F, u, c)
            elif c:
                q.box(TC, u - 1.1, u + 1.1, 9.0, 10.0, .03); n = len(c); h = min(.17, .62 / n * .62)
                for j, t in enumerate(c): text(m, F, t, u, 9.5 + (n / 2 - j - .8) * h * 1.55, h, TC, d=.045, ao=.32, width=2.0, weight=.2)
            else:
                q.box(TC, u - 1.1, u + 1.1, 9.0, 10.0, .03)
                for j in range(3): q.rect(TC, u - .95 + .1 * j, u + .95 - .1 * j, 9.22 + j * .22, 9.3 + j * .22, .045, .45)
        else: q.box(TC, u - w, u + w, 10.2, 10.42, .17, faces='fb'); q.rect(TC, u - 1.1, u + 1.1, 9.0, 10.0, .02, .72)
    q.flush()

def shield(m, F, u):
    """copper tablet with a wreath under the eave at the corners"""
    if m.lod > 1: return
    q = Q(m, F); q.box(CD, u - .75, u + .75, 12.6, 15.0, .12); q.box(CD, u - .5, u + .5, 12.35, 12.6, .16); q.box(CD, u - .2, u + .2, 12.0, 12.35, .2); q.flush()
    if m.lod == 0:
        disc(m, F, CU, u, 13.75, .62, .85, .2, n=16); disc(m, F, CD, u, 13.75, .46, .66, .23, n=14); disc(m, F, CU, u, 14.75, .24, .28, .34, n=8)
        for j in range(3): Q2 = Q(m, F); Q2.rect(CU, u - .32, u + .32, 13.42 + j * .27, 13.56 + j * .27, .245, .8); Q2.flush()

def frontispiece(m, F, c):
    """Quad entrance: brick piers, a terra-cotta arch with a lunette, cornice and balustrade, steps and the two bronze lamp standards"""
    q = Q(m, F); D = .95; w0, w1 = 2.55, 4.55; lod = m.lod; g0 = LO
    for s in (-1, 1):
        a, b = sorted((c + s * w0, c + s * w1)); q.box(TC, a - .06, b + .06, g0, PL, D + .08); q.box(BR if lod == 0 else BR, a, b, PL, 8.4, D, faces='flr')
        if lod == 0:
            for j in range(12): q.box(BR, a - .02, a + (.45 if j % 2 else .3), 1.1 + j * .55, 1.55 + j * .55, D + .03, D - .2, 'flrtb'); q.box(BR, b - (.45 if j % 2 else .3), b + .02, 1.1 + j * .55, 1.55 + j * .55, D + .03, D - .2, 'flrtb')
            u = (a + b) / 2; q.box(TC, u - .62, u + .62, 6.6, 8.5, D + .12, D); q.box(TC, u - .35, u + .35, 6.25, 6.6, D + .1, D)
            G = WallFrame(F.P(0, 0, -D - .12)[[0, 2]], F.P(F.L, 0, -D - .12)[[0, 2]]); disc(m, G, TC, u, 7.55, .42, .6, .06); disc(m, G, TC, u, 7.6, .26, .38, .1, n=9)
            for k in (-1, 1): m.relief(TC, G, np.array([(u + k * .1, 8.15), (u + k * .75, 8.55), (u + k * .7, 8.25), (u + k * .2, 7.95)][::k]), .12)      # spread wings above the shield
    # recessed terra-cotta field with doors and lunette
    H = 8.4; R = 1.95; sp = 5.5; d = .55
    G = WallFrame(F.P(c - w0, 0, -d)[[0, 2]], F.P(c + w0, 0, -d)[[0, 2]]); wd = 2 * w0; mid = w0
    dr = [W(mid + k * 1.12, 1.08 if k == 0 else 1.08, 1.0, 3.35, kind='door', grid=(2 if k == 0 else 1, 1), frame='oak', sill=None, rv=.5, lit=.05) for k in (-1, 0, 1)] + [W(mid + k * 1.12, 1.08, 3.5, 4.35, rail=False, grid=(5, 4), fw=.05, bar=.03, sill=None, rv=.5, frame='oak', lit=.04) for k in (-1, 0, 1)]
    lun = W(mid, 2 * R, sp - .02, sp + R, head='round', rail=False, grid=(5, 1), fw=.12, sill=None, rv=.5, lit=.03); lun.vs = sp
    gwall(m, G.p0, G.p1, g0, H, TC, (), dr + [lun])
    q.box(TC, c - w0, c + w0, 4.55, 5.3, d + .22, 0, 'ftb'); q.box(TC, c - w0, c + w0, 5.3, 5.48, d + .34, 0, 'ftb')
    if lod == 0:
        for s in (-1, 1): m.column(TC, *F.P(c + s * 2.12, 0, -d - .3)[[0, 2]], 1.0, 3.55, .2, order='tuscan', segs=12, yaw=0)
        t = np.linspace(0, math.pi, 17); ou = np.stack([mid + (R + .55) * np.cos(t), sp + (R + .55) * np.sin(t)], 1); inn = np.stack([mid + (R + .05) * np.cos(t), sp + (R + .05) * np.sin(t)], 1)
        with m.open_ok(): m.relief(TC, G, np.vstack([ou, inn[::-1]]), .14)
        for k in range(15):
            a = math.pi * (k + .5) / 15; r = R + .3; disc(m, G, TC, mid + r * math.cos(a), sp + r * math.sin(a), .09, .09, .2, n=6, ao=.75)
        q.box(TC, c - .2, c + .2, sp + R - .02, sp + R + .75, d + .3, d)
        q.box(TC, c - .35, c + .35, 4.0, 4.75, d + .12, d); disc(m, G, TC, mid, 4.45, .25, .33, .2, n=9)
    q.box(TC, c - w1 - .05, c + w1 + .05, H, 9.35, D + .06); q.box(TC, c - w1 - .3, c + w1 + .3, 9.35, 9.62, D + .3); q.box(TC, c - w1 - .5, c + w1 + .5, 9.62, 9.95, D + .55)
    if lod == 0:
        for j in range(28): u = c - w1 + .17 + j * (2 * w1 - .34) / 27; q.box(TC, u - .07, u + .07, 9.18, 9.35, D + .22, D, 'flrb')
        E2 = WallFrame(F.P(0, 0, -D - .06)[[0, 2]], F.P(F.L, 0, -D - .06)[[0, 2]]); text(m, E2, 'LINCOLN HALL', c, 8.66, .42, TC, ao=.3, width=6.0, weight=.18, spacing=.6)
    # balustrade
    y = 9.95; q.box(TC, c - w1 - .1, c + w1 + .1, y, y + .14, D + .15, D - .25); q.box(TC, c - w1 - .1, c + w1 + .1, y + .82, y + 1.0, D + .17, D - .27, 'flrtbk')
    for s in (-1, 1): a, b = sorted((c + s * (w1 + .1), c + s * (w1 - 1.7))); q.box(TC, a, b, y + .14, y + .82, D + .12, D - .22, 'flrk'); q.box(TC, *sorted((c + s * (w1 + .1), c + s * (w1 - .25))), y, y + 1.0, D - .22, 0, 'lrt')
    if lod == 0:
        bal = Model('b'); bal.lathe(TC, [(.05, 0), (.09, .16), (.05, .34), (.045, .5), (.075, .68)], segs=6); n = 19
        m.array(bal, [tuple(F.P(c - w1 + 1.95 + (2 * w1 - 3.9) * j / (n - 1), y + .14, -D + .05)) for j in range(n)])
    elif lod == 1: q.rect(TC, c - 2.8, c + 2.8, y + .14, y + .82, D, .6)
    if lod < 3: roof(m, TC, [F.P(c - w1 - .5, 9.94, 0), F.P(c + w1 + .5, 9.94, 0), F.P(c + w1 + .5, 9.94, -D - .55), F.P(c - w1 - .5, 9.94, -D - .55)])
    q.flush()
    # landing, steps, lamp pedestals
    T.stairs(m, F, TC, c - 2.95, c + 2.95, 1.0, .34, d0=1.5)
    q = Q(m, F)
    for s in (-1, 1):
        a = c + s * 3.75; q.box(TC, a - .8, a + .8, g0, 1.15, 2.6, 0, 'flrt')
        if lod == 0:
            p = F.P(a, 0, -1.85); q.box('copper_dark', a - .28, a + .28, 1.15, 1.45, 2.13, 1.57)
            m.lathe('copper_dark', [(.24, 1.45), (.2, 1.7), (.1, 1.85), (.085, 3.1), (.14, 3.25), (.05, 3.35), (.05, 3.6)], centre=(p[0], 0, p[2]), segs=8)
            for du, vv, r in ((0, 3.85, .25), (-.45, 3.35, .17), (.45, 3.35, .17)):
                e = F.P(a + du, 0, -1.85); m.lathe('lamp', [(0, vv - r), (r * .75, vv - r * .65), (r, vv), (r * .75, vv + r * .65), (0, vv + r)], centre=(e[0], 0, e[2]), segs=8)
                if du: q.box('copper_dark', min(a, a + du), max(a, a + du), 3.08, 3.15, 1.88, 1.82)
    q.flush()

def build(lod):
    m = Model('lincoln', lod=lod, seed=4); n = len(wall); qn = {k: list(v) for k, v in QUOTES.items()}
    for i in range(n):
        a, b = wall[i], wall[(i + 1) % n]; s, L = side(wall, i)
        with m.part('wall ' + s):
            us, what = [], []
            if s == 'E':
                # the map splits the east front in two edges: build it once, on the first, from corner to corner
                if side(wall, i - 1)[0] == 'E': continue
                b = wall[(i + 2) % n]; F = WallFrame(a, b); L = F.L; c = L / 2; off = [7.3 + 5.35 * k for k in range(5)]; us = [c - o for o in off[::-1]] + [c + o for o in off]; what = list(range(10))
            elif L < 2: pass
            elif s in 'NS':
                us = list(np.linspace(6.6, L - 6.6, 10));
                near = range(5) if a[0] > b[0] else range(5, 10)      # quotations stand on the five bays next to the Quad (the 1911 wings)
                what = [None] * 10
                for j, k in enumerate(near): what[k] = qn[s][j % 2]
            elif L > 25: us = [L / 2 + (k - 2.5) * 5.35 for k in range(6)]; us = [u for k, u in enumerate(us)]; what = [qn['W'][0] if k in (1, 4) else None for k in range(6)]
            elif L > 12: us = [L / 2 - 2.9, L / 2 + 2.9]; what = [None, None]
            LOW[i] = us; lo, up, pt = bay_ops(us, lod); F = WallFrame(a, b); wins3 = []
            if s == 'E': c = F.L / 2; up += [W(c + k * 1.17, .99, 11.25, 13.5, sill=None) for k in (-1, 0, 1)]; pt.append((c - 1.9, c + 1.9, 11.0, 13.8, TC))
            gwall(m, a, b, LO, BELT0 + .3, BB, [(0, F.L, LO, PL, TC)], lo); gwall(m, a, b, BELT0 + .3, 14.9, BR, pt, up); bays(m, F, us, what)
            if lod < 3 and lod != 2: q = Q(m, F); q.box(CD, 0, F.L, 14.88, 15.5, .1, faces='fb'); q.flush()
            else: gwall(m, a, b, 14.9, 15.5, CD if lod == 2 else BR)
            if L > 12 and s in 'ENS':
                for u in (1.75, F.L - 1.75): shield(m, F, u)
            if s in 'NS' or s == 'E':
                if s == 'E': frontispiece(m, F, F.L / 2)
    if lod == 0:       # ground floor: every sixth course is set back, seen as shadow lines between the windows
        for i in range(n):
            if side(wall, i)[1] > 2 and not (side(wall, i)[0] == 'E' and side(wall, i - 1)[0] == 'E'):
                F = WallFrame(wall[i], wall[(i + 2) % n] if side(wall, i)[0] == 'E' else wall[(i + 1) % n]); us = LOW.get(i, []); e = [0] + [x for u in us for x in (u - 1.8, u + 1.8)] + [F.L]; q = Q(m, F)
                for a, b in zip(e[::2], e[1::2]):
                    for j in range(6): q.rect(BB, a, b, 1.5 + j * .47, 1.545 + j * .47, .004, .3)
                q.flush()
    with m.part('west porch'):       # lidar: 8.4 m wide, 4 m deep, 5.5 m high; its face is not confirmed, kept plain
        x0, x1, z0, z1 = -25.2, -18.5, -3.2, 5.2; r = rect_ring(x0, z0, x1, z1)
        for i in range(4):
            if side(r, i)[0] != 'E': gwall(m, r[i], r[(i + 1) % 4], LO, 5.0, BB, [(0, 9, LO, PL, TC)], [W(4.2 + k * 2.1, 1.6, .1, 3.1, kind='door', grid=(2, 1), frame='oak', rv=.3, sill=None, lit=.1) for k in (-1, 0, 1)] if side(r, i)[0] == 'W' else [W(2.4, 1.2, 1.4, 3.4, sill=None)])
        m.box(TC, x0 - .15, 5.0, z0 - .15, x1, 5.45, z1 + .15, faces='xzZYy', slots={'Y': 'roof_flat'})
    belt(m, TC, wall, PL, [(-.05, 0), (.14, 0), (.14, .1), (.05, .18), (-.05, .18)]); belt(m, TC, wall, BELT0, [(-.05, 0), (.12, 0), (.16, .22), (.3, .38), (.34, .55), (.2, .75), (-.05, .75)])
    E = offset_ring(np.array([ring0[k] for k in corners()]), OVER - INSET); W4 = np.array([wall[k] for k in corners()]); I4 = offset_ring(W4, -1.2)
    # soffit, gutter, brackets
    if lod < 3:
        for i in range(4):
            a, b, c, d = E[i], E[(i + 1) % 4], I4[(i + 1) % 4], I4[i]; m.poly(CD, [(a[0], EAVE, a[1]), (b[0], EAVE, b[1]), (c[0], EAVE, c[1]), (d[0], EAVE, d[1])], normal=(0, -1, 0))
        m.sweep(CU, [(-.1, 0), (0, 0), (.1, .3), (.12, .7), (-.1, .7)] if lod == 0 else rect_section(-.1, .1, 0, .7), E, closed=True, y=EAVE)
    if lod == 0:
        for i in range(4):
            F = WallFrame(W4[i], W4[(i + 1) % 4]); q = Q(m, F); k = int(F.L / 1.34)
            for j in range(k + 1): u = .1 + (F.L - .2) * j / k; q.box(CD, u - .11, u + .11, EAVE - .28, EAVE, OVER - .25, 0, 'flrb')
            q.flush()
    hipped(m, E, lod); return m

LOW = {}
def corners(): return [i for i in range(len(ring0)) if abs(ring0[i][1]) > 30]

def hipped(m, E, lod):
    """slate roof round the court: outer slopes, ridge ring, inner slopes (lidar: ridge 20.1 m, 8.7 m in from the edge), theatre roofs in the middle"""
    dist = 9.5; O = [(p[0], GUT, p[1]) for p in E]; R2 = offset_ring(E, -dist); R = [(p[0], RIDGE, p[1]) for p in R2]
    for i in range(4): j = (i + 1) % 4; roof(m, SL, [O[i], O[j], R[j], R[i]])
    xs = sorted(p[0] for p in R2); zs = sorted(p[1] for p in R2); x0, x1, z0, z1 = np.mean(xs[:2]), np.mean(xs[2:]), np.mean(zs[:2]), np.mean(zs[2:]); ix0, ix1, iz0, iz1 = -7.5, 27.3, -17.5, 17.7; h = lambda d: RIDGE - GR * d
    dw, de, dn, ds = ix0 - x0, x1 - ix1, iz0 - z0, z1 - iz1
    roof(m, SL, [(x0, RIDGE, z0), (x1, RIDGE, z0), (ix1, h(de), z0 + de), (ix1, h(dn), iz0), (ix0, h(dn), iz0), (ix0, h(dw), z0 + dw)][:6]); roof(m, SL, [(x0, RIDGE, z1), (x1, RIDGE, z1), (ix1, h(de), z1 - de), (ix1, h(ds), iz1), (ix0, h(ds), iz1), (ix0, h(dw), z1 - dw)])
    roof(m, SL, [(x1, RIDGE, z0), (x1, RIDGE, z1), (ix1, h(de), z1 - de), (ix1, h(de), z0 + de)]); roof(m, SL, [(x0, RIDGE, z0), (x0, RIDGE, z1), (ix0, h(dw), z1 - dw), (ix0, h(dw), z0 + dw)])
    if lod == 3: roof(m, SL, [(ix0, 12.7, iz0), (ix1, 12.7, iz0), (ix1, 12.7, iz1), (ix0, 12.7, iz1)]); return
    for p, q_, yy in (((ix0, iz0), (ix0, iz1), h(dw)), ((ix1, iz1), (ix1, iz0), h(de)), ((ix0, iz1), (ix1, iz1), h(ds)), ((ix1, iz0), (ix0, iz0), h(dn))):      # court walls face inward
        L = math.dist(p, q_); wn = [W(u, 1.6, v, v + 2.3, grid=(2, 1), sill=None) for v in (6.0, 10.6) for u in np.arange(3, L - 2, 4.6)] if lod < 2 else []
        if lod == 0:
            for w in wn: w.grid = (2, 1)
        gwall(m, p, q_, 2.0, yy, BB, (), wn if p[0] != q_[0] else [], big=12)
    m.box('roof_flat', ix0, 2.0, iz0, ix1, 2.2, iz1, faces='Y'); m.box('roof_flat', 23.6, 2.0, iz0, ix1, 14.3, iz1, faces='xY', slots={'x': BB})
    m.box('roof_flat', -3.0, 2, -13, 23.6, 10.3, 12.5, faces='xzZY', slots={'x': BB, 'z': BB, 'Z': BB}); m.box('roof_flat', ix0, 2, -9.5, -3.0, 18.0, 9.5, faces='XzZY', slots={'X': BB, 'z': BB, 'Z': BB})
    a, b, c, d = -4.6, 20.9, -8.8, 8.8; m.box(BB, a, 10.2, c, b, 12.2, d, faces='xXzZ')
    roof(m, 'roof_flat', [(a, 12.2, c), (b, 12.2, c), (b, 13.3, 0), (a, 13.3, 0)]); roof(m, 'roof_flat', [(a, 12.2, d), (b, 12.2, d), (b, 13.3, 0), (a, 13.3, 0)])
    for x in (a, b): m.poly(BB, [(x, 12.2, c), (x, 12.2, d), (x, 13.3, 0)], normal=(-1 if x == a else 1, 0, 0))
    for x, z in ((-7.2, -23.2), (24.7, 23.8)): m.box(CD, x - 1.9, 17.5, z - 1.3, x + 1.9, 20.5, z + 1.3, faces='xXzZY')     # lidar: two roof houses

if __name__ == '__main__':
    info = site.info(); wr = np.round(wall + np.array(site.anchor), 2).reshape(-1).tolist(); F = WallFrame(wall[[i for i in range(len(wall)) if side(wall, i)[0] == 'E'][0]], wall[([i for i in range(len(wall)) if side(wall, i)[0] == 'E'][-1] + 1) % len(wall)]); P = lambda u, v, d: [round(float(x), 2) for x in F.P(u, v, -d)]; c = F.L / 2
    info['collide'] = [wr, [round(float(v), 2) for d, u in ((0, -4.55), (2.6, -4.55), (2.6, -2.95), (1.5, -2.95), (1.5, 2.95), (2.6, 2.95), (2.6, 4.55), (0, 4.55)) for v in (F.P(c + u, 0, -d)[[0, 2]] + np.array(site.anchor))]]
    finish('lincoln', build, info, dict(name='Lincoln Hall', lod=[110, 360, 3500], skip=['Lincoln Hall'], flood=[{'pos': P(c - 3.75, 3.9, 2.6), 'aim': P(c - 2, 5, 0), 'power': .8, 'cone': 70}, {'pos': P(c + 3.75, 3.9, 2.6), 'aim': P(c + 2, 5, 0), 'power': .8, 'cone': 70}]), '--dry' not in sys.argv)
