"""Railways, bridges, underpass cuts and walls -> public/data/structures_ride.json (read by systems/structures.ts).

Heights come from the USGS 3DEP lidar rasters (raw/lidar.npz, 1 m): bare earth ('grnd') for track beds and roads, first return ('top') for decks.
Positions come from OSM (raw/osm.json).  World frame as everywhere: metres, +x east, +z south.
"""
import json, collections, math, sys, os
import numpy as np
from scipy import ndimage as ndi
from shapely.geometry import LineString, Point
from shapely import STRtree
sys.path.insert(0, os.path.dirname(__file__))
from common import *

Z = np.load(f'{RAW}/lidar.npz'); GR, TP = Z['grnd'], Z['top']; X0, Z0 = int(Z['X0']), int(Z['Z0'])
def cell(a, x, z):
    j, i = int(math.floor(z - Z0)), int(math.floor(x - X0))
    return a[j, i] if 0 <= j < a.shape[0] and 0 <= i < a.shape[1] else np.nan
def disc(a, x, z, r, q=50):
    """percentile of the valid cells within r metres (nan when none)"""
    v = [cell(a, x + dx, z + dz) for dx in np.arange(-r, r + .1, 1.) for dz in np.arange(-r, r + .1, 1.) if dx * dx + dz * dz <= r * r]
    v = [u for u in v if np.isfinite(u) and u > 100]
    return float(np.percentile(v, q)) if v else np.nan
def fill(y):
    """linear fill of nan runs; all-nan stays nan"""
    y = np.array(y, float); ok = np.isfinite(y)
    if ok.sum() == 0: return y
    idx = np.arange(len(y)); y[~ok] = np.interp(idx[~ok], idx[ok], y[ok]); return y
def resample(a, step):
    ls = LineString(a); n = max(1, int(math.ceil(ls.length / step))); return np.array([ls.interpolate(ls.length * i / n).coords[0] for i in range(n + 1)]), ls.length

els = json.load(open(f'{RAW}/osm.json'))['elements']
def way_xz(e):
    g = [p for p in e.get('geometry', []) if p]
    if len(g) < 2: return None
    x, z = ll2xz(np.array([p['lon'] for p in g]), np.array([p['lat'] for p in g])); return np.c_[x, z]
ways = [(e['id'], e.get('tags', {}), way_xz(e)) for e in els if e['type'] == 'way' and e.get('geometry')]
ways = [w for w in ways if w[2] is not None]
HW_W = dict(motorway=14, motorway_link=8, trunk=12, primary=13.6, secondary=11, tertiary=9.5, unclassified=7.6, residential=8.6, living_street=6, service=5.2, cycleway=3, footway=3, path=3, pedestrian=4, steps=2, track=4)
ROADISH = set(HW_W) - {'motorway', 'motorway_link'}
def num(s, d=None):
    try: return float(str(s).split()[0])
    except Exception: return d
# area covered by the tile grid; skip everything outside
def inside(a): return a[:, 0].max() > -5376 and a[:, 0].min() < 4096 and a[:, 1].max() > -3584 and a[:, 1].min() < 4864

# ------------------------------------------------------------ highways (for underpass and crossing detection)
roads = [(i, t, a) for i, t, a in ways if t.get('highway') in HW_W and not t.get('bridge') and not t.get('tunnel') and t.get('highway') != 'steps']
rt = STRtree([LineString(a) for _, _, a in roads])
# way chaining: a short underpass way is a few metres of a long street; follow the street through shared end nodes
_ends = collections.defaultdict(list)
for k, (_, _, a) in enumerate(roads):
    _ends[(round(a[0][0], 1), round(a[0][1], 1))].append((k, 0)); _ends[(round(a[-1][0], 1), round(a[-1][1], 1))].append((k, -1))
def chain(k, need=60.):
    """the way k extended through straight-on neighbours at both ends until each side has at least `need` metres"""
    a = roads[k][2].copy(); used = {k}
    for end in (-1, 0):
        got = 0.
        while got < need:
            q = a[end]; key = (round(q[0], 1), round(q[1], 1)); inb = a[end - 1] if end == -1 else a[1] if False else (a[-2] if end == -1 else a[1])
            v0 = q - inb; best = None
            for j, e in _ends[key]:
                if j in used: continue
                b = roads[j][2]; far = b[1] if e == 0 else b[-2]; v1 = (far - q); c = (v0 @ v1) / ((np.hypot(*v0) * np.hypot(*v1)) or 1)
                if c > .6 and (best is None or c > best[0]): best = (c, j, e)
            if not best: break
            _, j, e = best; used.add(j); b = roads[j][2]; seg = b if e == 0 else b[::-1]; got += LineString(b).length
            a = np.vstack([a, seg[1:]]) if end == -1 else np.vstack([seg[::-1][:-1], a])
    return a

# ------------------------------------------------------------ railway
rails = []; rail_bridges = []
for i, t, a in ways:
    if t.get('railway') != 'rail' or not inside(a): continue
    kind = 'siding' if t.get('service') in ('siding', 'yard', 'spur') else 'main'
    p, L = resample(a, 4.0); br = bool(t.get('bridge') and t['bridge'] != 'no')
    if L < 3: continue
    rails.append(dict(id=i, k=kind, br=br, p=p))
