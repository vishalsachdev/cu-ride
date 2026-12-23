"""Chemistry Annex (James M. White, 1930-31; east addition 2016). See chemannex.md. Run on the M2."""
from quadc_lib import *
BR, ST, RF = 'brick_quad_low', 'stone_tan', 'shingle'
X0, X1, ZN, ZS = -25.9, 36.7, -10.8, 3.6; XC = (X0 + X1) / 2
YB, B0, B1, EV, RG = 3.55, 11.15, 12.35, 14.65, 17.45                   # top of the stone ground storey, belt course, eaves, ridge
HB = [.25, .5, .75]
def w1(u): return W(u, YB + .15, 1.6, 2.95, cols=3, hb=HB, fw=.09, bar=.04, depth=.16, lit=.35)
def w2(u): return W(u, 8.3, 1.6, 2.65, cols=3, hb=HB, fw=.09, bar=.04, depth=.16, sill=ST, sill_out=.07, lit=.35)
def w3(u): return W(u, 12.45, 1.35, 1.65, cols=3, hb=HB, fw=.08, bar=.04, depth=.16, lit=.25)
def wb(u): return W(u, .55, 1.3, 1.25, cols=2, hb=[.5], fw=.08, bar=.05, depth=.3, lit=.4)

def spandrel(m, F, u):
    if m.lod > 1: return
    bx(m, ST, F, u - .82, u + .82, 6.68, 8.18, 0, -.04 if False else .02, 'F')
    if m.lod == 0:
        for v in (7.05, 7.45, 7.85): bx(m, ST, F, u - .82, u + .82, v, v + .05, 0, .045, 'FTB')
        bx(m, 'zinc', F, u - .2, u + .2, 7.1, 7.9, 0, .07); m.relief('zinc', F, [(u, 7.2), (u + .13, 7.5), (u, 7.8), (u - .13, 7.5)], .1)

def elevation(m, p0, p1, reg, plain=(), base=True, extra=(), skip2=()):
    """One side of the 1931 block: stone ground storey, two brick storeys with tall sash windows, belt course, low top storey."""
    us = list(reg) + list(plain); F = face(m, ST, p0, p1, -2.0, YB, [wb(u) for u in us] if base else ())
    up = [f(u) for u in us for f in (w1, w2)] + list(extra); F = face(m, BR, p0, p1, YB, B0, up); face(m, BR, p0, p1, B0, EV - .3, [w3(u) for u in us if u not in skip2] + [e for e in ()])
    for u in reg: spandrel(m, F, u)
    if m.lod < 2: bx(m, ST, F, 0, F.L, YB - .16, YB, 0, .06)
    return F

def pipe(m, F, u):
    if m.lod: return
    bx(m, 'zinc', F, u - .06, u + .06, .1, B0, 0, .16, 'FLR'); bx(m, 'zinc', F, u - .06, u + .06, B1, EV - .2, 0, .16, 'FLR'); bx(m, 'zinc', F, u - .13, u + .13, B0 - .35, B0 - .05, 0, .24); bx(m, 'zinc', F, u - .06, u + .06, B0 - .1, B1, 0, .55, 'FLR')

