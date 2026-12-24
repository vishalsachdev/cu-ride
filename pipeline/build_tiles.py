"""OSM + Overture + 3DEP lidar/DEM + NAIP -> public/data (tiles, city, graph, heights). See docs/DATA.md for the format."""
import json,os,sys,gzip,math,time,collections,numpy as np,shapely,duckdb,mapbox_earcut as earcut
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); import heights_rule
from shapely import STRtree,Polygon,LineString,Point,MultiPolygon,box
from shapely.ops import unary_union,linemerge
from scipy import ndimage as ndi
from PIL import Image
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
import multiprocessing as mp
from common import *
import facts_graph, facts_rules
import paint,changes_2025,removed_trees,tree_filter,paint_flat
Image.MAX_IMAGE_PIXELS=None
T=256; HG=8.0                       # tile size, height grid step (m)
FINE=1; FINE_NEAR=14.   # ground lattice (m) and reach (m) around decks and underpass cuts
xa,za=ll2xz(W,N); xb,zb=ll2xz(E,S)
TX0,TZ0,TX1,TZ1=math.ceil(xa/T),math.ceil(za/T),math.floor(xb/T),math.floor(zb/T)   # [TX0,TX1)
# ---- layers (ground classes). LOW ones sit at kerb-bottom level
L=dict(road=0,service=1,parking=2,driveway=3,cycleway=4,sidewalk=5,plaza=6,grass=7,lawn=8,wood=9,farm=10,water=11,pitch=12,track=13,sand=14,gravel=15,garden=16,court=17,rail=18)
LOW={0,1,2,3}; KERB=0.12; WATER_DROP=0.6; BANK=2.2
WID=dict(motorway=11.5,motorway_link=5.5,trunk=10,primary=12,primary_link=5.5,secondary=10.5,secondary_link=5.5,tertiary=9.5,tertiary_link=5.5,residential=8.6,unclassified=7.6,living_street=6.5,road=7,service=5.2,busway=6.5)
PATH_KINDS = {'footway','path','cycleway','pedestrian','track','steps','bridleway'}
FURNITURE = {'lamp','pole','pylon','bollard'}
WILD_SURFACES = (L['grass'], L['lawn'], L['wood'], L['garden'])
# NAIP shows two narrow carriageways on either side of the planted Willis
# Park median. The local-street fallback otherwise assigns two lanes to each.
MEASURED_WIDTHS = {5339923: 5.2, 931018296: 5.2}
PARK_MEDIANS = {236128071}


def wild_cover(tags):
    return (tags.get('natural') in {'grassland','scrub','heath'} or tags.get('landuse') == 'meadow'
            or any(tags.get(key) == 'prairie' for key in ('grassland','garden:type','garden:style','landcover','planting'))
            or (tags.get('leisure') == 'garden' and 'prairie' in tags.get('name','').lower().split()))


def corridor_axes(edges, *, at_grade=False):
    selected = [e for e in edges if not (at_grade and e.get('grade'))]
    axes = np.array([LineString(np.asarray(e['p']).reshape(-1, 2)) for e in selected], dtype=object)
    half = np.array([e['w']/2 for e in selected])
    kinds = np.array([e['h'] for e in selected])
    return axes, half, kinds


def corridor_hits(points, axes, half, tree, extra):
    if not len(axes):
        return np.empty((2,0), dtype=int)
    i, j = tree.query(points, 'dwithin', distance=half.max()+extra)
    within = shapely.distance(points[i], axes[j]) <= half[j]+extra
    return i[within], j[within]


def fence_gap(line, axes, half, tree):
    crossings = tree.query(line, 'intersects')
    if len(crossings) == 0:
        return None
    # The extra centimetre protects the clearance when endpoints are rounded.
    return shapely.union_all(shapely.buffer(axes[crossings], half[crossings]+.31))


def furniture_conflicts(props, axes, half, kinds):
    """Return carriageway conflicts and mapped bollards that need a bypass."""
    points = shapely.points(np.array([(round(p[1],2),round(p[2],2)) for p in props]).reshape(-1,2))
    kind = np.array([p[0] for p in props])
    i, j = corridor_hits(points, axes, half, STRtree(axes), 0)
    # On footways, retain lamps and poles along the edge. At road ends, a
    # rounded paving cap can extend past the travel way and up to a real post.
    path = np.isin(kinds[j], list(PATH_KINDS))
    centre = shapely.distance(points[i], axes[j]) <= .45
    road = ~path & shapely.intersects(shapely.buffer(axes[j], half[j]-.12, cap_style='flat'), points[i])
    bad = np.zeros(len(props), dtype=bool)
    bypass = np.zeros(len(props), dtype=bool)
    bad[i[(kind[i] != 'bollard') & (road | (path & centre))]] = True
    bypass[i[kind[i] == 'bollard']] = True
    return bad, bypass
TRUNK_CLEAR=1.0; TRUNK_MAX_MOVE=6.0
TRUNK_FALLBACK=(.6,.45)         # D16b: when every spot 1 m beyond the kerb is on a path, a trunk may stand this much beyond it (trunk radius is about .2-.4 m)
CENTRE_D=.8    # a surveyed trunk this close to a carriageway centre line gets the photo test even when the verge move could place it (formerly exempt by street name)
PHOTO_EXG=8.   # NAIP excess green (2G-R-B, mean of 5x5 pixels = 3 m) above which the photo shows vegetation; bare asphalt reads -5 to -25, canopy +15 to +40
TRUNK_LOG=[]   # (x, z, decision, detail) of every trunk that stood inside a carriageway, written to raw/trunk_decisions.tsv
_NAIP=[]
def photo_green(xy):
    """True where the NAIP photo shows vegetation at each (x,z) (D16: a trunk that stood in the carriageway is kept only where the photo shows a tree on the verge, never on bare pavement)."""
    if not _NAIP:
        im=np.asarray(naip()).astype('f4'); _NAIP.append((im[:,:,1]*2-im[:,:,0]-im[:,:,2]))
    g=_NAIP[0]; h,w=g.shape; kx=111320*math.cos(math.radians(40.10985)); out=np.zeros(len(xy),bool)
    for k,(x,z) in enumerate(xy):
        px=int((-88.22840+x/kx-W)/(E-W)*w); py=int((N-(40.10985-z/110950))/(N-S)*h)
        if 2<=px<w-2 and 2<=py<h-2: out[k]=g[py-2:py+3,px-2:px+3].mean()>PHOTO_EXG
    return out
def trunks_off_carriageway(xy, axes, half, tree, footprints, paths=None):
    """D16: a trunk standing in or against the carriageway moves out to the verge (road half width + TRUNK_CLEAR) along the line from the
    centre line; its crown radius is untouched. Returns (new xy, moved mask, still-in-road mask). Moves above TRUNK_MAX_MOVE are not made."""
    xy=np.array(xy,float); moved=np.zeros(len(xy),bool)
    for _ in range(3):
        pts=shapely.points(xy)
        i,j=tree.query(pts,'dwithin',distance=half.max()+TRUNK_CLEAR)
        if not len(i): break
        d=shapely.distance(pts[i],axes[j]); hit=d<half[j]+TRUNK_CLEAR-.02
        if not hit.any(): break
        i,j,d=i[hit],j[hit],d[hit]
        order=np.lexsort((d,i)); i,j,d=i[order],j[order],d[order]; first=np.r_[True,i[1:]!=i[:-1]]; i,j,d=i[first],j[first],d[first]
        for a,b,dd in zip(i,j,d):
            on=shapely.line_interpolate_point(axes[b],shapely.line_locate_point(axes[b],pts[a])); c=np.array([on.x,on.y])
            v=xy[a]-c
            if dd<1e-3:
                t=shapely.line_interpolate_point(axes[b],min(axes[b].length,shapely.line_locate_point(axes[b],pts[a])+.5)); w=np.array([t.x,t.y])-c
                v=np.array([-w[1],w[0]])
            v=v/(np.linalg.norm(v) or 1)
            cand=None
            for clear,extra in ((TRUNK_CLEAR,0.),(TRUNK_CLEAR,1.2),(TRUNK_CLEAR,2.4),(TRUNK_CLEAR,3.6),(TRUNK_FALLBACK[0],0.),(TRUNK_FALLBACK[1],0.)):
                q=c+v*(half[b]+clear+extra)
                if paths is None or not len(corridor_hits(shapely.points([q]),paths[0],paths[1],paths[2],.5)[0]): cand=q; break
            if cand is None: continue          # every verge spot is on a path: leave the trunk where it is
            xy[a]=cand; moved[a]=True
    pts=shapely.points(xy)
    i,j=tree.query(pts,'dwithin',distance=half.max()+TRUNK_CLEAR)
    bad=np.zeros(len(xy),bool)
    if len(i):
        bad[i[shapely.distance(pts[i],axes[j])<half[j]+TRUNK_CLEAR-.05]]=True
    return xy,moved,bad
def num(s,d=None):
    try: return float(str(s).split(';')[0].replace('m','').replace("'",''))
    except Exception: return d
# ---------------------------------------------------------------- rasters
def naip():
    f=f'{RAW}/naip.jpg'
    if os.path.exists(f): return Image.open(f)
    print('WARNING no NAIP: grey stand-in'); return Image.new('RGB',(1600,1440),(118,112,104))
STEP_MAX=2.4; SPIKE=.8
def terrain_steps(h):
    """K23: single cells that stand more than SPIKE m off their neighbours' median are lidar or DEM noise (the 217.8 / 219.1 chequer
    at (1695,3583)); they take the median. Then no two neighbouring 8 m cells differ by more than STEP_MAX m (0.3 slope): both ends of a
    longer step move toward each other, so a cut or embankment stays but cannot be read as a cliff."""
    h=h.astype('f8'); n=0
    for _ in range(2):
        p=np.pad(h,1,mode='edge'); nb=np.stack([p[1+dj:p.shape[0]-1+dj,1+di:p.shape[1]-1+di] for dj in(-1,0,1) for di in(-1,0,1) if dj or di])
        med=np.median(nb,axis=0); spike=(np.abs(h-med)>SPIKE)&((np.abs(nb-med)<.5).sum(0)>=6)
        h[spike]=med[spike]; n+=int(spike.sum())
    moved=0
    def limit(h):
        w=0
        for _ in range(150):
            worst=0.; corr=np.zeros_like(h)
            for ax in(0,1):
                d=np.diff(h,axis=ax); over=np.abs(d)-STEP_MAX; m=over>.005
                if not m.any(): continue
                worst=max(worst,float(over.max())); c=np.where(m,np.sign(d)*over/2,0.)
                if ax==0: corr[:-1]+=c; corr[1:]-=c
                else: corr[:,:-1]+=c; corr[:,1:]-=c
            if worst<=.005: break
            h=h+corr*.5; w+=1
        return h,w
    h,moved=limit(h)
    for _ in range(3):   # the relaxation can leave a lone cell standing off its neighbours: median again, then the slope limit again (last word)
        p=np.pad(h,1,mode='edge'); nb=np.stack([p[1+dj:p.shape[0]-1+dj,1+di:p.shape[1]-1+di] for dj in(-1,0,1) for di in(-1,0,1) if dj or di])
        med=np.median(nb,axis=0); spike=(np.abs(h-med)>SPIKE-.05)&((np.abs(nb-med)<.5).sum(0)>=6); h[spike]=med[spike]; n+=int(spike.sum())
        h,w=limit(h); moved+=w
    print('terrain: spikes smoothed',n,'slope-limit passes',moved,flush=True)
    return h.astype('f4')
def load_height(ground, roofs, x0, z0):
    dem=np.load(f'{RAW}/dem.npy'); H,Wd=dem.shape
    gx=np.arange(TX0*T-64,TX1*T+65,HG); gz=np.arange(TZ0*T-64,TZ1*T+65,HG); X,Z=np.meshgrid(gx,gz)
    lon,lat=xz2ll(X,Z)
    s=ndi.gaussian_filter(dem,1.6)
    h=ndi.map_coordinates(s,[(N-lat)/(N-S)*H-.5,(lon-W)/(E-W)*Wd-.5],order=1,mode='nearest').astype('f4')
    # The archive stores mean classified ground elevation per occupied square
    # metre. Use multiple independently occupied cells, including in steep cuts.
    from warnings import catch_warnings, simplefilter
    offsets = np.arange(-4, 4)
    ix = (gx[:, None] - x0).astype(int) + offsets
    valid_x = (ix >= 0) & (ix < ground.shape[1])
    sample_x = np.clip(ix, 0, ground.shape[1]-1)[None, :, None, :]
    reliable=np.full(h.shape,np.nan)
    roof_cover=np.zeros(h.shape,bool)
    repaired = 0
    for first in range(0, len(gz), 32):
        rows = gz[first:first+32]
        iz = (rows[:, None] - z0).astype(int) + offsets
        sample_z=np.clip(iz,0,ground.shape[0]-1)[:,None,:,None]
        valid=((iz>=0)&(iz<ground.shape[0]))[:,None,:,None]&valid_x[None,:,None,:]
        samples=np.where(valid,ground[sample_z,sample_x],np.nan)
        support = np.isfinite(samples).sum(axis=(2, 3))
        with catch_warnings():
            simplefilter('ignore', RuntimeWarning)
            observed = np.nanmedian(samples.reshape(len(rows), len(gx), -1), axis=2)
        block = h[first:first+len(rows)]
        fix = (support >= 12) & (np.abs(observed-block) > 1.5)
        block[fix] = observed[fix]
        repaired += fix.sum()
        positive=support>=12
        reliable[first:first+len(rows)]=np.where(positive,observed,np.nan)
        roof_cover[first:first+len(rows)]=((roofs[sample_z,sample_x]>0)&valid).sum(axis=(2,3))>=16

    # Under a measured roof there may be no ground points at all. Fill those
    # gaps only where several surrounding stations agree on the local level.
    known=np.isfinite(reliable)
    elevations=np.where(known,reliable,0.)
    weight=ndi.uniform_filter(known.astype(float),size=5,mode='constant')
    divisor=np.maximum(weight,1/25)
    mean=ndi.uniform_filter(elevations,size=5,mode='constant')/divisor
    spread=ndi.uniform_filter(elevations**2,size=5,mode='constant')/divisor-mean**2
    under_roof=~known&roof_cover&(weight>=.24-1e-8)&(spread<.65**2)&(np.abs(h-mean)>1.5)
    h[under_roof]=mean[under_roof]
    print('terrain cells repaired',repaired,'plus roof-covered gaps',under_roof.sum(),flush=True)
    h=terrain_steps(h)
    return h,gx[0],gz[0]
