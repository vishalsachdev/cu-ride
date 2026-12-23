"""Builds one pedestrian archetype from CC0 MakeHuman data: body shape from macro sliders, clothes / hair / shoes / eyes fitted to it,
colours and fold normals baked into vertices, 23-bone skin weights. Output is plain numpy arrays (see people_export.py for the file).
Run with `python -I`; inputs (raw/people_src) are untrusted data and are only parsed.
"""
import os
import numpy as np
from PIL import Image
import people_mh as mh

# 23 simplified bones: name, parent, source rig bone whose head is the pivot
BONES = [
    ('pelvis', -1, 'root'), ('spine', 0, 'spine04'), ('chest', 1, 'spine02'), ('neck', 2, 'neck01'), ('head', 3, 'head'),
    ('clavL', 2, 'clavicle.L'), ('uarmL', 5, 'upperarm01.L'), ('farmL', 6, 'lowerarm01.L'), ('handL', 7, 'wrist.L'),
    ('clavR', 2, 'clavicle.R'), ('uarmR', 9, 'upperarm01.R'), ('farmR', 10, 'lowerarm01.R'), ('handR', 11, 'wrist.R'),
    ('thighL', 0, 'upperleg01.L'), ('shinL', 13, 'lowerleg01.L'), ('footL', 14, 'foot.L'), ('toeL', 15, 'toe1-1.L'),
    ('thighR', 0, 'upperleg01.R'), ('shinR', 17, 'lowerleg01.R'), ('footR', 18, 'foot.R'), ('toeR', 19, 'toe1-1.R'),
    ('fingL', 8, 'finger3-1.L'), ('fingR', 12, 'finger3-1.R'),
]
BI = {b[0]: i for i, b in enumerate(BONES)}
REG = dict(skin=0, hair=1, top=2, bottom=3, shoe=4, outer=5, pack=6, eyew=7, iris=8, brow=9, hat=10, phone=11)


def simp_bone(name):
    s = name.split('.')
    base, side = s[0], (s[1] if len(s) > 1 else '')
    if base in ('root',) or base.startswith('pelvis'): return 'pelvis'
    if base == 'spine05': return 'pelvis'
    if base in ('spine03', 'spine04'): return 'spine'
    if base in ('spine01', 'spine02') or base.startswith('breast'): return 'chest'
    if base.startswith('neck'): return 'neck'
    if base.startswith('clavicle') or base.startswith('shoulder'): return 'clav' + side
    if base.startswith('upperarm'): return 'uarm' + side
    if base.startswith('lowerarm'): return 'farm' + side
    if base == 'wrist' or base.startswith('metacarpal1') or base.startswith('finger1'): return 'hand' + side
    if base.startswith('metacarpal') or base.startswith('finger'): return 'fing' + side
    if base.startswith('upperleg'): return 'thigh' + side
    if base.startswith('lowerleg'): return 'shin' + side
    if base == 'foot': return 'foot' + side
    if base.startswith('toe'): return 'toe' + side
    return 'head'  # head, jaw, eyes, face muscles, tongue, special*


_img = {}


def img(path):
    if path not in _img:
        _img[path] = np.asarray(Image.open(path).convert('RGBA'), np.float32) / 255.0
    return _img[path]


def sample(im, uv):
    h, w = im.shape[:2]
    x = np.clip(uv[:, 0] % 1.0 * w - 0.5, 0, w - 1.001); y = np.clip((1 - uv[:, 1]) % 1.0 * h - 0.5, 0, h - 1.001)
    x0 = x.astype(int); y0 = y.astype(int); fx = (x - x0)[:, None]; fy = (y - y0)[:, None]
    return (im[y0, x0] * (1 - fx) * (1 - fy) + im[y0, x0 + 1] * fx * (1 - fy) + im[y0 + 1, x0] * (1 - fx) * fy + im[y0 + 1, x0 + 1] * fx * fy)


