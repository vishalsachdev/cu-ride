"""Foellinger Auditorium (University of Illinois, Main Quad, south end). Run: .venv/bin/python tools/hero/foellinger.py [--noexport]

Truth: footprint, centre, heights from OSM / lidar (tools/hero/foellinger.md); architecture from public photographs and descriptions listed there.
Axis of the building runs north-south (portico faces north to the Quad). Model space: origin = site anchor, x east, y up (0 = site.y), z south.
Levels (y): ground about -0.6 in front; portico floor F=1.8; capitals 10.6; entablature 10.6-13.8; brick attic to 15.35; copper cornice to 16.1; dome to 25.4; lantern 27.5; finial 28.7.
"""
import sys, math, os
sys.path.insert(0, 'tools/hero')
import numpy as np
from kit import *
import kit as K
from foellinger_parts import *
from shapely.geometry import Polygon, Point, box as sbox
from shapely.ops import unary_union

NOEXPORT = '--noexport' in sys.argv
site = Site('Foellinger Auditorium'); ax, az = site.anchor
AX = 103.7                    # axis of the portico, world x (lidar: the high block spans x 88.75-118.75)
DCX, DCZ = 103.65, 434.4      # drum / dome centre, world (lidar dome top centre, OSM circle)
RD = 18.45                    # drum radius (OSM circle 18.6, 120 ft diameter on Wikipedia = 18.3)
F = 1.8                       # portico floor and base top
Y0 = -3.2                     # foundations sink to here (the ground in front is about -0.6 and falls to -1.7 further north)
Y_CAP, Y_ARCH, Y_FRIEZE, Y_COR, Y_COURSE, Y_BRICK, Y_CU = 10.6, 11.5, 12.3, 13.1, 13.8, 15.35, 16.1
Z_FRONT = 408.55              # face of the entablature / attic (lidar front edge of the copper cornice is 407.7-407.8)
Z_PIER = 409.0                # front of the brick end piers and wings
Z_WALL = 412.4                # recessed wall behind the columns
def wl(s, z): return np.array([AX + s - ax, z - az])          # axis offset s (+east) and world z -> local (x, z)
def wlx(x, z): return np.array([x - ax, z - az])
def rect(s0, s1, z0, z1): return sbox(AX + s0 - ax, z0 - az, AX + s1 - ax, z1 - az)
def ring_of(poly, tol=0.005):
    c = np.array(poly.simplify(tol).exterior.coords)[:-1]; return ccw(c)
def edge_u(ring, i, p):
    a, b = ring[i], ring[(i + 1) % len(ring)]; t = (b - a) / np.linalg.norm(b - a); return float(np.dot(np.asarray(p) - a, t))
def find_edge(ring, pt, tol=0.05):
    best = None
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]; t = b - a; L = np.linalg.norm(t); t = t / L; u = np.dot(np.asarray(pt) - a, t); v_ = np.asarray(pt) - a; d = abs(t[0] * v_[1] - t[1] * v_[0])
        if -tol <= u <= L + tol and d < tol and (best is None or d < best[1]): best = (i, d)
    return None if best is None else best[0]

m = Model('foellinger', seed=7)
dc = wlx(DCX, DCZ)

# ================================================================== plan polygons (local)
WING_OUT = {+1: 21.3, -1: 20.7}   # lidar: both wing roofs have straight edges at world x 83.0 and 125.0, full width at z 409 and 419 (not round)
def wing_poly(sign):
    """Square-ended low wing beside the portico block (lidar: roof 14 m, straight end edges, front flush with the piers at z 409, rear at 420.5)."""
    so = WING_OUT[sign]
    return Polygon([wl(sign * 15.0, Z_PIER), wl(sign * so, Z_PIER), wl(sign * so, 420.5), wl(sign * 15.0, 420.5)]).buffer(0)
drum = Point(dc).buffer(RD, quad_segs=18)
south = rect(-14.8, 14.8, 444.0, 459.4)
pavA = rect(-15, 15, Z_FRONT, 424.0)
pavB = unary_union([rect(-9.6, 9.6, Z_WALL, 424.0), rect(-15, -9.6, Z_PIER, 424.0), rect(9.6, 15, Z_PIER, 424.0)])
wingE, wingW = wing_poly(+1), wing_poly(-1)
polyA = unary_union([pavA, drum, south]); polyB = unary_union([pavB, drum, south, wingE, wingW])
ringA, ringB = ring_of(polyA), ring_of(polyB)
ringW = {+1: ccw(np.array(wingE.exterior.coords)[:-1]), -1: ccw(np.array(wingW.exterior.coords)[:-1])}

