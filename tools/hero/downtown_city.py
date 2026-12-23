"""Champaign City Building (slug citybldg). Art Deco, 1935-37, architect George Ramey. Corner tower with a stepped crown and a terraced copper pyramid.

Truth from data: outline (venues.json), ground, lidar roof heights (tower parapet 21 m, crown 25 m, pyramid flat top about 30 m, lantern to 34 m,
east wing 13-14 m, north and west low wing 10 m).
Architecture from public photos (see tools/hero/downtown.md): blond brick, limestone trim, grouped tall windows with teal frames and recessed spandrel
panels, limestone balconies, corner pylons with dentil caps, set-back crown, copper pyramid in terraces, lantern, mast.
Not confirmed and left plain: interior, the north and east faces of the tower (hidden by wings in every photo), back (north) sides of the wings.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from downtown_lib import *
from shapely.geometry import Polygon, box as sbox, Point
from shapely.ops import unary_union

BRICK, STONE, FRAME, ROOF = slot_or('brick_blond', 'brick_buff'), 'limestone', slot_or('paint_teal', 'copper'), 'copper'
FLOORS = [0.0, 4.2, 7.5, 10.8, 14.1, 17.4]      # finished floor heights of the tower (ground floor tall)
TOWER_TOP = 20.7


def build(lod_scale=1.0):
    site = Site('citybldg'); A = np.array(site.anchor)
    ring = ccw(site.local(site.ring))
    m = Model('citybldg', seed=7)
    # ------------------------------------------------------------------ blocks (local metres)
    TX0, TX1, TZ0, TZ1 = -25.75, -12.15, -2.85, 10.30
    tower = rect_ring(TX0, TZ0, TX1, TZ1)
    R = Polygon(ring).buffer(0)
    tw = Polygon(tower)
    east = unary_union([sbox(-12.15, -3.2, 40, 20), sbox(-1.5, -20, 40, 20)]).intersection(R).difference(tw)
    low = R.difference(tw).difference(east)
    def clean(g):
        gs = [g] if g.geom_type == 'Polygon' else list(g.geoms)
        out = []
        for p in gs:
            if p.area < 4: continue
            p = p.simplify(0.06); out.append(ccw(np.array(p.exterior.coords)[:-1]))
        return out
    blocks = [('tower', [tower], 21.0), ('east', clean(east), 14.0), ('low', clean(low), 10.3)]
    heights = {'tower': 21.0, 'east': 14.0, 'low': 10.3}
    def block_at(x, z):
        p = Point(x, z)
        for nm, rs, h in blocks:
            for r in rs:
                if Polygon(r).buffer(0.05).contains(p): return nm, h
        return None, 0.0
    outer = R.exterior

    def on_outer(a, b):
        mid = Point((a + b) / 2); return outer.distance(mid) < 0.35

    # ------------------------------------------------------------------ openings
    def tower_ops(name, W):
        ops = []; gr_sill, gr_h = 1.3, 2.6
        if name == 'W':
            single = [1.4, 11.4]; trip = 5.9
        elif name == 'S':
            single = [2.7]; trip = 8.2
        elif name == 'E':
            single = [1.7, 11.7]; trip = 6.4
        else:
            single = [2.4, 11.0]; trip = 6.8
        for k, F in enumerate(FLOORS[1:], 1):
            for u in single:
                ops.append(window(u, 0.95, 1.95, sill=F + 1.0, grid=(2, 3), frame_slot=FRAME, reveal=0.3, sill_slot=STONE))
            for du in (-1.3, 0, 1.3):
                ops.append(window(trip + du, 0.95, 1.95, sill=F + 1.0, grid=(2, 3), frame_slot=FRAME, reveal=0.3, sill_slot=STONE))
        # ground floor
        if name == 'W':
            ops.append(window(1.4, 0.95, gr_h, sill=gr_sill, grid=(2, 4), frame_slot=FRAME, reveal=0.3, sill_slot=STONE))
            ops.append(window(11.4, 0.95, gr_h, sill=gr_sill, grid=(2, 4), frame_slot=FRAME, reveal=0.3, sill_slot=STONE))
            ops.append(door(5.9, 2.3, 3.4, leaves=2, reveal=0.6, door_slot='paint_black', frame_slot=FRAME))
        elif name == 'S':
            ops.append(window(2.7, 0.95, gr_h, sill=gr_sill, grid=(2, 4), frame_slot=FRAME, reveal=0.3, sill_slot=STONE))
            for du in (-1.3, 0, 1.3):
                ops.append(window(trip + du, 0.95, gr_h, sill=gr_sill, grid=(2, 4), frame_slot=FRAME, reveal=0.3, sill_slot=STONE))
        else:
            for u in single + [trip - 1.3, trip, trip + 1.3]:
                ops.append(window(u, 0.95, gr_h, sill=gr_sill, grid=(2, 4), frame_slot=FRAME, reveal=0.3, sill_slot=STONE))
        # louvre vents (south face, beside the east wing) as dark recesses
        if name == 'S':
            for F in (FLOORS[1], FLOORS[2] , FLOORS[3], FLOORS[4], FLOORS[5]):
                ops.append(Op(12.5, 0.8, 1.7, sill=F + 0.5, fill='void', reveal=0.14))
            ops.append(Op(12.5, 0.8, 1.7, sill=1.8, fill='void', reveal=0.14))
        return [o for o in ops if 0.3 < o.u - o.w / 2 and o.u + o.w / 2 < W - 0.3]

    def low_ops(L, name):
        n = max(1, int(L // 3.5)); pitch = L / n; ops = []
        for k in range(n):
            uc = (k + 0.5) * pitch
            for s_ in (-0.5, 0.5):
                ops.append(window(uc + s_, 0.55, 2.7, sill=1.1, grid=(1, 4), frame_slot=FRAME, reveal=0.28, sill_slot=STONE))
            ops.append(window(uc, 0.95, 1.9, sill=6.2, grid=(2, 3), frame_slot=FRAME, reveal=0.28, sill_slot=STONE))
        return [o for o in ops if 0.5 < o.u - o.w / 2 and o.u + o.w / 2 < L - 0.5]

    def east_ops(L, name):
        n = max(1, int(L // 3.9)); pitch = L / n; ops = []
        for k in range(n):
            uc = (k + 0.5) * pitch
            for F, h in ((4.7, 1.7), (9.3, 1.7)):
                for s_ in (-0.9, 0, 0.9):
                    ops.append(window(uc + s_, 0.62, h, sill=F + 1.4, grid=(1, 3), frame_slot=FRAME, reveal=0.28, sill_slot=STONE))
            if name == 'S':
                if k == 1: ops.append(Op(uc, 2.6, 3.5, sill=0.02, fill='void', reveal=0.9, head='rect'))      # the open fire-bay door
                else: ops.append(Op(uc, 2.6, 3.2, sill=0.7, fill='blank', reveal=0.1))                      # bricked-in bay
            else:
                ops.append(window(uc, 0.9, 2.2, sill=1.3, grid=(2, 3), frame_slot=FRAME, reveal=0.28, sill_slot=STONE))
        return [o for o in ops if 0.5 < o.u - o.w / 2 and o.u + o.w / 2 < L - 0.5]

    # ------------------------------------------------------------------ walls of every block
    door_gaps = {}     # (block, edge name) -> list of (u0, u1) where the plinth is left out
    with m.part('walls'):
        for nm, rs, h in blocks:
            for r in rs:
                n = len(r)
                for i in range(n):
                    a, b = r[i], r[(i + 1) % n]; L = float(np.linalg.norm(b - a)); name = edge_name(a, b)
                    if L < 0.8: continue
                    y0 = -0.6; top = h
                    if not on_outer(a, b):
                        mid = (a + b) / 2; out = mid + right_of(unit(b - a)) * 0.7; nb, hn = block_at(*out)
                        if nb is None or hn >= h: continue
                        y0 = hn - 0.05
                    if nm == 'tower': ops = tower_ops(name, L) if (on_outer(a, b) or True) else []
                    elif nm == 'east': ops = east_ops(L, name) if on_outer(a, b) else east_ops(L, name)
                    else: ops = low_ops(L, name)
                    if y0 > 1: ops = [o for o in ops if o.sill >= y0 - 0.0 + 0.0] if False else []
                    if nm == 'tower':
                        # upper tower walls end at the parapet cornice, a little under 21
                        wall_chunks(m, BRICK, a, b, y0, TOWER_TOP - 0.0, 0.5, ops, back_slot=BRICK)
                    else:
                        wall_chunks(m, BRICK, a, b, y0, h - 0.0, 0.5, ops, back_slot=BRICK)

    # ------------------------------------------------------------------ plinth, string courses, parapets, decks
    with m.part('trim'):
        for nm, rs, h in blocks:
            for r in rs:
                n = len(r)
                for i in range(n):
                    a, b = r[i], r[(i + 1) % n]; L = float(np.linalg.norm(b - a)); name = edge_name(a, b)
                    if L < 0.8 or not on_outer(a, b): continue
                    gaps = []
                    if nm == 'tower' and name == 'W': gaps = [(4.7, 7.1)]
                    if nm == 'east' and name == 'S':
                        n_b = max(1, int(L // 3.9)); pitch = L / n_b; gaps = [((1 + 0.5) * pitch - 1.5, (1 + 0.5) * pitch + 1.5)]
                    segs = []; u = 0.0
                    for g0, g1 in sorted(gaps): segs.append((u, g0)); u = g1
                    segs.append((u, L))
                    ph = 1.25 if nm == 'tower' else 0.95
                    for u0, u1 in segs:
                        if u1 - u0 < 0.05: continue
                        e0 = -0.12 if u0 == 0 else 0.0; e1 = 0.12 if u1 == L else 0.0
                        frame_box(m, STONE, a, b, u0 + e0, u1 + e1, -0.7, ph, -0.4, 0.1, bevel=0.015)
                        frame_box(m, STONE, a, b, u0 + e0, u1 + e1, ph, ph + 0.12, -0.4, 0.14, bevel=0.03)
                # coping and cornice (stepped), parapet deck
                top = TOWER_TOP if nm == 'tower' else h
                if nm != 'tower':
                    ring_o = ccw(r)
                    # only along the outer edges
                    for i in range(len(ring_o)):
                        a, b = ring_o[i], ring_o[(i + 1) % len(ring_o)]
                        if not on_outer(a, b) or np.linalg.norm(b - a) < 0.8: continue
                        L = float(np.linalg.norm(b - a))
                        frame_box(m, STONE, a, b, -0.1, L + 0.1, top - 0.05, top + 0.14, -0.5, 0.1, bevel=0.03)
                        frame_box(m, STONE, a, b, -0.1, L + 0.1, top - 1.15, top - 0.8, -0.1, 0.28, bevel=0.03)     # cornice
                        frame_box(m, STONE, a, b, 0.0, L, top - 0.8, top - 0.5, -0.1, 0.18, bevel=0.02)
                        # dentil blocks under the cornice
                        k = int(L / 0.42)
                        for j in range(k):
                            uu = 0.3 + j * (L - 0.6) / max(1, k - 1)
                            frame_box(m, STONE, a, b, uu - 0.09, uu + 0.09, top - 1.42, top - 1.15, 0.0, 0.2)
                    for j in range(len(ring_o)):
                        pass
                    try:
                        rin = offset_ring(r, -0.45)
                        m.prism('roof_flat', rin, top - 0.9, top - 0.82, cap_bottom=False)
                    except Exception as e: print('deck', nm, e)
        # floor string course on the low wings and east wing (limestone band at the second floor line)
        for nm, rs, h in blocks[1:]:
            for r in rs:
                n = len(r)
                for i in range(n):
                    a, b = r[i], r[(i + 1) % n]; L = float(np.linalg.norm(b - a))
                    if L < 0.8 or not on_outer(a, b): continue
                    yb = 5.2 if nm == 'low' else 4.7
                    frame_box(m, STONE, a, b, -0.05, L + 0.05, yb - 0.12, yb + 0.12, -0.1, 0.08)
                    if nm == 'east':
                        frame_box(m, STONE, a, b, -0.05, L + 0.05, 9.3 - 0.12, 9.3 + 0.12, -0.1, 0.08)

    # ------------------------------------------------------------------ tower dressing
    tr = tower; E = {edge_name(tr[i], tr[(i + 1) % 4]): (tr[i], tr[(i + 1) % 4]) for i in range(4)}
    with m.part('tower trim'):
        # spandrel panels under every upper window group, and between floors
        for name, (a, b) in E.items():
            L = float(np.linalg.norm(b - a))
            ops = tower_ops(name, L)
            for o in ops:
                if o.fill == 'void': continue
                if o.sill < 3.0: continue
                v0, v1 = o.sill - 0.8, o.sill - 0.18
                frame_relief_panel(m, STONE, a, b, o.u - 0.56, o.u + 0.56, v0, v1, proud=0.05, ring_w=0.07)
                frame_relief_panel(m, STONE, a, b, o.u - 0.38, o.u + 0.38, v0 + 0.16, v1 - 0.16, proud=0.07, ring_w=0.04)
        # piers: slightly proud brick strips between the window groups, with a narrow limestone stripe
        for name, (a, b) in E.items():
            L = float(np.linalg.norm(b - a))
            if name in ('W', 'S'): cuts = ([2.6, 3.9, 7.9, 9.7] if name == 'W' else [3.5, 4.6, 10.2, 11.6])
            else: cuts = [3.0, 4.2, 8.6, 10.0]
            for u in cuts:
                frame_box(m, BRICK, a, b, u - 0.18, u + 0.18, 4.9, 20.4, 0.0, 0.14, bevel=0.02)
                frame_box(m, STONE, a, b, u - 0.02, u + 0.02, 5.0, 20.3, 0.14, 0.17)
        # corner pylons: quoin-like limestone piers up to the cap, dentil band and a tapered limestone cap
        corners = [(tr[0], tr[1], tr[3]), (tr[1], tr[0], tr[2]), (tr[2], tr[1], tr[3]), (tr[3], tr[2], tr[0])]
        for c, na, nb in corners:
            da = unit(na - c); db = unit(nb - c)
            for k in range(0, 8):
                pass
            # stone cap block (2.7 m square at the corner), stepped
            for step, (inset, y0, y1) in enumerate([(0.0, 19.9, 20.45), (0.18, 20.45, 20.75), (0.5, 20.75, 21.15)]):
                p0 = c - 0.12 * (da + db) + inset * (da + db)
                p1 = c + 2.9 * da + 2.9 * db - inset * (da + db) + 0.0
                x0, x1 = sorted([p0[0], p1[0]]); z0, z1 = sorted([p0[1], p1[1]])
                m.box(STONE, x0, y0, z0, x1, y1, z1, bevel=0.05)
            # stepped crown shoulders above the cap: three tiers of brick, each narrower, topped with stone coping (the ziggurat outline)
            for tier, (sz, y0, y1) in enumerate([(2.55, 21.15, 22.35), (1.95, 22.35, 23.55), (1.35, 23.55, 24.75)]):
                p0 = c + 0.2 * (da + db) + (0.0 if tier == 0 else 0.0) * da
                p1 = c + (0.2 + sz) * da + (0.2 + sz) * db
                x0, x1 = sorted([p0[0], p1[0]]); z0, z1 = sorted([p0[1], p1[1]])
                m.box(BRICK, x0, y0, z0, x1, y1 - 0.12, z1, bevel=0.02)
                m.box(STONE, x0 - 0.06, y1 - 0.12, z0 - 0.06, x1 + 0.06, y1, z1 + 0.06, bevel=0.03)
            # dentils on the two outward faces below the cap
            for d_in, d_out in ((da, db), (db, da)):
                for j in range(7):
                    q = c + d_in * (0.35 + j * 0.4) - d_out * 0.0
                    o_n = -d_out
                    with m.at((q[0] + o_n[0] * 0.12, 20.0, q[1] + o_n[1] * 0.12)):
                        m.box(STONE, -0.1, 0, -0.1, 0.1, 0.28, 0.1, bevel=0.01)
        # the cornice between the pylons: a limestone band with a deck behind
        for name, (a, b) in E.items():
            L = float(np.linalg.norm(b - a))
            frame_box(m, STONE, a, b, 2.5, L - 2.5, TOWER_TOP - 0.55, TOWER_TOP + 0.06, -0.5, 0.16, bevel=0.03)
            frame_box(m, STONE, a, b, 2.5, L - 2.5, TOWER_TOP - 0.9, TOWER_TOP - 0.55, -0.1, 0.1)
        # balconies: west face above the door, south face above the triple window
        for name, uc, wid in (('W', 5.9, 3.9), ('S', 8.2, 3.5)):
            a, b = E[name]
            frame_box(m, STONE, a, b, uc - wid / 2, uc + wid / 2, 4.25, 4.55, 0.0, 0.9, bevel=0.03)         # slab
            frame_box(m, STONE, a, b, uc - wid / 2 + 0.05, uc + wid / 2 - 0.05, 4.55, 5.5, 0.65, 0.85, bevel=0.02)   # solid parapet panel
            frame_box(m, STONE, a, b, uc - wid / 2 - 0.0, uc + wid / 2, 5.5, 5.68, 0.55, 0.92, bevel=0.03)   # coping
            for sgn in (-1, 1):
                frame_box(m, STONE, a, b, uc + sgn * (wid / 2 - 0.1) - 0.1, uc + sgn * (wid / 2 - 0.1) + 0.1, 4.55, 5.5, 0.0, 0.85)
            frame_box(m, STONE, a, b, uc - wid / 2 + 0.4, uc + wid / 2 - 0.4, 4.55, 4.12, 0.0, 0.55, bevel=0.02)  # corbel
            # recessed panels on the parapet front
            for k in range(3):
                u0 = uc - wid / 2 + 0.3 + k * (wid - 0.6) / 3
                frame_relief_panel(m, STONE, a, b, u0 + 0.1, u0 + (wid - 0.6) / 3 - 0.1, 4.7, 5.35, proud=0.04, ring_w=0.05, d=0.85)
        # roundel emblems on the spandrels beside the corner (two seen in the photos)
        for name, uu in (('W', 11.4), ('S', 2.7)):
            a, b = E[name]; F = WallFrame(a, b, 0.0)
            circ = np.array([(uu + 0.27 * math.cos(t), 4.75 + 0.27 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 18, endpoint=False)])
            m.relief(STONE, F, circ, 0.07)
        # entrance steps
        a, b = E['W']
        frame_box(m, STONE, a, b, 4.1, 7.7, -0.6, 0.15, 0.3, 0.75, bevel=0.015)
        frame_box(m, STONE, a, b, 4.1, 7.7, -0.6, 0.0, 0.75, 1.15, bevel=0.015)
        # west portal: limestone jambs, lintel band, carved name
        a, b = E['W']
        for u0, u1 in ((4.35, 4.7), (7.1, 7.45)):
            frame_box(m, STONE, a, b, u0, u1, 0.0, 3.85, -0.05, 0.3, bevel=0.02)
        frame_box(m, STONE, a, b, 4.35, 7.45, 3.4, 4.25, -0.05, 0.3, bevel=0.02)
        px, pz = point_on(a, b, 5.9, 0.33)
        m.lettering(STONE, 'CITY BUILDING', (px, 3.62, pz), (-1, 0), height=0.32, depth=0.05, weight=0.14, spacing=0.3)
        # south face: stone base steps up to the triple window
        # louvre slats in the void recesses (south face)
        a, b = E['S']
        for F in (FLOORS[1], FLOORS[2], FLOORS[3], FLOORS[4], FLOORS[5]):
            for k in range(7):
                v = F + 0.62 + k * 0.23
                frame_box(m, STONE, a, b, 12.12, 12.88, v, v + 0.06, 0.02, 0.1)
        for k in range(7):
            v = 1.88 + k * 0.23
            frame_box(m, STONE, a, b, 12.12, 12.88, v, v + 0.06, 0.02, 0.1)

    # ------------------------------------------------------------------ crown (set back), ornament
    CX0, CX1, CZ0, CZ1 = TX0 + 1.15, TX1 - 1.15, TZ0 + 1.15, TZ1 - 1.15
    crown = rect_ring(CX0, CZ0, CX1, CZ1)
    CY0, CY1 = TOWER_TOP - 0.1, 25.0
    def crown_ops(name, W):
        ops = []
        for f in (0.26, 0.5, 0.74):
            ops.append(window(W * f, 0.62, 1.55, sill=CY0 + 1.35, grid=(1, 3), frame_slot=FRAME, reveal=0.26, sill_slot=STONE))
        return ops
    with m.part('crown'):
        for i in range(4):
            a, b = crown[i], crown[(i + 1) % 4]; L = float(np.linalg.norm(b - a)); name = edge_name(a, b)
            m.wall(BRICK, a, b, CY0, CY1, 0.5, crown_ops(name, L), back_slot=BRICK)
            # vertical fins (the fluted pilaster groups) and feathered ornament panels
            for fu in (0.1, 0.9):
                for k in range(3):
                    uu = L * fu + (k - 1) * 0.3
                    frame_box(m, STONE, a, b, uu - 0.07, uu + 0.07, CY0 + 0.4, CY1 - 0.5, 0.0, 0.14)
            for f in (0.38, 0.62):
                u = L * f
                # elongated hexagon "feather" relief between the windows, above them
                pts = [(u, CY1 - 0.35), (u + 0.17, CY1 - 0.8), (u + 0.17, CY1 - 1.4), (u, CY1 - 1.75), (u - 0.17, CY1 - 1.4), (u - 0.17, CY1 - 0.8)]
            for f in (0.26, 0.5, 0.74):
                u = L * f
                pts = [(u - 0.13, CY1 - 0.6), (u + 0.13, CY1 - 0.6), (u + 0.1, CY1 - 1.9), (u, CY1 - 2.1), (u - 0.1, CY1 - 1.9)] if False else None
                # a tall, narrow stepped fin above each window (the three-step motif)
                frame_box(m, STONE, a, b, u - 0.1, u + 0.1, CY0 + 3.25, CY1 - 0.55, 0.0, 0.1)
                frame_box(m, STONE, a, b, u - 0.04, u + 0.04, CY0 + 3.45, CY1 - 0.75, 0.1, 0.16)
            # crown cornice
            frame_box(m, STONE, a, b, -0.1, L + 0.1, CY1 - 0.5, CY1 - 0.1, -0.5, 0.18, bevel=0.03)
            frame_box(m, STONE, a, b, -0.1, L + 0.1, CY1 - 0.1, CY1 + 0.08, -0.5, 0.3, bevel=0.03)
        # crown shoulder at its base
        for i in range(4):
            a, b = crown[i], crown[(i + 1) % 4]; L = float(np.linalg.norm(b - a))
            frame_box(m, STONE, a, b, -0.1, L + 0.1, CY0 - 0.02, CY0 + 0.45, -0.5, 0.2, bevel=0.03)
        m.prism('roof_flat', offset_ring(crown, -0.4), CY1 - 0.15, CY1 - 0.1, cap_bottom=False)
        # terraced copper pyramid
        prof = [(0, 0), (0.85, 1.05), (1.0, 1.05), (1.85, 2.1), (2.0, 2.1), (2.85, 3.15), (3.0, 3.15), (3.7, 4.7)]
        ytip = m.roof_hip(ROOF, crown, CY1 + 0.08, profile=prof, overhang=0.35, thick=0.22, flat_top=True, fascia_slot=ROOF)
        ytop = ytip + 4.7
        # lantern: stepped copper base, shaft with small windows, tapered cap, finial and mast
        cx, cz = (CX0 + CX1) / 2, (CZ0 + CZ1) / 2
        m.box(ROOF, cx - 1.35, ytop, cz - 1.35, cx + 1.35, ytop + 0.45, cz + 1.35, bevel=0.07)
        m.box(ROOF, cx - 1.05, ytop + 0.45, cz - 1.05, cx + 1.05, ytop + 3.1, cz + 1.05, bevel=0.05)
        for sx, sz, yaw in ((0, 1, 0), (0, -1, 180), (1, 0, 90), (-1, 0, 270)):
            with m.at((cx + sx * 1.06, ytop + 1.7, cz + sz * 1.06), yaw):
                m.box('glass', -0.22, -0.4, -0.04, 0.22, 0.4, 0.03)
                m.box(STONE, -0.3, -0.48, -0.03, 0.3, -0.4, 0.05)
        m.box(ROOF, cx - 1.2, ytop + 3.1, cz - 1.2, cx + 1.2, ytop + 3.3, cz + 1.2, bevel=0.04)
        m.roof_hip(ROOF, offset_ring(rect_ring(cx - 1.0, cz - 1.0, cx + 1.0, cz + 1.0), 0.0), ytop + 3.3, pitch=62, overhang=0.15, thick=0.1)
        m.lathe('steel', [(0.0, ytop + 5.1), (0.08, ytop + 5.05), (0.08, ytop + 5.9), (0.05, ytop + 5.9), (0.0, ytop + 6.0)], centre=(cx, 0, cz), segs=8)
        # antenna: mast with a few cross arms, thin
        m.box('steel', cx - 0.025, ytop + 3.6, cz - 0.025, cx + 0.025, ytop + 8.3, cz + 0.025)
        for yy, w in ((ytop + 6.2, 0.9), (ytop + 7.0, 0.6)):
            m.box('steel', cx - w / 2, yy, cz - 0.015, cx + w / 2, yy + 0.03, cz + 0.015)
        site_top = ytop + 3.3
    print('crown top y', ytop, 'lantern', ytop + 3.3)

    # ------------------------------------------------------------------ rooftop penthouse on the east wing (lidar 15-16 m)
    with m.part('east roof'):
        m.box(BRICK, -9.0, 14.0, -1.0, -3.0, 16.3, 3.8, bevel=0.04)
        m.box(STONE, -9.15, 16.3, -1.15, -2.85, 16.5, 3.95, bevel=0.03)
    return m, site


if __name__ == '__main__':
    m, site = build()
    rep = check(m)
    print(rep.get('issues'))
    preview(m, 'citybldg')


def patch_json(d, site):
    """Registry fields beyond the starter: names to hide and skip, floodlights on the crown, collision."""
    d['name'] = 'Champaign City Building'
    d['skip'] = ['Champaign City Building', 'citybldg']
    d['hide']['names'] = ['Champaign City Building']
    d['lod'] = [120, 380, 3600]
    # the old data carries roof parts and a tower of generic boxes: hide by outline, pad a little
    d['hide']['pad'] = 1.6
    d['flood'] = [{'pos': [-27.8, 6.0, 12.5], 'aim': [-19.0, 22.5, 3.8], 'power': 1.6, 'cone': 28},
                  {'pos': [-10.0, 6.0, 12.5], 'aim': [-19.0, 24.0, 3.8], 'power': 1.2, 'cone': 28}]
