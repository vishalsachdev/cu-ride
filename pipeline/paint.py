"""Road paint, bike infrastructure, parking lines, signs and bike-rack records, all from OSM tags.

Frame: x east, z south. Offsets are in metres to the RIGHT of a way's direction (shapely offset_curve(+r) is the
right-hand side in this mirrored frame: an eastbound line moves toward +z = south). Colour classes written to the
tile: 0 white, 1 yellow, 2 crosswalk white, 3 green (unused, no source), 4 blue (accessible bay), 5 buffer hatch white.
Symbol types (atlas order in src/systems/bikeinfra.ts; 9 = narrow bike lane stencil for protected lanes): 0 bike lane stencil, 1 sharrow, 2 straight arrow, 3 left,
4 right, 5 left+straight, 6 straight+right, 7 accessible, 8 bike only.
"""
import math, json, collections, re
import facts_crossings, facts_rules
import numpy as np, shapely, shapely.prepared
from shapely import LineString, Point, Polygon, box, STRtree
from shapely.ops import unary_union, substring

KERB = 0.12


def num(s, d=None):
    try: return float(str(s).split(';')[0].replace('m', '').replace("'", ''))
    except Exception: return d


def width_metres(value):
    text=str(value).split(';',1)[0].strip().lower()
    feet=re.fullmatch(r"(\d+(?:\.\d+)?)\s*(?:ft|feet|foot|')(?:\s*(\d+(?:\.\d+)?)\s*(?:in|\x22))?",text)
    if feet:
        return float(feet[1])*.3048+float(feet[2] or 0)*.0254
    metres=re.fullmatch(r"(\d+(?:\.\d+)?)\s*(?:m|met(?:er|re)s?)?",text)
    return float(metres[1]) if metres else None


def kind_of(v):
    return {'lane': 'lane', 'track': 'track', 'shoulder': 'shoulder', 'shared_lane': 'shared', 'share_busway': 'shared'}.get(v)


def bike_sides(t):
    """{'R'|'L': kind} for painted or protected on-road bike provision, as tagged (relative to the way direction)."""
    one = t.get('oneway') in ('yes', '-1') or t.get('junction') == 'roundabout'
    r = {}
    for s, sd in (('R', 'right'), ('L', 'left')):
        v = t.get(f'cycleway:{sd}') or t.get('cycleway:both')
        if v is None:
            g = t.get('cycleway')
            if g in ('lane', 'track', 'shoulder', 'shared_lane', 'share_busway') and not (one and s == 'L'): v = g
        k = kind_of(v)
        if k: r[s] = k
    return r


def bike_dir(t, s, one):
    """+1 with the way direction, -1 against it."""
    d = -1 if (s == 'L' and not one) else 1
    v = t.get('cycleway:' + ('right' if s == 'R' else 'left') + ':oneway') or t.get('cycleway:both:oneway')
    if v == '-1': d = -1
    elif v == 'yes': d = 1
    return d


def lines_of(g):
    if g is None or g.is_empty: return []
    if g.geom_type == 'LineString': return [g]
    out = []
    for x in getattr(g, 'geoms', []): out += lines_of(x)
    return out


def orient(l, A):
    c = list(l.coords)
    return LineString(c[::-1]) if A.project(Point(c[0])) > A.project(Point(c[-1])) else l


def side(A, r):
    """offset copies of A at r metres to the right, oriented like A"""
    if abs(r) < .01: return [A]
    try: g = A.offset_curve(r, quad_segs=2, join_style='mitre', mitre_limit=2.5)
    except Exception: return []
    return [orient(l, A) for l in lines_of(g) if l.length > .05]


def tangent(A, s):
    p = A.interpolate(max(0, s - .4)); q = A.interpolate(min(A.length, s + .4))
    return math.atan2(q.y - p.y, q.x - p.x)


class Paint:
    def __init__(s, ht):
        s.ht = ht; s.marks = []; s.sym = []; s.signs = []; s.racks = []; s.posts = []; s.zones = []

    def add(s, g, col, hi=0):
        if g is not None and not g.is_empty: s.marks.append((g, col, hi))

    def strip(s, g, w, col, dash=None, hi=0, endcut=0):
        for l in lines_of(g):
            if l.length < .5: continue
            if dash:
                on, gap = dash; d = 0.
                while d + on <= l.length + .01:
                    s.add(substring(l, d, min(d + on, l.length)).buffer(w / 2, cap_style='flat'), col, hi); d += on + gap
            else: s.add(l.buffer(w / 2, cap_style='flat', join_style='mitre', mitre_limit=2), col, hi)

    def sy(s, x, z, ang, kind): s.sym.append((float(x), float(z), float(ang), int(kind)))


