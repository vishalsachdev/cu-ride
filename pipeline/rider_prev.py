"""Painter's-algorithm preview for the rider (any view direction, per-vertex colour) so the pipeline can be checked without a browser."""
import numpy as np
from PIL import Image, ImageDraw


def render(P, N, T, C, views, size=700, centre=None, span=None, bg=(150, 165, 180), light=(-0.4, 0.6, 0.7)):
    """views: list of (yaw_deg, pitch_deg); yaw 0 looks along -z (from behind the rider, toward the front)"""
    centre = P.mean(0) if centre is None else np.asarray(centre); span = (np.ptp(P, axis=0).max() * 1.05) if span is None else span
    L = np.array(light, float); L /= np.linalg.norm(L); tiles = []
    for yaw, pit in views:
        a, b = np.radians(yaw), np.radians(pit)
        Ry = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]]); Rp = np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]])
        M = Rp @ Ry; Q = (P - centre) @ M.T; NN = N @ M.T
        sc = size / span; px = Q[:, 0] * sc + size / 2; py = size / 2 - Q[:, 1] * sc; z = Q[:, 2]
        im = Image.new('RGB', (size, size), bg); d = ImageDraw.Draw(im)
        tri = T; zc = z[tri].mean(1); order = np.argsort(zc)  # camera looks along -z after M: larger z is nearer
        e1 = Q[tri[:, 1]] - Q[tri[:, 0]]; e2 = Q[tri[:, 2]] - Q[tri[:, 0]]; fn = np.cross(e1, e2)
        lit = np.clip(NN @ (M @ L), 0, 1) * 0.75 + 0.3
        for t in order:
            if fn[t, 2] <= 0: continue
            i = tri[t]; c = (C[i].mean(0) * lit[i].mean()); d.polygon([(px[k], py[k]) for k in i], fill=tuple(int(x * 255) for x in np.clip(c, 0, 1)))
        tiles.append(im)
    out = Image.new('RGB', (size * len(tiles), size))
    for i, t in enumerate(tiles): out.paste(t, (i * size, 0))
    return out
