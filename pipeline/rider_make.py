"""Rider step 3 of 3: puts the simulated clothes, the body, shoes, helmet and daypack together and writes public/models/rider/rider5.bin + rider5.json + skin.webp.
Usage: .venv/bin/python -I pipeline/rider_make.py   (after rider_cut.py and rider_drape.py; contact sheet in raw/rider5/sheet.png)
The cloth was simulated over one full pedal turn. Each frame is taken back to the bind pose of the bones and the rest is written as four shapes (cos, sin, cos 2, sin 2 of the crank angle),
so at run time the folds move with the legs for the price of four morph targets.
Sources and licences: public/models/rider/SOURCES.md. Inputs under raw/people_src are untrusted data and are only parsed."""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
import rider_skel as rs, rider_pose as rpz, rider_garment as rg, rider_gear as gear, rider_prev as rp, rider_cut as rc, people_mh as mh, people_build as pb

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'public', 'models', 'rider'); W5 = rc.W5; B = rs.BI; col = rg.col; s01 = rg.smooth01; ID = gear.ID
PAL = dict(jacket=col(0x4a6070), trousers=col(0x574f45), sock=col(0x23262b), pack=col(0xb98a2e), pack_lid=col(0xa87b28), pack_base=col(0x4a3a2c), zip=col(0x1c1c1e), strap=col(0x2c2b2a), refl=col(0xc9ced2),
           helmet=col(0xe4e3dc), dark=col(0x191a1c), shoe=col(0x6d7276), sole=col(0xdedacf), lace=col(0xd8d6cf), tab=col(0x565b60), hair=col(0x2b1f18))


def top4(W):
    o = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, o, 1); w = w / w.sum(1, keepdims=True); q = np.round(w * 255).astype(int); q[:, 0] += 255 - q.sum(1); return o, q


def dense(o, q): W = np.zeros((len(o), rs.NB)); np.put_along_axis(W, o, q / 255.0, 1); return W


def smooth_cloth(X, Q, G, it=4):
    """volume-keeping smoothing of every frame: takes out the crumple of the simulation grid, keeps the folds; the open edges are evened along themselves"""
    A = rc.graph(len(X[0]), Q); e = rc.boundary(Q); import scipy.sparse as sp; n = len(X[0]); Eg = sp.coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n)).tocsr(); Eg.data[:] = 1; Eg = sp.diags(1 / np.maximum(np.asarray(Eg.sum(1)).ravel(), 1)) @ Eg; edge = np.zeros(n, bool); edge[e.ravel()] = True; near = 1 - s01(cKDTree(G[edge]).query(G)[0], 0.015, 0.085)[:, None]
    for f in range(len(X)):
        P = X[f]
        for _ in range(it):
            for lam in (0.55, -0.57): P = P + lam * np.where(edge[:, None], Eg @ P - P, A @ P - P)
        for _ in range(14): P = P + near * 0.5 * (np.where(edge[:, None], Eg @ P, A @ P) - P)  # calm the last centimetres before a hem, where the simulation crumples
        for _ in range(10): P = np.where(edge[:, None], P + 0.5 * (Eg @ P - P), P)
        X[f] = P
    return X


def clear(J, L, Qj, Ql, G, gap=0.009):
    """keeps the lower jacket outside the trousers in every frame, also in the fold of the hip"""
    i = np.where((G[:, 1] < 1.10) & (np.abs(G[:, 0]) < 0.24))[0]; A = rc.graph(len(G), Qj); Tl = gear.quads(Ql); worst = 0
    for f in range(len(J)):
        n = mh.vertex_normals(L[f], Tl); tr = cKDTree(L[f]); P = J[f]
        for step in range(6):
            d, j = tr.query(P[i], k=6); v = ((P[i][:, None] - L[f][j]) * n[j]).sum(2); h = v.mean(1); m = (h < gap) & (d[:, 0] < 0.06); worst = max(worst, float(-h[m].min(initial=0))); nn = n[j].mean(1); nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-6); mv = np.zeros_like(P); mv[i] = nn * (np.where(m, gap - h, 0))[:, None]
            for _ in range(2 if step < 5 else 0): mv = np.where(np.abs(mv).sum(1, keepdims=True) > 0, 0.7 * mv + 0.3 * (A @ mv), 0.6 * (A @ mv))
            P = P + mv
        J[f] = P
    print('jacket pushed out of the trousers, deepest mm', round(worst * 1000, 1))


