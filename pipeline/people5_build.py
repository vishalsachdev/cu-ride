"""Pedestrian bodies, round five: textured clothes. One archetype = MakeHuman body (CC0) + real garments, shoes and hair from the CC0 and CC BY community packs
(see public/models/people/SOURCES.md), fitted to the body, layered without poke-through, and baked into one 1024 px colour atlas and one 512 px normal atlas.
Inputs (raw/people_src, raw/people5_src) are untrusted data and are only parsed as numbers, text and pictures. Run with `python -I`.
Cloth and hair are stored as a grey detail value (mean 0.5) that the game multiplies by the wearer's colour; skin, eyes and shoes keep their colour. Atlas alpha = hair cut-out.
"""
import os, glob, re, json
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter
import people_mh as mh, people_build as pb

R5 = os.path.join(mh.HERE, '..', 'raw', 'people5_src')
T5 = os.path.join(R5, 'mhrepo', 'makehuman', 'data', 'targets')
B = pb.BI
REG = dict(skin=0, hair=1, top=2, bottom=3, shoe=4, outer=5, pack=6, eyew=7, iris=8, brow=9, hat=10, phone=11, helmet=12, glasses=13, cup=14, beanie=15, scarf=16)
AT = 1024
_tc = {}


def target5(rel):
    if rel not in _tc:
        a = np.array([[float(x) for x in l.split()[:4]] for l in open(os.path.join(T5, rel + '.target')) if l.strip() and not l.startswith('#')]).reshape(-1, 4)
        _tc[rel] = (a[:, 0].astype(int), a[:, 1:])
    return _tc[rel]


def rot(axis, a):
    x, y, z = axis / np.linalg.norm(axis); c, s = np.cos(a), np.sin(a); C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


class Body(pb.Body):
    def __init__(self, base, spec):
        self.face = spec.get('face', {}); super().__init__(base, spec)

    def relax_hands(self):
        """face shape first (small target weights, so no two bodies share a face), then a hanging hand: every finger bends at its own three joints, more toward the little finger, thumb beside the index finger"""
        for rel, w in self.face.items():
            for r in ([rel.replace('*', 'l'), rel.replace('*', 'r')] if '*' in rel else [rel]): i, d = target5(r); self.v[i] += d * w
        base = self.base; J = lambda n: self.v[base.joints[n]].mean(0); v0 = self.v.copy(); dv = np.zeros_like(self.v)
        for S in 'LR':
            wr = J(f'wrist.{S}____head'); u = J(f'finger3-1.{S}____head') - wr; u /= np.linalg.norm(u); s = J(f'finger5-1.{S}____head') - J(f'finger2-1.{S}____head'); s -= u * (s @ u); n = np.cross(u, s); n /= np.linalg.norm(n)
            if (J(f'finger1-3.{S}____tail') - wr) @ n < 0: n = -n
            for f in range(1, 6):
                p = [J(f'finger{f}-{k}.{S}____head') for k in (1, 2, 3)]; d = J(f'finger{f}-3.{S}____tail') - p[0]; d /= np.linalg.norm(d); M = np.eye(4)
                if f == 1: ax = np.cross(d, u + 0.55 * n - 0.15 * s / np.linalg.norm(s)); an = np.radians([24, 14, 16])
                else: ax = np.cross(d, n); an = np.radians([[14, 20, 26, 31], [30, 33, 37, 40], [16, 18, 20, 22]])[:, f - 2]
                for k in range(3):
                    Rk = rot(ax, an[k])
                    if k == 0 and f > 1:  # close the fan: turn each finger most of the way toward the middle finger's line
                        t = d - n * (d @ n); t /= np.linalg.norm(t); uu = u - n * (u @ n); uu /= np.linalg.norm(uu); a = np.arcsin(np.clip(np.cross(t, uu) @ n, -1, 1)); Rk = Rk @ rot(n, a * 0.75)
                    L = np.eye(4); L[:3, :3] = Rk; L[:3, 3] = p[k] - Rk @ p[k]; M = M @ L
                    lst = base.weights.get(f'finger{f}-{k + 1}.{S}', []); ii = np.array([q[0] for q in lst], int); w = np.array([q[1] for q in lst])
                    dv[ii] += w[:, None] * ((v0[ii] @ M[:3, :3].T + M[:3, 3]) - v0[ii])
        self.v = self.v + dv


class Cloth(mh.Clothes):
    def __init__(self, d):
        self.path = d; f = glob.glob(glob.escape(d) + '/*.mhclo')[0]; self.name = os.path.basename(d); self.mhclo = mh.parse_mhclo(f)
        self.obj = mh.load_obj(os.path.join(d, self.mhclo['files']['obj_file'])); vs = self.mhclo['verts']
        self.bind = np.array([[int(x) for x in p[0:3]] for p in vs]); self.bw = np.array([[float(x) for x in p[3:6]] for p in vs]); self.off = np.array([[float(x) for x in p[6:9]] for p in vs])
        self.tv, self.tt = mh.tri_faces(self.obj['f']); self.uv = self.obj['uv']; self.mhw = None
        self.delete = np.concatenate([np.arange(a, b + 1) for a, b in self.mhclo['delete']]) if self.mhclo['delete'] else np.zeros(0, int)
        self.tex = {}; m = self.mhclo['files'].get('material'); m = os.path.join(d, m) if m else (glob.glob(glob.escape(d) + '/*.mhmat') + [None])[0]
        if m and os.path.exists(m):
            for l in open(m, errors='ignore'):
                p = l.strip().split(None, 1)
                if len(p) == 2 and p[0].endswith('Texture'):
                    q = os.path.join(os.path.dirname(m), p[1])
                    if os.path.exists(q): self.tex[p[0][:-7].lower()] = q


    def fit(self, v0, v):  # some packs leave the scale lines out: offsets then keep their size
        return super().fit(v0, v) if all(k in self.mhclo['scale'] for k in 'xyz') else (v[self.bind] * self.bw[:, :, None]).sum(1) + self.off


SYS = lambda k, n: os.path.join(mh.A, k, n)
def PK(n):
    h = glob.glob(os.path.join(R5, '*', '*', n)); assert h, n; return h[0]


def part(name, region, P, N, W, tv, tt, uv, mode, tex=None, **k):
    nv = len(P); R = np.full(nv, REG[region], int) if isinstance(region, str) else region
    return dict(name=name, P=np.asarray(P, float), N=N, W=W, R=R, tv=tv, tt=tt, uv=uv, mode=mode, tex=tex or {}, **k)


def weld_w(body, cl): return (body.W[cl.bind] * cl.bw[:, :, None]).sum(1)


def garment(body, d, region='top', regions=None, keep=None, outer=False, mode='cloth', name=None):
    cl = Cloth(d); P = body.to_m(cl.fit(body.base.v0, body.v)); W = weld_w(body, cl); W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    p = part(name or cl.name, region, P, None, W, cl.tv, cl.tt, cl.uv, mode, cl.tex, delete=cl.delete)
    if regions: p['R'] = pb.classify_components(body, cl, P, outer=outer)
    if keep:
        ok = np.isin(p['R'], [REG[r] for r in keep])[p['tv']].all(1); p['tv'] = p['tv'][ok]; p['tt'] = p['tt'][ok]; p['delete'] = np.zeros(0, int)
    return p


