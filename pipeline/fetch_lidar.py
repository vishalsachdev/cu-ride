"""Stream USGS 3DEP EPT (IL_8County_PlusChampaign_B3_QL1_2019) into 1 m grids in the local frame. Nothing invented:
raw/lidar.npz: grnd (class 2 mean z), bld (class 6 max z), veg (class 3-5 max z), top (first-return max z), nveg, nbld counts."""
import requests,io,json,time,sys,numpy as np,laspy,concurrent.futures as F
from pyproj import Transformer
from common import *
B='https://usgs-lidar-public.s3.amazonaws.com/IL_8County_PlusChampaign_B3_QL1_2019'
MAXD=int(sys.argv[1]) if len(sys.argv)>1 else 8
toM=Transformer.from_crs('EPSG:4326','EPSG:3857',always_xy=True)
toL=Transformer.from_crs('EPSG:3857',PROJ,always_xy=True)
ept=requests.get(B+'/ept.json').json(); b=ept['bounds']; size=b[3]-b[0]
x0,y0=toM.transform(W,S); x1,y1=toM.transform(E,N)
def hits(k):
    d,x,y,z=map(int,k.split('-')); s=size/2**d
    return b[0]+x*s<x1 and b[0]+(x+1)*s>x0 and b[1]+y*s<y1 and b[1]+(y+1)*s>y0
S_=requests.Session(); S_.mount('https://',requests.adapters.HTTPAdapter(pool_maxsize=32))
def get(u):
    for i in range(6):
        try:
            r=S_.get(u,timeout=60)
            if r.ok: return r.content
        except Exception: pass
        time.sleep(1+i*2)
    raise RuntimeError(u)
nodes={}
def walk(k):
    h=json.loads(get(f'{B}/ept-hierarchy/{k}.json')); sub=[]
    for n,c in h.items():
        if int(n.split('-')[0])>MAXD or not hits(n): continue
        if c==-1: sub.append(n)
        else: nodes[n]=c
    for s in sub: walk(s)
walk('0-0-0-0'); print('nodes',len(nodes),'points',sum(nodes.values())/1e6,'M',flush=True)
xa,za=ll2xz(W,N); xb,zb=ll2xz(E,S); X0,Z0=int(xa)-20,int(za)-20; GW,GH=int(xb-xa)+60,int(zb-za)+60
f=lambda v:np.full((GH,GW),v,'f4')
bld,veg,top=f(-1),f(-1),f(-1); gs=np.zeros((GH,GW),'f4'); gn=np.zeros((GH,GW),'u2'); nv=gn.copy(); nb=gn.copy()
def load(k):
    l=laspy.read(io.BytesIO(get(f'{B}/ept-data/{k}.laz')))
    x,y=toL.transform(np.asarray(l.x),np.asarray(l.y)); c=np.asarray(l.classification); z=np.asarray(l.z,'f4')
    i=(x-X0).astype(int); j=(-y-Z0).astype(int); m=(i>=0)&(i<GW)&(j>=0)&(j<GH)&(c!=7)&(c!=18)
    return (j*GW+i)[m],z[m],c[m],np.asarray(l.return_number)[m]
t=time.time(); n=0; hist=np.zeros(256,'i8')
with F.ThreadPoolExecutor(10) as ex:
    ks=list(nodes); 
    for a in range(0,len(ks),60):
        for q,z,c,rn in ex.map(load,ks[a:a+60]):
            hist+=np.bincount(c,minlength=256)
            g=c==2; np.add.at(gs.ravel(),q[g],z[g]); np.add.at(gn.ravel(),q[g],1)
            g=c==6; np.maximum.at(bld.ravel(),q[g],z[g]); np.add.at(nb.ravel(),q[g],1)
            g=(c>=3)&(c<=5); np.maximum.at(veg.ravel(),q[g],z[g]); np.add.at(nv.ravel(),q[g],1)
            g=rn==1; np.maximum.at(top.ravel(),q[g],z[g])
        n=min(a+60,len(ks)); print(f'{n}/{len(ks)} {time.time()-t:.0f}s',flush=True)
gr=np.where(gn>0,gs/np.maximum(gn,1),np.nan).astype('f4')
np.savez(f'{RAW}/lidar.npz',grnd=gr,bld=bld,veg=veg,top=top,nveg=nv,nbld=nb,X0=X0,Z0=Z0)
print('classes',{i:int(v) for i,v in enumerate(hist) if v}); print('DONE')
