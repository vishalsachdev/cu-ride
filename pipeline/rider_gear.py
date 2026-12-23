"""Original geometry for the rider: helmet with chin straps, daypack with straps, shoes.  Nothing here comes from an outside asset; only the size of the head,
the foot and the trunk is read from the CC0 body.  Every part is a dict with P, T, C, W, G (own design-space position, for seams in the shader) and an id."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.spatial import cKDTree
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d
import rider_skel as rs, rider_garment as rg, people_mh as mh

B = rs.BI; s01 = rg.smooth01; ID = dict(jacket=0, trousers=1, pack=2, web=3, sock=4, skin=10, hair=11, helmet=12, upper=13, sole=14, plastic=15, refl=16)


def one(bone): w = np.zeros(rs.NB); w[B[bone]] = 1; return w
def quads(q): return np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])


def grid(X, wrap=False):
    nu, nv, _ = X.shape; idx = np.arange(nu * nv).reshape(nu, nv); i = np.arange(nu if wrap else nu - 1); a, b = idx[i], idx[(i + 1) % nu]; q = np.stack([a[:, :-1], b[:, :-1], b[:, 1:], a[:, 1:]], -1).reshape(-1, 4); return X.reshape(-1, 3).copy(), quads(q)


def outward(P, T, centre):
    n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); return T[:, [0, 2, 1]] if (n * (P[T].mean(1) - centre)).sum() < 0 else T


def part(name, P, T, colour, idn, W, G=None, N=None, rough=0.8):
    C = np.tile(colour, (len(P), 1)) if np.ndim(colour) == 1 else colour
    return dict(name=name, P=P, T=T, N=mh.vertex_normals(P, T) if N is None else N, C=C.astype(float), W=np.tile(W, (len(P), 1)) if W.ndim == 1 else W, G=P.copy() if G is None else G, id=np.full(len(P), idn), rough=np.broadcast_to(np.asarray(rough, float), len(P)).copy(), UV=np.tile([0.95, 0.9], (len(P), 1)))  # plain parts look at the white corner of the picture


def tube(pts, r, seg=6, n=None):
    pts = np.asarray(pts, float); q = CubicSpline(np.linspace(0, 1, len(pts)), pts)(np.linspace(0, 1, n or len(pts) * 4)) if len(pts) > 2 else pts; tg = np.gradient(q, axis=0); tg /= np.linalg.norm(tg, axis=1, keepdims=True); ref = np.array([0.13, 1.0, 0.07]); s = np.cross(tg, ref); s /= np.linalg.norm(s, axis=1, keepdims=True); f = np.cross(s, tg)
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False); X = q[None] + (np.cos(a)[:, None, None] * s[None] + np.sin(a)[:, None, None] * f[None]) * r; P, T = grid(X, True); n0 = np.cross(P[T[0, 1]] - P[T[0, 0]], P[T[0, 2]] - P[T[0, 0]]); return P, T if n0 @ (P[T[0]].mean(0) - q[0]) > 0 else T[:, [0, 2, 1]]


# ---------------------------------------------------------------- helmet: a plain round city helmet with long soft vents
def helmet(ctx, shell, dark):
    h = ctx.P0[ctx.dom == B['head']]; top = h[:, 1].max(); xs = np.abs(h[:, 0]).max(); zc = -0.052; a, yc = xs + 0.019, 1.605; b = top + 0.024 - yc; NT, NP = 80, 24; th = np.linspace(0, 2 * np.pi, NT, endpoint=False); at = np.abs(np.arctan2(np.sin(th), np.cos(th)))
    edge = 1.672 - 0.040 * s01(at, 0.7, 1.5) - 0.030 * s01(at, 2.1, 3.0); n = 2.3; cz = 0.121 + 0.017 * s01(np.cos(th), 0.0, 1.0); rho = (np.abs(np.sin(th)) ** n + np.abs(np.cos(th)) ** n) ** (-1 / n)
    def dome(k, inner=0.0):
        pe = np.arccos(np.clip((edge - yc) / (b * k), -1, 1))[:, None] * np.linspace(0, 1, NP)[None]; sp = np.sin(pe); return np.stack([a * k * sp * (np.sin(th) * rho)[:, None], yc + b * k * np.cos(pe), zc - k * sp * (cz * np.cos(th) * rho)[:, None]], -1)
    X = dome(1.0); on = lambda az, p: np.array([a * np.sin(p) * np.sin(az), yc + b * np.cos(p), zc - (0.121 + 0.017 * s01(np.cos(az), 0.0, 1.0)) * np.sin(p) * np.cos(az)]); d = np.full(X.shape[:2], 9.0); r = np.radians
    for (a0, p0), (a1, p1), w in [((20, 60), (32, 30), .0095), ((58, 62), (70, 40), .0095), ((158, 60), (146, 30), .0095), ((122, 62), (112, 42), .0095), ((0, 34), (0, 12), .0085), ((180, 36), (180, 14), .0085)]:
        for s in ((1, -1) if a0 % 180 else (1,)):
            pts = np.array([on(r(s * (a0 + (a1 - a0) * f)), r(p0 + (p1 - p0) * f)) for f in np.linspace(0, 1, 9)]); d = np.minimum(d, np.linalg.norm(X[:, :, None] - pts[None, None], axis=-1).min(-1) - w)
    cen = np.array([0, 1.60, zc]); k = 1 - s01(d, -0.004, 0.0035); nr = X - cen; nr /= np.linalg.norm(nr, axis=-1, keepdims=True); X2 = X - nr * 0.012 * k[..., None]; P, T = grid(X2, True); T = outward(P, T, cen); kk = k.reshape(-1, 1); C = shell * (1 - kk) + dark * kk
    out = [part('helmet', P, T, C, ID['helmet'], one('head'), rough=0.42 + 0.4 * kk[:, 0])]
    # rim: a soft black edge that turns inwards, and the padding behind it
    e0, e1, e2 = X[:, -1], dome(0.985)[:, -1] - [0, 0.006, 0], dome(0.90)[:, -1] + [0, 0.004, 0]; P, T = grid(np.stack([e0, e1, e2, dome(0.90)[:, -8]], 1), True); T = np.concatenate([T, T[:, [0, 2, 1]]]); out.append(part('rim', P, T, dark, ID['plastic'], one('head'), rough=0.85))
    return out


def chin_straps(ctx, colour):
    head = ctx.P0[ctx.dom == B['head']]; tree = cKDTree(head); out = []
    def push(p, r=0.006): d, i = tree.query(p); v = p - head[i]; l = np.linalg.norm(v); return head[i] + v / max(l, 1e-6) * r if d < r else p
    for s in (1, -1):
        for pth in ([(0.092, 1.640, -0.112), (0.086, 1.590, -0.105), (0.074, 1.545, -0.098), (0.042, 1.507, -0.122), (0.0, 1.497, -0.136)], [(0.092, 1.620, 0.005), (0.086, 1.580, -0.012), (0.078, 1.552, -0.060), (0.074, 1.545, -0.098)]):
            q = np.array([push(p) for p in CubicSpline(np.linspace(0, 1, len(pth)), np.array(pth) * [s, 1, 1])(np.linspace(0, 1, 18))]); q = gaussian_filter1d(q, 1.2, axis=0, mode='nearest'); tg = np.gradient(q, axis=0); tg /= np.linalg.norm(tg, axis=1, keepdims=True); nr = q - [0, 1.58, -0.06]; nr -= tg * (nr * tg).sum(1, keepdims=True); nr /= np.linalg.norm(nr, axis=1, keepdims=True); sd = np.cross(tg, nr); P, T = grid(np.stack([q + sd * 0.0075, q - sd * 0.0075], 1)); out.append(part('chin', P, np.concatenate([T, T[:, [0, 2, 1]]]), colour, ID['web'], one('head'), N=np.repeat(nr, 2, 0), rough=0.9))
    P, T = tube([[-0.012, 1.501, -0.139], [0.0, 1.499, -0.143], [0.012, 1.501, -0.139]], 0.0065, 6); out.append(part('buckle', P, T, np.array([.02, .02, .02]), ID['plastic'], one('head'), rough=0.5)); return out


# ---------------------------------------------------------------- daypack.  All in the upright frame of the chest bone; back(x, y) is the jacket surface there
def box(a, b, c, e1, e2, nu, nv):
    fe = lambda w, m: np.sign(w) * np.abs(w) ** m; ph = np.linspace(-np.pi / 2, np.pi / 2, nv); th = np.linspace(0, 2 * np.pi, nu, endpoint=False); cp = fe(np.cos(ph), e1)[None]; return np.stack([a * cp * fe(np.cos(th), e2)[:, None], b * fe(np.sin(ph), e1)[None] * np.ones((nu, 1)), c * cp * fe(np.sin(th), e2)[:, None]], -1)


def daypack(back, y0, y1, main, lid, base, zipc, refl):
    a, b = 0.142, (y1 - y0) / 2; yc = (y0 + y1) / 2; c = 0.070; W = one('chest'); out = []; zb = lambda x, y: back(np.clip(np.abs(x), 0, 0.10), np.clip(y, y0, y1)); rng = np.random.default_rng(5); k = rng.normal(size=(7, 3)) * [22, 16, 14]; ph = rng.uniform(0, 6, 7); soft = lambda p: sum(np.sin(p @ k[i] + ph[i]) for i in range(7)) / 7
    def shape(X, push, lump):
        X = X.copy(); y = X[..., 1] / b; X[..., 0] *= 1 - 0.13 * s01(y, 0.1, 1.0) - 0.05 * s01(-y, 0.6, 1.0); X[..., 2] *= 1 + 0.22 * s01(-y, -0.5, 0.7) - 0.30 * s01(y, 0.35, 1.0); f = s01(X[..., 2], -c * 0.6, c * 0.8); X[..., 2] += lump * soft(X) * f; X[..., 0] += lump * 0.6 * soft(X[..., [1, 2, 0]]) * np.sign(X[..., 0]); X[..., 1] += yc; X[..., 2] += zb(X[..., 0], X[..., 1]) + push; return X
    X = shape(box(a, b, c, 0.42, 0.50, 40, 24), c * 0.86, 0.0055); P, T = grid(X, True); T = outward(P, T, P.mean(0)); G = P.copy(); G[:, 1] -= yc; low = s01(-(P[:, 1] - yc) / b, 0.60, 0.64)[:, None]; out.append(part('pack', P, T, main * (1 - low) + base * low, ID['pack'], W, G, rough=0.9)); tree = cKDTree(P); N = out[0]['N']
    def on(x, y):  # the outer face at (x, y)
        x, y = np.broadcast_arrays(x, y); q = np.stack([x, y, np.full(x.shape, 0.6)], -1).reshape(-1, 3); m = N[:, 2] > 0.05; Q = P[m]; d, i = cKDTree(Q[:, :2]).query(q[:, :2], k=4); w = 1 / np.maximum(d, 1e-4); w /= w.sum(1, keepdims=True); return (Q[i, 2] * w).sum(1).reshape(x.shape)
    # front pocket: a flatter second box let into the face
    a2, b2, c2 = 0.108, b * 0.44, 0.030; Xp = box(a2, b2, c2, 0.38, 0.42, 32, 14); yp = yc - b * 0.27; Xp[..., 0] *= 1 - 0.06 * Xp[..., 1] / b2; Xp[..., 2] += 0.004 * soft(Xp + 3) * (Xp[..., 2] > 0); Xp[..., 1] += yp; Xp[..., 2] += on(Xp[..., 0], Xp[..., 1]) + 0.004; Pp, Tp = grid(Xp, True); Tp = outward(Pp, Tp, Pp.mean(0)); G = Pp.copy(); G[:, 1] -= yp; G[:, 2] = 9; out.append(part('pocket', Pp, Tp, lid, ID['pack'], W, G, rough=0.9))
    # zips: a black tape with a lighter bead, round the main opening and along the top of the pocket
    t = np.linspace(-0.12, 1.12, 40); xz, yz = 0.112 * np.cos(np.pi * (1 - t)), yc + b * 0.12 + (b * 0.68) * np.clip(np.sin(np.pi * np.clip(t, 0, 1)), 0, 1) ** 0.75 - b * 0.9 * (np.clip(-t, 0, 1) + np.clip(t - 1, 0, 1)); line = np.stack([xz, yz, on(xz, yz) + 0.001], 1); P1, T1 = tube(line, 0.0036, 5, 60); out.append(part('zip', P1, T1, zipc, ID['plastic'], W, rough=0.6))
    xz = np.linspace(-0.086, 0.086, 14); yz = np.full(14, yp + b2 * 0.66); tp = cKDTree(Pp[:, :2] * [1, 1]); zq = np.array([Pp[tp.query([x, y], k=8)[1]][:, 2].max() for x, y in zip(xz, yz)]); P1, T1 = tube(np.stack([xz, yz, zq + 0.0005], 1), 0.003, 5, 24); out.append(part('zip2', P1, T1, zipc, ID['plastic'], W, rough=0.6))
    # side pockets, a grab loop and a small reflective tab below the pocket
    for s in (1, -1):
        Xs = box(0.020, b * 0.40, 0.044, 0.45, 0.45, 18, 10); Xs[..., 0] += s * (a * 0.965); Xs[..., 1] += yc - b * 0.42; Xs[..., 2] += zb(np.full(Xs.shape[:2], 0.1), Xs[..., 1]) + c * 0.80; Ps, Ts = grid(Xs, True); out.append(part('side', Ps, outward(Ps, Ts, Ps.mean(0)), lid * 0.85, ID['pack'], W, np.full_like(Ps, 9.0), rough=0.92))
    zt = zb(0.0, y1) + 0.030; P1, T1 = tube([[-0.030, y1 - 0.012, zt], [-0.022, y1 + 0.020, zt - 0.004], [0.022, y1 + 0.020, zt - 0.004], [0.030, y1 - 0.012, zt]], 0.0055, 6, 16); out.append(part('loop', P1, T1, zipc, ID['web'], W, rough=0.9))
    xs, ys = np.meshgrid(np.linspace(-0.045, 0.045, 10), yp - b2 - np.array([0.030, 0.012]), indexing='ij'); Pr, Tr = grid(np.stack([xs, ys, on(xs, ys).max() * 0.5 + on(xs, ys) * 0.5 + 0.005], -1)); n = np.cross(Pr[Tr[0, 1]] - Pr[Tr[0, 0]], Pr[Tr[0, 2]] - Pr[Tr[0, 0]]); out.append(part('tab', Pr, Tr if n[2] > 0 else Tr[:, [0, 2, 1]], refl, ID['refl'], W, rough=0.5))
    return out


def strap_paths(y0, y1):
    """centre line of a shoulder strap in the chest frame: from the pack over the shoulder, down the chest, under the arm and back to the pack"""
    return {s: np.array([(s * 0.050, y1 - 0.035, 0.16), (s * 0.066, y1 + 0.02, 0.13), (s * 0.086, 1.50, 0.02), (s * 0.098, 1.42, -0.12), (s * 0.108, 1.30, -0.20), (s * 0.135, 1.19, -0.16), (s * 0.19, 1.12, 0.0), (s * 0.135, y0 + 0.055, 0.12)]) for s in (1, -1)}


def strap(P, N, path, colour):
    """padded band along the path, laid on the surface points P with normals N; returns the part and the surface points each vertex hangs on"""
    tr = cKDTree(P); q = CubicSpline(np.linspace(0, 1, len(path)), path)(np.linspace(0, 1, 70))
    for _ in range(3): d, i = tr.query(q, k=8); w = 1 / np.maximum(d, 3e-3); w /= w.sum(1, keepdims=True); q = gaussian_filter1d((P[i] * w[..., None]).sum(1), 2.0, axis=0, mode='nearest')
    u = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; q = np.stack([np.interp(np.linspace(0, u[-1], 56), u, q[:, k]) for k in range(3)], 1); d, i = tr.query(q, k=14); nr = gaussian_filter1d(N[i].mean(1), 2, axis=0, mode='nearest'); tg = np.gradient(q, axis=0); tg /= np.linalg.norm(tg, axis=1, keepdims=True); nr -= tg * (nr * tg).sum(1, keepdims=True); nr /= np.linalg.norm(nr, axis=1, keepdims=True); sd = np.cross(tg, nr); t = np.linspace(0, 1, 56); pad = 1 - s01(t, 0.60, 0.68); wd = 0.012 + 0.018 * pad; hh = 0.0022 + 0.0065 * pad
    prof = [(-1, 0.0), (-0.93, 0.8), (-0.45, 1.0), (0.45, 1.0), (0.93, 0.8), (1, 0.0)]; X = np.stack([q + sd * (wd * a)[:, None] + nr * (0.0035 + hh * h - 0.003 * (abs(a) == 1))[:, None] for a, h in prof], 1)
    lay, _ = tr.query(X.reshape(-1, 3)); Pm, T = grid(X); mid = np.repeat(q, len(prof), 0); T = T if ((np.cross(Pm[T[:, 1]] - Pm[T[:, 0]], Pm[T[:, 2]] - Pm[T[:, 0]]) * np.repeat(nr, len(prof), 0)[T[:, 0]]).sum() > 0) else T[:, [0, 2, 1]]; d, i = tr.query(mid, k=8); w = 1 / np.maximum(d, 4e-3); w /= w.sum(1, keepdims=True); G = np.stack([np.tile([p[0] for p in prof], 56) * np.repeat(wd, len(prof)), np.repeat(t, len(prof)) * u[-1], np.zeros(len(Pm))], 1)
    return part('strap', Pm, T, colour, ID['web'], np.zeros(rs.NB), G, rough=0.92), i, w


# ---------------------------------------------------------------- shoes: plain canvas-and-rubber trainers built round the foot
def shoe(foot, ank, psi, sole_y, S, upper, sole, lace, tab):
    """foot: rest-pose foot and ankle points; the shoe is designed in a frame that looks straight ahead (-z) under the ankle"""
    R = rs.ry(psi); X = (foot - ank) @ R.T; gy = sole_y - ank[1]; low = X[X[:, 1] < 0.035]; zt, zh = X[:, 2].min() - 0.010, X[:, 2].max() + 0.006; W = one('foot' + S); back = lambda P: P @ R + ank; out = []
    zs = np.linspace(zt, zh, 40); th = np.linspace(0, 2 * np.pi, 28, endpoint=False); D = np.stack([np.cos(th), np.sin(th)], 1); top0 = gy + 0.016; rows = []
    for z in zs:
        m = np.abs(X[:, 2] - np.clip(z, zt + 0.022, zh - 0.016)) < 0.012; Y = X[m & (X[:, 1] < 0.02)]; rows.append([Y[:, 0].min(), Y[:, 0].max(), X[m][:, 1].max()] if len(Y) else [np.nan] * 3)
    rows = np.array(rows); ok = np.isfinite(rows[:, 0]); rows = np.stack([np.interp(zs, zs[ok], rows[ok, k]) for k in range(3)], 1); rows = gaussian_filter1d(rows, 2.0, axis=0, mode='nearest'); f = (zs - zt) / (zh - zt); tip = np.clip(1 - (1 - np.clip(f / 0.16, 0, 1)) ** 2.2, 0, 1) ** 0.5; heel = np.clip(1 - (1 - np.clip((1 - f) / 0.10, 0, 1)) ** 2.2, 0, 1) ** 0.5; cxz = rows[:, :2].mean(1); hw = (rows[:, 1] - rows[:, 0]) / 2 + 0.005
    # upper: arches across the foot; the height follows the foot to the instep, then the collar round the ankle
    ztop = np.maximum(np.interp(f, [0, 0.12, 0.30, 0.52, 0.66, 0.80, 1.0], [0.030, 0.050, 0.062, 0.092, 0.104, 0.094, 0.100]), 0) + gy; nu = 21; U = np.linspace(-1, 1, nu); G3 = np.zeros((len(zs), nu, 3)); openw = s01(f, 0.60, 0.70)
    for i, z in enumerate(zs):
        e = 0.62 if f[i] < 0.55 else 0.5; ang = U * np.pi / 2; sx = np.sign(np.sin(ang)) * np.abs(np.sin(ang)) ** e; sy = np.abs(np.cos(ang)) ** e; w = hw[i] * min(tip[i] ** 0.8 + 0.12, 1) * (0.72 + 0.28 * heel[i]); hgt = (ztop[i] - top0) * (0.55 + 0.45 * tip[i])
        x = sx * w * (1 - 0.26 * s01(np.full(nu, f[i]), 0.35, 0.7) * sy ** 1.5); y = top0 + sy * hgt; zz = np.full(nu, z)
        G3[i] = np.stack([cxz[i] * (1 - 0.25 * sy) + x, y, zz - 0.004 * sy * (f[i] > 0.9)], 1)
    c0 = np.array([cxz[-1], top0, zh]); cap = [c0 + (G3[-1] - c0) * k + [0, 0, b] for k, b in ((0.90, 0.004), (0.6, 0.007), (0.02, 0.008))]; G3 = np.concatenate([G3, np.stack(cap)]); f = np.r_[f, 1, 1, 1]  # the round back of the heel
    keep = np.ones((len(G3) - 1, nu - 1), bool)
    for i in range(len(G3) - 1):
        for j in range(nu - 1):
            if 0.62 < f[i] < 0.93 and abs((U[j] + U[j + 1]) / 2) < 0.47 * min(1, (0.985 - f[i]) / 0.10 + 0.35): keep[i, j] = False  # the opening for the ankle
    P, T = grid(G3); nq = keep.size; kq = keep.ravel(); T = T[np.r_[kq, kq]]; T = outward(P, T, np.array([cxz.mean(), gy + 0.04, (zt + zh) / 2])); C = np.tile(upper, (len(P), 1)); G = P.copy(); G[:, 1] -= gy; G[:, 2] = np.repeat(f, nu); toe = (G[:, 2] < 0.17)[:, None]; heel_ = ((G[:, 2] > 0.90) & (G[:, 1] > 0.045))[:, None]; C = np.where(toe, sole * 0.92, np.where(heel_, tab, C)); out.append(part('upper', back(P), T, C, ID['upper'], W, G, rough=0.85))
    # sole: the outline of the foot, a little wider, with a rounded side
    o = np.concatenate([np.stack([cxz - hw * np.minimum(tip + 0.1, 1) * (0.70 + 0.30 * heel) - 0.004, zs], 1), np.stack([cxz + hw * np.minimum(tip + 0.1, 1) * (0.70 + 0.30 * heel) + 0.004, zs], 1)[::-1]]); u = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[o, o[:1]], axis=0), axis=1))]; o = np.stack([np.interp(np.linspace(0, u[-1], 56, endpoint=False), u, np.r_[o[:, k], o[0, k]]) for k in (0, 1)], 1); o = gaussian_filter1d(o, 1.0, axis=0, mode='wrap'); cen = o.mean(0); spring = lambda z: 0.010 * s01(-(z - zt) / (zh - zt), -0.26, 0.0) ** 1.5
    Y = [(0.88, 0.0), (0.985, 0.002), (1.0, 0.009), (1.0, 0.021), (0.985, 0.027), (0.90, 0.027)]; Xs = np.stack([np.stack([cen[0] + (o[:, 0] - cen[0]) * k, gy + h + spring(o[:, 1]) * (1 if h < 0.02 else 0.6), cen[1] + (o[:, 1] - cen[1]) * k], 1) for k, h in Y], 1); P, T = grid(Xs, True); T = outward(P, T, np.array([cen[0], gy + 0.012, cen[1]])); b0 = np.arange(56) * len(Y); c0 = len(P); P = np.r_[P, [[cen[0], gy + 0.001, cen[1]]]]; fan = np.array([[c0, b0[i], b0[(i + 1) % 56]] for i in range(56)]); n = np.cross(P[fan[0, 1]] - P[fan[0, 0]], P[fan[0, 2]] - P[fan[0, 0]]); fan = fan if n[1] < 0 else fan[:, [0, 2, 1]]; G = P.copy(); G[:, 1] -= gy; out.append(part('sole', back(P), np.r_[T, fan], sole, ID['sole'], W, G, rough=0.75))
    # laces across the instep
    tr = cKDTree(G3.reshape(-1, 3)[:, [0, 2]]); Q = G3.reshape(-1, 3)
    for ff in (0.36, 0.42, 0.48, 0.54, 0.60):
        z = zt + ff * (zh - zt); cx = np.interp(z, zs, cxz) * 0.75; l = np.array([[cx + x, 0, z] for x in np.linspace(-0.021, 0.021, 7)]); d, i = tr.query(l[:, [0, 2]], k=4); l[:, 1] = Q[i, 1].mean(1) + 0.0035; P, T = tube(l, 0.0026, 5, 9); out.append(part('lace', back(P), T, lace, ID['web'], W, rough=0.9))
    return out
