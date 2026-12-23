"""Rock-faced broken ashlar for Altgeld Hall: one stone LAYOUT used twice, so that geometry and texture agree.

  layout()            the stones of one 3.2 m x 3.2 m tile: [(u0, v0, u1, v1), ...] in metres, v up
  python altstone_tex.py   writes public/tex/h_altstone_{c,n,a}.webp (512 px; the app uses 512)

Own work: made here from seeded noise with numpy, no photograph and no third-party texture went in. Stone sizes, colours (dark weather crust over buff-brown
sandstone, pale pinkish pointing) were judged by eye from the Commons photographs listed in altgeld.md. Licence of the result: CC0.
Tile 3.2 m divides 64 m, which kit.py needs to keep UVs of separate parts in step.
"""
import os, sys, math
import numpy as np
T = 3.2          # tile, metres
JOINT = 0.016    # width of the pointing
def layout(seed=23):
    rng = np.random.default_rng(seed); out = []
    hs = [0.30, 0.40, 0.24, 0.42, 0.34, 0.22, 0.44, 0.30, 0.36, 0.0]; hs[-1] = T - sum(hs[:-1])   # courses, about 0.25 to 0.45 m as in the photographs
    v = 0.0
    for h in hs:
        u = off = rng.random() * 0.5; end = off + T; pieces = []
        while end - u > 1e-6:
            w = float(np.clip(rng.gamma(9, 0.072), 0.34, 1.05))
            if end - u - w < 0.34: w = end - u
            if w > 1.15: w = w / 2
            pieces.append((u, u + w)); u += w
        for a, b in pieces:
            if h > 0.35 and rng.random() < 0.42:      # broken courses: two thin stones, the joints above and below do not line up
                k = h * rng.uniform(0.42, 0.6); out.append((a, v, b, v + k))
                if b - a > 0.8: c = a + (b - a) * rng.uniform(0.38, 0.62); out += [(a, v + k, c, v + h), (c, v + k, b, v + h)]
                else: out.append((a, v + k, b, v + h))
            else: out.append((a, v, b, v + h))
        v += h
    return out          # u may run past T: the tile repeats
def _noise(n, freq, rng):
    """Tiling value noise, freq cells across."""
    g = rng.random((freq, freq)); x = np.arange(n) / n * freq; i = np.floor(x).astype(int); f = x - i; f = f * f * (3 - 2 * f); i0, i1 = i % freq, (i + 1) % freq
    a = g[np.ix_(i0, i0)] * (1 - f)[None] + g[np.ix_(i0, i1)] * f[None]; b = g[np.ix_(i1, i0)] * (1 - f)[None] + g[np.ix_(i1, i1)] * f[None]; return a * (1 - f)[:, None] + b * f[:, None]
def fbm(n, f0, oct, rng, gain=.55):
    s = np.zeros((n, n)); a = 1; t = 0
    for k in range(oct): s += a * _noise(n, f0 * 2 ** k, rng); t += a; a *= gain
    return s / t
