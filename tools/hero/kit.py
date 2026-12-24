"""Hero modelling kit: real metres, world axes (x east, y up, z SOUTH), one Python script per landmark.

    import sys; sys.path.insert(0, 'tools/hero'); from kit import *
    m = Model('harker'); site = Site('Harker Hall')           # outline, ground, lidar roof heights for a named building
    ...build with m.box / wall / sweep / roofs / columns ...
    export('harker', levels(m), info=site.info())              # writes public/landmarks/hero/harker.bin and a starter harker.json
    check(m); preview(m, 'harker')                             # open/floating/inverted parts; four-view PNG in shots/hero/

Conventions (read once):
* Model space is metres, origin = the landmark anchor (x, z world position), y = 0 at the ground under the building. The runtime puts the anchor at
  JSON "x","z","y" and rotates by JSON "yaw" (usually 0: build in world axes, so footprints from the Site need no conversion beyond subtracting the anchor).
* Looking at a wall from OUTSIDE, +u is to the right and +v is up. Rings and wall baselines: walk a building outline COUNTER-CLOCKWISE on a north-up
  map (interior on the left, outward on the RIGHT); `ccw(ring)` fixes the order. wall(p0, p1) has its outside on the right of p0 -> p1.
* Polygons are wound counter-clockwise seen from their front; Model.poly works the winding out itself if you pass `normal=` (a direction it must face).
* UVs are planar in metres, so a texture repeats every slot.tile metres whatever the size of a face. Per-vertex ambient shade is baked by bake_ao().
* Instancing is baked: build a part once (Model()), then m.add(part, at=(x,y,z), yaw=deg) or m.array(part, points). Triangle counts are what you pay.
* Levels: near <= 120k triangles, middle 20k, far 3k, plus a shadow proxy. levels(m) makes the lower ones from the near model with meshoptimizer;
  or build each yourself (the builder gets m.lod 0/1/2 and m.q(n) to scale segment counts) and pass them to export().
"""
from __future__ import annotations
import json, math, os, struct, sys, contextlib
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUTDIR = os.path.join(ROOT, 'public', 'landmarks', 'hero')
LIMITS = (120000, 20000, 3000, 1500)   # near, middle, far, shadow proxy triangles
MAX_NEAR_SLOTS = 11                     # + the shadow proxy = 12 draw calls near

def _load_slots():
    return json.load(open(os.path.join(OUTDIR, 'slots.json')))['slots']
SLOTS = _load_slots()
def slot_rgb(name):
    h = SLOTS[name]['rgb'].lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float) / 255

# ------------------------------------------------------------------ small vector helpers
def V3(*a):
    return np.array(a[0] if len(a) == 1 else a, float)
def unit(v):
    v = np.asarray(v, float); n = np.linalg.norm(v, axis=-1, keepdims=True); return v / np.where(n < 1e-12, 1, n)
def rot_y(deg):
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def yaw_from_heading(h):
    """Compass heading (deg clockwise from north) of a model's local -z axis -> the yaw to give at()/JSON."""
    return -h
def ring_area(r):
    """Signed shoelace area in (x,z). Negative = counter-clockwise on a north-up map (interior on the left)."""
    r = np.asarray(r, float); x, z = r[:, 0], r[:, 1]; return 0.5 * float(np.sum(x * np.roll(z, -1) - np.roll(x, -1) * z))
def ccw(ring):
    """Ring as (n,2) counter-clockwise on the map: walk it and the interior is on your left, outward on your right."""
    r = np.asarray(ring, float).reshape(-1, 2)
    if len(r) > 1 and np.allclose(r[0], r[-1]): r = r[:-1]
    return r if ring_area(r) < 0 else r[::-1].copy()
def right_of(t):
    """Outward normal (x,z) of a travel direction t=(tx,tz) on a counter-clockwise ring."""
    return np.array([-t[1], t[0]])
def offset_ring(ring, d, miter=3.0):
    """Mitre offset of a counter-clockwise ring: d > 0 grows it outward."""
    r = ccw(ring); n = len(r); out = []
    for i in range(n):
        a, b, c = r[i - 1], r[i], r[(i + 1) % n]; t0 = unit(b - a); t1 = unit(c - b); n0 = right_of(t0); n1 = right_of(t1)
        m = n0 + n1; ml = np.linalg.norm(m)
        if ml < 1e-9: out.append(b + n0 * d); continue
        m = m / ml; k = min(miter, 1 / max(float(np.dot(m, n0)), 1e-3)); out.append(b + m * d * k)
    return np.array(out)
def arc_points(c, r, a0, a1, n):
    t = np.linspace(math.radians(a0), math.radians(a1), n); return np.stack([c[0] + r * np.cos(t), c[1] + r * np.sin(t)], 1)
def ellipse_ring(cx, cz, rx, rz, n=48, rot=0.0):
    """Counter-clockwise (on the map) ellipse ring, rotated by rot degrees."""
    t = np.linspace(0, -2 * math.pi, n, endpoint=False); a = math.radians(rot); x, z = rx * np.cos(t), rz * np.sin(t)
    return np.stack([cx + x * math.cos(a) - z * math.sin(a), cz + x * math.sin(a) + z * math.cos(a)], 1)

# ------------------------------------------------------------------ triangulation, normals, uvs
try:
    import mapbox_earcut as _earcut
except Exception:   # pragma: no cover
    _earcut = None
def triangulate2d(rings):
    """rings: [outer (n,2), hole (m,2), ...] -> (k,3) indices into the vstack of the rings (earcut)."""
    pts = np.vstack(rings).astype(np.float64); ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
    return np.asarray(_earcut.triangulate_float64(pts, ends), dtype=np.int64).reshape(-1, 3)
def newell(P):
    P = np.asarray(P, float); Q = np.roll(P, -1, axis=0)
    return np.array([np.sum((P[:, 1] - Q[:, 1]) * (P[:, 2] + Q[:, 2])), np.sum((P[:, 2] - Q[:, 2]) * (P[:, 0] + Q[:, 0])), np.sum((P[:, 0] - Q[:, 0]) * (P[:, 1] + Q[:, 1]))])
def planar_uv(P, n):
    """UV in metres on the plane of normal n (per row). Walls: u to the right seen from outside, v up. Flat: u = x, v = -z. Slopes: v up the slope."""
    P = np.asarray(P, float); n = np.broadcast_to(np.asarray(n, float), P.shape)
    T = np.cross([0, 1.0, 0], n); tl = np.linalg.norm(T, axis=-1, keepdims=True)
    T = np.where(tl > 1e-4, T / np.maximum(tl, 1e-12), np.array([1.0, 0, 0])); B = np.cross(n, T)
    return np.stack([np.sum(P * T, -1), np.sum(P * B, -1)], -1)
def face_normals(P, F):
    c = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); l = np.linalg.norm(c, axis=1, keepdims=True); return c / np.maximum(l, 1e-15), l[:, 0] / 2
def corner_normals(P, F, crease=30.0):
    """Per-corner (len(F),3,3) normals, smoothed over faces sharing a vertex whose normals differ by less than `crease` degrees."""
    fn, area = face_normals(P, F); nf = len(F)
    if crease <= 0.5: return np.repeat(fn[:, None, :], 3, 1)
    cv = F.reshape(-1); cf = np.repeat(np.arange(nf), 3); order = np.argsort(cv, kind='stable'); sv = cv[order]; sf = cf[order]
    starts = np.flatnonzero(np.r_[True, sv[1:] != sv[:-1]]); counts = np.diff(np.r_[starts, len(sv)]); K = int(counts.max()); G = len(starts)
    grp = np.repeat(np.arange(G), counts); slot = np.arange(len(sv)) - starts[grp]
    Fm = -np.ones((G, K), np.int64); Fm[grp, slot] = sf
    cos = math.cos(math.radians(min(crease, 179.0))); res = np.zeros((len(sv), 3))
    for g0 in range(0, G, 4000):
        g1 = min(G, g0 + 4000); fm = Fm[g0:g1]; ok = fm >= 0; fi = np.where(ok, fm, 0); N = fn[fi]; W = np.where(ok, area[fi], 0.0)
        dots = np.einsum('gik,gjk->gij', N, N); keep = (dots >= cos) & ok[:, None, :] & ok[:, :, None]
        S = np.einsum('gij,gjk->gik', keep * W[:, None, :], N); S = S / np.maximum(np.linalg.norm(S, axis=-1, keepdims=True), 1e-12)
        sel = (grp >= g0) & (grp < g1); res[sel] = S[grp[sel] - g0, slot[sel]]
    out = np.zeros((nf * 3, 3)); out[order] = res; return out.reshape(nf, 3, 3)

class Chunk:
    __slots__ = ('slot', 'P', 'N', 'UV', 'AO', 'L', 'T', 'tag', 'open_ok')
    def __init__(s, slot, P, N, UV, AO, L, T, tag=None, open_ok=False):
        s.slot, s.P, s.N, s.UV, s.AO, s.L, s.T, s.tag, s.open_ok = slot, P, N, UV, AO, L, T, tag, open_ok

class Model:
    """A building under construction. Emission goes through the current transform (see at())."""
    def __init__(s, name='model', lod=0, seed=1):
        s.name, s.lod, s.rng = name, lod, np.random.default_rng(seed)
        s.chunks: list[Chunk] = []; s._M = np.eye(3); s._t = np.zeros(3); s._sc = 1.0; s._mir = False; s.tag = None; s._open = False
        s.notes: list[str] = []
    # ---- detail helpers
    @property
    def fine(s): return s.lod == 0
    def q(s, n, lo=0.35):
        """Segment count for this level: full at lod 0, about a third at lod 1, a minimum at lod 2."""
        return max(3, int(round(n * (1, lo, lo * lo)[min(s.lod, 2)])))
    def note(s, text): s.notes.append(text)
    # ---- transforms
    @contextlib.contextmanager
    def at(s, pos=(0, 0, 0), yaw=0.0, scale=1.0, mirror_x=False):
        """Everything emitted inside is rotated by yaw degrees about +y (right-hand rule, as three.js), scaled, then moved to pos."""
        M0, t0, sc0, mir0 = s._M, s._t, s._sc, s._mir
        R = rot_y(yaw); Mx = np.diag([-1.0, 1, 1]) if mirror_x else np.eye(3)
        s._t = t0 + M0 @ (V3(pos) * sc0); s._M = M0 @ R @ Mx; s._sc = sc0 * scale; s._mir = mir0 ^ bool(mirror_x)
        try: yield s
        finally: s._M, s._t, s._sc, s._mir = M0, t0, sc0, mir0
    @contextlib.contextmanager
    def part(s, tag):
        """Names what is built inside (shown by check())."""
        o = s.tag; s.tag = tag
        try: yield s
        finally: s.tag = o
    @contextlib.contextmanager
    def open_ok(s):
        """Surfaces built inside may have open edges (terrain skirts, shells you cut open on purpose)."""
        o = s._open; s._open = True
        try: yield s
        finally: s._open = o
    def to_world(s, p): return s._M @ (V3(p) * s._sc) + s._t
    def _xf(s, P, N):
        P = np.asarray(P, float) * s._sc @ s._M.T + s._t
        return P, (None if N is None else np.asarray(N, float) @ s._M.T)
    # ---- emission
    def _emit(s, slot, P, N, UV, AO, L, T, xf=True, flip=True):
        if slot not in SLOTS: raise KeyError(f'unknown material slot {slot!r}; known: {sorted(SLOTS)}')
        P = np.asarray(P, float); N = None if N is None else np.asarray(N, float); T = np.asarray(T, np.int64).reshape(-1, 3)
        if xf: P, N = s._xf(P, N)
        if s._mir and flip: T = T[:, ::-1]
        if N is None:
            fn, _ = face_normals(P, T); N = np.zeros_like(P); N[T[:, 0]] = fn; N[T[:, 1]] = fn; N[T[:, 2]] = fn
        N = unit(N)
        if UV is None: UV = planar_uv(P, N)
        UV = np.asarray(UV, float)
        # keep the numbers small: shift each emission by a multiple of 64 m (a multiple of every tile size)
        UV = UV - np.floor(UV.min(0) / 64) * 64
        n = len(P); AO = np.broadcast_to(np.asarray(AO, float), (n,)).copy(); L = np.broadcast_to(np.asarray(L, float), (n,)).copy()
        s.chunks.append(Chunk(slot, P, N, UV, AO, L, T, s.tag, s._open))
    def poly(s, slot, pts, holes=(), normal=None, out_of=None, ao=1.0, lit=0.0, uv=None):
        """Flat polygon (optionally with holes). `normal` = the direction it must face; `out_of` = a point inside the solid it bounds
        (the face looks away from it). Without either, the winding you gave decides: counter-clockwise seen from the front."""
        P = np.asarray(pts, float); rings3 = [P] + [np.asarray(h, float) for h in holes]; n = unit(newell(P))
        want = None
        if normal is not None: want = V3(normal)
        elif out_of is not None: want = P.mean(0) - V3(out_of)
        if want is not None and np.dot(n, want) < 0: rings3 = [r[::-1] for r in rings3]; n = -n
        if len(P) == 3 and not holes: Pall = rings3[0]; T = np.array([[0, 1, 2]])
        elif len(P) == 4 and not holes: Pall = rings3[0]; T = np.array([[0, 1, 2], [0, 2, 3]])
        else:
            allp = np.vstack(rings3); ax = np.argmax(np.abs(n)); keep = [i for i in range(3) if i != ax]
            r2 = [r[:, keep] for r in rings3]; T = triangulate2d(r2); Pall = allp
            c = np.cross(Pall[T[0, 1]] - Pall[T[0, 0]], Pall[T[0, 2]] - Pall[T[0, 0]])
            if len(T) and np.dot(c, n) < 0: T = T[:, ::-1]
        Pw, Nw = s._xf(Pall, np.tile(n, (len(Pall), 1)))
        s._emit(slot, Pw, Nw, None if uv is None else uv, ao, lit, T, xf=False)
    def quad(s, slot, a, b, c, d, **kw): s.poly(slot, [a, b, c, d], **kw)
    def tri(s, slot, a, b, c, **kw): s.poly(slot, [a, b, c], **kw)
    def mesh(s, slot, V, F, crease=30.0, uv='auto', ao=1.0, lit=0.0, normal_hint=None, out_of=None, fix=True):
        """Indexed triangle mesh with crease-angle smoothing. uv='auto' = planar metres per face (or an (nV,2) array). Winding: counter-clockwise outside.
        fix=True flips the whole mesh if its signed volume says it is inside out (only meaningful for closed meshes); out_of overrides with a point."""
        V = np.asarray(V, float); F = np.asarray(F, np.int64).reshape(-1, 3)
        if len(F) == 0: return
        _, ar = face_normals(V, F); good = ar > 1e-9
        if not good.all():
            F = F[good]
            if not isinstance(uv, str) and np.asarray(uv).ndim == 3: uv = np.asarray(uv)[good]
            if len(F) == 0: return
        if out_of is not None:
            fn, _ = face_normals(V, F); c = V[F].mean(1) - V3(out_of)
            if np.sum(np.einsum('ij,ij->i', fn, c)) < 0: F = F[:, ::-1]
        elif fix:
            vol = np.sum(np.einsum('ij,ij->i', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]]))) / 6
            if vol < 0: F = F[:, ::-1]
        Pw = np.asarray(V, float) * s._sc @ s._M.T + s._t
        if s._mir: F = F[:, ::-1]
        CN = corner_normals(Pw, F, crease); P3 = Pw[F].reshape(-1, 3); N3 = CN.reshape(-1, 3); T = np.arange(len(F) * 3).reshape(-1, 3)
        if isinstance(uv, str):
            fn, _ = face_normals(Pw, F); U = planar_uv(Pw[F].reshape(-1, 3), np.repeat(fn, 3, 0))
        else:
            uv = np.asarray(uv, float); U = (uv.reshape(-1, 2) if uv.ndim == 3 else uv[F].reshape(-1, 2))
        s._emit(slot, P3, N3, U, ao, lit, T, xf=False, flip=False)
    # ---- composition
    def compact(s):
        """One merged chunk per slot (cheaper to stamp)."""
        by: dict[str, list[Chunk]] = {}
        for c in s.chunks: by.setdefault(c.slot, []).append(c)
        out = []
        for sl, cs in by.items():
            off = np.cumsum([0] + [len(c.P) for c in cs])[:-1]
            out.append(Chunk(sl, np.vstack([c.P for c in cs]), np.vstack([c.N for c in cs]), np.vstack([c.UV for c in cs]), np.concatenate([c.AO for c in cs]),
                             np.concatenate([c.L for c in cs]), np.vstack([c.T + o for c, o in zip(cs, off)]), cs[0].tag, all(c.open_ok for c in cs)))
        return out
    def add(s, part: 'Model', at=(0, 0, 0), yaw=0.0, scale=1.0, mirror_x=False, lit_seed=None):
        """Stamp a finished Model (a window bay, a lamp, a baluster) here. `lit_seed` re-rolls the random pane value of every vertex."""
        with s.at(at, yaw, scale, mirror_x):
            for c in part.compact():
                L = c.L if lit_seed is None else np.random.default_rng(lit_seed).random(len(c.L))
                s._emit(c.slot, c.P, c.N, c.UV, c.AO, L, c.T)
    def array(s, part: 'Model', points, yaw=0.0, scale=1.0, jitter_lit=True):
        """Stamp `part` at each (x,y,z) or (x,y,z,yaw) point."""
        for i, p in enumerate(points):
            p = list(p); y = p[3] if len(p) > 3 else yaw
            s.add(part, at=p[:3], yaw=y, scale=scale, lit_seed=(i * 7919 + 13) if jitter_lit else None)
    # ---- queries
    def tris(s): return int(sum(len(c.T) for c in s.chunks))
    def slots_used(s): return sorted({c.slot for c in s.chunks})
    def arrays(s):
        """(P, N, UV, AO, L, T, slot_index, slot_names) merged over the model, triangles grouped by slot."""
        names = s.slots_used(); P, N, UV, AO, L, T, SI = [], [], [], [], [], [], []; off = 0
        for si, nm in enumerate(names):
            for c in s.chunks:
                if c.slot != nm: continue
                P.append(c.P); N.append(c.N); UV.append(c.UV); AO.append(c.AO); L.append(c.L); T.append(c.T + off); SI.append(np.full(len(c.T), si)); off += len(c.P)
        if not P: return (np.zeros((0, 3)),) * 2 + (np.zeros((0, 2)), np.zeros(0), np.zeros(0), np.zeros((0, 3), np.int64), np.zeros(0, int), names)
        return np.vstack(P), np.vstack(N), np.vstack(UV), np.concatenate(AO), np.concatenate(L), np.vstack(T), np.concatenate(SI), names
    def bounds(s):
        P = np.vstack([c.P for c in s.chunks]); return P.min(0), P.max(0)


