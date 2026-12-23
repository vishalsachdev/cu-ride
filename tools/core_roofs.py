"""Extract measured roof heights (USGS 3DEP lidar, class 6 max return, 1 m grid) around each core landmark into
public/landmarks/core_roofs.json. Height is cm above the building's ground elevation (BuildingRec.y), u16, base64.
Run from the repo root: .venv/bin/python tools/core_roofs.py   (needs raw/lidar.npz and a node-dumped rings file: tools/core_rings.mjs)"""
import numpy as np, json, base64, sys
rings = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'raw/core_rings.json'))
z = np.load('raw/lidar.npz'); X0 = int(z['X0']); Z0 = int(z['Z0']); bld = z['bld']; top = z['top']
out = {}
for o in rings:
    r = o['ring']; xs = r[0::2]; zs = r[1::2]; pad = 3
    x0 = int(np.floor(min(xs))) - pad; x1 = int(np.ceil(max(xs))) + pad; z0 = int(np.floor(min(zs))) - pad; z1 = int(np.ceil(max(zs))) + pad
    g = bld[z0 - Z0:z1 - Z0, x0 - X0:x1 - X0].astype('f8').copy(); g[g < 0] = np.nan
    # first return can see a tower the classifier labelled otherwise: where class 6 is missing but first return is within 1.5 m of a neighbour class-6 value, keep nan and fill below
    h = g - o['y']; h[h < -0.5] = np.nan
    # fill gaps by repeated neighbour averaging (inside the footprint these are mostly shadowed or unclassified cells)
    for _ in range(40):
        m = np.isnan(h)
        if not m.any(): break
        p = np.pad(h, 1, constant_values=np.nan); st = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]]); c = np.nansum(st, 0); n = (~np.isnan(st)).sum(0)
        f = np.where(n > 0, c / np.maximum(n, 1), np.nan); h = np.where(m, f, h)
    h = np.nan_to_num(h, nan=0.0); h = np.clip(h, 0, 80)
    # 3x3 median removes chimney / antenna spikes and speckle but keeps ridges (median of a plane is the plane)
    p = np.pad(h, 1, mode='edge'); st = np.stack([p[i:i + h.shape[0], j:j + h.shape[1]] for i in range(3) for j in range(3)]); h = np.median(st, 0)
    # remove point-like spikes (chimneys, turrets, antennas, small domes, which are hand-modelled where they matter) with openings by short LINE elements in
    # four directions, keeping the union: a ridge is long in one direction and survives, a spike is short in all of them and goes
    from scipy.ndimage import minimum_filter, maximum_filter
    def line(a, fp): return maximum_filter(minimum_filter(a, footprint=fp, mode='nearest'), footprint=fp, mode='nearest')
    L = 9; fps = [np.ones((1, L), bool), np.ones((L, 1), bool), np.eye(L, dtype=bool), np.eye(L, dtype=bool)[::-1]]
    h = np.maximum.reduce([line(h, f) for f in fps])
    u = np.round(h * 100).astype('<u2')
    out[o['n']] = dict(x0=x0, z0=z0, w=int(u.shape[1]), h=int(u.shape[0]), d=base64.b64encode(u.tobytes()).decode())
json.dump(out, open('public/landmarks/core_roofs.json', 'w'), separators=(',', ':')); print({k: (v['w'], v['h']) for k, v in out.items()})
