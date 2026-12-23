"""Spurlock Museum and Krannert Art Museum (with the Art and Design wing that shares its outline).   museums.py spurlock|kam [--quick]
Masses: OpenStreetMap parts and USGS lidar roof heights. Looks: public photographs, looked at only. Sources, and what is measured or estimated: museums.md
World metres inside m.at((-AX, 0, -AZ)): x east, z south, y above site.y."""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

LIT = [k / 255 for k in (10, 67, 51, 35, 76, 19, 3, 60, 44, 85, 28, 69)]        # pane values the night shader draws as a lit room
RNG = np.random.default_rng(5); LITE = False                               # LITE = the middle level: same walls and roofs, fewer bars and a coarser lattice

class Face:
    """A vertical wall plane from p to q (x, z), outside on the right of p -> q. at(u, y, d): u along, d outward."""
    def __init__(s, p, q):
        s.p, s.q = np.array(p, float), np.array(q, float); s.L = float(np.linalg.norm(s.q - s.p)); s.t = (s.q - s.p) / s.L; s.n = np.array([-s.t[1], s.t[0]])
    def at(s, u, y, d=0.0): v = s.p + s.t * u + s.n * d; return (float(v[0]), float(y), float(v[1]))
def slab(m, slot, f, u0, u1, y0, y1, d, back=0.0):
    """Box on a face: proud by d, five sides."""
    A = f.at; N = (f.n[0], 0, f.n[1]); T = (f.t[0], 0, f.t[1]); nT = (-f.t[0], 0, -f.t[1])
    m.poly(slot, [A(u0, y0, d), A(u1, y0, d), A(u1, y1, d), A(u0, y1, d)], normal=N)
    for y, s in ((y0, -1), (y1, 1)): m.poly(slot, [A(u0, y, back), A(u1, y, back), A(u1, y, d), A(u0, y, d)], normal=(0, s, 0))
    for u, n in ((u0, nT), (u1, T)): m.poly(slot, [A(u, y0, back), A(u, y1, back), A(u, y1, d), A(u, y0, d)], normal=n)
def wall(m, slot, f, y0, top, holes=(), reveal=0.3):
    """Wall with rectangular holes (u0, u1, y0, y1) and their reveals. top = one height or [(u, y), ...] from u = L back to 0."""
    A = f.at; N = (f.n[0], 0, f.n[1]); tp = [(f.L, top), (0, top)] if np.isscalar(top) else top
    m.poly(slot, [A(0, y0), A(f.L, y0)] + [A(u, y) for u, y in tp], holes=[[A(a, c), A(b, c), A(b, d), A(a, d)] for a, b, c, d in holes], normal=N)
    for a, b, c, d in holes:
        o = A((a + b) / 2, (c + d) / 2, -reveal / 2)
        for (u, v), (w, x) in zip([(a, c), (b, c), (b, d), (a, d)], [(b, c), (b, d), (a, d), (a, c)]):
            Q = [A(u, v), A(w, x), A(w, x, -reveal), A(u, v, -reveal)]; m.poly(slot, Q, normal=tuple(np.array(o) - np.mean(Q, 0)))
def glaze(m, f, u0, u1, ys, n, bar, d=-0.25, w=0.07, dep=0.12, lit=None, p_lit=0.8, off=0.62):
    A = f.at; N = (f.n[0], 0, f.n[1]); us = np.linspace(u0, u1, n + 1)
    for i in range(n):
        for j in range(len(ys) - 1):
            v = (LIT[int(RNG.integers(0, len(LIT)))] if lit is None else lit) if RNG.random() < p_lit else off
            m.poly('glass', [A(us[i], ys[j], d), A(us[i + 1], ys[j], d), A(us[i + 1], ys[j + 1], d), A(us[i], ys[j + 1], d)], normal=N, lit=v)
    if LITE and n < 5: return
    for u in us: slab(m, bar, f, max(u0, u - w / 2), min(u1, u + w / 2), ys[0], ys[-1], d + dep, back=d)
    for y in ys: slab(m, bar, f, u0, u1, max(ys[0], y - w / 2), min(ys[-1], y + w / 2), d + dep * 0.8, back=d)
def coping(m, slot, pts, w, t):
    for a, b in zip(pts[:-1], pts[1:]): m.beam(slot, a, b, w, t)

