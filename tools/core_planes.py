#!/usr/bin/env python3
"""Planar roofs for the campus core landmarks. Fits roof planes (sequential RANSAC) to the USGS 3DEP lidar first surface of each building,
labels every footprint cell with its plane, and writes public/landmarks/core_roofs.json:
  d   cell-centre heights from the planes (cm above the building floor, u16): wall tops and eaves read these
  n   node heights at cell corners (w+1 x h+1), ridges and valleys solved from the two planes (min at a ridge, max at a valley)
  it  detected extras above the plane fit: [kind, x, z, w, d, angle, hFront, hEave, hTop] with kind 0 chimney, 1 dormer, 2 roof box
Floor elevation = BuildingRec.y of the tile data (raw/core_rings.json, from tools/core_rings.mjs); core_outlines.json y is patched to match.
Run from the repo root: .venv/bin/python tools/core_planes.py   (needs raw/lidar.npz)."""
import numpy as np, json, base64, math, os
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
rng = np.random.default_rng(7)
z = np.load('raw/lidar.npz'); X0 = int(z['X0']); Z0 = int(z['Z0']); bld = z['bld']
out_path = 'public/landmarks/core_outlines.json'; outl = json.load(open(out_path))
ry = {}
for r in json.load(open('raw/core_rings.json')): ry[r['n']] = r['y']
def raster(ring, w, h, x0, z0):
    im = Image.new('1', (w, h), 0); ImageDraw.Draw(im).polygon([(ring[i] - x0, ring[i + 1] - z0) for i in range(0, len(ring), 2)], fill=1); return np.array(im)
def fit(U, V, H):
    A = np.c_[U, V, np.ones_like(U)]; s = np.linalg.lstsq(A, H, rcond=None)[0]; return s
def plane_at(p, u, v): return p[0] * u + p[1] * v + p[2]
def segment(U, V, H, valid):
    planes = []; rem = valid.copy(); labs = -np.ones(valid.shape, int)
    for _ in range(26):
        idx = np.argwhere(rem)
        if len(idx) < 10: break
        u = idx[:, 1] + .5; v = idx[:, 0] + .5; hv = H[idx[:, 0], idx[:, 1]]; best = (0, None)
        for t in range(500):
            k = rng.integers(len(idx)); near = np.where((np.abs(idx[:, 0] - idx[k, 0]) <= 4) & (np.abs(idx[:, 1] - idx[k, 1]) <= 4))[0]
            if len(near) < 6: continue
            tri = np.append(rng.choice(near, 2, replace=False), k); A = np.c_[u[tri], v[tri], np.ones(3)]
            if abs(np.linalg.det(A)) < 1.5: continue
            p = np.linalg.solve(A, hv[tri])
            if abs(p[0]) > 1.8 or abs(p[1]) > 1.8: continue
            c = (np.abs(plane_at(p, u, v) - hv) < .2).sum()
            if c > best[0]: best = (c, p)
        if best[1] is None: break
        p = best[1]
        for _ in range(3):
            inl = np.abs(plane_at(p, u, v) - hv) < .22
            if inl.sum() < 6: break
            p = fit(u[inl], v[inl], hv[inl])
        inl = np.abs(plane_at(p, u, v) - hv) < .22
        m = np.zeros_like(rem); m[idx[inl, 0], idx[inl, 1]] = True
        lab, nl = ndi.label(m, structure=np.ones((3, 3)))
        if nl == 0: break
        sizes = ndi.sum(m, lab, range(1, nl + 1)); big = lab == (1 + int(np.argmax(sizes)))
        if big.sum() < 12: break
        labs[big] = len(planes); planes.append(p); rem &= ~big
    return planes, labs