def vert_uv_colour(nv, tv, tt, uvs, im):
    """average of the texture colour at every UV corner that a vertex has"""
    acc = np.zeros((nv, 4)); cnt = np.zeros(nv)
    for k in range(3):
        c = sample(im, uvs[tt[:, k]]); np.add.at(acc, tv[:, k], c); np.add.at(cnt, tv[:, k], 1)
    cnt[cnt == 0] = 1
    return acc / cnt[:, None]


def tangent_normals(P, N, tv, tt, uvs, nmap, strength=1.0):
    """perturb vertex normals by a tangent-space normal map sampled at the vertex UVs"""
    T = np.zeros_like(P); B = np.zeros_like(P); acc = np.zeros((len(P), 3))
    e1 = P[tv[:, 1]] - P[tv[:, 0]]; e2 = P[tv[:, 2]] - P[tv[:, 0]]
    d1 = uvs[tt[:, 1]] - uvs[tt[:, 0]]; d2 = uvs[tt[:, 2]] - uvs[tt[:, 0]]
    r = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]; r[np.abs(r) < 1e-12] = 1e-12
    t = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / r[:, None]; b = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) / r[:, None]
    for k in range(3): np.add.at(T, tv[:, k], t); np.add.at(B, tv[:, k], b)
    T = T - N * (T * N).sum(1, keepdims=True); T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-9)
    B = np.cross(N, T)
    cn = vert_uv_colour(len(P), tv, tt, uvs, nmap)[:, :3] * 2 - 1
    cn[:, :2] *= strength
    out = T * cn[:, 0:1] + B * cn[:, 1:2] + N * np.maximum(cn[:, 2:3], 0.2)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)


class Body:
    def __init__(self, base, spec):
        self.base = base; self.spec = spec
        m = spec['macro']
        self.v = mh.morph(base.v0, mh.macro_weights(m['gender'], m['age'], m['muscle'], m['weight'], m['height'], m.get('prop', 0.5), tuple(m['race'])))
        for rel, w in spec.get('extra', []): self.v = mh.morph(self.v, [(rel, w)])
        # weights: base rig -> 23 bones, (n, 23)
        W = np.zeros((len(self.v), len(BONES)))
        for bname, lst in base.weights.items():
            j = BI[simp_bone(bname)]
            for vi, w in lst: W[vi, j] += w
        self.W = W
        self.pivots = np.array([base.joint(self.v, base.bones[b[2]]['head']) for b in BONES]) if False else np.array([self.v[base.joints[base.bones[b[2]]['head']]].mean(0) for b in BONES])
        self.foot_y = self.v[:base.nbody, 1].min()
        self.relax_hands()

    def relax_hands(self, curl=0.95, squeeze=0.78):
        # the rest pose has flat, spread hands. Bring the fingers together and curl them toward the palm, so a hanging hand reads relaxed
        nb = self.base.nbody; hs = BI['handL'], BI['handR']; fs = BI['fingL'], BI['fingR']
        for side in range(2):
            H = self.pivots[hs[side]]; K = self.pivots[fs[side]]; d = K - H; d /= np.linalg.norm(d)
            w = self.W[:nb, hs[side]] + self.W[:nb, fs[side]]
            r = self.v[:nb] - K; al = r @ d; idx = np.where((w > 0.5) & (al > -0.12))[0]
            if not len(idx): continue
            n = np.array([0., -1., 0.]); n -= d * (n @ d); n /= np.linalg.norm(n); k = np.cross(d, n); k /= np.linalg.norm(k)
            L = max(al[idx].max(), 1e-3); v = self.v[:nb].copy()
            for i in idx:
                t = np.clip(al[i] / L, 0, 1); rr = v[i] - K; par = (rr @ d) * d; perp = rr - par; perp_n = perp - (perp @ n) * n
                rr = par + perp - perp_n * (1 - squeeze) * t
                ang = curl * t ** 0.8; ca, sa = np.cos(ang), np.sin(ang)
                for sg in (1, -1):
                    kk = sg * k; q = rr * ca + np.cross(kk, rr) * sa + kk * (kk @ rr) * (1 - ca)
                    if ((q - rr) @ n) > 0: break
                v[i] = K + q
            self.v[:nb] = v

    def to_m(self, p):  # decimetre -> metre, feet on the ground
        q = p * 0.1; q = q.copy(); q[..., 1] -= self.foot_y * 0.1; return q