def hipy(body): return body.to_m(body.pivots[B['thighL']])[1]


def coat_len(p, body, k=1.9, flare=0.03, only=5):
    """a jacket becomes a knee-length coat: everything below the waist is stretched down and flared a little; the skirt hangs from the pelvis and follows each thigh on its own side"""
    P = p['P']; sel = p['R'] == only; y0 = hipy(body) + 0.10; t = np.clip(y0 - P[:, 1], 0, None) * sel; hands = W_of(p, ('handL', 'handR', 'farmL', 'farmR', 'fingL', 'fingR')) > 0.3; t[hands] = 0
    P[:, 1] -= t * (k - 1); c = P[sel & (t > 0)]; zc = c[:, 2].mean() if len(c) else 0; r = np.stack([P[:, 0], P[:, 2] - zc], 1); rn = r / np.maximum(np.linalg.norm(r, axis=1, keepdims=True), 1e-4); f = np.clip(t * k / 0.4, 0, 1.3)
    P[:, 0] += rn[:, 0] * flare * f; P[:, 2] += rn[:, 1] * flare * f; hang(p, body, sel & (t > 0), y0)


def W_of(p, names): return p['W'][:, [B[n] for n in names]].sum(1)


def hang(p, body, sel, y0):
    y = p['P'][:, 1]; k = np.clip((y0 - y) / 0.16, 0, 1)[:, None] * sel[:, None]; s = np.clip(p['P'][:, 0] / 0.16 + 0.5, 0, 1); s = s * s * (3 - 2 * s); T = np.zeros_like(p['W']); T[:, B['pelvis']] = 0.2; T[:, B['thighL']] = 0.8 * s; T[:, B['thighR']] = 0.8 * (1 - s)
    p['W'] = p['W'] * (1 - k) + T * k


def normals(p):
    """smooth normals over position-welded vertices (so UV or mesh seams do not show)"""
    q = np.round(p['P'] * 20000).astype(np.int64); _, inv = np.unique(q, axis=0, return_inverse=True); inv = inv.ravel(); n = inv.max() + 1; tv = inv[p['tv']]; V = np.zeros((n, 3)); V[inv] = p['P']; return mh.vertex_normals(V, tv)[inv]


def smooth(p, n=3, sel=None, k=0.5):
    import scipy.sparse as sp
    tv = p['tv']; nv = len(p['P']); e = np.concatenate([tv[:, [0, 1]], tv[:, [1, 2]], tv[:, [2, 0]]]); A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(nv, nv)); A = ((A + A.T) > 0).astype(float).tocsr(); d = np.maximum(np.asarray(A.sum(1)).ravel(), 1)[:, None]
    ed = np.sort(e, 1); u, c = np.unique(ed, axis=0, return_counts=True); bd = np.zeros(nv, bool); bd[u[c == 1].ravel()] = True; m = ~bd if sel is None else ~bd & sel
    for _ in range(n): Q = (A @ p['P']) / d; p['P'][m] += k * (Q[m] - p['P'][m])


def inflate(p, off, sel=None):
    N = normals(p); o = off(p['P'], N) if callable(off) else np.full(len(N), off)
    if sel is not None: o = o * sel
    p['P'] = p['P'] + N * o[:, None]


def axis_coord(body, P, W):
    """distance along the limb or trunk, for quilting: vertical on the trunk, along the arm on the sleeves"""
    y = P[:, 1].copy()
    for S in 'LR':
        a = body.to_m(body.pivots[B['uarm' + S]]); b = body.to_m(body.pivots[B['hand' + S]]); d = (b - a) / np.linalg.norm(b - a); w = W[:, [B['uarm' + S], B['farm' + S], B['hand' + S]]].sum(1); y = np.where(w > 0.5, (P - a) @ d + 0.02, y)
    return y


def puffer(p, body, off=0.014, amp=0.0075, step=0.095):
    smooth(p, 6); c = axis_coord(body, p['P'], p['W']); inflate(p, lambda P, N: off + amp * (np.abs(np.sin(np.pi * c / step)) ** 0.6 * 2 - 1)); p['quilt'] = step


def under(inner, outer, gap=0.005, reach=0.05, cull=0.05):
    """push the vertices of inner behind the surface of outer, then drop inner triangles that are well inside outer (never seen)"""
    O = outer['P'][np.unique(outer['tv'])]; No = normals(outer)[np.unique(outer['tv'])]; t = cKDTree(O); d, i = t.query(inner['P'], k=6); w = 1 / np.maximum(d, 1e-4); w /= w.sum(1, keepdims=True)
    q = (O[i] * w[:, :, None]).sum(1); n = (No[i] * w[:, :, None]).sum(1); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6); s = ((inner['P'] - q) * n).sum(1); near = d[:, 0] < reach
    push = np.where(near & (s > -gap), s + gap, 0); inner['P'] = inner['P'] - n * push[:, None]
    e = np.sort(np.concatenate([outer['tv'][:, [0, 1]], outer['tv'][:, [1, 2]], outer['tv'][:, [2, 0]]]), 1); u, c = np.unique(e, axis=0, return_counts=True); bd = np.unique(u[c == 1])
    if cull and len(bd):
        db, _ = cKDTree(outer['P'][bd]).query(inner['P']); hid = near & (db > cull); k = ~hid[inner['tv']].all(1); inner['tv'] = inner['tv'][k]; inner['tt'] = inner['tt'][k]


def drop(p, bad):
    k = ~bad[p['tv']].any(1); p['tv'] = p['tv'][k]; p['tt'] = p['tt'][k]


# ---------------------------------------------------------------- skin, eyes, hair
def tri_paint(img, uvd, tri, uvs, src, mix):
    """draw textured triangles into the uint8 image: uvd = destination pixel coordinates, uvs = source uv"""
    H, Wd = img.shape[:2]
    for t in tri:
        a, b, c = uvd[t]; x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int); x0 = max(x0, 0); y0 = max(y0, 0); x1 = min(x1, Wd - 1); y1 = min(y1, H - 1)
        if x1 < x0 or y1 < y0 or x1 - x0 > 400: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5); D = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(D) < 1e-9: continue
        w1 = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / D; w2 = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / D; w0 = 1 - w1 - w2; m = (w0 >= -1e-3) & (w1 >= -1e-3) & (w2 >= -1e-3)
        if not m.any(): continue
        uv = w0[m][:, None] * uvs[t[0]] + w1[m][:, None] * uvs[t[1]] + w2[m][:, None] * uvs[t[2]]; s = pb.sample(src, uv); img[Y[m].astype(int), X[m].astype(int)] = mix(img[Y[m].astype(int), X[m].astype(int)], s)


