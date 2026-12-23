"""Leaf sprays for the trees, round 7: one grey tone atlas plus one leaf-number atlas per level; the shader gives the colour.

Usage: .venv/bin/python pipeline/build_tree_sprays.py <folder with unzipped ambientCG LeafSet folders> [--output public/models/trees] [--sheet sheet.png]

Inputs are ambientCG LeafSet photographs (CC0). Compound leaves (ash, honey locust) are put together from photographed leaflets,
ginkgo fans and all conifer sprays are drawn. Files written, each with its mip levels stacked below each other, largest first:
  leaves_n.webp   near, 4x4 cells of 512 px: tone (1 = mean x 2.38) + alpha       leaves_ns.webp  leaf number, half size (0 = twig)
  leaves_m.webp   middle distance, 4x4 cells of 256 px, same layout                leaves_ms.webp  leaf number, half size
  litter.webp     8 single leaves for the ground and the air, tone + alpha, 4x2 cells of 128 px
"""
import argparse, math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

SS, GUT, MID, MEAN = 2, .004 * 4, 1.62, .42
LITTER = [('maple', '010'), ('oak', '016'), ('elm', '001'), ('locust leaflet', '024'), ('linden', '004'), ('sycamore', '010'), ('ginkgo', None), ('round', '014')]


def leafset(src, n):
    """single leaves as (tone, alpha) float arrays, stalk at the bottom, mean tone 1"""
    base = src / f'LeafSet{n}' / f'LeafSet{n}_1K-JPG'
    rgb = np.asarray(Image.open(f'{base}_Color.jpg').convert('RGB'), np.float32) / 255
    op = np.asarray(Image.open(f'{base}_Opacity.jpg').convert('L'), np.float32) / 255
    lab, _ = ndi.label(op > .28, structure=np.ones((3, 3)))
    out = []
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        m = lab[sl] == i
        if (op[sl][m] > .5).sum() < 1800:
            continue
        a = op[sl] * m
        t = (rgb[sl] ** 2.2) @ np.array([.3, .6, .1], np.float32)
        t = t / t[a > .5].mean()
        out.append(trim(np.dstack((np.clip(1 + (t - 1) * .8, .3, 1.9), a)).astype(np.float32)))
    return out


