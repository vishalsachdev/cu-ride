"""Find unsupported islands enclosed by paving. Emit a sparse material override,
never rewrite a .cut file. Run from the repo root after a map rebuild."""
import hashlib
import json
from pathlib import Path
import sys
import numpy as np
import shapely as sh
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from PIL import Image
import build_tiles as b
from paint_flat import read
from common import N,S,E,W,xz2ll

def sources():
    ways,nodes,relations=b.load_osm()
    def protect(t):
        return (b.classify_area(t) in ('garden','lawn','wood') or b.wild_cover(t)
                or t.get('barrier') in ('planter','hedge') or t.get('natural')=='tree')
    shapes=[sh.Point(x,z) for _,t,x,z in nodes if protect(t)]
    for _,t,a,_ in ways:
        if protect(t):
            poly=b.poly(a)
            shapes.append(sh.LineString(a) if poly is None else poly)
    shapes.extend(p for _,t,p in relations if protect(t))
    return sh.STRtree(shapes)

def components(a,ox,oz):
    p=a['gp'].reshape(-1,3)[:,[0,2]].astype('i8')
    i=a['gi'].reshape(-1,3)
    cls=a['gl'][i[:,0]]
    q=p[i]
    u,v=q[:,1]-q[:,0],q[:,2]-q[:,0]
    area=np.abs(u[:,0]*v[:,1]-u[:,1]*v[:,0])/20000
    soft=(area>0)&np.isin(cls,[7,8])
    if not soft.any():return
    # Join across every shared plan corner, including material splits.
    code=p[:,0]*65536+p[:,1]
    _,ids=np.unique(code[i[soft]],return_inverse=True)
    ids=ids.reshape(-1,3)
    _,group=connected_components(coo_matrix((np.ones(2*len(ids)),(ids[:,:2].ravel(),ids[:,1:].ravel())),shape=(ids.max()+1,)*2),directed=False)
    label=group[ids[:,0]]
    count=np.bincount(label)
    order=np.argsort(label)
    adjacent=np.zeros(len(p),bool)
    adjacent[i[(area>0)&~np.isin(cls,[0,1,2,3,4,5,6,7,8,13,17])]]=True
    protected=np.isin(code,code[adjacent])
    ground=i[soft]
    for rows in np.split(order,np.cumsum(count)[:-1]):
        faces=ground[rows]
        vert=np.unique(faces)
        points=p[vert]
        rim=points[(points%25600==0).any(1)]
        outline=[(int(x)+ox*100,int(z)+oz*100) for x,z in rim]
        size=area[soft][rows].sum()
        # A broad patch has a 60 cm interior. Buffer the union to test
        # actual width even when the outline bends or encloses a hole.
        skip=protected[vert].any()
        region=None
        if not skip:
            if size>=6 and (np.ptp(points,axis=0)>=120).all():
                # One triangle with an incircle that fits proves it immediately.
                t=p[faces]/100
                per=np.linalg.norm(t-np.roll(t,1,axis=1),axis=2).sum(1)
                skip=(2*area[soft][rows]>=.6*per).any()
            if not skip:
                region=sh.union_all(sh.polygons(p[faces]/100+[ox,oz]))
                if not region.is_valid:region=region.buffer(0)
                skip=size>=6 and not region.buffer(-.6).is_empty
        if not skip or outline:
            yield outline,None if skip else (region,vert)

def main():
    osm=sources()
    photo=np.asarray(Image.open('raw/terrain/naip.jpg'))
    def green(g):
        xy=sh.get_coordinates(g)
        lon,lat=xz2ll(xy[:,0],xy[:,1])
        # Use the same excess green test as seams.py on the corrected image.
        h,w=photo.shape[:2]
        r,v,b_=photo[np.clip(((N-lat)*h/(N-S)).astype(int),0,h-1),
                     np.clip(((lon-W)*w/(E-W)).astype(int),0,w-1)].mean(0)
        return 2*v-r-b_>12
    groups=[]; border={}; trees=[]; stamps={}; digest=hashlib.sha256()
    for path in sorted(Path('public/data/t').glob('*.cut')):
        digest.update(path.read_bytes())
        k=path.stem
        j,a=read(str(path))
        ox,oz=[int(x)*256 for x in k.split('_')]
        stamps[k]=[len(a['gl']),len(a['gi'])]
        if 'tr' in a:trees.extend(a['tr'].reshape(-1,6)[:,:2]/100+[ox,oz])
        trees.extend((ox+x,oz+z) for kind,x,z,*_ in j['m']['p'] if kind=='planter')
        for outline,item in components(a,ox,oz):
            for pt in outline:border.setdefault(pt,[]).append(len(groups))
            groups.append((k,item))
    trunks=sh.STRtree(sh.points(trees))
    rows=[(ids[0],i) for ids in border.values() for i in ids]
    _,labels=connected_components(coo_matrix((np.ones(len(rows)),np.array(rows).T),shape=(len(groups),)*2),directed=False)
    reject={labels[i] for pt,ids in border.items() if pt[0] in (-537600,409600) or pt[1] in (-358400,486400) for i in ids}
    out={}; total=0; n=0; kept=0
    for ids in np.split(np.argsort(labels),np.cumsum(np.bincount(labels))[:-1]):
        if labels[ids[0]] in reject or any(groups[i][1] is None for i in ids):continue
        g=sh.union_all([groups[i][1][0] for i in ids])
        if g.is_empty or (g.area>=6 and not g.buffer(-.6).is_empty):continue
        if len(osm.query(g,'dwithin',.05)) or len(trunks.query(g,'dwithin',.5)) or green(g):
            kept+=1;continue
        total+=g.area;n+=1
        for i in ids:
            k,(r,vert)=groups[i]
            ox,oz=[int(x)*256 for x in k.split('_')]
            x0,z0,x1,z1=r.bounds
            z,x=np.mgrid[int(z0-oz):int(z1-oz)+1,int(x0-ox):int(x1-ox)+1]
            mask=sh.contains_xy(r,x+ox+.5,z+oz+.5)
            row=out.setdefault(k,[*stamps[k],[],[]])
            row[2].extend(vert.tolist());row[3].extend((z[mask]*256+x[mask]).tolist())
    print('tile stream SHA256',digest.hexdigest(),flush=True)
    print(n,'unsupported islands',round(total,2),'m2 in',len(out),'tiles,',kept,'protected')
    data=json.dumps(out,separators=(',',':'))+'\n'
    path=Path('src/systems/end_paving.json')
    if '--write' in sys.argv:path.write_text(data)
    else:assert path.read_text()==data
if __name__=='__main__':main()
