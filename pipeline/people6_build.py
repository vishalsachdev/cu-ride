"""Pedestrian bodies, round six. On top of round five (people5_build.py):
 - the rest pose has hanging arms, so shoulders and sleeves have their true form in nearly every clip (the old rest pose had the arms out, and skinning crushed the shoulder when they came down);
 - every garment falls on the body in a cloth pass (people6_cloth.py, Blender), is reduced for the game, and its folds go into the normal map;
 - ambient shade per vertex from 160 directions over the whole dressed body goes into the colour atlas (under chin, arms, collar, between the legs);
 - faces: fuller brows, lips, soft hairlines; hijab and turban made as cloth.
Inputs are untrusted data, only parsed as numbers, text and pictures. Run with `python -I`."""
import os, json, subprocess, tempfile
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter
import scipy.sparse as sp
import people_mh as mh, people_build as pb, people5_build as b5
from people5_build import B, REG, AT

SIDES = (('L', 1), ('R', -1))


# ---------------------------------------------------------------- hanging arms
def unit(v): return v / max(np.linalg.norm(v), 1e-12)


def arc(a, b):
    """shortest turn that takes direction a to b"""
    a, b = unit(a), unit(b); v = np.cross(a, b); c = a @ b; K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + K + K @ K / (1 + c)


def aa(R, t):
    """a part t of the turn R"""
    an = np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1))
    if an < 1e-6: return np.eye(3)
    return b5.rot(np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]]), an * t)


def arm_mats(piv, t):
    """3x4 per bone for the arms lowered by the share t; piv in metres"""
    M = np.zeros((23, 3, 4)); M[:, :, :3] = np.eye(3)
    for S, sg in SIDES:
        cl, ua, fa, ha, fi = (B[n + S] for n in ('clav', 'uarm', 'farm', 'hand', 'fing')); Rc = b5.rot(np.array([0, 0, 1.]), -sg * np.radians(5) * t); Tc = piv[cl] - Rc @ piv[cl]
        du, df, dh = piv[fa] - piv[ua], piv[ha] - piv[fa], piv[fi] - piv[ha]
        Ru = aa(arc(Rc @ du, np.array([sg * .20, -.975, -.03])), t) @ Rc; Rf = aa(arc(Ru @ df, np.array([sg * .07, -.97, .20])), t) @ Ru; Rh = aa(arc(Rf @ dh, np.array([sg * .02, -.985, .16])), t) @ Rf
        at = lambda R, T, p: R @ p + T
        Tu = at(Rc, Tc, piv[ua]) - Ru @ piv[ua]; Tf = at(Ru, Tu, piv[fa]) - Rf @ piv[fa]; Th = at(Rf, Tf, piv[ha]) - Rh @ piv[ha]
        for b, R, T in ((cl, Rc, Tc), (ua, Ru, Tu), (fa, Rf, Tf), (ha, Rh, Th), (fi, Rh, Th)): M[b, :, :3] = R; M[b, :, 3] = T
    return M


def lbs(M, W, P):
    A = np.einsum('nb,bij->nij', W / np.maximum(W.sum(1, keepdims=True), 1e-9), M); return np.einsum('nij,nj->ni', A[:, :, :3], P) + A[:, :, 3]


def adj(tv, n):
    e = np.concatenate([tv[:, [0, 1]], tv[:, [1, 2]], tv[:, [2, 0]]]); A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)); A = ((A + A.T) > 0).astype(float).tocsr(); return A, np.maximum(np.asarray(A.sum(1)).ravel(), 1)[:, None]


class Rest:
    """the body in the source pose, and the way to the new rest pose"""
    def __init__(self, body):
        self.body = body; base = body.base; self.P0 = body.to_m(body.v); self.piv0 = body.to_m(body.pivots).copy(); self.W = body.W; self.n = base.nbody; w = self.W / np.maximum(self.W.sum(1, keepdims=True), 1e-9)
        # the shoulder is rounded after the arm has come down: creases of plain skinning are evened out where clavicle, chest and upper arm share the skin
        s = np.minimum(w[:, [B['uarmL'], B['uarmR']]].sum(1), w[:, [B['chest'], B['clavL'], B['clavR']]].sum(1)) * 2; A, d = adj(base.tv, len(self.P0)); s = np.clip(s * 1.6, 0, 1)[:, None]
        for _ in range(3): s = np.maximum(s, (A @ s) / d)
        self.mask = s; self.A = A; self.d = d
    def pose(self, t):
        P = lbs(arm_mats(self.piv0, t), self.W, self.P0)
        for _ in range(int(14 * t)): Q = (self.A @ P) / self.d; P = P + 0.5 * self.mask * (Q - P)
        return P
    def move(self, P, W, t=1.0): return lbs(arm_mats(self.piv0, t), W, P)
    def commit(self):
        """from here on the body object is in the new rest pose, so every later step (bags, phone, rig) measures there"""
        b = self.body; P1 = self.pose(1.0); fy = b.foot_y; b.v = P1 * 10; b.v[:, 1] += fy; M = arm_mats(self.piv0, 1.0); pv = np.einsum('bij,bj->bi', M[:, :, :3], self.piv0) + M[:, :, 3]
        b.pivots = pv * 10; b.pivots[:, 1] += fy


# ---------------------------------------------------------------- garments: weld, split, subdivide, simulate
def weld(p):
    q = np.round(p['P'] * 5000).astype(np.int64); _, fi, inv = np.unique(q, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); p['P'] = p['P'][fi]; p['W'] = p['W'][fi]; p['R'] = p['R'][fi]; p['tv'] = inv[p['tv']]
    ok = (p['tv'][:, 0] != p['tv'][:, 1]) & (p['tv'][:, 1] != p['tv'][:, 2]) & (p['tv'][:, 0] != p['tv'][:, 2]); p['tv'] = p['tv'][ok]; p['tt'] = p['tt'][ok]; p['N'] = None; return p


def compact(p):
    u, inv = np.unique(p['tv'], return_inverse=True); p['P'] = p['P'][u]; p['W'] = p['W'][u]; p['R'] = p['R'][u]; p['tv'] = inv.reshape(-1, 3); return p


