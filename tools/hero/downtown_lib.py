"""Shared helpers for the three downtown landmarks (Virginia Theatre, City Building, County Courthouse)."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

def rect_ring(x0, z0, x1, z1):
    """Counter-clockwise (on a north-up map) rectangle in (x, z): SW, SE, NE, NW."""
    return np.array([(x0, z1), (x1, z1), (x1, z0), (x0, z0)], float)

def edge_name(p0, p1):
    """Compass name of the outward side of ring edge p0 -> p1 (outward = right of travel)."""
    t = unit(np.asarray(p1, float) - np.asarray(p0, float)); n = right_of(t)
    if abs(n[0]) >= abs(n[1]): return 'E' if n[0] > 0 else 'W'
    return 'S' if n[1] > 0 else 'N'

def edges(ring):
    r = ccw(ring); out = []
    for i in range(len(r)):
        a, b = r[i], r[(i + 1) % len(r)]; out.append((i, a, b, float(np.linalg.norm(b - a)), edge_name(a, b)))
    return out

def point_on(p0, p1, u, d=0.0):
    """World (x, z) at distance u along p0->p1 and d outward."""
    t = unit(np.asarray(p1, float) - np.asarray(p0, float)); n = right_of(t); return np.asarray(p0, float) + t * u + n * d

def frame_box(m, slot, p0, p1, u0, u1, y0, y1, d0, d1, bevel=0.0, **kw):
    """Box in a wall's frame: u along p0->p1, outward d0..d1 (d measured from the wall plane, + = outward)."""
    t = unit(np.asarray(p1, float) - np.asarray(p0, float)); n = right_of(t)
    yaw = -math.degrees(math.atan2(t[1], t[0]))
    with m.at((p0[0], 0, p0[1]), yaw):
        # local x along the wall, local z = outward (right of travel is +z when x is the travel direction on this map)
        m.box(slot, u0, y0, d0, u1, y1, d1, bevel=bevel, **kw)

def frame_poly(m, slot, p0, p1, pts_uv, d, normal_out=True, holes=(), **kw):
    """Flat polygon (u, v) lying on a wall plane at outward offset d, facing outward."""
    t = unit(np.asarray(p1, float) - np.asarray(p0, float)); n = right_of(t)
    def P(q): q = np.asarray(q, float); b = np.asarray(p0, float) + t * q[0] + n * d; return (b[0], q[1], b[1])
    s = 1 if normal_out else -1
    m.poly(slot, [P(q) for q in pts_uv], holes=[[P(q) for q in h] for h in holes], normal=(n[0] * s, 0, n[1] * s), **kw)

def frame_relief_panel(m, slot, p0, p1, u0, u1, v0, v1, proud=0.05, ring_w=0.07, d=0.0):
    """A raised rectangular frame (four thin bars) on a wall: the stacked panel look of Art Deco spandrels."""
    frame_box(m, slot, p0, p1, u0, u1, v0, v0 + ring_w, d, d + proud)
    frame_box(m, slot, p0, p1, u0, u1, v1 - ring_w, v1, d, d + proud)
    frame_box(m, slot, p0, p1, u0, u0 + ring_w, v0 + ring_w, v1 - ring_w, d, d + proud)
    frame_box(m, slot, p0, p1, u1 - ring_w, u1, v0 + ring_w, v1 - ring_w, d, d + proud)

# ---------------------------------------------------------------- slots I ask for (see the request in tools/hero/downtown.md)
# Used only when public/landmarks/hero/slots.json has them. DT_EXTRA=1 adds them to the kit's table for a local preview with a bench slots.json that has them.
EXTRA_SLOTS = {
    'brick_blond': {"tex": "h_brickbuff", "tile": 1.1, "tint": [2.05, 2.95, 5.2], "rgb": "#cdbd9a", "rough": [1, 0.0], "metal": 0, "ns": 1.0},
    'paint_teal': {"tex": "h_painted", "tile": 1.6, "tint": [0.26, 0.5, 0.47], "rgb": "#4a7a74", "rough": [1, 0.0], "metal": 0, "ns": 0.7},
}
if os.environ.get('DT_EXTRA') == '1':
    for _k, _v in EXTRA_SLOTS.items(): SLOTS.setdefault(_k, _v)
def slot_or(name, fallback): return name if name in SLOTS else fallback

def wall_chunks(m, slot, a, b, y0, y1, thick, ops, maxw=7.5, **kw):
    """m.wall() in pieces of about maxw metres, cut in gaps between openings: earcut drops triangles when one wall panel has dozens of holes."""
    import copy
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
