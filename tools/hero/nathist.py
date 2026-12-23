"""Natural History Building (1892, additions 1909-1923). Facts and sources: nathist.md.  .venv/bin/python tools/hero/nathist.py [--preview]"""
from quadb_lib import *; from quadb_lib import _head, _grow
site = Site('Natural History Building'); BR, RK, ST, TN, SL, TL, SG, WD, CO, GO = 'brick_cherry', 'limestone_rock', 'limestone_beige', 'brick_tan', 'slate_purple', 'clay_tile', 'paint_sage', 'wood_dark', 'copper', 'gold'
# OSM outline; the east side is drawn straight there, lidar shows the same two 2 m projections as on the west: added. Edges (0 = NE corner going north side west ...):
R = np.array([(32.1, -14.2), (32.0, -25.4), (23.35, -25.4), (23.35, -24.0), (17.0, -24.0), (17.0, -25.0), (4.6, -25.0), (4.6, -24.0), (-2.78, -24.0), (-2.78, -24.6), (-10.1, -24.6), (-10.0, -14.16), (-11.84, -14.16), (-11.8, -5.78), (-9.8, -5.78), (-9.7, 4.06), (-12.13, 4.06), (-11.85, 31.33), (-9.91, 31.33), (-9.58, 58.85), (32.95, 58.85), (32.6, 31.33), (34.5, 31.33), (34.2, 4.06), (32.3, 4.06), (32.2, -5.78), (34.1, -5.78), (34.05, -14.2)])
N = len(R)
EV = 13.75; EB = 15.8; G0 = EV - 13.3; LO = lowest(site, R)   # eaves from lidar; storeys hang from the eave by heights measured on photos (eave 13.3 above the pavement); steps and base read the live ground
def edge(x, z, tol=.6):
    """Edge whose middle is nearest to (x, z)."""
    return int(np.argmin([np.hypot(*((R[i] + R[(i + 1) % N]) / 2 - (x, z))) for i in range(N)]))
E = dict(nE=edge(27.7, -25.4), nr=edge(20.2, -24), nC=edge(10.8, -25), nl=edge(.9, -24), nW=edge(-6.4, -24.6), w1=edge(-10, -19.4), w2=edge(-11.8, -10), w3=edge(-9.75, -.9), w4=edge(-12, 17.7), w5=edge(-9.7, 45), s=edge(11.7, 58.85), e5=edge(32.8, 45), e4=edge(34.35, 17.7), e3=edge(32.25, -.9), e2=edge(34.1, -10), e1=edge(32.05, -19.8))
F1, F2, BA = G0 + 3.1, G0 + 7.9, G0 + .55
def f1(u, w=1.35): return W(u, F1, w, 2.8, grid=(2, 2), frame=SG, lintel=(ST, .46, .32), sill=ST)
def f2(u, w=1.35): return W(u, F2, w, 3.1, 'seg', rise=.3, grid=(2, 2), frame=SG, hood=(ST, .34, .55), sill=ST)
def b0(u, w=1.35): return W(u, BA, w, 1.0, grid=(2, 1), frame=SG, rv=.3)
def col(u, w=1.35): return [f1(u, w), f2(u, w), b0(u, w)]
def f2s(u): return W(u, G0 + 7.75, 1.35, 1.95, grid=(2, 2), frame=SG, lintel=(ST, .3, .2), sill=ST)
def f3s(u): return W(u, G0 + 10.6, 1.3, 1.85, 'seg', rise=.2, grid=(2, 2), frame=SG, hood=(ST, .26, .3), sill=ST)
def zn(top=EV, tan=True): return [(LO, G0 + 1.7, RK, .16), (G0 + 1.7, G0 + 2.95, ST, .1), (G0 + 2.95, G0 + 11.9 if tan else top, BR, 0)] + ([(G0 + 11.9, top, TN, .04)] if tan else [])

