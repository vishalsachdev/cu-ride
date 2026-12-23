"""Smith Memorial Hall (James M. White, 1917-21). See smith.md. Run on the M2: .venv/bin/python tools/hero/smith.py"""
from quadc_lib import *
BR, ST, RF = 'brick_quad', 'limestone', 'roof_white'
P1, A0, A1 = 1.9, 11.5, 13.95           # podium top, underside of the entablature, top of the wing cornice
E0, E1 = 16.75, 19.35                   # hall: cornice top, ridge
X0, X1, XF = -13.0, 34.4, 36.6; ZN, ZS = -21.2, 17.9; HN, HS = -11.0, 7.9; ZC = (HN + HS) / 2; XP = 23.6     # XP = west edge of the side entrance pavilions

def frame(p0, p1): return WallFrame(p0, p1, 0.0)
def entab(m, p0, p1, stone=True, name=None, wreaths=(), scrolls=(), back=.4):
    """Entablature of one side: architrave bands, frieze (stone, or patterned brick with stone discs), dentils. The cornice runs round the ring separately."""
    F = frame(p0, p1); L = F.L
    if m.lod >= 2: bx(m, ST, F, 0, L, A0, A1 - .75, back, back + .02, 'F'); return F
    bx(m, ST, F, 0, L, A0, A0 + .28, back, back + .03, 'FB'); bx(m, ST, F, 0, L, A0 + .28, A0 + .62, back, back + .08, 'FBT'); bx(m, ST if stone else BR, F, 0, L, A0 + .62, A1 - .7, back, back, 'F')
    dentils(m, ST, F, .1, L - .1, A1 - .92, .22, .22, .2, .16)
    for u in wreaths: disc(m, ST, F, u, A0 + 1.12, .36, .07, .3)
    for u in scrolls:
        for k in (-1, 0, 1): disc(m, ST, F, u + k * .62, A0 + 1.12, .3 if k else .26, .07, .4)
    if not stone and m.lod == 0:
        n = int(L / 2.25)
        for i in range(n):
            u = L / n * (i + .5)
            if i % 2: m.relief(ST, F, [(u + .27 * math.cos(t), A0 + 1.1 + .27 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 12, endpoint=False)], .05)
            else:
                for dv in (.8, 1.4): bx(m, ST, F, u - .5, u + .5, A0 + dv, A0 + dv + .06, 0, .03, 'FTB')
    if name and m.lod == 0:
        c = F.P(L / 2, A0 + .86, 0); n = F.n; m.lettering('stone_dark', name, (c[0], c[1], c[2]), (n[0], n[2]), height=.56, depth=.012, weight=.15)     # cut letters: thin, in the tone of their own shadow (photographs), or nobody can read them
    return F
def podium(m, p0, p1, wins=()):
    F = face(m, ST, p0, p1, -2.6, P1 - .3, [W(u, .62, 1.0, .62, depth=.3, frame='paint_black', fw=.05, lit=.15) for u in wins])
    bx(m, ST, F, 0, F.L, P1 - .3, P1, .3, .38, 'FT'); return F
def big(u, v, h, w=2.15): return W(u, v, w, h, cols=2, hb=[.33, .66], fw=.12, bar=.09, depth=.22, sill=ST, sill_h=.2, sill_out=.12, head=ST, head_h=.26, lit=.42)

