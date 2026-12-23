"""Small helpers shared by the rider builders: colours, the body context, and MakeHuman proxies (hair, eyebrows, eyes) fitted to the body."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import rider_skel as rs, people_mh as mh, people_build as pb

CLOTH, SKIN, HARD, REFL, GLOVE = 0, 1, 2, 3, 4
B = rs.BI


def hexc(h): return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], float) / 255.0
def srgb2lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def col(h): return srgb2lin(hexc(h))


class Ctx:
    def __init__(self, base, body, P0, N0, W, piv):
        self.base, self.body, self.P0, self.N0, self.W, self.piv = base, body, P0, N0, W[:base.nbody], piv; self.Wfull = W
        self.dom = self.W.argmax(1); self.nb = base.nbody; self.tv = base.tv

    def dom_in(self, names): return np.isin(self.dom, [B[n] for n in names])

    def axis_t(self, a, b, P=None):
        """coordinate along a->b (0 at a, 1 at b) of every vertex"""
        P = self.P0 if P is None else P; ax = self.piv[B[b]] - self.piv[B[a]]; L = np.linalg.norm(ax); return ((P - self.piv[B[a]]) @ (ax / L)) / L


def smooth01(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def part(name, P, N, C, R, W, T, AO=None):
    return dict(P=P, N=N, C=C, R=R, W=W, T=T, AO=np.ones(len(P)) if AO is None else AO, name=name)


def shell(ctx, name, mask, off, region, colour, project=None):
    """offset copy of the body surface over mask (bool per body vertex). project(Q) -> (Q, dead): vertices are moved onto cutting planes;
    a triangle is dropped when all three of its vertices are dead."""
    nb = ctx.nb; Q = ctx.P0 + ctx.N0 * (off if np.ndim(off) else np.full(nb, off))[:, None]; dead = np.zeros(nb, bool)
    if project is not None: Q, dead = project(Q)
    tv = ctx.tv; tri = tv[mask[tv].all(1) & ~dead[tv].all(1)]
    return part(name, Q, ctx.N0.copy(), np.tile(colour, (nb, 1)) if np.ndim(colour) == 1 else colour, np.full(nb, region, np.int32), ctx.W.copy(), tri)


def plane_cut(ctx, Q, a, b, t_cut, sel):
    """vertices sel with coordinate t > t_cut along bone a->b are moved onto the plane t = t_cut; returns Q, beyond"""
    ax = ctx.piv[B[b]] - ctx.piv[B[a]]; L = np.linalg.norm(ax); u = ax / L; o = ctx.piv[B[a]]
    t = ((Q - o) @ u) / L; beyond = (t > t_cut) & sel; Q = Q.copy(); Q[beyond] -= np.outer((t[beyond] - t_cut) * L, u); return Q, beyond


# ---------------------------------------------------------------- proxies
def proxy(ctx, folder, name, region, colour=None, cull_alpha=0.0, tint_grey=None):
    base, body = ctx.base, ctx.body; cl = mh.Clothes(folder, name); nbv = ctx.W.shape[0]
    P = rs.to_bike(body, cl.fit(base.v0, body.v)); N = mh.vertex_normals(P, cl.tv)
    Wfull = ctx.Wfull
    W = (Wfull[cl.bind] * cl.bw[:, :, None]).sum(1)
    mpath = os.path.join(cl.path, cl.mhclo['files'].get('material') or [f for f in os.listdir(cl.path) if f.endswith('.mhmat')][0]); tex = {}
    for ln in open(mpath).read().split('\n'):
        q = ln.split()
        if len(q) == 2 and q[0] in ('diffuseTexture',): tex[q[0]] = os.path.join(os.path.dirname(mpath), q[1])
    C = np.full((len(P), 3), 0.5); A = np.ones(len(P))
    if colour is None and 'diffuseTexture' in tex and os.path.exists(tex['diffuseTexture']):
        rgba = pb.vert_uv_colour(len(P), cl.tv, cl.tt, cl.uv, pb.img(tex['diffuseTexture'])); C = srgb2lin(rgba[:, :3]); A = rgba[:, 3]
    elif colour is not None:
        C = np.tile(colour, (len(P), 1))
        if cull_alpha > 0 and 'diffuseTexture' in tex and os.path.exists(tex['diffuseTexture']): A = pb.vert_uv_colour(len(P), cl.tv, cl.tt, cl.uv, pb.img(tex['diffuseTexture']))[:, 3]
    T = cl.tv
    if cull_alpha > 0: T = T[A[T].max(1) >= cull_alpha]
    return part(name, P, N, C, np.full(len(P), region, np.int32), W, T), cl
