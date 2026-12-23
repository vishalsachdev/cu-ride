"""Move the finished city. Build after terrain_grid.py and terrain_doors.mjs."""
from collections import defaultdict
import json,math
import numpy as np
import shapely as sh
from PIL import Image
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from terrain_grid import WORK,ROOT,DATA,LIVE,grid,lattice
from common import W,E,S,N,xz2ll
import paint_flat as paint
import changes_2025 as changes

Image.MAX_IMAGE_PIXELS=None


def aerial(rgb):
    # Downsample in geographic space before mapping pixel centres back
    # through the exact inverse world projection, as in the original bake.
    w=4096
    h=round(w*33/37)
    out=np.empty((h,w,3),'u1')
    for c in range(3):
        im=nd.uniform_filter(rgb[:,:,c],3)
        for i in range(0,h,256):
            z,x=np.mgrid[i:min(h,i+256),:w]
            lon,lat=xz2ll((x+.5)*9472/w-5376,(z+.5)*8448/h-3584)
            out[i:i+256,:,c]=nd.map_coordinates(im,[(N-lat)*im.shape[0]/(N-S)-.5,
                                      (lon-W)*im.shape[1]/(E-W)-.5],order=1,mode='nearest')
    Image.fromarray(out).save(DATA/'aerial.jpg',quality=82)


def colour(rgb,g):
    q=g.buffer(-1.2)
    if q.is_empty:q=g
    a,b,c,d=q.bounds
    x,z=np.meshgrid(np.linspace(a,c,8)[1:-1],np.linspace(b,d,8)[1:-1])
    mask=sh.contains_xy(q,x,z)
    if not mask.any():return None
    lon,lat=xz2ll(x[mask],z[mask])
    ih,iw=rgb.shape[:2]
    i=np.clip(((lon-W)*iw/(E-W)).astype(int),0,iw-1)
    j=np.clip(((N-lat)*ih/(N-S)).astype(int),0,ih-1)
    return np.median(rgb[j,i],0).astype(int).tolist()


def pad(G,g):
    ring=g.exterior
    pts=sh.line_interpolate_point(ring,np.linspace(0,ring.length,max(8,math.ceil(ring.length/4)),endpoint=False))
    return round(float(np.median(lattice(*G,*sh.get_coordinates(pts).T))),2)


def buildings(G,rgb):
    explicit={r.get('i',r.get('match',{}).get('i')) for r in changes.TABLE if 'k' in r}
    doors=json.loads((WORK/'doors.json').read_text())
    parts=defaultdict(list)
    records={}
    shapes={}
    paths=sorted((DATA/'t').glob('*.cut'))
    for path in paths:
        tx,tz=map(int,path.stem.split('_'))
        # The pre-road copy retains the original datum of lidar-derived
        # roof heights. Never restore any outlines, colours or uses from it.
        prior=ROOT/'raw/stage_r5/t'/path.name
        old={b['i']:b for b in paint.read(prior)[0]['m']['b']} if prior.exists() else {}
        for b in paint.read(path)[0]['m']['b']:
            i=b['i']
            g=changes.world(b,tx,tz)
            shapes[i]=g
            key=(b['sid'],b['c']) if b.get('pt') else i
            parts[key].append(i)
            orig=old.get(i,{})
            datum=orig.get('y') if orig.get('h')==b['h'] and not b.get('hs') and orig.get('p')==b['p'] else None
            records[i]=[b,datum]
    measured=changed=limited=0
    for ids in parts.values():
        g=sh.union_all([sh.make_valid(shapes[i]) for i in ids]) if len(ids)>1 else shapes[ids[0]]
        std=pad(G,g) if g.geom_type=='Polygon' else None
        for i in ids:
            b,datum=records[i]
            y=std if std is not None else pad(G,shapes[i])
            door=doors.get(str(i))
            # Keep adjacent roof parts on a shared datum wherever the
            # worker can still seat the floor within its 1.5 m travel.
            if door and abs(y-door[0]-.15)>1.38:
                y=round(door[0]+.12,2)
                limited+=1
            if datum is not None:
                b['h']=round(max(1.8,b['h']+datum-y),2)
                measured+=1
            b['y']=y
            if i not in explicit:
                k=colour(rgb,shapes[i])
                if k is not None and k!=b['k']:
                    b['k']=k
                    changed+=1
    print('buildings, lidar datum, door exceptions, changed RGB',len(records),measured,limited,changed)
    far(G,rgb,records,shapes)
    return {i:b for i,(b,_) in records.items()}


