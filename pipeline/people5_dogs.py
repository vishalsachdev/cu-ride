"""Own dog models (no outside data): three builds as smooth unions of tapered capsules, meshed with surface nets, reduced with meshoptimizer, skinned to 18 bones.
.venv/bin/python -I pipeline/people5_dogs.py OUTDIR  ->  dogs.bin + dogs.json     vertex 24 bytes: pos i16x3 (1/8192 m), pad i16, normal i8x3, ao u8, masks u8x3 (pale, dark, bare skin or eye), pad, bones u8x4, weights u8x4
"""
import sys, os, json, subprocess, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); MO = os.path.join(HERE, '..', 'raw', 'people5_src', 'node', 'node_modules', 'meshoptimizer', 'index.js')
BONES = ['rump', 'chest', 'neck', 'head', 'tail1', 'tail2'] + [n + s for s in 'LR' for n in ('fU', 'fL', 'fP')] + [n + s for s in 'LR' for n in ('hU', 'hL', 'hP')]
B = {n: i for i, n in enumerate(BONES)}


def build(kind):
    lab = kind == 'labrador'; shp = kind == 'shepherd'; small = kind == 'terrier'
    k = dict(labrador=1.0, shepherd=1.08, terrier=0.60)[kind]; leg = dict(labrador=0.0, shepherd=0.02, terrier=-0.10)[kind]; fat = dict(labrador=1.06, shepherd=0.96, terrier=1.10)[kind]
    J = {}  # joints of the left side; y above ground before the body is lifted or lowered by leg
    J['S'] = (0.078, 0.455, 0.185); J['E'] = (0.082, 0.325, 0.125); J['W'] = (0.074, 0.105, 0.155); J['P'] = (0.074, 0.026, 0.185)
    J['H'] = (0.070, 0.455, -0.215); J['K'] = (0.084, 0.315, -0.150); J['A'] = (0.076, 0.155, -0.275); J['Q'] = (0.076, 0.026, -0.245)
    yb = leg
    def up(p, f=1): return np.array([p[0], p[1] + yb * f, p[2]])
    J = dict(S=up(J['S']), E=up(J['E'], .62), W=up(J['W'], .12), P=np.array(J['P']), H=up(J['H']), K=up(J['K'], .62), A=up(J['A'], .22), Q=np.array(J['Q']))
    drop = -0.02 if shp else 0; prim = []  # (bone, a, b, ra, rb, flat xyz)
    def cap(b, a, c, ra, rb, sx=1.0, tag=''): prim.append((B[b], np.array(a, float), np.array(c, float), ra, rb, sx, tag))
    y = lambda v: v + yb
    cap('chest', (0, y(.445), .19), (0, y(.47), .02), .112 * fat, .100 * fat, .92); cap('chest', (0, y(.395), .17), (0, y(.42), .03), .092 * fat, .085 * fat, .86); cap('chest', (0, y(.47), .24), (0, y(.44), .20), .080, .09, .9)
    cap('rump', (0, y(.475), .02), (0, y(.47 + drop), -.21), .094 * fat, .088 * fat, .92); cap('rump', (0, y(.44), 0), (0, y(.455 + drop), -.16), .083 * fat, .070 * fat, .86)
    up_n = 0.035 if (shp or small) else 0.0; hx, hz = y(.70 + up_n), .395 - (.03 if (shp or small) else 0)
    cap('neck', (0, y(.50), .20), (0, hx - .035, hz - .035), .092 * (1.1 if shp else 1), .064 * (1.12 if shp else 1), .92); cap('neck', (0, y(.44), .24), (0, hx - .06, hz + .0), .075, .046, .9)
    hs = 1.12 if small else 1.0; cap('head', (0, hx, hz - .01), (0, hx - .005, hz + .045), .064 * hs, .054 * hs, 1.02); mz = .150 if shp else .118 if lab else .098; cap('head', (0, hx - .022, hz + .05), (0, hx - .038, hz + .05 + mz), .043 if not shp else .040, .031 if not shp else .025, .92); cap('head', (0, hx - .046, hz + .04), (0, hx - .058, hz + .03 + mz * .9), .024, .017, 1.0)
    cap('head', (0, hx - .020, hz + .058 + mz), (0, hx - .028, hz + .062 + mz), .0135, .012, 1.25, 'nose')
    for s in (1, -1):
        cap('head', (s * .0335, hx + .012, hz + .057), (s * .0345, hx + .012, hz + .058), .0105, .0105, 1.0, 'eye')
        if lab:
            for q in np.linspace(0, 1, 5): cap('head', (s * (.052 + .022 * min(1, q * 2)), hx + .036 - .078 * q, hz - .012 + .012 * q), (s * (.054 + .022 * min(1, q * 2)), hx + .030 - .078 * q, hz + .020 + .006 * q), .010 + .004 * np.sin(q * 3.1), .009, 1.0, 'ear')
        else:
            H = .098 if shp else .070; w0 = .026 if shp else .025
            for q in np.linspace(0, 1, 7): w = w0 * (1 - q) ** .8; cap('head', (s * (.036 + .012 * q) - w * .8, hx + .042 + H * q, hz - .012 - .004 * q), (s * (.036 + .012 * q) + w * .8, hx + .042 + H * q, hz - .008 - .004 * q), .010 * (1 - .55 * q), .010 * (1 - .55 * q), 1.0, 'ear')
    ty = y(.505 + drop)
    if lab: T = [(0, ty, -.285), (0, ty - .03, -.43), (0, ty - .05, -.60)]; R = (.030, .025, .012)
    elif shp: T = [(0, ty - .01, -.285), (0, ty - .16, -.40), (0, ty - .30, -.43)]; R = (.034, .046, .018)
    else: T = [(0, ty + .01, -.27), (0, ty + .10, -.33), (0, ty + .19, -.31)]; R = (.027, .026, .012)
    cap('tail1', T[0], T[1], R[0], R[1]); cap('tail2', T[1], T[2], R[1], R[2]); th = .072 if not small else .066
    for s, S in ((1, 'L'), (-1, 'R')):
        m = lambda n: J[n] * np.array([s, 1, 1]); cap('fU' + S, m('S'), m('E'), .060, .040, .8); cap('fL' + S, m('E'), m('W'), .037, .0235, .95); cap('fP' + S, m('W'), m('P') + np.array([0, .006, -.012]), .0235, .025, 1.0); cap('fP' + S, m('P') + np.array([0, -.002, -.008]), m('P') + np.array([0, -.004, .022]), .0255, .021, 1.15, 'paw')
        cap('hU' + S, m('H'), m('K'), .084, .056, .72); cap('hL' + S, m('K'), m('A'), .050, .025, .85); cap('hP' + S, m('A'), m('Q') + np.array([0, .006, -.012]), .0245, .0235, .95); cap('hP' + S, m('Q') + np.array([0, -.002, -.008]), m('Q') + np.array([0, -.004, .022]), .0250, .021, 1.15, 'paw')
    return prim, J, dict(neck=[0, y(.49), .20], head=[0, hx - .03, hz - .035], tail1=list(T[0]), tail2=list(T[1]), chest=[0, y(.46), .02], rump=[0, y(.46), -.2]), k