# ================================================================== foundation and base (limestone basement, cap course)
with m.part('base'):
    m.prism('limestone', offset_ring(ring_of(polyB), 0.13), Y0, F, cap_top=False)
    m.sweep('limestone', [(0, 0), (0.30, 0), (0.30, 0.10), (0.20, 0.17), (0.0, 0.17)], ring_of(polyB), closed=True, y=F - 0.17 + 0.02) if False else None
    m.sweep('limestone', [(0.13, -0.17), (0.30, -0.17), (0.30, -0.07), (0.22, 0.0), (0.13, 0.0)], ring_of(polyB), closed=True, y=F)
    from live_ground import ground
    pb = offset_ring(ring_of(polyB), 0.13)
    for a_, b_ in zip(pb, np.roll(pb, -1, 0)):                                   # coursed blocks on the basement: front, wings and their returns (photographs: open joints)
        if np.linalg.norm(b_ - a_) < 1.0 or max(a_[1], b_[1]) + az > 421.5: continue
        lo_ = min(ground(ax + q[0], az + q[1]) for q in (a_, (a_ + b_) / 2, b_)) - site.y - .4
        m.rusticated('limestone', a_, b_, F - .2 - .46 * math.ceil((F - .2 - lo_) / .46), F - .2, course=.46, block=1.25, proud=.035, joint=.014, bevel=.014)
    # louvred vents low in the basement (seen in the east side photograph)
    # (left out: not enough views to place them truthfully)

# ================================================================== lower walls: brick, with the pier windows and the three arched entrances
Hlow = Y_CAP - Y0
ops = {}
# --- central wall: edge at z = Z_WALL
ic = find_edge(ringB, wl(0, Z_WALL)); ops[ic] = []
sill_f = F      # Op.sill is an absolute height (the wall frame takes v as absolute y)
for s_ in (+6.35, 0.0, -6.35):
    ops[ic].append(Op(edge_u(ringB, ic, wl(s_, Z_WALL)), 3.0, 4.6, sill=sill_f, head='round', fill='void', cap_slot='steel', reveal=0.8, surround=(0.34, 0.05, 'brick_red')))
# --- pier fronts (east, west): lower window, upper window
def pier_ops(sgn):
    p = wl(sgn * 12.3, Z_PIER); i = find_edge(ringB, p); u = edge_u(ringB, i, p)
    return i, [window(u, 1.6, 2.35, sill=2.65, sill_slot='limestone', frame_slot='limestone', grid=(1, 2), reveal=0.3), window(u, 1.6, 2.05, sill=8.45, sill_slot='limestone', frame_slot='limestone', grid=(1, 2), reveal=0.3)]
pe, po = pier_ops(+1); ops[pe] = po
pw, pwo = pier_ops(-1); ops[pw] = pwo
# wing ends: plain brick (no photograph confirms any wing window; the round-bay windows were removed with the arcs)
with m.part('lower walls'):
    frB = m.walls_from_ring('brick_red', ringB, Y0, Y_CAP, 1.0, ops)

# ------------------------------------------------------------------ decorations on the portico wall (frame = central edge)
Fc = frB[ic]
def uc(s_): return edge_u(ringB, ic, wl(s_, Z_WALL))
with m.part('portico wall'):
    for s_ in (+6.35, 0.0, -6.35):
        u = uc(s_)
        # string band at the top of the arches with a carved cartouche that drops into the arch head
        m.relief('limestone', Fc, np.array([(u - 3.05, F + 5.55), (u + 3.05, F + 5.55), (u + 3.05, F + 5.85), (u - 3.05, F + 5.85)]), 0.1, d0=0.0)
        m.relief('limestone', Fc, np.array([(u - 3.05, F + 5.45), (u + 3.05, F + 5.45), (u + 3.05, F + 5.55), (u - 3.05, F + 5.55)]), 0.06, d0=0.0)
        m.relief('limestone', Fc, np.array([(u - 0.2, F + 5.0), (u + 0.2, F + 5.0), (u + 0.26, F + 5.5), (u + 0.16, F + 6.0), (u - 0.16, F + 6.0), (u - 0.26, F + 5.5)]), 0.16, d0=0.0)
        m.relief('limestone', Fc, np.array([(u - 0.1, F + 5.1), (u + 0.1, F + 5.1), (u + 0.12, F + 5.8), (u - 0.12, F + 5.8)]), 0.2, d0=0.0)
        # panel with roundel above (stone frame, recessed field, ring with cross)
        v0, v1 = F + 6.45, F + 8.35; hw = 1.38; PANELS = globals().setdefault('PANELS', []); PANELS.append((Fc, u, hw, v0, v1))
        m.relief('limestone', Fc, np.array([(u - hw - 0.15, v0 - 0.2), (u + hw + 0.15, v0 - 0.2), (u + hw + 0.15, v0 - 0.05), (u - hw - 0.15, v0 - 0.05)]), 0.12, d0=0.0)   # sill
        # solid stone panel: field, raised border with a bead, one plain disc in a ring (both front photographs; the former brick field with a crossed ring read as a window)
        box_ = lambda d_: np.array([(u - hw + d_, v0 + d_), (u + hw - d_, v0 + d_), (u + hw - d_, v1 - d_), (u - hw + d_, v1 - d_)])
        m.relief('limestone', Fc, box_(0.0), 0.05, d0=0.0); m.relief('limestone', Fc, box_(0.0), 0.13, holes=[box_(0.16)[::-1]], d0=-0.05); m.relief('limestone', Fc, box_(0.22), 0.08, holes=[box_(0.27)[::-1]], d0=-0.05)
        vc = (v0 + v1) / 2; t = np.linspace(0, 2 * math.pi, 32, endpoint=False); cir = lambda q: np.column_stack([u + q * np.cos(t), vc + q * np.sin(t)])
        m.relief('limestone', Fc, cir(0.62), 0.12, holes=[cir(0.52)[::-1]], d0=-0.05); m.relief('limestone', Fc, cir(0.45), 0.09, d0=-0.05)
        door_set(m, Fc, u, 3.0, 1.5, F, F + 3.1, 0.62)
    # stone belt across the wall under the panels
    for ya, yb, pr in ((F + 5.55, F + 5.85, 0.0),):
        pass

