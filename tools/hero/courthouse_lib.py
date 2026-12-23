"""Small helpers for the courthouse model (copied from downtown_lib.py, which stays untouched)."""
import sys, os, copy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def wall_chunks(m, slot, a, b, y0, y1, thick, ops, maxw=7.5, **kw):
    """m.wall() in pieces of about maxw metres, cut in gaps between openings: earcut drops triangles when one wall panel has dozens of holes."""
    a = np.asarray(a, float); b = np.asarray(b, float); L = float(np.linalg.norm(b - a)); t = (b - a) / L
    iv = sorted((o.u - o.w / 2, o.u + o.w / 2) for o in ops); merged = []
    for lo, hi in iv:
        if merged and lo <= merged[-1][1] + 0.05: merged[-1][1] = max(merged[-1][1], hi)
        else: merged.append([lo, hi])
    cuts = [0.0]
    for (l0, h0), (l1, h1) in zip(merged[:-1], merged[1:]):
        if (l1 + h0) / 2 - cuts[-1] > maxw * 0.7: cuts.append((l1 + h0) / 2)
    cuts.append(L)
    for c0, c1 in zip(cuts[:-1], cuts[1:]):
        part = []
        for o in ops:
            if c0 <= o.u < c1 or (c1 == L and o.u >= c0):
                o2 = copy.copy(o); o2.u = o.u - c0; part.append(o2)
        m.wall(slot, a + t * c0, a + t * c1, y0, y1, thick, part, **kw)


def edge_name(p0, p1):
    t = unit(np.asarray(p1, float) - np.asarray(p0, float)); n = right_of(t)
    if abs(n[0]) >= abs(n[1]): return 'E' if n[0] > 0 else 'W'
    return 'S' if n[1] > 0 else 'N'


def frame_box(m, slot, p0, p1, u0, u1, y0, y1, d0, d1, bevel=0.0, **kw):
    """Box in a wall's frame: u along p0->p1, outward d0..d1 measured from the wall plane (+ = outward)."""
    t = unit(np.asarray(p1, float) - np.asarray(p0, float))
    yaw = -math.degrees(math.atan2(t[1], t[0]))
    with m.at((p0[0], 0, p0[1]), yaw):
        m.box(slot, u0, y0, d0, u1, y1, d1, bevel=bevel, **kw)


def rect_ring(x0, z0, x1, z1):
    """Counter-clockwise (on a north-up map) rectangle in (x, z): SW, SE, NE, NW."""
    return np.array([(x0, z1), (x1, z1), (x1, z0), (x0, z0)], float)
