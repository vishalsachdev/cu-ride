"""Bake the supported corrections into a copy. Run after landdata_roads.py and landdata.py.
The original height tier survives a material-only change on a parking lot.
"""
import json
import shutil
import numpy as np
import shapely as sh
from rasterio.features import shapes, rasterize
from affine import Affine
from landdata import DATA, WORK, ROOT, SITES, GONE, offset, section, world, build_tiles
from paint_flat import read, write
import road_flat
import changes_2025

OUT = WORK/'install'
HARD = (0,1,2,3,4,5,6,13,17)
# Source classes to replace, new class. All of these are on the upper tier.
RULES = [((7,8),6),((6,15),8),((7,8,6,5),15),((7,8),12),((10,7),8)]


def fences():
    edges = read(ROOT/'public/data/graph.cut')[0]['m']['edges']
    axes,half,_ = build_tiles.corridor_axes(edges,at_grade=True)
    tree = sh.STRtree(axes)
    result = []
    for ring in SITES:
        line = sh.Polygon(ring).boundary
        near = tree.query(line,'dwithin',half.max()+1)
        line = line.difference(sh.union_all(sh.buffer(axes[near],half[near]+.4)))
        result.append(line)
    return result


def change(A,xyz,grid,mask):
    """Intersect photo polygons with only their source triangles. Cut geometry
    and the rider's class using the same outlines, preserving all other layers."""
    ox,oz,base = xyz
    sf = A['sf'].reshape(256,256).copy()
    # Candidate polygons only for material changes crossing a class.
    dst = np.zeros_like(sf)
    for code,(src,target) in enumerate(RULES,1):
        k = (0,1,2,3,5,7)[code]
        select = ((mask==3)|(mask==4)) if k==3 else mask==k
        dst[select & np.isin(sf,src)] = code
    if not dst.any(): return
    verts = A['gp'].reshape(-1,3)
    faces = A['gi'].reshape(-1,3)
    labels = A['gl'][faces[:,0]]
    points = verts[:,[0,2]] / 100
    tris = sh.polygons(points[faces])
    dead = np.zeros(len(faces),bool)
    extra,classes = [],[]
    # Different target groups use disjoint, original triangles. If a source
    # triangle spans two corrections, split its remainder on the next pass.
    for code,(src,target) in enumerate(RULES,1):
        if not (dst==code).any(): continue
        regions = [sh.geometry.shape(g).buffer(0).simplify(.66) for g,_ in
                   shapes(dst,mask=dst==code,transform=Affine.identity())]
        region = sh.union_all(regions)
        sh.prepare(region)
        ids = np.flatnonzero(np.isin(labels,src))
        ids = ids[sh.intersects(region,tris[ids])]
        if not len(ids): continue
        inside = sh.intersection(tris[ids],region)
        use = sh.area(inside)>1e-6
        ids,inside = ids[use],inside[use]
        if not len(ids): continue
        rest = sh.difference(tris[ids],region)
        dead[ids] = True
        tris[ids] = rest
        extra.extend(inside)
        classes.extend([target]*len(ids))
        sel = rasterize([region],out_shape=sf.shape,dtype='uint8').astype(bool)
        sf[sel & np.isin(sf,src) & (dst==code)] = target
    if not dead.any(): return
    extra.extend(tris[dead])
    classes.extend(labels[dead])
    # GEOS triangulates interiors and holes. Quantise only at the end.
    parts,parents = sh.get_parts(sh.constrained_delaunay_triangles(extra),return_index=True)
    p = np.rint(sh.get_coordinates(parts).reshape(-1,4,2)[:,:3]*100).astype('i4')
    u,v = p[:,1]-p[:,0],p[:,2]-p[:,0]
    cross = u[:,0]*v[:,1]-u[:,1]*v[:,0]
    p[cross>0] = p[cross>0][:,[0,2,1]]
    p = p[cross!=0].reshape(-1,2)
    c = np.repeat(np.asarray(classes)[parents[cross!=0]],3)
    fresh,inv = np.unique(np.c_[p,c],axis=0,return_inverse=True)
    x,z,c = fresh.T
    y = np.rint((road_flat.lattice(*grid,x/100+ox,z/100+oz)-base+.12)*100)
    assert y.min()>=0 and y.max()<65536
    A['gp'] = np.vstack((verts,np.c_[x,y,z])).astype('u2').ravel()
    A['gl'] = np.r_[A['gl'],c.astype('u1')]
    A['gi'] = np.r_[faces[~dead].ravel(),inv.ravel()+len(verts)].astype('u4' if len(A['gl'])>65535 else 'u2')
    A['sf'] = sf.ravel()
    if 'wg' in A: A['wg'] = A['wg'] * np.isin(A['sf'],[7,8,9,16])