# ------------------------------------------------------------------ decorations on piers: tile panel, string band, keystone
def pier_deco(sgn, i):
    Fp = frB[i]; u = edge_u(ringB, i, wl(sgn * 12.3, Z_PIER)); a = edge_u(ringB, i, wl(sgn * 9.6, Z_PIER)); b = edge_u(ringB, i, wl(sgn * 15.0, Z_PIER))
    lo, hi = min(a, b), max(a, b)
    inlay_strip(m, Fp, u, 6.65, 1.9, 0.95, 'dr')
    m.relief('limestone', Fp, np.array([(lo, 7.1), (hi, 7.1), (hi, 7.3), (lo, 7.3)]), 0.07, d0=0.0)
    m.relief('limestone', Fp, np.array([(lo, 5.7), (hi, 5.7), (hi, 5.85), (lo, 5.85)]), 0.06, d0=0.0)
    m.relief('limestone', Fp, np.array([(u - 0.22, 5.15), (u + 0.22, 5.15), (u + 0.3, 5.75), (u - 0.3, 5.75)]), 0.12, d0=0.0)          # keystone over the lower window
    m.relief('limestone', Fp, np.array([(u - 1.0, 10.6 - 0.25), (u + 1.0, 10.6 - 0.25), (u + 1.0, 10.6 - 0.05), (u - 1.0, 10.6 - 0.05)]), 0.06, d0=0.0) if False else None
def wing_deco(sgn):
    """front of the low wing: stone panel with a lozenge at upper-window height, belt, tile strip (front photograph, right edge)"""
    p = wl(sgn * 18.0, Z_PIER); i = find_edge(ringB, p); Fp = frB[i]; u = edge_u(ringB, i, p); a = edge_u(ringB, i, wl(sgn * 15.2, Z_PIER)); b = edge_u(ringB, i, wl(sgn * (WING_OUT[sgn] - .1), Z_PIER)); lo, hi = min(a, b), max(a, b)
    q = lambda d_: np.array([(u - 1.75 + d_, 8.2 + d_), (u + 1.75 - d_, 8.2 + d_), (u + 1.75 - d_, 10.25 - d_), (u - 1.75 + d_, 10.25 - d_)])
    m.relief('limestone', Fp, q(0), 0.05, d0=0.0); m.relief('limestone', Fp, q(0), 0.13, holes=[q(.16)[::-1]], d0=-0.05)
    m.relief('limestone', Fp, np.array([(u - 1.05, 9.22), (u, 8.55), (u + 1.05, 9.22), (u, 9.9)]), 0.09, d0=-0.05); m.relief('limestone', Fp, np.array([(u - .7, 9.22), (u, 8.78), (u + .7, 9.22), (u, 9.67)]), 0.05, d0=-0.14)
    m.relief('limestone', Fp, np.array([(lo, 7.1), (hi, 7.1), (hi, 7.3), (lo, 7.3)]), 0.07, d0=0.0); inlay_strip(m, Fp, u, 6.65, 2.6, 0.72, 'dr'); m.relief('limestone', Fp, np.array([(lo, 5.7), (hi, 5.7), (hi, 5.85), (lo, 5.85)]), 0.06, d0=0.0)
with m.part('pier details'):
    wing_deco(+1); wing_deco(-1)
    pier_deco(+1, pe); pier_deco(-1, pw)

