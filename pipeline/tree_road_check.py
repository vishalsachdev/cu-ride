"""Trees whose trunk stands on a carriageway. Reads public/models/trees/trees.bin and the surface grid of the tiles (1 m cells); changes nothing.
  .venv/bin/python pipeline/tree_road_check.py [--list]"""
import sys, struct, gzip, json, os, numpy as np
from collections import Counter
b = open('public/models/trees/trees.bin', 'rb').read(); n = struct.unpack('<I', b[:4])[0]
X = np.frombuffer(b, '<f4', n, 4); Z = np.frombuffer(b, '<f4', n, 4 + 4 * n); H = np.frombuffer(b, '<u2', n, 4 + 8 * n) / 100; SP = np.frombuffer(b, 'u1', n, 4 + 12 * n); FL = np.frombuffer(b, 'u1', n, 4 + 13 * n)
idx = json.load(open('public/data/index.json')); names = idx.get('surf') or idx.get('classes') or idx.get('surface')
def tile(tx, tz):
    f = f'public/data/t/{tx}_{tz}.cut'
    if not os.path.exists(f): return None
    d = open(f, 'rb').read(); d = gzip.decompress(d) if d[:2] == b'\x1f\x8b' else d
    k = struct.unpack('<I', d[:4])[0]; j = json.loads(d[4:4 + k]); t, o, c = j['a']['sf']; return np.frombuffer(d, 'u1', c, 4 + k + o).reshape(256, 256)
TX, TZ = np.floor(X / 256).astype(int), np.floor(Z / 256).astype(int); cls = np.full(n, 255); deep = np.zeros(n, bool)
order = np.lexsort((TZ, TX)); keys = np.stack([TX, TZ], 1)[order]; cut = np.flatnonzero(np.any(np.diff(keys, axis=0), axis=1)) + 1
for g in np.split(order, cut):
    s = tile(TX[g[0]], TZ[g[0]])
    if s is None: continue
    i = np.floor(X[g] - TX[g] * 256).astype(int).clip(0, 255); j = np.floor(Z[g] - TZ[g] * 256).astype(int).clip(0, 255); cls[g] = s[j, i]
    p = np.pad(s, 1, mode='edge'); deep[g] = np.all([p[j + 1 + a, i + 1 + c] == s[j, i] for a in (-1, 0, 1) for c in (-1, 0, 1)], axis=0) # all eight neighbours too: at least 1 m from the edge
if __name__ == '__main__':
    print('index keys', list(idx)[:30], 'names', names, 'low', idx.get('low')); print('trees', n, 'classes', Counter(cls.tolist()).most_common(30)); print('1 m inside', Counter(cls[deep].tolist()).most_common(30))
