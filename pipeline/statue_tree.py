"""Take the trees named in removed_trees.REMOVED out of their tiles and the city file. Run again: no change.
.venv/bin/python pipeline/statue_tree.py [--apply]"""
import gzip, os, sys, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat, removed_trees as R
go = '--apply' in sys.argv; n = 0
for x, z, why in R.REMOVED:
    i, k = int(np.floor(x / 256)), int(np.floor(z / 256)); p = f'public/data/t/{i}_{k}.cut'; j, A = paint_flat.read(p)
    t = A['tr'].reshape(-1, 6); d = np.hypot(t[:, 0] / 100 + i * 256 - x, t[:, 1] / 100 + k * 256 - z); keep = d > R.R; print(p, 'trees', len(t), 'to remove', int((~keep).sum()), 'nearest', round(float(d.min()), 2), why); n += int((~keep).sum())
    if go and not keep.all(): A['tr'] = t[keep].reshape(-1).copy(); paint_flat.write(p, j, A)
p = 'public/models/trees/trees.bin'; raw = p if os.path.exists(p) else p + '.pk'; b = open(raw, 'rb').read(); z = b[:2] == b'\x1f\x8b'; b = gzip.decompress(b) if z else b
C = R.city_trees(b); k = np.ones(len(C[0]), bool)
for x, y, _ in R.REMOVED: k &= np.hypot(C[0] - x, C[1] - y) > R.R
print(raw, 'gzip' if z else 'plain', len(k), 'to remove', int((~k).sum()))
if go and not k.all():
    out = np.uint32(k.sum()).tobytes() + b''.join(a[k].tobytes() for a in C); out = gzip.compress(out, 9, mtime=0) if z else out; open(raw + '.n', 'wb').write(out); os.replace(raw + '.n', raw)
