"""Masonry for Altgeld Hall: rock-faced stones as real geometry, laid exactly on the stones drawn in the h_altstone texture (altstone_tex.layout()).
A wall is one flat skin with the texture; near the rider every stone also stands 3 to 9 cm proud of the pointing. Only the near level gets the geometry."""
import math
import numpy as np
from shapely.geometry import Polygon, box as sbox, MultiPolygon
from shapely.ops import unary_union
from kit import *
import kit as _kit
Model._fill, Model._slab = _kit._fill, _kit._slab
from altstone_tex import layout, T as TILE
LAY = layout()
class Cyl:
    """Frame on a round shaft: u runs to the right seen from outside (metres on radius r), v up, d into the shaft."""
    def __init__(s, cx, cz, r, th0=0.0): s.cx, s.cz, s.r, s.th0 = cx, cz, r, math.radians(th0)
    def P(s, u, v, d=0.0):
        u, v, d = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float), np.asarray(d, float)); t = s.th0 - u / s.r; R = s.r - d
        return np.stack([s.cx + R * np.cos(t), v + 0 * u, s.cz + R * np.sin(t)], -1)
class Stones:
    """Collects stones; put() writes them into the near model with the ambient shade of the wall behind them."""
    def __init__(s, seed=3): s.rng = np.random.default_rng(seed); s.by = {}
    def _put(s, slot, P, T, UV, A):
        d = s.by.setdefault(slot, [[], [], [], [], 0]); d[0].append(P); d[1].append(np.asarray(T) + d[4]); d[2].append(UV); d[3].append(A); d[4] += len(P)
    def quad(s, slot, F, q, uv, proud, bev=.035, d0=0.0, round_=False):
        """One stone: q = 4 (u,v) corners counter-clockwise, uv = texture metres at the corners."""
        q = np.asarray(q, float); uv = np.asarray(uv, float); c = q.mean(0); r = s.rng; e = max(1e-3, min(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[1]))); k = min(.32, bev / e * 1.6)
        a = q[1] - q[0]; b = q[3] - q[0]; la, lb = np.linalg.norm(a), np.linalg.norm(b); ka, kb = min(.35, bev / la), min(.35, bev / lb)
        g = [(ka, kb), (1 - ka, kb), (1 - ka, 1 - kb), (ka, 1 - kb)]
        bil = lambda Q, x, y: Q[0] * (1 - x) * (1 - y) + Q[1] * x * (1 - y) + Q[2] * x * y + Q[3] * (1 - x) * y
        inn = np.array([bil(q, *t) for t in g]); inU = np.array([bil(uv, *t) for t in g]); dep = proud * (.62 + .6 * r.random(4))
        if not round_:
            x, y = r.uniform(.3, .7), r.uniform(.3, .7); pts = np.vstack([q, inn, [bil(q, x, y)]]); U = np.vstack([uv, inU, [bil(uv, x, y)]]); D = np.r_[np.full(4, 0.0), -dep, -proud * r.uniform(1.0, 1.45)] + d0
            T = [(0, 1, 5), (0, 5, 4), (1, 2, 6), (1, 6, 5), (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7), (4, 5, 8), (5, 6, 8), (6, 7, 8), (7, 4, 8)]; A = np.r_[np.full(4, .5), np.full(4, .95), 1.]
        else:   # two halves, so that the face follows the curve of the shaft
            m = np.array([bil(q, .5, 0), bil(q, .5, 1), bil(q, .5, kb), bil(q, .5, 1 - kb)]); mU = np.array([bil(uv, .5, 0), bil(uv, .5, 1), bil(uv, .5, kb), bil(uv, .5, 1 - kb)])
            pts = np.vstack([q, inn, m]); U = np.vstack([uv, inU, mU]); D = np.r_[np.zeros(4), -dep, 0, 0, -proud * r.uniform(.8, 1.35), -proud * r.uniform(.8, 1.35)] + d0
            T = [(0, 8, 10), (0, 10, 4), (8, 1, 5), (8, 5, 10), (1, 2, 6), (1, 6, 5), (2, 9, 11), (2, 11, 6), (9, 3, 7), (9, 7, 11), (3, 0, 4), (3, 4, 7), (4, 10, 11), (4, 11, 7), (10, 5, 6), (10, 6, 11)]; A = np.r_[np.full(4, .5), np.full(4, .95), .5, .5, 1, 1]
        s._put(slot, F.P(pts[:, 0], pts[:, 1], D), T, U, A)
    def slab(s, slot, F, poly, uvf, proud):
        """A cut stone of any outline (next to arches and copings): straight sides, flat face."""
        poly = Polygon(poly.exterior).simplify(.004); ring = np.array(poly.exterior.coords)[:-1]
        if ring_area(ring) < 0: ring = ring[::-1]
        n = len(ring); T = triangulate2d([ring]); a = ring[T[:, 1]] - ring[T[:, 0]]; b = ring[T[:, 2]] - ring[T[:, 0]]; T = np.where((a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0] < 0)[:, None], T[:, ::-1], T)
        P = np.vstack([ring, ring]); D = np.r_[np.zeros(n), np.full(n, -proud)]; side = []
        for i in range(n): j = (i + 1) % n; side += [(i, j, n + j), (i, n + j, n + i)]
        s._put(slot, F.P(P[:, 0], P[:, 1], D), np.vstack([T + n, side]), uvf(P), np.r_[np.full(n, .5), np.full(n, .97)])
    def block(s, slot, F, q, proud, d0=0.0, bev=.03, big=.5):
        """A free stone (arch stone, quoin): takes its skin from the inside of a stone of the texture. q[0]->q[1] is the long side."""
        q = np.asarray(q, float); L = np.linalg.norm(q[1] - q[0]); H = max(np.linalg.norm(q[3] - q[0]), np.linalg.norm(q[2] - q[1])); c = [l for l in LAY if l[2] - l[0] > big and l[3] - l[1] > .2]; a = c[s.rng.integers(len(c))]
        w, h = a[2] - a[0] - .07, a[3] - a[1] - .07; k = min(1.0, w / L, h / H); u0, v0 = a[0] + .035, a[1] + .035; s.quad(slot, F, q, [(u0, v0), (u0 + L * k, v0), (u0 + L * k, v0 + H * k), (u0, v0 + H * k)], proud, bev, d0)
    def count(s): return sum(len(np.vstack(d[1])) for d in s.by.values())
    def put(s, m, shade_from):
        """Adds everything to model m. shade_from = the finished, shaded model without stones."""
        from scipy.spatial import cKDTree
        P0, N0, _, A0, *_ = shade_from.arrays(); tree = cKDTree(P0)
        for slot, (P, T, U, A, _) in s.by.items():
            d_P = P; P, T, U, A = np.vstack(P), np.vstack(T), np.vstack(U), np.concatenate(A); fn, ar = face_normals(P, T); N = np.zeros_like(P)
            for i in range(3): np.add.at(N, T[:, i], fn * ar[:, None])
            ids = np.concatenate([np.full(len(p_), i_) for i_, p_ in enumerate(d_P)]); W = np.zeros((len(d_P), 3)); np.add.at(W, ids[T[:, 0]], fn * ar[:, None]); N = unit(N) + .6 * unit(W)[ids]      # lean the edges toward the wall: the shadow map cannot see 5 cm, and the tops glowed on shaded walls
            Pm = P @ m._M.T + m._t; d, j = tree.query(Pm, k=6); w = 1 / (d + .15); near = np.minimum(1, (A0[j] * w).sum(1) / w.sum(1) + .04)
            U = U - np.floor(U / 64) * 0      # stones carry absolute texture metres; the shift below keeps 16 bit range
            t = np.floor(U.min(0) / 64) * 64; m._emit(slot, P, unit(N), U - t, near * A, 0.0, T)