def dist(X, p):
    b, a, c, ra, rb, sx, tag = p; q = X - a; d = c - a; q = q * np.array([1 / sx, 1, 1]); d = d * np.array([1 / sx, 1, 1]); t = np.clip((q @ d) / max(d @ d, 1e-12), 0, 1); return (np.linalg.norm(q - t[:, None] * d, axis=1) - (ra + (rb - ra) * t)) * min(1, sx)


def field(X, prim, fur):
    """smooth union: the exponential blend, tighter for the small parts of the head"""
    big = np.full(len(X), 0.0); K = 0.016; hard = np.full(len(X), 9.0)
    for p in prim:
        d = dist(X, p)
        if p[6] in ('nose', 'eye'): hard = np.minimum(hard, d)
        elif p[6] == 'ear': big += np.exp(-np.clip(d / 0.007, -40, 60))
        else: big += np.exp(-np.clip(d / K, -40, 60))
    s = -K * np.log(np.maximum(big, 1e-30)); s = np.where(big > 0, s, 9) + 0.004
    n = np.sin(X[:, 0] * 95 + 3 * np.sin(X[:, 1] * 40)) * np.sin(X[:, 1] * 110 + X[:, 2] * 35) * np.sin(X[:, 2] * 60 + 2); s = s + n * fur * np.clip((X[:, 1] - 0.12) / 0.1, 0, 1); return np.minimum(s, hard)