def fine(A):
    """Odd-even scan conversion of the hard triangles at five samples per metre.
    Store only the subpixel transitions. Shared triangle edges cancel."""
    t = A['gi'].reshape(-1,3)
    p = A['gp'].reshape(-1,3)[:,[0,2]].astype('i4')
    tri = p[t[np.isin(A['gl'][t[:,0]],HARD)]]
    edges = np.concatenate((tri,np.roll(tri,-1,axis=1)),axis=2).reshape(-1,4)
    a,b,c,d = edges.T
    lo,hi = (np.minimum(b,d)+9)//20,(np.maximum(b,d)+9)//20
    n = hi-lo
    i = np.repeat(np.arange(len(n)),n)
    z = np.arange(len(i))-np.repeat(np.cumsum(n)-n,n)+lo[i]
    x = a[i]+(c[i]-a[i])*(20*z+10-b[i])/(d[i]-b[i])
    k = np.ceil((x-10)/20).astype(int)
    scan = np.zeros((1280,1281),'u1')
    np.bitwise_xor.at(scan,(z,k),1)
    np.bitwise_xor.accumulate(scan,axis=1,out=scan)
    return scan[:,:1280]


def distance(hard,points,ox,oz,shift_x=0,shift_z=0):
    # A transition lies halfway between the 20 cm subpixels. Sample its
    # distance at all metre centres in reach, including in adjoining tiles.
    for axis in (0,1):
        a,b = np.nonzero(np.diff(hard,axis=axis))
        x = b*2+1+axis+shift_x
        z = a*2+2-axis+shift_z
        col,row = ox+x//10,oz+z//10
        for dz in (-1,0,1):
            for dx in (-1,0,1):
                d2 = (x%10-5-10*dx)**2+(z%10-5-10*dz)**2
                np.minimum.at(points,(row+dz,col+dx),d2)


def edge_field(paths):
    """The tile array `pe` (258 x 258 u1, 128 + signed distance to hard ground, 10 per square root metre) worked out again from the triangles of the tiles in `paths`,
    as run() and terrain_green.py wrote it until 2026-12-24. The app never reads it; landdata_check.py and terrain_seams.py use it to compare tile borders.
    Returns {path.stem: array}."""
    dist = np.full((33*256+4,37*256+4),169,'u2')
    sign = np.zeros_like(dist,bool)
    border = {}
    for path in paths:
        ox,oz = offset(path)
        col,row = ox+5376+2,oz+3584+2
        hard = fine(read(path)[1])
        sign[row:row+256,col:col+256] = hard[2::5,2::5]
        distance(hard,dist,col,row)
        border[col,row] = (hard[:,0].copy(),hard[:,-1].copy(),hard[0].copy(),hard[-1].copy())
    for (x,z),(left,right,top,bottom) in border.items():
        if (x-256,z) in border:
            distance(np.c_[border[x-256,z][1],left],dist,x,z,shift_x=-2)
        if (x,z-256) in border:
            distance(np.stack([border[x,z-256][3],top]),dist,x,z,shift_z=-2)
    for v in (dist,sign):
        v[1] = v[2]
        v[-2] = v[-3]
        v[:,1] = v[:,2]
        v[:,-2] = v[:,-3]
    out = {}
    for path in paths:
        x,z = offset(path)
        sl = np.s_[z+3585:z+3843,x+5377:x+5635]
        out[path.stem] = np.clip(np.rint(128+np.sqrt(dist[sl].astype(float))*np.where(sign[sl],10,-10)),0,255).astype('u1').ravel()
    return out


