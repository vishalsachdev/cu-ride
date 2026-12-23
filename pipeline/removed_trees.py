"""Owner removals for build_tiles.py and the offline Alma tile patch.
Run .venv/bin/python pipeline/plaza_alma.py --apply to prepare copies, including trees.bin.pk.
"""
import struct
import numpy as np
T = 256
# x, z (metres, world frame), reason
REMOVED = [(4.89, 6.25, 'Field note, 2026-12-22. large tree next to the Alma Mater, crown hung over the statue'),
           (-757.81, 1173.5, 'inferred from lidar, stood on the Red Grange statue')]
R = 1.0  # match radius, metres

def alma_distance(x, z):
    # Outermost tread in core_alma.ts, rotated pi about (0.2, -7.3).
    # Round back to stored centimetres before comparing the float32 city file.
    dx = np.maximum(np.abs(np.rint(np.asarray(x, dtype=float)*100) - 20) - 178, 0)
    dz = np.maximum(np.abs(np.rint(np.asarray(z, dtype=float)*100) + 745) - 140, 0)
    return np.hypot(dx, dz) / 100

def keep(x, z):
    k = alma_distance(x, z) > 7
    for a, b, _ in REMOVED: k &= np.hypot(x - a, z - b) > R
    return k

def city_trees(b):
    n = struct.unpack('<I', b[:4])[0]; o = 4; A = []
    for t in ('<f4', '<f4', '<u2', '<u2', 'u1', 'u1'): a = np.frombuffer(b, t, n, o); A.append(a); o += a.nbytes
    assert o == len(b)
    return A

def prune_city(b):
    A = city_trees(b)
    k = keep(A[0], A[1])
    return struct.pack('<I', int(k.sum())) + b''.join(a[k].tobytes() for a in A)

if __name__ == '__main__':
    from plaza_alma import main
    main()
