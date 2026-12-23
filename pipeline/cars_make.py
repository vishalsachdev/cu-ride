"""Own models for the traffic system: sedan, hatchback, minivan, city bus, pickup, cargo van, step van, box truck, refuse truck, motorcycle with rider, driver figure, truck and motorcycle wheels, taxi roof box.
All modelled here from general dimensions of each vehicle class; no scan, no traced picture, no brand marks. Writes public/models/cars/more.bin (same mesh records as cars.bin).
Run (needs Blender 4 or 5): blender -b --factory-startup -P pipeline/cars_make.py -- [ids...]
A solid is the intersection of extruded silhouettes (side, front, plan). "Inlays" cut a shallow recess whose bottom gets another surface: windows, lamps, grilles. On the near level the
window bottoms leave the body and become the separate glass mesh, and a dark cabin liner stands behind them.
Car space: metres, ground at y = 0, forward -z, +x the right-hand side."""
import bpy, bmesh, sys, math, json, struct, zlib, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'public/models/cars/more.bin')
SLOTS = ['paint', 'glass', 'plastic', 'gloss', 'chrome', 'lens_head', 'lens_tail', 'lens_amber', 'alloy', 'cloth', 'seat', 'drop', 'rubber', 'white', 'grey', 'skirt', 'yellow', 'shirt', 'skin', 'hair', 'denim', 'signal', 'steel']
ID = {s: i for i, s in enumerate(SLOTS)}; pi = math.pi
mats = []
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); mats.clear()
    for s in SLOTS: mats.append(bpy.data.materials.new(s))
def obj(verts, faces, slot, smooth=None):
    me = bpy.data.meshes.new('m'); me.from_pydata([tuple(map(float, v)) for v in verts], [], faces); o = bpy.data.objects.new('o', me); bpy.context.collection.objects.link(o)
    for m in mats: me.materials.append(m)
    k = slot if isinstance(slot, list) else [ID[slot]] * len(faces); me.polygons.foreach_set('material_index', k)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); return o
def copy(o): n = o.copy(); n.data = o.data.copy(); bpy.context.collection.objects.link(n); return n
def kill(o): me = o.data; bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
def apply(o):
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); old = o.data; o.modifiers.clear(); o.data = me; bpy.data.meshes.remove(old); return o
def boolean(a, b, op='INTERSECT', keep=False):
    m = a.modifiers.new('b', 'BOOLEAN'); m.object = b; m.operation = op; m.solver = 'EXACT'; m.material_mode = 'INDEX'; apply(a)
    if not keep: kill(b)
    return a
def bevel(o, w, seg=2, ang=35):
    m = o.modifiers.new('v', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(ang); m.use_clamp_overlap = True; m.harden_normals = False; return apply(o)
def mirror(p): return p + [(-x, y) for x, y in reversed(p) if abs(x) > 1e-6]
class RP(list):
    """rounded polygon that remembers its sharp corners, so that an inset copy is rounded anew"""
    src = None
def inset(P, d):
    """moves every side of a simple polygon inward by d"""
    if getattr(P, 'src', None): Q, q, k = P.src; q = q if isinstance(q, (list, tuple)) else [q] * len(Q); return rnd(inset(Q, d), [max(v - d, 0) for v in q], k)
    A = sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P))); s = 1 if A > 0 else -1; n = len(P); out = []
    for i in range(n):
        a, b, c = P[i - 1], P[i], P[(i + 1) % n]; e1 = (b[0] - a[0], b[1] - a[1]); e2 = (c[0] - b[0], c[1] - b[1]); l1 = math.hypot(*e1) or 1; l2 = math.hypot(*e2) or 1
        n1 = (-e1[1] / l1 * s, e1[0] / l1 * s); n2 = (-e2[1] / l2 * s, e2[0] / l2 * s); k = 1 + n1[0] * n2[0] + n1[1] * n2[1]; k = max(k, .35); out.append((b[0] + (n1[0] + n2[0]) / k * d, b[1] + (n1[1] + n2[1]) / k * d))
    return out
def rnd(P, r, n=4):
    """rounds the corners of a polygon; r = one radius or one per corner"""
    out = RP(); out.src = (list(P), r, n); N = len(P)
    for i in range(N):
        q = r[i] if isinstance(r, (list, tuple)) else r; a, b, c = np.array(P[i - 1], float), np.array(P[i], float), np.array(P[(i + 1) % N], float); u = a - b; v = c - b; lu = np.linalg.norm(u); lv = np.linalg.norm(v); q = min(q, lu * .48, lv * .48)
        if q < 1e-3 or n < 1: out.append(tuple(b)); continue
        p0 = b + u / lu * q; p2 = b + v / lv * q
        for k in range(n + 1): t = k / n; out.append(tuple(p0 * (1 - t) ** 2 + b * 2 * t * (1 - t) + p2 * t * t))
    return out
def ext(P, axis, lo, hi, slot):
    """extrudes a polygon: axis 'x' takes (z, y), 'z' takes (x, y), 'y' takes (x, z)"""
    f = {'x': lambda a, b, h: (h, b, a), 'z': lambda a, b, h: (a, b, h), 'y': lambda a, b, h: (a, h, b)}[axis]; n = len(P)
    return obj([f(a, b, lo) for a, b in P] + [f(a, b, hi) for a, b in P], [list(range(n)), list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], slot)
def solid(side, front, plan, slot, d=0):
    """intersection of the three silhouettes, each inset by d"""
    I = (lambda p: inset(p, d)) if d else (lambda p: p); o = ext(I(side), 'x', -3, 3, slot)
    if front: boolean(o, ext(I(front), 'z', -9, 9, slot))
    if plan: boolean(o, ext(I(plan), 'y', -1, 6, slot))
    return o
def box(cx, cy, cz, sx, sy, sz, slot, bev=0, seg=1):
    o = ext([(cz - sz / 2, cy - sy / 2), (cz + sz / 2, cy - sy / 2), (cz + sz / 2, cy + sy / 2), (cz - sz / 2, cy + sy / 2)], 'x', cx - sx / 2, cx + sx / 2, slot); return bevel(o, bev, seg) if bev else o
def tube(pts, r, slot, n=6, r2=None):
    """round bar through points"""
    P = [np.array(p, float) for p in pts]; V = []; F = []; last = None
    for i, p in enumerate(P):
        d = P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]; d /= np.linalg.norm(d); u = np.cross(d, [0, 1, 0] if abs(d[1]) < .9 else [1, 0, 0]) if last is None else last - d * (last @ d); u /= np.linalg.norm(u); last = u; w = np.cross(d, u); R = r if r2 is None else r + (r2 - r) * i / (len(P) - 1)
        V += [tuple(p + (u * math.cos(a) + w * math.sin(a)) * R) for a in (2 * pi * k / n for k in range(n))]
    for i in range(len(P) - 1): F += [[i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k] for k in range(n)]
    F += [list(range(n)), list(range((len(P) - 1) * n, len(P) * n))]; return obj(V, F, slot)
def ell(c, r, slot, nu=10, nv=7, rot=0):
    """ellipsoid, turned about x by rot"""
    V = [(0, r[1], 0)]; cr, sr = math.cos(rot), math.sin(rot)
    for j in range(1, nv):
        t = pi * j / nv
        V += [(r[0] * math.sin(t) * math.cos(a), r[1] * math.cos(t), r[2] * math.sin(t) * math.sin(a)) for a in (2 * pi * k / nu for k in range(nu))]
    V.append((0, -r[1], 0)); F = [[0, 1 + k, 1 + (k + 1) % nu] for k in range(nu)]
    for j in range(nv - 2): F += [[1 + j * nu + k, 1 + (j + 1) * nu + k, 1 + (j + 1) * nu + (k + 1) % nu, 1 + j * nu + (k + 1) % nu] for k in range(nu)]
    F += [[len(V) - 1, 1 + (nv - 2) * nu + (k + 1) % nu, 1 + (nv - 2) * nu + k] for k in range(nu)]
    return obj([(x + c[0], y * cr - z * sr + c[1], y * sr + z * cr + c[2]) for x, y, z in V], F, slot)
def lathe(prof, n, slots, c=(0, 0, 0)):
    """ring surface about the x axis: prof = [(x, radius)], slots per span"""
    V = [(x + c[0], r * math.cos(2 * pi * k / n) + c[1], r * math.sin(2 * pi * k / n) + c[2]) for x, r in prof for k in range(n)]; F = []; S = []
    for i in range(len(prof) - 1):
        for k in range(n): F.append([i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k]); S.append(ID[slots[i] if isinstance(slots, list) else slots])
    me = obj(V, F, S); return me
def half_ring(x, y, z, r0, r1, sx, w, slot, n=14):
    """flat flare round a wheel opening, standing w proud of the side at x"""
    V = []; F = []
    for k in range(n + 1):
        a = pi * k / n; V += [(x, y + math.sin(a) * r0, z + math.cos(a) * r0), (x + sx * w, y + math.sin(a) * r0, z + math.cos(a) * r0), (x + sx * w * .8, y + math.sin(a) * r1, z + math.cos(a) * r1), (x - sx * .01, y + math.sin(a) * r1, z + math.cos(a) * r1)]
    for k in range(n): F += [[k * 4 + j, k * 4 + (j + 1) % 4, k * 4 + 4 + (j + 1) % 4, k * 4 + 4 + j] for j in range(4)]
    F += [[0, 1, 2, 3], [n * 4 + 3, n * 4 + 2, n * 4 + 1, n * 4]]; return obj(V, F, slot)