HGT=HX=HZ=None
def ht(x,z):
    x=np.asarray(x,float); z=np.asarray(z,float)
    u=(x-HX)/HG; v=(z-HZ)/HG; i=np.clip(np.floor(u).astype(int),0,HGT.shape[1]-2); j=np.clip(np.floor(v).astype(int),0,HGT.shape[0]-2); a=u-i; b=v-j
    return HGT[j,i]*(1-a)*(1-b)+HGT[j,i+1]*a*(1-b)+HGT[j+1,i]*(1-a)*b+HGT[j+1,i+1]*a*b
# ---------------------------------------------------------------- OSM
def load_osm():
    els=json.load(open(f'{RAW}/osm.json'))['elements']; W_,N_,R_=[],[],[]
    lons=[];lats=[];idx=[]
    seen=set()
    for e in els:
        k=(e['type'],e['id'])
        if k in seen: continue
        seen.add(k); t=e.get('tags',{})
        if e['type']=='node': x,z=ll2xz(e['lon'],e['lat']); N_.append((e['id'],t,x,z))
        elif e['type']=='way':
            g=[p for p in e.get('geometry',[]) if p]
            if len(g)<2: continue
            x,z=ll2xz(np.array([p['lon'] for p in g]),np.array([p['lat'] for p in g])); W_.append((e['id'],t,np.c_[x,z],e.get('nodes',[])))
        elif t.get('type')=='multipolygon':
            o,i=[],[]
            for m in e.get('members',[]):
                g=[p for p in (m.get('geometry') or []) if p]
                if len(g)<2: continue
                x,z=ll2xz(np.array([p['lon'] for p in g]),np.array([p['lat'] for p in g])); (i if m.get('role')=='inner' else o).append(LineString(np.c_[x,z]))
            try:
                po=unary_union(list(shapely.polygonize([linemerge(o) if len(o)>1 else o[0]]).geoms) or [g for g in shapely.polygonize(o).geoms]) if o else None
                if po is None or po.is_empty: continue
                if i:
                    pi=unary_union(list(shapely.polygonize(i).geoms)); po=po.difference(pi)
                R_.append((e['id'],t,po))
            except Exception: pass
    return W_,N_,R_
def poly(a):
    if len(a)<4 or abs(a[0]-a[-1]).max()>.01: return None
    p=Polygon(a); return p if p.is_valid else p.buffer(0)
def road_width(t, way_id=None):
    h=t['highway']; w=paint.width_metres(t.get('width'))
    if w and 2<w<40: return w
    if way_id in MEASURED_WIDTHS: return MEASURED_WIDTHS[way_id]
    n=num(t.get('lanes')); one=t.get('oneway') in('yes','-1'); b=WID.get(h,6)
    if h=='service':
        s=t.get('service'); return {'driveway':3.4,'parking_aisle':6.2,'alley':4.0,'drive-through':3.6}.get(s,5.2)
    if n:
        w=n*3.25+(.6 if h not in('residential','unclassified') else 1.8)
        if h in('residential','unclassified') and not one: w=max(w,b)
    elif one: w=max(4.6,b*.62)
    else: w=b
    return w+1.6*len(bike_lanes(t))
def bike_lanes(t):
    """sides (L/R) with a marked or protected bike lane; width reserved in road_width"""
    return {k for k,v in paint.bike_sides(t).items() if v in('lane','track','shoulder')}
def lvl(t): return num(t.get('layer'),0) or 0
def classify_area(t):
    a=t.get('amenity');lu=t.get('landuse');le=t.get('leisure');na=t.get('natural');hw=t.get('highway')
    if (t.get('intermittent')=='yes' and t.get('water')=='basin'
            and 'grass' in (t.get('surface'),t.get('landcover'),lu)):
        return 'lawn'
    if na=='water' or t.get('waterway') in('riverbank','dock') : return 'water'
    if a in('parking',) and t.get('parking','surface') in('surface','street_side','lane'): return 'parking'
    if hw in('pedestrian','footway') or t.get('area:highway') in('pedestrian','footway'): return 'plaza'
    if hw in('service','residential') and t.get('area')=='yes': return 'service'
    if le=='pitch': return 'court' if t.get('sport') in('basketball','tennis','pickleball','volleyball_','skateboard') and t.get('surface') not in('grass','sand') else ('sand' if t.get('surface')=='sand' or t.get('sport') in('beachvolleyball','volleyball') else 'pitch')
    if le=='track': return 'track'
    if na=='sand' or t.get('golf')=='bunker': return 'sand'
    if lu=='flowerbed' or le=='garden' : return 'garden'
    if na in('wood','scrub') or lu=='forest': return 'wood'
    if lu in('farmland',): return 'farm'
    if le in('park','golf_course','common') or lu in('grass','recreation_ground','cemetery','meadow','village_green') or na in('grassland',): return 'lawn'
    if lu in('construction','brownfield','quarry'): return 'gravel'
    if lu=='railway' : return None
    return None


def clip_graph(nodes, edges):
    bounds=box(TX0*T,TZ0*T,TX1*T,TZ1*T)
    x0,z0,x1,z1=bounds.bounds
    clipped_nodes,clipped_edges,exits=[],[],[]
    keys={}

    def node(key,p):
        if key not in keys:
            keys[key]=len(clipped_nodes)
            clipped_nodes.append(p.tolist())
            if p[0] in (x0,x1) or p[1] in (z0,z1):
                exits.append(keys[key])
        return keys[key]

    for i,e in enumerate(edges):
        p=np.asarray(e['p']).reshape(-1,2)
        inside=np.all((p>=[x0,z0])&(p<=[x1,z1]),axis=1)
        if inside.all():
            paths=[p]
        else:
            paths=[]
            current=[]
            # Clip individual segments to preserve direction and continuity
            # even when an OSM edge crosses itself or re-enters the map.
            for j,(a,b) in enumerate(zip(p,p[1:])):
                if np.array_equal(a,b):
                    continue
                if inside[j] and inside[j+1]:
                    coords=np.array([a,b])
                else:
                    part=LineString([a,b]).intersection(bounds)
                    if part.is_empty or part.geom_type!='LineString':
                        if current:
                            paths.append(np.asarray(current))
                            current=[]
                        continue
                    coords=np.round(np.asarray(part.coords),2)
                    if np.dot(coords[-1]-coords[0],b-a)<0:
                        coords=coords[::-1]
                if current and not np.array_equal(current[-1],coords[0]):
                    paths.append(np.asarray(current))
                    current=[]
                if not np.array_equal(coords[0],coords[-1]):
                    current.extend(coords[1:] if current else coords)
            if current:
                paths.append(np.asarray(current))
        for j,path in enumerate(paths):
            a=e['a'] if np.array_equal(nodes[e['a']],path[0]) else (i,j,'a')
            b=e['b'] if np.array_equal(nodes[e['b']],path[-1]) else (i,j,'b')
            clipped_edges.append(dict(e,a=node(a,path[0]),b=node(b,path[-1]),p=path.ravel().tolist()))
    return dict(nodes=clipped_nodes,edges=clipped_edges,exits=exits)