# ================================================================== primitives
def method(f):
    setattr(Model, f.__name__, f); return f
_AX = (0, 1, 2)
def _pt(a, va, b, vb, c, vc):
    p = np.zeros(3); p[a], p[b], p[c] = va, vb, vc; return p

@method
def box(s, slot, x0, y0, z0, x1, y1, z1, bevel=0.0, faces='xXyYzZ', slots=None, **kw):
    """Axis-aligned (in the current frame) box with chamfered edges. faces: letters of the faces to build, lower case = minus side, upper = plus
    ('y' = underside, 'Y' = top). slots={'Y': 'roof_flat'} gives single faces another material."""
    lo = V3(x0, y0, z0); hi = V3(x1, y1, z1); lo, hi = np.minimum(lo, hi), np.maximum(lo, hi); c = (lo + hi) / 2
    b = float(min(bevel, (hi - lo).min() / 2 * 0.98)); ext = lambda a, sg: hi[a] if sg > 0 else lo[a]; slotf = lambda ch: (slots or {}).get(ch, slot)
    ch = lambda a, sg: 'xyz'[a].upper() if sg > 0 else 'xyz'[a]
    has = lambda a, sg: ch(a, sg) in faces
    bv = lambda a, sg: b if (b > 1e-6 and has(a, sg)) else 0.0
    for a in _AX:
        for sg in (-1, 1):
            if not has(a, sg): continue
            p, q = [i for i in _AX if i != a]
            ps = (lo[p] + bv(p, -1), hi[p] - bv(p, 1)); qs = (lo[q] + bv(q, -1), hi[q] - bv(q, 1))
            pts = [_pt(a, ext(a, sg), p, ps[0], q, qs[0]), _pt(a, ext(a, sg), p, ps[1], q, qs[0]), _pt(a, ext(a, sg), p, ps[1], q, qs[1]), _pt(a, ext(a, sg), p, ps[0], q, qs[1])]
            s.poly(slotf(ch(a, sg)), pts, out_of=c, **kw)
    if b <= 1e-6: return
    for a, bb in ((0, 1), (0, 2), (1, 2)):
        cc = 3 - a - bb
        for sa in (-1, 1):
            for sb in (-1, 1):
                if not (has(a, sa) and has(bb, sb)): continue
                cs = (lo[cc] + bv(cc, -1), hi[cc] - bv(cc, 1)); pa = lambda k: _pt(a, ext(a, sa), bb, ext(bb, sb) - sb * b, cc, cs[k]); pb = lambda k: _pt(a, ext(a, sa) - sa * b, bb, ext(bb, sb), cc, cs[k])
                s.poly(slotf(ch(a, sa)), [pa(0), pa(1), pb(1), pb(0)], out_of=c, **kw)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                if not (has(0, sx) and has(1, sy) and has(2, sz)): continue
                e = [ext(0, sx), ext(1, sy), ext(2, sz)]
                pa = [e[0], e[1] - sy * b, e[2] - sz * b]; pb = [e[0] - sx * b, e[1], e[2] - sz * b]; pc = [e[0] - sx * b, e[1] - sy * b, e[2]]
                s.poly(slotf(ch(0, sx)), [pa, pb, pc], out_of=c, **kw)

@method
def beam(s, slot, p0, p1, w, h=None, up=(0, 1, 0), bevel=0.0, **kw):
    """Box of cross-section w x h running from p0 to p1 (h defaults to w). `up` is the direction its h side leans to."""
    p0, p1 = V3(p0), V3(p1); h = w if h is None else h; d = unit(p1 - p0); L = np.linalg.norm(p1 - p0)
    r = unit(np.cross(d, up)) if abs(np.dot(d, unit(up))) < 0.999 else unit(np.cross(d, [1, 0, 0])); u = np.cross(d, r)
    M = np.column_stack([r, u, d]); yaw = math.degrees(math.atan2(M[0, 2], M[2, 2])) if abs(M[1, 2]) < .999 else 0.0
    # build in a local frame (x=r, y=u, z=d) and place with an explicit matrix
    o = (s._M, s._t, s._sc, s._mir)
    try:
        s._t = o[1] + o[0] @ (p0 * o[2]); s._M = o[0] @ M
        s.box(slot, -w / 2, -h / 2, 0, w / 2, h / 2, L, bevel=bevel, **kw)
    finally: s._M, s._t, s._sc, s._mir = o

def _cross_section_frames(P, closed, side, up):
    n = len(P); h = np.zeros((n, 3)); E = (np.roll(P, -1, 0) - P) if closed else np.vstack([P[1:] - P[:-1], P[-1:] - P[-2:-1]])
    Eh = E.copy(); Eh[:, 1] = 0; hl = np.linalg.norm(Eh, axis=1); Eh = Eh / np.maximum(hl, 1e-12)[:, None]
    R = side * np.stack([-Eh[:, 2], np.zeros(n), Eh[:, 0]], 1)    # right of each outgoing edge (horizontal)
    out = np.zeros((n, 3)); upv = np.zeros((n, 3))
    for i in range(n):
        a = R[i - 1] if (closed or i > 0) else R[i]; b = R[i] if (closed or i < n - 1) else R[i - 1]
        m = a + b; ml = np.linalg.norm(m)
        out[i] = a if ml < 1e-6 else (m / ml) / max(float(np.dot(m / ml, a)), 0.3333)
        if up == 'perp':
            d0 = unit(E[i - 1] if (closed or i > 0) else E[i]) + unit(E[i] if (closed or i < n - 1) else E[i - 1]); upv[i] = unit(np.cross(unit(a + b), unit(d0)))
        else: upv[i] = [0, 1, 0]
    return out, upv

@method
def sweep(s, slot, section, path, closed=False, y=0.0, side=1, up='world', caps=True, crease=35.0, **kw):
    """Moulding: a closed cross-section (out, up) in metres, counter-clockwise in that plane, swept along a path. Cornices, string courses, copings,
    architraves, rails, curbs. path: (x,z) or (x,y,z) points. On a closed path the outside is the right of travel when the ring is counter-clockwise on the
    map (use ccw()); side=-1 flips it. up='perp' keeps the section square to a sloped path (raking cornice). Mitred corners."""
    sec = np.asarray(section, float); P = np.asarray(path, float)
    if P.shape[1] == 2: P = np.column_stack([P[:, 0], np.full(len(P), y), P[:, 1]])
    if closed and len(P) > 1 and np.allclose(P[0], P[-1]): P = P[:-1]
    n, k = len(P), len(sec)
    if closed and ring_area(P[:, [0, 2]]) > 0: side = -side
    out, upv = _cross_section_frames(P, closed, side, up)
    Q = P[:, None, :] + out[:, None, :] * sec[None, :, 0, None] + upv[:, None, :] * sec[None, :, 1, None]
    segs = n if closed else n - 1; F = []
    for i in range(segs):
        i2 = (i + 1) % n
        for j in range(k):
            j2 = (j + 1) % k; a, b, c, d = i * k + j, i2 * k + j, i2 * k + j2, i * k + j2; F += [(a, b, c), (a, c, d)]
    F = np.array(F); Vv = Q.reshape(-1, 3)
    # orientation: first quad must face the right of the section edge direction
    e = sec[1] - sec[0]; exp = out[0] * e[1] * 1 - upv[0] * e[0]; fn, _ = face_normals(Vv, F[:2])
    if np.dot(fn[0], exp) < 0: F = F[:, ::-1]; flipped = True
    else: flipped = False
    s.mesh(slot, Vv, F, crease=crease, fix=False, **kw)
    if caps and not closed:
        d0 = unit(P[1] - P[0]); d1 = unit(P[-1] - P[-2])
        s.poly(slot, Q[0], normal=-d0, **kw); s.poly(slot, Q[-1], normal=d1, **kw)

def rect_section(out0, out1, up0, up1): return [(out0, up0), (out1, up0), (out1, up1), (out0, up1)]
def section_cornice(depth, height, drop=0.0, steps=3):
    """A bracketed-looking cornice: a stack of steps projecting more and more, from the wall (0) up. Returns a closed (out, up) section."""
    pts = [(0, 0)]; 
    for i in range(steps):
        pts += [(depth * (i / steps) * 0.7 + 0.0, height * i / steps), (depth * (i + 1) / steps, height * i / steps)]
        pts += [(depth * (i + 1) / steps, height * (i + 1) / steps)]
    pts += [(0, height)]
    return pts
def section_ogee(depth, height, n=6):
    t = np.linspace(0, 1, n); curve = [(depth * (1 - math.cos(math.pi * u)) / 2, height * u) for u in t]; return [(0, 0)] + curve + [(0, height)]
def section_step(rise, tread): return [(0, 0), (tread, 0), (tread, rise), (0, rise)]
def thicken(polyline, t):
    """Open (out,up) polyline -> closed section of thickness t (centre line = the polyline). For folded plates and thin shells."""
    P = np.asarray(polyline, float); d = np.gradient(P, axis=0); nrm = np.stack([-d[:, 1], d[:, 0]], 1); nrm = nrm / np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
    return np.vstack([P + nrm * t / 2, (P - nrm * t / 2)[::-1]])

@method
def lathe(s, slot, profile, centre=(0, 0, 0), segs=24, a0=0.0, a1=360.0, crease=50.0, **kw):
    """Surface of revolution about the vertical axis through `centre`. profile = [(radius, height), ...] walked with the solid on its LEFT
    (up the outside, then inward across the top...). Flat runs get planar UVs, curved runs wrap. a0..a1 degrees for a partial turn."""
    pr = np.asarray(profile, float); segs = max(3, int(segs)); full = abs((a1 - a0) - 360) < 1e-6; nj = segs + (0 if full else 1)
    th = np.radians(np.linspace(a0, a1, segs + 1)); c = V3(centre)
    runs = []; cur = [0]
    for i in range(len(pr) - 1):
        flat = abs(pr[i + 1, 1] - pr[i, 1]) < 1e-9 and abs(pr[i + 1, 0] - pr[i, 0]) > 1e-9
        if cur == [i]: cur_flat = flat; runs.append((cur_flat, [i, i + 1])); cur = [i + 1]; continue
        if flat == runs[-1][0]: runs[-1][1].append(i + 1)
        else: runs.append((flat, [i, i + 1]))
        cur = [i + 1]
    for flat, idx in runs:
        rr = pr[idx]; m = len(rr); V = np.zeros((m, segs + 1, 3))
        for jj in range(segs + 1): V[:, jj] = c + np.stack([rr[:, 0] * np.cos(th[jj]), rr[:, 1], rr[:, 0] * np.sin(th[jj])], 1)
        sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(rr, axis=0), axis=1))])
        F = []; UVc = []
        for i in range(m - 1):
            for j in range(segs):
                a, b, cc, d = (i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)
                id_ = lambda t: t[0] * (segs + 1) + t[1]; F += [(id_(a), id_(d), id_(cc)), (id_(a), id_(cc), id_(b))]
                u = lambda t: th[t[1]] * rr[t[0], 0]; w = lambda t: sl[t[0]]
                if flat: pass
                UVc += [[(u(a), w(a)), (u(d), w(d)), (u(cc), w(cc))], [(u(a), w(a)), (u(cc), w(cc)), (u(b), w(b))]]
        F = np.array(F); Vv = V.reshape(-1, 3)
        # outward = right of the profile direction, in the meridian plane
        i0 = 0; dr, dy = rr[1] - rr[0]; th0 = (th[0] + th[1]) / 2; rad = np.array([math.cos(th0), 0, math.sin(th0)]); exp = rad * dy + np.array([0, 1, 0]) * (-dr)
        fn, _ = face_normals(Vv, F[:2]); 
        if np.dot(fn[0] + fn[1], exp) < 0: F = F[:, ::-1]; UVc = [[u[0], u[2], u[1]] for u in UVc] if False else UVc; F_flipped = True
        uvarg = 'auto' if flat else None
        if flat: s.mesh(slot, Vv, F, crease=crease, fix=False, **kw)
        else:
            # corner uv must follow the face reorder: rebuild from the vertex ids
            U = np.zeros(((segs + 1) * m, 2)); jj, ii = np.meshgrid(np.arange(segs + 1), np.arange(m)); U[:, 0] = (th[jj] * rr[ii, 0]).ravel(); U[:, 1] = sl[ii].ravel()
            cu = U[F].reshape(len(F), 3, 2)
            # seam: a face whose corners are j and j+1 uses th[j], th[j+1] directly, so no wrap
            s.mesh(slot, Vv, F, crease=crease, fix=False, uv=cu, **kw)

