"""Rebuild cu-ride's tree textures from local ambientCG CC0 photographs.

Usage: .venv/bin/python pipeline/build_tree_textures.py <unzipped ambientCG sets> [--leaves-only]
Each WebP stores its mip levels vertically, largest first. Green alpha stores
crown coverage; autumn alpha stores the season seed for each leaf or sprig.
"""
import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

CELL = 256
UV_PIXELS = CELL - 2 * .004 * CELL * 4
TONE = 128           # mean value of a leaf after levelling
SS = 3               # the sprays are painted this many times larger and averaged down
MID_SIZE = 1.62
OUT = Path('public/models/trees')
# Existing atlas order, card sizes from trees_model.ts at L0, and target metres
# for the individual leaf, leaflet, or photographed needle sprig.
CELLS = [
    ('oak', '016', 1.05, .15, 21),
    ('maple', '010', 1.00, .125, 24),
    ('elm', '001', .95, .09, 28),
    ('ash leaflet', '022', 1.05, .09, 29),
    ('locust leaflet', '024', 1.10, .036, 28),
    ('linden', '004', 1.00, .10, 30),
    ('sycamore', '029', 1.30, .17, 24),
    ('round', '014', .95, .08, 30),
    ('spruce sprig', '019', 1.10, .20, 26),
    ('pine fascicle', None, 1.15, .20, 26),
    ('ginkgo', None, .95, .075, 36),
    ('oak b', '016', 1.05, .14, 18),
    ('maple b', '010', 1.00, .12, 20),
    ('elm b', '005', .95, .085, 24),
    ('ornamental', '003', .75, .06, 19),
    ('cypress sprig', '019', .90, .11, 26),
]

def leafset(src, n):
    basename = src / f'LeafSet{n}' / f'LeafSet{n}_1K-JPG'
    colour = Image.open(f'{basename}_Color.jpg').convert('RGB')
    opacity = np.asarray(Image.open(f'{basename}_Opacity.jpg').convert('L'))
    labels, _ = ndi.label(opacity > 70, structure=np.ones((3, 3)))
    out = []
    for i, sl in enumerate(ndi.find_objects(labels), 1):
        mask = labels[sl] == i
        if np.count_nonzero(opacity[sl][mask] > 128) < 1800:
            continue
        y, x = sl
        image = colour.crop((x.start, y.start, x.stop, y.stop)).convert('RGBA')
        image.putalpha(Image.fromarray(opacity[sl] * mask))
        out.append(image)
    if not out:
        raise ValueError(f'No usable individual cutouts in {basename}_Opacity.jpg')
    return out

def existing_silhouettes():
    """Preserve the two procedural shapes from the original atlas."""
    pine = Image.new('RGBA', (224, 128))
    draw = ImageDraw.Draw(pine)
    rng = np.random.default_rng(4)
    for _ in range(60):
        a = math.radians(rng.uniform(-80, 80))
        length = rng.uniform(70, 115)
        g = int(rng.integers(70, 106))
        draw.line([(112, 123), (112 + math.sin(a) * length, 123 - (math.cos(a) * .55 + .25) * length)],
                  fill=(g - 30, g + 25, g - 40, 255), width=2)
    ginkgo = Image.new('RGBA', (400, 400))
    draw = ImageDraw.Draw(ginkgo)
    points = [(200, 390)]
    for angle in np.linspace(-72, 72, 90):
        radius = (1 - .38 * math.exp(-(angle / 7) ** 2)) * (.88 + .12 * math.cos(math.radians(angle * 5)))
        a = math.radians(angle)
        points.append((200 + 360 * radius * math.sin(a), 390 - 360 * radius * math.cos(a)))
    draw.polygon(points, fill=(104, 158, 58, 255))
    for angle in np.linspace(-68, 68, 24):
        a = math.radians(angle)
        draw.line([(200, 390), (200 + 330 * math.sin(a), 390 - 330 * math.cos(a))],
                  fill=(132, 182, 78, 255), width=2)
    return {'pine fascicle': [pine.crop(pine.getbbox())], 'ginkgo': [ginkgo.crop(ginkgo.getbbox())]}

def tint(source, hue, brightness, green):
    hsv = np.asarray(source.convert('RGB').convert('HSV')).copy()
    if green:
        hsv[..., 1] = np.round(hsv[..., 1] * .74).astype(np.uint8)
    else:
        hsv[..., 0] = hue
        hsv[..., 1] = np.clip(hsv[..., 1] * .52 + 63, 0, 205).astype(np.uint8)
    # One species, one tone: pull each photographed leaf half way to a common value so no bleached leaf stands out.
    solid = np.asarray(source.getchannel('A')) > 128
    level = hsv[..., 2][solid].mean() if solid.any() else 128
    hsv[..., 2] = np.clip(hsv[..., 2] * brightness * (.45 + .55 * TONE / max(40, level)), 0, 255).astype(np.uint8)
    im = Image.fromarray(hsv, 'HSV').convert('RGBA')
    im.putalpha(source.getchannel('A'))
    return im