def hems(X, Q, W, G, depth=0.016, thick=0.0035):
    """turns the cloth in at its open edges, so hems and cuffs have a thickness and a dark inside"""
    e = rc.boundary(Q); nxt = {a: b for a, b in e}; T = gear.quads(Q); loops = []; left = set(nxt)
    while left:
        s = left.pop(); l = [s]; c = nxt[s]
        while c != s and c in left: left.discard(c); l.append(c); c = nxt[c]
        if len(l) > 12: loops.append(np.array(l))
    n = len(X[0]); inner = {}
    for q in Q:
        for k in range(4): inner.setdefault(q[k], set()).update((q[(k + 1) % 4], q[(k + 3) % 4]))
    edge = set(e.ravel()); cols = []; Tn = []; base = n
    for l in loops: cols.append((l, [[j for j in inner[i] if j not in edge] or [i] for i in l], base)); m = len(l); r = np.arange(m); r2 = (r + 1) % m; a = base; Tn += [np.stack([a + r2, a + r, a + m + r], 1), np.stack([a + r2, a + m + r, a + m + r2], 1), np.stack([a + m + r2, a + m + r, a + 2 * m + r], 1), np.stack([a + m + r2, a + 2 * m + r, a + 2 * m + r2], 1)]; base += 3 * m
    out = []; nor = []
    for P in X:
        N = mh.vertex_normals(P, T); add = []
        for l, inn, _ in cols:
            d = np.array([P[j].mean(0) for j in inn]) - P[l]; d = rc.gaussian_filter1d(d, 2, axis=0, mode='wrap'); d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6); nn = rc.gaussian_filter1d(N[l], 2, axis=0, mode='wrap'); add += [P[l], P[l] - nn * thick - d * 0.001, P[l] - nn * thick * 1.6 + d * depth]
        P2 = np.concatenate([P] + add); out.append(P2); nor.append(mh.vertex_normals(P2, np.concatenate([T] + Tn))); nor[-1][:n] = N
    src = np.concatenate([np.tile(l, 3) for l, _, _ in cols]); return np.array(out), np.array(nor), np.concatenate([T] + Tn), np.concatenate([W, W[src]]), np.concatenate([G, G[src]]), np.r_[np.zeros(n, bool), np.ones(len(src), bool)]


def thin(P, T, target, shapes=(), locked=None):
    """fewer triangles where the surface is flat: half-edge collapses in the order of the quadric error (Garland and Heckbert), summed over the mean and some folded shapes.
    Only whole vertices go, so every attribute of the rest stays exact. Open edges and picture seams are kept."""
    import heapq
    S = [P] + [P + m for m in shapes]; n = len(P); lock = np.zeros(n, bool) if locked is None else locked.copy(); e = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); u, c = np.unique(e, axis=0, return_counts=True); lock[u[c != 2].ravel()] = True
    Q = np.zeros((len(S), n, 4, 4))
    for k, X in enumerate(S):
        m = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); A = np.linalg.norm(m, axis=1); m /= np.maximum(A, 1e-12)[:, None]; pl = np.c_[m, -(m * X[T[:, 0]]).sum(1)]; q = pl[:, :, None] * pl[:, None] * A[:, None, None]
        for i in range(3): np.add.at(Q[k], T[:, i], q)
    H = [np.c_[X, np.ones(n)] for X in S]; F = [list(t) for t in T]; vf = [set() for _ in range(n)]
    for i, t in enumerate(F):
        for v in t: vf[v].add(i)
    ver = np.zeros(n, int); live = len(F); heap = []
    def push(a, b):
        for x, y in ((a, b), (b, a)):  # x goes to y
            if lock[x]: continue
            c = sum(float(H[k][y] @ (Q[k, x] + Q[k, y]) @ H[k][y]) for k in range(len(S))) + 1e-9 * float(((P[x] - P[y]) ** 2).sum()); heapq.heappush(heap, (c, x, y, ver[x], ver[y]))
    for a, b in u: push(a, b)
    while live > target and heap:
        c, x, y, vx, vy = heapq.heappop(heap)
        if ver[x] != vx or ver[y] != vy or not vf[x] or not vf[y]: continue
        sh = vf[x] & vf[y]; nx = {v for f in vf[x] for v in F[f]} - {x}; ny = {v for f in vf[y] for v in F[f]} - {y}
        if len(sh) != 2 or len(nx & ny) != 2: continue
        bad = False
        for f in vf[x] - sh:
            o = F[f]; w = [y if v == x else v for v in o]
            for X in S:
                a = np.cross(X[o[1]] - X[o[0]], X[o[2]] - X[o[0]]); b = np.cross(X[w[1]] - X[w[0]], X[w[2]] - X[w[0]]); lb = np.linalg.norm(b); l2 = max(((X[w[i]] - X[w[i - 1]]) ** 2).sum() for i in range(3))
                if a @ b < 0.5 * np.linalg.norm(a) * lb or lb < 0.12 * l2: bad = True; break
            if bad: break
        if bad: continue
        for f in sh:
            for v in F[f]: vf[v].discard(f)
            F[f] = None; live -= 1
        for f in vf[x]: F[f] = [y if v == x else v for v in F[f]]; vf[y].add(f)
        vf[x] = set(); Q[:, y] += Q[:, x]; ver[y] += 1; ver[x] += 1
        for v in {v for f in vf[y] for v in F[f]} - {y}: push(v, y)
    return np.array([f for f in F if f is not None])