# ------------------------------------------------------------------ wing arcs: stone slabs under the windows, sill and head bands
# (the stone slab and band details of the former round bays are gone: the end walls are plain brick)

# ================================================================== portico: floor, stair, cheeks, columns, entablature
with m.part('portico'):
    c0 = wl(0, 0)[0]
    m.box('limestone', c0 - 9.7, Y0, wl(0, Z_WALL)[1] - 0.0 - (Z_WALL - Z_PIER) - 0.0, c0 + 9.7, F, wl(0, Z_WALL)[1] + 0.2)         # portico floor slab
    # stair: nine risers, flight 20.4 m wide between the cheek blocks
    nst, rise, tread = 9, 0.18, 0.38
    for i in range(1, nst + 1):
        z1 = Z_PIER - 0.1 - tread * (i - 1); z0 = z1 - tread
        m.box('limestone', c0 - 10.2, Y0, wl(0, z0)[1], c0 + 10.2, F - rise * i, wl(0, z1)[1] + 0.02, bevel=0.012)
    # cheek blocks with caps (lamp standards stand on them; handrails between)
    for sgn in (+1, -1):
        sx0, sx1 = sorted((sgn * 10.2, sgn * 12.9))
        m.box('limestone', c0 + sx0, Y0, wl(0, Z_PIER - 0.1 - tread * nst - 0.2)[1], c0 + sx1, F + 0.28, wl(0, Z_PIER + 0.1)[1], bevel=0.02)
        m.box('limestone', c0 + sx0 - 0.1, F + 0.28, wl(0, Z_PIER - 0.1 - tread * nst - 0.3)[1], c0 + sx1 + 0.1, F + 0.42, wl(0, Z_PIER + 0.1)[1], bevel=0.03)
        lamp_standard(m, c0 + sgn * 11.55, F + 0.42, wl(0, Z_PIER - 0.1 - tread * nst + 0.6)[1])
    for sx in (-3.4, 3.4):    # handrails dividing the flight (steel pipe rails on posts; two seen in the photographs)
        x = c0 + sx
        m.beam('steel', (x, F + 0.95, wl(0, Z_PIER - 0.05)[1]), (x, F - rise * nst + 1.0, wl(0, Z_PIER - 0.1 - tread * nst)[1]), 0.045, 0.045)
        for k in (0, nst):
            zz = wl(0, Z_PIER - 0.05 - tread * k)[1]; m.beam('steel', (x, F - rise * k - 0.0, zz), (x, F - rise * k + 0.97, zz), 0.045, 0.045)
    # columns: 1 - 2 - 2 - 1 across the front
    for s_ in (-8.8, -4.0, -2.45, 2.4, 3.97, 8.8):
        p = wl(s_, 409.65); ionic_column(m, p[0], p[1], F, Y_CAP)
    # entablature front is the limestone ring wall (below); soffit over the portico
    P4 = [wl(-9.6, Z_FRONT), wl(9.6, Z_FRONT), wl(9.6, Z_WALL), wl(-9.6, Z_WALL)]
    m.poly('limestone', [(p[0], Y_CAP, p[1]) for p in P4], normal=(0, -1, 0))
    # coffer lines in the soffit (plain stone beams) are not confirmed by the photographs, so the ceiling stays plain

# ================================================================== upper body (ring A): limestone entablature band, cornice, brick attic, copper cornice
with m.part('entablature'):
    frA_st = m.walls_from_ring('limestone', ringA, Y_CAP, Y_COURSE, 0.7)
    # bed course, dentils, corona
    cornice = [(0.0, 0.0), (0.12, 0.0), (0.12, 0.1), (0.0, 0.1)]
    m.sweep('limestone', rect_section(0, 0.14, 0, 0.1), ringA, closed=True, y=Y_FRIEZE)
    m.sweep('limestone', [(0.0, 0.3), (0.46, 0.3), (0.62, 0.34), (0.64, 0.5), (0.56, 0.56), (0.36, 0.60), (0.36, 0.8), (0.0, 0.8)], ringA, closed=True, y=Y_FRIEZE)
    m.sweep('limestone', rect_section(0, 0.07, 0, 0.12), ringA, closed=True, y=Y_COURSE - 0.12)                # top fillet of the course
    m.sweep('limestone', rect_section(0, 0.06, 0, 0.1), ringA, closed=True, y=Y_ARCH - 0.05)                   # architrave fillet
    # dentils along the faces that read (front, pavilion sides beyond the wings, drum)
    wings_buf = unary_union([wingE.buffer(0.4), wingW.buffer(0.4)])
    def dentils(path, y=Y_FRIEZE + 0.1, step=0.34):
        P = np.asarray(path)
        for a, b in zip(P, np.roll(P, -1, 0)):
            L = np.linalg.norm(b - a); t = (b - a) / L; n_ = np.array([-t[1], t[0]]); k = max(1, int(L / step))
            for i in range(k):
                q = a + t * (L * (i + 0.5) / k)
                if wings_buf.contains(Point(q + n_ * 0.0)): continue
                yaw = math.degrees(math.atan2(-t[1], t[0]))
                with m.at((q[0], y, q[1]), yaw): m.box('limestone', -0.09, 0, 0.0, 0.09, 0.2, 0.17)
    dentils(ringA)
    # wreath roundels on the frieze above the pier ends (four across the front), frame = front edge of ring A
    ifr = find_edge(ringA, wl(0, Z_FRONT)); Ff = frA_st[ifr]
    for s_ in (-14.5, -10.4, 10.4, 14.5):
        wreath(m, Ff, edge_u(ringA, ifr, wl(s_, Z_FRONT)), (Y_ARCH + Y_FRIEZE) / 2 + 0.05, 0.36)
    # architrave fasciae on the front
    for yy in (10.95, 11.27):
        m.relief('limestone', Ff, np.array([(0.6, yy), (30 - 0.6, yy), (30 - 0.6, yy + 0.04), (0.6, yy + 0.04)]), 0.03, d0=0.0)