PRI=['road','service','parking','driveway','cycleway','sidewalk','plaza','rail','water','court','track','pitch','sand','garden','gravel','wood','farm','lawn']
G={}
def prepare():
    global HGT,HX,HZ
    with np.load(f'{RAW}/lidar.npz') as lidar:
        HGT,HX,HZ=load_height(lidar['grnd'],lidar['bld'],int(lidar['X0']),int(lidar['Z0']))
    print('height',HGT.shape,HGT.min(),HGT.max(),flush=True)
    W_,N_,R_=load_osm(); print('osm',len(W_),len(N_),len(R_),flush=True)
    lay=collections.defaultdict(list); marks=[]; nodeuse=collections.Counter(); roads=[]; paths=[]; cross=[]; bars=[]; rails=[]; bridges=[]; water_lines=[]
    parks=[]; aisles=[]; road_axes=[]; wild=[]; medians=[]
    CAR={'motorway','motorway_link','trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','residential','unclassified','living_street','busway'}
    # B (2026-12-22): a way that is drawn as a deck by structures.ts (ids in structures_ride.json) is NOT part of the ground: no road or path class, kerb, paint or side-file surface
    # under it (the ground there is the bank, or the lower road of an underpass cut). The ways that continue it end with a round cap that reaches under the deck: cut that back to the deck footprint.
    DECK_IDS={}; sj0=f'{ROOT}/public/data/structures_ride.json'
    if os.path.exists(sj0): DECK_IDS={d['id']:d['w'] for d in json.load(open(sj0))['decks']}   # id -> drawn deck width
    BR_FOOT=collections.defaultdict(list)
    DECK_AREA=[]; DECK_AREA_T=None
    if os.path.exists(sj0):
        for d in json.load(open(sj0))['decks']:
            if len(d['p'])>=6: DECK_AREA.append(LineString(np.asarray(d['p']).reshape(-1,3)[:,:2]).buffer(d['w']/2+.4,cap_style='flat'))
        DECK_AREA_T=STRtree(DECK_AREA) if DECK_AREA else None
    def on_a_deck(ls):
        # a bridged sidewalk or path mapped as its own way beside the carriageway lies on that deck: the deck is drawn, so it has no ground class
        if DECK_AREA_T is None or ls.length<1: return False
        return sum(DECK_AREA[j].intersection(ls).length for j in DECK_AREA_T.query(ls,'intersects'))>.7*ls.length
    for id,t,a,nd in W_:
        hw=t.get('highway')
        if id in DECK_IDS and hw and t.get('area')!='yes' and t.get('bridge') and t['bridge']!='no' and len(a)>1:
            a2=np.asarray(a,float).copy(); EXT_=1.5   # structures.ts adds a 2.3 m approach slab beyond each deck end (extendDeckEnds): the ground class stops 0.8 m inside its outer edge (hidden under the slab): the 1 m surface cell centres just outside the slab edge (which the checks sample) stay classified
            for e_,q_ in ((0,1),(-1,-2)):
                u_=a2[e_]-a2[q_]; l_=np.hypot(*u_) or 1.; a2[e_]=a2[e_]+u_/l_*EXT_
            f=LineString(a2).buffer(max(DECK_IDS[id],road_width(t,id) if hw in WID else 3)/2+.4,cap_style='flat')
            for n_ in (nd[0],nd[-1]): BR_FOOT[n_].append(f)
    # a deck carried on beyond its OSM way (structures.py R4) lies over part of the ways that continue it: their ground class and paint stop at the deck
    XTRIM=collections.defaultdict(list); XFOOT=[]
    if os.path.exists(sj0):
        for d in json.load(open(sj0))['decks']:
            if not d.get('ex'): continue
            a2=np.asarray(d['p']).reshape(-1,3)[:,:2].copy()
            f=LineString(a2).buffer(d['w']/2+.4,cap_style='flat'); XFOOT.append((f,d['hw']))
            for w_ in d['xw']: XTRIM[w_].append(f)
    def trim_cap(geom,nd,wid=None):
        for f in XTRIM.get(wid,()): geom=geom.difference(f)
        for n_ in (nd[0],nd[-1]):
            for f in BR_FOOT.get(n_,()): geom=geom.difference(f)
        return geom
    for id,t,a,nd in W_:
        hw=t.get('highway')
        area=t.get('area')=='yes' or (hw is None)
        if hw and t.get('area')!='yes':
            under=t.get('tunnel') in('yes','building_passage') or t.get('indoor')=='yes' or hw in('corridor','elevator','construction','proposed','platform')
            if t.get('bridge') and t['bridge']!='no':
                bridges.append(dict(id=id,p=a.round(2).tolist(),hw=hw,w=round(road_width(t,id) if hw in WID else 3,2),layer=lvl(t),n=t.get('name')))
            if under or (t.get('bridge') and lvl(t)>0 and (hw in('motorway','motorway_link') or (hw in('footway','path') and id not in DECK_IDS and on_a_deck(LineString(a))))): continue   # a footway or path bridge that is not a drawn deck (structures.py dropped it: a path on a slope) is an ordinary path on the ground, or the trail ends in a hole (90: the Boardwalk Trail)
            dk=id in DECK_IDS      # drawn as a deck: stays in the road graph (grade edge), has no ground class, kerb or paint
            ls=LineString(a)
            if hw in CAR:
                w=road_width(t,id); roads.append((id,t,a,nd,w)); nodeuse.update(nd); nodeuse.update(nd[1:-1])
                if not dk: lay['road'].append(trim_cap(ls.buffer(w/2,quad_segs=4,cap_style='round'),nd,id)); road_axes.append((ls,w))
            elif hw=='service':
                w=road_width(t); dr=t.get('service')=='driveway'
                aisle=t.get('service')=='parking_aisle'
                surface=trim_cap(ls.buffer(w/2,quad_segs=16 if aisle else 2,cap_style='round'),nd,id)
                if aisle: aisles.append(surface)
                if not dk: lay['parking' if aisle else 'driveway' if dr else 'service'].append(surface)
                roads.append((id,t,a,nd,w))
            elif hw in PATH_KINDS:
                width=paint.width_metres(t.get('width'))
                if t.get('footway') in('crossing','access_aisle') or t.get('cycleway')=='crossing' or t.get('path')=='crossing':
                    cross.append((id,t,a,nd)); paths.append((id,t,a,nd,min(max(width or 2.4,1.2),14))); continue
                w=width or {'cycleway':3.0,'path':2.4,'pedestrian':5,'track':3,'steps':2.2}.get(hw,1.8 if t.get('footway')=='sidewalk' else 2.1)
                w=min(max(w,1.2),14); k='cycleway' if hw=='cycleway' or (hw=='path' and t.get('bicycle')=='designated') else ('gravel' if t.get('surface') in('gravel','fine_gravel','dirt','ground','unpaved','compacted') else 'sidewalk')
                if not dk: lay[k].append(trim_cap(ls.buffer(w/2,quad_segs=3,cap_style='round'),nd,id))
                paths.append((id,t,a,nd,w))
            continue
        if t.get('railway') in('rail','spur','siding') : rails.append((id,t,a)); 
        if t.get('railway') in('rail',) and not t.get('bridge') and not t.get('tunnel'): lay['rail'].append(LineString(a).buffer(1.9,cap_style='flat')); continue
        if t.get('waterway') in('stream','river','ditch','canal') and not t.get('tunnel'):
            lay['water'].append(LineString(a).buffer({'river':5,'stream':1.6,'canal':4}.get(t['waterway'],.8))); water_lines.append(a); continue
        k=classify_area(t)
        w=wild_cover(t)
        if k or w:
            p=poly(a)
            if p is not None and not p.is_empty:
                if k: lay[k].append(p)
                if w: wild.append(p)
                if id in PARK_MEDIANS: medians.append(p)
                elif t.get('leisure')=='park': parks.append(p)
    for id,t,p in R_:
        k=classify_area(t)
        w=wild_cover(t)
        if (k or w) and not p.is_empty:
            p=p if p.is_valid else p.buffer(0)
            if k: lay[k].append(p)
            if w: wild.append(p)
            if t.get('leisure')=='park': parks.append(p)
    park_index=STRtree(parks)
    median_index=STRtree(medians)
    # A park boundary can follow the road centreline or even include the
    # pavement. Clip only the round extensions beyond short approaches
    # to a park. The carriageway itself keeps its full mapped width.
    for i,(road,(axis,width)) in enumerate(zip(lay['road'],road_axes)):
        exclusions=[parks[j] for j in park_index.query(road,'intersects')
                    if axis.intersection(parks[j].buffer(-.2)).length<5]
        if exclusions:
            body=axis.buffer(width/2,quad_segs=4,cap_style='flat')
            road=road.difference(shapely.union_all(exclusions).difference(body))
        for j in median_index.query(road,'intersects'):
            median=medians[j]
            if axis.intersection(median.buffer(-.2)).length<5:
                road=road.difference(median)
        lay['road'][i]=road
    G['aisle_tree']=STRtree(aisles)
    G['lay']={k:(v,STRtree(v)) for k,v in lay.items()}
    G['wild']=wild,STRtree(wild)
    print('layers',{k:len(v) for k,v in lay.items()},flush=True)
    # ---- road graph
    cid={}; nodes=[]; edges=[]
    def node(n,x,z):
        if n not in cid: cid[n]=len(nodes); nodes.append([round(float(x),2),round(float(z),2)])
        return cid[n]
    use=collections.Counter()
    for r in roads+paths:
        use.update(set(r[3])); use[r[3][0]]+=1; use[r[3][-1]]+=1
    for r in roads+paths:
        id,t,a,nd,w=r; s=0
        for i in range(1,len(nd)):
            if use[nd[i]]>1 or i==len(nd)-1:
                seg=a[s:i+1]; e=dict(a=node(nd[s],*a[s]),b=node(nd[i],*a[i]),p=np.round(seg,2).ravel().tolist(),h=t['highway'],w=round(w,2))
                if t.get('name'): e['n']=t['name']
                if t.get('oneway') in ('yes','true','1','-1'): e['o']=-1 if t['oneway']=='-1' else 1
                elif 'oneway' not in t and (t.get('junction')=='roundabout' or t['highway']=='motorway'): e['o']=1
                if num(t.get('lanes')): e['l']=int(num(t['lanes']))
                b=''.join(sorted(bike_lanes(t))); 
                if b: e['bl']=b
                if 'crossing' in (t.get('footway'),t.get('cycleway'),t.get('path')): e['x']=1
                if t.get('footway')=='sidewalk': e['sw']=1
                if t.get('service'): e['sv']=t['service']
                if lvl(t) or any(t.get(k) not in (None,'no') for k in ('bridge','tunnel')):
                    e['grade']=1
                if t.get('maxspeed'): e['ms']=int(num(t['maxspeed'],25) or 25)
                edges.append(e); s=i
    G['graph']=clip_graph(nodes,edges)
    facts_graph.repair(G['graph'],W_,paint.width_metres)
    G['facts_outlines']=facts_rules.outlines(W_)
    graph_edges=G['graph']['edges']
    axes,half,kinds=corridor_axes(graph_edges,at_grade=True)
    axis_tree=STRtree(axes)
    tree_axes,tree_half,_=corridor_axes([e for e in graph_edges if e['h'] in {'footway','path','cycleway'}])
    G['tree_paths']=tree_axes,tree_half,STRtree(tree_axes)
    drive=[e for e in graph_edges if e['h'] not in PATH_KINDS and not e.get('grade')]
    ra,rh,rk=corridor_axes(drive)
    G['road_axes']=ra,rh,STRtree(ra); G['road_kinds']=rk; G['road_names']=np.array([e.get('n','') for e in drive])
    # ---- road paint, bike infrastructure, parking lines, signs, racks (pipeline/paint.py)
    els=json.load(open(f'{RAW}/osm.json'))['elements']; bike_ids=paint.bicycle_route_ways(els); del els
    # a deck way has no paint on the ground
    PT=paint.build(ht,[r for r in roads if r[0] not in DECK_IDS],[r for r in paths if r[0] not in DECK_IDS],[r for r in cross if r[0] not in DECK_IDS],N_,W_,R_,G['lay'],bike_ids); G['paint']=PT
    if XFOOT:
        xu=unary_union([f for f,_ in XFOOT]); kept=[]
        for m in PT.marks:
            if m[0].intersects(xu):
                g=m[0].difference(xu)
                kept.extend((p,*m[1:]) for p in polys(g))
            else: kept.append(m)
        PT.marks[:]=kept
    G['marks']=([m[0] for m in PT.marks],STRtree([m[0] for m in PT.marks])); G['mcol']=[(m[1],m[2]) for m in PT.marks]
    # ---- props
    P=[]
    KIND={'highway':{'street_lamp':'lamp','stop':'stop','traffic_signals':'signal','bus_stop':'bus_stop','give_way':'yield'},'amenity':{'bench':'bench','bicycle_parking':'bike_rack','waste_basket':'bin','post_box':'post_box','fountain':'fountain','bicycle_repair_station':'bike_repair','drinking_water':'water_tap','shelter':'shelter','vending_machine':'vending','recycling':'bin'},'emergency':{'fire_hydrant':'hydrant','phone':'blue_phone'},'barrier':{'bollard':'bollard','gate':'gate','planter':'planter'},'leisure':{'picnic_table':'picnic'},'man_made':{'flagpole':'flag','street_cabinet':'cabinet','manhole':'manhole'},'power':{'pole':'pole','tower':'pylon'},'tourism':{'artwork':'art','information':'info'},'historic':{'memorial':'memorial','monument':'memorial'}}
    for id,t,x,z in N_:
        for k,m in KIND.items():
            if t.get(k) in m: P.append((m[t[k]],x,z,{a:t[a] for a in('name','capacity','direction','bicycle_parking','shelter','height','backrest') if a in t})); break
    for id,t,a,nd in W_:
        for k,m in KIND.items():
            if k!='highway' and t.get(k) in m: c=a.mean(0); P.append((m[t[k]],c[0],c[1],{x:t[x] for x in('name','capacity') if x in t})); break
    selected=[i for i,p in enumerate(P) if p[0] in FURNITURE]
    blocked,bypass=furniture_conflicts([P[i] for i in selected],axes,half,kinds)
    for i in np.asarray(selected)[bypass]:
        P[i][3]['passage']='1.5'
    removed=set(np.asarray(selected)[blocked])
    G['props']=[p for i,p in enumerate(P) if i not in removed]
    print('mapped furniture conflicts removed',len(removed),'bollards tagged',bypass.sum(),flush=True)
    fences=[]
    FENCE_KIND=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'fence_kind.json')))   # OSM way id -> kind, only where a photo confirms it (black iron pickets, Memorial Stadium east wall)
    for wid,t,a,_ in W_:
        kind=t.get('barrier')
        if kind not in ('fence','wall','hedge','retaining_wall','guard_rail','jersey_barrier'):
            continue
        if kind=='fence' and str(wid) in FENCE_KIND: kind=FENCE_KIND[str(wid)]
        line=LineString(a)
        if kind in ('fence','fence_iron','wall','hedge') and not lvl(t):
            gap=fence_gap(line,axes,half,axis_tree)
            if gap is not None:
                line=line.difference(gap)
        fences.extend((part,kind,num(t.get('height'),1.8 if kind=='fence_iron' else None)) for part in paint.lines_of(line) if part.length>=.02)
    G['fences']=fences; G['ft']=STRtree([f[0] for f in fences])
    DECK_CLASS={**{k:L['road'] for k in WID},'service':L['service'],'cycleway':L['cycleway'],'footway':L['sidewalk'],'path':L['sidewalk'],'pedestrian':L['sidewalk'],'steps':L['sidewalk'],'track':L['sidewalk']}
    dk=[(LineString(b['p']).buffer(b['w']/2+.2,cap_style='flat'),DECK_CLASS[b['hw']]) for b in bridges if b['hw'] in DECK_CLASS and len(b['p'])>1]
    dk+=[(f,DECK_CLASS[h]) for f,h in XFOOT if h in DECK_CLASS]
    G['decks']=[d[0] for d in dk]; G['deck_cls']=[d[1] for d in dk]; G['deck_t']=STRtree(G['decks'])
    # D20/blocker: the ground mesh is clipped to an 8 m lattice, so under a deck or in an underpass cut it has no vertices where structures.ts re-heights the ground (zones, cuts, abutments). Cells near a deck or cut are cut at FINE m instead.
    sj=f'{ROOT}/public/data/structures_ride.json'; fb=[]
    if os.path.exists(sj):
        sd=json.load(open(sj))
        for d in sd['decks']:
            if d.get('over')!='rail' and len(d['p'])>=6: fb.append(LineString(np.asarray(d['p']).reshape(-1,3)[:,:2]).buffer(d['w']/2+FINE_NEAR))
        for c in sd['cuts']:
            if len(c['p'])>=6: fb.append(LineString(np.asarray(c['p']).reshape(-1,3)[:,:2]).buffer(max(c['l'],c['r'])+FINE_NEAR))
    G['fine_t']=STRtree(fb) if fb else None
    G['bridges']=bridges; G['rails']=[dict(p=a.round(2).ravel().tolist(),b=1 if t.get('bridge') else 0) for id,t,a in rails]
    ot=[(x,z,t.get('species') or t.get('genus') or '',t.get('leaf_type','')) for id,t,x,z in N_ if t.get('natural')=='tree']
    G['otrees']=ot
    import_buildings(W_,R_)


