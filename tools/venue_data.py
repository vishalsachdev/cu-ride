"""Extracts footprints, ground levels and lidar roof grids for the landmark venues into public/data/venues.json.
Footprints come from the tile BuildingRec rings (same data the buildings system draws) or raw/osm.json; heights from raw/lidar.npz."""
import sys,os,glob,json,gzip,struct,numpy as np
sys.path.insert(0,os.path.join(os.path.dirname(__file__),'..','pipeline'))
from common import *
R=os.environ.get('DATA') or os.path.join(ROOT,'public','data'); z=np.load(f'{RAW}/lidar.npz'); X0,Z0=int(z['X0']),int(z['Z0']); top=z['top']; grnd=z['grnd']; bld=z['bld']
recs={}
for f in glob.glob(f'{R}/t/*.cut'):
    tx,tz=map(int,os.path.basename(f)[:-4].split('_')); b=gzip.open(f).read(); n=struct.unpack('<I',b[:4])[0]; m=json.loads(b[4:4+n])['m']
    for r in m['b']: recs[r['i']]=dict(r,ring=[(tx*256+r['p'][k]/100,tz*256+r['p'][k+1]/100) for k in range(0,len(r['p']),2)])
osm={(e['type'][0]+str(e['id'])):e for e in json.load(open(f'{RAW}/osm.json'))['elements']}
def osm_ring(k): return [ll2xz(g['lon'],g['lat']) for g in osm[k]['geometry']][:-1]
def lid(x,zz,a=top):
    i,j=int(x-X0),int(zz-Z0); return float(a[j,i]) if 0<=j<a.shape[0] and 0<=i<a.shape[1] else float('nan')
def nn(v): return None if v!=v else round(v,1)
def ground(ring):
    xs=[p[0] for p in ring]; zs=[p[1] for p in ring]; v=[lid(x,y,grnd) for x in np.linspace(min(xs)-6,max(xs)+6,12) for y in np.linspace(min(zs)-6,max(zs)+6,12)]; v=[a for a in v if a==a and a>150]; return float(np.percentile(v,20)) if v else 224.
def grid(ring,pad=4,step=2):
    xs=[p[0] for p in ring]; zs=[p[1] for p in ring]; x0=int(min(xs)-pad); z0=int(min(zs)-pad); x1=int(max(xs)+pad); z1=int(max(zs)+pad); g=ground(ring)
    w=(x1-x0)//step+1; h=(z1-z0)//step+1; d=[]
    for j in range(h):
        for i in range(w):
            c=[lid(x0+i*step+u+.5,z0+j*step+v+.5,bld)-g for u in range(step) for v in range(step)]; c=[a for a in c if a==a and a>-1]; d.append(int(round(max(0,max(c)*5))) if c else 0)  # 0.2 m units
    # K12: single-cell spikes and pits in the roof grid (tree returns, chimneys, 2 m stair-steps) draw as a black and white dotted roof; a 3 x 3 median on roof cells removes them
    from scipy import ndimage as ndi
    a=np.array(d,float).reshape(h,w); m=ndi.median_filter(a,size=3,mode='nearest'); roof=a>0; a=np.where(roof&(m>0),m,a)
    d=[int(round(v)) for v in a.ravel()]
    return dict(x0=x0,z0=z0,step=step,w=w,h=h,u=.2,d=d)
V={}
from shapely.geometry import Polygon
from shapely.strtree import STRtree
# Building numbers change with every tile build, so a venue is found by its outline (tools/venue_outlines.json) and hides every record that lies mostly inside it.
OUT_=json.load(open(os.path.join(os.path.dirname(__file__),'venue_outlines.json'))); IDS=list(recs); POL=[Polygon(recs[i]['ring']).buffer(0) for i in IDS]; TREE=STRtree(POL)
def inside(ring):
    p=Polygon(ring).buffer(.5); return sorted(IDS[j] for j in TREE.query(p) if POL[j].area and POL[j].intersection(p).area>.6*POL[j].area)