def fill_lot(P, lot, rng):
    """A lot with no mapped aisles or spaces: lay double-loaded bays (5.2 m stalls, 6.4 m aisles, 2.6 m wide) along the
    long axis of its minimum rectangle, keeping only stalls that fit inside the mapped outline. Layout is generated, the outline is data."""
    mr = lot.minimum_rotated_rectangle; c = np.array(mr.exterior.coords)[:4]; e0, e1 = c[1] - c[0], c[2] - c[1]
    if np.hypot(*e0) < np.hypot(*e1): e0, e1, c = e1, -e0, np.array([c[1], c[2], c[3], c[0]])
    L, Wd = np.hypot(*e0), np.hypot(*e1)
    if Wd < 11 or lot.area < 350: return 0
    u = e0 / L; v = e1 / Wd; o = c[0]
    inner = lot.buffer(-.3); ip = shapely.prepared.prep(inner)
    def fits(q):
        pg = Polygon([tuple(a) for a in q]); return ip.contains(pg) or inner.intersection(pg).area > .93 * pg.area
    def layout(y0, pat):
        bands = []; y = y0; k = 0
        while True:
            kd = pat[k % len(pat)]; d = 5.2 if kd == 'S' else 6.4
            if y + d > Wd - .1: break
            bands.append((kd, y, y + d)); y += d; k += 1
        stalls = []
        for bi, (kd, y0_, y1_) in enumerate(bands):
            if kd != 'S': continue
            m = int((L - 1) / 2.6)
            ok = [fits([o + u * (.5 + i * 2.6) + v * y0_, o + u * (.5 + (i + 1) * 2.6) + v * y0_, o + u * (.5 + (i + 1) * 2.6) + v * y1_, o + u * (.5 + i * 2.6) + v * y1_]) for i in range(m)]
            stalls.append((bi, y0_, y1_, ok))
        return bands, stalls, sum(sum(s[3]) for s in stalls)
    best = max((layout(y0, pat) for y0 in (.1, 1.4, 2.7, 4.0) for pat in (['S', 'A', 'S', 'S', 'A'], ['A', 'S', 'S', 'A', 'S'], ['S', 'S', 'A', 'S', 'S', 'A'])), key=lambda r: r[2])
    bands, stalls, n = best
    for bi, y0, y1, ok in stalls:
        m = len(ok)
        for i in range(m + 1):
            if (i > 0 and ok[i - 1]) or (i < m and ok[i]):
                x0 = .5 + i * 2.6; P.strip(LineString([tuple(o + u * x0 + v * y0), tuple(o + u * x0 + v * y1)]), .1, 0)
        run = None
        for i in range(m + 1):
            good = i < m and ok[i]
            if good and run is None: run = i
            if not good and run is not None:
                # back line only where this band meets another stall band (back to back)
                if bi + 1 < len(bands) and bands[bi + 1][0] == 'S':
                    P.strip(LineString([tuple(o + u * (.5 + run * 2.6) + v * y1), tuple(o + u * (.5 + i * 2.6) + v * y1)]), .1, 0)
                run = None
    return n