@method
def surface(s, slot, fn, nu, nv, thick=0.0, flip=False, crease=60.0, wrap_u=False, **kw):
    """Parametric patch: fn(u, v) -> (x, y, z) with u, v arrays in 0..1 (shells, vaults, saddle roofs, awnings). (du x dv) is taken as the outside
    unless flip. thick > 0 adds an inner skin offset along the normals and closes the edges."""
    u = np.linspace(0, 1, nu + 1); v = np.linspace(0, 1, nv + 1); UU, VV = np.meshgrid(u, v, indexing='ij'); P = np.stack(fn(UU, VV), -1).reshape(-1, 3)
    F = []
    for i in range(nu):
        for j in range(nv):
            a, b, c, d = i * (nv + 1) + j, (i + 1) * (nv + 1) + j, (i + 1) * (nv + 1) + j + 1, i * (nv + 1) + j + 1; F += [(a, b, c), (a, c, d)]
    F = np.array(F)
    if flip: F = F[:, ::-1]
    if thick <= 0: s.mesh(slot, P, F, crease=crease, fix=False, **kw); return
    fn_, ar = face_normals(P, F); N = np.zeros_like(P); np.add.at(N, F[:, 0], fn_ * ar[:, None]); np.add.at(N, F[:, 1], fn_ * ar[:, None]); np.add.at(N, F[:, 2], fn_ * ar[:, None]); N = unit(N)
    P2 = P - N * thick; n0 = len(P); F2 = F[:, ::-1] + n0; allP = np.vstack([P, P2]); allF = [F, F2]
    def edge(ids):
        out = []
        for a, b in zip(ids[:-1], ids[1:]): out += [(a, b, b + n0), (a, b + n0, a + n0)]
        return np.array(out)
    ids = lambda it: np.array(list(it))
    e0 = ids(i * (nv + 1) for i in range(nu + 1)); e1 = ids(i * (nv + 1) + nv for i in range(nu + 1)); e2 = ids(range(nv + 1)); e3 = ids(nu * (nv + 1) + j for j in range(nv + 1))
    for e, rev in ((e0, True), (e1, False), (e2, False), (e3, True)):
        E = edge(e); allF.append(E[:, ::-1] if rev else E)
    s.mesh(slot, allP, np.vstack(allF), crease=crease, fix=True, **kw)

@method
def prism(s, slot, ring_xz, y0, y1, bevel_top=0.0, cap_top=True, cap_bottom=True, crease=20.0, **kw):
    """Vertical prism over a polygon outline (columns, towers, plinths, masses). Walls flat, no openings (use wall() for those)."""
    r = ccw(ring_xz); n = len(r); V = np.vstack([np.column_stack([r[:, 0], np.full(n, y0), r[:, 1]]), np.column_stack([r[:, 0], np.full(n, y1), r[:, 1]])])
    F = []
    for i in range(n): j = (i + 1) % n; F += [(i, j, n + j), (i, n + j, n + i)]
    # sides outward (right of travel): check with the first quad
    fn, _ = face_normals(V, np.array(F[:2])); t = r[1] - r[0]; exp = np.array([-t[1], 0, t[0]])
    if np.dot(fn[0], exp) < 0: F = [f[::-1] for f in F]
    s.mesh(slot, V, np.array(F), crease=crease, fix=False, **kw)
    if cap_top: s.poly(slot, np.column_stack([r[:, 0], np.full(n, y1), r[:, 1]]), normal=(0, 1, 0), **kw)
    if cap_bottom: s.poly(slot, np.column_stack([r[:, 0], np.full(n, y0), r[:, 1]]), normal=(0, -1, 0), **kw)

@method
def stairs(s, slot, p0, p1, y_top, n, rise=0.17, tread=0.32, **kw):
    """Flight of n steps along the line p0 -> p1 (outward = right of travel, as for walls); the top step's front edge is on the line at y_top - rise... and the flight descends outward."""
    p0, p1 = np.asarray(p0, float), np.asarray(p1, float); t = unit(p1 - p0); nrm = right_of(t); L = np.linalg.norm(p1 - p0); ang = math.degrees(math.atan2(-t[1], t[0]))
    with s.at((p0[0], 0, p0[1]), yaw=-math.degrees(math.atan2(t[1], t[0]))):
        # local x along the line, local +z = outward (right of travel is +z when x is the travel direction on this map)
        for i in range(n):
            ytop = y_top - i * rise; s.box(slot, 0, ytop - rise * (i + 1) - 0.0, i * tread, L, ytop, (i + 1) * tread, **kw)

# ================================================================== ambient shade, checks, preview
def subdivide(m: Model, max_edge=3.0, max_tris=110000):
    """Split every triangle with an edge longer than max_edge (midpoint of its longest edge), so per-vertex shade has enough vertices on big flat walls."""
    for c in m.chunks:
        for _ in range(7):
            if sum(len(k.T) for k in m.chunks) > max_tris: return
            A, B, C = (c.P[c.T[:, i]] for i in range(3)); e = np.stack([np.linalg.norm(B - A, axis=1), np.linalg.norm(C - B, axis=1), np.linalg.norm(A - C, axis=1)], 1); big = e.max(1) > max_edge
            if not big.any(): break
            T = c.T[big]; k = e[big].argmax(1); i0 = T[np.arange(len(T)), k]; i1 = T[np.arange(len(T)), (k + 1) % 3]; i2 = T[np.arange(len(T)), (k + 2) % 3]
            n0 = len(c.P); mid = n0 + np.arange(len(T))
            c.P = np.vstack([c.P, (c.P[i0] + c.P[i1]) / 2]); c.N = np.vstack([c.N, unit(c.N[i0] + c.N[i1])]); c.UV = np.vstack([c.UV, (c.UV[i0] + c.UV[i1]) / 2]); c.AO = np.concatenate([c.AO, (c.AO[i0] + c.AO[i1]) / 2]); c.L = np.concatenate([c.L, c.L[i0]])
            c.T = np.vstack([c.T[~big], np.stack([i0, mid, i2], 1), np.stack([mid, i1, i2], 1)])
def bake_ao(m: Model, rays=14, dist=7.0, strength=0.75, res=None, ground=True, max_edge=3.0):
    """Bake per-vertex ambient shade (stored 0..1, 1 = open sky): occupancy voxels of the model itself plus the ground plane, hemisphere rays
    from every vertex. Deep reveals, under cornices and wall feet go darker. Run once on the finished near model (levels() resamples it for the others)."""
    if max_edge: subdivide(m, max_edge)
    P, N, UV, AO, L, T, SI, names = m.arrays()
    if len(P) == 0: return
    lo, hi = P.min(0) - dist, P.max(0) + dist
    if ground: lo[1] = min(lo[1], -0.5)
    res = res or max(0.3, float((hi - lo).max()) / 420); dim = np.ceil((hi - lo) / res).astype(int) + 1; occ = np.zeros(dim, bool)
    A, B, C = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; area = 0.5 * np.linalg.norm(np.cross(B - A, C - A), axis=1); k = np.minimum(np.ceil(area / (res * res * 0.35)).astype(int) + 1, 400)
    rng = np.random.default_rng(3); tid = np.repeat(np.arange(len(T)), k); r1 = np.sqrt(rng.random(len(tid))); r2 = rng.random(len(tid))
    pts = A[tid] * (1 - r1)[:, None] + B[tid] * (r1 * (1 - r2))[:, None] + C[tid] * (r1 * r2)[:, None]
    ix = np.floor((pts - lo) / res).astype(int); occ[ix[:, 0], ix[:, 1], ix[:, 2]] = True
    if ground: occ[:, :max(1, int((0.02 - lo[1]) / res) + 1), :] = True
    # cosine-weighted hemisphere set in a local frame (z = normal)
    gold = math.pi * (3 - math.sqrt(5)); i = np.arange(rays) + 0.5; rr = np.sqrt(i / rays); ph = i * gold; H = np.stack([rr * np.cos(ph), rr * np.sin(ph), np.sqrt(1 - rr ** 2)], 1)
    steps = np.arange(1.5, dist / res + 1, 1.0 if res >= 0.5 else 1.35) * res; vis = np.zeros(len(P))
    a = np.where(np.abs(N[:, 1:2]) < 0.9, np.array([[0, 1.0, 0]]), np.array([[1.0, 0, 0]])); t1 = unit(np.cross(a, N)); t2 = np.cross(N, t1)
    for c0 in range(0, len(P), 20000):
        sl = slice(c0, c0 + 20000); p0 = P[sl] + N[sl] * res * 1.2; hit = np.zeros(len(p0))
        for h in H:
            d = t1[sl] * h[0] + t2[sl] * h[1] + N[sl] * h[2]; blocked = np.zeros(len(p0), bool)
            for st in steps:
                q = np.floor((p0 + d * st - lo) / res).astype(int); ok = (q >= 0).all(1) & (q < dim).all(1)
                qi = np.where(ok[:, None], q, 0); blocked |= ok & occ[qi[:, 0], qi[:, 1], qi[:, 2]]
            hit += blocked
        vis[sl] = 1 - hit / rays
    ao = 1 - strength * (1 - vis)
    # write back into the chunks in the same order arrays() used
    off = 0
    for nm in names:
        for c in m.chunks:
            if c.slot == nm: c.AO = np.minimum(c.AO, ao[off:off + len(c.P)]); off += len(c.P)
    m.note(f'ao baked: {len(P)} vertices, {rays} rays, voxel {res:.2f} m')

def _weld(P, tol=1e-3):
    q = np.round(P / tol).astype(np.int64); _, inv = np.unique(q, axis=0, return_inverse=True); return inv.reshape(-1)
def check(m: Model, verbose=True, floor_tol=0.03):
    """Finds the three mistakes a modeller makes: OPEN surfaces (boundary edges that do not rest on another surface or the ground), FLOATING parts
    (clusters that touch nothing and do not reach the ground), INVERTED parts (faces whose winding opposes their stored normals), plus degenerate
    triangles and budget problems. Returns a dict; report['ok'] is True when nothing is wrong."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    P, N, UV, AO, L, T, SI, names = m.arrays(); rep = dict(tris=len(T), slots=names, issues=[])
    if len(T) == 0: rep['issues'].append('empty model'); rep['ok'] = False; return rep
    tag = np.concatenate([np.full(len(c.T), i) for nm in names for i, c in enumerate(m.chunks) if c.slot == nm]) if False else None
    ctag = []; 
    for nm in names:
        for c in m.chunks:
            if c.slot == nm: ctag += [c.tag or '-'] * len(c.T)
    ctag = np.array(ctag); copen = []
    for nm in names:
        for c in m.chunks:
            if c.slot == nm: copen += [c.open_ok] * len(c.T)
    copen = np.array(copen); issues = rep['issues']
    if not np.isfinite(P).all(): issues.append('NaN or inf vertex')
    W = _weld(P); Tw = W[T]; fnn, ar = face_normals(P, T)
    deg = ar < 1e-7
    if deg.sum(): issues.append(f'{int(deg.sum())} degenerate triangles'); rep['degenerate'] = int(deg.sum())
    # stored normals vs winding
    sn = N[T].mean(1); flip = np.einsum('ij,ij->i', fnn, sn) < -0.1
    if flip.sum(): rep['inverted_faces'] = int(flip.sum())
    # components
    nv = W.max() + 1; e = np.vstack([Tw[:, [0, 1]], Tw[:, [1, 2]], Tw[:, [2, 0]]]); g = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(nv, nv))
    ncomp, lab = connected_components(g, directed=False); flab = lab[Tw[:, 0]]
    # per component inverted share
    cf = np.bincount(flab, weights=flip.astype(float), minlength=ncomp); cn = np.bincount(flab, minlength=ncomp).astype(float); bad = np.flatnonzero((cf / np.maximum(cn, 1) > 0.5) & (cn > 0))
    if len(bad):
        issues.append(f'{len(bad)} part(s) look INVERTED (winding opposes normals), e.g. tag {ctag[np.flatnonzero(np.isin(flab, bad))[0]]!r}'); rep['inverted_parts'] = len(bad)
    # edges
    es = np.sort(e, axis=1); key = es[:, 0] * nv + es[:, 1]; uniq, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
    dirs = np.where(e[:, 0] < e[:, 1], 1, -1); fe = np.tile(np.arange(len(T)), 3)
    dsum = np.bincount(inv, weights=dirs.astype(float)); same = (cnt == 2) & (np.abs(dsum) == 2)
    if same.sum(): rep['same_direction_edges'] = int(same.sum()); issues.append(f'{int(same.sum())} edges shared by two triangles that wind the same way (one is flipped)')
    nonman = (cnt > 2).sum()
    if nonman: rep['nonmanifold_edges'] = int(nonman)
    open_k = np.flatnonzero(cnt == 1)
    # open-edge midpoints
    first = np.zeros(len(uniq), int); first[inv[::-1]] = np.arange(len(inv))[::-1]
    a_ = uniq[open_k] // nv; b_ = uniq[open_k] % nv; wp = np.zeros((nv, 3)); wp[W] = P
    mid = (wp[a_] + wp[b_]) / 2; ef = fe[first[open_k]]; ok_open = copen[ef]
    grounded = (wp[a_][:, 1] < floor_tol) & (wp[b_][:, 1] < floor_tol)
    cand = np.flatnonzero(~grounded & ~ok_open)
    if len(cand):
        # does the midpoint rest on some other triangle? uniform grid of 1 m over triangle boxes
        cell = 1.0; tb0 = np.minimum(np.minimum(P[T[:, 0]], P[T[:, 1]]), P[T[:, 2]]); tb1 = np.maximum(np.maximum(P[T[:, 0]], P[T[:, 1]]), P[T[:, 2]])
        grid = {}
        for ti in range(len(T)):
            lo_, hi_ = np.floor(tb0[ti] / cell).astype(int), np.floor(tb1[ti] / cell).astype(int)
            if (hi_ - lo_).prod() > 4000: continue
            for x in range(lo_[0], hi_[0] + 1):
                for y in range(lo_[1], hi_[1] + 1):
                    for z in range(lo_[2], hi_[2] + 1): grid.setdefault((x, y, z), []).append(ti)
        sample = cand if len(cand) <= 3000 else np.random.default_rng(0).choice(cand, 3000, replace=False); floating_edges = []
        for ci in sample:
            p = mid[ci]; k = tuple(np.floor(p / cell).astype(int)); tl = np.array(grid.get(k, []), int); tl = tl[tl != ef[ci]] if len(tl) else tl
            if len(tl) == 0: floating_edges.append(ci); continue
            if _point_tri_dist(p, P[T[tl, 0]], P[T[tl, 1]], P[T[tl, 2]]).min() > 0.03: floating_edges.append(ci)
        scale = len(cand) / len(sample); nopen = int(len(floating_edges) * scale)
        if nopen:
            rep['open_edges'] = nopen; tg = {}
            for ci in floating_edges: t_ = ctag[ef[ci]]; tg[t_] = tg.get(t_, 0) + 1
            top = sorted(tg.items(), key=lambda kv: -kv[1])[:4]; at = mid[floating_edges[0]]
            issues.append(f'~{nopen} OPEN boundary edges that rest on nothing (first near x={at[0]:.1f} y={at[1]:.1f} z={at[2]:.1f}; by part: {top})')
    # floating clusters: component boxes that overlap (grown by 3 cm); a cluster must reach the ground
    cb0 = np.full((ncomp, 3), 1e9); cb1 = np.full((ncomp, 3), -1e9)
    for k_ in range(3):
        np.minimum.at(cb0[:, k_], lab, wp[:, k_]) if False else None
    wl = np.zeros(nv, int); wl[Tw.reshape(-1)] = np.repeat(flab, 3)
    for k_ in range(3): np.minimum.at(cb0[:, k_], wl, wp[:, k_]); np.maximum.at(cb1[:, k_], wl, wp[:, k_])
    valid = cb0[:, 0] < 1e8; ids = np.flatnonzero(valid)
    if len(ids) > 1:
        row = []; col = []
        if len(ids) <= 6000:
            b0 = cb0[ids] - 0.03; b1 = cb1[ids] + 0.03
            for i0 in range(0, len(ids), 500):
                ov = ((b0[i0:i0 + 500, None, :] <= b1[None, :, :]) & (b1[i0:i0 + 500, None, :] >= b0[None, :, :])).all(2); r_, c_ = np.nonzero(ov); row += list(r_ + i0); col += list(c_)
            gg = coo_matrix((np.ones(len(row)), (row, col)), shape=(len(ids), len(ids))); nc2, cl = connected_components(gg, directed=False)
            low = np.zeros(nc2, bool); np.logical_or.at(low, cl, cb0[ids][:, 1] < 0.3)
            float_ids = ids[~low[cl]]
            if len(float_ids):
                # report by tag
                tg = {}
                for cid in float_ids:
                    t_ = ctag[np.flatnonzero(flab == cid)[0]]; tg[t_] = tg.get(t_, 0) + 1
                at = cb0[float_ids[0]]; rep['floating_parts'] = len(float_ids)
                issues.append(f'{len(float_ids)} FLOATING part(s) touch nothing and do not reach the ground (first near x={at[0]:.1f} y={at[1]:.1f} z={at[2]:.1f}; by tag: {sorted(tg.items(), key=lambda kv: -kv[1])[:5]})')
        else: rep['floating_skipped'] = f'{len(ids)} components'
    lo_, hi_ = P.min(0), P.max(0); rep['bounds'] = [lo_.round(2).tolist(), hi_.round(2).tolist()]
    if max(abs(lo_).max(), abs(hi_).max()) > 320: issues.append('model reaches beyond 320 m from the anchor (int16 centimetre limit): move the anchor to the middle')
    if np.abs(UV).max() > 320: issues.append('UVs exceed 320 m')
    if len(names) > MAX_NEAR_SLOTS: issues.append(f'{len(names)} material slots; the near level may use {MAX_NEAR_SLOTS} (12 draw calls with the shadow proxy)')
    if len(T) > LIMITS[0]: issues.append(f'{len(T)} triangles exceed the near budget {LIMITS[0]}')
    rep['ok'] = not issues
    if verbose:
        print(f'check {m.name}: {len(T)} tris, {len(names)} slots {names}, {ncomp} components, bounds {rep["bounds"]}')
        for i in issues: print('  PROBLEM:', i)
        if rep['ok']: print('  ok')
    return rep
def _point_tri_dist(p, A, B, C):
    """Distance from point p to each triangle (A,B,C rows). Ericson's closest point."""
    ab, ac, ap = B - A, C - A, p - A; d1 = (ab * ap).sum(1); d2 = (ac * ap).sum(1); out = np.empty(len(A))
    n = np.cross(ab, ac); nn = (n * n).sum(1) + 1e-30; dist_plane = ((ap * n).sum(1)) ** 2 / nn
    bp = p - B; cp = p - C
    # barycentric test for projection inside; otherwise distance to the nearest edge
    w = (np.cross(ab, ap) * n).sum(1) / nn; v = (np.cross(ap, ac) * n).sum(1) / nn; u = 1 - v - w
    inside = (u >= 0) & (v >= 0) & (w >= 0)
    def seg(a, b):
        ab_ = b - a; t = np.clip(((p - a) * ab_).sum(1) / ((ab_ * ab_).sum(1) + 1e-30), 0, 1); return np.linalg.norm(p - (a + ab_ * t[:, None]), axis=1)
    e = np.minimum(np.minimum(seg(A, B), seg(B, C)), seg(C, A)); return np.where(inside, np.sqrt(dist_plane), e)

