"""MakeHuman data readers for the pedestrian pipeline: base mesh, macro targets, skeleton, weights, clothes fitting.
Everything read here is untrusted data from raw/people_src (CC0 MakeHuman assets): only parsed as numbers and text, never executed.
Run with `python -I`. Units: MakeHuman uses decimetres, the exported world uses metres (x east/right, y up, z forward).
"""
import json, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '..', 'raw', 'people_src')
D = os.path.join(RAW, 'mhrepo', 'makehuman', 'data')
A = os.path.join(RAW, 'mh', 'ex')


def load_obj(path):
    """-> dict(v (n,3) float, uv (m,2), f list of (vidx[], uvidx[]) , g list of (name, firstface))"""
    v, uv, f, g = [], [], [], []
    with open(path) as fh:
        for line in fh:
            if line.startswith('v '):
                v.append([float(x) for x in line.split()[1:4]])
            elif line.startswith('vt '):
                uv.append([float(x) for x in line.split()[1:3]])
            elif line.startswith('f '):
                vi, ti = [], []
                for tok in line.split()[1:]:
                    p = tok.split('/')
                    vi.append(int(p[0]) - 1)
                    ti.append(int(p[1]) - 1 if len(p) > 1 and p[1] else -1)
                f.append((vi, ti))
            elif line.startswith('g '):
                g.append((line.split()[1], len(f)))
    return dict(v=np.array(v, np.float64), uv=np.array(uv, np.float64).reshape(-1, 2), f=f, g=g)


def tri_faces(faces):
    """quads -> triangles; returns (vidx (T,3), uvidx (T,3))"""
    tv, tt = [], []
    for vi, ti in faces:
        for k in range(1, len(vi) - 1):
            tv.append([vi[0], vi[k], vi[k + 1]])
            tt.append([ti[0], ti[k], ti[k + 1]])
    return np.array(tv, np.int64), np.array(tt, np.int64)


_tcache = {}


def load_target(rel):
    if rel in _tcache:
        return _tcache[rel]
    idx, dl = [], []
    with open(os.path.join(D, 'targets', rel + '.target')) as fh:
        for line in fh:
            if line.startswith('#') or not line.strip():
                continue
            p = line.split()
            idx.append(int(p[0])); dl.append([float(p[1]), float(p[2]), float(p[3])])
    r = (np.array(idx, np.int64), np.array(dl, np.float64))
    _tcache[rel] = r
    return r


def macro_weights(gender, age, muscle, weight, height, prop, race):
    """MakeHuman slider values (0..1; 0.5 = average) -> list of (target path, weight). race = (african, asian, caucasian) summing to 1."""
    gw = {'female': 1 - gender, 'male': gender}
    if age < 0.5:
        young = min(1.0, max(0.0, (age - 0.1875) / (0.5 - 0.1875))); baby = max(0.0, 1 - age / 0.1875); child = max(0.0, 1 - baby - young); old = 0.0
    else:
        old = (age - 0.5) / 0.5; young = 1 - old; baby = child = 0.0
    aw = {'baby': baby, 'child': child, 'young': young, 'old': old}
    mw = {'minmuscle': max(0, 1 - 2 * muscle), 'maxmuscle': max(0, 2 * muscle - 1)}; mw['averagemuscle'] = 1 - mw['minmuscle'] - mw['maxmuscle']
    ww = {'minweight': max(0, 1 - 2 * weight), 'maxweight': max(0, 2 * weight - 1)}; ww['averageweight'] = 1 - ww['minweight'] - ww['maxweight']
    hw = {'minheight': max(0, 1 - 2 * height), 'maxheight': max(0, 2 * height - 1)}
    pw = {'uncommonproportions': max(0, 1 - 2 * prop), 'idealproportions': max(0, 2 * prop - 1)}
    out = []
    for g, gv in gw.items():
        for a, av in aw.items():
            if gv * av <= 0: continue
            for ri, r in enumerate(('african', 'asian', 'caucasian')):
                if race[ri] > 0: out.append((f'macrodetails/{r}-{g}-{a}', race[ri] * gv * av))
            for m, mv in mw.items():
                for w, wv in ww.items():
                    b = gv * av * mv * wv
                    if b <= 0: continue
                    out.append((f'macrodetails/universal-{g}-{a}-{m}-{w}', b))
                    for h, hv in hw.items():
                        if hv > 0: out.append((f'macrodetails/height/{g}-{a}-{m}-{w}-{h}', b * hv))
                    for p, pv in pw.items():
                        if pv > 0: out.append((f'macrodetails/proportions/{g}-{a}-{m}-{w}-{p}', b * pv))
    return out


