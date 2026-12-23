"""Illini Union (Georgian / Colonial Revival brick; north block 1941, matching south block 1963) as a hero landmark.

Run:  .venv/bin/python tools/hero/union.py [--no-export]
Truth:   outline, anchor, ground and every height come from the data (core_outlines.json, lidar via Site).  Architecture comes from public photographs
         (see tools/hero/union.md): storeys, bays, window forms, stone belts, dormers, pedimented portico, cupolas, chimneys, arcaded court wing.
World frame: metres, x east, z SOUTH.  North block / Green Street front faces north (low z), south block / Quad front faces south (high z).
"""
import sys, os, math, json
sys.path.insert(0, os.path.dirname(__file__))
from kit import *
from kit import OUTDIR
from shapely.geometry import Polygon, Point

SITE = Site('Illini Union')
AX, AZ = SITE.anchor
BRICK, ROOF, LIME = 'brick_union', 'roof_union', 'limestone_pale'      # colours read off the photographs in shade and sun (union.md, round 4)
from live_ground import ground
def gy(x, z): return ground(x, z) - Y_JSON
Y_JSON = json.load(open(os.path.join(OUTDIR, 'union.json')))['y'] if os.path.exists(os.path.join(OUTDIR, 'union.json')) else SITE.y
PFL = max(.55, max(gy(100.05 + a_, z_) for a_ in (-6, 0, 6) for z_ in (1, 3, 5.4)) + .2)      # floor of the Green Street portico; the doors start there
def foot(r):
    """foot of a wall run: half a metre under the lowest live ground along it"""
    return min(gy(*(r['p0'] + (r['p1'] - r['p0']) * t + r['nrm'] * d)) for t in np.linspace(0, 1, 9) for d in (0, 1.5)) - .5

def L(x, z): return (x - AX, z - AZ)                 # world -> model xz

# ---------------------------------------------------------------- floor levels (m above Site.y), from photographs, checked against the lidar eave
EAVE = 15.0                         # cornice top / roof springing (lidar: eave tip 14 m, dormer peaks 17.8 m)
FLOOR = dict(
    g_sill=1.0, g_h=3.6,             # ground floor windows
    belt=(4.95, 5.45),               # stone string course between floor 1 and 2
    s2_sill=5.8, s2_h=3.5,           # second floor
    panel=(9.55, 10.2),              # stone panel under the third floor window
    s3_sill=10.5, s3_h=2.2,          # third floor
)

class Part:
    def __init__(s, name, pts, h, off=0.0):
        s.name = name; s.pts = ccw(pts); s.poly = Polygon(s.pts); s.h = h; s.off = off

# plan parts (world coordinates) from the OSM / Overture outline, split where the lidar roof height changes
PARTS = [
    Part('Nmain', [(56.6, 5.05), (143.2, 4.6), (143.3, 27.5), (56.6, 27.5)], EAVE),
    Part('Nwest', [(56.6, -1.9), (74.3, -2.0), (74.2, 36.0), (56.7, 36.0)], EAVE),
    Part('Neast', [(125.2, -3.5), (143.3, -3.2), (143.9, 33.6), (126.2, 33.5)], EAVE),
    Part('Nbump', [(51.4, 13.2), (56.7, 13.2), (56.7, 20.8), (51.5, 20.8)], 13.4),
    Part('L1', [(74.3, 27.5), (127.6, 27.5), (127.6, 40.0), (74.3, 40.0)], 6.5),
    Part('L2', [(74.4, 36.0), (127.6, 36.0), (127.7, 75.0), (74.4, 75.0)], 8.0),
    Part('Smain', [(76.2, 74.0), (127.6, 74.0), (127.7, 94.9), (76.15, 95.65)], EAVE, off=0.8),
    Part('Swest', [(57.2, 65.9), (76.2, 65.8), (76.3, 103.0), (57.8, 103.3)], EAVE, off=0.8),
]
PN = {p.name: p for p in PARTS}
XN = 100.05                         # centre line of the Green Street portico and pediment (OSM outline of the projection: x 92.7 to 107.4)
XS = 101.9                          # centre line of the Quad bay and south cupola

def run_pieces(part, step=0.25):
    """Exposed wall runs of a part: boundary samples not hidden by a taller (or equal) neighbour; wall base lifted above lower neighbours."""
    out = []; pts = part.pts; n = len(pts); others = [q for q in PARTS if q is not part]
    for i in range(n):
        a, b = np.array(pts[i]), np.array(pts[(i + 1) % n]); Ln = np.linalg.norm(b - a)
        if Ln < 0.5: continue
        k = max(2, int(Ln / step)); t = (b - a) / Ln; nrm = right_of(t); samples = []
        for j in range(k):
            u = (j + 0.5) * Ln / k; p = a + t * u; base = None; hidden = False; probe = p + nrm * 0.15
            for q in others:
                if q.poly.buffer(0.02).contains(Point(*probe)):
                    if q.h >= part.h - 0.01: hidden = True
                    else: base = max(base or 0, q.h)
            samples.append((u, hidden, base))
        j = 0
        while j < k:
            st = (samples[j][1], samples[j][2]); j2 = j
            while j2 + 1 < k and (samples[j2 + 1][1], samples[j2 + 1][2]) == st: j2 += 1
            u0, u1 = j * Ln / k, (j2 + 1) * Ln / k
            if not st[0] and u1 - u0 > 0.3: out.append(dict(part=part, p0=a + t * u0, p1=a + t * u1, base=st[1] or 0.0, edge=i, u0=u0, u1=u1, nrm=nrm, tan=t))
            j = j2 + 1
    return out

# ---------------------------------------------------------------- openings
def sash_win(u, w, h, sill, **kw):
    kw.setdefault('grid', (2, 3)); kw.setdefault('sill_slot', LIME); kw.setdefault('reveal', 0.3); kw.setdefault('frame', 0.15); kw.setdefault('sash', 0.07)
    return window(u, w, h, sill=sill, **kw)

def bays(length, pitch=3.8, margin=1.6):
    n = max(1, int(round((length - 2 * margin) / pitch)) + 1)
    if n == 1: return [length / 2]
    step = (length - 2 * margin) / (n - 1); return [margin + i * step for i in range(n)]

def three_rows(u, off, rows=(1, 2, 3), g_round=False):
    o = []
    if 1 in rows:
        o.append(Op(u, 1.5, 3.7, sill=1.0 + off, head='round', fill='window', grid=(2, 5), reveal=0.3, frame=0.07, sash=0.04, sill_slot=LIME) if g_round
                 else sash_win(u, 1.45, FLOOR['g_h'], FLOOR['g_sill'] + off, grid=(2, 4)))
    if 2 in rows: o.append(sash_win(u, 1.4, FLOOR['s2_h'], FLOOR['s2_sill'] + off, grid=(3, 5)))
    if 3 in rows: o.append(sash_win(u, 1.3, FLOOR['s3_h'], FLOOR['s3_sill'] + off, grid=(2, 3)))
    return o

def u_of(run, x):
    a = run['p0']; return float(np.dot(np.array([x, a[1]]) - a, run['tan']))

