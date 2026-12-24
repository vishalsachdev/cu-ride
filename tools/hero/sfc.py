"""State Farm Center (Assembly Hall, Harrison & Abramovitz with Ammann & Whitney, 1963; renovated by AECOM 2013-2016).

Facts and sources: tools/hero/sfc.md. Truth from data: dome centre, rim radius, crown height, dome profile, fold count and phase, deck height,
footprint, lobby boxes (lidar raw/lidar.npz via Site, OSM/Overture outline from venues.json 'sfc'). Everything else is from the public references listed in sfc.md.
Features we could not confirm are left plain; see the NOT MODELLED list at the end of this file and in sfc.md.

Frame: everything is built around the dome axis (the 'dome frame'), then moved to the anchor with one m.at(). x east, z south, y up, y = 0 at Site.y.
Run:  .venv/bin/python tools/hero/sfc.py            (writes public/landmarks/hero/sfc.bin, a starter sfc.json if absent, shots/hero/sfc*.png)
"""
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from shapely.geometry import Polygon, Point, LineString, box as sbox
from shapely.ops import unary_union

# ------------------------------------------------------------------ measured from the lidar (see sfc.md)
DOME_C = np.array([-639.76, 1509.62])        # dome axis, world metres (fitted: minimises radial height variance of the roof returns)
RIM = 61.0                                    # dome rim radius at the ledge (lidar: roof returns end at r=62-63)
N_RIDGE = 48                                  # lidar spectrum: 48 fold periods (7.5 deg), second harmonic strong (sharp ridges)
RIDGE_AZ0 = 3.3                               # azimuth of a ridge crest, degrees clockwise from north
# median roof height above Site.y (fold-averaged) by radius, from the lidar (3 m annuli centres)
PROF_R = np.array([1.5, 4.5, 7.5, 10.5, 13.5, 16.5, 19.5, 22.5, 25.5, 28.5, 31.5, 34.5, 37.5, 40.5, 43.5, 46.5, 49.5, 52.5, 55.5, 58.5])
PROF_H = np.array([33.9, 33.3, 33.2, 32.9, 32.6, 32.4, 32.0, 31.7, 31.1, 30.5, 29.7, 29.0, 28.0, 27.0, 25.8, 24.3, 22.7, 20.9, 18.9, 16.9])
_co = np.polyfit(PROF_R ** 2, PROF_H, 4)
def H_mid(r):
    r = np.asarray(r, float); rr = np.minimum(r, 58.5)
    return np.where(r <= 58.5, np.polyval(_co, rr ** 2), np.polyval(_co, 58.5 ** 2) - 0.70 * (r - 58.5))
Y_LEDGE = 14.00                               # top of the edge ring (lidar 14.5-14.6 flat just outside the dome)
R_FASCIA = 63.4                               # outer face of the ring (lidar: 14.5 at r=62, 3.2 at r=64)
Y_SOFFIT = 10.2                               # underside of the ring (photos: the band is about a quarter of the visible dome height)
DECK = 3.2                                    # plaza / concourse level (lidar flat return all round, r=64..78)
from live_ground import ground
GROUND_LOW = round(ground.under(Site('sfc').ring, Site('sfc').y)[0] - .6, 2)       # live terrain; was -1.8
#                            # skirts go below the terrain (terrain 0.1 .. 2.4 above Site.y around the building)

def fold_amp(r): return 1.1 + 1.3 * np.clip(np.asarray(r, float) / 61.0, 0, 1)   # ridge-to-valley depth: 1.9 m at the rim (lidar 1.3 m after its 1 m blur; references say 7'6" plate depth), 0.4 m near the crown

def az_xz(az, r):
    a = math.radians(az); return r * math.sin(a), -r * math.cos(a)

