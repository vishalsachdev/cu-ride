"""Overview sheet of community garments / hair: blender -b -noaudio -P pipeline/people6_sheet.py -- OUT.jpg DIR [DIR...]   each DIR holds one .mhclo item. Geometry and pictures are only read as data."""
import bpy, sys, os, glob, math, tempfile
a = sys.argv[sys.argv.index('--') + 1:]; out, dirs = a[0], a[1:]; tmp = tempfile.mkdtemp(); S = bpy.context.scene; S.render.engine = 'BLENDER_WORKBENCH'; S.render.resolution_x = 300; S.render.resolution_y = 340; S.display.shading.light = 'STUDIO'; S.display.shading.color_type = 'TEXTURE'; S.display.shading.show_cavity = True; S.view_settings.view_transform = 'Standard'
names = []
for i, d in enumerate(dirs):
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    ob = glob.glob(glob.escape(d) + '/*.obj')
    if not ob: continue
    V, U, F = [], [], []
    for l in open(ob[0], errors='ignore'):
        p = l.split()
        if not p: continue
        if p[0] == 'v': x, y, z = map(float, p[1:4]); V.append((x, -z, y))
        elif p[0] == 'vt': U.append((float(p[1]), float(p[2])))
        elif p[0] == 'f': F.append([tuple(int(q) if q else 0 for q in t.split('/')[:2]) for t in p[1:]])
    me = bpy.data.meshes.new('m'); me.from_pydata(V, [], [[t[0] - 1 for t in f] for f in F]); me.validate()
    if U and len(me.polygons) == len(F):
        uv = me.uv_layers.new(); k = 0
        for f in F:
            for t in f:
                if len(t) > 1 and t[1]: uv.data[k].uv = U[t[1] - 1]
                k += 1
    o = bpy.data.objects.new('o', me); S.collection.objects.link(o)
    tex = None
    for m in glob.glob(glob.escape(d) + '/*.mhmat'):
        for l in open(m, errors='ignore'):
            if l.startswith('diffuseTexture'): q = os.path.join(d, l.split(None, 1)[1].strip()); tex = q if os.path.exists(q) else tex
    mat = bpy.data.materials.new('x'); mat.use_nodes = True
    if tex: n = mat.node_tree.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(tex); mat.node_tree.nodes.active = n
    me.materials.append(mat); lo = [min(v[k] for v in V) for k in range(3)]; hi = [max(v[k] for v in V) for k in range(3)]; c = [(p + q) / 2 for p, q in zip(lo, hi)]; r = max(hi[k] - lo[k] for k in range(3))
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); S.collection.objects.link(cam); cam.data.type = 'ORTHO'; cam.data.ortho_scale = r * 1.1; an = math.radians(25); cam.location = (c[0] + math.sin(an) * r * 3, c[1] - math.cos(an) * r * 3, c[2]); cam.rotation_euler = (math.radians(90), 0, an); cam.data.clip_end = 1000; S.camera = cam
    S.render.filepath = f'{tmp}/{len(names):03d}.png'; bpy.ops.render.render(write_still=True); names.append((S.render.filepath, os.path.basename(d.rstrip('/')), len(F)))
open(out + '.txt', 'w').write('\n'.join('\t'.join(map(str, n)) for n in names))