def entrance(m):
    """North door: a stone portal of the early thirties with stepped shoulders, two long lanterns, three stair windows above."""
    L = X1 - X0; c = L / 2; F = WallFrame((X1, ZN), (X0, ZN), 0.0); d = .55
    p0, p1 = F.P(c - 3.2, 0, -d), F.P(c + 3.2, 0, -d); G = face(m, ST, (p0[0], p0[2]), (p1[0], p1[2]), -2.0, 6.35, [W(3.2, .35, 4.1, 3.65, 'door', depth=.5, vb=[.333, .667], hb=[.77], fw=.12, bar=.2, frame='timber_dark', kick=.35, lit=1)])
    for u, s in ((0, -1), (6.4, 1)): a, b = G.P(u, -1, 0), G.P(u, -1, d); n = G.t * s; m.poly(ST, [G.P(u, -1, 0), G.P(u, -1, d), G.P(u, 6.35, d), G.P(u, 6.35, 0)], normal=n)
    m.poly(ST, [G.P(0, 6.35, 0), G.P(6.4, 6.35, 0), G.P(6.4, 6.35, d), G.P(0, 6.35, d)], normal=(0, 1, 0))
    if m.lod > 1: return
    for u in (.72, 5.68):
        bx(m, ST, G, u - .5, u + .5, .2, 7.3, d, d + .12); bx(m, ST, G, u - .62, u + .62, -.6, 4.6, d, d + .06)
        if m.lod == 0:
            for k in range(3): bx(m, ST, G, u - .32 + k * .24, u - .2 + k * .24, 5.4, 6.7 + .18 * (k == 1), -.12, .06, 'FTLR')
            bx(m, ST, G, u - .42, u + .42, 6.75, 6.95, -.12, .07)
        bx(m, 'steel', G, u - .2, u + .2, 2.55, 3.95, -.12, .3); bx(m, 'lamp', G, u - .15, u + .15, 2.7, 3.75, -.42, .02, 'FLR'); bx(m, 'steel', G, u - .05, u + .05, 3.95, 4.5, -.12, .14)
    bx(m, ST, G, 1.1, 5.3, 4.18, 4.95, 0, .06); bx(m, ST, G, .95, 5.45, 5.9, 6.05, 0, .08)
    if m.lod == 0:
        for k in range(22): bx(m, ST, G, 1.2 + k * .186, 1.29 + k * .186, 5.1, 5.85, 0, .035, 'FTLR')
        n = G.n; p = G.P(3.2, 4.6, -.06); m.lettering('stone_dark', 'CHEMISTRY', tuple(p), (n[0], n[2]), height=.27, depth=.02, weight=.17, spacing=.22); p = G.P(3.2, 4.23, -.06); m.lettering('stone_dark', 'ANNEX', tuple(p), (n[0], n[2]), height=.27, depth=.02, weight=.17, spacing=.22)
        for k in range(3):
            u = 3.2 + (k - 1) * 1.37
            for s in (-1, 1): a, b = G.P(u - .5 * s, .95, 1.0), G.P(u + .5 * s, 2.95, 1.0); m.beam('timber_dark', a, b, .05)
    m.box(ST, G.P(1, 0, 0)[0] - 4.3, -.6, ZN - d - 1.6, G.P(1, 0, 0)[0], .18, ZN - d + 1.0); m.box(ST, G.P(1, 0, 0)[0] - 4.3, .18, ZN - d - .35, G.P(1, 0, 0)[0], .35, ZN + .5)
    H = F
    m.relief(ST, H, [(c - .85, 12.5), (c + .85, 12.5), (c + .85, 14.2), (c - .85, 14.2)], .1)
    if m.lod == 0:
        for u0, u1, v0, v1 in ((-.7, -.45, 12.7, 13.9), (-.3, -.1, 12.7, 14.05), (.05, .3, 12.65, 13.7), (.42, .7, 12.8, 14.05), (-.3, .3, 13.75, 13.95), (-.7, .7, 12.62, 12.72)): bx(m, ST, H, c + u0, c + u1, v0, v1, -.1, .07)

def addition(m):
    """2016 addition on the south-east: brick over a stone base, tall glazed bays, a metal canopy over the east door."""
    a0, a1, z0, z1 = 14.5, 33.4, ZS, 16.3; top = 15.3; al = 'alu_panel'
    # east side
    G = face(m, ST, (a1, z1), (a1, z0), -2.0, YB, [W(6.6, .02, 5.2, 3.1, 'door', depth=.7, vb=[.22, .5, .78], hb=[.76], frame=al, fw=.08, bar=.09, lit=1)])
    F = face(m, BR, (a1, z1), (a1, z0), YB, top, [W(6.6, YB + .5, 5.6, 9.9, 'blank', depth=.25, slot='steel')])
    q = F.P(3.85, 0, .12), F.P(9.35, 0, .12); curtain(m, (q[0][0], q[0][2]), (q[1][0], q[1][2]), grid(0, 5.5, 1.85), [YB + .5, 5.9, 7.3, 9.7, 10.9, 12.2, 13.95], al, md=.1, lit=.65)
    face_s = [(a0, z1), (a1, z1)]; L = a1 - a0; c4 = [2.6, 7.2, 11.8, 16.2]
    face(m, ST, *face_s, -2.0, YB, [W(u, .6, 3.4, 2.7, cols=4, hb=[.6], frame=al, bar=.07, lit=.5) for u in c4])
    F = face(m, BR, *face_s, YB, top, [W(u, YB + .02, 3.4, B0 - YB - .3, cols=4, hb=[.12, .42, .52, .85], frame=al, bar=.07, lit=.5) for u in c4] + [W(u, B1 + .1, 3.4, 1.75, cols=4, frame=al, bar=.07, lit=.5) for u in c4])
    if m.lod < 2:
        for u in c4: bx(m, al, F, u - 1.65, u + 1.65, YB + .05, YB + .85, .1, .06, 'FT')
    face(m, BR, (a0, 8.0), (a0, z1), -2.0, top)
    for A, B in (((a1, z1), (a1, z0)), ((a0, z1), (a1, z1))):
        H = WallFrame(A, B, 0.0)
        for y0, y1, o in ((B0, B0 + .5, .06), (B0 + .5, B1, .28), (EV - .3, EV, .08)):
            segs = [(0, H.L)] if A[1] == B[1] else [(0, 3.7), (9.5, H.L)]
            for s0, s1 in segs: bx(m, ST, H, s0, s1, y0, y1, 0, o, 'FTBLR' if m.lod == 0 else 'FTB')
    r = [(a0, z0), (a0, z1), (a1, z1), (a1, z0)]; parapet(m, BR, r, top, top, top - .7, 'roof_white', cope='zinc')
    if m.lod < 3:
        m.box(al, 23, top - .7, 6.6, 32, 16.8, 11.2)
        m.box(al, a1 - .1, YB - .05, 6.0, a1 + 4.3, YB + .75, z1 - 3.2)          # canopy
        if m.lod == 0:
            for z in (8, 10.6): m.box('lamp', a1 + 1.6, YB - .09, z - .15, a1 + 1.9, YB - .04, z + .15)