def morph(base_v, targets):
    v = base_v.copy()
    for rel, w in targets:
        if w <= 1e-5: continue
        try: i, d = load_target(rel)
        except FileNotFoundError: continue
        if len(i): v[i] += d * w
    return v


class Base:
    """hm08 base mesh: 13380 body vertices (+ helper geometry), skeleton and weights."""
    def __init__(self):
        o = load_obj(os.path.join(D, '3dobjs', 'base.obj'))
        self.v0 = o['v']; self.uv = o['uv']
        s, e = o['g'][0][1], o['g'][1][1]  # the first group is the body; later groups are helper geometry
        self.faces = o['f'][s:e]
        self.tv, self.tt = tri_faces(self.faces)
        self.nbody = int(self.tv.max()) + 1
        sk = json.load(open(os.path.join(D, 'rigs', 'default.mhskel')))
        self.bones = sk['bones']; self.joints = sk['joints']
        wj = json.load(open(os.path.join(D, 'rigs', 'default_weights.mhw')))['weights']
        self.weights = wj

    def joint(self, v, name):
        return v[self.joints[name]].mean(axis=0)


def parse_mhclo(path):
    d = dict(verts=[], delete=[], scale={}, files={})
    mode = None
    for line in open(path):
        line = line.rstrip()
        if line.startswith('#') or not line.strip(): continue
        p = line.split()
        if p[0] == 'verts': mode = 'verts'; continue
        if p[0] == 'delete_verts': mode = 'del'; continue
        if p[0] in ('x_scale', 'y_scale', 'z_scale'):
            d['scale'][p[0][0]] = (int(p[1]), int(p[2]), float(p[3])); continue
        if p[0] in ('obj_file', 'vertexboneweights_file', 'material', 'name', 'z_depth', 'basemesh'):
            d['files'][p[0]] = p[1]; continue
        if mode == 'verts' and len(p) >= 9:
            d['verts'].append(p)
        elif mode == 'verts' and len(p) == 1:
            d['verts'].append([p[0], p[0], p[0], '1', '0', '0', '0', '0', '0'])  # single-vertex binding (eyes)
        elif mode == 'del':
            t = p; k = 0
            while k < len(t):
                if k + 2 < len(t) and t[k + 1] == '-':
                    d['delete'].append((int(t[k]), int(t[k + 2]))); k += 3
                else:
                    try: d['delete'].append((int(t[k]), int(t[k])))
                    except ValueError: pass
                    k += 1
        else:
            mode = None
    return d


class Clothes:
    """A proxy asset (clothes, hair, shoes, eyes) bound to the base mesh with the .mhclo triple-vertex weights."""
    def __init__(self, folder, name):
        self.path = os.path.join(A, folder, name)
        self.name = name
        self.mhclo = parse_mhclo(os.path.join(self.path, name + '.mhclo'))
        self.obj = load_obj(os.path.join(self.path, self.mhclo['files']['obj_file']))
        vs = self.mhclo['verts']
        self.bind = np.array([[int(x) for x in p[0:3]] for p in vs], np.int64)
        self.bw = np.array([[float(x) for x in p[3:6]] for p in vs], np.float64)
        self.off = np.array([[float(x) for x in p[6:9]] for p in vs], np.float64)
        self.tv, self.tt = tri_faces(self.obj['f'])
        self.uv = self.obj['uv']
        self.mhw = None
        wf = self.mhclo['files'].get('vertexboneweights_file')
        if wf: self.mhw = json.load(open(os.path.join(self.path, wf)))['weights']
        self.delete = np.zeros(0, np.int64)
        if self.mhclo['delete']:
            self.delete = np.concatenate([np.arange(a, b + 1) for a, b in self.mhclo['delete']])

    def fit(self, v_base0, v_base):
        """positions of the proxy vertices on a morphed body. Scale factors: ratio of two reference-vertex distances (morphed / original)."""
        sc = np.ones(3)
        for k, ax in (('x', 0), ('y', 1), ('z', 2)):
            a, b, s = self.mhclo['scale'][k]
            d0 = abs(v_base0[a, ax] - v_base0[b, ax]); d1 = abs(v_base[a, ax] - v_base[b, ax])
            sc[ax] = d1 / d0 if d0 > 1e-9 else 1.0
        P = (v_base[self.bind] * self.bw[:, :, None]).sum(1) + self.off * sc
        return P


def vertex_normals(v, tv):
    n = np.zeros_like(v)
    fn = np.cross(v[tv[:, 1]] - v[tv[:, 0]], v[tv[:, 2]] - v[tv[:, 0]])
    for k in range(3): np.add.at(n, tv[:, k], fn)
    l = np.linalg.norm(n, axis=1, keepdims=True); l[l < 1e-12] = 1
    return n / l