with m.part('attic'):
    frA_br = m.walls_from_ring('brick_red', ringA, Y_COURSE, Y_BRICK, 0.6)
    ifr = find_edge(ringA, wl(0, Z_FRONT)); Fa = frA_br[ifr]
    for s_, w_ in ((-12.4, 2.0), (-6.35, 3.0), (0.0, 3.0), (6.35, 3.0), (12.4, 2.0)):
        inlay_strip(m, Fa, edge_u(ringA, ifr, wl(s_, Z_FRONT)), 14.6, w_, 0.62, 'dr')
    for s_ in (-9.35, -3.15, 3.15, 9.35):
        inlay_strip(m, Fa, edge_u(ringA, ifr, wl(s_, Z_FRONT)), 14.6, 0.62, 0.62, 'r')
    for sgn in (+1, -1):
        for zw in (411.0, 415.4, 419.7):
            p = wl(sgn * 15.0, zw); i = find_edge(ringA, p, tol=0.1)
            if i is not None: inlay_strip(m, frA_br[i], edge_u(ringA, i, p), 14.6, 2.0, 0.62, 'dr')
    # flat roof deck behind the cornice
    m.poly('slate_blue', [(p[0], Y_BRICK - 0.25, p[1]) for p in ringA], normal=(0, 1, 0))

with m.part('copper cornice'):
    sec = [(0.0, -0.06), (0.36, -0.06), (0.56, 0.0), (0.84, 0.12), (0.88, 0.30), (0.80, 0.40), (0.68, 0.44), (0.60, 0.60), (0.20, 0.72), (0.0, 0.72)]
    m.sweep('verdigris_pale', sec, ringA, closed=True, y=Y_BRICK)
    ytop = Y_BRICK + 0.72
    # lyres at the corners and mid spans of the front (x = +-15, 10.2, 3.0), the sides, and the south face
    for s_ in (-14.55, -10.2, -3.0, 3.0, 10.2, 14.55):
        p = wl(s_, Z_FRONT + 0.2); acroterion(m, p[0], ytop - 0.02, p[1], 180.0, 1.3)
    for s_ in (-6.6, 0.0, 6.6, -12.4, 12.4):
        p = wl(s_, Z_FRONT + 0.25); cresting(m, p[0], ytop - 0.02, p[1], 180.0)
    for sgn in (+1, -1):
        for zw in (413.0, 418.0):
            p = wl(sgn * 14.65, zw); acroterion(m, p[0], ytop - 0.02, p[1], -90.0 * sgn)
        for zw in (410.8, 415.5, 420.5):
            p = wl(sgn * 14.7, zw); cresting(m, p[0], ytop - 0.02, p[1], -90.0 * sgn)
    for s_ in (-14.45, -9.65, -4.85, 0.0, 4.85, 9.65, 14.45):
        p = wl(s_, 459.4 - 0.2); acroterion(m, p[0], ytop - 0.02, p[1], 0.0)

