"""Cloth pass of round six, runs inside Blender: blender -b -noaudio --factory-startup -P pipeline/people6_cloth.py -- IN.npz OUT.npz
Each garment starts on the body in the pose of the source mesh (arms out) and falls while the arms are lowered; what is left at the end is how it really hangs.
IN: body (frames, n, 3), body_t (m, 3), jobs = json list {name, dist, mass, bend, stretch, grow, settle, vol}, per job k: v<k>, t<k>, pin<k> (0..1), shr<k> (0..1)."""
import bpy, sys, json
import numpy as np
a = sys.argv[sys.argv.index('--') + 1:]; D = np.load(a[0]); jobs = json.loads(str(D['jobs'])); BF = D['body']; K = len(BF); out = {}
S = bpy.context.scene; S.gravity = (0, -9.81, 0); S.render.fps = 30


def mesh(name, V, T):
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], T.tolist()); me.update(); o = bpy.data.objects.new(name, me); S.collection.objects.link(o); return o


def curves(act):
    if hasattr(act, 'fcurves'): return list(act.fcurves)
    return [c for l in act.layers for st in l.strips for bag in st.channelbags for c in bag.fcurves]


def drive(o, keys, step):
    for f, s in enumerate(keys, 1):  # piecewise linear: key f is fully on at frame 1 + f * step
        for g, v in ((f - 1, 0.0), (f, 1.0), (f + 1, 0.0)):
            if g < K or v: s.value = v; s.keyframe_insert('value', frame=1 + g * step)
    for c in curves(o.data.shape_keys.animation_data.action):
        for p in c.keyframe_points: p.interpolation = 'LINEAR'


for k, j in enumerate(jobs):
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    b = mesh('body', BF[0], D['body_nh' if j.get('nohand') else 'body_t']); b.shape_key_add(name='b'); keys = []
    for f in range(1, K):
        s = b.shape_key_add(name=f'f{f}'); s.data.foreach_set('co', BF[f].astype(np.float32).ravel()); keys.append(s)
    step = j.get('step', 1.0); drive(b, keys, step)
    m = b.modifiers.new('c', 'COLLISION'); b.collision.thickness_outer = 0.002; b.collision.thickness_inner = 0.02; b.collision.cloth_friction = j.get('fric', 12); b.collision.damping = 0.6; b.collision.use_culling = True
    c = mesh('cloth', D[f'v{k}'], D[f't{k}'])
    CF = D[f'f{k}']; c.shape_key_add(name='b'); ck = [c.shape_key_add(name=f'f{f}') for f in range(1, K)]  # the cloth's own way through the arm movement: pinned points follow it, the others feel it as far as their pin weight says
    for f, x in enumerate(ck, 1): x.data.foreach_set('co', CF[f].astype(np.float32).ravel())
    drive(c, ck, step); g = c.vertex_groups.new(name='pin'); h = c.vertex_groups.new(name='shr')
    for vg, arr in ((g, D[f'pin{k}']), (h, D[f'shr{k}'])):
        for w in np.unique(np.round(arr, 2)):
            if w > 0: vg.add(np.where(np.abs(np.round(arr, 2) - w) < 1e-6)[0].tolist(), float(w), 'REPLACE')
    q = c.modifiers.new('cloth', 'CLOTH'); s = q.settings; s.quality = j.get('quality', 9); s.mass = j['mass']; s.air_damping = 1.5; s.tension_stiffness = s.compression_stiffness = j['stretch']; s.shear_stiffness = j['stretch'] * 0.4; s.bending_stiffness = j['bend']; s.tension_damping = s.compression_damping = 8; s.shear_damping = 5; s.bending_damping = 0.6
    s.vertex_group_mass = 'pin'; s.pin_stiffness = 1.0; s.vertex_group_shrink = 'shr'; s.shrink_min = -j.get('grow', 0.0); s.shrink_max = j.get('shrink', 0.0)
    cs = q.collision_settings; cs.use_collision = True; cs.collision_quality = 4; cs.distance_min = j['dist']; cs.use_self_collision = bool(j.get('self', 0)); cs.self_distance_min = 0.003; cs.impulse_clamp = 0.0
    end = int(1 + (K - 1) * step + j.get('settle', 34)); q.point_cache.frame_start = 1; q.point_cache.frame_end = end; S.frame_start = 1; S.frame_end = end
    for f in range(1, end + 1): S.frame_set(f)
    e = c.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); V = np.zeros(len(e.vertices) * 3, np.float32); e.vertices.foreach_get('co', V); out[f'p{k}'] = V.reshape(-1, 3); print('CLOTH', j['name'], len(e.vertices), 'frames', end, flush=True)
np.savez(a[1], **out)