def ops_for(run):
    p = run['part']; off = p.off; nm = p.name; nrm = run['nrm']; a, b = run['p0'], run['p1']; Ln = np.linalg.norm(b - a); ops = []; base = run['base']
    if nm == 'L2':
        if nrm[0] < -0.9:                       # courtyard face: arcade of round-headed double doors and windows under stone-ringed brick arches (u9)
            for k, u in enumerate(bays(Ln, 4.9, 2.4)):
                ops.append(Op(u, 1.9, 3.7, sill=0.9, head='round', fill='door' if k % 2 == 0 else 'window', leaves=2, grid=(2, 5), reveal=0.45, frame=0.07, sash=0.04,
                              door_slot='white_smooth', cap_slot='glass', sill_slot=None if k % 2 == 0 else LIME, surround=(0.32, 0.06, LIME)))
                if k < 5: ops.append(Op(u + 2.45, 1.2, 0.55, sill=6.1, head='rect', fill='window', grid=(5, 1), reveal=0.15, frame=0.04, sash=0.03, glass_slot='interior'))
        elif nrm[0] > 0.9:                      # side street face: no photograph. Division GENERATED in the manner of the main block, so that a rider does not pass 39 m of blank brick
            for u in bays(Ln, 3.9, 2.4): ops += [sash_win(u, 1.4, 3.0, 1.3, grid=(2, 4)), sash_win(u, 1.4, 1.5, 5.3, grid=(2, 2))]
        return ops
    if nm == 'L1': return ops
    if nm == 'Nbump':
        for u in bays(Ln, 3.6, 1.6): ops += three_rows(u, off, (1, 2))          # same two floor rows as the main block so no window crosses the stone belt (it did at sill 3.2)
        return ops
    if base > 0:                                            # wall standing above a lower roof: only the rows that exist above it
        rows = [2, 3] if base < FLOOR['s2_sill'] - 0.5 else ([3] if base < FLOOR['s3_sill'] - 0.5 else [])
        o = []
        for u in bays(Ln): o += three_rows(u, off, rows)
        return [x for x in o if x.sill >= base + 0.4]
    front_n = nm == 'Nmain' and nrm[1] < -0.9
    front_s = nm == 'Smain' and nrm[1] > 0.9
    for u in bays(Ln):
        wx = (a + run['tan'] * u)[0]
        if front_n and 91.6 < wx < 108.5: continue
        if front_s and 94.0 < wx < 109.8: continue
        ops += three_rows(u, off, g_round=front_s or (nm == 'Swest' and nrm[1] > 0.9))
    if front_n:                                             # three arched doors with fanlights behind the portico; second floor windows opening to the balcony
        for du in (-4.15, 0.0, 4.15):
            u = u_of(run, XN + du)
            ops.append(door(u, 1.8, 4.1 - PFL, sill=PFL + .02, head='round', leaves=2, grid=(2, 4), fill='door', door_slot='white_smooth', cap_slot='glass', reveal=0.4))
            ops.append(sash_win(u, 1.5, 3.7, 5.7, grid=(2, 5)))
            ops.append(sash_win(u, 1.3, FLOOR['s3_h'], FLOOR['s3_sill'], grid=(2, 3)))
        for du in (-6.2, 6.2):
            ops.append(sash_win(u_of(run, XN + du), 1.4, 3.7, 5.7, grid=(2, 5)))
    if front_s:                                             # glazed Quad bay: square-headed white-framed glazing between square piers (u6)
        ops.append(Op(u_of(run, XS), 11.6, 4.5, sill=0.9 + off, head='rect', fill='window', grid=(8, 4), reveal=0.35, frame=0.09, sash=0.06, sill_slot=LIME))
        for du in (-4.2, 0.0, 4.2):
            ops.append(sash_win(u_of(run, XS + du), 1.5, 3.7, FLOOR['s2_sill'] + off, grid=(2, 5)))
            ops.append(sash_win(u_of(run, XS + du), 1.3, FLOOR['s3_h'], FLOOR['s3_sill'] + off))
    if (nm == 'Nwest' and nrm[1] > 0.9) or (nm == 'Swest' and nrm[1] < -0.9):   # court-facing wing ends carry a round (oculus) window (u2, u9)
        ops.append(Op(Ln / 2, 1.3, 1.3, sill=12.0 + off, head='circle', fill='window', grid=(2, 2), reveal=0.25, frame=0.07, sash=0.04, surround=(0.18, 0.05, LIME)))
    return ops

# ---------------------------------------------------------------- mouldings
CORNICE = [(0, 0), (0.10, 0), (0.10, 0.08), (0.24, 0.08), (0.24, 0.34), (0.36, 0.34), (0.36, 0.42), (0.52, 0.52), (0.68, 0.62), (0.84, 0.74), (0.84, 0.92), (0.64, 0.98), (0.0, 1.05)]
CORNICE_S = [(0, 0), (0.08, 0), (0.08, 0.06), (0.2, 0.06), (0.2, 0.22), (0.3, 0.22), (0.3, 0.3), (0.46, 0.4), (0.46, 0.5), (0.0, 0.55)]
BELT = [(0, 0), (0.12, 0), (0.12, 0.10), (0.09, 0.50), (0, 0.50)]
WATER = [(0, -0.6), (0.14, -0.6), (0.14, 0.82), (0.24, 0.92), (0.0, 1.0)]

def ext_path(r, e=0.0):
    a, b = np.array(L(*r['p0'])), np.array(L(*r['p1'])); t = unit(b - a); return [a - t * e, b + t * e]

def place(run, x_world, d=0.0):
    """Model-space point on a run's outer wall face at world x, pushed out by d, and the yaw that makes local +z point outward."""
    a = run['p0']; u = u_of(run, x_world); p = a + run['tan'] * u + run['nrm'] * d
    return (p[0] - AX, p[1] - AZ), math.degrees(math.atan2(run['nrm'][0], run['nrm'][1]))

# ---------------------------------------------------------------- roofs
def rect_of(p): return [L(*q) for q in p.pts]

def build_roofs(m, lean=False):
    wf = {} if lean else dict(fascia_slot='white_smooth', soffit_slot='white_smooth')
    with m.part('roofs'):
        sl = ROOF
        # north block: long range with a flat deck at 20 m, wings hipped to 22 m, central pavilion gable to 24 m (lidar profiles)
        m.roof_hip(sl, rect_of(PN['Nmain']), EAVE - 0.1, profile=[(0, 0), (5.5, 5.0)], flat_top=True, overhang=0.35, **wf)
        m.roof_gable(sl, L(101.0, 16.3), 31.5, 22.45, 0, EAVE - 0.1, pitch=38.5, overhang=0.3, gable_overhang=0.25, gable_slot=BRICK, **({} if lean else dict(fascia_slot='white_smooth')))
        m.roof_hip(sl, rect_of(PN['Nwest']), EAVE - 0.1, pitch=37.7, overhang=0.35, **wf)
        m.roof_hip(sl, rect_of(PN['Neast']), EAVE - 0.1, pitch=37.7, overhang=0.35, **wf)
        m.roof_hip(sl, rect_of(PN['Nbump']), 13.3, pitch=38, overhang=0.3, **wf)
        m.roof_hip(sl, rect_of(PN['Smain']), EAVE - 0.1, pitch=41.0, overhang=0.35, **wf)
        m.roof_hip(sl, rect_of(PN['Swest']), EAVE - 0.1, pitch=37.7, overhang=0.35, **wf)