def skin_parts(body, spec, hairP):
    base = body.base; nv = base.nbody; P = body.to_m(body.v[:nv]); W = body.W[:nv] / np.maximum(body.W[:nv].sum(1, keepdims=True), 1e-9); im = np.asarray(Image.open(skin_file(spec['skin'])).convert('RGB'), np.float32) / 255
    img = im.copy(); H = im.shape[0]
    if 'tone' in spec: img = np.clip(img * np.array(spec['tone']), 0, 1)
    vuv = np.zeros((nv, 2)); vuv[base.tv.ravel()] = base.uv[base.tt.ravel()]; px = np.stack([vuv[:, 0] * H, (1 - vuv[:, 1]) * H], 1)
    # scalp under the hair goes dark, so gaps between the strands do not flash skin
    if hairP is not None and spec.get('scalp', True):
        d, _ = cKDTree(hairP).query(P); c = np.clip(1 - (d - 0.006) / 0.012, 0, 1) * (W[:, B['head']] > 0.5) * (P[:, 1] > body.to_m(body.pivots[B['head']])[1] + 0.03); m = np.zeros((H, H), np.float32); tri = base.tv[(c[base.tv].max(1) > 0)]
        tri_paint(m3 := np.zeros((H, H, 3), np.float32), px, tri, np.stack([c, c], 1), np.zeros((2, 2, 4), np.float32) + 1, lambda o, s: o)
        for t in tri:  # barycentric fill of c
            q = px[t]; x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int)
            if x1 - x0 > 300: continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); D = (q[1, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (q[1, 1] - q[0, 1])
            if abs(D) < 1e-9: continue
            w1 = ((X - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (Y - q[0, 1])) / D; w2 = ((q[1, 0] - q[0, 0]) * (Y - q[0, 1]) - (X - q[0, 0]) * (q[1, 1] - q[0, 1])) / D; k = (w1 > -0.02) & (w2 > -0.02) & (w1 + w2 < 1.02) & (X >= 0) & (X < H) & (Y >= 0) & (Y < H); m[Y[k], X[k]] = np.maximum(m[Y[k], X[k]], (c[t[0]] * (1 - w1 - w2) + c[t[1]] * w1 + c[t[2]] * w2)[k])
        m = gaussian_filter(m, 4)
        img *= (1 - spec.get('scalpk', 0.5) * m)[:, :, None]
    # eyebrows drawn into the skin through the vertices they are bound to
    bc = Cloth(SYS('eyebrows', spec.get('brow', 'eyebrow001'))); bpx = (px[np.minimum(bc.bind, nv - 1)] * bc.bw[:, :, None]).sum(1); bt = np.asarray(Image.open(bc.tex['diffuse']).convert('RGBA'), np.float32) / 255; bk = spec.get('browk', 0.3)
    vt = np.zeros((len(bpx), 2)); vt[bc.tv.ravel()] = bc.uv[bc.tt.ravel()]; tri_paint(img, bpx, bc.tv, vt, bt, lambda o, s: o * (1 - s[:, 3:4] * 0.85) + o * bk * s[:, 3:4] * 0.85)
    dom = W.argmax(1); hd = np.isin(dom, [B['head'], B['neck']]); hn = np.isin(dom, [B['handL'], B['handR'], B['fingL'], B['fingR']]); t = base.tv; tu = base.tt; N = mh.vertex_normals(P, t); out = []; tex = dict(img=img)
    mouth = np.zeros(len(t), bool)  # inside of the mouth, tongue and eye sockets are never seen: these UV islands lie outside the face island
    c = base.uv[tu].mean(1); face = c[:, 0] > 0.63; th = hd[t].any(1); keep_h = th & face & (c[:, 1] > 0.142)
    out.append(part('head', 'skin', P, N, W, t[keep_h], tu[keep_h], base.uv, 'skin', tex)); hh = hn[t].any(1) & ~th; out.append(part('hands', 'skin', P, N, W, t[hh], tu[hh], base.uv, 'skin', tex)); r = ~th & ~hh | (th & ~face & (c[:, 0] < 0.6) & (c[:, 1] > 0.6)); out.append(part('limbs', 'skin', P, N, W, t[r], tu[r], base.uv, 'skin', tex))
    return out


def skin_file(name):
    d = os.path.join(mh.A, 'skins', name)
    if not os.path.isdir(d): d = PK(name)
    f = [q for q in sorted(glob.glob(d + '/*.png')) if not re.search('NRM|SPEC', q)]
    if f: return f[0]
    m = [l.split()[1] for l in open(glob.glob(d + '/*.mhmat')[0]) if l.startswith('diffuseTexture')][0]; return glob.glob(os.path.join(mh.A, 'skins', '*', os.path.basename(m)))[0]


def rigid(n, bone): W = np.zeros((n, len(pb.BONES))); W[:, B[bone]] = 1; return W


def face_props(body, spec):
    out = []; e = garment(body, SYS('eyes', 'low-poly'), 'iris', mode='color', name='eye'); e['tex'] = dict(diffuse=os.path.join(mh.A, 'eyes', 'materials', spec.get('eye', 'brown') + '_eye.png')); e['W'] = rigid(len(e['P']), 'head'); out.append(e)
    l = garment(body, SYS('eyelashes', 'eyelashes01'), 'brow', mode='hair', name='lash'); l['W'] = rigid(len(l['P']), 'head'); out.append(l)
    return out


# ---------------------------------------------------------------- own props: surfaces of revolution and boxes with a drawn picture
def grid(f, nu, nv, closed=True):
    P = []; uv = []
    for j in range(nv + 1):
        for i in range(nu + 1): P.append(f(i / nu, j / nv)); uv.append((i / nu, j / nv))
    T = []
    for j in range(nv):
        for i in range(nu): a = j * (nu + 1) + i; b = a + 1; c = a + nu + 1; d = c + 1; T += [[a, b, c], [b, d, c]]
    return np.array(P), np.array(T), np.array(uv)


def own(name, region, P, T, uv, W, img, flip=False):
    if flip: T = T[:, ::-1]
    return part(name, region, P, None, W, T, T, uv, 'cloth' if img.ndim == 2 else 'color', dict(img=np.repeat(img[:, :, None], 3, 2) if img.ndim == 2 else img, raw=True))


def head_box(body):
    P = body.to_m(body.v[:body.base.nbody]); w = body.W[:body.base.nbody, B['head']] > 0.6; h = P[w]; top = h[:, 1].max(); c = h[h[:, 1] > top - 0.13]; ear = np.array([(c[:, 0].min() + c[:, 0].max()) / 2, top - 0.115, (c[:, 2].min() + c[:, 2].max()) / 2]); cr = h[h[:, 1] > top - 0.085]
    return cr, ear, top


def skull_fn(body):
    """radius of the skull (no ears) from the centre of the head at brow height in direction (az, el)"""
    cr, c, top = head_box(body); d = cr - c; r = np.linalg.norm(d, axis=1); u = d / r[:, None]; t = cKDTree(u)
    def f(dirs): dd, i = t.query(dirs, k=8); w = 1 / np.maximum(dd, 1e-3) ** 2; return (r[i] * w).sum(-1) / w.sum(-1)
    return f, c, top


def dome(body, name, region, off, low, img, nu=28, nv=10, shape=None):
    f, c, top = skull_fn(body)
    def P(u, v):
        az = (u - 0.5) * 2 * np.pi; lo = low(az); el = lo + (np.pi / 2 - lo) * v; d = np.array([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)]); r = f(d[None])[0] + off(az, v); q = c + d * r; return shape(q, az, v) if shape else q
    Q, T, uv = grid(P, nu, nv); return own(name, region, Q, T, uv, rigid(len(Q), 'head'), img)


def helmet(body):
    S = 256; im = Image.new('L', (S, S), 150); d = ImageDraw.Draw(im)
    for k in range(-3, 4):
        x = S * (0.5 + k * 0.075)
        for y0, y1 in ((0.30, 0.52), (0.58, 0.80)): d.rounded_rectangle([x - 4, S * (1 - y1), x + 4, S * (1 - y0)], 4, fill=22)
    for u0 in (0.0, 1.0):
        for k in range(-3, 4): x = S * (u0 + k * 0.07); d.rounded_rectangle([x - 4, S * 0.25, x + 4, S * 0.6], 4, fill=22)
    d.rectangle([0, S - 14, S, S], fill=40); im = im.filter(ImageFilter.GaussianBlur(0.8))
    def shp(q, az, v): q = q.copy(); q[2] -= 0.018 * (1 - np.cos(az)) * 0.5 * (1 - v); return q
    h = dome(body, 'helmet', 'helmet', lambda az, v: 0.017 + 0.014 * np.sin(np.pi * min(v * 1.2, 1)) + 0.012 * v * (abs(np.sin(az * 7)) ** 2 * 0.35 + 0.65) - 0.012 * (v < 0.02), lambda az: 0.30 - 0.32 * (1 - np.cos(az)) * 0.5, np.asarray(im, np.float32) / 255, shape=shp); return [h]


def beanie(body):
    S = 128; x = np.arange(S); rib = 0.5 + 0.16 * np.cos(x / S * 2 * np.pi * 32); im = np.repeat(rib[None], S, 0); im[S - 30:S - 27] *= 0.55
    return [dome(body, 'beanie', 'beanie', lambda az, v: 0.012 + (0.009 if v < 0.24 else 0.0) + 0.03 * v ** 3 + 0.004 * np.sin(az * 3 + v * 7), lambda az: 0.10 - 0.42 * (1 - np.cos(az)) * 0.5, im.astype(np.float32))]


def scarf(body):
    P0 = body.to_m(body.v[:body.base.nbody]); ny = body.to_m(body.pivots[B['neck']]); band = P0[(np.abs(P0[:, 1] - ny[1] - 0.005) < 0.03) & (np.abs(P0[:, 0]) < 0.12)]; rx = np.abs(band[:, 0]).max(); zc = (band[:, 2].min() + band[:, 2].max()) / 2; rz = np.ptp(band[:, 2]) / 2
    def f(u, v):
        a = u * 2 * np.pi; b = v * 2 * np.pi; t = 0.030 + 0.006 * np.sin(3 * a + 2) + 0.004 * np.sin(b * 3 + a * 2); r = 0.034 + t * np.cos(b); return np.array([np.sin(a) * (rx * 0.92 + r), ny[1] + 0.012 + 0.032 * np.sin(b) - 0.035 * np.cos(a) + 0.010 * np.sin(a * 2 + 1), zc + np.cos(a) * (rz + r)])
    Q, T, uv = grid(f, 26, 10); S = 128; yy, xx = np.mgrid[0:S, 0:S] / S; im = 0.5 + 0.13 * np.sin(yy * 40 + 3 * np.sin(xx * 9)) + 0.05 * np.sin(xx * 300); W = np.zeros((len(Q), len(pb.BONES))); W[:, B['chest']] = 0.6; W[:, B['neck']] = 0.4
    a = own('scarf', 'scarf', Q, T, uv, W, im.astype(np.float32), flip=True); return [a]


def backpack(body, cover):
    P = body.to_m(body.v[:body.base.nbody]); dom = body.W[:body.base.nbody].argmax(1); O = np.concatenate([p['P'] for p in cover]); sh = body.to_m(body.pivots[B['uarmL']])[1]; cy = sh - 0.235; back = O[(np.abs(O[:, 0]) < 0.10) & (np.abs(O[:, 1] - cy - 0.05) < 0.16)][:, 2].min()
    S = 256; im = Image.new('L', (S, S), 128); d = ImageDraw.Draw(im)
    def bx(x0, y0, x1, y1, r, w, f): d.rounded_rectangle([x0, y0, x1, y1], r, outline=f, width=w)
    # front of the pack is drawn in the middle half of u (0.25..0.75), v up
    bx(68, 24, 188, 250, 34, 3, 60); bx(74, 132, 182, 240, 20, 3, 55); d.line([84, 150, 172, 150], fill=190, width=2); d.arc([72, 34, 184, 150], 190, 350, fill=190, width=2); d.arc([72, 37, 184, 153], 190, 350, fill=50, width=2); d.rectangle([0, 214, S, S], fill=92); d.line([0, 213, S, 213], fill=50, width=2)
    w, h, dp = 0.29, 0.45, 0.15
    def f(u, v):
        a = (u - 0.5) * 2 * np.pi; y = (v - 0.5) * 2; e = 0.42; cx = np.sign(np.sin(a)) * abs(np.sin(a)) ** e; cz = np.sign(np.cos(a)) * abs(np.cos(a)) ** e; k = (1 - abs(y) ** 5) ** 0.30 if abs(y) < 1 else 0.0; top = 1 - 0.18 * max(y, 0) ** 2
        bulge = 0.028 * (np.exp(-((y + 0.45) / 0.33) ** 4)) * max(cz, 0) * (abs(cx) < 0.97); return np.array([cx * w / 2 * k * top, cy + y * h / 2, back - 0.012 - (cz * (dp / 2) * k * (1 - 0.25 * max(y, 0)) + dp / 2 - 0.02 + bulge)])
    Q, T, uv = grid(f, 28, 16); out = [own('pack', 'pack', Q, T, uv, rigid(len(Q), 'chest'), np.asarray(im, np.float32) / 255, flip=True)]
    # straps lie on whatever is worn: follow the outermost cloth point over the shoulder in the plane x = +-0.085
    tr = cKDTree(O[:, [0, 1, 2]]); hx = min(0.095, abs(body.to_m(body.pivots[B['uarmL']])[0]) - 0.065)
    for s in (1, -1):
        path = []; c = np.array([0, sh - 0.03, (O[np.abs(O[:, 0]) < 0.1][:, 2].mean())])
        near = O[np.abs(O[:, 0] - s * hx) < 0.02]
        for a in np.linspace(np.radians(150), np.radians(-55), 16):
            dv = np.array([np.sin(a), np.cos(a)]);  # y, z
            dd = np.array([np.sin(a), np.cos(a)]); r = (near[:, 1] - c[1]) * dd[0] + (near[:, 2] - c[2]) * dd[1]; pr = np.abs((near[:, 1] - c[1]) * dd[1] - (near[:, 2] - c[2]) * dd[0]); m = pr < 0.022; path.append([s * (hx - 0.012 * np.cos(a)), 0, 0] if not m.any() else [s * hx, c[1] + dd[0] * (r[m].max() + 0.007), c[2] + dd[1] * (r[m].max() + 0.007)])
        path = np.array([q for q in path if q[1] != 0]);
        for _ in range(2): path[1:-1] = (path[:-2] + 2 * path[1:-1] + path[2:]) / 4
        path = np.vstack([[s * hx, cy + 0.17, back - 0.01], path, [s * (hx + 0.045), cy - 0.13, back + 0.03]]); n = len(path); hw = 0.024
        V = []; uvv = []
        for i, q in enumerate(path):
            for k in (0, 1): V.append(q + np.array([(k - 0.5) * 2 * hw * (0.55 if i > n - 3 else 1), 0, 0])); uvv.append((k, i / (n - 1)))
        T = []
        for i in range(n - 1): a = 2 * i; T += [[a, a + 1, a + 2], [a + 1, a + 3, a + 2]]
        V = np.array(V); T = np.array(T); N = mh.vertex_normals(V, T)
        if (N[len(N) // 2] @ np.array([0, 0.3, 1])) < 0: T = T[:, ::-1]
        im2 = np.full((64, 16), 0.42, np.float32); im2[:, :2] = 0.3; im2[:, -2:] = 0.3; dd, ii = cKDTree(P).query(V); W = body.W[ii] / np.maximum(body.W[ii].sum(1, keepdims=True), 1e-9)
        W2 = np.zeros_like(W); W2[:, B['chest']] = 0.75; cl = B['clavL' if s > 0 else 'clavR']; W2[:, cl] = 0.25; out.append(own('strap', 'pack', V, T, np.array(uvv), W2, im2))
    return out


def handheld(body):
    """phone and paper cup in the right hand: placed in the hand's own frame, so they follow it in every pose"""
    J = lambda n: body.to_m(body.v[body.base.joints[n]].mean(0)); wr = J('wrist.R____head'); k3 = J('finger3-1.R____head'); u = (k3 - wr) / np.linalg.norm(k3 - wr); s = J('finger2-1.R____head') - J('finger5-1.R____head'); s -= u * (s @ u); s /= np.linalg.norm(s); n = np.cross(u, s); tip = J('finger3-3.R____tail')
    if (tip - k3) @ n < 0: n = -n
    c = k3 + u * 0.022 + n * 0.034; w, h, d = 0.036, 0.074, 0.0045; bx = lambda a, b, e: c + s * a * h * 0 + u * b * h * 0.55 + (s * a * w) + n * e * d
    V = []; T = []; uv = []
    for ax, sg in ((2, 1), (2, -1), (0, 1), (0, -1), (1, 1), (1, -1)):
        o = [i for i in range(3) if i != ax]; b0 = len(V)
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            q = np.zeros(3); q[ax] = sg; q[o[0]] = a; q[o[1]] = b; V.append(c + s * q[0] * w + u * q[1] * h + n * q[2] * d); uv.append(((a + 1) / 4 + (0.5 if (ax == 2 and sg > 0) else 0), (b + 1) / 2) if ax == 2 else (0.25, 0.5))
        f = [[b0, b0 + 1, b0 + 2], [b0, b0 + 2, b0 + 3]]; vv = np.array(V[b0:b0 + 4]); nn = np.cross(vv[1] - vv[0], vv[2] - vv[0]); T += f if nn @ (vv.mean(0) - c) > 0 else [t[::-1] for t in f]
    im = np.full((64, 64, 3), 0.03, np.float32); im[4:60, 34:62] = (0.35, 0.5, 0.75); im[8:16, 36:60] = 0.85; im[20:50, 36:60] = (0.75, 0.78, 0.8); im[30:33, 38:56] = 0.3; im[38:41, 38:50] = 0.3  # the lit side faces away from the palm
    ph = own('phone', 'phone', np.array(V), np.array(T), np.array(uv), rigid(len(V), 'handR'), im)
    cc = k3 + u * 0.012 + n * 0.045; ax = -s if s[1] < 0 else s
    ax = s; e1 = u; e2 = np.cross(ax, e1)
    def f(a, v):
        t = a * 2 * np.pi; y = v; prof = [(0.0, -0.055), (0.027, -0.055), (0.036, 0.045), (0.039, 0.047), (0.039, 0.057), (0.033, 0.062), (0.0, 0.062)]; i = int(round(v * 6)); r, z = prof[i]; return cc + ax * z + (e1 * np.cos(t) + e2 * np.sin(t)) * r
    Q, T, uv = grid(f, 12, 6); im = np.full((48, 48, 3), (0.86, 0.84, 0.8), np.float32); im[:18] = (0.12, 0.11, 0.1); im[24:36] = (0.55, 0.4, 0.27); Nn = mh.vertex_normals(Q, T); cup = own('cup', 'cup', Q, T, uv, rigid(len(Q), 'handR'), im, flip=bool(((Q - cc) * Nn).sum(1).mean() < 0))
    return [ph, cup]


def drape(body, kind, over=()):
    """hijab and turban: a smoothed offset of the head (and shoulders), folds drawn into the normal map"""
    if kind == 'hijab': return hijab(body, over)
    S = 256; yy, xx = np.mgrid[0:S, 0:S] / S; w = np.where(xx < 0.5, xx, 1 - xx) * 2; band = (1 - yy) * 7 + w * 2.4; im = 0.5 + 0.28 * (np.abs((band % 1) - 0.5) - 0.25)
    return dome(body, 'turban', 'hat', lambda az, v: 0.016 + 0.020 * np.sin(np.pi * min(v * 1.02 + 0.1, 1)) ** 0.8 + 0.034 * v ** 1.6 + 0.007 * abs(np.sin(np.pi * ((v * 7 + abs(1 - abs(az) / np.pi) * 2.4) % 1))), lambda az: 0.20 - 0.38 * (1 - np.cos(az)) * 0.5, im.astype(np.float32), nu=36, nv=14)


# ---------------------------------------------------------------- atlas
DENS = dict(head=2.6, hands=1.5, limbs=0.7, eye=2.6, lash=2.2, pack=0.7, strap=0.4, phone=1.6, cup=1.0, helmet=0.9, beanie=0.8, scarf=0.7, glasses=0.5)
def rects(p):
    tt = p['tt']; uv = p['uv']; from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    n = len(uv); r = np.concatenate([tt[:, 0], tt[:, 1]]); c = np.concatenate([tt[:, 1], tt[:, 2]]); k, lab = connected_components(coo_matrix((np.ones(len(r)), (r, c)), shape=(n, n)), directed=False); tl = lab[tt[:, 0]]; ids = np.unique(tl)
    if p['mode'] == 'hair' or len(ids) > 60 or p['tex'].get('raw'): bx = [[uv[tt].reshape(-1, 2).min(0), uv[tt].reshape(-1, 2).max(0), np.arange(len(tt))]]
    else: bx = [[uv[tt[tl == i]].reshape(-1, 2).min(0), uv[tt[tl == i]].reshape(-1, 2).max(0), np.where(tl == i)[0]] for i in ids]
    ch = True; e = 0.002
    while ch:
        ch = False
        for i in range(len(bx)):
            for j in range(i + 1, len(bx)):
                a, b = bx[i], bx[j]
                if (a[0] < b[1] - e).all() and (b[0] < a[1] - e).all(): bx[i] = [np.minimum(a[0], b[0]), np.maximum(a[1], b[1]), np.concatenate([a[2], b[2]])]; bx.pop(j); ch = True; break
            if ch: break
    P = p['P'][p['tv']]; A = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1); U = uv[tt]; e1 = U[:, 1] - U[:, 0]; e2 = U[:, 2] - U[:, 0]; Au = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]); out = []
    for lo, hi, ix in bx: s = np.sqrt(A[ix].sum() / max(Au[ix].sum(), 1e-9)); out.append(dict(p=p, lo=lo, hi=hi, ix=ix, w=max((hi - lo)[0] * s, 1e-4), h=max((hi - lo)[1] * s, 1e-4)))
    return out


def pack_atlas(rs):
    for r in rs: k = DENS.get(r['p']['name'], 1.0 if r['p']['mode'] != 'hair' else 0.8); r['w'] *= k; r['h'] *= k
    rs.sort(key=lambda r: -r['h']); lo, hi = 50.0, 6000.0; best = None
    for _ in range(26):
        s = (lo + hi) / 2; ok = True; pos = []; sky = [(0, 0, AT)]  # skyline: (x, y, width)
        for r in rs:
            w = int(np.ceil(max(6, min(r['w'] * s, AT - 6)))) + 6; h = int(np.ceil(max(6, min(r['h'] * s, AT - 6)))) + 6; bst = None
            for i, (sx, _, _) in enumerate(sky):
                if sx + w > AT: break
                y = 0; rem = w; j = i
                while rem > 0: y = max(y, sky[j][1]); rem -= sky[j][2]; j += 1
                if y + h <= AT and (bst is None or y < bst[1]): bst = (sx, y)
            if bst is None: ok = False; break
            x, y = bst; pos.append((x, y, w, h)); n = []
            for q in sky:
                if q[0] + q[2] <= x or q[0] >= x + w: n.append(q); continue
                if q[0] < x: n.append((q[0], q[1], x - q[0]))
                if q[0] + q[2] > x + w: n.append((x + w, q[1], q[0] + q[2] - x - w))
            n.append((x, y + h, w)); sky = sorted(n)
        if ok: lo = s; best = pos
        else: hi = s
    for r, q in zip(rs, best): r['px'] = q
    return lo


def load(p, k):
    v = p['tex'].get(k)
    if v is None: return None
    if isinstance(v, np.ndarray): a = v
    else: a = pb.img(v)
    return a


def crop(a, lo, hi, w, h):
    """area-filtered resample of the uv box (v up) to w x h pixels plus a 3 px margin of the surrounding texture"""
    H, W = a.shape[:2]; du = (hi - lo)[0] / (w - 6) * 3; dv = (hi - lo)[1] / (h - 6) * 3; sh = np.floor(lo + 1e-6); lo = lo - sh; hi = hi - sh; x0, x1 = (lo[0] - du) * W, (hi[0] + du) * W; y0, y1 = (1 - hi[1] - dv) * H, (1 - lo[1] + dv) * H; px = int(max(0, -np.floor(min(x0, y0)), np.ceil(max(x1 - W, y1 - H)))) + 1; ch = a.shape[2]
    a = np.pad(a, ((px, px), (px, px), (0, 0)), 'wrap' if px < 0.5 * W and (hi > 1.02).any() else 'edge'); return np.stack([np.asarray(Image.fromarray(a[:, :, c].astype(np.float32), 'F').resize((w, h), Image.BOX if (x1 - x0) / w > 2.2 else Image.BICUBIC, box=(x0 + px, y0 + px, x1 + px, y1 + px))) for c in range(ch)], 2)


def vnoise(h, w, f, seed):
    g = np.random.default_rng(seed).standard_normal((int(f[0]) + 3, int(f[1]) + 3)).astype(np.float32); return np.asarray(Image.fromarray(g, 'F').resize((w, h), Image.BICUBIC))


def bake(parts):
    rs = [r for p in parts for r in rects(p)]; s = pack_atlas(rs); C = np.zeros((AT, AT, 4), np.float32); C[:, :, :3] = 0.5; Nm = np.zeros((AT, AT, 3), np.float32); Nm[:] = (0.5, 0.5, 1)
    for p in parts: p['uv2'] = np.zeros((len(p['tt']), 3, 2))
    for r in rs:
        p = r['p']; x, y, w, h = r['px']; lo, hi = r['lo'], np.maximum(r['hi'], r['lo'] + 1e-5); a = load(p, 'img') if 'img' in p['tex'] else load(p, 'diffuse'); u = p['uv'][p['tt'][r['ix']]]; p['uv2'][r['ix']] = np.stack([(x + 3 + (u[:, :, 0] - lo[0]) / (hi - lo)[0] * (w - 6)) / AT, (y + 3 + (1 - (u[:, :, 1] - lo[1]) / (hi - lo)[1]) * (h - 6)) / AT], 2)
        c = crop(a, lo, hi, w, h) if a is not None else np.full((h, w, 4), 0.5, np.float32)
        if c.shape[2] == 3: c = np.concatenate([c, np.ones((h, w, 1), np.float32)], 2)
        if 'mul' in p: c = c.copy(); c[:, :, :3] *= np.array(p['mul'], np.float32)
        lum = c[:, :, :3] @ np.array([0.3, 0.59, 0.11], np.float32); mk = np.zeros((h, w), np.uint8); mi = Image.new('L', (w, h)); dr = ImageDraw.Draw(mi); q = p['uv2'][r['ix']] * AT - np.array([x, y])
        for t in q: dr.polygon([tuple(v) for v in t], fill=1)
        mk = np.asarray(mi) > 0; mk = mk if mk.any() else np.ones((h, w), bool)
        if p['mode'] in ('cloth', 'hair') and not p['tex'].get('raw'):
            sel = mk & (c[:, :, 3] > 0.5) if (mk & (c[:, :, 3] > 0.5)).any() else mk; g = lum + 0.02; g = g / g[sel].mean(); k = p.get('contrast', 0.8 if p['mode'] == 'cloth' else 0.55); g = np.clip(np.sign(g) * np.abs(g) ** k, 0, 2); g = g / g[sel].mean() * 0.5; ao = load(p, 'aomap')
            if ao is not None: g = g * (0.45 + 0.55 * np.clip(crop(ao, lo, hi, w, h)[:, :, 0], 0, 1))
            c[:, :, :3] = np.clip(g, 0.04, 1)[:, :, None]
        if p['mode'] == 'hair' and p['name'] != 'lash': c[:, :, 3] = np.clip(c[:, :, 3] * 1.15, 0, 1)
        if p['mode'] != 'hair': c[:, :, 3] = 1
        # normals: the garment's own map, else the slope of its bump or brightness; plus folds and quilting for our own shapes
        nx = np.zeros((h, w), np.float32); ny = nx.copy(); nm = load(p, 'normalmap')
        if nm is not None: q = crop(nm, lo, hi, w, h); nx = (q[:, :, 0] * 2 - 1); ny = (q[:, :, 1] * 2 - 1)
        else:
            H = None; b = load(p, 'bump')
            if b is not None: H = crop(b, lo, hi, w, h)[:, :, 0] * 3.0
            elif p['mode'] == 'cloth' or p['name'] == 'shoe': H = c[:, :, 0] * p.get('relief', 1.6)
            elif p['mode'] == 'hair': H = c[:, :, 0] * 1.5
            if H is not None: gy, gx = np.gradient(H); nx = -gx; ny = gy
        if p['tex'].get('folds'):
            f = np.maximum(3, np.array([h, w]) / 40); H = vnoise(h, w, (f[0] * 2.2, f[1] * 0.7), 5) * 5 + vnoise(h, w, f, 6) * 3; gy, gx = np.gradient(H); nx += -gx * 0.8; ny += gy * 0.8; c[:, :, :3] = np.clip(0.5 + 0.03 * H / 3, 0.2, 0.8)[:, :, None]
        C[y:y + h, x:x + w] = c; Nm[y:y + h, x:x + w] = np.stack([np.clip(nx * 0.5 + 0.5, 0, 1), np.clip(ny * 0.5 + 0.5, 0, 1), np.ones_like(nx)], 2)
    return C, Nm, s


def wedges(p):
    """one vertex per (position, atlas uv) pair"""
    k = np.concatenate([p['tv'].reshape(-1, 1), np.round(p['uv2'].reshape(-1, 2) * 65535).astype(np.int64)], 1); u, inv = np.unique(k, axis=0, return_inverse=True); vi = u[:, 0]; N = p['N'] if p['N'] is not None else normals(p); return dict(name=p['name'], P=p['P'][vi], N=N[vi], W=p['W'][vi], R=p['R'][vi], UV=u[:, 1:], T=inv.reshape(-1, 3), mode=p['mode'])


def rig_extra(body):
    """what the game's pose solver needs beside the joints: palm directions, centre and half axes of the skull"""
    J = lambda n: body.to_m(body.v[body.base.joints[n]].mean(0)); out = {}
    for S in 'LR':
        wr = J(f'wrist.{S}____head'); u = J(f'finger3-1.{S}____head') - wr; u /= np.linalg.norm(u); s = J(f'finger5-1.{S}____head') - J(f'finger2-1.{S}____head'); s -= u * (s @ u); n = np.cross(u, s); n /= np.linalg.norm(n); n = n if (J(f'finger3-3.{S}____tail') - J(f'finger3-1.{S}____head')) @ n > 0 else -n; out['palm' + S] = np.round(n, 4).tolist()
    cr, c, top = head_box(body); d = np.abs(cr - c); out['headc'] = np.round(c, 4).tolist(); out['skull'] = np.round([np.percentile(d[:, 0], 98), top - c[1], np.percentile(d[:, 2], 99)], 4).tolist(); P = body.to_m(body.v[:body.base.nbody]); f = body.W[:body.base.nbody].argmax(1); s = P[np.isin(f, [B['footL'], B['toeL']])]; out['foot'] = np.round([s[:, 2].min(), s[:, 2].max()], 4).tolist(); return out


def boundary(p):
    q = np.round(p['P'] * 20000).astype(np.int64); _, inv = np.unique(q, axis=0, return_inverse=True); inv = inv.ravel(); t = inv[p['tv']]; e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1); u, c = np.unique(e, axis=0, return_counts=True); return inv, u[c == 1]


