"""Memorial Stadium: the four corner towers (brick, limestone cornice, medallions and relief panels, big windows), light towers, the scoreboard and the
west side's modern suite block and press box. Heights and footprints from lidar, the tower composition from the Waymarking description and photographs."""
from memorial_common import *


def circle_uv(u, v, r, n=28):
    t = np.linspace(0, 2 * math.pi, n, endpoint=False); return np.stack([u + r * np.cos(t), v + r * np.sin(t)], 1)


def urn(m, x, y, z, s=1.0):
    prof = [(0.0, 0.0), (0.34 * s, 0.0), (0.34 * s, 0.18 * s), (0.22 * s, 0.30 * s), (0.20 * s, 0.55 * s), (0.34 * s, 0.85 * s), (0.36 * s, 1.0 * s), (0.18 * s, 1.15 * s), (0.10 * s, 1.30 * s), (0.0, 1.35 * s)]
    m.lathe(LIME, prof, centre=(x, y, z), segs=m.q(10))


def tower(m, sgn, bs):
    """sgn +1 east, -1 west; bs -1 north, +1 south."""
    with m.part('corner tower'):
        a0, a1 = sorted((sgn * 66.0, sgn * AT_)); b0, b1 = sorted((bs * TB0, bs * TB1)); y0 = G_EW; yc = 26.8
        if m.lod >= 2:
            m.box(BRICK, a0, -3.0, b0, a1, 26.8, b1)
            m.box(LIME, a0 - 0.6, 26.8, b0 - 0.6, a1 + 0.6, Y_TOWER + 0.9, b1 + 0.6)
            return
        ring = ccw([(a0, b0), (a1, b0), (a1, b1), (a0, b1)]); n = len(ring)
        m.box(BRICK, a0, -3.0, b0, a1, y0, b1)                               # footing
        for i in range(n):
            p0, p1 = ring[i], ring[(i + 1) % n]; t = unit(p1 - p0); nr = right_of(t); L = float(np.linalg.norm(p1 - p0)); ops = []
            u_of = lambda a=None, b=None: (((a - p0[0]) * np.sign(t[0])) if a is not None else ((b - p0[1]) * np.sign(t[1])))
            is_end = abs(nr[1]) > 0.5 and nr[1] * bs > 0; is_in = abs(nr[0]) > 0.5 and nr[0] * sgn < 0; is_out = abs(nr[0]) > 0.5 and nr[0] * sgn > 0
            if is_end and m.lod >= 1:
                ac = sgn * 80.7
                for da in (-3.4, 0.0, 3.4): ops.append(Op(u_of(a=ac + sgn * da), 2.3, 5.4, sill=10.0, reveal=0.3, fill='glass'))
            elif is_end:
                ac = sgn * 80.7
                for da in (-3.4, 0.0, 3.4):
                    ops.append(window(u_of(a=ac + sgn * da), 2.3, 5.4, sill=10.0, reveal=0.45, frame=0.1, frame_slot='paint_black', grid=(2, 4), sash=0.05, surround=(0.4, 0.14, LIME), sill_slot=LIME))
                for aa in (sgn * 68.4, sgn * (AT_ - 2.4)):
                    ops.append(door(u_of(a=aa), 2.5, 4.6, sill=y0 + 0.06, head='round', reveal=0.5, leaves=2, door_slot='paint_black', cap_slot='glass', surround=(0.45, 0.12, LIME), keystone=(0.5, 0.9, 0.16, LIME)))
            if is_in and m.lod == 0:
                bc = bs * 74.0
                for db in (-4.5, -1.5, 1.5, 4.5):
                    ops.append(window(u_of(b=bc + bs * db), 1.3, 3.8, sill=17.0, reveal=0.4, frame=0.08, frame_slot='paint_black', grid=(2, 3), sash=0.04, surround=(0.3, 0.1, LIME), sill_slot=LIME))
            F = m.wall(BRICK, p0, p1, y0, yc, 1.2, ops, back_slot='interior', top=False)
            if is_end and m.lod == 0:
                ac = sgn * 80.7
                for da in (-3.4, 0.0, 3.4):                                          # relief panels above the large windows
                    u = u_of(a=ac + sgn * da); m.relief(LIME, F, np.array([(u - 1.5, 16.7), (u + 1.5, 16.7), (u + 1.5, 18.3), (u - 1.5, 18.3)]), 0.07)
                    m.relief(LIME, F, np.array([(u - 1.3, 16.9), (u + 1.3, 16.9), (u + 1.3, 18.1), (u - 1.3, 18.1)]), 0.03, d0=-0.07) if False else None
                for aa in (sgn * 68.4, sgn * (AT_ - 2.4)):                           # and above the corner doorways
                    u = u_of(a=aa); m.relief(LIME, F, np.array([(u - 1.3, 11.0), (u + 1.3, 11.0), (u + 1.3, 12.3), (u - 1.3, 12.3)]), 0.07)
                for da in (-5.4, 0.0, 5.4):                                          # medallions
                    u = u_of(a=ac + sgn * da); m.relief(LIME, F, circle_uv(u, 22.6, 1.15), 0.09)
                    m.relief(LIME, F, circle_uv(u, 22.6, 0.82), 0.03, d0=-0.09)
            if is_out or is_in:
                pass
        q = np.vstack([ring, ring[:1]])
        m.sweep(LIME, rect_section(0.0, 0.14, y0, y0 + 1.0), ring, closed=True)                               # water table
        if m.lod == 0: m.sweep(LIME, rect_section(0.0, 0.08, 19.2, 19.5), ring, closed=True)                                 # belt
        m.sweep(LIME, [(0, 0), (0.5, 0), (0.5, 0.22), (0.78, 0.5), (0.78, 0.95), (0.32, 1.2), (0.0, 1.2)], ring, closed=True, y=yc)   # cornice 26.8 .. 28.0
        m.prism('concrete', offset_ring(ring, -0.05), yc, Y_TOWER + 0.02)
        for i in range(n):                                                                                           # brick parapet and coping
            p0, p1 = ring[i], ring[(i + 1) % n]; m.wall(BRICK, p0, p1, Y_TOWER + 0.02, Y_TOWER + 0.8, 0.45, top=False)
        m.sweep(LIME, rect_section(-0.05, 0.2, Y_TOWER + 0.8, Y_TOWER + 0.95), ring, closed=True)
        for c in (ring if m.lod == 0 else []): urn(m, float(c[0]) - np.sign(c[0] - ring[:, 0].mean()) * 0.45, Y_TOWER + 0.95, float(c[1]) - np.sign(c[1] - ring[:, 1].mean()) * 0.45)


