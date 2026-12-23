"""Literatures, Cultures and Linguistics Building, first named Foreign Languages Building (1968-71). See languages.md. Run on the M2."""
from quadc_lib import *
BR, SO, DK = 'brick_quad_low', 'roof_white', 'paint_black'
X0, X1, Z0, Z1 = -37.0, 33.8, -21.8, 14.7
D3, D2, D1 = 1.7, 3.1, 4.7                       # how far the third, second and ground floor stand back under the top storey
Y4, Y3, Y2, YT, YF = 10.35, 6.95, 3.5, 15.4, -1.8          # undersides of the storeys, parapet, foundation
def inset(d): return rect(X0 + d, Z0 + d, X1 - d, Z1 - d)
def win(u, v, w=1.75, h=1.85, **k): return W(u, v, w, h, depth=.3, frame=DK, fw=.07, lit=.3, **k)

def mark(m, F, w):          # the shallow brick panel under every window
    if m.lod == 0: bx(m, BR, F, w.u - w.w / 2, w.u + w.w / 2, w.v - .5, w.v - .08, 0, .04)

def side(m, p0, p1, big, small, w4, glazed=(), towers=None):
    F = WallFrame(p0, p1, 0.0); L = F.L; q = lambda u, d: (F.P(u, 0, d)[0], F.P(u, 0, d)[2])
    G = face(m, BR, p0, p1, Y4 + .1, YT, [win(u, 12.0) for u in w4]); [mark(m, G, win(u, 12.0)) for u in w4]
    if m.lod < 2: bx(m, BR, F, 0, L, YT - .95, YT - .88, 0, .025, 'FTB'); bx(m, DK, F, 0, L, Y4, Y4 + .1, .06, 0, 'F')
    solid = [(u - 1.15, u + 1.15) for u in big] + ([towers] if towers else []); cor = 2.5
    # third floor: windows next to the big piers and a pair in the middle of each bay
    ed = [D3] + sorted(sum([[a, b] for a, b in solid], [])) + [L - D3]; w3 = []
    for a, b in zip(ed[::2], ed[1::2]):
        w = b - a
        if w > 9: w3 += [a + 1.0, a + w / 2 - 1.75, a + w / 2 + 1.75, b - 1.0]
        elif w > 6: w3 += [a + 1.4, a + w / 2, b - 1.0]
        elif w > 3: w3 += [a + 1.1, b - 1.1]
    a3 = face(m, BR, q(D3, D3), q(L - D3, D3), Y3 + .08, Y4, [win(u - D3, 8.35) for u in w3]); [mark(m, a3, win(u - D3, 8.35)) for u in w3]
    s2 = sorted(solid + [(u - .8, u + .8) for u in small]); ed = [D3 + cor] + sorted(sum([[a, b] for a, b in s2], [])) + [L - D3 - cor]; w2 = []
    for a, b in zip(ed[::2], ed[1::2]):
        if b - a > 4.6: w2 += [a + 1.05, b - 1.05]
        elif b - a > 2.2: w2.append((a + b) / 2)
    a2 = face(m, BR, q(D2, D2), q(L - D2, D2), Y2 + .08, Y3, [win(u - D2, 4.85) for u in w2]); [mark(m, a2, win(u - D2, 4.85)) for u in w2]
    g = []
    for a, b in zip(ed[::2], ed[1::2]):
        if any(a < u < b for u in glazed): g.append(W((a + b) / 2 - D1, 0, min(5.2, b - a - .5), 3.2, 'door', depth=.35, cols=4, hb=[.72], frame=DK, fw=.1, bar=.08, lit=.9))
    face(m, BR, q(D1, D1), q(L - D1, D1), YF, Y2, g)
    if m.lod < 2:
        bx(m, DK, F, D3, L - D3, Y3, Y3 + .08, D3 + .05, 0, 'F'); bx(m, DK, F, D2, L - D2, Y2, Y2 + .08, D2 + .05, 0, 'F')
    for a, b, d, top in [(u - 1.15, u + 1.15, 0, Y4 + .1) for u in big] + [(u - .8, u + .8, D3, Y3 + .08) for u in small]:
        face(m, BR, q(a, d), q(b, d), YF, top); face(m, BR, q(a, D1), q(a, d), YF, top); face(m, BR, q(b, d), q(b, D1), YF, top)
    c = D3 + cor       # half of each corner pier (its other half comes with the next side)
    face(m, BR, q(D3, D3), q(c, D3), YF, Y3 + .08); face(m, BR, q(c, D3), q(c, D1), YF, Y3 + .08); face(m, BR, q(L - c, D3), q(L - D3, D3), YF, Y3 + .08); face(m, BR, q(L - c, D1), q(L - c, D3), YF, Y3 + .08)
    # wall lights under the soffit
    if m.lod == 0:
        for a, b in zip(ed[::2], ed[1::2]): p = F.P((a + b) / 2, 3.38, D1 - 1.1); m.box('lamp', p[0] - .16, 3.36, p[2] - .16, p[0] + .16, Y2 - .01, p[2] + .16)