def subdivide(p):
    """each triangle into four; positions, weights and texture coordinates of the middle points are averages"""
    tv, tt = p['tv'], p['tt']; n = len(p['P']); m = len(p['uv'])
    def split(t, n):
        e = np.sort(np.stack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]], 1).reshape(-1, 2), 1); u, inv = np.unique(e, axis=0, return_inverse=True); k = inv.reshape(-1, 3) + n; a, b, c = t.T; x, y, z = k.T; return u, np.concatenate([np.stack(q, 1) for q in ((a, x, z), (x, b, y), (z, y, c), (x, y, z))])
    ev, p['tv'] = split(tv, n); et, p['tt'] = split(tt, m); p['P'] = np.concatenate([p['P'], p['P'][ev].mean(1)]); p['W'] = np.concatenate([p['W'], p['W'][ev].mean(1)]); p['R'] = np.concatenate([p['R'], p['R'][ev[:, 0]]]); p['uv'] = np.concatenate([p['uv'], p['uv'][et].mean(1)]); p['N'] = None; return p


def pieces(p):
    from scipy.sparse.csgraph import connected_components
    t = p['tv']; r = np.concatenate([t[:, 0], t[:, 1]]); c = np.concatenate([t[:, 1], t[:, 2]]); n, lab = connected_components(sp.coo_matrix((np.ones(len(r)), (r, c)), shape=(len(p['P']),) * 2), directed=False); return n, lab


def med_edge(p): e = p['P'][p['tv']]; return np.median(np.linalg.norm(e[:, 1] - e[:, 0], axis=1))


FAB = dict(  # name: mass, bend, stretch, distance to the skin, how much larger the cloth is than its pattern
 tee=dict(mass=.18, bend=.25, stretch=14, dist=.004, grow=.035), shirt=dict(mass=.2, bend=.5, stretch=16, dist=.005, grow=.045), knit=dict(mass=.32, bend=1.6, stretch=12, dist=.007, grow=.03), hoodie=dict(nohand=1, soft=.04, mass=.4, bend=2.5, stretch=16, dist=.010, grow=.05),
 puffer=dict(nohand=1, soft=.06, mass=.3, bend=5, stretch=20, dist=.012, grow=.02), coat=dict(nohand=1, soft=.02, mass=.55, bend=5, stretch=24, dist=.013, grow=.02), jacket=dict(nohand=1, soft=.06, mass=.5, bend=3.5, stretch=24, dist=.011, grow=.03), jeans=dict(soft=.10, nohand=1, mass=.5, bend=3.5, stretch=28, dist=.004, grow=.03), slacks=dict(soft=.05, nohand=1, mass=.3, bend=.9, stretch=20, dist=.005, grow=.035),
 tights=dict(soft=.3, nohand=1, mass=.2, bend=.3, stretch=20, dist=.002, grow=.0), skirt=dict(nohand=1, mass=.25, bend=.5, stretch=16, dist=.006, grow=.02), scarf=dict(mass=.15, bend=.15, stretch=10, dist=.004, grow=.03))


class one_blender:
    """the build machine is shared: never more than one cloth pass at a time, whoever starts it"""
    F = os.path.join(tempfile.gettempdir(), 'cu-ride-cloth.lock')
    def __enter__(self): import fcntl; self.f = open(self.F, 'w'); fcntl.flock(self.f, fcntl.LOCK_EX)
    def __exit__(self, *a): self.f.close()


def blend(blender, i, o):
    """runs the cloth pass, or takes its result from the cache when nothing that goes in has changed"""
    import hashlib, shutil, types; h = hashlib.sha1(open(os.path.join(mh.HERE, 'people6_cloth.py'), 'rb').read()); Z = np.load(i)
    for k in sorted(Z.files): h.update(k.encode()); h.update(np.ascontiguousarray(np.round(Z[k].astype(np.float64), 6) if Z[k].dtype.kind == 'f' else Z[k]).tobytes())
    d = os.path.join(os.path.dirname(mh.HERE), 'raw', 'people6_out', 'cloth_cache'); os.makedirs(d, exist_ok=True); c = os.path.join(d, h.hexdigest()[:20] + '.npz')
    if os.path.exists(c): shutil.copy(c, o); return types.SimpleNamespace(stdout='CLOTH from cache', stderr='')
    r = subprocess.run(['nice', '-n', '10', blender, '-b', '-noaudio', '-t', '4', '--factory-startup', '-P', os.path.join(mh.HERE, 'people6_cloth.py'), '--', i, o], capture_output=True, text=True)
    if os.path.exists(o): shutil.copy(o, c)
    return r