def light_tower(m, a, b, facing):
    """Four-legged lattice mast on a tower roof (lidar: reaches 44 m at the east towers) with a bank of lamps facing the field."""
    with m.part('light tower'):
        base, top, y0, y1 = 2.0, 1.2, Y_TOWER + 1.0, 43.6; nb = (6, 3, 1)[min(m.lod, 2)]
        for k in range(nb):
            ya = y0 + (y1 - y0) * k / nb; yb = y0 + (y1 - y0) * (k + 1) / nb; ha = base + (top - base) * k / nb; hb = base + (top - base) * (k + 1) / nb
            for s0, s1 in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                m.beam('steel' if m.lod >= 2 else 'concrete', (a + s0 * ha, ya, b + s1 * ha), (a + s0 * hb, yb, b + s1 * hb), 0.22)
                if m.lod >= 2:
                    # Project the near lattice to one crossing per side.
                    u, v = -s1, s0
                    m.beam('steel', (a+s0*ha, ya, b+s1*ha), (a+u*hb, yb, b+v*hb), .18)
                    m.beam('steel', (a+u*ha, ya, b+v*ha), (a+s0*hb, yb, b+s1*hb), .18)
            for (u0, v0), (u1, v1) in ((((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))) if m.lod == 0 else ()):
                m.beam('concrete', (a + u0 * ha, ya, b + v0 * ha), (a + u1 * hb, yb, b + v1 * hb), 0.09)
                m.beam('concrete', (a + u0 * hb, yb, b + v0 * hb), (a + u1 * hb, yb, b + v1 * hb), 0.1)
        m.box('concrete', a - 2.6, y1, b - 2.2, a + 2.6, y1 + 0.3, b + 2.2, bevel=0.03)
        fs = facing                                                                                                 # -1 faces west, +1 faces east
        for r in (range(4) if m.lod == 0 else range(1)):
            for c in (range(5) if m.lod == 0 else range(1)):
                bb = b - 1.8 + c * 0.9; yy = y1 + 0.4 + r * 0.95
                m.box('concrete', a + fs * 0.0 - 0.15 if fs > 0 else a - 0.35, yy, bb - 0.42, a + 0.35 if fs > 0 else a + 0.15, yy + 0.85, bb + 0.42, bevel=0.02) if False else None
                lo, hi = sorted((a + fs * 2.45, a + fs * 2.9))
                if m.lod == 0: m.box('lamp', lo, yy, bb - 0.4, hi, yy + 0.8, bb + 0.4, bevel=0.03)
                elif m.lod >= 2:
                    for row in range(4):
                        y = y1 + .4 + .95*row
                        m.box('lamp', lo, y, b-2.2, hi, y+.8, b+2.2, faces='xzZY')
                else: m.box('lamp', lo, y1 + 0.4, b - 2.0, hi, y1 + 4.2, b + 2.0)
        lo, hi = sorted((a + fs * 2.3, a + fs * 2.45)); m.box('paint_black', lo, y1 + 0.3, b - 2.2, hi, y1 + 4.3, b + 2.2)