def part_weights(body, cl, P_unused=None):
    """bone weights (n,23) of a proxy vertex from the three base vertices it is bound to"""
    if cl.mhw is not None:
        W = np.zeros((len(cl.obj['v']), len(BONES)))
        for bname, lst in cl.mhw.items():
            j = BI[simp_bone(bname)]
            for vi, w in lst: W[vi, j] += w
        s = W.sum(1)
        if (s > 0).mean() > 0.95: return W
    return (body.W[cl.bind] * cl.bw[:, :, None]).sum(1)


def top4(W):
    idx = np.argsort(-W, axis=1)[:, :4]; w = np.take_along_axis(W, idx, 1); s = w.sum(1, keepdims=True); s[s == 0] = 1
    return idx.astype(np.uint8), (w / s)


def classify_components(body, cl, P, outer=False, split_y=None):
    """garment parts by connected piece: legs-dominated -> bottom; of the rest the widest piece is the jacket (outer) when outer=True"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    nv = len(P); T = cl.tv
    r = np.concatenate([T[:, 0], T[:, 1], T[:, 2]]); c = np.concatenate([T[:, 1], T[:, 2], T[:, 0]])
    n, lab = connected_components(coo_matrix((np.ones(len(r)), (r, c)), shape=(nv, nv)), directed=False)
    W = part_weights(body, cl); dom = W.argmax(1); legs = [BI[x] for x in ('thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR')]
    reg = np.full(nv, REG['top'], np.int32); tops = []
    for k in range(n):
        sel = lab == k
        if sel.sum() < 4: continue
        if np.ptp(P[sel, 1]) > 0.8:  # shirt and trousers modelled as one piece: split at the waist
            wy = body.to_m(body.pivots[BI['pelvis']])[1] + 0.02
            reg[sel & ((P[:, 1] < wy) | np.isin(dom, legs))] = REG['bottom']; tops.append((1e9, k)) if False else None
        elif np.isin(dom[sel], legs).mean() > 0.5: reg[sel] = REG['bottom']
        else: tops.append((np.ptp(P[sel, 0]) * np.ptp(P[sel, 2]) * np.ptp(P[sel, 1]), k))
    tops.sort(reverse=True)
    if outer and tops: reg[lab == tops[0][1]] = REG['outer']
    return reg


def classify_garment(body, cl, P):
    """top / bottom per vertex: leg-dominated or below the hip joint -> bottom"""
    W = part_weights(body, cl); dom = W.argmax(1); hipy = body.to_m(body.pivots[BI['thighL']])[1]
    leg = np.isin(dom, [BI[n] for n in ('thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR')])
    return np.where(leg, REG['bottom'], REG['top'])


def used_pts(p):
    return p['P'][np.unique(p['T'].ravel())]


def _lum_norm(c):
    l = (c[:, 0] * 0.3 + c[:, 1] * 0.59 + c[:, 2] * 0.11)
    return l / max(np.mean(l), 1e-3) * 0.5


def add_proxy(M, body, folder, name, region, tint=True, use_diffuse=True, normal=True, cull_alpha=0.0, ao=True, region_fn=None, flatten=None):
    """fit one MakeHuman proxy to the body and append it to mesh dict M"""
    cl = mh.Clothes(folder, name); base = body.base
    P = body.to_m(cl.fit(base.v0, body.v)); tv, tt, uvs = cl.tv, cl.tt, cl.uv
    N = mh.vertex_normals(P, tv)
    mpath = os.path.join(cl.path, cl.mhclo['files'].get('material') or [f for f in os.listdir(cl.path) if f.endswith('.mhmat')][0])
    tex = {}
    for ln in open(mpath).read().split('\n'):
        p = ln.split()
        if len(p) == 2 and p[0] in ('diffuseTexture', 'normalmapTexture', 'aomapTexture'): tex[p[0]] = os.path.join(os.path.dirname(mpath), p[1])
    nv = len(P)
    col = np.ones((nv, 4)) * 0.5
    if use_diffuse and 'diffuseTexture' in tex and os.path.exists(tex['diffuseTexture']):
        col = vert_uv_colour(nv, tv, tt, uvs, img(tex['diffuseTexture']))
    if normal and 'normalmapTexture' in tex and os.path.exists(tex['normalmapTexture']):
        N = tangent_normals(P, N, tv, tt, uvs, img(tex['normalmapTexture']), 0.8)
    aov = np.ones(nv)
    if ao and 'aomapTexture' in tex and os.path.exists(tex['aomapTexture']):
        aov = np.clip(vert_uv_colour(nv, tv, tt, uvs, img(tex['aomapTexture']))[:, 0], 0.55, 1.0)
    rgba = col.copy()
    if tint:
        grey = _lum_norm(col[:, :3]); rgba[:, :3] = np.clip(grey, 0, 1)[:, None]
    if tint and region == REG['hair']:
        # one colour with soft variation: smooth the strand texture over the mesh, keep a quarter of its contrast, darker toward the roots and the neck
        import scipy.sparse as sp
        e = np.concatenate([tv[:, [0, 1]], tv[:, [1, 2]], tv[:, [2, 0]]]); A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(nv, nv)); A = ((A + A.T) > 0).astype(float).tocsr(); deg = np.maximum(np.asarray(A.sum(1)).ravel(), 1)
        g = rgba[:, 0].copy(); aa = aov.copy()
        for _ in range(6): g = 0.5 * g + 0.5 * (A @ g) / deg; aa = 0.5 * aa + 0.5 * (A @ aa) / deg
        yy = P[:, 1]; low = np.clip((yy.max() - yy) / max(yy.max() - yy.min(), 1e-3), 0, 1)
        g = 0.5 + (g - 0.5) * 0.3; g = g * (1.0 - 0.28 * low ** 1.5)
        rgba[:, :3] = np.clip(g, 0.2, 0.8)[:, None]; aov = np.clip(aa, 0.7, 1.0)
    keep = np.ones(len(tv), bool)
    if cull_alpha > 0:
        a = col[:, 3] if 'diffuseTexture' in tex else np.ones(nv)
        # alpha lives in the diffuse png for hair and brows
        keep = a[tv].max(1) >= cull_alpha
    reg = np.full(nv, region, np.int32)
    if region_fn is not None: reg = region_fn(body, cl, P)
    W = part_weights(body, cl)
    if flatten: P, N = flatten(P, N, W)
    M['parts'].append(dict(P=P, N=N, C=rgba[:, :3], R=reg, AO=aov, W=W, T=tv[keep], name=name))
    return cl


def _keep_region(p, regs):
    keep = np.isin(p['R'], [REG[r] for r in regs])[p['T']].all(1); p['T'] = p['T'][keep]


def _shorts(p, body, knee_frac):
    """cut the trouser legs above the knee: drop bottom-region triangles whose vertices all lie below the cut"""
    ky = body.to_m(body.pivots[BI['shinL']])[1] + knee_frac
    bot = p['R'] == REG['bottom']; low = (p['P'][:, 1] < ky) & bot
    p['T'] = p['T'][~low[p['T']].any(1)]


def assemble(base, spec):
    body = Body(base, spec); M = dict(parts=[], body=body)
    # garments first so their delete lists hide the skin beneath
    hide = []
    for g in spec['parts']:
        kind = g['kind']
        if kind == 'garment':
            outer = g.get('outer', False)
            cl = add_proxy(M, body, g['folder'], g['name'], REG['top'], tint=True, use_diffuse=g.get('diffuse', True), region_fn=lambda b, c, P, o=outer: classify_components(b, c, P, outer=o))
            if not g.get('shorts'): hide.append(cl.delete)
            if g.get('only'): _keep_region(M['parts'][-1], g['only'])
            if g.get('shorts'): _shorts(M['parts'][-1], body, g['shorts'])
        elif kind == 'shoes':
            cl = add_proxy(M, body, 'clothes', g['name'], REG['shoe'], tint=False, use_diffuse=True)
            hide.append(cl.delete)
        elif kind == 'hair':
            add_proxy(M, body, 'hair', g['name'], REG['hair'], tint=True, normal=False, cull_alpha=0.35)
        elif kind == 'hat':
            add_proxy(M, body, 'clothes', g['name'], REG['hat'], tint=True, normal=False)
        elif kind == 'call':
            pass
    # shells and props from the spec (callables taking (M, body)); they also cover skin
    for fn in spec.get('shells', []): fn(M, body)
    spec = dict(spec); spec['cover'] = [p['name'] for p in M['parts'] if p.get('cover', True) and p['name'] not in ('pack', 'pack_strap', 'phone', 'beanie_x') and not p['name'].startswith(('short', 'bob', 'long', 'afro', 'braid', 'ponytail', 'shoes', 'fedora', 'eyebrow', 'low-poly'))]
    # skin
    hid = np.zeros(body.base.nbody + 10, bool)
    for d in hide:
        d = d[d < len(hid)]; hid[d] = True
    tv = base.tv
    P = body.to_m(body.v[:base.nbody])
    # also hide skin lying under any garment surface (thin cloth over thighs, collars): within 2 cm of a garment vertex
    from scipy.spatial import cKDTree
    gp = [used_pts(p) for p in M['parts'] if p['name'] in spec.get('cover', [])]
    if gp:
        dist, _ = cKDTree(np.concatenate(gp)).query(P); hid[:base.nbody] |= dist < 0.02
    vis = ~hid[tv].any(1)
    skin_img = os.path.join(mh.A, 'skins', spec['skin'][0], spec['skin'][1])
    nv = base.nbody
    N = mh.vertex_normals(P, tv)
    C = vert_uv_colour(nv, tv, base.tt, base.uv, img(skin_img))[:, :3]
    M['parts'].insert(0, dict(P=P, N=N, C=C, R=np.full(nv, REG['skin'], np.int32), AO=np.ones(nv), W=body.W[:nv], T=tv[vis], name='skin'))
    # eyes and brows
    ecl = add_proxy(M, body, 'eyes', 'high-poly' if False else 'low-poly', REG['iris'], tint=False, normal=False, use_diffuse=False)
    p = M['parts'][-1]; eimg = os.path.join(mh.A, 'eyes', 'materials', spec.get('eye', 'brown') + '_eye.png')
    ec = vert_uv_colour(len(p['P']), ecl.tv, ecl.tt, ecl.uv, img(eimg))[:, :3]; lum = ec @ np.array([0.3, 0.59, 0.11])
    iris = np.array({'brown': (0.22, 0.12, 0.06), 'bluegreen': (0.2, 0.3, 0.3), 'green': (0.2, 0.28, 0.12)}.get(spec.get('eye', 'brown'), (0.22, 0.12, 0.06)))
    p['C'] = np.where((lum > 0.55)[:, None], np.array([0.88, 0.86, 0.84]), np.where((lum < 0.12)[:, None], np.array([0.02, 0.02, 0.02]), iris))
    add_proxy(M, body, 'eyebrows', spec.get('brow', 'eyebrow001'), REG['brow'], tint=True, normal=False, cull_alpha=0.3)
    return M


def merge(M):
    """concatenate parts into one indexed mesh (drops unused vertices)"""
    P, N, C, R, AO, W, T = [], [], [], [], [], [], []; off = 0
    for p in M['parts']:
        used = np.zeros(len(p['P']), bool); used[p['T'].ravel()] = True
        remap = -np.ones(len(p['P']), np.int64); remap[used] = np.arange(used.sum())
        P.append(p['P'][used]); N.append(p['N'][used]); C.append(p['C'][used]); R.append(p['R'][used]); AO.append(p['AO'][used]); W.append(p['W'][used]); T.append(remap[p['T']] + off); off += used.sum()
    return dict(P=np.concatenate(P), N=np.concatenate(N), C=np.concatenate(C), R=np.concatenate(R), AO=np.concatenate(AO), W=np.concatenate(W), T=np.concatenate(T))