# ================================================================== wings: cornice, hip roof
with m.part('wings'):
    for sgn in (+1, -1):
        wr = ringW[sgn]
        # limestone band 10.6-12.3 (the entablature continues round the wing), cornice, roof
        fr = m.walls_from_ring('limestone', wr, Y_CAP, Y_FRIEZE, 0.6)
        so = WING_OUT[sgn]; P = np.array([wl(sgn * 15.0, Z_PIER), wl(sgn * so, Z_PIER), wl(sgn * so, 420.5), wl(sgn * 15.0, 420.5)])
        if sgn < 0: P = P[::-1]
        m.sweep('limestone', rect_section(0, 0.14, 0, 0.1), P, y=Y_FRIEZE, side=1)
        m.sweep('limestone', [(0.0, 0.3), (0.46, 0.3), (0.62, 0.34), (0.64, 0.5), (0.56, 0.56), (0.36, 0.60), (0.36, 0.8), (0.0, 0.8)], P, y=Y_FRIEZE, side=1)
        # dentils round the curve
        for a, b in zip(P[:-1], P[1:]):
            L = np.linalg.norm(b - a); t = (b - a) / L; kk = max(1, int(L / 0.5))
            for i in range(kk):
                q = a + t * (L * (i + 0.5) / kk); yaw = math.degrees(math.atan2(-t[1], t[0]))
                with m.at((q[0], Y_FRIEZE + 0.1, q[1]), yaw): m.box('limestone', -0.09, 0, 0.0, 0.09, 0.2, 0.17)
        m.roof_hip('slate_blue', wr, Y_COR, pitch=15, overhang=0.15, thick=0.12, fascia_slot='limestone', soffit_slot='limestone')

# ================================================================== south block (1985 stage house): plain brick faces with the panels the rear photograph shows
with m.part('south block'):
    sring = ccw(np.array(south.exterior.coords)[:-1])
    isf = find_edge(sring, wl(0, 459.4)); Fs = frA_br_s = None
    Fsb = m.walls_from_ring('brick_red', sring, Y_CAP + 0.0, Y_COURSE, 0.5)           # (hidden behind ring A; kept for closure)
    # the south face frame from ring A's brick walls
    ifs = find_edge(ringA, wl(0, 459.4)); Fs = frA_br[ifs]
    for s_ in (-14.45 + 2.0, -9.65 + 0.0, -4.85, 0.0, 4.85, 9.65, 14.45 - 2.0):
        pass
    for k, s_ in enumerate((-12.4, -8.3, -4.15, 0.0, 4.15, 8.3, 12.4)):
        inlay_strip(m, Fs, edge_u(ringA, ifs, wl(s_, 459.4)), 14.6, 2.1 if k % 2 == 0 else 1.7, 0.62, 'dr')
    # lower faces: a stone belt with small bars and roundels, and shallow recessed panels
    ilow = find_edge(ringB, wl(0, 459.4)); Fl = frB[ilow]
    for s_ in (-12.4, -8.3, -4.15, 0.0, 4.15, 8.3, 12.4):
        u = edge_u(ringB, ilow, wl(s_, 459.4))
        m.relief('limestone', Fl, np.array([(u - 0.7, 12.0), (u + 0.7, 12.0), (u + 0.7, 12.22), (u - 0.7, 12.22)]), 0.05, d0=0.0)
    for s_ in (-6.2, -2.05, 2.05, 6.2):
        u = edge_u(ringB, ilow, wl(s_, 459.4)); t = np.linspace(0, 2 * math.pi, 12, endpoint=False)
        m.relief('limestone', Fl, np.column_stack([u + 0.15 * np.cos(t), 12.1 + 0.15 * np.sin(t)]), 0.05, d0=0.0)
    m.relief('limestone', Fl, np.array([(0.2, 7.0), (29.4, 7.0), (29.4, 7.18), (0.2, 7.18)]), 0.05, d0=0.0)
    for s_ in (-12.4, -8.3, -4.15, 0.0, 4.15, 8.3, 12.4):
        u = edge_u(ringB, ilow, wl(s_, 459.4))
        o_ = np.array([(u - 1.55, 2.6), (u + 1.55, 2.6), (u + 1.55, 11.2), (u - 1.55, 11.2)]); i_ = np.array([(u - 1.42, 2.73), (u - 1.42, 11.07), (u + 1.42, 11.07), (u + 1.42, 2.73)]); m.relief('terracotta', Fl, o_, 0.035, holes=[i_], d0=0.0)