# merge each way's heights: sample, then smooth along the way; bridge ways take their deck from 'top'
def bed(p, br):
    y = np.array([disc(TP if br else GR, x, z, 1.6 if br else 1.4, 50 if br else 50) for x, z in p])
    if br:  # deck: first return can catch trees; take the lower quartile of a wider strip
        y = np.array([disc(TP, x, z, 1.8, 30) for x, z in p])
    return y
for r in rails:
    r['y0'] = bed(r['p'], r['br'])
# neighbouring ways share end points; stitch ends so beds meet
def smooth_run(y, s):
    y = fill(y)
    if len(y) > 6: y = ndi.median_filter(y, size=min(len(y) | 1, 7), mode='nearest')
    return ndi.gaussian_filter1d(y, s, mode='nearest') if len(y) > 3 else y
for r in rails: r['y'] = smooth_run(r['y0'], 2.0)
# a viaduct whose deck lidar has no data: take the heights of the neighbouring ways at its ends
for _ in range(3):
    for r in rails:
        if np.isfinite(r['y']).all(): continue
        nb = []
        for e in (0, -1):
            for q, (o, k) in [((round(r['p'][e][0]), round(r['p'][e][1])), (0, 0))]:
                pass
        near = [rr for rr in rails if rr is not r and np.isfinite(rr['y']).all() and min(np.hypot(*(rr['p'][e] - r['p'][f])) for e in (0, -1) for f in (0, -1)) < 3]
        if near:
            vals = [rr['y'][e] for rr in near for e in (0, -1) if min(np.hypot(*(rr['p'][e] - r['p'][f])) for f in (0, -1)) < 3]
            r['y'] = np.full(len(r['p']), float(np.mean(vals)) + (0. if not r['br'] else 0.))
# at a shared end, average the two ways' end heights so a viaduct meets its embankment
ends = collections.defaultdict(list)
for r in rails:
    for k, e in ((0, 0), (-1, -1)): ends[(round(r['p'][e][0], 0), round(r['p'][e][1], 0))].append((r, e))
for k, v in ends.items():
    if len(v) == 2:
        m = np.mean([r['y'][e] for r, e in v])
        for r, e in v:
            d = m - r['y'][e]; n = len(r['y']); w = np.clip(1 - np.arange(n) / 6., 0, 1) if e == 0 else np.clip(1 - (n - 1 - np.arange(n)) / 6., 0, 1)
            r['y'] = r['y'] + d * w
# level crossings: sample within 4.5 m of a road centreline that is not under or over this way
rtl = [LineString(a) for _, _, a in roads]
def crossing(r, k):
    """is sample k of rail way r on a road that crosses it (not one that runs alongside, and not a closed maintenance track)"""
    x, z = r['p'][k]; pt = Point(x, z); p0 = r['p'][max(0, k - 1)]; p1 = r['p'][min(len(r['p']) - 1, k + 1)]; tg = p1 - p0; tg = tg / (np.hypot(*tg) or 1)
    for j in rt.query(pt.buffer(12)):
        t = roads[j][1]
        if t.get('access') in ('no', 'private') or t['highway'] in ('motorway', 'motorway_link', 'footway', 'steps', 'path', 'pedestrian'): continue
        l = rtl[j]; u = l.project(pt)
        if l.distance(pt) > HW_W[t['highway']] / 2 + 1.5: continue
        a = np.array(l.interpolate(max(0, u - 2)).coords[0]); b = np.array(l.interpolate(min(l.length, u + 2)).coords[0]); d = b - a; d = d / (np.hypot(*d) or 1)
        if abs(d @ tg) < .7: return True
    return False
for r in rails:
    f = np.zeros(len(r['p']), int)
    if r['br']: f[:] = 1
    else:
        for k in range(len(r['p'])): f[k] = 2 if crossing(r, k) else 0
    r['f'] = f

# ------------------------------------------------------------ bridges
decks = []
def over_what(ls, w, own=()):
    """what passes under a deck: 'rail', 'road', 'water' or ''"""
    import shapely.ops
    if ls.length > 9: ls = shapely.ops.substring(ls, 3, ls.length - 3)     # the approach ways touch the deck ends; only what passes the middle counts
    foot = ls.buffer(w / 2 + 1.0, cap_style='flat')
    for _, t, a in ways:
        if t.get('railway') == 'rail' and not t.get('bridge') and LineString(a).intersects(foot): return 'rail'
    for i_, t, a in roads:
        if i_ not in own and LineString(a).intersects(foot): return 'road'
    for _, t, a in ways:
        if t.get('waterway') in ('stream', 'river', 'canal', 'drain', 'ditch') and LineString(a).intersects(foot): return 'water'
    return ''
def approach_ground(a, e):
    """median bare earth 4, 6 and 8 m beyond the end e (0 or -1) of way a, on the line of its last segment (nan when lidar has no ground there)"""
    p = a[0] if e == 0 else a[-1]; q = a[1] if e == 0 else a[-2]; u = p - q; u = u / (np.hypot(*u) or 1.)
    v = [disc(GR, *(p + u * s), 1.5, 50) for s in (4., 6., 8.)]; v = [x for x in v if np.isfinite(x)]
    return float(np.median(v)) if v else np.nan