class Car:
    """collects parts of one level of detail; inlays are applied to self.body"""
    def __init__(s, lod): s.lod = lod; s.body = None; s.shell = None; s.parts = []; s.glass = []; s.wins = []; s.full = lod == 0; s.hi = lod <= 1
    def add(s, *o): s.parts += [q for q in o if q]
    def inlay(s, cutter, depth, slot, window=False):
        """shell(d) gives the body shape inset by d: the recess bottom follows the body"""
        if window and s.full: # near level: a hole in the body and a separate pane that follows the body
            s.wins.append(copy(cutter)); g = s.shell(depth); g.data.polygons.foreach_set('material_index', [ID['glass']] * len(g.data.polygons)); k = copy(cutter); k.data.polygons.foreach_set('material_index', [ID['drop']] * len(k.data.polygons)); boolean(g, k); s.parts.append(g); slot = 'drop'
        b = s.shell(depth);
        for p in b.data.polygons: p.material_index = ID[slot]
        cutter.data.polygons.foreach_set('material_index', [ID['rubber'] if window else ID[slot]] * len(cutter.data.polygons)); boolean(cutter, b, 'DIFFERENCE'); boolean(s.body, cutter, 'DIFFERENCE')
    @property
    def a(s): return min(v.co[2] for v in s.body.data.vertices)
    @property
    def b(s): return max(v.co[2] for v in s.body.data.vertices)
    def arches(s, zs, R, hw, depth=.42, slot='rubber'):
        for z in zs:
            for sg in (1, -1):
                n = 18 if s.full else 10; c = ext([(z + math.cos(2 * pi * k / n) * R, HUB + math.sin(2 * pi * k / n) * R) for k in range(n)], 'x', min(sg * (hw - depth), sg * 3), max(sg * (hw - depth), sg * 3), slot); boolean(s.body, c, 'DIFFERENCE')
    def liner(s, d, y0, slot='cloth', extra=None):
        """the cabin seen through the glass: the body shape inset by d above y0, with the window openings, turned inside out"""
        o = s.shell(d); o.data.polygons.foreach_set('material_index', [ID[slot]] * len(o.data.polygons)); boolean(o, ext([(-9, y0), (9, y0), (9, 9), (-9, 9)], 'x', -4, 4, slot))
        if extra: boolean(o, extra)
        for w in s.wins: w.data.polygons.foreach_set('material_index', [ID['drop']] * len(w.data.polygons));
        gone = [copy(w) for w in s.wins]
        for w in gone: boolean(o, w, 'DIFFERENCE')
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == ID['drop']], context='FACES'); bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); s.add(o)
HUB = .4

def seat(x, y, z, slot='seat', w=.46, back=.62):
    return [box(x, y + .06, z, w, .12, .46, slot, .03), box(x, y + back / 2 + .1, z + .23, w * .96, back, .09, slot, .03)]
def person(x, y, z, shirt='seat', legs=True, n=7):
    """seated figure, low detail, for passengers"""
    o = [ell((x, y + .36, z + .08), (.19, .32, .13), shirt, n, 5), ell((x, y + .8, z + .04), (.085, .125, .1), 'skin', n, 5), ell((x, y + .84, z + .065), (.092, .11, .1), 'hair', n, 4)]
    if legs: o.append(tube([(x - .09, y + .1, z), (x - .09, y + .1, z - .4)], .075, 'denim', 5)); o.append(tube([(x + .09, y + .1, z), (x + .09, y + .1, z - .4)], .075, 'denim', 5))
    return o
def lamps_pair(c, x0, x1, y0, y1, front, depth=.02, slot=None, r=.03):
    for sg in (1, -1):
        P = rnd([(sg * x0, y0), (sg * x1, y0), (sg * x1, y1), (sg * x0, y1)], r, 3 if c.full else 0); c.inlay(ext(P, 'z', -9 if front else c.b - .22, c.a + .75 if front else 9, 'plastic'), depth, slot or ('lens_head' if front else 'lens_tail'))
def rect(a0, b0, a1, b1, r=.05, n=3): return rnd([(a0, b0), (a1, b0), (a1, b1), (a0, b1)], r, n)

def bus(lod):
    global HUB
    c = Car(lod); HUB = .48; L = 12.2; W = 2.59; a = -L / 2; n = 4 if c.full else 2 if lod == 1 else 0; zf, zr = a + 2.32, L / 2 - 2.62; R = .48
    side = rnd([(a + .02, .34), (a, .5), (a + .02, 1.1), (a + .3, 2.72), (a + .52, 3.08), (L / 2 - .12, 3.08), (L / 2, 2.8), (L / 2, .5), (L / 2 - .1, .34)], [.02, .05, .3, .25, .3, .12, .2, .05, .02], n)
    hw = W / 2; front = mirror([(hw - .07, .34), (hw, .52), (hw, 2.62), (hw - .07, 2.9), (hw - .32, 3.08)]); plan = rnd([(-hw, a), (hw, a), (hw, L / 2), (-hw, L / 2)], [.42, .42, .16, .16], 6 if c.full else 3 if lod == 1 else 1)
    c.shell = lambda d: solid(side, front, plan, 'paint', d); c.body = c.shell(0)
    if lod == 3: c.arches([zf, zr], R + .06, hw); return c, dict(zf=zf, zr=zr)
    X = lambda P, sg, s='gloss': ext(P, 'x', 0 if sg > 0 else -3, 3 if sg > 0 else 0, s); k = 3 if c.full else 0
    # dark window band all round, lower skirt, windscreen mask
    for sg in (1, -1): c.inlay(X([(a + (.95 if sg < 0 else 1.62), 1.3), (L / 2 - 1.1, 1.3), (L / 2 - 1.1, 2.62), (a + (.95 if sg < 0 else 1.62), 2.62)], sg), .006, 'gloss')
    c.inlay(ext(rnd(mirror([(1.27, 1.02), (1.27, 2.98)]), .12, k), 'z', -9, a + .8, 'gloss'), .008, 'gloss')
    if c.hi:
        for sg in (1, -1): c.inlay(X([(a + .5, .3), (L / 2 - .02, .3), (L / 2 - .02, .62), (a + .5, .62)], sg), .006, 'skirt')
    # doors in the right-hand side
    for z0, z1 in ((a + .42, a + 1.5), (1.02, 2.36)):
        c.inlay(X(rect(z0, .4, z1, 2.62, .06, k), 1), .02, 'plastic'); m = (z0 + z1) / 2
        for p, q in ((z0 + .05, m - .03), (m + .03, z1 - .05)): c.inlay(X(rect(p, .52, q, 2.52, .06, k), 1), .035, 'glass', True)
    # windows
    for sg in (1, -1):
        z = a + 1.68; stop = L / 2 - 1.2
        spans = [(a + 1.68, a + 2.95), (a + 3.02, a + 4.35), (a + 4.42, a + 5.75), (a + 5.82, .94)] if sg > 0 else [(a + 1.02, a + 2.0), (a + 2.08, a + 3.4)] + [(a + 3.47 + i * 1.33, a + 4.73 + i * 1.33) for i in range(3)] + [(1.44, 2.4)]
        spans += [(2.44 + i * 1.26, 3.63 + i * 1.26) for i in range(2)]
        for z0, z1 in spans: c.inlay(X(rect(z0, 1.38, z1, 2.54, .07, k), sg), .014, 'glass', True)
        if c.full:
            for z0, z1 in spans[1:]: c.add(box(sg * (hw - .008), 2.16, (z0 + z1) / 2, .02, .025, z1 - z0, 'plastic'))
    # windscreen in two panes, destination sign glass (the letters come from the game)
    for sg in ((1, -1) if c.hi else (0,)):
        P = [(sg * .025, 1.12), (sg * 1.2, 1.12), (sg * 1.18, 2.46), (sg * .025, 2.46)] if sg else [(-1.2, 1.12), (1.2, 1.12), (1.18, 2.46), (-1.18, 2.46)]; c.inlay(ext(rnd(P, .06, k), 'z', -9, a + .55, 'glass'), .016, 'glass', True)
    if c.hi: c.inlay(X(rect(a + 1.72, 2.66, a + 2.9, 2.9, .02, 0), 1), .01, 'gloss')
    lamps_pair(c, .74, .95, .72, .9, True, .014, r=.09); lamps_pair(c, .99, 1.17, .72, .9, True, .014, r=.09)
    if c.hi: lamps_pair(c, .74, 1.17, .62, .67, True, .012, 'lens_amber', .01)
    for y0, y1, s in ((1.62, 1.8, 'lens_tail'), (1.4, 1.58, 'lens_tail'), (1.18, 1.36, 'lens_amber')): lamps_pair(c, .98, 1.16, y0, y1, False, .012, s, .08)
    if c.hi:
        c.inlay(ext(rect(-.8, .62, .8, 1.5, .04, k), 'z', 0, 9, 'plastic'), .02, 'plastic'); c.inlay(ext(rect(-.95, 1.9, .95, 2.6, .06, k), 'z', 0, 9, 'plastic'), .012, 'gloss')
    c.arches([zf, zr], R + .1, hw, .5)
    c.add(box(0, .47, a + .03, 2.3, .24, .22, 'plastic', .05 if c.hi else 0, 2)); c.add(box(0, .47, L / 2 - .03, 2.36, .22, .2, 'plastic', .04 if c.hi else 0))
    # roof: air conditioner at the back, battery fairing in front
    c.add(box(0, 3.17, L / 2 - 2.0, 1.9, .26, 2.6, 'white', .08 if c.hi else 0, 2)); c.add(box(0, 3.19, -1.4, 1.7, .3, 3.4, 'white', .09 if c.hi else 0, 2))
    if c.full:
        for i in range(6): c.add(box(0, .75 + i * .12, L / 2 - .012, 1.5, .03, .03, 'grey'))
        for x in (-.45, .45): c.add(lathe([(-.0, .3), (.03, .3), (.03, .02)], 14, 'plastic', (x, 0, 0))) if False else None
        for zc in (zf, zr):
            for sg in (1, -1): c.add(half_ring(sg * hw, HUB, zc, R + .09, R + .14, sg, .012, 'plastic'))
        # mirrors on arms, wipers, marker lamps, bike rack folded up against the front
        for sg in (1, -1): c.add(tube([(sg * 1.05, 2.72, a + .25), (sg * 1.38, 2.7, a - .1), (sg * 1.42, 2.45, a - .16)], .022, 'plastic', 6), box(sg * 1.42, 2.2, a - .16, .24, .44, .11, 'plastic', .04, 2), box(sg * 1.42, 2.2, a - .1, .2, .38, .01, 'chrome'))
        for sg in (1, -1): c.add(tube([(sg * .55, 1.1, a - .0), (sg * .12, 1.75, a + .1)], .012, 'plastic', 4))
        for x in (-.5, -.25, 0, .25, .5): c.add(box(x, 3.07, a + .55, .1, .04, .05, 'lens_amber', .01))
        g = 'steel'; zb = a - .13
        c.add(tube([(-.78, .55, zb), (-.78, 1.0, zb - .06), (.78, 1.0, zb - .06), (.78, .55, zb)], .02, g, 6), tube([(-.78, .72, zb - .05), (.78, .72, zb - .05)], .016, g, 6), tube([(-.78, .55, zb), (.78, .55, zb)], .02, g, 6), tube([(-.3, .55, zb), (-.3, 1.0, zb - .06)], .014, g, 5), tube([(.3, .55, zb), (.3, 1.0, zb - .06)], .014, g, 5))
        # inside: liner, floor, dash, driver's place, seats in rows, yellow poles, a few passengers
        c.liner(.045, .44); c.add(box(0, .455, .2, 2.4, .03, L - 1.0, 'grey')); c.add(box(-.4, 1.0, a + .52, 1.5, .3, .42, 'plastic', .08), *seat(-.62, .88, a + 1.35)); c.add(lathe([(-.012, .22), (.012, .22), (.012, .19), (-.012, .19), (-.012, .22)], 14, 'plastic', (0, 0, 0)))
        w = c.parts[-1];
        for v in w.data.vertices: x, y, z = v.co; v.co = (-.62 + z, 1.28 + y * .4 + 0, a + .86 + y * .9 + x)
        for i in range(8):
            z = -2.6 + i * .82
            for sg in (1, -1):
                if sg > 0 and .6 < z < 2.6 or abs(z - zr) < .5 and False: continue
                y = .5 if z < 2.4 else .82; c.add(*[q for x in (.98, .5) for q in seat(sg * x, y + .02, z, 'seat', .44, .56)])
        for z in (-3.0, -1.2, .7, 2.6, 4.2):
            for x in (-.33, .33): c.add(tube([(x, .47, z), (x, 2.75, z)], .017, 'yellow', 5))
        for sg in (1, -1): c.add(tube([(sg * .4, 2.45, -3.4), (sg * .4, 2.45, 4.6)], .015, 'yellow', 5))
        for x, z, s in ((-.98, -1.78, 'denim'), (.98, -2.6, 'cloth'), (-.5, .68, 'skirt'), (.98, -.14, 'white'), (-.98, 3.14, 'grey'), (.5, 3.96, 'denim'), (-.5, -2.6, 'grey')): c.add(*person(x, .6 if z < 2.4 else .92, z - .02, s))
    return c, dict(zf=zf, zr=zr, eye=(-.62, .88, a + 1.35))