def build_flat_roofs(m):
    with m.part('low roofs'):
        for nm in ('L1', 'L2'):
            p = PN[nm]; H = p.h; ring = rect_of(p)
            m.poly('roof_flat', [(q[0], H - 0.3, q[1]) for q in ring], normal=(0, 1, 0))
            m.sweep(LIME, rect_section(-0.12, 0.14, -0.02, 0.14), ring, closed=True, y=H)
        # three skylights over the long hall (lidar: lumps to 10.3 m, 4 x 6 m); dark red hipped metal roofs (u9)
        for (x, z, w, d) in ((92.4, 34.2, 4.2, 6.0), (101.5, 34.6, 4.2, 6.0), (112.6, 33.5, 4.2, 6.0)):
            cx, cz = L(x, z)
            m.box(LIME, cx - w / 2, 6.5, cz - d / 2, cx + w / 2, 7.1, cz + d / 2, bevel=0.03)
            m.roof_hip(ROOF, [(cx - w / 2, cz - d / 2), (cx + w / 2, cz - d / 2), (cx + w / 2, cz + d / 2), (cx - w / 2, cz + d / 2)], 7.05, pitch=32, overhang=0.15)

# ---------------------------------------------------------------- dormers (u1, u7, u9, u16: white, pilastered, pedimented, arched sash; peak 17.8 m from lidar)
def dormer_at(m, x, z, nrm, y_base):
    w = 2.0; yaw = math.degrees(math.atan2(nrm[0], nrm[1])); wh = 2.0
    op = window(w / 2, 1.0, 1.45, sill=y_base + 0.25, head='round', grid=(3, 4), reveal=0.2, frame=0.07, sash=0.035, frame_slot='white_smooth')
    m.dormer('white_smooth', ROOF, x, z, y_base, yaw, w=w, wall_h=wh, depth=1.5, pitch=36, op=op)
    with m.at((x, 0, z), yaw):
        m.sweep('white_smooth', rect_section(0.0, 0.10, 0, 0.12), [(-w / 2 - 0.12, y_base + wh, 0.0), (w / 2 + 0.12, y_base + wh, 0.0)], side=1)
        m.sweep('white_smooth', rect_section(0.0, 0.08, 0, 0.1), [(-w / 2 - 0.12, y_base + wh + 0.1, 0.0), (0, y_base + wh + 0.78, 0.0), (w / 2 + 0.12, y_base + wh + 0.1, 0.0)], up='perp', side=1)

def build_dormers(m, runs):
    n = 0
    with m.part('dormers'):
        for r in runs:
            p = r['part']
            if p.name not in ('Nmain', 'Nwest', 'Neast', 'Smain', 'Swest') or r['base'] > 0: continue
            a = r['p0']; Ln = r['u1'] - r['u0']; nrm = r['nrm']; t = r['tan']
            for u in bays(Ln, 4.0, 2.0):
                wp = a + t * u; inset = 1.0; pos = wp - nrm * inset
                if p.name == 'Nmain' and nrm[1] < -0.9 and 90.5 < wp[0] < 109.5: continue          # behind the pediment
                if p.name == 'Smain' and nrm[1] > 0.9 and 93.0 < wp[0] < 110.8: continue
                x, z = L(*pos); slope = 0.8 if p.name != 'Nmain' or abs(nrm[1]) < 0.9 else 0.9
                dormer_at(m, x, z, nrm, EAVE + inset * slope - 0.25); n += 1
    return n

# ---------------------------------------------------------------- chimneys: positions and tops from the lidar peaks
CHIMNEYS = [  # world x, z, top above site.y, long axis yaw
    (88.5, 11.6, 26.2, 0), (112.6, 11.2, 26.1, 0), (89.5, 21.5, 26.1, 0), (113.5, 21.5, 26.1, 0),
    (60.5, 10.5, 24.3, 90), (61.5, 24.5, 24.4, 90),
    (90.5, 91.0, 27.1, 0), (113.5, 89.5, 27.1, 0), (91.5, 80.5, 25.2, 0), (62.0, 78.0, 25.3, 90), (62.5, 93.5, 25.3, 90),
]
def build_chimneys(m):
    with m.part('chimneys'):
        for x, z, top, yaw in CHIMNEYS:
            cx, cz = L(x, z)
            if m.fine: m.chimney(BRICK, cx, cz, 13.0, top, w=2.2, d=1.4, yaw=yaw, cap_slot=LIME, flues=0)
            else:
                hx, hz = (1.0, 0.65) if yaw == 0 else (0.65, 1.0); m.box(BRICK, cx - hx, 13.0, cz - hz, cx + hx, top - 0.3, cz + hz, faces='xXzZ'); m.box(LIME, cx - hx - 0.15, top - 0.3, cz - hz - 0.15, cx + hx + 0.15, top, cz + hz + 0.15, faces='xXyYzZ')

# ---------------------------------------------------------------- cupolas (u1, u3, u6, u7, u9, u16)
def circle_pts(cx, cy, r, n=18):
    return [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]

def cupola(m, x, z, y0, body_h, style='arch', vane_h=3.3):
    cx, cz = L(x, z); k = body_h; sA, sB = 3.4, 2.7
    h0, hA, hc, hB, hd = 0.06 * k, 0.27 * k, 0.04 * k, 0.36 * k, 0.24 * k
    with m.part('cupola'):
        yA = y0 + h0
        m.box('white_smooth', cx - sA / 2 - 0.1, y0 - 2.0, cz - sA / 2 - 0.1, cx + sA / 2 + 0.1, yA, cz + sA / 2 + 0.1, bevel=0.03)          # base mould, sunk into the roof
        m.box('white_smooth', cx - sA / 2, yA, cz - sA / 2, cx + sA / 2, yA + hA, cz + sA / 2, bevel=0.02)                                  # clock stage
        for yaw in (0, 90, 180, 270):                                                                                                    # round clock faces
            with m.at((cx, 0, cz), yaw):
                yc = yA + hA * 0.52; zf = sA / 2 + 0.02
                m.poly('white_smooth', [(px, py, zf) for px, py in circle_pts(0, yc, 0.92, 20)], normal=(0, 0, 1))
                m.poly('slate_blue', [(px, py, zf + 0.012) for px, py in circle_pts(0, yc, 0.78, 20)], normal=(0, 0, 1))
                m.box('interior', -0.025, yc, zf + 0.02, 0.025, yc + 0.55, zf + 0.04); m.box('interior', 0.0, yc - 0.025, zf + 0.02, 0.42, yc + 0.025, zf + 0.04)
        yC = yA + hA
        m.box('white_smooth', cx - sA / 2 - 0.2, yC, cz - sA / 2 - 0.2, cx + sA / 2 + 0.2, yC + hc, cz + sA / 2 + 0.2, bevel=0.04)         # cornice
        yB = yC + hc
        m.box('interior', cx - sB / 2 + 0.35, yB, cz - sB / 2 + 0.35, cx + sB / 2 - 0.35, yB + hB, cz + sB / 2 - 0.35)                    # dark hollow core seen through the openings (the box was solid: openings showed white)
        for sx in (-1, 1):
            for sz in (-1, 1): m.box('white_smooth', cx + sx * (sB / 2 - 0.14) - 0.14, yB, cz + sz * (sB / 2 - 0.14) - 0.14, cx + sx * (sB / 2 - 0.14) + 0.14, yB + hB, cz + sz * (sB / 2 - 0.14) + 0.14, bevel=0.04)   # corner posts
        if style == 'arch': m.lathe('bronze', [(0.0, yB + hB * 0.62), (0.12, yB + hB * 0.6), (0.3, yB + hB * 0.35), (0.38, yB + hB * 0.22), (0.4, yB + hB * 0.2), (0.0, yB + hB * 0.2)], centre=(cx, 0, cz), segs=m.q(10))   # the bell seen in the arches (photo, north cupola)
        for yaw in (0, 90, 180, 270):                                                                                                    # openings on the four faces
            with m.at((cx, 0, cz), yaw):
                ww = 1.45; hh = hB * 0.72; w2 = (sB - 0.56) / 2
                op = (Op(w2, ww, hh, sill=yB + 0.3, head='round', fill='window', grid=(1, 1), reveal=0.14, frame=0.05, sash=0.03, glass_slot='interior', frame_slot='white_smooth') if style == 'arch'
                      else Op(w2, 1.15, hh, sill=yB + 0.3, head='rect', fill='window', grid=(3, 5), reveal=0.12, frame=0.04, sash=0.03, glass_slot='glass', frame_slot='white_smooth'))
                m.wall('white_smooth', (-sB / 2 + 0.28, sB / 2 + 0.01), (sB / 2 - 0.28, sB / 2 + 0.01), yB, yB + hB, 0.2, [op], top=False, ends=False)
        yD0 = yB + hB
        m.box('white_smooth', cx - sB / 2 - 0.22, yD0, cz - sB / 2 - 0.22, cx + sB / 2 + 0.22, yD0 + hc, cz + sB / 2 + 0.22, bevel=0.04)
        yd = yD0 + hc; h = hd
        prof = [(1.5, yd), (1.47, yd + 0.1 * h), (1.3, yd + 0.38 * h), (0.96, yd + 0.62 * h), (0.6, yd + 0.8 * h), (0.3, yd + 0.92 * h), (0.16, yd + 0.97 * h), (0.0, yd + h)]
        m.lathe(ROOF, prof, centre=(cx, 0, cz), segs=m.q(16))
        m.lathe('bronze', [(0.0, yd + h - 0.02), (0.14, yd + h - 0.02), (0.2, yd + h + 0.1), (0.14, yd + h + 0.22), (0.0, yd + h + 0.26)], centre=(cx, 0, cz), segs=m.q(10))
        ytop = y0 + body_h + vane_h; y1 = yd + h + 0.24
        m.beam('bronze', (cx, y1, cz), (cx, ytop, cz), 0.06, 0.06)
        yv = y1 + (ytop - y1) * 0.55
        m.beam('bronze', (cx - 1.0, yv, cz), (cx + 1.0, yv, cz), 0.04, 0.04)                                       # cross arm
        m.box('bronze', cx - 1.0, yv + 0.1, cz - 0.015, cx - 0.1, yv + 0.5, cz + 0.015)                            # banner
        m.tri('bronze', (cx + 1.0, yv + 0.1, cz), (cx + 1.0, yv - 0.1, cz), (cx + 1.4, yv, cz), normal=(0, 0, 1))
        m.tri('bronze', (cx + 1.0, yv + 0.1, cz), (cx + 1.4, yv, cz), (cx + 1.0, yv - 0.1, cz), normal=(0, 0, -1))