def smooth_edge(p, n=6, k=0.5):
    """evens out a ragged open edge along its own line"""
    inv, e = boundary(p); m = inv.max() + 1; X = np.zeros((m, 3)); X[inv] = p['P']
    for _ in range(n):
        S = np.zeros((m, 3)); c = np.zeros(m); np.add.at(S, e[:, 0], X[e[:, 1]]); np.add.at(S, e[:, 1], X[e[:, 0]]); np.add.at(c, e.ravel(), 1); b = c >= 2; X[b] += k * (S[b] / c[b][:, None] - X[b])
    p['P'] = X[inv]


def trim(p, ymin, sleeves=False):
    """an inner garment of which only the collar shows"""
    bad = p['P'][:, 1] < ymin
    if not sleeves: bad |= W_of(p, ('uarmL', 'uarmR', 'farmL', 'farmR', 'handL', 'handR')) > 0.5
    drop(p, bad)


def outward(P, solids, gap, reach=0.09):
    """move points that are inside or too near the solid surfaces out along the surface normal"""
    O = np.concatenate([q['P'][np.unique(q['tv'])] for q in solids]); N = np.concatenate([normals(q)[np.unique(q['tv'])] for q in solids]); d, i = cKDTree(O).query(P, k=5); w = 1 / np.maximum(d, 2e-3); w /= w.sum(1, keepdims=True); q = (O[i] * w[:, :, None]).sum(1); n = (N[i] * w[:, :, None]).sum(1); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6); s = ((P - q) * n).sum(1); return P + n * np.where((d[:, 0] < reach) & (s < gap), gap - s, 0)[:, None]