for name, o in outl.items():
    ring, holes = o['ring'], o['holes']; y = ry[name]; o['y'] = y
    xs, zs = ring[0::2], ring[1::2]; pad = 3
    x0 = int(math.floor(min(xs))) - pad; x1 = int(math.ceil(max(xs))) + pad; z0 = int(math.floor(min(zs))) - pad; z1 = int(math.ceil(max(zs))) + pad; w, h = x1 - x0, z1 - z0
    g = bld[z0 - Z0:z1 - Z0, x0 - X0:x1 - X0].astype('f8').copy(); g[g < 0] = np.nan; H = g - y
    foot = raster(ring, w, h, x0, z0)
    for hr in holes: foot &= ~raster(hr, w, h, x0, z0)
    ok = foot & ~np.isnan(H) & (H > -.5)
    Hf = H.copy(); Hf[~ok] = np.nan
    # fill gaps inside the footprint from neighbours, then a 3x3 median for speckle; this keeps chimneys (2+ cells) for the residual test
    for _ in range(40):
        m = np.isnan(Hf) & foot
        if not m.any(): break
        p = np.pad(Hf, 1, constant_values=np.nan); st = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]]); cnt = (~np.isnan(st)).sum(0)
        Hf = np.where(m & (cnt > 0), np.nansum(st, 0) / np.maximum(cnt, 1), Hf)
    Hf = np.where(np.isnan(Hf), 0, Hf)
    # fit on a median-cleaned copy so single-cell antennas do not seed planes
    p3 = np.pad(Hf, 1, mode='edge'); Hm = np.median(np.stack([p3[i:i + h, j:j + w] for i in range(3) for j in range(3)]), 0)
    planes, lab0 = segment(None, None, Hm, foot)
    if not planes: planes = [np.array([0, 0, float(np.median(Hm[foot]))])]; lab0 = np.where(foot, 0, -1)
    U, V = np.meshgrid(np.arange(w) + .5, np.arange(h) + .5)
    def snap(q): return np.array([0, 0, float(q[2] + 0)]) if abs(q[0]) < .05 and abs(q[1]) < .05 else q
    # merge touching planes that are the same plane within noise
    changed = True
    while changed:
        changed = False
        for a_ in range(len(planes)):
            for b_ in range(a_ + 1, len(planes)):
                ma, mb = lab0 == a_, lab0 == b_
                if not ma.any() or not mb.any() or not (ndi.binary_dilation(ma, iterations=2) & mb).any(): continue
                both = ma | mb; q = fit(U[both], V[both], Hm[both]); r_ = np.abs(plane_at(q, U[both], V[both]) - Hm[both])
                if r_.max() < .6 and np.sqrt((r_ ** 2).mean()) < .2: lab0[mb] = a_; planes[a_] = q; changed = True; break
            if changed: break
    # drop empty planes and renumber; refit; fill unexplained cells (dormers, chimneys) from the nearest plane
    keep = [i for i in range(len(planes)) if (lab0 == i).any()]; remap = {k: n for n, k in enumerate(keep)}; planes = [planes[i] for i in keep]; lab0 = np.vectorize(lambda v: remap.get(v, -1))(lab0)
    for i in range(len(planes)):
        m = lab0 == i
        if m.sum() >= 6: planes[i] = snap(fit(U[m], V[m], Hm[m]))
    good = (lab0 >= 0) & foot; ii = ndi.distance_transform_edt(~good, return_distances=False, return_indices=True); lab = lab0[ii[0], ii[1]]
    res = np.stack([np.abs(plane_at(p, U, V) - Hm) for p in planes])
    resid = np.take_along_axis(res, lab[None].clip(0), 0)[0]
    Hc = np.zeros((h, w))
    for i, p in enumerate(planes): Hc = np.where(lab == i, plane_at(p, U, V), Hc)
    Hc = np.clip(Hc, 0, 80)
    # convexity of each pair: B above A at A's cell => the planes meet in a ridge (roof is the lower of the two)
    npl = len(planes); cen = [np.array([U[lab == i].mean(), V[lab == i].mean()]) if (lab == i).any() else np.zeros(2) for i in range(npl)]
    def convex(a, b): return plane_at(planes[b], *cen[a]) > plane_at(planes[a], *cen[a]) + .05
    Nd = np.zeros((h + 1, w + 1))
    for j in range(h + 1):
        for i in range(w + 1):
            ls = {lab[jj, ii_] for jj in (j - 1, j) for ii_ in (i - 1, i) if 0 <= jj < h and 0 <= ii_ < w and foot[jj, ii_]}
            if not ls:
                ls = {lab[min(max(j, 0), h - 1), min(max(i, 0), w - 1)]}
            ls = sorted(ls); vals = [plane_at(planes[k], i, j) for k in ls]
            if len(ls) == 1: Nd[j, i] = vals[0]; continue
            cv = [convex(a, b) for a in ls for b in ls if a != b]
            Nd[j, i] = min(vals) if all(cv) else max(vals) if not any(cv) else float(np.mean(vals))
    Nd = np.clip(Nd, 0, 80)
    # extras: blobs above the fitted roof
    r2 = Hf - Hc; blob = (r2 > .8) & foot
    lb, nb_ = ndi.label(blob, structure=np.ones((3, 3))); items = []
    for k in range(1, nb_ + 1):
        ys, xs_ = np.where(lb == k); area = len(ys); peak = float(r2[ys, xs_].max())
        if area > 45 or peak > 5.5 or area < 1: continue
        cu, cv_ = xs_.mean() + .5, ys.mean() + .5; li = int(lab[int(cv_), int(cu)]); p = planes[li]; slope = math.hypot(p[0], p[1])
        wx, wz = x0 + cu, z0 + cv_
        if area <= 6 and (xs_.max() - xs_.min() + 1) <= 3 and (ys.max() - ys.min() + 1) <= 3:
            if peak < 1.0: continue
            items.append([0, round(wx, 2), round(wz, 2), round(float(np.clip(xs_.max() - xs_.min() + 1, 1.0, 1.7)), 2), round(float(np.clip(ys.max() - ys.min() + 1, 1.0, 1.7)), 2), 0, round(float(plane_at(p, cu, cv_)), 2), 0, round(float(plane_at(p, cu, cv_) + peak + .3), 2)]); continue
        if slope > .22 and area >= 5 and peak < 3.8:
            sx, sz = -p[0] / slope, -p[1] / slope; ang = math.atan2(sx, sz); pu = (xs_ + .5 - cu) * (-sz) + (ys + .5 - cv_) * sx; pd = (xs_ + .5 - cu) * sx + (ys + .5 - cv_) * sz
            dw = float(np.clip(pu.max() - pu.min() + 1, 1.6, 3.4)); dd = float(np.clip(pd.max() - pd.min() + 1, 1.8, 5)); fx, fz = cu + sx * dd / 2, cv_ + sz * dd / 2
            hf = float(plane_at(p, fx, fz)); items.append([1, round(wx, 2), round(wz, 2), round(dw, 2), round(dd, 2), round(ang, 3), round(hf, 2), round(hf + max(1.4, peak * .7 + slope * dd * .5), 2), round(float(plane_at(p, cu, cv_)) + peak + .2, 2)])
        elif slope <= .1 and area >= 4:
            top = float(plane_at(p, cu, cv_) + r2[ys, xs_].mean()); items.append([2, round(wx, 2), round(wz, 2), round(float(xs_.max() - xs_.min() + 1), 2), round(float(ys.max() - ys.min() + 1), 2), 0, round(float(plane_at(p, cu, cv_)), 2), 0, round(top, 2)])
    if os.environ.get('DBG'):
        def img(a, lo, hi): return Image.fromarray((np.clip((a - lo) / (hi - lo), 0, 1) * 255).astype('u1')).resize((w * 4, h * 4), Image.NEAREST)
        pal = np.array([[int(255 * abs(math.sin(k * 12.9 + c * 4.1))) for c in range(3)] for k in range(40)], 'u1'); L = Image.fromarray(np.where(foot[..., None], pal[lab], 0).astype('u1')).resize((w * 4, h * 4), Image.NEAREST)
        top = max(float(Hf[foot].max()), 1); sheet = Image.new('RGB', (w * 12, h * 4)); sheet.paste(img(Hf, 0, top).convert('RGB'), (0, 0)); sheet.paste(L, (w * 4, 0)); sheet.paste(img(r2, -2, 4).convert('RGB'), (w * 8, 0)); sheet.save(f'{os.environ["DBG"]}/{name.replace(" ", "_")}.png')
    enc = lambda a: base64.b64encode(np.round(np.clip(a, 0, 600) * 100).astype('<u2').tobytes()).decode()
    outl[name]['_roof'] = dict(x0=x0, z0=z0, w=w, h=h, d=enc(Hc), n=enc(Nd), it=items)
    print(f'{name:32s} planes {npl:2d} extras {len(items):3d} (chimney {sum(1 for i in items if i[0]==0)}, dormer {sum(1 for i in items if i[0]==1)}, box {sum(1 for i in items if i[0]==2)}) rms {np.sqrt(np.mean((Hc - Hf)[foot] ** 2)):.2f} m')
roofs = {k: v.pop('_roof') for k, v in outl.items()}
json.dump(roofs, open('public/landmarks/core_roofs.json', 'w'), separators=(',', ':')); json.dump(outl, open(out_path, 'w'), separators=(',', ':'))
