"""McFarland Memorial Bell Tower (carillon, South Quad, 2009-10) as a hero landmark, slug `mcfarland`.

Run:  .venv/bin/python tools/hero/union_mcfarland.py [--no-export]
Truth:   footprint (a 7.4 m square standing on its corner), position, ground and the roof apex (lidar 53.6 m) come from the data (core_outlines.json via Site).
Architecture from public photographs (tools/hero/union.md, photographs of the tower seen along the diagonal, from the side and close up):
  * two solid brick piers, one at each of two opposite corners, a triangle in plan; between them a vertical U slot with a rounded bottom, cut straight through
    the tower along the other diagonal.  Its walls and the scooped bottom are pale limestone, a narrow dark seam runs on down to the ground.
  * round-headed recesses at the foot of the faces (depth not known: drawn as one metre deep pockets with a dark back).
  * steel walkways across the slot: a railed one just under the pier tops and two plain cross-beams lower (read in a slot-view photograph, heights scaled from it); no others drawn.
  * exposed dark steel belfry: double corner posts, six deep trays, side bracing, five tiers of bronze bells (large, small, large, small, large)
    and the great bell hanging lowest in the slot.
  * steep truncated hip roof of dark standing-seam metal, deep fascia, flat top about half the eave width.
Not confirmed (kept plain): the interior core and stairs, the exact bell count per tier.
Proportions measured on a photograph taken along the slot diagonal (40 px per metre) and scaled to the lidar height.
"""
import sys, os, math, json
sys.path.insert(0, os.path.dirname(__file__))
from kit import *

SITE = Site('McFarland Memorial Bell Tower')
AX, AZ = SITE.anchor
HT = 53.6                           # lidar roof apex above Site.y
S = 7.4; H = S / 2                  # side of the square, half side
BRICK, LIME = 'brick_mcf', 'limestone_beige'
YAW = 45.0                          # square stands on its corner
from live_ground import ground
FB = round(float(np.mean([ground(AX + dx, AZ + dz) for dx in (-6, 0, 6) for dz in (-6, 0, 6)])) - SITE.y, 2)      # paving level: the live ground round the tower
YB = FB - 0.8                           # foot, sunk
Y_UB = 18.0                         # bottom of the U slot (seam below it)
RV = 4.4                            # rise of the rounded slot bottom
A_SEAM, A_SLOT = 0.45, 2.55          # half width of the seam and of the slot (across the diagonal)
Y_PIER = 36.8                       # top of the piers
Y_EAVE = 48.4                       # roof eave
R2 = math.sqrt(2.0)
TRAYS = [37.0, 39.4, 40.6, 43.3, 44.7, 46.9]            # underside heights of the steel trays (from the photograph)
CX = 3.0                            # half side of the steel frame
ROOF_OVER, ROOF_RUN = 0.35, 1.5     # roof eave overhang and horizontal run of the slope (inset of the flat top, measured from the overhang edge)
# roof_hip drops its tip below the wall line by overhang * slope, so the flat top lands at Y_EAVE + rise * (1 - overhang / run). Choose the rise so that top = HT (lidar apex);
# with the old rise (HT - Y_EAVE) the flat top stopped 1.2 m under the lidar apex and the seam beams, placed for HT, stood 1.2 m clear of the roof (rods above the top).
ROOF_RISE = (HT - Y_EAVE) / (1 - ROOF_OVER / ROOF_RUN)
ROOF_PROFILE = [(0, 0), (ROOF_RUN, ROOF_RISE)]

def a_of(y):
    """Half width of the slot at height y (the pier faces stand at |u| = a)."""
    if y <= Y_UB: return A_SEAM
    if y > Y_PIER - 1.6: return A_SLOT + 1.2 * math.sqrt(max(0, 1 - ((Y_PIER - y) / 1.6) ** 2))      # the pier tops are scooped out toward the slot (three photographs)
    if y >= Y_UB + RV: return A_SLOT
    t = (Y_UB + RV - y) / RV; return A_SEAM + (A_SLOT - A_SEAM) * math.sqrt(max(0.0, 1 - t * t))

