"""Walls of a hero model that stand beyond its collision outline (porches, plinths, plaza edges, stair cheeks): a rider went through them and saw the inside of the model.
    .venv/bin/python tools/hero/wall_lines.py      -> tools/hero/wall_lines.json, which build_index.py adds to "collideLines" of index.json.   Run it after one of these models or the terrain changed; tools/landmark_holes.mjs checks the result.
Small walls are written down by hand from a cut through the model (HAND). For the stadium and the plaza of the State Farm Center the near level is cut 1.1 m over the live ground, or at a fixed height: closed parts of the cut are solid,
and their common outline with the "collide" rings, where it runs more than 0.25 m from those rings, becomes a line. No line across a ramp mouth."""
import json, os, struct, sys
import numpy as np
from shapely.geometry import LineString, Polygon, Point, box
from shapely.ops import polygonize, unary_union, linemerge
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); from live_ground import ground
D = os.path.join(HERE, '..', '..', 'public', 'landmarks', 'hero'); UP = 1.1; Q = .03
CUT = dict(memorial=dict(y=None, keep=[(-745, 1069, -545, 1092), (-740, 1250, -545, 1290)], drop=[]), sfc=dict(y=229.42, keep=[(-740, 1430, -540, 1590)], drop=[(-654.3, 1430, -625.6, 1447.8), (-654.3, 1571.4, -625.6, 1590)]))
HAND = dict(
    lincoln=[[-11.2, 356.7, -16.8, 356.7, -16.8, 365.1, -11.2, 365.1]],                                                    # west entrance block
    courthouse=[[1862.35, -258.49, 1860.85, -258.49, 1860.85, -259.99, 1862.35, -259.99], [1861.77, -259.2, 1862.42, -250.0],      # end piers and cheeks of the east stair
                [1896.85, -258.49, 1898.35, -258.49, 1898.35, -259.99, 1896.85, -259.99], [1897.45, -259.3, 1894.45, -249.6]],
    foellinger=[[x0, 407.7, x0, 405.28, x1, 405.28, x1, 407.7] for x0, x1 in ((90.8, 93.5), (113.9, 116.6))],                       # plinths beside the front steps
    sfc=[[-576.4, 1503.2, -561.4, 1503.2, -561.4, 1514.6, -576.4, 1514.6, -576.4, 1503.2],                                      # concrete block on the east side of the plaza
         [-716.2, 1495.6, -705.8, 1495.6, -705.8, 1523.6, -716.2, 1523.6, -716.2, 1495.6]],                                  # west lobby
    siebel=[[336.72, -481.03, 341.05, -483.36, 342.09, -481.4]], union=[[126.2, 33.5, 127.6, 33.5, 127.62, 64.2]])                  # corner wall; east terrace wall

def near(slug):
    b = open(os.path.join(D, slug + '.bin'), 'rb').read(); h = json.loads(b[12:12 + struct.unpack('<I', b[8:12])[0]]); l = h['levels'][0]
    P = np.frombuffer(b, '<i2', l['verts'] * 3, l['pos'][0]).reshape(-1, 3) / 100.
    return P, np.frombuffer(b, '<u4' if l['idx32'] else '<u2', l['idx'][1], l['idx'][0]).reshape(-1, 3).astype(int)

def lines(slug, y, keep, drop):
    J = json.load(open(os.path.join(D, slug + '.json'))); P, F = near(slug); a = np.radians(J.get('yaw', 0) or 0); c, s = np.cos(a), np.sin(a)
    W = np.stack([J['x'] + P[:, 0] * c + P[:, 2] * s, J['y'] + P[:, 1], J['z'] - P[:, 0] * s + P[:, 2] * c], 1)
    H = np.array([ground(float(x), float(z)) + UP for x, z in W[:, [0, 2]]]) if y is None else y; S = (W[:, 1] - H)[F]; m = (S.min(1) < 0) & (S.max(1) > 0); T, S = W[F[m]], S[m]
    n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); flat = np.abs(n[:, 1]) > .5 * np.linalg.norm(n, axis=1); wall, floor = [], []
    for t, q, f in zip(T, S, flat):
        p = [(t[i] + (t[(i + 1) % 3] - t[i]) * q[i] / (q[i] - q[(i + 1) % 3]))[[0, 2]] for i in range(3) if q[i] * q[(i + 1) % 3] < 0]
        if len(p) < 2: continue
        p = [tuple(np.round(v / Q) * Q) for v in p]
        if p[0] != p[1]: (floor if f else wall).append(LineString(p))
    solid = [Polygon(p.exterior).buffer(Q) for p in polygonize(unary_union(wall + floor)) if p.area > .15]
    own = [Polygon(np.reshape(r, (-1, 2))).buffer(0) for r in J.get('collide', [])] + [Point(x, z).buffer(r) for x, z, r in J.get('circles') or []]
    beyond = [g for g in solid if not unary_union(own).buffer(.25).covers(g)]; U = unary_union(own + beyond); out = []
    ring = unary_union([Polygon(g.exterior).simplify(.08).exterior for g in getattr(U, 'geoms', [U])])
    ring = ring.difference(unary_union([p.exterior if hasattr(p, 'exterior') else p for p in own]).buffer(.25)).difference(unary_union(floor).buffer(.12) if floor else Point(0, 0))
    ring = ring.intersection(unary_union([box(*b) for b in keep])).difference(unary_union([box(*b) for b in drop]))
    ring = linemerge(ring) if ring.geom_type == 'MultiLineString' else ring
    for l in getattr(ring, 'geoms', [ring]):
        if l.length > .5: out.append([round(float(v), 2) for p in l.coords for v in p])
    return out

if __name__ == '__main__':
    R = dict(HAND)
    for slug, a in CUT.items(): R[slug] = HAND.get(slug, []) + lines(slug, **a); print(slug, len(R[slug]), 'lines', round(sum(LineString(np.reshape(l, (-1, 2))).length for l in R[slug]), 1), 'm', sum(len(l) for l in R[slug]) // 2, 'points')
    json.dump(R, open(os.path.join(HERE, 'wall_lines.json'), 'w'), separators=(',', ':'))