def add(key,name,lid_grid=False,**kw):
    o=OUT_[key]; ring=o['ring']; ids=inside(ring); assert ids,f'{key}: no building record inside its outline'
    d=dict(name=name,hide=ids,ring=ring,y=round(ground(ring),2),**kw)
    if o['h']: d['h']=o['h']; d['rh']=o['rh']
    if lid_grid: d['lidar']=grid(ring)
    V[key]=d
# not here: Siebel, BIF, Japan House and the public libraries are plain generated buildings (a record here would hide them near and far)
add('sfc','State Farm Center',lid_grid=True)
add('memorial','Memorial Stadium',lid_grid=True)
add('krannert','Krannert Center',lid_grid=True)
add('virginia','Virginia Theatre',lid_grid=True)
add('citybldg','Champaign City Building',lid_grid=True)
add('courthouse','Champaign County Courthouse',lid_grid=True)
add('terminal','Illinois Terminal',lid_grid=True)
add('huff','Huff Hall',lid_grid=True)
add('armory','Armory',lid_grid=True)
for k in('barn1','barn2','barn3'): add(k,'Round barn',lid_grid=True)
add('longbarn','Dairy barn',lid_grid=True)
# silos, tanks, towers from OSM with their footprint
extra=[]
for k,e in osm.items():
    t=e.get('tags',{})
    if e['type']=='way' and (t.get('man_made') in('silo','storage_tank','water_tower') or t.get('building')=='silo'):
        r=osm_ring(k); cx=sum(p[0] for p in r)/len(r); cz=sum(p[1] for p in r)/len(r); rad=float(np.mean([np.hypot(p[0]-cx,p[1]-cz) for p in r]))
        extra.append(dict(k=k,t=t.get('man_made') or 'silo',x=round(cx,1),z=round(cz,1),r=round(rad,1),top=nn(lid(cx,cz)-lid(cx,cz,grnd)),y=nn(lid(cx,cz,grnd)),n=t.get('name','')))
    elif e['type']=='node' and t.get('man_made')=='water_tower':
        x,zz=ll2xz(e['lon'],e['lat']); extra.append(dict(k=k,t='water_tower',x=round(x,1),z=round(zz,1),r=4,top=nn(lid(x,zz)-lid(x,zz,grnd)),y=nn(lid(x,zz,grnd)),n=''))
# far.cut massing records that duplicate a hidden building: "<block>:<index>" so far.ts can skip them
fb=gzip.open(f'{R}/far.cut').read(); fn=struct.unpack('<I',fb[:4])[0]; far=json.loads(fb[4:4+fn])['m']; skip=[]
for v in V.values():
    p=Polygon(v['ring']).buffer(1)
    for k,bs in far.items():
        kx,kz=map(int,k.split('_'))
        for n,b in enumerate(bs):
            pts=np.array(b[5:]).reshape(-1,2)/10+[kx*1024,kz*1024]
            if len(pts)<3 or not p.envelope.contains(Polygon(pts).centroid): continue
            g=Polygon(pts).buffer(0)
            if g.area and g.intersection(p).area>.6*g.area: skip.append(f'{k}:{n}'); v.setdefault('far',[]).append(f'{k}:{n}')
for e in extra:  # buildings system draws these footprints as ordinary buildings: replace them
    e['hide']=[i for i,r in recs.items() if np.hypot(np.mean([p[0] for p in r['ring']])-e['x'],np.mean([p[1] for p in r['ring']])-e['z'])<max(3,e['r']*.6) and abs(len(r['ring'])-len(osm_ring(e['k'])) if e['k'][0]=='w' else 0)<30]
json.dump(dict(venues=V,extra=extra,far=sorted(set(skip))),open(f'{R}/venues.json','w'),separators=(',',':'))
for k,v in V.items(): print(k,v['y'],v.get('h'),len(v['ring']),v['ring'][0])
for e in extra: print(e)