def slice_up(V, F, S, dz=.45, ys=(.75, 1.15, 1.8)):
    """cuts long triangles at even steps so that the baked occlusion stays local"""
    me = bpy.data.meshes.new('s'); me.from_pydata([tuple(v) for v in V], [], [tuple(map(int, f)) for f in F]); 
    for m in mats: me.materials.append(m)
    me.polygons.foreach_set('material_index', S.astype(int)); bm = bmesh.new(); bm.from_mesh(me); z0, z1 = V[:, 2].min(), V[:, 2].max(); n = int((z1 - z0) / dz)
    for ax, q in [(2, z0 + (i + .5) * (z1 - z0) / n) for i in range(n)] + [(1, y) for y in ys]:
        big = [f for f in bm.faces if f.calc_area() > .03 and max(v.co[ax] for v in f.verts) > q + .02 and min(v.co[ax] for v in f.verts) < q - .02]
        if big: bmesh.ops.bisect_plane(bm, geom=list({v for f in big for v in f.verts}) + list({e for f in big for e in f.edges}) + big, plane_co=[q if i == ax else 0 for i in range(3)], plane_no=[float(i == ax) for i in range(3)], dist=1e-4)
    bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('s', me); return gather([o])
def cab_details(c, hw, belt, zd, sg_handles, mz, my, big=False):
    """handles, door gaps and mirrors shared by pickup and vans"""
    if not c.full: return
    for sg in (1, -1):
        for z in sg_handles: c.add(box(sg * (hw + .006), belt - .13, z, .035, .035, .2, 'plastic', .01))
        for z, y0, y1 in zd: c.add(box(sg * (hw - .001), (y0 + y1) / 2, z, .008, y1 - y0, .009, 'rubber'))
        s = (.17, .34, .13) if big else (.16, .2, .11); c.add(box(sg * (hw + .15), my, mz, *s, 'plastic', .04, 2), box(sg * (hw + .15), my, mz + s[2] / 2 + .002, s[0] * .8, s[1] * .84, .006, 'chrome'), box(sg * (hw + .02), my - .06, mz, .16, .05, .06, 'plastic', .01))
def cabin(c, x, y, z, rows, dash, w=1.5):
    """front seats, dash and steering wheel; the wheel stands .42 in front of the driver"""
    for r in rows:
        for sg in (1, -1): c.add(*seat(sg * x, y, z + r, 'seat', .5, .66), box(sg * x, y + .9, z + r + .26, .24, .16, .08, 'seat', .03))
    c.add(box(0, dash, z - .78, w, .24, .4, 'plastic', .07)); o = lathe([(-.013, .19), (.013, .19), (.013, .16), (-.013, .16), (-.013, .19)], 14, 'plastic')
    for v in o.data.vertices: a, b, d = v.co; v.co = (-x + d, dash + .16 + b * .85 + a * .5, z - .46 + b * .5 - a * .85)
    c.add(o)
def plates(c, a, b, yf, yr):
    if c.hi: c.add(box(0, yf, a - .012, .31, .16, .012, 'white')) if c.full and yf else None; c.add(box(0, yr, b + .008, .31, .16, .012, 'white'))

def pickup(lod):
    global HUB
    c = Car(lod); HUB = R = .4; L = 5.86; a = -L / 2; b = L / 2; hw = 1.0; n = 4 if c.full else 2 if lod == 1 else 0; zf, zr = a + .96, a + 4.66
    low = rnd([(a + .1, .34), (a + .01, .5), (a, .8), (a + .03, 1.06), (a + .2, 1.13), (a + 1.42, 1.2), (b - .02, 1.2), (b, .6), (b - .08, .4)], [.02, .08, .15, .1, .12, .3, .05, .05, .03], n)
    fr = mirror([(hw - .07, .34), (hw - .01, .55), (hw + .012, .86), (hw - .015, 1.12), (hw - .1, 1.2), (.4, 1.235)] if n else [(hw - .02, .34), (hw, 1.15), (hw - .08, 1.21)])
    plan = rnd([(-hw - .012, a), (hw + .012, a), (hw + .012, b), (-hw - .012, b)], [.34, .34, .1, .1], 6 if c.full else 3 if lod == 1 else 1)
    top = rnd([(a + 1.36, 1.12), (a + 2.24, 1.87), (a + 2.62, 1.92), (a + 3.42, 1.91), (a + 3.66, 1.84), (a + 3.8, 1.12)], [0, .3, .3, .2, .16, 0], n); tf = rnd(mirror([(.955, 1.1), (.95, 1.2), (.775, 1.82), (.68, 1.93)]), .06, 1 if n else 0)
    def shell(d):
        o = solid(low, fr, plan, 'paint', d); t = solid(inset(top, d) if d else top, inset(tf, d) if d else tf, None, 'paint'); return boolean(o, t, 'UNION')
    c.shell = shell; c.body = shell(0); bed = (a + 3.92, b - .09)
    if lod < 3: boolean(c.body, ext([(bed[0], .72), (bed[1], .72), (bed[1], 2), (bed[0], 2)], 'x', -.8, .8, 'plastic'), 'DIFFERENCE')
    if lod == 3: c.arches([zf, zr], R + .05, hw); return c, dict(zf=zf, zr=zr)
    X = lambda P, sg, s='gloss': ext(P, 'x', 0 if sg > 0 else -3, 3 if sg > 0 else 0, s); k = 3 if c.full else 0; Z = lambda P, f, s='gloss': ext(P, 'z', -9 if f else 0, 0 if f else 9, s)
    for sg in (1, -1):
        c.inlay(X(rnd([(a + 1.66, 1.235), (a + 2.66, 1.235), (a + 2.66, 1.8), (a + 2.3, 1.79)], [.04, .04, .05, .1], k), sg), .012, 'glass', True)
        c.inlay(X(rnd([(a + 2.75, 1.235), (a + 3.62, 1.235), (a + 3.55, 1.76), (a + 3.42, 1.8), (a + 2.75, 1.8)], [.04, .05, .06, .06, .05], k), sg), .012, 'glass', True)
    c.inlay(ext(rnd(mirror([(.87, 1.23), (.7, 1.81)]), .07, k), 'z', a + 1.2, a + 2.35, 'glass'), .012, 'glass', True); c.inlay(ext(rnd(mirror([(.76, 1.3), (.66, 1.76)]), .06, k), 'z', a + 3.6, a + 3.9, 'glass'), .012, 'glass', True)
    c.inlay(Z(rnd(mirror([(.62, .74), (.6, 1.04)]), .05, k), True), .03, 'gloss'); c.inlay(Z(rnd(mirror([(.7, .42), (.62, .56)]), .04, k), True), .03, 'plastic')
    lamps_pair(c, .66, .99, .84, 1.05, True, .012, r=.04); lamps_pair(c, .84, 1.02, .72, 1.12, False, .01, r=.03)
    if c.hi: lamps_pair(c, .66, .99, .77, .82, True, .012, 'lens_amber', .01); c.inlay(Z(rect(-.8, .7, .8, 1.13, .03, 0), False), .008, 'paint')
    c.arches([zf, zr], R + .075, hw, .36)
    c.add(box(0, .56, a - .01, 1.72, .2, .16, 'plastic' if lod else 'chrome', .06 if c.hi else 0, 2), box(0, .53, b + .06, 1.84, .18, .18, 'chrome', .04 if c.hi else 0, 2))
    if c.full:
        for y in (.82, .89, .96): c.add(box(0, y, a + .022, 1.18, .018, .02, 'chrome'))
        for zc in (zf, zr):
            for sg in (1, -1): c.add(half_ring(sg * (hw + .004), HUB, zc, R + .07, R + .13, sg, .022, 'plastic'))
        for sg in (1, -1): c.add(box(sg * .93, .36, a + 2.7, .16, .05, 2.0, 'plastic', .02))
        for i in range(6): c.add(box(0, .725, bed[0] + .2 + i * .3, 1.56, .012, .05, 'grey'))
        cab_details(c, hw + .004, 1.18, [(a + 1.62, .5, 1.19), (a + 2.7, .46, 1.19), (a + 3.72, .8, 1.19)], (a + 2.52, a + 3.5), a + 1.9, 1.32); cabin(c, .4, .72, a + 2.62, (0, .86), 1.1); c.liner(.035, .7, 'cloth', ext([(a + 1.4, 0), (a + 3.76, 0), (a + 3.76, 3), (a + 1.4, 3)], 'x', -2, 2, 'cloth'))
    plates(c, a, b, .56, .62); return c, dict(zf=zf, zr=zr, eye=(-.4, .72, a + 2.62))

