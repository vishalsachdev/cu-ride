"""Second opinion on tree_road_fix.surveyed(): compares two tree lists with its own geometry (shapely polygons of the mapped ways, not the class of tree_road_fix). Changes nothing.
  .venv/bin/python pipeline/tree_path_verify.py old.bin new.bin"""
import sys, struct, json, gzip, glob, os, numpy as np, shapely
from collections import Counter
def load(p):
    b = open(p, 'rb').read(); n = struct.unpack('<I', b[:4])[0]; o = 4; A = []
    for t, s in (('<f4', 4), ('<f4', 4), ('<u2', 2), ('<u2', 2), ('u1', 1), ('u1', 1)): A.append(np.frombuffer(b, t, n, o)); o += s * n
    return A
a, b = load(sys.argv[1]), load(sys.argv[2]); names = {v: k for k, v in json.load(open('public/data/index.json'))['layers'].items()}
print('trees', len(a[0]), len(b[0]), 'height, radius, species, flags changed', [int((a[k] != b[k]).sum()) for k in (2, 3, 4, 5)])
d = np.hypot(a[0].astype('f8') - b[0], a[1].astype('f8') - b[1]); m = np.flatnonzero(d > 0); s = m[b[5][m] & 2 > 0]; print('moved', len(m), 'surveyed', len(s), 'median', round(float(np.median(d[s])), 2), 'max', round(float(d[s].max()), 2), 'named species among them', int((b[4][s] > 0).sum()))
C, B = {}, []
for f in glob.glob('public/data/t/*.cut'):
    t = tuple(map(int, os.path.basename(f)[:-4].split('_'))); q = gzip.open(f).read(); k = struct.unpack('<I', q[:4])[0]; j = json.loads(q[4:4 + k]); _, o, c = j['a']['sf']; C[t] = np.frombuffer(q, 'u1', c, 4 + k + o).reshape(256, 256)
    B += [shapely.make_valid(shapely.Polygon(np.array(r['p']).reshape(-1, 2) / 100 + (t[0] * 256, t[1] * 256))) for r in j['m'].get('b', [])]
cls = lambda x, z: names[int(C[int(x // 256), int(z // 256)][int(z // 1) % 256, int(x // 1) % 256])]
print('ground before', Counter(cls(float(a[0][i]), float(a[1][i])) for i in s), 'after', Counter(cls(float(b[0][i]), float(b[1][i])) for i in s))
q = gzip.open('public/data/graph.cut').read(); k = struct.unpack('<I', q[:4])[0]; g = json.loads(q[4:4 + k]); g = g.get('m', g); W = {'footway', 'path', 'cycleway', 'pedestrian', 'track', 'steps', 'bridleway'}
way = shapely.STRtree([shapely.LineString(np.array(e['p']).reshape(-1, 2)).buffer(e.get('w', 1.8) / 2) for e in g['edges'] if e['h'] in W]); road = shapely.STRtree([shapely.LineString(np.array(e['p']).reshape(-1, 2)).buffer(e.get('w', 6) / 2) for e in g['edges'] if e['h'] not in W]); bt = shapely.STRtree(B)
on = lambda T, x, z, r=0.: len(set(T.query(shapely.points(x, z), 'dwithin', distance=r)[0]))
for n, l in (('before', a), ('after', b)):
    x, z = l[0][s].astype('f8'), l[1][s].astype('f8'); near = shapely.STRtree(shapely.points(l[0].astype('f8'), l[1].astype('f8'))); i, j = near.query(shapely.points(x, z), 'dwithin', distance=.8); print(n, 'moved trunks: in a path', on(way, x, z), 'in a road (street graph width)', on(road, x, z), 'in or 30 cm from a building', on(bt, x, z, .3), 'another trunk within 0.8 m', len(set(i[j != s[i]])))
sv = np.flatnonzero(b[5] & 2 > 0); print('surveyed trunks in a path and on a path cell: before', *[len([i for i in {int(sv[h]) for h in way.query(shapely.points(l[0][sv].astype('f8'), l[1][sv].astype('f8')), 'within')[0]} if cls(float(l[0][i]), float(l[1][i])) in ('sidewalk', 'cycleway')]) for l in (a, b)])
np.savetxt('internal/trees10_moved.txt', np.c_[a[0][s], a[1][s], b[0][s], b[1][s], d[s], b[2][s] / 100, b[3][s] / 100, b[4][s]], fmt='%.2f', header='old x z, new x z, moved m, height, radius, species')