def hijab(body, over):
    """a scarf round the head with an oval opening for the face, and its loose ends as a cowl over the shoulders"""
    f, c, top = skull_fn(body); base = body.base; P0 = body.to_m(body.v[:base.nbody]); W0 = body.W[:base.nbody] / np.maximum(body.W[:base.nbody].sum(1, keepdims=True), 1e-9); hd = P0[W0[:, B['head']] > 0.6]; chin = hd[(np.abs(hd[:, 0]) < 0.02) & (hd[:, 2] > c[2] + 0.04)][:, 1].min(); ny = body.to_m(body.pivots[B['neck']]); skin = dict(P=P0, tv=base.tv[(W0[base.tv].sum(2).min(1) > 0) & (base.tv.max(1) < base.nbody)])
    fc = np.array([0, (top - 0.045 + chin) / 2, hd[:, 2].max()]); ry = (top - 0.045 - chin) / 2 + 0.002; rx = 0.060
    def F(u, v):  # rings from the edge of the face opening backwards round the head to a point behind the neck
        a = u * 2 * np.pi; e = np.array([np.sin(a) * rx, np.cos(a) * ry, 0]); far = np.array([0, 0.02, -0.17]); k = v * np.pi / 2; wide = np.array([np.sin(a) * 0.092, np.cos(a) * (0.118 if np.cos(a) > 0 else 0.125), 0]); r = e * (1 - np.sin(k * 0.999) ** 0.8) + wide * np.sin(k) ** 0.8; r = r * (1 if v < 0.55 else np.cos((v - 0.55) / 0.45 * np.pi / 2) ** 0.6); return np.array([r[0], fc[1] + r[1], fc[2] - 0.045 - 0.022 * abs(np.sin(a)) - 0.20 * v ** 1.1])
    Q, T, uv = grid(F, 40, 16)
    for it in range(14):
        G = Q.reshape(17, 41, 3); G[1:-1] += 0.4 * ((G[:-2] + G[2:] + np.roll(G[:, :-1], 1, 1)[1:-1][:, list(range(40)) + [0]] + np.roll(G[:, :-1], -1, 1)[1:-1][:, list(range(40)) + [0]]) / 4 - G[1:-1]); G[:, 40] = G[:, 0]; Q = outward(G.reshape(-1, 3), [skin], 0.007)
    fold = 0.0025 * np.sin(uv[:, 1] * 26 + 2.2 * np.sin(uv[:, 0] * 6.28)) * np.clip(uv[:, 1] * 6, 0, 1); hp = part('hijab', 'hat', Q, None, rigid(len(Q), 'head'), T, T, uv, 'cloth', {}); hp['P'] = Q + normals(hp) * fold[:, None]
    if (normals(hp) * (Q - c)).sum(1).mean() < 0: T = T[:, ::-1]
    def K(u, v): a = u * 2 * np.pi; k = v ** 0.9; return np.array([np.sin(a) * (0.066 + 0.115 * k), chin + 0.004 - 0.05 * (1 - np.cos(a)) * 0.0 - 0.20 * k - 0.03 * np.cos(a) * k, ny[2] + 0.018 + np.cos(a) * (0.078 + 0.055 * k)])
    C, Tc, uc = grid(K, 40, 12)
    for it in range(16):
        G = C.reshape(13, 41, 3); X = (np.roll(G[:, :-1], 1, 1) + np.roll(G[:, :-1], -1, 1)) / 2; G[1:, :-1] += 0.45 * ((np.concatenate([G[:-1, :-1], ], 0) + np.concatenate([G[2:, :-1], 2 * G[-1:, :-1] - G[-2:-1, :-1]], 0)) / 4 + X[1:] / 2 - G[1:, :-1]); G[:, 40] = G[:, 0]; C = outward(G.reshape(-1, 3), [skin] + list(over), 0.017)
    a = uc[:, 0] * 2 * np.pi; cp = part('hijab', 'hat', C, None, None, Tc, Tc, uc, 'cloth', {}); C = C + normals(cp) * np.sign((normals(cp) * (C - ny)).sum(1).mean()) * ((0.006 * np.sin(uc[:, 1] * 19 + 1.6 * np.sin(a + 0.6)) + 0.005) * np.clip(uc[:, 1] * 5, 0, 1))[:, None]
    dd, ii = cKDTree(P0).query(C); Wc = W0[ii].copy(); t = np.clip(uc[:, 1] * 3.0, 0, 1)[:, None]; Wn = np.zeros_like(Wc); Wn[:, B['head']] = 0.75; Wn[:, B['neck']] = 0.25; Wt = np.zeros_like(Wc); Wt[:, B['chest']] = 1; Wc = Wn * (1 - t) + (0.35 * Wc + 0.65 * Wt) * t; hp['tv'] = hp['tt'] = T; cp['P'] = C; cp['W'] = Wc
    if (normals(cp) * (C - ny)).sum(1).mean() < 0: cp['tv'] = cp['tt'] = Tc[:, ::-1]
    n = len(Q); S = 256; yy, xx = np.mgrid[0:S, 0:S] / S; im = (0.5 + 0.07 * np.sin(yy * 60 + 5 * np.sin(xx * 6.28)) + 0.04 * np.sin(yy * 23 + 9 * xx)).astype(np.float32); uv2 = np.concatenate([uv * [1, 0.5], uc * [1, 0.5] + [0, 0.5]])
    return own('hijab', 'hat', np.concatenate([hp['P'], C]), np.concatenate([hp['tv'], cp['tv'] + n]), uv2, np.concatenate([hp['W'], Wc]), im)