for i, t, a in ways:
    hw = t.get('highway'); br = t.get('bridge')
    if not br or br == 'no' or not hw or hw in ('corridor', 'elevator') or not inside(a): continue
    if t.get('layer') in (None, '0') and br != 'viaduct': continue
    if t.get('access') == 'no' and t.get('surface') == 'ground': continue   # rail maintenance track mapped on top of a rail viaduct
    w = num(t.get('width')) or HW_W.get(hw, 3)
    if hw in ('tertiary', 'primary', 'secondary') and t.get('lanes'): w = max(w, 3.4 * float(t['lanes']) + 1.6)
    p, L = resample(a, 3.0); ls = LineString(a)
    yt = np.array([disc(TP, x, z, min(w / 2, 2.5), 35) for x, z in p]); yg = np.array([disc(GR, x, z, 2, 50) for x, z in p])
    y = smooth_run(yt, 1.5)
    # 2026-12-22: the first return over a footbridge or a small road bridge often catches tree crowns or an overhead structure (30 decks hovered 4 to 20 m above their own approach).
    # The bare earth 4 to 8 m beyond each way end is the approach the deck lands on: the deck never rises more than 2.5 m above the line between the two approaches, and its ends sit on them.
    y_old = y.copy()      # what the 'sags' test below has always judged (the path-on-a-slope filter keeps its old decision)
    for e, s_ in ((0, 1), (-1, -1)):
        if np.isfinite(yg[e]) and abs(yg[e] - y_old[e]) < 3: d = yg[e] - y_old[e]; n = len(y_old); idx = np.arange(n) if e == 0 else n - 1 - np.arange(n); y_old = y_old + d * np.clip(1 - idx / 4., 0, 1)
    ref = [approach_ground(a, 0), approach_ground(a, -1)]
    # 2026-12-22 round 2: a smooth profile through the reliable returns. A crown over the middle of a deck (98: +1.8 m above both roads) is a first return, not the deck.
    # Lower quartile across the width at each station, then a quadratic through the stations that agree with it (two rounds of rejecting residuals over 0.4 m).
    y_first = y.copy()
    tg = np.gradient(p, axis=0); tg = tg / np.maximum(np.hypot(tg[:, 0], tg[:, 1]), 1e-6)[:, None]; nrm = np.c_[-tg[:, 1], tg[:, 0]]
    lat = np.arange(-(w / 2 - .4), w / 2 - .3, .8) if w > 1.6 else np.array([0.])
    def lowtop(k):
        v = [cell(TP, *(p[k] + nrm[k] * o)) for o in lat]; v = [u for u in v if np.isfinite(u) and u > 100]
        return float(np.percentile(v, 25)) if v else np.nan
    yq = np.array([lowtop(k) for k in range(len(p))]); Lr = LineString(p).length; sq = np.arange(len(p)) * (Lr / max(1, len(p) - 1)); good = np.isfinite(yq)   # (resample()'s second return value is not the length)
    if np.isfinite(ref).all(): lin0 = np.linspace(ref[0], ref[1], len(p)); good &= (yq - lin0 < 3.0) & (yq - lin0 > -3.0)
    short = Lr < 6.5      # a one-way stub of a longer footbridge: there is no approach to measure beyond it, its neighbours in the chain are stitched below
    if short:
        if np.isfinite(ref).all() and (y - np.linspace(ref[0], ref[1], len(p))).max() > 6.: y = np.linspace(ref[0], ref[1], len(p))   # crowns (32, 33: first return 18 m above the path), not a bridge over a road 4 m below
    elif good.sum() >= 4:
        for _ in range(3):
            c = np.polyfit(sq[good], yq[good], 2 if good.sum() >= 6 else 1); r = np.abs(np.polyval(c, sq) - yq)
            keep = good & (r < .4)
            if keep.sum() < 4: break
            good = keep
        y = np.polyval(c, sq)
    elif np.isfinite(ref).all() and abs(ref[0] - y[0]) < 2.5 and abs(ref[1] - y[-1]) < 2.5: y = np.linspace(ref[0], ref[1], len(p))   # a straight line between the approaches, only where the first return agrees to 2.5 m
    if (y - y_first).max() > 1.0: y = y_first      # the new profile may be lower than the old one (a crown removed), never higher: crowns in the lateral samples raised 32 and 33 by 7 to 18 m
    if not short and np.isfinite(ref).all(): y = np.minimum(y, np.linspace(ref[0], ref[1], len(y)) + (1.2 if hw in ('motorway','trunk','primary','secondary','tertiary','residential','unclassified','service') else 2.0))
    # ends sit on the approach road: where the ground is known there, pull the deck to it
    for e, s in ((0, 1), (-1, -1)):
        g = ref[0 if e == 0 else 1]; g = g if np.isfinite(g) else yg[e]
        if not short and np.isfinite(g) and abs(g - y[e]) < (30 if np.isfinite(ref[0 if e == 0 else 1]) else 3): d = g - y[e]; n = len(y); idx = np.arange(n) if e == 0 else n - 1 - np.arange(n); tt = np.clip(1 - idx / 4., 0, 1); y = y + d * tt * tt * (3 - 2 * tt)   # smoothstep: a linear taper leaves a kink where it ends
    decks.append(dict(id=i, hw=hw, w=w, n=t.get('name'), p=p, y=y, L=L, over=over_what(ls, w), ow=t.get('oneway') == 'yes', ln=int(num(t.get('lanes'), 0) or 0), bl=bool(t.get('cycleway') or t.get('cycleway:both')), bt=br, ysag=y_old))