class Wall:
    """swall(): a wall face of any outline with openings. k = stone scale (1 = texture size, 1.3 = the big stones of the base)."""
def _bands(v0, v1, k, vb):
    H = TILE * k; i0 = math.floor((v0 - vb) / H); i1 = math.ceil((v1 - vb) / H - 1e-9); return [(i, vb + i * H, vb + (i + 1) * H) for i in range(i0, i1)]
def swall(m, st, slot, F, poly, ops=(), thick=.8, k=1.0, vb=0.0, geo=None, excl=(), seed=1, proud=.055, through=False, back=True, joint=.009):
    """F: frame. poly: outline in (u,v). ops: kit openings (sill = absolute v). geo=(v from, v to): stones as geometry there. excl: outlines the stones keep clear of.
    through=True: openings go right through and stay open (belfry)."""
    poly = poly if isinstance(poly, Polygon) else Polygon(poly); outs = [Polygon(o.outline(14)) for o in ops]; face = poly.difference(unary_union(outs)) if outs else poly
    rng = np.random.default_rng(seed); shift = {}
    u0, v0, u1, v1 = poly.bounds; n = F.P(0, 0, -1) - F.P(0, 0, 0)
    def polys(g): return [x for x in (g.geoms if hasattr(g, 'geoms') else [g]) if isinstance(x, Polygon) and x.area > 1e-4]
    for i, a, b in _bands(v0, v1, k, vb):
        du = shift.setdefault(i, float(np.round(rng.random() * TILE, 2)))
        for g in polys(face.intersection(sbox(u0 - 1, a, u1 + 1, b))):
            rings = [np.array(g.exterior.coords)[:-1]] + [np.array(h.coords)[:-1] for h in g.interiors]; R = np.vstack(rings); t = triangulate2d(rings); P = F.P(R[:, 0], R[:, 1], 0)
            c = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]); t = t[np.linalg.norm(c, axis=1) > 1e-7]; c = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]); t = np.where((c @ n < 0)[:, None], t[:, ::-1], t)
            m._emit(slot, P, np.tile(n, (len(P), 1)), np.stack([R[:, 0] / k + du, (R[:, 1] - vb) / k], 1), 1.0, 0.0, t)
        if geo and st is not None:
            keep = polys(poly.intersection(sbox(u0, max(a, geo[0]), u1, min(b, geo[1]))) if min(b, geo[1]) > max(a, geo[0]) else Polygon())
            if not keep: continue
            area = unary_union(keep); bad = unary_union([o.buffer(.02, join_style=2) for o in outs] + [e if isinstance(e, Polygon) else Polygon(e) for e in excl]) if (outs or excl) else Polygon()
            area = area.difference(bad)
            if area.is_empty: continue
            from shapely.prepared import prep
            pa = prep(area); uvf = lambda R: np.stack([R[:, 0] / k + du, (R[:, 1] - vb) / k], 1)
            for rep in range(math.floor((u0 / k + du) / TILE) - 1, math.ceil((u1 / k + du) / TILE) + 1):
                for (x0, y0, x1, y1) in LAY:
                    a0, a1 = (x0 + rep * TILE - du) * k + joint, (x1 + rep * TILE - du) * k - joint
                    if a1 <= u0 or a0 >= u1: continue
                    b0, b1 = a + y0 * k + joint, a + y1 * k - joint; q = np.array([(a0, b0), (a1, b0), (a1, b1), (a0, b1)]); r = sbox(a0, b0, a1, b1); pr = proud * (.65 + .7 * rng.random())
                    if pa.contains(r): st.quad(slot, F, q, uvf(q), pr, bev=.03 + .012 * k)
                    elif pa.intersects(r):
                        for g in polys(area.intersection(r)):
                            w = g.bounds
                            if g.area > .012 and min(w[2] - w[0], w[3] - w[1]) > .05: st.slab(slot, F, g, uvf, pr * .8)
    for o, out in zip(ops, outs):
        full = o.outline(14); rv = thick if through else min(o.reveal, max(thick - .02, .02)); cu, cv = full.mean(0)
        for i in range(len(full)):
            p, q = full[i], full[(i + 1) % len(full)]; Q = [F.P(*p, 0), F.P(*q, 0), F.P(*q, rv), F.P(*p, rv)]; m.poly(getattr(o, 'stone_slot', None) or slot, Q, normal=F.P(cu, cv, rv / 2) - np.mean(Q, 0))
        if not through: m._fill(F, o, full, rv, slot)
    if back:
        g = face if through else poly
        for g in polys(g):
            rings = [np.array(g.exterior.coords)[:-1]] + [np.array(h.coords)[:-1] for h in g.interiors]; m.poly(slot, F.P(rings[0][:, 0], rings[0][:, 1], thick), holes=[F.P(r[:, 0], r[:, 1], thick) for r in rings[1:]], normal=-n)
        R = np.array(poly.exterior.coords)[:-1]; ctr = np.array(poly.centroid.coords[0])
        for i in range(len(R)):
            p, q = R[i], R[(i + 1) % len(R)]; Q = [F.P(*p, 0), F.P(*q, 0), F.P(*q, thick), F.P(*p, thick)]; m.poly(slot, Q, normal=np.mean(Q, 0) - F.P(*ctr, thick / 2))
