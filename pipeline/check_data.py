"""Check decoded map data against the source controls in the geography audit."""
import argparse
import gzip
import json
import math
import os
import sys
import time
from pathlib import Path

import numpy as np
import scipy.ndimage as ndi
import shapely
from shapely import LineString, Point, Polygon, STRtree
from rasterio.features import rasterize
from rasterio.transform import from_origin

from build_tiles import (WATER_DROP, MAX_LEVELS, SLIVER_MIN, STEP_MAX, TRUNK_CLEAR, NO_CARVE, RIM_SMALL, merge_rims, section_width, terrain_steps, FURNITURE, L, T, WILD_SURFACES, corridor_axes, corridor_hits,
                         fence_gap, furniture_conflicts, load_osm, poly, road_width, wild_cover)
from common import OUT, RAW
from paint import bike_sides

SHELTERS = []
CROWNS = []
TREE_PATHS = {'footway','path','cycleway'}
FENCES = {'fence','fence_iron','wall','hedge'}
ROAD_PROBES = [(-888,634,'East Gregory Drive'), (-364,2105,'Hazelwood Drive'),
               (-2058,1966,'Ashley Lane'), (-5378,3390,'Lakeview Drive'),
               (-3362,2145,"O'Donnell Drive")]
STEP_PROBES = [(-1120,-41), (-1152,-41), (-1216,-40.5), (1592,-1581),
               (1649,-529), (2136,-1047), (4096,-943)]


def cut(path):
    data = gzip.decompress(Path(path).read_bytes())
    size = int.from_bytes(data[:4], 'little')
    header = json.loads(data[4:4+size])
    arrays = {
        name: np.frombuffer(data, '<' + dtype, count, 4 + size + offset)
        for name, (dtype, offset, count) in header['a'].items()
    }
    return header['m'], arrays


def world(xz, offset):
    return np.asarray(xz).reshape(-1, 2) / 100 + offset


def read_tiles(out, index, hm, grid, partial):
    buildings, trees, symbols, surfaces = [], [], [], {}
    fences, furniture, wild = [], [], {}
    paint_triangles, paint_area, ground_triangles, mesh_error = 0, 0., 0, 0.
    for tx in range(index['x0'], index['x1']):
        for tz in range(index['z0'], index['z1']):
            offset = np.array([tx*T, tz*T])
            path=out / 't' / f'{tx}_{tz}.cut'
            if partial and not path.exists():
                continue
            meta, a = cut(path)
            surfaces[tx, tz] = a['sf'].reshape(T, T).copy()
            if 'wg' in a:
                wild[tx,tz] = a['wg'].reshape(T,T)
            fences.extend(LineString(np.asarray(r[2:]).reshape(-1,2)+offset)
                          for r in meta.get('f',[]) if r[0] in FENCES)
            furniture.extend((kind, x+offset[0], z+offset[1], tags[0] if tags else {})
                             for kind,x,z,*tags in meta.get('p',[]) if kind in FURNITURE)
            SHELTERS.extend((x+offset[0], z+offset[1]) for kind,x,z,*tags in meta.get('p',[]) if kind=='shelter')
            mesh=a['gp'].reshape(-1,3).astype(float)/100
            high=~np.isin(a['gl'],[0,1,2,3])
            observed=mesh[:,1]+meta['base']-high*.12
            reference=sample_grid(grid,mesh[:,0]+offset[0],mesh[:,2]+offset[1],hm['x0'],hm['z0'],hm['step'])
            # W4/K8: a water vertex lies between the bank level (shore) and WATER_DROP below it (BANK metres in); every other vertex must match the terrain
            err=np.where(a['gl']==L['water'],np.maximum(np.maximum(reference-WATER_DROP-observed,observed-reference),0),np.abs(observed-reference))
            # corners used by upright faces only (pipeline/seams.py): the top at walk level, the foot 20 cm lower, nothing in between. All others are ground
            tri=a['gi'].reshape(-1,3).astype(int); q=a['gp'].reshape(-1,3)[:,[0,2]].astype(np.int64)[tri]
            flat=np.zeros(len(mesh),bool); flat[tri[(q[:,1,0]-q[:,0,0])*(q[:,2,1]-q[:,0,1])!=(q[:,1,1]-q[:,0,1])*(q[:,2,0]-q[:,0,0])]]=True
            err=np.where(flat,err,np.minimum(err,np.abs(observed+.2-reference)))
            # at a tile border the foot may stand in the next tile's water
            rim=~flat&((a['gp'].reshape(-1,3)[:,[0,2]]%(T*100)==0).any(1)); err=np.where(rim&(observed<=reference+.05)&(observed>=reference-WATER_DROP-.6),np.minimum(err,.0),err)
            mesh_error=max(mesh_error,np.max(err))
            ground_triangles+=len(a['gi'])//3
            for b in meta['b']:
                g = Polygon(world(b['p'], offset), [world(p, offset) for p in b.get('o', [])])
                buildings.append((b, g if g.is_valid else shapely.make_valid(g)))
            if 'tr' in a:
                r = a['tr'].reshape(-1, 6)
                trees.extend(zip(world(r[:, :2], offset), (r[:, 5] & 2) != 0))
                CROWNS.extend((x, z, rr/100, bool(f & 2)) for (x, z), rr, f in zip(world(r[:, :2], offset), r[:, 3], r[:, 5]))
            for x, z, angle, kind in meta.get('sy', []):
                symbols.append((x + offset[0], z + offset[1], angle, kind))
            if 'bi' in a:
                tri = a['bp'].reshape(-1, 3)[a['bi'].reshape(-1, 3)][:, :, [0, 2]].astype(float)
                delta = tri[:, 1:] - tri[:, :1]
                paint_area += np.abs(delta[:, 0, 0]*delta[:, 1, 1] - delta[:, 0, 1]*delta[:, 1, 0]).sum()/20000
                paint_triangles += len(tri)
    return buildings, trees, symbols, surfaces, paint_triangles, paint_area, ground_triangles, mesh_error, fences, furniture, wild


