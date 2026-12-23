"""Fine board-marked concrete (State Farm Center): 3.2 m tile, boards 0.16 m wide with faint joints, two pour joints, rain streaks, blow holes.
Own work from seeded noise (helpers of altstone_tex.py), no photograph. Licence of the result: CC0.   python boardfine_tex.py writes public/tex/h_boardfine_{c,n,a}.webp (512 px)"""
import os, math
import numpy as np
from altstone_tex import fbm, _noise, T
def build(n=512, seed=11):
    rng = np.random.default_rng(seed); px = T / n; v = (np.arange(n) + .5) * px; V = np.repeat(v[:, None], n, 1); b = (V / .16).astype(int) % 20
    step = rng.uniform(-1, 1, 20)[b]; e = np.minimum(V % .16, .16 - V % .16); groove = np.exp(-(e / .006) ** 2); e2 = np.minimum(V % 1.6, 1.6 - V % 1.6); pour = np.exp(-(e2 / .010) ** 2)
    grain = np.stack([np.roll(_noise(n, 128, rng)[i % n], int(rng.integers(n))) for i in range(n)]); grain = (grain + np.roll(grain, 1, 1) + np.roll(grain, 2, 1) + np.roll(grain, 3, 1)) / 4
    blot = fbm(n, 4, 5, rng); streak = np.repeat(_noise(n, 64, rng)[:1], n, 0) * .6 + fbm(n, 8, 3, rng) * .4; hole = np.clip((fbm(n, 96, 2, rng) - .80) * 12, 0, 1)
    H = .0016 * step - .003 * groove - .008 * pour + .0008 * grain - .004 * hole
    g = .36 * (1 + .10 * step * .6 + .5 * (blot - .5) + .28 * (streak - .5) + .10 * (grain - .5)) * (1 - .22 * groove) * (1 - .42 * pour) * (1 - .5 * hole)
    col = g[..., None] * np.array([1.05, 1.0, .92]) * (1 + .06 * (blot[..., None] - .5) * np.array([1, 0, -1]))
    dx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / (2 * px); dr = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) / (2 * px); N = np.stack([-dx, -dr, np.ones_like(dx)], -1); N /= np.linalg.norm(N, axis=-1, keepdims=True)
    return col, N, np.clip(1 - .5 * pour - .2 * groove - .4 * hole, 0, 1), np.clip(.86 + .1 * blot, 0, 1)
if __name__ == '__main__':
    from PIL import Image
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'tex'); col, N, ao, ro = build(); tot = 0
    srgb = lambda c: np.where(c <= .0031308, 12.92 * c, 1.055 * np.clip(c, 1e-6, 1) ** (1 / 2.4) - .055)
    for s, img, q in (('c', srgb(col), 84), ('n', N * .5 + .5, 88), ('a', np.stack([ao, ro, 0 * ao], -1), 80)):
        p = f'{out}/h_boardfine_{s}.webp'; Image.fromarray((np.clip(img, 0, 1) * 255 + .5).astype(np.uint8)).save(p, quality=q, method=6); tot += os.path.getsize(p)
    print('mean linear', col.mean((0, 1)).round(4).tolist(), 'bytes', tot)