TARGET = dict(jacket=14300, trousers=12300, skin=9300)


def unskin(X, N, W, info, seqR, seqP):
    """posed cloth -> bind space of the bones, frame by frame"""
    bind, Rb = info['pos'], info['R']; Xo, No = np.zeros_like(X), np.zeros_like(X)
    for f in range(len(X)):
        rel = np.einsum('bij,bkj->bik', seqR[f], Rb); M = np.einsum('vb,bij->vij', W, rel); t = W @ (seqP[f] - np.einsum('bij,bj->bi', rel, bind)); Xo[f] = np.linalg.solve(M, (X[f] - t)[..., None])[..., 0]; n = np.linalg.solve(M, N[f][..., None])[..., 0]; No[f] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    return Xo, No


def harmonics(X, crank):
    H = np.stack([np.ones_like(crank), np.cos(crank), np.sin(crank), np.cos(2 * crank), np.sin(2 * crank)], 1); c = np.linalg.lstsq(H, X.reshape(len(X), -1), rcond=None)[0]; r = X.reshape(len(X), -1) - H @ c; return c.reshape(5, *X.shape[1:]), float(np.sqrt((r ** 2).reshape(len(X), -1, 3).sum(2).mean()))


def occlusion(P, N, T, rad=0.28):
    """open sky seen by each vertex: every triangle nearby is a small disc that blocks part of it"""
    a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; n = np.cross(b - a, c - a); A = np.linalg.norm(n, axis=1) / 2; k = A > 1e-9; cen = ((a + b + c) / 3)[k]; n = n[k] / (2 * A[k, None]); A = A[k]; cell = np.unique(np.floor(cen / 0.016).astype(int) * [1, 1000, 1000000] @ np.ones(3, int) * 8 + (n > 0) @ [1, 2, 4], return_inverse=True)[1].ravel(); m = cell.max() + 1; s = np.bincount(cell, A, m); cen, n = (np.stack([np.bincount(cell, A * v[:, i], m) for i in range(3)], 1) / s[:, None] for v in (cen, n)); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6); tr = cKDTree(cen); out = np.ones(len(P))
    for i0 in range(0, len(P), 2000):
        q = P[i0:i0 + 2000] + N[i0:i0 + 2000] * 0.003; d, j = tr.query(q, k=260, distance_upper_bound=rad); bad = j == m; j[bad] = 0; v = cen[j] - q[:, None]; r = np.maximum(np.linalg.norm(v, axis=2), 1e-4); v /= r[..., None]; w = s[j] * np.clip((v * N[i0:i0 + 2000, None]).sum(2), 0, 1) * np.abs((v * n[j]).sum(2)) / (np.pi * r * r + s[j]); w[bad] = 0; out[i0:i0 + 2000] = 1 - np.clip(w.sum(1), 0, 0.92)
    return out


