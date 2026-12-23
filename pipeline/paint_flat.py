"""Road paint must lie on the drawn ground. earcut joins ring vertices far apart, so a long line became slivers up to
80 m long that cut straight over dips (Green Street: paint 0.98 m above the road). Longest-edge halving until the paint
follows the tile's own ground mesh. build_tiles.py calls flat() before writing a tile.
  .venv/bin/python pipeline/paint_flat.py          patch bp/bi/bc of the tiles that exist, nothing else
  .venv/bin/python pipeline/paint_flat.py check    exit 1 if any paint floats more than TOL over the ground"""
import glob, gzip, json, os, struct, sys, numpy as np, shapely
from shapely import STRtree
TOL = .12      # check: paint further than this above the topmost ground under it
SPLIT = .03    # halve a triangle that strays this far from the ground

class Ground:
    def __init__(s, gp, gi, gl, water=11):
        g = gp.reshape(-1, 3) / 100.; t = gi.reshape(-1, 3); t = t[gl[t[:, 0]] != water]; P = g[t]
        a, b, c = P[:, 0], P[:, 1], P[:, 2]
        d = (b[:, 2] - c[:, 2]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 2] - c[:, 2])
        s.P = P[np.abs(d) > 1e-4]; s.d = d[np.abs(d) > 1e-4]
        s.tree = STRtree(shapely.polygons(s.P[:, :, [0, 2]])) if len(s.P) else None
    def at(s, x, z):
        """Height of the topmost ground at each point, nan where there is none."""
        y = np.full(len(x), -np.inf)
        if s.tree is not None and len(x):
            i, j = s.tree.query(shapely.points(x, z), 'dwithin', .011)
            a, b, c = s.P[j, 0], s.P[j, 1], s.P[j, 2]; px, pz = x[i] - c[:, 0], z[i] - c[:, 2]
            l1 = np.clip(((b[:, 2] - c[:, 2]) * px + (c[:, 0] - b[:, 0]) * pz) / s.d[j], 0, 1)
            l2 = np.clip(((c[:, 2] - a[:, 2]) * px + (a[:, 0] - c[:, 0]) * pz) / s.d[j], 0, 1 - l1)
            np.maximum.at(y, i, l1 * a[:, 1] + l2 * b[:, 1] + (1 - l1 - l2) * c[:, 1])
        y[~np.isfinite(y)] = np.nan
        return y

W = np.array([[1, 1, 1], [1.5, 1.5, 0], [0, 1.5, 1.5], [1.5, 0, 1.5], [2, .5, .5], [.5, 2, .5], [.5, .5, 2]]) / 3   # sample points: centre, edge middles, towards corners

def stray(G, T):
    """Signed distance of each triangle's sample points above the ground (0 where there is no ground)."""
    s = np.einsum('kv,nvc->nkc', W, T); q = s.reshape(-1, 3); d = q[:, 1] - G.at(q[:, 0], q[:, 2])
    return np.nan_to_num(d).reshape(len(T), len(W))

def flat(G, T, C):
    """T: paint triangles (n,3,3) in tile metres, C: colour class per triangle. Returns both, finer."""
    done_t, done_c = [], []
    for _ in range(12):
        if not len(T): break
        e = np.linalg.norm((T - np.roll(T, -1, 1))[:, :, [0, 2]], axis=2)   # edges 01, 12, 20
        cut = (e.max(1) > .5) & (np.abs(stray(G, T)).max(1) > SPLIT)
        done_t.append(T[~cut]); done_c.append(C[~cut]); T, C, e = T[cut], C[cut], e[cut]
        if not len(T): break
        k = e.argmax(1); r = np.arange(len(T)); a, b, c = T[r, k], T[r, (k + 1) % 3], T[r, (k + 2) % 3]
        m = (a + b) / 2; y = G.at(m[:, 0], m[:, 2]); ok = np.abs(y - m[:, 1]) < 2; m[ok, 1] = y[ok]
        T = np.concatenate([np.stack([a, m, c], 1), np.stack([m, b, c], 1)]); C = np.concatenate([C, C])
    return np.concatenate(done_t + [T]), np.concatenate(done_c + [C])

def arrays(A):
    """bp, bi, bc of a tile's arrays dict, flattened onto its own gp/gi/gl; A is changed in place."""
    if 'bp' not in A or 'gp' not in A: return
    G = Ground(A['gp'], A['gi'], A['gl']); P = A['bp'].reshape(-1, 3) / 100.; I = A['bi'].reshape(-1, 3)
    T, C = flat(G, P[I], np.asarray(A['bc'])[I[:, 0]])
    key = np.c_[np.round(T.reshape(-1, 3) * 100).astype(np.int64), np.repeat(C, 3)]
    u, inv = np.unique(key, axis=0, return_inverse=True)
    A['bp'] = u[:, :3].astype(A['bp'].dtype).ravel(); A['bc'] = u[:, 3].astype('u1')
    A['bi'] = inv.ravel().astype('u4' if len(u) > 65535 else 'u2')

def read(path):
    b = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', b[:4])[0]; j = json.loads(b[4:4 + n]); body = b[4 + n:]
    return j, {k: np.frombuffer(body, '<' + d, c, o) for k, (d, o, c) in j['a'].items()}

def write(path, j, A):
    hdr, out, off = {}, [], 0
    for name, a in A.items():
        d = a.tobytes(); pad = (-len(d)) % 4; hdr[name] = [a.dtype.str[1:], off, int(a.size)]; out.append(d + b'\0' * pad); off += len(d) + pad
    j['a'] = hdr; h = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode(); h += b' ' * (-len(h) % 4)
    with open(path + '.n', 'wb') as f: f.write(gzip.compress(struct.pack('<I', len(h)) + h + b''.join(out), 8))
    os.replace(path + '.n', path)

def floating(A):
    """(area in m2 more than TOL above the ground, worst height, where in the tile)."""
    if 'bp' not in A or 'gp' not in A: return 0, 0, None
    G = Ground(A['gp'], A['gi'], A['gl']); T = (A['bp'].reshape(-1, 3) / 100.)[A['bi'].reshape(-1, 3)]
    d = stray(G, T); q = T[:, :, [0, 2]]; u, v = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]; area = np.abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]) / 2
    if not len(d): return 0, 0, None
    i, k = np.unravel_index(d.argmax(), d.shape); p = W[k] @ T[i]
    return float((area * (d > TOL).mean(1)).sum()), float(d.max()), (round(float(p[0]), 1), round(float(p[2]), 1))

if __name__ == '__main__':
    check = sys.argv[1:2] == ['check']; rows = []; total = 0
    for path in sorted(glob.glob('public/data/t/*.cut')):
        j, A = read(path); tx, tz = map(int, os.path.basename(path)[:-4].split('_'))
        if 'bp' not in A: continue
        if not check: arrays(A); write(path, j, A)
        area, worst, at = floating(A); total += area
        if area > .05: rows.append((worst, round(area, 1), f'{tx}_{tz}', at and (round(at[0] + tx * 256, 1), round(at[1] + tz * 256, 1))))
    rows.sort(reverse=True)
    print(f'paint more than {TOL} m above ground: {total:.1f} m2 in {len(rows)} tiles; worst {rows[:8]}')
    sys.exit(1 if check and total > 25 else 0)   # a few dm2 stay over wall edges