def loft(m, slot, loops, caps=True, crease=40.0, **kw):
    """Closed tube through loops (each an (n,3) ring, same n, same winding); caps at both ends."""
    L = [np.asarray(l, float) for l in loops]; n = len(L[0]); V = np.vstack(L); F = []
    for i in range(len(L) - 1):
        for j in range(n):
            j2 = (j + 1) % n; a, b, c, d = i * n + j, i * n + j2, (i + 1) * n + j2, (i + 1) * n + j; F += [(a, b, c), (a, c, d)]
    if caps:
        c0 = len(V); V = np.vstack([V, L[0].mean(0), L[-1].mean(0)]); k = len(L) - 1
        for j in range(n):
            j2 = (j + 1) % n
            for tri, ctr, away in (((c0, j, j2), L[0].mean(0), L[0].mean(0) - L[1].mean(0)), ((c0 + 1, k * n + j, k * n + j2), L[-1].mean(0), L[-1].mean(0) - L[-2].mean(0))):
                a, b, c = V[tri[0]], V[tri[1]], V[tri[2]]
                F.append(tri if np.dot(np.cross(b - a, c - a), away) > 0 else (tri[0], tri[2], tri[1]))
    m.mesh(slot, V, np.array(F), crease=crease, fix=True, **kw)

# ------------------------------------------------------------------ parts
def build_dome(m):
    """The folded-plate saucer: 96 columns (alternating ridge / valley), rows from the crown cap to the rim, cut at the ledge so the ridges run out
    over it as the little triangular teeth seen in every photo."""
    I = (56, 20, 5)[m.lod]
    # one fold period (7.5 deg): sharp ridge fin, steep flanks, broad flat valley floor (photos: wide flat plates and crisp ridge lines)
    PH = ([(0.0, 0.5), (0.17, 0.0), (0.31, -0.5), (0.69, -0.5), (0.83, 0.0)], [(0.0, 0.5), (0.25, -0.5), (0.75, -0.5)], [(0.0, 0.5), (0.5, -0.5)])[m.lod]
    PER = 360.0 / N_RIDGE; J = N_RIDGE * len(PH)
    az = np.array([RIDGE_AZ0 + k * PER + ph * PER for k in range(N_RIDGE) for ph, _ in PH]); lvl = np.array([v for k in range(N_RIDGE) for _, v in PH])
    R0 = 3.0
    def f(r, j): return fold_amp(r) * lvl[j] * float(np.clip((r - R0) / 7.0, 0, 1) ** 0.7)       # folds grow out of the crown cap (no step at the cap edge)
    rend = np.zeros(J)
    for j in range(J):
        lo, hi = 50.0, 80.0
        for _ in range(50):
            mid = (lo + hi) / 2
            if H_mid(mid) + f(mid, j) > Y_LEDGE: lo = mid
            else: hi = mid
        rend[j] = min((lo + hi) / 2, RIM + 1.1)
    RC = float(rend.min()) - 0.35
    V = np.zeros((I + 1, J, 3))
    for j in range(J):
        for i in range(I + 1):
            t = i / I; r = (R0 + (RC - R0) * ((i / (I - 1)) ** 0.85)) if i < I else rend[j]       # common radii for every column except the cut row (keeps the folds straight)
            x, z = az_xz(az[j], r); V[i, j] = (x, float(H_mid(r) + f(r, j)), z)
    idx = lambda i, j: i * J + (j % J); F = []
    for i in range(I):
        for j in range(J):
            a, b, c, d = idx(i, j), idx(i, j + 1), idx(i + 1, j + 1), idx(i + 1, j)
            F += [(a, c, b), (a, d, c)]       # ordered so that the outward normal points up (checked by out_of)
    Vf = V.reshape(-1, 3)
    with m.open_ok(): m.mesh('wood_white', Vf, np.array(F), crease=35.0, fix=False, out_of=(0, -80, 0))
    # skirt: the cut edge of each column drops to the ledge (zero where the valley meets it; a small vertical tooth under the clamped ridges)
    SK = []
    top = V[I]; bot = top.copy(); bot[:, 1] = Y_LEDGE
    with m.open_ok():
        for j in range(J):
            j2 = (j + 1) % J; h0, h1 = top[j][1] - Y_LEDGE, top[j2][1] - Y_LEDGE
            if h0 < 0.02 and h1 < 0.02: continue
            if h0 < 0.02: m.poly('wood_white', [top[j2], bot[j2], top[j]], out_of=(0, Y_LEDGE - 5, 0))
            elif h1 < 0.02: m.poly('wood_white', [top[j], bot[j], top[j2]], out_of=(0, Y_LEDGE - 5, 0))
            else: m.poly('wood_white', [top[j], top[j2], bot[j2], bot[j]], out_of=(0, Y_LEDGE - 5, 0))
    # crown: a low round cap (the compression ring beam in the centre: 4 ft slab, Wikipedia 'Construction of Assembly Hall') where all the folds close
    yc = float(H_mid(R0))
    with m.open_ok(): pass
    ring = [az_xz(a_, R0) for a_ in az]
    m.poly('wood_white', [(x, yc, z) for x, z in ring], normal=(0, 1, 0))
    # cap rim lip
    if m.lod == 0: m.sweep('concrete', rect_section(-0.35, 0.0, -0.05, 0.28), [(x, yc, z) for x, z in ring[::2]], closed=True)
    return rend