def split_uv(P, T, tt, uv, *att):
    key = np.stack([T.ravel(), tt.ravel()], 1); u, inv = np.unique(key, axis=0, return_inverse=True); return P[u[:, 0]], inv.reshape(-1, 3), uv[u[:, 1]], tuple(a[u[:, 0]] for a in att)


def build():
    base, body, Pb, P0c, info = rc.load(); nb = base.nbody; W = info['W'][:nb]; dom = W.argmax(1); N0 = mh.vertex_normals(P0c, base.tv); ctx = rg.Ctx(base, body, P0c, N0, info['W'], info['piv']); D = np.load(W5 + '/in.npz')
    f0 = int(D['first']) + int((rc.REVS - 1) * rc.N_REV); fr = np.arange(f0, f0 + rc.N_REV); crank = -(fr - int(D['first']) + 1) / rc.N_REV * 2 * np.pi; sR, sP = D['seqR'][fr], D['seqP'][fr]; cloth = []; surf = {}
    raw = {n: smooth_cloth(np.load(W5 + f'/drape_{n}_all.npz')['X'][fr].astype(float), D[k + 'Q'], D[k + 'R']) for n, k in (('jacket', 'jk'), ('trousers', 'tr'))}; clear(raw['jacket'], raw['trousers'], D['jkQ'], D['trQ'], D['jkR'])
    for name, k in (('jacket', 'jk'), ('trousers', 'tr')):
        X = raw[name]; Q = D[k + 'Q']; W0 = D[k + 'W']; G = D[k + 'R']
        if name == 'trousers': Q = Q[G[Q][:, :, 1].min(1) < 0.985]; X_ = X; used = np.unique(Q); m = -np.ones(len(G), int); m[used] = np.arange(len(used)); X, Q, W0, G = X_[:, used], m[Q], W0[used], G[used]
        X, N, T, W1, G, hem = hems(X, Q, W0, G); o, q = top4(W1); Wq = dense(o, q); Xb, Nb = unskin(X, N, Wq, info, sR, sP); (cP, eP), (cN, eN) = harmonics(Xb, crank), harmonics(Nb, crank); print(name, 'verts', len(G), 'tris', len(T), 'left out by four shapes: rms mm', round(eP * 1000, 2), 'normal', round(eN, 3), 'fold travel mm', np.round(np.sqrt((cP[1:] ** 2).sum(2)).mean(1) * 1000, 1))
        p = gear.part(name, cP[0], T, PAL[name], ID[name], np.zeros(rs.NB), G, N=cN[0], rough=0.93); p['W'] = Wq; p['mP'], p['mN'] = cP[1:], cN[1:]; p['C'][hem] *= 0.8; cloth.append(p); surf[name] = p
    # ---- the frame of the chest bone: everything the back carries is designed there
    R, pos, piv = info['R'], info['pos'], info['piv']; ch = B['chest']; to = lambda P: (P - pos[ch]) @ R[ch] + piv[ch]; frm = lambda P: (P - piv[ch]) @ R[ch].T + pos[ch]; J = surf['jacket']; Jc, Jn = to(J['P']), J['N'] @ R[ch]; trunk = np.isin(J['W'].argmax(1), [B[n] for n in ('pelvis', 'spine', 'chest', 'clavR', 'clavL')]); rear = trunk & (Jn[:, 2] > 0.3)
    y0, y1 = 1.075, 1.455; yy = np.linspace(y0, y1, 24); mid = rear & (np.abs(Jc[:, 0]) < 0.08); prof = rc.gaussian_filter1d(np.array([Jc[mid & (np.abs(Jc[:, 1] - y) < 0.02)][:, 2].max() for y in yy]), 1.5, mode='nearest'); print('back profile', np.round(prof[::4], 3))
    lin = np.polyfit(yy, prof, 1); mix = 0.5 * prof + 0.5 * (np.polyval(lin, yy) + 0.004)  # the pack is stiffer than the cloth: it follows the curve of the back only in part
    stiff = lambda x, y: np.interp(y, yy, mix) - 0.6 * np.asarray(x) ** 2
    solid = []
    for p in gear.daypack(stiff, y0, y1, PAL['pack'], PAL['pack_lid'], PAL['pack_base'], PAL['zip'], PAL['refl']): p['P'], p['N'] = frm(p['P']), p['N'] @ R[ch].T; solid.append(p)
    for s, path in gear.strap_paths(y0, y1).items():
        idx = np.where(trunk)[0]; p, i, w = gear.strap(Jc[idx], Jn[idx], path, PAL['strap']); i = idx[i]; p['P'], p['N'] = frm(p['P']), p['N'] @ R[ch].T; bl = lambda A: (A[i] * w[..., None]).sum(1); p['W'] = dense(*top4(bl(J['W']))); p['mP'] = np.stack([bl(m) for m in J['mP']]); p['mN'] = np.zeros_like(p['mP']); cloth.append(p)
    # ---- skin of the head and the hands with its own texture coordinates; the eyes share the picture
    def rest(p): p['P'], p['N'] = rs.lbs(p['P'], p['N'], p['W'], R, pos, piv); return p
    head = np.isin(dom, [B['head'], B['neck']]) ; hand = np.zeros(nb, bool)
    for S in 'RL': hand |= (dom == B['hand' + S]) | ((dom == B['farm' + S]) & (ctx.axis_t('farm' + S, 'hand' + S) > 0.86))
    under = (P0c[:, 1] > 1.69) | ((P0c[:, 1] < 1.44) & head)  # skin that the helmet or the collar covers
    sel = (hand[base.tv].all(1)) | (head[base.tv].all(1) & ~under[base.tv].all(1)); P, T, uv, (N, Wk) = split_uv(P0c, base.tv[sel], base.tt[sel], base.uv, N0, W); p = gear.part('skin', P, T, np.ones(3), ID['skin'], np.zeros(rs.NB), N=N, rough=0.56); p['W'] = Wk; p['UV'] = np.stack([uv[:, 0] % 1 * 0.8, 1 - uv[:, 1] % 1], 1); solid.append(rest(p))
    ey, ecl = rg.proxy(ctx, 'eyes', 'low-poly', 0, colour=np.ones(3)); P, T, uv, (N, Wk) = split_uv(ey['P'], ecl.tv, ecl.tt, ecl.uv, ey['N'], ey['W']); p = gear.part('eyes', P, T, np.ones(3) * 0.9, ID['skin'], np.zeros(rs.NB), N=N, rough=0.18); p['W'] = Wk; p['UV'] = np.stack([0.8 + 0.2 * (uv[:, 0] % 1), 0.25 * (1 - uv[:, 1] % 1)], 1); solid.append(rest(p))
    for nm, folder, asset, alpha, c in (('hair', 'hair', 'short02', 0.35, PAL['hair']), ('brow', 'eyebrows', 'eyebrow001', 0.3, col(0x2a1b14))):
        h, _ = rg.proxy(ctx, folder, asset, 0, colour=c, cull_alpha=alpha); T = h['T']; T = T[(h['P'][T][:, :, 1].max(1) < 1.70) & ((nm == 'brow') | (h['P'][T][:, :, 2].min(1) > -0.115))]; u = np.unique(T); m = -np.ones(len(h['P']), int); m[u] = np.arange(len(u)); p = gear.part(nm, h['P'][u], m[T], c, ID['hair'], np.zeros(rs.NB), N=h['N'][u], rough=0.75); p['W'] = h['W'][u]; solid.append(rest(p))
    for p in gear.helmet(ctx, PAL['helmet'], PAL['dark']) + gear.chin_straps(ctx, PAL['strap']): solid.append(rest(p))
    # ---- socks (a tube of the shin and ankle) and shoes
    for s, S in ((1, 'R'), (-1, 'L')):
        m = np.isin(dom, [B['shin' + S], B['foot' + S]]) & (P0c[:, 1] < 0.24) & (P0c[:, 1] > 0.066); T = base.tv[m[base.tv].all(1)]; u = np.unique(T); q = -np.ones(nb, int); q[u] = np.arange(len(u)); p = gear.part('sock', P0c[u] + N0[u] * 0.004 * s01(P0c[u, 1], 0.075, 0.11)[:, None], q[T], PAL['sock'], ID['sock'], np.zeros(rs.NB), N=N0[u], rough=0.95); p['W'] = W[u]; solid.append(rest(p))
        f = (dom == B['foot' + S]) | ((dom == B['shin' + S]) & (P0c[:, 1] < 0.12)); solid += [rest(p) for p in gear.shoe(P0c[f], piv[B['foot' + S]], info['foot'][S]['psi'], info['sole_y'], S, PAL['shoe'], PAL['sole'], PAL['lace'], PAL['tab'])]
    # ---- baked shade: three moments of the pedal turn
    allp = cloth + solid; ao = 0; H = lambda c: [np.cos(c), np.sin(c), np.cos(2 * c), np.sin(2 * c)]; view = None
    for c in (0.5, 0.5 + 2.1, 0.5 + 4.2):
        Rr, Pr = rc.runtime_pose(info, c); rel = np.einsum('bij,bkj->bik', Rr, R); PP, NN, TT, off = [], [], [], 0
        for p in allp:
            X, N = p['P'], p['N']
            if 'mP' in p: X = X + np.einsum('k,kvi->vi', H(c), p['mP']); N = N + np.einsum('k,kvi->vi', H(c), p['mN'])
            a, b = rs.lbs(X, N, p['W'], rel, Pr, pos); PP.append(a); NN.append(b); TT.append(p['T'] + off); off += len(X)
        PP, NN, TT = map(np.concatenate, (PP, NN, TT)); ao = ao + occlusion(PP, NN, TT) / 3
        if view is None: view = (PP, NN, TT)
    off = 0
    for p in allp:
        p['AO'] = ao[off:off + len(p['P'])]; off += len(p['P'])
        if p['name'] in ('skin', 'trousers', 'helmet', 'sock', 'hair', 'pack', 'side'): p['T'] = p['T'][((p['AO'] > 0.115) | ((p['name'] == 'skin') & (np.abs(p['P'][:, 0]) > 0.055) & (p['P'][:, 1] > 1.4)))[p['T']].any(1)]  # nothing outside can see these faces
        if p['name'] == 'jacket': p['T'] = p['T'][(p['AO'][p['T']] > 0.09).any(1) | (p['G'][p['T']][:, :, 1].min(1) < 0.93) | (p['G'][p['T']][:, :, 2].min(1) < 0.02)]  # under the pack
        if p['name'] in TARGET: p['T'] = thin(p['P'], p['T'], TARGET[p['name']], tuple(s * p['mP'][k] for k in (0, 1) for s in (1, -1)) if 'mP' in p else (), (p['AO'] < 0) if p['name'] != 'skin' else None)
        u = np.unique(p['T']); m = -np.ones(len(p['P']), int); m[u] = np.arange(len(u)); p['T'] = m[p['T']]; n = len(m)
        for k in ('P', 'N', 'C', 'W', 'G', 'id', 'rough', 'UV', 'AO'): p[k] = p[k][u]
        for k in ('mP', 'mN'):
            if k in p: p[k] = p[k][:, u]
    return base, body, info, cloth, solid, view