# ---------------------------------------------------------------- Green Street front: pediment and portico (u1, u7, u13)
def build_north_front(m, run):
    (cx, cz), yaw = place(run, XN); W = 14.7; y0 = 13.95; rise = 4.3
    with m.part('pediment'), m.at((cx, 0, cz), yaw):                       # local +z points out of the wall; wall face at z = 0
        m.poly('white_smooth', [(-W / 2, y0, 0.12), (W / 2, y0, 0.12), (0, y0 + rise, 0.12)], normal=(0, 0, 1))
        m.sweep('white_smooth', CORNICE_S, [(-W / 2 - 0.15, y0 + 0.02, 0.12), (0, y0 + rise + 0.02, 0.12), (W / 2 + 0.15, y0 + 0.02, 0.12)], up='perp', side=1)
        for xx in (np.arange(-W / 2 + 0.2, W / 2, 0.34) if m.fine else []): m.box('white_smooth', xx, y0 + 0.02, 0.12, xx + 0.17, y0 + 0.24, 0.34)            # dentil band
        yc = y0 + 1.55                                                         # round window with a carved scrolled surround (photo Illini_Union_University_of_Illinois_front: wheel window, ringed cartouche)
        ring = lambda r0, r1, z, n=24: m.poly('white_smooth', [(px, py, z) for px, py in circle_pts(0, yc, r1, n)], holes=[[(px, py, z) for px, py in circle_pts(0, yc, r0, n)][::-1]], normal=(0, 0, 1))
        ring(0.62, 0.82, 0.20); ring(1.12, 1.30, 0.17)                          # sash ring, outer cartouche ring
        for q in (range(8) if m.fine else []):                                 # eight lobes between the rings
            a_ = q * math.pi / 4 + math.pi / 8; m.box('white_smooth', 0.97 * math.cos(a_) - 0.17, yc + 0.97 * math.sin(a_) - 0.17, 0.13, 0.97 * math.cos(a_) + 0.17, yc + 0.97 * math.sin(a_) + 0.17, 0.24, bevel=0.05)
        for q in (range(4) if m.fine else []):                                 # scroll tips top, bottom, sides
            a_ = q * math.pi / 2; m.box('white_smooth', 1.42 * math.cos(a_) - 0.2, yc + 1.42 * math.sin(a_) - 0.2, 0.12, 1.42 * math.cos(a_) + 0.2, yc + 1.42 * math.sin(a_) + 0.2, 0.22, bevel=0.07)
        m.poly('glass', [(px, py, 0.05) for px, py in circle_pts(0, yc, 0.62, 20)], normal=(0, 0, 1))
        for q in (range(4) if m.fine else range(2)):                           # wheel muntins
            a_ = q * math.pi / 4; m.beam('white_smooth', (-0.62 * math.cos(a_), yc - 0.62 * math.sin(a_), 0.1), (0.62 * math.cos(a_), yc + 0.62 * math.sin(a_), 0.1), 0.05, 0.05)
        m.box('white_smooth', -0.1, yc - 0.1, 0.08, 0.1, yc + 0.1, 0.16, bevel=0.03)
    with m.part('portico'), m.at((cx, 0, cz), yaw):
        Dp = 5.3; y_col = 4.5; Wp = W; g_ = min(gy(XN + a_, 5 - Dp - 1.6) for a_ in (-6, 0, 6)); y_fl = PFL; nst = max(1, math.ceil((y_fl - g_) / .165) - 1); rs = (y_fl - g_) / (nst + 1)
        m.box(LIME, -Wp / 2, -0.5, -1.2, Wp / 2, y_fl, Dp, bevel=0.02)
        for i in range(nst):                                                    # steps across the whole front, as many as the live ground asks for
            m.box(LIME, -Wp / 2 - 0.15 * (i + 1), g_ - .6, Dp + 0.38 * i, Wp / 2 + 0.15 * (i + 1), y_fl - rs * (i + 1), Dp + 0.38 * (i + 1), bevel=0.012)
        for sx in (-1, 1): m.box(LIME, sx * (Wp / 2 + 0.7) - 0.3, -0.5, Dp - 0.1, sx * (Wp / 2 + 0.7) + 0.3, y_fl + 0.5, Dp + 1.8, bevel=0.03)
        for x in (-6.9, -5.7, -2.6, -1.4, 1.4, 2.6, 5.7, 6.9): m.column('white_smooth', x, Dp - 0.7, y_fl, y_col - y_fl, 0.31, order='tuscan', capital_slot='white_smooth', base_slot='white_smooth', segs=m.q(16))
        for x in (-6.9, -2.0, 2.0, 6.9): m.column('white_smooth', x, 2.5, y_fl, y_col - y_fl, 0.31, order='tuscan', segs=m.q(12))
        for sx in (-1, 1): m.box('white_smooth', sx * (Wp / 2 - 0.2) - 0.25, y_fl, 0.0, sx * (Wp / 2 - 0.2) + 0.25, y_col, 0.3, bevel=0.01)             # end pilasters against the wall
        m.box('white_smooth', -Wp / 2 - 0.1, y_col, 0.0, Wp / 2 + 0.1, y_col + 0.38, Dp, bevel=0.015)                                                      # architrave
        m.box('white_smooth', -Wp / 2 - 0.05, y_col + 0.38, 0.0, Wp / 2 + 0.05, y_col + 0.74, Dp - 0.05, bevel=0.01)                                       # frieze
        m.sweep('white_smooth', [(0, 0), (0.18, 0), (0.18, 0.1), (0.36, 0.18), (0.5, 0.3), (0.5, 0.42), (0.0, 0.46)], [(-Wp / 2 - 0.05, 0.0), (-Wp / 2 - 0.05, Dp), (Wp / 2 + 0.05, Dp), (Wp / 2 + 0.05, 0.0)], y=y_col + 0.74, side=-1)
        m.box('white_smooth', -Wp / 2 - 0.05, y_col + 1.0, 0.0, Wp / 2 + 0.05, y_col + 1.06, Dp, bevel=0.01)                                              # deck
        yb = y_col + 1.06
        path = [(-Wp / 2 - 0.35, 0.0), (-Wp / 2 - 0.35, Dp + 0.35), (Wp / 2 + 0.35, Dp + 0.35), (Wp / 2 + 0.35, 0.0)]
        m.sweep('white_smooth', rect_section(-0.09, 0.09, 0, 0.12), path, y=yb, side=1); m.sweep('white_smooth', rect_section(-0.12, 0.12, 0, 0.1), path, y=yb + 0.85, side=1)
        m.sweep('white_smooth', rect_section(-0.03, 0.03, 0, 0.05), path, y=yb + 0.2, side=1)
        # white ironwork (photo: round roundels in a lattice of crossed bars, posts between): one panel part, stamped along the three sides
        pn = Model('rail', lod=m.lod); cx_, cy_ = 0.5, 0.52; NR = 14 if m.fine else 8
        pn.poly('white_smooth', [(cx_ + 0.2 * math.cos(2 * math.pi * i / NR), cy_ + 0.2 * math.sin(2 * math.pi * i / NR), 0.0) for i in range(NR)], holes=[[(cx_ + 0.15 * math.cos(2 * math.pi * i / NR), cy_ + 0.15 * math.sin(2 * math.pi * i / NR), 0.0) for i in range(NR)][::-1]], normal=(0, 0, 1))
        pn.poly('white_smooth', [(cx_ + 0.2 * math.cos(2 * math.pi * i / NR), cy_ + 0.2 * math.sin(2 * math.pi * i / NR), 0.0) for i in range(NR)], holes=[[(cx_ + 0.15 * math.cos(2 * math.pi * i / NR), cy_ + 0.15 * math.sin(2 * math.pi * i / NR), 0.0) for i in range(NR)][::-1]], normal=(0, 0, -1))
        for (x0_, x1_) in (((0.0, 0.3), (0.7, 1.0)) if m.fine else ()):
            pn.beam('white_smooth', (x0_, 0.1, 0), (x1_, 0.84, 0), 0.025, 0.025); pn.beam('white_smooth', (x0_, 0.84, 0), (x1_, 0.1, 0), 0.025, 0.025)
        pn.box('white_smooth', 0.0, 0.1, -0.03, 0.05, 0.85, 0.03)
        pts_ = []
        for (ax_, az_), (bx_, bz_) in zip(path[:-1], path[1:]):
            Lq = math.hypot(bx_ - ax_, bz_ - az_); kq = max(1, int(round(Lq / 1.0))); dx_, dz_ = (bx_ - ax_) / Lq, (bz_ - az_) / Lq
            yaw_ = math.degrees(math.atan2(-dz_, dx_))
            for i in range(kq):
                f0 = i * Lq / kq; sc_ = Lq / kq
                pts_.append((ax_ + dx_ * f0, yb + 0.1, az_ + dz_ * f0, yaw_, sc_))
        for (px_, py_, pz_, yw_, sc_) in pts_: m.add(pn, at=(px_, py_, pz_), yaw=yw_, scale=(sc_ if abs(sc_ - 1) > 1e-6 else 1.0))
        for xx in (-4.15, 0.0, 4.15):                                                                                                                    # hanging lanterns at the doors
            m.box('bronze', xx - 0.14, 3.2, 1.2 - 0.14, xx + 0.14, 3.7, 1.2 + 0.14, bevel=0.02); m.box('lamp', xx - 0.1, 3.3, 1.2 - 0.1, xx + 0.1, 3.6, 1.2 + 0.1)
            m.beam('bronze', (xx, 3.7, 1.2), (xx, y_col, 1.2), 0.03, 0.03)