def rect(u0, v0, u1, v1): return sbox(u0, v0, u1, v1)
def disc(uc, vc, r, v_bottom=None, n=24):
    t = np.linspace(0, math.pi, n + 1); p = [(uc + r * math.cos(a), vc + r * math.sin(a)) for a in t]
    if v_bottom is not None: p += [(uc - r, v_bottom), (uc + r, v_bottom)]
    return Polygon(p)
def arch(st, F, slot, uc, vc, r1, r2, n, proud=.10, legs=0.0, leg_n=0, gap=.010, d0=0.0):
    """Arch stones: long rock-faced wedges of the same stone as the wall."""
    ang = np.linspace(0, math.pi, n + 1)
    for i in range(n):
        g1, g2 = gap / r1, gap / r2; a, b = ang[i], ang[i + 1]; pt = lambda r, t: (uc + r * math.cos(t), vc + r * math.sin(t))
        st.block(slot, F, [pt(r1, a + g1), pt(r2, a + g2), pt(r2, b - g2), pt(r1, b - g1)], proud * (.75 + .5 * st.rng.random()), d0)
    for sd in (-1, 1):
        for i in range(leg_n):
            h = legs / leg_n; v0 = vc - legs + i * h; a, b = sorted((uc + sd * r1, uc + sd * r2)); st.block(slot, F, [(a + gap, v0 + gap), (b - gap, v0 + gap), (b - gap, v0 + h - gap), (a + gap, v0 + h - gap)], proud * (.75 + .5 * st.rng.random()), d0)