def pack_block(parts, info, morph):
    cat = lambda k: np.concatenate([p[k] for p in parts]); n = sum(len(p['P']) for p in parts); T = []; off = 0
    for p in parts: T.append(p['T'] + off); off += len(p['P'])
    T = np.concatenate(T); P, W, G = cat('P'), cat('W'), cat('G'); dom = W.argmax(1); arm = np.isin(dom, [B[k + s] for k in ('farm', 'hand') for s in 'RL']); idn = cat('id')
    for s in 'RL':  # the first-person view keeps the sleeves to just above the elbow: the cut lies behind the camera
        el = info['pos'][B['farm' + s]]; ua = el - info['pos'][B['uarm' + s]]; ua /= np.linalg.norm(ua); arm |= (dom == B['uarm' + s]) & (((P - el) @ -ua) < 0.17)
    arm &= np.isin(idn, [ID['jacket'], ID['skin']]); ta = arm[T].sum(1) >= 2; order = np.concatenate([T[~ta], T[ta]]); o, q = top4(W); blob = bytearray(); lay = {}
    def put(k, a):
        while len(blob) % 4: blob.append(0)
        lay[k] = len(blob); blob.extend(a.tobytes())
    i1 = lambda v: np.clip(np.round(v * 127), -127, 127).astype('i1'); C = cat('C') * (0.30 + 0.70 * np.clip(cat('AO'), 0, 1))[:, None]; C = np.clip(C, 0, 1); C = np.where(C <= 0.0031308, C * 12.92, 1.055 * C ** (1 / 2.4) - 0.055)
    put('i', order.astype('<u2').ravel()); put('p', np.round(P * 8192).astype('<i2')); put('g', np.round(np.clip(G, -3.9, 3.9) * 8192).astype('<i2')); nn = cat('N'); put('n', i1(nn / np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9) if not morph else nn)); put('c', np.round(C * 255).astype('u1')); put('b', o.astype('u1')); put('w', q.astype('u1')); put('d', idn.astype('u1')); put('r', np.round(cat('rough') * 255).astype('u1')); put('uv', np.round(np.clip(cat('UV'), 0, 1) * 65535).astype('<u2'))
    if morph: mP = np.concatenate([p['mP'] for p in parts], 1); print('largest fold travel m', np.abs(mP).max()); put('mp', np.round(np.clip(mP, -.9, .9) * 32768).astype('<i2')); put('mn', i1(np.concatenate([p['mN'] for p in parts], 1)))
    assert n < 65536 and np.abs(P).max() < 3.99; return blob, dict(v=n, ind=int(order.size), body=int((~ta).sum() * 3), morph=4 if morph else 0, layout=lay)


