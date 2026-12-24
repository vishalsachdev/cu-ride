#!/usr/bin/env python3
"""Smaller copies of existing assets for phones (src/core/phone_assets.ts maps the URL when `phone` is true).
Only reduces what is already in public/; source, author and licence stay those of the original (see the SOURCES.md and sources.json beside each original).
Run: python3 tools/phone_assets.py [tex] [more...]   (no argument: everything). Output is deterministic, so a second run changes nothing.

  tex     public/tex/<slot>_c.webp (1024) -> public/tex/p/<slot>_c.webp at 512; _n and _a (512) -> 256. A file that is not larger than its target size keeps its size and is only packed harder.
  trees   public/models/trees/{leaves_*,bark_*}.webp -> .../p/: the leaf atlases hold a mip chain (squares 2048, 1024, 512 ... stacked), the phone copy starts one level lower; bark colour 512, normal 256.
  people  public/models/people/people.{json,bin} -> .../p/: both levels of detail of a body get the data of the lower one (the loader needs no change); atlases p<k>_{c,n}.webp 512; people.bin.pk is the gzip of people.bin.
  alma    public/landmarks/alma_{nrm,cav}.jpg -> public/landmarks/p/: 1024 and 512 (originals 2048 and 1024).
  bike    public/models/bike/*.webp -> .../p/ at 256 (originals 512).
  aerial  public/data/aerial.jpg (4096 px) -> public/data/p/aerial.jpg at 2048: the ground worker reduces it to 2048 as soon as it reads it.
"""
import sys, shutil, json, gzip, struct
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent / 'public'
SIZE = {'c': 512, 'n': 256, 'a': 256}
QUALITY = {'c': 65, 'n': 70, 'a': 70}  # not told apart from 80 on a phone screen; 0.75 MB less before the first ride


def tex():
    out = ROOT / 'tex' / 'p'
    out.mkdir(exist_ok=True)
    n = before = after = 0
    for f in sorted((ROOT / 'tex').glob('*_[cna].webp')):
        want = SIZE[f.stem[-1]]
        im = Image.open(f)
        dest = out / f.name
        im = im.convert('RGB')
        (im if im.width <= want else im.resize((want, want), Image.LANCZOS)).save(dest, 'WEBP', quality=QUALITY[f.stem[-1]], method=6)
        if dest.stat().st_size >= f.stat().st_size and im.width <= want:
            shutil.copyfile(f, dest)
        n += 1; before += f.stat().st_size; after += dest.stat().st_size
    print(f'tex: {n} files {before/1e6:.2f} MB -> {after/1e6:.2f} MB')


def small(f, dest, side, q=80):
    im = Image.open(f)
    if im.width <= side:
        shutil.copyfile(f, dest); return
    im = im.convert('RGBA' if im.mode == 'RGBA' else 'RGB')
    im.resize((side, side), Image.LANCZOS).save(dest, 'WEBP', quality=q, method=6)


def report(name, files):
    before = sum(a.stat().st_size for a, _ in files); after = sum(b.stat().st_size for _, b in files)
    print(f'{name}: {len(files)} files {before/1e6:.2f} MB -> {after/1e6:.2f} MB')


def trees():
    src = ROOT / 'models' / 'trees'; out = src / 'p'; out.mkdir(exist_ok=True); done = []
    for f in sorted(src.glob('leaves_*.webp')):
        # the packed mip chain: width w, squares w, w/2, ... one below the other; drop the first square
        im = Image.open(f); w = im.width; half = w // 2
        im.crop((0, w, half, im.height)).save(out / f.name, 'WEBP', quality=70, method=6, lossless=False); done.append((f, out / f.name))
    for f in sorted(src.glob('bark_*_[cn].webp')):
        side = 512 if f.stem.endswith('_c') else 256
        im = Image.open(f).convert('RGB').resize((side, side), Image.LANCZOS); im.save(out / f.name, 'WEBP', quality=80, method=6); done.append((f, out / f.name))
    report('trees', done)