# ---------------------------------------------------------------- Quad front: glazed bay between square white piers, balcony above (u3, u6)
def build_south_front(m, run):
    (cx, cz), yaw = place(run, XS); off = PN['Smain'].off; W = 12.6; y_b = FLOOR['belt'][0] + off + 0.55
    with m.part('quad bay'), m.at((cx, 0, cz), yaw):
        for x in np.linspace(-W / 2 + 0.2, W / 2 - 0.2, 9): m.box('white_smooth', x - 0.17, -0.1 + off, 0.0, x + 0.17, y_b - 0.35, 0.55, bevel=0.012)
        m.box('white_smooth', -W / 2 - 0.15, y_b - 0.35, 0.0, W / 2 + 0.15, y_b, 1.1, bevel=0.015)
        m.sweep('white_smooth', [(0, 0), (0.14, 0), (0.14, 0.08), (0.3, 0.16), (0.3, 0.3), (0, 0.32)], [(-W / 2 - 0.15, 1.1), (W / 2 + 0.15, 1.1)], y=y_b, side=1)
        # terrace (Quad photographs: paved platform across the glazed bay with a low white rail along its edge and steps in the middle)
        TW, TD, TT = 16.5, 5.2, off + 0.35; g_ = min(gy(XS + a_, 95 + TD + 1.4) for a_ in (-3, 0, 3)); nq = max(1, math.ceil((TT - g_) / .17)); rq = (TT - g_) / nq
        m.box(LIME, -TW, -0.5, 0.0, TW, TT, TD, bevel=0.02)
        for i in range(nq - 1): m.box(LIME, -3.4, g_ - .6, TD + 0.4 * i, 3.4, TT - rq * (i + 1), TD + 0.4 * (i + 1), bevel=0.012)
        rail = [(-TW + 0.1, 0.4), (-TW + 0.1, TD - 0.1), (-3.6, TD - 0.1)], [(3.6, TD - 0.1), (TW - 0.1, TD - 0.1), (TW - 0.1, 0.4)]
        for path_ in rail:
            m.sweep('white_smooth', rect_section(-0.025, 0.025, 0, 0.05), path_, y=TT + 0.9, side=1); m.sweep('white_smooth', rect_section(-0.02, 0.02, 0, 0.04), path_, y=TT + 0.45, side=1)
            for (ax_, az_), (bx_, bz_) in zip(path_[:-1], path_[1:]):
                kq = max(1, int(math.hypot(bx_ - ax_, bz_ - az_) / 1.6))
                for i in range(kq + 1): f_ = i / kq; m.box('white_smooth', ax_ + (bx_ - ax_) * f_ - 0.025, TT, az_ + (bz_ - az_) * f_ - 0.025, ax_ + (bx_ - ax_) * f_ + 0.025, TT + 0.9, az_ + (bz_ - az_) * f_ + 0.025)
        yb = y_b + 0.3; path = [(-W / 2 - 0.1, 1.05), (W / 2 + 0.1, 1.05)]
        m.sweep('white_smooth', rect_section(-0.09, 0.09, 0, 0.12), path, y=yb, side=1); m.sweep('white_smooth', rect_section(-0.12, 0.12, 0, 0.1), path, y=yb + 0.85, side=1)
        bal = Model('bal', lod=m.lod); bal.box('white_smooth', -0.03, 0.12, -0.03, 0.03, 0.85, 0.03)
        m.array(bal, [(xx, yb, 1.05) for xx in np.arange(-W / 2, W / 2 + 0.01, 0.2 if m.fine else 0.4)])

