"""Buildings whose centre lies outside the map but whose footprint reaches in. build_tiles.py draws a building in the tile that holds its centre, so these were dropped whole
(Market Place Mall, OSM w138519993: centre 13 m north of the edge, 12,700 m2 inside). build_tiles.py now cuts such a building at the map edge (edge_clip); this script puts the same
pieces into FINISHED tiles, so that no full rebuild is needed.
  .venv/bin/python pipeline/edge_buildings.py [--apply]      default is a dry run; a second run with --apply changes 0
It reads the same sources as build_tiles.py (Overture, OSM, lidar, NAIP; raw/ must hold them), measures each piece with build_tiles.measure_one, adds the record to its tile
(and the tiles its footprint covers lose trees, props and fences inside it), adds a row to far.cut and trees.bin, and cuts mapped ways that run through it.
Not applied here: clear_building_conflicts (carving off carriageways), which needs the whole road graph of a full build.
Then, in the order of docs/DATA.md "After a rebuild": pipeline/seams.py --check, node tools/pack_bins.mjs."""
import collections, glob, math, os, sys
import numpy as np, shapely
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import build_tiles as bt, changes_2025, facts_rules, paint_flat
T = 256; D = 'public/data'
FIRST_NEW = 60001      # numbers for pieces that a cut makes beyond the first; the first piece keeps the number of its building. 50001 is taken (ways_stage.py), so is every number up to 40131 and the unused ones to 50001
LEGACY = {(50001, (15, 1))}   # records an earlier run of this script made with a number that ways_stage.py also uses: taken out, the same piece comes back under its new number

def candidates():
    """the cut pieces: [(record, home tile, outline)] and the names of what was cut"""
    j, a = paint_flat.read(f'{D}/heights.cut'); m = j['m']
    assert m['step'] == bt.HG
    bt.HGT = a['h'].reshape(m['h'], m['w']) / 100. + m['base']; bt.HX = m['x0']; bt.HZ = m['z0']
    W_, N_, R_ = bt.load_osm(); bt.import_buildings(W_, R_)
    bt.G['facts_outlines'] = facts_rules.outlines(W_)
    with np.load(f'{bt.RAW}/lidar.npz') as l:
        X0, Z0 = int(l['X0']), int(l['Z0']); bld, top, veg = (l[k] for k in ('bld', 'top', 'veg'))
    bt.clean_buildings(bld, X0, Z0)
    edge = shapely.geometry.box(bt.TX0 * T, bt.TZ0 * T, bt.TX1 * T, bt.TZ1 * T)
    cut = sorted((b for b in bt.G['B'] if not bt.in_extent(b['g'].centroid) and b['g'].intersects(edge)), key=lambda b: b['i'])
    # numbers of the new pieces after the first must not move with the data: count from FIRST_NEW in the order of the building number
    bt.G['next_building_id'] = FIRST_NEW
    pieces = [b for b in bt.edge_clip(cut) if not b.get('far')]      # the far-only parts are done by far_rows(); they took numbers after these, which are given back
    bt.G['next_building_id'] = FIRST_NEW + sum(b['i'] >= FIRST_NEW for b in pieces)
    from PIL import Image; Image.MAX_IMAGE_PIXELS = None
    img = np.asarray(Image.open(f'{bt.RAW}/terrain/naip.jpg'))    # the corrected photo that terrain_bake.py takes building colours from
    HERO = bt.hero_hidden(); stats = collections.Counter(); out = []
    for b in pieces:
        out += bt.measure_one(b, bld, top, veg, X0, Z0, img, HERO, stats)
    out = facts_rules.rebuild(out, bt.G['facts_outlines'])
    res = []
    for b in out:
        k = (math.floor(b['g'].centroid.x / T), math.floor(b['g'].centroid.y / T))
        res.append((bt.bmeta(b, k[0] * T, k[1] * T), k, b['g'], b['id']))
    return res, cut, edge