def surface_at(surfaces, x, z):
    return surfaces[math.floor(x/T), math.floor(z/T)][math.floor(z) % T, math.floor(x) % T]


def sample_surfaces(surfaces, points):
    """Batch metre-pixel lookups. -1 means beyond the available map."""
    coords = np.floor(points).astype(int)
    tiles = coords // T
    keys = tiles[:,0]*65536 + tiles[:,1]
    order = np.argsort(keys)
    groups = np.split(order, np.flatnonzero(np.diff(keys[order]))+1)
    classes = np.full(len(points), -1, dtype=np.int16)
    for g in groups:
        if len(g) and (sf := surfaces.get(tuple(tiles[g[0]]))) is not None:
            x,z = (coords[g] % T).T
            classes[g] = sf[z,x]
    return classes


def road_samples(edges):
    """Follow the rider's offset in both directions, away from segment ends."""
    samples, ids = [], []
    for i,e in enumerate(edges):
        p = np.asarray(e['p']).reshape(-1,2)
        vec = np.diff(p,axis=0)
        for a, v, length in zip(p, vec, np.linalg.norm(vec,axis=1)):
            if length < 1:
                continue
            n = math.ceil(length/5)
            centres = a + ((np.arange(n)+.5)/n)[:,None]*v
            lane_offset = max(0,min(e['w']/2-(1 if e.get('bl') else 1.4),3.2))
            offsets = np.array([-v[1],v[0]])/length * lane_offset
            samples.append(np.stack((centres,centres+offsets,centres-offsets),axis=1))
            ids.extend([i]*len(centres))
    return np.concatenate(samples), np.array(ids)


def deck_footprints():
    """Drawn deck surfaces (structures.ts): each deck way plus the 2.3 m approach slab at both ends, as wide as the deck. A way on a deck has no ground class under it on purpose."""
    f=Path(OUT)/'structures_ride.json'; out=[]
    for d in json.loads(f.read_text())['decks']:
        a=np.asarray(d['p'],float).reshape(-1,3)[:,:2].copy()
        if len(a)<2: continue
        for e,q in ((0,1),(-1,-2)):
            u=a[e]-a[q]; a[e]=a[e]+u/(np.hypot(*u) or 1.)*2.3
        out.append(LineString(a).buffer(d['w']/2+.4,cap_style='flat'))
    return out


def deck_mask(points, decks):
    """True where a point lies on a drawn deck."""
    if not len(decks): return np.zeros(len(points),bool)
    tree=STRtree(decks); pi,_=tree.query(shapely.points(points),predicate='within')
    m=np.zeros(len(points),bool); m[pi]=True; return m


def off_pavement(classes):
    return (classes != -1) & ~np.isin(classes, [0,1,2,3,4,5,6])


def height_jump(ground, points, directions, valid=None):
    before = ground(points)
    after = ground(points[:,None,:]+directions)
    changes = np.abs(after-before[:,None])
    return np.max(changes if valid is None else np.where(valid, changes, 0))


