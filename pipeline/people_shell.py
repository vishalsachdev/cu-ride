"""Garments built as offset shells of the fitted body mesh: hoodie, cardigan, puffer vest, coats, hijab, turban, beanie, long sleeves, backpack, phone.
No source assets: all geometry is derived from the CC0 MakeHuman body itself plus procedural offsets (folds, quilting, hems)."""
import numpy as np
import people_build as pb
import people_mh as mh

B = pb.BI
ARMS = ['clavL', 'uarmL', 'farmL', 'clavR', 'uarmR', 'farmR']
TORSO = ['spine', 'chest', 'pelvis']
LEGS = ['thighL', 'thighR', 'shinL', 'shinR']


def _dom(body):
    return body.W[:body.base.nbody].argmax(1)


def shell(M, body, bones, name, region, placket=False, off=0.012, y_min=None, y_max=None, cuff=0.0, off_fn=None, grey=0.5, extra_mask=None, fold=0.0, ridge=None, skirt=None):
    base = body.base; nv = base.nbody
    P = body.to_m(body.v[:nv]); N = mh.vertex_normals(P, base.tv); dom = _dom(body)
    mask = np.isin(dom, [B[b] for b in bones])
    if cuff:  # sleeves stop short of the wrist: keep forearm vertices by distance along elbow->wrist
        for s in 'LR':
            e = body.to_m(body.pivots[B['farm' + s]]); w = body.to_m(body.pivots[B['hand' + s]]); ax = w - e; L = np.linalg.norm(ax); ax /= L
            t = ((P - e) @ ax) / L; sel = dom == B['farm' + s]; mask &= ~(sel & (t > 1 - cuff / L))
    if extra_mask is not None: mask &= extra_mask(P, N, dom)
    below = np.zeros(nv, bool) if y_min is None else P[:, 1] < y_min  # the hem is a clean level line: vertices below it are flattened onto it, not dropped
    above = np.zeros(nv, bool) if y_max is None else P[:, 1] > y_max
    Q = P.copy(); o = np.full(nv, off)
    if off_fn is not None: o = o + off_fn(P, N, dom)
    if ridge is not None: o = o + ridge * np.cos(P[:, 1] * 2 * np.pi / 0.075)  # quilting baffles
    Q = P + N * o[:, None]
    if skirt is not None:  # coat flare below the crotch: push outward from the body axis, more towards the hem
        hip, hem, amt = skirt; f = np.clip((hip - P[:, 1]) / max(hip - hem, 1e-3), 0, 1) ** 1.2
        zc = P[dom == B['pelvis'], 2].mean() if (dom == B['pelvis']).any() else 0
        r = np.stack([P[:, 0], P[:, 2] - zc], 1); rn = r / np.maximum(np.linalg.norm(r, axis=1, keepdims=True), 1e-4)
        Q[:, 0] += rn[:, 0] * amt * f; Q[:, 2] += rn[:, 1] * amt * f
    if y_min is not None: Q[below, 1] = y_min + 0.012 * np.cos(np.arctan2(P[below, 0], P[below, 2]) * 2)
    if y_max is not None: Q[above, 1] = y_max
    tv = base.tv; keep = mask[tv].all(1) & ~below[tv].all(1) & ~above[tv].all(1)
    Nq = mh.vertex_normals(Q, tv)
    # tiny fold noise in the baked normal: strong near elbow and waist
    if fold:
        rng = np.random.default_rng(7); Nq = Nq + (rng.standard_normal(Nq.shape) * fold); Nq /= np.linalg.norm(Nq, axis=1, keepdims=True)
    C = np.full((nv, 3), grey)
    if placket:  # centre-front opening with buttons or zip, a darker line plus bright dots
        fr = (np.abs(P[:, 0]) < 0.011) & (P[:, 2] > 0) & mask; C[fr] = 0.12
        edge = (np.abs(np.abs(P[:, 0]) - 0.03) < 0.012) & (P[:, 2] > 0) & mask; C[edge] = 0.62  # lighter lapel or facing beside the opening
        btn = (np.abs(np.abs(P[:, 0]) - 0.03) < 0.015) & (P[:, 2] > 0) & mask & (np.abs(((P[:, 1] - 0.9) % 0.12)) < 0.02); C[btn] = 0.95
    M['parts'].append(dict(P=Q, N=Nq, C=C, R=np.full(nv, region, np.int32), AO=np.ones(nv), W=body.W[:nv].copy(), T=tv[keep], name=name))
    return M['parts'][-1]


def head_dims(body):
    P = body.to_m(body.v[:body.base.nbody]); dom = _dom(body); hs = P[dom == B['head']]
    hp = body.to_m(body.pivots[B['head']]); top = hs[:, 1].max(); chin = hs[:, 1].min()
    eye = body.to_m(body.base.joint(body.v, 'eye.L____head'))[1] if False else top - 0.115
    return hp, top, chin, eye


def beanie(M, body, name='beanie', off=0.012):
    hp, top, chin, eye = head_dims(body); brow = top - 0.085
    def m(P, N, dom): return (P[:, 1] > brow) & ~((P[:, 2] > hp[2] + 0.02) & (P[:, 1] < top - 0.045))
    p = shell(M, body, ['head'], name, pb.REG['hat'], off=off, extra_mask=m, off_fn=lambda P, N, d: 0.012 * np.exp(-((P[:, 1] - brow) / 0.015) ** 2))
    return p