def import_buildings(W_,R_):
    """Overture and OSM buildings and building parts into G (also used by edge_buildings.py)"""
    import shapely.wkb as wkb
    db=duckdb.connect(); db.execute('load spatial')
    B=[]
    columns = ('id,ST_AsWKB(geometry),height,num_floors,{classes},names.primary,roof_shape,'
               'roof_height,facade_material,facade_color,roof_color,sources[1].record_id,min_height,'
               'roof_orientation,roof_direction,{parent},is_underground')
    def read_buildings(file, classes, parent):
        fields = columns.format(classes=classes, parent=parent)
        return db.execute(f"select {fields} from '{RAW}/{file}.parquet'").fetchall()

    osm = {('w', id): (t, poly(a)) for id, t, a, _ in W_ if 'building' in t or 'building:part' in t}
    osm.update({('r', id): (t, g) for id, t, g in R_ if 'building' in t or 'building:part' in t})

    def from_osm(sid):
        try:
            return osm.get((sid[0], int(sid[1:].split('@')[0])), ({}, None))[0]
        except (TypeError, ValueError, IndexError):
            return {}

    def loc(b):
        g=wkb.loads(bytes(b))
        return shapely.transform(g,lambda c:np.c_[ll2xz(c[:,0],c[:,1])])

    def roof_tags(t, shape=None, height=None, orient=None, direction=None):
        return dict(rs=t.get('roof:shape') or shape, roof_height=num(t.get('roof:height')) or height,
                    orientation=t.get('roof:orientation') or orient,
                    direction=num(t.get('roof:direction'), direction))

    next_id=0
    for r in read_buildings('ov_building', 'class,subtype', 'has_parts'):
        g=loc(r[1])
        if not g.is_valid:
            g=g.buffer(0)
        t=from_osm(r[12])
        for p in polys(g):
            if p.area>6:
                i=next_id
                next_id+=1
                if r[17]:
                    continue
                B.append(dict(i=i,id=r[0],g=p,h=r[2],f=r[3] or num(t.get('building:levels')),
                              c=r[4] or t.get('building') or '',s=r[5] or '',n=r[6] or t.get('name'),
                              mt=r[9] or t.get('building:material'),fc=r[10] or t.get('building:colour'),
                              rc=r[11] or t.get('roof:colour'),osm=r[12],parts=0,
                              **roof_tags(t,r[7],r[8],r[14],r[15])))
    parts = collections.defaultdict(list)
    osm_parts = []
    exported_parts = []
    for r in read_buildings('ov_building_part','NULL,NULL','building_id'):
        if r[17]:
            continue
        t=from_osm(r[12])
        for g in polys(shapely.make_valid(loc(r[1]))):
            p=dict(id=r[0],b=r[16],g=g,h=r[2],mh=r[13] or 0,mt=r[9],
                   **roof_tags(t,r[7],r[8],r[14],r[15]))
            parts[r[16]].append(p)
            exported_parts.append(p)
    for (kind,id),(t,g) in osm.items():
        if g is None or g.is_empty or underground(t):
            continue
        sid=f'{kind}{id}'
        if t.get('building:part') not in (None,'no'):
            osm_parts.append(dict(g=g,h=num(t.get('height')),mh=num(t.get('min_height'),0),
                                  **roof_tags(t)))
        if t.get('building') not in (None,'no') and g.area>6:
            G.setdefault('osm_buildings',[]).append(dict(id=sid,osm=sid,g=g,h=num(t.get('height')),
                 f=num(t.get('building:levels')),c=t['building'],s='',n=t.get('name'),parts=0,
                 mt=t.get('building:material'),fc=t.get('building:colour'),**roof_tags(t)))
    G['parts']=exported_parts
    G['preferred_parts']=parts
    G['osm_parts']=(osm_parts,STRtree([p['g'] for p in osm_parts]))
    G['next_building_id']=next_id
    G['B']=B
    print('buildings',len(B),flush=True)

def underground(t):
    return (t.get('location') == 'underground' or t.get('building') == 'underground'
            or t.get('parking') == 'underground' or lvl(t) < 0)


def new_building_id():
    i=G['next_building_id']
    G['next_building_id']+=1
    return i


def lidar_window(g, grid, x0, z0):
    x,z,u,v=g.bounds
    i,j=max(math.floor(x-x0),0),max(math.floor(z-z0),0)
    k,l=min(math.ceil(u-x0),grid.shape[1]),min(math.ceil(v-z0),grid.shape[0])
    if i>=k or j>=l:
        return slice(0,0),slice(0,0),np.zeros((0,0),bool)
    xs=np.arange(i,k)+x0+.5
    zs=np.arange(j,l)+z0+.5
    return slice(j,l),slice(i,k),shapely.contains_xy(g,xs[None,:],zs[:,None])


def clean_buildings(bld, x0, z0):
    original = G['B']
    src = np.array([b['g'] for b in original], dtype=object)
    lookup = STRtree(src)
    for b in G.get('osm_buildings',[]):
        g=b['g']
        overlap=shapely.intersection(src[lookup.query(g,'intersects')],g)
        if shapely.area(overlap).sum() >= g.area*.1:
            continue
        for p in polys(g):
            jj,ii,inside=lidar_window(p,bld,x0,z0)
            z=bld[jj,ii][inside]
            z=z[z>0]
            if len(z)>=max(6,inside.sum()*.3) and np.median(z)>building_base(p)+1.8:
                original.append(dict(b,g=p,i=new_building_id(),added_osm=True))
    ranked=sorted(original,key=lambda b:b['g'].area)
    geometries=[b['g'] for b in ranked]
    tree=STRtree(geometries)
    kept={}
    for i,b in enumerate(ranked):
        g=b['g']
        parts=[]
        for j in tree.query(g,'intersects'):
            if j>=i:
                continue
            for p in kept.get(j, ()):
                if g.intersection(p['g']).area>.02:
                    parts.append(p['g'])
        if parts:
            g=g.difference(shapely.union_all(parts))
        out=[]
        for p in sorted(polys(shapely.set_precision(g,.01)),key=lambda p:-p.area):
            if p.area>6:
                out.append(dict(b,g=p,i=b['i'] if not out else new_building_id()))
        kept[i]=out
    G['B']=sorted((p for group in kept.values() for p in group),key=lambda b:b['i'])
    print('lidar-supported OSM buildings',sum(b.get('added_osm',False) for b in G['B']),flush=True)


NO_CARVE={'bridge','roof','carport','parking','train_station','stadium','grandstand','hangar','garage','garages'}
def clear_building_conflicts():
    """K16: a building=shelter box whose OSM shelter point is drawn by props is dropped (it was drawn twice).
    K24/17384: a building does not lie across a drivable carriageway; the part inside the road corridor is cut away (bridges, decks and car ports excepted)."""
    shelters=shapely.points(np.array([(p[1],p[2]) for p in G['props'] if p[0]=='shelter']).reshape(-1,2))
    out=[]; dropped=0; carved=0
    ra,rh,rt=G['road_axes']; kinds=G['road_kinds']
    for b in G['B']:
        g=b['g']
        if b['c']=='shelter' and len(shelters) and shapely.dwithin(g,shelters,2.5).any():
            dropped+=1; continue
        if b['c'] not in NO_CARVE:
            hit=rt.query(g.buffer(rh.max()),'intersects')
            cuts=[]
            for k in hit:
                if kinds[k]=='service':
                    # parking aisles and driveways hug walls: only a centre line that runs through the building more than 3 m counts, cut 1.5 m each side
                    if ra[k].intersection(g).length>3: cuts.append(ra[k].buffer(1.5,cap_style='flat'))
                elif ra[k].distance(g)<rh[k]-.2: cuts.append(ra[k].buffer(rh[k]-.2,cap_style='flat'))
            if cuts:
                cut=unary_union(cuts)
                if g.intersection(cut).area>1.5:
                    parts=[q for q in polys(shapely.set_precision(g.difference(cut),.01)) if q.area>6]
                    carved+=1
                    if not parts: continue
                    for n,q in enumerate(sorted(parts,key=lambda q:-q.area)):
                        out.append(dict(b,g=q,i=b['i'] if not n else new_building_id()))
                    continue
        out.append(b)
    G['B']=out
    print('shelter boxes dropped',dropped,'buildings carved off a carriageway',carved,flush=True)
def building_base(g):
    # Sample evenly along the boundary so digitizer vertex density and a
    # single low corner cannot select the elevation of the entire building.
    perimeter = g.exterior
    samples = shapely.line_interpolate_point(perimeter, np.linspace(
        0, perimeter.length, max(8, math.ceil(perimeter.length/4)), endpoint=False))
    return float(np.median(ht(*shapely.get_coordinates(samples).T)))


ROOF_TYPES={'flat':0,'gabled':1,'gable':1,'hipped':2,'hip':2,'pyramidal':2}


def roof_axes(g):
    r=np.asarray(g.minimum_rotated_rectangle.exterior.coords)
    vec=np.diff(r[:3],axis=0)
    axis=vec[np.argmax(np.linalg.norm(vec,axis=1))]
    axis=axis/np.linalg.norm(axis)
    return axis,np.array([-axis[1],axis[0]])


def roof_fit(b, points, elev, base):
    g=b['g']
    a,c=roof_axes(g)
    tag=ROOF_TYPES.get(b.get('rs'))
    v=elev-base
    if len(v)>=4:
        hi,lo=np.percentile(v,[97,8])
        if not 1.8<hi<130:
            v=v[:0]
            points=points[:0]
    if len(v)<4:
        f=b['f']
        h=b['h'] or (f*3.2+.6 if f else {'house':4.2,'detached':4.2,'garage':2.8,'shed':2.4}.get(b['c'],4))
        kind=tag if tag is not None else int(b['c'] in ('house','detached') and g.area<400)
        ridge=b.get('roof_height') or min(1.9,h*.4)
        return dict(r=kind,h_=max(1.8,h-ridge) if kind else h,rh=ridge,ra=roof_angle(b,a,c)),np.inf
    flat=np.percentile(v,97 if v.std()<1 else 85)
    best=dict(r=0,h_=float(flat))
    error=float(np.mean(np.abs(v-flat)))
    if tag==0:
        return best,error
    if b.get('direction') is not None or b.get('orientation') in ('along','across'):
        angle=roof_angle(b,a,c)
        axes=[np.array([math.cos(angle),math.sin(angle)])]
    else:
        axes=[a,c]
    best_cost=np.inf if tag else float(np.mean(np.abs(v-np.median(v))))*.86
    for axis in axes:
        frame=np.column_stack((axis,[-axis[1],axis[0]]))
        vertices=np.asarray(g.exterior.coords)@frame
        low,high=vertices.min(axis=0),vertices.max(axis=0)
        half=(high-low)/2
        if half[1]<1.5:
            continue
        along,across=np.abs(points@frame-(low+high)/2).T
        for kind in ((tag,) if tag else (1,2)):
            profile=1-across/half[1]
            if kind==2:
                profile=np.minimum(profile,(half[0]-along)/half[1])
            profile=np.maximum(profile,-.5)
            centre=float(profile.mean())
            shifted=profile-centre
            variation=np.dot(shifted,shifted)
            if variation<1e-8:
                continue
            ridge=np.dot(shifted,v)/variation
            eave=v.mean()-ridge*centre
            if tag:
                ridge=b.get('roof_height') or (ridge if ridge>=.7 else max(.8,min(3.,float(hi-lo))))
                eave=np.median(v-ridge*profile)
            eave=max(eave,2.2)
            cost=float(np.mean(np.abs(eave+ridge*profile-v)))
            if ridge>=.7 and (tag or ridge/half[1]>=.16) and cost<best_cost:
                best_cost=error=cost
                best=dict(r=kind,h_=float(eave),rh=float(ridge),ra=math.atan2(axis[1],axis[0]))
    if tag and not best['r']:
        ridge=b.get('roof_height') or .8
        best=dict(r=tag,h_=max(2.2,float(flat)-ridge),rh=ridge,ra=roof_angle(b,a,c))
    return best,error


def roof_angle(b,a,c):
    if b.get('direction') is not None:
        # OSM direction is the bearing down the slope, across the ridge.
        return math.radians(b['direction'])
    axis=c if b.get('orientation')=='across' else a
    return math.atan2(axis[1],axis[0])


MAX_LEVELS=3; SLIVER_MIN=4.0
def section_width(p):
    r=np.asarray(p.minimum_rotated_rectangle.exterior.coords)[:4]
    return float(min(np.linalg.norm(r[1]-r[0]),np.linalg.norm(r[2]-r[1])))
def hero_hidden():
    """Footprints (hide.ring plus pad) of the hero landmarks: their walls are drawn by the landmark, so no roof splitting there."""
    f=f'{ROOT}/public/landmarks/hero/index.json'
    out=[]
    if os.path.exists(f):
        for it in json.load(open(f)).get('landmarks',[]):
            h=it.get('hide') or {}
            r=h.get('ring')
            if r and len(r)>=6: out.append(Polygon(np.asarray(r).reshape(-1,2)).buffer(float(h.get('pad',1))))
    return out