def saloon(lod, q):
    """passenger car from a table q of general class dimensions: a lower body and a greenhouse, each the intersection of its silhouettes, joined; all z values count from the nose"""
    global HUB
    c = Car(lod); HUB = R = q['R']; L = q['L']; a = -L / 2; b = L / 2; hw = q['hw']; n = 5 if c.full else 2 if lod == 1 else 0; zf, zr = a + q['axles'][0], a + q['axles'][1]; sh = lambda P: [(a + z, y) for z, y in P]
    low = rnd(sh(q['low']), q['lowr'], n); y1 = q['belt']
    fr = rnd(mirror([(hw - .1, .19), (hw - .035, .3), (hw - .002, .52), (hw, .66), (hw - .02, .82), (hw - .075, y1), (hw - .32, y1 + .06), (.25, y1 + .1)]), [.03, .1, .14, .14, .12, .05, .1, .3] * 2 if n else 0, n and 3)
    nose, tail = q['nose'], q['tail']; half = [(hw - nose[0], a), (hw - .07, a + nose[1]), (hw, a + nose[1] + .75), (hw, b - tail[1] - .7), (hw - .06, b - tail[1]), (hw - tail[0], b)]
    plan = rnd(half + [(-x, z) for x, z in reversed(half)], [.22, .3, .5, .5, .3, .14, .14, .3, .5, .5, .3, .22] if n else 0, n)
    top = rnd(sh(q['top']), q['topr'], n); H = q['H']; tw = q['roof']; tf = rnd(mirror([(hw - .055, y1 - .12), (hw - .075, y1), (tw + .06, H - .12), (tw - .12, H + .012), (.2, H + .03)]), [.02, .03, .14, .16, .3] * 2 if n else 0, n and 4)
    tz = q['top']; cap = rnd([(-hw, a + tz[0][0] - .02), (hw, a + tz[0][0] - .02), (hw, a + tz[-1][0] + .02), (-hw, a + tz[-1][0] + .02)], .3, n) # the glass is bowed in plan
    def shell(d):
        o = solid(low, fr, plan, 'paint', d); t = solid(top, tf, cap, 'paint', d); return boolean(o, t, 'UNION')
    c.shell = shell; c.body = shell(0)
    if lod == 3: c.arches([zf, zr], R + .045, hw); return c, dict(zf=zf, zr=zr)
    k = 4 if c.full else 0; X = lambda P, sg, s='gloss': ext(P, 'x', 0 if sg > 0 else -3, 3 if sg > 0 else 0, s); F = lambda P, s='gloss': ext(P, 'z', -9, 0, s); B = lambda P, s='gloss': ext(P, 'z', 0, 9, s)
    # glass: side panes, windscreen, rear window
    for P, r in q['panes']:
        for sg in (1, -1): c.inlay(X(rnd(sh(P), r, k), sg), .01, 'glass', True)
    w0, w1, yw0, yw1, zw = q['screen']; c.inlay(ext(rnd(mirror([(w0, yw0), (w1, yw1)]), .07, k), 'z', a + zw[0], a + zw[1], 'glass'), .01, 'glass', True)
    w0, w1, yw0, yw1, zw = q['rear']; c.inlay(ext(rnd(mirror([(w0, yw0), (w1, yw1)]), .07, k), 'z', a + zw[0], b + .5 if zw[1] is None else a + zw[1], 'glass'), .01, 'glass', True)
    # face: one low intake, a slim upper opening, wrap-round lamps; plain, no emblem
    g = q['grille']; c.inlay(F(rnd(mirror([(g[0], g[2]), (g[1], g[3])]), .035, k)), .035, 'gloss'); g = q['intake']; c.inlay(F(rnd(mirror([(g[0], g[2]), (g[1], g[3])]), .05, k)), .04, 'plastic')
    for P, slot, front in [(q['head'], 'lens_head', True), (q['tail_l'], 'lens_tail', False)] + ([(q['amber'], 'lens_amber', True)] if c.hi else []):
        for sg in (1, -1): Q = rnd([(sg * x, y) for x, y in P], .03, k); c.inlay(ext(Q, 'z', -9 if front else b - q['wrap'][1], a + q['wrap'][0] if front else 9, 'plastic'), .008, slot)
    if c.hi:
        c.inlay(B(rect(-.3, q['plate'] - .1, .3, q['plate'] + .1, .03, 2)), .02, 'paint'); c.inlay(B(rnd(mirror([(hw - .2, .24), (hw - .24, .4)]), .04, k)), .02, 'plastic')
        for sg in (1, -1): c.inlay(X([(zf + R + .1, .2), (zr - R - .1, .2), (zr - R - .1, .275), (zf + R + .1, .275)], sg), .012, 'plastic')
    c.arches([zf, zr], R + .055, hw, .3)
    c.add(box(0, .24, 0, 2 * hw - .5, .1, L - .8, 'rubber'))
    if c.full:
        for y in q['bars']: c.add(box(0, y, a + q['bar_z'], 2 * q['grille'][0] - .1, .012, .03, 'grey'))
        for z, y0, yb in q['gaps']:
            for sg in (1, -1): c.inlay(X([(a + z - .004, y0), (a + z + .004, y0), (a + z + .004, yb), (a + z - .004, yb)], sg, 'rubber'), .008, 'rubber') # door gap that follows the flank
        for sg in (1, -1):
            for z in q['handles']: c.add(bevel(box(sg * (hw - .052), y1 - .075, a + z, .035, .032, .19, 'paint'), .012, 2))
            z, y = q['mirror']; c.add(bevel(box(sg * (hw + .09), y, a + z, .19, .135, .1, 'paint'), .04, 3), box(sg * (hw + .09), y, a + z + .049, .15, .1, .008, 'chrome'), box(sg * (hw - .03), y - .045, a + z - .005, .1, .035, .05, 'plastic', .01))
        for z in q['wipers']: c.add(tube([(z[0], z[1], a + z[2]), (z[3], z[4], a + z[5])], .008, 'plastic', 4))
        sx, sy, sz, rows, dash = q['seats']; cabin(c, sx, sy, a + sz, (0,), dash, 2 * hw - .42); [c.add(*seat(sg * sx, sy, a + sz + z, 'seat', .62, .54)) for z in rows[1:] for sg in (1, -1)]; c.liner(.04, .5, 'cloth', ext([(a + tz[0][0] + .1, 0), (a + tz[-1][0] - .1, 0), (a + tz[-1][0] - .1, 3), (a + tz[0][0] + .1, 3)], 'x', -2, 2, 'cloth'))
        c.add(box(0, q['plate'], b - .008, .31, .155, .012, 'white'), box(0, .43, a - .006, .31, .155, .012, 'white'))
    return c, dict(zf=zf, zr=zr, eye=(-q['seats'][0], q['seats'][1], a + q['seats'][2]))
SEDAN = dict(L=4.66, hw=.905, H=1.445, R=.33, belt=.93, roof=.6, axles=(.92, 3.62), nose=(.36, .3), tail=(.24, .22), wrap=(.62, .4),
    low=[(.14, .2), (.03, .3), (0, .52), (.05, .68), (.22, .76), (1.28, .95), (2.4, .97), (3.9, 1.03), (4.55, 1.05), (4.63, .98), (4.66, .7), (4.62, .42), (4.5, .26)], lowr=[.03, .08, .1, .1, .22, .5, .4, .3, .1, .08, .15, .08, .05],
    top=[(1.12, .86), (1.98, 1.34), (2.3, 1.43), (2.9, 1.445), (3.36, 1.385), (4.12, 1.0), (4.12, .86)], topr=[0, .3, .3, .35, .4, .1, 0],
    panes=[([(1.66, 1.0), (2.5, .995), (2.5, 1.345), (2.16, 1.325)], [.03, .03, .03, .12]), ([(2.6, .995), (3.34, 1.0), (3.4, 1.05), (3.2, 1.29), (2.98, 1.345), (2.6, 1.35)], [.03, .05, .05, .08, .08, .03]), ([(3.42, 1.02), (3.66, 1.04), (3.34, 1.235)], [.03, .03, .03])],
    screen=(.73, .57, .985, 1.36, (1.1, 2.3)), rear=(.68, .55, 1.06, 1.35, (3.1, 4.3)), grille=(.5, .56, .56, .66), intake=(.6, .5, .27, .47), head=[(.56, .6), (.9, .64), (.92, .745), (.56, .7)], amber=[(.68, .4), (.82, .41), (.82, .45), (.68, .44)],
    tail_l=[(.42, .84), (.93, .82), (.93, .96), (.42, .94)], plate=.72, bars=(.585, .61, .635), bar_z=.045, gaps=[(1.5, .32, .94), (2.55, .3, .95), (3.42, .62, .97)], handles=(2.36, 3.26), mirror=(1.72, 1.03), wipers=[(-.55, .985, 1.33, .05, 1.0, 1.36), (.1, .985, 1.3, .6, 1.0, 1.34)], seats=(.36, .42, 2.52, (0, .72), .86))
HATCH = dict(L=4.24, hw=.895, H=1.48, R=.325, belt=.95, roof=.6, axles=(.86, 3.46), nose=(.34, .28), tail=(.2, .2), wrap=(.6, .36),
    low=[(.13, .2), (.03, .3), (0, .54), (.05, .72), (.22, .8), (1.14, .98), (2.4, .99), (3.8, 1.04), (4.17, 1.02), (4.24, .78), (4.22, .44), (4.12, .26)], lowr=[.03, .08, .1, .1, .22, .4, .4, .3, .1, .12, .08, .05],
    top=[(1.0, .88), (1.8, 1.36), (2.12, 1.465), (2.8, 1.48), (3.5, 1.42), (3.72, 1.38), (4.13, 1.0), (4.13, .88)], topr=[0, .3, .3, .4, .2, .1, .1, 0],
    panes=[([(1.5, 1.02), (2.32, 1.015), (2.32, 1.375), (1.98, 1.355)], [.03, .03, .03, .12]), ([(2.42, 1.015), (3.14, 1.02), (3.22, 1.08), (3.1, 1.35), (2.42, 1.38)], [.03, .05, .05, .07, .03]), ([(3.32, 1.07), (3.62, 1.1), (3.5, 1.27), (3.24, 1.33)], [.03, .04, .05, .03])],
    screen=(.73, .57, 1.005, 1.39, (.95, 2.12)), rear=(.66, .56, 1.08, 1.345, (3.45, None)), grille=(.46, .52, .6, .69), intake=(.58, .48, .28, .5), head=[(.52, .64), (.88, .68), (.91, .81), (.56, .75)], amber=[(.66, .42), (.8, .43), (.8, .47), (.66, .46)],
    tail_l=[(.58, .84), (.92, .84), (.92, 1.0), (.62, 1.0)], plate=.74, bars=(.62, .645, .67), bar_z=.045, gaps=[(1.36, .32, .97), (2.37, .3, .97), (3.24, .62, 1.0)], handles=(2.18, 3.06), mirror=(1.56, 1.05), wipers=[(-.55, 1.005, 1.19, .05, 1.02, 1.22), (.1, 1.005, 1.16, .6, 1.02, 1.2)], seats=(.36, .46, 2.34, (0, .72), .89))
