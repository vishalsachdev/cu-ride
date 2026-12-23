"""Stage Green Street additions without changing the served city.

.venv/bin/python pipeline/street_green.py --stage --apply
Every run starts from today's served tiles and tree model. --tile-source
can instead read a later merged tile set. Outputs stay under raw/street2.
"""
import argparse
import gzip
import json
from pathlib import Path
import struct
from tempfile import NamedTemporaryFile

ROOT = Path(__file__).resolve().parents[1]
CITY = ROOT / 'public/data'
STAGE = ROOT / 'raw/street2'
MANIFEST = Path(__file__).with_suffix('.json')


def read_cut(path):
    raw = gzip.decompress(path.read_bytes())
    length = struct.unpack_from('<I', raw)[0]
    return json.loads(raw[4:4 + length]), raw[4 + length:]


def pack_cut(header, body):
    encoded = json.dumps(header, separators=(',', ':'), ensure_ascii=False).encode()
    encoded += b' ' * (-len(encoded) % 4)
    raw = struct.pack('<I', len(encoded)) + encoded + body
    return gzip.compress(raw, compresslevel=8, mtime=0)


def street_meta(manifest, tile_key):
    """Builder hook: the payload is also bundled for installations with older tiles."""
    return {'version': manifest['version'], **manifest['tiles'][tile_key]} if tile_key in manifest['tiles'] else None


def patch_tile(header, body, manifest, key):
    """Part D: a conservative 6 m floor for young trees at documented pits.
    Keep positions, measured taller trees, crown radii and species intact."""
    meta = header['m']
    if f"{meta['x']}_{meta['z']}" != key:
        raise ValueError(f'unexpected coordinates for {key}')
    meta['gs'] = street_meta(manifest, key)
    pits = {(round(x*100), round(z*100)) for x, z in meta['gs']['pits']}
    buf = bytearray(body)
    dtype, offset, count = header['a']['tr']
    assert dtype == 'u2' and count % 6 == 0
    young = set()
    for i in range(offset, offset + count*2, 12):
        x, z, height = struct.unpack_from('<3H', buf, i)
        pos = (meta['x']*25600 + x, meta['z']*25600 + z)
        if pos in pits and height < 600:
            struct.pack_into('<H', buf, i+4, 600)
            young.add(pos)
    return buf, young


def patch_city(buf, young):
    city = bytearray(buf)
    n = struct.unpack_from('<I', buf)[0]
    assert len(buf) == 4 + n*14
    seen = set()
    for i in range(n):
        x = struct.unpack_from('<f', buf, 4+4*i)[0]
        if not -880 < x < -40:
            continue
        z = struct.unpack_from('<f', buf, 4+4*(i+n))[0]
        pos = (round(x*100), round(z*100))
        if pos in young:
            h = 4 + 8*n + 2*i
            if struct.unpack_from('<H', buf, h)[0] < 600:
                struct.pack_into('<H', city, h, 600)
            seen.add(pos)
    if seen != young:
        raise ValueError(f'tree model does not match tiles at {young - seen}')
    return city


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--stage', action='store_true', help='create staging directories')
    cli.add_argument('--apply', action='store_true', help='write staged results')
    cli.add_argument('--tile-source', type=Path, default=CITY, help='data folder containing t/')
    args = cli.parse_args()
    manifest = json.loads(MANIFEST.read_text())
    outputs, young = {}, set()
    for key in manifest['tiles']:
        rel = Path(f't/{key}.cut')
        header, body = read_cut(args.tile_source / rel)
        body, changed = patch_tile(header, body, manifest, key)
        young.update(changed)
        outputs[rel] = pack_cut(header, body)
    model = Path('models/trees/trees.bin')
    city = patch_city((ROOT/'public'/model).read_bytes(), young)
    outputs[model] = city
    outputs[model.with_suffix('.bin.pk')] = gzip.compress(city, 9, mtime=0)
    count = 0
    for rel, data in outputs.items():
        dest = STAGE / rel
        if dest.resolve() != dest:
            cli.error(f'redirected stage path {dest}')
        if args.stage:
            dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists() and dest.read_bytes() == data:
            continue
        print(rel)
        count += 1
        if args.apply:
            with NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
                tmp.write(data)
            Path(tmp.name).replace(dest)
    print(f'{len(young)} young trees, {count} files {"changed" if args.apply else "would change"}')


if __name__ == '__main__':
    main()