def partition(g, regions, min_area):
    """Overlay measured regions on the parent and keep a single shared boundary at each seam."""
    remaining=g
    parts=[]
    for region,meta in regions:
        cut=remaining.intersection(region,grid_size=.01)
        valid=[p for p in polys(cut) if p.area>=min_area]
        if valid:
            parts.extend((p,meta) for p in valid)
            remaining=remaining.difference(shapely.union_all(valid,grid_size=.01),grid_size=.01)
    rest=list(polys(remaining))
    for p in rest:
        if p.area>=min_area:
            parts.append((p,{}))
        elif p.area>.02:
            if not parts:
                return []
            i=max(range(len(parts)),key=lambda k:parts[k][0].intersection(p).length)
            merged=parts[i][0].union(p,grid_size=.01)
            if merged.geom_type!='Polygon':
                return []
            parts[i]=(merged,parts[i][1])
    # K1/V6: roof sections narrower than SLIVER_MIN fold into the neighbour they share most boundary with, and at most MAX_LEVELS remain
    while len(parts)>1:
        narrow=[k for k,(p,_) in enumerate(parts) if section_width(p)<SLIVER_MIN]
        if not narrow and len(parts)<=MAX_LEVELS: break
        k=narrow[0] if narrow else min(range(len(parts)),key=lambda q:parts[q][0].area)
        shared=[parts[k][0].buffer(.06).intersection(q).area if j!=k else -1 for j,(q,_) in enumerate(parts)]
        j=int(np.argmax(shared))
        if shared[j]<=0:
            return []
        merged=parts[j][0].union(parts[k][0].buffer(.02)).buffer(-.02,join_style=2).buffer(0)
        merged=shapely.set_precision(merged,.01)
        if merged.geom_type!='Polygon' or merged.is_empty:
            return []
        keep=parts[j][1] if parts[j][0].area>=parts[k][0].area else parts[k][1]
        parts[j]=(merged,keep)
        del parts[k]
    return parts if 2<=len(parts)<=MAX_LEVELS else []


def mapped_sections(b):
    g=b['g']
    records=G['preferred_parts'].get(b['id'],[])
    osm,tree=G['osm_parts']
    local=[osm[i] for i in tree.query(g,'intersects')]
    # Prefer explicitly surveyed parts and more specific parts inside podiums.
    sections=[]
    for p in sorted([*local,*records],key=lambda p:(p['h'] or 0,p['g'].area),reverse=True):
        if p['g'].intersection(g).area < .7*p['g'].area:
            continue
        fields={k:p[k] for k in ('rs','roof_height','orientation','direction','h') if p.get(k) is not None}
        sections.append((p['g'],fields))
    return partition(g,sections,6) if sections else []


def stepped_sections(b, z, mask, x0, z0):
    """Propose partitions from gaps between populated lidar roof levels."""
    values=z[mask]
    bins=np.arange(math.floor(values.min()),math.ceil(values.max())+1,.5)
    count,edges=np.histogram(values,bins)
    peaks=np.flatnonzero((count>=25)&(count==ndi.maximum_filter1d(count,7)))
    levels=edges[peaks]+.25
    for lo,hi in sorted(zip(levels,levels[1:]),key=lambda pair:pair[0]-pair[1]):
        if hi-lo<3:
            break
        active=(z>(lo+hi)/2)&mask
        if active.sum()<40 or (mask&~active).sum()<40:
            continue
        active=ndi.binary_fill_holes(active | ndi.binary_closing(active,iterations=2))&mask
        regions=[]
        for geom,_ in shapes(active.astype('u1'),mask=active,transform=from_origin(x0,z0,1,-1)):
            p=shapely.geometry.shape(geom)
            if p.area>=40:
                p=p.simplify(1.1,preserve_topology=True)
                rect=p.minimum_rotated_rectangle
                if p.area/rect.area>.92:
                    p=rect
                regions.append((p,{}))
        sections=partition(b['g'],regions,40)
        if sections:
            yield sections


def section_model(b, sections, points, values, base):
    measured=[]
    for g,meta in sections:
        q=shapely.contains_xy(g,*points.T)
        if q.sum()<max(8,g.area*.12) and not meta.get('h'):
            return [],np.inf
        entry={**b,**meta,'g':g}
        opts,err=roof_fit(entry,points[q],values[q],base)
        measured.append(({**entry,**opts},q.sum(),err))
    support=sum(n for _,n,_ in measured)
    error=sum(n*err for _,n,err in measured if n)/support if support else np.inf
    return [part for part,_,_ in measured],error


def pitched_sections(b, points, values, base, initial_error):
    """Fit large compound roofs on either side of a measured section boundary."""
    g=b['g']
    best,best_error=[],initial_error*.82
    for axis in roof_axes(g):
        normal=np.array([-axis[1],axis[0]])
        frame=np.column_stack((axis,normal))
        low,high=(f(np.asarray(g.exterior.coords)@frame,axis=0) for f in (np.min,np.max))
        if high[0]-low[0]<20:
            continue
        for fraction in (.25,.4,.5,.6,.75):
            cut=low[0]+fraction*(high[0]-low[0])
            x,z=low-2; u,v=high+2
            left=Polygon(np.array([[x,z],[cut,z],[cut,v],[x,v]])@frame.T)
            sections=partition(g,[(left,{})],80)
            parts,err=section_model(b,sections,points,values,base) if sections else ([],np.inf)
            if parts and err<best_error:
                best,best_error=parts,err
    return best,best_error


CANOPY_MIN=3.0; CROWN_MAX=12.0; CROWN_K=float(os.environ.get('CROWN_K',.9)); CROWN_P=float(os.environ.get('CROWN_P',0)); RESIDUAL=int(os.environ.get('RESIDUAL',2)); RMIN=int(os.environ.get('RMIN',5)); REACH=float(os.environ.get('REACH',1.5)); PEAKW=int(os.environ.get('PEAKW',7)); RIM=float(os.environ.get('RIM',.4))
# Tuned on ten tiles against lidar canopy (pipeline/check_data.py D10): K scales the crown's own area radius, RIM adds the leaf edge,
# P (off) would widen a crown to the given share of its pixels, REACH is how far past its crown a trunk may move to find clear ground.
RIM_SMALL=2.0; RIM_GROW=float(os.environ.get('RIM_GROW',1.3)); RIM_LENS=float(os.environ.get('RIM_LENS',1.0)); RIM_REACH=float(os.environ.get('RIM_REACH',.0)); RIM_OUT=float(os.environ.get('RIM_OUT',.5))
def lens(R,r,d):
    """overlap area of two discs"""
    if d>=R+r: return 0.
    if d<=abs(R-r): return math.pi*min(R,r)**2
    a=R*R*math.acos((d*d+R*R-r*r)/(2*d*R))+r*r*math.acos((d*d+r*r-R*R)/(2*d*r))
    return a-.5*math.sqrt((-d+r+R)*(d+r-R)*(d-r+R)*(d+r+R))
def merge_rims(crowns):
    """T2: a measured crown under RIM_SMALL m radius whose centre lies on the rim of a larger crown is a fragment of it. It folds into the
    larger crown, whose radius grows so that the disc area equals the union (at most RIM_GROW times its own). Surveyed crowns never merge or move."""
    if not crowns: return crowns
    x=np.array([c[0] for c in crowns]); z=np.array([c[1] for c in crowns]); r=np.array([c[3] for c in crowns]); sv=np.array([c[6] for c in crowns],bool)
    big=np.flatnonzero(r>=RIM_SMALL); small=np.flatnonzero((r<RIM_SMALL)&~sv)
    tree=STRtree(shapely.points(x[big],z[big])); R=r.copy(); dead=np.zeros(len(crowns),bool); gain=np.zeros(len(crowns)); reach=r.copy()
    for i in small[np.argsort(-r[small])]:
        near=tree.query(Point(x[i],z[i]),predicate='dwithin',distance=float(RIM_GROW*12+RIM_SMALL))
        best=None
        for q in big[near]:
            d=math.hypot(x[q]-x[i],z[q]-z[i])
            if .55*r[q]<=d<=r[q]+RIM_OUT*r[i] and (best is None or d-r[q]<best[0]): best=(d-r[q],q,d)
        if best is None: continue
        _,q,d=best; add=math.pi*r[i]**2-RIM_LENS*lens(R[q],r[i],d)
        if (R[q]**2*math.pi+gain[q]+add)>(RIM_GROW*r[q])**2*math.pi: continue
        gain[q]+=add; dead[i]=True; reach[q]=max(reach[q],d+RIM_REACH*r[i])
    out=[]
    for k,c in enumerate(crowns):
        if dead[k]: continue
        if gain[k]>0: c=(c[0],c[1],c[2],min(RIM_GROW*c[3],max(math.sqrt(c[3]**2+gain[k]/math.pi),reach[k])),*c[4:])
        out.append(c)
    print('rim fragments merged',int(dead.sum()),'of',len(small),'small unsurveyed crowns',flush=True)
    return out