def cloth(rest, wear, shoes, tmp, blender='blender', fine=0.0125):
    """simulates every part that names a fabric (p['fab']); small pieces (buttons, cords, pockets) ride on the cloth next to them"""
    K = 14; frames = np.stack([rest.pose(k / (K - 1)) for k in range(K)]).astype(np.float32); bt = rest.body.base.tv; body0 = dict(P=frames[0], tv=bt); body1 = dict(P=frames[-1], tv=bt); jobs = []; D = {}; todo = []
    foot = [q for q in shoes]; F = frames[:, :rest.n]; BT = bt
    for q in foot: off = F.shape[1]; F = np.concatenate([F, np.repeat(q['P'][None].astype(np.float32), K, 0)], 1); BT = np.concatenate([BT, q['tv'] + off])
    for p in wear:
        f = dict(FAB[p['fab']], **p.get('sim', {})); weld(p)
        while med_edge(p) > fine and len(p['tv']) < 6000: subdivide(p)
        compact(p); n, lab = pieces(p); size = np.array([np.ptp(p['P'][lab == i], axis=0).max() for i in range(n)]); big = size > max(0.16, size.max() * .3); main = big[lab]; idx = -np.ones(len(p['P']), int); idx[main] = np.arange(main.sum()); T = idx[p['tv'][main[p['tv'][:, 0]]]]
        V = p['P'][main].copy()
        for _ in range(3): V = b5.outward(V, [body0], f['dist'] + .002, 0.05)
        y = V[:, 1]; hip = rest.piv0[B['thighL']][1]; pin = np.zeros(len(V)); shr = np.zeros(len(V))
        if p['fab'] in ('jeans', 'slacks', 'tights', 'skirt'): pin = np.clip((y - (y.max() - .24)) / .10, 0, 1)
        y = V[:, 1]; _, lm = pieces(dict(tv=T, P=V)); inv, e = b5.boundary(dict(P=V, tv=T)); bd = np.isin(inv, np.unique(e)); bi = np.where(bd)[0]
        if lm.max() > 0:  # panels that are separate pieces in the source stay sewn: their borders follow the body
            for c in np.unique(lm):
                a, o = bi[lm[bi] == c], bi[lm[bi] != c]
                if len(a) and len(o): dd, _ = cKDTree(V[o]).query(V[a]); pin[a[dd < .012]] = 1
        pin = np.maximum(pin, f.get('soft', .0)); sh = rest.piv0[B['uarmL']]; border = bd & ~(np.abs(V[:, 0]) > abs(sh[0]) + .12)
        if p.get('closed'): fr = (np.abs(V[:, 0]) < .075) & (V[:, 2] > sh[2]); pin[fr & bd] = np.maximum(pin[fr & bd], .75); pin = np.maximum(pin, fr * .25)  # buttoned or zipped front
        if p['fab'] not in ('jeans', 'slacks', 'tights', 'skirt'):
            pin = np.maximum(pin, .7 * np.clip((y - sh[1] - .045) / .03, 0, 1) * (np.abs(V[:, 0]) < .11))  # the collar sits round the neck
            for S, sg in SIDES: a, h = rest.piv0[B['farm' + S]], rest.piv0[B['hand' + S]]; d = unit(h - a); s = (V - a) @ d; near = np.linalg.norm(V - a - s[:, None] * d, axis=1) < .11; end = np.percentile(s[near & (s > .02)], 99) if (near & (s > .08)).any() else 0; pin = np.maximum(pin, np.where(near & (end > .12), .5 * np.clip((s - end + .035) / .02, 0, 1), 0))  # sleeve ends stay at the wrist
        if p.get('cuff'):  # ribbed hem and cuffs pull in
            lo = np.percentile(y[np.abs(V[:, 0]) < .12], 1); shr = np.maximum(shr, np.clip((lo + .055 - y) / .02, 0, 1) * (np.abs(V[:, 0]) < .25))
            for S, sg in SIDES: a, h = rest.piv0[B['farm' + S]], rest.piv0[B['hand' + S]]; s = (V - h) @ unit(h - a); shr = np.maximum(shr, np.clip((s + .055) / .02, 0, 1) * (np.linalg.norm(V - h, axis=1) < .16))
        k = len(jobs); jobs.append(dict(f, name=p['name'], shrink=p.get('cuff', 0) or 0)); jobs[-1].pop('cuff', None); D[f'v{k}'] = V.astype(np.float32); D[f'f{k}'] = np.stack([rest.move(V, p['W'][main], i / (K - 1)) for i in range(K)]).astype(np.float32); D[f't{k}'] = T; D[f'pin{k}'] = pin; D[f'shr{k}'] = shr; todo.append((p, main, V, T))
    if todo:
        i, o = os.path.join(tmp, 'cl_in.npz'), os.path.join(tmp, 'cl_out.npz'); hn = rest.W[:, [B[n] for n in ('handL', 'handR', 'fingL', 'fingR')]].sum(1) > .5; hn = np.concatenate([hn[:rest.n], np.zeros(F.shape[1] - rest.n, bool)]); np.savez(i, body=F, body_t=BT, body_nh=BT[~hn[BT].any(1)], jobs=json.dumps(jobs), **D)
        with one_blender(): r = blend(blender, i, o); print(' ', ' | '.join(l for l in r.stdout.split('\n') if l.startswith('CLOTH')))
        if not os.path.exists(o): raise RuntimeError(r.stdout[-1500:] + r.stderr[-1500:])
        R = np.load(o); os.remove(o)
    for k, (p, main, V, T) in enumerate(todo):
        L = rest.move(V, p['W'][main]); Q = R[f'p{k}'].astype(float); e0 = np.linalg.norm(V[T[:, 0]] - V[T[:, 1]], axis=1); e1 = np.linalg.norm(Q[T[:, 0]] - Q[T[:, 1]], axis=1); far = np.linalg.norm(Q - L, axis=1); bad = (~np.isfinite(Q).all(1)) | (far > (.45 if p['fab'] in ('coat', 'skirt') else .22)); print(f"   {p['name']}: moved median {np.median(far) * 100:.1f} cm, p99 {np.percentile(far, 99) * 100:.1f} cm, stretch p99 {np.percentile(e1 / np.maximum(e0, 1e-4), 99):.2f}, bad {bad.mean():.3f}")
        if bad.mean() > .02: print('   !! kept the plain fit'); Q = L
        elif bad.any(): Q[bad] = L[bad]
        A, d = adj(T, len(Q))
        for _ in range(2): Q += .35 * ((A @ Q) / d - Q)
        P1 = rest.move(p['P'], p['W']); P1[main] = Q
        rest_i = np.where(~main)[0]
        if len(rest_i):  # each small piece moves as a stiff thing with the cloth under it
            n, lab = pieces(p); tr = cKDTree(V)
            for c in np.unique(lab[rest_i]): s = np.where(lab == c)[0]; X = p['P'][s]; _, ii = tr.query(X, k=min(12, len(V))); ii = np.unique(ii); a, b = V[ii], Q[ii]; ca, cb = a.mean(0), b.mean(0); U, _, Vt = np.linalg.svd((a - ca).T @ (b - cb)); G = np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U.T))]); Rm = Vt.T @ G @ U.T; P1[s] = (X - ca) @ Rm.T + cb
        p['P'] = P1
        p['soft'] = True


def tuck(inner, outer, gap=.005, reach=.05):
    """what is worn under something goes below its surface, along its own normal (a cuff or collar with a lining has normals both ways, so the outer one alone cannot say where 'in' is)"""
    k = np.unique(outer['tv']); O = outer['P'][k]; No = b5.normals(outer)[k]; n = b5.normals(inner); d, i = cKDTree(O).query(inner['P'], k=8, distance_upper_bound=reach); ok = np.isfinite(d); i = np.where(ok, i, 0); same = (No[i] * n[:, None]).sum(2) > .2; w = np.where(ok & same, 1 / np.maximum(d, 1e-3) ** 2, 0); s = (w * ((inner['P'][:, None] - O[i]) * n[:, None]).sum(2)).sum(1) / np.maximum(w.sum(1), 1e-9); lat = np.linalg.norm(inner['P'][:, None] - O[i] - ((inner['P'][:, None] - O[i]) * n[:, None]).sum(2, keepdims=True) * n[:, None], axis=2); on = ((lat < .02) & same & ok).any(1)
    push = np.where(on & (w.sum(1) > 0), np.clip(s + gap, 0, .06), 0); u, inv = np.unique(np.round(inner['P'] * 5000).astype(np.int64), axis=0, return_inverse=True); inv = inv.ravel(); m = np.zeros(len(u)); np.maximum.at(m, inv, push); A, d = adj(inner['tv'], len(push)); q = m[inv]
    for _ in range(2): q = np.maximum(q, np.asarray(A @ q[:, None] / d).ravel() * .9)
    inner['P'] = inner['P'] - n * q[:, None]