def preview(m: Model, name=None, views=((200, 28), (120, 22), (300, 22), (20, 50)), size=560, outdir=None, light=(0.45, 0.8, 0.35)):
    """Offline picture: painter's algorithm, flat shading by slot colour x ambient shade. views = (camera compass bearing deg FROM which it looks, elevation deg).
    Writes shots/hero/<name>.png as a 2x2 sheet and returns the path. Fast and rough: look at the kit's real renderer (tools/hero/shot.sh) for textures."""
    from PIL import Image, ImageDraw
    P, N, UV, AO, L, T, SI, names = m.arrays(); name = name or m.name; outdir = outdir or os.path.join(ROOT, 'shots', 'hero'); os.makedirs(outdir, exist_ok=True)
    col = np.array([slot_rgb(n) for n in names]); sun = unit(V3(light)); lo, hi = P.min(0), P.max(0); ctr = (lo + hi) / 2; rad = np.linalg.norm(hi - lo) / 2 + 1e-6
    tiles = []
    for az, el in views:
        a = math.radians(az); e = math.radians(el)
        # camera direction (from target to camera): north is -z, so bearing b -> (sin b, ., -cos b)
        cam = np.array([math.sin(a) * math.cos(e), math.sin(e), -math.cos(a) * math.cos(e)]); fwd = -cam; right = unit(np.cross(fwd, [0, 1, 0])); upv = np.cross(right, fwd)
        Q = P - ctr; x = Q @ right; y = Q @ upv; z = Q @ cam; S = size * 2
        px = S / 2 + x / rad * S * 0.46; py = S / 2 - y / rad * S * 0.46
        A, B, C = T[:, 0], T[:, 1], T[:, 2]; area2 = (px[B] - px[A]) * (py[C] - py[A]) - (px[C] - px[A]) * (py[B] - py[A])
        fn, _ = face_normals(P, T); front = (fn @ cam) > 0; order = np.argsort(z[A] + z[B] + z[C])
        img = Image.new('RGB', (S, S), (168, 190, 214)); dr = ImageDraw.Draw(img); dr.rectangle([0, int(S * 0.62), S, S], fill=(98, 112, 84))
        lam = np.clip(fn @ sun, 0, 1); sky = 0.5 + 0.5 * fn[:, 1]; aoF = (AO[A] + AO[B] + AO[C]) / 3
        shade = (0.32 * sky + 0.78 * lam) * (0.45 + 0.55 * aoF); rgb = np.clip(col[SI] * shade[:, None] * 1.25, 0, 1) * 255
        for i in order:
            if not front[i]: continue
            dr.polygon([(px[A[i]], py[A[i]]), (px[B[i]], py[B[i]]), (px[C[i]], py[C[i]])], fill=tuple(int(c) for c in rgb[i]))
        tiles.append(img.resize((size, size), Image.LANCZOS))
    sheet = Image.new('RGB', (size * 2, size * ((len(tiles) + 1) // 2)))
    for i, t in enumerate(tiles): sheet.paste(t, ((i % 2) * size, (i // 2) * size))
    path = os.path.join(outdir, f'{name}.png'); sheet.save(path); return path

# ================================================================== walls, openings, windows, doors
class Op:
    """An opening in a wall. u = centre along the wall from p0, sill = height of the bottom above the wall base y0, w x h = clear size to the crown.
    head: rect | seg (segmental, rise) | round | pointed (rise) | circle (oculus of diameter w).
    fill: window | door | glass (plain pane) | void (dark recess) | blank.  reveal = depth of the recess. grid=(columns, rows) of glazing bars."""
    def __init__(s, u, w, h, sill=0.0, head='rect', rise=None, reveal=0.28, fill='window', grid=(1, 2), frame=0.06, frame_slot='wood_white', sash=0.04,
                 glass_slot='glass', cap_slot='interior', leaves=1, door_slot='wood_dark', sill_slot=None, surround=None, keystone=None, transom=None, voussoirs=0):
        s.u, s.w, s.h, s.sill, s.head, s.rise, s.reveal, s.fill, s.grid, s.frame, s.frame_slot, s.sash = u, w, h, sill, head, rise, reveal, fill, grid, frame, frame_slot, sash
        s.glass_slot, s.cap_slot, s.leaves, s.door_slot, s.sill_slot, s.surround, s.keystone, s.transom, s.voussoirs = glass_slot, cap_slot, leaves, door_slot, sill_slot, surround, keystone, transom, voussoirs
        if head == 'round': s.rise = w / 2
        if head == 'circle': s.h = w
        if head == 'seg' and rise is None: s.rise = w * 0.16
        if head == 'pointed' and rise is None: s.rise = w * 0.866
    def outline(s, n=10, notch=False):
        """Counter-clockwise (seen from outside) polygon of (u, v) points; with notch=True the bottom edge is left out (door cut into the wall base)."""
        u0, u1 = s.u - s.w / 2, s.u + s.w / 2; v0, v1 = s.sill, s.sill + s.h
        if s.head == 'circle':
            t = np.linspace(0, 2 * math.pi, max(12, n * 2), endpoint=False); return np.stack([s.u + s.w / 2 * np.cos(t - math.pi / 2), v0 + s.w / 2 + s.w / 2 * np.sin(t - math.pi / 2)], 1)
        pts = [] if notch else [(u0, v0), (u1, v0)]
        if notch: pts = [(u1, v0)]
        if s.head in ('rect', 'flat') or not s.rise:
            pts += [(u1, v1), (u0, v1)]
        elif s.head in ('round', 'seg'):
            r = s.rise; vs = v1 - r; R = (r * r + (s.w / 2) ** 2) / (2 * r); c = (s.u, v1 - R); a_r = math.atan2(vs - c[1], u1 - c[0]); a_l = math.pi - a_r
            pts += [(u1, vs)] + [(c[0] + R * math.cos(t), c[1] + R * math.sin(t)) for t in np.linspace(a_r, a_l, n)[1:-1]] + [(u0, vs)]
        elif s.head == 'pointed':
            r = s.rise; vs = v1 - r; e = (r * r - (s.w / 2) ** 2) / s.w; R = s.w / 2 + e
            cl = (s.u - e, vs); cr = (s.u + e, vs)   # the right half is struck from the left-hand centre and vice versa
            ta = math.atan2(r, e)
            right = [(cl[0] + R * math.cos(t), cl[1] + R * math.sin(t)) for t in np.linspace(0, ta, n // 2 + 1)]
            left = [(cr[0] + R * math.cos(t), cr[1] + R * math.sin(t)) for t in np.linspace(math.pi - ta, math.pi, n // 2 + 1)]
            pts += right[:-1] + [(s.u, vs + r)] + left[1:]
        if notch: pts += [(u0, v0)]
        return np.array(pts, float)
    def top_at(s, u):
        o = s.outline(); sel = o[o[:, 1] >= s.sill + s.h * 0.4]; sel = sel[np.argsort(sel[:, 0])]
        return float(np.interp(u, sel[:, 0], sel[:, 1])) if len(sel) > 1 else s.sill + s.h

def window(u, w, h, sill=0.9, **kw): return Op(u, w, h, sill=sill, fill='window', **kw)
def door(u, w, h, sill=0.0, **kw):
    kw.setdefault('reveal', 0.35); kw.setdefault('fill', 'door'); return Op(u, w, h, sill=sill, **kw)

class WallFrame:
    """Local frame of a wall from p0 to p1: P(u, v, d) = point u along, v up (absolute y), d metres INTO the wall from the outer face."""
    def __init__(s, p0, p1, y0=0.0):
        s.p0, s.p1 = np.asarray(p0, float), np.asarray(p1, float); s.L = float(np.linalg.norm(s.p1 - s.p0)); t = (s.p1 - s.p0) / s.L; s.t = np.array([t[0], 0, t[1]]); s.n = np.array([-t[1], 0, t[0]]); s.y0 = y0
    def P(s, u, v, d=0.0):
        u, v, d = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float), np.asarray(d, float))
        return np.stack([s.p0[0] + s.t[0] * u - s.n[0] * d, v + 0 * u, s.p0[1] + s.t[2] * u - s.n[2] * d], -1)

@method
def relief(s, slot, frame: WallFrame, outline_uv, proud, holes=(), d0=0.0, **kw):
    """A slab standing proud of a wall: polygon (u,v) (+ holes) pushed out by `proud` from depth d0. Architraves, panels, plaques, pilaster faces, keystones.
    The back is left open on the wall face."""
    O = np.asarray(outline_uv, float); rings = [O] + [np.asarray(h, float) for h in holes]; ctr = frame.P(O[:, 0].mean(), O[:, 1].mean(), d0 + proud / 2)
    def to3(r, d): return frame.P(r[:, 0], r[:, 1], d)
    front = [to3(r, d0 - proud) for r in rings]; s.poly(slot, front[0], holes=front[1:], normal=frame.n, **kw)
    for ri, r in enumerate(rings):
        k = len(r)
        for i in range(k):
            j = (i + 1) % k; a, b = r[i], r[j]
            if np.linalg.norm(a - b) < 1e-6: continue
            q = [frame.P(*a, d0), frame.P(*b, d0), frame.P(*b, d0 - proud), frame.P(*a, d0 - proud)]; mid = np.mean(q, 0)
            c2 = rings[0].mean(0); inward = frame.P(c2[0], c2[1], d0 - proud / 2) - mid
            # outer ring faces away from the centre, holes face toward the hole centre (= away from the slab material)
            hc = r.mean(0); hcen = frame.P(hc[0], hc[1], d0 - proud / 2) - mid
            s.poly(slot, q, normal=(-inward if ri == 0 else hcen), **kw)

def _offset2(poly, d):
    """Offset a counter-clockwise-in-(u,v) polygon outward by d (mitre)."""
    p = np.asarray(poly, float); n = len(p); out = []
    for i in range(n):
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]; t0 = unit(b - a); t1 = unit(c - b); n0 = np.array([t0[1], -t0[0]]); n1 = np.array([t1[1], -t1[0]]); m = n0 + n1; ml = np.linalg.norm(m)
        if ml < 1e-9: out.append(b + n0 * d); continue
        m /= ml; out.append(b + m * d / max(float(np.dot(m, n0)), 0.4))
    return np.array(out)

@method
def wall(s, slot, p0, p1, y0, y1, thick=0.5, ops=(), back_slot=None, top=True, ends=True, plinth=None, arc_n=10):
    """Wall panel from p0 to p1 (x,z), base y0 to top y1, outside on the right of p0 -> p1, thickness going inward. Openings cut true holes with reveals
    set back to Op.reveal; windows get frames, glazing bars and a glass pane set back; doors get leaves and fanlights. Returns the WallFrame."""
    F = WallFrame(p0, p1, y0); L = F.L; ops = sorted(ops, key=lambda o: o.u); bslot = back_slot or slot
    outer = [(0.0, y0)]; holes = []; notch_ops = []
    for o in ops:
        if o.sill <= 1e-6 and o.head != 'circle': notch_ops.append(o)
        else: holes.append(o)
    for o in notch_ops: outer += [tuple(p) for p in o.outline(arc_n, notch=True)][::-1][::-1]
    # build the outer ring in order: base left -> (notches) -> base right -> top
    ring = [(0.0, y0)]
    for o in notch_ops:
        ol = o.outline(arc_n, notch=True); ring += [(o.u - o.w / 2, y0)]; ring += [tuple(p) for p in ol[::-1]][0:0]
        # left jamb up, over the head (right to left in outline order), so reverse: outline notch starts at (u1,v0) goes up right jamb, over, down left jamb
        ring += [tuple(p) for p in ol[::-1]]
        ring += [(o.u + o.w / 2, y0)]
    ring += [(L, y0), (L, y1), (0.0, y1)]
    # notch ordering: outline (notch) = (u1,v0)->up->arc->(u0,v1..)->(u0,v0); walking the base left to right we need (u0,v0) up to head to (u1,v0), i.e. the reverse
    ring = np.array(ring, float)
    hole_rings = [h.outline(arc_n)[::-1] for h in holes]   # holes clockwise
    f_outer = F.P(ring[:, 0], ring[:, 1], 0); f_holes = [F.P(r[:, 0], r[:, 1], 0) for r in hole_rings]
    s.poly(slot, f_outer, holes=f_holes, normal=F.n)
    # back, ends, top, bottom
    if thick > 0:
        s.poly(bslot, F.P(*np.array([(0, y0), (0, y1), (L, y1), (L, y0)]).T, thick), normal=-F.n)
        if ends:
            s.poly(slot, [F.P(0, y0, 0), F.P(0, y0, thick), F.P(0, y1, thick), F.P(0, y1, 0)], normal=-F.t)
            s.poly(slot, [F.P(L, y0, 0), F.P(L, y1, 0), F.P(L, y1, thick), F.P(L, y0, thick)], normal=F.t)
        if top: s.poly(slot, [F.P(0, y1, 0), F.P(0, y1, thick), F.P(L, y1, thick), F.P(L, y1, 0)], normal=(0, 1, 0))
        s.poly(slot, [F.P(0, y0, 0), F.P(L, y0, 0), F.P(L, y0, thick), F.P(0, y0, thick)], normal=(0, -1, 0))
    for o in ops:
        notch = o in notch_ops; ol = o.outline(arc_n, notch=False if not notch else False)
        full = o.outline(arc_n)   # closed outline including the sill edge
        rv = min(o.reveal, max(thick - 0.02, 0.02)); cu = full[:, 0].mean(); cv = full[:, 1].mean(); k = len(full)
        for i in range(k):
            j = (i + 1) % k; a, b = full[i], full[j]
            if notch and abs(a[1] - o.sill) < 1e-6 and abs(b[1] - o.sill) < 1e-6: continue
            q = [F.P(*a, 0), F.P(*b, 0), F.P(*b, rv), F.P(*a, rv)]; mid = np.mean(q, 0); want = F.P(cu, cv, rv / 2) - mid
            s.poly(o.stone_slot if hasattr(o, 'stone_slot') else slot, q, normal=want)
        _fill(s, F, o, full, rv, slot)
    return F

def _fill(s, F, o, full, rv, wall_slot):
    """Cap, glass, frame, bars, door leaves at depth rv."""
    cu = full[:, 0].mean(); cv = full[:, 1].mean(); u0, u1 = o.u - o.w / 2, o.u + o.w / 2; v0, v1 = o.sill, o.sill + o.h
    cap = o.glass_slot if o.fill in ('window', 'glass') else o.cap_slot
    if o.fill == 'blank': cap = wall_slot
    lit = float(s.rng.random())
    s.poly(cap, F.P(full[:, 0], full[:, 1], rv), normal=F.n, lit=lit)
    if o.fill == 'window' and o.frame > 0:
        fd = min(rv * 0.55, 0.1); fw = o.frame; d0 = rv - fd
        inner = _offset2(full, -fw); 
        # frame ring: slab between outline and inner outline, standing off the glass by fd
        s.relief(o.frame_slot, F, full, fd, holes=[inner[::-1]], d0=rv) if False else _ring_relief(s, F, o.frame_slot, full, inner, d0=rv, proud=fd)
        cols, rows = o.grid; bw = o.sash; spr = v1 - (o.rise or 0) if o.head in ('round', 'seg', 'pointed') else v1
        for c in range(1, cols):
            uu = u0 + o.w * c / cols; top = o.top_at(uu) - fw * 0.8; _bar(s, F, o.frame_slot, uu - bw / 2, uu + bw / 2, v0 + fw * .8, top, rv, fd * 0.8)
        for r in range(1, rows):
            vv = v0 + (spr - v0) * r / rows
            _bar(s, F, o.frame_slot, u0 + fw * .8, u1 - fw * .8, vv - bw / 2, vv + bw / 2, rv, fd * 0.8)
        if spr < v1 - 0.05: _bar(s, F, o.frame_slot, u0 + fw * .8, u1 - fw * .8, spr - bw / 2, spr + bw / 2, rv, fd * 0.8)
    if o.fill == 'door':
        leaves = max(1, o.leaves); lw = (o.w - 0.1) / leaves; dh = (o.h - (o.rise or 0)) if o.head != 'rect' else o.h
        tr = o.transom if o.transom is not None else (0.0 if o.head == 'rect' else 1)
        dh = min(dh, o.h - 0.02) if not tr else dh
        for l in range(leaves):
            a = u0 + 0.05 + lw * l; b = a + lw; ld = 0.06
            _slab(s, F, o.door_slot, a, b, v0 + 0.02, v0 + dh, rv - 0.05 - ld, ld)
            for (pa, pb, pc, pd) in _door_panels(a, b, v0 + 0.02, v0 + dh):
                _slab(s, F, o.door_slot, pa, pb, pc, pd, rv - 0.05 - ld - 0.025, 0.025, bevel=0.01)
        if o.head != 'rect' or o.transom:
            # fanlight glass above the leaves, bar at the head of the leaves
            pass
        s.box(o.door_slot, 0, 0, 0, 0, 0, 0) if False else None
    if o.sill_slot:
        sd = 0.12; q = [F.P(u0 - 0.08, v0, -sd), F.P(u1 + 0.08, v0, -sd), F.P(u1 + 0.08, v0 - 0.1, -sd), F.P(u0 - 0.08, v0 - 0.1, -sd)]
        a = F.P(u0 - 0.08, v0 - 0.1, 0); b = F.P(u1 + 0.08, v0, -sd)
        _slab(s, F, o.sill_slot, u0 - 0.08, u1 + 0.08, v0 - 0.1, v0, -sd, sd, bevel=0.015)
    if o.surround:
        sw, sp, sslot = o.surround; outer = _offset2(full, sw); _ring_relief(s, F, sslot, outer, full, d0=0.0, proud=sp)
    if o.keystone:
        kw_, kh, kp, kslot = o.keystone; top = v1; _slab(s, F, kslot, o.u - kw_ / 2, o.u + kw_ / 2, top - kh * 0.4, top + kh * 0.6, -kp + 0.0, kp, bevel=0.01)
    if o.voussoirs and o.head in ('round', 'seg'):
        _voussoirs(s, F, o, o.voussoirs)

def _door_panels(a, b, v0, v1):
    w = b - a; h = v1 - v0; m = w * 0.14; out = []
    if h > 1.6:
        mid = v0 + h * 0.46
        out += [(a + m, b - m, v0 + h * 0.07, mid - 0.05), (a + m, b - m, mid + 0.05, v1 - h * 0.07)]
    else: out += [(a + m, b - m, v0 + h * 0.1, v1 - h * 0.1)]
    return out
def _slab(s, F, slot, u0, u1, v0, v1, d0, th, bevel=0.0):
    """Box in wall space: u0..u1, v0..v1, from depth d0 (into the wall) to d0+th, where th > 0 goes deeper. Built with box() in the wall's own frame."""
    o = (s._M, s._t, s._sc, s._mir); M = np.column_stack([F.t, [0, 1, 0], F.n]); base = F.P(0, 0, 0)
    try:
        s._t = o[1] + o[0] @ (base * o[2]); s._M = o[0] @ M
        a, b = (-(d0 + th), -d0) if th > 0 else (-d0, -(d0 + th))
        s.box(slot, u0, v0, min(a, b), u1, v1, max(a, b), bevel=bevel)
    finally: s._M, s._t, s._sc, s._mir = o
def _bar(s, F, slot, u0, u1, v0, v1, rv, th): _slab(s, F, slot, u0, u1, v0, v1, rv - th, th)
def _ring_relief(s, F, slot, outer, inner, d0, proud):
    """Flat band between two outlines (u,v) standing proud of depth d0 (d0 = where the band's back rests; going toward the viewer by proud)."""
    s.relief(slot, F, np.asarray(outer, float), proud, holes=[np.asarray(inner, float)[::-1]], d0=d0)
def _voussoirs(s, F, o, n):
    r = o.rise; R = (r * r + (o.w / 2) ** 2) / (2 * r); c = (o.u, o.sill + o.h - R); a_r = math.atan2(o.sill + o.h - r - c[1], o.w / 2); a_l = math.pi - a_r; w = 0.3
    ang = np.linspace(a_r, a_l, n + 1)
    for i in range(n):
        t0, t1 = ang[i] + 0.004, ang[i + 1] - 0.004; q = [(c[0] + R * math.cos(t0), c[1] + R * math.sin(t0)), (c[0] + R * math.cos(t1), c[1] + R * math.sin(t1)), (c[0] + (R + w) * math.cos(t1), c[1] + (R + w) * math.sin(t1)), (c[0] + (R + w) * math.cos(t0), c[1] + (R + w) * math.sin(t0))]
        s.relief(o.frame_slot if False else 'limestone', F, np.array(q), 0.05, d0=0.0)

@method
def walls_from_ring(s, slot, ring, y0, y1, thick=0.5, ops=None, **kw):
    """One wall() per edge of a ring (made counter-clockwise first). ops: {edge_index: [Op...]} indexes edges of the ccw ring. Returns the frames."""
    r = ccw(ring); fr = []
    for i in range(len(r)): fr.append(s.wall(slot, r[i], r[(i + 1) % len(r)], y0, y1, thick, (ops or {}).get(i, ()), **kw))
    return fr

@method
def window_bays(s, frame: WallFrame, slot_unused=None, u_from=None, u_to=None, spacing=3.0, w=1.1, h=1.8, sills=(0.9,), **kw):
    """List of Op for evenly spaced windows (for wall(ops=...)). One row per sill height."""
    u_from = 1.5 if u_from is None else u_from; u_to = frame.L - 1.5 if u_to is None else u_to; n = max(1, int((u_to - u_from) / spacing) + 1); us = np.linspace(u_from, u_to, n) if n > 1 else [(u_from + u_to) / 2]
    return [window(float(u), w, h, sill=sl, **kw) for sl in sills for u in us]

# ================================================================== roofs
def _clip(poly, a, b, c):
    """Sutherland-Hodgman: keep the part of 2D polygon where a*x + b*z + c >= 0."""
    out = []; n = len(poly)
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]; fp = a * p[0] + b * p[1] + c; fq = a * q[0] + b * q[1] + c
        if fp >= 0: out.append(p)
        if (fp >= 0) != (fq >= 0): t = fp / (fp - fq); out.append(p + (q - p) * t)
    return out

@method
def roof_hip(s, slot, outline, eave_y, pitch=None, profile=None, overhang=0.45, thick=0.14, flat_top=False, fascia_slot=None, soffit_slot=None, tip_drop=True):
    """Hipped (or pyramid, or mansard) roof over a CONVEX outline: every facet is exact (lower envelope of the edge planes). pitch = degrees, or
    profile = [(inset, rise), ...] measured from the eave edge, e.g. a mansard [(0,0),(2.2,4.4),(6,5.4)]. flat_top clamps the last inset (a flat deck).
    The roof continues outward to an eave overhang, sloping down; eave_y is the height at the WALL line. For L, T or U plans put one roof per wing and let them
    overlap (valleys appear by themselves) -- see rect_cover()."""
    r = ccw(outline); E = offset_ring(r, overhang) if overhang else r; n = len(E)
    if profile is None: profile = [(0.0, 0.0), (1.0, math.tan(math.radians(pitch or 30)))]
    prof = np.asarray(profile, float); slope0 = (prof[1, 1] - prof[0, 1]) / max(prof[1, 0] - prof[0, 0], 1e-9); y_tip = eave_y - overhang * slope0 if tip_drop else eave_y
    def h_of(d):
        if flat_top and d >= prof[-1, 0]: return prof[-1, 1]
        if d >= prof[-1, 0]: sl = (prof[-1, 1] - prof[-2, 1]) / (prof[-1, 0] - prof[-2, 0]); return prof[-1, 1] + sl * (d - prof[-1, 0])
        return float(np.interp(d, prof[:, 0], prof[:, 1]))
    # inward normals / distance functions (E is ccw on the map: interior on the left of travel)
    lines = []
    for i in range(n):
        a, b = E[i], E[(i + 1) % n]; t = unit(b - a); nin = -right_of(t); lines.append((nin[0], nin[1], -float(nin @ a)))   # dist = nin.p - nin.a
    def dist_min(p): return min(l[0] * p[0] + l[1] * p[1] + l[2] for l in lines)
    ds = list(prof[:, 0]) + [1e9]
    for i in range(n):
        base = [np.array(p) for p in E]
        li = lines[i]
        # region where edge i is the nearest edge
        poly = base
        for j in range(n):
            if j == i: continue
            lj = lines[j]; poly = _clip(poly, lj[0] - li[0], lj[1] - li[1], lj[2] - li[2]) if poly else poly   # dist_j - dist_i >= 0
        if len(poly) < 3: continue
        for k in range(len(prof)):
            lo = prof[k, 0]; hi = prof[k + 1, 0] if k + 1 < len(prof) else (1e9 if not flat_top else None)
            if hi is None: break
            q = _clip(poly, li[0], li[1], li[2] - lo)
            if hi < 1e8 and q: q = _clip(q, -li[0], -li[1], hi - li[2])
            if len(q) < 3: continue
            P3 = np.array([[p[0], y_tip + h_of(dist_min(p)), p[1]] for p in q]); s.poly(slot, P3, normal=(0, 1, 0))
    if flat_top:
        top = E.copy(); 
        top = ccw(offset_ring(E, -prof[-1, 0])) if prof[-1, 0] < min(np.linalg.norm(E[i] - E[i - 1]) for i in range(n)) / 2 else None
        if top is not None:
            q = [np.array(p) for p in E]
            for l in lines: q = _clip(q, l[0], l[1], l[2] - prof[-1, 0]) if q else q
            if len(q) >= 3: s.poly(slot, np.array([[p[0], y_tip + prof[-1, 1], p[1]] for p in q]), normal=(0, 1, 0))
    fs = fascia_slot or slot
    for i in range(n):
        a, b = E[i], E[(i + 1) % n]; s.poly(fs, [(a[0], y_tip - thick, a[1]), (b[0], y_tip - thick, b[1]), (b[0], y_tip, b[1]), (a[0], y_tip, a[1])], normal=(*(right_of(unit(b - a))[:1]), 0, *(right_of(unit(b - a))[1:])))
    s.poly(soffit_slot or fs, [(p[0], y_tip - thick, p[1]) for p in E], normal=(0, -1, 0))
    return y_tip

@method
def roof_gable(s, slot, c, length, width, yaw, eave_y, rise=None, pitch=None, overhang=0.4, gable_overhang=0.3, thick=0.14, hip=(0, 0), gable_slot=None, fascia_slot=None, bargeboard=True):
    """Gable roof over a rectangle: centre c=(x,z), `length` along the ridge, `width` across, ridge direction yaw degrees (as at()). hip=(h0,h1): 0 gable end, 1 full hip end.
    Gable ends are closed with a triangle of gable_slot (default the roof slot's wall: pass the wall material)."""
    rise = rise if rise is not None else (width / 2 + overhang) * math.tan(math.radians(pitch or 35)); gs = gable_slot or slot; fs = fascia_slot or slot
    hw = width / 2 + overhang; hl = length / 2; slope = rise / (width / 2 + overhang); yr = eave_y + rise - overhang * slope * 0 ; y_eave_tip = eave_y - overhang * slope; yr = y_eave_tip + hw * slope
    with s.at((c[0], 0, c[1]), yaw):
        # local: ridge along x, outside of the long slopes +/- z
        ends = []
        for sgn, h in ((-1, hip[0]), (1, hip[1])):
            ends.append(sgn * (hl + (gable_overhang if h == 0 else overhang)))
        x0, x1 = ends[0], ends[1]; r0 = x0 + (hw * hip[0]) if hip[0] else x0; r1 = x1 - (hw * hip[1]) if hip[1] else x1
        for side in (-1, 1):
            q = [(x0, y_eave_tip, side * hw), (x1, y_eave_tip, side * hw), (r1, yr, 0), (r0, yr, 0)]
            if hip[0] or hip[1]: pass
            s.poly(slot, q, normal=(0, 1, side * 0.7))
        for sgn, h, xe, rr in ((-1, hip[0], x0, r0), (1, hip[1], x1, r1)):
            if h:
                s.poly(slot, [(xe, y_eave_tip, -hw), (xe, y_eave_tip, hw), (rr, yr, 0)], normal=(sgn, 0.7, 0))
            else:
                xw = sgn * hl; wy = eave_y
                s.poly(gs, [(xw, wy, -width / 2), (xw, wy, width / 2), (xw, yr - overhang * slope * 0 - (hw - width / 2) * slope, 0)], normal=(sgn, 0, 0))
        s.poly(fs, [(x0, y_eave_tip - thick, -hw), (x1, y_eave_tip - thick, -hw), (x1, y_eave_tip - thick, hw), (x0, y_eave_tip - thick, hw)], normal=(0, -1, 0))
        for side in (-1, 1):
            s.poly(fs, [(x0, y_eave_tip - thick, side * hw), (x1, y_eave_tip - thick, side * hw), (x1, y_eave_tip, side * hw), (x0, y_eave_tip, side * hw)], normal=(0, 0, side))
        for sgn, h, xe in ((-1, hip[0], x0), (1, hip[1], x1)):
            if not h and bargeboard:
                for side in (-1, 1):
                    s.poly(fs, [(xe, y_eave_tip - thick, side * hw), (xe, y_eave_tip, side * hw), (xe, yr, 0)], normal=(sgn, 0, 0))
    return yr

@method
def chimney(s, slot, x, z, y0, y1, w=0.9, d=0.7, yaw=0.0, cap_slot=None, corbel=True, flues=1):
    """Chimney stack with a corbelled top and a cap slab."""
    with s.at((x, 0, z), yaw):
        s.box(slot, -w / 2, y0, -d / 2, w / 2, y1 - 0.5, d / 2)
        if corbel:
            s.box(slot, -w / 2 - 0.05, y1 - 0.5, -d / 2 - 0.05, w / 2 + 0.05, y1 - 0.35, d / 2 + 0.05); s.box(slot, -w / 2 - 0.1, y1 - 0.35, -d / 2 - 0.1, w / 2 + 0.1, y1 - 0.2, d / 2 + 0.1)
        s.box(cap_slot or slot, -w / 2 - 0.12, y1 - 0.2, -d / 2 - 0.12, w / 2 + 0.12, y1, d / 2 + 0.12, bevel=0.02)
        for i in range(flues): s.lathe('paint_black', [(0, y1), (0.14, y1), (0.14, y1 + 0.2), (0.1, y1 + 0.2)], centre=((i - (flues - 1) / 2) * 0.35, 0, 0), segs=s.q(10))

@method
def dormer(s, wall_slot, roof_slot, x, z, y_base, yaw, w=1.3, wall_h=1.5, depth=1.6, pitch=35, op: Op = None, glass=True):
    """Gabled dormer. (x, z) = centre of its front face, y_base = height of its floor at the front, yaw faces it outward (0 = faces +z south).
    The cheeks and roof run back by `depth` and sink into the main roof (they are closed solids; the main roof hides the rest)."""
    with s.at((x, 0, z), yaw):
        rise = (w / 2 + 0.15) * math.tan(math.radians(pitch)); y1 = y_base + wall_h
        s.wall(wall_slot, (-w / 2, 0), (w / 2, 0), y_base, y1 + 0.0, 0.2, [op or window(0, w * 0.5, wall_h - 0.55, sill=0.3, head='seg')], top=False)  # outside = +z
        for side in (-1, 1):
            s.poly(wall_slot, [(side * w / 2, y_base, 0), (side * w / 2, y1, 0), (side * w / 2, y1, -depth), (side * w / 2, y_base - 0.6, -depth)], normal=(side, 0, 0))
        s.poly(wall_slot, [(-w / 2, y1, 0), (w / 2, y1, 0), (0, y1 + rise - 0.12, 0)], normal=(0, 0, 1))
        for side in (-1, 1):
            s.poly(roof_slot, [(side * (w / 2 + 0.15), y1, 0.2), (side * (w / 2 + 0.15), y1, -depth), (0, y1 + rise, -depth), (0, y1 + rise, 0.2)], normal=(0, 0.8, side * 0.6))

# ================================================================== orders, columns, pediments, balustrades
@method
def column(s, slot, x, z, y0, height, r, order='doric', flutes=0, entasis=0.025, taper=0.84, capital_slot=None, base_slot=None, yaw=0.0, segs=None):
    """Column of order doric | tuscan | ionic | corinthian (Corinthian-like: bell with two ranks of leaves). r = lower shaft radius; the total height includes
    base and capital (base 0.5 r..., capital by order). Flutes: number of flutes (0 = smooth)."""
    segs = segs or s.q(24); cs = capital_slot or slot; bs = base_slot or slot; ch = {'doric': 0.55, 'tuscan': 0.55, 'ionic': 0.62, 'corinthian': 1.25}[order] * r * 2; bh = {'doric': 0.0, 'tuscan': 0.5, 'ionic': 0.6, 'corinthian': 0.6}[order] * r * 2
    y_s0 = y0 + bh; y_s1 = y0 + height - ch; hs = y_s1 - y_s0; nrow = 10
    with s.at((x, 0, z), yaw):
        if bh > 0:
            s.box(bs, -r * 1.35, y0, -r * 1.35, r * 1.35, y0 + bh * 0.3, r * 1.35, bevel=0.01)
            s.lathe(bs, [(r * 1.28, y0 + bh * 0.3), (r * 1.2, y0 + bh * 0.55), (r * 1.05, y0 + bh * 0.7), (r * 1.15, y0 + bh * 0.85), (r * 1.05, y0 + bh)], segs=segs)
        # shaft by rings: flutes by modulating the radius with a cosine of the angle
        ys = np.linspace(y_s0, y_s1, nrow + 1); th = np.linspace(0, 2 * math.pi, (flutes * 4 if flutes else segs) + 1)
        rad = lambda y: r * (1 - (1 - taper) * (y - y_s0) / hs + entasis * math.sin(math.pi * (y - y_s0) / hs))
        Vv = []; 
        for y in ys:
            for t in th[:-1]:
                k = 1 - (0.1 * (1 - abs(math.cos(t * flutes / 2))) ** 2 if flutes else 0.0) if flutes else 1.0
                Vv.append((rad(y) * k * math.cos(t), y, rad(y) * k * math.sin(t)))
        Vv = np.array(Vv); nt = len(th) - 1; F = []
        for i in range(nrow):
            for j in range(nt):
                j2 = (j + 1) % nt; a, b, c, d = i * nt + j, i * nt + j2, (i + 1) * nt + j2, (i + 1) * nt + j; F += [(a, d, c), (a, c, b)]
        Fa = np.array(F); fn, _ = face_normals(Vv, Fa[:1])
        if np.dot(fn[0], Vv[Fa[0].tolist()].mean(0) * np.array([1, 0, 1])) < 0: Fa = Fa[:, ::-1]
        s.mesh(slot, Vv, Fa, crease=35 if flutes else 60, fix=False)
        yt = y_s1; rt = rad(y_s1)
        if order in ('doric', 'tuscan'):
            s.lathe(cs, [(rt, yt), (rt * 1.0, yt + ch * 0.18), (rt * 1.22, yt + ch * 0.28), (rt * 1.45, yt + ch * 0.55), (rt * 1.45, yt + ch * 0.6)], segs=segs)
            s.box(cs, -rt * 1.7, yt + ch * 0.6, -rt * 1.7, rt * 1.7, yt + ch, rt * 1.7, bevel=0.01)
        elif order == 'ionic':
            s.lathe(cs, [(rt, yt), (rt * 1.0, yt + ch * 0.12), (rt * 1.3, yt + ch * 0.22), (rt * 1.3, yt + ch * 0.3)], segs=segs)
            s.box(cs, -rt * 1.85, yt + ch * 0.3, -rt * 1.0, rt * 1.85, yt + ch * 0.62, rt * 1.0, bevel=0.015)
            for sx in (-1, 1):   # volute: a drum at each end of the cushion
                s.lathe(cs, [(0, -rt * 0.16), (rt * .52, -rt * 0.16), (rt * .52, rt * 0.16), (0, rt * 0.16)], centre=(0, 0, 0), segs=s.q(18)) if False else None
                with s.at((sx * rt * 1.55, yt + ch * 0.46, 0), 90):
                    with s.at((0, 0, 0), 0): pass
                _drum(s, cs, sx * rt * 1.55, yt + ch * 0.46, rt * 0.5, rt * 1.9, segs)
            s.box(cs, -rt * 2.0, yt + ch * 0.62, -rt * 1.25, rt * 2.0, yt + ch, rt * 1.25, bevel=0.015)
        else:
            s.lathe(cs, [(rt, yt), (rt * 1.1, yt + ch * 0.12), (rt * 1.25, yt + ch * 0.4), (rt * 1.45, yt + ch * 0.62), (rt * 1.5, yt + ch * 0.72), (rt * 1.35, yt + ch * 0.72)][:5], segs=segs)
            for rank, (hh, rr, nL) in enumerate(((0.38, 1.28, 8), (0.62, 1.42, 8))):
                for k in range(nL):
                    a = (k + 0.5 * rank) * 2 * math.pi / nL
                    with s.at((0, yt + ch * (hh - 0.3), 0), math.degrees(a)), s.open_ok():
                        s.mesh(cs, [(rt * 1.05, 0, 0), (rt * rr, ch * 0.22, -rt * 0.32), (rt * rr, ch * 0.22, rt * 0.32), (rt * (rr + 0.1), ch * 0.52, 0), (rt * 1.1, ch * 0.5, 0)],
                               [(0, 1, 2), (1, 3, 2), (1, 4, 3), (0, 2, 4)] if False else [(0, 2, 1), (1, 2, 3), (1, 3, 4), (0, 4, 2)], crease=50, fix=False)
            s.box(cs, -rt * 1.75, yt + ch * 0.74, -rt * 1.75, rt * 1.75, yt + ch, rt * 1.75, bevel=0.02)
def _drum(s, slot, x, y, r, span, segs):
    o = (s._M, s._t, s._sc, s._mir)
    try:
        # cylinder with axis along local z
        s._t = o[1] + o[0] @ (np.array([x, y, 0]) * o[2]); s._M = o[0] @ np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float).T
        s.lathe(slot, [(0, -span * 0.0 - 0.09), (r, -0.09), (r, 0.09), (0, 0.09)], segs=max(10, segs // 2))
    finally: s._M, s._t, s._sc, s._mir = o

@method
def pediment(s, slot, x, y, z, width, rise, yaw=0.0, depth=0.5, cornice=0.32, tympanum_slot=None, recess=0.12, cornice_slot=None):
    """Triangular pediment standing on a horizontal cornice. (x,y,z) = centre of the base at the front plane, facing +z at yaw 0. rise = height of the apex above y."""
    ts = tympanum_slot or slot; cs = cornice_slot or slot; sec = section_cornice(cornice * 0.8, cornice, steps=3)
    with s.at((x, y, z), yaw):
        h = width / 2
        s.sweep(cs, sec, [(-h - 0.2, 0, 0), (h + 0.2, 0, 0)], side=1)      # geison, out toward +z
        s.sweep(cs, sec, [(-h, 0.0, 0), (0, rise, 0), (h, 0.0, 0)], up='perp', side=1)
        s.poly(ts, [(-h + 0.3, cornice, -recess), (h - 0.3, cornice, -recess), (0, rise - 0.1, -recess)], normal=(0, 0, 1))
        s.poly(ts, [(-h, 0, -depth), (-h, 0, 0), (0, rise, 0), (0, rise, -depth)], normal=(0, 1, 0)) if False else None

@method
def balustrade(s, slot, path, y, height=0.95, spacing=0.26, w=0.12, rail_slot=None, closed=False, post_every=6):
    """Rail, base rail and baked balusters along a path of (x,z). Balusters are one stamped part."""
    rs = rail_slot or slot; P = np.asarray(path, float)
    s.sweep(rs, rect_section(-0.09, 0.09, 0, 0.12), P, closed=closed, y=y, side=1)
    s.sweep(rs, rect_section(-0.11, 0.11, 0, 0.1), P, closed=closed, y=y + height - 0.1, side=1)
    bal = Model('baluster', lod=s.lod); n = s.q(8); bal.lathe(slot, [(0, 0), (w * .5, 0), (w * .45, 0.1), (w * .3, .22), (w * .5, .4), (w * .28, height * .62), (w * .4, height - .22), (w * .3, height - .12), (0, height - .12)][:-1] + [(0, height - .12)], segs=n)
    pts = []; E = np.vstack([P, P[:1]]) if closed else P
    for a, b in zip(E[:-1], E[1:]):
        L = np.linalg.norm(b - a); k = max(1, int(L / spacing)); 
        for i in range(k): q = a + (b - a) * (i + 0.5) / k; pts.append((q[0], y + 0.12, q[1]))
    s.array(bal, pts)

@method
def quoins(s, slot, corner, dir_a, dir_b, y0, y1, course=0.3, long=0.65, short=0.38, proud=0.04):
    """Alternating long and short corner blocks. corner=(x,z); dir_a/dir_b = unit (x,z) directions of the two walls leaving the corner (outside is the convex side)."""
    a, b = unit(dir_a), unit(dir_b); n = int((y1 - y0) / course)
    for i in range(n):
        ya = y0 + i * course; la, lb = (long, short) if i % 2 == 0 else (short, long)
        for d, l, o in ((a, la, b), (b, lb, a)):
            p0 = np.array(corner) - o * 0 ; p1 = p0 + d * l; q = np.array(corner)
            lo = np.minimum(q, q + d * l); hi = np.maximum(q, q + d * l); ext = -(o) * 0  # blocks lie along wall d, protruding away from the other wall
            thick = proud + 0.0
            lo2 = lo.copy(); hi2 = hi.copy()
            for k in range(2):
                if abs(o[k]) > 0.5: 
                    if o[k] > 0: hi2[k] = q[k] + proud; lo2[k] = q[k] - 0.02
                    else: lo2[k] = q[k] - proud; hi2[k] = q[k] + 0.02
            s.box(slot, lo2[0], ya + 0.01, lo2[1], hi2[0], ya + course - 0.01, hi2[1], bevel=0.012)

@method
def rusticated(s, slot, p0, p1, y0, y1, course=0.45, block=0.95, proud=0.05, joint=0.04, rock=False, seed=2, bevel=0.025):
    """Wall facing of individual blocks (chamfered joints) on the right of p0 -> p1: rusticated base courses. rock=True roughens the face of every block (rock-faced masonry)."""
    F = WallFrame(p0, p1, y0); rng = np.random.default_rng(seed); n = max(1, int(round((y1 - y0) / course))); ch = (y1 - y0) / n
    for i in range(n):
        off = (block * 0.5) if i % 2 else 0.0; u = -off
        while u < F.L - 1e-6:
            w = block * (0.85 + 0.3 * rng.random()); a = max(0.0, u); b = min(F.L, u + w); u += w
            if b - a < 0.15: continue
            if not rock: _slab(s, F, slot, a + joint / 2, b - joint / 2, y0 + i * ch + joint / 2, y0 + (i + 1) * ch - joint / 2, -proud, proud + 0.02, bevel=bevel)
            else: _rockblock(s, F, slot, a + joint / 2, b - joint / 2, y0 + i * ch + joint / 2, y0 + (i + 1) * ch - joint / 2, proud, rng)
def _rockblock(s, F, slot, u0, u1, v0, v1, proud, rng, nu=4, nv=3):
    us = np.linspace(u0, u1, nu + 1); vs = np.linspace(v0, v1, nv + 1); G = np.zeros((nu + 1, nv + 1, 3))
    for i, u in enumerate(us):
        for j, v in enumerate(vs):
            edge = i in (0, nu) or j in (0, nv); d = -(proud * 0.55 if edge else proud * (0.6 + 0.8 * rng.random())); G[i, j] = F.P(u, v, d)
    V = G.reshape(-1, 3); Fc = []
    for i in range(nu):
        for j in range(nv):
            a, b, c, d = i * (nv + 1) + j, (i + 1) * (nv + 1) + j, (i + 1) * (nv + 1) + j + 1, i * (nv + 1) + j + 1; Fc += [(a, b, c), (a, c, d)]
    Fc = np.array(Fc); fn, _ = face_normals(V, Fc[:1])
    if np.dot(fn[0], F.n) < 0: Fc = Fc[:, ::-1]
    s.mesh(slot, V, Fc, crease=70, fix=False)
    k = nv + 1
    for (ia, ib) in ((0, k * 1 - 0), ):
        pass
    # skirt: the block's four sides down to the wall plane
    ring = [(i, 0) for i in range(nu)] + [(nu, j) for j in range(nv)] + [(i, nv) for i in range(nu, 0, -1)] + [(0, j) for j in range(nv, 0, -1)]
    for q in range(len(ring)):
        a = ring[q]; b = ring[(q + 1) % len(ring)]; pa = G[a]; pb = G[b]; pa0 = F.P(*[(us[a[0]]), (vs[a[1]]), 0.0]); pb0 = F.P(us[b[0]], vs[b[1]], 0.0)
        s.poly(slot, [pa0, pb0, pb, pa], normal=(unit(pa + pb - pa0 - pb0) * 0 + (F.n * 0.0) + unit((pa + pb) / 2 - (G[:, :, :].mean((0, 1))))))

@method
def seating_bowl(s, slot, ring, y0, rows=20, row_depth=0.85, rise=0.42, riser_slot=None, aisles=(), aisle_w=2.0, front_wall=1.0, under=3.0):
    """Stadium or hall seating: a stepped section swept around a closed ring (outward = away from the middle of the bowl: pass the ring counter-clockwise on the
    map as for buildings, but the tiers rise toward the OUTSIDE, so the walk is the inner edge). aisles = fractions 0..1 along the ring where a gap of aisle_w is left."""
    r = ccw(ring); sec = [(0, -under)]
    out = 0.0; y = y0
    sec.append((0, y0 + front_wall)); 
    for i in range(rows): 
        sec += [(out, y + rise * (i + 1) * 0 + (front_wall if i == 0 else 0) + rise * i + 0.0 if False else y0 + front_wall + rise * i), (out + row_depth, y0 + front_wall + rise * i)] if False else []
    pts = [(0.0, y0 - under), (0.0, y0 + front_wall)]; yy = y0 + front_wall
    for i in range(rows): pts += [(i * row_depth, yy + rise * (i + 1)), ((i + 1) * row_depth, yy + rise * (i + 1))]
    pts += [(rows * row_depth, y0 - under)]
    # the section must be counter-clockwise in (out, up): reverse the stepped chain if needed
    sec = np.array(pts); 
    if (np.sum(sec[:, 0] * np.roll(sec[:, 1], -1) - np.roll(sec[:, 0], -1) * sec[:, 1])) < 0: sec = sec[::-1]
    n = len(r); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.roll(r, -1, 0) - r, axis=1))]); tot = L[-1]
    if not aisles: s.sweep(slot, sec, r, closed=True, y=0.0, crease=20); return
    cuts = sorted([a * tot for a in aisles]); segs = []; start = 0.0
    for c in cuts: segs.append((start, c - aisle_w / 2)); start = c + aisle_w / 2
    segs.append((start, tot))
    pr = np.vstack([r, r[:1]])
    def along(t): 
        k = np.searchsorted(L, t, side='right') - 1; k = min(k, n - 1); f = (t - L[k]) / max(L[k + 1] - L[k], 1e-9); return pr[k] * (1 - f) + pr[k + 1] * f
    for a, b in segs:
        if b - a < 1: continue
        ids = [i for i in range(n + 1) if a < L[i] < b]; path = [along(a)] + [pr[i] for i in ids] + [along(b)]; s.sweep(slot, sec, np.array(path), closed=False, y=0.0, crease=20)

@method
def truss(s, slot, a, b, depth, bays, member=0.12, kind='warren', chord=0.18, width=0.2, up=(0, 1, 0)):
    """Planar truss between points a and b (3D), `depth` deep along `up`: two chords, verticals and diagonals (warren | pratt | howe)."""
    a, b = V3(a), V3(b); up = unit(up); d = b - a
    top = [a + up * depth + d * i / bays for i in range(bays + 1)]; bot = [a + d * i / bays for i in range(bays + 1)]
    s.beam(slot, top[0], top[-1], chord, width, up=up); s.beam(slot, bot[0], bot[-1], chord, width, up=up)
    for i in range(bays + 1):
        if kind != 'warren' or i in (0, bays): s.beam(slot, bot[i], top[i], member, width, up=unit(d))
    for i in range(bays):
        if kind == 'warren':
            p, q = (bot[i], top[i + 1]) if i % 2 == 0 else (top[i], bot[i + 1])
        elif kind == 'pratt': p, q = (bot[i], top[i + 1]) if i < bays / 2 else (top[i], bot[i + 1])
        else: p, q = (top[i], bot[i + 1]) if i < bays / 2 else (bot[i], top[i + 1])
        s.beam(slot, p, q, member, width, up=up)

@method
def dome(s, slot, x, y, z, r, kind='hemi', height=None, segs=None, ribs=0, rib_slot=None, lantern=False):
    """Dome: hemi | ellipse | onion | saucer. r = base radius; height defaults to r (hemi), 0.7 r (ellipse), 1.4 r (onion), 0.35 r (saucer)."""
    h = height or {'hemi': r, 'ellipse': 0.7 * r, 'onion': 1.4 * r, 'saucer': 0.35 * r}[kind]; n = s.q(14, 0.45) + 2; segs = segs or s.q(32)
    t = np.linspace(0, 1, n + 1)
    if kind == 'onion': prof = [(r * (math.sin(math.pi * u * 0.85) * (1.0 + 0.18 * math.sin(math.pi * u)) if u < 0.85 else 0.0) * (1 - u * 0.1), h * u) for u in t]; prof[-1] = (0, h)
    else: prof = [(r * math.cos(math.pi / 2 * u), h * math.sin(math.pi / 2 * u)) for u in t]
    prof = [(0.0, 0)] + [(pr_, py_) for pr_, py_ in prof[::-1]] if False else prof
    with s.open_ok(): s.lathe(slot, prof, centre=(x, y, z), segs=segs, crease=70)
    if ribs:
        for i in range(ribs):
            with s.at((x, y, z), 360.0 / ribs * i):
                pts = [(p_[0] + 0.0, p_[1]) for p_ in prof]
                s.sweep(rib_slot or slot, rect_section(-0.05, 0.12, -0.06, 0.06), [(p_[0], p_[1], 0) for p_ in prof[:-1]][::-1], up='perp', side=1) if False else None

# ================================================================== lettering
_FONT = {  # strokes in a 0..1 x 0..1 box (width 0.6 of height)
 'A': [[(0, 0), (.5, 1), (1, 0)], [(.2, .4), (.8, .4)]], 'B': [[(0, 0), (0, 1), (.7, 1), (.9, .85), (.9, .65), (.7, .52), (0, .52)], [(.7, .52), (1, .35), (1, .15), (.75, 0), (0, 0)]],
 'C': [[(1, .85), (.75, 1), (.25, 1), (0, .8), (0, .2), (.25, 0), (.75, 0), (1, .15)]], 'D': [[(0, 0), (0, 1), (.6, 1), (1, .7), (1, .3), (.6, 0), (0, 0)]],
 'E': [[(1, 1), (0, 1), (0, 0), (1, 0)], [(0, .5), (.75, .5)]], 'F': [[(1, 1), (0, 1), (0, 0)], [(0, .5), (.75, .5)]], 'G': [[(1, .85), (.75, 1), (.25, 1), (0, .8), (0, .2), (.25, 0), (.75, 0), (1, .2), (1, .45), (.55, .45)]],
 'H': [[(0, 0), (0, 1)], [(1, 0), (1, 1)], [(0, .5), (1, .5)]], 'I': [[(.5, 0), (.5, 1)], [(.2, 1), (.8, 1)], [(.2, 0), (.8, 0)]], 'J': [[(1, 1), (1, .2), (.75, 0), (.25, 0), (0, .2)]],
 'K': [[(0, 0), (0, 1)], [(1, 1), (0, .45)], [(.3, .62), (1, 0)]], 'L': [[(0, 1), (0, 0), (1, 0)]], 'M': [[(0, 0), (0, 1), (.5, .45), (1, 1), (1, 0)]], 'N': [[(0, 0), (0, 1), (1, 0), (1, 1)]],
 'O': [[(.25, 0), (0, .2), (0, .8), (.25, 1), (.75, 1), (1, .8), (1, .2), (.75, 0), (.25, 0)]], 'P': [[(0, 0), (0, 1), (.75, 1), (1, .8), (1, .65), (.75, .5), (0, .5)]],
 'Q': [[(.25, 0), (0, .2), (0, .8), (.25, 1), (.75, 1), (1, .8), (1, .2), (.75, 0), (.25, 0)], [(.6, .25), (1, -.05)]], 'R': [[(0, 0), (0, 1), (.75, 1), (1, .8), (1, .65), (.75, .5), (0, .5)], [(.5, .5), (1, 0)]],
 'S': [[(1, .85), (.75, 1), (.25, 1), (0, .8), (0, .65), (.25, .5), (.75, .5), (1, .35), (1, .2), (.75, 0), (.25, 0), (0, .15)]], 'T': [[(0, 1), (1, 1)], [(.5, 1), (.5, 0)]],
 'U': [[(0, 1), (0, .2), (.25, 0), (.75, 0), (1, .2), (1, 1)]], 'V': [[(0, 1), (.5, 0), (1, 1)]], 'W': [[(0, 1), (.25, 0), (.5, .6), (.75, 0), (1, 1)]], 'X': [[(0, 0), (1, 1)], [(0, 1), (1, 0)]],
 'Y': [[(0, 1), (.5, .5), (1, 1)], [(.5, .5), (.5, 0)]], 'Z': [[(0, 1), (1, 1), (0, 0), (1, 0)]],
 '0': [[(.25, 0), (0, .2), (0, .8), (.25, 1), (.75, 1), (1, .8), (1, .2), (.75, 0), (.25, 0)]], '1': [[(.2, .8), (.55, 1), (.55, 0)], [(.2, 0), (.9, 0)]], '2': [[(0, .8), (.25, 1), (.75, 1), (1, .8), (1, .6), (0, 0), (1, 0)]],
 '3': [[(0, .85), (.25, 1), (.75, 1), (1, .8), (.75, .55), (.4, .52), (.75, .5), (1, .25), (.75, 0), (.25, 0), (0, .15)]], '4': [[(.75, 0), (.75, 1), (0, .3), (1, .3)]], '5': [[(1, 1), (0, 1), (0, .55), (.7, .6), (1, .4), (1, .2), (.7, 0), (.25, 0), (0, .15)]],
 '6': [[(.9, .9), (.5, 1), (.15, .8), (0, .4), (0, .2), (.25, 0), (.75, 0), (1, .2), (1, .35), (.75, .55), (.25, .55), (0, .4)]], '7': [[(0, 1), (1, 1), (.35, 0)]], '8': [[(.25, .5), (0, .7), (0, .85), (.25, 1), (.75, 1), (1, .85), (1, .7), (.75, .5), (.25, .5), (0, .3), (0, .15), (.25, 0), (.75, 0), (1, .15), (1, .3), (.75, .5)]],
 '9': [[(1, .6), (.75, .45), (.25, .45), (0, .65), (0, .8), (.25, 1), (.75, 1), (1, .8), (1, .6), (.85, .2), (.5, 0), (.1, .1)]], '.': [[(.45, 0), (.55, 0)]], '-': [[(.1, .5), (.9, .5)]], ',': [[(.5, .1), (.4, -.15)]], '&': [[(1, 0), (.1, .7), (.1, .85), (.35, 1), (.6, .85), (.6, .65), (0, .25), (0, .12), (.25, 0), (.55, 0), (1, .5)]], "'": [[(.5, 1), (.5, .75)]],
}
@method
def lettering(s, slot, text, at, facing, height=0.4, depth=0.03, weight=0.14, align='center', spacing=0.28, proud_from=0.0):
    """Raised plain lettering (simple stroked capitals). at=(x,y,z) = baseline centre/left on the wall surface, facing = outward horizontal direction (x,z) of that wall
    (e.g. (0,1) for a south wall). Letters read left to right as seen from outside. Use only for names the real building carries."""
    f = unit(np.array([facing[0], facing[1]], float)); t2 = np.array([f[1] * -1 * -1, 0.0]) if False else np.array([-f[1], f[0]]) * -1   # to the right seen from outside
    right = np.array([-f[1] * -1, 0]) if False else np.array([f[1] * -1, f[0]]) if False else np.array([-f[1], f[0]]) * 0
    # the wall's right-hand direction seen from outside: u = (f_z * -1 ... ) derive from WallFrame convention: outward n=(-tz,tx) => t = (n_z, -n_x)
    t = np.array([f[1], -f[0]]); w = height * 0.62; txt = text.upper(); adv = w + height * spacing; total = adv * len(txt) - height * spacing
    u0 = -total / 2 if align == 'center' else (0 if align == 'left' else -total); lw = height * weight
    for i, chh in enumerate(txt):
        if chh == ' ' or chh not in _FONT: continue
        for st in _FONT[chh]:
            pts = [(u0 + i * adv + p[0] * w, p[1] * height) for p in st]
            if len(pts) == 1: pts = [pts[0], (pts[0][0] + 0.001, pts[0][1])]
            for a, b in zip(pts[:-1], pts[1:]):
                pa = np.array([at[0] + t[0] * a[0], at[1] + a[1], at[2] + t[1] * a[0]]); pb = np.array([at[0] + t[0] * b[0], at[1] + b[1], at[2] + t[1] * b[0]])
                off = np.array([f[0], 0, f[1]]) * (depth / 2 + proud_from); L = np.linalg.norm(pb - pa)
                if L < 1e-6: continue
                s.beam(slot, pa + off, pb + off, lw, depth, up=(f[0], 0, f[1]))

# ================================================================== sites: outline, ground and lidar roof heights for a named building
_LID = {}
def _lidar():
    if not _LID:
        z = np.load(os.path.join(ROOT, 'raw', 'lidar.npz')); _LID.update(X0=int(z['X0']), Z0=int(z['Z0']), grnd=z['grnd'], bld=z['bld'], top=z['top'])
    return _LID
class Site:
    """Truth for one building from the data: outline (world metres), ground elevation, OSM eave height, lidar roof heights.
        site = Site('Harker Hall')             # core_outlines.json name, venues.json key or name, or a BuildingRec name from the tiles
        site.ring (ccw, world)  site.anchor (x, z)  site.y (ground elevation, m above sea level)  site.eave (OSM/Overture height or None)
        site.local(ring) -> ring relative to the anchor (what you build with)        site.ground(x, z)  site.roof(x, z)  (world x,z -> metres above site.y)
        site.roof_line(p0, p1, n) -> heights sampled along a world line              site.obb() -> centre, yaw of the long side, length, width
    The model is built around the anchor; JSON "x","z" must be the anchor and "y" site.y."""
    def __init__(s, name, ring=None, y=None, eave=None, holes=None):
        s.name, s.holes, s.eave, s.source = name, [], eave, 'given'
        if ring is None: ring, y, eave, holes, s.source = _find_site(name)
        s.ring = ccw(ring); s.eave = eave; s.holes = [np.asarray(h, float).reshape(-1, 2) for h in (holes or [])]
        s.anchor = tuple(float(v) for v in np.round(s.ring.mean(0), 1))
        s.y = float(y) if y is not None else s._auto_y()
    def _auto_y(s):
        L = _lidar(); xs = np.arange(s.ring[:, 0].min() - 5, s.ring[:, 0].max() + 5, 2); zs = np.arange(s.ring[:, 1].min() - 5, s.ring[:, 1].max() + 5, 2)
        v = [L['grnd'][int(z) - L['Z0'], int(x) - L['X0']] for x in xs for z in zs if 0 <= int(z) - L['Z0'] < L['grnd'].shape[0] and 0 <= int(x) - L['X0'] < L['grnd'].shape[1]]; v = [a for a in v if a > 150]
        return float(np.percentile(v, 20)) if v else 224.0
    def local(s, pts): return np.asarray(pts, float) - np.array(s.anchor)
    def _g(s, arr, x, z):
        L = _lidar(); i, j = int(math.floor(x)) - L['X0'], int(math.floor(z)) - L['Z0']
        return float(arr[j, i]) if 0 <= j < arr.shape[0] and 0 <= i < arr.shape[1] else float('nan')
    def ground(s, x, z): return s._g(_lidar()['grnd'], x, z) - s.y
    def roof(s, x, z):
        v = s._g(_lidar()['bld'], x, z); return v - s.y if v == v and v > 0 else float('nan')
    def roof_line(s, p0, p1, n=40):
        p0, p1 = np.asarray(p0, float), np.asarray(p1, float); return np.array([s.roof(*(p0 + (p1 - p0) * t)) for t in np.linspace(0, 1, n)])
    def roof_max(s):
        v = [s.roof(x, z) for x in np.arange(s.ring[:, 0].min(), s.ring[:, 0].max(), 1) for z in np.arange(s.ring[:, 1].min(), s.ring[:, 1].max(), 1)]; v = [a for a in v if a == a]; return float(np.percentile(v, 99)) if v else float('nan')
    def roof_grid(s, step=1.0, pad=2):
        """(x0, z0, step, array[z][x]) of roof height above y inside the outline's box; nan where there is no building return."""
        x0, z0 = math.floor(s.ring[:, 0].min()) - pad, math.floor(s.ring[:, 1].min()) - pad; x1, z1 = math.ceil(s.ring[:, 0].max()) + pad, math.ceil(s.ring[:, 1].max()) + pad
        xs = np.arange(x0, x1, step) + step / 2; zs = np.arange(z0, z1, step) + step / 2; return x0, z0, step, np.array([[s.roof(x, z) for x in xs] for z in zs])
    def obb(s):
        from shapely.geometry import Polygon
        r = Polygon(s.ring).minimum_rotated_rectangle; c = np.array(r.exterior.coords)[:4]; e = [np.linalg.norm(c[i + 1] - c[i]) for i in range(3)]
        a, b = (c[1] - c[0], c[2] - c[1]); long_ = a if np.linalg.norm(a) >= np.linalg.norm(b) else b
        yaw = -math.degrees(math.atan2(long_[1], long_[0])); return dict(centre=tuple(float(v) for v in r.centroid.coords[0]), yaw=yaw, length=max(e[0], e[1]), width=min(e[0], e[1]))
    def radius(s): return float(np.linalg.norm(s.ring - np.array(s.anchor), axis=1).max())
    def info(s):
        """Starter content for the landmark JSON."""
        return dict(name=s.name, x=s.anchor[0], z=s.anchor[1], y=round(s.y, 2), yaw=0, radius=round(s.radius() + 6, 1),
                    hide=dict(names=[s.name], ring=[round(float(v), 2) for v in s.ring.reshape(-1)], pad=1.5),
                    collide=[[round(float(v), 2) for v in s.ring.reshape(-1)]], source=s.source)
def _find_site(name):
    q = name.lower().strip()
    d = json.load(open(os.path.join(ROOT, 'public', 'landmarks', 'core_outlines.json')))
    for k, v in d.items():
        if k.lower() == q: return np.array(v['ring']).reshape(-1, 2), v['y'], v['h'], [np.array(h).reshape(-1, 2) for h in v.get('holes', [])], 'core_outlines.json'
    d = json.load(open(os.path.join(ROOT, 'public', 'data', 'venues.json')))['venues']
    for k, v in d.items():
        if k.lower() == q or v['name'].lower() == q: return np.array(v['ring'], float), v['y'], v.get('h'), [], 'venues.json'
    # tile records by name
    import glob, gzip
    for f in glob.glob(os.path.join(ROOT, 'public', 'data', 't', '*.cut')):
        tx, tz = map(int, os.path.basename(f)[:-4].split('_')); b = gzip.open(f).read(); n = struct.unpack('<I', b[:4])[0]; meta = json.loads(b[4:4 + n])['m']
        for r in meta['b']:
            if (r.get('n') or '').lower() == q and not r.get('pt'):
                p = np.array(r['p'], float).reshape(-1, 2) / 100 + np.array([tx * 256, tz * 256]); return p, r['y'], r['h'], [], f'tile {tx}_{tz}'
    raise KeyError(f'no building named {name!r} in core_outlines.json, venues.json or the tiles')

# ================================================================== levels of detail
def simplify(m: Model, target, crease=40.0, lock_border=True, name=None):
    """A new Model with about `target` triangles from m (meshoptimizer, per material slot, positions welded). UVs are re-projected, ambient shade and the
    pane value are carried over by nearest vertex. Needs: uv pip install --python .venv/bin/python meshoptimizer"""
    import meshoptimizer as mo
    from scipy.spatial import cKDTree
    P, N, UV, AO, L, T, SI, names = m.arrays(); W = _weld(P); nv = W.max() + 1; pos = np.zeros((nv, 3), np.float32); pos[W] = P; Tw = W[T]
    ok = (Tw[:, 0] != Tw[:, 1]) & (Tw[:, 1] != Tw[:, 2]) & (Tw[:, 0] != Tw[:, 2]); Tw = Tw[ok]; SIk = SI[ok]; total = len(Tw)
    out = Model(name or m.name + '-lod', lod=1); tree = cKDTree(P); res = 0
    for si, nm in enumerate(names):
        idx = Tw[SIk == si].astype(np.uint32).ravel()
        if len(idx) == 0: continue
        tgt = max(12, int(len(idx) / 3 * target / max(total, 1)) * 3)
        if len(idx) <= tgt: new = idx
        else:
            dest = np.zeros_like(idx); err = np.zeros(1, np.float32)
            n = mo.simplify(dest, idx, pos, target_index_count=tgt, target_error=0.15, options=(mo.SIMPLIFY_LOCK_BORDER if lock_border else 0) | mo.SIMPLIFY_SPARSE, result_error=err)
            if n > tgt * 1.3:
                dest2 = np.zeros_like(idx); n = mo.simplify_sloppy(dest2, idx, pos, target_index_count=tgt, target_error=0.5); dest = dest2
            new = dest[:n]
        F = new.reshape(-1, 3).astype(np.int64)
        if len(F) == 0: continue
        used = np.unique(F); remap = -np.ones(nv, np.int64); remap[used] = np.arange(len(used)); Fl = remap[F]; Vl = pos[used].astype(float)
        _, nn = tree.query(Vl); out.mesh(nm, Vl, Fl, crease=crease, fix=False, ao=AO[nn][np.repeat(np.arange(len(Fl)), 3)] if False else 1.0)
        c = out.chunks[-1]; _, nn2 = tree.query(c.P); c.AO = AO[nn2]; c.L = L[nn2]
    return out

def levels(m: Model, mid=None, far=None, shadow=None, bake=True):
    """Near/middle/far/shadow set from the finished near model. Pass your own Model for any level you built by hand."""
    if bake: bake_ao(m)
    t = {'near': m}
    t['mid'] = mid or simplify(m, LIMITS[1] * 0.92, name=m.name + '-mid')
    t['far'] = far or simplify(t['mid'], LIMITS[2] * 0.9, lock_border=False, crease=60, name=m.name + '-far')
    t['shadow'] = shadow or simplify(t['far'], LIMITS[3] * 0.9, lock_border=False, crease=90, name=m.name + '-shadow')
    return t

# ================================================================== binary export
HEADER = 4096
def _quant(m: Model, kind, slots=()):
    P, N, UV, AO, L, T, SI, names = m.arrays()
    # the far level looks its colour up in the header's slot list, not in its own: a slot lost in simplify() must not shift the others
    FI = np.array([slots.index(n) if n in slots else 0 for n in names])[SI] if kind == 'far' else SI
    pos = np.round(P * 100).astype(np.int32)
    if np.abs(pos).max() > 32767: raise ValueError('model larger than +-327 m from its anchor')
    cols = [pos]
    if kind != 'shadow':
        cols += [np.clip(np.round(N * 127), -127, 127).astype(np.int32), np.round(UV * 100).astype(np.int32).clip(-32768, 32767),
                 np.round(np.clip(AO, 0, 1) * 255).astype(np.int32)[:, None], (np.round(L * 255) if kind != 'far' else SI_of_vertex(T, FI, len(P))).astype(np.int32).clip(0, 255)[:, None]]
    A = np.hstack(cols); _, first, inv = np.unique(A, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
    return A[first], inv[T], SI, names
def SI_of_vertex(T, SI, nv):
    v = np.zeros(nv); v[T[:, 0]] = SI; v[T[:, 1]] = SI; v[T[:, 2]] = SI; return v
def _pad4(b): return b + b'\0' * (-len(b) % 4)
def export(slug, lv, info=None, outdir=OUTDIR, write_json=True, verbose=True):
    """Write public/landmarks/hero/<slug>.bin (levels near, mid, far, shadow) and, if absent, a starter <slug>.json from `info` (Site.info()). Then run
    tools/hero/build_index.py (export does it for you). Returns the byte size."""
    os.makedirs(outdir, exist_ok=True); slots = sorted({sl for k in ('near', 'mid', 'far') for sl in lv[k].slots_used()}); body = bytearray(); lev = []
    for kind in ('near', 'mid', 'far', 'shadow'):
        m = lv[kind]; A, T, SI, names = _quant(m, kind, slots); nv = len(A); big = nv > 65535
        order = np.argsort(SI, kind='stable'); T = T[order]; SI = SI[order]; start = HEADER + len(body); rec = dict(kind=kind, tris=int(len(T)), verts=int(nv), idx32=bool(big), groups=[])
        def put(arr, dt, key):
            nonlocal body; b = _pad4(np.ascontiguousarray(arr.astype(dt)).tobytes()); rec[key] = [HEADER + len(body), len(arr)]; body += b
        put(A[:, 0:3], np.int16, 'pos')
        if kind != 'shadow':
            n4 = np.hstack([A[:, 3:6], np.zeros((nv, 1), np.int32)]); put(n4, np.int8, 'nrm'); put(A[:, 6:8], np.int16, 'uv'); put(A[:, 8:10], np.uint8, 'sh')
        for si in np.unique(SI):
            sel = np.flatnonzero(SI == si); rec['groups'].append([slots.index(names[si]) if kind != 'shadow' or names[si] in slots else 0, int(sel[0]) * 3, int(len(sel)) * 3])
        put(T.reshape(-1), np.uint32 if big else np.uint16, 'idx'); lev.append(rec)
    nl = lv['near']; lo, hi = nl.bounds()
    head = dict(v=1, name=lv['near'].name, slots=slots, bounds=[lo.round(2).tolist(), hi.round(2).tolist()], levels=lev, unit=0.01)
    hb = json.dumps(head, separators=(',', ':')).encode(); assert len(hb) < HEADER - 12, 'header too large'
    blob = b'HERO' + struct.pack('<II', 1, len(hb)) + hb; blob += b'\0' * (HEADER - len(blob)) + bytes(body)
    path = os.path.join(outdir, slug + '.bin'); open(path, 'wb').write(blob)
    if verbose:
        print(f'export {slug}: {len(blob) / 1e6:.2f} MB, slots {slots}'); 
        for r in lev: print(f"  {r['kind']:6s} {r['tris']:7d} tris {r['verts']:7d} verts")
        for k, lim in zip(('near', 'mid', 'far', 'shadow'), LIMITS):
            if lv[k].tris() > lim: print(f'  WARNING {k} has {lv[k].tris()} tris, limit {lim}')
        if len(lv['near'].slots_used()) > MAX_NEAR_SLOTS: print(f'  WARNING near level uses {len(lv["near"].slots_used())} slots (max {MAX_NEAR_SLOTS})')
    if write_json and info is not None:
        jp = os.path.join(outdir, slug + '.json')
        if not os.path.exists(jp): d = dict(info); d['model'] = slug + '.bin'; json.dump(d, open(jp, 'w'), indent=1); print('  wrote starter', jp)
    try:     # seat pieces that hang in the air (tools/landmark_floating.mjs, near level; only for a slug that is already in index.json: for a new one run it by hand after build_index.py)
        import subprocess
        for _ in range(4):
            r = subprocess.run(['node', os.path.join(ROOT, 'tools', 'landmark_floating.mjs'), slug, outdir], cwd=ROOT, env=dict(os.environ, SETTLE='1'), capture_output=True, text=True)
            if verbose and 'seated' in r.stdout: print('  ' + [l for l in r.stdout.splitlines() if 'seated' in l][0])
            if r.returncode == 0 or 'seated 0' in r.stdout: break
        if r.returncode: print('  WARNING floating pieces are left, or the check did not run:', (r.stderr.strip() or r.stdout.strip())[-400:])
    except Exception as e: print('  floating pieces not seated:', e)
    try:
        import subprocess; subprocess.run([sys.executable, os.path.join(HERE, 'build_index.py')], check=True, capture_output=not verbose)
    except Exception as e: print('  index not rebuilt:', e)
    return len(blob)

def rect_cover(ring, step=0.5, min_area=12.0, cover=0.97, max_rects=8):
    """Cover a (mostly rectilinear) outline with overlapping maximal rectangles aligned to its main axis, for one roof_hip()/roof_gable() per wing.
    Returns [(centre (x,z), length, width, yaw_deg)], the long side along the ridge. Rasterised at `step` metres."""
    from shapely.geometry import Polygon, Point
    from shapely import contains_xy
    poly = Polygon(ccw(ring)); box = poly.minimum_rotated_rectangle; c = np.array(box.exterior.coords)[:4]; a, b = c[1] - c[0], c[2] - c[1]
    d = a / np.linalg.norm(a) if np.linalg.norm(a) >= np.linalg.norm(b) else b / np.linalg.norm(b); n = np.array([-d[1], d[0]]); ctr = np.array(box.centroid.coords[0])
    pts = np.array(poly.exterior.coords) - ctr; u = pts @ d; v = pts @ n; u0, u1, v0, v1 = u.min(), u.max(), v.min(), v.max()
    us = np.arange(u0 + step / 2, u1, step); vs = np.arange(v0 + step / 2, v1, step); UU, VV = np.meshgrid(us, vs); X = ctr[0] + UU * d[0] + VV * n[0]; Z = ctr[1] + UU * d[1] + VV * n[1]
    inside = contains_xy(poly.buffer(0.01), X, Z); left = inside.copy(); out = []; total = inside.sum()
    while left.sum() > (1 - cover) * total and len(out) < max_rects:
        best = (0, None); H = np.zeros(inside.shape[1], int)
        for j in range(inside.shape[0]):
            H = np.where(inside[j], H + 1, 0); st = []
            for i in range(len(H) + 1):
                h = H[i] if i < len(H) else 0; s0 = i
                while st and st[-1][1] >= h:
                    s0, hh = st.pop(); area = hh * (i - s0)
                    if area > best[0] and left[j - hh + 1:j + 1, s0:i].any(): best = (area, (j - hh + 1, j, s0, i - 1))
                st.append((s0, h))
        if best[1] is None or best[0] * step * step < min_area: break
        j0, j1, i0, i1 = best[1]; left[j0:j1 + 1, i0:i1 + 1] = False
        cu = (us[i0] + us[i1]) / 2; cv = (vs[j0] + vs[j1]) / 2; L = (i1 - i0 + 1) * step; W = (j1 - j0 + 1) * step
        cc = ctr + d * cu + n * cv; yaw = -math.degrees(math.atan2(d[1], d[0]))
        out.append(((float(cc[0]), float(cc[1])), float(L), float(W), float(yaw)))
    return out