def side(m, sgn):
    """Long side of a wing: entrance pavilion at the east end, eight bays west of it. sgn +1 = south, -1 = north (mirrored)."""
    z = ZS if sgn > 0 else -ZN
    with m.at((0, 0, 0)):
        S = lambda x, zz: (x, sgn * zz)
        def seg(xa, xb, zz): return (S(xa, zz), S(xb, zz)) if sgn > 0 else (S(xb, zz), S(xa, zz))
        L = XP - X0; U = lambda x, xa, xb: (x - xa) if sgn > 0 else (xb - x)
        cs = [X0 + 1.0 + (L - 1.4) / 8 * (i + .5) for i in range(8)]; pit = (L - 1.4) / 8
        podium(m, *seg(X0, XP, z), wins=[U(c, X0, XP) for c in cs])
        wi = []
        for c in cs: wi += [big(U(c, X0, XP), 2.75, 3.1), big(U(c, X0, XP), 7.35, 3.1)]
        F = face(m, BR, *seg(X0, XP, z - .25), P1, A0, wi)
        F0 = frame(*seg(X0, XP, z))
        for i in range(9):
            x = X0 + 1.0 + pit * i; u = U(x, X0, XP); hw = .55
            if i == 0: a, b = U(X0, X0, XP), U(X0 + 1.5, X0, XP); u, hw = (a + b) / 2, abs(b - a) / 2
            if m.lod < 2: bx(m, BR, F0, u - hw, u + hw, P1, A0, .25, .25, 'FLR')
        if m.lod == 0:
            for c in cs: u = U(c, X0, XP); bx(m, ST, F0, u - .22, u + .22, 6.05, 6.75, .25, .12)
            for i in range(9): u = U(X0 + 1.0 + pit * i, X0, XP); bx(m, ST, F0, u - .55, u + .55, A0 - .02, A0 + .02, 0, .02, 'F')
        entab(m, *seg(X0, XP, z), stone=False)
        # ---- entrance pavilion: two giant columns in antis before a tall dark window and a small pedimented door
        a, b = XP, X1; c = (a + b) / 2 - .15; ow = 6.4; dp = 1.55; lo, hi = c - ow / 2, c + ow / 2; zi = z - dp
        podium(m, *seg(a, lo, z)); podium(m, *seg(hi, b, z)); face(m, BR, *seg(a, lo, z), P1, A0); face(m, BR, *seg(hi, b, z), P1, A0)
        for x, n in ((lo, (1, 0, 0)), (hi, (-1, 0, 0))): m.poly(BR, [(x, P1 - .3, sgn * z), (x, P1 - .3, sgn * zi), (x, A0, sgn * zi), (x, A0, sgn * z)], normal=n)
        m.poly(ST, [(lo, P1, sgn * zi), (hi, P1, sgn * zi), (hi, P1, sgn * (z + 1.0)), (lo, P1, sgn * (z + 1.0))], normal=(0, 1, 0)); m.poly(ST, [(lo, A0, sgn * zi), (hi, A0, sgn * zi), (hi, A0, sgn * z), (lo, A0, sgn * z)], normal=(0, -1, 0))
        uc = ow / 2; ww = 2.7
        door_ = W(uc, P1, 1.9, 2.45, 'door', depth=.55, cols=2, hb=[.42], fw=.16, bar=.16, frame='paint_black', kick=.35, lit=1)
        pane_ = W(uc, P1 + 3.6, ww, 5.75, depth=.35, vb=[.2, .4, .6, .8], hb=[.09, .18, .27, .36, .45, .54, .8, .9], fw=.14, bar=.05, frame='paint_black', lit=.75)
        G = face(m, BR, *seg(lo, hi, zi), P1, A0, [door_, pane_])
        if m.lod < 2:
            bx(m, 'paint_black', G, uc - ww / 2, uc + ww / 2, P1 + 3.6 + 5.75 * .58, P1 + 3.6 + 5.75 * .76, .35, .2)       # ornamental panel between the two lights
            if m.lod == 0:
                for k in (-1, 0, 1): disc(m, 'paint_black', WallFrame(*seg(lo, hi, zi - .13)), uc + k * .78, P1 + 3.6 + 5.75 * .67, .33, .07, .35, 12)
            for s in (-1, 1): bx(m, 'paint_black', G, uc + s * 1.25 - .22, uc + s * 1.25 + .22, P1, P1 + 2.75, 0, .28)
            bx(m, 'paint_black', G, uc - 1.55, uc + 1.55, P1 + 2.55, P1 + 2.95, 0, .36); m.relief('paint_black', G, [(uc - 1.6, P1 + 2.95), (uc + 1.6, P1 + 2.95), (uc, P1 + 3.6)], .3)
            if m.lod == 0: q = G.P(uc, P1 + 2.63, -.36); m.lettering('bell_bronze', 'SMITH MEMORIAL HALL', tuple(q), (0, sgn), height=.16, depth=.015, weight=.17)
        for k in (-1, 1): shaft(m, ST, c + k * (ow / 2 - .72), sgn * (z - .62), P1, A0 - P1, .55)
        F = entab(m, *seg(a, b, z + .02), name='BACH' if sgn < 0 else 'HAYDN', wreaths=[2.9, b - a - 2.9], scrolls=[1.25, b - a - 1.25], back=.4)
        # stepped parapet with a carved block
        for u0, u1, h in ((a + .3, b - .3, .75), (a + 1.5, b - 1.5, 1.15)): m.box(ST, u0, A1 - .1, min(sgn * (z - .9), sgn * (z - .1)), u1, A1 + h, max(sgn * (z - .9), sgn * (z - .1)))
        if m.lod < 2: m.box(ST, c - .75, A1 - .1, min(sgn * (z - 1), sgn * (z + .12)), c + .75, A1 + 1.75, max(sgn * (z - 1), sgn * (z + .12))); m.box(ST, c - .9, A1 + 1.75, min(sgn * (z - 1.1), sgn * (z + .25)), c + .9, A1 + 1.95, max(sgn * (z - 1.1), sgn * (z + .25)))
        # steps between two stone blocks with lamp posts
        gd = min(1.2, pl.g(c, sgn * (z + 5))); n = max(3, round((P1 - gd) / .185)); ex = 1.0 + n * .32; m.poly(ST, [(lo, -2.6, sgn * (z + 1)), (hi, -2.6, sgn * (z + 1)), (hi, P1, sgn * (z + 1)), (lo, P1, sgn * (z + 1))], normal=(0, 0, sgn))
        flight(m, ST, c - 2.0, c + 2.0, sgn * (z + 1.0), P1, n, (P1 - gd) / n, .32, 'z', sgn)
        for k in (-1, 1):
            x0, x1 = sorted((c + k * 2.0, c + k * 4.0)); m.box(ST, x0, -2.6, min(sgn * (z - .02), sgn * (z + ex)), x1, P1 - .3, max(sgn * (z - .02), sgn * (z + ex)))
            if m.lod < 2: m.box(ST, x0 - .08, P1 - .3, min(sgn * (z - .02), sgn * (z + ex + .1)), x1 + .08, P1 - .04, max(sgn * (z - .02), sgn * (z + ex + .1)))
            lamp_post(m, c + k * 3.0, sgn * (z + 2.6), P1 - .04, 2.5)
            xr = c + k * 1.75; rail(m, 'bell_bronze', (xr, P1, sgn * (z + 1.1)), (xr, gd + .1, sgn * (z + ex)), posts=5)