def run():
    assert OUT.resolve()==OUT and DATA.resolve()==DATA
    (OUT/'t').mkdir(parents=True,exist_ok=True)
    for name in ('heights.cut','far.cut'):
        shutil.copyfile((DATA if name=='heights.cut' else ROOT/'public/data')/name,OUT/name)
    j,A = read(OUT/'heights.cut')
    m = j['m']
    grid = (A['h'].reshape(m['h'],m['w'])/100.+m['base'],m['x0'],m['z0'],m['step'])
    mask = np.load(WORK/'classes.npy',mmap_mode='r')
    fence = fences()
    gone = []
    paths = sorted((DATA/'t').glob('*.cut'))
    # Reuse neighbours' subpixel samples in a second pass, including both
    # copies of every texel in the halo. No seam is counted as a road edge.
    dist = np.full((33*256+4,37*256+4),169,'u2')
    sign = np.zeros_like(dist,bool)
    border = {}
    sf = np.load(WORK/'original.npy')
    for num,path in enumerate(paths):
        ox,oz = offset(path)
        col,row = ox+5376+2,oz+3584+2
        sl = section(ox,oz)
        j,A = read(path)
        meta = j['m']
        for b in list(meta['b']):
            if b['i'] not in GONE: continue
            g = world(b,ox//256,oz//256)
            assert sh.Polygon(SITES[0]).buffer(1).covers(g)
            gone.append((dict(x=g.centroid.x,z=g.centroid.y,a=g.area),None,None))
            meta['b'].remove(b)
        bounds = sh.box(ox,oz,ox+256,oz+256)
        for line in fence:
            for q in sh.get_parts(line.intersection(bounds)):
                if q.length<1: continue
                coords = (np.array(q.coords)-[ox,oz]).round(2).ravel().tolist()
                meta.setdefault('f',[]).append(['fence',1.45,*coords])
        lk = mask[sl]
        if lk.any():
            change(A,(ox,oz,meta['base']),grid,lk)
            A['lk'] = lk.ravel()
        sf[sl] = A['sf'].reshape(256,256)
        hard = fine(A)
        sign[row:row+256,col:col+256] = hard[2::5,2::5]
        distance(hard,dist,col,row)
        border[col,row] = (hard[:,0].copy(),hard[:,-1].copy(),hard[0].copy(),hard[-1].copy())
        write(str(OUT/'t'/path.name),j,A)
        if num%100==0: print(num,path.name,flush=True)
    for (x,z),(left,right,top,bottom) in border.items():
        if (x-256,z) in border:
            distance(np.c_[border[x-256,z][1],left],dist,x,z,shift_x=-2)
        if (x,z-256) in border:
            distance(np.stack([border[x,z-256][3],top]),dist,x,z,shift_z=-2)
    # Clamp the city perimeter to the closest available centre.
    for v in (dist,sign):
        v[1] = v[2]
        v[-2] = v[-3]
        v[:,1] = v[:,2]
        v[:,-2] = v[:,-3]
    for path in paths:
        x,z = offset(path)
        sl = np.s_[z+3585:z+3843,x+5377:x+5635]
        target = str(OUT/'t'/path.name)
        j,A = read(target)
        A.pop('pe',None)    # the edge-distance array `pe` is no longer written: nothing reads it (pipeline/drop_pe.py)
        write(target,j,A)
    assert len(gone)==len(GONE)
    changes_2025.D = str(OUT)
    count = {}
    changes_2025.massing(True,gone,count)
    print(count)
    np.save(WORK/'result',sf)
    old = np.load(WORK/'original.npy')
    print('changed sf cells',np.count_nonzero(old!=sf))


if __name__=='__main__':
    run()
