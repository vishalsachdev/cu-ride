"""Re-evaluate only the earlier photo-dependent trunk and paving decisions."""
import csv,os,gzip,subprocess,sys
from collections import defaultdict,Counter
import numpy as np
from scipy import ndimage as nd
from PIL import Image
import shapely as sh
from shapely.affinity import translate
from rasterio.features import shapes
from terrain_grid import DATA,ROOT,WORK,grid,read,write,bt
from common import xz2ll,N,S,E,W
import pave_shops as shop
import road_flat
from changes_2025 import world
from landdata_bake import fine,distance
from removed_trees import keep

def green(x,z):
    lon,lat=xz2ll(x,z)
    u=np.clip(((lon-W)/(E-W)*im.shape[1]).astype(int),0,im.shape[1]-1)
    v=np.clip(((N-lat)/(N-S)*im.shape[0]).astype(int),0,im.shape[0]-1)
    return im[v,u]>8


def trunks():
    edges=read(DATA/'graph.cut')[0]['m']['edges']
    def axes(items):
        a,h,_=bt.corridor_axes(items)
        return a,h,sh.STRtree(a)
    roads=axes([e for e in edges if e['h'] not in bt.PATH_KINDS and not e.get('grade')])
    paths=axes([e for e in edges if e['h'] in ('footway','path','cycleway')])
    todo=defaultdict(list)
    for row in csv.DictReader((ROOT/'pipeline/trunk_decisions.tsv').open(),delimiter='\t'):
        p=np.array([float(row['x']),float(row['z'])])
        todo[tuple((p//256).astype(int))].append((p,row))
    stats=Counter()
    audit=csv.writer((WORK/'trunks.csv').open('w'))
    audit.writerow(['x','z','previous','result','new_x','new_z'])
    for (a,b),rows in todo.items():
        f=f't/{a}_{b}.cut'
        j,A=read(DATA/f)
        offset=np.array([a,b])*256
        tr=A.get('tr',np.empty(0,'u2')).reshape(-1,6)
        original=read(ROOT/'raw/data_before_round3'/f)[1]['tr'].reshape(-1,6)
        footprints=[]
        for u in range(a-1,a+2):
            for v in range(b-1,b+2):
                path=DATA/f't/{u}_{v}.cut'
                if path.exists():footprints.extend(world(r,u,v) for r in read(path)[0]['m']['b'])
        buildings=sh.STRtree(footprints)
        used=set()
        result=tr.copy()
        active=np.ones(len(tr),bool)
        for p,row in rows:
            survey='surveyed' in row['detail']
            old=original[np.linalg.norm(original[:,:2]/100+offset-p,axis=1)<.09]
            moved=row['decision'].startswith('moved')
            source=None
            action='no surviving match'
            dest=[]
            if moved:
                r=float(row['detail'].split('moved_m=')[1])
                d=tr[:,:2]/100+offset-p
                cand=np.flatnonzero((abs(np.linalg.norm(d,axis=1)-r)<.09)&(((tr[:,5]&2)>0)==survey))
                # The original decision sampled 30-degree spokes. Never
                # transfer a nearby tree by distance alone.
                cand=[i for i in cand if i not in used and abs(np.sin(6*np.arctan2(*d[i])))<.17]
                if len(cand)==1:
                    source=cand[0]
                    used.add(source)
            if source is not None or (not moved and len(old)==1):
                item=tr[source] if source is not None else old[0]
                origin=old[0,:2]/100+offset if len(old)==1 else p
                ang=np.arange(12)*np.pi/6
                q=np.concatenate([origin+r*np.c_[np.cos(ang),np.sin(ang)] for r in np.arange(.5,6.1,.5)]).round(2)
                local=q-offset
                ok=green(*q.T)&keep(*q.T)&((local>=.5)&(local<255.5)).all(1)
                pts=sh.points(q)
                for corridor,extra in ((roads,.75),(paths,.5)):
                    ok[bt.corridor_hits(pts,*corridor,extra)[0]]=False
                ok[buildings.query(pts,'intersects')[0]]=False
                u,v=np.clip(local.astype(int),0,255).T
                ok&=~np.isin(A['sf'][v*256+u],[0,1,11])
                if source is not None:active[source]=False
                action='drop' if moved else 'still absent'
                for i in np.flatnonzero(ok):
                    if np.any(np.linalg.norm(result[active,:2]/100-local[i],axis=1)<1): continue
                    dest=list(q[i])
                    if source is None:
                        result=np.vstack((result,item))
                        active=np.r_[active,True]
                        source=len(result)-1
                        action='restored'
                    else:
                        active[source]=True
                        action='kept' if np.linalg.norm(result[source,:2]/100-local[i])<.1 else 'moved'
                    result[source,:2]=np.rint(local[i]*100)
                    break
            stats[action]+=1
            audit.writerow([*p,row['decision'],action,*dest])
        A['tr']=result[active].ravel()
        write(str(DATA/f),j,A)
    print('trunks',stats)
    target=DATA.parent/'models/trees/trees.bin'
    subprocess.run([sys.executable,ROOT/'pipeline/extract_trees.py'],check=True,
                   env={**os.environ,'DATA':str(DATA),'TREES_OUT':str(target)})
    target.with_suffix('.bin.pk').write_bytes(gzip.compress(target.read_bytes(),9,mtime=0))


def edge(changes):
    # Recompute both sides of changed tiles and their 1 m halos, using
    # the same five samples per metre as landdata_bake.
    def around(coords):
        return {(x+i,z+j) for x,z in coords for i in (-1,0,1) for j in (-1,0,1)
                if -21<=x+i<16 and -14<=z+j<19}
    out=around(changes)
    dist=np.full((33*256+4,37*256+4),169,'u2')
    sign=np.zeros_like(dist,bool)
    border={}
    for a,b in sorted(around(out)):
        hard=fine(read(DATA/f't/{a}_{b}.cut')[1])
        x,z=a*256+5378,b*256+3586
        sign[z:z+256,x:x+256]=hard[2::5,2::5]
        distance(hard,dist,x,z)
        border[x,z]=hard[:,0].copy(),hard[:,-1].copy(),hard[0].copy(),hard[-1].copy()
    for (x,z),(left,right,top,bottom) in border.items():
        if (x-256,z) in border:distance(np.c_[border[x-256,z][1],left],dist,x,z,shift_x=-2)
        if (x,z-256) in border:distance(np.stack([border[x,z-256][3],top]),dist,x,z,shift_z=-2)
    for a in (dist,sign):
        a[1]=a[2];a[-2]=a[-3];a[:,1]=a[:,2];a[:,-2]=a[:,-3]
    for a,b in out:
        path=DATA/f't/{a}_{b}.cut'
        j,A=read(path)
        x,z=a*256+5377,b*256+3585
        sl=np.s_[z:z+258,x:x+258]
        A['pe']=np.clip(np.rint(128+np.sqrt(dist[sl].astype(float))*np.where(sign[sl],10,-10)),0,255).astype('u1').ravel()
        write(str(path),j,A)


def greenspace(zone,A,a,b):
    # Equivalent to pave_shops.cut_green, but polygonise entire connected
    # regions instead of unioning up to 65,536 adjacent square polygons.
    from scipy.spatial import cKDTree
    local=translate(zone,-a*256,-b*256)
    z,x=np.mgrid[:256,:256]+.5
    mask=green(x+a*256,z+b*256)
    tr=A.get('tr',np.empty(0,'u2')).reshape(-1,6)[:,:2]/100
    if len(tr):mask&=cKDTree(tr).query(np.stack([x,z],2))[0]>4
    mask=nd.binary_opening(mask,np.ones((2,2)))
    holes=[sh.geometry.shape(g) for g,_ in shapes(mask.astype('u1'),mask=mask)]
    holes.extend(sh.box(u-.7,v-.7,u+.7,v+.7) for u,v in tr)
    # Later photo-based land decisions have their own two-year evidence.
    if 'lk' in A:
        protect=(A['lk']>1).reshape(256,256)
        holes.extend(sh.geometry.shape(g) for g,_ in shapes(protect.astype('u1'),mask=protect))
    soft=sh.union_all(holes)
    return translate(local.difference(soft),a*256,b*256),translate(local.intersection(soft),a*256,b*256)


def patch(A,region,a,b,base):
    # Snap both sides before noding. Pointwise snapping can collapse a
    # centimetre-wide hole, so repair the snapped rings before clipping.
    geom=sh.set_precision(region,.01,mode='pointwise').buffer(0)
    return shop.patch(A,geom,a,b,base)


def shops():
    shop.GRID=grid(DATA)
    shop.green=green
    shop.STRUCT=road_flat.structures()
    buildings=shop.shop_rows()
    near=sh.STRtree(buildings)
    changed=set()
    totals=np.zeros(2)
    for path in sorted((DATA/'t').glob('*.cut')):
        a,b=map(int,path.stem.split('_'))
        zone=shop.zone(a,b,buildings,near)
        if zone is None or zone.is_empty:continue
        j,A=read(path)
        new,soft=greenspace(zone,A,a,b)
        # Reverse paving only with a pre-shop soft surface and no later
        # landdata survey or mapped walk. Never change a road or a plaza.
        prior=ROOT/'raw/stage_r5/t'/path.name
        old=read(prior)[1]['sf'] if prior.exists() else A['sf']
        restore=(A['sf']==5)&np.isin(old,[7,8])&(A.get('lk',0)==0)
        area=[0.,0.]
        if restore.any() and 'alma' not in A:
            mask=restore.reshape(256,256)
            patches=sh.union_all([sh.geometry.shape(g) for g,_ in shapes(mask.astype('u1'),mask=mask)])
            region=translate(patches,a*256,b*256).intersection(soft)
            shop.SOFT,shop.PAVE=(5,),8
            out,area[0]=patch(A,region,a,b,j['m']['base'])
            if out is not None:A=out
        shop.SOFT,shop.PAVE=(7,8),5
        out,area[1]=patch(A,new,a,b,j['m']['base'])
        if out is not None:A=out
        if sum(area)>0:
            changed.add((a,b))
            totals+=area
            write(str(path),j,A)
    print('shops changed tiles, restored and paved area',len(changed),totals)
    edge(changed)


if __name__=='__main__':
    os.chdir(DATA.parents[1])
    assert DATA.resolve()==DATA and os.path.samefile('public/data',DATA)
    rgb=np.asarray(Image.open(WORK/'naip.jpg'))
    im=2*rgb[:,:,1].astype('i2')-rgb[:,:,0]-rgb[:,:,2]
    del rgb
    im=nd.uniform_filter(im.astype('f4'),5)
    trunks()
    shops()