# ways of one footbridge chain meet at shared nodes: their end heights are the mean (a 1 m stub was left 2 m off its neighbour)
_deck_ends = {}
for d_ in decks:
    for e_, k_ in ((0, 0), (-1, len(d_['y']) - 1)): _deck_ends.setdefault((round(float(d_['p'][e_][0]), 1), round(float(d_['p'][e_][1]), 1)), []).append((d_, k_))
for grp in _deck_ends.values():
    if len(grp) > 1 and any(len(g_[0]['y']) <= 3 for g_ in grp):
        ys = [float(g_[0]['y'][g_[1]]) for g_ in grp]
        if max(ys) - min(ys) < 3.5:
            m_ = float(np.median(ys))
            for d_, k_ in grp: d_['y'] = np.array(d_['y'], float); d_['y'][k_] = m_
# a 'bridge' whose first-return profile sags far below its ends is a path on a slope, not a deck
def sags(d):
    y = d['ysag']; lin = np.linspace(y[0], y[-1], len(y)); return float(np.max(lin - y)) > 1.5
decks = [d for d in decks if not sags(d)]
# ---- round 3 rules (bridges3). Each prints what it changes.
FOOTLIKE = ('footway', 'cycleway', 'path', 'pedestrian', 'steps')
_wayends = collections.defaultdict(list); _bywid = {}
for i, t, a in ways:
    if t.get('highway') in HW_W:
        _bywid[i] = a
        for e in (0, -1): _wayends[(round(float(a[e][0]), 1), round(float(a[e][1]), 1))].append((i, a if e == 0 else a[::-1]))
def walk(wid, e, dist=44.):
    """the line that carries on beyond end e (0 or -1) of way wid through straight-on neighbours, and the ids used; None when nothing carries on"""
    a = _bywid[wid]; q = a[0] if e == 0 else a[-1]; inner = a[1] if e == 0 else a[-2]; line = [q]; used = {wid}; ids = []; got = 0.
    while got < dist:
        v0 = q - inner; best = None
        for j, b in _wayends[(round(float(q[0]), 1), round(float(q[1]), 1))]:
            if j in used: continue
            v1 = b[1] - b[0]; c = float(v0 @ v1) / ((np.hypot(*v0) * np.hypot(*v1)) or 1)
            if c > .5 and (best is None or c > best[0]): best = (c, j, b)
        if not best: break
        _, j, b = best; used.add(j); ids.append(j); line.extend(b[1:]); got += LineString(b).length; q, inner = b[-1], b[-2]
    return (LineString(line), ids) if len(line) > 1 else None
def approach_levels(d):
    """bare earth where each end lands: the median 2 to 8 m along the way that carries on. Where that lies 1.5 m under the ground farther on (upper quartile to 24 m) and the farther
    ground matches the other bank within 1 m, the near part is the gap itself (a creek under the approach), not the approach; a path that simply climbs does not match and keeps the near level."""
    near, far = [], []
    for e in (0, -1):
        w = walk(d['id'], e); v = []; u = []
        if w:
            for s in np.arange(2., min(24., w[0].length) + .1, 2.):
                g = disc(GR, *w[0].interpolate(s).coords[0], 1.5, 50)
                if np.isfinite(g): u.append(g); v += [g] if s <= 8 else []
        fb = approach_ground(_bywid[d['id']], e)
        far.append(float(np.percentile(u, 75)) if u else fb); near.append(float(np.median(v)) if v else far[-1])
    return [far[k] if far[k] - near[k] > 1.5 and abs(far[k] - (far[1 - k] if far[1 - k] - near[1 - k] > 1.5 else near[1 - k])) < 1. else near[k] for k in (0, 1)]
def stations(d):
    p = d['p']; tg = np.gradient(p, axis=0); tg = tg / np.maximum(np.hypot(tg[:, 0], tg[:, 1]), 1e-6)[:, None]; return p, np.c_[-tg[:, 1], tg[:, 0]]
