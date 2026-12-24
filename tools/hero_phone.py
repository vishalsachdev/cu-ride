#!/usr/bin/env python3
"""Phone copies of the big hero models: the same file with a thinner near level (about 50 k triangles instead of 90 to 260 k). The thin .bin files go to raw/hero_phone/ (not shipped), tools/hero_pack.mjs packs them there, and public/landmarks/hero/p/<slug>.hp.bin plus p/index.json ({slug: {pack, early}}) are copied from it. src/systems/landmarks_hero.ts reads p/index.json only when `phone` is true; desktop never loads these files.

  .venv/bin/python tools/hero_phone.py [slug,slug,...]     (no argument: every model whose near level has more than 90 k triangles)

The thinning is meshoptimizer's simplifyWithAttributes as tools/phone_assets.py does it for the rider: borders locked, normal, texture coordinates and baked shade count in the error. Each material slot is
thinned on its own (the file keeps one index range per slot, in slot order), so a window never turns into wall and the glass step of hero_pack (slot number in the normal, a room behind each window)
sees the same slots. Stage 1 prunes parts smaller than PRUNE metres (default 0.3), stage 2 thins to the target, least error first, stopping at ERR metres (default 3). Far, middle and shadow levels are copied byte for byte. Deterministic.
"""
import sys, os, json, struct, ctypes, shutil
import numpy as np
import meshoptimizer as mo
from meshoptimizer.simplifier import lib

P = ctypes.POINTER
lib.meshopt_simplifyWithAttributes.argtypes = [P(ctypes.c_uint), P(ctypes.c_uint), ctypes.c_size_t, P(ctypes.c_float), ctypes.c_size_t, ctypes.c_size_t, P(ctypes.c_float), ctypes.c_size_t, P(ctypes.c_float), ctypes.c_size_t, P(ctypes.c_ubyte), ctypes.c_size_t, ctypes.c_float, ctypes.c_uint, P(ctypes.c_float)]
lib.meshopt_simplifyWithAttributes.restype = ctypes.c_size_t

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
DIR = os.path.join(ROOT, 'public', 'landmarks', 'hero'); OUT = os.path.join(ROOT, 'raw', 'hero_phone'); PUB = os.path.join(DIR, 'p')   # the thin .bin files stay in raw/ (not shipped); only the packs go to public/
_unused = {'lock': mo.SIMPLIFY_LOCK_BORDER, 'sparse': mo.SIMPLIFY_SPARSE, 'prune': mo.SIMPLIFY_PRUNE, 'free': 0}
HEADER = 4096; TARGET = int(os.environ.get('TARGET', 50000)); MIN_NEAR = 90000; ERR = float(os.environ.get('ERR', 3.0)); PRUNE = float(os.environ.get('PRUNE', 0.3))


def pad4(b): return b + b'\0' * (-len(b) % 4)