MINI = dict(L=5.1, hw=.985, H=1.77, R=.345, belt=1.02, roof=.72, axles=(.98, 4.02), nose=(.38, .3), tail=(.18, .16), wrap=(.66, .32),
    low=[(.13, .21), (.03, .32), (0, .58), (.05, .78), (.22, .88), (1.06, 1.05), (2.6, 1.06), (4.6, 1.08), (5.03, 1.06), (5.1, .8), (5.09, .46), (5.0, .28)], lowr=[.03, .08, .1, .1, .22, .4, .4, .3, .1, .12, .08, .05],
    top=[(.86, .94), (1.86, 1.6), (2.2, 1.73), (3.0, 1.77), (4.4, 1.745), (4.78, 1.69), (5.03, 1.05), (5.03, .94)], topr=[0, .3, .35, .5, .3, .12, .1, 0],
    panes=[([(1.36, 1.1), (1.62, 1.1), (1.62, 1.3)], [.03, .03, .04]), ([(1.7, 1.095), (2.55, 1.09), (2.55, 1.6), (2.12, 1.585), (1.7, 1.33)], [.03, .03, .03, .1, .04]), ([(2.65, 1.09), (3.62, 1.09), (3.62, 1.605), (2.65, 1.605)], .035), ([(3.72, 1.09), (4.56, 1.1), (4.64, 1.18), (4.5, 1.58), (3.72, 1.605)], [.03, .06, .06, .08, .03])],
    screen=(.8, .68, 1.075, 1.63, (.8, 2.2)), rear=(.76, .66, 1.16, 1.63, (4.5, None)), grille=(.5, .58, .64, .76), intake=(.64, .54, .3, .53), head=[(.6, .7), (.96, .74), (.99, .9), (.62, .83)], amber=[(.72, .44), (.88, .45), (.88, .49), (.72, .48)],
    tail_l=[(.72, .86), (1.0, .86), (1.0, 1.12), (.78, 1.12)], plate=.8, bars=(.67, .7, .73), bar_z=.045, gaps=[(1.5, .34, 1.04), (2.6, .32, 1.05), (3.67, .32, 1.05)], handles=(2.42, 2.8), mirror=(1.8, 1.16), wipers=[(-.62, 1.075, 1.05, .05, 1.09, 1.08), (.1, 1.075, 1.02, .68, 1.09, 1.06)], seats=(.4, .6, 2.42, (0, .95, 1.75), 1.0))
CROSS = dict(L=4.52, hw=.925, H=1.665, R=.355, belt=1.06, roof=.655, axles=(.9, 3.6), nose=(.36, .28), tail=(.2, .2), wrap=(.6, .36),
    low=[(.13, .27), (.03, .38), (0, .64), (.05, .84), (.2, .93), (1.16, 1.09), (2.5, 1.1), (4.0, 1.15), (4.44, 1.13), (4.52, .88), (4.5, .52), (4.4, .33)], lowr=[.03, .08, .1, .1, .2, .4, .4, .3, .1, .12, .08, .05],
    top=[(1.02, .99), (1.84, 1.54), (2.16, 1.65), (2.9, 1.665), (3.72, 1.61), (3.98, 1.56), (4.42, 1.12), (4.42, .99)], topr=[0, .3, .3, .4, .2, .1, .1, 0],
    panes=[([(1.56, 1.135), (2.42, 1.13), (2.42, 1.55), (2.04, 1.53)], [.03, .03, .03, .12]), ([(2.52, 1.13), (3.28, 1.135), (3.36, 1.2), (3.24, 1.53), (2.52, 1.555)], [.03, .05, .05, .07, .03]), ([(3.46, 1.19), (3.84, 1.22), (3.72, 1.45), (3.38, 1.51)], [.03, .04, .05, .03])],
    screen=(.76, .61, 1.12, 1.57, (.95, 2.16)), rear=(.68, .59, 1.2, 1.52, (3.7, None)), grille=(.5, .56, .68, .84), intake=(.6, .5, .36, .58), head=[(.56, .76), (.9, .8), (.94, .93), (.6, .88)], amber=[(.68, .5), (.83, .51), (.83, .55), (.68, .54)],
    tail_l=[(.56, .94), (.95, .94), (.95, 1.09), (.6, 1.09)], plate=.82, bars=(.71, .745, .78, .81), bar_z=.045, gaps=[(1.42, .4, 1.08), (2.47, .38, 1.08), (3.38, .72, 1.12)], handles=(2.28, 3.2), mirror=(1.62, 1.18), wipers=[(-.56, 1.12, 1.2, .05, 1.135, 1.23), (.1, 1.12, 1.17, .62, 1.135, 1.21)], seats=(.37, .6, 2.42, (0, .76), 1.02))
SUV = dict(L=4.98, hw=.99, H=1.8, R=.38, belt=1.14, roof=.73, axles=(.94, 3.88), nose=(.34, .26), tail=(.17, .16), wrap=(.6, .34),
    low=[(.12, .3), (.03, .42), (0, .7), (.04, .94), (.17, 1.03), (1.2, 1.17), (2.6, 1.18), (4.5, 1.2), (4.9, 1.18), (4.98, .94), (4.97, .56), (4.88, .36)], lowr=[.03, .08, .1, .1, .16, .4, .4, .3, .1, .12, .08, .05],
    top=[(1.12, 1.06), (1.86, 1.66), (2.16, 1.78), (3.0, 1.8), (4.3, 1.775), (4.62, 1.72), (4.91, 1.17), (4.91, 1.06)], topr=[0, .3, .3, .5, .3, .12, .1, 0],
    panes=[([(1.68, 1.215), (2.48, 1.21), (2.48, 1.66), (2.06, 1.64)], [.03, .03, .03, .1]), ([(2.58, 1.21), (3.42, 1.21), (3.42, 1.665), (2.58, 1.665)], .035), ([(3.52, 1.21), (4.4, 1.22), (4.46, 1.28), (4.34, 1.63), (3.52, 1.66)], [.03, .06, .06, .08, .03])],
    screen=(.82, .69, 1.2, 1.69, (1.05, 2.18)), rear=(.77, .68, 1.27, 1.68, (4.38, None)), grille=(.54, .6, .74, .93), intake=(.66, .56, .4, .62), head=[(.62, .8), (.97, .84), (1.0, 1.0), (.64, .96)], amber=[(.74, .54), (.9, .55), (.9, .59), (.74, .58)],
    tail_l=[(.74, .93), (1.0, .93), (1.0, 1.17), (.78, 1.17)], plate=.88, bars=(.78, .82, .86, .9), bar_z=.045, gaps=[(1.52, .44, 1.16), (2.53, .42, 1.17), (3.47, .42, 1.18)], handles=(2.34, 3.28), mirror=(1.76, 1.28), wipers=[(-.62, 1.2, 1.26, .05, 1.215, 1.29), (.1, 1.2, 1.23, .68, 1.215, 1.27)], seats=(.4, .72, 2.46, (0, .88, 1.6), 1.12))
cross = lambda lod: saloon(lod, CROSS); suv = lambda lod: saloon(lod, SUV); sedan = lambda lod: saloon(lod, SEDAN); hatch = lambda lod: saloon(lod, HATCH); minivan = lambda lod: saloon(lod, MINI)

def cargovan(lod):
    global HUB
    c = Car(lod); HUB = R = .36; L = 5.95; a = -L / 2; b = L / 2; hw = 1.0; n = 4 if c.full else 2 if lod == 1 else 0; zf, zr = a + .98, a + 4.72
    side = rnd([(a + .08, .28), (a, .45), (a + .02, .8), (a + .16, 1.04), (a + .95, 1.34), (a + 1.72, 2.26), (a + 2.1, 2.52), (a + 2.7, 2.6), (b - .1, 2.58), (b, 2.3), (b, .5), (b - .06, .34)], [.02, .08, .15, .15, .2, .4, .35, .3, .12, .3, .05, .03], n)
    fr = rnd(mirror([(hw - .05, .28), (hw, .5), (hw + .01, 1.0), (hw - .02, 1.4), (hw - .12, 2.35), (hw - .24, 2.62)]), [.02, .1, .2, .2, .25, .12] * 2 if n else 0, n and 2); plan = rnd([(-hw - .01, a), (hw + .01, a), (hw + .01, b), (-hw - .01, b)], [.42, .42, .08, .08], 7 if c.full else 3 if lod == 1 else 1)
    c.shell = lambda d: solid(side, fr, plan, 'paint', d); c.body = c.shell(0)
    if lod == 3: c.arches([zf, zr], R + .05, hw); return c, dict(zf=zf, zr=zr)
    X = lambda P, sg, s='gloss': ext(P, 'x', 0 if sg > 0 else -3, 3 if sg > 0 else 0, s); k = 3 if c.full else 0; Z = lambda P, f, s='gloss': ext(P, 'z', -9 if f else 0, a + 2.05 if f else 9, s)
    for sg in (1, -1):
        c.inlay(X(rnd([(a + 1.3, 1.32), (a + 2.36, 1.3), (a + 2.36, 2.06), (a + 1.86, 2.06)], [.05, .05, .06, .14], k), sg), .012, 'glass', True)
        if c.hi: c.inlay(X([(a + 2.55, 1.02), (b - .3, 1.02), (b - .3, 1.08), (a + 2.55, 1.08)], sg), .008, 'plastic')
    c.inlay(Z(rnd(mirror([(.86, 1.36), (.74, 2.2)]), .09, k), True), .012, 'glass', True)
    for sg in (1, -1): c.inlay(Z(rnd([(sg * .1, 1.42), (sg * .76, 1.42), (sg * .7, 2.08), (sg * .1, 2.08)], .05, k), False), .012, 'gloss')
    c.inlay(ext(rnd(mirror([(.58, .72), (.52, .96)]), .05, k), 'z', -9, 0, 'gloss'), .025, 'gloss'); c.inlay(ext(rnd(mirror([(.8, .38), (.74, .56)]), .04, k), 'z', -9, 0, 'plastic'), .02, 'plastic')
    for sg in (1, -1): c.inlay(ext(rnd([(sg * .6, .82), (sg * .97, .86), (sg * .95, 1.12), (sg * .66, 1.0)], .04, k), 'z', -9, 0, 'plastic'), .01, 'lens_head')
    lamps_pair(c, .86, .98, .9, 1.36, False, .01, r=.02)
    if c.hi: lamps_pair(c, .86, .98, .8, .88, False, .01, 'lens_amber', .01)
    c.arches([zf, zr], R + .07, hw, .34); c.add(box(0, .46, a + .02, 1.6, .18, .16, 'plastic', .06 if c.hi else 0, 2), box(0, .42, b + .03, 1.9, .16, .16, 'plastic', .04 if c.hi else 0, 2))
    if c.full:
        for zc in (zf, zr):
            for sg in (1, -1): c.add(half_ring(sg * (hw + .004), HUB, zc, R + .065, R + .1, sg, .012, 'plastic'))
        for y in (.79, .85, .91): c.add(box(0, y, a + .03, 1.06, .014, .02, 'grey'))
        c.add(box(0, 1.3, b + .001, .012, 1.8, .008, 'rubber')); c.add(box(hw + .001, 1.35, a + 3.7, .008, 1.7, .01, 'rubber'))
        cab_details(c, hw + .004, 1.26, [(a + 1.24, .5, 1.28), (a + 2.42, .4, 1.9)], (a + 2.24,), a + 1.5, 1.5, True); cabin(c, .42, .88, a + 2.12, (0,), 1.22, 1.6); c.liner(.035, .75, 'cloth', ext([(a + .9, 0), (a + 2.8, 0), (a + 2.8, 3), (a + .9, 3)], 'x', -2, 2, 'cloth'))
    plates(c, a, b, .46, .72); return c, dict(zf=zf, zr=zr, eye=(-.42, .88, a + 2.12))