def nets(f, lo, h):
    """naive surface nets on the grid of values f"""
    s = f < 0; nx, ny, nz = f.shape; c = np.zeros((nx - 1, ny - 1, nz - 1), int); P = np.zeros(c.shape + (3,)); cn = np.zeros(c.shape)
    for i in (0, 1):
        for j in (0, 1):
            for k in (0, 1): c += s[i:nx - 1 + i, j:ny - 1 + j, k:nz - 1 + k]
    for ax in range(3):
        for u in (0, 1):
            for v in (0, 1):
                o = [0, 0, 0]; o[(ax + 1) % 3] = u; o[(ax + 2) % 3] = v; e = o.copy(); e[ax] = 1; a = f[o[0]:nx - 1 + o[0], o[1]:ny - 1 + o[1], o[2]:nz - 1 + o[2]]; b = f[e[0]:nx - 1 + e[0], e[1]:ny - 1 + e[1], e[2]:nz - 1 + e[2]]; m = (a < 0) != (b < 0); t = np.where(m, a / np.where(m, a - b, 1), 0); q = np.zeros(c.shape + (3,)); q[..., (ax + 1) % 3] = u; q[..., (ax + 2) % 3] = v; q[..., ax] = t; P += q * m[..., None]; cn += m
    act = (c > 0) & (c < 8); idx = np.full(c.shape, -1); idx[act] = np.arange(act.sum()); V = (np.argwhere(act) + P[act] / cn[act][:, None]) * h + lo; F = []
    for ax in range(3):
        a = s; sl0 = [slice(1, -1)] * 3; sl0[ax] = slice(0, -1); sl1 = [slice(1, -1)] * 3; sl1[ax] = slice(1, None); A = a[tuple(sl0)]; Bb = a[tuple(sl1)]; g = np.argwhere(A != Bb) + np.array([0 if q == ax else 1 for q in range(3)]); w = A[A != Bb]; u = np.zeros(3, int); u[(ax + 1) % 3] = 1; v = np.zeros(3, int); v[(ax + 2) % 3] = 1; I = lambda z: idx[z[:, 0], z[:, 1], z[:, 2]]; q0, q1, q2, q3 = I(g), I(g - u), I(g - u - v), I(g - v); t1 = np.stack([q0, q1, q2], 1); t2 = np.stack([q0, q2, q3], 1); t = np.concatenate([t1, t2]); ww = np.concatenate([w, w]); t[~ww] = t[~ww][:, ::-1]; F.append(t)
    return V, np.concatenate(F)


def reduce(V, N, A, F, n):
    tmp = tempfile.mkdtemp(); at = np.concatenate([N, A[:, :2]], 1).astype('<f4'); bl = V.astype('<f4').tobytes(); j = dict(nv=len(V), ni=F.size, t=n, lock=False, uvw=0.5, p=0, a=len(bl)); bl += at.tobytes(); j['i'] = len(bl); bl += F.astype('<u4').tobytes(); js, bi, ou = (os.path.join(tmp, f) for f in ('j.json', 'j.bin', 'o.bin')); open(js, 'w').write(json.dumps([j])); open(bi, 'wb').write(bl); subprocess.run(['node', os.path.join(HERE, 'people5_simplify.mjs'), MO, js, bi, ou], check=True, capture_output=True); t = np.fromfile(ou, '<u4').reshape(-1, 3); u, inv = np.unique(t, return_inverse=True); return u, inv.reshape(-1, 3)