# ================================================================== dome, ribs, lamps, lantern, finial
DOME = [(17.8, 15.2), (17.8, 16.3), (17.5, 17.4), (16.7, 18.3), (15.5, 19.35), (14.0, 20.25), (12.5, 21.45), (11.0, 22.55), (10.0, 23.25), (8.6, 24.15), (7.0, 24.95), (6.0, 25.35)]
def dome_y(r): return float(np.interp(r, [p[0] for p in DOME][::-1], [p[1] for p in DOME][::-1]))
NRIB = 24
DOME_SLOT, RIB_SLOT = os.environ.get('FO_DOME', 'copper_dome'), os.environ.get('FO_RIB', 'concrete')   # the dome is dark blue-grey in every photograph, not green; the cornice and lyres are the green copper
with m.part('dome'):
    with m.open_ok():
        m.lathe(DOME_SLOT, DOME + [(5.9, 25.35)], centre=(dc[0], 0, dc[1]), segs=m.q(80), crease=70)
    # 24 standing-seam ribs: raised ribbons following the dome surface (built as meshes, wound to face outward)
    rr_st = np.linspace(17.0, 6.1, 12)
    for k in range(NRIB):
        a = 2 * math.pi * k / NRIB; ca, sa = math.cos(a), math.sin(a); tx, tz = -sa, ca
        V = []
        for rr in rr_st:
            y = dome_y(rr); sl = (dome_y(rr + 0.2) - dome_y(rr - 0.2)) / 0.4; nrm = np.array([sl * ca, 1.0, sl * sa]) / math.sqrt(1 + sl * sl)
            c0 = np.array([dc[0] + rr * ca, y, dc[1] + rr * sa])
            for w, h in ((-0.09, 0.0), (-0.055, 0.1), (0.055, 0.1), (0.09, 0.0)):
                V.append(c0 + np.array([tx, 0, tz]) * w + nrm * h)
        V = np.array(V); F = []; n = len(rr_st)
        for i in range(n - 1):
            for j in range(3):
                a_, b_, c_, d_ = i * 4 + j, i * 4 + j + 1, (i + 1) * 4 + j + 1, (i + 1) * 4 + j; F += [(a_, b_, c_), (a_, c_, d_)]
        m.mesh(RIB_SLOT, V, np.array(F), crease=70, fix=False, out_of=(dc[0], 14.0, dc[1]))
    # lantern: copper base ring, dark glazed band between copper pilasters, projecting crown cornice, low domed cap, finial (photographs: dark band, pale rim, small finial)
    LR = 5.95
    m.lathe('verdigris_dark', [(6.55, 25.28), (6.55, 25.5), (6.25, 25.62), (LR, 25.7)], centre=(dc[0], 0, dc[1]), segs=m.q(48), crease=45)
    m.lathe('steel', [(LR, 25.7), (LR, 26.85)], centre=(dc[0], 0, dc[1]), segs=m.q(48), crease=45)
    m.lathe('verdigris_dark', [(LR, 26.85), (6.3, 26.9), (6.55, 27.0), (6.62, 27.12), (6.5, 27.2), (6.2, 27.24)], centre=(dc[0], 0, dc[1]), segs=m.q(48), crease=45)
    with m.open_ok(): m.lathe('verdigris_dark', [(6.2, 27.24), (4.8, 27.36), (3.0, 27.46), (1.2, 27.52), (0.0, 27.55)], centre=(dc[0], 0, dc[1]), segs=m.q(48), crease=45)
    # X-braced square lights on the lantern: 24 panels, each a white X on dark (photographs)
    for k in range(24):
        a = 2 * math.pi * (k + 0.5) / 24
        with m.at((dc[0] + LR * math.cos(a), 0, dc[1] + LR * math.sin(a)), -math.degrees(a) + 90 - 90):
            for sx in (-1, 1): m.beam('limestone', (sx * 0.22, 26.1, 0.02), (-sx * 0.22, 26.7, 0.02), 0.05, 0.04, up=(0, 0, 1))
            m.box('limestone', -0.27, 26.05, 0.0, 0.27, 26.1, 0.04); m.box('limestone', -0.27, 26.7, 0.0, 0.27, 26.75, 0.04)
        b = 2 * math.pi * k / 24
        with m.at((dc[0] + (LR + 0.06) * math.cos(b), 0, dc[1] + (LR + 0.06) * math.sin(b)), -math.degrees(b) + 90 - 90): m.box('verdigris_pale', -0.07, 25.7, 0.0, 0.07, 26.85, 0.12)
    # lights: top ring 72, base ring 144, 12 spokes of 15 (the university's own history page)
    bulb = Model('bulb', lod=m.lod); bulb.lathe('lamp', [(0.0, -0.08), (0.09, 0.0), (0.0, 0.08)], segs=6, crease=70)
    pts = []
    for k in range(72): a = 2 * math.pi * k / 72; pts.append((dc[0] + 6.15 * math.cos(a), 25.45, dc[1] + 6.15 * math.sin(a)))
    for k in range(144): a = 2 * math.pi * k / 144; pts.append((dc[0] + 17.0 * math.cos(a), dome_y(17.0) + 0.13, dc[1] + 17.0 * math.sin(a)))
    for k in range(12):
        a = 2 * math.pi * (2 * k) / NRIB
        for rr in np.linspace(16.1, 7.2, 15): pts.append((dc[0] + rr * math.cos(a), dome_y(rr) + 0.16, dc[1] + rr * math.sin(a)))
    m.array(bulb, pts, jitter_lit=False)
    pineapple(m, dc[0], 27.5, dc[1])