def hijab(M, body, name='hijab', off=0.016):
    hp, top, chin, eye = head_dims(body)
    def m(P, N, dom):
        face = (P[:, 2] > hp[2] + 0.01) & (np.abs(P[:, 0]) < 0.068) & (P[:, 1] < top - 0.045) & (P[:, 1] > chin - 0.005)
        return ~face
    cl = body.to_m(body.pivots[B['clavL']])[1]
    def o(P, N, dom): return 0.012 * np.clip((hp[1] - P[:, 1]) / 0.2, 0, 1) + 0.02 * np.exp(-((P[:, 1] - (cl - 0.02)) / 0.07) ** 2)
    return shell(M, body, ['head', 'neck', 'chest', 'clavL', 'clavR'], name, pb.REG['hat'], off=off, y_min=cl - 0.17, extra_mask=m, off_fn=o)


def turban(M, body, name='turban'):
    hp, top, chin, eye = head_dims(body); brow = top - 0.095
    def m(P, N, dom): return (P[:, 1] > brow) & ~((P[:, 2] > hp[2] + 0.04) & (P[:, 1] < top - 0.065))
    def o(P, N, dom):
        t = np.clip((P[:, 1] - brow) / (top - brow), 0, 1)
        return 0.022 + 0.05 * np.sin(np.pi * np.clip(t * 1.05, 0, 1)) ** 0.8 + 0.01 * np.sin(P[:, 1] * 140 + np.arctan2(P[:, 0], P[:, 2] - hp[2]) * 3)
    return shell(M, body, ['head'], name, pb.REG['hat'], off=0.01, extra_mask=m, off_fn=o)


def backpack(M, body, name='pack', w=0.30, h=0.44, d=0.13):
    P = body.to_m(body.v[:body.base.nbody]); dom = _dom(body)
    ch = P[dom == B['chest']]; back_z = ch[:, 2].min(); cy = body.to_m(body.pivots[B['chest']])[1] - 0.04
    n = 14; u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, n)); pts = []; tri = []
    def rbox(a, b):  # superellipse
        return np.sign(a) * np.abs(a) ** 0.55
    # back panel, front panel and rim as a single rounded box surface: (u,v) grid on 6 faces would be long; use a lofted superellipsoid
    th = np.linspace(0, 2 * np.pi, 24, endpoint=False); ph = np.linspace(-np.pi / 2, np.pi / 2, 14)
    X, Y, Z = [], [], []
    for p_ in ph:
        for t_ in th:
            cx, cz = np.cos(t_), np.sin(t_)
            sx = np.sign(cx) * abs(cx) ** 0.35; sz = np.sign(cz) * abs(cz) ** 0.35; r = np.cos(p_) ** 0.4
            X.append(sx * r * w / 2); Z.append(sz * r * d / 2); Y.append(np.sin(p_) * h / 2)
    V = np.stack([X, Y, Z], 1); V[:, 2] += back_z + 0.012 - d / 2; V[:, 1] += cy
    nth, nph = len(th), len(ph); T = []
    for i in range(nph - 1):
        for j in range(nth):
            a = i * nth + j; b = i * nth + (j + 1) % nth; c = (i + 1) * nth + j; e = (i + 1) * nth + (j + 1) % nth
            T += [[a, c, b], [b, c, e]]
    T = np.array(T); N = mh.vertex_normals(V, T)
    # straps: two strips of the torso shell near x = +-0.085
    Wt = np.zeros((len(V), len(pb.BONES))); Wt[:, B['chest']] = 1.0
    M['parts'].append(dict(P=V, N=N, C=np.full((len(V), 3), 0.5), R=np.full(len(V), pb.REG['pack'], np.int32), AO=np.ones(len(V)), W=Wt, T=T, name=name))
    base = body.base; nv = base.nbody; Pb = body.to_m(body.v[:nv]); Nb = mh.vertex_normals(Pb, base.tv)
    strap = (np.abs(np.abs(Pb[:, 0]) - 0.085) < 0.014) & np.isin(dom, [B['chest'], B['clavL'], B['clavR'], B['spine']]) & (Pb[:, 1] < cy + h / 2 + 0.1) & (Pb[:, 1] > cy - 0.12)
    Q = Pb + Nb * 0.03; keep = strap[base.tv].all(1)
    M['parts'].append(dict(P=Q, N=mh.vertex_normals(Q, base.tv), C=np.full((nv, 3), 0.45), R=np.full(nv, pb.REG['pack'], np.int32), AO=np.ones(nv), W=body.W[:nv].copy(), T=base.tv[keep], name=name + '_strap'))


def phone(M, body, name='phone'):
    hp = body.to_m(body.pivots[B['handR']]); fl = body.to_m(body.pivots[B['fingR']])
    c = (hp + fl) / 2 + np.array([0, 0.0, 0.0]); w, h, d = 0.036, 0.075, 0.004
    cube = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float) * np.array([w, h, d]); V = cube + c
    T = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
    Wt = np.zeros((8, len(pb.BONES))); Wt[:, B['handR']] = 1.0
    M['parts'].append(dict(P=V, N=mh.vertex_normals(V, T), C=np.full((8, 3), 0.1), R=np.full(8, pb.REG['phone'], np.int32), AO=np.ones(8), W=Wt, T=T, name=name))