def trim(im):
    ys, xs = np.where(im[..., 1] > .1)
    return im[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def pil(im):
    return Image.fromarray(np.clip(im[..., 0] * 100, 0, 255).astype(np.uint8)), Image.fromarray(np.clip(im[..., 1] * 255, 0, 255).astype(np.uint8))


def placed(im, w, h, angle):
    """resize and turn (clockwise from up, radians)"""
    k = -math.degrees(angle)
    t, a = pil(im)
    a_ = np.asarray(im[..., 1])
    fill = int(np.clip(np.average(im[..., 0], weights=a_ + 1e-6) * 100, 0, 255))
    t = Image.composite(t, Image.new('L', t.size, fill), a.point(lambda v: 255 if v > 100 else 0))
    R = Image.Resampling
    t = t.resize((w, h), R.LANCZOS).rotate(k, R.BICUBIC, expand=True, fillcolor=fill)
    a = a.resize((w, h), R.LANCZOS).rotate(k, R.BICUBIC, expand=True)
    return np.asarray(t, np.float32) / 100, np.asarray(a, np.float32) / 255


def compound(leaflets, pairs, length_px, ratio, rng, tip=True, slim=1.):
    """a pinnate leaf: leaflets in pairs along a stalk, stalk end at the bottom"""
    L, W = length_px, int(length_px * .8)
    T, A = np.ones((L, W), np.float32), np.zeros((L, W), np.float32)
    im = Image.new('L', (W, L)); ImageDraw.Draw(im).line([(W / 2, L * .98), (W / 2, L * .12)], fill=255, width=max(2, L // 90))
    s = np.asarray(im, np.float32) / 255; T[s > .3] = 1.25; A = np.maximum(A, s)
    def put(src, x, y, ang, size):
        k = size / max(src.shape[:2]); t, a = placed(src, max(2, round(src.shape[1] * k * slim)), max(2, round(src.shape[0] * k)), ang)
        h, w = a.shape; x0, y0 = int(x + math.sin(ang) * size * .5 - w / 2), int(y - math.cos(ang) * size * .5 - h / 2)
        xa, ya = max(0, -x0), max(0, -y0); xb, yb = min(w, W - x0), min(h, L - y0)
        if xb <= xa or yb <= ya: return
        s = np.s_[y0 + ya:y0 + yb, x0 + xa:x0 + xb]; a = a[ya:yb, xa:xb]; t = t[ya:yb, xa:xb] * rng.uniform(.82, 1.18)
        T[s] = t * a + T[s] * (1 - a); A[s] = a + A[s] * (1 - a)
    size = L * ratio
    for i in range(pairs):
        y = L * (.86 - .72 * i / max(1, pairs - 1)); k = .8 + .2 * math.sin(math.pi * (i + .6) / pairs)
        for d in (-1, 1):
            put(leaflets[int(rng.integers(len(leaflets)))], W / 2, y, d * rng.uniform(.95, 1.35), size * k * rng.uniform(.88, 1.08))
    if tip: put(leaflets[0], W / 2, L * .16, 0, size)
    return trim(np.dstack((T, A)))


def ginkgo():
    im = Image.new('L', (400, 400)); a = Image.new('L', (400, 400)); d, da = ImageDraw.Draw(im), ImageDraw.Draw(a)
    p = [(197, 398), (200, 290)]
    for g in np.linspace(-74, 74, 90):
        r = (1 - .38 * math.exp(-(g / 7) ** 2)) * (.88 + .12 * math.cos(math.radians(g * 5))); q = math.radians(g); p.append((200 + 280 * r * math.sin(q), 290 - 280 * r * math.cos(q)))
    p.append((203, 398)); da.polygon(p, fill=255); d.rectangle((0, 0, 400, 400), fill=98)
    for g in np.linspace(-70, 70, 34):
        q = math.radians(g); d.line([(200, 290), (200 + 270 * math.sin(q), 290 - 270 * math.cos(q))], fill=116, width=3)
    return trim(np.dstack((np.asarray(im, np.float32) / 100, np.asarray(a, np.float32) / 255)))


class Art:
    def __init__(s, size):
        s.n = size; s.t = np.ones((size, size), np.float32); s.a = np.zeros((size, size), np.float32); s.id = np.full((size, size), .5, np.float32)
    def put(s, t, a, x, y, seed, shadow=0., soft=4.):
        h, w = a.shape; x0, y0 = int(round(x - w / 2)), int(round(y - h / 2)); m = int(s.n * GUT * 1.1)
        if x0 < m or y0 < m or x0 + w > s.n - m or y0 + h > s.n - m: return False
        if shadow:   # the leaf keeps light from what lies behind it
            p = int(soft * 2.2); b = ndi.gaussian_filter(np.pad(a, p), soft) * shadow; o = int(soft * .8)
            X, Y = x0 - p + o // 2, y0 - p + o; xa, ya = max(0, -X), max(0, -Y); xb, yb = min(b.shape[1], s.n - X), min(b.shape[0], s.n - Y)
            s.t[Y + ya:Y + yb, X + xa:X + xb] *= 1 - b[ya:yb, xa:xb]
        q = np.s_[y0:y0 + h, x0:x0 + w]; s.t[q] = t * a + s.t[q] * (1 - a); s.a[q] = a + s.a[q] * (1 - a); s.id[q][a > .4] = seed; return True
    def line(s, pts, width, tone):
        im = Image.new('L', (s.n, s.n)); ImageDraw.Draw(im).line([tuple(p) for p in pts], fill=255, width=max(1, int(round(width))), joint='curve')
        a = np.asarray(im, np.float32) / 255; s.t = tone * a + s.t * (1 - a); s.a = a + s.a * (1 - a); s.id[a > .4] = 0.


def leaf(art, srcs, px, x, y, ang, shade, rng, seed, shadow):
    src = srcs[int(rng.integers(len(srcs)))]; size = px * rng.uniform(.74, 1.14); k = size / max(src.shape[:2]); flat, turn = rng.uniform(.62, 1.), rng.uniform(.45, 1.)
    if rng.random() < .5: src = src[:, ::-1]
    t, a = placed(src, max(2, round(src.shape[1] * k * turn)), max(2, round(src.shape[0] * k * flat)), ang)
    h = size * flat; return art.put(t * shade * (.8 + .4 * rng.random()) * (.8 + .2 * turn), a, x + math.sin(ang) * h * .42, y - math.cos(ang) * h * .42, seed, shadow, max(1.5, px * .09))


def bough(srcs, px, target, rng, n):
    """a bough seen from outside the crown: shoots run out from its middle to all sides, leaves lie over each other like tiles; the back ones are in shade"""
    art = Art(n); hub = np.array([.5, .54]) * n; ph = rng.uniform(0, 6.28, 4)
    rim = lambda th: n * .455 * (.80 + .10 * math.sin(2 * th + ph[0]) + .09 * math.sin(3 * th + ph[1]) + .07 * math.sin(5 * th + ph[2]))
    art.line([np.array([.5, .985]) * n, np.array([.5 + .02 * math.sin(ph[3]), .78]) * n, hub], max(2, n / 200), .5)
    f = ndi.gaussian_filter(rng.normal(size=(64, 64)), 64 * (.045 + .25 * px / n)); f = (f - f.mean()) / f.std()   # where the sky shows through: the same places in every depth
    k, want = 0, target
    layers = 26; seq = []
    while k < 400:
        d = min(1., k / layers); th = k * 2.39996 + rng.uniform(-.5, .5); R = rim(th) * (rng.uniform(.62, 1.) if d < .75 else rng.uniform(.3, .95)); bend = rng.uniform(-.7, .7); p0 = hub + rng.normal(0, n * (.03 + .06 * d), 2)
        pts, a_, st = [p0], th, max(2, int(R / (px * .48))); q = p0.copy()
        for i in range(st):
            a_ += bend / st; q = q + np.array([math.sin(a_), -math.cos(a_)]) * R / st; pts.append(q.copy())
        shade = .5 + .62 * d
        if d < .95 and k % 2 == 0: art.line(pts[:-1], max(1.5, n / 420), .42 * shade + .1)
        patch = rng.uniform(0, 1)
        for i, q in enumerate(pts[1:], 1):
            if i / st < .18 and rng.random() < .6: continue
            for s in (-1, 1):
                if rng.random() < .22 or f[min(63, max(0, int(q[1] / n * 64))), min(63, max(0, int(q[0] / n * 64)))] < -.38: continue
                j = rng.normal(0, px * .13, 2); leaf(art, srcs, px, q[0] + j[0], q[1] + j[1], a_ + s * rng.uniform(.35, 1.45) + rng.normal(0, .25), shade, rng, .12 + .86 * (.55 * patch + .45 * rng.random()), .34)
        if rng.random() < .6: leaf(art, srcs, px, pts[-1][0], pts[-1][1], a_ + rng.normal(0, .3), shade, rng, .12 + .86 * patch, .34)
        k += 1
        if k >= layers and (art.a > .5).mean() > want: break
        if k < layers and (art.a > .5).mean() > want * .97: layers = k + 1; want = max(want, 0)
    return art


class Strokes:
    """conifer sprays are drawn needle by needle, four times finer than the picture; what is drawn later lies in front"""
    def __init__(s, n, k=2):
        s.n, s.k = n, k; s.im = [Image.new('L', (n * k, n * k), v) for v in (100, 0, 128)]; s.d = [ImageDraw.Draw(i) for i in s.im]
    def line(s, pts, w, tone, seed):
        N = s.n * s.k; g = GUT * 1.6; q = [(min(1 - g, max(g, x)) * N, min(1 - g, max(g, y)) * N) for x, y in pts]
        for d, v in zip(s.d, (tone * 100, 255, seed * 255)): d.line(q, fill=int(min(255, max(0, v))), width=max(1, round(w * N)), joint='curve')
    def art(s):
        o = Art(s.n); k, n = s.k, s.n; t, a, i = (np.asarray(x, np.float32) for x in s.im); a = a / 255; m = lambda x: x.reshape(n, k, n, k).mean((1, 3))
        o.a = m(a); o.t = m(t / 100 * a) / np.maximum(o.a, 1e-4); o.id = i[::k, ::k] / 255; return o


def heading(a): return np.array([math.sin(a), -math.cos(a)])


def stem(p, a, L, bend, m=12):
    """points and headings of a shoot that bends evenly"""
    P, A = [np.array(p, float)], [a]
    for _ in range(m): a += bend / m; P.append(P[-1] + heading(a) * L / m); A.append(a)
    return P, A


def at(P, A, t): f = min(.9999, max(0, t)) * (len(P) - 1); i = int(f); return P[i] + (P[i + 1] - P[i]) * (f - i), A[i] + (A[i + 1] - A[i]) * (f - i)


def spruce(card, lod, rng, n):
    """two pictures side by side. Left half: a flat spray of spruce, a shoot with side shoots at half a right angle, each one a brush of short stiff needles with sky between them; the last growth is the lightest.
    Right half: what hangs under a bough. The bough runs from bottom to top at its left edge, the twigs hang to the right"""
    S = Strokes(n); u = 1 / (card * lod); ln, w, gap = .0165 * u * (1 if lod == 1 else 1.25), max(.0016 * u, 1.05 / (n / SS)), .0021 * u * (1 if lod == 1 else 1.7)
    def brush(P, A, L, shade, seed, wood=.0035):
        S.line(P, wood * u, .38 * shade, 0); c = int(L / gap)
        for i in range(c):
            t = (i + rng.random()) / c; q, a = at(P, A, t); tip = max(0., 1 - (1 - t) * L / (.075 * u)); k = shade * (.72 + .5 * tip) * rng.uniform(.78, 1.2)
            for e in (-1, 1):
                b = a + e * rng.uniform(.45, 1.15) * (1 - .35 * tip); l = ln * rng.uniform(.75, 1.15); m = q + heading(b) * l * .5; z = q + heading(b - e * .12) * l
                S.line([q, m], w, k * .8, seed); S.line([m, z], w * .9, k * 1.22, seed)
        S.line([P[-1], P[-1] + heading(A[-1]) * ln * .9], w * 1.2, shade * 1.3, seed)
    for layer, shade in ((0, .62), (1, 1.)):
        P, A = stem((.25, .985), rng.uniform(-.03, .03), .93, rng.uniform(-.06, .06)); brush(P, A, .93, shade, .5, .006); k = 0
        for t in np.arange(.05 + .028 * layer, .97, .056):
            for e in (-1, 1):
                q, a = at(P, A, t + e * .015); L = (.27 * (1 - t) ** .6 + .035) * min(1, .7 + 2.6 * t) * rng.uniform(.62, 1.1); a1 = a + e * rng.uniform(.8, 1.02); seed = rng.uniform(.14, .96); sh = shade * rng.uniform(.84, 1.14); k += 1
                B, D = stem(q, a1, L, -e * rng.uniform(.15, .45)); two = [(B, D, L)]
                for j, v in enumerate(np.arange(.2, .9, .058 / max(.06, L))):
                    f = e if j % 2 else -e; r, c = at(B, D, v); M = min(.15, L * .5) * (1 - .7 * v) * rng.uniform(.75, 1.1)
                    if M > .022: C = stem(r, c + f * rng.uniform(.65, .95), M, -f * .25); two.append((C[0], C[1], M))
                for B_, D_, L_ in two[::-1]: brush(B_, D_, L_, sh, seed)
        P, A = stem((.555, .985), 0, .95, 0); long = ndi.gaussian_filter1d(rng.normal(size=60), 1.6); long = (long - long.min()) / np.ptp(long)
        for i, t in enumerate(np.arange(.02 + .02 * layer, .95, .038)):
            q, a = at(P, A, t); L = .07 + .33 * (.6 * long[i] + .4 * rng.random()) * min(1, .45 + 3 * t, .3 + 3 * (1 - t)); seed = rng.uniform(.14, .96); sh = shade * rng.uniform(.8, 1.12); B, D = stem(q, 1.571 - rng.uniform(.1, .55), L, rng.uniform(.1, .4)); two = [(B, D, L)]
            for j, v in enumerate(np.arange(.22, .85, .045 / L)):
                r, c = at(B, D, v); M = min(.07, L * .35) * rng.uniform(.6, 1.1); C = stem(r, c + (1 if j % 2 else -1) * rng.uniform(.5, .8), M, 0); two.append((C[0], C[1], M))
            for B_, D_, L_ in two[::-1]: brush(B_, D_, L_, sh, seed)
        brush(P, A, .95, shade * .9, .5, .009)
    return S.art()


def pine(card, lod, rng, n):
    """a branchlet of pine: a few shoots, each with a plume of long soft needles that stream forward from its last part"""
    S = Strokes(n); u = 1 / (card * lod); w = max(.0017 * u, 1.05 / (n / SS)); P, A = stem((.5, .985), rng.uniform(-.05, .05), .72, .08); S.line(P, .011 * u, .42, 0); ends = [(P, A, .72)]
    for t, e, L in ((.08, 1, .34), (.17, -1, .4), (.3, 1, .47), (.41, -1, .46), (.58, 1, .4), (.7, -1, .36), (.9, 1, .24), (.36, .32, .36), (.14, -.3, .26)):
        q, a = at(P, A, t); B = stem(q, a + e * rng.uniform(.95, 1.15), L * rng.uniform(.9, 1.06), -e * .5); S.line(B[0], .006 * u, .42, 0); ends.append((B[0], B[1], L))
    seeds = [rng.uniform(.14, .96) for _ in ends]; c = 480 if lod == 1 else 420
    for layer, shade in ((0, .6), (1, .82), (2, 1.05)):
        for (B, D, L), seed in zip(ends, seeds):
            for i in range(c // (24 if lod == 1 else 9)): # needles in bundles: from some metres away the bundles, not the needles, make the ragged edge
                back = rng.random() ** .85 * min(.8, .25 / L); q0, a = at(B, D, 1 - back); e = rng.choice((-1, 1)); b0 = a + e * abs(rng.normal(.2, .55 + .3 * back)); l0 = rng.uniform(.09, .14) * u; k0 = shade * rng.uniform(.7, 1.3); c0 = rng.uniform(-.05, .3)
                for _ in range(8 if lod == 1 else 3):
                    b = b0 + rng.normal(0, .075 if lod == 1 else .2); q = q0 + rng.normal(0, .0016 * u, 2); l = l0 * rng.uniform(.82, 1.05); k = k0 * rng.uniform(.88, 1.12); m = q + heading(b) * l * .5; z = m + heading(b - e * c0) * l * .5; S.line([q, m], w, k * .62, seed); S.line([m, z], w * .92, k * 1.32, seed)
    return S.art()


def scales(card, lod, rng, n):
    """arborvitae and juniper: a flat fan of cords that fork again and again and end in round light tips"""
    S = Strokes(n); u = 1 / (card * lod); w0 = max(.0042 * u, 1.5 / (n / SS))
    def cord(P, A, L, w, shade, seed):
        for i in range(len(P) - 1): S.line([P[i], P[i + 1]], w * (.9 + .25 * i / len(P)), shade * (.76 + .45 * i / len(P)), seed)
        x, y = P[-1] * S.n * S.k; h = w * S.n * S.k * .62; [d.ellipse((x - h, y - h, x + h, y + h), fill=int(min(255, v))) for d, v in zip(S.d, (shade * 125, 255, seed * 255))]
    def fern(q, a, L, order, shade, seed):
        P, A = stem(q, a, L, rng.uniform(-.25, .25), 6); cord(P, A, L, w0 * (1.25 if order else 1), shade, seed)
        if not order: return
        step = (.0125 if order == 1 else .03) * u * (1 if lod == 1 else 1.25)
        for i, v in enumerate(np.arange(.1 if order == 1 else .16, .97, step / max(.03, L))):
            e = 1 if i % 2 else -1; r, c = at(P, A, v); M = L * (.5 if order == 1 else .46) * (1 - v) ** .7 + .006 * u; fern(r, c + e * rng.uniform(.6, .9), M * rng.uniform(.8, 1.15), order - 1, shade * rng.uniform(.88, 1.1), seed)
    for shade in (.62, 1.):
        P, A = stem((.5, .985), rng.uniform(-.05, .05), .9, rng.uniform(-.15, .15)); S.line(P, .006 * u, .45 * shade, 0); fern(at(P, A, .74)[0], at(P, A, .74)[1], .24, 2, shade, .5)
        for i, t in enumerate(np.arange(.06, .88, .072)):
            e = 1 if i % 2 else -1; q, a = at(P, A, t); L = (.52 * (1 - t) ** .6 + .06) * min(1, .75 + 2 * t) * rng.uniform(.55, 1.12); fern(q, a + e * rng.uniform(.62, .9), L, 2, shade * rng.uniform(.86, 1.1), rng.uniform(.14, .96))
    return S.art()


# name, photo set, card size m (HABITS.cs * .7), leaf length m, share of the cell covered, kind
CELLS = [
    ('oak', '016', 1.05, .16, .47, 'bough'), ('maple', '010', 1.00, .125, .48, 'bough'), ('elm', '001', .95, .09, .47, 'bough'),
    ('ash', '022', 1.05, .27, .44, 'bough'), ('locust', '024', 1.10, .20, .36, 'bough'), ('linden', '004', 1.00, .105, .48, 'bough'),
    ('sycamore', '010', 1.30, .17, .47, 'bough'), ('round', '014', .95, .08, .47, 'bough'), ('spruce', None, 1.05, 0, 0, spruce),
    ('pine', None, .92, 0, 0, pine), ('ginkgo', None, .95, .075, .45, 'bough'), ('oak b', '016', 1.05, .145, .40, 'bough'),
    ('maple b', '010', 1.00, .115, .40, 'bough'), ('elm b', '005', .95, .085, .40, 'bough'), ('ornamental', '003', .75, .06, .46, 'bough'),
    ('cypress', None, .70, 0, 0, scales),
]


def finish(art, cell):
    dn = lambda x: x.reshape(cell, SS, cell, SS).mean((1, 3)); a = dn(art.a); t = dn(art.t * art.a) / np.maximum(a, 1e-4)
    m = a > .35; iy, ix = ndi.distance_transform_edt(~m, return_distances=False, return_indices=True); t = t[iy, ix]; t *= 1 / t[m].mean()
    sid = art.id[SS // 2::SS, SS // 2::SS][iy, ix]
    return np.clip(t * MEAN, 0, 1), a, sid


def pack(cells, cell, alpha):
    """mip chain, every cell filtered by itself; the alpha of each level is scaled so that the covered share stays the same"""
    base = cell * 4; ch = 2 if alpha else 1; W = np.zeros((base * 2 - 1, base, ch), np.float32); y, s = 0, cell
    cur = [np.dstack(c) if alpha else c[0][..., None] for c in cells]; ref = [(c[..., -1] >= .5).mean() for c in cur]; raw = cur
    while s:
        for i, c in enumerate(raw):
            o = c
            if alpha and 4 <= s < cell:
                cut = np.quantile(c[..., 1], 1 - ref[i]); o = c.copy(); o[..., 1] = np.clip(c[..., 1] * min(2.75, .5 / max(.004, cut)), 0, 1)
            W[y + (i // 4) * s:y + (i // 4 + 1) * s, (i % 4) * s:(i % 4 + 1) * s] = o
        last = W[y:y + s * 4, :s * 4].copy(); y += s * 4; s //= 2
        if s: raw = [c.reshape(s, 2, s, 2, ch).mean((1, 3)) for c in raw]
    for s in (2, 1):
        last = last.reshape(s, 2, s, 2, ch).mean((1, 3)); W[y:y + s, :s] = last; y += s
    u = np.clip(np.round(W * 255), 0, 255).astype(np.uint8)
    if not alpha: return Image.fromarray(u[..., 0]).convert('RGB')
    g = Image.fromarray(u[..., 0]); return Image.merge('RGBA', (g, g, g, Image.fromarray(u[..., 1])))


def trial(out):
    W = Image.new('RGB', (1536, 1024), (120, 150, 185))
    for j, (lod, cell) in enumerate(((1., 512), (MID, 256))):
        for i, c in enumerate([c for c in CELLS if callable(c[5])]):
            t, a, _ = finish(c[5](c[2], lod, np.random.default_rng(900 + i), cell * SS), cell); g = np.clip((t / MEAN) ** 1.5 * .5, 0, 1)[..., None] * np.array([110, 150, 80.]); im = Image.fromarray(np.dstack((np.clip(g * 1.6, 0, 255), (a > .5) * 255.)).astype(np.uint8), 'RGBA').resize((512, 512), Image.Resampling.NEAREST)
            W.paste(im, (i * 512, j * 512), im); print(c[0], lod, f'cover {(a > .5).mean():.3f}')
    W.save(out)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('source', type=Path); ap.add_argument('--output', type=Path, default=Path('public/models/trees')); ap.add_argument('--sheet'); ap.add_argument('--conifers', help='only a picture of the three conifer cells, near over middle'); o = ap.parse_args()
    if o.conifers: return trial(o.conifers)
    rng = np.random.default_rng(7); raw = {n: leafset(o.source, n) for n in {c[1] for c in CELLS if c[1]}}
    srcs = {c[0]: raw.get(c[1]) for c in CELLS}; srcs['ginkgo'] = [ginkgo()]
    srcs['ash'] = [compound(raw['022'], 3, 700, .42, rng) for _ in range(4)]; srcs['locust'] = [compound(raw['024'], p, 900, .155, rng, False, .62) for p in (11, 12, 13, 10)]
    for tag, lod, cell in (('n', 1., 512), ('m', MID, 256)):
        tone, ids = [], []
        for i, (name, _, card, size, cover, kind) in enumerate(CELLS):
            n = cell * SS; px = n * (1 - 2 * GUT) * size / (card * lod); r = np.random.default_rng(900 + i)
            art = bough(srcs[name], px, cover, r, n) if kind == 'bough' else kind(card, lod, r, n)
            t, a, s = finish(art, cell); tone.append((t, a)); ids.append((s[::2, ::2],)); print(tag, name, f'{px / SS:.1f}px cover {(a > .5).mean():.3f}', flush=True)
        pack(tone, cell, True).save(o.output / f'leaves_{tag}.webp', quality=80, alpha_quality=80, method=6, exact=True)
        pack(ids, cell // 2, False).save(o.output / f'leaves_{tag}s.webp', quality=82, method=6)
        if o.sheet: im = pack(tone, cell, True).crop((0, 0, cell * 4, cell * 4)); bg = Image.new('RGBA', im.size, (70, 95, 130, 255)); bg.alpha_composite(im); bg.convert('RGB').save(o.sheet.replace('.', f'_{tag}.'))
    L = Image.new('RGBA', (512, 256))
    for i, (name, n) in enumerate(LITTER):
        src = ginkgo() if n is None else max(raw[n], key=lambda q: q[..., 1].sum()); k = 116 / max(src.shape[:2]); t, a = placed(src, round(src.shape[1] * k), round(src.shape[0] * k), 0.)
        g = Image.fromarray(np.clip(t * MEAN * 255, 0, 255).astype(np.uint8)); c = Image.new('RGBA', (128, 128), (107, 107, 107, 0)); c.paste(Image.merge('RGBA', (g, g, g, Image.fromarray((a * 255).astype(np.uint8)))), ((128 - g.width) // 2, (128 - g.height) // 2)); L.paste(c, (i % 4 * 128, i // 4 * 128))
    L.save(o.output / 'litter.webp', quality=82, exact=True, method=6)


if __name__ == '__main__':
    main()