# ================================================================== forecourt terrace and balustrade
with m.part('terrace'):
    c0 = wl(0, 0)[0]; zf = wl(0, 402.6)[1]
    m.box('limestone', c0 - 23.6, Y0, zf - 0.35, c0 + 23.6, 0.18, wl(0, Z_PIER - 0.1 - 0.38 * 9 - 0.2)[1] + 0.02, bevel=0.015)
    m.sweep('limestone', [(0, 0), (0.1, 0), (0.1, 0.16), (0, 0.16)], [(c0 - 23.7, zf - 0.45), (c0 + 23.7, zf - 0.45), (c0 + 23.7, zf + 0.35), (c0 - 23.7, zf + 0.35)][::-1], closed=True, y=0.18) if False else None
    m.balustrade('limestone', [(c0 - 23.0, zf), (c0 + 23.0, zf)][::-1], 0.30, height=0.98, spacing=0.3, w=0.2, rail_slot='limestone', post_every=99)
    for s_ in np.linspace(-23.0, 23.0, 9):
        m.box('limestone', c0 + s_ - 0.28 , 0.18, zf - 0.28, c0 + s_ + 0.28, 1.12, zf + 0.28, bevel=0.02)
        m.box('limestone', c0 + s_ - 0.34, 1.12, zf - 0.34, c0 + s_ + 0.34, 1.26, zf + 0.34, bevel=0.03)

# ================================================================== checks and export
STONE = os.environ.get('FO_STONE', 'stone_cream')    # photographs: pale cream-grey Indiana limestone; the shared limestone slot reads olive in shade
for c in m.chunks:
    if c.slot == 'limestone': c.slot = STONE
    elif c.slot == 'brick_red': c.slot = 'brick_mcf'
    elif c.slot == 'paint_green': c.slot = 'steel'
check(m)
if not NOEXPORT:
    K.bake_ao(m, max_edge=4.0)
    # the portico recess is open to the quad in front: the voxel occlusion makes it nearly black, so lift it (photographs show the recess brick almost as bright as the piers)
    for c in m.chunks:
        p = c.P; sel = (np.abs(p[:, 0] - (AX - ax)) < 10.8) & (p[:, 2] > Z_FRONT - az - 0.2) & (p[:, 2] < Z_WALL - az + 1.2) & (p[:, 1] > 1.5) & (p[:, 1] < Y_CAP + 0.3)
        c.AO = np.where(sel, 0.55 + 0.45 * c.AO, c.AO)
    # the middle level is cut from a copy without the small ornaments (acroterions, lyres, dentils, small panels): spending the budget on them
    # made meshoptimizer fall back to 'sloppy' mode, which twisted the columns and dropped the attic wall at 30 to 100 m
    import copy
    def _small(c): return len(c.T) <= 40 and float(np.linalg.norm(np.ptp(c.P, axis=0))) < 1.5
    msrc = copy.copy(m); msrc.chunks = [c for c in m.chunks if not (_small(c) and c.tag in ('acroterion', 'cresting', 'entablature', 'wings', 'portico wall', 'attic', 'pier details', 'wing bands', 'portico'))]
    print('mid source tris', msrc.tris())
    mid = K.simplify(msrc, K.LIMITS[1] * 0.92, lock_border=True, crease=50, name='foellinger-mid')
    n_ = len(mid.chunks)
    for Fc_, u_, h_, a_, b_ in PANELS: mid.relief(STONE, Fc_, np.array([(u_ - h_, a_), (u_ + h_, a_), (u_ + h_, b_), (u_ - h_, b_)]), 0.12, d0=0.0)      # the simplifier ate the stone panels: put them back as plain slabs
    for c in mid.chunks[n_:]: c.AO = np.asarray(c.AO) * .8
    lv = levels(m, mid=mid, bake=False)
    export('foellinger', lv, info=site.info())
preview(m, 'foellinger')
if os.environ.get('FO_ZOOM'):
    ctr = wl(0, 430)
    views = {'front': [(0, 3, (ctr[0], 12, ctr[1]), 27), (330, 12, (ctr[0], 10, ctr[1]), 28)],
             'back': [(180, 8, (ctr[0], 10, ctr[1]), 30), (235, 10, (ctr[0], 10, ctr[1]), 30)],
             'port': [(0, 4, (wl(0, 409.5)[0], 8, wl(0, 409.5)[1]), 16), (25, 10, (wl(5, 409.5)[0], 6, wl(5, 409.5)[1]), 12)],
             'dome': [(0, 2, (ctr[0], 20, ctr[1]), 16), (70, 20, (ctr[0], 22, ctr[1]), 16)]}
    for k in os.environ['FO_ZOOM'].split(','): preview_zoom(m, 'fo_' + k, views[k], size=800)