# ---------------------------------------------------------------- the west court: fountain, hedges (u2, u4, u9)
def build_court(m):
    cx, cz = L(66.5, 51.0)
    with m.part('court'):
        m.lathe(LIME, [(0.0, -0.3), (2.7, -0.3), (2.7, 0.0), (2.55, 0.5), (2.35, 0.5), (2.35, 0.0), (0.0, 0.0)], centre=(cx, 0, cz), segs=m.q(24))
        m.lathe('bronze', [(0.0, 0.0), (0.5, 0.0), (0.4, 0.5), (0.3, 1.2), (0.7, 1.6), (0.9, 1.7), (0.6, 1.9), (0.3, 2.2), (0.0, 2.3)], centre=(cx, 0, cz), segs=m.q(14))
        m.lathe('bronze', [(0.0, 2.3), (0.25, 2.3), (0.22, 3.2), (0.1, 3.5), (0.0, 3.55)], centre=(cx, 0, cz), segs=m.q(10))
        for ang in (0, 120, 240):
            a = math.radians(ang); m.lathe('bronze', [(0.0, 0.6), (0.28, 0.6), (0.24, 0.85), (0.0, 0.9)], centre=(cx + 1.6 * math.cos(a), 0, cz + 1.6 * math.sin(a)), segs=m.q(8))
        for (x0, z0, x1, z1) in ((60.0, 43.0, 63.6, 44.4), (69.4, 43.0, 73.4, 44.4), (60.0, 57.6, 64.0, 59.0), (69.0, 57.6, 73.4, 59.0)):
            a, b = L(x0, z0), L(x1, z1); m.box('paint_green', a[0], 0.0, a[1], b[0], 0.9, b[1], bevel=0.25)


# ---------------------------------------------------------------- middle level, built by hand (simplifying the near model dropped every window: blank walls from 60 m)
def decal(m, a, t, n, u, w, h, sill, slot, d, head='rect', inset=0.0):
    """Flat polygon on a wall plane: a (model xz of run start), t unit tangent, n outward normal, u centre along the wall, w x h from `sill`, pushed out by d. Round head = half circle on top."""
    w2 = w / 2 - inset; y0 = sill + inset; y1 = sill + h - inset
    if head == 'round':
        ys = y1 - w2; pts = [(u - w2, y0), (u + w2, y0)] + [(u + w2 * math.cos(math.pi * k / 6), ys + w2 * math.sin(math.pi * k / 6)) for k in range(0, 7)]
    elif head == 'circle':
        pts = [(u + (w / 2 - inset) * math.cos(2 * math.pi * k / 10), sill + h / 2 + (h / 2 - inset) * math.sin(2 * math.pi * k / 10)) for k in range(10)]
    else:
        pts = [(u - w2, y0), (u + w2, y0), (u + w2, y1), (u - w2, y1)]
    m.poly(slot, [(a[0] + t[0] * uu + n[0] * d, vv, a[1] + t[1] * uu + n[1] * d) for uu, vv in pts], normal=(n[0], 0, n[1]))

def mid_windows(m, r, ops):
    a = np.array(L(*r['p0'])); t = unit(np.array(r['tan'])); n = np.array(r['nrm'])
    for o in ops:
        door_ = o.fill == 'door'
        decal(m, a, t, n, o.u, o.w + 0.3, o.h + 0.3, o.sill, 'white_smooth', 0.03, o.head)                              # white frame
        decal(m, a, t, n, o.u, o.w, o.h, o.sill, 'white_smooth' if door_ else 'glass', 0.06, o.head, inset=0.0)
        if o.head == 'circle' or o.w < 0.9: continue
        cols, rows = o.grid
        for k in range(1, 2 if cols < 4 else 3): decal(m, a, t, n, o.u - o.w / 2 + o.w * k / (2 if cols < 4 else 3), 0.07, o.h - 0.1, o.sill + 0.05, 'white_smooth', 0.09)
        for k in range(1, 3): decal(m, a, t, n, o.u, o.w - 0.1, 0.07, o.sill + o.h * k / 3 - 0.035, 'white_smooth', 0.09)

def mid_dormer(m, x, z, nrm, y_base):
    w = 2.0; yaw = math.degrees(math.atan2(nrm[0], nrm[1])); wh = 2.0; rise = (w / 2 + 0.15) * math.tan(math.radians(36)); y1 = y_base + wh
    with m.at((x, 0, z), yaw):
        m.box('white_smooth', -w / 2, y_base, -0.1, w / 2, y1, 0.2, faces='xXzZ')
        m.tri('white_smooth', (-w / 2, y1, 0.2), (w / 2, y1, 0.2), (0, y1 + rise - 0.12, 0.2), normal=(0, 0, 1))
        for side in (-1, 1): m.poly(ROOF, [(side * (w / 2 + 0.15), y1, 0.2), (side * (w / 2 + 0.15), y1, -1.5), (0, y1 + rise, -1.5), (0, y1 + rise, 0.2)], normal=(0, 0.8, side * 0.6))
        m.poly('glass', [(-0.45 + 0.9 * k / 2, y_base + 0.3, 0.215) for k in range(3)] + [(0.45 * math.cos(math.pi * k / 4), y_base + 1.0 + 0.45 * math.sin(math.pi * k / 4), 0.215) for k in range(0, 5)], normal=(0, 0, 1))

def build_mid():
    m = Model('union-mid', lod=1, seed=3)
    runs = []
    for p in PARTS: runs += run_pieces(p)
    for r in runs:
        p = r['part']; a = L(*r['p0']); b = L(*r['p1']); Ln = r['u1'] - r['u0']
        ops = [o for o in ops_for(r) if not (o.u - o.w / 2 < 0.35 or o.u + o.w / 2 > Ln - 0.35)]
        y0 = r['base'] if r['base'] > 0 else min(-0.9, foot(r))
        with m.part('walls'): m.wall(BRICK, a, b, y0, p.h, 0.55, [], top=False, ends=False)
        with m.part('mouldings'):
            if r['base'] == 0:
                m.sweep(LIME, WATER, ext_path(r, 0.1), y=p.off)
                if p.name not in ('L1', 'L2'): m.sweep(LIME, BELT, ext_path(r, 0.1), y=FLOOR['belt'][0] + p.off)
            if p.name not in ('L1', 'L2'): m.sweep('white_smooth', CORNICE_S, ext_path(r, 0.45), y=p.h - 1.05, side=1)
        with m.part('windows'): mid_windows(m, r, ops)
    build_roofs(m, lean=True); build_flat_roofs(m)
    with m.part('dormers'):
        for r in runs:
            p = r['part']
            if p.name not in ('Nmain', 'Nwest', 'Neast', 'Smain', 'Swest') or r['base'] > 0: continue
            a = r['p0']; Ln = r['u1'] - r['u0']; nrm = r['nrm']; t = r['tan']
            for u in bays(Ln, 4.0, 2.0):
                wp = a + t * u; pos = wp - nrm * 1.0
                if p.name == 'Nmain' and nrm[1] < -0.9 and 90.5 < wp[0] < 109.5: continue
                if p.name == 'Smain' and nrm[1] > 0.9 and 93.0 < wp[0] < 110.8: continue
                x, z = L(*pos); slope = 0.8 if p.name != 'Nmain' or abs(nrm[1]) < 0.9 else 0.9
                mid_dormer(m, x, z, nrm, EAVE + 1.0 * slope - 0.25)
    build_chimneys(m)
    cupola(m, 100.5, 16.4, 23.9, 5.0, 'arch'); cupola(m, XS, 85.2, 24.9, 7.1, 'sash')
    nrun = [r for r in runs if r['part'].name == 'Nmain' and r['nrm'][1] < -0.9 and r['u1'] - r['u0'] > 40][0]; srun = [r for r in runs if r['part'].name == 'Smain' and r['nrm'][1] > 0.9][0]
    build_north_front(m, nrun); build_south_front(m, srun); build_court(m)
    subdivide(m, 6.0, max_tris=19500); bake_ao(m, strength=0.5, max_edge=0)
    return m