def stepvan(lod):
    global HUB
    c = Car(lod); HUB = R = .4; L = 7.1; a = -L / 2; b = L / 2; hw = 1.1; n = 3 if c.full else 2 if lod == 1 else 0; zf, zr = a + 1.0, a + 5.0
    side = rnd([(a + .06, .42), (a, .6), (a, 1.0), (a + .12, 1.18), (a + .5, 1.34), (a + .86, 2.72), (a + 1.1, 2.92), (b - .06, 2.92), (b, 2.8), (b, .62), (b - .04, .5)], [.03, .05, .1, .1, .12, .2, .15, .06, .06, .03, .02], n)
    fr = rnd(mirror([(hw - .02, .42), (hw, .6), (hw, 2.78), (hw - .14, 2.92)]), .05, 2 if n else 0); plan = rnd([(-hw, a), (hw, a), (hw, b), (-hw, b)], [.26, .26, .06, .06], 5 if c.full else 2 if lod == 1 else 1)
    c.shell = lambda d: solid(side, fr, plan, 'paint', d); c.body = c.shell(0)
    if lod == 3: c.arches([zf, zr], R + .05, hw); return c, dict(zf=zf, zr=zr)
    X = lambda P, sg, s='gloss': ext(P, 'x', 0 if sg > 0 else -3, 3 if sg > 0 else 0, s); k = 3 if c.full else 0; Z = lambda P, f, s='gloss': ext(P, 'z', -9 if f else 0, 0 if f else 9, s)
    for sg in (1, -1): c.inlay(X(rect(a + 1.02, 1.42, a + 1.78, 2.42, .06, k), sg), .012, 'glass', True)
    if c.hi:
        for sg in (1, -1): c.inlay(X([(a + 1.95, 2.6), (b - .1, 2.6), (b - .1, 2.66), (a + 1.95, 2.66)], sg), .006, 'grey'); c.inlay(X([(a + 1.95, .72), (b - .1, .72), (b - .1, .8), (a + 1.95, .8)], sg), .006, 'plastic')
    for sg in (1, -1): c.inlay(ext(rnd([(sg * .03, 1.42), (sg * .98, 1.42), (sg * .96, 2.5), (sg * .03, 2.5)], .06, k), 'z', -9, 0, 'glass'), .012, 'glass', True)
    c.inlay(Z(rect(-.55, .72, .55, 1.06, .04, k), True), .02, 'plastic'); lamps_pair(c, .7, .9, .8, 1.0, True, .012, r=.09); lamps_pair(c, .92, 1.04, 1.0, 1.36, False, .01, r=.02)
    if c.hi: lamps_pair(c, .7, .9, .7, .76, True, .012, 'lens_amber', .01); c.inlay(Z(rect(-.8, .78, .8, 2.62, .03, 0), False), .012, 'paint'); lamps_pair(c, .7, .95, 2.74, 2.8, False, .008, 'lens_tail', .01)
    c.arches([zf, zr], R + .08, hw, .4); c.add(box(0, .56, a - .05, 2.0, .2, .14, 'plastic', .03 if c.hi else 0), box(0, .5, b + .1, 2.1, .14, .24, 'steel', .02 if c.hi else 0))
    if c.full:
        for y in (.8, .88, .96): c.add(box(0, y, a + .012, 1.06, .016, .02, 'grey'))
        for i in range(5): c.add(box(0, .95 + i * .36, b - .008, 1.58, .012, .012, 'rubber'))
        for zc in (zf, zr):
            for sg in (1, -1): c.add(half_ring(sg * hw, HUB, zc, R + .075, R + .11, sg, .014, 'plastic'))
        cab_details(c, hw, 1.4, [(a + .98, .5, 2.6), (a + 1.84, .5, 2.6)], (a + 1.7,), a + .75, 1.85, True); cabin(c, .5, .98, a + 1.7, (0,), 1.3, 1.8); c.liner(.035, .8, 'cloth', ext([(a + .5, 0), (a + 2.4, 0), (a + 2.4, 3), (a + .5, 3)], 'x', -2, 2, 'cloth'))
    plates(c, a, b, .56, .68); return c, dict(zf=zf, zr=zr, eye=(-.5, .98, a + 1.7))

def cabover(c, a, hw, y0, H, Lc):
    """square truck cab standing over the front axle"""
    n = 3 if c.full else 2 if c.lod == 1 else 0; side = rnd([(a + .04, y0), (a, y0 + .2), (a + .02, 1.25), (a + .3, H - .12), (a + .52, H), (a + Lc, H), (a + Lc, y0)], [.03, .06, .15, .18, .15, .05, .02], n); fr = rnd(mirror([(hw - .02, y0), (hw, y0 + .2), (hw, 1.4), (hw - .08, H - .14), (hw - .2, H)]), .06, 2 if n else 0); plan = rnd([(-hw, a), (hw, a), (hw, a + Lc), (-hw, a + Lc)], [.24, .24, .05, .05], 5 if c.full else 2 if c.lod == 1 else 1)
    c.shell = lambda d: solid(side, fr, plan, 'paint', d); c.body = c.shell(0)
    if c.lod == 3: return
    X = lambda P, sg, s='gloss': ext(P, 'x', 0 if sg > 0 else -3, 3 if sg > 0 else 0, s); k = 3 if c.full else 0
    for sg in (1, -1): c.inlay(X(rnd([(a + .3, 1.32), (a + Lc - .22, 1.32), (a + Lc - .22, H - .3), (a + .46, H - .3)], .06, k), sg), .012, 'glass', True)
    c.inlay(ext(rnd(mirror([(hw - .1, 1.28), (hw - .2, H - .25)]), .08, k), 'z', -9, a + .6, 'glass'), .012, 'glass', True); c.inlay(ext(rect(-.62, .86, .62, 1.08, .04, k), 'z', -9, a + .5, 'gloss'), .015, 'gloss')
    lamps_pair(c, hw - .34, hw - .08, y0 + .08, y0 + .24, True, .012, r=.04)
    if c.hi: lamps_pair(c, hw - .34, hw - .08, y0 + .27, y0 + .32, True, .012, 'lens_amber', .01)
    if c.full: cab_details(c, hw + .002, 1.3, [(a + .26, y0 + .1, 1.3), (a + Lc - .14, y0 + .1, H - .25)], (a + Lc - .32,), a + .16, 1.75, True); cabin(c, .5, 1.0, a + Lc - .62, (0,), 1.24, 1.7); c.liner(.035, y0 + .3)
def trucktail(c, b, w):
    if not c.hi: c.add(*[box(sg * (w - .16), .86, b - .02, .24, .14, .06, 'lens_tail') for sg in (1, -1)]); return
    for sg in (1, -1): c.add(box(sg * (w - .16), .86, b - .02, .28, .16, .06, 'plastic', .01), box(sg * (w - .21), .86, b + .014, .14, .11, .02, 'lens_tail'), box(sg * (w - .09), .86, b + .014, .07, .11, .02, 'lens_amber'))
def boxtruck(lod):
    global HUB
    c = Car(lod); HUB = R = .42; L = 7.6; a = -L / 2; b = L / 2; cabover(c, a, 1.02, .5, 2.28, 1.72); zf, zr = a + 1.08, a + 5.2; B0 = a + 1.86; bw = 1.2
    if lod < 3: c.arches([zf], R + .08, 1.02, .4)
    c.add(box(0, 2.02, (B0 + b) / 2, bw * 2, 2.24, b - B0, 'white', .025 if c.hi else 0))
    if lod == 3: return c, dict(zf=zf, zr=zr)
    c.add(box(0, .74, .4, .8, .2, L - 1.2, 'plastic')); trucktail(c, b, 1.15)
    if c.hi:
        for sg in (1, -1): c.add(box(sg * (bw + .004), .94, (B0 + b) / 2, .02, .08, b - B0, 'steel'), box(sg * (bw + .004), 3.1, (B0 + b) / 2, .02, .07, b - B0, 'steel')); c.add(box(sg * .85, .55, zr + .72, .6, .5, .02, 'rubber'))
        c.add(box(0, 2.02, b + .012, 2.18, 2.0, .03, 'grey', .01), box(0, .5, b - .1, 2.1, .1, .1, 'steel'), box(-.8, .62, -.3, .5, .4, .9, 'plastic', .05))
    if c.full:
        for i in range(6): c.add(box(0, 1.2 + i * .33, b + .029, 2.12, .012, .008, 'rubber'))
        for sg in (1, -1):
            for i in range(9): c.add(box(sg * (bw + .003), 2.02, B0 + .3 + i * .62, .008, 2.05, .03, 'grey'))
            c.add(half_ring(sg * 1.02, HUB, zf, R + .075, R + .11, sg, .014, 'plastic'))
        for x in (-.7, -.35, 0, .35, .7): c.add(box(x, 3.1, B0 - .01, .1, .04, .03, 'lens_amber'))
    return c, dict(zf=zf, zr=zr, eye=(-.5, 1.0, a + 1.1), dual=1)