def thin(P_, N, U, S, I, groups, ratio):
    n = len(P_) // 3; pos = np.ascontiguousarray(P_.reshape(n, 3) / 100.0, dtype=np.float32)
    attr = np.ascontiguousarray(np.hstack([N.reshape(n, 4)[:, :3] / 127.0, U.reshape(n, 2) / 100.0 / 4.0, S.reshape(n, 2) / 255.0]), dtype=np.float32)
    weights = np.array([.6] * 3 + [.3] * 2 + [.4] * 2, dtype=np.float32); lock = np.zeros(n, dtype=np.uint8)
    seen = np.full(n, -1, np.int32)   # a vertex that two slots share stays where it is: the seam between wall and window frame must not open
    for gi, (slot, a, c) in enumerate(groups):
        v = np.unique(I[a:a + c]); lock[v[(seen[v] >= 0) & (seen[v] != gi)]] = 1; seen[v] = np.where(seen[v] < 0, gi, seen[v])
    print('   locked shared vertices', int(lock.sum()), 'of', n)
    out = []; ng = []; worst = 0.0; at = 0
    for slot, a, c in groups:
        part = I[a:a + c].astype(np.uint32); want = max(36, int(c * ratio) // 3 * 3)
        if want >= c: res = part
        else:   # stage 1 drops what is smaller than PRUNE metres (pieces that nobody sees from 10 m), stage 2 thins to the target by the least error first
            res = part
            for tgt, err_limit, fl in ((max(want, int(c * .6) // 3 * 3), PRUNE, mo.SIMPLIFY_PRUNE), (want, ERR, 0)):
                if tgt >= len(res): continue
                dst = np.zeros_like(res); err = ctypes.c_float(0)
                k = lib.meshopt_simplifyWithAttributes(dst.ctypes.data_as(P(ctypes.c_uint)), res.ctypes.data_as(P(ctypes.c_uint)), len(res), pos.ctypes.data_as(P(ctypes.c_float)), n, 12, attr.ctypes.data_as(P(ctypes.c_float)), attr.shape[1] * 4,
                                                       weights.ctypes.data_as(P(ctypes.c_float)), attr.shape[1], lock.ctypes.data_as(P(ctypes.c_ubyte)), tgt, err_limit, fl | mo.SIMPLIFY_ERROR_ABSOLUTE, ctypes.byref(err))
                res = dst[:k].copy(); worst = max(worst, err.value)
        if len(res): ng.append([slot, at, len(res)]); at += len(res); out.append(res)
    return np.concatenate(out), ng, worst


def make(slug):
    b = open(os.path.join(DIR, slug + '.bin'), 'rb').read(); n = struct.unpack('<I', b[8:12])[0]; h = json.loads(b[12:12 + n]); L = h['levels']; near = L[0]; assert near['kind'] == 'near'
    nv = near['verts']; at = lambda k, dt, cnt: np.frombuffer(b, dt, cnt, near[k][0])
    P_ = at('pos', np.int16, nv * 3); N = at('nrm', np.int8, nv * 4); U = at('uv', np.int16, nv * 2); S = at('sh', np.uint8, nv * 2); I = at('idx', np.uint32 if near['idx32'] else np.uint16, near['idx'][1]).astype(np.uint32)
    I2, ng, worst = thin(P_, N, U, S, I, near['groups'], TARGET / near['tris'])
    used = np.unique(I2); remap = np.full(nv, -1, np.int64); remap[used] = np.arange(len(used)); I2 = remap[I2].astype(np.uint32); nv2 = len(used); big = nv2 > 65535
    body = bytearray(); rec = dict(kind='near', tris=len(I2) // 3, verts=nv2, idx32=bool(big), groups=ng)
    for k, arr, cnt in (('pos', P_.reshape(nv, 3)[used].astype(np.int16), nv2), ('nrm', N.reshape(nv, 4)[used].astype(np.int8), nv2), ('uv', U.reshape(nv, 2)[used].astype(np.int16), nv2), ('sh', S.reshape(nv, 2)[used].astype(np.uint8), nv2), ('idx', I2.astype(np.uint32 if big else np.uint16), len(I2))):
        rec[k] = [HEADER + len(body), cnt]; body += pad4(np.ascontiguousarray(arr).tobytes())
    levels = [rec]
    for lv in L[1:]:
        end = lv['idx'][0] + lv['idx'][1] * (4 if lv['idx32'] else 2); end += -end % 4; start = lv['pos'][0]; delta = HEADER + len(body) - start; body += b[start:end]; nl = dict(lv)
        for k in ('pos', 'nrm', 'uv', 'sh', 'idx'):
            if k in nl: nl[k] = [nl[k][0] + delta, nl[k][1]]
        levels.append(nl)
    head = dict(h); head['levels'] = levels; hb = json.dumps(head, separators=(',', ':')).encode(); assert len(hb) < HEADER - 12
    blob = b'HERO' + struct.pack('<II', 1, len(hb)) + hb; blob += b'\0' * (HEADER - len(blob)) + bytes(body)
    os.makedirs(OUT, exist_ok=True); open(os.path.join(OUT, slug + '.bin'), 'wb').write(blob)
    print(f"{slug:11s} near {near['tris']:7d} -> {rec['tris']:6d} tris, {nv:7d} -> {nv2:6d} verts, worst error {worst:.3f} m, {len(b) / 1e6:.2f} -> {len(blob) / 1e6:.2f} MB", flush=True)


if __name__ == '__main__':
    idx = json.load(open(os.path.join(DIR, 'index.json')))
    some = len(sys.argv) > 1  # named models only: the other phone copies and their entries stay
    if some: slugs = sys.argv[1].split(',')
    else:
        slugs = []
        for l in idx['landmarks']:
            if l.get('base'): continue
            b = open(os.path.join(DIR, l['slug'] + '.bin'), 'rb').read(12 + 4096); n = struct.unpack('<I', b[8:12])[0]
            if json.loads(b[12:12 + n])['levels'][0]['tris'] > MIN_NEAR: slugs.append(l['slug'])
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.bin'): os.remove(os.path.join(OUT, f))
    for s in slugs: make(s)
    for f in ('slots.json', 'index.json'): shutil.copyfile(os.path.join(DIR, f), os.path.join(OUT, f))
    import subprocess
    subprocess.run(['node', os.path.join(HERE, 'hero_pack.mjs'), OUT], cwd=ROOT, check=True)
    os.makedirs(PUB, exist_ok=True); old = os.path.join(PUB, 'index.json'); pi = json.load(open(old))['models'] if some and os.path.exists(old) else {}
    for f in os.listdir(PUB):
        if f.endswith('.hp.bin') and f[:-7] not in slugs and not some and not os.environ.get('KEEP'): os.remove(os.path.join(PUB, f))
    for l in json.load(open(os.path.join(OUT, 'index.json')))['landmarks']:
        if l['slug'] in slugs: shutil.copyfile(os.path.join(OUT, l['slug'] + '.hp.bin'), os.path.join(PUB, l['slug'] + '.hp.bin')); pi[l['slug']] = dict(pack='p/' + l['slug'] + '.hp.bin', early=l['early'])
    json.dump(dict(v=1, models=pi), open(os.path.join(PUB, 'index.json'), 'w'), separators=(',', ':'))
    print('phone copies:', ', '.join(f"{k} {v['early']}" for k, v in pi.items()))