def scoreboard(m):
    """The video board stands OUTSIDE THE SOUTH (horseshoe) END, not at the north: OSM has two buildings named "Scoreboard" at world x -661.1..-623.1,
    z 1282.5..1287 (4.5 m deep, 38 m wide) and the lidar crown there is 31.6..32.4 m (checked in round 3; the north edge has only a 24 m fascia).
    Wikipedia: 36 x 96 ft screen (11 x 29.3 m). The 2013 photograph from outside shows the back: a dark grey corrugated slab with the name in orange capitals,
    on a deep concrete cross beam and heavy square piers; the aerial from the field shows the front the same colour with a thin strip of lights below.
    Name only (no logo). Frame position: world centre x -642.1, z 1284.7 -> a 0.4, b 112.7 (stadium yawed 1 degree)."""
    with m.part('scoreboard'):
        W, top = 38.0, 32.4; a0, b = 0.4, 112.7
        h = 11.0; y0 = top - h - 0.2 - 2.6                 # screen bottom; 2.6 m strip of lights under it
        yb = y0 - 2.6 - 1.6                                # underside of the cross beam
        m.box('steel' if m.lod>=2 else 'paint_black', a0 - W / 2, y0 - 2.6, b - 2.0, a0 + W / 2, top, b + 2.0, bevel=0.05)         # housing, 4.0 m deep (OSM 4.5 with the frame)
        m.box('glass', a0 - 14.65, y0, b - 2.04, a0 + 14.65, y0 + h, b - 2.0)                             # LED face toward the field (north)
        m.box('concrete', a0 - W / 2 - 0.3, yb, b - 1.6, a0 + W / 2 + 0.3, y0 - 2.6, b + 1.6, bevel=0.04)   # deep cross beam
        for da, wa in ((-16.0, 2.6), (-5.0, 1.6), (5.0, 1.6), (16.0, 2.6)):                               # piers to the ground
            m.box('concrete', a0 + da - wa / 2, -1.0, b - 1.2, a0 + da + wa / 2, yb, b + 1.2, bevel=0.05)
        if m.lod >= 2:
            m.box('lamp', a0-14.65, y0-1.9, b-2.06, a0+14.65, y0-.7, b-2, faces='z')
        if m.lod < 2:
            lettering(m, 'paint_orange', 'MEMORIAL STADIUM', (a0, top - 2.6, b + 2.0), (0, 1), height=1.5, depth=0.12, weight=0.2)
            lettering(m, 'paint_orange', 'MEMORIAL STADIUM', (a0, top - 1.9, b - 2.04), (0, -1), height=1.2, depth=0.1, weight=0.2)


def west_block(m):
    """Modern suite block over the west upper deck (2008), plus the press box. Lidar: roof 42.3 over b -58..58, 47.2 over b -22..20, 49 over b -10..5, face at a = -91.7."""
    with m.part('west suites'):
        ax0, ax1 = -91.7, -72.0
        Ybot = Y_ATTIC_W
        m.box('white_smooth', ax0, Ybot, -58.0, ax1, 42.3, 58.0, bevel=0.04)
        m.box('white_smooth', -88.0, 42.3, -22.0, -75.0, 47.2, 20.0, bevel=0.04)
        m.box('white_smooth', -86.0, 47.2, -10.0, -78.0, 49.0, 5.0, bevel=0.04)
        # glazing bands on the outer face (west, toward -a) and the field face (east)
        for face, a in ((-1, ax0), (1, ax1)):
            for (y0_, y1_) in ((35.5, 37.3), (38.2, 40.0), (40.9, 42.0)):
                lo, hi = sorted((a, a + face * 0.06)); m.box('glass', lo, y0_, -57.0, hi, y1_, 57.0)
            for k in (range(36) if m.lod == 0 else []):
                b = -57.0 + k * 114.0 / 35
                lo, hi = sorted((a, a + face * 0.09)); m.box('paint_black', lo, 35.4, b - 0.05, hi, 42.1, b + 0.05)
            for (y0_, y1_) in ((43.0, 46.4),):
                lo, hi = sorted((a + face * 3.5 if False else (-88.0 if face < 0 else -75.0), (-88.0 if face < 0 else -75.0) + face * 0.06))
                m.box('glass', lo, y0_, -21.0, hi, y1_, 19.0)
        # the plain pale block in front, over the colonnade roof (lidar: 27 m wide, 38.5 m high, a -97 .. -93)
        m.box('concrete', -97.4, Y_ENT, -16.0, -93.4, 38.4, 12.0, bevel=0.06)
        m.box('glass', -97.45, 33.0, -13.0, -97.38, 36.5, 9.0)