if __name__ == '__main__':
    out = sys.argv[1]; blob = bytearray(); meta = []
    for kind in ('labrador', 'shepherd', 'terrier'):
        prim, J, piv, k = build(kind); h = 0.0062; lo = np.array([-.17, -.02, -.66]); hi = np.array([.17, .95, .66]); n = np.ceil((hi - lo) / h).astype(int); g = np.stack(np.meshgrid(*[np.arange(m) for m in n], indexing='ij'), -1).reshape(-1, 3) * h + lo; fur = dict(labrador=.0012, shepherd=.0035, terrier=.0042)[kind]
        f = np.full(len(g), 1.0); near = np.min([dist(g, p) for p in prim], 0) < 0.05; f[near] = field(g[near], prim, fur); V, F = nets(f.reshape(n), lo, h); V[:, 1] = np.maximum(V[:, 1], 0.001)
        e = 1e-3; N = np.stack([field(V + d, prim, fur) - field(V - d, prim, fur) for d in np.eye(3) * e], 1); N /= np.linalg.norm(N, axis=1, keepdims=True); T = V[F]; fn = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); bad = (fn * N[F].mean(1)).sum(1) < 0
        if bad.mean() > .5: F = F[:, ::-1]
        D = np.stack([dist(V, p) for p in prim], 1); tags = [p[6] for p in prim]; bone = np.array([p[0] for p in prim]); W = np.zeros((len(V), len(BONES))); dm = D.min(1, keepdims=True); E = np.exp(-(D - dm) / 0.014)
        for b in range(len(BONES)): W[:, b] = E[:, bone == b].max(1) if (bone == b).any() else 0
        for t in ('nose', 'eye', 'ear'): r = D[:, [i for i, q in enumerate(tags) if q == t]].min(1) < 0.004; W[r] = 0; W[r, B['head']] = 1
        W[V[:, 0] > .02] *= np.array([0 if b.endswith('R') else 1 for b in BONES]); W[V[:, 0] < -.02] *= np.array([0 if b.endswith('L') else 1 for b in BONES]); o = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, o, 1); w /= w.sum(1, keepdims=True)
        # masks: pale (belly, throat, muzzle side, inner legs, tail underside), dark (saddle, mask, ears), bare (nose, eyes)
        dt = lambda t: D[:, [i for i, q in enumerate(tags) if q == t]].min(1); yb = piv['chest'][1]; s = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1)); wob = .012 * np.sin(V[:, 2] * 60) * np.sin(V[:, 1] * 50 + V[:, 0] * 30)
        pale = np.maximum(s(.02, -.09, V[:, 1] - yb + wob) * (np.abs(V[:, 0]) < .2) * s(.0, -.5, N[:, 1] - .25), s(yb - .22, yb - .33, V[:, 1])); hd = W[:, B['head']] / np.maximum(W.sum(1), 1e-9); hz = piv['head']; pale = np.maximum(pale, hd * s(-.02, -.05, V[:, 1] - hz[1] - .02 + wob * .5)); dark = s(-.005, .05, V[:, 1] - yb + wob) * (1 - hd) * s(.32, .20, V[:, 2]); dark = np.maximum(dark, (dt('ear') < .006) * .9); dark = np.maximum(dark, hd * s(hz[2] + .10, hz[2] + .15, V[:, 2]) * .8); tl = (W[:, B['tail1']] + W[:, B['tail2']]) / np.maximum(W.sum(1), 1e-9); dark = np.maximum(dark, tl * s(-.3, .4, N[:, 1] - N[:, 2] * .5)); bare = np.where(dt('eye') < .0015, 1.0, np.where(dt('nose') < .002, .6, 0)); M = np.stack([pale, dark, bare], 1)
        # occlusion: how much of the field lies in front of the surface
        ao = np.clip(np.mean([np.clip(field(V + N * r, prim, 0) / r, 0, 1) for r in (.03, .07)], 0) * 1.15, .25, 1); ent = dict(id=kind, k=k, joints={a: np.round(b, 4).tolist() for a, b in J.items()}, piv={a: np.round(b, 4).tolist() for a, b in piv.items()}, lods=[])
        for tn in (5200, 1100):
            u, t = reduce(V, N, M, F, tn); v = np.zeros(len(u), dtype=[('p', '<i2', 3), ('x', '<i2'), ('n', 'i1', 3), ('ao', 'u1'), ('m', 'u1', 3), ('y', 'u1'), ('b', 'u1', 4), ('w', 'u1', 4)]); v['p'] = np.round(V[u] * 8192); v['n'] = np.round(N[u] * 127); v['ao'] = np.round(ao[u] * 255); v['m'] = np.round(M[u] * 255); v['b'] = o[u]; q = np.round(w[u] * 255).astype(int); q[:, 0] += 255 - q.sum(1); v['w'] = np.clip(q, 0, 255); ent['lods'].append(dict(v=len(u), t=len(t), vo=len(blob), io=len(blob) + v.nbytes)); blob += v.tobytes() + t.astype('<u2').tobytes()
            while len(blob) % 4: blob += b'\0'
        meta.append(ent); print(kind, len(V), [(l['v'], l['t']) for l in ent['lods']], flush=True)
    open(out + '/dogs.bin', 'wb').write(blob); json.dump(dict(stride=24, bones=BONES, dogs=meta), open(out + '/dogs.json', 'w'), separators=(',', ':')); print('bytes', len(blob))
