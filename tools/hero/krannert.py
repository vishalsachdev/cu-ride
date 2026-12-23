"""Krannert Center for the Performing Arts (Max Abramovitz, 1969), Urbana. Hero model for the cu-ride kit. Second version (2026-12-22): new massing from the lidar grid.

    .venv/bin/python tools/hero/krannert.py            build, check, export public/landmarks/hero/krannert.bin and .json
    .venv/bin/python tools/hero/krannert.py --fast     the same without check()
    .venv/bin/python tools/hero/krannert.py --quick    build and check only
    then: node tools/hero_pack.mjs                     packs every .bin into .hp and marks index.json

Truth rules (sources and measurements: tools/hero/krannert.md): plan, heights and levels are the USGS lidar grid (tools/hero/krannert_survey.py), the NAIP air photo and OpenStreetMap
(retaining walls, steps, garden beds); what a wall, a canopy, a lamp or a rail looks like comes from public photographs, looked at only. Not confirmed = plain, listed in krannert.md.

Frame inside this script: world metres, x east, z SOUTH, y up, y = 0 at site.y = 223.57 m. Three levels: podium 0.0 (walls 1.6 to 2.4 m above the streets), terrace 2.0, plaza deck 6.5.
"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

QUICK = '--quick' in sys.argv; FAST = '--fast' in sys.argv
HERE_ = os.path.dirname(os.path.abspath(__file__))
site = Site('krannert'); AX, AZ = site.anchor; Y0 = site.y
TER = json.load(open(os.path.join(HERE_, 'krannert_terrain.json'))); TH = np.array(TER['h']) - Y0
def terr(x, z):
    """Game terrain height (relative to site.y), bilinear on the 2 m dump of ctx.heights."""
    fx = (x - TER['x0']) / TER['step']; fz = (z - TER['z0']) / TER['step']; i, j = int(np.clip(math.floor(fx), 0, TH.shape[1] - 2)), int(np.clip(math.floor(fz), 0, TH.shape[0] - 2))
    tx, tz = np.clip(fx - i, 0, 1), np.clip(fz - j, 0, 1)
    return float((1 - tz) * ((1 - tx) * TH[j, i] + tx * TH[j, i + 1]) + tz * ((1 - tx) * TH[j + 1, i] + tx * TH[j + 1, i + 1]))

# ---------------------------------------------------------------- levels and slots
FC, DK, CAN, STG = 2.1, 6.5, 5.1, 3.4      # terrace paving, plaza deck, canopy soffit, amphitheatre stage
BR = os.environ.get('KB', 'brick_krannert')     # one dark red-brown brick everywhere (photographs: towers, fans, pylons and piers are the same brick)
CONC, MARB, PAV, GLASS, BRZ, LAMP, INT, JUN, ROOF, GOLD = os.environ.get('KC', 'concrete'), 'marble', 'paver', 'glass', os.environ.get('KM', 'bronze_dark'), 'lamp', 'interior', os.environ.get('KJ', 'juniper'), os.environ.get('KR', 'roof_brown'), 'gold'
m = Model('krannert', seed=7); RNG = np.random.default_rng(11)
LIT = [k / 255 for k in (6, 63, 47, 31, 15, 72, 56, 40, 81, 24, 65)]      # pane values the night shader draws as a lit room without blinds, the brightest ones first
OFF = 0.62

# ---------------------------------------------------------------- helpers
def B(slot, x0, y0, z0, x1, y1, z1, **kw): m.box(slot, x0, y0, z0, x1, y1, z1, **kw)
def quad_out(slot, pts, c, **kw): m.poly(slot, pts, out_of=c, **kw)
def loft(side, top, base, topring, y0, hs, cap=True):
    """Convex block from the ring `base` at y0 to `topring` at the heights hs (one per corner): battered walls and sloped roofs in one call."""
    n = len(base); c = np.array([np.mean([p[0] for p in base]), y0 + 0.4 * (min(hs) - y0), np.mean([p[1] for p in base])])
    for i in range(n):
        j = (i + 1) % n; quad_out(side, [(base[i][0], y0, base[i][1]), (base[j][0], y0, base[j][1]), (topring[j][0], hs[j], topring[j][1]), (topring[i][0], hs[i], topring[i][1])], c)
    if cap: m.poly(top, [(topring[i][0], hs[i], topring[i][1]) for i in range(n)], normal=(0, 1, 0))
def flat(slot, ring, y, holes=(), up=1): m.poly(slot, [(p[0], y, p[1]) for p in ring], holes=[[(p[0], y, p[1]) for p in h] for h in holes], normal=(0, up, 0))
def rect(x0, z0, x1, z1): return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
def cope(pts, w=0.5, t=0.12, slot=None):
    """Thin dark metal cap along 3D points (photographs: a thin dark line on every brick edge)."""
    for a, b in zip(pts[:-1], pts[1:]): m.beam(slot or BRZ, (a[0], a[1] + t / 2, a[2]), (b[0], b[1] + t / 2, b[2]), w, t)
def rail(pts, h=1.05, post=1.9, r=0.03, mid=True):
    """Bronze pipe rail through 3D points (y = foot): posts, top rail, one lower rail (photographs: two-rail pipe railings on every edge)."""
    for a, b in zip(pts[:-1], pts[1:]):
        L = math.hypot(b[0] - a[0], b[2] - a[2]); k = max(1, int(round(L / post)))
        for i in range(k + 1):
            t = i / k; p = [a[j] + (b[j] - a[j]) * t for j in range(3)]; B(BRZ, p[0] - r, p[1], p[2] - r, p[0] + r, p[1] + h, p[2] + r, faces='xXzZ')
        for hh in ((h, h * 0.52) if mid else (h,)): m.beam(BRZ, (a[0], a[1] + hh, a[2]), (b[0], b[1] + hh, b[2]), 2.2 * r, 2.2 * r)
def _sphere():
    """Unit sphere of 80 triangles with round normals."""
    g = (1 + 5 ** 0.5) / 2; V = [unit(np.array(v, float)) for v in ((-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1))]
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]; out = []
    for a, b, c in F:
        q = [len(V) + i for i in range(3)]; V += [unit(V[a] + V[b]), unit(V[b] + V[c]), unit(V[c] + V[a])]; out += [(a, q[0], q[2]), (q[0], b, q[1]), (q[2], q[1], c), (q[0], q[1], q[2])]
    return np.array(V), np.array(out)
SPH = _sphere()
def globe_lamp(x, z, y, mast=4.6, r=0.3, spread=0.82):
    """Seven opal globes on one bronze mast: one in the middle, higher, six around it (photographs plaza northwest, southwest)."""
    B(BRZ, x - 0.075, y, z - 0.075, x + 0.075, y + mast + 0.35, z + 0.075, faces='xXzZ'); B(BRZ, x - 0.22, y, z - 0.22, x + 0.22, y + 0.06, z + 0.22)
    def globe(gx, gy, gz): m._emit(LAMP, SPH[0] * r + np.array([gx, gy, gz]), SPH[0], None, 1.0, 0.0, SPH[1])
    globe(x, y + mast + 0.65, z)
    for k in range(6):
        a = math.pi * k / 3 + 0.3; gx, gz = x + math.cos(a) * spread, z + math.sin(a) * spread
        m.beam(BRZ, (x, y + mast - 0.25, z), (gx, y + mast - 0.3, gz), 0.05, 0.05); B(BRZ, gx - 0.09, y + mast - 0.33, gz - 0.09, gx + 0.09, y + mast - 0.2, gz + 0.09); globe(gx, y + mast + 0.08, gz)

def pane(x, y0, z0, y1, z1, lit): m.poly(GLASS, [(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)], normal=(-1, 0, 0), lit=lit)
def glazing(x, z0, z1, ys, npan, heavy=4, p_lit=0.9, lit=None, curtain=0.0, door=False):
    """Glazed bay facing local -x with its glass in the plane x: npan panes wide, transoms at ys, every `heavy`-th mullion deep. curtain = height share of pale curtain behind the glass line."""
    zs = np.linspace(z0, z1, npan + 1)
    for i in range(npan):
        for j in range(len(ys) - 1):
            v = (lit if lit is not None else LIT[int(RNG.integers(0, len(LIT)))]) if RNG.random() < p_lit else OFF
            pane(x, ys[j], zs[i], ys[j + 1], zs[i + 1], v)
    if curtain:      # drawn curtains: folded pale panels just proud of the pane plane (photograph plaza southwest: pale full-height curtains in the southern bays)
        n = max(4, int((z1 - z0) / 0.3)); zc = np.linspace(z0 + 0.06, z1 - 0.06, n + 1); top = ys[-1] - 0.05
        for i in range(n):
            if abs((i + 0.5) / n - 0.5) < 0.5 - curtain / 2: continue                # drawn back to both sides of the bay
            xa, xb = x - (0.05 if i % 2 else 0.12), x - (0.12 if i % 2 else 0.05); m.poly(CONC, [(xa, ys[0] + 0.06, zc[i]), (xb, ys[0] + 0.06, zc[i + 1]), (xb, top, zc[i + 1]), (xa, top, zc[i])], normal=(-1, 0, 0), ao=0.6)
    for i in range(npan + 1):
        hv = i % heavy == 0; w, d = (0.13, 0.26) if hv else (0.06, 0.15); B(BRZ, x - d, ys[0], zs[i] - w / 2, x + 0.02, ys[-1], zs[i] + w / 2, faces='xzZ')
    for j, y in enumerate(ys): B(BRZ, x - 0.18, y - 0.05, z0, x + 0.02, y + 0.05, z1, faces='xyY')
    if door:
        for i in range(npan):                                                    # push bars and the kick plate of the door leaves
            B(BRZ, x - 0.13, ys[0] + 1.0, zs[i] + 0.1, x - 0.08, ys[0] + 1.06, zs[i + 1] - 0.1, faces='xyY'); B(BRZ, x - 0.09, ys[0], zs[i], x + 0.02, ys[0] + 0.28, zs[i + 1], faces='xY')

def arcade(pos, yaw, plan, y0=FC, depth=2.3, lamps=True):
    """Deck edge with the glazed foyer set back under it. Local frame: deck edge on the line x = 0, outside is -x, z runs along the wall. plan = [(width, kind)]; kinds:
    g glass, c glass with curtains, d doors, b brick blade wall, w plain brick wall. A square concrete pier stands at every joint of two glass bays (photographs plaza southwest, UIUC Krannert Performing)."""
    with m.at(pos, yaw):
        z = 0.0; prev = 'w'
        for w, k in plan:
            if k in 'bw': B(BR, 0.9 if k == 'b' else 1.2, y0 - 0.1, z, depth + 0.1, CAN + 0.02, z + w, faces='xzZ')
            else:
                if prev not in 'bw': B(CONC, 1.15, y0 - 0.05, z - 0.4, 1.95, CAN + 0.02, z + 0.4, faces='xXzZ', bevel=0.02)
                n = max(2, int(round(w / (0.95 if k == 'd' else 1.35)))); glazing(depth, z, z + w, [y0 + 0.02, y0 + 2.3, CAN] if k == 'd' else [y0 + 0.02, y0 + 0.5, CAN], n, heavy=2 if k == 'd' else 99, curtain=1.0 if k == 'c' else 0, door=k == 'd')
                if lamps:
                    for zz in np.arange(z + w / 2 - 1.2 * (max(1, int(w // 2.6)) - 1), z + w, 2.4)[:max(1, int(w // 2.6))]:
                        B(LAMP, 1.0, CAN - 0.03, zz - 0.16, 1.32, CAN - 0.005, zz + 0.16, faces='y')
            prev = k; z += w
        flat(CONC, rect(0.0, 0.0, depth + 0.1, z), y0 + 0.01)                             # threshold strip

def steps(xa, xb, ya, yb, n, z0, z1, tread=PAV):
    """n risers from x = xa (height ya) to xb (yb), any direction: brown treads with a pale nosing line (photographs IMG 1004, 1005)."""
    r_, t_ = (yb - ya) / n, (xb - xa) / n
    for i in range(n):
        yt = ya + (i + 1) * r_; a, b = sorted((xa + i * t_, xa + (i + 1) * t_ + math.copysign(0.02, t_))); B(tread, a, min(ya, yb) - 1.6, z0, b, yt, z1, faces='xXY')
        e = xa + i * t_; a, b = sorted((e - math.copysign(0.025, t_), e + math.copysign(0.06, t_))); B(CONC, a, yt - 0.045, z0, b, yt + 0.006, z1, faces='xXYy')
def cheek(prof, z0, z1, slot=CONC):
    """Stair side wall: polygon in (x, y) between z0 and z1."""
    P = np.asarray(prof, float); m.poly(slot, [(p[0], p[1], z0) for p in P], normal=(0, 0, -1)); m.poly(slot, [(p[0], p[1], z1) for p in P], normal=(0, 0, 1)); s_ = 1 if ring_area(P) > 0 else -1
    for i in range(len(P)):
        a, b = P[i], P[(i + 1) % len(P)]; e = b - a; m.poly(slot, [(a[0], a[1], z0), (b[0], b[1], z0), (b[0], b[1], z1), (a[0], a[1], z1)], normal=(e[1] * s_, -e[0] * s_, 0))

def juniper(x0, z0, x1, z1, y, h=0.42, seed=1, density=34, cell=0.42):
    """Spreading juniper: one closed, flat-topped, finely rough mass that follows the slope, with short flat sprays lying on it in all directions so the surface and its edge look feathery.
    Photographs IMG 1000, 1004, 1005: a dense, knee-high, dark green bank between the stairs, no single plants, no upright blades."""
    r = np.random.default_rng(seed); nx, nz = int((x1 - x0) / cell), int((z1 - z0) / cell); xs, zs = np.linspace(x0, x1, nx + 1), np.linspace(z0, z1, nz + 1); K = r.random((nz // 4 + 3, nx // 4 + 3)); J = r.random((nz + 1, nx + 1)); V, F = [], []
    def mound(i, j):
        u, v = i / 4, j / 4; a, b = int(u), int(v); u, v = u - a, v - b; return (K[b, a] * (1 - u) + K[b, a + 1] * u) * (1 - v) + (K[b + 1, a] * (1 - u) + K[b + 1, a + 1] * u) * v
    hh = lambda i, j: h * (0.62 + 0.5 * mound(i, j)) * (1.0 if 0 < i < nx and 0 < j < nz else 0.25)
    for j in range(nz + 1):
        for i in range(nx + 1): V.append((xs[i], y(xs[i], zs[j]) + hh(i, j) + 0.06 * (J[j, i] - 0.5), zs[j]))
    for j in range(nz):
        for i in range(nx): a = j * (nx + 1) + i; b, c, d = a + 1, a + nx + 2, a + nx + 1; F += [(a, c, b), (a, d, c)] if (i + j) % 2 else [(a, d, b), (b, d, c)]
    with m.open_ok(), m.part('bank'): m.mesh(JUN, np.array(V), np.array(F), crease=80, fix=False, ao=0.45)
    n = int(density * (x1 - x0) * (z1 - z0)); V, N, A, Fl = [], [], [], []
    for _ in range(n):
        x, z = r.uniform(x0, x1), r.uniform(z0, z1); fi, fj = (x - x0) / (x1 - x0) * nx, (z - z0) / (z1 - z0) * nz; i, j = min(int(fi), nx - 1), min(int(fj), nz - 1); fi, fj = fi - i, fj - j; g = y(x, z) + (hh(i, j) * (1 - fi) + hh(i + 1, j) * fi) * (1 - fj) + (hh(i, j + 1) * (1 - fi) + hh(i + 1, j + 1) * fi) * fj + 0.01; a = 9 * K[j // 4, i // 4] + r.normal(0, 0.9); L = r.uniform(0.25, 0.48); w = r.uniform(0.04, 0.07)      # the sprays of one patch lean roughly the same way
        d = np.array([math.cos(a), r.uniform(0.1, 0.75), math.sin(a)]); sd = np.array([-math.sin(a), 0, math.cos(a)]) * w; o = np.array([x, g, z]); V += [o + sd, o + d * L, o - sd]; Fl += [(3 * _, 3 * _ + 1, 3 * _ + 2), (3 * _, 3 * _ + 2, 3 * _ + 1)]; N += [unit(np.array([d[0] * 0.3, 1, d[2] * 0.3]) + r.normal(0, 0.45, 3))] * 3; A += [0.3, r.uniform(0.6, 1.0), 0.3]
    for e in range(int(7 * 2 * (x1 - x0 + z1 - z0))):                                                  # a skirt of sprays that hangs out over the rim, so no bare strip shows at the foot
        u = r.uniform(0, 2 * (x1 - x0 + z1 - z0)); W, D = x1 - x0, z1 - z0; x, z, ox, oz = (x0 + u, z0, 0, -1) if u < W else (x0 + u - W, z1, 0, 1) if u < 2 * W else (x0, z0 + u - 2 * W, -1, 0) if u < 2 * W + D else (x1, z0 + u - 2 * W - D, 1, 0)
        b = r.uniform(0.02, 0.14); a = math.atan2(oz, ox) + r.normal(0, 0.6); L = r.uniform(0.25, 0.42); w = r.uniform(0.05, 0.08); k = len(V); d = np.array([math.cos(a), r.uniform(-0.12, 0.3), math.sin(a)]); sd = np.array([-math.sin(a), 0, math.cos(a)]) * w; o = np.array([x - ox * 0.16, y(x, z) + 0.05 + b, z - oz * 0.16])
        V += [o + sd, o + d * L, o - sd]; Fl += [(k, k + 1, k + 2), (k, k + 2, k + 1)]; N += [unit(np.array([ox * 0.5, 1, oz * 0.5]) + r.normal(0, 0.3, 3))] * 3; A += [0.4, r.uniform(0.6, 0.95), 0.4]
    with m.part('sprays'), m.open_ok(): m._emit(JUN, np.array(V), np.array(N), None, np.array(A), 0.0, np.array(Fl))       # both sides: the game draws front faces only

# ================================================================== build
W0, W1, N0, S1 = 424.0, 531.0, 137.3, 272.0             # terrace rectangle (lidar ground 1.9 to 2.0)
GN, GS = rect(490.8, 150.5, 519.6, 172.8), rect(491.2, 235.6, 519.8, 258.6)              # the two sunken gardens (lidar ground 0.0 inside the terrace)
STW, STE = [(180.6, 190.4), (218.5, 228.4)], [(177.6, 186.2), (223.0, 231.6)]             # west and east stairs up to the terrace, z ranges
CX, CZ, AE, BE = 441.3, 204.3, 18.2, 12.6                                                      # amphitheatre: half-ellipse
def hi(x0, z0, x1, z1, gap=0.05): return max(terr(x, z) for x in np.linspace(x0, x1, 5) for z in np.linspace(z0, z1, 9)) + gap      # highest live ground in a rectangle
def ell(s, a0=-90, a1=90, n=24): return [(CX + AE * s * math.cos(math.radians(t)), CZ + BE * s * math.sin(math.radians(t))) for t in np.linspace(a0, a1, n)]
XW, XE, DN, DS = 440.0, 491.4, 140.2, 262.0                   # plaza deck edges
XS = 441.0                                                                                    # its west edge south of the amphitheatre

with m.at((-AX, 0, -AZ)):
    # ------------------------------------------------------------ 1. outer podium walls on the streets (OpenStreetMap retaining walls, lidar levels)
    with m.part('podium walls'):
        def wall_line(pts, top=0.32, t=0.4):
            for a, b in zip(pts[:-1], pts[1:]):
                L = math.hypot(b[0] - a[0], b[1] - a[1]); k = max(1, int(round(L / 9.0)))
                for i in range(k):                                                                 # cast in 9 m lengths with an open joint
                    p, q = [(a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v) for v in ((i + 0.0012) / k, (i + 0.9988) / k)]; lo = min(terr(*p), terr(*q), terr((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)) - 1.2
                    m.beam(CONC, (p[0], (lo + top - 0.12) / 2, p[1]), (q[0], (lo + top - 0.12) / 2, q[1]), t, top - 0.12 - lo); m.beam(CONC, (p[0], top - 0.06, p[1]), (q[0], top - 0.06, q[1]), t + 0.12, 0.12)
        OUTER = [[(459.0, 117.8), (404.8, 118.3), (405.4, 179.9), (412.7, 179.9)], [(412.9, 228.95), (406.2, 228.9), (406.5, 256.0), (406.8, 290.6), (471.0, 290.05)],
                 [(484.5, 289.95), (563.0, 289.1), (562.7, 256.0), (562.4, 227.6)], [(561.8, 178.7), (561.1, 116.5), (505.0, 117.1)], [(486.2, 117.3), (490.0, 117.3)]]
        for w in OUTER: wall_line(w)
        for xa, xb, z_, s_ in ((489.6, 505.4, 117.3, -1), (470.6, 484.9, 290.0, 1)):       # vehicle ramps under the podium (lidar ground -2.8 to -5.6 there, air photo): lintel, jambs and a dark opening
            B(CONC, xa, -1.5, z_ - 0.3, xb, 0.32, z_ + 0.3); B(CONC, xa, -6, z_ - 0.3, xa + 0.6, -1.5, z_ + 0.3); B(CONC, xb - 0.6, -6, z_ - 0.3, xb, -1.5, z_ + 0.3); m.poly(INT, [(xa, -6, z_ - s_ * 0.1), (xb, -6, z_ - s_ * 0.1), (xb, -1.5, z_ - s_ * 0.1), (xa, -1.5, z_ - s_ * 0.1)], normal=(0, 0, s_))
            rail([(xa, 0.32, z_), (xb, 0.32, z_)])
    # ------------------------------------------------------------ 2. terrace: paving, edge beam over a shadow gap, rails, sunken gardens
    with m.part('terrace'):
        T_ = rect(W0, N0, W1, S1); flat(CONC, T_, FC, holes=[GN, GS])
        for x0_, z0_, x1_, z1_ in ((424.7, 178.6, 439.4, 217.2), (424.7, 217.9, 440.4, 271.3), (424.7, 138.0, 439.4, 150.9), (492.5, 226.2, 529.8, 235.0), (520.5, 235.0, 529.8, 259.3), (492.5, 259.3, 529.8, 271.3), (477.0, 262.6, 492.0, 271.3), (492.5, 173.4, 529.8, 182.6), (520.4, 149.8, 529.8, 173.0), (492.5, 138.0, 529.8, 149.8)):
          k, l = max(1, round((x1_ - x0_) / 5.2)), max(1, round((z1_ - z0_) / 5.2))
          for a in (rect(x0_ + (x1_ - x0_) * i / k + 0.17, z0_ + (z1_ - z0_) * j / l + 0.17, x0_ + (x1_ - x0_) * (i + 1) / k - 0.17, z0_ + (z1_ - z0_) * (j + 1) / l - 0.17) for i in range(k) for j in range(l)):
            flat(PAV, a, FC + 0.012)                                                       # brown pavers between pale bands (air photo: red-brown fields; photographs: brown square pavers)
        def edge(p, q, out):
            """Terrace edge: concrete beam 0.95 m deep, a dark gap under it, the retaining wall 0.7 m behind, a rail on top (photographs IMG 1000, 1004, 1005)."""
            (xa, za), (xb, zb) = p, q; ox, oz = out; h = 0.30
            m.beam(CONC, (xa - ox * 0.3, FC + h - 0.62, za - oz * 0.3), (xb - ox * 0.3, FC + h - 0.62, zb - oz * 0.3), 0.6, 1.24)
            m.poly(CONC, [(xa - ox * 0.75, -1.5, za - oz * 0.75), (xb - ox * 0.75, -1.5, zb - oz * 0.75), (xb - ox * 0.75, FC, zb - oz * 0.75), (xa - ox * 0.75, FC, za - oz * 0.75)], normal=(ox, 0, oz), ao=0.35)
            rail([(xa - ox * 0.3, FC + h, za - oz * 0.3), (xb - ox * 0.3, FC + h, zb - oz * 0.3)], h=0.85)
        edge((W0, N0), (W0, 156.3), (-1, 0)); edge((W0, 171.8), (W0, STW[0][0] - 0.4), (-1, 0)); edge((W0, STW[1][1] + 0.4), (W0, S1), (-1, 0))
        edge((W0, N0), (466.4, N0), (0, -1)); edge((486.0, N0), (W1, N0), (0, -1)); edge((W0, S1), (452.0, S1), (0, 1)); edge((476.0, S1), (W1, S1), (0, 1))
        edge((W1, N0), (W1, STE[0][0] - 0.4), (1, 0)); edge((W1, STE[1][1] + 0.4), (W1, S1), (1, 0))
        for g, nm in ((GN, 1), (GS, 2)):
            (gx0, gz0), _, (gx1, gz1), _ = g; c = ((gx0 + gx1) / 2, 0.5, (gz0 + gz1) / 2)
            for i in range(4):
                a, b = g[i], g[(i + 1) % 4]; m.poly(CONC, [(a[0], -0.3, a[1]), (b[0], -0.3, b[1]), (b[0], FC, b[1]), (a[0], FC, a[1])], normal=(c[0] - (a[0] + b[0]) / 2, 0, c[2] - (a[1] + b[1]) / 2))
                rail([(a[0], FC, a[1]), (b[0], FC, b[1])])
        # lettered wall between the west stairs (gold letters across its whole length, rail on top) and the planted bank in front of it
        for (za, zb) in ((STW[0][1] + 0.4, STW[1][0] - 0.4),):
            B(CONC, 423.35, -0.9, za, 424.0, FC + 0.62, zb); B(CONC, 423.27, FC + 0.62, za, 424.08, FC + 0.74, zb); rail([(423.7, FC + 0.74, za), (423.7, FC + 0.74, zb)], h=0.8)
            m.lettering(GOLD, 'KRANNERT CENTER FOR THE PERFORMING ARTS', (423.35, FC - 0.12, (za + zb) / 2), (-1, 0), height=0.36, depth=0.035, spacing=0.95, weight=0.15)
    # ------------------------------------------------------------ 3. great stairs, west (Goodwin Avenue) and east (Gregory Street)
    with m.part('stairs'):
        def stair(zr, flights, land, s_, walls):
            """flights = [(x0, x1, y0, y1, n)], land = [(x0, x1, y)]."""
            z0, z1 = zr
            for x0, x1, y0, y1, n in flights: steps(x0, x1, y0, y1, n, z0, z1)
            for x0, x1, y in land: B(PAV, min(x0, x1), y - 1.4, z0, max(x0, x1), y, z1, faces='xXY')
            pr = [(p[0], p[1] + 0.42) for p in walls]; base = min(p[1] for p in walls) - 1.3
            for zz in (z0 - 0.4, z1): cheek([(pr[0][0], base)] + pr + [(pr[-1][0], base)], zz, zz + 0.4)
            path = [(p[0], p[1] + 0.05, 0) for p in walls]
            for zz in (z0 - 0.2, z1 + 0.2): rail([(p[0], p[1] + 0.36, zz) for p in path], h=0.8, post=1.6)
            zc = (z0 + z1) / 2
            for a, b in zip(path[:-1], path[1:]):                                             # centre rail on each flight only (photograph IMG 1005)
                if abs(a[1] - b[1]) > 0.3: rail([(a[0], a[1], zc), (b[0], b[1], zc)], h=0.95, post=1.6, mid=False)
        for i, zr in enumerate(STW):
            zc = sum(zr) / 2; yb = round(terr(404.4, zc) + 0.02, 2); y1 = round(hi(406.0, zr[0], 408.6, zr[1]), 2); y2 = round(min(max(hi(412.9, zr[0], 416.4, zr[1]), y1 + 0.45), FC - 0.9), 2)            # landings sit just above the live ground
            stair(zr, [(404.5, 406.0, yb, y1, max(3, int(round((y1 - yb) / 0.15)))), (408.6, 412.9, y1, y2, max(3, int(round((y2 - y1) / 0.146)))), (416.4, 423.9, y2, FC, 13)], [(406.0, 408.6, y1), (412.9, 416.4, y2)], 1,
                  [(404.5, yb), (406.0, y1), (408.6, y1), (412.9, y2), (416.4, y2), (423.9, FC)])
        yp = round(max(0.22, hi(560.6, 179.2, 562.2, 187.0), hi(560.6, 219.1, 562.2, 227.1)), 2); ym = round(max(1.1, hi(535.0, STE[0][0], 536.6, STE[0][1]), hi(535.0, STE[1][0], 536.6, STE[1][1])), 2)
        for zr in STE:                                                                                 # terrace to podium, then podium to Gregory Street
            stair(zr, [(540.6, 536.6, 0.3, ym, 5), (535.0, 531.0, ym, FC, 7)], [(535.0, 536.6, ym)], -1, [(540.6, 0.3), (536.6, ym), (535.0, ym), (531.0, FC)])
        for zr in ((179.2, 187.0), (219.1, 227.1)):
            yb = round(terr(569.4, sum(zr) / 2) + 0.02, 2); stair(zr, [(569.2, 562.2, yb, yp, max(3, int(round((yp - yb) / 0.15))))], [(560.6, 562.2, yp)], -1, [(569.2, yb), (562.2, yp)])
    with m.part('planting'):
        bank = lambda x, z: terr(x, z)
        juniper(405.42, 191.1, 423.3, 217.8, bank, seed=4)
        B(CONC, 405.0, -3.0, 190.8, 405.4, terr(405.2, 204) + 0.28, 218.1)                                   # kerb at the foot of the bank (photograph IMG 1005)
        juniper(562.4, 187.8, 568.6, 218.4, bank, seed=6, density=22)
        wall_line([(562.05, 187.4), (562.05, 218.7)], top=0.75); wall_line([(568.8, 187.2), (568.8, 218.9)], top=terr(568.8, 203) + 0.25)
        for i, (a, b, c, d) in enumerate(((411.3, 124.7, 418.3, 143.8), (413, 243, 420, 283.7), (424, 122, 453, 131.6), (492, 123.6, 508, 130.2), (512.3, 123, 529, 130), (541, 123, 557, 136.6), (540, 144, 556, 157), (539.6, 163.6, 555.4, 177),
                                           (541, 229, 556.6, 243), (541, 249, 557, 262.4), (541, 269.6, 557, 283), (493, 277, 510, 284), (515.4, 277, 530, 283.4))):          # raised garden beds (OpenStreetMap leisure=garden, lidar 0.4 to 0.8 above the paving)
            for p, q in (((a, b), (c, b)), ((c, b), (c, d)), ((c, d), (a, d)), ((a, d), (a, b))):
                k = max(1, int(math.dist(p, q) / 6)); P_ = [(p[0] + (q[0] - p[0]) * v / k, p[1] + (q[1] - p[1]) * v / k) for v in range(k + 1)]
                for u, v in zip(P_[:-1], P_[1:]): m.beam(CONC, (u[0], terr(*u) + 0.1, u[1]), (v[0], terr(*v) + 0.1, v[1]), 0.3, 0.75)

    # ------------------------------------------------------------ 4. plaza deck over the foyers
    with m.part('deck'):
        am = ell(1.0, 90, -90, 28)
        ring = [(XW, DN), (XE, DN), (XE, 183.4), (511.0, 183.4), (511.0, 187.6), (XE, 187.6), (XE, 221.0), (511.0, 221.0), (511.0, 225.2), (XE, 225.2), (XE, DS), (XS, DS), (XS, 217.5)] + am[1:-1] + [(CX, 191.5), (XW, 191.5)]
        ring = ccw(np.array(ring)); m.prism(CONC, ring, CAN, DK + 0.12, cap_top=False, cap_bottom=True); flat(CONC, ring, DK)
        for a in (rect(464.8, 142, 489.6, 182.0), rect(481.6, 227.4, 489.6, 260), rect(461.5, 191.6, 476.8, 217.0)): flat(PAV, a, DK + 0.012)
        for a, b, c, d in ((442.4, 142.6, 489.0, 191.4), (459.0, 191.4, 489.0, 217.4), (443.4, 217.4, 489.0, 259.6)): B(INT, a, 0.5, b, c, CAN + 0.05, d, faces='xXzZ')
        # the foyers under the deck edge, bay by bay
        arcade((XW, 0, 180.6), 0, [(2.2, 'w'), (5.6, 'd'), (3.1, 'w')])
        arcade((XS, 0, 217.5), 0, [(3.6, 'w'), (4.6, 'd'), (6.2, 'g'), (1.1, 'b'), (5.6, 'd'), (1.1, 'b'), (5.7, 'c'), (5.7, 'c'), (5.7, 'c'), (5.2, 'c')])
        arcade((XE, 0, 183.4), 180, [(1.0, 'w'), (5.9, 'g'), (5.9, 'd'), (5.9, 'g'), (5.9, 'g'), (5.9, 'g'), (5.9, 'g'), (5.8, 'g'), (1.0, 'w')])
        arcade((XE, 0, DS), 180, [(1.0, 'w'), (5.9, 'c'), (5.9, 'c'), (5.9, 'g'), (5.9, 'd'), (5.9, 'g'), (5.3, 'g'), (1.0, 'w')])
        arcade((466.4, 0, DN), -90, [(6.6, 'w'), (6.6, 'g'), (6.6, 'g'), (6.6, 'w')]); arcade((XE, 0, DN), -90, [(5.4, 'w')])
        arcade((XS, 0, DS), 90, [(6.7, 'g')]); arcade((479.8, 0, DS), 90, [(5.8, 'g'), (5.8, 'g')])
        yr = DK + 0.12; o = 0.15
        for pts in ([(XW + o, 147.4), (XW + o, DN + o), (467.0, DN + o)], [(486.0, DN + o), (XE - o, DN + o), (XE - o, 183.4 + o), (511.0, 183.4 + o)], [(511.0, 225.2 - o), (XE - o, 225.2 - o), (XE - o, DS - o), (480.0, DS - o)], [(447.4, DS - o), (XS + o, DS - o), (XS + o, 217.7)], [(XW + o, 191.3), (XW + o, 180.6)]): rail([(x, yr, z) for x, z in pts], h=0.95)
        rail([(x, yr, z) for x, z in ell(1.02, -84, 84, 15)], h=0.95)
        for z0, z1, wz in ((183.4, 187.6, 183.55), (221.0, 225.2, 225.05)):              # stairs beside the hall, deck to terrace (OpenStreetMap: 26 steps; lidar landing at 4.35)
            steps(519.0, 516.4, FC, 4.35, 13, z0, z1); B(PAV, 513.6, 3.0, z0, 516.4, 4.35, z1); steps(513.6, 511.0, 4.35, DK, 13, z0, z1)
            for wz_ in (z0 - 0.35, z1): cheek([(511.0, 4.6), (511.0, DK + 0.12), (513.6, 4.77), (516.4, 4.77), (519.0, FC + 0.42), (519.0, FC - 0.4), (516.4, FC - 0.4)], wz_, wz_ + 0.35)
            rail([(511.0, DK + 0.12, wz), (513.6, 4.77, wz), (516.4, 4.77, wz), (519.0, FC + 0.42, wz)], h=0.8); B(INT, 491.4, FC, z0 + 1.2, 511.0, CAN + 0.02, z1 - 1.2, faces='xXzZ')

    # ------------------------------------------------------------ 5. amphitheatre: marble tiers with radial steps (OpenStreetMap steps), brick pylons, stage
    with m.part('amphitheatre'):
        S0, NT = 0.545, 8; dS = (1.0 - S0) / NT; stage = ccw(np.array(ell(1.0, -90, 90, 28)))
        m.prism(CONC, stage, 2.0, STG, cap_top=False, cap_bottom=False); flat(PAV, stage, STG)
        for i in range(5): B(MARB, CX - 0.55 * (5 - i) - 0.2, 1.4, 191.6, CX + 0.01, FC + 0.26 * (i + 1), 217.4, faces='xYzZ')
        AIS = [(-56.5, -51.5), (-22.3, -17.7), (17.7, 22.3), (51.5, 56.5)]; edges = [-90] + [v for a in AIS for v in a] + [90]
        for k in range(1, NT + 1):
            so, si = S0 + k * dS, S0 + (k - 1) * dS; yt = STG + 0.39 * k
            for a0, a1 in zip(edges[::2], edges[1::2]):
                n = max(3, int((a1 - a0) / 6)); m.prism(MARB, ccw(np.array(ell(so, a0, a1, n) + ell(si, a1, a0, n))), STG - 0.2, yt, cap_top=True, cap_bottom=False)
            for c0, c1 in AIS:
                sm = (so + si) / 2
                for sa, sb, yy in ((si, sm, yt - 0.195), (sm, so, yt)): m.prism(MARB, ccw(np.array(ell(sb, c0, c1, 3) + ell(sa, c1, c0, 3))), STG - 0.2, yy, cap_top=True, cap_bottom=False)
        for za, zb, ch in ((191.5, 198.5, 1), (210.5, 217.5, -1)):                      # pylons, lidar tops 9.0, inner corner cut at 45 degrees (photograph of the amphitheatre)
            zi, zo = (zb, za) if ch > 0 else (za, zb); r_ = ccw(np.array([(441.6, zo), (446.2, zo), (446.2, zi), (443.0, zi), (441.6, zi - ch * 1.4)])); m.prism(BR, r_, 1.8, 9.0, cap_top=False, cap_bottom=False); flat(ROOF, r_, 8.96)
            q = [tuple(p) for p in r_] + [tuple(r_[0])]; cope([(p[0], 9.0, p[1]) for p in q], w=0.3)
            z_ = zi + ch * 0.55; rail([(441.8, STG, z_), (444.6, STG + 0.4, z_)], h=0.9, post=1.4)
        for a in (-84, 84): p, q = ell(S0 + dS, a, a, 1)[0], ell(1.0, a, a, 1)[0]; rail([(p[0], STG + 0.4, p[1]), (q[0], STG + 3.1, q[1])], h=0.9, post=2.0, mid=False)

    # ------------------------------------------------------------ 6. the two theatres: fan-shaped auditorium, battered stage tower, low box behind it (same design, turned 90 degrees)
    def theatre(name, P, y_side, back, seam, front, hwt, HT, hf0, hf1, prof, box):
        """Local frame: s along the axis (back of stage -> audience), t across. P(s, t) -> world (x, z). prof = [(s, half width of the fan)] from the lidar outline."""
        W3 = lambda s, y, t: (P(s, t)[0], y, P(s, t)[1])
        with m.part(name + ' tower'):
            R = [(back, -hwt + 1.2), (seam, -hwt + 1.2), (seam, hwt - 1.2), (back, hwt - 1.2)]; Rb = [(back - 3.3, -hwt + 1.2), (seam, -hwt + 1.2), (seam, hwt - 1.2), (back - 3.3, hwt - 1.2)]
            loft(BR, ROOF, [P(*p) for p in Rb], [P(*p) for p in R], -1.0, [HT] * 4)
            for sg in (-1, 1):                                                                   # the side walls stand a little proud of the battered back and above the roof
                ta, tb = sorted((sg * (hwt - 1.35), sg * hwt)); f = seam - 0.4; loft(BR, BRZ, [P(back - 4.1, ta), P(f, ta), P(f, tb), P(back - 4.1, tb)], [P(back - 0.7, ta), P(f, ta), P(f, tb), P(back - 0.7, tb)], -1.0, [HT + 0.38] * 4)
            cope([W3(back, HT, -hwt + 1.2), W3(back, HT, hwt - 1.2)], w=0.4); cope([W3(seam, HT, -hwt + 1.2), W3(seam, HT, hwt - 1.2)], w=0.4)
        with m.part(name + ' fan'):
            hin = lambda s: np.interp(s, [p[0] for p in prof], [p[1] for p in prof]) - 1.0; hr = lambda s: hf0 + (hf1 - hf0) * (s - seam) / (front - seam); ss = np.linspace(seam - 6.0, front - 0.6, 9); fb = front - 2.6
            top = lambda s: hr(s) + 0.48
            for sg in (-1, 1):                                                                   # curved side walls with a sloping top
                for k, (a, b) in enumerate(zip(ss[:-1], ss[1:])):
                    q = [(a, sg * hin(a)), (b, sg * hin(b)), (b, sg * (hin(b) + 1)), (a, sg * (hin(a) + 1))]; qb = list(q)
                    if k == 0: qb[0] = (a - 1.5, q[0][1]); qb[3] = (a - 1.5, q[3][1])            # its low end leans back like the tower (photograph plaza northwest)
                    c = np.array(W3((a + b) / 2, 4, sg * ((hin(a) + hin(b)) / 2 + 0.5)))
                    for i in range(4):
                        j = (i + 1) % 4
                        if (i == 1 and k < len(ss) - 2) or (i == 3 and k > 0): continue
                        quad_out(BR, [W3(qb[i][0], -1.0, qb[i][1]), W3(qb[j][0], -1.0, qb[j][1]), W3(q[j][0], top(q[j][0]), q[j][1]), W3(q[i][0], top(q[i][0]), q[i][1])], c)
                    m.poly(BRZ, [W3(p[0], top(p[0]), p[1]) for p in q], normal=(0, 1, 0))
            hb = hin(fb) - 2.0; arc = [(fb + 2.6 * (1 - (t / hb) ** 2), t) for t in np.linspace(-hb, hb, 13)]                      # bowed front of the auditorium between two glass slots
            for (s0_, t0_), (s1_, t1_) in zip(arc[:-1], arc[1:]):
                m.poly(BR, [W3(s0_, FC, t0_), W3(s1_, FC, t1_), W3(s1_, hr(s1_) + 0.3, t1_), W3(s0_, hr(s0_) + 0.3, t0_)], out_of=(P(seam, 0)[0], 4, P(seam, 0)[1])); cope([W3(s0_, hr(s0_) + 0.3, t0_), W3(s1_, hr(s1_) + 0.3, t1_)], w=0.35)
            roof_ = [(seam, -hin(seam)), (seam + 8, -hin(seam + 8)), (fb - 1.2, -hin(fb - 1.2))] + [(p[0] - 0.1, p[1]) for p in arc] + [(fb - 1.2, hin(fb - 1.2)), (seam + 8, hin(seam + 8)), (seam, hin(seam))]
            m.poly(ROOF, [W3(s, hr(s), t) for s, t in roof_], normal=(0, 1, 0))
            for sg in (-1, 1):
                ta, tb = sorted((sg * hb, sg * (hin(fb) + 0.05))); sg_ = fb - 0.9
                m.poly(GLASS, [W3(sg_, DK, ta), W3(sg_, DK, tb), W3(sg_, hr(sg_) + 0.02, tb), W3(sg_, hr(sg_) + 0.02, ta)], out_of=(P(seam, 0)[0], 8, P(seam, 0)[1]), lit=LIT[1])
                for v in (0.03, 0.5, 0.97): p = ta + (tb - ta) * v; m.beam(BRZ, W3(sg_ + 0.06, DK, p), W3(sg_ + 0.06, hr(sg_), p), 0.09, 0.09)
                for yy in (DK + 0.1, DK + 2.6, hr(sg_) - 0.05): m.beam(BRZ, W3(sg_ + 0.06, yy, ta), W3(sg_ + 0.06, yy, tb), 0.09, 0.09)
                m.beam(BR, W3(fb - 0.1, DK + 1, sg * hb), W3(sg_ - 0.1, DK + 1, sg * hb), 0.3, 2 * (hr(fb) - DK - 1))
        with m.part(name + ' back box'):
            s0_, s1_, t0_, t1_, y0_, y1_ = box; loft(BR, ROOF, [P(s0_, t0_), P(s1_, t0_), P(s1_, t1_), P(s0_, t1_)], [P(s0_, t0_), P(s1_, t0_), P(s1_, t1_), P(s0_, t1_)], -1.4, [y0_, y1_, y1_, y0_])
            cope([W3(s1_, y1_, t0_), W3(s0_, y0_, t0_), W3(s0_, y0_, t1_), W3(s1_, y1_, t1_)], w=0.4)
    theatre('north theatre', lambda s, t: (s, 164.1 + t), 0, 425.6, 440.2, 464.3, 13.1, 23.5, 10.05, 13.1, [(432, 16.1), (438, 16.9), (447, 17.0), (454, 16.2), (459, 15.4), (464.5, 13.7)], (414.0, 424.6, -7.7, 7.4, 6.6, 8.0))
    theatre('south theatre', lambda s, t: (464.0 + t, -s), 0, -271.6, -256.0, -229.8, 12.1, 25.2, 9.4, 12.55, [(-264, 15.9), (-256, 16.3), (-248, 16.6), (-240, 16.0), (-235, 15.3), (-229.5, 13.7)], (-284.0, -273.0, -6.9, 7.9, 5.6, 7.3))

    # ------------------------------------------------------------ 7. Foellinger Great Hall
    with m.part('great hall'):
        gz0, gz1, gx0, gx1 = 191.0, 217.6, 478.0, 527.0; hr = lambda x: 20.0 - (x - 478.0) * 0.0855       # lidar roof 20.1 at x 478, 15.9 at x 526
        loft(BR, CONC, rect(479.4, gz0 + 1.2, gx1, gz1 - 1.2), rect(479.4, gz0 + 1.2, gx1, gz1 - 1.2), -1.0, [hr(479.4), hr(gx1), hr(gx1), hr(479.4)])
        for za, zb in ((gz0, gz0 + 1.3), (gz1 - 1.3, gz1)): loft(BR, BRZ, rect(476.9, za, gx1, zb), rect(477.5, za, gx1, zb), 1.0, [hr(477.5) + 0.8, hr(gx1) + 0.8, hr(gx1) + 0.8, hr(477.5) + 0.8])
        # stage house: plan narrows to the east, parapet 0.45 m (lidar 18.7 and 19.2)
        sh = [(527.0, 188.9), (535.0, 190.0), (546.8, 192.4), (546.8, 216.0), (535.0, 218.2), (527.0, 219.4)]; m.prism(BR, ccw(np.array(sh)), -1.0, 19.15, cap_top=False, cap_bottom=False); flat(CONC, sh, 18.75); q = sh + [sh[0]]; cope([(p[0], 19.15, p[1]) for p in q], w=0.5)
        # its east end (photograph IMG 1000 looks at it along California Avenue): side fins running down past a recessed field, and a lower battered block between two fins
        for za, zb in ((191.2, 193.0), (215.4, 217.2)): loft(BR, BRZ, rect(546.0, za, 549.6, zb), rect(546.0, za, 547.9, zb), -1.0, [19.75] * 4)
        loft(BR, CONC, rect(546.0, 195.6, 552.6, 212.9), rect(546.0, 195.6, 550.6, 212.9), -1.0, [14.15] * 4); cope([(550.6, 14.15, 195.6), (550.6, 14.15, 212.9)], w=0.4)
        for za, zb in ((194.4, 195.7), (212.8, 214.1)): loft(BR, BRZ, rect(546.0, za, 553.5, zb), rect(546.0, za, 551.3, zb), -1.0, [14.6] * 4)
        # side galleries, lower, each closed by an outer fin wall, with a glass slot at both ends (photographs amphitheatre, IMG 1000, Krannertcenter01)
        hs = lambda x: 17.45 - (x - 480.0) * 0.079
        for zo, zi, sg in ((187.6, 191.0, 1), (221.0, 217.6, -1)):
            za, zb = sorted((zo, zo + sg * 0.8)); loft(BR, BRZ, rect(478.6, za, 536.4, zb), rect(479.2, za, 535.9, zb), -1.0, [hs(479) + 0.1, hs(536) + 0.1, hs(536) + 0.1, hs(479) + 0.1])
            zc0, zc1 = sorted((zo + sg * 0.8, zi)); loft(INT, CONC, rect(481.6, zc0, 534.4, zc1), rect(481.6, zc0, 534.4, zc1), 0.0, [hs(481.6) - 0.5, hs(534.4) - 0.5, hs(534.4) - 0.5, hs(481.6) - 0.5])
            for x_, d_, y0_ in ((481.4, -1, DK), (534.6, 1, FC)):
                yt = hs(x_) - 0.5; ys = [y0_ + 0.05, y0_ + 2.4, (y0_ + 2.4 + yt) / 2, yt - 0.9]
                with m.at((x_, 0, zc0 if d_ < 0 else zc1), 0 if d_ < 0 else 180): glazing(0, 0, zc1 - zc0, ys, 2, heavy=2, lit=LIT[2], p_lit=1); B(BR, -0.35, yt - 0.9, 0, 0.0, yt + 0.02, zc1 - zc0, faces='xyY')
        # west front: nine bays of two panes, four rows, bronze, with a brown brick band over it; the foyer behind it is lit at night
        zA, zB = gz0 + 1.3, gz1 - 1.3; HX = 479.0; zs = np.linspace(zA, zB, 10); ys = [DK + 0.15, 9.3, 12.1, 14.9, 17.9]
        B(BR, 478.3, 17.9, zA, 479.6, hr(479) + 0.35, zB, faces='xyY'); cope([(478.9, hr(479) + 0.35, zA), (478.9, hr(479) + 0.35, zB)], w=0.7)
        for i in range(9): glazing(HX, zs[i], zs[i + 1], ys, 2, heavy=2, p_lit=1.0, lit=LIT[(i * 5 + 1) % 4], curtain=0.4)
        for i in range(10): B(BRZ, HX - 0.5, DK, zs[i] - 0.09, HX - 0.2, 17.95, zs[i] + 0.09, faces='xzZ')

    with m.part('north box'):
        B(BR, 466.5, -4.5, 121.0, 486.0, 10.15, 144.4, slots={'Y': ROOF})
        for a, b in ((466.4, 467.3), (485.2, 486.1)): B(BR, a, -4.5, 120.9, b, 10.55, 144.5, slots={'Y': BRZ})
        for a, b in ((468.6, 474.9), (477.4, 483.7)):                                       # loading doors on Illinois Street (lidar: the drive runs down to -3.8 here; door layout not confirmed)
            B(INT, a, -4.4, 120.8, b, 0.6, 121.0, faces='z'); B(CONC, a - 0.3, 0.6, 120.7, b + 0.3, 1.0, 121.0, faces='xXyYz')
            for y_ in np.arange(-3.9, 0.6, 0.45): B(BRZ, a, y_, 120.74, b, y_ + 0.4, 120.8, faces='yYz')

    # ------------------------------------------------------------ 8. lamps, flagpoles, sign
    with m.part('lamps'):
        for x, z, y in ((428.6, 183.0, FC), (433.0, 193.5, FC), (433.0, 215.0, FC), (429.0, 233.5, FC), (430.0, 262.0, FC), (447.5, 187.6, DK), (447.0, 222.5, DK), (474.5, 187.0, DK), (474.5, 222.4, DK), (525.0, 176.0, FC), (525.0, 231.0, FC), (557.8, 191.5, 0.15), (557.8, 214.5, 0.15)): globe_lamp(x, z, y)
    with m.part('flagpoles'):                                                                  # lidar returns 17 to 18 m at x 414 to 419, z 231 to 236; photographs IMG 1004, 1005: two dark poles right of the south stair. No flags.
        for x, z in ((415.4, 232.6), (418.2, 235.2)):
            m.lathe(BRZ, [(0.11, 0.0), (0.10, 6.0), (0.06, 17.3), (0.0001, 17.35)], centre=(x, 0, z), segs=8); B(CONC, x - 0.45, -0.5, z - 0.45, x + 0.45, terr(x, z) + 0.18, z + 0.45); B(BRZ, x - 0.13, 17.3, z - 0.13, x + 0.13, 17.5, z + 0.13)
    with m.part('sign'):                                                                         # poster case beside the south stair (IMG 1005): bronze case on a concrete foot, name in plain letters; the poster panel is left plain
        with m.at((403.7, terr(403.7, 231.6), 231.6)):
            B(CONC, -0.45, -0.6, -1.35, 0.45, 0.28, 1.35, bevel=0.03); B(BRZ, -0.2, 0.28, -1.05, 0.2, 3.55, 1.05); B(CONC, -0.26, 3.0, -1.1, 0.26, 3.6, 1.1, bevel=0.02)
            for s_ in (-1, 1):
                m.poly(MARB, [(s_ * 0.215, 0.62, -0.88), (s_ * 0.215, 0.62, 0.88), (s_ * 0.215, 2.88, 0.88), (s_ * 0.215, 2.88, -0.88)], normal=(s_, 0, 0)); m.lettering(BRZ, 'KRANNERT CENTER', (s_ * 0.26, 3.31, 0), (s_, 0), height=0.17, depth=0.02, spacing=0.22, weight=0.17); m.lettering(BRZ, 'FOR THE PERFORMING ARTS', (s_ * 0.26, 3.1, 0), (s_, 0), height=0.105, depth=0.02, spacing=0.22, weight=0.17)
                B(LAMP, s_ * 0.215 - 0.01, 2.88, -0.88, s_ * 0.215 + 0.03, 2.93, 0.88)

print('tris before bake', m.tris(), m.slots_used())
by = {}
for c in m.chunks: by[c.tag] = by.get(c.tag, 0) + len(c.T)
print(by)
if not FAST: check(m)
# fit report: how far the live ground stands above each walking surface (over 0.02 m = grass through the paving; krannert_fit.sh reads this)
FIT = [('terrace', FC, (424, 138, 440, 271)), ('terrace east', FC, (520, 138, 531, 271)), ('north garden', 0.0, (492, 152, 518, 171)), ('south garden', 0.0, (493, 237, 518, 257))]
for nm, y_, b_ in FIT:
    print(f'fit {nm}: ground at most {hi(b_[0], b_[1], b_[2], b_[3], 0) - y_:+.2f} m against the surface')

if QUICK: sys.exit(0)
# ambient shade against the game's real ground, not a flat plane: a throw-away terrain mesh joins the model for the bake only
xs, zs = np.arange(394, 572, 2.0), np.arange(112, 296, 2.0); V = np.array([(x - AX, terr(x, z), z - AZ) for z in zs for x in xs]); nx = len(xs); F = np.array([t for j in range(len(zs) - 1) for i in range(nx - 1) for t in ((j * nx + i, (j + 1) * nx + i, j * nx + i + 1), (j * nx + i + 1, (j + 1) * nx + i, (j + 1) * nx + i + 1))])
sprays = [c for c in m.chunks if c.tag == 'sprays']; m.chunks = [c for c in m.chunks if c.tag != 'sprays']                         # the sprays carry their own shade
subdivide(m, 7.0); n0 = len(m.chunks); m.mesh('turf', V, F, fix=False); bake_ao(m, max_edge=0, ground=False); m.chunks = m.chunks[:n0]
for c in m.chunks:
    if c.tag == 'amphitheatre': c.AO = np.maximum(c.AO, 0.62)                # tier sides run down inside the steps, so the baked shade there is too dark
mid = simplify(m, LIMITS[1] * 0.92, name='krannert-mid')
for c in m.chunks:
    if c.tag == 'bank': c.AO = np.asarray(c.AO) * 0.5                             # near by, the mass under the sprays is green in its own shade (it was near black and read as bare soil)
m.chunks += sprays
lv = levels(m, mid=mid, bake=False); export('krannert', lv, info=site.info())

# ---- the landmark entry: outline that hides the old walls, collision, night light
jp = os.path.join(OUTDIR, 'krannert.json'); J = json.load(open(jp)); R2 = lambda r: [round(float(v), 2) for p in r for v in p]
J['hide']['ring'] = R2([(404.0, 117.0), (563.5, 115.8), (563.8, 187.0), (569.5, 187.0), (569.5, 219.4), (564.0, 219.4), (564.2, 291.2), (405.5, 291.6), (405.0, 228.0), (402.0, 228.0), (402.0, 180.5), (404.6, 180.5)]); J['radius'] = 122.0
terrace = [(W0, N0), (466.4, N0), (466.4, 120.8), (486.2, 120.8), (486.2, N0), (W1, N0), (W1, 188.0), (547, 191.0), (553.6, 194.3), (553.6, 214.2), (547, 217.4), (W1, 220.6), (W1, S1), (476.5, S1), (476.5, 275.0), (472.0, 275.0), (472.0, 284.1), (457.0, 284.1), (457.0, 275.0), (451.5, 275.0), (451.5, S1), (W0, S1), (W0, 171.6), (413.9, 171.6), (413.9, 156.3), (W0, 156.3)]
J['collide'] = [R2(terrace)] + [R2(rect(404.4, a - 0.4, 424.0, b + 0.4)) for a, b in STW] + [R2(rect(531.0, a - 0.4, 540.8, b + 0.4)) for a, b in STE] + [R2(rect(562.0, a, 569.4, b)) for a, b in ((179.0, 187.4), (218.7, 227.4))] + [R2([(438.4, 191.4)] + ell(1.0, -90, 90, 14) + [(438.4, 217.5)]), R2(rect(405.0, 190.8, 423.6, 218.1)), R2(rect(562.0, 187.3, 569.0, 218.8)), R2(rect(402.9, 230.2, 404.5, 233.0))]
J['collideLines'] = [R2(w) for w in OUTER]; J['circles'] = [[x, z, 0.3] for x, z in ((415.4, 232.6), (418.2, 235.2), (557.8, 191.5), (557.8, 214.5))]
FLOODS = [((436.5, 2.5, 237.0), (443.4, 4.6, 240.0), 1.3, 80), ((436.0, 2.6, 186.0), (442.6, 4.6, 186.0), 0.9, 70), ((470.0, 6.8, 204.3), (479.0, 14.5, 204.3), 1.1, 75), ((418.0, 1.6, 204.3), (423.4, 2.2, 204.3), 0.5, 80)]
J['flood'] = [dict(pos=[round(p[0] - AX, 2), round(p[1], 2), round(p[2] - AZ, 2)], aim=[round(a[0] - AX, 2), round(a[1], 2), round(a[2] - AZ, 2)], power=pw, cone=cn) for p, a, pw, cn in FLOODS]
json.dump(J, open(jp + '.tmp', 'w'), indent=1); os.replace(jp + '.tmp', jp)
import subprocess; subprocess.run([sys.executable, os.path.join(HERE_, 'build_index.py')], check=True, capture_output=True)
