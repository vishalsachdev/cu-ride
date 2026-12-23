"""Rider step 2 of 3 (runs inside Blender): hangs the trousers and the jacket on the moving body with a cloth simulation.
Usage: Blender --background --python pipeline/rider_drape.py -- trousers|jacket   ->  raw/rider5/drape_<name>.npz (one pedal turn, every second frame)
World = bike space (y up), so gravity points along -y."""
import bpy, sys, os, struct, time
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); W5 = os.path.join(HERE, '..', 'raw', 'rider5'); which = sys.argv[sys.argv.index('--') + 1]; D = np.load(os.path.join(W5, 'in.npz')); t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; nf = len(D['body']); sc.frame_start = 1; sc.frame_end = nf; sc.gravity = (0, -9.81, 0); sc.render.fps = 48
BN = ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavR', 'uarmR', 'farmR', 'handR', 'clavL', 'uarmL', 'farmL', 'handL', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL']; B = {n: i for i, n in enumerate(BN)}


def moving(name, frames, faces):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, p)) for p in frames[0]], [], [tuple(int(i) for i in f) for f in faces]); ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    p = os.path.join(W5, name + '.pc2')
    with open(p, 'wb') as fh: fh.write(b'POINTCACHE2\0' + struct.pack('<iiffi', 1, frames.shape[1], 1.0, 1.0, len(frames))); fh.write(frames.astype('<f4').tobytes())
    m = ob.modifiers.new('cache', 'MESH_CACHE'); m.cache_format = 'PC2'; m.filepath = p; m.frame_start = 1; m.interpolation = 'LINEAR'; m.forward_axis = 'POS_Y'; m.up_axis = 'POS_Z'; return ob


def collider(ob, outer, fric):
    ob.modifiers.new('hit', 'COLLISION'); c = ob.collision; c.thickness_outer = outer; c.thickness_inner = 0.02; c.cloth_friction = fric; c.damping = 0.5; c.use_culling = True


used = np.unique(D['bodyT']); m = -np.ones(D['body'].shape[1], int); m[used] = np.arange(len(used)); body = moving('body', D['body'][:, used], m[D['bodyT']]); collider(body, 0.004, 12)
k = 'tr' if which == 'trousers' else 'jk'; X = D[k]; Q = D[k + 'Q']; R0 = D[k + 'R']; W = D[k + 'W']; dom = W.argmax(1); piv = D['piv']
if which == 'jacket':
    t = np.load(os.path.join(W5, 'drape_trousers_all.npz')); collider(moving('trs', t['X'], D['trQ']), 0.003, 6)
ob = moving(which, X, Q); s01 = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
g = np.zeros(len(R0)); along = lambda a, b: ((R0 - piv[B[a]]) @ (piv[B[b]] - piv[B[a]])) / np.sum((piv[B[b]] - piv[B[a]]) ** 2)
if which == 'trousers':
    g = 0.9 * s01(R0[:, 1], 1.00, 1.06) + 0.02
else:
    trunk = np.abs(R0[:, 0]) < 0.2
    g = np.where(trunk, 0.02 + 0.10 * s01(R0[:, 1], 1.12, 1.25) + 0.7 * s01(R0[:, 1], 1.36, 1.46), 0.03)
    for s in 'RL':
        on = np.sign(R0[:, 0]) == np.sign(piv[B['farm' + s]][0]); far = np.abs(R0[:, 0]) > 0.17; tu = along('uarm' + s, 'farm' + s); tf = along('farm' + s, 'hand' + s)
        g = np.where(on & far, np.maximum(0.03 + 0.45 * (1 - s01(tu, 0.0, 0.45)), 0.75 * s01(tf, 0.86, 0.97) * (tu > 0.8)), g)
    zpack = s01(R0[:, 2], 0.02, 0.09) * s01(R0[:, 1], 1.02, 1.22) * (1 - s01(np.abs(R0[:, 0]), 0.09, 0.17)); g = np.maximum(g, 0.22 * zpack)  # the pack presses the back flat
vg = ob.vertex_groups.new(name='pin')
for i, w in enumerate(g): vg.add([i], float(np.clip(w, 0, 1)), 'REPLACE')
cm = ob.modifiers.new('cloth', 'CLOTH'); s = cm.settings; s.quality = 10; s.time_scale = 1.0; s.vertex_group_mass = 'pin'; s.pin_stiffness = 6.0
den = which == 'trousers'
s.mass = 0.0004 * 1.0 if False else (0.35 if den else 0.25); s.tension_stiffness = s.compression_stiffness = 30 if den else 22; s.shear_stiffness = 18 if den else 10; s.bending_stiffness = 28 if den else 14; s.tension_damping = s.compression_damping = s.shear_damping = 12; s.bending_damping = 1.0; s.air_damping = 2.0
s.use_dynamic_mesh = False
s.shrink_min = 0.0  # a little extra cloth so it folds instead of stretching flat
c = cm.collision_settings; c.use_collision = True; c.collision_quality = 5; c.distance_min = 0.003; c.use_self_collision = True; c.self_distance_min = 0.004; c.self_friction = 4; c.impulse_clamp = 0; c.self_impulse_clamp = 0
cm.point_cache.frame_start = 1; cm.point_cache.frame_end = nf
out = np.zeros((nf, len(R0), 3), np.float32); dg = bpy.context.evaluated_depsgraph_get()
for f in range(1, nf + 1):
    sc.frame_set(f); e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); buf = np.zeros(len(R0) * 3, np.float32); e.data.vertices.foreach_get('co', buf); out[f - 1] = buf.reshape(-1, 3)
    if f % 20 == 0: print('frame', f, round(time.time() - t0, 1), 's  span', np.round(np.ptp(out[f - 1], axis=0), 2), 'moved', round(float(np.linalg.norm(out[f - 1] - X[f - 1], axis=1).max()), 3), flush=True)
np.savez(os.path.join(W5, f'drape_{which}_all.npz'), X=out); print('done', round(time.time() - t0, 1))