def cull_safe(parts, rings=4):
    """round five's cull of hidden triangles, but every triangle within some rings of a visible one stays: single wrong hits left pinholes"""
    old = [(p['tv'], p['tt']) for p in parts]; b5.visible_cull(parts, ()); rep = []
    for p, (tv, tt) in zip(parts, old):
        q = np.unique(np.round(p['P'] * 20000).astype(np.int64), axis=0, return_inverse=True)[1].ravel(); a = q[tv]; live = np.zeros(q.max() + 1, bool); live[q[p['tv']].ravel()] = True; keep = live[a].all(1) if len(p['tv']) else np.zeros(len(tv), bool)
        for _ in range(rings): live[a[keep].ravel()] = True; keep = live[a].any(1)
        if p.get('bare'):  # bare arms stay whole into the sleeve
            arm = b5.W_of(p, ('uarmL', 'uarmR', 'farmL', 'farmR', 'handL', 'handR'))[tv].min(1) > .5; k = keep | arm; p['tv'] = tv[k]; p['tt'] = tt[k]; rep.append((p['name'], len(tv), int(k.sum()))); continue
        if p['name'] in ('head', 'hands', 'limbs', 'sock'): rep.append((p['name'], len(tv), len(p['tv']))); continue
        p['tv'] = tv[keep]; p['tt'] = tt[keep]; rep.append((p['name'], len(tv), int(keep.sum())))
    return rep


def unline(p, body, keep=.015):
    """takes the lining out of a garment that is modelled with two sides (it shows through the outside as dark spots); a strip along hems, cuffs and openings stays, so edges keep their thickness"""
    t = p['tv']; P = p['P']; c = P[t].mean(1); n = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12); bn = b5.normals(body); _, i = cKDTree(body['P']).query(c, k=6); m = bn[i].mean(1); m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9); s = (n * m).sum(1); w = np.unique(np.round(P * 20000).astype(np.int64), axis=0, return_inverse=True)[1].ravel()[t]; nw = w.max() + 1; cnt = np.maximum(np.bincount(w.ravel(), minlength=nw), 1)
    for _ in range(12): s = .3 * s + .7 * (np.bincount(w.ravel(), np.repeat(s, 3), nw) / cnt)[w].mean(1)  # which side a triangle is on is a matter of its whole neighbourhood, not of one fold
    inner = s < 0; outer = s > 0
    if inner.mean() < .15 or not outer.any(): return
    d, j = cKDTree(c[outer]).query(c[inner], k=4); pair = np.zeros(len(t), bool); pair[inner] = d[:, 0] < .05; _, e = boundary_between(p, pair); rim = cKDTree(e).query(c)[0] if len(e) else np.full(len(t), 9.); out = pair; print(f"  lining {p['name']}: {out.sum()} taken out, {inner.sum()} inner of {len(t)}"); p['tv'] = t[~out]; p['tt'] = p['tt'][~out]; smooth_hem(p)


def smooth_hem(p, n=10, k=.5):
    """a long open edge runs as an even line; seams between panels (another edge right beside) stay where they are"""
    inv, e = b5.boundary(p); m = inv.max() + 1; X = np.zeros((m, 3)); X[inv] = p['P']; bi = np.unique(e); A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(m, m)); A = ((A + A.T) > 0).astype(float).tocsr(); d = np.maximum(np.asarray(A.sum(1)).ravel(), 1)
    from scipy.sparse.csgraph import connected_components; _, lab = connected_components(A, False); size = np.bincount(lab[bi], minlength=lab.max() + 1); dd, ii = cKDTree(X[bi]).query(X[bi], k=min(8, len(bi))); seam = ((dd < .010) & (lab[bi][ii] != lab[bi][:, None])).any(1); go = np.zeros(m, bool); go[bi] = (size[lab[bi]] > 24) & ~seam
    for _ in range(n): Y = np.asarray(A @ X) / d[:, None]; X[go] += k * (Y[go] - X[go])
    p['P'] = X[inv]


def bury(p, over, rest, front):
    """takes away what is worn or lies under cloth and can never be seen: only neck, wrists and (under open fronts) the chest strip stay"""
    k = [q for q in over if len(q['tv'])]; O = np.concatenate([q['P'][np.unique(q['tv'])] for q in k]); N = np.concatenate([b5.normals(q)[np.unique(q['tv'])] for q in k]); n = b5.normals(p); d, i = cKDTree(O).query(p['P'], k=6, distance_upper_bound=.055); ok = np.isfinite(d); i = np.where(ok, i, 0); cov = (ok & ((N[i] * n[:, None]).sum(2) > .1)).sum(1) >= 2
    P = p['P']; sh = rest.piv0[B['uarmL']]; keep = (P[:, 1] > sh[1] - .13) & (np.abs(P[:, 0]) < .15)
    if front: keep |= (np.abs(P[:, 0]) < .13) & (P[:, 2] > sh[2]) & (P[:, 1] > rest.piv0[B['thighL']][1] - .05)
    M = arm_mats(rest.piv0, 1.0)
    for S, _ in SIDES: h = M[B['hand' + S]][:3, :3] @ rest.piv0[B['hand' + S]] + M[B['hand' + S]][:3, 3]; keep |= np.linalg.norm(P - h, axis=1) < .10
    a = len(p['tv']); b5.drop(p, cov & ~keep); print(f"  under cloth {p['name']}: {a}>{len(p['tv'])}")


def boundary_between(p, a):
    """middle points of the edges where triangles in a meet triangles outside a"""
    q = np.unique(np.round(p['P'] * 20000).astype(np.int64), axis=0, return_inverse=True)[1].ravel()[p['tv']]; e = np.sort(np.concatenate([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 0]]]), 1); v = np.concatenate([p['tv'][:, [0, 1]], p['tv'][:, [1, 2]], p['tv'][:, [2, 0]]]); f = np.tile(a, 3); u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.ravel(); has = np.zeros((len(u), 2), bool); has[inv, f.astype(int)] = True; k = has.all(1)[inv]; return k, p['P'][v[k]].mean(1)