def far(G,rgb,records,shapes):
    j,a=paint.read(DATA/'far.cut')
    # Match the original simplified geometry, not the order of a tile.
    ids=list(records)
    shapes8=[shapes[i].simplify(.8) for i in ids]
    tree=cKDTree(sh.get_coordinates(sh.centroid(shapes8)))
    rows=[]
    for key,block in j['m'].items():
        origin=np.array(key.split('_'),float)*1024
        for r in block:
            if len(r)<=5:continue
            poly=sh.Polygon(np.reshape(r[5:],(-1,2))/10+origin)
            rows.append((r,poly))
    dist,index=tree.query(sh.get_coordinates(sh.centroid([g for r,g in rows])))
    matched=0
    for (r,g),d,k in zip(rows,dist,index):
        if d<1 and abs(shapes8[k].area-g.area)<max(4,.06*g.area):
            b=records[ids[k]][0]
            r[:5]=[round(b['h']+.5*b.get('rh',0),1),round(b['y'],1),*b['k']]
            matched+=1
        else:
            r[1:5]=[round(pad(G,g),1),*(colour(rgb,g) or r[2:5])]
    print('matched and standalone far massing',matched,len(rows)-matched)
    paint.write(str(DATA/'far.cut'),j,a)


def tile(path,G,old,records):
    ox,oz=[int(v)*256 for v in path.stem.split('_')]
    j,A=paint.read(path)
    m=j['m']
    m['b']=[records[b['i']] for b in m['b']]
    prev=m['base']
    p=A['gp'].reshape(-1,3).astype('i4')
    x,z=p[:,0]/100+ox,p[:,2]/100+oz
    y=lattice(*G,x,z)+.12*(A['gl']>=4)
    water=A['gl']==11
    if water.any():
        y[water]-=np.clip(lattice(*old,x[water],z[water])+.12-prev-p[water,1]/100,0,.60)
    base=m['base']=min(prev,math.floor(y.min())-6)
    p[:,1]=np.rint((y-base)*100)
    assert p.min()>=0 and p.max()<65536
    A['gp']=p.astype('u2').ravel()
    if 'bp' in A or 'alma' in A:
        ground=paint.Ground(A['gp'],A['gi'],A['gl'])
        for name,stride,unit in [('bp',3,100),('alma',4,1)]:
            if name not in A:continue
            q=A[name].reshape(-1,stride).astype(float)/unit
            u,v=q[:,0],q[:,2]
            yy=ground.at(u,v)
            fallback=prev-base+q[:,1]+lattice(*G,u+ox,v+oz)-lattice(*old,u+ox,v+oz)
            q[:,1]=np.where(np.isfinite(yy),yy,fallback)
            if unit==100:
                q=np.rint(q*100)
                assert q.min()>=0 and q.max()<65536
            A[name]=q.astype(A[name].dtype).ravel()
        paint.arrays(A)
    paint.write(str(path),j,A)


if __name__=='__main__':
    G=grid(DATA)
    old=grid(LIVE)
    rgb=np.asarray(Image.open(WORK/'naip.jpg'))
    aerial(rgb)
    rec=buildings(G,rgb)
    del rgb
    for n,path in enumerate(sorted((DATA/'t').glob('*.cut'))):
        tile(path,G,old,rec)
        if n%200==0:print('tiles',n)