def ys_scoop(n):
    return [Y_UB + RV * (1 - math.cos(math.pi / 2 * i / n)) for i in range(n + 1)]

def arch_outline(sc=2.9, aw=2.7, spring=6.6, crown=8.4, n=12):
    pts = [(sc - aw / 2, 0.0), (sc + aw / 2, 0.0), (sc + aw / 2, spring)]
    pts += [(sc + (aw / 2) * math.cos(t), spring + (crown - spring) * math.sin(t)) for t in np.linspace(0, math.pi, n)[1:-1]]
    pts.append((sc - aw / 2, spring)); return pts

def build_piers(m, nscoop=22, arches=True):
    """Two triangular solid piers (plan: the square cut by a diagonal band), outer faces brick, slot faces limestone, limestone coping."""
    scoop = ys_scoop(nscoop); ylev = [YB, Y_UB] + scoop[1:] + [Y_PIER - 1.6 + 1.6 * (1 - math.cos(math.pi / 2 * i / (nscoop // 2))) for i in range(nscoop // 2 + 1)]
    with m.at((0, 0, 0), YAW):
        for sg in (1, -1):
            def Cc(): return (sg * H, sg * H)
            def P1(y): a = a_of(y); return (sg * H, sg * (a * R2 - H))
            def P2(y): a = a_of(y); return (sg * (a * R2 - H), sg * H)
            def V(pt, y): return (pt[0], y, pt[1])
            cen = (sg * (H - 1.2), 14.0, sg * (H - 1.2))
            with m.part('piers'):
                # outer faces: s from the corner to the slot edge, depth d inward; face A is the x face, face B the z face
                def face_pt(face, s, d, y):
                    return (sg * (H - d), y, sg * (H - s)) if face == 'A' else (sg * (H - s), y, sg * (H - d))
                nrm = {'A': (sg, 0, 0), 'B': (0, 0, sg)}
                def s_end(y): return 2 * H - a_of(y) * R2
                for face in ('A', 'B'):
                    outline = [(0.0, YB), (s_end(YB), YB)] + [(s_end(y), y) for y in ylev[1:]] + [(0.0, Y_PIER)]
                    pts = [face_pt(face, s, 0.0, y) for s, y in outline]
                    holes = []
                    if arches:
                        ar = [(s, y + FB) for s, y in arch_outline()]; holes = [[face_pt(face, s, 0.0, y) for s, y in ar][::-1]]
                    m.poly(BRICK, pts, holes=holes, normal=nrm[face])
                    if arches:                                              # reveal of the arch through the 0.6 m face wall; the passage behind it is open (photographs: one looks through)
                        k = len(ar); dep = 0.6
                        for j in range(k):
                            (s0, y0), (s1, y1) = ar[j], ar[(j + 1) % k]
                            if abs(y0 - FB) < 1e-6 and abs(y1 - FB) < 1e-6: continue
                            quad = [face_pt(face, s0, 0, y0), face_pt(face, s1, 0, y1), face_pt(face, s1, dep, y1), face_pt(face, s0, dep, y0)]
                            ctr = face_pt(face, sum(p[0] for p in ar) / k, dep / 2, sum(p[1] for p in ar) / k)
                            m.poly(BRICK, quad, normal=np.array(ctr) - np.mean(quad, 0))
                        top = ar[2:]; half = len(top) // 2; YC = FB + 8.4; c_ = [-c for c in nrm[face]]                                       # inner side of the face wall above the arch
                        m.poly(BRICK, [face_pt(face, s, dep, y) for s, y in [(top[0][0], YC)] + top[:half + 1]], normal=c_)
                        m.poly(BRICK, [face_pt(face, s, dep, y) for s, y in [(top[-1][0], YC)] + top[half:][::-1]], normal=c_)
                        if m.lod == 0:                                       # two rings of brick on edge round the arch, limestone impost blocks
                            for rr, slot_, pr in ((0.0, BRICK, 0.035), (0.24, BRICK, 0.02)):
                                for i in range(2, k - 1):
                                    (s0, y0), (s1, y1) = ar[i], ar[i + 1]; e = lambda s, y, q: (2.9 + (s - 2.9) * (1 + q / 1.35), FB + 6.6 + (y - FB - 6.6) * (1 + q / 1.8))
                                    q0, q1, q2, q3 = e(s0, y0, rr + .01), e(s1, y1, rr + .01), e(s1, y1, rr + .23), e(s0, y0, rr + .23)
                                    m.poly(slot_, [face_pt(face, a_, -pr, b_) for a_, b_ in (q0, q1, q2, q3)], normal=nrm[face]); m.poly(slot_, [face_pt(face, q2[0], -pr, q2[1]), face_pt(face, q3[0], -pr, q3[1]), face_pt(face, q3[0], 0, q3[1]), face_pt(face, q2[0], 0, q2[1])], out_of=face_pt(face, 2.9, 0, FB + 6.6))
                if arches:                                                  # the open room behind the two arches: corner pillar, back wall along the seam, ceiling
                    A_, B_, G_ = 1.55, 4.25, 1.95; Q = lambda s, d: (sg * (H - d), sg * (H - s)); mid_ = np.array([sg * (H - 2.6), 4, sg * (H - 2.6)])
                    for (s0, d0), (s1, d1) in (((A_, .6), (A_, A_)), ((A_, A_), (.6, A_)), ((B_, .6), (B_, G_)), ((B_, G_), (G_, B_)), ((G_, B_), (.6, B_))):
                        p0, p1 = Q(s0, d0), Q(s1, d1); q = [V(p0, FB), V(p1, FB), V(p1, FB + 8.4), V(p0, FB + 8.4)]; m.poly(BRICK, q, normal=mid_ * (1, 0, 1) - np.mean(q, 0) * (1, 0, 1) if (s0, d0) != (A_, .6) and (s1, d1) != (.6, A_) else (np.array((0, 0, -sg)) if (s0, d0) == (A_, .6) else np.array((-sg, 0, 0))))
                    m.poly('concrete', [V(Q(s, d), FB + 8.4) for s, d in ((A_, .6), (B_, .6), (B_, G_), (G_, B_), (.6, B_), (.6, A_), (A_, A_))], normal=(0, -1, 0))
                # limestone dressing 0.4 m wide along the slot edge of the outer faces (photographs: cream band following the U)
                for face in ('A', 'B'):
                    for i in range(1, len(ylev) - 1):
                        y0, y1 = ylev[i], ylev[i + 1]
                        if y1 - y0 < 1e-6: continue
                        quad = [face_pt(face, s_end(y0) - 0.4, -0.03, y0), face_pt(face, s_end(y0), -0.03, y0), face_pt(face, s_end(y1), -0.03, y1), face_pt(face, s_end(y1) - 0.4, -0.03, y1)]
                        m.poly(LIME, quad, normal=nrm[face])
                # cut faces: strips along the seam (brick) and the slot (limestone)
                toward_slot = (-sg / R2, 0, -sg / R2)
                for i in range(len(ylev) - 1):
                    y0, y1 = ylev[i], ylev[i + 1]
                    if y1 - y0 < 1e-6: continue
                    a0, a1 = a_of(y0), a_of(y1)
                    nu, ny = -(y1 - y0), (a1 - a0)                     # (u, y) normal: toward the slot and up
                    nv = np.array([toward_slot[0] * -nu, ny, toward_slot[2] * -nu]) if True else None
                    nv = np.array([sg * (-1) / R2 * abs(nu), ny, sg * (-1) / R2 * abs(nu)])
                    slot = BRICK if y1 <= Y_UB + 1e-6 else LIME
                    m.poly(slot, [V(P1(y0), y0), V(P2(y0), y0), V(P2(y1), y1), V(P1(y1), y1)], normal=nv)
                    if y1 > Y_UB + 1e-6 and y0 >= Y_UB - 1e-6 and y1 < Y_PIER - 1e-6 and False: pass
                # bottom and top caps, coping
                m.poly(BRICK, [V(Cc(), YB), V(P1(YB), YB), V(P2(YB), YB)], normal=(0, -1, 0))
                ring = [Cc(), P1(Y_PIER), P2(Y_PIER)]
                m.poly(LIME, [V(q, Y_PIER) for q in ring], normal=(0, 1, 0))
                cop = offset_ring(np.array(ccw(ring)), 0.1)
                m.prism(LIME, cop, Y_PIER - 0.05, Y_PIER + 0.3, cap_bottom=False)

def bell_model(lod, r, h):
    """One bronze bell (lip flare, sound bow, waist, shoulder, crown) with a dark headstock beam: a separate readable shape."""
    b = Model('bell', lod=lod); n = b.q(14)
    b.lathe('bell_bronze', [(r * 1.0, 0.0), (r * 1.0, 0.05 * h), (r * 0.9, 0.09 * h), (r * 0.78, 0.2 * h), (r * 0.62, 0.42 * h), (r * 0.55, 0.62 * h), (r * 0.5, 0.8 * h), (r * 0.38, 0.93 * h), (r * 0.2, 1.0 * h), (0.0, 1.0 * h)], segs=n)
    b.box('paint_black', -r * 0.12, h - 0.02, -r * 0.55, r * 0.12, h + 0.12, r * 0.55)                    # headstock
    return b

PX, PXO, PZ = 3.0, 4.2, 1.9                      # belfry posts: four at (+-3.0, +-1.9), one over each pier corner at (+-4.2, 0): a hexagon in plan
EX, EXO, EZ, RX = 3.35, 4.85, 2.4, 2.6            # eave corners and half length of the ridge
HEX = [(-PXO, 0), (-PX, -PZ), (PX, -PZ), (PXO, 0), (PX, PZ), (-PX, PZ)]

def roof(m, seams=True):
    """Ridge roof over the hexagon (photographs along the slot, from the north-west and north-east): two trapezoids and four triangles, standing seams, deep dark fascia."""
    E = [(-EXO, 0), (-EX, -EZ), (EX, -EZ), (EXO, 0), (EX, EZ), (-EX, EZ)]; y0, y1 = Y_EAVE, HT - .05; R0, R1 = (-RX, y1, 0), (RX, y1, 0); e = [(x, y0, z) for x, z in E]
    faces = [[e[1], e[2], R1, R0], [e[4], e[5], R0, R1], [e[0], e[1], R0], [e[2], e[3], R1], [e[3], e[4], R1], [e[5], e[0], R0]]
    with m.open_ok():
        for f in faces: m.poly('steel', f, normal=(0, 1, 0))
    m.prism('paint_black', E, y0 - .42, y0 - .005, cap_top=True); m.prism('paint_black', offset_ring(np.array(ccw(E)), .1), y0 - .1, y0 + .02)
    m.beam('steel', (-RX - .05, y1, 0), (RX + .05, y1, 0), .16, .1)
    if not seams: return
    for f in faces:
        f = np.array(f); a, b = f[0], f[1]; t = unit(b - a); L = float(np.linalg.norm(b - a)); n = unit(np.cross(b - a, f[2] - a)); n = n if n[1] > 0 else -n; up = unit(np.cross(n, t)); up = up if up[1] > 0 else -up
        loc = [(float((p - a) @ t), float((p - a) @ up)) for p in f]
        for u in np.arange(L / 2 % .42 + .01, L, .42):                      # seam from the eave to where the face ends
            hits = [v0 + (v1 - v0) * (u - u0) / (u1 - u0) for (u0, v0), (u1, v1) in zip(loc[1:], loc[2:] + loc[:1]) if min(u0, u1) <= u <= max(u0, u1) and abs(u1 - u0) > 1e-6]
            if hits and max(hits) > .3: m.beam('steel', a + t * u + n * .03, a + t * u + up * (max(hits) - .05) + n * .03, .045, .06, up=n)
    for i in range(6): m.beam('steel', e[i], R0 if i in (0, 1, 5) else R1, .1, .08)

def steel_belfry(m):
    """Open black steel frame between six posts that stand on the piers, six trays, ladders on the four slanting sides, 48 bells: three tiers of five big ones, two of seven small ones
    in front and behind, one on each slanting side, the great bell lowest in the slot. Read off three photographs (along the slot, from the north-west, from the north-east)."""
    K = 'paint_black'; near = m.lod == 0
    with m.at((0, 0, 0), YAW + 135), m.part('belfry'):
        ytop = Y_EAVE - .3; y0 = Y_PIER - 1.55
        for x, z in HEX:
            m.box(K, x - .13, y0, z - .13, x + .13, ytop, z + .13)
            for y in TRAYS + [ytop - .5]:
                m.box(K, x - .2, y - .12, z - .2, x + .2, y + .42, z + .2, bevel=.03 if near else 0)
                if near: m.box(K, x - .24, y + .1, z - .24, x + .24, y + .18, z + .24)
        for y in TRAYS + [ytop - .15]:
            for z in (-PZ, PZ): m.box(K, -PX, y, z - .11, PX, y + .3, z + .11)
            m.box(K, -PX, y + .04, -.9, PX, y + .1, .9)                                  # service deck, narrow: the sky shows on both sides
            for x in np.linspace(-PX, PX, 7)[1:-1]: m.box(K, x - .05, y + .1, -PZ, x + .05, y + .24, PZ)
            for i, j in ((0, 1), (2, 3), (3, 4), (5, 0)): (ax, az), (bx, bz) = HEX[i], HEX[j]; m.beam(K, (ax, y + .15, az), (bx, y + .15, bz), .16, .26)
        lv = TRAYS + [ytop - .15]
        for i, j in ((0, 1), (2, 3), (3, 4), (5, 0)):                                      # ladders: rungs and one diagonal in every panel
            (ax, az), (bx, bz) = HEX[i], HEX[j]
            for k in range(len(lv) - 1):
                a, b = lv[k] + .15, lv[k + 1] + .15; m.beam(K, (ax, a, az), (bx, b, bz), .08) if (k + i) % 2 else m.beam(K, (bx, a, bz), (ax, b, az), .08)
                for q in range(1, max(1, round((b - a) / .8))): y = a + (b - a) * q / round((b - a) / .8); m.beam(K, (ax, y, az), (bx, y, bz), .07)
        big = [[.27, .4, .57, .42, .28], [.3, .44, .64, .47, .3], [.3, .43, .62, .46, .3]]; cache = {}
        def bell(r, x, y, z):
            if r not in cache: cache[r] = bell_model(m.lod, r, 1.55 * r)
            m.add(cache[r], at=(x, y - 1.55 * r - .1, z)); m.beam(K, (x, y - .1, z), (x, y + .06, z), .05) if near else None
        for (ty, rr) in zip((ytop - .15, TRAYS[4], TRAYS[2]), big):
            for x, r in zip((-2.3, -1.25, 0, 1.25, 2.3), rr): bell(r, x, ty, 0)
        for ty in (TRAYS[5], TRAYS[3]):
            for z in (-1.45, 1.45): m.box(K, -PX, ty - .1, z - .04, PX, ty + .02, z + .04); [m.box(K, x_ - .04, ty - .02, min(z, np.sign(z) * PZ), x_ + .04, ty + .1, max(z, np.sign(z) * PZ)) for x_ in (-PX + .1, PX - .1)]
            for i in range(7):
                for z in (-1.45, 1.45): bell(.12 + .015 * abs(i - 3), (i - 3) * .82, ty, z)
        for i, j in ((0, 1), (2, 3), (3, 4), (5, 0)): bell(.24, (HEX[i][0] + HEX[j][0]) / 2, TRAYS[4], (HEX[i][1] + HEX[j][1]) / 2)
        bell(.66, 0, TRAYS[0], 0); roof(m, near)

def landings(m):
    """Steel walkways across the slot. Photographs (taken along the slot) show a railed walkway just under the piers' tops and two plain dark
    cross-beams lower in the slot; nothing else is confirmed, so only those three are drawn and only the top one has rails."""
    with m.at((0, 0, 0), YAW), m.part('landings'):
        for y, rail in ((32.8, True), (27.4, False), (23.3, False)):
            with m.at((0, y, 0), 45):
                u = A_SLOT + 0.05
                m.box('paint_black', -1.4, 0.0, -u, 1.4, 0.18, u)
                if not rail: continue
                for sx in (-1, 1):
                    for z in np.linspace(-u + 0.1, u - 0.1, 6): m.box('paint_black', sx * 1.4 - 0.03, 0.18, z - 0.03, sx * 1.4 + 0.03, 1.1, z + 0.03)
                    for yy in (0.4, 0.65, 0.9, 1.1): m.box('paint_black', sx * 1.4 - 0.025, 0.18 + yy - 0.18, -u + 0.1, sx * 1.4 + 0.025, 0.18 + yy - 0.14, u - 0.1)

def apron(m):
    with m.part('base'):
        m.box('paver', -6.0, FB - 0.6, -6.0, 6.0, FB + 0.06, 6.0, bevel=0.03)

def assemble(lod=0, seed=5):
    m = Model('mcfarland', lod=lod, seed=seed)
    build_piers(m); steel_belfry(m); landings(m); apron(m)
    return m

def build_far():
    """Far level by hand: the same piers (coarse), six trays with bell strips, the roof."""
    f = Model('mcfarland-far', lod=2, seed=5)
    build_piers(f, nscoop=7, arches=False)
    with f.at((0, 0, 0), YAW + 135), f.part('belfry'):
        for x, z in HEX: f.box('paint_black', x - .17, Y_PIER, z - .17, x + .17, Y_EAVE - .3, z + .17)
        for y in TRAYS + [Y_EAVE - .45]: [f.box('paint_black', -PX, y, z - .14, PX, y + .34, z + .14) for z in (-PZ, PZ)]
        for y in (Y_EAVE - .45, TRAYS[4], TRAYS[2]): f.box('bell_bronze', -.55, y - 1.1, -.5, .55, y - .1, .5); [f.box('bell_bronze', x - .4, y - .8, -.35, x + .4, y - .1, .35) for x in (-1.25, 1.25)]
        f.box('bell_bronze', -.6, TRAYS[0] - 1.1, -.6, .6, TRAYS[0] - .1, .6); roof(f, False)
    f.box('paver', -6.0, FB - 0.6, -6.0, 6.0, FB + 0.06, 6.0)
    bake_ao(f, strength=0.35, max_edge=14.0)
    return f

def write_json():
    p = os.path.join(OUTDIR, 'mcfarland.json'); d = json.load(open(p)) if os.path.exists(p) else dict(SITE.info(), model='mcfarland.bin')
    d.update(skip=['McFarland Memorial Bell Tower', 'McFarland Carillon Bell Tower', 'McFarland Carillon'], lod=[110, 360, 3500])
    d['hide'] = dict(d.get('hide', {}), names=['McFarland Memorial Bell Tower'])
    d['flood'] = [dict(pos=[0, 1.0, 13.0], aim=[0, 18.0, 0], power=1.6, cone=22)]
    json.dump(d, open(p, 'w'), indent=1)

if __name__ == '__main__':
    m = assemble()
    print('tris', m.tris()); check(m); print(preview(m, 'mcfarland', views=((45, 12), (135, 12), (200, 30), (0, 60))))
    if '--no-export' not in sys.argv:
        lv = levels(m, far=build_far()); export('mcfarland', lv, info=SITE.info()); write_json()
        import subprocess; subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__), 'build_index.py')], check=True)