def people():
    src = ROOT / 'models' / 'people'; out = src / 'p'; out.mkdir(exist_ok=True)
    meta = json.loads((src / 'people.json').read_text()); buf = (src / 'people.bin').read_bytes(); body = bytearray(); arch = []
    cache = {}
    for a in meta['arch']:
        lods = sorted(a['lods'], key=lambda l: l['level']); keep = lods[-1] if len(lods) > 1 else lods[0]
        key = (keep['vo'], keep['io'])
        if key not in cache:
            vo = len(body); body += buf[keep['vo']:keep['vo'] + keep['v'] * 28]; io = len(body); body += buf[keep['io']:keep['io'] + keep['t'] * 6]
            while len(body) % 4: body += b'\0'
            cache[key] = (vo, io)
        vo, io = cache[key]
        a = dict(a); a['lods'] = [dict(keep, level=l['level'], vo=vo, io=io) for l in lods]; arch.append(a)
    meta = dict(meta, arch=arch)
    (out / 'people.json').write_text(json.dumps(meta, separators=(',', ':')))
    (out / 'people.bin').write_bytes(body); (out / 'people.bin.pk').write_bytes(gzip.compress(bytes(body), 9, mtime=0))
    done = [(src / 'people.bin.pk', out / 'people.bin.pk'), (src / 'people.json', out / 'people.json')]
    for f in sorted(src.glob('p[0-9]*_[cn].webp')):
        im = Image.open(f); im = im.convert('RGBA' if im.mode == 'RGBA' else 'RGB'); im.resize((512, 512), Image.LANCZOS).save(out / f.name, 'WEBP', quality=80, method=6); done.append((f, out / f.name))
    report('people', done)


