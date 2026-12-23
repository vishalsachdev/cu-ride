"""Shared parts for the four brick buildings on and near the main quad (henry, gregory, harker, nathist).
One description builds every level: m.lod 0 near, 1 middle, 2 far, 3 shadow. Walls are stacked zones (stone base, brick, frieze) with true holes cut by shapely,
so an opening may cross zones. Windows are light on triangles: reveal, set-back pane, frame ring, glazing bars, sill, lintel or arched hood."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import *
from shapely.geometry import Polygon, box as sbox
from shapely.ops import unary_union

_H = {}
def live(site, x, z):
    """Height of the ground the app draws today (public/data/heights.cut, bilinear) at a point given relative to the anchor, minus the datum site.y. No ground height is typed in any of the four builders."""
    if not _H:
        import gzip
        b = gzip.open(os.path.join(ROOT, 'public', 'data', 'heights.cut')).read(); n = struct.unpack('<I', b[:4])[0]; j = json.loads(b[4:4 + n]); _H.update(j['m']); d, o, c = j['a']['h']; _H['g'] = np.frombuffer(b, '<' + d, c, 4 + n + o).reshape(_H['h'], _H['w']) / 100. + _H['base']
    m = _H; fx = (x + site.anchor[0] - m['x0']) / m['step']; fz = (z + site.anchor[1] - m['z0']) / m['step']; i, j = int(fx), int(fz); u, v = fx - i, fz - j; g = m['g']
    return float((g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v) - site.y
def foot(site, F, u, d): p = F.P(u, 0, -d); return live(site, p[0], p[2])
def risers(top, bottom, r=.17): return max(1, round((top - bottom) / r))
def lowest(site, R, d=.6): return min(foot(site, WallFrame(R[i], R[(i + 1) % len(R)]), np.linalg.norm(R[(i + 1) % len(R)] - R[i]) * t, d) for i in range(len(R)) for t in (.02, .5, .98)) - .7

class W:
    """Window, door or void. u centre along the wall, v0 bottom, w x h clear, head rect|seg|round|pointed|circle. hood=(slot,width,drop) arched band with legs, lintel=(slot,height,ext),
    sill=slot, key=slot keystone, brow=slot curved brick eyebrow, ring=(slot,width) flat surround. kind window|void|door|panel."""
    def __init__(s, u, v0, w, h, head='rect', rise=None, grid=(2, 2), rv=.2, frame='wood_white', fw=.07, bar=.035, hood=None, lintel=None, sill=None, key=None, brow=None, ring=None, kind='window', proud=.06, jamb=None, glass='glass', mull=None, bars=None):
        s.o = Op(u, w, h, sill=v0, head=head, rise=rise); s.__dict__.update({k: v for k, v in locals().items() if k != 's'}); s.v1 = v0 + s.o.h; s.h = s.o.h
    def out(s, m): return s.o.outline((10, 5, 4, 4)[m.lod])
def rowof(us, v0, w, h, **k): return [W(u, v0, w, h, **k) for u in us]

def slab(m, F, slot, u0, u1, v0, v1, pr, back=0.0, bottom=True):
    """Box on a wall: from `back` to `pr` metres proud, no rear face; the far level keeps the front only."""
    P = lambda u, v, d: F.P(u, v, -d)
    if m.lod >= 3: return
    m.poly(slot, [P(u0, v0, pr), P(u1, v0, pr), P(u1, v1, pr), P(u0, v1, pr)], normal=F.n)
    if m.lod >= 2: return
    m.poly(slot, [P(u0, v1, back), P(u1, v1, back), P(u1, v1, pr), P(u0, v1, pr)], normal=(0, 1, 0))
    if bottom: m.poly(slot, [P(u0, v0, back), P(u1, v0, back), P(u1, v0, pr), P(u0, v0, pr)], normal=(0, -1, 0))
    if m.lod == 1 and pr - back < .2: return
    m.poly(slot, [P(u0, v0, back), P(u0, v0, pr), P(u0, v1, pr), P(u0, v1, back)], normal=-F.t); m.poly(slot, [P(u1, v0, back), P(u1, v0, pr), P(u1, v1, pr), P(u1, v1, back)], normal=F.t)

def band(m, F, slot, inner, outer, pr, closed=False, back=0.0, inside=False):
    """Flat ribbon between two equal-length (u,v) paths standing pr proud: arch rings, hoods, frames. Outer edge gets sides, `inside` adds the inner sides."""
    if m.lod >= 3: return
    n = len(inner); P = lambda p, d: F.P(p[0], p[1], -d)
    for i in range(n if closed else n - 1):
        j = (i + 1) % n; a, b, c, d = inner[i], inner[j], outer[j], outer[i]
        m.poly(slot, [P(a, pr), P(b, pr), P(c, pr), P(d, pr)], normal=F.n)
        if m.lod == 0 or (m.lod == 1 and not inside and pr > .05):
            for (p, q), sg in (((d, c), 1), ((a, b), -1)):
                if sg < 0 and not inside: continue
                if sg > 0 and inside: continue
                e = np.subtract(q, p); nn = np.array([e[1], -e[0]]); mid = (np.add(a, b) - np.add(c, d)) * (1 if sg < 0 else -1)
                if m.lod == 0 or sg > 0:
                    w = F.t * mid[0] + np.array([0, mid[1], 0]); m.poly(slot, [P(p, back), P(q, back), P(q, pr), P(p, pr)], normal=w if sg > 0 else -(-w))

def _head(w, m, drop=0.0):
    """Path up the left leg, over the head, down the right leg (from `drop` below the springing)."""
    o = w.out(m); n = len(o)
    if w.head in ('round', 'seg', 'pointed'):
        arc = o[2:][::-1]                          # left springing .. crown .. right springing
        return np.vstack([[arc[0][0], arc[0][1] - drop], arc, [arc[-1][0], arc[-1][1] - drop]]) if drop > 0 else arc
    return np.array([[w.u - w.w / 2, w.v1], [w.u + w.w / 2, w.v1]])
def _grow(p, d):
    """Offset an open left-to-right path outward (up)."""
    p = np.asarray(p, float); out = []
    for i in range(len(p)):
        t = [unit(p[k + 1] - p[k]) for k in (i - 1, i) if 0 <= k < len(p) - 1]; ns = [np.array([-a[1], a[0]]) for a in t]; mm = unit(sum(ns)); out.append(p[i] + mm * d / max(float(mm @ ns[0]), .5))
    return np.array(out)

def draw(m, F, w, slot, pr):
    """Everything belonging to one opening. pr = how far the wall face stands proud here, slot = wall material there (used for the reveal)."""
    o = w.out(m); n = len(o); L = m.lod; lit = float(m.rng.random()); P = lambda u, v, d: F.P(u, v, d)
    if L >= 3 or w.kind == 'hole': return
    if L == 2:
        if w.kind != 'panel' and w.w * w.h > 2.2: m.poly(w.glass if w.kind == 'window' else 'interior' if 'interior' in getattr(m, 'okslots', ()) else w.glass, F.P(o[:, 0], o[:, 1], -(pr + .07)), normal=F.n, lit=lit)
    else:
        cu, cv = o.mean(0); rv = w.rv
        for i in range(n):
            a, b = o[i], o[(i + 1) % n]; q = [P(*a, -pr), P(*b, -pr), P(*b, rv), P(*a, rv)]
            m.poly(w.jamb or slot, q, normal=P(cu, cv, 0) - P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0))
        m.poly(w.glass, F.P(o[:, 0], o[:, 1], rv), normal=F.n, lit=lit)
        if w.frame:
            inn = kit._offset2(o, -w.fw); band(m, F, w.frame, inn, o, -rv + .06, closed=True, back=-rv, inside=True)
            if w.kind != 'void':
                spr = w.v1 - (w.o.rise or 0) if w.head != 'circle' else w.v1; bw = w.bar; d = -rv + .045
                def bar(u0, u1, v0, v1): m.poly(w.bars or w.frame, [P(u0, v0, -d), P(u1, v0, -d), P(u1, v1, -d), P(u0, v1, -d)], normal=F.n)
                c, r = w.grid; x0, x1 = w.u - w.w / 2 + w.fw, w.u + w.w / 2 - w.fw; mids = w.mull or []
                if L == 0 or w.w > 1.7:
                    for k in range(1, c):
                        uu = w.u - w.w / 2 + w.w * k / c; b2 = bw * (2.2 if k in mids else 1); bar(uu - b2 / 2, uu + b2 / 2, w.v0 + w.fw, w.o.top_at(uu) - w.fw)
                for k in range(1, r):
                    vv = w.v0 + (spr - w.v0) * k / r; b2 = bw * (1.9 if k == r // 2 or r == 2 else 1)
                    if L == 0 or k == r // 2: bar(x0, x1, vv - b2 / 2, vv + b2 / 2)
                if L == 0 and w.head == 'round' and w.w > 1.5: bar(x0, x1, spr - bw, spr + bw)
    if w.sill and L < 2: slab(m, F, w.sill, w.u - w.w / 2 - .12, w.u + w.w / 2 + .12, w.v0 - .17, w.v0, pr + .09, back=pr - .02 if pr else 0)
    if w.lintel and L < 2: s, hh, ex = w.lintel; slab(m, F, s, w.u - w.w / 2 - ex, w.u + w.w / 2 + ex, w.v1, w.v1 + hh, pr + (.03 if L < 2 else .08), back=pr)
    if w.hood:
        s, ww, drop = w.hood; p = _head(w, m, drop); band(m, F, s, p, _grow(p, ww), pr + (w.proud if L < 2 else .09), back=pr)
        if L == 0 and drop > 0:
            for sg in (-1, 1): slab(m, F, s, *sorted((w.u + sg * w.w / 2, w.u + sg * (w.w / 2 + ww + .07))), p[0][1] - .12, p[0][1] + .04, pr + w.proud + .03, back=pr)
    if w.ring and L < 2: s, ww = w.ring; band(m, F, s, o, kit._offset2(o, ww), pr + w.proud, closed=True, back=pr)
    if w.key and L < 2: slab(m, F, w.key, w.u - .13, w.u + .13, w.v1 - .02, w.v1 + .42, pr + .07, back=pr)
    if w.brow and L < 2:
        t = np.linspace(-1, 1, 7 if L == 0 else 3); hw = w.w / 2 + .3; c = np.array([[w.u + a * hw, w.v1 + .28 + .2 * (1 - a * a)] for a in t]); band(m, F, w.brow, c, c + [0, .22], pr + .16, back=pr)
        for a, b in zip(c[:-1], c[1:]): m.poly(w.brow, [P(*a, -pr), P(*b, -pr), P(*b, -pr - .16), P(*a, -pr - .16)], normal=(0, -1, 0))

def face(m, p0, p1, zones, ops=(), outline=None, ext=(0, 0)):
    """Wall from p0 to p1 (outside on the right). zones [(y0, y1, slot, proud)]; outline = (u,v) polygon to clip the wall to (gables); ext = +1 convex, -1 concave, 0 butt at each end
    so that proud zones meet round corners. Returns the WallFrame."""
    F = WallFrame(p0, p1); L = F.L; holes = unary_union([Polygon(w.out(m)) for w in ops if w.kind != 'panel']) if ops and m.lod < 2 else Polygon(); clip = Polygon(outline).buffer(0) if outline is not None else None
    for k, (y0, y1, slot, pr) in enumerate(zones):
        if m.lod == 3: pr = 0
        g = sbox(-ext[0] * pr, y0, L + ext[1] * pr, y1)
        if clip is not None: g = g.intersection(clip)
        g = g.difference(holes)
        for q in (g.geoms if hasattr(g, 'geoms') else [g]):
            if q.geom_type != 'Polygon' or q.area < 1e-3: continue
            f = lambda c: F.P(*np.array(c.coords)[:-1].T, -pr); m.poly(slot, f(q.exterior), holes=[f(h) for h in q.interiors], normal=F.n)
        for kk, yy, sg in ((k + 1, y1, 1), (k - 1, y0, -1)):         # ledges between zones
            pn = zones[kk][3] if 0 <= kk < len(zones) else pr
            if m.lod < 2 and pn < pr - 1e-3 and clip is None: m.poly(slot, [F.P(-ext[0] * pn, yy, -pn), F.P(L + ext[1] * pn, yy, -pn), F.P(L + ext[1] * pr, yy, -pr), F.P(-ext[0] * pr, yy, -pr)], normal=(0, sg, 0))
    for w in ops:
        mid = w.v0 + w.h * .5; z = next((z for z in zones if z[0] <= mid < z[1]), zones[-1]); draw(m, F, w, z[2], z[3])
    return F

def walls(m, ring, zones, ops=None, skip=(), zones_by=None):
    """face() for every edge of a counter-clockwise ring with matching corners."""
    r = np.asarray(ring, float); n = len(r); fr = {}
    def turn(i): a, b, c = r[i - 1], r[i], r[(i + 1) % n]; return 1 if (b - a)[0] * (c - b)[1] - (b - a)[1] * (c - b)[0] < 0 else -1
    for i in range(n):
        if i in skip: fr[i] = WallFrame(r[i], r[(i + 1) % n]); continue
        fr[i] = face(m, r[i], r[(i + 1) % n], (zones_by or {}).get(i, zones), (ops or {}).get(i, ()), ext=(turn(i), turn((i + 1) % n)))
    return fr

def course(m, F, slot, v0, v1, pr, u0=0.0, u1=None, ext=(0, 0)):
    """String course or belt on one wall."""
    slab(m, F, slot, u0 - ext[0] * pr, (F.L if u1 is None else u1) + ext[1] * pr, v0, v1, pr)
def dentils(m, F, slot, v0, v1, pr, step=.35, w=.17, u0=0.0, u1=None):
    if m.lod: return
    u1 = F.L if u1 is None else u1; n = max(1, int((u1 - u0) / step))
    for i in range(n): c = u0 + (u1 - u0) * (i + .5) / n; slab(m, F, slot, c - w / 2, c + w / 2, v0, v1, pr)
def run(m, slot, sec, path, y, closed=False, side=1):
    """Moulding: full section near and middle, a plain box far, nothing in the shadow proxy."""
    if m.lod == 3: return
    s = np.asarray(sec, float)
    if m.lod == 2: a, b = s.min(0), s.max(0); s = np.array(rect_section(0, b[0], a[1], b[1]))
    m.sweep(slot, s, path, closed=closed, y=y, side=side, crease=25)

def gable(m, slot, a, b, hw, ye, yr, over=.4, eave=.35, board=None, bw=.3, soffit=None):
    """Gable roof: ridge from a (front, x z) to b (back), half width hw, wall-line eave height ye, ridge height yr. Bargeboards at the front."""
    a, b = np.asarray(a, float), np.asarray(b, float); d = unit(a - b); a = a + d * over; p = np.array([-d[1], d[0]]); s = (yr - ye) / hw; h2 = hw + eave; yt = ye - eave * s; V = lambda q, y: (q[0], y, q[1])
    for sg in (-1, 1):
        n = (p[0] * sg * s, 1, p[1] * sg * s); m.poly(slot, [V(a + p * sg * h2, yt), V(b + p * sg * h2, yt), V(b, yr), V(a, yr)], normal=n)
        if m.lod < 2:
            t = .12; m.poly(soffit or slot, [V(a + p * sg * h2, yt - t), V(b + p * sg * h2, yt - t), V(b, yr - t), V(a, yr - t)], normal=(-n[0], -1, -n[2]))
            m.poly(soffit or slot, [V(a + p * sg * h2, yt - t), V(b + p * sg * h2, yt - t), V(b + p * sg * h2, yt), V(a + p * sg * h2, yt)], normal=(p[0] * sg, 0, p[1] * sg))
            if board:
                q0, q1 = a + p * sg * h2, a; e = d * .06; bh = bw
                m.poly(board, [V(q0 + e, yt - bh), V(q1 + e, yr - bh * 1.15), V(q1 + e, yr + .06), V(q0 + e, yt + .06)], normal=V(d, 0))
                m.poly(board, [V(q0 + e, yt - bh), V(q1 + e, yr - bh * 1.15), V(q1 - d * .3, yr - bh * 1.15), V(q0 - d * .3, yt - bh)], normal=(-n[0], -1, -n[2]))
                m.poly(board, [V(q0 + e, yt + .06), V(q1 + e, yr + .06), V(q1 - e, yr + .06), V(q0 - e, yt + .06)], normal=n)
def rect(x0, z0, x1, z1): return ccw([(x0, z0), (x1, z0), (x1, z1), (x0, z1)])
def hip(m, slot, x0, z0, x1, z1, y, profile, flat=False):
    """Hipped or mansard roof on a rectangle: profile [(inset, rise), ...]; a negative inset is the overhang. Ends in a ridge when the inset reaches half the width, else in a flat top."""
    ins = [(min(d, min(x1 - x0, z1 - z0) / 2), h) for d, h in profile]; R4 = [[(x0 + d, y + h, z0 + d), (x1 - d, y + h, z0 + d), (x1 - d, y + h, z1 - d), (x0 + d, y + h, z1 - d)] for d, h in ins]; N4 = [(0, 0, -1), (1, 0, 0), (0, 0, 1), (-1, 0, 0)]
    for (d0, h0), (d1, h1), a, b in zip(ins[:-1], ins[1:], R4[:-1], R4[1:]):
        for k in range(4):
            q = [a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]]; q = [p for i, p in enumerate(q) if np.linalg.norm(np.subtract(p, q[i - 1])) > 1e-4]
            if len(q) > 2: m.poly(slot, q, normal=np.array(N4[k], float) * (h1 - h0) + np.array([0, d1 - d0, 0]))
    if ins[-1][0] < min(x1 - x0, z1 - z0) / 2 - 1e-3: m.poly(slot, R4[-1], normal=(0, 1, 0))
    if profile[0][0] < 0 and m.lod < 2:                          # soffit under the overhang
        t = R4[0]; w = [(x0, y + ins[0][1], z0), (x1, y + ins[0][1], z0), (x1, y + ins[0][1], z1), (x0, y + ins[0][1], z1)]
        for k in range(4): m.poly(slot, [t[k], t[(k + 1) % 4], w[(k + 1) % 4], w[k]], normal=(0, -1, 0))
def flat(m, slot, x0, z0, x1, z1, y): m.poly(slot, [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], normal=(0, 1, 0))
def bx(m, slot, x0, y0, z0, x1, y1, z1, faces='xXYzZ', **k): m.box(slot, x0, y0, z0, x1, y1, z1, faces=faces, **k)

def dormer(m, x, z, y, facing, w, h, depth, op, front, side, roof, kind='gable', rise=.55, over=.15, trim=None):
    """Dormer standing on y at (x, z), front looking along compass-like angle `facing` (0 south, 90 east, 180 north, 270 west). kind gable | round | shed."""
    with m.at((x, y, z), facing):
        hw = w / 2; t = np.linspace(-1, 1, (9, 5, 3, 3)[m.lod]); top = {'gable': [(-1, 0), (0, rise), (1, 0)], 'shed': [(-1, 0), (1, 0)], 'round': [(a, rise * math.sqrt(max(0, 1 - a * a))) for a in t], 'seg': [(a, rise * (1 - a * a)) for a in t]}[kind]
        prof = [(a * hw, h + b) for a, b in top]; out = [(0, 0), (w, 0)] + [(p[0] + hw, p[1]) for p in prof][::-1]
        face(m, (-hw, 0), (hw, 0), [(0, h + rise + .1, front, 0)], [op] if op else (), outline=out)
        for sg in (-1, 1): m.poly(side, [(sg * hw, -.6, 0), (sg * hw, h, 0), (sg * hw, h, -depth), (sg * hw, -.6, -depth)], normal=(sg, 0, 0))
        q = [(a * (hw + over) , h + b + .03) for a, b in top]; zf = over + .05; drop = .25 if kind == 'shed' else 0
        for a, b in zip(q[:-1], q[1:]):
            nn = (-(b[1] - a[1]), b[0] - a[0], 0); m.poly(roof, [(a[0], a[1], zf), (b[0], b[1], zf), (b[0], b[1] + drop, -depth), (a[0], a[1] + drop, -depth)], normal=nn)
            if m.lod < 2:
                bh = .2; m.poly(trim or front, [(a[0], a[1] - bh, zf), (b[0], b[1] - bh, zf), (b[0], b[1], zf), (a[0], a[1], zf)], normal=(0, 0, 1)); m.poly(trim or front, [(a[0], a[1] - bh, zf), (b[0], b[1] - bh, zf), (b[0], b[1] - bh, 0), (a[0], a[1] - bh, 0)], normal=(-nn[0], -nn[1], 0))
                for e, sg in ((a, -1), (b, 1)):
                    if abs(abs(e[0]) - hw - over) < .01: m.poly(trim or front, [(e[0], e[1] - bh, zf), (e[0], e[1], zf), (e[0], e[1] + drop, -depth), (e[0], e[1] - bh, -depth)], normal=(sg, 0, 0))

def stack(m, slot, x, z, y0, y1, w, d, cap=None):
    bx(m, slot, x - w / 2, y0, z - d / 2, x + w / 2, y1 - .5, z + d / 2)
    if m.lod >= 2: bx(m, slot, x - w / 2, y1 - .5, z - d / 2, x + w / 2, y1, z + d / 2); return
    bx(m, slot, x - w / 2 - .08, y1 - .55, z - d / 2 - .08, x + w / 2 + .08, y1 - .3, z + d / 2 + .08, faces='xXyYzZ'); bx(m, slot, x - w / 2, y1 - .3, z - d / 2, x + w / 2, y1 - .16, z + d / 2)
    bx(m, cap or slot, x - w / 2 - .12, y1 - .16, z - d / 2 - .12, x + w / 2 + .12, y1, z + d / 2 + .12, faces='xXyYzZ')
def ball(m, slot, c, r, segs=8, rings=6): m.lathe(slot, [(r * math.sin(math.pi * k / rings), c[1] - r * math.cos(math.pi * k / rings)) for k in range(rings + 1)], centre=(c[0], 0, c[2]), segs=segs)
def steps(m, slot, F, u0, u1, d0, y_top, n, y_bot, tread=.32, cheek=None, cw=.4):
    """Steps in front of a wall: top landing reaches d0 out, then n treads down to y_bot."""
    r = (y_top - y_bot) / n
    if m.lod >= 2: return slab(m, F, slot, u0, u1, y_bot - .3, (y_top + y_bot) / 2, d0 + n * tread * .5)
    for i in range(n + 1):
        d = d0 + i * tread; t = y_top - i * r; P = lambda u, v, dd: F.P(u, v, -dd)
        if i == n: break
        m.poly(slot, [P(u0, t - r, d), P(u1, t - r, d), P(u1, t, d), P(u0, t, d)], normal=F.n); a = d - tread if i else 0
        m.poly(slot, [P(u0, t, a), P(u1, t, a), P(u1, t, d), P(u0, t, d)], normal=(0, 1, 0))
        for u, sg in ((u0, -1), (u1, 1)): m.poly(slot, [P(u, y_bot - .5, a), P(u, y_bot - .5, d), P(u, t, d), P(u, t, a)], normal=F.t * sg)

def doors(m, F, u, v0, w, h, slot, n=2, d=.22, glaze=.5, glass='glass', bars=None):
    """Door leaves standing in an opening: stiles and rails with a pane (glaze = share of the height), handles left out."""
    if m.lod >= 2: return
    P = lambda a, b, dd: F.P(a, b, dd); lw = w / n
    for i in range(n):
        a = u - w / 2 + i * lw; b = a + lw; g0 = v0 + h * (1 - glaze) - .12; g1 = v0 + h - .14; q = lambda x0, x1, y0, y1, dd, s: m.poly(s, [P(x0, y0, dd), P(x1, y0, dd), P(x1, y1, dd), P(x0, y1, dd)], normal=F.n)
        if glaze: q(a, b, v0, g0, d, slot); q(a, b, g1, v0 + h, d, slot); q(a, a + .13, g0, g1, d, slot); q(b - .13, b, g0, g1, d, slot); q(a + .13, b - .13, g0, g1, d + .02, glass)
        else: q(a, b, v0, v0 + h, d, slot)
        if m.lod == 0:
            for y0, y1 in ((v0 + .15, g0 - .12),) if glaze else ((v0 + .15, v0 + h * .3), (v0 + h * .36, v0 + h - .2)): slab(m, F, slot, a + .14, b - .14, y0, y1, -d + .03, back=-d)

def lidar_check(m, site, name):
    """Model roof against lidar on a 1 m grid inside the outline, with a control: the same outline as a flat block at the median height."""
    P, N, UV, AO, L, T, SI, names = m.arrays(); x0, z0, st, G = site.roof_grid(1.0, pad=0); H = np.full(G.shape, np.nan); A = P[T]
    for t in A:
        x = t[:, 0] + site.anchor[0] - x0 - .5; z = t[:, 2] + site.anchor[1] - z0 - .5; i0, i1 = max(0, math.ceil(x.min())), min(G.shape[1] - 1, math.floor(x.max())); j0, j1 = max(0, math.ceil(z.min())), min(G.shape[0] - 1, math.floor(z.max()))
        if i1 < i0 or j1 < j0: continue
        d = (z[1] - z[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (z[0] - z[2])
        if abs(d) < 1e-9: continue
        J, I = np.mgrid[j0:j1 + 1, i0:i1 + 1]; a = ((z[1] - z[2]) * (I - x[2]) + (x[2] - x[1]) * (J - z[2])) / d; b = ((z[2] - z[0]) * (I - x[2]) + (x[0] - x[2]) * (J - z[2])) / d; c = 1 - a - b; ok = (a >= -1e-6) & (b >= -1e-6) & (c >= -1e-6)
        y = a * t[0, 1] + b * t[1, 1] + c * t[2, 1]; sub = H[j0:j1 + 1, i0:i1 + 1]; sub[ok] = np.fmax(sub[ok], y[ok])
    k = np.isfinite(G) & np.isfinite(H) & (G > 3) & (H > 3); e = (H - G)[k]; med = np.median(G[k]); c = (med - G)[k]
    if '--map' in sys.argv:
        E = np.where(np.isfinite(G) & np.isfinite(H), H - G, 0); print('model minus lidar, m; columns x from', round(x0 - site.anchor[0], 1), 'step 2')
        for j in range(0, E.shape[0], 2): print('%6.1f ' % (z0 + j + .5 - site.anchor[1]) + ''.join('%3d' % round(v) if abs(v) >= .75 else '  .' for v in E[j, ::2]))
    print(f'{name} roof against lidar, {k.sum()} cells: median error {np.median(e):+.2f} m, median |error| {np.median(abs(e)):.2f}, 90 % within {np.percentile(abs(e), 90):.2f} (control, flat block at {med:.1f} m: {np.median(abs(c)):.2f}, {np.percentile(abs(c), 90):.2f})')

def finish(slug, build, site, extra, ring=None, names=(), stage=None):
    """Build all levels, check, bake, export to a staging folder (index.json and slots.json of the shared folder stay untouched), write the JSON entry."""
    stage = stage or os.path.join(ROOT, 'raw', 'quad_stage'); os.makedirs(stage, exist_ok=True); lv = {}
    for k, kind in enumerate(('near', 'mid', 'far', 'shadow')):
        m = Model(slug + ('' if k == 0 else '-' + kind), lod=k, seed=5)
        with m.open_ok(): build(m)
        lv[kind] = m; print(kind, m.tris())
    rep = check(lv['near'], verbose=False); print({k: v for k, v in rep.items() if k in ('tris', 'slots', 'inverted_parts', 'floating_parts', 'bounds')}, [i for i in rep['issues'] if 'same way' not in i and 'OPEN' not in i])
    lidar_check(lv['near'], site, slug)
    for k in ('near', 'mid'): lv[k].chunks = lv[k].compact()
    subdivide(lv['near'], 4.0, 58500); bake_ao(lv['near'], rays=18, max_edge=0); bake_ao(lv['mid'], rays=12, max_edge=0)
    used = set(lv['near'].slots_used())
    for k in ('mid', 'far'): assert set(lv[k].slots_used()) <= used, (k, set(lv[k].slots_used()) - used)
    if '--preview' in sys.argv: preview(lv['near'], slug, views=((200, 14), (20, 14), (290, 14), (110, 14)), size=900)
    d = site.info(); d['hide']['names'] = [d['name'], *names]; d['skip'] = [d['name'], *names]
    if ring is not None: r = [round(float(v), 2) for v in (np.asarray(ring) + np.array(site.anchor)).reshape(-1)]; d['collide'] = [r]
    d.update(model=slug + '.bin', lod=[110, 360, 3500], **extra); json.dump(d, open(os.path.join(stage, slug + '.json'), 'w'), indent=1)
    here = kit.HERE; kit.HERE = '/nonexistent'                      # export() must not rebuild the shared index.json: other agents write it too
    try: export(slug, lv, outdir=stage, write_json=False)
    finally: kit.HERE = here
