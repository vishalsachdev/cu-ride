"""Memorial Stadium (Champaign), Holabird & Roche 1923.  Built offline: .venv/bin/python tools/hero/memorial.py
Facts and sources: tools/hero/memorial.md.  Everything is built in the STADIUM FRAME: a = east, b = south, y up, y = 0 the field, origin the
middle of the stadium; the whole stadium is then yawed 1.0 degree (the east and west walls are 1.0 degree off north-south in the data).
Positions, heights and outline come from OSM/Overture and USGS lidar (measured in memorial.md); architecture from photographs and descriptions."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from kit import HERE, OUTDIR

from memorial_common import *
import memorial_stands as ST
import memorial_towers as TW
import memorial_facade as FC


# ============================================================== pieces
def column_part(lod=0, big=True):
    """One round Doric-like column. Photos (East/West Exterior 2013, August 2004): front columns stand in TWINS (1.3 m between centres, 4.4 m between twins), shaft about
    1.1 m thick and 6.9 m with capital, slightly tapered, no flutes, a plain round echinus and a square abacus. A slimmer inner row stands behind, between the twins."""
    c = Model('col', lod=lod); h = Y_COL1 - Y_COL0 + 0.02
    if big:
        r0, r1, ab = 0.56, 0.47, 0.68
        if lod >= 1:
            c.lathe(LIME, [(r0, 0.0), (r1, h - 0.9), (r1 + 0.12, h - 0.45), (0.0, h - 0.42)], segs=6, crease=25)
            c.box(LIME, -ab, h - 0.42, -ab, ab, h, ab, faces='xXzZY')
            return c
        c.box(LIME, -0.66, 0, -0.66, 0.66, 0.28, 0.66, faces="xXzZY")
        c.lathe(LIME, [(0.60, 0.28), (r0, 0.45), (r1 + 0.02, h - 0.95), (r1 - 0.03, h - 0.88), (0.50, h - 0.80), (0.60, h - 0.62), (0.67, h - 0.44), (0.0, h - 0.42)], segs=10, crease=40)
        c.box(LIME, -ab, h - 0.42, -ab, ab, h, ab)
    else:
        if lod >= 1: return c
        c.lathe(LIME, [(0.40, 0.0), (0.34, h - 0.7), (0.46, h - 0.45), (0.0, h - 0.4)], segs=7, crease=45)
        c.box(LIME, -0.5, h - 0.40, -0.5, 0.5, h, 0.5)
    return c


def build(lod=0):
    m = Model('memorial', lod=lod, seed=11)
    with m.at((OFF[0], 0, OFF[1]), yaw=YAW):
        field(m)
        for sgn in (1, -1):
            outer_wall(m, sgn)
            colonnade(m, sgn)
            ST.upper_deck(m, sgn)
            for bs in (-1, 1): TW.tower(m, sgn, bs)
        ST.lower_tier(m)
        ST.north_stand(m)
        ST.south_wall(m)
        FC.west_suites(m)
        if m.lod < 2: FC.grange(m)
        TW.scoreboard(m)
        TW.light_tower(m, 70.0, -66.0, -1); TW.light_tower(m, 70.0, 65.5, -1)
    return m


# ------------------------------------------------------------- field
def field(m):
    with m.part('field'), m.open_ok():
        fa = 24.4; fl_c = FIELD_B
        # open pit floor (the turf runs wall to wall between the lower stands)
        m.poly('paint_green', [(-39, 0.02, -67), (39, 0.02, -67), (39, 0.02, 84), (-39, 0.02, 84)], normal=(0, 1, 0))
        yd = 0.9144; gl0 = fl_c - 50 * yd; gl1 = fl_c + 50 * yd; el0 = gl0 - 10 * yd; el1 = gl1 + 10 * yd
        # end zones, painted
        for z0, z1 in ((el0, gl0), (gl1, el1)):
            m.poly('paint_orange', [(-fa, 0.04, z0), (fa, 0.04, z0), (fa, 0.04, z1), (-fa, 0.04, z1)], normal=(0, 1, 0))
        W = 0.1
        def ln(a0, b0, a1, b1, w=W):
            d = np.array([a1 - a0, b1 - b0]); d /= np.linalg.norm(d); n = np.array([-d[1], d[0]]) * w / 2
            m.poly('white_smooth', [(a0 - n[0], 0.06, b0 - n[1]), (a1 - n[0], 0.06, b1 - n[1]), (a1 + n[0], 0.06, b1 + n[1]), (a0 + n[0], 0.06, b0 + n[1])], normal=(0, 1, 0))
        ln(-fa, el0, fa, el0, 0.15); ln(-fa, el1, fa, el1, 0.15); ln(-fa, gl0, fa, gl0); ln(-fa, gl1, fa, gl1)
        ln(-fa, el0, -fa, el1, 0.15); ln(fa, el0, fa, el1, 0.15)
        for k in range(1, 20):
            b = gl0 + k * 5 * yd; ln(-fa, b, fa, b, 0.12 if k != 10 else 0.14)
        for k in range(1, 100 if m.lod == 0 else 0):
            b = gl0 + k * yd
            for a in (-3.0, 3.0): ln(a - 0.3, b, a + 0.3, b, 0.07)          # hash marks
            for a in (-fa + 0.3, fa - 0.3):
                if k % 5: ln(a - 0.3 * np.sign(a) * -1 * 0 + (0.3 if a < 0 else -0.3), b, a, b, 0.07)
        # goalposts on the end lines
        for b, s in ((el0, -1), (el1, 1)):
            if m.lod < 2: post(m, 0.0, b, s)


def post(m, a, b, s):
    g = 'gold'; w = 5.64
    m.beam(g, (a, 0, b + s * 0.6), (a, 3.05, b + s * 0.6), 0.2)
    m.beam(g, (a, 3.05, b + s * 0.6), (a, 3.05, b + s * 0.1), 0.14)
    m.beam(g, (a - w / 2, 3.05, b), (a + w / 2, 3.05, b), 0.12)
    for sg in (-1, 1): m.beam(g, (a + sg * w / 2, 3.05, b), (a + sg * w / 2, 9.2, b), 0.1)


# ------------------------------------------------------------- outer wall (E and W)
def side_path(sgn, a, b0=-CB, b1=CB):
    """Path along a side with the outside on the right of travel: east travels north, west travels south."""
    return np.array([(a, b1), (a, b0)]) if sgn > 0 else np.array([(a, b0), (a, b1)])


GATE_B = [(k - 3.5) * GATE_P for k in range(8)]     # 8 gates a side, pitch 14.9 m (photos), the Grange statue sits between the middle two


def outer_wall(m, sgn):
    """Brick wall of the east (sgn +1) or west (-1) side from grade to the string course: arched gates with limestone surrounds and green doors,
    narrow steel windows between them, limestone water table and string course, steps at every gate."""
    with m.part('outer wall'):
        a = sgn * AO_
        lo, hi = sorted((a, a - sgn * 1.2))
        m.box(BRICK, lo, -3.0, -CB, hi, G_EW, CB)                   # footing below grade
        p0, p1 = side_path(sgn, a)
        us = lambda b: (CB - b) if sgn > 0 else (b + CB)                   # u along the wall for a given b
        if m.lod >= 2:
            lo, hi = sorted((a, a - sgn * 1.2)); m.box(BRICK, lo, G_EW, -CB, hi, Y_STR - 0.55, CB)
            lo, hi = sorted((a, a + sgn * 0.12))
            for b in GATE_B: m.box('interior', lo, G_EW, b - 1.2, hi, G_EW + 4.6, b + 1.2, faces='xXzZY')
            q = side_path(sgn, a); m.sweep(LIME, [(0, 0), (0.38, 0), (0.38, 0.55), (0, 0.55)], q, y=Y_STR - 0.55)
            return
        ops = []
        for b in GATE_B:
            if m.lod == 0:
                # three photographs (west front, west oblique, east oblique): a square-headed double door with a limestone surround, a projecting
                # cornice hood on two scroll consoles, and above the hood a round-headed window in its own limestone arch. Heights are scaled from the photographs (about 0.5 m).
                # photos 2013 (both walls, scale 14 px/m from the lidar roof of the suite block): door and glazed transom 4.5 m, dark double leaves; hood at 5.4 m above the
                # sill; a half-round window about 2.9 m wide, 1.45 m high above it in a limestone ring (louvred on the west, glazed on the east: glazed here).
                ops.append(door(us(b), 2.4, 4.5, sill=G_EW + 0.06, head='rect', reveal=0.5, leaves=2, door_slot='paint_black', cap_slot='glass', surround=(0.6, 0.12, LIME)))
                ops.append(window(us(b), 2.7, 1.8, sill=G_EW + 5.75, head='round', reveal=0.3, frame_slot='paint_black', grid=(3, 2), sash=0.04, surround=(0.4, 0.12, LIME), keystone=(0.45, 0.8, 0.14, LIME)))
            else: ops.append(door(us(b), 2.9, 4.9, sill=G_EW + 0.06, head='round', reveal=0.4, fill='void', cap_slot='interior'))
        if m.lod == 0:
            # narrow steel windows, four per bay at 2.8 m, the first 3.25 m from a gate (photo, East Exterior 2013)
            wb = []
            for g in GATE_B:
                for sg in (-1, 1):
                    for j in range(4):
                        bb = g + sg * (3.25 + 2.8 * j)
                        if abs(bb) <= CB - 2.0 and min(abs(bb - g2) for g2 in GATE_B) > 2.5 and all(abs(bb - w) > 0.5 for w in wb): wb.append(bb)
            for bb in wb: ops.append(window(us(bb), 0.95, 2.3, sill=G_EW + 2.3, reveal=0.3, frame=0.05, frame_slot='paint_black', grid=(2, 3), sash=0.035, sill_slot=LIME))
        m.wall(BRICK, p0, p1, G_EW, Y_STR - 0.55, 1.2, ops, back_slot='interior', arc_n=10 if m.lod == 0 else 5)
        # water table (limestone) and the string course under the gallery
        q = side_path(sgn, a + sgn * 0.0)
        if m.lod: m.sweep(LIME, rect_section(0.0, 0.14, -1.0, G_EW + 0.9), q)
        else: FC.base_course(m, sgn, GATE_B); FC.terrace(m, sgn, GATE_B); FC.wall_details(m, sgn, GATE_B); FC.wall_backing(m, sgn)
        m.sweep(LIME, [(0, 0), (0.38, 0), (0.38, 0.28), (0.16, 0.42), (0.16, 0.55), (0, 0.55)], q, y=Y_STR - 0.55)
        if m.lod == 0:
            for i, b in enumerate(GATE_B): FC.gate(m, sgn, b, 9 + 2 * i if sgn > 0 else None)      # east gates: odd numbers, 23 at the south end (photograph)



# ------------------------------------------------------------- colonnade
def colonnade(m, sgn):
    """Gallery on top of the brick wall. Photos: string course, a 1.4 m brick band, the gallery floor slab, then TWIN round columns (4.4 m between twins) with a slimmer
    inner row between them, a low black iron rail, architrave, frieze and cornice (2.2 m), and a brick back wall with dark panels."""
    with m.part('colonnade'):
        a_front = sgn * (AO_ - 0.95); a_inner = sgn * (AO_ - 3.6); a_back = sgn * (AO_ - 5.1)
        lo, hi = sorted((a_back, sgn * AO_ + sgn * 0.1))
        m.box(LIME, lo, Y_FLOOR - 0.42, -CB, hi, Y_FLOOR, CB, bevel=0.02)                        # gallery floor slab
        lo, hi = sorted((a_back, sgn * AO_))
        m.box(BRICK, lo, Y_STR, -CB, hi, Y_FLOOR - 0.42, CB)                                      # brick band between string course and floor slab
        bp = [(k - (NPAIR - 1) / 2) * PAIR for k in range(NPAIR)]                                 # twin centres
        bs = [b + s_ * 0.65 for b in bp for s_ in (-1, 1)]; bi = [(bp[k] + bp[k + 1]) / 2 for k in range(NPAIR - 1)]
        if m.lod >= 2:        # far: a pale band with a dark gap between the twins (the rhythm of the photographs); the dark patches stand 0.05 m proud of the band
            lo, hi = sorted((sgn * (AO_ - 0.9), sgn * (AO_ - 0.2))); m.box(LIME, lo, Y_COL0, -CB, hi, Y_COL1, CB, faces='xXzZ')
            lo, hi = sorted((sgn * (AO_ - 0.2), sgn * (AO_ - 0.12)))
            for b in bi: m.box('interior', lo, Y_COL0 + 0.1, b - 0.85, hi, Y_COL1 - 0.1, b + 0.85, faces='X' if sgn > 0 else 'x')
        else:
            col = column_part(m.lod, big=True); m.array(col, [(a_front, Y_FLOOR - 0.02, b) for b in bs])
            if m.lod == 0: m.array(column_part(0, big=False), [(a_inner, Y_FLOOR - 0.02, b) for b in bi])
        if m.lod == 0:                                                                            # black railing at the gallery floor between the columns (three photographs)
            rl, rh = sorted((a_front - sgn * 0.12, a_front + sgn * 0.12))
            m.box('paint_black', rl, Y_FLOOR + 0.88, -CB + 1.3, rh, Y_FLOOR + 0.96, CB - 1.3, bevel=0.01)
            m.box('paint_black', rl, Y_FLOOR + 0.05, -CB + 1.3, rh, Y_FLOOR + 0.13, CB - 1.3, bevel=0.01)
            bal = Model('bal', lod=0); bal.box('paint_black', -0.02, 0, -0.02, 0.02, 0.9, 0.02, faces='xXzZ')
            m.array(bal, [(a_front, Y_FLOOR, -CB + 1.4 + 1.35 * k) for k in range(int((2 * CB - 2.8) / 1.35) + 1) if not any(abs((-CB + 1.4 + 1.35 * k) - b) < 0.62 for b in bs)])
        for bsg in (-1, 1):                                                                       # limestone end piers
            if m.lod == 0: FC.pylon(m, sgn, bsg); continue
            b0 = bsg * (CB - 1.25); lo, hi = sorted((sgn * (AO_ - 5.2), sgn * AO_))
            m.box(LIME, lo, Y_STR, b0 - 1.25, hi, Y_COL1 + 2.2, b0 + 1.25, bevel=0.04)
        q = side_path(sgn, sgn * AO_)
        m.sweep(LIME, rect_section(-1.6, 0.0, Y_COL1, Y_COL1 + 0.7), q)                       # architrave
        m.sweep(LIME, rect_section(-1.5, 0.0, Y_COL1 + 0.7, Y_COL1 + 1.5), q)                 # frieze
        m.sweep(LIME, [(-1.6, Y_COL1 + 1.5), (0.05, Y_COL1 + 1.5), (0.05, Y_COL1 + 1.68), (0.3, Y_COL1 + 1.8), (0.3, Y_COL1 + 2.05), (0.0, Y_COL1 + 2.2), (-1.6, Y_COL1 + 2.2)], q)  # cornice
        lo, hi = sorted((a_back, sgn * AO_))
        m.box('concrete', lo, Y_COL1 + 2.2, -CB, hi, Y_ENT, CB, slots={'y': 'interior'})               # gallery roof, dark underside
        p0, p1 = side_path(sgn, a_back)
        us = lambda b: (CB - b) if sgn > 0 else (b + CB)
        bops = [Op(us(b), 1.7, 5.3, sill=0.35, fill='void', reveal=0.3) for b in bi[1::2]] if m.lod < 2 else []
        m.wall(BRICK, p0, p1, Y_FLOOR, Y_COL1 + 2.2, 0.4, bops, top=False)                  # brick back of the gallery with tall dark recesses (photographs)
        ytop = Y_ATTIC if sgn > 0 else Y_ATTIC_W                                                  # east: lidar 34.6 behind the cornice; west: 1.1 m brick, then the suite block
        m.wall(BRICK, p0, p1, Y_ENT, ytop, 0.9)
        m.sweep(LIME, [(0, 0), (0.25, 0), (0.25, 0.12), (0.1, 0.25), (0.1, 0.5), (0, 0.5)], side_path(sgn, a_back), y=ytop - 0.5)


# ------------------------------------------------------------- corner towers
def towers(m, sgn):
    pass


if __name__ == '__main__':
    import time
    t0 = time.time(); m = build(0); print('near', m.tris(), 'tris', round(time.time() - t0, 1), 's')
    if '--check' in sys.argv: check(m)
    if '--preview' in sys.argv: print(preview(m, 'memorial'))
    if '--export' in sys.argv:
        m1 = build(1); m2 = build(2); print('mid', m1.tris(), 'far', m2.tris())
        bake_ao(m1, max_edge=0); bake_ao(m2, max_edge=0)
        # Keep the aisle boundaries on the hand-built far rake.
        assert m2.tris() <= 3754 * 1.3
        subdivide(m, 3.0, max_tris=189000); bake_ao(m, max_edge=0); m.chunks += m.late; lv = levels(m, mid=m1, far=m2, bake=False)
        sh = lv['shadow']
        with sh.at((OFF[0], 0, OFF[1]), yaw=YAW): FC.grange(sh)                                # the statue and its wall throw a shadow
        info = SITE.info(); info['radius'] = 125.0
        export('memorial', lv, info=info)
        import json; p = os.path.join(OUTDIR, 'memorial.json'); d = json.load(open(p)); x, z = OW[0] - 114.0, OW[1] + 1.5; d['collideLines'] = [[x, z - 7.5, x, z + 7.5]]; d['circles'] = [[-757.2, 1173.6, 1.6]]      # Grange wall and statue
        json.dump(d, open(p, 'w'), indent=1); import subprocess; subprocess.run([sys.executable, os.path.join(HERE, 'build_index.py')], check=True, capture_output=True)