def extract_crowns(lidar_path,veg,roofmask,X0,Z0,outlines):
    """Canopy height model -> crowns. Markers are the surveyed OSM trunks and the lidar tree tops; a marker-controlled
    watershed on the smoothed model gives each crown its own pixels, and the radius comes from that crown's area and
    spread (up to CROWN_MAX). A trunk that would stand on a road, path, building or water moves to the nearest clear ground
    inside its crown; surveyed trunks never move. Canopy left uncovered gets crowns of its own. Returns
    (x, z, height, radius, species, leaf type, surveyed)."""
    H,Wd=veg.shape
    with np.load(lidar_path) as lidar: grnd=lidar['grnd']
    xs=np.arange(Wd)+X0+.5
    ch=veg
    for first in range(0,H,128):
        zs=np.arange(first,min(first+128,H))+Z0+.5
        g=grnd[first:first+len(zs)]
        base=ht(xs[None,:],zs[:,None]).astype('f4')
        g=np.where(np.isfinite(g)&(g>0),g,base)
        v=ch[first:first+len(zs)]; v-=g
        v[(v<0)|(v>42)]=0
        v[roofmask[first:first+len(zs)]]=0
    del grnd
    can=ndi.binary_closing(ch>CANOPY_MIN,iterations=1)&~roofmask
    ch[~can]=0
    # areas the crowns must not stand on (conservative, pixels touched by the shape)
    tf=dict(out_shape=(H,Wd),transform=from_origin(X0,Z0,1,-1),dtype='uint8',all_touched=True)
    bad=rasterize(outlines,**tf).view(bool)
    for n in ('road','service','water'):
        if n in G['lay']: bad|=rasterize(G['lay'][n][0],**tf).view(bool)
    bad|=rasterize(list(G['aisle_tree'].geometries),**tf).view(bool)
    axes,half,_=G['tree_paths']
    bad|=rasterize([a.buffer(h+.5+.45) for a,h in zip(axes,half)],**tf).view(bool)
    print('crown masks',flush=True)
    sm=ndi.gaussian_filter(ch,1.3)
    surveyed=[(x,z,sp,lt) for x,z,sp,lt in G['otrees'] if not len(G['tree_footprints'].query(Point(round(x,2),round(z,2)),'within'))]
    sx=np.array([t[0] for t in surveyed]); sz=np.array([t[1] for t in surveyed])
    si=np.floor(sx-X0).astype(int); sj=np.floor(sz-Z0).astype(int)
    inside=(si>=0)&(si<Wd)&(sj>=0)&(sj<H); surveyed=[t for t,k in zip(surveyed,inside) if k]; sx,sz,si,sj=sx[inside],sz[inside],si[inside],sj[inside]
    markers=np.zeros((H,Wd),'i4')
    near=np.zeros((H,Wd),bool); near[sj,si]=True; near=ndi.binary_dilation(near,iterations=2)
    peaks=(sm==ndi.maximum_filter(sm,PEAKW))&(sm>CANOPY_MIN)&can&~near
    pj,pi=np.nonzero(peaks)
    ns=len(surveyed)
    markers[pj,pi]=np.arange(ns+1,ns+1+len(pj))
    markers[sj,si]=np.arange(1,ns+1)
    # canopy components that hold no marker get one at their highest point
    comp,nc=ndi.label(can,structure=np.ones((3,3)))
    has=np.zeros(nc+1,bool); has[comp[markers>0]]=True; has[0]=True
    mj,mi=np.nonzero(~has[comp]&(sm==ndi.maximum_filter(sm,5))&(sm>CANOPY_MIN))
    seen=set(); k=0; keep=[]
    for j,i in zip(mj,mi):
        c=comp[j,i]
        if c in seen: continue
        seen.add(c); keep.append((j,i))
    if keep:
        kj,ki=map(np.array,zip(*keep)); markers[kj,ki]=np.arange(ns+len(pj)+1,ns+len(pj)+1+len(kj))
    print('markers',ns,len(pj),len(keep),flush=True)
    cost=np.clip((50-sm)*200,0,65535).astype('u2'); cost[~can]=65535
    lab=ndi.watershed_ift(cost,markers); del cost,markers
    lab[~can]=0
    out=[]
    ids=ns+len(pj)+len(keep)
    def emit(lab,fixed,ids,rim=0.):
        """lab: crown label raster (0 = none). fixed: label -> (x, z) for surveyed trunks."""
        jj,ii=np.nonzero(lab); L_=lab[jj,ii]
        order=np.argsort(L_,kind='stable'); jj,ii,L_=jj[order],ii[order],L_[order]
        u,start,cnt=np.unique(L_,return_index=True,return_counts=True)
        cx=np.add.reduceat(ii+.5,start)/cnt+X0; cz=np.add.reduceat(jj+.5,start)/cnt+Z0
        hm=np.maximum.reduceat(ch[jj,ii],start)
        res={}
        for n,l in enumerate(u):
            res[l]=[cx[n],cz[n],float(hm[n]),int(cnt[n]),start[n]]
        # trunk position
        trunk={}; moved={}
        for l,(x,z,h,c,s) in res.items():
            if l in fixed: trunk[l]=fixed[l]; continue
            i,j=int(x-X0),int(z-Z0); r=int(np.clip(CROWN_K*math.sqrt(c/math.pi),1,CROWN_MAX)*REACH)+2
            j0,j1,i0,i1=max(j-r,0),min(j+r+1,H),max(i-r,0),min(i+r+1,Wd)
            ok=~bad[j0:j1,i0:i1]
            jy,ix=np.mgrid[j0:j1,i0:i1]
            d2=(ix+.5+X0-x)**2+(jy+.5+Z0-z)**2
            ok&=d2<=r*r
            if not ok.any(): continue
            if ok[j-j0,i-i0] if (j0<=j<j1 and i0<=i<i1) else False: trunk[l]=(x,z); continue
            d2=np.where(ok,d2,np.inf); q=np.unravel_index(np.argmin(d2),d2.shape)
            trunk[l]=(ix[q]+.5+X0,jy[q]+.5+Z0); moved[l]=math.sqrt(d2[q])
        # radius: crown's own area, widened to cover 85% of its pixels from the trunk
        done={}
        for l,(x,z,h,c,s) in res.items():
            t=trunk.get(l)
            if t is None: continue
            seg=slice(s,s+c); d=np.hypot(ii[seg]+.5+X0-t[0],jj[seg]+.5+Z0-t[1])
            q=int(CROWN_P*(c-1)); r85=np.partition(d,q)[q] if c>3 and CROWN_P>0 else 0
            r=min(CROWN_MAX,max(CROWN_K*math.sqrt(c/math.pi)+rim+.5*moved.get(l,0),r85,1.2))
            done[l]=[*t,h,r,c]
        return done
    fixed={l+1:(surveyed[l][0],surveyed[l][1]) for l in range(ns)}
    res=emit(lab,fixed,ids,RIM)
    covered=np.zeros((H,Wd),bool)
    discs={}
    def stamp(x,z,r):
        i,j=int(x-X0),int(z-Z0); R=int(math.ceil(r))+1
        j0,j1,i0,i1=max(j-R,0),min(j+R+1,H),max(i-R,0),min(i+R+1,Wd)
        jy,ix=np.ogrid[j0:j1,i0:i1]
        covered[j0:j1,i0:i1]|=((ix+.5+X0-x)**2+(jy+.5+Z0-z)**2)<r*r
    for l,(x,z,h,r,c) in res.items(): stamp(x,z,r)
    # surveyed trees without any canopy pixels keep a small crown from the nearest height
    surv_out={}
    for l in range(ns):
        x,z,sp,lt=surveyed[l]
        if l+1 in res:
            _,_,h,r,c=res[l+1]; h=max(h,3.0)
        else:
            i,j=int(x-X0),int(z-Z0); h=float(ch[max(j-2,0):j+3,max(i-2,0):i+3].max()) or 3.6; r=min(max(h*.3,1.2),4)
            stamp(x,z,r)
        out.append((x,z,h,r,sp,lt,1))
    for l,(x,z,h,r,c) in res.items():
        if l>ns+len(pj)+len(keep) or l<=ns: continue
        if h>3.2: out.append((x,z,h,r,'','',0))
    # canopy still uncovered: crowns of its own, up to two rounds
    for rnd in range(RESIDUAL):
        rest=can&~covered
        if RMIN>=6: rest=ndi.binary_opening(rest,structure=np.ones((2,2)))
        cl,n=ndi.label(rest,structure=np.ones((3,3)))
        big=np.bincount(cl.ravel())>=RMIN; big[0]=False
        cl=np.where(big[cl],cl,0)
        if not cl.any(): break
        r2=emit(cl,{},0); added=0
        for l,(x,z,h,r,c) in r2.items():
            if h>3.2:
                out.append((x,z,h,r,'','',0)); stamp(x,z,r); added+=1
        print('residual crowns',rnd,added,flush=True)
    return out

EDGE_MIN=25.   # m2 of a building that must lie inside the map for its part to be kept
def edge_clip(B):
    """A building is drawn by the tile that holds its centre. One whose centre lies outside the map but whose footprint reaches in (Market Place Mall, w138519993: centre 13 m north of the edge) was dropped whole.
    Its part inside the map edge is kept instead; the cut follows the edge. Pieces under EDGE_MIN m2 are left out of the tiles.
    The far view still needs everything outside: a building wholly outside, one with no piece of EDGE_MIN m2 inside, and the part outside the edge of a cut one stay in the list with far=1
    (measured like the rest, written to far.cut only, never to a tile). Same result as pipeline/edge_buildings.py: one far row for the piece inside, one for the part outside."""
    edge=box(TX0*T,TZ0*T,TX1*T,TZ1*T); out=[]; late=[]; clipped=0
    for b in B:
        if in_extent(b['g'].centroid): out.append(b); continue
        if not b['g'].intersects(edge): out.append(dict(b,far=1)); continue
        n=0
        for p in sorted(polys(shapely.set_precision(b['g'].intersection(edge),.01)),key=lambda p:-p.area):
            if p.area>=EDGE_MIN and in_extent(p.centroid):
                out.append(dict(b,g=p,i=b['i'] if not n else new_building_id())); n+=1
        if not n: out.append(dict(b,far=1)); continue
        clipped+=1
        for p in sorted(polys(shapely.set_precision(b['g'].difference(edge),.01)),key=lambda p:-p.area):
            if p.area>6: late.append(dict(b,g=p,far=1))
    for b in late: out.append(dict(b,i=new_building_id()))      # numbers of the far-only parts come after those of the pieces in the tiles
    print('buildings clipped at the map edge',clipped,flush=True)
    return out
def measure_one(b,bld,top,veg,X0,Z0,img,HERO,stats):
    """One building as measured parts: roof form, height and colour from the lidar and the photo (used by measure() and edge_buildings.py)"""
    ih,iw=img.shape[:2]
    out=[]
    g=b['g']
    base=building_base(g)
    jj,ii,inside=lidar_window(g,bld,X0,Z0)
    z=bld[jj,ii]
    m=inside&(z>0)
    classified=m.copy()
    if m.sum()<max(4,inside.sum()*.15):
        z=top[jj,ii]
        m=inside&(z>0)&(veg[jj,ii]<z-.3)
    row,col=np.nonzero(m)
    points=np.c_[col+ii.start+X0+.5,row+jj.start+Z0+.5]
    values=z[m].astype(float)
    opts,error=roof_fit(b,points,values,base)
    hidden_by_hero=any(h.intersection(g).area>.3*g.area for h in HERO if h.intersects(g))
    preferred=[] if hidden_by_hero else mapped_sections(b)
    parts,part_error=section_model(b,preferred,points,values,base) if preferred else ([],np.inf)
    method='mapped_parts' if parts else None
    if (not hidden_by_hero and (not parts or part_error>4.5) and error>1.3 and g.area>85
            and classified.sum()>80 and b.get('rs') not in ROOF_TYPES):
        values_all=bld[jj,ii]
        # Keep the survey geometry unless classified returns support a
        # substantially better split and show a large mismatch.
        ceiling=min(error*.75,error-.8,part_error*.7)
        for sections in stepped_sections(b,values_all,classified,ii.start+X0,jj.start+Z0):
            proposal,cost=section_model(b,sections,points,values,base)
            if cost<min(ceiling,part_error):
                parts,part_error=proposal,cost
                method='stepped'
        if g.area>1500 and error>2.5:
            slopes,slope_error=pitched_sections(b,points,values,base,min(error,part_error) if parts else error)
            if slopes and (method!='mapped_parts' or slope_error<ceiling):
                parts=slopes
                method='compound_roof'
    if parts:
        stats[method]+=1
        # Retain the prior numeric building key on the largest piece.
        parts.sort(key=lambda p:-p['g'].area)
        for i,part in enumerate(parts):
            part['parts']=1
            if i:
                part['i']=new_building_id()
    else:
        parts=[{**b,**opts}]
        if error>2.5 and not opts['r']:
            parts[0]['multi']=1
    for part in parts:
        p=part['g']
        part['y']=base
        # lidar of 2019 saw empty ground where a building was finished later: heights.rule order is mapped height, mapped levels, named source, class default
        mh=heights_rule.missing_height(part['c'],p.area,part.get('f'),part.get('h'),part.get('n'),part.get('osm'),part['h_']+((part.get('rh') or 0) if part.get('r') else 0))
        if mh: part['h_'],part['hsrc']=mh[0],mh[1]; part['r']=0; part.pop('rh',None); stats['height_from',mh[1]]+=1
        q=p.buffer(-1.2)
        if q.is_empty:
            q=p
        x0,z0,x1,z1=q.bounds
        X,Z=np.meshgrid(np.linspace(x0,x1,8)[1:-1],np.linspace(z0,z1,8)[1:-1])
        k=shapely.contains_xy(q,X.ravel(),Z.ravel())
        if k.any():
            lon,lat=xz2ll(X.ravel()[k],Z.ravel()[k])
            u=np.clip(((lon-W)/(E-W)*iw).astype(int),0,iw-1)
            w=np.clip(((N-lat)/(N-S)*ih).astype(int),0,ih-1)
            part['col']=[int(c) for c in np.median(img[w,u],0)]
        else:
            part['col']=[120,115,110]
        stats['roof',part['r']]+=1
        out.append(part)
    return out

def measure():
    """Measure roof levels and colour, then extract tree centres from lidar."""
    with np.load(f'{RAW}/lidar.npz') as lidar:
        X0,Z0=int(lidar['X0']),int(lidar['Z0'])
        bld,top,veg=(lidar[k] for k in ('bld','top','veg'))
    H,Wd=bld.shape
    img=np.asarray(naip()); ih,iw=img.shape[:2]
    clean_buildings(bld,X0,Z0)
    clear_building_conflicts()
    G['B']=edge_clip(G['B'])
    stats=collections.Counter()
    HERO=hero_hidden(); print('hero footprints',len(HERO),flush=True)
    buildings=[]
    cache=os.environ.get('ROOF_CACHE')       # development only: reuse the measured roofs while tuning trees
    cached=bool(cache) and os.path.exists(cache)
    if cached:
        import pickle; G['B']=pickle.load(open(cache,'rb')); print('roofs from cache',len(G['B']),flush=True)
    for index,b in enumerate([] if cached else G['B']):
        if index and index%5000==0:
            print('roofs measured',index,flush=True)
        buildings.extend(measure_one(b,bld,top,veg,X0,Z0,img,HERO,stats))
    if not cached:
        G['B']=sorted(buildings,key=lambda b:b['i'])
        if cache:
            import pickle; pickle.dump(G['B'],open(cache,'wb'))
    del bld,top
    print('roofs',dict(stats),flush=True)
    G['B']=changes_2025.rebuild(G['B'],building_base)      # new, gone and replaced buildings of September 2025, cited in changes_2025.json
    G['B']=facts_rules.rebuild(G['B'],G['facts_outlines'])
    # ---- trees: crowns measured from the lidar canopy height model, surveyed OSM trunks kept exactly
    outlines = [b['g'] for b in G['B'] if in_extent(b['g'].centroid) and not b.get('far')]
    G['tree_footprints'] = STRtree(outlines)
    roofmask = rasterize(outlines, out_shape=(H,Wd), transform=from_origin(X0,Z0,1,-1), dtype='uint8').view(bool)
    G['trees']=merge_rims(extract_crowns(lidar_path=f'{RAW}/lidar.npz',veg=veg,roofmask=roofmask,X0=X0,Z0=Z0,outlines=outlines))
    G['trees']=merge_rims(tree_filter.apply(G['trees']))      # stray returns, poles, wires and wall edges are no trees; the first merge and the filter changed radii, so fragments are folded once more
    print('trees',len(G['trees']),'mapped',len(G['otrees']),flush=True)
# ---------------------------------------------------------------- per-tile
def polys(g):
    if g.is_empty: return
    if g.geom_type=='Polygon': yield g
    elif hasattr(g,'geoms'):
        for x in g.geoms: yield from polys(x)
def in_extent(p):
    return TX0*T <= p.x < TX1*T and TZ0*T <= p.y < TZ1*T