# ================================================================== Spurlock Museum
def spurlock():
    ring = [(624.9, 243.9), (645.9, 243.7), (645.7, 231.3), (641.8, 231.4), (641.7, 217.6), (666.5, 217.3), (666.7, 234.3), (673.2, 234.3), (673.5, 261.8), (659.1, 261.9), (659.1, 258.2), (651.3, 258.2), (651.3, 276.4), (631.9, 276.7), (631.6, 257.6), (625.1, 257.4)]
    site = Site('Spurlock Museum', ring=ring, y=222.36); AX, AZ = site.anchor; m = Model('spurlock', seed=3); BR, LS, RF, CU, DK = 'brick_quad', 'limestone_pale', 'slate_green', 'bronze_dark', 'brick_dark'; LO = -1.4
    def seams(P0, P1, Q0, Q1, sp=0.62):
        """Standing seams on a roof plane between the eave line P0-P1 and the ridge line Q0-Q1 (all 3D)."""
        P0, P1, Q0, Q1 = (np.array(v, float) for v in (P0, P1, Q0, Q1)); L = np.linalg.norm(P1 - P0); n = int(L / sp); d = (P1 - P0) / L
        nn = unit(np.cross(P1 - P0, Q0 - P0)); nn = nn if nn[1] > 0 else -nn; a0, a1 = np.dot(Q0 - P0, d), np.dot(Q1 - P0, d); up = (Q0 - P0) - d * a0
        for i in range(1, n):
            s = i * L / n; h = 1.0
            if s < a0: h = s / a0
            elif s > a1: h = (L - s) / max(L - a1, 1e-6)
            if h > 0.03: a = P0 + d * s; m.beam(RF, a + nn * 0.03, a + up * h + nn * 0.03, 0.035, 0.07, up=nn)
    def gable_front(f, eave, ridge, holes=()):
        """Brick gable with a stone coping, stone kneelers, three recessed joints and a small stepped pattern of pale headers under the top (photographs)."""
        c = f.L / 2; e, r = eave + 0.45, ridge + 0.45; wall(m, BR, f, LO, [(f.L, e), (c, r), (0, e)], holes)
        A = f.at; m.poly(BR, [A(0, LO, -0.45), A(f.L, LO, -0.45), A(f.L, e, -0.45), A(c, r, -0.45), A(0, e, -0.45)], normal=(-f.n[0], 0, -f.n[1]))
        for u in (0, f.L): m.poly(BR, [A(u, LO), A(u, LO, -0.45), A(u, e, -0.45), A(u, e)], normal=tuple(np.array(A(u, 0)) - np.array(A(c, 0))))
        for u in (0, f.L): coping(m, LS, [A(u, e + 0.05, -0.2), A(c, r + 0.05, -0.2)], 0.62, 0.2)
        for u in (0.28, f.L - 0.28): slab(m, LS, f, u - 0.32, u + 0.32, e - 0.75, e + 0.12, 0.1, back=-0.45)
        slab(m, LS, f, c - 0.26, c + 0.26, r - 0.5, r + 0.3, 0.1, back=-0.45)
        for y in (4.1, 6.1, 8.0): slab(m, DK, f, 0.02, f.L - 0.02, y, y + 0.07, 0.012)
        for k in range(1, 5):
            for j in range(k): slab(m, LS, f, c - k * 0.17 + j * 0.34 + 0.07, c - k * 0.17 + j * 0.34 + 0.27, r - 1.05 - k * 0.22, r - 0.95 - k * 0.22, 0.02)
    def key_band(f, u0, u1, y=1.45, h=1.25):
        """Frieze of dark brick squares with a pale stone in the middle, between two dark courses."""
        n = max(1, int((u1 - u0) / 1.6)); w = (u1 - u0) / n
        for yy in (y - 0.12, y + h + 0.04): slab(m, DK, f, u0, u1, yy, yy + 0.08, 0.02)
        for i in range(n):
            c = u0 + (i + 0.5) * w; a, b = c - h * 0.46, c + h * 0.46
            for q in ((a, b, y, y + 0.13), (a, b, y + h - 0.13, y + h), (a, a + 0.13, y + 0.13, y + h - 0.13), (b - 0.13, b, y + 0.13, y + h - 0.13)): slab(m, DK, f, *q, 0.025)
            slab(m, LS, f, c - 0.12, c + 0.12, y + h / 2 - 0.12, y + h / 2 + 0.12, 0.03)
    def pipe(x, z, y1):
        m.beam(CU, (x, 0.1, z), (x, y1, z), 0.12); m.box(CU, x - 0.17, y1 - 0.1, z - 0.17, x + 0.17, y1 + 0.25, z + 0.17)
    with m.at((-AX, 0, -AZ)):
        with m.part('north wing'):
            x0, x1, z0, z1, e, r = 641.7, 666.6, 217.4, 231.4, 8.55, 15.5; zc = (z0 + z1) / 2
            fw = Face((x0, z0), (x0, z1)); gable_front(fw, e, r, [(2.0, 2.75, 1.2, 7.4)]); glaze(m, fw, 2.0, 2.75, [1.2, 3.0, 5.2, 7.4], 1, CU); key_band(fw, 3.6, fw.L - 3.9)
            fe = Face((x1, z1), (x1, z0)); gable_front(fe, e, r); key_band(fe, 2.0, fe.L - 2.0)
            for f, ks in ((Face((x1, z0), (x0, z0)), 1), (Face((x0, z1), (x1, z1)), 0)):
                wall(m, BR, f, LO, e); slab(m, CU, f, 0.45, f.L - 0.45, e - 0.35, e - 0.05, 0.28)
                if ks: key_band(f, 3.0, f.L - 3.0); [slab(m, DK, f, 0.02, f.L - 0.02, y, y + 0.07, 0.012) for y in (4.1, 6.1, 8.0)]
            slab(m, LS, fw, fw.L - 3.6, fw.L + 0.03, 1.2, 2.95, 0.05); slab(m, LS, fw, -0.03, 0.9, 1.2, 2.95, 0.05)
            for zz, s in ((z0 - 0.35, -1), (z1 + 0.35, 1)):
                E0, E1, R0, R1 = (x0 + 0.45, e - 0.15, zz), (x1 - 0.45, e - 0.15, zz), (x0 + 0.45, r, zc), (x1 - 0.45, r, zc); m.poly(RF, [E0, E1, R1, R0], normal=(0, 1, s * 0.5)); seams(E0, E1, R0, R1)
            m.beam(RF, (x0 + 0.4, r + 0.03, zc), (x1 - 0.4, r + 0.03, zc), 0.3, 0.1); pipe(x0 + 0.7, z1 + 0.12, e - 0.4); pipe(x0 + 0.7, z0 - 0.12, e - 0.4)
        with m.part('southwest wing'):
            x0, x1, z0, z1, e, r = 624.9, 652.0, 243.8, 257.6, 8.6, 15.6; zc = (z0 + z1) / 2; xh = x1 - (z1 - z0) / 2
            fw = Face((x0, z0), (x0, z1)); hs = [(u, u + 0.9, 0.35, 1.25) for u in (3.2, 5.6, 8.0)]; gable_front(fw, e, r, hs); slab(m, LS, fw, -0.03, fw.L + 0.03, 1.35, 2.95, 0.05)
            fn = Face((x0 + 21.0, z0), (x0, z0)); hn = [(u, u + 0.95, 0.35, 1.25) for u in (8.4, 11.6, 14.8)] + [(17.2, 18.6, 0.05, 1.25)]; wall(m, BR, fn, LO, e, hn); slab(m, LS, fn, 6.4, fn.L + 0.03, 1.35, 2.95, 0.05)
            for f, h_ in ((fw, hs), (fn, hn)):
                for a, b, c, d in h_: glaze(m, f, a, b, [c, d], 1, CU, p_lit=0.6)
            fs = Face((x0, z1), (x1, z1)); wall(m, BR, fs, LO, e); fe = Face((x1, z1), (x1, z0)); wall(m, BR, fe, LO, e)
            for f in (fn, fs): [slab(m, DK, f, 0.02, f.L - 0.02, y, y + 0.07, 0.012) for y in (4.1, 6.1, 8.0)]; slab(m, CU, f, 0.0 if f is fn else 0.45, f.L - (0.45 if f is fn else 0), e - 0.35, e - 0.05, 0.28)
            for zz, s in ((z0 - 0.35, -1), (z1 + 0.35, 1)):
                E0, E1, R0, R1 = (x0 + 0.45, e - 0.15, zz), (x1 + 0.35, e - 0.15, zz), (x0 + 0.45, r, zc), (xh, r, zc); m.poly(RF, [E0, E1, R1, R0], normal=(0, 1, s * 0.5)); seams(E0, E1, R0, R1); m.beam(RF, E1, R1, 0.16, 0.12)
            E0, E1 = (x1 + 0.35, e - 0.15, z0 - 0.35), (x1 + 0.35, e - 0.15, z1 + 0.35); R = (xh, r, zc); m.poly(RF, [E0, E1, R], normal=(1, 1, 0)); seams(E0, E1, R, R)
            m.beam(RF, (x0 + 0.4, r + 0.03, zc), (xh, r + 0.03, zc), 0.3, 0.1); pipe(x0 + 20.6, z0 - 0.12, e - 0.4); pipe(x0 + 0.7, z1 + 0.12, e - 0.4)
        with m.part('east wing'):
            x0, x1, z0, z1, e, r = 659.1, 673.4, 234.2, 261.9, 8.5, 14.2; xc = (x0 + x1) / 2; zh = z0 + (x1 - x0) / 2
            fs = Face((x0, z1), (x1, z1)); gable_front(fs, e, r); key_band(fs, 1.6, fs.L - 1.6)
            fe = Face((x1, z1), (x1, z0)); he = [(u, u + 1.2, 1.0, 2.9) for u in np.arange(3.0, 25, 4.2)]; wall(m, BR, fe, LO, e, he); [glaze(m, fe, a, b, [c, 1.9, d], 1, CU, p_lit=0.5) for a, b, c, d in he]
            fn = Face((x1, z0), (x0, z0)); wall(m, BR, fn, LO, e); fw = Face((x0, z0), (x0, z1)); wall(m, BR, fw, LO, e)
            for f in (fe, fn, fw): [slab(m, DK, f, 0.02, f.L - 0.02, y, y + 0.07, 0.012) for y in (4.1, 6.1, 8.0)]; slab(m, CU, f, 0.45 if f is fe else 0, f.L - (0.45 if f is fw else 0), e - 0.35, e - 0.05, 0.28)
            for xx, s in ((x0 - 0.35, -1), (x1 + 0.35, 1)):
                E0, E1, R0, R1 = (xx, e - 0.15, z1 - 0.45), (xx, e - 0.15, z0 - 0.35), (xc, r, z1 - 0.45), (xc, r, zh); m.poly(RF, [E0, E1, R1, R0], normal=(s * 0.5, 1, 0)); seams(E0, E1, R0, R1); m.beam(RF, E1, R1, 0.16, 0.12)
            E0, E1, R = (x0 - 0.35, e - 0.15, z0 - 0.35), (x1 + 0.35, e - 0.15, z0 - 0.35), (xc, r, zh); m.poly(RF, [E0, E1, R], normal=(0, 1, -1)); seams(E0, E1, R, R); m.beam(RF, (xc, r + 0.03, z1 - 0.4), (xc, r + 0.03, zh), 0.3, 0.1)
        with m.part('hall'):
            # flat-roofed entrance hall between the gables: glass front of eight bays, copper fascia (photographs by day and night; lidar roof 8.7)
            f = Face((646.0, 231.4), (646.0, 243.8)); m.box(CU, 646.0, 7.45, 231.3, 659.3, 8.85, 243.9, faces='xXY', slots={'Y': 'roof_flat'}); slab(m, CU, f, -0.1, f.L + 0.1, 7.45, 8.85, 0.45, back=-0.1); slab(m, CU, f, -0.1, f.L + 0.1, 8.72, 8.9, 0.55, back=-0.1)
            for i in range(1, 9): slab(m, 'copper_dark', f, i * f.L / 9 - 0.02, i * f.L / 9 + 0.02, 7.5, 8.72, 0.46, back=0.44)
            glaze(m, f, 0.0, f.L, [0.12, 2.55, 5.0, 7.45], 8, CU, d=-0.1, w=0.05, dep=0.05, p_lit=1.0)
            for i in range(1, 8):
                for y in (2.55, 5.0): slab(m, 'steel', f, i * f.L / 8 - 0.1, i * f.L / 8 + 0.1, y - 0.1, y + 0.1, 0.02, back=-0.1)
            u = f.L / 8
            for k in (5, 6): slab(m, 'steel', f, k * u + 0.72, k * u + 0.78, 0.95, 1.6, 0.08, back=0.02); slab(m, CU, f, k * u, (k + 1) * u, 2.42, 2.62, 0.05, back=-0.1); slab(m, CU, f, k * u, (k + 1) * u, 0.12, 0.34, 0.0, back=-0.1)
            m.box('concrete', 641.6, -0.9, 231.6, 646.1, 0.1, 243.6, faces='xYzZ'); m.box(BR, 651.8, LO, 243.0, 659.2, 9.1, 258.2, slots={'Y': 'roof_flat'}, faces='XYZ')
            for q in ((654.2, 9.1, 245.5, 657.2, 10.6, 248.5), (655.0, 9.1, 251.0, 657.4, 10.2, 253.0)): m.box('steel', *q, bevel=0.03)
        with m.part('south block'):
            x0, x1, z0, z1, h = 631.8, 651.3, 257.6, 276.6, 5.3
            for p, q, hs in (((x0, z0), (x0, z1), [(3 + 3.9 * i, 5.1 + 3.9 * i, 0.9, 3.0) for i in range(4)]), ((x0, z1), (x1, z1), [(1.6, 2.7, 0.05, 2.3), (4.4, 7.6, -0.05, 3.1), (9.0, 12.2, -0.05, 3.1)]), ((x1, z1), (x1, z0), [(3 + 3.9 * i, 5.1 + 3.9 * i, 0.9, 3.0) for i in range(3)])):
                f = Face(p, q); wall(m, BR, f, LO, h, hs); slab(m, LS, f, -0.05, f.L + 0.05, h - 0.32, h, 0.07, back=-0.3); slab(m, DK, f, 0.02, f.L - 0.02, 3.7, 3.77, 0.012)
                for a, b, c, d in hs:
                    if c < 0.5:
                        m.poly(CU, [f.at(a, c, -0.25), f.at(b, c, -0.25), f.at(b, d, -0.25), f.at(a, d, -0.25)], normal=(f.n[0], 0, f.n[1]))
                        for y in np.arange(c + 0.5, d, 0.5): slab(m, CU, f, a, b, y, y + 0.05, -0.22, back=-0.25)
                    else: glaze(m, f, a, b, [c, 2.2, d], 2, CU, p_lit=0.5); slab(m, LS, f, a - 0.1, b + 0.1, c - 0.16, c, 0.06)
            m.poly('roof_flat', [(x0, h - 0.4, z0), (x1, h - 0.4, z0), (x1, h - 0.4, z1), (x0, h - 0.4, z1)], normal=(0, 1, 0)); m.box('steel', 639, h - 0.4, 263, 642.5, h + 0.9, 266, bevel=0.03)
        m.lettering('stone_dark', 'SPURLOCK MUSEUM', (624.85, 1.72, 250.7), (-1, 0), height=0.52, depth=0.012, weight=0.14); m.lettering('stone_dark', 'WILLIAM R. AND CLARICE V.', (624.85, 2.42, 247.25), (-1, 0), height=0.24, depth=0.012, weight=0.14, align='left')     # cut into the stone band (photograph)
    flood = [dict(pos=[round(x - AX, 1), 0.4, round(z - AZ, 1)], aim=[round(a - AX, 1), 8, round(b - AZ, 1)], power=0.8, cone=42) for x, z, a, b in ((634, 224.4, 641.7, 224.4), (617.5, 250.7, 624.9, 250.7))]
    return site, m, flood, dict(names=['Spurlock Museum']), [ring]

