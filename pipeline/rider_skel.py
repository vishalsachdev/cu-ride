"""Rider body for the bike: MakeHuman CC0 body (same sources as the pedestrians), converted to bike space (metres, forward is -z, +x is the rider's right),
skinned to a 19-bone skeleton and baked into a riding pose by linear blend skinning, so the runtime only moves small deltas from this bind pose.
Everything read from raw/people_src is untrusted data (parsed only). Run with `python -I`.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import people_mh as mh, people_build as pb

# bone name, parent, source rig bone whose head is the pivot
BONES = [
    ('pelvis', -1, 'root'), ('spine', 0, 'spine04'), ('chest', 1, 'spine02'), ('neck', 2, 'neck01'), ('head', 3, 'head'),
    ('clavR', 2, 'clavicle.R'), ('uarmR', 2, 'upperarm01.R'), ('farmR', 6, 'lowerarm01.R'), ('handR', 7, 'wrist.R'),
    ('clavL', 2, 'clavicle.L'), ('uarmL', 2, 'upperarm01.L'), ('farmL', 10, 'lowerarm01.L'), ('handL', 11, 'wrist.L'),
    ('thighR', 0, 'upperleg01.R'), ('shinR', 13, 'lowerleg01.R'), ('footR', 14, 'foot.R'),
    ('thighL', 0, 'upperleg01.L'), ('shinL', 16, 'lowerleg01.L'), ('footL', 17, 'foot.L'),
]
BI = {b[0]: i for i, b in enumerate(BONES)}
B_HEAD = 4
NB = len(BONES)
# MakeHuman '.R' bones sit at -x facing +z; the half turn about y puts them at +x facing -z, which is the rider's right in bike space (+x).


def simp(name):
    s = name.split('.'); base, side = s[0], (s[1] if len(s) > 1 else '')
    sd = side
    if base == 'root' or base.startswith('pelvis') or base == 'spine05': return 'pelvis'
    if base in ('spine03', 'spine04'): return 'spine'
    if base in ('spine01', 'spine02') or base.startswith('breast'): return 'chest'
    if base.startswith('neck'): return 'neck'
    if base.startswith('clavicle') or base.startswith('shoulder'): return 'clav' + sd
    if base.startswith('upperarm'): return 'uarm' + sd
    if base.startswith('lowerarm'): return 'farm' + sd
    if base == 'wrist' or base.startswith('metacarpal') or base.startswith('finger'): return 'hand' + sd
    if base.startswith('upperleg'): return 'thigh' + sd
    if base.startswith('lowerleg'): return 'shin' + sd
    if base == 'foot' or base.startswith('toe'): return 'foot' + sd
    return 'head'


def load_body(macro=None, relax=False):
    base = mh.Base()
    if not relax: pb.Body.relax_hands = lambda self, *a, **k: None
    spec = dict(macro=macro or dict(gender=1.0, age=0.44, muscle=0.5, weight=0.42, height=0.55, race=[0, 0, 1]))
    body = pb.Body(base, spec)
    return base, body


def to_bike(body, p):
    """MakeHuman decimetres -> bike space metres: feet on y=0, half turn about y so the rider faces -z"""
    q = body.to_m(np.asarray(p, float)); q = q.copy(); q[..., 0] *= -1; q[..., 2] *= -1; return q


def weights19(base, body):
    n = len(body.v); W = np.zeros((n, NB))
    for bname, lst in base.weights.items():
        j = BI[simp(bname)]
        for vi, w in lst: W[vi, j] += w
    sm = W.sum(1, keepdims=True); W = W / np.maximum(sm, 1e-6); W[sm[:, 0] < 1e-6, B_HEAD] = 1.0
    return W


def pivots19(base, body):
    return np.array([to_bike(body, body.v[base.joints[base.bones[b[2]]['head']]].mean(0)) for b in BONES])


# ---------------------------------------------------------------- rotations
def rx(a):
    c, s = np.cos(a), np.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def ry(a):
    c, s = np.cos(a), np.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rz(a):
    c, s = np.cos(a), np.sin(a); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
def swing(a, b):
    """shortest rotation taking unit a to unit b"""
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = float(a @ b)
    if c < -0.9999999:
        k = np.cross(a, [1, 0, 0]); k = k / np.linalg.norm(k) if np.linalg.norm(k) > 1e-6 else np.array([0, 0, 1.0]); return 2 * np.outer(k, k) - np.eye(3)
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + vx + vx @ vx / (1 + c)
def rodrigues(w):
    t = np.linalg.norm(w)
    if t < 1e-12: return np.eye(3)
    k = w / t; K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]); return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K
def slerp_R(R, f):
    """fraction f of rotation R"""
    from scipy.spatial.transform import Rotation as Ro
    return Ro.from_rotvec(Ro.from_matrix(R).as_rotvec() * f).as_matrix()


def two_bone(a, t, l1, l2, pole):
    d = max(abs(l1 - l2) + 0.005, min(l1 + l2 - 0.002, np.linalg.norm(t - a))); dr = (t - a) / max(np.linalg.norm(t - a), 1e-9)
    aa = (l1 * l1 - l2 * l2 + d * d) / (2 * d); h = np.sqrt(max(0, l1 * l1 - aa * aa)); pp = pole - dr * (pole @ dr); pp /= np.linalg.norm(pp)
    return a + dr * aa + pp * h


def lbs(P, N, W, R, pos, piv):
    """R (NB,3,3) world rotations, pos (NB,3) world pivots, piv (NB,3) rest pivots -> skinned points and normals"""
    out = np.zeros_like(P); on = np.zeros_like(P)
    for j in range(NB):
        w = W[:, j]
        if not (w > 1e-6).any(): continue
        sel = np.where(w > 1e-6)[0]
        out[sel] += w[sel, None] * ((P[sel] - piv[j]) @ R[j].T + pos[j])
        if N is not None: on[sel] += w[sel, None] * (N[sel] @ R[j].T)
    if N is not None:
        l = np.linalg.norm(on, axis=1, keepdims=True); on = on / np.maximum(l, 1e-9)
    return out, on


# ---------------------------------------------------------------- bike geometry (mirrors GEO in bike_model.ts)
class Bike:
    wheelR = 0.348; bb = (0.285, 0.09); crank = 0.17; pedalX = 0.112; saddle = (0.935, 0.29); hip = (1.01, 0.26)
    htA = np.radians(71); htTop = (0.80, -0.32); htLen = 0.15; bar0 = (0.0, 0.285, -0.131)
    def __init__(s):
        ux, uz = np.sin(s.htA), np.cos(s.htA); s.htBot = (s.htTop[0] - s.htLen * ux, s.htTop[1] - s.htLen * uz); s.phi = np.arctan2(uz, ux)
    def steer_to_body(s, p, steer=0.0):
        p = np.asarray(p, float); R = ry(-steer); q = R @ p; c, sn = np.cos(s.phi), np.sin(s.phi)
        return np.array([q[0], s.htBot[0] + q[1] * c - q[2] * sn, s.htBot[1] + q[1] * sn + q[2] * c])
    def grip(s, side):
        b = s.bar0; a = s.steer_to_body([side * 0.19, b[1] + 0.003, b[2] + 0.0208]); e = s.steer_to_body([side * 0.305, b[1] + 0.011, b[2] + 0.0475]); return a, e
    def pedal(s, crank, side):
        ang = crank + (0 if side > 0 else np.pi); return np.array([side * s.pedalX, s.bb[0] - s.crank * np.cos(ang) + 0.008, s.bb[1] - s.crank * np.sin(ang)])