def vol_normals(p, r):
    """normals of the same surface with everything smaller than about r evened out: the game shades with these and takes the folds from the map"""
    A, d = adj(p['tv'], len(p['P'])); Q = p['P'].copy(); n = int(np.clip((r / max(med_edge(p), 1e-4)) ** 2, 2, 60))
    for _ in range(n): Q += .6 * ((A @ Q) / d - Q)
    return mh.vertex_normals(Q, p['tv'])


# ---------------------------------------------------------------- shade from all sides
def shade(parts, views=160, step=.006, seed=5):
    """share of the sky-and-surroundings each vertex sees, over the whole dressed body"""
    rng = np.random.default_rng(seed); X = []
    for p in parts:
        A = p['P'][p['tv']]; ar = np.linalg.norm(np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]), axis=1) / 2; n = np.maximum(1, np.ceil(ar / step ** 2 * 2).astype(int)); ix = np.repeat(np.arange(len(A)), n); r = rng.random((len(ix), 2)); f = r.sum(1) > 1; r[f] = 1 - r[f]; X.append(A[ix, 0] + (A[ix, 1] - A[ix, 0]) * r[:, :1] + (A[ix, 2] - A[ix, 0]) * r[:, 1:])
    X = np.concatenate(X); gy = np.stack(np.meshgrid(np.arange(-1.5, 1.5, step), np.arange(-1.5, 1.5, step)), -1).reshape(-1, 2); X = np.concatenate([X, np.stack([gy[:, 0], np.zeros(len(gy)), gy[:, 1]], 1)]); Vs = np.concatenate([p['P'] for p in parts]); Ns = np.concatenate([p['Nv'] for p in parts]); Y = Vs + Ns * .004; got = np.zeros(len(Y)); tot = np.zeros(len(Y)); g = (1 + 5 ** .5) / 2
    for v in range(views):
        z = 1 - 2 * (v + .5) / views; ph = 2 * np.pi * v / g; d = np.array([np.sqrt(1 - z * z) * np.cos(ph), z, np.sqrt(1 - z * z) * np.sin(ph)])
        if d[1] < -.35: continue
        a = np.cross(d, [0, 1, 0]) if abs(d[1]) < .9 else np.cross(d, [1, 0, 0]); a /= np.linalg.norm(a); b = np.cross(d, a); c = step * 1.5; q = np.concatenate([X, Y]); px = np.floor((q @ a) / c).astype(int); py = np.floor((q @ b) / c).astype(int); px -= px.min(); py -= py.min(); key = px * (py.max() + 1) + py; m = np.full(key.max() + 1, -1e9); np.maximum.at(m, key[:len(X)], X @ d); w = np.clip(Ns @ d, 0, None) * (1 + .6 * d[1]); got += w * ((Y @ d) > m[key[len(X):]] - .006); tot += w
    s = np.clip(got / np.maximum(tot, 1e-6), 0, 1); o = 0
    for p in parts:
        n = len(p['P']); q = s[o:o + n].copy(); o += n; A, d = adj(p['tv'], n)
        for _ in range(3): q = .5 * q + .5 * np.asarray(A @ q[:, None] / d).ravel()
        p['ao'] = q


# ---------------------------------------------------------------- atlas
def fill(tri, att, w, h):
    """interpolates corner values att (T,3,c) over triangles tri (T,3,2) in pixels -> image (h,w,c), hit mask; edges are widened by 2 px"""
    out = np.zeros((h, w, att.shape[2]), np.float32); hit = np.zeros((h, w), bool)
    for grow in (1.6, 0.0):
        for t, c in zip(tri, att):
            if grow: m = t.mean(0); q = m + (t - m) * (1 + grow / max(np.sqrt(abs(np.cross(np.append(t[1] - t[0], 0), np.append(t[2] - t[0], 0))[2]) / 2), .6))
            else: q = t
            x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int); x0 = max(x0, 0); y0 = max(y0, 0); x1 = min(x1, w - 1); y1 = min(y1, h - 1)
            if x1 < x0 or y1 < y0: continue
            D = (t[1, 0] - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[2, 0] - t[0, 0]) * (t[1, 1] - t[0, 1])
            if abs(D) < 1e-6: continue
            Y, X = np.mgrid[y0:y1 + 1, x0:x1 + 1] + .5; w1 = ((X - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[2, 0] - t[0, 0]) * (Y - t[0, 1])) / D; w2 = ((t[1, 0] - t[0, 0]) * (Y - t[0, 1]) - (X - t[0, 0]) * (t[1, 1] - t[0, 1])) / D; w0 = 1 - w1 - w2; lim = -.001 if not grow else -.35; k = (w0 >= lim) & (w1 >= lim) & (w2 >= lim)
            if grow:
                k &= (np.minimum(np.minimum(w0, w1), w2) >= -grow / max(np.sqrt(abs(D)), 1.2)); k &= ~hit[y0:y1 + 1, x0:x1 + 1]
            if not k.any(): continue
            v = np.clip(w0[k], 0, 1)[:, None] * c[0] + np.clip(w1[k], 0, 1)[:, None] * c[1] + np.clip(w2[k], 0, 1)[:, None] * c[2]; out[y0:y1 + 1, x0:x1 + 1][k] = v
            if not grow: hit[y0:y1 + 1, x0:x1 + 1][k] = True
    return out, hit


def frames(p):
    """per triangle: unit direction of growing u and of growing v (up in the texture) on the surface"""
    A = p['P'][p['tv']]; U = p['uv2']; e1 = A[:, 1] - A[:, 0]; e2 = A[:, 2] - A[:, 0]; a = U[:, 1] - U[:, 0]; b = U[:, 2] - U[:, 0]; n = np.cross(e1, e2); a2 = np.maximum((n * n).sum(1), 1e-20)[:, None]; q1 = np.cross(e2, n) / a2; q2 = np.cross(n, e1) / a2
    gu = q1 * a[:, :1] + q2 * b[:, :1]; gv = -(q1 * a[:, 1:] + q2 * b[:, 1:]); f = lambda v: v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-12); return f(gu), f(gv)


FOLD = dict(cloth=1.0, skin=.6)