if __name__ == '__main__':
    base, body, info, cloth, solid, view = build(); os.makedirs(OUT, exist_ok=True); blob = bytearray(); blocks = {}
    for name, parts, morph in (('cloth', cloth, True), ('solid', solid, False)):
        while len(blob) % 4: blob.append(0)
        b, m = pack_block(parts, info, morph); m['layout'] = {k: v + len(blob) for k, v in m['layout'].items()}; blob += b; blocks[name] = m
    BD = rpz.BIND; meta = dict(bones=[dict(n=b[0], p=b[1], at=np.round(info['pos'][i], 5).tolist()) for i, b in enumerate(rs.BONES)], blocks=blocks, bind=dict(hip=list(BD['hip']), alpha0=BD['alpha0'], crank=BD['crank'], fr={k: BD[k] for k in ('pelvis', 'spine', 'chest', 'neck', 'head')}), foot=info['foot'], hands=info['hands'], seam=dict(elbow=info['piv'][B['farmR']].tolist(), wrist=info['piv'][B['handR']].tolist(), hip=info['piv'][B['thighR']].tolist(), knee=info['piv'][B['shinR']].tolist(), ankle=info['piv'][B['footR']].tolist()), tris=sum(b['ind'] for b in blocks.values()) // 3)
    open(OUT + '/rider5.bin', 'wb').write(blob); json.dump(meta, open(OUT + '/rider5.json', 'w'), separators=(',', ':'))
    import glob
    sk = Image.open(sorted(glob.glob(os.path.join(mh.A, 'skins', 'young_asian_male', '*.png')))[0]).convert('RGB').resize((1024, 1024), Image.LANCZOS); eye = Image.open(os.path.join(mh.A, 'eyes', 'materials', 'brown_eye.png')).convert('RGB').resize((256, 256), Image.LANCZOS); at = Image.new('RGB', (1280, 1024), (255, 255, 255)); at.paste(sk, (0, 0)); at.paste(eye, (1024, 0)); at.save(OUT + '/skin.webp', quality=82, method=6)
    print('bytes', len(blob), 'skin', os.path.getsize(OUT + '/skin.webp'), 'tris', meta['tris'], {p['name']: len(p['T']) for p in cloth + solid})
    sys.exit(0); P, N, T = view; C = np.concatenate([p['C'] * (0.3 + 0.7 * p['AO'])[:, None] for p in cloth + solid]); C = np.where(C <= 0.0031308, C * 12.92, 1.055 * np.maximum(C, 1e-6) ** (1 / 2.4) - 0.055); rp.render(P, N, T, C, [(0, 5), (90, 0), (-90, 0), (150, 5)], size=760, centre=[0, 0.92, 0.0], span=1.75).save(W5 + '/sheet.png')