def refuse(lod):
    global HUB
    c = Car(lod); HUB = R = .5; L = 9.0; a = -L / 2; b = L / 2; cabover(c, a, 1.2, .55, 2.75, 1.9); zf, zr = a + 1.35, a + 5.9; B0 = a + 2.05; hw = 1.24; n = 3 if c.full else 1
    if lod < 3: c.arches([zf], R + .08, 1.2, .45)
    f = rnd(mirror([(hw - .2, 1.05), (hw, 1.4), (hw, 2.9), (hw - .3, 3.35)]), .2, n if lod < 3 else 0); body = ext(f, 'z', B0, b - 1.75, 'white'); c.add(bevel(body, .03, 1) if c.full else body)
    hop = rnd([(b - 1.78, 1.0), (b - .2, .72), (b, .95), (b, 1.5), (b - .35, 1.9), (b - .5, 2.9), (b - .85, 3.35), (b - 1.78, 3.35)], [0, .1, .1, .05, .1, .3, .2, 0], n if lod < 3 else 0); h = ext(hop, 'x', -hw + .02, hw - .02, 'white')
    if lod < 3: boolean(h, ext([(b - .95, 1.12), (b + 1, .98), (b + 1, 2.3), (b - .6, 2.45), (b - 1.0, 1.9)], 'x', -hw + .14, hw - .14, 'plastic'), 'DIFFERENCE')
    c.add(h)
    if lod == 3: return c, dict(zf=zf, zr=zr)
    c.add(box(0, .84, .2, .9, .26, L - 1.4, 'plastic')); trucktail(c, b - .02, 1.2)
    if c.hi:
        for sg in (1, -1):
            for i in range(4): c.add(box(sg * (hw + .01), 2.15, B0 + .5 + i * 1.3, .05, 1.5, .09, 'grey'))
            c.add(tube([(sg * (hw + .03), 1.3, b - .1), (sg * (hw + .03), 2.2, b - .35)], .02, 'yellow', 5), box(sg * 1.0, .7, zr + .75, .5, .6, .02, 'rubber'), tube([(sg * (hw - .05), 3.2, b - 1.75), (sg * (hw + .06), 1.7, b - .75)], .045, 'steel', 6))
        c.add(box(0, 3.42, B0 + .3, .5, .12, .16, 'lens_amber', .03))
    if c.full:
        for sg in (1, -1): c.add(half_ring(sg * 1.2, HUB, zf, R + .075, R + .12, sg, .014, 'plastic'))
    return c, dict(zf=zf, zr=zr, eye=(-.55, 1.12, a + 1.28), dual=1)

def moto(lod):
    """standard motorcycle and its rider in one body; wheels apart on the near level"""
    global HUB
    c = Car(lod); HUB = R = .31; zf, zr = -.73, .71; m = 0 if lod == 0 else 1; N = [9, 6, 5, 4][lod]; V = [7, 5, 4, 3][lod]; c.shell = None
    E = lambda p, r, s, rot=0: c.add(ell(p, r, s, N, V, rot)); T = lambda p, r, s, r2=None: c.add(tube(p, r, s, [7, 5, 4, 3][lod], r2))
    c.body = ell((0, .84, -.18), (.15, .13, .29), 'paint', N + 3, V + 1, .12)                                     # tank
    E((0, .5, 0), (.17, .18, .24), 'grey'); E((0, .8, .32), (.13, .055, .34), 'plastic', -.08); E((0, .84, .62), (.09, .06, .2), 'paint', -.25)   # engine, saddle, tail
    if lod < 3:
        for sg in (1, -1): T([(sg * .09, .3, zf), (sg * .09, .66, -.56), (sg * .08, .96, -.42)], .026, 'chrome'); T([(sg * .08, .4, .1), (sg * .1, .31, zr)], .03, 'grey')
        T([(.34, 1.02, -.3), (.1, .99, -.42), (-.1, .99, -.42), (-.34, 1.02, -.3)], .016, 'plastic'); T([(.14, .42, -.1), (.17, .28, .15), (.18, .36, .75)], .045, 'chrome'); T([(0, .62, -.4), (0, .7, .2)], .04, 'plastic')
        E((0, .86, -.56), (.1, .1, .07), 'plastic'); c.add(ell((0, .86, -.6), (.083, .083, .05), 'lens_head', N, V)); c.add(box(0, .82, .8, .14, .05, .03, 'lens_tail'))
        c.add(half_ring(-.05, .31, zf, .32, .345, 1, .1, 'plastic', 8 if m else 12))
    if lod: # wheels baked in
        for z in (zf, zr): c.add(lathe([(-.05, .2), (-.05, .31), (.05, .31), (.05, .2), (-.05, .2)], [0, 12, 8, 5][lod], 'rubber', (0, .31, z)))
    elif True: T([(-.26, .33, .08), (-.06, .33, .08)], .012, 'grey'); T([(.26, .33, .08), (.06, .33, .08)], .012, 'grey')
    # rider: jacket takes the shirt colour, helmet dark
    c.add(tube([(0, .92, .3), (0, 1.12, .24), (0, 1.34, .12), (0, 1.46, .04)], .165, 'shirt', N + 1, .14)); E((0, 1.42, .07), (.215, .1, .12), 'shirt', .3); E((0, 1.66, -.03), (.13, .145, .155), 'gloss'); E((0, 1.655, -.075), (.112, .07, .118), 'glass')
    for sg in (1, -1): T([(sg * .19, 1.41, .05), (sg * .29, 1.2, -.06), (sg * .3, 1.04, -.28)], .058, 'shirt', .042); T([(sg * .1, .92, .28), (sg * .2, .8, -.1), (sg * .2, .4, .06)], .085, 'denim', .055); c.add(box(sg * .21, .33, .02, .09, .09, .26, 'plastic', .02 if not lod else 0)); E((sg * .3, 1.03, -.3), (.045, .045, .06), 'plastic')
    return c, dict(zf=zf, zr=zr)
def driver(lod):
    """driver from the hips up, hands on a wheel .42 m ahead; origin on the seat"""
    c = Car(lod); c.body = tube([(0, .02, .06), (0, .25, .1), (0, .46, .09), (0, .56, .06)], .17, 'shirt', 9, .13); c.add(ell((0, .5, .06), (.215, .1, .11), 'shirt', 9, 6), tube([(0, .55, .05), (0, .66, .03)], .055, 'skin', 6), ell((0, .75, .0), (.078, .115, .1), 'skin', 9, 7), ell((0, .79, .025), (.088, .1, .1), 'hair', 9, 6))
    for sg in (1, -1): c.add(tube([(sg * .2, .5, .06), (sg * .25, .26, -.06), (sg * .15, .34, -.36)], .05, 'shirt', 6, .036), ell((sg * .14, .35, -.39), (.04, .045, .05), 'skin', 6, 5), tube([(sg * .1, .06, .02), (sg * .12, .12, -.42)], .08, 'denim', 6))
    return c, dict(zf=0, zr=0)
def topper(lod): c = Car(lod); c.body = bevel(ext(mirror([(.3, 0), (.24, .15)]), 'z', -.08, .08, 'signal'), .02, 2); c.add(box(0, .0, 0, .66, .03, .2, 'plastic')); return c, dict(zf=0, zr=0)
def wheel_truck():
    return [lathe([(-.3, .62), (-.33, .72), (-.31, .95), (-.26, 1), (.26, 1), (.31, .95), (.33, .72), (.3, .62)], 24, 'rubber'), lathe([(.3, .62), (.32, .6), (.24, .56), (.1, .5), (.08, .3), (.16, .27), (.2, .22), (.2, .001)], 24, ['steel'] * 4 + ['grey'] * 3), lathe([(-.3, .62), (-.32, .6), (-.24, .56), (-.1, .5), (-.08, .3), (-.16, .27), (-.2, .22), (-.2, .001)], 24, ['steel'] * 4 + ['grey'] * 3)] + [box(sx * .1, .4 * math.cos(q), .4 * math.sin(q), .05, .06, .06, 'grey') for sx in (1, -1) for q in (2 * pi * k / 8 for k in range(8))]
def wheel_moto():
    o = [lathe([(-.1, .74), (-.17, .84), (-.1, .98), (0, 1), (.1, .98), (.17, .84), (.1, .74)], 22, 'rubber'), lathe([(.1, .74), (.08, .7), (-.08, .7), (-.1, .74)], 22, 'alloy'), lathe([(-.12, .001), (-.12, .14), (.12, .14), (.12, .001)], 10, 'alloy'), lathe([(.13, .3), (.15, .3), (.15, .42), (.13, .42), (.13, .3)], 16, 'chrome')]
    for k in range(5): q = 2 * pi * k / 5; o.append(tube([(0, .1 * math.cos(q), .1 * math.sin(q)), (0, .72 * math.cos(q + .15), .72 * math.sin(q + .15))], .05, 'alloy', 4))
    return o

# ---------------------------------------------------------------- mesh out
def gather(objs):
    V = []; F = []; S = []; o0 = 0
    for o in objs:
        me = o.data; me.calc_loop_triangles(); nv = len(me.vertices); v = np.zeros(nv * 3); me.vertices.foreach_get('co', v); nt = len(me.loop_triangles); f = np.zeros(nt * 3, int); me.loop_triangles.foreach_get('vertices', f); s = np.zeros(nt, int); me.loop_triangles.foreach_get('material_index', s)
        V.append(v.reshape(-1, 3)); F.append(f.reshape(-1, 3) + o0); S.append(s); o0 += nv
    return np.vstack(V), np.vstack(F), np.concatenate(S)