def rider():
    """rider5.{json,bin} -> p/: the same vertices, the same bones, folds and textures; only the triangle lists are thinned (meshoptimizer, borders locked, hands untouched, skin weights, colour, normals and
    picture coordinates count in the error). The bones and folds move the vertices that stay, so nothing else in the file changes: the offsets stay, the room of the cut triangles is zeros (the .pk packs it away).
    The two ranges of a block (the body that first person hides, then sleeves and hands) are thinned apart and stay in that order. Needs `meshoptimizer` and `numpy` (the project venv)."""
    import ctypes, numpy as np, meshoptimizer as mo
    from meshoptimizer.simplifier import lib; P = ctypes.POINTER
    lib.meshopt_simplifyWithAttributes.argtypes = [P(ctypes.c_uint), P(ctypes.c_uint), ctypes.c_size_t, P(ctypes.c_float), ctypes.c_size_t, ctypes.c_size_t, P(ctypes.c_float), ctypes.c_size_t, P(ctypes.c_float), ctypes.c_size_t, P(ctypes.c_ubyte), ctypes.c_size_t, ctypes.c_float, ctypes.c_uint, P(ctypes.c_float)]
    lib.meshopt_simplifyWithAttributes.restype = ctypes.c_size_t
    src = ROOT / 'models' / 'rider'; out = src / 'p'; out.mkdir(exist_ok=True)
    meta = json.loads((src / 'rider5.json').read_text()); buf = bytearray((src / 'rider5.bin').read_bytes()); RATIO = {'cloth': 0.3, 'solid': 0.3}; report_rows = []
    hands = [i for i, b in enumerate(meta['bones']) if b['n'] in ('handR', 'handL')]
    for name, b in meta['blocks'].items():
        L = b['layout']; n = b['v']; ind = np.frombuffer(bytes(buf), dtype=np.uint16, count=b['ind'], offset=L['i']).astype(np.uint32)
        f = lambda dt, c, off, d: np.frombuffer(bytes(buf), dtype=dt, count=n * c, offset=off).reshape(n, c).astype(np.float32) / d
        pos = f(np.int16, 3, L['p'], 8192); w = f(np.uint8, 4, L['w'], 255); bi = np.frombuffer(bytes(buf), dtype=np.uint8, count=n * 4, offset=L['b']).reshape(n, 4)
        col = f(np.uint8, 3, L['c'], 255); nor = f(np.int8, 3, L['n'], 127); uv = f(np.uint16, 2, L['uv'], 65535) if not b['morph'] else np.zeros((n, 2), np.float32)
        attr = np.ascontiguousarray(np.hstack([nor, w, col, uv]), dtype=np.float32); weights = np.array([0.5] * 3 + [0.6] * 4 + [0.15] * 3 + [1.0] * 2, dtype=np.float32)
        lock = np.zeros(n, dtype=np.uint8); hw = (w * np.isin(bi, hands)).sum(axis=1); lock[hw > 0.01] = 1  # hands and fingers keep every triangle
        parts = [ind[:b['body']], ind[b['body']:]]; res = []
        for part in parts:
            dst = np.zeros_like(part); err = ctypes.c_float(0); P = ctypes.POINTER  # the package's own wrapper of this call passes no argument types and does nothing
            k = lib.meshopt_simplifyWithAttributes(dst.ctypes.data_as(P(ctypes.c_uint)), part.ctypes.data_as(P(ctypes.c_uint)), len(part), pos.ctypes.data_as(P(ctypes.c_float)), n, 12, attr.ctypes.data_as(P(ctypes.c_float)), attr.shape[1] * 4,
                                                   weights.ctypes.data_as(P(ctypes.c_float)), attr.shape[1], lock.ctypes.data_as(P(ctypes.c_ubyte)), max(12, int(len(part) * RATIO[name]) // 3 * 3), 0.05, mo.SIMPLIFY_LOCK_BORDER, ctypes.byref(err))
            res.append(dst[:k].copy()); report_rows.append((name, len(part) // 3, k // 3, err.value))
        new = np.concatenate(res).astype(np.uint16); buf[L['i']:L['i'] + 2 * b['ind']] = b'\0' * (2 * b['ind']); buf[L['i']:L['i'] + 2 * len(new)] = new.tobytes()
        b['body'] = len(res[0]); b['ind'] = len(new)
    (out / 'rider5.json').write_text(json.dumps(meta, separators=(',', ':'))); (out / 'rider5.bin').write_bytes(bytes(buf))
    for r in report_rows: print('rider', r[0], 'triangles', r[1], '->', r[2], 'error', round(r[3], 5))
    report('rider', [(src / 'rider5.bin', out / 'rider5.bin'), (src / 'rider5.json', out / 'rider5.json')])


def alma():
    src = ROOT / 'landmarks'; out = src / 'p'; out.mkdir(exist_ok=True); done = []
    for name, side in (('alma_nrm.jpg', 1024), ('alma_cav.jpg', 512)):
        Image.open(src / name).convert('RGB').resize((side, side), Image.LANCZOS).save(out / name, 'JPEG', quality=88, optimize=True); done.append((src / name, out / name))
    report('alma', done)


def bike():
    src = ROOT / 'models' / 'bike'; out = src / 'p'; out.mkdir(exist_ok=True); done = []
    for f in sorted(src.glob('*.webp')):
        small(f, out / f.name, 256); done.append((f, out / f.name))
    report('bike', done)


def aerial():
    src = ROOT / 'data'; out = src / 'p'; out.mkdir(exist_ok=True)
    im = Image.open(src / 'aerial.jpg').convert('RGB'); im = im.resize((2048, round(im.height * 2048 / im.width)), Image.LANCZOS)
    im.save(out / 'aerial.jpg', 'JPEG', quality=86, optimize=True); report('aerial', [(src / 'aerial.jpg', out / 'aerial.jpg')])


if __name__ == '__main__':
    what = sys.argv[1:] or ['tex', 'trees', 'people', 'alma', 'bike', 'aerial', 'rider']
    for w in what:
        globals()[w]()
