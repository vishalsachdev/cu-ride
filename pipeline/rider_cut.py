"""Rider step 1 of 3: cuts the jacket and the trousers as clean quad cloth around the CC0 MakeHuman body, and writes the moving body for the cloth simulation.
Usage: .venv/bin/python -I pipeline/rider_cut.py   ->  raw/rider5/in.npz   (then rider_drape.py in Blender, then rider_make.py)
Garments are level sets of an offset body joined with a convex hull of the trunk per height slice, so there is one surface of cloth over the seat, never two.
The pose sequence: standing with the legs apart -> seated on the bike -> pedalling. `runtime_pose` mirrors src/systems/rider5.ts."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as Ro, Slerp
from scipy.ndimage import gaussian_filter1d
import scipy.sparse as sp
import rider_skel as rs, rider_pose as rpz, rider_garment as rg, people_mh as mh

HERE = os.path.dirname(os.path.abspath(__file__)); W5 = os.path.join(HERE, '..', 'raw', 'rider5'); B = rs.BI; s01 = rg.smooth01
SPLAY = np.radians(11); N_SIT, N_SETTLE, N_REV, REVS = 44, 16, 48, 2.5


def load():
    base, body = rs.load_body(); shoe = mh.Clothes('clothes', 'shoes05'); Ps = rs.to_bike(body, shoe.fit(base.v0, body.v)); J = lambda n: rs.to_bike(body, body.v[base.joints[n]].mean(0))
    ball = {1: J('toe1-1.R____head'), -1: J('toe1-1.L____head')}
    Pb, Nb, P0c, info = rpz.bake(base, body, float(Ps[:, 1].min()), ball, verbose=False); info['ball'] = ball; info['sole_y'] = float(Ps[:, 1].min())
    return base, body, Pb, P0c, info


# ---------------------------------------------------------------- poses
def runtime_pose(info, crank, effort=0.6, fd=0.0, sprint=0.0, lean=0.0):
    """numpy twin of the pose() maths in rider.ts + bike_model.ts: world rotations rest->pose and pivots"""
    bind, Rb = info['pos'], info['R']; NB = rs.NB; rel = np.tile(np.eye(3), (NB, 1, 1)); wp = np.zeros((NB, 3)); a0 = rpz.BIND['alpha0']
    sc = np.sin(crank); hipX = sc * 0.008 * effort; hy = 1.01 + 0.035 * sprint - 0.11 * fd + np.sin(2 * crank) * 0.003 * effort; hz = 0.26 - 0.09 * fd - 0.08 * sprint
    alpha = 0.93 + 0.14 * sprint - 0.5 * fd; yaw = sc * 0.035 * effort + sprint * sc * 0.04; roll = -lean * 0.3 + sc * 0.03 * effort * (1 + sprint)
    Rt = Ro.from_euler('YXZ', [yaw, -alpha, roll]).as_matrix(); tot = Rt @ rs.rx(-a0).T; f = lambda k: rs.slerp_R(tot, k)
    rel[B['pelvis']], rel[B['spine']], rel[B['chest']] = f(0.32), f(0.67), tot
    rel[B['head']] = Rt @ rs.rx(0.1) @ rs.rx(alpha * 0.82 - 0.1) @ rs.rx(rpz.BIND['head']); rel[B['neck']] = rs.slerp_R(rel[B['head']], 0.5)
    H = np.array(rpz.BIND['hip']) + [hipX, hy - 1.01, hz - 0.26]; hb = (bind[B['thighR']] + bind[B['thighL']]) / 2
    wp[0] = H - rel[0] @ (hb - bind[0]); fk = lambda c, p: wp[B[p]] + rel[B[p]] @ (bind[B[c]] - bind[B[p]])
    wp[B['spine']] = fk('spine', 'pelvis'); wp[B['chest']] = fk('chest', 'spine'); wp[B['neck']] = fk('neck', 'chest'); wp[B['head']] = fk('head', 'neck')
    for s, S in ((1, 'R'), (-1, 'L')):
        t, sh, ft, u, fa, h, cl = (B[n + S] for n in ('thigh', 'shin', 'foot', 'uarm', 'farm', 'hand', 'clav')); L = lambda i, j: np.linalg.norm(bind[j] - bind[i])
        wp[t] = wp[0] + rel[0] @ (bind[t] - bind[0]); wp[u] = wp[2] + rel[2] @ (bind[u] - bind[2]); wp[cl] = wp[2] + rel[2] @ (bind[cl] - bind[2])
        W = bind[h]; E = rs.two_bone(wp[u], W, L(u, fa), L(fa, h), np.array([s * 0.3, -0.9, 0.1])); rel[u] = rs.swing(bind[fa] - bind[u], E - wp[u]); rel[fa] = rs.swing(bind[h] - bind[fa], W - E); wp[fa] = E; wp[h] = W
        rel[cl] = rs.slerp_R(rel[u] @ rel[2].T, 0.3) @ rel[2]
        ang = crank + (0 if s > 0 else np.pi); pit = 0.14 * np.sin(ang - 0.4); aL = np.array(info['foot'][S]['aL']); c, sn = np.cos(pit), np.sin(pit)
        A = np.array([s * 0.112 + aL[0], 0.285 - 0.17 * np.cos(ang) + 0.008 + aL[1] * c - aL[2] * sn, 0.09 - 0.17 * np.sin(ang) + aL[1] * sn + aL[2] * c])
        if s < 0 and fd > 0: A = A * (1 - fd) + fd * np.array([-0.27 - lean * 0.3, 0.012 + aL[1], 0.04 + aL[2]]); pit *= 1 - fd
        K = rs.two_bone(wp[t], A, L(t, sh), L(sh, ft), np.array([s * (0.28 + 0.2 * fd), 0.1, -1.0])); rel[t] = rs.swing(bind[sh] - bind[t], K - wp[t]); rel[sh] = rs.swing(bind[ft] - bind[sh], A - K); rel[ft] = rs.rx(pit - info['foot'][S]['pitch0']); wp[sh] = K; wp[ft] = A
    return np.array([rel[i] @ Rb[i] for i in range(NB)]), wp


def splay_pose(info):
    """rest pose with the legs a little apart: the trousers are cut here so the legs do not fuse"""
    piv = info['piv']; R = np.tile(np.eye(3), (rs.NB, 1, 1)); pos = piv.copy()
    for s, S in ((1, 'R'), (-1, 'L')):
        q = rs.rz(s * SPLAY)
        for n in ('thigh', 'shin', 'foot'): R[B[n + S]] = q
        for c, p in (('shin', 'thigh'), ('foot', 'shin')): pos[B[c + S]] = pos[B[p + S]] + q @ (piv[B[c + S]] - piv[B[p + S]])
    return R, pos


def blend_pose(info, A, C, f):
    """slerp every bone; joints follow by the chain so the limbs keep their length"""
    piv = info['piv']; f = f * f * (3 - 2 * f); R = np.array([rs.slerp_R(C[0][i] @ A[0][i].T, f) @ A[0][i] for i in range(rs.NB)]); pos = np.zeros((rs.NB, 3)); pos[0] = A[1][0] * (1 - f) + C[1][0] * f
    for i, (n, p, _) in enumerate(rs.BONES):
        if p < 0: continue
        la, lc = (X[0][p].T @ (X[1][i] - X[1][p]) for X in (A, C)); pos[i] = pos[p] + R[p] @ (la * (1 - f) + lc * f)
    return R, pos


# ---------------------------------------------------------------- level sets
def samples(P, T):
    a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; n = np.cross(b - a, c - a); l = np.linalg.norm(n, axis=1, keepdims=True); ok = l[:, 0] > 1e-12; n = n / np.maximum(l, 1e-12); X = []
    for w in ((1/3, 1/3, 1/3), (.7, .15, .15), (.15, .7, .15), (.15, .15, .7)): X.append(a * w[0] + b * w[1] + c * w[2])
    return np.concatenate([x[ok] for x in X]), np.tile(n[ok], (4, 1)), np.tile(np.where(ok)[0], 4)


def sd_body(P, T, G, k=6):
    X, N, _ = samples(P, T); tr = cKDTree(X); d, i = tr.query(G, k=k); w = 1 / np.maximum(d, 1e-4) ** 2; w /= w.sum(1, keepdims=True); s = (((G[:, None] - X[i]) * N[i]).sum(2) * w).sum(1)
    return np.where(s > 0, 1, -1) * np.where(np.abs(d[:, 0]) > 0.02, d[:, 0], np.abs(s))


def smin(a, b, k): h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)


def capsules(G, pts, rad):
    best = np.full(len(G), 9.0)
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]; ab = b - a; t = np.clip((G - a) @ ab / (ab @ ab), 0, 1); d = np.linalg.norm(G - a - t[:, None] * ab, axis=1) - (rad[i] * (1 - t) + rad[i + 1] * t); best = smin(best, d, 0.015)
    return best


def surface_nets(F, org, h):
    """naive surface nets: one vertex per crossed cell, quads across crossed edges"""
    s = F < 0; c = [s[i:s.shape[0] - 1 + i, j:s.shape[1] - 1 + j, k:s.shape[2] - 1 + k] for i in (0, 1) for j in (0, 1) for k in (0, 1)]; cnt = sum(x.astype(int) for x in c); act = (cnt > 0) & (cnt < 8)
    idx = -np.ones(act.shape, int); cells = np.argwhere(act); idx[tuple(cells.T)] = np.arange(len(cells)); acc = np.zeros((len(cells), 3)); n = np.zeros(len(cells))
    cor = np.array([(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)])
    for a in range(8):
        for ax in range(3):
            if cor[a][ax]: continue
            e = cor[a].copy(); e[ax] = 1; fa = F[tuple((cells + cor[a]).T)]; fb = F[tuple((cells + e).T)]; m = (fa < 0) != (fb < 0); t = fa[m] / (fa[m] - fb[m]); p = cells[m] + cor[a] + 0.0; p[:, ax] += t; acc[m] += p; n[m] += 1
    V = org + acc / n[:, None] * h; Q = []
    for ax in range(3):
        o = [i for i in range(3) if i != ax]; hi = [slice(None)] * 3; lo = [slice(None)] * 3; hi[ax] = slice(1, None); lo[ax] = slice(None, -1); cr = s[tuple(lo)] != s[tuple(hi)]; e = np.argwhere(cr); e = e[(e[:, o[0]] > 0) & (e[:, o[1]] > 0) & (e[:, o[0]] < act.shape[o[0]]) & (e[:, o[1]] < act.shape[o[1]])]
        def at(d0, d1): q = e.copy(); q[:, o[0]] -= d0; q[:, o[1]] -= d1; return idx[tuple(q.T)]
        q = np.stack([at(1, 1), at(0, 1), at(0, 0), at(1, 0)], 1); fl = s[tuple(e.T)] ^ (ax == 1); q[~fl] = q[~fl][:, ::-1]; Q.append(q)
    return V, np.concatenate(Q)


def field(fn, lo, hi, h):
    n = np.ceil((np.array(hi) - lo) / h).astype(int) + 1; ax = [lo[i] + h * np.arange(n[i]) for i in range(3)]; G = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3); return fn(G).reshape(n), np.array(lo, float)


def graph(n, Q):
    e = np.concatenate([Q[:, [i, (i + 1) % 4]] for i in range(4)]); A = sp.coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n)).tocsr(); A.data[:] = 1; return sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A


def boundary(Q):
    e = np.concatenate([Q[:, [i, (i + 1) % 4]] for i in range(4)]); k = np.sort(e, 1); u, inv, c = np.unique(k, axis=0, return_inverse=True, return_counts=True); return e[c[inv.ravel()] == 1]


def compact(V, Q, *att):
    used = np.zeros(len(V), bool); used[Q.ravel()] = True; m = -np.ones(len(V), int); m[used] = np.arange(used.sum()); return (V[used], m[Q]) + tuple(a[used] for a in att)


def biggest(V, Q):
    from scipy.sparse.csgraph import connected_components
    e = np.concatenate([Q[:, [i, (i + 1) % 4]] for i in range(4)]); n, l = connected_components(sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(V), len(V)))); k = np.bincount(l[Q[:, 0]]).argmax(); return compact(V, Q[l[Q[:, 0]] == k])


def snap(V, Q, beyond, target):
    """drop quads that lie wholly beyond a cut, move the rest of the beyond vertices onto it, even out the rows next to the edge"""
    Q = Q[~beyond[Q].all(1)]; V = V.copy(); V[beyond] = target[beyond]; return V, Q


def relax(V, Q, it, keep):
    A = graph(len(V), Q)
    for _ in range(it): V = np.where(keep[:, None], V, V + 0.5 * (A @ V - V))
    return V


# ---------------------------------------------------------------- the two garments
def hem_y(z): return 0.850 - 0.055 * s01(z, -0.05, 0.11)  # the back hangs a little lower (+z is the back)
SLEEVE_T = 0.985; COLLAR = lambda y0, z: y0 + 0.020 + 0.50 * np.clip(z + 0.01, -0.09, 0.05)


def jacket(P, N, T, dom, piv, h=0.0135):
    trunk = np.isin(dom, [B[n] for n in ('pelvis', 'spine', 'chest', 'thighR', 'thighL')]) & (P[:, 1] > 0.74) & (P[:, 1] < 1.46); X = P[trunk]; th = np.linspace(0, 2 * np.pi, 64, endpoint=False); D = np.stack([np.cos(th), np.sin(th)], 1)
    ys = np.arange(0.74, 1.48, 0.01); S = np.array([(X[np.abs(X[:, 1] - y) < 0.02][:, [0, 2]] @ D.T).max(0) for y in ys]); S = gaussian_filter1d(S, 2.5, axis=0, mode='nearest')
    ease = 0.016 + 0.020 * s01(1.30 - ys, 0, 0.35)  # hangs from the shoulders, loosest at the hem
    S = S + ease[:, None]; hem_ring = S[np.argmin(np.abs(ys - 0.93))]; low = ys < 0.93; S[low] = np.maximum(np.minimum(S[low], hem_ring + 0.012), hem_ring - 0.004)  # below the seat the cloth falls straight
    ny = piv[B['neck']][1]
    def fn(G):
        body = sd_body(P, T, G) - (0.011 + 0.006 * s01(G[:, 1], ny - 0.03, ny + 0.04))
        yi = np.clip((G[:, 1] - ys[0]) / 0.01, 0, len(ys) - 1.001); i = yi.astype(int); f = (yi - i)[:, None]; hull = np.full(len(G), -9.0); H = S[i] * (1 - f) + S[i + 1] * f; hull = (G[:, [0, 2]] @ D.T - H).max(1); hull = np.maximum(hull, np.maximum(G[:, 1] - 1.40, 0.745 - G[:, 1]))
        out = smin(body, hull, 0.035)
        for s in 'RL':
            a, e, w = piv[B['uarm' + s]], piv[B['farm' + s]], piv[B['hand' + s]]; out = smin(out, capsules(G, np.array([a + (e - a) * 0.15, e, w]), [0.070, 0.061, 0.047]), 0.03)
        return out
    F, org = field(fn, [-0.80, 0.74, -0.30], [0.80, 1.62, 0.28], h); V, Q = surface_nets(F, org, h)
    arm = {}
    for s in 'RL':
        a, b = piv[B['farm' + s]], piv[B['hand' + s]]; u = (b - a) / np.linalg.norm(b - a); t = (V - a) @ u / np.linalg.norm(b - a); beyond = (t > SLEEVE_T) & (np.sign(V[:, 0]) == np.sign(a[0])) & (np.abs(V[:, 0]) > 0.25); V, Q = snap(V, Q, beyond, V - np.outer((t - SLEEVE_T) * np.linalg.norm(b - a), u)); V, Q = compact(V, Q)
    side_arm = np.abs(V[:, 0]) > 0.27; hy = hem_y(V[:, 2]); V, Q = snap(V, Q, (V[:, 1] < hy) & ~side_arm, np.stack([V[:, 0], hy, V[:, 2]], 1)); V, Q = compact(V, Q)
    cy = COLLAR(ny, V[:, 2]); V, Q = snap(V, Q, (V[:, 1] > cy) & (np.abs(V[:, 0]) < 0.14), np.stack([V[:, 0], cy, V[:, 2]], 1)); V, Q = biggest(V, Q)
    k = np.zeros(len(V), bool); k[boundary(Q).ravel()] = True; return relax(V, Q, 3, k), Q


def trousers(P, N, T, dom, R, pos, h=0.0135):
    def fn(G):
        out = sd_body(P, T, G) - 0.010
        for s in 'RL':  # no cloth over the instep: near the ankle only the straight tube counts
            k, f = pos[B['shin' + s]], pos[B['foot' + s]]; out = np.where((((G - k) @ (f - k)) / ((f - k) @ (f - k)) > 0.86) & (np.sign(G[:, 0]) == np.sign(f[0])), 9.0, out)
        for s in 'RL':
            a, k, f = pos[B['thigh' + s]], pos[B['shin' + s]], pos[B['foot' + s]]; out = smin(out, capsules(G, np.array([a + (k - a) * 0.35, k, f + (f - k) * 0.22]), [0.082, 0.071, 0.066]), 0.02)
        return out
    F, org = field(fn, [-0.52, 0.0, -0.30], [0.52, 1.14, 0.30], h); V, Q = surface_nets(F, org, h)
    for s in 'RL':
        a, b = pos[B['shin' + s]], pos[B['foot' + s]]; L = np.linalg.norm(b - a); u = (b - a) / L; t = (V - a) @ u / L; sd = np.sign(V[:, 0]) == np.sign(a[0]); beyond = (t > 1.12) & sd; V, Q = snap(V, Q, beyond, V - np.outer((t - 1.12) * L, u)); V, Q = compact(V, Q)
    V, Q = snap(V, Q, V[:, 1] > 1.075, np.stack([V[:, 0], np.full(len(V), 1.075), V[:, 2]], 1)); V, Q = biggest(V, Q)
    k = np.zeros(len(V), bool); k[boundary(Q).ravel()] = True; return relax(V, Q, 3, k), Q


def carry(V, Q, P, W, it, k=10):
    """bone weights from the nearest body skin, then evened out over the cloth"""
    d, i = cKDTree(P).query(V, k=k); w = 1 / np.maximum(d, 0.004); w /= w.sum(1, keepdims=True); X = (W[i] * w[..., None]).sum(1); A = graph(len(V), Q)
    for _ in range(it): X = 0.4 * X + 0.6 * (A @ X)
    return X / X.sum(1, keepdims=True)


if __name__ == '__main__':
    os.makedirs(W5, exist_ok=True); base, body, Pb, P0c, info = load(); nb = base.nbody; W = info['W'][:nb]; T = base.tv; T = T[(T < nb).all(1)]; dom = W.argmax(1); piv = info['piv']; A = splay_pose(info)
    N0 = mh.vertex_normals(P0c, T); Ps, Ns = rs.lbs(P0c, N0, W, *A, piv)
    jv, jq = jacket(P0c, N0, T, dom, piv); tv, tq = trousers(Ps, Ns, T, dom, *A); print('jacket', len(jv), len(jq), 'trousers', len(tv), len(tq), 'loops', len(boundary(jq)), len(boundary(tq)))
    Wj = carry(jv, jq, P0c, W, 14); tj = (Wj[:, B['thighR']] + Wj[:, B['thighL']]); keep = 0.45
    for s in 'RL': Wj[:, B['pelvis']] += Wj[:, B['thigh' + s]] * (1 - keep); Wj[:, B['thigh' + s]] *= keep
    for s in 'RL':  # no arm pull on the trunk below the armpit and none of the legs on the sleeves
        pass
    Wt = carry(tv, tq, Ps, W, 6)
    # the trousers were cut in the splayed pose: take them back to the rest pose of the skin weights
    M = lambda W_, R, pos: (np.einsum('vb,bij->vij', W_, R), W_ @ (pos - np.einsum('bij,bj->bi', R, piv)))
    Ma, ta = M(Wt, *A); tv0 = np.linalg.solve(Ma, (tv - ta)[..., None])[..., 0]
    seq = []; C0 = runtime_pose(info, 0.0); O = (np.tile(np.eye(3), (rs.NB, 1, 1)), piv.copy())
    for i in range(N_SIT + 1): seq.append(blend_pose(info, A, C0, i / N_SIT))
    seq += [C0] * N_SETTLE; n_ped = int(N_REV * REVS); cr = -np.arange(1, n_ped + 1) / N_REV * 2 * np.pi;  # the crank angle falls: the top pedal moves forward
    seq += [runtime_pose(info, c) for c in cr]
    fr = lambda X, W_, sm=0: np.array([rs.lbs(X, None, W_, R, p, piv)[0] for R, p in seq], np.float32)
    body_f = fr(P0c, W); jk_f = fr(jv, Wj); tr_f = fr(tv0, Wt)
    # soften the pinched skin at the bent hip and knee so the cloth has something round to lie on
    e = T; Ab = sp.coo_matrix((np.ones(len(e) * 6), (np.r_[e[:, 0], e[:, 1], e[:, 2], e[:, 1], e[:, 2], e[:, 0]], np.r_[e[:, 1], e[:, 2], e[:, 0], e[:, 0], e[:, 1], e[:, 2]])), shape=(nb, nb)).tocsr(); Ab.data[:] = 1; Ab = sp.diags(1 / np.maximum(np.asarray(Ab.sum(1)).ravel(), 1)) @ Ab; part = np.sort(W, 1)[:, -1]; ws = (s01(1 - part, 0.02, 0.3) * np.isin(dom, [B[n] for n in ('pelvis', 'thighR', 'thighL', 'shinR', 'shinL', 'spine')]))[:, None]
    for f in range(len(body_f)):
        for _ in range(8): body_f[f] += ws * 0.5 * (Ab @ body_f[f] - body_f[f])
    tcol = T[np.isin(dom[T], [B[n] for n in ('pelvis', 'spine', 'chest', 'clavR', 'clavL', 'uarmR', 'uarmL', 'farmR', 'farmL', 'neck', 'thighR', 'thighL', 'shinR', 'shinL', 'footR', 'footL')]).any(1)]
    np.savez(os.path.join(W5, 'in.npz'), body=body_f, bodyT=tcol, jk=jk_f, jkQ=jq, jkR=jv, jkW=Wj, tr=tr_f, trQ=tq, trR=tv0, trW=Wt, seqR=np.array([s[0] for s in seq]), seqP=np.array([s[1] for s in seq]), piv=piv, first=N_SIT + 1 + N_SETTLE, rev=N_REV, chest=np.array([B['chest']]))
    print('frames', len(seq), 'body', body_f.shape)
    import rider_prev as rp
    ims = []
    for f in (0, N_SIT + 1, N_SIT + N_SETTLE + 12):
        tri = lambda q: np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); PP = np.concatenate([body_f[f], jk_f[f], tr_f[f]]); TT = np.concatenate([tcol, tri(jq) + nb, tri(tq) + nb + len(jv)]); CC = np.concatenate([np.tile([.8, .6, .5], (nb, 1)), np.tile([.2, .45, .5], (len(jv), 1)), np.tile([.35, .4, .6], (len(tv), 1))]); ims.append(rp.render(PP, mh.vertex_normals(PP, TT), TT, CC, [(0, 0), (90, 0), (180, 0)], size=560, centre=[0, .95, 0], span=1.9))
    from PIL import Image
    o = Image.new('RGB', (ims[0].width, 560 * 3)); [o.paste(im, (0, 560 * i)) for i, im in enumerate(ims)]; o.save(os.path.join(W5, 'cut.png'))