def fmt(y): return '[' + ' '.join('%.2f' % v for v in y) + ']'
for k, d in enumerate(decks):
    d['ex'] = False; d['xw'] = []
    y = np.array(d['y'], float); p, nrm = stations(d)
    lv = approach_levels(d)
    s_ = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]; s_ /= s_[-1] or 1
    # R1: a footway or cycleway deck that stands more than 1.5 m above the line between its two approach grounds (or lands more than 1.5 m under one), and crosses no road or railway, takes that line
    if d['hw'] in FOOTLIKE and d['over'] not in ('road', 'rail') and np.isfinite(lv).all():
        lin = lv[0] + (lv[1] - lv[0]) * s_
        if (y - lin).max() > 1.5 or y[0] - lv[0] < -1.5 or y[-1] - lv[1] < -1.5:
            cam = min(.6, max(0., float(np.median(y - lin)))) if max(y[0] - lin[0], y[-1] - lin[-1]) < .6 else 0.; new = lin + cam * 4 * s_ * (1 - s_)
            print('R1 deck', k, d['id'], d['hw'], 'old', fmt(y), 'new', fmt(new)); y = new
    # R2: a footway or cycleway deck never lies under the bare earth along it
    if d['hw'] in FOOTLIKE and d['over'] != 'rail':
        off = np.linspace(-d['w'] / 2, d['w'] / 2, 5); g = []
        for q, n in zip(p, nrm):
            v = [cell(GR, *(q + n * o)) for o in off]; v = [u for u in v if np.isfinite(u) and u > 100]; g.append(float(np.median(v)) if v else np.nan)
        g = np.array(g); up = np.where(np.isfinite(g) & (g + .1 > y) & (g - y < 4), g + .1 - y, 0.)
        if up.max() > .6:
            new = y + np.maximum(up, ndi.gaussian_filter1d(up, 1.0, mode='nearest')); print('R2 deck', k, d['id'], d['hw'], 'old', fmt(y), 'new', fmt(new)); y = new
    # R3: a road deck does not hump above both its approach line and the lowest first return across its width (crowns only raise first returns)
    if d['hw'] not in FOOTLIKE and len(y) > 2:
        lin = y[0] + (y[-1] - y[0]) * s_
        if (y - lin).max() > .6:
            off = np.arange(-(d['w'] / 2 - .6), d['w'] / 2 - .5, .5); sup = []
            for q, n, l in zip(p, nrm, lin):
                v = [cell(TP, *(q + n * o)) for o in off]; v = [u for u in v if np.isfinite(u) and u > l - .5]; sup.append(max(0., min(v) - l) if v else 0.)
            new = np.minimum(y, lin + ndi.minimum_filter1d(np.array(sup), 3, mode='nearest') + .1); new[0], new[-1] = y[0], y[-1]   # a crown over one station has clear neighbours; a real arch is seen at all three
            if (y - new).max() > .2: print('R3 deck', k, d['id'], d['hw'], 'old', fmt(y), 'new', fmt(new)); y = new
    d['y'] = y
    # R4: the OSM bridge way is shorter than the bridge: the way that carries on has no bare earth (or it lies 1.5 m below), and for a road the first return stays at deck level there.
    # The deck goes on to where the ground is back, its height interpolated between the deck end and that ground.
    for e in (0, -1):
        w = walk(d['id'], e)
        if not w: continue
        level = lv[e] if d['hw'] in FOOTLIKE and np.isfinite(lv[e]) else float(d['y'][e])
        if abs(float(d['y'][e]) - level) > 1.: continue
        rec = None; seen = False
        for s in np.arange(2., min(40., w[0].length) + .1, 2.):
            x, z = w[0].interpolate(s).coords[0]; g = disc(GR, x, z, 1.5, 50); tp = disc(TP, x, z, 1.5, 10)
            if np.isfinite(g) and g >= level - 1.5: rec = (s, g); break
            flat = np.isfinite(tp) and abs(tp - level) < .5
            if d['hw'] not in FOOTLIKE and not flat: break
            seen |= flat or np.isfinite(g)
        if not rec or rec[0] < 8 or not seen: continue   # shorter gaps are the abutment fill's job
        end = rec[1] if abs(rec[1] - level) < 1. else level
        ss = np.linspace(0, rec[0], int(math.ceil(rec[0] / 3.)) + 1)[1:]
        q = np.array([w[0].interpolate(s).coords[0] for s in ss]); h = d['y'][e] + (end - d['y'][e]) * ss / rec[0]
        if e == 0: d['p'] = np.vstack([q[::-1], d['p']]); d['y'] = np.r_[h[::-1], d['y']]; d['ysag'] = d['y']
        else: d['p'] = np.vstack([d['p'], q]); d['y'] = np.r_[d['y'], h]
        d['ex'] = True; d['xw'] += w[1]; d['L'] += float(rec[0])
        print('R4 deck', k, d['id'], d['hw'], d['over'], 'end', e, 'carried on %.0f m' % rec[0], 'from %.2f to %.2f' % (level, end))
    if d['ex']: d['over'] = over_what(LineString(d['p']), d['w'], set(d['xw']))
# rail bridges as decks too (own list item type); one per bridged way
for r in rails:
    if not r['br']: continue
    ls = LineString(r['p']); decks.append(dict(id=r['id'], hw='rail', w=6.2, n=None, p=r['p'], y=r['y'], L=ls.length, over=over_what(ls, 6.2), ow=False, ln=0, bl=False, bt='yes'))

# ------------------------------------------------------------ underpass cuts: roads below a deck get lidar bare-earth heights
cuts = []
RAMP = 28.
for d in decks:
    ls = LineString(d['p']); foot = ls.buffer(d['w'] / 2 + .5, cap_style='flat')
    for j in rt.query(foot):
        i_, t, a = roads[j]
        if i_ in d.get('xw', ()) or not LineString(a).intersects(foot): continue   # the way a carried-on deck is carried along runs ON it, not under it
        r = LineString(chain(j))
        seg = r.intersection(foot)
        if seg.is_empty or seg.length < 2.5: continue
        parts = [seg] if seg.geom_type == 'LineString' else [g for g in seg.geoms if g.geom_type == 'LineString']
        for sg in parts:
            if sg.length < 2.5: continue
            s0, s1 = r.project(Point(sg.coords[0])), r.project(Point(sg.coords[-1])); s0, s1 = min(s0, s1), max(s0, s1)
            a_, b_ = max(0, s0 - RAMP), min(r.length, s1 + RAMP); n = max(2, int(math.ceil((b_ - a_) / 3.)))
            ss = np.linspace(a_, b_, n + 1); pts = np.array([r.interpolate(s).coords[0] for s in ss])
            yg = np.array([disc(GR, x, z, 1.2, 50) for x, z in pts]); ok = np.isfinite(yg)
            if ok.sum() < 3: continue
            yy = smooth_run(yg, 1.2)
            mid = np.interp((s0 + s1) / 2, ss, yy); mx = float(np.interp((s0 + s1) / 2, np.linspace(0, 1, len(d['y'])) * 0 + np.linspace(0, d['L'], len(d['y'])), d['y']) if False else np.median(d['y']))
            if mx - mid < 2.2: continue                     # not a real clearance: a bridge over a ditch or a road that merely runs near it
            hwy = t['highway']; half = HW_W.get(hwy, 3) / 2
            cuts.append(dict(id=roads[j][0], hw=hwy, w=round(half * 2, 1), p=np.c_[pts, yy], s0=round(s0 - a_, 1), s1=round(s1 - a_, 1), deck=round(mx, 2), bridge=d['id'], rail=d['hw'] == 'rail', ids=set([roads[j][0]])))
