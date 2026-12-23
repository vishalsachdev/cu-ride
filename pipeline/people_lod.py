"""Level-of-detail reduction of a pedestrian: each part (skin, each garment, hair, shoes) is simplified by quadric edge collapse on its own,
then vertex attributes (colour, fold normal, bone weights, ao) are carried over from the original by inverse-distance blending of the 4 nearest vertices."""
import numpy as np
import fast_simplification as fs
from scipy.spatial import cKDTree
import people_build as pb


def decimate_part(p, target):
    used = np.zeros(len(p['P']), bool); used[p['T'].ravel()] = True
    remap = -np.ones(len(p['P']), np.int64); remap[used] = np.arange(used.sum())
    P = p['P'][used]; T = remap[p['T']]
    if target >= len(T) * 0.95 or len(T) < 40:
        return dict(P=P, N=p['N'][used], C=p['C'][used], R=p['R'][used], AO=p['AO'][used], W=p['W'][used], T=T, name=p['name'])
    # a closed-by-cloth shape collapses well; boundary edges are kept by a high agg value only when the target is generous
    P2, F2 = fs.simplify(P.astype(np.float32), T.astype(np.int32), target_count=int(target), agg=5)
    P2 = P2.astype(np.float64); F2 = F2.astype(np.int64)
    d, idx = cKDTree(P).query(P2, k=4); d = np.maximum(d, 1e-5); w = (1 / d); w /= w.sum(1, keepdims=True)
    def blend(A):
        A = A[used]; return (A[idx] * w[:, :, None]).sum(1) if A.ndim == 2 else (A[idx] * w).sum(1)
    near = idx[:, 0]
    N = blend(p['N']); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    return dict(P=P2, N=N, C=blend(p['C']), R=p['R'][used][near], AO=blend(p['AO']), W=blend(p['W']), T=F2, name=p['name'])


def lod_mesh(parts, budget):
    """budget: dict name -> target triangles (or 0 to drop); default key 'default' as a fraction"""
    out = []
    for p in parts:
        t = budget.get(p['name'], budget.get('*', None))
        if t is None: t = len(p['T'])
        if t == 0: continue
        out.append(decimate_part(p, t))
    return out