def build(ht, roads, paths, cross, N_, W_, R_, lay, bike_ids):
    """Returns Paint with everything the tile writer needs. roads/paths/cross as collected by prepare()."""
    P = Paint(ht)
    rng = np.random.default_rng(20261221)
    # ---- normalise ways: oneway=-1 reversed so oneway always means forward; skip service roads for line work
    R = []
    # the axis for the paint leaves out bends of less than 0.35 m: hand-placed OSM points zigzag by that much and a centre line drawn through them looked wavy
    for id, t, a, nd, w in roads:
        h = t['highway']
        if t.get('bridge') and t['bridge'] != 'no' and h == 'motorway': continue
        sd = bike_sides(t); a = np.asarray(a); nd = list(nd)
        if t.get('oneway') == '-1':
            a = a[::-1]; nd = nd[::-1]; sd = {('L' if k == 'R' else 'R'): v for k, v in sd.items()}
            t = dict(t, oneway='yes')
        R.append(dict(id=id, t=t, a=a, nd=nd, w=w, A=LineString(a).simplify(.35), h=h, sd=sd, one=t.get('oneway') == 'yes' or t.get('junction') == 'roundabout'))
    # ---- junction zones
    deg = collections.defaultdict(list)
    for i, r in enumerate(R):
        if r['h'] in ('service', 'living_street'): continue
        for k, n in enumerate(r['nd']): deg[n].append((i, k))
    J = {}
    for n, v in deg.items():
        cnt = sum(2 if 0 < k < len(R[i]['nd']) - 1 else 1 for i, k in v)
        if cnt >= 3: J[n] = (Point(R[v[0][0]]['a'][v[0][1]]), max(R[i]['w'] for i, k in v) / 2 + 3.2)
    jpt = {n: p for n, (p, r) in J.items()}
    zones = [p.buffer(r, quad_segs=6) for p, r in J.values()]
    # ---- crosswalks, clipped to the carriageway they cross
    rl = [r['A'] for r in R if r['h'] not in ('service',)]; rI = [r for r in R if r['h'] not in ('service',)]; rt = STRtree(rl)
    xw = []  # (clipped line, kind, painted width)
    cnodes = set()
    for id, t, a, nd in cross:
        cnodes.update(nd)
        m = t.get('crossing:markings'); c = t.get('crossing')
        if m == 'no' or (m is None and c not in ('marked', 'zebra', 'traffic_signals')) or m == 'surface': continue
        kd = 'zebra' if (m == 'zebra' or (m is None and c == 'zebra')) else ('ladder' if m in ('ladder', 'ladder:skewed') else 'lines')
        g = LineString(a)
        if g.length < 2.5 or g.length > 60: continue
        hit = [rI[i] for i in rt.query(g.buffer(1), 'intersects') if rI[i]['A'].distance(g) < .5 or rI[i]['A'].intersects(g)]
        if not hit: continue
        # a crossing that runs well off the road's normal is a corner-to-corner diagonal across the junction: not painted
        h0 = min(hit, key=lambda h: h['A'].distance(g.centroid)); tn = tangent(h0['A'], h0['A'].project(g.centroid)); ca = math.atan2(g.coords[-1][1] - g.coords[0][1], g.coords[-1][0] - g.coords[0][0])
        dev = abs(((ca - tn - math.pi / 2 + math.pi) % (2 * math.pi)) - math.pi); dev = min(dev, math.pi - dev)
        if dev > math.radians(32) and kd != 'zebra' or dev > math.radians(50): continue
        rb = unary_union([h['A'].buffer(h['w'] / 2 + .1, cap_style='flat') for h in hit])
        cl = max(lines_of(g.intersection(rb)), key=lambda l: l.length, default=None)
        if cl is None or cl.length < 2.5: continue
        xw.append((cl,kd,min(max(width_metres(t.get('width')) or 3.2,1.2),14)))
    # crossing nodes on a carriageway with no crossing way attached
    nodeway = {}
    for r in rI:
        for k, n in enumerate(r['nd']): nodeway.setdefault(n, (r, k))
    for nid, t, x, z in N_:
        if t.get('highway') != 'crossing' or nid in cnodes or nid not in nodeway: continue
        m = t.get('crossing:markings'); c = t.get('crossing')
        if m == 'no' or m == 'surface' or (m is None and c not in ('marked', 'zebra', 'traffic_signals')) or c == 'unmarked': continue
        r, k = nodeway[nid]
        if r['h'] == 'motorway' or r['w'] > 22: continue
        ang = tangent(r['A'], r['A'].project(Point(x, z))) + math.pi / 2; hw = r['w'] / 2
        cl = LineString([(x - math.cos(ang) * hw, z - math.sin(ang) * hw), (x + math.cos(ang) * hw, z + math.sin(ang) * hw)])
        xw.append((cl, 'zebra' if (m == 'zebra' or c == 'zebra') else ('ladder' if m in ('ladder', 'ladder:skewed') else 'lines'),3.2))
    xband = [l.buffer(width/2+.4,cap_style='flat') for l,_,width in xw]
    zones += xband
    # small circles where footpaths meet, so dashes do not cross other paths
    puse = collections.Counter()
    for id, t, a, nd, w in paths: puse.update(set(nd))
    for id, t, a, nd, w in roads: puse.update(set(nd))
    ztree = STRtree(zones)
    def cut(ls):
        q = ztree.query(ls, 'intersects')
        return ls.difference(unary_union([zones[i] for i in q])) if len(q) else ls
    def pieces(A, r):
        """lane-line pieces at r metres right of A, cut at junction and crosswalk zones, oriented with A"""
        out = []
        for l in side(A, r):
            for p in lines_of(cut(l)):
                # a scrap left over between a crosswalk and a junction is no line
                if p.length > (6. if p.length < l.length - .1 else .6): out.append(orient(p, A))
        return out
    # ---- crosswalk paint
    for cl,kd,width in xw:
        L = cl.length
        outer=width/2
        bar=outer-.1
        if kd in ('zebra', 'ladder'):
            n = int((L - .5) / 1.2); d0 = (L - (n * 1.2 - .7)) / 2
            for i in range(n):
                d = d0 + i * 1.2 + .25; p = cl.interpolate(d); an = tangent(cl, d); u = np.array([math.cos(an), math.sin(an)]); v = np.array([-u[1], u[0]])
                P.add(Polygon([tuple(np.array([p.x, p.y]) + u * i_ + v * j_) for i_, j_ in ((-.25,-bar),(.25,-bar),(.25,bar),(-.25,bar))]),2)
        if kd in ('lines', 'ladder'):
            for sdr in (-outer,outer):
                for l in side(cl, sdr): P.strip(l, .25, 2)
    # Run only after the successful way and node passes. Failed long ways
    # may still cover some legs, so test the actual stripes, not membership.
    from build_tiles import road_width
    for _,line,kind,width in facts_crossings.recover(W_,N_,road_width,[g for g,c,_ in P.marks if c==2]):
        for stripe in facts_crossings.polygons(line,kind,width):
            P.add(stripe,2)
    # ---- stop bars where a control sits on the approach
    ctl = [(n[2], n[3], n[1]['highway']) for n in N_ if n[1].get('highway') in ('stop', 'traffic_signals')]
    ct = STRtree([Point(x, z) for x, z, _ in ctl]) if ctl else None
    xc = [(l.centroid.x, l.centroid.y) for l,_,_ in xw]; xt = STRtree([Point(p) for p in xc]) if xc else None
    for n, (jp, rad) in J.items():
        for i, k in deg[n]:
            r = R[i]; A = r['A']; s0 = A.project(jp); sides_ = []
            if k > 0: sides_.append(1)          # way arrives at the node going forward: traffic uses the right half
            if k < len(r['nd']) - 1 and not r['one']: sides_.append(-1)   # arrives from ahead going backward: traffic uses the left half
            if k == 0 and r['one']: continue
            for sg in sides_:
                if sg == 1 and k == 0: continue
                if sg == -1 and k == len(r['nd']) - 1: continue
                # point 8 m away from the node along the approach
                q = A.interpolate(max(0, s0 - 8)) if sg == 1 else A.interpolate(min(A.length, s0 + 8))
                dv = np.array([q.x - jp.x, q.y - jp.y]); ln = np.hypot(*dv)
                if ln < 2: continue
                dv /= ln; hit = False
                if ct is not None:
                    for ci in ct.query(box(jp.x - 30, jp.y - 30, jp.x + 30, jp.y + 30)):
                        x, z, tp = ctl[ci]; al = (x - jp.x) * dv[0] + (z - jp.y) * dv[1]; la = abs((x - jp.x) * dv[1] - (z - jp.y) * dv[0])
                        if -1 < al < 28 and la < r['w'] / 2 + 4 and (tp == 'traffic_signals' or al > 1): hit = True
                if not hit: continue
                dstop = rad + .3
                if xt is not None:
                    for ci in xt.query(box(jp.x - 40, jp.y - 40, jp.x + 40, jp.y + 40)):
                        x, z = xc[ci]; al = (x - jp.x) * dv[0] + (z - jp.y) * dv[1]; la = abs((x - jp.x) * dv[1] - (z - jp.y) * dv[0])
                        if rad - 2 < al < 30 and la < r['w'] / 2 + 3: dstop = max(dstop, al + 2.35); break
                s_at = s0 - dstop if sg == 1 else s0 + dstop
                if not (1 < s_at < A.length - 1): continue
                bl = r['sd']; half = r['w'] / 2
                lo = .2 if (not r['one']) else -(half - (1.6 if 'L' in bl else 0))
                hi_ = half - (1.6 if 'R' in bl else 0)
                if sg == -1: lo, hi_ = -(half - (1.6 if 'L' in bl else 0)), -.2
                if r['one']: lo, hi_ = -(half - (1.6 if 'L' in bl else 0)), half - (1.6 if 'R' in bl else 0)
                p = A.interpolate(s_at); an = tangent(A, s_at); nx, nz = -math.sin(an), math.cos(an)    # right normal
                P.add(LineString([(p.x + nx * lo, p.y + nz * lo), (p.x + nx * hi_, p.y + nz * hi_)]).buffer(.25, cap_style='flat'), 0)
    # ---- lane lines, bike lanes, symbols, turn arrows
    for r in R:
        t = r['t']; h = r['h']; A = r['A']; w = r['w']; one = r['one']; sd = r['sd']
        if h in ('service', 'living_street') or h.endswith('_link') and h != 'primary_link': continue
        if A.length < 3: continue
        half = w / 2; nL = 1 if 'L' in sd and sd['L'] != 'shared' else 0; nR = 1 if 'R' in sd and sd['R'] != 'shared' else 0
        rE = half - 1.6 * nR; lE = -half + 1.6 * nL
        lanes_t = int(num(t.get('lanes')) or 0)
        major = h not in ('residential', 'unclassified')
        marked = t.get('lane_markings') != 'no' and (major or lanes_t > 2 or t.get('lane_markings') == 'yes')
        # forward / backward / centre-turn lane counts
        nf = int(num(t.get('lanes:forward')) or 0); nb = int(num(t.get('lanes:backward')) or 0); nbw = int(num(t.get('lanes:both_ways')) or 0)
        if one: nf = lanes_t or 1; nb = nbw = 0
        elif not (nf or nb):
            n = lanes_t or 2
            if n % 2: nbw = 1
            nf = nb = (n - nbw) // 2
        nt = nf + nb + nbw
        lw = (rE - lE) / max(nt, 1)
        # lane centre positions (right coordinate)
        fl = [rE - lw * (i + .5) for i in range(nf)][::-1]        # leftmost forward first
        bl_ = [lE + lw * (j + .5) for j in range(nb)]              # leftmost-in-way-frame first (outermost backward lane first)
        c_f0 = rE - lw * nf; c_b1 = lE + lw * nb                   # inner edges of the forward / backward blocks
        if marked:
            if one:
                for k in range(1, nf):
                    for l in pieces(A, lE + k * lw): P.strip(l, .12, 0, (3, 9))
            else:
                for k in range(1, nf):
                    for l in pieces(A, rE - k * lw): P.strip(l, .12, 0, (3, 9))
                for k in range(1, nb):
                    for l in pieces(A, lE + k * lw): P.strip(l, .12, 0, (3, 9))
                if nbw:
                    for l in pieces(A, c_f0): P.strip(l, .12, 1)
                    for l in pieces(A, c_f0 + .25): P.strip(l, .12, 1, (3, 9))
                    for l in pieces(A, c_b1): P.strip(l, .12, 1)
                    for l in pieces(A, c_b1 - .25): P.strip(l, .12, 1, (3, 9))
                else:
                    c0 = (c_f0 + c_b1) / 2
                    for dd in (-.13, .13):
                        for l in pieces(A, c0 + dd): P.strip(l, .1, 1)
        # bike provision
        for s_, kd in sd.items():
            sg = 1 if s_ == 'R' else -1; dr = bike_dir(t, s_, one)
            if kd == 'shared':
                # sharrow: centred in the travel lane next to the kerb
                rc = sg * (half - 1.5)
                for l in pieces(A, rc):
                    d = 10.
                    while d < l.length - 4:
                        p = l.interpolate(d); an = tangent(l, d) + (math.pi if dr < 0 else 0); P.sy(p.x, p.y, an, 1); d += 55
                continue
            buf = .6 if kd == 'track' else 0.
            e_in = sg * (half - 1.6)                        # lane edge facing the traffic
            rc = sg * (half - 1.6 + buf + (1.6 - buf) / 2)      # lane centre
            near = half - 1.6
            for l in side(A, e_in):
                for pc in lines_of(cut(l)):
                    if pc.length > .6: P.strip(orient(pc, A), .15, 0)
                # dashed continuation through the junction zones (a bike lane keeps going across the junction)
                for zi in ztree.query(l, 'intersects'):
                    if zi >= len(J): continue
                    for q in lines_of(l.intersection(zones[zi])):
                        if 3 < q.length < 40: P.strip(q, .15, 0, (.6, 1.8))
            if kd == 'track':
                for l in pieces(A, e_in + sg * buf):
                    P.strip(l, .12, 0)
                    # diagonal hatching inside the buffer, every 3 m, and a flex post every 6 m
                    d = 1.5; ni = 0
                    while d < l.length - .5:
                        p = l.interpolate(d); an = tangent(l, d); ux, uz = math.cos(an), math.sin(an); nx, nz = -uz * sg, ux * sg
                        P.add(LineString([(p.x - nx * .25 - ux * .4, p.y - nz * .25 - uz * .4), (p.x + nx * .25 + ux * .4, p.y + nz * .25 + uz * .4)]).buffer(.05, cap_style='flat'), 5)
                        if ni % 2 == 0: P.posts.append((float(p.x - nx * .3), float(p.y - nz * .3)))
                        d += 3; ni += 1
            if kd in ('lane', 'track'):
                for l in pieces(A, rc):
                    d = 8.
                    while d < l.length - 3:
                        p = l.interpolate(d); an = tangent(l, d) + (math.pi if dr < 0 else 0); P.sy(p.x, p.y, an, 9 if kd == 'track' else 0); d += 55
                # sign at the start of the lane, kerb side, behind the kerb edge
                for l in pieces(A, rc):
                    if l.length > 40:
                        d = 6.; p = l.interpolate(d); an = tangent(l, d); nx, nz = -math.sin(an) * sg, math.cos(an) * sg
                        P.signs.append((float(p.x + nx * (1.6 + .2) ), float(p.y + nz * (1.6 + .2)), float(an + (math.pi if dr < 0 else 0)), 0))
        # turn-lane arrows near the stop line
        def arrows(tokens, centres, end, rev):
            if not tokens or len(tokens) != len(centres): return
            if all(tk in ('none', '', 'through') for tk in tokens): return
            for tk, rc in zip(tokens, centres):
                f = set(tk.replace('slight_', '').replace('sharp_', '').split(';'))
                L_ = 'left' in f; R_ = 'right' in f; T_ = f & {'through', 'none', ''}
                if f == {'reverse'} or f == {'merge_to_left'} or f == {'merge_to_right'}: continue
                typ = 5 if (L_ and T_) else 6 if (R_ and T_) else 3 if L_ and not R_ else 4 if R_ and not L_ else 2
                s_pos = (A.length - 15 - (jr(r, end)) if not rev else 15 + jr(r, end))
                if not 8 < s_pos < A.length - 8: continue
                p = A.interpolate(s_pos); an = tangent(A, s_pos); nx, nz = -math.sin(an), math.cos(an)
                P.sy(p.x + nx * rc, p.y + nz * rc, an + (math.pi if rev else 0), typ)
        def jr(r_, end):
            n = r_['nd'][-1 if end else 0]
            return J[n][1] if n in J else 8
        if marked or t.get('turn:lanes') or t.get('turn:lanes:forward') or t.get('turn:lanes:backward'):
            if one and t.get('turn:lanes'): arrows(t['turn:lanes'].split('|'), fl, True, False)
            elif not one:
                if t.get('turn:lanes:forward'): arrows(t['turn:lanes:forward'].split('|'), fl, True, False)
                if t.get('turn:lanes:backward'):
                    tk = t['turn:lanes:backward'].split('|')
                    # first token is the lane nearest the centre line in its own direction of travel
                    arrows(tk, [c_b1 - lw * (i + .5) for i in range(nb)], False, True)
        # bike route sign on named lcn roads: one per ~120 m
        if r['id'] in bike_ids and h not in ('motorway',):
            d = 20.
            while d < A.length - 10:
                p = A.interpolate(d); an = tangent(A, d); nx, nz = -math.sin(an), math.cos(an)
                P.signs.append((float(p.x + nx * (half + .9)), float(p.y + nz * (half + .9)), float(an), 1)); d += 140
    # ---- off-street cycleways: centre dashes; segregated ones get a centre line and a stencil
    pj = [Point(*a_[i]).buffer(2.4) for id, t, a_, nd, w in paths if t.get('highway') == 'cycleway' for i in (0, -1)]
    for id, t, a, nd, w in paths:
        if t.get('highway') != 'cycleway' or t.get('bridge') and t['bridge'] != 'no': continue
        if t.get('surface') in ('gravel', 'unpaved', 'dirt', 'ground', 'wood', 'paving_stones', 'fine_gravel'): continue
        A = LineString(a)
        if A.length < 12 or w < 2.4: continue
        seg = A
        jc = [Point(a[i]).buffer(w / 2 + 1.2) for i in range(len(a)) if puse[nd[i]] > 1]
        if jc: seg = A.difference(unary_union(jc))
        if t.get('segregated') == 'yes':
            P.strip(seg, .12, 0, None, 1)
            for l in lines_of(seg):
                d = 6.
                while d < l.length - 3:
                    p = l.interpolate(d); an = tangent(l, d)
                    ux, uz = math.cos(an), math.sin(an); P.sy(p.x - uz * w * .25, p.y + ux * w * .25, an, 8); d += 45
        else:
            P.strip(seg, .1, 1, (1.2, 3.6), 1)
    # ---- parking lots
    # mapped spaces
    spaces = []
    for id, t, a, nd in W_:
        if t.get('amenity') == 'parking_space' and len(a) >= 4:
            try: pg = Polygon(a)
            except Exception: continue
            if pg.is_valid and 4 < pg.area < 60: spaces.append((pg, t.get('parking_space')))
    srvs = [LineString(r['a']) for r in R if r['h'] == 'service']
    st = STRtree(srvs) if srvs else None
    for pg, kd in spaces:
        mr = pg.minimum_rotated_rectangle; c = np.array(mr.exterior.coords)[:4]
        e = [c[1] - c[0], c[2] - c[1]]; l0, l1 = np.hypot(*e[0]), np.hypot(*e[1])
        lng, sht = (0, 1) if l0 >= l1 else (1, 0)
        # four corners; the short side nearest an aisle stays open
        sides_ = [(c[0], c[1]), (c[1], c[2]), (c[2], c[3]), (c[3], c[0])]
        shorts = [i for i in range(4) if (np.hypot(*(sides_[i][1] - sides_[i][0])) < max(l0, l1) - .01) or abs(l0 - l1) < .05][:2] if abs(l0 - l1) > .05 else [0, 2]
        if len(shorts) < 2: shorts = [i for i in range(4) if i % 2 == sht][:2]
        open_i = shorts[0]
        if srvs:
            dd = []
            for i in shorts:
                m = Point((sides_[i][0] + sides_[i][1]) / 2); dd.append(min(srvs[j].distance(m) for j in st.query(m.buffer(15))) if len(st.query(m.buffer(15))) else 99)
            open_i = shorts[int(np.argmin(dd))]
        for i in range(4):
            if i == open_i: continue
            P.strip(LineString(sides_[i]), .1, 0)
        if kd == 'disabled':
            ins = pg.buffer(-.35)
            if not ins.is_empty:
                P.add(ins, 4); m = np.array(pg.centroid.coords[0]); u = e[lng] / max(np.hypot(*e[lng]), .01)
                P.sy(m[0], m[1], math.atan2(u[1], u[0]) if False else math.atan2(e[sht][1], e[sht][0]), 7)
    # generated stalls in lots that have none mapped, along parking aisles
    lots = lay.get('parking', ([], None))[0]
    sp_tree = STRtree([s[0] for s in spaces]) if spaces else None
    road_u = [g for k in ('road', 'service', 'driveway') for g in lay.get(k, ([], None))[0]]
    rt_all = STRtree(road_u) if road_u else None
    aisles = [r for r in R if r['h'] == 'service' and r['t'].get('service') == 'parking_aisle']
    at = STRtree([r['A'] for r in aisles]) if aisles else None
    nst = 0
    if True:
        for lot in lots:
            if lot.geom_type != 'Polygon' or lot.area < 300: continue
            if sp_tree is not None and len(sp_tree.query(lot, 'intersects')): continue
            av = lot.buffer(-.5)
            if av.is_empty: continue
            ai = at.query(lot.buffer(4), 'intersects') if at is not None else []
            if not len(ai):
                nst += fill_lot(P, lot, rng); continue
            near = [road_u[j] for j in rt_all.query(lot, 'intersects')] if rt_all is not None else []
            # other aisles and driveways block stalls: aisle half-width 3.1, all roads that are not this lot's aisles
            blk = unary_union([aisles[j]['A'].buffer(aisles[j]['w'] / 2) for j in ai])
            avail = av.difference(blk)
            if avail.is_empty: continue
            avt = shapely.prepared.prep(avail)
            for j in ai:
                A = aisles[j]['A']; hw = aisles[j]['w'] / 2
                if A.length < 8: continue
                for sg in (1, -1):
                    run = []; n = int((A.length - 1) / 2.6)
                    ok = []
                    for k in range(n):
                        s0 = .5 + k * 2.6; p0 = A.interpolate(s0); p1 = A.interpolate(s0 + 2.6); an = math.atan2(p1.y - p0.y, p1.x - p0.x)
                        u = np.array([math.cos(an), math.sin(an)]); v = np.array([-u[1], u[0]]) * sg
                        o = np.array([p0.x, p0.y]) + v * (hw + .03)
                        rect = Polygon([tuple(o), tuple(o + u * 2.6), tuple(o + u * 2.6 + v * 5.2), tuple(o + v * 5.2)])
                        ok.append((avt.contains(rect), o, u, v))
                    for k in range(n + 1):
                        a_ok = ok[k - 1][0] if k > 0 else False; b_ok = ok[k][0] if k < n else False
                        if a_ok or b_ok:
                            o, u, v = (ok[k][1], ok[k][2], ok[k][3]) if b_ok else (ok[k - 1][1] + ok[k - 1][2] * 2.6, ok[k - 1][2], ok[k - 1][3])
                            P.strip(LineString([tuple(o), tuple(o + v * 5.2)]), .1, 0)
                    k = 0
                    while k < n:
                        if ok[k][0]:
                            k2 = k
                            while k2 + 1 < n and ok[k2 + 1][0]: k2 += 1
                            o1 = ok[k][1] + ok[k][3] * 5.2; o2 = ok[k2][1] + ok[k2][2] * 2.6 + ok[k2][3] * 5.2
                            P.strip(LineString([tuple(o1), tuple(o2)]), .1, 0); nst += k2 - k + 1; k = k2 + 1
                        else: k += 1
    print('paint stalls generated', nst, flush=True)
    # ---- bike parking places
    pathl = [LineString(a) for id, t, a, nd, w in paths if len(a) > 1] + [r['A'] for r in R if r['h'] != 'motorway']
    pt_ = STRtree(pathl)
    def row_angle(x, z, z_default):
        q = pt_.query(Point(x, z).buffer(14))
        if not len(q): return z_default
        best = min((pathl[i] for i in q), key=lambda l: l.distance(Point(x, z)))
        return tangent(best, best.project(Point(x, z)))
    for nid, t, x, z in N_:
        if t.get('amenity') != 'bicycle_parking': continue
        cap = int(num(t.get('capacity'), 0) or 0); ty = t.get('bicycle_parking') or 'stands'
        if ty in ('bollard',): cap = cap or 2
        cap = cap or (2 if ty in ('wave', 'wall_loops') else 4)
        # stands are parked at right angles to the nearest path so bikes do not block it
        ang = row_angle(x, z, rng.uniform(0, math.pi))
        P.racks.append((float(x), float(z), float(ang), min(cap, 40), ty, 0., 0., t.get('covered') == 'yes'))
    for id, t, a, nd in W_:
        if t.get('amenity') != 'bicycle_parking' or len(a) < 3: continue
        try: pg = Polygon(a)
        except Exception: continue
        if not pg.is_valid or pg.area < 1: continue
        mr = np.array(pg.minimum_rotated_rectangle.exterior.coords)[:4]; e0, e1 = mr[1] - mr[0], mr[2] - mr[1]
        l0, l1 = np.hypot(*e0), np.hypot(*e1); ax = e0 if l0 >= l1 else e1; L_, W2 = max(l0, l1), min(l0, l1); c = pg.centroid
        cap = int(num(t.get('capacity'), 0) or 0) or max(2, int(L_ * W2 / 1.2))
        P.racks.append((float(c.x), float(c.y), float(math.atan2(ax[1], ax[0])), min(cap, 60), t.get('bicycle_parking') or 'stands', float(L_), float(W2), t.get('covered') == 'yes'))
    P.racks.extend(facts_rules.racks(W_,R_))
    print('paint', len(P.marks), 'symbols', len(P.sym), 'signs', len(P.signs), 'racks', len(P.racks), 'posts', len(P.posts), flush=True)
    return P


def bicycle_route_ways(els):
    """way ids that are members of a bicycle route relation (network lcn/rcn/ncn)"""
    s = set()
    for e in els:
        if e['type'] == 'relation' and e.get('tags', {}).get('route') == 'bicycle':
            for m in e.get('members', []):
                if m['type'] == 'way': s.add(m['ref'])
    return s
