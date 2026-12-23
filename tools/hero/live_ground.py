"""The ground the app really draws (public/data/heights.cut), for steps, footings and skirts. No height is typed by hand: rebuild the model after the terrain changes.
    from live_ground import ground;  ground(x, z)            metres above sea level at world x, z (same interpolation as src/core/world.ts)
    ground.under(ring, y)                                    lowest and highest ground along a world outline, relative to y"""
import gzip, json, os, struct
import numpy as np
P = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'data', 'heights.cut')
class _G:
    def _load(s):
        b = gzip.open(P).read(); n = struct.unpack('<I', b[:4])[0]; j = json.loads(b[4:4 + n]); t, o, c = j['a']['h']; s.m = j['m']; s.h = np.frombuffer(b, dict(u2='<u2', i2='<i2', f4='<f4')[t], c, 4 + n + o).astype(float)
    def __call__(s, x, z):
        if not hasattr(s, 'm'): s._load()
        m = s.m; u = max(0, min(m['w'] - 1.001, (x - m['x0']) / m['step'])); v = max(0, min(m['h'] - 1.001, (z - m['z0']) / m['step'])); i, j = int(u), int(v); p, q = u - i, v - j; k = j * m['w'] + i; h = s.h
        return m['base'] + ((h[k] * (1 - p) + h[k + 1] * p) * (1 - q) + (h[k + m['w']] * (1 - p) + h[k + m['w'] + 1] * p) * q) / 100
    def under(s, ring, y, step=1.0):
        r = np.asarray(ring, float); v = []
        for a, b in zip(r, np.roll(r, -1, 0)):
            n = max(2, int(np.linalg.norm(b - a) / step)); v += [s(*(a + (b - a) * t)) - y for t in np.linspace(0, 1, n)]
        return min(v), max(v)
ground = _G()
if __name__ == '__main__':
    import sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from kit import Site
    for n in ('Altgeld Hall', 'Memorial Stadium', 'Illini Union', 'McFarland Memorial Bell Tower', 'State Farm Center', 'Foellinger Auditorium'):
        try: t = Site(n); print(n, 'y', round(t.y, 2), 'ground along the outline', [round(v, 2) for v in ground.under(t.ring, t.y)])
        except KeyError as e: print(e)