def check_second_round(report, edges, xy, confirmed, ways, relations, surfaces, fences, furniture, wild,
                       hm, grid, exceptions):
    axes, half, _ = corridor_axes([e for e in edges if e['h'] in TREE_PATHS])
    path_tree=STRtree(axes)
    hits=np.unique(corridor_hits(shapely.points(xy),axes,half,path_tree,.50)[0])
    surveyed=xy[hits[confirmed[hits]]]
    if exceptions:
        np.savetxt(exceptions, surveyed, fmt='%.2f', header='Surveyed tree centres x z, in metres')
    examples=[int(np.count_nonzero(np.linalg.norm(xy[hits]-p,axis=1)<=3)) for p in [(237,229),(-398,939),(981,577),(973,-1199)]]
    sample_axes=np.array([LineString([(0,0),(5,0)])])
    control=corridor_hits(shapely.points([[2,1.49],[2,1.51]]),sample_axes,np.array([1.]),STRtree(sample_axes),.5)
    report('D9', confirmed[hits].all(), f'inferred={len(hits)-len(surveyed)} surveyed={len(surveyed)} named_hits_within_3m={examples}',
           len(axes)>1000 and np.array_equal(control,[[0],[0]]))

    def ground(p):
        x,z=np.moveaxis(p,-1,0)
        return sample_grid(grid,x,z,hm['x0'],hm['z0'],hm['step'])
    angle=np.arange(16)*math.tau/16
    directions=np.column_stack((np.cos(angle),np.sin(angle)))*.3
    dx,dz=np.meshgrid(np.arange(-2,2.1,.25),np.arange(-2,2.1,.25))
    around=np.c_[dx.ravel(),dz.ravel()]
    # Check the baked heightfield before the runtime's separately authored cuts.
    steps=[height_jump(ground, around+p, directions) for p in STEP_PROBES]
    report('D10', max(steps)<.7, f'baked_max_jump_over_0.30m={np.round(steps,3).tolist()}',
           height_jump(lambda p: 4*(p[...,0]>0), np.array([[0,0]]), directions)==4)

    streets=[e for e in edges if e['h'] in {'residential','tertiary','secondary','unclassified'}]
    samples,ids=road_samples(streets)
    classes=sample_surfaces(surfaces,samples.reshape(-1,2)).reshape(-1,3)
    raw=off_pavement(classes); flat=samples.reshape(-1,2)
    on_deck=deck_mask(flat,deck_footprints()).reshape(-1,3)
    bad=raw&~on_deck          # a lane sample on a drawn deck is pavement (the deck is drawn by structures.ts)
    missing_deck=(raw&~deck_mask(flat,[]).reshape(-1,3)).any()    # control: with the decks removed the same samples must fail
    named=[]
    for x,z,name in ROAD_PROBES:
        near=np.linalg.norm(samples[:,0]-[x,z],axis=1)<22
        belongs=np.array([e.get('n')==name for e in streets])[ids]
        sample=near&belongs
        named.append((int(bad[sample].sum()), int((classes[sample]>=0).sum())))
    median_widths=sorted({e['w'] for e in streets if e.get('n')=='North Willis Avenue' and e.get('l')==1})
    report('D11', not bad.any() and median_widths==[5.2],
           f'off_pavement_centre_right_left={bad.sum(axis=0).tolist()} on_decks={int((raw&on_deck).sum())} named_bad/tested={named} Willis_widths_m={median_widths}',
           all(count for _,count in named) and bool(median_widths) and off_pavement(np.array([0,7,-1])).tolist()==[False,True,False] and bool(missing_deck))

    axes,half,kinds=corridor_axes(edges,at_grade=True)
    axis_tree=STRtree(axes)
    paths=np.asarray(fences,dtype=object)
    fence_tree=STRtree(paths)
    gap_count=blocked=0
    for _,tags,coords,_ in ways:
        if tags.get('barrier') not in FENCES:
            continue
        line=LineString(coords)
        gap=fence_gap(line,axes,half,axis_tree)
        if gap is None:
            continue
        # Match each source fence before measuring surviving length in its gap.
        expected=line.intersection(gap.buffer(-.02))
        gap_count+=not expected.is_empty
        nearby=paths[fence_tree.query(expected,'dwithin',distance=.025)]
        overlap=shapely.length(shapely.intersection(nearby,expected.buffer(.025)))
        blocked+=any(overlap>.10)
    sample_fence=LineString([(2,-4),(2,4)])
    gap=fence_gap(sample_fence,sample_axes,np.array([1.]),STRtree(sample_axes))
    report('D12', blocked==0, f'blocked_crossings={blocked} source_fences_with_gaps={gap_count}',
           gap_count>10 and abs(sample_fence.intersection(gap).length-2.62)<.01)

    bad_props,bypass=furniture_conflicts(furniture,axes,half,kinds)
    tagged = np.array([p[3].get('passage')=='1.5' for p in furniture])
    control_props=[('lamp',2,0,{}),('bollard',2,0,{}),('pole',2,2,{})]
    prop_control=furniture_conflicts(control_props,sample_axes,np.array([1.]),np.array(['footway']))
    report('D13', not bad_props.any() and np.array_equal(tagged,bypass),
           f'obstructions={bad_props.sum()} bollards_requiring_bypass={bypass.sum()} valid_tags={(tagged&bypass).sum()}',
           len(furniture)>50 and np.array_equal(prop_control,[[1,0,0],[0,1,0]]))

    areas=[poly(a) for _,t,a,_ in ways if wild_cover(t)]
    areas += [g if g.is_valid else g.buffer(0) for _,t,g in relations if wild_cover(t)]
    areas=[g for g in areas if g is not None and not g.is_empty]
    area_tree=STRtree(areas)
    missing=extra=expected_pixels=0
    for (tx,tz), sf in surfaces.items():
        ox,oz=tx*T,tz*T
        tile_bounds=shapely.box(ox,oz,ox+T,oz+T)
        nearby=area_tree.query(tile_bounds,'intersects')
        observed=wild.get((tx,tz))
        if not len(nearby):
            if observed is not None:
                extra+=np.count_nonzero(observed)
            continue
        expected=rasterize(((areas[i],1) for i in nearby),out_shape=(T,T),dtype='uint8',
                           transform=from_origin(ox,oz,1,-1)).astype(bool)
        expected&=np.isin(sf,WILD_SURFACES)
        expected_pixels+=expected.sum()
        if observed is None:
            missing+=expected.sum()
        else:
            missing+=np.count_nonzero(expected & (observed!=1))
            extra+=np.count_nonzero((~expected & (observed!=0)) | (observed>1))
    report('D14', missing==extra==0, f'wild_m2={expected_pixels-missing} missing_m2={missing} unexpected_m2={extra} marked_tiles={len(wild)}',
           expected_pixels>10000 and wild_cover({'planting':'prairie'}) and not wild_cover({'name':'Prairie Path','highway':'path'}))


def tree_violations(roof, blocked, mapped):
    return roof, blocked & ~mapped


def sample_grid(h, x, z, x0, z0, step):
    u, v = (x-x0)/step, (z-z0)/step
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u-i, v-j
    return (1-b)*((1-a)*h[j, i] + a*h[j, i+1]) + b*((1-a)*h[j+1, i] + a*h[j+1, i+1])


def roof_prediction(b, g, xz):
    if not b.get('r'):
        return b['y'] + b['h']
    a = np.array([math.cos(b['ra']), math.sin(b['ra'])])
    p = np.column_stack((a, [-a[1], a[0]]))
    r = shapely.get_coordinates(g) @ p
    lo, hi = r.min(axis=0), r.max(axis=0)
    xy = np.abs(xz @ p - (lo+hi)/2)
    half = (hi-lo)/2
    fraction = 1 - xy[:, 1]/max(.5, half[1])
    if b['r'] == 2:
        fraction = np.minimum(fraction, (half[0]-xy[:, 0])/max(.5, half[1]))
    return b['y'] + b['h'] + b['rh']*np.maximum(-.5, fraction)