def bake(parts):
    """round-five colours and fabric relief, plus folds of the cloth pass and the shade from all sides"""
    C, Nm, dens = b5.bake(parts); Nm = Nm.copy()
    for p in parts:
        px = p['uv2'] * AT; x0, y0 = np.floor(px.reshape(-1, 2).min(0)).astype(int) - 3; x1, y1 = np.ceil(px.reshape(-1, 2).max(0)).astype(int) + 3; x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, AT), min(y1, AT); w, h = x1 - x0, y1 - y0; att = [p['ao'][p['tv']][:, :, None]]
        fold = p.get('soft') or p['name'] in ('head', 'turban')
        if fold:
            Nh = b5.normals(p); Ns = p['Nv']; T, Bv = frames(p); d = Nh[p['tv']]; s = Ns[p['tv']]; t = T[:, None] - s * (T[:, None] * s).sum(2, keepdims=True); t /= np.maximum(np.linalg.norm(t, axis=2, keepdims=True), 1e-9); b = Bv[:, None] - s * (Bv[:, None] * s).sum(2, keepdims=True); b /= np.maximum(np.linalg.norm(b, axis=2, keepdims=True), 1e-9); z = np.maximum((d * s).sum(2, keepdims=True), .3); att.append(np.concatenate([(d * t).sum(2, keepdims=True) / z, (d * b).sum(2, keepdims=True) / z], 2))
        edge = p.get('edge')
        if edge is not None: att.append(edge[p['tv']][:, :, None])
        im, _ = fill(px - np.array([x0, y0]), np.concatenate(att, 2), w, h); got = im[:, :, 0] > 0; ao = np.where(got, im[:, :, 0], 1); c = C[y0:y1, x0:x1]; k = p.get('aok', .8 if p['mode'] == 'skin' else .95 if p['mode'] == 'cloth' else .7); f = 1 - k * (1 - np.clip(ao * 1.12, 0, 1)) ** 1.15
        if p['mode'] == 'skin': f = np.stack([f ** .82, f ** 1.08, f ** 1.14], 2)  # shade on skin stays warm
        else: f = f[:, :, None]
        c[:, :, :3] = np.where(got[:, :, None], c[:, :, :3] * f, c[:, :, :3])
        if edge is not None:  # strands of unequal length instead of a cut line
            rng = np.random.default_rng(11); u = gaussian_filter(rng.random((max(h // 26, 2) + 2, w)), (0, .7)); u = (u - u.min()) / np.ptp(u); st = np.asarray(Image.fromarray(u.astype(np.float32), 'F').resize((w, h), Image.BICUBIC)); st = np.clip(.5 + (st - np.median(st)) * 1.9, 0, 1); a = np.clip((im[:, :, -1] * 1.25 - st * .95) * 4 + .15, 0, 1); c[:, :, 3] = np.where(got, c[:, :, 3] * a, c[:, :, 3])
        if fold: n = Nm[y0:y1, x0:x1]; g = np.clip(im[:, :, 1:3], -1.2, 1.2) * p.get('foldk', 1.0); n[:, :, :2] = np.where(got[:, :, None], np.clip(n[:, :, :2] + g * .5, 0, 1), n[:, :, :2])
    return C, Nm, dens


# ---------------------------------------------------------------- hair edge
def soft_edge(hair, headP, headN, body, reach=.013):
    """hair borders that lie on the skin round the face thin out into strands; returns per-vertex 0 (edge) .. 1"""
    inv, e = b5.boundary(hair); m = inv.max() + 1; X = np.zeros((m, 3)); X[inv] = hair['P']; bv = np.unique(e); bp = X[bv]; d, _ = cKDTree(headP).query(bp); bp = bp[(d < .012)]
    if len(bp) < 4: return np.ones(len(hair['P']))
    d, _ = cKDTree(bp).query(hair['P']); return np.clip(d / reach, 0, 1)


# ---------------------------------------------------------------- things made as cloth or by hand on the finished rest pose
REG.update(tote=17, phones=18)
b5.DENS.update(tote=.5, phones=.4, turban=1.0, hijab=.9, beard=1.0)


def drop_cloth(V, T, pin, solids, tmp, name, blender, **k):
    """one free cloth that falls on the resting, dressed body"""
    off = 0; P = []; t = []
    for s in solids: P.append(s['P']); t.append(s['tv'] + off); off += len(s['P'])
    F = np.repeat(np.concatenate(P)[None].astype(np.float32), 2, 0); BT = np.concatenate(t); i, o = os.path.join(tmp, 'dr_in.npz'), os.path.join(tmp, 'dr_out.npz'); job = dict(FAB['scarf'], name=name, settle=40, **k)
    np.savez(i, body=F, body_t=BT, body_nh=BT, jobs=json.dumps([job]), v0=V.astype(np.float32), t0=T, f0=np.repeat(V[None].astype(np.float32), 2, 0), pin0=pin, shr0=np.zeros(len(V)))
    with one_blender(): r = blend(blender, i, o)
    if not os.path.exists(o): raise RuntimeError(r.stdout[-1500:] + r.stderr[-1500:])
    Q = np.load(o)['p0'].astype(float); bad = ~np.isfinite(Q).all(1) | (np.linalg.norm(Q - V, axis=1) > .3); Q[bad] = V[bad]; print(f'  {name}: moved p99 {np.percentile(np.linalg.norm(Q - V, axis=1), 99) * 100:.1f} cm, bad {bad.mean():.3f}'); return Q


def face_marks(body):
    b = body.base; P = body.to_m(body.v[:b.nbody]); W = body.W[:b.nbody]; hd = P[W[:, B['head']] > .6]; f, c, top = b5.skull_fn(body); mid = hd[np.abs(hd[:, 0]) < .015]; front = mid[mid[:, 2] > c[2] + .04]; chin = front[:, 1].min(); nose = front[front[:, 2].argmax()]; J = lambda n: body.to_m(body.v[b.joints[n]].mean(0)); return dict(f=f, c=c, top=top, chin=chin, nose=nose, zf=hd[:, 2].max(), mouth=(J('oris01____tail') + J('oris05____tail')) / 2)


def hijab6(body, over, tmp, blender):
    """a scarf over the head: close round the face, loose under the chin, and falling over shoulders and chest in folds"""
    m = face_marks(body); f, c, top, chin = m['f'], m['c'], m['top'], m['chin']; base = body.base; P0 = body.to_m(body.v[:base.nbody]); W0 = body.W[:base.nbody] / np.maximum(body.W[:base.nbody].sum(1, keepdims=True), 1e-9); sh = body.to_m(body.pivots[B['uarmL']]); nk = body.to_m(body.pivots[B['neck']]); nu, nv = 132, 92; hem = sh[1] - .15; V = []
    for j in range(nv + 1):
        v = j / nv
        for i in range(nu):
            a = i / nu * 2 * np.pi; s, co = np.sin(a), np.cos(a)
            if v < .5:  # head: from the crown to jaw level
                el = np.pi / 2 - (np.pi / 2 + .62) * (v / .5); d = np.array([s * np.cos(el), np.sin(el), co * np.cos(el)]); r = max(f(d[None])[0], .088) + .011 + .006 * max(0, -co) ; q = c + d * r; jaw = q
                V.append(q)
            else:
                t = (v - .5) / .5; el = -.62; d = np.array([s * np.cos(el), np.sin(el), co * np.cos(el)]); q0 = c + d * (max(f(d[None])[0], .088) + .011 + .006 * max(0, -co)); wide = np.array([s * (abs(sh[0]) + .035), 0, nk[2] + .01 + co * (.135 if co > 0 else .125)]); w = t ** .8; q = np.array([q0[0] * (1 - w) + wide[0] * w, q0[1] * (1 - t) + (hem - .05 * max(co, 0) ** 2) * t, q0[2] * (1 - w) + wide[2] * w]); ph = a * 7 + 1.3 * np.sin(a * 2 + 1); V.append(q + np.array([s, 0, co]) * .010 * np.sin(ph) * min(1, t * 2.5) + np.array([0, .03 * (1 - t) * t, 0]))
    V = np.array(V); T = []
    for j in range(nv):
        for i in range(nu): p, q = j * nu + i, j * nu + (i + 1) % nu; T += [[p, p + nu, q], [q, p + nu, q + nu]]
    T = np.array(T); T[T < nu] = 0; T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 2] != T[:, 0])]; hy = (top - .040 + chin - .004) / 2; ry = (top - .040 - chin + .004) / 2; rx = .064; e = np.sqrt((V[:, 0] / rx) ** 2 + ((V[:, 1] - hy) / ry) ** 2); hole = (e < 1) & (V[:, 2] > c[2] + .01); edge = hole[T].any(1) & ~hole[T].all(1); ei = np.unique(T[edge]); ei = ei[hole[ei]]
    s = e[ei]; V[ei, 0] /= np.maximum(s, .2); V[ei, 1] = hy + (V[ei, 1] - hy) / np.maximum(s, .2); T = T[~hole[T].all(1)]; u, inv = np.unique(T, return_inverse=True); V = V[u]; T = inv.reshape(-1, 3); uv = np.stack([(u % nu) / nu, 1 - (u // nu) / nv], 1)
    solids = [dict(P=P0, tv=base.tv)] + list(over); V = b5.outward(V, [solids[0]], .006, .03); pr = dict(P=V, tv=T); inv, be = b5.boundary(pr); rim = np.isin(inv, np.unique(be)) & (V[:, 1] > chin - .03); dr, _ = cKDTree(V[rim]).query(V); pin = np.maximum(np.clip(1 - dr / .02, 0, 1), np.clip((V[:, 1] - c[1] + .01) / .03, 0, 1)); A, d = adj(T, len(V))
    for _ in range(4): V = np.where(rim[:, None], V, V + .5 * ((A @ V) / d - V))
    Q = drop_cloth(V, T, pin, solids, tmp, 'hijab', blender)
    # the rim turns in toward the skin, so the edge has a thickness
    n = len(Q); ri = np.where(rim)[0]; mp = -np.ones(n, int); mp[ri] = n + np.arange(len(ri)); Nn = mh.vertex_normals(Q, T); Qi = Q[ri] - Nn[ri] * .007 + (Q[ri] - [0, hy, c[2] + .06]) * np.array([.05, .05, 0]); be = be[(rim[be]).all(1)] if inv.max() + 1 == n and (inv == np.arange(n)).all() else np.array([(a, b) for a, b in be if rim[np.where(inv == a)[0][0]] and rim[np.where(inv == b)[0][0]]]); fl = {tuple(sorted(x)): t for t in T for x in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0]))}; X = []
    for a, b in be:
        if mp[a] < 0 or mp[b] < 0: continue
        t = list(fl.get((min(a, b), max(a, b)), [a, b, a])); fwd = t[(t.index(a) + 1) % 3] == b; X += [[b, a, mp[a]], [b, mp[a], mp[b]]] if fwd else [[a, b, mp[b]], [a, mp[b], mp[a]]]
    Q = np.concatenate([Q, Qi]); T = np.concatenate([T, np.array(X)]) if X else T; uv = np.concatenate([uv, uv[ri]]); t = np.clip((chin + .02 - Q[:, 1]) / .09, 0, 1)[:, None]; dd, ii = cKDTree(P0).query(Q); Wt = .4 * W0[ii].copy(); Wt[:, B['chest']] += .6; Wh = np.zeros_like(Wt); Wh[:, B['head']] = 1; S = 256; yy, xx = np.mgrid[0:S, 0:S] / S; im = (.5 + .025 * np.sin(yy * 190 + 3 * np.sin(xx * 25)) + .02 * np.random.default_rng(4).standard_normal((S, S))).astype(np.float32)
    p = b5.own('hijab', 'hat', Q, T, uv, Wh * (1 - t) + Wt * t, im); p['soft'] = True
    if (b5.normals(p)[:n] * (Q[:n] - c)).sum(1).mean() < 0: p['tv'] = p['tt'] = T[:, ::-1]
    return p


def turban6(body):
    """a tied turban: overlapping folds that rise from both ears and cross above the forehead, a small under-cloth showing in the middle"""
    m = face_marks(body); f, c = m['f'], m['c']; nu, nv = 200, 72
    def P(u, v):
        az = (u - .5) * 2 * np.pi; x = abs(az) / np.pi; lo = .34 - .46 * np.sin(np.clip(x / .52, 0, 1) * np.pi / 2) ** 1.5 - .20 * np.clip((x - .52) / .48, 0, 1); el = lo + (np.pi / 2 - lo) * v; d = np.array([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)]); r = f(d[None])[0]
        full = .010 + .020 * np.sin(np.pi * min(v * .9 + .12, 1)) ** .7 + .034 * v ** 2; side = .004 * np.sin(np.pi * np.clip(x * 1.25, 0, 1)); q = v + .40 * np.clip(x / .5, 0, 1) - (.12 * np.clip((x - .5) / .5, 0, 1)) + (.02 if az > 0 else 0); k = 6.5; ph = (q * k) % 1.0; step = .0060 * (1 - ph) ** 1.0 + .003 * np.sin(np.pi * ph); cap = np.clip(1 - (v - .78) / .2, 0, 1); under_ = np.clip((.17 - q) / .03, 0, 1)
        return c + d * (r + (full + side) * (1 - .75 * under_) + step * cap * (1 - under_) - .004)
    Q, T, uv = b5.grid(P, nu, nv); S = 256; im = np.full((S, S), .5, np.float32) + .02 * np.random.default_rng(3).standard_normal((S, S)).astype(np.float32); p = b5.own('turban', 'hat', Q, T, uv, b5.rigid(len(Q), 'head'), im); p['soft'] = True
    if (mh.vertex_normals(Q, T) * (Q - c)).sum(1).mean() < 0: p['tv'] = p['tt'] = T[:, ::-1]
    return p