def tri(p):
    rings=[np.asarray(p.exterior.coords)[:-1]]+[np.asarray(r.coords)[:-1] for r in p.interiors]
    v=np.concatenate(rings); e=np.cumsum([len(r) for r in rings]).astype('u4')
    if len(v)<3: return v,np.zeros(0,'u4')
    f=earcut.triangulate_float64(v,e).astype('u4').reshape(-1,3)
    a,b,c=v[f[:,0]],v[f[:,1]],v[f[:,2]]; s=(b[:,0]-a[:,0])*(c[:,1]-a[:,1])-(b[:,1]-a[:,1])*(c[:,0]-a[:,0]); f[s>0]=f[s>0][:,::-1]   # CCW seen from +y
    return v,f.ravel()
def pack(path,meta,arrs):
    hdr={}; off=0; bl=[]
    for k,a in arrs.items():
        a=np.ascontiguousarray(a); b=a.tobytes(); pad=(-len(b))%4; hdr[k]=[a.dtype.str[1:],off,int(a.size)]; bl.append(b+b'\0'*pad); off+=len(b)+pad
    h=json.dumps(dict(a=hdr,m=meta),separators=(',',':'),ensure_ascii=False).encode(); h+=b' '*((-len(h))%4)
    open(path,'wb').write(gzip.compress(np.uint32(len(h)).tobytes()+h+b''.join(bl),8))