def roof_control(buildings, lidar, x0, z0, xy, radius):
    anchor=Point(xy)
    nearby = [(b, g) for b, g in buildings if g.distance(anchor) < radius]
    named = next((b.get('n') for b, g in nearby if g.covers(anchor)), None)
    if named:
        nearby = [(b, g) for b, g in nearby if b.get('n') == named]
    chunks = []
    for b, g in nearby:
        i, j, k, l = np.floor(g.bounds).astype(int) - [x0, z0, x0, z0]
        v = lidar[j:l+2, i:k+2]
        row, col = np.nonzero(v > 0)
        pts = np.c_[col+i+x0+.5, row+j+z0+.5]
        mask = shapely.contains_xy(g, *pts.T)
        if mask.any():
            chunks.append(np.abs(roof_prediction(b, g, pts[mask])-v[row[mask], col[mask]]))
    err = np.concatenate(chunks) if chunks else np.array([np.inf])
    return len(nearby), np.mean(err), len(err)


def overlap_pairs(geometries):
    left, right = STRtree(geometries).query(geometries, 'intersects')
    mask = left < right
    a, b = left[mask], right[mask]
    areas = shapely.area(shapely.intersection(geometries[a], geometries[b]))
    return (areas > .5).sum(), areas.max(initial=0)


def signed_offset(line, point):
    s = line.project(point)
    a = line.interpolate(max(0, s-.1))
    b = line.interpolate(min(line.length, s+.1))
    cross = (b.x-a.x)*(point.y-a.y)-(b.y-a.y)*(point.x-a.x)
    return math.copysign(point.distance(line), cross)


def stencil_sides(ways,symbols):
    lines, specifications = [], []
    for way_id,tags,coords,_ in ways:
        if tags.get('highway') in ('footway','path','cycleway','service',None):
            continue
        sides={side:kind for side,kind in bike_sides(tags).items() if kind in ('lane','track')}
        if sides:
            lines.append(LineString(coords))
            specifications.append((road_width(tags,way_id)/2,sides))
    tree=STRtree(lines)
    wrong=matched=0
    for x,z,angle,kind in symbols:
        if kind not in (0,9):
            continue
        p=Point(x,z)
        fits=[]
        for i in tree.query(p,'dwithin',distance=20):
            line=lines[i]
            along=line.project(p)
            if not 3<along<line.length-3:
                continue
            a,b=line.interpolate(along-1),line.interpolate(along+1)
            if abs(math.cos(angle-math.atan2(b.y-a.y,b.x-a.x)))<.98:
                continue
            half,sides=specifications[i]
            offset=signed_offset(line,p)
            for side,label in sides.items():
                if kind!=(9 if label=='track' else 0):
                    continue
                error=abs(abs(offset)-(half-(.5 if kind==9 else .8)))
                if error<.35:
                    fit_side='R' if offset>0 else 'L'
                    fits.append((error,fit_side in sides,len(sides)==1))
        fits.sort()
        if fits and (len(fits)==1 or fits[1][0]-fits[0][0]>.10) and fits[0][2]:
            matched+=1
            wrong+=not fits[0][1]
    return wrong,matched


def bad_extent(edges, nodes, limits, exits):
    x0, z0, x1, z1 = limits
    outside = lambda a: np.any((a < [x0, z0]) | (a > [x1, z1]))
    edge_bad = sum(outside(np.asarray(e['p']).reshape(-1, 2)) for e in edges)
    node_bad = sum(outside(n) for n in nodes)
    ends = {e[k] for e in edges for k in ('a', 'b')}
    boundary = {i for i in ends if nodes[i][0] in (x0, x1) or nodes[i][1] in (z0, z1)}
    return edge_bad, node_bad, len(boundary ^ set(exits))


COVER_TILES = [('quad',0,0),('quad south',0,1),('Prairie St',-7,2),('west Urbana',5,2),('West Side Park',-7,-4),
               ('downtown Champaign',-5,-4),('downtown Urbana',7,-1),('Crystal Lake Park',5,-5),
               ('new subdivision',10,-9),('farmland',-2,11)]
COVER_TOLERANCE, COVER_MISSED, COVER_CONTROL = .05, .22, .15


def cover_stats(canopy, crowns):
    """Share of the tile under lidar canopy, under drawn crowns, and of the canopy no crown reaches."""
    return canopy.mean(), crowns.mean(), (canopy & ~crowns).sum()/max(1, canopy.sum())


def cover_violation(canopy, crowns):
    c, k, missed = cover_stats(canopy, crowns)
    return abs(k-c) > COVER_TOLERANCE or missed > COVER_MISSED


def crown_raster(trees, ox, oz):
    """Union of crown discs (x z r in metres, world frame) on the 1 m grid of the tile at (ox, oz)."""
    mask = np.zeros((T, T), bool)
    X, Y = np.meshgrid(np.arange(T)+.5+ox, np.arange(T)+.5+oz)
    for x, z, r in trees:
        i, j = int(x-ox), int(z-oz); k = int(math.ceil(r))+1
        j0, j1, i0, i1 = max(j-k, 0), min(j+k+1, T), max(i-k, 0), min(i+k+1, T)
        if j0 >= j1 or i0 >= i1: continue
        mask[j0:j1, i0:i1] |= (X[j0:j1, i0:i1]-x)**2+(Y[j0:j1, i0:i1]-z)**2 < r*r
    return mask


