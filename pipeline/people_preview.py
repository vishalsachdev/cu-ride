"""Painter's-algorithm preview of a merged pedestrian mesh (front, three-quarter, side, back) for quick checks without a browser."""
import numpy as np
from PIL import Image, ImageDraw
import people_build as pb

SLOT = {0: None, 1: (0.25, 0.17, 0.1), 2: (0.7, 0.2, 0.2), 3: (0.22, 0.3, 0.45), 4: (0.12, 0.12, 0.12), 5: (0.35, 0.45, 0.3), 6: (0.8, 0.5, 0.15), 7: None, 8: None, 9: (0.2, 0.14, 0.1), 10: (0.4, 0.4, 0.45), 11: (0.05, 0.05, 0.05)}


def shade_colours(m, slots=None):
    slots = {**SLOT, **(slots or {})}; C = m['C'].copy(); out = np.zeros((len(C), 3))
    for r in range(12):
        sel = m['R'] == r
        if not sel.any(): continue
        if slots.get(r) is None: out[sel] = C[sel]
        else: out[sel] = np.array(slots[r]) * (C[sel][:, :1] * 2.0)
    return np.clip(out * (0.55 + 0.45 * m['AO'][:, None]), 0, 1)


def render(m, views=((0, 'front'), (40, '3/4'), (90, 'side'), (180, 'back')), H=900, crop=None, slots=None, ss=2):
    col = shade_colours(m, slots); P = m['P']; N = m['N']; T = m['T']
    ymin, ymax = (0, P[:, 1].max() + 0.05) if crop is None else crop
    W = int(H * 0.5); tiles = []
    for yaw, _ in views:
        a = np.radians(yaw); c, s = np.cos(a), np.sin(a)
        X = P[:, 0] * c - P[:, 2] * s; Z = P[:, 0] * s + P[:, 2] * c; nx = N[:, 0] * c - N[:, 2] * s; nz = N[:, 0] * s + N[:, 2] * c
        sc = H * ss / (ymax - ymin); px = (X * sc + W * ss / 2); py = (ymax - P[:, 1]) * sc
        L = np.array([-0.35, 0.55, 0.75]); L /= np.linalg.norm(L)
        lit = np.clip(nx * L[0] + N[:, 1] * L[1] + nz * L[2], 0, 1) * 0.8 + 0.25
        im = Image.new('RGB', (W * ss, H * ss), (150, 165, 180)); d = ImageDraw.Draw(im)
        zc = Z[T].mean(1); order = np.argsort(zc)  # far (smaller z after rotation = behind) first
        cam_n = ((X[T[:, 1]] - X[T[:, 0]]) * (py[T[:, 2]] - py[T[:, 0]]) - (X[T[:, 2]] - X[T[:, 0]]) * (py[T[:, 1]] - py[T[:, 0]]))
        for t in order:
            tri = T[t]; fc = (col[tri] * lit[tri][:, None]).mean(0)
            d.polygon([(px[i], py[i]) for i in tri], fill=tuple(int(x * 255) for x in np.clip(fc ** (1 / 1.0), 0, 1)))
        tiles.append(im.resize((W, H), Image.LANCZOS))
    out = Image.new('RGB', (W * len(tiles), H))
    for i, t in enumerate(tiles): out.paste(t, (i * W, 0))
    return out