def beard6(body, head, length):
    """a beard as a thin shell over jaw, chin and upper lip that thins out at its border"""
    m = face_marks(body); P, N = head['P'], b5.normals(head); c, nose, chin = m['c'], m['nose'], m['chin']; my = m['mouth'][1]; x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; zf = nose[2]
    line = my + .024 + np.clip((x - .025) / .045, 0, 1) ** 1.8 * .056  # upper border climbs from the moustache to the sideburns
    a = np.clip((line - y) / .026, 0, 1) * np.clip((y - (chin - .035)) / .02, 0, 1) * np.clip((z - (c[2] - .012)) / .012, 0, 1); lips = ((x / .027) ** 2 + ((y - my) / .0078) ** 2) < 1; a = np.where(lips, 0, a); a[(z < zf - .03) & (y < chin - .01)] *= .6
    t = head['tv'][(a[head['tv']] > .02).any(1)]; u, inv = np.unique(t, return_inverse=True); t = inv.reshape(-1, 3); Q = P[u] + N[u] * (.002 + length * a[u] ** 1.5 * np.clip((my + .02 - y[u]) / .05, .25, 1))[:, None] + np.array([0, -1, .2]) * (length * .9 * a[u] * np.clip((chin + .03 - y[u]) / .03, 0, 1))[:, None]; uv = np.stack([np.arctan2(P[u, 0], P[u, 2] - c[2]) / 2.6 * .5 + .5, (P[u, 1] - chin + .05) / .16], 1); S = 128; g = np.random.default_rng(8).random((S // 8, S)); im = np.asarray(Image.fromarray(g.astype(np.float32), 'F').resize((S, S), Image.BICUBIC)) * .5 + .25
    p = b5.own('beard', 'hair', Q, t, uv, head['W'][u], im.astype(np.float32)); p['mode'] = 'hair'; p['edge'] = np.clip(a[u] * 1.1, 0, 1) * min(1, .45 + length * 30); p['tex'] = dict(img=np.dstack([im, im, im, np.ones_like(im)]).astype(np.float32), raw=True); return p


def tote(body):
    """a cloth bag carried in the left hand"""
    J = lambda n: body.to_m(body.v[body.base.joints[n]].mean(0)); k = J('finger3-2.L____head'); w, h, d = .17, .34, .045; top = k[1] - .13
    def f(u, v): a = u * 2 * np.pi; s = np.sin(a); co = np.cos(a); e = .5; z = np.sign(s) * abs(s) ** e * w; x = np.sign(co) * abs(co) ** e * (.012 + d * np.sin(np.pi * min(v * .55 + .42, 1)) * (1 if v < .97 else .3)); return np.array([k[0] + x + .012, top - v * h + .008 * np.sin(a * 2) * (1 - v), k[2] + z * (.92 + .08 * v)])
    Q, T, uv = b5.grid(f, 22, 10); im = np.full((64, 64), .55, np.float32); im[::4] *= .94; im[:, ::4] *= .94; out = [b5.own('tote', 'tote', Q, T, uv, b5.rigid(len(Q), 'handL'), im)]
    for sg in (1, -1):
        pts = np.array([[k[0] + sg * .014, top + .01, k[2] - .075], [k[0] + sg * .010, top + .08, k[2] - .035], [k[0], k[1] - .006, k[2]], [k[0] + sg * .010, top + .08, k[2] + .035], [k[0] + sg * .014, top + .01, k[2] + .075]]); V = np.array([q + [0, 0, o] for q in pts for o in (-.010, .010)]); t = np.array([x for i in range(4) for x in ([2 * i, 2 * i + 1, 2 * i + 2], [2 * i + 1, 2 * i + 3, 2 * i + 2])]); out.append(b5.own('tote', 'tote', np.concatenate([V, V + [1e-3, 0, 0]]), np.concatenate([t, t[:, ::-1] + len(V)]), np.tile(np.stack([np.repeat(np.linspace(0, 1, 5), 2), np.tile([0, 1], 5)], 1), (2, 1)), b5.rigid(2 * len(V), 'handL'), im))
    return out


def headphones(body):
    m = face_marks(body); f, c = m['f'], m['c']; ear = c + [0, -.012, -.004]; P = body.to_m(body.v[:body.base.nbody]); hd = P[body.W[:body.base.nbody, B['head']] > .6]; ex = np.abs(hd[np.abs(hd[:, 1] - ear[1]) < .03][:, 0]).max(); im = np.full((16, 16, 3), .035, np.float32); out = []
    def band(u, v): a = (u - .5) * np.pi * 1.06; b = v * 2 * np.pi; d = np.array([np.sin(a), np.cos(a), 0]); r = max(f(np.array([[d[0], max(d[1], .05), -.1]]))[0] + .022, 0); r = r * np.cos(a) ** 2 + (ex + .012) * np.sin(a) ** 2; q = ear + np.array([0, .012, -.012]) + d * r; return q + d * .004 * np.cos(b) + np.array([0, 0, .011 * np.sin(b)])
    Q, T, uv = b5.grid(band, 20, 6); out.append((Q, T, uv))
    for sg in (1, -1):
        def cup(u, v): a = u * 2 * np.pi; r, x = [(0, .030), (.026, .029), (.034, .020), (.036, .004), (.030, -.004), (.018, -.006)][int(round(v * 5))]; return ear + np.array([sg * (ex + x - .006), r * 1.15 * np.cos(a), r * np.sin(a)])
        out.append(b5.grid(cup, 14, 5))
    r = []
    for Q, T, uv in out:
        if (mh.vertex_normals(Q, T) * (Q - (ear if len(r) == 0 else Q.mean(0)))).sum(1).mean() < 0: T = T[:, ::-1]
        r.append(b5.own('phones', 'phones', Q, T, uv, b5.rigid(len(Q), 'head'), im))
    return r