# ================================================================== Krannert Art Museum, Kinkead Pavilion, Art and Design wing
def kam():
    ring = [(-392.5, 878.2), (-312.6, 878.2), (-312.6, 876.2), (-277.6, 876.2), (-277.6, 857.1), (-264.4, 857.0), (-264.4, 840.7), (-256.0, 840.7), (-256.0, 845.2), (-250.6, 843.5), (-244.8, 842.4), (-239.2, 841.7), (-233.8, 841.6), (-227.8, 842.2), (-221.8, 843.4), (-216.6, 845.0), (-216.6, 840.3), (-208.2, 840.3), (-208.2, 856.2), (-225.2, 856.2), (-225.2, 893.2), (-310.0, 893.2), (-310.0, 899.1), (-392.5, 899.1)]
    site = Site('Krannert Art Museum', ring=ring, y=227.43); AX, AZ = site.anchor; m = Model('kam', seed=4); MB, CR, BR, GD, WH, DK = 'limestone_pale', 'stone_cream', 'brick_quad', 'bell_bronze', 'marble', 'bronze_dark'; LO = -1.4
    with m.at((-AX, 0, -AZ)):
        with m.part('museum 1961'):
            x0, x1, z0, z1, h = -277.6, -225.2, 857.0, 893.2, 7.25
            def cladding(f, u0, u1):
                for u in np.arange(u0 + 1.55, u1 - 0.2, 1.55): slab(m, 'stone_dark', f, u - 0.008, u + 0.008, 0.05, 6.25, 0.006)
                for y in (2.1, 4.2): slab(m, 'stone_dark', f, u0, u1, y - 0.008, y + 0.008, 0.006)
            S = Face((x0, z1), (x1, z1)); a, b = 14.0, 38.4                                                      # stone, recessed front with the gold screen, stone
            wall(m, MB, S, LO, 6.3, [(a, b, 0.0, 6.3 - 1e-3)], reveal=1.1); cladding(S, 0, a); cladding(S, b, S.L)
            for f in (Face((x1, z1), (x1, z0)), Face((x0, z0), (x0, z1)), Face((x1, z0), (x0, z0))): wall(m, MB, f, LO, 6.3); cladding(f, 0, f.L)
            m.box(WH, x0 - 0.85, 6.3, z0 - 0.2, x1 + 0.85, h, z1 + 0.95, faces='xXyYzZ', slots={'Y': 'roof_flat'}, bevel=0.03); m.poly('concrete', [S.at(a, 0.02, 0), S.at(b, 0.02, 0), S.at(b, 0.02, -1.1), S.at(a, 0.02, -1.1)], normal=(0, 1, 0))
            n = 8; w = (b - a) / n; T = 6.28
            glaze(m, S, a, b, [0.05, 2.5, T], n * 2, DK, d=-1.05, p_lit=1.0)
            for i in range(n + 1): slab(m, GD, S, a + i * w - 0.07, a + i * w + 0.07, 0.02, T, -0.05, back=-1.0)
            for i in range(n):                                                                                        # every bay: two lattice leaves full height and a lattice transom panel; clear glass between them
                p, q = a + i * w + 0.07, a + (i + 1) * w - 0.07; lw = (q - p) * 0.27
                for u0_, u1_, y0_, y1_ in ((p, p + lw, 0.05, T), (q - lw, q, 0.05, T), (p + lw, q - lw, 3.7, T)):
                    slab(m, GD, S, u0_, u0_ + 0.04, y0_, y1_, -0.33, back=-0.38); slab(m, GD, S, u1_ - 0.04, u1_, y0_, y1_, -0.33, back=-0.38); slab(m, GD, S, u0_, u1_, y0_, y0_ + 0.05, -0.33, back=-0.38)
                    W_, H_ = u1_ - u0_, y1_ - y0_; k = (0.42 if y0_ < 1 else 0.46) * (2 if LITE else 1)
                    for c in np.arange(-W_ * 1.6 + k / 2, H_, k):                                                     # diagonals of slope 1.6, clipped to the leaf
                        for sg in (1, -1):
                            t0, t1 = max(0.0, -c / 1.6), min(W_, (H_ - c) / 1.6)
                            if t1 - t0 < 0.05: continue
                            U = lambda t: u0_ + t if sg > 0 else u1_ - t
                            A, B_ = S.at(U(t0), y0_ + c + 1.6 * t0, -0.355), S.at(U(t1), y0_ + c + 1.6 * t1, -0.355); m.beam(GD, A, B_, 0.06 if LITE else 0.03, 0.035, up=(0, 0, 1))
                if i in (0, 1, 2, 4, 5, 6): u = p + 0.02; slab(m, 'steel', S, u - 0.42, u + 0.42, 2.3, 5.9, 0.34, back=0.3); slab(m, DK, S, u - 0.03, u + 0.03, 5.9, 5.96, 0.6, back=-0.1)
            i = 4; p = a + i * w; slab(m, DK, S, p + w * 0.27, p + w * 0.73, 2.35, 2.5, -0.9, back=-1.05); [slab(m, 'steel', S, p + w * v - 0.03, p + w * v + 0.03, 0.9, 1.5, -0.88, back=-1.0) for v in (0.47, 0.53)]
            m.poly('roof_flat', [(x0, h + 0.02, z0), (x1, h + 0.02, z0), (x1, h + 0.02, z1), (x0, h + 0.02, z1)], normal=(0, 1, 0))
            for q in ((-268, 864, -264.5, 867), (-250, 866, -246, 869), (-240, 880, -237.5, 882)): m.box('steel', q[0], h, q[1], q[2], h + 1.1, q[3], bevel=0.03)
            m.box(CR, -276.5, -0.8, 899.2, -268.5, 1.35, 900.1, bevel=0.03); m.lettering('stone_dark', 'KRANNERT ART MUSEUM', (-272.5, 0.62, 900.1), (0, 1), height=0.3, depth=0.012, weight=0.13)
        with m.part('kinkead'):
            H = 10.65; arc = [(-256.0, 845.3), (-250.6, 843.5), (-244.8, 842.4), (-239.2, 841.7), (-233.8, 841.6), (-227.8, 842.2), (-221.8, 843.4), (-216.6, 845.0)][::-1]
            def framed(f, u, w, y0, y1):
                """Opening frame of pale stone that leans in a little and ends in a flared cap (photograph: Egyptian portal motif)."""
                for s in (-1, 1): slab(m, CR, f, *sorted((u + s * w / 2, u + s * (w / 2 + 0.3))), y0, y1, 0.14)
                slab(m, CR, f, u - w / 2 - 0.36, u + w / 2 + 0.36, y1, y1 + 0.32, 0.18); slab(m, CR, f, u - w / 2 - 0.5, u + w / 2 + 0.5, y1 + 0.32, y1 + 0.52, 0.32)
                if y0 > 1: slab(m, CR, f, u - w / 2 - 0.36, u + w / 2 + 0.36, y0 - 0.26, y0, 0.18)
            for i, (p, q) in enumerate(zip(arc[:-1], arc[1:])):                                                      # bowed north wall, seven facets, small and tall openings in turn
                f = Face(p, q); u = f.L / 2; tall = i % 2 == 1; hole = (u - 0.62, u + 0.62, 0.35, 6.7) if tall else (u - 0.62, u + 0.62, 5.0, 6.7)
                wall(m, BR, f, LO, 9.0, [hole]); glaze(m, f, hole[0], hole[1], [0.35, 2.6, 4.7, 6.7] if tall else [5.0, 6.7], 1, DK); framed(f, u, 1.24, hole[2], hole[3])
                slab(m, CR, f, 0, f.L, -0.6, 0.3, 0.1); slab(m, CR, f, 0, f.L, 8.7, 9.9, 0.1, back=-0.4); slab(m, CR, f, -0.08, f.L + 0.08, 9.9, 10.15, 0.32, back=-0.4); slab(m, CR, f, -0.14, f.L + 0.14, 10.15, 10.45, 0.55, back=-0.4)
            m.poly('roof_flat', [(p[0], 10.3, p[1]) for p in arc] + [(-256, 10.3, 857.0), (-216.6, 10.3, 857.0)], normal=(0, 1, 0))
            f = Face((-256.5, 857.0), (-216.4, 857.0)); wall(m, BR, f, 5.0, 10.45)
            for x0, x1, z0, z1 in ((-264.4, -256.0, 840.7, 857.0), (-216.6, -208.2, 840.3, 856.2)):               # end pavilions: stone corner piers, tall glass between them, heavy flared cornice
                cx, cz = (x0 + x1) / 2, (z0 + z1) / 2; ps = [(x0, z0), (x0, z1), (x1, z1), (x1, z0)]
                m.box(CR, x0, 8.0, z0, x1, 9.9, z1, faces='xXyzZ'); m.box(CR, x0 - 0.3, 9.9, z0 - 0.3, x1 + 0.3, 10.2, z1 + 0.3, faces='xXyYzZ'); m.box(CR, x0 - 0.6, 10.2, z0 - 0.6, x1 + 0.6, H, z1 + 0.6, faces='xXyYzZ', slots={'Y': 'roof_flat'}, bevel=0.04)
                m.box(CR, x0 - 0.12, -1.0, z0 - 0.12, x1 + 0.12, 0.25, z1 + 0.12)
                for p, q in zip(ps, ps[1:] + ps[:1]):
                    f = Face(p, q); k = max(1, round((f.L - 1.1) / 4.6)); us = np.linspace(0.55, f.L - 0.55, k + 1)
                    for u in us: slab(m, CR, f, u - 0.55, u + 0.55, 0.25, 8.0, 0.0, back=-0.9); slab(m, CR, f, u - 0.62, u + 0.62, 7.55, 8.0, 0.08, back=-0.1); slab(m, CR, f, u - 0.62, u + 0.62, 0.25, 0.6, 0.08, back=-0.1)
                    for u, v in zip(us[:-1], us[1:]): glaze(m, f, u + 0.55, v - 0.55, [0.25, 2.7, 5.3, 8.0], 3, DK, d=-0.75, p_lit=0.95)
            f = Face((-208.2, 856.2), (-208.2, 840.3)); u = f.L / 2                                                 # east door towards Sixth Street
            m.box('concrete', -208.2, -0.8, 844.8, -205.6, 0.12, 851.7, faces='XYzZ'); slab(m, DK, f, u - 3.0, u + 3.0, 2.85, 3.1, 1.5, back=-0.7)
        with m.part('link'):
            x0, x1, z0, z1 = -312.0, -277.0, 876.4, 893.0
            for f in (Face((x0, z1 - 1.8), (x1, z1 - 1.8)), Face((x1, z0 + 0.4), (x0, z0 + 0.4))): glaze(m, f, 0, f.L, [0.05, 2.5, 4.9], 20, 'steel', d=0, p_lit=0.7); slab(m, 'concrete', f, 0, f.L, LO, 0.05, 0.05, back=-0.3)
            for x in np.arange(x0 + 2.4, x1, 5.0): m.box(WH, x - 0.17, -0.6, z1 - 0.5, x + 0.17, 4.95, z1 - 0.16, faces='xXzZ')
            m.box(WH, x0, 4.9, z0 - 0.3, x1, 5.7, z1 + 0.3, faces='yYzZ', slots={'Y': 'roof_flat'}); m.box('concrete', x0, -0.8, z1 - 1.8, x1, 0.04, z1 + 0.1, faces='YZ')
        with m.part('art and design'):
            x0, x1, z0, z1, h = -392.5, -310.0, 878.2, 899.1, 13.4; nb = 18
            for p, q, long_ in (((x0, z1), (x1, z1), 1), ((x1, z0), (x0, z0), 1), ((x1, z1), (x1, z0), 0), ((x0, z0), (x0, z1), 0)):
                f = Face(p, q); hs = []
                if long_: bw = f.L / nb; hs = [(i * bw + 0.55, (i + 1) * bw - 0.55, y + 0.95, y + 3.15) for i in range(nb) for y in (0.2, 4.35, 8.5)]
                else: hs = [(f.L / 2 - 1.1, f.L / 2 + 1.1, y + 0.95, y + 3.15) for y in (4.35, 8.5)] + [(f.L / 2 - 1.1, f.L / 2 + 1.1, 0.05, 2.6)]
                wall(m, BR, f, LO, h - 0.7, hs, reveal=0.2); [glaze(m, f, a, b, [c, c + (d - c) * 0.32, d], 3 if long_ else 2, 'steel', d=-0.18, w=0.06, dep=0.08, p_lit=0.55) for a, b, c, d in hs]
                slab(m, WH, f, -0.3, f.L + 0.3, h - 0.7, h, 0.35, back=-0.4)
                if long_: [slab(m, 'concrete', f, 0, f.L, y - 0.14, y + 0.14, 0.05) for y in (4.35, 8.5)]
            m.poly('roof_flat', [(x0, h - 0.25, z0), (x1, h - 0.25, z0), (x1, h - 0.25, z1), (x0, h - 0.25, z1)], normal=(0, 1, 0))
            for k in range(5): m.box('steel', -380 + k * 14.5, h - 0.3, 886, -376.5 + k * 14.5, h + 1.0, 889, bevel=0.03)
    flood = [dict(pos=[round(x - AX, 1), 0.4, round(z - AZ, 1)], aim=[round(a - AX, 1), y, round(b - AZ, 1)], power=0.8, cone=46) for x, z, a, y, b in ((-270.6, 899.5, -270.6, 4, 893.2), (-232, 899.5, -232, 4, 893.2), (-236, 834.5, -236, 6, 841.6))]
    return site, m, flood, dict(names=['Krannert Art Museum'], ids=[20707, 34318, 34319]), [ring]