def front(m):
    """Mathews Avenue: the temple front of the recital hall between two closed brick wings."""
    x = XF; c = ZC; half = (HS - HN) / 2; ow = 13.0; dp = 2.5; p = 2.95
    # piers
    for za, zb in ((HS, c + ow / 2), (c - ow / 2, HN)): podium(m, (x, za), (x, zb)); face(m, BR, (x, za), (x, zb), P1, A0)
    for z, s in ((HS, 1), (HN, -1)):       # short returns to the wings
        a, b = ((X1, z), (XF, z)) if s > 0 else ((XF, z), (X1, z)); podium(m, a, b); face(m, BR, a, b, P1, A0); entab(m, a, b, back=.4)
    xi = x - dp; za, zb = c + ow / 2, c - ow / 2
    for z, n in ((za, -1), (zb, 1)): m.poly(BR, [(x, P1 - .3, z), (xi, P1 - .3, z), (xi, A0, z), (x, A0, z)], normal=(0, 0, n))
    m.poly(ST, [(xi, P1, zb), (xi, P1, za), (x + 1.2, P1, za), (x + 1.2, P1, zb)], normal=(0, 1, 0)); m.poly(ST, [(xi, A0, zb), (xi, A0, za), (x, A0, za), (x, A0, zb)], normal=(0, -1, 0))
    pit = 3.78; us = [ow / 2 + k * pit for k in (-1, 0, 1)]; wi = []
    for u in us: wi += [W(u, P1, 1.75, 3.45, 'door', depth=.35, cols=2, hb=[.42, .8], fw=.13, bar=.15, frame='paint_black', kick=.3, lit=1), W(u, P1 + 5.75, 2.35, 2.85, depth=.3, vb=[.27, .73], hb=[.36, .68], fw=.12, bar=.09, frame='paint_black', sill=ST, sill_h=.24, lit=.95)]
    F = face(m, BR, (xi, za), (xi, zb), P1, A0, wi)
    if m.lod < 2:
        for u in us:
            for s in (-1, 1): bx(m, ST, F, u + s * 1.12 - .24, u + s * 1.12 + .24, P1, P1 + 3.9, 0, .16)
            bx(m, ST, F, u - 1.36, u + 1.36, P1 + 3.45, P1 + 3.9, 0, .16); bx(m, ST, F, u - 1.5, u + 1.5, P1 + 4.05, P1 + 4.25, 0, .4); bx(m, ST, F, u - 1.4, u + 1.4, P1 + 3.9, P1 + 4.05, 0, .24)
        bx(m, ST, F, 0, ow, A0 - .55, A0, 0, .12, 'FB')
    for k in (-1.5, -.5, .5, 1.5): shaft(m, ST, x - .68, c - k * pit, P1, A0 - P1, .59, 90)
    L = HS - HN; entab(m, (x + .02, HS), (x + .02, HN), name='SMITH MEMORIAL HALL', wreaths=[3.55, L - 3.55], scrolls=[1.45, L - 1.45], back=.4)
    # attic, pediment
    G = face(m, ST, (x - .35, HS), (x - .35, HN), A1 - .05, E0 - .6)
    for z, s in ((HS, 1), (HN, -1)): a, b = ((X1 - 1.5, z), (x - .35, z)) if s > 0 else ((x - .35, z), (X1 - 1.5, z)); face(m, ST, a, b, A1 - .05, E0 - .6)
    if m.lod < 2:
        bx(m, ST, G, 2.65, L - 2.65, A1 + .25, E0 - .85, 0, .07)
        for u in (1.35, L - 1.35): bx(m, ST, G, u - .8, u + .8, A1 + .35, E0 - .95, 0, .05); disc(m, ST, WallFrame((x - .3, HS), (x - .3, HN)), u, A1 + 1.12, .56, .12, .34, 20)
        if m.lod == 0:         # first line of the inscription as read on the photograph of the east front; the three below cannot be read there: plain bands of the right length
            q = G.P(L / 2, E0 - 1.24, .075); m.lettering('stone_dark', 'THERE IS IN SOULS A SYMPATHY WITH SOUNDS', tuple(q), (G.n[0], G.n[2]), height=.2, depth=.012, weight=.16, spacing=.22)
            for i in range(1, 4): bx(m, ST, G, L / 2 - (4.6, 5.2, 4.9, 4.7)[i], L / 2 + (4.6, 5.2, 4.9, 4.7)[i], E0 - 1.2 - i * .36, E0 - 1.12 - i * .36, .0, .085, 'FTB')
    yt = E0 - .02; m.poly(ST, [(x - .55, yt, HS + .7), (x - .55, yt, HN - .7), (x - .55, E1 + .12, c)], normal=(1, 0, 0))
    disc(m, ST, WallFrame((x - .55, HS), (x - .55, HN)), L / 2, E0 + 1.05, .72, .12, .3, 24)
    if m.lod < 3:
        sec = [(0, 0), (.25, .05), (.7, .3), (.85, .5), (.85, .62), (0, .62)] if m.lod == 0 else [(0, 0), (.85, .35), (.85, .62), (0, .62)]
        m.sweep(ST, sec, [(x - .55, E0 - .05, HS + .75), (x - .55, E1 - .12, c), (x - .55, E0 - .05, HN - .75)], up='perp', side=1, crease=15)
    for z in (HS - .1, c, HN + .1):
        y = E0 + .35 if z != c else E1 + .1; m.box(ST, x - 1.1, y - .5, z - .75, x + .15, y + (.75 if z == c else .55), z + .75)
    # steps
    gd = pl.g(x + 5, c); n = max(3, round((P1 - gd) / .19)); r = (P1 - gd) / n; za, zb = c + 5.65, c - 5.65; flight(m, ST, zb, za, x + 1.2, P1, n, r, .36, 'x', 1)
    m.poly(ST, [(x + 1.2, -2.6, c - ow / 2), (x + 1.2, -2.6, c + ow / 2), (x + 1.2, P1, c + ow / 2), (x + 1.2, P1, c - ow / 2)], normal=(1, 0, 0))
    for s in (-1, 1):
        a, b = sorted((c + s * 5.65, c + s * 9.0)); m.box(ST, x - .02, -2.6, a, x + 1.2 + n * .36, P1 - .28, b)
        if m.lod < 2: m.box(ST, x - .02, P1 - .28, a - .06, x + 1.3 + n * .36, P1 - .02, b + .06)
        rail(m, 'bell_bronze', (x + 1.3, P1, c + s * 5.4), (x + 1.2 + n * .36, gd + .1, c + s * 5.4), posts=5); rail(m, 'paint_black', (x + 1.3, P1, c + s * 1.9), (x + 1.2 + n * .36, gd + .1, c + s * 1.9), posts=5)
    # closed wings either side
    for z0, z1, nm in ((ZS, HS, 'PALESTRINA'), (HN, ZN, 'BEETHOVEN')):
        podium(m, (X1, z0), (X1, z1), wins=[3.2, 6.6]); F = face(m, BR, (X1 - .15, z0), (X1 - .15, z1), P1, A0); L = F.L; F = frame((X1, z0), (X1, z1)); u = L / 2
        if m.lod < 2:
            for a, b in ((0, 1.15), (1.6, 2.35), (L - 2.35, L - 1.6), (L - 1.15, L)): bx(m, BR, F, a, b, P1, A0, .15, .15, 'FLR'); bx(m, ST, F, a, b, 7.35, 7.65, 0, .03)
            bx(m, ST, F, u - 1.85, u + 1.85, 8.25, 10.55, .15, .02); bx(m, ST, F, u - 2.05, u + 2.05, 8.05, 8.25, .15, .22); bx(m, ST, F, u - 2.35, u + 2.35, 7.3, 7.65, .15, .07)
            for s in (-1, 1): bx(m, BR, F, u + s * 2.0 - .13, u + s * 2.0 + .13, 8.25, 10.8, .15, .12)
            bx(m, BR, F, u - 2.13, u + 2.13, 10.55, 10.8, .15, .12)
        entab(m, (X1 + .02, z0), (X1 + .02, z1), name=nm, wreaths=[1.0, 2.3, L - 2.3, L - 1.0], back=.4)