def build(n=1024, seed=5):
    rng = np.random.default_rng(seed); px = T / n; uu = (np.arange(n) + .5) * px; vv = T - (np.arange(n) + .5) * px      # row 0 = top of the tile
    U, V = np.meshgrid(uu, vv); wob = 0.010
    Uw = U + wob * (fbm(n, 24, 3, rng) - .5) * 2; Vw = V + wob * (fbm(n, 24, 3, rng) - .5) * 2
    H = np.zeros((n, n)); col = np.zeros((n, n, 3)); mask = np.zeros((n, n))
    big = fbm(n, 10, 5, rng); fine = fbm(n, 64, 4, rng, .7); mid = np.abs(fbm(n, 18, 4, rng, .6) - .5) * 2.2; streak = _noise(n, 12, rng); grain = fbm(n, 200, 2, rng, .8)
    buff = np.array([.40, .285, .175]); brown = np.array([.285, .20, .13]); grey = np.array([.22, .185, .15]); dark = np.array([.085, .073, .063])     # linear
    for (a, b, c, d) in layout():
        r = np.random.default_rng(int(a * 1e4 + b * 7e4))
        for sh in (0, -T):
            du = np.minimum(Uw - (a + sh), (c + sh) - Uw); dv = np.minimum(Vw - b, d - Vw); e = np.minimum(du, dv) - JOINT / 2
            M = e > 0
            if not M.any(): continue
            ed = np.clip(e / 0.035, 0, 1); ed = ed * (2 - ed)                                     # pitched edge, 3.5 cm
            x = (Uw - (a + c) / 2 - sh); y = (Vw - (b + d) / 2); f = np.full((n, n), 1.0)
            for k in range(6):                                                                     # chipped planes: the lowest of several tilted planes
                th = r.uniform(0, 2 * math.pi); sl = r.uniform(.6, 2.6); f = np.minimum(f, r.uniform(.8, 1.2) - sl * (math.cos(th) * x + 1.6 * math.sin(th) * y) * 1.0)
            f = np.clip(f + .55 * (big - .5) + .6 * (mid - .3), .38, 1.15); h = ed * (0.80 * f + .10 * fine) * r.uniform(.9, 1.1)
            t = r.random(); base = buff * (1 - t) + brown * t if r.random() < .62 else brown * (1 - t) + grey * t; base = base * r.uniform(.82, 1.15)
            crust = np.clip((big * .9 + f * .5 + fine * .35 - r.uniform(.42, 1.12)) * 3.0, 0, 1) * r.uniform(.6, 1.0)       # black weather crust stays on the raised skin
            cc = base * (.72 + .5 * streak[..., None] * .5 + .35 * grain[..., None]) * (1 - crust[..., None]) + dark * (.8 + .5 * fine[..., None]) * crust[..., None]
            H[M] = h[M]; col[M] = cc[M]; mask[M] = np.clip(e / .006, 0, 1)[M]
    joint = np.array([.36, .28, .215]) * (.75 + .5 * fine[..., None]); H = H * mask + (1 - mask) * (.10 + .05 * fine)
    col = col * mask[..., None] + joint * (1 - mask[..., None])
    def blur(a, s):
        for ax in (0, 1):
            k = np.fft.fftfreq(n); w = np.exp(-2 * (math.pi * k * s) ** 2); a = np.real(np.fft.ifft(np.fft.fft(a, axis=ax) * (w[:, None] if ax == 0 else w[None]), axis=ax))
        return a
    m = 0.075 * H                                                                                  # metres of relief
    dx = (np.roll(m, -1, 1) - np.roll(m, 1, 1)) / (2 * px); dr = (np.roll(m, -1, 0) - np.roll(m, 1, 0)) / (2 * px)
    N = np.stack([-dx, -dr, np.ones_like(dx)], -1); N /= np.linalg.norm(N, axis=-1, keepdims=True)      # green = facing the lower image edge, as the material shader wants it
    ao = np.clip(1 - 9 * np.clip(blur(m, 14 * n / 1024) - m, 0, 1) * 2.2 - 6 * np.clip(blur(m, 4 * n / 1024) - m, 0, 1) * 1.6, .25, 1)
    rough = np.clip(.88 + .1 * fine - .06 * (H > .8), 0, 1)
    return col, N, ao, rough
if __name__ == '__main__':
    from PIL import Image
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'tex'); col, N, ao, rough = build()
    srgb = lambda c: np.where(c <= .0031308, 12.92 * c, 1.055 * np.clip(c, 1e-6, 1) ** (1 / 2.4) - .055)
    A = np.stack([ao, rough, np.zeros_like(ao)], -1)
    d = lambda a: a.reshape(512, 2, 512, 2, 3).mean((1, 3))
    c5 = d(col); n5 = d(N); n5 /= np.linalg.norm(n5, axis=-1, keepdims=True); a5 = d(A); tot = 0
    for sfx, img, q in (('c', srgb(c5), 86), ('n', n5 * .5 + .5, 90), ('a', a5, 82)):
        p = f'{out}/h_altstone_{sfx}.webp'; Image.fromarray((np.clip(img, 0, 1) * 255 + .5).astype(np.uint8)).save(p, quality=q, method=6); tot += os.path.getsize(p)
    print('stones', len(layout()), 'mean linear', c5.mean((0, 1)).round(4).tolist(), 'bytes', tot)