def build(m):
    L, Wd = X1 - X0, Z1 - Z0; pc = [8.4 + 9.0 * i for i in range(7)]; w4 = [2.6] + sum([[c - 1.8, c + 1.8] for c in pc], []) + [L - 2.6]
    side(m, (X0, Z1), (X1, Z1), pc[0::2], pc[1::2], w4, glazed=[21.5, 30.5, 39.5, 48.5])                    # south, Mathews end to the right
    side(m, (X1, Z0), (X0, Z0), pc[0::2], pc[1::2], w4, glazed=[30.5, 39.5])                                  # north
    pw = [9.25 + 9.0 * i for i in range(3)]; w4w = [2.6] + sum([[c - 1.8, c + 1.8] for c in pw], []) + [Wd - 2.6]
    side(m, (X0, Z0), (X0, Z1), pw[0::2], pw[1::2], w4w, glazed=[30.0, 6.0])
    t0, t1 = 12.6, 24.8
    side(m, (X1, Z1), (X1, Z0), [], [], [2.7, 6.6, 10.2, Wd - 10.2, Wd - 6.6, Wd - 2.7], towers=(t0, t1))
    for d, y in ((0, Y4), (D3, Y3), (D2, Y2)): m.poly(SO, [(x, y, z) for x, z in inset(d)], normal=(0, -1, 0))
    R = inset(0); parapet(m, BR, R, YT, YT, YT - .3, 'roof_flat', t=.4, cope='zinc')
    # the two blind stair towers of the east side
    for a, b in ((Z1 - t1, Z1 - t1 + 4.9), (Z1 - t0 - 4.9, Z1 - t0)):
        r = rect(X1 - 5, a, X1 + 3.3, b); block(m, BR, r, YF, YT + .75, 'zinc')
    zc0, zc1 = Z1 - t1 + 4.9, Z1 - t0 - 4.9; curtain(m, (X1 + 1.2, zc1), (X1 + 1.2, zc0), grid(0, zc1 - zc0, 1.2), [YF, 3.4, 6.9, 10.3, YT - .3], DK, lit=.8)
    m.poly('zinc', [(X1 - 1, YT - .3, zc0), (X1 - 1, YT - .3, zc1), (X1 + 1.2, YT - .3, zc1), (X1 + 1.2, YT - .3, zc0)], normal=(0, 1, 0))
    # penthouse with vertical metal fins, vents
    p = rect(-29.0, -10.8, 31.6, 4.0); y0, y1 = YT - .3, 19.2
    for a, b in edges(p):
        F = face(m, 'zinc', a, b, y0, y1)
        if m.lod < 2:
            n = int(F.L / (.6 if m.lod == 0 else 2.4)); [bx(m, 'steel', F, u - .06, u + .06, y0, y1 - .1, 0, .16, 'FLR') for u in bays(F.L, n)]; bx(m, 'steel', F, 0, F.L, y1 - .15, y1 + .05, 0, .22, 'FTB')
    m.poly('roof_flat', [(x, y1, z) for x, z in p], normal=(0, 1, 0))
    for x, z, w, h in ((-20, -4, 2.0, 1.0), (-6, -2, 1.4, .8), (9, -5, 2.2, 1.1), (24, -3, 1.6, .8)): m.box('steel', x - w / 2, y1, z - w / 2, x + w / 2, y1 + h, z + w / 2)
    # brick yard wall with a wooden gate at the south-east corner, benches on the south plaza
    if m.lod < 3:
        for a, b in (((X1 - 1.8, Z1 - 1.0), (39.4, Z1 - 1.0)), ((39.4, Z1 - 1.0), (39.4, 3.0)), ((39.4, 3.0), (X1 + 3, 3.0))):
            t = unit(np.array(b) - np.array(a)); o = right_of(t) * .3; r = [a, b, tuple(np.array(b) - o), tuple(np.array(a) - o)]; block(m, BR, r, YF, 1.75, 'concrete')
        F = WallFrame((X1 - 1.8, Z1 - 1.0), (39.4, Z1 - 1.0), 0.0); bx(m, 'wood_dark', F, 1.0, 4.2, -.3, 1.62, 0, .04)
    if m.lod < 2:
        for x in (-26, -14.5, -3, 8.5, 20): g = max(pl.g(x + d, Z1 + 2.3) for d in (-1.3, 0, 1.3)) + .24; m.box('concrete', x - 1.3, g, Z1 + 1.9, x + 1.3, g + .22, Z1 + 2.7, bevel=.02); m.box('concrete', x - .8, YF, Z1 + 2.05, x + .8, g, Z1 + 2.55)

pl = Place('languages', 'Literatures, Cultures & Linguistics Building', .87, (0, 18))
if __name__ == '__main__':
    rr = lambda d: inset(d)
    col = [rect(X0 + D1, Z0 + D1, X1 - D1, Z1 - D1), rect(X1 - 5, Z1 - 24.8, X1 + 3.3, Z1 - 12.6)]
    pc = [X0 + 8.4 + 9.0 * i for i in range(7)]
    for i, x in enumerate(pc):
        d, w = (0, 1.15) if i % 2 == 0 else (D3, .8)
        col += [rect(x - w, Z1 - D1, x + w, Z1 - d), rect(-3.2 - x - w, Z0 + d, -3.2 - x + w, Z0 + D1)]
    for i in range(3):
        z = Z0 + 9.25 + 9 * i; d, w = (0, 1.15) if i % 2 == 0 else (D3, .8); col.append(rect(X0 + d, z - w, X0 + D1, z + w))
    c = D3 + 2.5; col += [rect(X0 + D3, Z0 + D3, X0 + c, Z0 + c), rect(X0 + D3, Z1 - c, X0 + c, Z1 - D3), rect(X1 - c, Z0 + D3, X1 - D3, Z0 + c), rect(X1 - c, Z1 - c, X1 - D3, Z1 - D3)]
    finish(pl, build, ['Literatures, Cultures & Linguistics Building', 'Foreign Languages Building'], [21883], col, lines=[[(X1 - 1.8, Z1 - 1.1), (39.4, Z1 - 1.1), (39.4, 3.0), (X1 + 3, 3.0)]])