# the walls stand at the outer edge of the pavement: road edge plus the sidewalks that run beside it
FOOT = [(i, LineString(a)) for i, t, a in roads if t['highway'] in ('footway', 'cycleway', 'path', 'pedestrian')]
ftree = STRtree([f for _, f in FOOT])
def edges(c):
    P = c['p'][:, :2]; half = c['w'] / 2; L = LineString(P); mid = L.interpolate((c['s0'] + c['s1']) / 2); k = int(np.clip(L.project(mid) / 3., 1, len(P) - 2))
    T = P[k + 1] - P[k - 1]; T = T / (np.hypot(*T) or 1); N = np.array([-T[1], T[0]])           # N points to the left of travel
    best = [half + .35, half + .35]
    for q in ftree.query(Point(*mid.coords[0]).buffer(14)):
        i, f = FOOT[q]
        if i in c['ids']: continue
        for u in np.linspace(0, f.length, max(2, int(f.length / 2))):
            x, z = f.interpolate(u).coords[0]; v = np.array([x, z]) - P[k]; al, la = v @ T, v @ N
            if abs(al) > 5 or abs(la) < half or abs(la) > 13: continue
            tg = np.array(f.interpolate(min(f.length, u + 1)).coords[0]) - np.array(f.interpolate(max(0, u - 1)).coords[0])
            if abs(tg @ T) / (np.hypot(*tg) or 1) < .9: continue                                   # a sidewalk, not a crossing path
            sd = 0 if la > 0 else 1; best[sd] = max(best[sd], abs(la) + 1.0)
    return best
SLOPE = ('motorway', 'motorway_link', 'trunk')    # embankments, not walls: the abutments of an interstate overpass are sloped fill
for c in cuts:
    c['sl'] = c['hw'] in SLOPE
    if c['sl']: c['l'] = c['r'] = round(c['w'] / 2 * .6 + 1.5, 1)       # a carriageway, not the pair of them
    else: c['l'], c['r'] = (round(v, 1) for v in edges(c))