def mh_n(p): A = p['P'][p['tv']]; n = np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]); return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def visible_cull(parts, occl, keep=0.02, step=0.0032, views=72, seed=3):
    """drops every triangle that no direction can see in the rest pose (and is not next to one that is seen): point splats of all layers against depth maps from many directions"""
    rng = np.random.default_rng(seed); S = []; I = []; Tq = []; off = 0; owners = []
    for k, p in enumerate(parts):
        A = p['P'][p['tv']]; ar = np.linalg.norm(np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]), axis=1) / 2; n = np.maximum(1, np.ceil(ar / step ** 2 * 1.8).astype(int)); ix = np.repeat(np.arange(len(A)), n); r = rng.random((len(ix), 2)); f = r.sum(1) > 1; r[f] = 1 - r[f]; S.append(A[ix, 0] + (A[ix, 1] - A[ix, 0]) * r[:, :1] + (A[ix, 2] - A[ix, 0]) * r[:, 1:]); I.append(ix + off); owners.append(np.full(len(ix), k)); off += len(A)
    NN = np.concatenate([np.repeat(mh_n(p), 1, 0) for p in parts]); X = np.concatenate(S); I = np.concatenate(I); O = np.concatenate(owners); occ = np.isin(O, [k for k, p in enumerate(parts) if p['name'] in occl or p['mode'] == 'cloth' or p['name'] in ('head', 'hands', 'limbs', 'shoe', 'sock')]); vis = np.zeros(len(X), int); FN = NN[I]; g = (1 + 5 ** 0.5) / 2; lo = X.min(0) - 0.05
    for v in range(views):
        z = 1 - 2 * (v + 0.5) / views; ph = 2 * np.pi * v / g; d = np.array([np.sqrt(1 - z * z) * np.cos(ph), z, np.sqrt(1 - z * z) * np.sin(ph)]); a = np.cross(d, [0, 1, 0]) if abs(d[1]) < 0.9 else np.cross(d, [1, 0, 0]); a /= np.linalg.norm(a); b = np.cross(d, a); px = np.floor((X @ a) / (step * 1.5)).astype(int); py = np.floor((X @ b) / (step * 1.5)).astype(int); px -= px.min(); py -= py.min(); key = px * (py.max() + 1) + py; dep = X @ d; m = np.full(key.max() + 1, -1e9); np.maximum.at(m, key[occ], dep[occ]); vis += (dep > m[key] - 0.0018) & ((FN @ d) > 0.35)
    vis = vis >= 2; out = []; off = 0
    for k, p in enumerate(parts):
        s = O == k; sv = s & vis; n = len(p['tv']); ok = np.zeros(n, bool); ok[I[sv] - off] = True
        if sv.any(): C = p['P'][p['tv']]; d = np.min([cKDTree(X[sv]).query(C[:, j], distance_upper_bound=0.1 if p['name'] == 'jeans' else keep)[0] for j in range(3)], 0); ok |= np.isfinite(d)
        p['tv'] = p['tv'][ok]; p['tt'] = p['tt'][ok]; out.append((p['name'], n, int(ok.sum()))); off += n
    return out