def back(m):
    """West side: two rows of windows, the raised hall with three small ones, the side door, the low addition."""
    for za, zb, x in ((ZN, -15.7, X0), (-15.7, 11.8, -15.0), (11.8, ZS, X0)):
        L = zb - za; w = []; mid = abs(x + 15) < .01; F0 = frame((x, za), (x, zb))
        cs = [L / 2] if not mid else [2.3, 6.4, 10.5, 14.6, 18.7, 22.8]
        for u in cs:
            w.append(big(u, 7.35, 3.1))
            if not mid or u in (2.3, 22.8): w.append(big(u, 2.75, 3.1))
        if mid: w += [W(L - 1.75, P1 - .5, 1.5, 4.0, 'door', depth=.8, hb=[.68], fw=.12, bar=.12, frame='paint_black', kick=.3, lit=.6), W(L - 1.75, 7.35, 1.5, 3.1, cols=2, hb=[.33, .66], fw=.12, bar=.09, sill=ST, head=ST, head_h=.26)]
        podium(m, (x, za), (x, zb if not mid else zb - 2.9), wins=[L / 2] if not mid else [])
        if mid: podium(m, (x, zb - .7), (x, zb)); face(m, ST, (x, zb - 2.9), (x, zb - .7), -2.6, P1 - .5)
        F = face(m, BR, (x + .2, za), (x + .2, zb), P1 - .5, A0, w)
        if m.lod < 2:
            for u, hw in ([(.4, .4), (L - .4, .4)] if not mid else [(.3, .3), (4.35, .5), (8.45, .5), (12.55, .5), (16.65, .5), (20.75, .5), (L - 3.4, .35), (L - .3, .3)]): bx(m, BR, F0, u - hw, u + hw, P1, A0, .2, .2, 'FLR')
            if mid:
                for s in (-1, 1): bx(m, ST, F0, L - 1.75 + s * .95 - .2, L - 1.75 + s * .95 + .2, P1 - .5, P1 + 3.9, .2, .34)
                bx(m, ST, F0, L - 3.0, L - .5, P1 + 3.5, P1 + 4.0, .2, .42)
        entab(m, (x, za), (x, zb), stone=False)
    for z, s in ((-15.7, -1), (11.8, 1)):
        a, b = ((-15.0, z), (X0, z)) if s > 0 else ((X0, z), (-15.0, z)); podium(m, a, b); face(m, BR, a, b, P1, A0); entab(m, a, b, stone=False, back=.4)
    gd = min(1.0, pl.g(-17.5, 10)); n = max(1, round((P1 - .5 - gd) / .18)); flight(m, ST, 8.3, 11.8, -15.0, P1 - .5, n, (P1 - .5 - gd) / n, .35, 'x', -1)
    # low addition of brick with a flat roof (map outline and aerial; its height is not in the lidar data, 4.6 m is estimated from the photo)
    R = [(-30.2, -11.9), (-30.2, 7.0), (-15.1, 7.0), (-15.1, -11.9)]
    face(m, BR, R[0], R[1], -2.6, 4.6, [W(u, 1.6, 1.6, 1.7, cols=2, frame='paint_black', sill=ST) for u in bays(18.9, 4, .8)]); face(m, BR, R[1], R[2], -2.6, 4.6, [W(u, 1.6, 1.6, 1.7, cols=2, frame='paint_black', sill=ST) for u in (3.2, 7.4)]); face(m, BR, R[3], R[0], -2.6, 4.6, [W(4.0, 1.6, 1.6, 1.7, cols=2, frame='paint_black', sill=ST), W(10.5, 0, 2.0, 2.4, 'door', cols=2, frame='paint_black', kick=.4)])
    parapet(m, BR, R, 4.6, 4.6, 4.25, 'roof_brown', cope=ST)
    # raised hall behind the cornice
    face(m, BR, (X0 + .6, HN), (X0 + .6, HS), A1 - 1, E0 - .5, [W(u, 14.35, 1.5, 1.45, cols=2, hb=[.5], fw=.1, bar=.07, sill=ST, lit=.2) for u in (5.2, 9.45, 13.7)])
    if m.lod < 2:
        for u in (.5, 3.2, 7.3, 11.6, 15.7, 18.4): bx(m, BR, frame((X0 + .6, HN), (X0 + .6, HS)), u - .4, u + .4, A1 - .2, E0 - .5, 0, .15, 'FLR')