def far_rows(go, cut, edge, res, cnt):
    """far.cut: the row of each cut building (its whole outline, made before the cut) is retired (an empty row, so that no row number moves) and replaced by two rows: the piece inside the map
    and what lies outside it. Without this the mall stood twice in the far view, because far.ts hides a row only when a tile building has the same outline. Rows are found by overlap with the outline."""
    j, A = paint_flat.read(f'{D}/far.cut'); M = j['m']; B = changes_2025.BLOCK
    geo = lambda key, q: shapely.Polygon(np.reshape(q[5:], (-1, 2)) / 10. + np.array([int(v) for v in key.split('_')]) * B)
    want = {}
    for r, k, g, bid in res:
        key, row = changes_2025.far_row(r, k)
        if row: want.setdefault(key, []).append(row)
    for b in cut:
        mine = [r for r, k, g, bid in res if bid == b['id']]
        if not mine: continue
        for p in sorted(bt.polys(shapely.set_precision(b['g'].difference(edge), .01)), key=lambda p: -p.area):
            k = changes_2025.home(p)
            key, row = changes_2025.far_row(dict(mine[0], p=changes_2025.cm(shapely.geometry.polygon.orient(p).exterior, *k), o=[]), k)
            if row: want.setdefault(key, []).append(row)
    mine_rows = {(key, tuple(row)) for key, rows in want.items() for row in rows}
    cut = [b for b in cut if any(bid == b['id'] for _, _, _, bid in res)]      # a building with no piece in the map keeps its far row
    tree = shapely.STRtree([b['g'] for b in cut]); n = 0
    for key, rows in M.items():
        for i, q in enumerate(rows):
            if len(q) < 11 or (key, tuple(q)) in mine_rows: continue
            g = geo(key, q)
            if not g.is_valid: g = g.buffer(0)
            for c in tree.query(g, 'intersects'):
                o = cut[c]['g']
                inter = o.intersection(g).area      # the same outline (IoU over .6), or a part that lies wholly inside it (over .8 of the row)
                if inter / o.union(g).area > .6 or inter > .8 * g.area: rows[i] = [0, 0, 0, 0, 0]; n += 1; break
    cnt['far rows retired'] = n
    for key, rows in want.items():
        for row in rows:
            if row not in M.get(key, []): M.setdefault(key, []).append(row); cnt['far rows added'] += 1
    if go and (n or cnt['far rows added']): paint_flat.write(f'{D}/far.cut', j, A)

def check_numbers(J, cnt):
    """no building number may stand twice in the tiles; a double is a fault (50001 once did)"""
    seen = collections.Counter()
    for f in sorted(glob.glob(f'{D}/t/*.cut')):
        k = tuple(map(int, os.path.basename(f)[:-4].split('_')))
        for b in (J[k][0] if k in J else paint_flat.read(f)[0])['m']['b']: seen[b['i']] += 1
    twice = [i for i, c in seen.items() if c > 1]
    cnt['building numbers'] = len(seen)
    if twice: sys.exit('building numbers stand twice in the tiles: %s' % twice[:10])

def main():
    go = '--apply' in sys.argv; cnt = collections.Counter()
    res, cut, edge = candidates(); cnt['cut buildings'] = len(cut)
    touch = set()
    for r, k, g, _ in res:
        x0, z0, x1, z1 = g.buffer(1).bounds
        touch |= {(a, b) for a in range(math.floor(x0 / T), math.floor(x1 / T) + 1) for b in range(math.floor(z0 / T), math.floor(z1 / T) + 1)}; touch.add(k)
    J = {k: paint_flat.read(f'{D}/t/{k[0]}_{k[1]}.cut') for k in touch if os.path.exists(f'{D}/t/{k[0]}_{k[1]}.cut')}
    ids = {b['i']: (k, b) for k, (j, _) in J.items() for b in j['m']['b']}
    dirty = set()
    for (i, k) in LEGACY:
        at = ids.get(i)
        if at and at[0] == k and at[1].get('c') == 'school':
            J[k][0]['m']['b'].remove(at[1]); ids.pop(i); dirty.add(k); cnt['legacy numbers taken out'] += 1
    for r, k, g, _ in res:
        if k not in J: cnt['no tile'] += 1; continue
        at = ids.get(r['i'])
        if at and not changes_2025.world(at[1], *at[0]).intersects(g): sys.exit('building number %d is a different building in tile %s' % (r['i'], at[0]))
        if at and at[1] == r: continue
        if at and at[0] != k: J[at[0]][0]['m']['b'].remove(at[1]); dirty.add(at[0])
        elif at: J[k][0]['m']['b'].remove(at[1])
        else: cnt['added'] += 1
        if at: cnt['changed'] += 1
        J[k][0]['m']['b'].append(r); ids[r['i']] = (k, r); dirty.add(k)
    geoms = [g for _, k, g, _ in res if k in J]
    changes_2025.clear_inside(J, geoms, dirty, cnt)
    if go:
        for k in dirty: paint_flat.write(f'{D}/t/{k[0]}_{k[1]}.cut', *J[k])
    cnt['tiles'] = len(dirty)
    far_rows(go, cut, edge, res, cnt); changes_2025.far_trees(go, cnt, geoms); changes_2025.ways(go, cnt, [(str(r['i']), g) for r, k, g, _ in res if r['c'] != 'roof'])
    check_numbers(J, cnt)
    print('apply' if go else 'dry run', dict(cnt)); print('changes', sum(v for key, v in cnt.items() if key not in ('cut buildings', 'tiles', 'building numbers')))
    if dirty: print('tiles', ' '.join(f'{a}_{b}' for a, b in sorted(dirty)))

if __name__ == '__main__':
    main()
