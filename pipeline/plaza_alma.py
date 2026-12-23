"""Offline, dry by default. Run from the repository root:
.venv/bin/python pipeline/plaza_alma.py --apply
Reuses raw/alma copies. Add --refresh after a data rebuild to start from public again.
"""
import argparse
import gzip
import json
from pathlib import Path
import struct

import numpy as np
import shapely as sh
from common import ll2xz
from removed_trees import T, alma_distance, keep, prune_city

SOURCE = Path('public')
OUT = Path('raw/alma')
TILES = [(i, j) for i in (-1, 0) for j in (-1, 0)]
CITY = Path('models/trees/trees.bin')
BAND = .18  # estimated single course, inside the pavement


def outline():
    """Use the same projected centrelines and default footway width as build_tiles.
    Only fill the island enclosed by the loop and crosswalk around the statue.
    """
    site, loop, cross, corner, garden, flowers = ids = (
        534647611, 561583006, 561583007, 968962986, 1206979623, 1207000656)
    ways = {}
    for e in json.loads(Path('raw/osm.json').read_bytes())['elements']:
        if e['type'] == 'way' and e['id'] in ids:
            ways[e['id']] = [ll2xz(g['lon'], g['lat']) for g in e['geometry']]
    ring = sh.Polygon(ways[loop][1:-1])
    assert ring.contains(sh.Point(.2, -7.3)) and ways[cross] == [ways[loop][1], ways[loop][-2]]
    paths = sh.union_all([sh.LineString(ways[i]).buffer(1.05, quad_segs=3)
                          for i in (loop, cross, corner)])
    planted = sh.union_all([sh.Polygon(ways[garden]), sh.Polygon(ways[flowers])])
    paving = (paths | ring).intersection(sh.Polygon(ways[site])).difference(planted)
    stone = paving.buffer(-BAND, join_style='mitre', mitre_limit=2)
    return ring, stone, paving - stone


def unpack(data):
    raw = gzip.decompress(data)
    n, = struct.unpack_from('<I', raw)
    head = json.loads(raw[4:4+n])
    return head, {k: np.frombuffer(raw, '<'+dt, count, 4+n+offset)
                  for k, (dt, offset, count) in head['a'].items()}


def pack(head, arrays):
    body = bytearray()
    for name, a in arrays.items():
        head['a'][name] = [a.dtype.str[1:], len(body), a.size]
        body.extend(a.tobytes())
        body.extend(bytes(-len(body) % 4))
    h = json.dumps(head, separators=(',', ':'), ensure_ascii=False).encode()
    h += b' ' * (-len(h) % 4)
    return gzip.compress(struct.pack('<I', len(h))+h+body, 8, mtime=0)


def pavement(a, ox, oz, ring, stone, brick):
    # Make the enclosed lawn ride and register as walk. Its triangles already
    # terminate at the inner edge of the surrounding paths. Don't move a vertex.
    gp = a['gp'].reshape(-1, 3).astype(float) / 100 + [ox, 0, oz]
    gi = a['gi'].reshape(-1, 3)
    pts = gp[gi][:, :, [0, 2]]
    region = stone.union(brick)
    x0, z0, x1, z1 = region.bounds
    ids = np.flatnonzero(((pts.max(1) >= [x0, z0]) & (pts.min(1) <= [x1, z1])).all(1))
    polygons = sh.polygons(pts[ids])
    layers = a['gl'][gi[ids, 0]]
    fill = np.isin(layers, [7, 8]) & sh.contains(ring, polygons)
    if fill.any():
        v = np.unique(gi[ids[fill]])
        assert not np.isin(gi[np.setdiff1d(np.arange(len(gi)), ids[fill])], v).any()
        a['gl'] = a['gl'].copy()
        a['gl'][v] = 5
        layers[fill] = 5
    sf = a['sf'].reshape(T, T).copy()
    z, x = np.mgrid[:T, :T]
    inside = sh.contains_xy(ring, x+ox+.5, z+oz+.5)
    sf[inside & np.isin(sf, [7, 8])] = 5
    a['sf'] = sf.ravel()

    # The ground worker's 1 m material mask grows brick two more cells.
    # Instead clip both finishes against each triangle and interpolate its plane.
    # Tile-local position in metres, y relative to tile base. Winding faces up.
    # Centimetre rounding at the path edge leaves slivers where lawn and walk
    # overlap. Follow the walk side only so each fragment has just one finish.
    pieces = []
    for band, shape in enumerate((stone, brick)):
        for k in np.flatnonzero(sh.intersects(shape, polygons) & np.isin(layers, [5, 6])):
            clipped = shape.intersection(polygons[k])
            if clipped.area < 1e-9:
                continue
            face = gp[gi[ids[k]]]
            plane = np.linalg.solve(np.c_[face[:, [0, 2]], np.ones(3)], face[:, 1])
            for tri in sh.constrained_delaunay_triangles(clipped).geoms:
                if tri.area < 1e-9:
                    continue
                for x, z in list(sh.orient_polygons(tri, exterior_cw=True).exterior.coords)[:3]:
                    pieces.append((x-ox, plane @ [x, z, 1], z-oz, band))
    if pieces:
        a['alma'] = np.asarray(pieces, dtype='<f4').ravel()


def patch_tile(data, i, j, shapes, species):
    h, arrays = unpack(data)
    result = arrays.copy()
    ox, oz = i*T, j*T
    if 'tr' in arrays:
        q = arrays['tr'].reshape(-1, 6)
        x, z = q[:, 0]/100+ox, q[:, 1]/100+oz
        d = alma_distance(x, z)
        ok = keep(x, z)
        for k in np.flatnonzero(d <= 12):
            sp, flags = q[k, 4:]
            print('keep' if ok[k] else 'remove', f'{i}_{j} tr[{k}] ({x[k]:.2f}, {z[k]:.2f})',
                  species[sp-1] if sp else 'unknown', 'survey' if flags & 2 else 'lidar', f'{d[k]:.2f} m')
        result['tr'] = q[ok].ravel()
    pavement(result, ox, oz, *shapes)
    if all(k in arrays and np.array_equal(v, arrays[k]) for k, v in result.items()):
        return data
    return pack(h, result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--refresh', action='store_true')
    args = parser.parse_args()
    shapes = outline()
    species = json.loads((SOURCE/'data/index.json').read_bytes())['species']
    changed = 0

    def read(rel):
        path = OUT/rel
        return ((SOURCE/rel) if args.refresh or not path.exists() else path).read_bytes()

    def stage(rel, data):
        nonlocal changed
        dest = OUT/rel
        if dest.exists() and dest.read_bytes() == data:
            return
        if not dest.exists() and (SOURCE/rel).exists() and (SOURCE/rel).read_bytes() == data:
            return
        print('stage' if args.apply else 'would stage', dest)
        changed += 1
        if args.apply:
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.with_suffix(dest.suffix+'.tmp')
            tmp.write_bytes(data)
            tmp.replace(dest)

    for i, j in TILES:
        rel = Path(f'data/t/{i}_{j}.cut')
        stage(rel, patch_tile(read(rel), i, j, shapes, species))
    city = prune_city(read(CITY))
    stage(CITY, city)
    packed = CITY.with_suffix('.bin.pk')
    encoded = read(packed)
    stage(packed, encoded if gzip.decompress(encoded) == city else gzip.compress(city, 9, mtime=0))
    print('changed' if args.apply else 'would change', changed)


if __name__ == '__main__':
    main()