def build(m):
    front(m); side(m, 1); side(m, -1); back(m)
    ring = [(XF, HS), (XF, HN), (X1, HN), (X1, ZN), (X0, ZN), (X0, -15.7), (-15.0, -15.7), (-15.0, 11.8), (X0, 11.8), (X0, ZS), (X1, ZS), (X1, HS)]
    moulding(m, ST, [(0, 0), (.16, .02), (.22, .16), (.62, .24), (.66, .5), (.8, .62), (.86, .75), (0, .75)], ring, A1 - .75)
    # hall sides above the wings
    face(m, BR, (X0 + .6, HS), (X1 - 1.5, HS), A1, E0 - .5); face(m, BR, (X1 - 1.5, HN), (X0 + .6, HN), A1, E0 - .5)
    hr = [(XF - .35, HS), (XF - .35, HN), (X0 + .6, HN), (X0 + .6, HS)]
    moulding(m, ST, [(0, 0), (.14, .04), (.2, .2), (.5, .3), (.62, .6), (0, .6)], hr, E0 - .6)
    if m.lod == 0: dentils(m, ST, WallFrame((XF - .35, HS), (XF - .35, HN)), .1, HS - HN - .1, E0 - .72, .2)
    # roofs: white membrane, low hips on the wings, the hall ridge east-west with a hip at the west end
    xa, xb = X0 + .1, XF - 1.0; hz = (HS - HN) / 2; ye, yr = E0 - .02, E1 - .25
    m.poly(RF, [(xa, ye, HS + .5), (xb, ye, HS + .5), (xb, yr, ZC), (xa + 6.5, yr, ZC)], normal=(0, 1, .3)); m.poly(RF, [(xa, ye, HN - .5), (xb, ye, HN - .5), (xb, yr, ZC), (xa + 6.5, yr, ZC)], normal=(0, 1, -.3)); m.poly(RF, [(xa, ye, HN - .5), (xa, ye, HS + .5), (xa + 6.5, yr, ZC)], normal=(-.3, 1, 0))
    m.poly(RF, [(xb, ye, HN - .5), (xb, ye, HS + .5), (xb, yr, ZC)], normal=(-1, 0, 0))
    for za, zb, s in ((HS, ZS, 1), (HN, ZN, -1)):
        y0, y1 = A1, 16.0; zt = za + s * 4.0; w0, w1 = X0 - .1, X1 + .1; e = zb + s * .1
        m.poly(RF, [(w0, y0, e), (w1, y0, e), (w1 - 6, y1, zt), (w0 + 6, y1, zt)], normal=(0, 1, .3 * s)); m.poly(RF, [(w0, y0, za), (w0, y0, e), (w0 + 6, y1, zt), (w0 + 6, y1, za)], normal=(-.3, 1, 0)); m.poly(RF, [(w1, y0, za), (w1, y0, e), (w1 - 6, y1, zt), (w1 - 6, y1, za)], normal=(.3, 1, 0)); m.poly(RF, [(w0 + 6, y1, za), (w1 - 6, y1, za), (w1 - 6, y1, zt), (w0 + 6, y1, zt)], normal=(0, 1, 0))
    m.poly(RF, [(-15.0, A1, HN), (-15.0, A1, HS), (X0 + .7, A1 + .35, HS), (X0 + .7, A1 + .35, HN)], normal=(0, 1, 0))
    for z0, z1 in ((-15.7, HN), (HS, 11.8)): m.poly(RF, [(-15.0, A1, z0), (-15.0, A1, z1), (X0, A1, z1), (X0, A1, z0)], normal=(0, 1, 0))
    if m.lod < 2:      # the light curb behind the wing cornices
        for r in ([(X1 - .15, HS), (X1 - .15, ZS - .15), (X0 + .15, ZS - .15)], [(X0 + .15, ZN + .15), (X1 - .15, ZN + .15), (X1 - .15, HN)]): m.sweep(RF, rect_section(-.12, .12, 0, .42), r, y=A1 - .02)
        m.box('steel', -8.4, 18.0, -6.6, -6.8, 20.1, -5.0); m.box('steel', 2.4, 18.3, -3.6, 3.6, 19.8, -2.4)

pl = Place('smith', 'Smith Memorial Hall', .47, (41.5, ZC))
if __name__ == '__main__':
    finish(pl, build, ['Smith Memorial Hall'], [21864],
           [[(X0, ZN), (X0, ZS), (X1, ZS), (X1, ZN)], [(-15.0, -15.7), (-15.0, 11.8), (X0, 11.8), (X0, -15.7)], [(-30.2, -11.9), (-30.2, 7), (-15, 7), (-15, -11.9)], [(X1, 4.4), (XF, HS), (XF, 4.9)], [(XF, ZC + 5.6), (XF, ZC + 9), (XF + 4.6, ZC + 9), (XF + 4.6, ZC + 5.6)], [(XF, ZC - 9), (XF, ZC - 5.6), (XF + 4.6, ZC - 5.6), (XF + 4.6, ZC - 9)]],
           flood=[dict(pos=[46, .6, ZC], aim=[36, 9, ZC], power=.9, cone=42), dict(pos=[34, 10.5, ZC], aim=[34, 3, ZC], power=.7, cone=60)])