# ---------------------------------------------------------------- far level, built by hand (simplifying the near model tore the walls apart)
def build_far():
    """Clean solid masses: brick prisms, white cornice band, the same roofs, chimneys, cupolas and the north portico. Windows are not drawn (3,000 triangles)."""
    f = Model('union-far', lod=2, seed=3)
    with f.part('masses'):
        for p in PARTS:
            ring = rect_of(p); f.prism(BRICK, ring, -4.0, p.h, cap_top=False, cap_bottom=False)
            if p.name in ('L1', 'L2'): continue
            f.sweep('white_smooth', rect_section(0.0, 0.6, 0, 0.9), [(q[0], q[1]) for q in ring], closed=True, y=p.h - 0.9, side=1, caps=False)
    build_roofs(f, lean=True)
    with f.part('low roofs'):
        for nm in ('L1', 'L2'):
            p = PN[nm]; f.poly('roof_flat', [(q[0], p.h, q[1]) for q in rect_of(p)], normal=(0, 1, 0))
    with f.part('chimneys'):
        for x, z, top, yaw in CHIMNEYS:
            cx, cz = L(x, z); f.box(BRICK, cx - (1.1 if yaw == 0 else 0.7), 13.0, cz - (0.7 if yaw == 0 else 1.1), cx + (1.1 if yaw == 0 else 0.7), top, cz + (0.7 if yaw == 0 else 1.1), faces='xXyYzZ')
    for (x, z, y0, bh, vh) in ((100.5, 16.4, 23.9, 5.0, 3.3), (XS, 85.2, 24.9, 7.1, 3.3)):
        cx, cz = L(x, z)
        with f.part('cupola'):
            f.box('white_smooth', cx - 1.5, y0, cz - 1.5, cx + 1.5, y0 + 0.8 * bh, cz + 1.5)
            f.lathe(ROOF, [(1.5, y0 + 0.8 * bh), (1.0, y0 + 0.9 * bh), (0.3, y0 + 1.02 * bh), (0.0, y0 + 1.1 * bh)], centre=(cx, 0, cz), segs=6)
            f.beam('bronze', (cx, y0 + 1.1 * bh, cz), (cx, y0 + bh + vh, cz), 0.1, 0.1)
    run = [r for p in PARTS if p.name == 'Nmain' for r in run_pieces(p) if r['nrm'][1] < -0.9 and r['u1'] - r['u0'] > 40][0]
    (cx, cz), yaw = place(run, XN)
    with f.part('pediment'), f.at((cx, 0, cz), yaw):
        W = 14.7; f.poly('white_smooth', [(-W / 2, 13.95, 0.12), (W / 2, 13.95, 0.12), (0, 18.25, 0.12)], normal=(0, 0, 1))
        f.box('white_smooth', -W / 2 - 0.1, 4.5, 0.0, W / 2 + 0.1, 6.0, 5.3, faces='xXyYzZ'); f.box(LIME, -W / 2, -0.5, 0.0, W / 2, 0.55, 5.3, faces='XxyYzZ')
        for x in (-6.9, -2.0, 2.0, 6.9): f.box('white_smooth', x - 0.35, 0.5, 4.4, x + 0.35, 4.5, 5.0, faces='xXzZ')
    run = [r for p in PARTS if p.name == 'Smain' for r in run_pieces(p) if r['nrm'][1] > 0.9][0]
    (cx, cz), yaw = place(run, XS)
    with f.part('quad bay'), f.at((cx, 0, cz), yaw):
        f.box('glass', -5.8, 0.9, 0.0, 5.8, 5.4, 0.2, faces='zZ'); f.box('white_smooth', -6.3, 5.4, 0.0, 6.3, 6.2, 0.55, faces='xXyzZ')
        for sx in (-1, 1): f.box('white_smooth', sx * 6.05 - 0.25, 0.0, 0.0, sx * 6.05 + 0.25, 5.4, 0.55, faces='xXzZ')
        f.box(LIME, -17, -0.5, 0.0, 17, 0.35, 5.5, faces='XxyYzZ')
    subdivide(f, 6.0, max_tris=2900); bake_ao(f, strength=0.35, max_edge=0)
    return f