def cluster(sources, leaf_px, index, hue, target=.43):
    """More depths of twigs until the spray covers the wanted share of its cell: small leaves need more of them."""
    for layers in range(4, 13):
        out = spray(sources, leaf_px, index, hue, layers)
        if (np.asarray(out[0])[..., 3] >= 128).mean() >= target:
            break
    return out

def spray(sources, leaf_px, index, hue, layers):
    """One leafy spray: a twig from the bottom of the cell with side shoots, leaves set along the shoots and seen at many tilts,
    painted back to front in several depths. The back leaves lie in the shade of the front ones, so a card has depth of its own."""
    rng = np.random.default_rng(311 + index)
    size = CELL * SS
    leaf = leaf_px * SS
    needle = index in (8, 9, 15)
    art = np.zeros((size, size, 4), np.float32)      # premultiplied colour, 0..1
    fall = np.zeros((size, size, 3), np.float32)
    seeds = np.full((size, size), .5, np.float32)
    def put(im_g, im_f, seed, x, y):
        h, w = im_g.shape[:2]
        x0, y0 = int(round(x - w / 2)), int(round(y - h / 2))
        m = 5 * SS
        if x0 < m or y0 < m or x0 + w > size - m or y0 + h > size - m:
            return
        s = np.s_[y0:y0 + h, x0:x0 + w]
        a = im_g[..., 3:]
        art[s][..., :3] = im_g[..., :3] * a + art[s][..., :3] * (1 - a)
        art[s][..., 3:] = a + art[s][..., 3:] * (1 - a)
        fall[s] = im_f * a + fall[s] * (1 - a)
        q = seeds[s]
        q[a[..., 0] > .4] = seed
    def twig(points, width, shade):
        im = Image.new('L', (size, size))
        ImageDraw.Draw(im).line([tuple(p) for p in points], fill=255, width=max(1, int(round(width))), joint='curve')
        a = np.asarray(im, np.float32)[..., None] / 255
        c = np.array([.30, .25, .19], np.float32) * shade
        art[..., :3] = c * a + art[..., :3] * (1 - a)
        art[..., 3:] = a + art[..., 3:] * (1 - a)
        fall[...] = c * a + fall * (1 - a)
    def one(along, x, y, shade):
        """a leaf with its stalk end at x, y, pointing along the angle, tilted at random"""
        src = sources[int(rng.integers(len(sources)))]
        k = leaf * rng.uniform(.72, 1.12) / max(src.size)
        flat, turn = rng.uniform(.6, 1.), rng.uniform(.4, 1.)
        w, h = max(2, round(src.width * k * turn)), max(2, round(src.height * k * flat))
        im = src.resize((w, h), Image.Resampling.LANCZOS)
        if rng.random() < .5:
            im = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        im = im.rotate(-math.degrees(along), Image.Resampling.BICUBIC, expand=True)
        light = shade * (.80 + .28 * rng.random()) * (.82 + .18 * turn)
        g = np.asarray(tint(im, hue, light, True), np.float32) / 255
        f = g if needle else np.asarray(tint(im, int(np.clip(hue + rng.integers(-6, 7), 0, 60)), light * 1.05, False), np.float32) / 255
        put(g, f[..., :3], float(np.clip(.6 * patch + .4 * rng.random(), .04, .96)), x + math.sin(along) * h * .42, y - math.cos(along) * h * .42)
    base = np.array([size * .5, size * .97])
    fill = {4: 1.5, 8: 1.25, 9: 1.35, 10: 1.1, 15: 1.4, 14: 1.1}.get(index, 1.)
    for layer in range(layers):
        shade = .60 + .44 * layer / (layers - 1)
        shoots = 7
        lean = rng.uniform(-.25, .25)
        stem = [base + np.array([math.sin(lean * t * 1.6) * t, -math.cos(lean * t) * t]) * size * .74 for t in np.linspace(0, 1, 9)]
        if layer % 2:
            twig(stem, 1.6 * SS, shade)
        for s in range(shoots + 1):
            patch = rng.uniform(.08, .92)
            t = .16 + .84 * s / shoots
            p = np.array(stem[min(8, int(t * 8))])
            side = (-1 if (s + layer) % 2 else 1)
            ang = lean + (0 if s == shoots else side * rng.uniform(.65, 1.45) * (1.15 - .45 * t))
            length = size * (.20 if s == shoots else rng.uniform(.30, .45) * (1 - .38 * abs(t - .45)))
            steps = max(2, int(length / (leaf * (.62 if not needle else .5)) * fill))
            bend = rng.uniform(-.5, .5) - side * .25
            line = [p.copy()]
            q, a_ = p.copy(), ang
            for i in range(steps):
                a_ += bend / steps
                q = q + np.array([math.sin(a_), -math.cos(a_)]) * length / steps
                line.append(q.copy())
            if layer != 0:
                twig(line, 1.0 * SS, shade)
            for i, q in enumerate(line[1:]):
                for d in ((-1, 1) if index != 4 else (-1, 1, -1, 1)):
                    if rng.random() < .12:
                        continue
                    j = rng.normal(0, leaf * (.16 if index != 4 else .8), 2)
                    one(a_ + d * rng.uniform(.5, 1.3), q[0] + j[0], q[1] + j[1], shade)
            one(a_ + rng.uniform(-.3, .3), q[0], q[1], shade)
    def down(x):
        return x.reshape(CELL, SS, CELL, SS, -1).mean((1, 3))
    art[:4 * SS], art[-2 * SS:], art[:, :4 * SS], art[:, -4 * SS:] = 0, 0, 0, 0      # nothing crosses into the next cell
    alpha = down(art[..., 3:])
    green = down(art[..., :3]) / np.maximum(alpha, 1e-4)
    autumn = down(fall) / np.maximum(alpha, 1e-4)
    seed = seeds[SS // 2::SS, SS // 2::SS]
    # Extend the nearest leaf's RGB and seed through the transparent gutters.
    mask = alpha[..., 0] > .35
    iy, ix = ndi.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    green, autumn, seed = green[iy, ix], autumn[iy, ix], seed[iy, ix]
    u8 = lambda v: np.clip(np.round(v * 255), 0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack((u8(green), u8(alpha)))), Image.fromarray(np.dstack((u8(autumn), u8(seed))))

def mip_atlas(cells, coverage_mask):
    base = CELL * 4
    packed = Image.new('RGBA', (base, base * 2 - 1))
    y = 0
    size = CELL
    while size:
        for i, cell in enumerate(cells):
            # Resize channels separately: the autumn alpha is data and must
            # not premultiply RGB. Green alpha is area-filtered per species.
            channels = [c.resize((size, size), Image.Resampling.BOX) for c in cell.split()]
            if coverage_mask and 4 <= size < CELL:
                ref = (np.asarray(cell.getchannel('A')) >= 128).mean()
                a = np.asarray(channels[3], dtype=np.float32)
                cutoff = np.quantile(a, 1 - ref)
                scale = min(2.75, 128 / max(1., cutoff))
                channels[3] = Image.fromarray(np.clip(a * scale, 0, 255).astype(np.uint8))
            packed.paste(Image.merge('RGBA', channels), ((i % 4) * size, y + (i // 4) * size))
        y += size * 4
        size //= 2
    # The two final levels span several species. L0 and L1 are faded long
    # before those levels except for grazing angles.
    last = packed.crop((0, y - 4, 4, y))
    for size in (2, 1):
        channels = [c.resize((size, size), Image.Resampling.BOX) for c in last.split()]
        packed.paste(Image.merge('RGBA', channels), (0, y))
        y += size
    return packed

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', type=Path, default=OUT)
    parser.add_argument('--leaves-only', action='store_true', help='Keep the existing bark maps')
    args = parser.parse_args()
    sources = {n: leafset(args.source, n) for n in dict.fromkeys(cell[1] for cell in CELLS) if n}
    fixed = existing_silhouettes()
    args.output.mkdir(parents=True, exist_ok=True)
    for prefix, lod_scale in (('', 1), ('m', MID_SIZE)):
        green, autumn = [], []
        for i, (name, n, card_m, leaf_m, hue) in enumerate(CELLS):
            pixels = UV_PIXELS * leaf_m / (card_m * lod_scale)
            g, f = cluster(sources[n] if n else fixed[name], pixels, i, hue)
            green.append(g)
            autumn.append(f)
            print(f'{prefix or "near"} {name:18s} {pixels:5.2f}px  coverage {(np.asarray(g)[...,3] >= 128).mean():.3f}', flush=True)
        for suffix, cells in (('g', green), ('f', autumn)):
            atlas = mip_atlas(cells, suffix == 'g')
            # WebP preserves alpha losslessly. Keep all RGB, including gutter
            # pixels carrying an alpha value of zero.
            atlas.save(args.output / f'leaves_{prefix}{suffix}.webp', quality=88, method=4, exact=True)
    if not args.leaves_only:
        for i, bark in enumerate(('001', '002', '009', '004', '010')):
            stem = args.source / f'Bark{bark}' / f'Bark{bark}_1K-JPG'
            colour = Image.open(f'{stem}_Color.jpg').convert('RGB')
            colour.save(args.output / f'bark_{i}_c.webp', quality=86, method=6)
            normal = Image.open(f'{stem}_NormalGL.jpg').convert('RGB')
            normal.resize((512, 512), Image.Resampling.LANCZOS).save(
                args.output / f'bark_{i}_n.webp', quality=90, method=6)

if __name__ == '__main__':
    main()
