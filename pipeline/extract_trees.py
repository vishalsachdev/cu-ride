"""Collect every tree from the streamed tiles into one small file so the trees system can draw far canopy
beyond the loaded tile ring. Positions, height, crown radius and species are copied unchanged from the tiles.
Output public/models/trees/trees.bin: u32 n, then f32 x[n], f32 z[n], u16 h_cm[n], u16 r_cm[n], u8 species[n], u8 flags[n]."""
import glob, gzip, json, struct, os, tempfile
import numpy as np
T = 256
TY = {'u1': np.uint8, 'u2': np.uint16, 'u4': np.uint32, 'i2': np.int16, 'i4': np.int32, 'f4': np.float32}
X, Z, H, R, S, F = [], [], [], [], [], []
for f in sorted(glob.glob(os.environ.get('DATA', 'public/data') + '/t/*.cut')):
    tx, tz = map(int, os.path.basename(f)[:-4].split('_'))
    b = gzip.open(f).read() if open(f, 'rb').read(2) == b'\x1f\x8b' else open(f, 'rb').read()
    n = struct.unpack('<I', b[:4])[0]; j = json.loads(b[4:4 + n]); o = 4 + n
    if 'tr' not in j['a']: continue
    t, off, c = j['a']['tr']; a = np.frombuffer(b, TY[t], c, o + off).reshape(-1, 6)
    X.append(tx * T + a[:, 0] / 100); Z.append(tz * T + a[:, 1] / 100); H.append(a[:, 2]); R.append(a[:, 3]); S.append(a[:, 4]); F.append(a[:, 5])
x, z, h, r, s, fl = [np.concatenate(v) for v in (X, Z, H, R, S, F)]
# Use the stored centimetre coordinates so close surveyed trunks stay distinct.
key = np.rint(np.column_stack((x,z))*100).astype(np.int32)
_, u = np.unique(key, axis=0, return_index=True)
u.sort()
print('trees', len(x), 'unique', len(u))
x, z, h, r, s, fl = x[u], z[u], h[u], r[u], s[u], fl[u]
assert s.max() < 255
# Trunks on roads and street-side parking go under their own crown to planted ground (the tiles keep the old spot).
from tree_road_fix import apply as off_the_road, paths as off_the_paths, surveyed as beside_the_paths
x, z, keep, report = off_the_road(x, z, r / 100, fl, os.environ.get('DATA', 'public/data')); print('trunks on roads and parking strips', report)
x, z, h, r, s, fl = (v[keep] for v in (x, z, h, r, s, fl))
x, z, report = off_the_paths(x, z, h / 100, r / 100, fl, os.environ.get('DATA', 'public/data')); print('trunks on foot and cycle paths', report)
x, z, report, stay = beside_the_paths(x, z, h / 100, r / 100, fl, os.environ.get('DATA', 'public/data')); print('surveyed trunks in the width of a path', report)
output = os.environ.get('TREES_OUT', 'public/models/trees/trees.bin')
os.makedirs(os.path.dirname(output), exist_ok=True)
with tempfile.NamedTemporaryFile(dir=os.path.dirname(output), delete=False) as target:
    temporary = target.name
try:
    with open(temporary, 'wb') as o:
        o.write(struct.pack('<I', len(x)))
        for values, dtype in zip((x, z, h, r, s, fl), ('<f4','<f4','<u2','<u2','u1','u1')):
            o.write(values.astype(dtype).tobytes())
    if os.path.exists(output):
        os.chmod(temporary, os.stat(output).st_mode & 0o777)
    os.replace(temporary, output)
finally:
    if os.path.exists(temporary):
        os.unlink(temporary)
print('h pctl', np.percentile(h / 100, [5, 50, 95]), 'r pctl', np.percentile(r / 100, [5, 50, 95]), 'species>0', (s > 0).sum(), 'needle', (fl & 1).sum(), 'surveyed', np.count_nonzero(fl & 2))