def tile(k):
    tx,tz=k; ox,oz=tx*T,tz*T; bx=box(ox,oz,ox+T,oz+T); big=box(ox-16,oz-16,ox+T+16,oz+T+16)
    raw={}
    for n in PRI:
        if n not in G['lay']: continue
        gs,tr=G['lay'][n]; q=tr.query(big,'intersects')
        if len(q): raw[n]=unary_union(shapely.intersection([gs[i] for i in q],big))
    done=None; V=[];F_=[];LY=[];n0=0; surf=np.full((T,T),L['grass'],'u1'); final={}
    for n in PRI+['grass']:
        g=raw.get(n) if n!='grass' else bx
        if g is None: continue
        g=g.intersection(bx) if n!='grass' else bx
        if done is not None: g=g.difference(done)
        g=shapely.set_precision(g,.01)
        if g.is_empty: continue
        done=g if done is None else unary_union([done,g]); final[n]=g
    # Follow the same 8 m elevation lattice used by the height sampler. Emit
    # whole grid cells in one batch and triangulate only the clipped cells.
    step=int(HG)
    X,Z=np.meshgrid(np.arange(ox,ox+T,step),np.arange(oz,oz+T,step))
    origins=np.c_[X.ravel(),Z.ravel()]
    cells=shapely.box(*origins.T,*(origins+step).T)
    cell_tree=STRtree(cells)
    fine=np.zeros(len(cells),bool)
    if G['fine_t'] is not None: fine[G['fine_t'].query(cells,'intersects')[0]]=True
    fsub=np.array([[a*FINE,b*FINE] for a in range(step//FINE) for b in range(step//FINE)]); fco=np.array([[0,0],[0,FINE],[FINE,FINE],[FINE,0]])
    corner_offsets=np.array([[0,0],[0,step],[step,step],[step,0]])
    quad_faces=np.array([0,1,2,0,2,3],dtype='u4')
    surface_shapes=[]
    for n,g in final.items():
        ly=L[n]; ps=[p for p in polys(g) if p.area>.02]
        if not ps: continue
        if n!='grass': surface_shapes.extend((p,ly) for p in ps)
        # W4/K8: the water surface lies WATER_DROP below the bank. Over a BANK-wide band inside the shore it climbs back to the bank (vertex depth below), so the bank slopes into the water
        # instead of ending in a vertical gap; the band gets its own vertices (a ring BANK inside the shore) and is always cut at the 8 m lattice like any clipped piece
        pieces=[(ps,False)]
        if n=='water':
            rings=[g]+[g.buffer(-d,join_style='round') for d in (BANK/4,BANK/2,BANK)]      # narrow creeks have no interior at BANK: the finer rings still give them a sloping profile
            pieces=[([q for q in polys(shapely.set_precision(a.difference(b) if not b.is_empty else a,.01)) if q.area>.02],True) for a,b in zip(rings,rings[1:])]+[([q for q in polys(rings[-1]) if q.area>.02],False)]
        for ps,force in pieces:
            if not ps: continue
            ps=np.asarray(ps,dtype=object)
            shapely.prepare(ps)
            pi,ci=cell_tree.query(ps,'intersects')
            whole=shapely.covers(ps[pi],cells[ci])&(not force); wf=whole&fine[ci]; whole&=~wf
            if wf.any():
                o=(origins[ci[wf],None,:]+fsub[None]).reshape(-1,2); q=(o[:,None,:]+fco).reshape(-1,2)
                f=quad_faces+(n0+np.arange(0,len(q),4,dtype='u4'))[:,None]
                V.append(q); F_.append(f.ravel()); LY.append(np.full(len(q),ly,'u1')); n0+=len(q)
            if whole.any():
                q=(origins[ci[whole],None,:]+corner_offsets).reshape(-1,2)
                f=quad_faces+(n0+np.arange(0,len(q),4,dtype='u4'))[:,None]
                V.append(q); F_.append(f.ravel()); LY.append(np.full(len(q),ly,'u1')); n0+=len(q)
            cj=ci[~whole&~wf]; ck=0
            for clipped in shapely.intersection(ps[pi[~whole&~wf]],cells[cj]):
                o=origins[cj[ck]]; fn=bool(fine[cj[ck]]); ck+=1
                for cp0 in polys(clipped):
                  for cp in ([q for a,b in fsub for q in polys(shapely.intersection(cp0,box(o[0]+a,o[1]+b,o[0]+a+FINE,o[1]+b+FINE)))] if fn else [cp0]):
                    if cp.area<.01: continue
                    v,f=tri(cp)
                    if not len(f): continue
                    V.append(v); F_.append(f+n0); LY.append(np.full(len(v),ly,'u1')); n0+=len(v)
    if surface_shapes:
        rasterize(surface_shapes,out=surf,transform=from_origin(ox,oz,1,-1))
    # B1: a rider on a bridge deck reads the deck's surface, not the creek under it (the deck itself is drawn by structures.ts)
    dq=G['deck_t'].query(bx,'intersects')
    if len(dq):
        deck=rasterize(((G['decks'][i],G['deck_cls'][i]) for i in dq),out_shape=(T,T),transform=from_origin(ox,oz,1,-1),fill=255,dtype='uint8')
        sel=(deck!=255)&(surf==L['water']); surf[sel]=deck[sel]
    x,z=np.concatenate(V).T
    F_=np.concatenate(F_); LY=np.concatenate(LY)
    drop=np.zeros(len(x))
    if 'water' in final:      # depth of each water vertex: 0 at the shore (flush with the bank), full WATER_DROP BANK metres in. Tile edges are not shores.
        wv=np.flatnonzero(LY==L['water']); shore=shapely.difference(final['water'].boundary,bx.boundary.buffer(.05))
        if len(wv):
            dist=np.full(len(wv),BANK) if shore.is_empty else np.minimum(shapely.distance(shapely.points(x[wv],z[wv]),shore),BANK)
            t_=dist/BANK; drop[wv]=WATER_DROP*t_*t_*(3-2*t_)
    y=ht(x,z)+np.where(np.isin(LY,list(LOW)),0,KERB)-drop
    # a tile near a deck or an underpass cut keeps 6 m of room under its lowest vertex: structures.ts lowers the ground in cuts, and positions are unsigned centimetres above base
    V=np.c_[x-ox,y,z-oz]; base=float(np.floor(y.min()))-(6. if G['fine_t'] is not None and len(G['fine_t'].query(bx,'intersects')) else 0.)
    q16=lambda a:np.clip(np.round(a*100),0,65535).astype('u2')
    A=dict(gp=q16(np.c_[V[:,0],V[:,1]-base,V[:,2]]).ravel(),gl=LY,gi=F_.astype('u4' if n0>65535 else 'u2'),sf=surf.ravel())
    wild,wild_tree=G['wild']
    wild_here=wild_tree.query(bx,'intersects')
    if len(wild_here):
        mask=rasterize(((wild[i],1) for i in wild_here),out_shape=(T,T),
                       transform=from_origin(ox,oz,1,-1),dtype='uint8')
        mask[~np.isin(surf,WILD_SURFACES)]=0
        if mask.any(): A['wg']=mask.ravel()
    # kerb lines (LOW/HIGH boundary), oriented with the low side on the left
    lowg=unary_union([g for n,g in final.items() if L[n] in LOW]) if any(L[n] in LOW for n in final) else None; K=[]
    if lowg is not None:
        inner=box(ox+.02,oz+.02,ox+T-.02,oz+T-.02)
        for p in polys(shapely.segmentize(lowg.simplify(.03),16)):
            p=shapely.geometry.polygon.orient(p)
            for r in [p.exterior,*p.interiors]:
                c=np.asarray(r.coords); s=np.c_[c[:-1],c[1:]]; m=(s[:,[0,2]]+s[:,[0,2]]*0); mx_=(s[:,0]+s[:,2])/2; mz_=(s[:,1]+s[:,3])/2
                on=((np.abs(s[:,0]-ox)<.02)&(np.abs(s[:,2]-ox)<.02))|((np.abs(s[:,0]-ox-T)<.02)&(np.abs(s[:,2]-ox-T)<.02))|((np.abs(s[:,1]-oz)<.02)&(np.abs(s[:,3]-oz)<.02))|((np.abs(s[:,1]-oz-T)<.02)&(np.abs(s[:,3]-oz-T)<.02))
                K.append(s[~on])
    if K:
        K=np.concatenate(K); K[:,[0,2]]-=ox; K[:,[1,3]]-=oz; A['kb']=q16(K).ravel()
    # paint: bp positions, bi index, bc colour class; off-street paint sits on the kerb-height surfaces
    ms,mt=G['marks']; mcol=G['mcol']; q=mt.query(bx,'intersects'); MV=[];MF=[];MC=[];MH=[];n1=0
    for i in q:
        g=ms[i]; c,hi=mcol[i]
        sg=2 if G['fine_t'] is not None and len(G['fine_t'].query(g,'intersects')) else 8     # paint near a deck or cut is cut as fine as the ground lattice (2 m), or a long ribbon floats over a lowered road
        for p in polys(shapely.segmentize(g,sg).intersection(bx) if not bx.contains(g) else shapely.segmentize(g,sg)):
            if p.area<.002: continue
            v,f=tri(p)
            MV.append(v); MF.append(f+n1); MC.append(np.full(len(v),c,'u1')); MH.append(np.full(len(v),hi,bool)); n1+=len(v)
    if MV:
        x,z=np.concatenate(MV).T
        y=ht(x,z)+KERB*np.concatenate(MH)
        A['bp']=q16(np.c_[x-ox,y-base,z-oz]).ravel()
        A['bi']=np.concatenate(MF).astype('u4' if n1>65535 else 'u2')
        A['bc']=np.concatenate(MC)
    PT=G['paint']; meta=dict(x=tx,z=tz,base=base)
    for key,arr in(('sy',PT.sym),('sg',PT.signs),('bk',PT.racks),('ps',PT.posts)):
        o=[[round(v-(ox if j==0 else oz if j==1 else 0),2) if isinstance(v,float) else v for j,v in enumerate(r)] for r in arr if ox<=r[0]<ox+T and oz<=r[1]<oz+T]
        if o: meta[key]=[[round(x,3) if isinstance(x,float) else x for x in r] for r in o]
    meta['b']=G['bt'].get(k,[]); meta['p']=G['pt'].get(k,[]); 
    f=[]
    for i in G['ft'].query(bx,'intersects'):
        l,kd,h=G['fences'][i]; l=l.intersection(bx)
        for g in getattr(l,'geoms',[l]):
            if g.geom_type=='LineString': f.append([kd,round(h or {'hedge':1.3,'wall':1.2,'retaining_wall':.7}.get(kd,1.5),1),*[round(float(v),2) for c in g.coords for v in(c[0]-ox,c[1]-oz)]])
    if f: meta['f']=f
    tr=G['tt'].get(k)
    if tr is not None:
        tr=tr.reshape(-1,6)
        x,z=tr[:,:2].T/100
        pts=shapely.points(x+ox,z+oz)
        occupied=G['tree_footprints'].query(pts,'within')[0]
        on_surface=np.isin(surf[np.minimum(z.astype(int),T-1),np.minimum(x.astype(int),T-1)],
                          [L['road'],L['service'],L['water']])
        for cls in ('road','service','water'):
            if cls in final:
                on_surface |= shapely.intersects_xy(final[cls],x+ox,z+oz)
        on_surface[G['aisle_tree'].query(pts,'intersects')[0]]=True
        axes,half,tree=G['tree_paths']
        on_surface[corridor_hits(pts,axes,half,tree,.50)[0]]=True
        on_surface[G['deck_t'].query(pts,'intersects')[0]]=True     # a deck way is no longer a ground class (the road under a bridge used to remove these trees): no tree stands on a deck
        keep=(~on_surface)|((tr[:,5]&2)!=0)
        keep[occupied]=False
        tr=tr[keep]
        # D16: trunks off the carriageway, crown kept; a move that lands in a building or water, or is longer than TRUNK_MAX_MOVE, is not made
        if len(tr):
            ra,rh,rt=G['road_axes']
            old_xy=np.c_[tr[:,0]/100+ox,tr[:,1]/100+oz]
            new_xy,mv,still=trunks_off_carriageway(old_xy,ra,rh,rt,G['tree_footprints'],G['tree_paths'])
            opts=shapely.points(old_xy); nj=rt.nearest(opts)
            far=np.hypot(*(new_xy-old_xy).T)>TRUNK_MAX_MOVE
            npts=shapely.points(np.round(new_xy*100)/100)
            loc=np.round((new_xy-[ox,oz])*100)/100      # the stored centimetre, as the checker and the app read it
            on_bad=np.isin(surf[np.clip(np.floor(loc[:,1]).astype(int),0,T-1),np.clip(np.floor(loc[:,0]).astype(int),0,T-1)],[L['road'],L['service'],L['water']])
            on_bad[G['aisle_tree'].query(npts,'intersects')[0]]=True
            on_bad[G['deck_t'].query(npts,'intersects')[0]]=True
            on_bad|=np.isin(np.arange(len(tr)),corridor_hits(npts,*G['tree_paths'],.50)[0])&mv
            bad=far|on_bad|np.isin(np.arange(len(tr)),G['tree_footprints'].query(npts,'within')[0])|(~((new_xy[:,0]>=ox)&(new_xy[:,0]<ox+T)&(new_xy[:,1]>=oz)&(new_xy[:,1]<oz+T)))
            for cls in ('water',):
                if cls in final: bad|=shapely.intersects_xy(final[cls],new_xy[:,0],new_xy[:,1])
            new_xy[bad]=old_xy[bad]; mv&=~bad
            # D16 photo test: a trunk the verge move could not place (still inside the carriageway) stays only where the NAIP photo shows a tree on land outside it: nearest such spot within TRUNK_MAX_MOVE, else it is dropped (no tree on bare pavement)
            drop=np.zeros(len(tr),bool); npt=shapely.points(new_xy); nn=rt.nearest(npt); still=shapely.distance(npt,ra[nn])<rh[nn]-.3
            still|=((tr[:,5]&2)!=0)&(shapely.distance(opts,ra[nj])<CENTRE_D)      # a surveyed trunk on the centre line was a planted median in the OSM drawing; the photo says whether it is
            for k in np.flatnonzero(still):
                best=None
                ang=np.arange(12)*np.pi/6; rr=np.arange(.5,TRUNK_MAX_MOVE+1e-6,.5)
                cand=np.concatenate([old_xy[k]+np.c_[np.cos(ang),np.sin(ang)]*r for r in rr]); cr=np.repeat(rr,12)
                ok=photo_green(cand)&(cand[:,0]>=ox+.5)&(cand[:,0]<ox+T-.5)&(cand[:,1]>=oz+.5)&(cand[:,1]<oz+T-.5)
                cp_=shapely.points(cand); cn=rt.nearest(cp_); ok&=shapely.distance(cp_,ra[cn])>=rh[cn]+TRUNK_CLEAR-.25
                if ok.any():
                    for q in np.flatnonzero(ok)[np.argsort(cr[ok],kind='stable')]:
                        pq=cp_[q]; loc_=np.round((cand[q]-[ox,oz])*100)/100
                        if len(G['tree_footprints'].query(pq,'within')) or len(G['aisle_tree'].query(pq,'intersects')) or len(corridor_hits(np.array([pq]),*G['tree_paths'],.50)[0]): continue
                        if surf[int(np.clip(np.floor(loc_[1]),0,T-1)),int(np.clip(np.floor(loc_[0]),0,T-1))] in (L['road'],L['service'],L['water']): continue
                        if 'water' in final and shapely.intersects_xy(final['water'],cand[q,0],cand[q,1]): continue
                        best=cand[q]; break
                if best is None: drop[k]=True
                else: new_xy[k]=best; mv[k]=True
                TRUNK_LOG.append((round(old_xy[k,0],1),round(old_xy[k,1],1),'dropped' if best is None else 'moved_to_photo_tree','%s %s road_half=%.1f dist_to_axis=%.1f moved_m=%s'%('surveyed' if tr[k,5]&2 else 'lidar',G['road_names'][nj[k]] or '(unnamed)',rh[nj[k]],shapely.distance(shapely.points(old_xy[k]),ra[nj[k]]),'-' if best is None else '%.1f'%np.hypot(*(best-old_xy[k])))))
            tr[mv,0]=np.round((new_xy[mv,0]-ox)*100); tr[mv,1]=np.round((new_xy[mv,1]-oz)*100)      # only trunks that moved are rewritten
            # D9: an unsurveyed trunk within 0.5 m of a path corridor at its stored centimetre position is dropped (the test above ran on the unrounded position: a tree 0.4999 m from a deck path passed it)
            fin=shapely.points(np.c_[tr[:,0]/100+ox,tr[:,1]/100+oz]); drop|=np.isin(np.arange(len(tr)),corridor_hits(fin,*G['tree_paths'],.50)[0])&((tr[:,5]&2)==0)
            tr=tr[~drop]
            if TRUNK_LOG:
                with open(f'{RAW}/trunk_decisions.tsv','a') as fh: fh.write(''.join('\t'.join(map(str,r))+'\n' for r in TRUNK_LOG))
                TRUNK_LOG.clear()
        if len(tr): tr=tr[~facts_rules.trunk_conflict(tr[:,0]/100+ox,tr[:,1]/100+oz)]
        if len(tr): tr=tr[removed_trees.keep(tr[:,0]/100+ox,tr[:,1]/100+oz)]
        A['tr']=tr.ravel()
        meta['sp']=G['splist']
    paint_flat.arrays(A)
    pack(f'{OUT}/t/{tx}_{tz}.cut',meta,A); return n0,len(F_)//3
def bmeta(b,ox,oz):
    g=shapely.geometry.polygon.orient(b['g'])
    rg=lambda r:[int(round(v*100)) for c in r.coords[:-1] for v in(c[0]-ox,c[1]-oz)]
    o=dict(i=b['i'],p=rg(g.exterior),h=round(b['h_'],2),y=round(b['y'],2),c=b['c'],k=b['col'])
    if g.interiors: o['o']=[rg(r) for r in g.interiors]
    if b['r']: o['r']=b['r']; o['rh']=round(b['rh'],2); o['ra']=round(b['ra'],3)
    for a,s in(('n','n'),('f','l'),('mt','m'),('fc','fc'),('rs','rs')):
        if b.get(a): o[s]=b[a]
    if b['parts']: o['pt']=1
    if b['parts'] or b.get('added_osm'): o['sid']=b.get('osm') or b['id']
    if b.get('multi'): o['mu']=1
    if b.get('hsrc'): o['hs']=b['hsrc']
    facts_rules.floors(o)
    return o
def main():
    t0=time.time(); os.makedirs(f'{OUT}/t',exist_ok=True); prepare(); print(f'{time.time()-t0:.0f}s',flush=True); measure(); print(f'{time.time()-t0:.0f}s',flush=True)
    bt=collections.defaultdict(list); city=[]
    for b in G['B']:
        if b.get('far'): continue      # outside the map (or the part of a cut building outside it): far.cut only
        c=b['g'].centroid; k=(math.floor(c.x/T),math.floor(c.y/T))
        if TX0<=k[0]<TX1 and TZ0<=k[1]<TZ1: bt[k].append(bmeta(b,k[0]*T,k[1]*T))
    G['bt']=bt; pt=collections.defaultdict(list)
    for kd,x,z,t in G['props']:
        k=(math.floor(x/T),math.floor(z/T)); pt[k].append([kd,round(x-k[0]*T,2),round(z-k[1]*T,2),*([t] if t else [])])
    G['pt']=pt; sp=[s for s,_ in collections.Counter(t[4] for t in G['trees'] if t[4]).most_common(250)]; si={s:i+1 for i,s in enumerate(sp)}; G['splist']=None
    tt=collections.defaultdict(list)
    for x,z,h,r,s,lt,m in G['trees']:
        x,z=round(x,2),round(z,2)
        k=(math.floor(x/T),math.floor(z/T)); tt[k].append((round((x-k[0]*T)*100),round((z-k[1]*T)*100),round(h*100),round(r*100),si.get(s,0),(1 if lt=='needleleaved' else 0)|(2 if m else 0)))
    G['tt']={k:np.clip(np.array(v),0,65535).astype('u2').ravel() for k,v in tt.items()}
    ks=[(x,z) for x in range(TX0,TX1) for z in range(TZ0,TZ1)]
    only=os.environ.get('ONLY')
    if only: a,b,c,d=map(int,only.split(',')); ks=[k for k in ks if a<=k[0]<=c and b<=k[1]<=d]
    listed=os.environ.get('TILES')            # "x,z;x,z": exactly these tiles, and skip the whole-city files
    if listed: want={tuple(map(int,t.split(','))) for t in listed.split(';')}; ks=[k for k in ks if k in want]
    base=min(200,int(np.floor(HGT.min())))
    if not listed:
        h=np.round((HGT-base)*100).astype('u2'); pack(f'{OUT}/heights.cut',dict(x0=float(HX),z0=float(HZ),step=HG,w=HGT.shape[1],h=HGT.shape[0],base=base),dict(h=h.ravel()))
        P=[dict(b=p['b'],p=[int(round(v*100)) for c in g.exterior.coords[:-1] for v in c],h=p['h'],mh=p['mh'],rs=p['rs'],m=p['mt']) for p in G['parts'] for g in polys(p['g'])]
        pack(f'{OUT}/graph.cut',G['graph'],{}); json.dump(dict(tile=T,x0=TX0,z0=TZ0,x1=TX1,z1=TZ1,lat0=LAT0,lon0=LON0,layers=L,low=sorted(LOW),kerb=KERB,species=sp),open(f'{OUT}/index.json','w')); json.dump(dict(bridges=G['bridges'],rails=G['rails'],parts=P),open(f'{OUT}/structures.json','w'))
        pl=duckdb.connect(); pl.execute('load spatial'); rows=pl.execute(f"select names.primary,basic_category,ST_X(geometry),ST_Y(geometry),confidence from '{RAW}/ov_place.parquet' where confidence>.6").fetchall()
        directory=[[n,c,*[round(v,1) for v in ll2xz(x,y)]] for n,c,x,y,f in rows if n]
        facts_rules.add_places(directory,json.load(open(f'{RAW}/osm.json'))['elements'],ll2xz)
        json.dump(directory,open(f'{OUT}/places.json','w'),ensure_ascii=False)
        # whole-city massing for the far view, by 1 km block
        far=collections.defaultdict(list)
        for b in G['B']:
            if b['g'].area<45: continue
            g=b['g'].simplify(.8); g=g if g.geom_type=='Polygon' and len(g.exterior.coords)>3 else b['g']; c=g.centroid; k=(math.floor(c.x/1024),math.floor(c.y/1024))
            far[k].append([round(b['h_']+b.get('rh',0)*.5,1),round(b['y'],1),*b['col'],*[int(round(v*10)) for c in shapely.geometry.polygon.orient(g).exterior.coords[:-1] for v in(c[0]-k[0]*1024,c[1]-k[1]*1024)]])
        pack(f'{OUT}/far.cut',{f'{a}_{b}':v for (a,b),v in far.items()},{})
        # aerial for the far ground, resampled to the tile extent
        img=np.asarray(naip()); w,hh=4096,round(4096*(TZ1-TZ0)/(TX1-TX0)); X,Z=np.meshgrid((np.arange(w)+.5)/w*(TX1-TX0)*T+TX0*T,(np.arange(hh)+.5)/hh*(TZ1-TZ0)*T+TZ0*T); lon,lat=xz2ll(X,Z)
        s=np.stack([ndi.map_coordinates(ndi.uniform_filter(img[...,c],3),[(N-lat)/(N-S)*img.shape[0]-.5,(lon-W)/(E-W)*img.shape[1]-.5],order=1,mode='nearest') for c in range(3)],-1); Image.fromarray(s.astype('u1')).save(f'{OUT}/aerial.jpg',quality=82)
    print(f'{time.time()-t0:.0f}s tiles',len(ks),flush=True)
    with mp.get_context('fork').Pool(int(os.environ.get('WORKERS',4))) as p:
        s=0
        for i,(a,b) in enumerate(p.imap_unordered(tile,ks,chunksize=4)):
            s+=b
            if i%200==0: print(i,f'{time.time()-t0:.0f}s',flush=True)
    sz=sum(os.path.getsize(f'{OUT}/t/{f}') for f in os.listdir(f'{OUT}/t')); print('tris',s,'tiles MB',sz/1e6,f'{time.time()-t0:.0f}s DONE',flush=True)
if __name__=='__main__':
    import fcntl
    os.makedirs(f'{ROOT}/internal',exist_ok=True)
    with open(f'{ROOT}/internal/.build_tiles.lock','a') as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit('Another build_tiles run is active')
        main()