def build(m):
    L = X1 - X0; c = L / 2; reg = [c + s * (4.6 + 3.86 + 2.96 * i) for s in (-1, 1) for i in range(8)]; pl = [c - 4.6, c + 4.6]
    st = [W(c + k * 1.45, 6.35, .98, 4.75, vb=[], hb=[.22, .62], frame='steel', fw=.07, bar=.05, depth=.3, lit=.9) for k in (-1, 0, 1)]
    F = elevation(m, (X1, ZN), (X0, ZN), reg, pl, extra=st)
    # two narrow windows either side of the relief in the top storey are laid on the wall
    for k in (-1, 1): bx(m, 'steel', F, c + k * 1.42 - .46, c + k * 1.42 + .46, 12.45, 14.15, 0, .03, 'F'); m.poly('glass', [F.P(c + k * 1.42 + a, v, -.04) for a, v in ((-.4, 12.52), (.4, 12.52), (.4, 14.08), (-.4, 14.08))], normal=F.n, lit=pane(m))
    entrance(m); [pipe(m, F, c + s * 6.5) for s in (-1, 1)]; [pipe(m, F, u) for u in (.8, L - .8)]
    Wd = ZS - ZN; e = [Wd / 2 + k * 2.96 for k in (-1, 0, 1)]
    E = elevation(m, (X1, ZS), (X1, ZN), e); [pipe(m, E, u) for u in (1.6, Wd - 1.4)]
    Q = elevation(m, (X0, ZN), (X0, ZS), e, base=False); [pipe(m, Q, u) for u in (1.6, Wd - 1.4)]
    elevation(m, (X0, ZS), (X1, ZS), [2.1 + 2.96 * i for i in range(6)], base=True)
    R = rect(X0, ZN, X1, ZS); moulding(m, ST, [(0, 0), (.04, 0), (.04, .5), (.1, .55), (.16, .8), (.42, .92), (.46, 1.15), (.2, 1.2), (0, 1.2)], R, B0); moulding(m, ST, [(0, 0), (.06, 0), (.1, .2), (.36, .3), (.42, .5), (0, .5)], R, EV - .42)
    # low hipped slate roof, dark gutter, two chimneys on the ridge
    o = .55; h = 8.4; zc = (ZN + ZS) / 2; y = EV + .06; A, B, C, D = (X0 - o, y, ZN - o), (X0 - o, y, ZS + o), (X1 + o, y, ZS + o), (X1 + o, y, ZN - o); r0, r1 = (X0 + h, RG, zc), (X1 - h, RG, zc)
    m.poly(RF, [A, D, r1, r0], normal=(0, 1, -.4)); m.poly(RF, [B, C, r1, r0], normal=(0, 1, .4)); m.poly(RF, [A, B, r0], normal=(-.4, 1, 0)); m.poly(RF, [C, D, r1], normal=(.4, 1, 0))
    for a, b in edges(rect(X0 - o, ZN - o, X1 + o, ZS + o)): bx(m, 'steel', WallFrame(a, b, 0.0), 0, float(np.hypot(b[0] - a[0], b[1] - a[1])), EV - .02, EV + .1, 0, .06, 'FTB')
    for x in (-8.3, 13.2): m.box(BR, x - 1.0, 15.6, zc - 1.5, x + 1.0, 19.2, zc + 1.5); m.box(ST, x - 1.15, 19.2, zc - 1.65, x + 1.15, 19.5, zc + 1.65); m.box(BR, x - .8, 19.5, zc - 1.3, x + .8, 19.75, zc + 1.3)
    addition(m)
    if m.lod < 2:         # low brick walls with a stone cap toward the plaza
        for a, b in ((X0 + 2, XC - 3.6), (XC + 3.6, X1 - 2)):
            m.box(BR, a, -1.2, ZN - 6.2, b, .72, ZN - 5.85); m.box(ST, a - .06, .72, ZN - 6.28, b + .06, .86, ZN - 5.77)

pl = Place('chemannex', 'Chemistry Annex', .86, (5.4, -13), -.12)
if __name__ == '__main__':
    finish(pl, build, ['Chemistry Annex'], [21891], [rect(X0, ZN, X1, ZS), rect(14.5, ZS, 33.4, 16.3), rect(XC - 3.2, ZN - .6, XC - 2.1, ZN), rect(XC + 2.1, ZN - .6, XC + 3.2, ZN)],
           lines=[[(X0 + 2, ZN - 6), (XC - 3.6, ZN - 6)], [(XC + 3.6, ZN - 6), (X1 - 2, ZN - 6)]])