# ---------------------------------------------------------------- assemble
def assemble(lod=0, seed=3):
    m = Model('union', lod=lod, seed=seed)
    runs = []
    for p in PARTS: runs += run_pieces(p)
    nrun = srun = None
    for r in runs:
        p = r['part']; a = L(*r['p0']); b = L(*r['p1']); y_top = p.h; Ln = r['u1'] - r['u0']
        if p.name == 'Nmain' and r['nrm'][1] < -0.9 and Ln > 40: nrun = r
        if p.name == 'Smain' and r['nrm'][1] > 0.9: srun = r
        ops = [o for o in ops_for(r) if not (o.u - o.w / 2 < 0.35 or o.u + o.w / 2 > Ln - 0.35)]
        y0 = r['base'] if r['base'] > 0 else min(-0.9, foot(r))
        with m.part('wall ' + p.name):
            F = m.wall(BRICK, a, b, y0, y_top, 0.55, ops, top=False, ends=False)
        off = p.off
        with m.part('mouldings'):
            if r['base'] == 0:
                m.sweep(LIME, WATER, ext_path(r, 0.1), y=off)
                if p.name not in ('L1', 'L2'): m.sweep(LIME, BELT, ext_path(r, 0.1), y=FLOOR['belt'][0] + off)
            if p.name not in ('L1', 'L2'): m.sweep('white_smooth', CORNICE, ext_path(r, 0.45), y=y_top - 1.05, side=1)
        if m.fine:
            with m.part('flat arches'):
                for o in ops:
                    if o.w > 2 or o.sill < .5 or not (o.fill == 'window' or (o.fill == 'door' and o.head == 'round' and not o.surround)): continue
                    v1 = o.sill + o.h; u = o.u
                    if o.head == 'rect' and v1 < p.h - 2.6 and p.name not in ('L1', 'L2'):
                        n_ = 5; w0, w1 = o.w / 2 + .02, o.w / 2 + .17                                       # five gauged bricks a side, leaning outward
                        for sd in (-1, 1):
                            for k in range(n_):
                                f0, f1 = .13 / w0 + (1 - .13 / w0) * k / n_, .13 / w0 + (1 - .13 / w0) * (k + 1) / n_ - .02
                                q = [(u + sd * w0 * f0, v1 + .01), (u + sd * w0 * f1, v1 + .01), (u + sd * w1 * f1, v1 + .36), (u + sd * w1 * f0, v1 + .36)]
                                m.relief(BRICK, F, q if sd > 0 else q[::-1], .022)
                        m.relief(LIME, F, [(u - .1, v1 - .02), (u + .1, v1 - .02), (u + .16, v1 + .44), (u - .16, v1 + .44)], .07)
                    elif o.head == 'round':
                        dr = o.fill == 'door'; R0 = o.w / 2 + (.24 if dr else .02); vs = v1 - o.w / 2
                        if dr:                                                                              # white surround, glazed leaves, fanlight with six rays (front photograph)
                            arc = lambda R, n=18: [(u + R * math.cos(math.pi * k / n), vs + R * math.sin(math.pi * k / n)) for k in range(n + 1)]
                            W_ = 'white_smooth'; r1, r2 = o.w / 2 + .005, o.w / 2 + .22
                            for k in range(18): a_, b_ = arc(r1)[k:k + 2]; c_, d_ = arc(r2)[k:k + 2]; m.relief(W_, F, [a_, c_, d_, b_], .06)
                            for sd in (-1, 1): x0_, x1_ = sorted((u + sd * r1, u + sd * r2)); m.relief(W_, F, [(x0_, o.sill), (x1_, o.sill), (x1_, vs), (x0_, vs)], .06)
                            m.relief(W_, F, [(u - .1, vs + r1), (u + .1, vs + r1), (u + .15, vs + r2 + .16), (u - .15, vs + r2 + .16)], .11)
                            m.relief(W_, F, [(u - o.w / 2, vs - .06), (u + o.w / 2, vs - .06), (u + o.w / 2, vs + .06), (u - o.w / 2, vs + .06)], .1, d0=.36)
                            for k in range(1, 7):
                                an = math.pi * k / 7; tx, ty = math.cos(an), math.sin(an); q_ = [(u + tx * .26 + ty * .016, vs + ty * .26 - tx * .016), (u + tx * (r1 - .01) + ty * .016, vs + ty * (r1 - .01) - tx * .016), (u + tx * (r1 - .01) - ty * .016, vs + ty * (r1 - .01) + tx * .016), (u + tx * .26 - ty * .016, vs + ty * .26 + tx * .016)]
                                m.relief(W_, F, q_, .05, d0=.39)
                            m.relief(W_, F, [*arc(.27)], .06, d0=.39)
                            for sd in (-1, 1):
                                xa, xb = sorted((u + sd * .13, u + sd * (o.w / 2 - .14))); y0_ = o.sill + (vs - o.sill) * .42; y1_ = vs - .2
                                for i_ in range(2):
                                    for j_ in range(3):
                                        gx, gy_ = (xb - xa) / 2, (y1_ - y0_) / 3; m.relief('glass', F, [(xa + i_ * gx + .012, y0_ + j_ * gy_ + .012), (xa + (i_ + 1) * gx - .012, y0_ + j_ * gy_ + .012), (xa + (i_ + 1) * gx - .012, y0_ + (j_ + 1) * gy_ - .012), (xa + i_ * gx + .012, y0_ + (j_ + 1) * gy_ - .012)], .012, d0=.27)
                                m.relief('bronze', F, [(u + sd * .075 - .012, o.sill + .95), (u + sd * .075 + .012, o.sill + .95), (u + sd * .075 + .012, o.sill + 1.25), (u + sd * .075 - .012, o.sill + 1.25)], .05, d0=.27)
                        for k in range(13):
                            a0, a1 = math.pi * k / 13 + .012, math.pi * (k + 1) / 13 - .012; pt = lambda R, a_: (u + R * math.cos(a_), vs + R * math.sin(a_))
                            m.relief(LIME if k == 6 else BRICK, F, [pt(R0, a0), pt(R0 + (.42 if k == 6 else .3), a0), pt(R0 + (.42 if k == 6 else .3), a1), pt(R0, a1)], .07 if k == 6 else .025)
        with m.part('panels'):
            if p.name not in ('L1', 'L2', 'Nbump') and r['base'] == 0:
                for o in ops:
                    if abs(o.sill - (FLOOR['s3_sill'] + off)) < 0.01 and o.head == 'rect':
                        m.relief(LIME, F, [(o.u - 0.55, FLOOR['panel'][0] + off), (o.u + 0.55, FLOOR['panel'][0] + off), (o.u + 0.55, FLOOR['panel'][1] + off), (o.u - 0.55, FLOOR['panel'][1] + off)], 0.05)
    with m.part('rain pipes'):
        for r in runs:
            if r['base'] > 0 or r['part'].name in ('L1', 'L2', 'Nbump') or r['u1'] - r['u0'] < 9: continue
            for u in (.55, r['u1'] - r['u0'] - .55):
                w_ = r['p0'] + r['tan'] * u + r['nrm'] * .13; x_, z_ = L(*w_); g_ = gy(*w_); top_ = r['part'].h - 1.1
                m.lathe('white_smooth', [(.06, g_ + .02), (.06, top_ - .5), (.17, top_ - .35), (.17, top_ - .02), (0, top_ - .02)], centre=(x_, 0, z_), segs=8, crease=30)
                for y_ in np.arange(g_ + 1.2, top_ - 1, 2.4): m.lathe('white_smooth', [(.06, y_), (.085, y_), (.085, y_ + .08), (.06, y_ + .08)], centre=(x_, 0, z_), segs=8, crease=30)
    build_roofs(m); build_flat_roofs(m)
    nd = build_dormers(m, runs); build_chimneys(m)
    cupola(m, 100.5, 16.4, 23.9, 5.0, 'arch')
    cupola(m, XS, 85.2, 24.9, 7.1, 'sash')
    build_north_front(m, nrun); build_south_front(m, srun); build_court(m)
    m.note(f'{nd} dormers')
    for c in m.chunks:
        if c.slot == 'wood_white': c.slot = 'white_smooth'      # painted wood is smooth at this distance; the board texture drew clapboards on columns
    return m, runs

def tag_stats(m):
    from collections import Counter
    c = Counter()
    for ch in m.chunks: c[(ch.tag or '-')] += len(ch.T)
    return c.most_common(30)

def write_json():
    p = os.path.join(OUTDIR, 'union.json'); d = json.load(open(p)) if os.path.exists(p) else dict(SITE.info(), model='union.bin')
    d.update(skip=['Illini Union'], lod=[110, 360, 3500])
    d['hide'] = dict(d.get('hide', {}), names=['Illini Union'])
    d['flood'] = [dict(pos=[XN - AX, 1.0, -45.0 - AZ], aim=[XN - AX, 9.0, 5.05 - AZ], power=1.3, cone=38), dict(pos=[XS - AX, 1.0, 114.0 - AZ], aim=[XS - AX, 9.0, 95.3 - AZ], power=1.3, cone=38)]
    json.dump(d, open(p, 'w'), indent=1)

if __name__ == '__main__':
    m, runs = assemble()
    print('tris', m.tris(), m.notes); print(tag_stats(m))
    rep = check(m)
    print(preview(m, 'union'))
    if '--no-export' not in sys.argv:
        subdivide(m, 3.0, max_tris=165000); bake_ao(m, max_edge=0)
        lv = levels(m, mid=build_mid(), far=build_far(), bake=False)
        export('union', lv, info=SITE.info()); write_json()
        import subprocess; subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__), 'build_index.py')], check=True)