def clean(V, F, S):
    a = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); k = (np.linalg.norm(a, axis=1) > 2e-9) & (S != ID['drop']) ; return F[k], S[k]
def corners(V, F, S, crease):
    """one vertex per position, slot and normal; normals averaged over the faces within the crease angle"""
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); ar = np.linalg.norm(fn, axis=1); fu = fn / ar[:, None]; key = np.round(V, 4); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); adj = {}
    for i, f in enumerate(F):
        for q in f: adj.setdefault(inv[q], []).append(i)
    cs = math.cos(math.radians(crease)); P = []; N = []; T = []; I = []; m = {}
    for i, f in enumerate(F):
        for q in f:
            l = np.array(adj[inv[q]]); l = l[(fu[l] @ fu[i]) >= cs]; nn = fn[l].sum(0); d = np.linalg.norm(nn); nn = nn / d if d > 1e-12 else fu[i]; k = (inv[q], S[i], *np.round(nn * 40).astype(int))
            if k not in m: m[k] = len(P); P.append(V[q]); N.append(nn); T.append(S[i])
            I.append(m[k])
    return np.array(P), np.array(N), np.array(T), np.array(I)
def occlude(P, N, V, F, n=48, reach=1.2, floor=True):
    if floor: V = np.vstack([V, [(-9, 0, -9), (9, 0, -9), (9, 0, 9), (-9, 0, 9)]]); F = np.vstack([F, [(len(V) - 4, len(V) - 3, len(V) - 2), (len(V) - 4, len(V) - 2, len(V) - 1)]])
    t = BVHTree.FromPolygons([tuple(v) for v in V], [tuple(map(int, f)) for f in F]); g = (1 + 5 ** .5) / 2; D = np.array([(math.cos(2 * pi * i / g) * math.sqrt(1 - ((i + .5) / n) ** 2), math.sin(2 * pi * i / g) * math.sqrt(1 - ((i + .5) / n) ** 2), (i + .5) / n) for i in range(n)]); out = np.zeros(len(P))
    for i, (p, m) in enumerate(zip(P, N)):
        u = np.cross(m, [0, 1, 0] if abs(m[1]) < .9 else [1, 0, 0]); u /= np.linalg.norm(u); w = np.cross(m, u); hit = tot = 0.; o = Vector(p + m * .008)
        for d in D:
            r = t.ray_cast(o, Vector(u * d[0] + w * d[1] + m * d[2]), reach); tot += d[2]; hit += d[2] * (1 - (r[3] / reach) ** 1.0) if r[0] is not None else 0
        out[i] = 1 - .8 * hit / tot
    return np.clip(out, .12, 1)
def pack(buf, P, N, T, I, ao):
    lo, hi = P.min(0), P.max(0); ctr = (lo + hi) / 2; half = float((hi - lo).max() / 2 * 1.0001); rec = dict(n=len(P), nt=len(I) // 3, ctr=[round(float(q), 5) for q in ctr], half=half, o=len(buf)); assert len(P) < 65536
    pad = lambda: buf.extend(b'\0' * (len(buf) % 2)); buf += np.round((P - ctr) / half * 32767).astype(np.int16).tobytes(); buf += np.round(N * 127).astype(np.int8).tobytes(); pad(); buf += T.astype(np.uint8).tobytes(); buf += np.clip(ao * 255, 0, 255).astype(np.uint8).tobytes(); pad(); buf += I.astype(np.uint16).tobytes(); buf += b'\0' * (-len(buf) % 4); return rec
def lampbox(P, T, slot, front):
    k = (T == ID[slot]) & (P[:, 0] > 0); q = P[k] if k.any() else P[T == ID[slot]]
    if not len(q): return dict(x=.5, y=.7, z=-1 if front else 1, w=.2, h=.1)
    z = q[:, 2].min() - .006 if front else q[:, 2].max() + .006; return dict(x=round(float((q[:, 0].min() + q[:, 0].max()) / 2), 3), y=round(float((q[:, 1].min() + q[:, 1].max()) / 2), 3), z=round(float(z), 3), w=round(float(np.ptp(q[:, 0])), 3), h=round(float(np.ptp(q[:, 1])), 3))

TYPES = [ # id, builder, name in the game, share among moving cars, share among parked, acceleration, top speed factor, half track, wheel style (car styles 0-3 of cars.bin, 'truck', 'moto'), R
    ('sedan', sedan, 'compact sedan', 3.4, 3.4, 2.4, 1, .755, 3, .33), ('hatch', hatch, 'hatchback', 1.9, 1.9, 2.4, 1, .745, 0, .325), ('cross', cross, 'compact suv', 3.0, 3.0, 2.4, 1, .77, 0, .355), ('suv', suv, 'large suv', 1.6, 1.6, 2.1, 1, .835, 1, .38), ('minivan', minivan, 'minivan', .8, .8, 2.2, 1, .83, 1, .345),
    ('citybus', bus, 'bus', .6, 0, 1.25, .92, 1.1, 'truck', .48), ('pickup2', pickup, 'pickup', 3.0, 2.6, 2.1, 1, .84, 0, .4), ('cargovan', cargovan, 'cargo van', .8, .6, 1.9, .97, .86, 3, .36),
    ('stepvan', stepvan, 'delivery van', .45, .1, 1.5, .92, .93, 'truck', .4), ('boxtruck', boxtruck, 'box truck', .4, .08, 1.3, .92, .9, 'truck', .42), ('refuse', refuse, 'refuse truck', .16, 0, 1.0, .85, 1.02, 'truck', .5), ('moto', moto, 'motorcycle', .55, .12, 3.2, 1.05, 0, 'moto', .31)]
def main():
    want = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; buf = bytearray(); head = dict(slots=SLOTS, types=[], wheels={}, extra={}); prev = os.environ.get('CARS_PREV')
    for tid, fn, name, wm, wp, acc, vm, track, ws, R in TYPES:
        if want and tid not in want: continue
        rec = dict(id=tid, name=name, weight=wm, parked=wp, accel=acc, vmax=vm, track=track, wheel=ws, R=R, bus=name == 'bus', lods=[], glass=None); tri = []
        for lod in range(4):
            reset(); c, info = fn(lod); objs = [c.body] + c.parts; V, F, S = gather(objs); F, S = clean(V, F, S)
            if lod == 0:
                g = S == ID['glass'];
                if tid == 'moto': g[:] = False
                lamp = np.isin(S, [ID['lens_head'], ID['lens_tail'], ID['lens_amber']]); lo, hi = V[F].reshape(-1, 3).min(0), V[F].reshape(-1, 3).max(0); rec.update(zf=round(info['zf'], 3), zr=round(info['zr'], 3), eye=info.get('eye'), dual=info.get('dual', 0), H=round(float(hi[1]), 3))
                if g.any():
                    P, N, T, I = corners(V, F[g], S[g], 35); rec['glass'] = pack(buf, P, N, T, I, np.ones(len(P)))
                P, N, T, I = corners(V, F[lamp], S[lamp], 40); rec['lamps'] = pack(buf, P, N, T, I, np.ones(len(P))); rec['lf'] = lampbox(P, T, 'lens_head', True); rec['lr'] = lampbox(P, T, 'lens_tail', False); F, S = F[~(g | lamp)], S[~(g | lamp)]
                if tid != 'moto': V, F, S = slice_up(V, F, S); F, S = clean(V, F, S)
                b = c.body.data; vb = np.array([v.co for v in b.vertices]); rec['L'] = round(float(np.ptp(vb[:, 2])), 3) if tid != 'moto' else 2.1; rec['W'] = round(float(np.ptp(vb[:, 0])), 3) if tid != 'moto' else .8
                if tid in ('boxtruck', 'refuse'): rec['L'] = round(float(np.ptp(V[F][:, :, 2])), 3); rec['W'] = 2.45
            elif c.hi and tid not in ('moto',): # wheels baked into the middle level
                w = [lathe([(sg * (rec['track'] - .12), R), (sg * (rec['track'] + .12), R), (sg * (rec['track'] + .121), R * .6), (sg * (rec['track'] + .1), .01)], 12, ['rubber', 'rubber', 'steel'], (0, R, z)) for sg in (1, -1) for z in (info['zf'], info['zr'])]; V, F, S = gather(objs + w); F, S = clean(V, F, S)
            elif lod >= 2 and tid != 'moto':
                w = [lathe([(sg * (rec['track'] - .1), R), (sg * (rec['track'] + .12), R), (sg * (rec['track'] + .12), .01)], 7 if lod == 2 else 5, 'rubber', (0, R, z)) for sg in (1, -1) for z in (info['zf'], info['zr'])]; V, F, S = gather(objs + w); F, S = clean(V, F, S)
            P, N, T, I = corners(V, F, S, 38 if lod < 2 else 30); ao = occlude(P, N, V, F, 48, .55) if lod == 0 else np.interp(P[:, 1], [.2, .7], [.55, 1.]) * np.where(N[:, 1] < -.5, .4, 1); rec['lods'].append(pack(buf, P, N, T, I, ao)); tri.append(len(F))
        rec['hy'], rec['ty'], rec['hx'] = rec['lf']['y'], rec['lr']['y'], rec['lf']['x']; head['types'].append(rec); print('TYPE', tid, 'L', rec['L'], 'W', rec['W'], 'H', rec['H'], 'triangles', tri, 'glass', rec['glass'] and rec['glass']['nt'], 'lamps', rec['lamps']['nt'], flush=True)
    for nm, fn in (('truck', wheel_truck), ('moto', wheel_moto)):
        reset(); V, F, S = gather(fn()); F, S = clean(V, F, S); P, N, T, I = corners(V, F, S, 35); head['wheels'][nm] = pack(buf, P, N, T, I, occlude(P, N, V, F, 24, .5, False)); print('WHEEL', nm, len(F))
    for nm, fn in (('driver', driver), ('topper', topper)):
        reset(); c, _ = fn(0); V, F, S = gather([c.body] + c.parts); F, S = clean(V, F, S); P, N, T, I = corners(V, F, S, 60 if nm == 'driver' else 35); head['extra'][nm] = pack(buf, P, N, T, I, occlude(P, N, V, F, 24, .4, False)); print('EXTRA', nm, len(F))
    h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 4) % 4); z = zlib.compress(struct.pack('<I', len(h)) + h + bytes(buf), 9)
    if not want: open(OUT, 'wb').write(z); print('more.bin', len(z) // 1024, 'KB')
    else: open(OUT.replace('more.bin', 'more_part.bin'), 'wb').write(z)
main()