if __name__ == '__main__':
    slug = sys.argv[1]; site, m, flood, hide, coll = dict(spurlock=spurlock, kam=kam)[slug](); print(slug, 'anchor', site.anchor, 'y', site.y, 'tris', m.tris(), {k: sum(len(c.T) for c in m.chunks if c.tag == k) for k in dict.fromkeys(c.tag for c in m.chunks)}); check(m)
    if '--quick' in sys.argv: sys.exit()
    bake_ao(m, max_edge=6.0); LITE = True; RNG = np.random.default_rng(5); mid = dict(spurlock=spurlock, kam=kam)[slug]()[1]; bake_ao(mid, max_edge=0); print('mid', mid.tris()); d = site.info(); d['name'] = {'spurlock': 'Spurlock Museum', 'kam': 'Krannert Art Museum'}[slug]
    d['hide'] = dict(hide, ring=d['hide']['ring'], pad=0.5); d['collide'] = [[round(float(v), 2) for p in r for v in p] for r in coll]; d.update(model=slug + '.bin', source='OpenStreetMap parts, USGS lidar', lod=[150, 420, 3600], flood=flood, skip=[d['name']])
    json.dump(d, open(os.path.join(OUTDIR, slug + '.json'), 'w'), indent=1); export(slug, levels(m, mid=mid, bake=False), None)