def lidar_canopy(veg, ground, buildings, ox, oz, gx, gz, bld=None):
    """Canopy over 3 m, not building, on one tile, from the 1 m lidar grids. With bld (roof returns): leaves at least 2 m above a roof, 3 x 3 m or more of them, are canopy too."""
    r0, c0 = oz-gz, ox-gx
    v = veg[r0:r0+T, c0:c0+T].astype(float); g = ground[r0:r0+T, c0:c0+T].astype(float)
    g = np.where(np.isfinite(g) & (g > 0), g, np.nan); g = np.where(np.isfinite(g), g, np.nanmedian(g))
    roof = rasterize([b for b in buildings if not b.is_empty], out_shape=(T, T), transform=from_origin(ox, oz, 1, -1), dtype='uint8').view(bool) if buildings else np.zeros((T, T), bool)
    h = v-g
    canopy = ndi.binary_closing((h > 3) & (h < 42) & ~roof, iterations=1) & ~roof
    if bld is not None: b = bld[r0:r0+T, c0:c0+T].astype(float); canopy |= ndi.binary_opening((b > 0) & (v > b+2) & (h < 42), np.ones((3, 3)))
    return canopy


def check_cover(report, out):
    """D15: drawn crowns cover as much of each tile as the lidar canopy does, and leave little of it bare.
    Wall edges, wires, poles and stray returns are no canopy: the rules of tree_filter.py, cell by cell. Proof (2026-12-22): of 80 random missed cells in downtown Champaign and farmland
    22 were trees in the raw lidar, none of them is left out here; of the cells under surveyed crowns 0.16 % are. Control: the same tiles with 15 % of their trees deleted must fail."""
    import tree_filter
    rows, lines, deleted, rng = [], [], [], np.random.default_rng(15)
    with np.load(Path(RAW) / 'lidar.npz') as source:
        gx, gz, veg, ground, bld = int(source['X0']), int(source['Z0']), source['veg'], source['grnd'], source['bld']
    def tile_trees(tx, tz):
        path = out / 't' / f'{tx}_{tz}.cut'
        if not path.exists(): return [], []
        meta, a = cut(path)
        polys = []
        for b in meta.get('b', []):
            rings = [np.asarray(b['p']).reshape(-1, 2)/100+(tx*T, tz*T)] + [np.asarray(o).reshape(-1, 2)/100+(tx*T, tz*T) for o in b.get('o', [])]
            if len(rings[0]) > 2: polys.append(Polygon(rings[0], rings[1:]).buffer(0))
        t = a['tr'].reshape(-1, 6).astype(float) if 'tr' in a else np.zeros((0, 6))
        return polys, [(tx*T+x/100, tz*T+z/100, r/100) for x, z, _, r, _, _ in t]
    worst, control_canopy = None, None
    for name, tx, tz in COVER_TILES:
        polys, own = tile_trees(tx, tz)
        near = list(own)
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                if dx or dz: near += tile_trees(tx+dx, tz+dz)[1]
        canopy = lidar_canopy(veg, ground, polys, tx*T, tz*T, gx, gz, bld)
        judged = ~tree_filter.not_canopy(tx, tz, canopy); canopy &= judged      # cells left out count on neither side
        crowns = crown_raster(near, tx*T, tz*T) & judged
        deleted.append(cover_violation(canopy, crown_raster([q for q in near if rng.random() > COVER_CONTROL], tx*T, tz*T) & judged))
        c, k, m = cover_stats(canopy, crowns)
        rows.append(cover_violation(canopy, crowns))
        lines.append(f'{name} {c:.0%}/{k:.0%}/{m:.0%}')
        if control_canopy is None or canopy.sum() > control_canopy.sum(): control_canopy = canopy
    # Control: the same canopy with no crowns, and with a crown set that is the canopy itself.
    control = cover_violation(control_canopy, np.zeros_like(control_canopy)) and not cover_violation(control_canopy, control_canopy)
    tree_filter._L.clear()
    report('D15', not any(rows), 'lidar/crowns/missed ' + ', '.join(lines) + f' | with 15 % of trees deleted {sum(deleted)} of {len(deleted)} tiles fail', control and sum(deleted) >= len(deleted)//2 and control_canopy.sum() > 5000)


ROUND3_STEPS = [(1695,3583),(949,1837),(-797,-497),(-766,-495),(1785,-619),(1523,-1964),(-2514,-2813),(-2530,-2766),(-4961,-999),(-5104,-623)]


def check_round3(report, edges, xy, mapped, buildings, graph_nodes, surfaces, grid, hm, bridges):
    """Round three (2026-12-22): K1 roof levels, D16 trunks, T2 rim crowns, K16/K24 buildings, K23 terrain, B1 decks."""
    # K1/V6: roof sections of one source building: at most MAX_LEVELS, none narrower than SLIVER_MIN (hero landmark footprints exempt)
    groups = {}
    for b, g in buildings:
        if b.get('pt') and b.get('sid'): groups.setdefault((b['sid'], b['c']), []).append(g)
    over = [k for k, v in groups.items() if len(v) > MAX_LEVELS]
    thin = [k for k, v in groups.items() if min(section_width(q) for g in v for q in (g.geoms if hasattr(g, 'geoms') else [g])) < SLIVER_MIN-.35]
    report('K1', not over and len(thin) <= .02*max(1, len(groups)), f'sectioned_buildings={len(groups)} over_{MAX_LEVELS}_levels={len(over)} with_section_under_{SLIVER_MIN:g}m={len(thin)}',
           len(groups) > 100 and section_width(shapely.box(0, 0, 2, 30)) < SLIVER_MIN and section_width(shapely.box(0, 0, 9, 30)) > SLIVER_MIN)
    # D16: no trunk inside the carriageway or against it (road half width + TRUNK_CLEAR), unless the move was refused (building, water, over 3.5 m)
    drive = [e for e in edges if e['h'] not in ('footway','path','cycleway','pedestrian','track','steps','bridleway') and not e.get('grade')]
    axes = np.array([LineString(np.asarray(e['p']).reshape(-1,2)) for e in drive], dtype=object); half = np.array([e['w']/2 for e in drive])
    tr = STRtree(axes); pts = shapely.points(xy); i, j = tr.query(pts, 'dwithin', distance=half.max()+TRUNK_CLEAR)
    d = shapely.distance(pts[i], axes[j]); inside = np.unique(i[d < half[j]-.3]); against = np.unique(i[d < half[j]+TRUNK_CLEAR-.25])
    probe = shapely.points([(-1317.0, -938.0), (-2309.0, -339.0), (-5311.0, 790.0), (-5267.0, 1343.0)])
    pi, pj = tr.query(probe, 'dwithin', distance=half.max()+TRUNK_CLEAR)
    near_probe = sum(1 for k in against if min(math.hypot(xy[k][0]-q.x, xy[k][1]-q.y) for q in probe) < 40)
    ctrl = shapely.distance(shapely.points([(0., 0.)]), LineString([(-10, 0), (10, 0)])) < 4.3+TRUNK_CLEAR
    report('D16', len(inside) <= 20 and len(against) <= 100, f'trunks_in_carriageway={len(inside)} trunks_against_kerb={len(against)} of {len(xy)} near_the_reported_places={near_probe}', bool(ctrl) and len(xy) > 10000)
    # T2: small crowns that lie on a bigger crown's rim were merged. Rebuild the rule on the drawn crowns and count what is left.
    # (needs radii: xy only holds centres, so use the stored radii passed through the global CROWNS)
    rows = CROWNS
    if rows:
        before = len(rows); kept = merge_rims([(x, z, 5., r, '', '', 1 if m else 0) for x, z, r, m in rows]); left = before-len(kept)
        small = sum(1 for _, _, r, m in rows if r < RIM_SMALL and not m)
        report('T2', left <= .13*max(1, small), f'unmerged_rim_fragments={left} small_unsurveyed_crowns={small} of {before} crowns',
               len(merge_rims([(0., 0., 5., 4., '', '', 0), (3.5, 0., 5., 1.2, '', '', 0)])) == 1 and before > 10000)
    # K16/K24: one shelter, not two; no building across a carriageway
    sh = shapely.points(np.array(SHELTERS).reshape(-1, 2)) if SHELTERS else shapely.points(np.zeros((0, 2)))
    twice = sum(1 for b, g in buildings if b['c'] == 'shelter' and len(sh) and shapely.dwithin(g, sh, 2.5).any())
    geoms = np.array([g for b, g in buildings], dtype=object); bt = STRtree(geoms); across = 0
    for e, ls, h in zip(drive, axes, half):
        if e['h'] == 'service':      # aisles and driveways hug walls: only a centre line through the building counts
            for q in bt.query(ls, 'intersects'):
                if buildings[q][0]['c'] not in NO_CARVE and ls.intersection(geoms[q]).length > 3.5: across += 1
            continue
        for q in bt.query(ls.buffer(h-.3), 'intersects'):
            if buildings[q][0]['c'] not in NO_CARVE and ls.buffer(h-.3).intersection(geoms[q]).area > 8: across += 1
    report('K16', twice == 0 and across == 0, f'shelter_boxes_with_a_shelter_prop={twice} buildings_over_a_carriageway={across}',
           len(sh) > 50 and shapely.dwithin(shapely.box(0, 0, 2, 2), shapely.points([(3., 1.)]), 2.5).any())
    # K23: no cell of the 8 m height grid differs from a neighbour by more than STEP_MAX (+ rounding), none stands off its neighbours' median
    dx = np.abs(np.diff(grid, axis=1)).max(); dz = np.abs(np.diff(grid, axis=0)).max()
    p = np.pad(grid, 1, mode='edge'); nb = np.stack([p[1+a:p.shape[0]-1+a, 1+b:p.shape[1]-1+b] for a in (-1,0,1) for b in (-1,0,1) if a or b]); med = np.median(nb, axis=0)
    spikes = int(((np.abs(grid-med) > .85) & ((np.abs(nb-med) < .5).sum(0) >= 6)).sum())
    at = []
    for x, z in ROUND3_STEPS:
        i, jj = int((x-hm['x0'])/hm['step']), int((z-hm['z0'])/hm['step']); w = grid[jj-1:jj+3, i-1:i+3]; at.append(round(float(max(np.abs(np.diff(w, axis=0)).max(), np.abs(np.diff(w, axis=1)).max())), 2))
    demo = terrain_steps(np.array([[0., 0., 0.], [0., 9., 0.], [0., 0., 0.]]))
    report('K23', max(dx, dz) <= 2.5 and max(at) <= STEP_MAX+.1 and spikes <= 60, f'max_step_m={max(dx,dz):.2f} limit={STEP_MAX} spikes={spikes} at_the_ten_places_max_m={max(at)}',
           np.abs(np.diff(demo, axis=1)).max() <= STEP_MAX+.02 and np.abs(np.diff(np.array([[0., 5.]]), axis=1)).max() > STEP_MAX)
    # B1: nine interior samples of every bridge deck read as a deck surface, never water
    water, total, bad, spans = L['water'], 0, 0, 0
    for br in bridges:
        if br['hw'] not in ('footway','path','cycleway','pedestrian','track','service','residential','tertiary','secondary','primary','unclassified','living_street','trunk','road') or len(br['p']) < 2: continue
        ls = LineString(br['p']); 
        if ls.length < 10: continue
        spans += 1; s = np.array([ls.interpolate(f, normalized=True).coords[0] for f in np.linspace(.1, .9, 9)])
        c = sample_surfaces(surfaces, s); total += len(c); bad += int((c == water).sum() > 0)
    report('B1', bad == 0, f'decks_checked={spans} decks_with_a_water_sample={bad}', spans > 80 and sample_surfaces({(0,0): np.full((T, T), water, 'u1')}, np.array([[5., 5.]]))[0] == water)


def main():
    start = time.monotonic()
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('data',nargs='?',default=OUT,type=Path)
    parser.add_argument('--partial',action='store_true',help='Check a sample from ONLY that covers all named controls.')
    parser.add_argument('--surveyed-path-trees',type=Path,help='Write the surveyed tree exceptions to this file.')
    args=parser.parse_args()
    out=args.data
    index = json.loads((out / 'index.json').read_text())
    hm,h=cut(out / 'heights.cut')
    grid=h['h'].reshape(hm['h'],hm['w']).astype(float)/100+hm['base']
    buildings,trees,symbols,surfaces,paint_triangles,paint_area,ground_triangles,mesh_error,fences,furniture,wild=read_tiles(out,index,hm,grid,args.partial)
    graph, _ = cut(out / 'graph.cut')
    ways, nodes_osm, relations = load_osm()
    geoms = np.array([g for b, g in buildings], dtype=object)
    bt = STRtree(geoms)
    xy = np.array([p for p, m in trees])
    mapped = np.array([m for p, m in trees])
    points = shapely.points(xy)
    failed = []

    def report(name, ok, values, control):
        failed.append(not (ok and control))
        print(f"{'FAIL' if failed[-1] else 'PASS'} {name} {values} | control={'ok' if control else 'FAIL'}", flush=True)

    aisles = [LineString(a).buffer(road_width(t)/2) for _, t, a, _ in ways if t.get('service') == 'parking_aisle']
    roof = np.isin(np.arange(len(xy)), bt.query(points, 'within')[0])
    aisle = np.isin(np.arange(len(xy)), STRtree(aisles).query(points, 'intersects')[0])
    sf = np.array([surface_at(surfaces, x, z) for x, z in xy])
    blocked = np.isin(sf, [L['road'], L['service'], L['water']]) | aisle
    surveyed={(round(x,2),round(z,2)) for _,t,x,z in nodes_osm if t.get('natural')=='tree'}
    confirmed=mapped&np.array([tuple(np.round(p,2)) in surveyed for p in xy])
    rb, sb = tree_violations(roof, blocked, confirmed)
    controls = tree_violations(np.array([1, 0, 0], bool), np.ones(3, bool), np.array([1, 0, 1], bool))
    report('D1', not (rb.any() or sb.any()), f'roof={rb.sum()} restricted_surface={sb.sum()} mapped_surface_exceptions={(blocked & confirmed).sum()}',
           len(xy) > 10000 and np.array_equal(controls, [[1, 0, 0], [0, 1, 0]]))

    with np.load(Path(RAW) / 'lidar.npz') as source:
        gx, gz = int(source['X0']), int(source['Z0'])
        ground = source['grnd']
        errors, bases, support = [], [], []
        for x, z in [(-1037.30, -276.62), (-990.76, -73.76)]:
            r, c = math.floor(z-gz), math.floor(x-gx)
            patch = ground[r-12:r+13, c-12:c+13]
            level = np.nanmedian(patch)
            errors.append(abs(float(sample_grid(grid, x, z, hm['x0'], hm['z0'], hm['step'])) - level))
            near = bt.query(Point(x, z), 'dwithin', distance=2)
            bases.append(min((abs(buildings[i][0]['y']-level) for i in near), default=np.inf))
            support.append(int(np.isfinite(patch).sum()))
        del ground
        report('D2', max(errors+bases) <= 1.75 and mesh_error<.05,
               f'DEM_error_m={np.round(errors,2)} base_error_m={np.round(bases,2)} mesh_max_gap_m={mesh_error:.3f} lidar_cells={support}',
               min(support) >= 25 and sample_grid(np.array([[10., 12.], [10., 12.]]), 1, 1, 0, 0, 2) == 11)
        lidar = source['bld']
        count, err, samples = roof_control(buildings, lidar, gx, gz, (-480.08, -76.12), 35)
        arm_count, arm, arm_samples = roof_control(buildings, lidar, gx, gz, (-303.03, 545.33), 40)
        del lidar
    here=[b for b,_ in buildings if b.get('n')=='HERE Champaign']
    provenance=bool(here) and all(b.get('pt') and b.get('sid') for b in here) and len({(b['sid'],b['c']) for b in here})==1
    report('D3', 2 <= count <= 5 and err < 6 and provenance,
           f'HERE_parts={count} mean_lidar_error_m={err:.2f} lidar_cells={samples} shared_source={provenance}',
           samples > 200 and roof_prediction({'h': 5, 'y': 200}, None, None) == 205)

    tags = {'gable': 1, 'gabled': 1, 'hip': 2, 'hipped': 2, 'flat': 0}
    tagged = [(b, tags[b['rs']]) for b, g in buildings if b.get('rs') in tags]
    mismatches = sum(b.get('r', 0) != r for b, r in tagged)
    across=Polygon(next(a for id,t,a,_ in ways if id==1273906576 and t.get('roof:orientation')=='across'))
    orientation_matches=[(b,g) for i in bt.query(across,'intersects') for b,g in [buildings[i]]
                         if across.intersection(g).area>.8*across.area and b.get('r')]
    orientation_error=None
    if orientation_matches:
        b,g=orientation_matches[0]
        rect=np.asarray(g.minimum_rotated_rectangle.exterior.coords)
        e=np.diff(rect[:3],axis=0)
        along=e[np.argmax(np.linalg.norm(e,axis=1))]
        angle=math.atan2(along[1],along[0])+math.pi/2
        orientation_error=math.degrees(abs(math.remainder(b['ra']-angle,math.pi)))
    orientation_ok=args.partial or (orientation_error is not None and orientation_error<2)
    report('D4', mismatches == 0 and arm < 5 and arm_count>=2 and orientation_ok,
           f'tag_mismatches={mismatches}/{len(tagged)} Armory_error_m={arm:.2f} Armory_sections={arm_count} across_error_deg={orientation_error}',
           len(tagged) > (40 if args.partial else 200) and arm_samples > 1000 and {r for b,r in tagged} == {0,1,2})

    overlaps, max_overlap = overlap_pairs(geoms)
    omission = Polygon(next(a for id, t, a, _ in ways if id == 650908954))
    covered = shapely.area(shapely.union_all(shapely.intersection(geoms[bt.query(omission, 'intersects')], omission))) / omission.area
    report('D5', overlaps == 0 and covered > .9, f'overlapping_pairs={overlaps} largest_m2={max_overlap:.2f} OSM_650908954_coverage={covered:.1%}',
           overlap_pairs(np.array([shapely.box(0,0,2,2), shapely.box(1,1,3,3)]))[0] == 1)

    wrong,matched=stencil_sides(ways,symbols)
    street=[(1,{'highway':'residential','width':'8','cycleway:right':'lane'},[(0,0),(24,0)],[])]
    report('D6', wrong == 0, f'wrong_side={wrong}/{matched} total_symbols={len(symbols)}',
           matched>(60 if args.partial else 200) and stencil_sides(street,[(12,-3.2,0,0),(12,3.2,0,0)])==(1,2))

    edges, nodes = graph['edges'], np.asarray(graph['nodes'])
    limit = [index[k]*T for k in ('x0','z0','x1','z1')]
    edge_bad, node_bad, exit_bad = bad_extent(edges, nodes, limit, graph.get('exits', []))
    broken_links=sum(e['p'][:2]!=graph['nodes'][e['a']] or e['p'][-2:]!=graph['nodes'][e['b']] for e in edges)
    report('D7', edge_bad == node_bad == exit_bad == broken_links == 0 and bool(graph.get('exits')),
           f'outside_edges={edge_bad} outside_nodes={node_bad} exits={len(graph.get("exits", []))} unmatched_boundary_nodes={exit_bad} broken_links={broken_links}',
           bad_extent([dict(a=0,b=1,p=[0,1,3,1])], np.array([[0,1],[3,1]]), [0,0,2,2], []) == (1,1,1))

    cross = [e for e in edges if e.get('x') and LineString(np.asarray(e['p']).reshape(-1, 2)).distance(Point(1632.77, 3179.20)) < 4]
    widths = [e['w'] for e in cross]
    def area_named(name):
        p = [Polygon(a) for _, t, a, _ in ways if t.get('name') == name and np.array_equal(a[0],a[-1])]
        p += [g for _, t, g in relations if t.get('name') == name]
        return shapely.union_all(p)

    def area_samples(g):
        x0,z0,x1,z1 = g.bounds
        x,z = np.meshgrid(np.arange(math.floor(x0), math.ceil(x1))+.5, np.arange(math.floor(z0), math.ceil(z1))+.5)
        inside = shapely.contains_xy(g, x, z)
        points=np.c_[x[inside],z[inside]]
        return points,np.array([surface_at(surfaces,*p) for p in points])

    park=area_named('Willis Park')
    park_points,park_classes=area_samples(park)
    _,basin_classes=area_samples(area_named('Detention Recreation Area'))
    park_roads=park_points[park_classes==L['road']]
    # Harvard and Tremont have mapped street ends inside the park boundary.
    # Test for paved area beyond those streets' nominal carriageway widths.
    legal=np.zeros(len(park_roads),bool)
    road_points=shapely.points(park_roads)
    for _,tags,a,_ in ways:
        if tags.get('highway')!='residential':
            continue
        line=LineString(a)
        if line.intersection(park).length>5:
            legal|=shapely.distance(line,road_points)<=road_width(tags)/2+.02
    spill=(~legal).sum()
    basin_water=(basin_classes==L['water']).sum()
    parking = surface_at(surfaces, 489.50, -648.50)
    report('D8', any(abs(w-3.05)<.02 for w in widths) and spill==0 and basin_water==0 and parking==L['parking'],
           f'crossing_widths_m={widths} park_road_m2={len(park_roads)} park_spill_m2={spill} basin_water_m2={basin_water} B22_surface={parking}',
           len(park_points)>2000 and legal.any() and len(basin_classes)>4000 and bool(widths))

    if not args.partial:
        check_second_round(report,edges,xy,confirmed,ways,relations,surfaces,fences,furniture,wild,
                           hm,grid,args.surveyed_path_trees)
        check_cover(report,out)
        check_round3(report, edges, xy, mapped, buildings, nodes, surfaces, grid, hm, json.loads((out / 'structures.json').read_text())['bridges'])

    roads = {'motorway','motorway_link','trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','residential','unclassified','living_street','busway','service'}
    km = sum(LineString(np.asarray(e['p']).reshape(-1,2)).length for e in edges if e['h'] in roads)/1000
    print(f'Counts tiles={len(surfaces)} buildings={len(buildings)} trees={len(trees)} mapped_trees={mapped.sum()} road_km={km:.3f} ground_triangles={ground_triangles} paint_triangles={paint_triangles} paint_area_m2={paint_area:.2f} symbols={len(symbols)} elapsed_s={time.monotonic()-start:.1f}')
    return any(failed)


if __name__ == '__main__':
    sys.exit(main())
