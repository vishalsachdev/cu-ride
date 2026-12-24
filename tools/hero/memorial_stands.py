"""Memorial Stadium: the seating (lower U-shaped bowl, upper decks east and west, north bleachers, south horseshoe), fascias, ribbon boards.
Measured from lidar (see memorial.md): lower tier rises 9.2 m over 26 m (0.35), upper tier 17 m over 27 m (0.63), horseshoe 3.4 -> 11.6 m over 22 m,
north bleachers 3.8 -> 19.3 m over 30 m. Rows, aisles and seat backs are real geometry; the benches themselves are not modelled one by one."""
from memorial_common import *

LF = 38.5          # front edge of the lower tier (a), the field pit is a -38.5 .. 38.5
RISE_L, DEPTH_L, ROWS_L = 0.29, 0.85, 32
B_N = -66.0        # north end of the east and west lower tiers


def sstep(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)


def build_tier(m, C, Y, flags, tread='concrete', aisle=LIME, riser='concrete', base=-0.3, seats=True, seed=0, seat_h=0.44):
  with m.open_ok():
    """Rows of treads and risers. C: R+1 curves (K,2) in (a,b); Y: R arrays (K,) tread heights (row i between C[i] and C[i+1]); flags: K-1 booleans, True = aisle segment."""
    R = len(C) - 1; K = len(C[0]); A = {k: Acc() for k in ('t', 'a', 'r', 's', 'v')}; rng_ = np.random.default_rng(seed)
    sec = np.cumsum(np.r_[0, [1 if (flags[k - 1] and not flags[k]) else 0 for k in range(1, K - 1)]])    # section index per segment
    for i in range(R):
        y = Y[i]; y_prev = Y[i - 1] if i else np.full(K, base)
        for k in range(K - 1):
            p0, p1, q0, q1 = C[i][k], C[i][k + 1], C[i + 1][k], C[i + 1][k + 1]
            if np.linalg.norm(p1 - p0) < 1e-4 and np.linalg.norm(q1 - q0) < 1e-4: continue
            tgt = A['a'] if flags[k] else A['t']
            tgt.quad((p0[0], y[k], p0[1]), (p1[0], y[k + 1], p1[1]), (q1[0], y[k + 1], q1[1]), (q0[0], y[k], q0[1]), (0, 1, 0))
            if np.linalg.norm(p1 - p0) > 1e-4:   # riser at C[i] from the previous tread up to this one, facing the field
                dirv = np.array([(p0 - q0)[0], 0, (p0 - q0)[1]]) + np.array([(p1 - q1)[0], 0, (p1 - q1)[1]])
                A['r'].quad((p0[0], y_prev[k], p0[1]), (p1[0], y_prev[k + 1], p1[1]), (p1[0], y[k + 1], p1[1]), (p0[0], y[k], p0[1]), dirv)
            if seats and not flags[k] and i % 1 == 0 and i < R - 1 and np.linalg.norm(p1 - p0) > 0.3:
                blk = (i // 3 + sec[k] * 5 + seed) % 7
                if blk in (0, 2, 3, 5):                   # patches of seat backs in the red plastic, benches elsewhere
                    off0 = 0.55; f = lambda p, q: p + (q - p) * off0 / max(np.linalg.norm(q - p), 1e-6)
                    s0, s1 = C[i + 1][k] + (C[i][k] - C[i + 1][k]) * 0.30, C[i + 1][k + 1] + (C[i][k + 1] - C[i + 1][k + 1]) * 0.30
                    s0, s1 = np.asarray(s0), np.asarray(s1); yy0, yy1 = y[k], y[k + 1]
                    inw = np.array([(C[i][k] - C[i + 1][k])[0], 0, (C[i][k] - C[i + 1][k])[1]])
                    A['s'].quad((s0[0], yy0 + 0.04, s0[1]), (s1[0], yy1 + 0.04, s1[1]), (s1[0], yy1 + seat_h, s1[1]), (s0[0], yy0 + seat_h, s0[1]), inw)
                    t0, t1 = s0 + (C[i + 1][k] - s0) * 0.0, s1
                    d0 = (C[i + 1][k] - C[i][k]); d0 = d0 / max(np.linalg.norm(d0), 1e-6) * 0.09; d1 = (C[i + 1][k + 1] - C[i][k + 1]); d1 = d1 / max(np.linalg.norm(d1), 1e-6) * 0.09
                    A['s'].quad((s0[0], yy0 + seat_h, s0[1]), (s1[0], yy1 + seat_h, s1[1]), (s1[0] + d1[0], yy1 + seat_h, s1[1] + d1[1]), (s0[0] + d0[0], yy0 + seat_h, s0[1] + d0[1]), (0, 1, 0))
    A['t'].emit(m, tread, 1.0); A['a'].emit(m, aisle, 1.0); A['r'].emit(m, riser, 1.0); A['s'].emit(m, 'paint_orange', 1.0)


def group(C, Y, g):
    """Coarser rake for the lower levels of detail: every g-th row."""
    if g <= 1: return C, Y
    R = len(Y); idx = list(range(0, R, g))
    return [C[i] for i in idx] + [C[R]], [Y[i] for i in idx]


def lod_g(m): return (1, 4, 16)[min(m.lod, 2)]


def profile_wall(m, slot, prof, b, facing, y_base=-0.5, sgn_a=1):
    """Vertical end wall at constant b following a stepped profile [(a, y), ...] (a ascending away from the field); facing = -1 north, +1 south."""
    pts = [(prof[0][0], y_base)] + [tuple(p) for p in prof] + [(prof[-1][0], y_base)]
    P = [(sgn_a * a, y, b) for a, y in pts]
    m.poly(slot, P, normal=(0, 0, facing))


# ------------------------------------------------------------- lower tier: one continuous U (east side, south horseshoe, west side)
def far_seats(i, j):
    if j % 2: return 'white_smooth'
    # Group the orange seat backs as in build_tier, with runs of
    # concrete benches in between instead of a continuous orange ring.
    if i%2 and (i//2 + 5*(j//2)) % 7 in (0, 2, 3, 5): return 'paint_orange'
    return 'concrete' if i%2==0 else 'steel'


def far_rows(m, rows, aisles, point, count):
    """Join blocks of seats on the measured rake, leaving pale aisle runs.
    Share each boundary instead of floating decals above a single slab."""
    edges = [rows[0]] + [x for a in aisles for x in (a - .8, a + .8)] + [rows[1]]
    for i in range(count):
        for j, (s, e) in enumerate(zip(edges, edges[1:])):
            slot = far_seats(i,j)
            m.poly(slot, [point(s, i/count), point(e, i/count), point(e, (i+1)/count), point(s, (i+1)/count)], normal=(0, 1, 0))


def far_lower(m, aisles, arc_aisles):
    # Same U as lower_tier. End the straight bays where the horseshoe
    # starts, so that no extra rows fold back over the curved part.
    def dims(u):
        d = u * ROWS_L * DEPTH_L
        return LF + d, 56 + d * 26 / 28, 28 - 3 * d / 28, .25 + u * ROWS_L * RISE_L

    def front(p, q, n):
        m.poly(BRICK, [(p[0],-.3,p[2]), p, q, (q[0],-.3,q[2])], normal=n)

    for sign in (-1, 1):
        def side(b, u):
            a, end, _, h = dims(u)
            return (sign*a, h + 1.2*sstep((b-30)/(end-30)), b)
        far_rows(m, (B_N, 56), [a for a in aisles if a < 56], side, 7)
        for b, e in ((B_N,30),(30,38),(38,46),(46,56)):
            front(side(b,0), side(e,0), (-sign,0,0))
        for i in range(7):
            u, v = i/7, (i+1)/7
            pts = [side(56, u), side(dims(u)[1], u), side(dims(v)[1], v), side(56, v)]
            m.poly('paint_orange' if i%2 else 'concrete', pts[1:] if not i else pts, normal=(0, 1, 0))
        m.poly(BRICK, [(sign*LF, -.5, B_N), side(B_N, 0), side(B_N, 1), (sign*dims(1)[0], -.5, B_N)], normal=(0, 0, -1))
    def curve(theta, u):
        a, b, z, h = dims(u)
        t = math.radians(theta)
        return a*math.cos(t), h+1.2+2*math.sin(t), b+z*math.sin(t)
    angles = [0] + [x for a in arc_aisles for x in (a-2.2, a+2.2)] + [180]
    for j, (s, e) in enumerate(zip(angles, angles[1:])):
        front(curve(s,0), curve(e,0), (0,0,-1))
        for i in range(7):
            slot = far_seats(i,j)
            m.poly(slot, [curve(s,i/7),curve(e,i/7),curve(e,(i+1)/7),curve(s,(i+1)/7)], normal=(0,1,0))


def lower_tier(m):
    with m.part('lower tier'):
        D = DEPTH_L * ROWS_L
        EB = [B_N]
        aisles_b = [-54.0, -39.0, -24.0, -9.0, 6.0, 21.0, 36.0, 51.0, 66.0]
        for c in aisles_b: EB += [c - 0.8, c + 0.8]
        EB += [x for x in np.arange(-60, 84, 6.0) if all(abs(x - c) > 3 for c in aisles_b)] + [84.0]
        EB = sorted(set(round(float(x), 3) for x in EB if x >= B_N))
        th_aisles = [28, 56, 90, 124, 152]
        TH = sorted(set([0.0, 180.0] + [t for a in th_aisles for t in (a - 2.2, a + 2.2)] + [x for x in np.arange(8, 180, 10.0) if all(abs(x - a) > 6 for a in th_aisles)]))
        east = [('e', b) for b in EB]; arc = [('t', t) for t in TH]; west = [('w', b) for b in reversed(EB)]
        stations = east + arc + west
        flags = []
        for k in range(len(stations) - 1):
            (ka, va), (kb, vb) = stations[k], stations[k + 1]
            if ka == 'e' and kb == 'e': mid = (va + vb) / 2; flags.append(any(abs(mid - c) < 0.9 for c in aisles_b))
            elif ka == 'w' and kb == 'w': mid = (va + vb) / 2; flags.append(any(abs(mid - c) < 0.9 for c in aisles_b))
            elif ka == 't' and kb == 't': mid = (va + vb) / 2; flags.append(any(abs(mid - c) < 2.5 for c in th_aisles))
            else: flags.append(False)
        C, Y = [], []
        for i in range(ROWS_L + 1):
            d = i * DEPTH_L; rx = LF + d; rz = 28.0 - 3 * d / 28.0; cb = 56.0 + d * 26.0 / 28.0; P = []; O = []
            for kind, v in stations:
                if kind in ('e', 'w'):
                    b = float(np.clip(v, B_N, cb)); a = rx if kind == 'e' else -rx; P.append((a, b)); O.append(1.2 * sstep((b - 30) / max(cb - 30, 1)))
                else:
                    t = math.radians(v); P.append((rx * math.cos(t), cb + rz * math.sin(t))); O.append(1.2 + 2.0 * math.sin(t))
            C.append(np.array(P)); Y.append(np.array(O))
        Yrows = [0.25 + RISE_L * i + Y[i] for i in range(ROWS_L)]
        # curves for the rows are C[i] (tread i spans C[i] -> C[i+1])
        if m.lod >= 2:
            far_lower(m, aisles_b, th_aisles)
            return C, Yrows
        Cg, Yg = group(C, Yrows, lod_g(m)); build_tier(m, Cg, Yg, flags, base=-0.3, seats=m.lod == 0)
        # front wall at the field edge (dark brick) following the first curve, facing the field
        c0 = C[0]
        for k in range(len(c0) - 1):
            p0, p1 = c0[k], c0[k + 1]
            if np.linalg.norm(p1 - p0) < 0.05: continue
            w = np.array([(p0 - C[1][k])[0], 0, (p0 - C[1][k])[1]])
            m.poly(BRICK, [(p0[0], -0.3, p0[1]), (p1[0], -0.3, p1[1]), (p1[0], max(Yrows[0][k + 1] - 0.02, 0.5), p1[1]), (p0[0], max(Yrows[0][k] - 0.02, 0.5), p0[1])], normal=w)
        # north ends of the straight tiers: brick cheek walls following the step profile
        for sgn in (1, -1):
            prof = [(LF + DEPTH_L * i, Yrows[i][0 if sgn > 0 else len(stations) - 1]) for i in range(ROWS_L)]
            P = []
            for i in range(ROWS_L): P += [(LF + DEPTH_L * i, float(Yrows[i][0])), (LF + DEPTH_L * (i + 1), float(Yrows[i][0]))]
            pts = [(LF, -0.5)] + P + [(LF + D, -0.5)]
            m.poly(BRICK, [(sgn * a, y, B_N) for a, y in pts], normal=(0, 0, -1))
    return C, Yrows


# ------------------------------------------------------------- upper decks east and west, fascia with ribbon board, supports
def upper_deck(m, sgn):
    with m.part('upper deck'):
        a0, rows, depth, rise, y0 = 65.2, 33, 0.82, 0.52, 18.0
        aisles = [-50.0, -37.5, -25.0, -12.5, 0.0, 12.5, 25.0, 37.5, 50.0]
        BS = sorted(set([-CB, CB] + [c + s for c in aisles for s in (-0.8, 0.8)] + [x for x in np.arange(-60, 62, 6.0) if all(abs(x - c) > 3 for c in aisles)]))
        flags = [any(abs((BS[k] + BS[k + 1]) / 2 - c) < 0.9 for c in aisles) for k in range(len(BS) - 1)]
        C = [np.array([(sgn * (a0 + depth * i), b) for b in BS]) for i in range(rows + 1)]
        Y = [np.full(len(BS), y0 + rise * i) for i in range(rows)]
        if m.lod >= 2:
            yt = y0 + rise * rows; a1 = a0 + depth * rows
            far_rows(m, (-CB, CB), aisles, lambda b,u: (sgn*(a0+depth*rows*u), y0+rise*rows*u, b), 11)
            # The last tread and dark rail make a continuous crown.
            lo, hi = sorted((sgn*91.1, sgn*a1))
            m.box('white_smooth', lo, 34.45, -CB, hi, 35.16, CB, faces='XYzZ' if sgn>0 else 'xYzZ')
            m.poly(BRICK, [(sgn * a0, 9.0, -CB), (sgn * a0, y0, -CB), (sgn * a1, yt, -CB), (sgn * a1, 9.0, -CB)], normal=(0, 0, -1))
            m.poly(BRICK, [(sgn * a0, 9.0, CB), (sgn * a0, y0, CB), (sgn * a1, yt, CB), (sgn * a1, 9.0, CB)], normal=(0, 0, 1))
        else:
            Cg, Yg = group(C, Y, lod_g(m)); build_tier(m, Cg, Yg, flags, base=9.0, seed=3 if sgn > 0 else 5, seat_h=0.45, seats=m.lod == 0)
        # end walls at b = +-63 following the profile, brick
        prof = []
        for i in range(rows): prof += [(a0 + depth * i, y0 + rise * i), (a0 + depth * (i + 1), y0 + rise * i)]
        for bb, fc in (((-CB, -1), (CB, 1)) if m.lod < 2 else ()):
            profile_wall(m, BRICK, prof, bb, fc, y_base=9.0, sgn_a=sgn)
        # back of the rake: brick wall up to the attic is the attic wall of the colonnade (memorial.py)
        # fascia under the front of the deck: concrete band, black ribbon board, soffit, steel columns every 8.7 m
        af = sgn * (a0 - 0.55)
        for lo_, hi_, slot in ((14.4, 15.2, 'concrete'), (15.2, 16.55, 'paint_black'), (16.55, 18.0, 'concrete')):
            m.box(slot, min(af - 0.0, af + sgn * 0.45), lo_, -CB, max(af - 0.0, af + sgn * 0.45), hi_, CB, faces='xXzZyY' if True else None)
        lo, hi = sorted((sgn * 64.0, sgn * 92.0))
        m.box('interior', lo, 14.2, -CB, hi, 14.4, CB, faces='yY')                               # soffit
        for k in (range(15) if m.lod < 2 else []):
            b = -CB + 4.0 + k * (2 * CB - 8) / 14
            m.box('concrete', sgn * 66.0 - 0.28, 9.0, b - 0.28, sgn * 66.0 + 0.28, 14.4, b + 0.28, bevel=0.03)
        lo, hi = sorted((sgn * 65.6, sgn * 66.0))
        m.box('interior', lo, 9.0, -CB, hi, 14.2, CB, faces='xXzZ')                              # dark concourse behind the columns
        # roof-line rail along the back row
        m.box('paint_black', min(sgn * 91.0, sgn * 91.1), 34.6, -CB, max(sgn * 91.0, sgn * 91.1), 35.2, CB, faces='xXYy')


# ------------------------------------------------------------- north bleachers (steel frame) and its flanks
def north_stand(m):
    with m.part('north stand'):
        rows, depth, rise, y0 = 35, 0.86, 0.44, 3.9
        AA = [-39.5, -39.5 + 1.6]
        aisles = [-30.0, -15.0, 0.0, 15.0, 30.0]
        AS = sorted(set([-39.5, 39.5] + [c + s for c in aisles for s in (-0.8, 0.8)] + [x for x in np.arange(-36, 37, 5.0) if all(abs(x - c) > 2.6 for c in aisles)]))
        flags = [any(abs((AS[k] + AS[k + 1]) / 2 - c) < 0.9 for c in aisles) for k in range(len(AS) - 1)]
        C = [np.array([(a, -67.5 - depth * i) for a in AS]) for i in range(rows + 1)]
        Y = [np.full(len(AS), y0 + rise * i) for i in range(rows)]
        if m.lod < 2: Cg, Yg = group(C, Y, lod_g(m)); build_tier(m, Cg, Yg, flags, base=0.2, seed=9, seat_h=0.45, seats=m.lod == 0)
        else: far_rows(m, (-39.5,39.5), aisles, lambda a,u: (a,y0+rise*rows*u,-67.5-depth*rows*u), 7)
        # side walls: brick cheeks at a = +-39.5
        prof = [(67.5 + depth * i, y0 + rise * i) for i in range(rows)]
        P = []
        for i in range(rows): P += [(-67.5 - depth * i, y0 + rise * i), (-67.5 - depth * (i + 1), y0 + rise * i)]
        for sgn in (1, -1):
            pts = [(-67.5, -2.0)] + P + [(-67.5 - depth * rows, -2.0)] if m.lod < 2 else [(-67.5, -2.0), (-67.5, y0), (-67.5 - depth * rows, y0 + rise * rows), (-67.5 - depth * rows, -2.0)]
            m.poly(BRICK, [(sgn * 39.5, y, b) for b, y in pts], normal=(sgn, 0, 0))
        # North end, rebuilt in round 3 from three sources. (1) The aerial from the south-east over the field (Commons, DJI_0192) shows the north back as a
        # two-storey front: a brick lower storey with two dark stair openings, an open level with slender white columns (paired round the openings) and a
        # deep white fascia slab across the top, pale pylons at both ends. (2) The 2013 photograph of the video board shows the language of the concrete
        # (square piers, deep beams, dark soffit). (3) Lidar: the rake rises to 19.1 m at z 1074, one thin edge to 24.4 m at z 1071..1073 = the fascia.
        # Column positions were read off the aerial (about +-1 m): NOT surveyed. No stairs, grilles or signs are modelled.
        SL = rise / depth
        yn = lambda b: y0 + rise * ((-67.5 - b) / depth)                   # tread height at b
        b_back = -67.5 - depth * rows
        BW0, BW1 = -100.5, -99.2                                           # brick back wall of the lower storey (lidar edge z 1071.5 -> b -100.5)
        YB, YF0, YF1 = 8.5, 18.8, 24.4                                     # top of the brick storey, fascia bottom, fascia top (lidar 24.4)
        BP = -95.0                                                         # back wall of the open level (dark)
        m.box('concrete', -39.5, -1.0, -100.5, 39.5, 0.3, -67.5, faces='Y')                                    # a real floor under the rake, not a void
        m.poly('concrete', [(-39.5, -0.5, -67.5), (39.5, -0.5, -67.5), (39.5, y0, -67.5), (-39.5, y0, -67.5)], normal=(0, 0, 1))   # front wall under the first row
        m.poly('concrete', [(-39.5, yn(-67.5) - 0.5, -67.5), (39.5, yn(-67.5) - 0.5, -67.5), (39.5, yn(b_back) - 0.5, b_back), (-39.5, yn(b_back) - 0.5, b_back)], normal=(0, -1, -SL))   # sloping soffit
        m.poly('concrete', [(-39.5, yn(b_back) - 0.5, b_back), (39.5, yn(b_back) - 0.5, b_back), (39.5, YF0, b_back), (-39.5, YF0, b_back)], normal=(0, 0, 1))   # end of the rake, facing the field side
        # lower storey: brick with two openings (dark recess behind), pale pylons
        segs = [(-39.5, -9.8), (-5.8, 5.8), (9.8, 39.5)]
        for a0, a1 in segs: m.box(BRICK, a0, -3.0, BW0, a1, YB, BW1, faces='xXzZyY')
        for ac in (-7.8, 7.8):
            m.box(BRICK, ac - 2.0, 6.6, BW0, ac + 2.0, YB, BW1)                                                # lintel
            m.poly('interior', [(ac - 2.0, 0.3, -98.9), (ac + 2.0, 0.3, -98.9), (ac + 2.0, 6.6, -98.9), (ac - 2.0, 6.6, -98.9)], normal=(0, 0, -1))
            m.box('concrete', ac - 2.0, 0.0, -99.2, ac + 2.0, 0.35, BW0 - 0.4, faces='Y')                          # threshold slab
        for a0, a1 in ((26.4, 38.8), (-31.8, -26.0)): m.box('concrete', a0, -3.0, BW0 - 0.15, a1, YB, BW1 + 0.2, bevel=0.03)   # pale pylons as in the aerial
        # open level: floor, dark back wall, white columns, end walls
        m.box('concrete', -39.5, YB - 0.5, BW1 - 0.05, 39.5, YB, BP, bevel=0.02)                                    # concourse floor
        m.poly('interior', [(-39.5, YB, BP), (39.5, YB, BP), (39.5, yn(BP) - 0.5, BP), (-39.5, yn(BP) - 0.5, BP)], normal=(0, 0, -1))
        for sg in (-1, 1):
            lo, hi = sorted((sg * 38.5, sg * 39.5)); m.box('concrete', lo, YB, BW0, hi, YF0, BP, bevel=0.02)       # end walls of the open level
            for ac in (5.5, 10.4, 21.5, 26.3):
                if m.lod < 2: m.box('concrete', sg * ac - 0.5, YB, BW0, sg * ac + 0.5, YF0, BW0 + 1.2, bevel=0.03)
        # fascia slab across the top, with a coping
        m.box('concrete', -39.5, YF0, BW0, 39.5, YF1, BW0 + 1.9, bevel=0.04)
        m.box('concrete', -39.8, YF1 - 0.01, BW0 - 0.2, 39.8, YF1 + 0.25, BW0 + 2.1, bevel=0.03)
        m.box('concrete', -39.5, 19.3, BW1 - 0.1, 39.5, 19.7, -99.2 + 0.1)                                        # guard behind the last row
        if m.lod < 2:
            m.box('concrete', -39.5, YF0 - 0.3, BW0 + 1.9, 39.5, YF0 + 0.3, BW1 + 0.2)                            # beam end of the rake
        # the generic low flanks between the north bleachers and the towers: plain deck blocks at the lidar heights
        for sgn in (1, -1):
            lo, hi = sorted((sgn * 39.5, sgn * 66.0))
            m.box(BRICK, lo, -2.0, -100.0 if sgn > 0 else -96.0, hi, 5.8, -66.0, slots={'Y': 'concrete'}, bevel=0.02)      # west: the outline steps back 4 m
            lo, hi = sorted((sgn * 66.0, sgn * 95.4))
            if sgn > 0:
                m.box(BRICK, lo, -2.0, -100.0, hi, 9.0, -85.0, slots={'Y': 'concrete'}, bevel=0.02)
                m.box(LIME, lo - 0.15, 8.7, -100.15, hi + 0.15, 9.0, -84.85, bevel=0.03)
            else:   # north-west corner: no building in the outline and none in the lidar, only a low wall round a yard whose ground rises to 5 m
                for x0, z0, x1, z1 in ((lo, -98.0, hi, -97.6), (lo, -97.6, lo + .4, -82.0)):
                    if m.lod == 2: m.box(BRICK, x0, -2.0, z0, x1, 4.35, z1, slots={'Y': 'concrete'}); continue
                    m.box(BRICK, x0, -2.0, z0, x1, 4.2, z1, bevel=0.02); m.box('concrete', x0 - .05, 4.2, z0 - .05, x1 + .05, 4.35, z1 + .05, bevel=0.02)


# ------------------------------------------------------------- south horseshoe outer wall (brick, coping), plain: the references show nothing on it
def south_wall(m):
    with m.part('south wall'):
        rx, rz, cb = 66.5, 25.0, 82.0
        th = np.radians(np.linspace(180, 0, (37, 13, 7)[min(m.lod, 2)]))                 # west -> east through the south: outside on the right of travel
        P = np.stack([rx * np.cos(th), cb + rz * np.sin(th)], 1)
        for p0, p1 in zip(P[:-1], P[1:]): m.wall(BRICK, p0, p1, -2.0, 12.6, 0.9, back_slot='interior', top=False)
        m.sweep(LIME, [(0, 0), (0.3, 0), (0.3, 0.14), (0.14, 0.34), (0.14, 0.52), (0, 0.52)], P, y=12.45)
        m.sweep(LIME, rect_section(0.0, 0.12, 0.0, 1.0), P, y=G_S - 0.0)
        # inside rail on the top
        Q = np.stack([(rx - 0.9) * np.cos(th), cb + (rz - 0.9) * np.sin(th)], 1)
        m.sweep('paint_black', rect_section(-0.04, 0.04, 0.0, 1.0), Q, y=13.0 - 0.0) if False else None