# the underside, read off four photographs (north-west lot, south-east lot, dusk view, "Concrete meets Glass"): no flat soffit. A thin edge band, then a concrete cone that falls inward to the glass,
# broken into 48 broad ribs that narrow as they come down; between them deep dark recesses that widen downward; the glass closes the recesses at the back.
Y_BAND = 12.45                                 # lower edge of the band (band 1.55 m: about a fifth of the dome height in the photographs)
CONE = [(63.15, 12.35), (56.35, 5.55)]         # outer face of the ribs, top and foot (radius, y)
BACK = [(61.9, 12.9), (53.7, 9.8)]             # back of the recesses, sloping in to the head of the glass
def cone_pt(t): return CONE[0][0] + (CONE[1][0] - CONE[0][0]) * t, CONE[0][1] + (CONE[1][1] - CONE[0][1]) * t

def build_ring(m):
    """Edge band (post-tensioned ring) with its ledge, the cone under it, the 48 ribs and the recesses."""
    segs = (192, 96, 48)[m.lod]; T0 = .13; r0, y0 = cone_pt(T0)
    prof = [(53.0, BACK[1][1]), (BACK[0][0] - .4, BACK[0][1] - .15), (r0 - .75, y0 + .75), (r0, y0), (CONE[0][0] - .12, CONE[0][1]), (CONE[0][0] - .12, Y_BAND), (R_FASCIA, Y_BAND), (R_FASCIA, Y_LEDGE - 0.4), (R_FASCIA - 0.35, Y_LEDGE), (53.0, Y_LEDGE), (53.0, BACK[1][1])]
    for q in range(4):          # four quarters: the lathe wraps its u coordinate in metres of arc, which would pass the 320 m limit in one piece
        m.lathe('concrete_fine', prof, centre=(0, 0, 0), segs=segs // 4, a0=90.0 * q, a1=90.0 * (q + 1), crease=35)
    bt = Model('rib', lod=m.lod); W0, W1 = 3.35, .62
    def loop(t):                              # section of a rib at t along the cone: outer face, then the two sides running back into the recess, a little narrower there
        ro, yo = cone_pt(t); f = min(1.0, t / .86); ri = BACK[0][0] + (BACK[1][0] - BACK[0][0]) * f; yi = BACK[0][1] + (BACK[1][1] - BACK[0][1]) * f - .05; w = W0 + (W1 - W0) * t ** .92
        if t > .86: ri, yi = 54.6, yo + (yi - yo) * max(0, (1 - t) / .14) + .1
        return np.array([(ri, yi, -w * .84), (ro, yo, -w), (ro, yo, w), (ri, yi, w * .84)])
    ts = (np.linspace(T0 - .02, 1, 9), np.linspace(T0 - .02, 1, 4), np.array([T0 - .02, 1.0]))[m.lod]; L = [loop(t) for t in ts]; ro, yo = cone_pt(1)
    if m.lod < 2: L.append(np.array([(54.9, DECK, -.5), (56.0, DECK, -.5), (56.0, DECK, .5), (54.9, DECK, .5)]))        # leg behind the glass down to the ring footing
    loft(bt, 'concrete_fine', L, crease=40)
    if m.lod == 0:                                                                                     # board joints across the rib face: thin raised lines where the pours meet
        for t in (.3, .52, .74):
            ro, yo = cone_pt(t); w = W0 + (W1 - W0) * t ** .92 - .02; bt.beam('concrete', (ro, yo, -w), (ro, yo, w), .05, .05, up=(1, -1, 0))
    for k in range(N_RIDGE): m.add(bt, at=(0, 0, 0), yaw=90.0 - (RIDGE_AZ0 + k * 360.0 / N_RIDGE), lit_seed=None)

def build_glass(m):
    """Sloped curtain wall under the ring: renovation 2013-16 (laid back, moved out 12 ft); 48 bays between the buttress legs, mullions and transoms."""
    nb = N_RIDGE; rb, rt, yt = 58.6, 53.75, 9.75; yb = DECK + 0.45
    rng = np.random.default_rng(7)
    def P(az, r, y): x, z = az_xz(az, r); return np.array([x, y, z])
    for k in range(nb):
        a0 = RIDGE_AZ0 + (k + 0.5 - 0.5) * 360.0 / nb + 0.0   # bays run ridge to ridge: buttress legs stand at the ridge azimuths, bays are centred on valleys
        a1 = a0 + 360.0 / nb
        # corners of the planar trapezoid (bottom edge at radius rb, top at rt)
        B0, B1, T0, T1 = P(a0, rb, yb), P(a1, rb, yb), P(a0, rt, yt), P(a1, rt, yt)
        nrm = unit(np.cross(T0 - B0, B1 - B0)); mid = np.array(az_xz((a0 + a1) / 2, 1.0))
        if nrm[0] * mid[0] + nrm[2] * mid[1] < 0: nrm = -nrm
        ncol, nrow = ((3, 4), (1, 2), (1, 1))[m.lod]
        def Q(u, v): return B0 * (1 - u) * (1 - v) + B1 * u * (1 - v) + T0 * (1 - u) * v + T1 * u * v
        inset = 0.09
        for ci in range(ncol):
            for ri in range(nrow):
                u0, u1 = ci / ncol, (ci + 1) / ncol; v0, v1 = ri / nrow, (ri + 1) / nrow
                pts = [Q(u0, v0), Q(u1, v0), Q(u1, v1), Q(u0, v1)]
                c = np.mean(pts, 0); pts = [p + (c - p) * 0.045 - nrm * 0.05 for p in pts]
                lit = float(rng.random() * 0.34) if rng.random() < 0.92 else float(0.4 + 0.6 * rng.random())
                with m.open_ok(): m.poly('glass', pts, normal=nrm, lit=lit)
        if m.lod >= 2: continue
        # frame: verticals at bay edges and between columns, transoms between rows (steel, 0.12 wide, 0.22 deep, standing proud of the glass)
        for ci in range(ncol + 1):
            u = ci / ncol
            m.beam('marble', Q(u, 0) - nrm * 0.02, Q(u, 1) - nrm * 0.02, 0.11 if 0 < ci < ncol else 0.2, 0.2, up=nrm)
        for ri in range(nrow + 1 if m.lod == 0 else 0):
            v = ri / nrow
            m.beam('marble', Q(0, v) - nrm * 0.02, Q(1, v) - nrm * 0.02, 0.1, 0.2, up=nrm)
    # sill curb and head beam
    if m.lod >= 2: return
    NS = (192, 96)[min(m.lod, 1)]; pr_b = [P(RIDGE_AZ0 + i * 360.0 / NS, rb + 0.3, DECK) for i in range(NS)]
    m.sweep('concrete', rect_section(-0.6, 0.6, 0.0, 0.5), [(p[0], p[2]) for p in pr_b], closed=True, y=DECK)
    m.sweep('concrete_fine', rect_section(-0.7, 0.2, -0.45, 0.0), [az_xz(a, rt - 0.1) for a in np.linspace(0, 360, NS, endpoint=False)], closed=True, y=BACK[1][1] + .1)
    # dark inner wall and lit band: what you see through the glass (concourse wall, lamps)
    with m.open_ok(): m.lathe('interior', [(50.0, DECK), (50.0, 9.9), (52.0, 9.9)], centre=(0, 0, 0), segs=m.q(96, 0.4), crease=70)
    # night: warm light rings in the soffit (Progressive Architecture 1964: the underside is lit from inside, the glass walls glow)
    for rr in (53.0,):
        pts = [az_xz(a, rr) for a in np.linspace(0, 360, m.q(96, 0.4), endpoint=False)]
        m.sweep('lamp', rect_section(-0.3, 0.3, -0.06, 0.0), [(x, z) for x, z in pts], closed=True, y=9.7)

def build_site(m, site, ring_dome):
    """Deck, ramps, parapets, lobbies, skirts (all within the OSM/Overture footprint and the lidar returns)."""
    foot = Polygon(ring_dome).buffer(0.0)
    deck_poly = unary_union([foot, Point(0, 0).buffer(R_FASCIA, 64)])
    gz = lambda x, z: round(min(DECK - .3, float(np.mean([ground(DOME_C[0] + x + d, DOME_C[1] + z) - site.y for d in (-10, -5, 0, 5, 10)])) + .03), 2)      # foot of the ramp on the live ground
    # ramps N and S (lidar: 3.2 at r=64 falling to 1.6-2.1 at r=70-72, 28 m wide)
    ramp_n = dict(x0=-14.6, x1=14.3, z0=-62.5, z1=-72.4, y0=DECK, y1=gz(-0.15, -72.4))
    ramp_s = dict(x0=-14.6, x1=14.3, z0=62.5, z1=71.4, y0=DECK, y1=gz(-0.15, 71.4))
    deck_poly = deck_poly.difference(sbox(ramp_n['x0'], -80, ramp_n['x1'], -62.5)).difference(sbox(ramp_s['x0'], 62.5, ramp_s['x1'], 80))
    polys = list(deck_poly.geoms) if deck_poly.geom_type == 'MultiPolygon' else [deck_poly]
    for pg in polys:
        if pg.area < 5: continue
        ext = np.array(pg.exterior.coords)[:-1]; ext = ccw(ext)
        lo_ = GROUND_LOW; b_ = Polygon(ext).buffer(-.55, join_style=2); b_ = max(b_.geoms, key=lambda g: g.area) if b_.geom_type == 'MultiPolygon' else b_
        wall_ = ccw(np.array(b_.exterior.coords)[:-1]) if m.lod < 2 else ext                                                   # deck slab with a shadow gap; the wall under it stands 0.55 m back
        m.prism('concrete_fine' if m.lod < 2 else 'concrete', wall_, lo_, DECK - (.42 if m.lod < 2 else 0), cap_top=False, cap_bottom=True)
        if m.lod < 2: m.prism('concrete', ext, DECK - .42, DECK, cap_top=False, cap_bottom=True)
        holes = [np.array(h.coords)[:-1] for h in pg.interiors]
        m.poly('concrete', [(x, DECK, z) for x, z in ext], holes=[[(x, DECK, z) for x, z in h] for h in holes], normal=(0, 1, 0))
        if m.lod < 2: build_parapet(m, ext)
    for rp in (ramp_n, ramp_s): build_ramp(m, **rp)
    if m.lod < 2: build_west_lobby(m)
    build_east_platform(m)

def build_parapet(m, ext):
    """0.35 m thick, 1.0 m tall parapet round the outer edge of the deck (lidar: a one-metre rim, 4.2-4.4 against 3.2), except at ramps, lobbies and the ring."""
    line = LineString(list(map(tuple, ext)) + [tuple(ext[0])])
    cut = [sbox(-16, -80, 16, -60), sbox(-16, 60, 16, 80), sbox(-90, -16, -60, 16), sbox(60, -9, 90, 7)]
    ringcut = Point(0, 0).buffer(R_FASCIA + 0.6, 64)
    keep = line.difference(unary_union(cut + [ringcut]))
    parts = list(keep.geoms) if keep.geom_type == 'MultiLineString' else ([keep] if keep.geom_type == 'LineString' else [])
    for pt in parts:
        if pt.length < 2.0: continue
        pts = np.array(pt.coords)
        m.sweep('stone_cream', rect_section(-0.3, 0.06, -0.3, 0.55), pts, closed=False, y=DECK, crease=30)          # pale low band at the deck edge, a rail above it (photographs)
        if m.lod == 0:
            L_ = LineString(pts); n_ = max(1, int(L_.length / 1.8)); q_ = [np.array(L_.interpolate(L_.length * i / n_).coords[0]) for i in range(n_ + 1)]
            for a_, b_ in zip(q_, q_[1:]): [m.beam('steel', (a_[0], DECK + h_, a_[1]), (b_[0], DECK + h_, b_[1]), .045, .045) for h_ in (.8, 1.05)]
            for a_ in q_: m.box('steel', a_[0] - .025, DECK + .5, a_[1] - .025, a_[0] + .025, DECK + 1.05, a_[1] + .025)

def wedge(m, slot, x0, x1, za, zb, ya, yb, ybot, top_slot=None):
    """Prism under a ramp surface: vertical sides, flat bottom, top sloping from (za, ya) to (zb, yb)."""
    V = np.array([(x0, ya, za), (x1, ya, za), (x1, yb, zb), (x0, yb, zb), (x0, ybot, za), (x1, ybot, za), (x1, ybot, zb), (x0, ybot, zb)], float)
    F = [(0, 1, 2), (0, 2, 3), (4, 7, 6), (4, 6, 5), (0, 4, 5), (0, 5, 1), (3, 2, 6), (3, 6, 7), (0, 3, 7), (0, 7, 4), (1, 5, 6), (1, 6, 2)]
    m.mesh(slot, V, np.array(F), crease=40, fix=True)

def build_ramp(m, x0, x1, z0, z1, y0, y1):
    s = 1 if z1 > 0 else -1
    wedge(m, 'concrete', x0, x1, z0, z1, y0, y1, GROUND_LOW)
    # surface: white concrete (photos), a thin slab on top; cheek walls 0.95 m with a coping, a handrail on top (photos show white walls and rails)
    n = 6
    for sx, (xa, xb) in (() if m.lod >= 2 else ((0, (x0, x0 + 0.4)), (1, (x1 - 0.4, x1)))):
        zs = np.linspace(z0, z1, n + 1); ys = np.linspace(y0, y1, n + 1)
        pts = np.array([(0.5 * (xa + xb), ys[i] + 0.95, zs[i]) for i in range(n + 1)])
        m.sweep('marble', rect_section(-0.2, 0.2, -0.95, 0.0), pts, closed=False, side=1)
        if m.lod == 0:      # rail on top of the cheek wall (photos show white rails along the ramps): two posts rows + top rail
            top = np.array([(0.5 * (xa + xb), ys[i] + 0.95 + 1.0, zs[i]) for i in range(n + 1)])
            for i in range(n + 1): m.beam('steel', [pts[i][0], pts[i][1], pts[i][2]], [top[i][0], top[i][1], top[i][2]], 0.05, 0.05)
            m.beam('steel', top[0], top[-1], 0.06, 0.06)
    if m.lod >= 2: return
    # tread surface in marble over the wedge top
    m.poly('marble', [(x0, y0 + 0.01, z0), (x1, y0 + 0.01, z0), (x1, y1 + 0.01, z1), (x0, y1 + 0.01, z1)], normal=(0, 1, 0))
    # end curb
    m.box('concrete', x0, y1 - 0.4, z1 - 0.15 * s, x1, y1, z1 + 0.15 * s)

def build_west_lobby(m):
    """Grand west entry lobby: glazed box, lean-to roof rising outward (lidar: 5.0 m at the ring to 8.0 m at the outer wall; 12 m x 28 m)."""
    xi, xo, zw = -66.0, -76.4, 14.0
    y_in, y_out = 5.0, 8.0
    # roof slab (concrete, 0.45 thick) with a fascia
    def roof_y(x): return y_in + (y_out - y_in) * (xi - x) / (xi - xo)
    P = [(xi, roof_y(xi), -zw), (xo, roof_y(xo), -zw), (xo, roof_y(xo), zw), (xi, roof_y(xi), zw)]
    m.mesh('concrete', np.array([[x, y - 0.45, z] for x, y, z in P] + [[x, y, z] for x, y, z in P]), np.array([(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (0, 1, 5), (0, 5, 4), (1, 2, 6), (1, 6, 5), (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)]), crease=40, fix=True)
    rng = np.random.default_rng(11)
    nrowh = 2.4
    def pane_wall(p0, p1, ytop0, ytop1, bays, nrm):
        """glass wall from deck to a sloping head, mullions every bay"""
        p0 = np.array(p0, float); p1 = np.array(p1, float); nrm = np.array(nrm, float)
        for i in range(bays):
            u0, u1 = i / bays, (i + 1) / bays
            a = p0 + (p1 - p0) * u0; b = p0 + (p1 - p0) * u1
            ya, yb = ytop0 + (ytop1 - ytop0) * u0 - 0.5, ytop0 + (ytop1 - ytop0) * u1 - 0.5
            nr = max(2, int(round((min(ya, yb) - DECK - 0.5) / nrowh)))
            for r in range(nr):
                v0, v1 = r / nr, (r + 1) / nr
                def pp(u, v):
                    yy = DECK + 0.4 + (( ya if u == 0 else yb) - DECK - 0.4) * v; return np.array([a[0] + (b[0] - a[0]) * u, yy, a[2] + (b[2] - a[2]) * u])
                q = [pp(0, v0), pp(1, v0), pp(1, v1), pp(0, v1)]; c = np.mean(q, 0); q = [p + (c - p) * 0.04 for p in q]
                with m.open_ok(): m.poly('glass', q, normal=nrm, lit=float(rng.random() * 0.34) if rng.random() < 0.8 else 0.6)
            for u, pt in ((0, a), (1, b)):
                yy = ya if u == 0 else yb
                m.beam('steel', [pt[0], DECK + 0.4, pt[2]], [pt[0], yy, pt[2]], 0.18, 0.28, up=nrm)
            for r in range(nr + 1):
                v = r / nr; ya_ = DECK + 0.4 + (ya - DECK - 0.4) * v; yb_ = DECK + 0.4 + (yb - DECK - 0.4) * v
                m.beam('steel', [a[0], ya_, a[2]], [b[0], yb_, b[2]], 0.12, 0.26, up=nrm)
    # west wall (outer), north and south walls
    pane_wall((xo, 0, -zw), (xo, 0, zw), roof_y(xo) - 0.45 + 0.5, roof_y(xo) - 0.45 + 0.5, 14, (-1, 0, 0))
    pane_wall((xi, 0, -zw), (xo, 0, -zw), roof_y(xi) - 0.45 + 0.5, roof_y(xo) - 0.45 + 0.5, 5, (0, 0, -1))
    pane_wall((xo, 0, zw), (xi, 0, zw), roof_y(xo) - 0.45 + 0.5, roof_y(xi) - 0.45 + 0.5, 5, (0, 0, 1))
    # floor of the lobby is the deck. Back wall against the ring: dark
    m.box('interior', xi - 0.2, DECK, -zw, xi, roof_y(xi) - 0.3, zw, faces='xXyYzZ')

def build_east_platform(m):
    """East: lidar shows a flat 4.0-4.3 m top, 16 m x 12 m, stepping out of the deck. Use plain concrete (we cannot confirm what it is)."""
    m.box('concrete', 63.4, DECK, -6.4, 78.4, 4.1, 5.0, bevel=0.05)

# ------------------------------------------------------------------ build
def build(lod=0):
    site = Site('sfc')
    c_local = DOME_C - np.array(site.anchor)
    m = Model('sfc', lod=lod)
    ring_dome = np.asarray(site.ring, float) - DOME_C
    with m.at((c_local[0], 0, c_local[1])):
        with m.part('dome'): build_dome(m)
        with m.part('ring'): build_ring(m)
        with m.part('glass'): build_glass(m)
        with m.part('site'): build_site(m, site, ring_dome)
    return m, site

def write_json(site, lv):
    import json
    v = json.load(open(os.path.join(ROOT, 'public', 'data', 'venues.json')))['venues']['sfc']
    lo, hi = lv['near'].bounds(); rad = float(np.linalg.norm(np.maximum(abs(lo[[0, 2]]), abs(hi[[0, 2]]))))
    c = (DOME_C - np.array(site.anchor))
    def flood(az, r, y0, tr, ty, power):
        x, z = az_xz(az, r); tx, tz = az_xz(az, tr); return dict(pos=[round(c[0] + x, 1), y0, round(c[1] + z, 1)], aim=[round(c[0] + tx, 1), ty, round(c[1] + tz, 1)], power=power, cone=62)
    d = dict(name='State Farm Center', model='sfc.bin', x=site.anchor[0], z=site.anchor[1], y=round(site.y, 2), yaw=0, radius=round(rad + 4, 1), lod=[160, 520, 4200],
             hide=dict(names=['State Farm Center', 'Assembly Hall'], ids=v['hide'], far=v.get('far', []), ring=[round(float(q), 2) for q in site.ring.reshape(-1)], pad=1.5),
             skip=['State Farm Center', 'Assembly Hall', 'sfc'], source='venues.json (OSM/Overture outline, USGS lidar); dome axis fitted from lidar',
             collide=[], collideLines=[], circles=[[round(float(DOME_C[0]), 1), round(float(DOME_C[1]), 1), 59.5]],
             flood=[flood(a, 70.0, 4.3, 50.0, 12.0, 0.8) for a in (60, 120, 240, 300)])
    json.dump(d, open(os.path.join(OUTDIR, 'sfc.json'), 'w'), indent=1)

if __name__ == '__main__':
    m, site = build()
    rep = check(m)
    bake_ao(m, max_edge=4.5)
    mid, _ = build(1); far, _ = build(2); bake_ao(mid, max_edge=14.0); bake_ao(far, max_edge=200.0)
    lv = levels(m, mid=mid, far=far, bake=False)
    export('sfc', lv, info=None, write_json=False)
    write_json(site, lv)
    import subprocess; subprocess.run([sys.executable, os.path.join(HERE, 'build_index.py')], check=True)
    preview(m, 'sfc')

# NOT MODELLED (could not be confirmed from references; left plain): the small rectangular hatches on the dome near the rim, the 24 concourse bridges and
# 24 skylights, the exact glazing pattern of the sloped wall, the bleachers/ticket kiosks around the building, light poles, signage, interior.