# a footway whose centre lies inside the pavement edges of a road cut under the same deck is already covered by that road
keep = []
for c in cuts:
    if c['hw'] in ('footway', 'cycleway', 'path', 'pedestrian'):
        P = c['p'][:, :2]; m = Point(*P[len(P) // 2])
        if any(o is not c and o['bridge'] == c['bridge'] and o['hw'] not in ('footway', 'cycleway', 'path', 'pedestrian') and LineString(o['p'][:, :2]).distance(m) < max(o['l'], o['r']) + .5 for o in cuts): continue
    keep.append(c)
cuts = keep

# ------------------------------------------------------------ guard rails and retaining walls (OSM)
# A wall or rail is left open where a footway, path, cycleway, service lane or road crosses it: the way's half width plus a margin, along the wall.
# Ways that run alongside (under 12 degrees) are ignored: guard rails follow roads on purpose.
from shapely.ops import substring
GAPW = dict(HW_W, steps=2.4)
CROSS = [(i, t, LineString(a)) for i, t, a in ways if t.get('highway') in GAPW and not t.get('bridge') and not t.get('tunnel')]
ctree = STRtree([c for _, _, c in CROSS])
def open_at_crossings(a, wid):
    wl = LineString(a); gaps = []
    for q in ctree.query(wl):
        i, t, c = CROSS[q]
        if i == wid or not wl.intersects(c): continue
        x = wl.intersection(c)
        for pt in ([x] if x.geom_type == 'Point' else [g for g in getattr(x, 'geoms', []) if g.geom_type == 'Point']):
            s = wl.project(pt); u = c.project(pt)
            tw = np.array(wl.interpolate(min(wl.length, s + .5)).coords[0]) - np.array(wl.interpolate(max(0, s - .5)).coords[0])
            tc = np.array(c.interpolate(min(c.length, u + .5)).coords[0]) - np.array(c.interpolate(max(0, u - .5)).coords[0])
            sn = abs(tw[0] * tc[1] - tw[1] * tc[0]) / ((np.hypot(*tw) * np.hypot(*tc)) or 1)
            if sn < .2: continue
            g = min(7., (GAPW[t['highway']] / 2 + .45) / sn); gaps.append((s - g, s + g))
    if not gaps: return [a]
    gaps.sort(); m = [list(gaps[0])]
    for lo, hi in gaps[1:]:
        if lo <= m[-1][1]: m[-1][1] = max(m[-1][1], hi)
        else: m.append([lo, hi])
    out, s0 = [], 0.
    for lo, hi in m + [[wl.length + 1, wl.length + 2]]:
        if min(lo, wl.length) - s0 > 1.2:
            seg = substring(wl, s0, min(lo, wl.length))
            if seg.geom_type == 'LineString' and len(seg.coords) >= 2: out.append(np.array(seg.coords))
        s0 = max(s0, hi)
    return out
walls = []
for i, t, a in ways:
    b = t.get('barrier')
    if b in ('retaining_wall', 'guard_rail', 'jersey_barrier') and inside(a):
        h = num(t.get('height'), 0.9 if b == 'guard_rail' else 1.4)
        for piece in open_at_crossings(a, i):
            p, L = resample(piece, 2.0)
            if L > 1: walls.append(dict(k=b, h=h, p=p))
# culverts: waterway ways tagged tunnel=culvert -> headwalls at both ends, direction from the way
culverts = []
for i, t, a in ways:
    if t.get('tunnel') == 'culvert' and t.get('waterway') and inside(a):
        for e, s in ((0, 1), (-1, -1)):
            q = a[e]; inner = a[1] if e == 0 else a[-2]; v = q - inner; L = np.hypot(*v) or 1   # (dx,dz) points out of the pipe, into the open channel
            culverts.append(dict(x=float(q[0]), z=float(q[1]), dx=float(v[0] / L), dz=float(v[1] / L), y=disc(GR, q[0], q[1], 2, 20), w=num(t.get('width'), 1.8)))

# ------------------------------------------------------------ terrain truth around decks: the 8 m DEM is blurred and in places wrong by metres (interstate trenches, fills)
import shapely
ZS = 4                                                   # metres per cell
zones = []
for d in decks:
    ls = LineString(d['p']); hw = d['w'] / 2; poly = ls.buffer(hw + 16)
    x0, z0, x1, z1 = poly.bounds; ci0, cj0 = int(math.floor((x0 - X0) / ZS)), int(math.floor((z0 - Z0) / ZS)); ci1, cj1 = int(math.ceil((x1 - X0) / ZS)), int(math.ceil((z1 - Z0) / ZS))
    nx, nz = ci1 - ci0, cj1 - cj0
    if nx < 2 or nz < 2 or nx * nz > 6000: continue
    a, b = ci0 * ZS, cj0 * ZS; sub = GR[b:b + nz * ZS, a:a + nx * ZS]
    if sub.shape != (nz * ZS, nx * ZS): continue
    with np.errstate(all='ignore'):
        sub = np.where(sub > 100, sub, np.nan); import warnings
        with warnings.catch_warnings():
            warnings.simplefilter('ignore'); hm = np.nanmedian(sub.reshape(nz, ZS, nx, ZS).transpose(0, 2, 1, 3).reshape(nz, nx, ZS * ZS), axis=2)
    cx = X0 + (np.arange(nx) + .5) * ZS + ci0 * ZS; cz = Z0 + (np.arange(nz) + .5) * ZS + cj0 * ZS; CX, CZ = np.meshgrid(cx, cz)
    dist = shapely.distance(ls, shapely.points(np.c_[CX.ravel(), CZ.ravel()])).reshape(nz, nx) - hw
    t = np.clip((dist - 6) / 10, 0, 1); w = 1 - t * t * (3 - 2 * t)
    if d.get('ex'):
        D_ = np.array(d['p'])
        for jj, ii in zip(*np.nonzero(~np.isfinite(hm) & (dist < 1.))):
            c = np.array([CX[jj, ii], CZ[jj, ii]]); u = ls.project(Point(*c)); q = np.array(ls.interpolate(u).coords[0]); tg = np.array(ls.interpolate(min(ls.length, u + 1)).coords[0]) - np.array(ls.interpolate(max(0, u - 1)).coords[0]); tg = tg / (np.hypot(*tg) or 1); n_ = np.array([-tg[1], tg[0]])
            side = []
            for sg in (-1, 1):
                for o in np.arange(hw + 1, hw + 14, 1.):
                    v = disc(GR, *(q + n_ * o * sg), 1.5, 50)
                    if np.isfinite(v): side.append((o, v)); break
            if side:
                off = float((c - q) @ n_); v = np.interp(off, [-side[0][0], side[-1][0]], [side[0][1], side[-1][1]]) if len(side) == 2 else side[0][1]
                hm[jj, ii] = v; w[jj, ii] = 1.
    ok = np.isfinite(hm)
    if ok.sum() < 6: continue
    zones.append(dict(x=X0 + ci0 * ZS, z=Z0 + cj0 * ZS, nx=nx, nz=nz, h=np.where(ok, np.round((hm - 200) * 100), 0).astype(int).ravel().tolist(), w=np.where(ok, np.round(w * 100), 0).astype(int).ravel().tolist()))

# ------------------------------------------------------------ water near decks: one level per water body, from the lidar (the client levels the water mesh and brings the banks to it)
WW = dict(river=10., stream=3.2, canal=8., drain=1.6, ditch=1.6)
wgeo = []
for i, t, a in ways:
    if t.get('waterway') in WW and not t.get('tunnel'): wgeo.append(LineString(a).buffer(WW[t['waterway']] / 2))
    elif (t.get('natural') == 'water' or t.get('waterway') in ('riverbank', 'dock')) and len(a) > 3: wgeo.append(shapely.make_valid(shapely.Polygon(a)))
for e in els:
    if e['type'] == 'relation' and e.get('tags', {}).get('natural') == 'water':
        ln = [LineString(np.c_[ll2xz(np.array([p['lon'] for p in m['geometry']]), np.array([p['lat'] for p in m['geometry']]))]) for m in e.get('members', []) if m.get('role') == 'outer' and len([p for p in m.get('geometry', []) if p]) > 1]
        wgeo.extend(shapely.ops.polygonize(shapely.ops.unary_union(ln)) if ln else [])
wt = STRtree(wgeo); waters = []
for d in decks:
    ls = LineString(d['p']); hw = d['w'] / 2
    near = wt.query(ls.buffer(hw + 6))
    near = [j for j in near if wgeo[j].intersects(ls.buffer(hw + 6))]
    if not near: continue
    x0, z0, x1, z1 = ls.buffer(hw + 24).bounds; x0, z0 = math.floor(x0), math.floor(z0); nx, nz = int(math.ceil(x1 - x0)) + 1, int(math.ceil(z1 - z0)) + 1
    W_ = shapely.ops.unary_union([wgeo[j] for j in wt.query(shapely.box(x0 - 8, z0 - 8, x0 + nx + 8, z0 + nz + 8))])
    CX, CZ = np.meshgrid(x0 + np.arange(nx) + 0., z0 + np.arange(nz) + 0.); pts = shapely.points(np.c_[CX.ravel(), CZ.ravel()])
    dw = shapely.distance(W_, pts).reshape(nz, nx); dd = shapely.distance(ls, pts).reshape(nz, nx) - hw
    tt = np.clip((dd - 13) / 9, 0, 1); wt_ = 1 - tt * tt * (3 - 2 * tt)
    cells = (dw <= 0) & (dd < 16)
    g = [cell(GR, x, z) for x, z in zip(CX[cells], CZ[cells])]; g = [u for u in g if np.isfinite(u) and u > 100]
    if len(g) < 8:
        g = [cell(TP, x, z) for x, z in zip(CX[cells], CZ[cells])]; g = [u for u in g if np.isfinite(u) and u > 100]
        lv = float(np.percentile(g, 10)) if g else np.nan
    else: lv = float(np.percentile(g, 30))
    if not np.isfinite(lv): continue
    lv = min(lv, float(np.min(d['y'])) - .8)
    waters.append(dict(x=x0, z=z0, nx=nx, nz=nz, l=lv, d=np.minimum(np.round(dw * 10), 60).astype(int), w=np.round(wt_ * 100).astype(int), id=d['id']))
# zones that share water get the same level (one surface under neighbouring decks)
grp = list(range(len(waters)))
def root(a):
    while grp[a] != a: grp[a] = grp[grp[a]]; a = grp[a]
    return a
def wet(q): jj, ii = np.nonzero((q['d'] == 0) & (q['w'] > 50)); return set(zip(ii + q['x'], jj + q['z']))
cellsets = [wet(q) for q in waters]
for a in range(len(waters)):
    for b in range(a + 1, len(waters)):
        if cellsets[a] & cellsets[b]: grp[root(b)] = root(a)
lvls = collections.defaultdict(list)
for k, q in enumerate(waters): lvls[root(k)].append(q['l'])
for k, q in enumerate(waters):
    q['l'] = round(float(np.median(lvls[root(k)])), 2); q['d'] = q['d'].ravel().tolist(); q['w'] = q['w'].ravel().tolist()
print('water zones', len(waters), 'levels', len(lvls))

R2 = lambda v: [round(float(u), 2) for u in np.asarray(v).ravel()]
out = dict(
    rails=[dict(id=r['id'], k=r['k'], p=R2(np.c_[r['p'], r['y']]), f=[int(v) for v in r['f']]) for r in rails],
    decks=[dict(id=d['id'], hw=d['hw'], w=round(d['w'], 1), n=d['n'], p=R2(np.c_[d['p'], d['y']]), over=d['over'], ow=d['ow'], ln=d['ln'], bl=d['bl'], bt=d['bt'], **(dict(ex=1, xw=d['xw']) if d.get('ex') else {})) for d in decks],
    waters=waters,
    cuts=[dict(id=c['id'], hw=c['hw'], w=c['w'], l=c['l'], r=c['r'], sl=int(c['sl']), p=R2(c['p']), s0=c['s0'], s1=c['s1'], deck=c['deck'], bridge=c['bridge'], rail=c['rail']) for c in cuts],
    walls=[dict(k=w['k'], h=w['h'], p=R2(w['p'])) for w in walls],
    culverts=[c for c in culverts if c['y'] == c['y']], zones=[dict(z, s=ZS) for z in zones])
for c in out['culverts']: c['y'] = round(c['y'], 2)
json.dump(out, open(f'{OUT}/structures_ride.json', 'w'), separators=(',', ':'))
print('rails', len(rails), 'decks', len(decks), 'cuts', len(cuts), 'walls', len(walls), 'culverts', len(out['culverts']), 'zones', len(zones), os.path.getsize(f'{OUT}/structures_ride.json') // 1024, 'kB')
for c in cuts:
    if abs(c['p'][len(c['p']) // 2][0]) < 2500 and abs(c['p'][len(c['p']) // 2][1]) < 3000: print('cut', c['id'], c['hw'], c['w'], 'deck', c['deck'], 'road', round(float(c['p'][len(c['p']) // 2][2]), 1), 'at', [round(float(v)) for v in c['p'][len(c['p']) // 2][:2]], 'rail' if c['rail'] else '')