def build(m):
    ops = {i: [] for i in range(N)}; L = lambda k: float(np.linalg.norm(R[(E[k] + 1) % N] - R[E[k]]))
    def put(k, us, f=col):
        for u in us:
            r = f(u); ops[E[k]] += r if isinstance(r, list) else [r]
    def grp(k):                                                  # end pavilion of the north front: three grouped arched windows over two
        c = L(k) / 2; ops[E[k]] += [f1(c - 1.45, 1.5), f1(c + 1.45, 1.5), b0(c - 1.45), b0(c + 1.45)] + [W(c + s, F2, 1.05, 3.1 + (.35 if s == 0 else 0), 'round', grid=(2, 2), frame=SG, hood=(ST, .3, 0), sill=ST) for s in (-1.45, 0, 1.45)]
    grp('nE'); grp('nW')
    for k in ('nr', 'nl'): l = L(k); put(k, [l * a for a in (.19, .5, .81)], lambda u: col(u, 1.25))
    c = L('nC') / 2; ops[E['nC']] += [W(c, G0 + 1.45, 3.5, 4.6, 'round', kind='void', grid=(1, 1), rv=1.6, frame=None, glass='glass', jamb=ST)] + [W(c + s, F1, .8, 2.5, grid=(1, 2), frame=SG) for s in (-4.1, 4.1)] + [W(c + s, F2, 1.35, 3.0, 'round', grid=(2, 2), frame=SG, hood=(ST, .34, .5), sill=ST) for s in (-2.05, 0, 2.05)] + [f2(c + s, 1.15) for s in (-4.6, 4.6)] + [W(c + s, G0 + 12.15, .62, .62, grid=(1, 1), frame=SG, rv=.15) for s in (-1.5, 0, 1.5)]
    for k in ('w1', 'e1'): l = L(k); put(k, [l * a for a in (.13, .38, .63, .87)], lambda u: col(u, 1.2))
    for k in ('w2', 'e2'): l = L(k); put(k, (l / 2 - 1.75, l / 2 + 1.75))
    for k in ('w3', 'e3'): l = L(k); put(k, [l * a for a in (.18, .5, .82)])
    # stone-gabled blocks in the middle of the long sides
    for k in ('w4', 'e4'):
        l = L(k); c = l / 2; i = E[k]
        if k == 'w4': ops[i] += [W(c, G0 + .75, 3.9, 4.55, 'round', kind='hole')]
        for s in (-1, 1):
            cc = c + s * 9.05
            for q in (-2.75, 0, 2.75): ops[i] += [W(cc + q, G0 + 3.2, 1.5, 3.1, grid=(2, 3), frame=SG, lintel=(ST, .42, .3), sill=ST), W(cc + q, G0 + 8.1, 1.5, 3.0, 'seg', rise=.28, grid=(2, 2), frame=SG, hood=(ST, .32, .5), sill=ST), b0(cc + q, 1.4)]
            for q in (-3.3, -1.45, 0, 1.45, 3.3): ops[i] += [W(cc + q, G0 + 12.75, 1.05, 1.65 if abs(q) > 2 else 2.75, grid=(2, 2 if abs(q) > 2 else 4), frame=SG, sill=ST, lintel=(ST, .28, .16))]
    # south part of the long sides: 3 | projecting pair | 4
    for k in ('w5', 'e5'):
        l = L(k); f = (lambda u: u) if k == 'w5' else (lambda u: l - u)
        put(k, [f(u) for u in (1.7, 4.3, 6.9, 10.6, 13.4, 17, 19.9, 22.8, 25.7)])
    # south front, u from the west
    for u in (2.35, 5.0, 37.55, 40.15): ops[E['s']] += col(u)
    for u in (13.2, 15.85, 18.5, 21.2, 23.85, 26.55, 29.2): ops[E['s']] += [f1(u), f2s(u), f3s(u), b0(u)]
    for u, u2 in ((8.7, 9.4), (33.9, 33.2)): ops[E['s']] += [W(u, G0 + .5, 1.9, 3.4, 'round', kind='void', grid=(1, 1), rv=.6, frame=None, jamb=ST), W(u2, G0 + 7.4, 2.3, 3.7, 'seg', rise=.35, grid=(3, 3), frame=SG, hood=(ST, .34, .5), sill=ST)]
    by = {E[k]: zn(EB) for k in ('w4', 'e4')}; by[E['s']] = zn(EV, False); F = walls(m, R, zn(), ops, zones_by=by); WL = lambda k: F[E[k]]
    # belts, corbels, eaves
    for i in range(N):
        f = F[i]; l = f.L; block = i in by and i != E['s']; south = i == E['s']
        slab(m, f, ST, 0, l, G0 + 6.95, G0 + 7.12, .07) if i != E['nC'] else None
        if l > 1.2 and not south: dentils(m, f, TN, G0 + 11.62, G0 + 11.9, .12, step=.5, w=.25)
        if m.lod < 2 and not south: slab(m, f, ST, 0, l, G0 + 11.88, G0 + 12.0, .13)
        if not block and l > 1.2: dentils(m, f, WD, EV - .42, EV - .1, .5, step=.85, w=.13)
        if block: slab(m, f, ST, 0, l, G0 + 12.45, G0 + 12.6, .09); dentils(m, f, WD, EB - .42, EB - .1, .5, step=.85, w=.13)
    ea = [(0, 0), (.62, .02), (.66, .14), (.66, .2), (0, .34)]; gu = [(.6, .12), (.78, .16), (.8, .32), (.6, .32)]
    for p, y in ((np.vstack([R[23:], R[:17]]), EV - .06), (R[17:23], EV - .06), *[(np.array(q), EB - .06) for a, b in ((R[16], R[17]), (R[22], R[23])) for q in ((a, (a + b) / 2 - unit(b - a) * 4.55), ((a + b) / 2 + unit(b - a) * 4.55, b))]): run(m, WD, ea, p, y); run(m, CO, gu, p, y)
    # roofs: slate all round, low flat roof inside
    xw, xe, zn_, zs = -9.8, 32.2, -24.4, 58.85; T = 5.0
    hip(m, SL, xw, zn_, xe, 8, EV, [(-.62, -.62 * 1.3), (0, 0), (T, 6.5), (13.0, 7.3)], flat=True)
    for x0, x1 in ((-9.75, 1.5), (21.9, 32.75)): hip(m, SL, x0, 24, x1, zs, EV, [(-.62, -.95), (0, 0), (2.6, 5.4), (5.4, 6.7)])
    hip(m, SL, -9.75, 50.6, 32.75, zs, EV, [(-.62, -.95), (0, 0), (2.4, 5.5), (4.12, 6.7)])
    for x0, x1, rr in ((-12.0, .8, 8.7), (21.0, 34.35, 10.4)): hip(m, SL, x0, 4.06, x1, 31.33, EB, [(-.62, -.85), (0, 0), (6.35, rr)])
    flat(m, SL, -4, 30, 27, 52, EV + 4.4); flat(m, SL, -4, 5, 27, 32, EV + 6.3); m.poly(SL, [(-4, EV + 4.4, 32), (27, EV + 4.4, 32), (27, EV + 6.3, 32), (-4, EV + 6.3, 32)], normal=(0, 0, 1))
    for z in (15.8, 22.8, 29.3):
        if m.lod < 3: gable(m, SL, (5.5, z), (18.5, z), 2.2, EV + 6.3, EV + 9.1, over=0, eave=0); [m.poly(BR, [(x, EV + 6.3, z - 2.2), (x, EV + 6.3, z + 2.2), (x, EV + 9.1, z)], normal=(sg, 0, 0)) for x, sg in ((5.5, -1), (18.5, 1))]
    m.box(SL, 15.4, EV + 4, 6.0, 22.4, 24.1, 10.2, faces='xXYzZ')
    q = (11.0, -17.6); m.poly(SL, [(q[0] - 3, 21.3, q[1] - 3), (q[0] + 3, 21.3, q[1] - 3), (q[0], 24.3, q[1])], normal=(0, 1, -1)); m.poly(SL, [(q[0] - 3, 21.3, q[1] + 3), (q[0] + 3, 21.3, q[1] + 3), (q[0], 24.3, q[1])], normal=(0, 1, 1))
    for s in (-1, 1): m.poly(SL, [(q[0] + 3 * s, 21.3, q[1] - 3), (q[0] + 3 * s, 21.3, q[1] + 3), (q[0], 24.3, q[1])], normal=(s, 1, 0))
    for x, z in ((-4.6, -12.0), (-4.0, -6.0), (27.5, -12.9), (27.5, -6.4)):                                      # brick vent stacks with slate caps
        w = 1.0; bx(m, BR, x - w, 19, z - w, x + w, 22.2, z + w, faces='xXzZ'); bx(m, ST, x - w - .1, 22.0, z - w - .1, x + w + .1, 22.2, z + w + .1, faces='xXyYzZ') if m.lod < 2 else None; hip(m, SL, x - w, z - w, x + w, z + w, 22.2, [(-.2, -.1), (1.0, 1.0)])
        if m.lod < 2:
            for dx, dz in ((0, -1), (0, 1), (1, 0), (-1, 0)):
                for t in (-.45, .45): p = (x + dx * (w + .02) + dz * t, z + dz * (w + .02) + dx * t); n = (dx, 0, dz); a = np.array([-dz, 0, dx]) * .25; b = np.array([p[0], 20.6, p[1]]); m.poly('glass', [b - a, b + a, b + a + [0, 1.1, 0], b - a + [0, 1.1, 0]], normal=n)
    def sgable(k, u, hw, ys, ya, pr, op, slot=TL, eave=.35, depth=9.0, board=WD, over=.4, fr=None):
        """Wall gable: face from the shoulder ys to the apex ya standing pr in front of the wall, with a roof running back."""
        f = WL(k); a, b = f.P(u, 0, -pr)[[0, 2]], f.P(u, 0, depth)[[0, 2]]; p0, p1 = f.P(u - hw, 0, -pr)[[0, 2]], f.P(u + hw, 0, -pr)[[0, 2]]; s = (ya - ys) / hw
        g = face(m, p0, p1, fr or [(EV - .3, ya + 1, slot, 0)], op(hw), outline=[(0, EV - .3), (2 * hw, EV - .3), (2 * hw, ys), (hw, ya), (0, ys)]); gable(m, SL, a, b, hw, ys, ya + .12, over=over, eave=eave, board=board, bw=.34 if board is WD else .2, soffit=WD)
        if pr > .1 and m.lod < 3:
            for t, sg in ((0, -1), (2 * hw, 1)): m.poly(slot, [g.P(t, EV - .3, 0), g.P(t, EV - .3, pr), g.P(t, ys, pr), g.P(t, ys, 0)], normal=f.t * sg)
            m.poly(WD, [g.P(0, EV - .3, 0), g.P(2 * hw, EV - .3, 0), g.P(2 * hw, EV - .3, pr), g.P(0, EV - .3, pr)], normal=(0, -1, 0))
        return g
    def pointed(hw, v=None, w=2.5, h=3.2): return [W(hw, v or EV + .75, w, h, 'pointed', grid=(3, 3), frame=SG, fw=.1, mull=(1, 2), hood=(ST, .26, 0), sill=ST, rv=.16)]
    for k in ('nE', 'nW'): sgable(k, L(k) / 2, L(k) / 2 - .35, EV + .35, 19.95, .32, pointed)
    for k in ('w2', 'e2'): sgable(k, L(k) / 2, L(k) / 2 - .3, EV + .35, 20.0, .32, pointed)
    # north centre: gable with gold lettering and a sunburst over it
    k = 'nC'; u = L(k) / 2; hw = 5.3; g = sgable(k, u, hw, EV + .6, 21.5, .35, lambda h: [], depth=11.0); f = WL(k)
    if m.lod < 2:
        slab(m, g, BR, hw - 4.0, hw + 4.0, EV + .55, EV + 1.6, .08); slab(m, g, ST, hw - 4.2, hw + 4.2, EV + 1.6, EV + 1.78, .14); slab(m, g, ST, hw - 4.6, hw + 4.6, EV + .35, EV + .55, .14)
        m.lettering(GO, 'NATURAL HISTORY', g.P(hw, EV + .75, -.09), g.n[[0, 2]], height=.62, depth=.03)
        n = 13 if m.lod == 0 else 7
        for j in range(n):                                                                # rays
            a0, a1 = math.pi * (j + .2) / n, math.pi * (j + .8) / n; c0 = (hw, EV + 2.35); pt = lambda r, a: g.P(c0[0] + r * math.cos(a), c0[1] + r * math.sin(a), -.06); m.poly(GO if j % 2 == 0 else TN, [pt(.62, a0), pt(.62, a1), pt(1.95, a1), pt(1.95, a0)][::1], normal=g.n)
        t = np.linspace(0, math.pi, 9); band(m, g, ST, [(hw + 2.0 * math.cos(a), EV + 2.35 + 2.0 * math.sin(a)) for a in t[::-1]], [(hw + 2.25 * math.cos(a), EV + 2.35 + 2.25 * math.sin(a)) for a in t[::-1]], .12); slab(m, g, ST, hw - 2.3, hw + 2.3, EV + 2.15, EV + 2.35, .14)
        slab(m, f, ST, 0, 2 * u, G0 + 7.0, G0 + 7.35, .22)
    # smooth stone ground floor with the great round portal
    def sheet(k, u0, u1, v0, v1, pr, holes, slot=ST):
        if m.lod == 3: return
        f = WL(k); q = sbox(u0, v0, u1, v1); H = unary_union([Polygon(w.out(m)) for w in holes]) if holes else Polygon(); q = q.difference(H) if m.lod < 2 or True else q; fx = lambda c: f.P(*np.array(c.coords)[:-1].T, -pr)
        for r in (q.geoms if hasattr(q, 'geoms') else [q]): m.poly(slot, fx(r.exterior), holes=[fx(h) for h in r.interiors], normal=f.n)
        if m.lod == 2: return
        for w in holes:
            o = w.out(m); cc = o.mean(0)
            for i in range(len(o)):
                a, b = o[i], o[(i + 1) % len(o)]
                if max(a[1], b[1]) > v0 + .02: m.poly(slot, [f.P(*a, -pr), f.P(*b, -pr), f.P(*b, 0), f.P(*a, 0)], normal=f.P(*cc, 0) - f.P(*((a + b) / 2), 0))
        for uu, sg in ((u0, -1), (u1, 1)): m.poly(slot, [f.P(uu, v0, 0), f.P(uu, v0, -pr), f.P(uu, v1, -pr), f.P(uu, v1, 0)], normal=f.t * sg)
        m.poly(slot, [f.P(u0, v1, 0), f.P(u1, v1, 0), f.P(u1, v1, -pr), f.P(u0, v1, -pr)], normal=(0, 1, 0))
    def voussoirs(k, w, r0, r1, pr, n=13, slots=(ST, TN)):
        """Round arch of alternating stones (polychrome)."""
        if m.lod > 1: return
        f = WL(k); cc = (w.u, w.v1 - w.w / 2); n = n if m.lod == 0 else 7
        for j in range(n):
            a = np.linspace(math.pi * j / n, math.pi * (j + 1) / n, 3)[::-1]; band(m, f, slots[j % len(slots)], [(cc[0] + r0 * math.cos(t), cc[1] + r0 * math.sin(t)) for t in a], [(cc[0] + r1 * math.cos(t), cc[1] + r1 * math.sin(t)) for t in a], pr + (.05 if j % 2 == 0 else 0), back=0)
    pw = W(u, G0 + 1.45, 3.5, 4.6, 'round'); sheet(k, .35, 2 * u - .35, G0 + 2.95, G0 + 7.0, .1, [pw] + [W(u + s, F1, .8, 2.5) for s in (-4.1, 4.1)]); voussoirs(k, pw, 1.75, 2.35, .16); voussoirs(k, pw, 2.35, 2.62, .24, slots=(ST,)); doors(m, f, u, G0 + 1.45, 3.3, 2.75, WD, n=3, d=1.55, glaze=.7)
    if m.lod < 2: slab(m, f, WD, u - 1.75, u + 1.75, G0 + 4.2, G0 + 4.42, -1.45, back=-1.6); m.poly(ST, [f.P(u - 1.75, G0 + 1.45, 0), f.P(u + 1.75, G0 + 1.45, 0), f.P(u + 1.75, G0 + 1.45, 1.6), f.P(u - 1.75, G0 + 1.45, 1.6)], normal=(0, 1, 0))
    steps(m, ST, f, u - 2.6, u + 2.6, .9, G0 + 1.45, risers(G0 + 1.45, foot(site, f, u, 4.2)), foot(site, f, u, 4.2) - .02, tread=.33)
    def rail(k, uu, d0, d1, y0, y1):
        if m.lod: return
        f = WL(k)
        for h in (.9, .5): m.beam(WD, f.P(uu, y0 + h, -d0), f.P(uu, y1 + h, -d1), .045)
        for t in (0, .5, 1): d = d0 + (d1 - d0) * t; y = y0 + (y1 - y0) * t; m.beam(WD, f.P(uu, y - .05, -d), f.P(uu, y + .9, -d), .045)
    for s in (-2.5, 0, 2.5): rail(k, u + s, .8, 3.8, G0 + 1.45, G0 - .05)
    # stone centre of the west and east blocks
    for k in ('w4', 'e4'):
        f = WL(k); u = f.L / 2; hw = 4.55; pr = .55; west = k == 'w4'; ys, ya = G0 + 18.4, 23.2; a = f.P(u - hw, 0, -pr)[[0, 2]]; b = f.P(u + hw, 0, -pr)[[0, 2]]; h = hw
        op = [W(h, G0 + .75, 3.9, 4.55, 'round', kind='void', grid=(1, 1), rv=1.5, frame=None, jamb=BR)] if west else [W(h + s, G0 + 3.2, 1.6, 3.0, grid=(2, 3), frame=SG) for s in (-2.4, 0, 2.4)]
        op += [W(h + s, G0 + 7.4 if west else G0 + 7.7, 1.7, 2.5, grid=(2, 2), frame=SG) for s in (-2.4, 0, 2.4)] + [W(h + s, G0 + 10.2, 1.7, .9, grid=(2, 1), frame=SG) for s in (-2.4, 0, 2.4)] + [W(h + s, G0 + 13.2, 1.25, 1.75, grid=(2, 2), frame=SG) for s in (-2.7, -.9, .9, 2.7)] + [W(h + s, G0 + 15.25, 1.25, .9, grid=(2, 1), frame=SG) for s in (-2.7, -.9, .9, 2.7)]
        cl = [(0, LO), (2 * h, LO), (2 * h, ys), (2 * h - .7, ys), (h + .75, ya), (h - .75, ya), (.7, ys), (0, ys)]
        g = face(m, a, b, [(LO, G0 + 1.7, RK, 0), (G0 + 1.7, G0 + 2.95, ST, 0), (G0 + 2.95, G0 + 11.4, BR, 0), (G0 + 11.4, 25, ST, 0)], op, outline=cl)
        if m.lod < 3:
            for t, sg in ((0, -1), (2 * h, 1)): m.poly(ST, [g.P(t, LO, 0), g.P(t, ys, 0), g.P(t, ys, pr + 1.2), g.P(t, LO, pr + 1.2)], normal=f.t * sg)
            for q0, q1 in zip(cl[2:-1], cl[3:]):
                nn = np.array([q1[1] - q0[1], -(q1[0] - q0[0])]); m.poly(ST, [g.P(*q0, -.12), g.P(*q1, -.12), g.P(*q1, .6), g.P(*q0, .6)], normal=f.t * nn[0] + np.array([0, nn[1], 0]))
                if m.lod < 2: q = np.array([q0, q1], float); band(m, g, ST, q, q - [0, .34], .12); m.poly(ST, [g.P(*q0, .6), g.P(*q1, .6), g.P(*q1, 2), g.P(*q0, 2)], normal=f.t * nn[0] + np.array([0, nn[1], 0]))
            aa, bb = g.P(h, 0, 0)[[0, 2]], g.P(h, 0, 7.5)[[0, 2]]; gable(m, SL, aa, bb, h - .2, ys - .1, ya - .15, over=-.55, eave=0); m.poly(ST, [g.P(p[0], p[1], .6) for p in cl[2:]], normal=-f.n)
        # stone field of the two window storeys, toothed into the brick; brick strips beside the upper storeys
        if m.lod < 3:
            q = sbox(h - 3.3, G0 + 7.1, h + 3.3, G0 + 11.4)
            if m.lod < 2: q = q.union(unary_union([sbox(h - 3.62, G0 + 7.1 + j * .86, h + 3.62, G0 + 7.53 + j * .86) for j in range(5)])).difference(unary_union([Polygon(w.out(m)) for w in op if w.v0 > G0 + 7 and w.v0 < G0 + 11]))
            fx = lambda cc: g.P(*np.array(cc.coords)[:-1].T, -.05)
            for r in (q.geoms if hasattr(q, 'geoms') else [q]): m.poly(ST, fx(r.exterior), holes=[fx(v) for v in r.interiors], normal=g.n)
            for s in (-1, 1): slab(m, g, BR, *sorted((h + s * 3.95, h + s * 4.54)), G0 + 11.4, G0 + 16.35, .04)
        if m.lod < 2:
            for v0, v1, d in ((G0 + 6.85, G0 + 7.1, .16), (G0 + 11.15, G0 + 11.4, .16), (G0 + 12.95, G0 + 13.15, .16), (G0 + 16.35, G0 + 16.6, .2), (G0 + 18.1, G0 + 18.32, .12)): slab(m, g, ST, 0, 2 * h, v0, v1, d)
            for s in (-1.2, 1.2): slab(m, g, ST, h + s - .22, h + s + .22, G0 + 7.1, G0 + 11.15, .13)
            for s in (-2.7, 0, 2.7): slab(m, g, ST, h + s - 1.0, h + s + 1.0, G0 + 11.65, G0 + 12.75, .08)
            for s in (-1.8, 0, 1.8): slab(m, g, ST, h + s - .14, h + s + .14, G0 + 13.15, G0 + 16.35, .14)
            # carved shield and scrolls in the gable (simplified), finial
            band(m, g, ST, [(h + a, G0 + 20.2 + b) for a, b in ((-.05, -.6), (-.05, -.6), (-.05, .5))], [(h + a, G0 + 20.2 + b) for a, b in ((-.6, -.1), (-.62, .5), (-.05, .5))], .2) if False else None
            m.poly(ST, [g.P(h + a, G0 + 20.1 + b, -.2) for a, b in ((0, -.75), (.55, -.25), (.6, .55), (-.6, .55), (-.55, -.25))], normal=g.n)
            for s in (-1, 1):
                t = np.linspace(0, 1.55 * math.pi, 9); rr = np.linspace(.75, .18, 9); q = np.array([(h + s * (1.35 + r * math.cos(x + 2.6)), G0 + 19.75 + r * math.sin(x + 2.6)) for x, r in zip(t, rr)]); band(m, g, ST, q, q + [0, .16], .1)
            p = g.P(h, ya, .25); m.lathe(ST, [(.42, p[1]), (.42, p[1] + .25), (.2, p[1] + .4), (.3, p[1] + .7), (.12, p[1] + 1.0), (0, p[1] + 1.35)], centre=(p[0], 0, p[2]), segs=8)
            for t in (.35, 2 * h - .35): p = g.P(t, ys, .3); m.lathe(ST, [(.3, p[1]), (.3, p[1] + .15), (.12, p[1] + .3), (.24, p[1] + .55), (0, p[1] + .85)], centre=(p[0], 0, p[2]), segs=8)
            for t in (.33, 2 * h - .33):                                      # quoined edges
                for j in range(5): w = .32 if j % 2 else .22; slab(m, g, ST, t - w, t + w, G0 + 11.5 + j * .96, G0 + 11.5 + j * .96 + .5, .08)
        if west:
            if m.lod < 2:
                m.lettering(GO if False else WD, 'NATURAL HISTORY', g.P(h, G0 + 17.15, -.02), g.n[[0, 2]], height=.5, depth=.02)
                S = WallFrame(a, b); wv = W(h, G0 + .75, 3.9, 4.55, 'round'); p = _head(wv, m, 2.0); band(m, g, ST, _grow(p, .02), _grow(p, .55), .1); band(m, g, ST, _grow(p, .55), _grow(p, .92), .22)
                slab(m, g, ST, h - 3.4, h + 3.4, G0 + 7.1, G0 + 7.28, .95)                                    # balcony on scroll brackets
                for s in (-3.0, -2.5, 2.5, 3.0): slab(m, g, ST, h + s - .16, h + s + .16, G0 + 6.4, G0 + 7.1, .55); slab(m, g, ST, h + s - .16, h + s + .16, G0 + 6.75, G0 + 7.1, .85)
                slab(m, g, ST, h - 3.4, h + 3.4, G0 + 8.15, G0 + 8.32, .95, back=.72)
                for s in np.linspace(-3.3, 3.3, 20 if m.lod == 0 else 6): slab(m, g, ST, h + s - .09, h + s + .09, G0 + 7.28, G0 + 8.15, .92, back=.76)
                for s in (-1, 1): q = sorted((h + s * 3.4, h + s * 3.1)); slab(m, g, ST, *q, G0 + 7.28, G0 + 8.4, .97)
                m.poly(ST, [g.P(h - 1.95, G0 + .75, 0), g.P(h + 1.95, G0 + .75, 0), g.P(h + 1.95, G0 + .75, 1.5), g.P(h - 1.95, G0 + .75, 1.5)], normal=(0, 1, 0)); doors(m, g, h, G0 + .75, 3.8, 2.6, WD, n=4, d=1.45, glaze=.65); slab(m, g, WD, h - 1.95, h + 1.95, G0 + 3.35, G0 + 3.55, -1.35, back=-1.5); [slab(m, g, WD, h + a - .06, h + a + .06, G0 + 3.5, G0 + 5.1, -1.38, back=-1.5) for a in (-.9, 0, .9)]
            steps(m, ST, g, h - 2.2, h + 2.2, .7, G0 + .75, risers(G0 + .75, foot(site, g, h, 2.8)), foot(site, g, h, 2.8) - .02, tread=.33)
            if m.lod == 0:
                for s in (-2.1, 2.1): m.beam(WD, g.P(h + s, G0 + 1.65, -.7), g.P(h + s, G0 + .85, -2.35), .045); m.beam(WD, g.P(h + s, G0 + .7, -.65), g.P(h + s, G0 + 1.65, -.7), .045); m.beam(WD, g.P(h + s, G0 - .1, -2.35), g.P(h + s, G0 + .85, -2.35), .045)
        for s in (-1, 1):                                                          # small brick gables over the flanks
            cc = u + s * 9.05; p0, p1 = f.P(cc - 2.45, 0, -.12)[[0, 2]], f.P(cc + 2.45, 0, -.12)[[0, 2]]
            gg = face(m, p0, p1, [(EB - .4, 21, BR, 0)], [], outline=[(0, EB - .4), (4.9, EB - .4), (4.9, G0 + 16.6), (2.45, 20.0), (0, G0 + 16.6)]); gable(m, SL, f.P(cc, 0, -.12)[[0, 2]], f.P(cc, 0, 5.5)[[0, 2]], 2.45, G0 + 16.6, 20.1, over=.12, eave=.12, board=ST, bw=.24, soffit=ST); slab(m, gg, ST, 2.15, 2.75, G0 + 17.5, G0 + 18.2, .05)
            if m.lod < 3:
                for t, sg in ((0, -1), (4.9, 1)): m.poly(BR, [gg.P(t, EB - .4, 0), gg.P(t, G0 + 16.6, 0), gg.P(t, G0 + 16.6, 2.2), gg.P(t, EB - .4, 2.2)], normal=f.t * sg)
    # projecting pair in the south part, tan balustraded parapet
    for k in ('w5', 'e5'):
        f = WL(k); u0, u1 = (8.95, 15.1) if k == 'w5' else (f.L - 15.1, f.L - 8.95)
        slab(m, f, TN, u0, u1, EV - .3, EV + .15, .75); slab(m, f, TN, u0, u1, EV + 1.0, EV + 1.22, .8, back=.45)
        if m.lod < 2:
            for t in np.linspace(u0 + .3, u1 - .3, 13 if m.lod == 0 else 5): slab(m, f, TN, t - .11, t + .11, EV + .15, EV + 1.0, .74, back=.52)
            for t in (u0, u1 - .5): slab(m, f, TN, t, t + .5, EV + .15, EV + 1.42, .85, back=.35)
            for t in (u0, u1 - .45): slab(m, f, BR, t, t + .45, G0 + 2.95, EV - .3, .16)
    # dormers: x along the wall, wide ones hipped with three lights, small ones with one or two
    def dm(k, u, w, h, lights, back=1.15, kind='gable', rise=1.1, front=BR, dp=4.0):
        f = WL(k); p = f.P(u, 0, back); y = EV + back * (2.2 if k in ('s', 'w5', 'e5') else 1.3) - .2; ang = math.degrees(math.atan2(f.n[0], f.n[2])); lw = (w - .5) / lights
        op = [W(.25 + lw * (j + .5), .45, lw - .22, h - .6, grid=(2, 2) if lights < 3 else (1, 2), frame=SG, rv=.12, fw=.06) for j in range(lights)]
        with m.at((p[0], y, p[2]), ang):
            hw = w / 2; q = [(-hw, h), (0, h + rise), (hw, h)] if kind == 'gable' else [(-hw, h), (hw, h)]; fc = face(m, (-hw, 0), (hw, 0), [(0, 9, front, 0)], op, outline=[(0, 0), (w, 0)] + [(a + hw, b) for a, b in q][::-1])
            for sg in (-1, 1): m.poly(front, [(sg * hw, -.2, 0), (sg * hw, h, 0), (sg * hw, h, -dp), (sg * hw, -.2, -dp)], normal=(sg, 0, 0))
        fr = f.P(u, 0, back)[[0, 2]]; bk = f.P(u, 0, back + dp + 1)[[0, 2]]
        if kind == 'gable': gable(m, SL, fr, bk, hw, y + h, y + h + rise + .1, over=.35, eave=.3, board=WD, bw=.22, soffit=WD)
        else:
            P = lambda a, b, d: f.P(u + a, y + b, back - d); o = hw + .25; m.poly(SL, [P(-o, h - .05, .45), P(o, h - .05, .45), P(o, h + .9, -dp), P(-o, h + .9, -dp)], normal=f.n + np.array([0, 4, 0]))
            if m.lod < 2: m.poly(WD, [P(-o, h - .22, .45), P(o, h - .22, .45), P(o, h - .05, .45), P(-o, h - .05, .45)], normal=f.n); m.poly(WD, [P(-o, h - .22, .45), P(o, h - .22, .45), P(o, h - .22, 0), P(-o, h - .22, 0)], normal=(0, -1, 0))
    for k in ('nr', 'nl'): dm(k, L(k) / 2, 4.2, 2.0, 3)
    for k in ('w1', 'e1'): dm(k, L(k) / 2, 4.4, 2.0, 3)
    for k in ('w3', 'e3'): dm(k, L(k) / 2, 4.4, 2.0, 3)
    for k in ('w5', 'e5'):
        g = (lambda x: x) if k == 'w5' else (lambda x: L(k) - x); dm(k, g(12.0), 4.4, 2.1, 3, back=1.0)
        for x in (2.9, 5.9, 18.4, 24.2): dm(k, g(x), 1.7, 1.75, 1, back=.95, kind='shed', dp=2.6, front=ST)
    for x in (13.2, 15.85, 18.5, 21.2, 23.85, 26.55, 29.2): dm('s', x, 1.8, 1.75, 1, back=.95, kind='shed', dp=2.6, front=ST)
    # south front: gabled ends with copper shoulders, two stone portals with balconies
    for c0 in (3.9, L('s') - 3.9):
        g = sgable('s', c0, 3.75, EV + .5, 19.6, .25, lambda h: [W(h, EV + .3, 3.0, 2.3, 'seg', rise=.45, grid=(3, 2), frame=SG, fw=.1, mull=(1, 2), hood=(ST, .3, .3), sill=ST, rv=.16)], slot=BR, depth=8, board=CO)
        if m.lod < 2:
            for t in (0, 6.95): slab(m, g, CO, t, t + .55, EV + .1, EV + .6, .35)
    f = WL('s')
    for u, u2 in ((8.7, 9.4), (33.9, 33.2)):
        w = W(u, G0 + .5, 1.9, 3.4, 'round'); sheet('s', u - 1.75, u + 1.75, LO, G0 + 4.9, .28, [w]); voussoirs('s', w, .95, 1.4, .34, n=9)
        if m.lod < 2:
            slab(m, f, ST, u - 2.0, u + 2.0, G0 + 4.9, G0 + 5.15, .85); slab(m, f, ST, u - 2.0, u + 2.0, G0 + 5.85, G0 + 6.02, .85, back=.62)
            for s in (-1.4, 1.4): slab(m, f, ST, u + s - .18, u + s + .18, G0 + 4.3, G0 + 4.9, .7)
            for s in np.linspace(-1.85, 1.85, 11 if m.lod == 0 else 5): slab(m, f, ST, u + s - .09, u + s + .09, G0 + 5.15, G0 + 5.85, .82, back=.66)
        doors(m, f, u, G0 + .5, 1.85, 2.4, WD, d=.55, glaze=.6); steps(m, ST, f, u - 1.4, u + 1.4, .7, G0 + .5, risers(G0 + .5, foot(site, f, u, 2)), foot(site, f, u, 2) - .02, tread=.33)

if __name__ == '__main__':
    a = np.array(site.anchor); fl = lambda p, q, w=1.3: dict(pos=[p[0], .8, p[1]], aim=[q[0], 9, q[1]], power=round(w * .5, 2), cone=44)
    finish('nathist', build, site, dict(flood=[fl((3, -33), (3, -24)), fl((18.5, -33), (18.5, -24)), fl((-20, 17.7), (-12, 17.7), 1.6), fl((-18, -9), (-11, -9), 1.0)]), ring=R)