def shaft(m, st, slot, cx, cz, r, y0, y1, k=.8, segs=18, geo=True, seed=1, hide=None, proud=.05, geo_to=1e9):
    """Round shaft in rock-faced courses. hide=(angle from, angle to) in degrees (x east = 0, z south = 90): no stone geometry there (inside the building)."""
    F = Cyl(cx, cz, r); C = 2 * math.pi * r; rng = np.random.default_rng(seed); reps = max(1, round(C / k / TILE)); kk = C / (reps * TILE)      # whole number of tiles round the shaft
    for i, a, b in _bands(y0, y1, k, y0):
        du = float(np.round(rng.random() * TILE, 2)); b2 = min(b, y1); us = np.linspace(0, C, segs + 1); P, U, T, N = [], [], [], []
        for u in us:
            for v in (a, b2): P.append(F.P(u, v, 0)); N.append(F.P(u, v, -1) - F.P(u, v, 0)); U.append((u / kk + du, (v - y0) / k))
        for j in range(segs): e = 2 * j; T += [(e, e + 2, e + 3), (e, e + 3, e + 1)]
        P = np.array(P); T = np.array(T); f, _ = face_normals(P, T[:1])
        if f[0] @ np.array(N[0]) < 0: T = T[:, ::-1]
        with m.open_ok(): m._emit(slot, P, np.array(N), np.array(U), 1.0, 0.0, T)
        if not geo or a > geo_to: continue
        for rep in range(-1, reps + 2):
            for (x0, z0, x1, z1) in LAY:
                a0, a1 = (x0 + rep * TILE - du) * kk + .008, (x1 + rep * TILE - du) * kk - .008; mid = (a0 + a1) / 2
                if not (0 <= mid < C): continue
                b0, b1 = a + z0 * k + .008, min(b2, a + z1 * k) - .008
                if b1 - b0 < .06: continue
                th = (-math.degrees(mid / r)) % 360
                if hide and (th - hide[0]) % 360 < (hide[1] - hide[0]) % 360: continue
                q = np.array([(a0, b0), (a1, b0), (a1, b1), (a0, b1)]); st.quad(slot, F, q, np.stack([q[:, 0] / kk + du, (q[:, 1] - y0) / k], 1), proud * (.6 + .8 * rng.random()), bev=.035, round_=True)
