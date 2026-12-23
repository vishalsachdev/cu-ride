"""Offline incremental patch. Input snapshot is raw/ways/before. Never modifies live data."""
import routes
import gzip,hashlib,math,shutil,struct
from shapely.ops import substring
from ways_audit import WORK,read,lines,outline,table,ways,link,sh,np,json,Path

ROOT=Path(__file__).resolve().parents[1]
REL=Path('public/data')
BASE=WORK/'before'/REL
D=WORK/'after'/REL
def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def save(path,j,a):
    buf=bytearray()
    j['a']={}
    for k,v in a.items():
        j['a'][k]=[v.dtype.str[1:],len(buf),int(v.size)]
        buf.extend(v.tobytes())
        buf.extend(bytes(-len(buf)%4))
    h=json.dumps(j,separators=(',',':'),ensure_ascii=False).encode()
    h+=b' '*(-len(h)%4)
    path.write_bytes(gzip.compress(struct.pack('<I',len(h))+h+buf,8,mtime=0))

def dump(name,data):
    (D/name).write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))

def install():
    out=WORK/'install'
    rows=[]
    for src in sorted(BASE.rglob('*')):
        if not src.is_file():continue
        rel=src.relative_to(BASE)
        old,new=sha(src),sha(D/rel)
        if old==new:continue
        assert sha(REL/rel)==old, f'{rel} changed since snapshot'
        rows.append([REL/rel,old,new,(D/rel).stat().st_size])
    # Remove only obsolete outputs from our previous manifest.
    if (WORK/'install.csv').exists():
        import csv
        for r in csv.DictReader((WORK/'install.csv').open()):
            p=out/r['path']
            assert p.is_relative_to(out/REL) and '..' not in p.parts
            if p.is_file() and sha(p)==r['install_sha256']:p.unlink()
    for rel,_,_,_ in rows:
        (out/rel).parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(WORK/'after'/rel,out/rel)
    table('install','path source_sha256 install_sha256 bytes',rows)
    print('Staged',len(rows),'files')

def places():
    I=json.loads((BASE/'index.json').read_bytes())
    def inside(p):
        x,z=p[2:4]
        return I['x0']<=x//I['tile']<I['x1'] and I['z0']<=z//I['tile']<I['z1']
    old=json.loads((BASE/'places.json').read_bytes())
    table('outside','name category x z',[p[:4] for p in old if not inside(p)])
    new=[p for p in old if inside(p)]
    dump('places.json',new)
    print('Places',len(old),len(new))

def coords(p):
    return np.round(np.array(p.exterior.coords)[:-1],2).ravel().tolist()

# OSM building:bridge and corridor levels, or the covered way in a larger building.
# Only roofs and street levels are observed in the 1 m grids. Where there is
# no soffit return, represent the mapped opening with a modelled floor division.
PASSAGES={23879:643246834,20781:918521932,21912:1381171172,22574:1080606064,
          22113:1374867556,20723:1425970234}
def buildings(osm,E,L):
    jfar,afar=read(BASE/'far.cut')
    street=sh.STRtree(L)
    seen=set()
    def far(g,bottom,top):
        expected=sh.Polygon(g.simplify(.8).exterior)
        matches=[]
        for key,rows in jfar['m'].items():
            o=np.array(key.split('_'),float)*1024
            if np.max(np.abs(np.array(g.centroid.coords[0])-o-512))>560:continue
            for r in rows:
                if len(r)<11:continue
                q=sh.Polygon(np.reshape(r[5:],(-1,2))/10+o)
                if q.centroid.distance(expected.centroid)<1 and abs(q.area-expected.area)<max(4,.06*q.area):
                    matches.append(r)
        assert len(matches)<=1
        for r in matches:
            r[:2]=[round(top-bottom,1),round(bottom,1)]
    for f in sorted((BASE/'t').glob('*.cut')):
        j,a=read(f)
        m=j['m'];o=np.array([m['x'],m['z']])*256
        extra={}
        for b in list(m['b']):
            i=b['i']
            if i not in PASSAGES:continue
            g=outline(b,o)
            t,line=osm[PASSAGES[i]]
            top=b['y']+b['h']
            seen.add(i)
            if i==20723:
                assert t['covered']=='yes' and g.intersection(line).length>7
                # Narrow neck between the two returns of the facade. Keep both wings.
                slot=sh.box(*[g.bounds[0]-1,930.25,g.bounds[2]+1,940.56])
                wings=sorted(sh.get_parts(g.difference(slot)),key=lambda p:p.centroid.y)
                assert len(wings)==2
                for n,p in enumerate(wings):
                    rec=b if n==0 else dict(b,i=50001)
                    rec['p']=np.rint((np.array(p.exterior.coords)[:-1]-o)*100).astype(int).ravel().tolist()
                    if n:m['b'].append(rec)
                g=max(sh.get_parts(g.intersection(slot)),key=lambda part:part.area)
                bottom=b['y']+b['h']/3
            else:
                assert t['building']=='bridge' and g.centroid.distance(line.centroid)<3
                m['b'].remove(b)
                if 'building:min_level' in t:
                    bottom=b['y']+b['h']*int(t['building:min_level'])/int(t['building:levels'])
                elif i==22574:
                    assert osm[1080606067][0]['maxheight']=="12'7\""
                    bottom=b['y']+(12*12+7)*.0254
                elif i==23879:
                    assert osm[1374550511][0]['level']=='2'
                    bottom=b['y']+b['h']*2/3
                else:
                    bottom=b['y']+b['h']*2/3
                far(g,bottom,top)
            extra.setdefault('passages',[]).append(dict(i=i,p=coords(g),bottom=round(bottom,2),top=round(top,2)))
        # The standard 42 m lattice and its solid centre disc are not supported
        # by the returns at these street crossings. Keep the original node.
        for p in list(m['p']):
            if p[0]!='pylon':continue
            x,z=o+p[1:3];point=sh.Point(x,z)
            touched=street.query(point,'dwithin',2.91)
            if not len(touched):continue
            e=min(touched,key=lambda i:L[i].distance(point))
            g=L[e];u=g.project(point)
            v=np.array(g.interpolate(min(g.length,u+1)).coords[0])-g.interpolate(max(0,u-1)).coords[0]
            v/=np.linalg.norm(v)
            # Narrow supports parallel to the way, clear of its centre.
            span=min(1.4,max(.08,g.distance(point)-E[e]['w']/2-.12))
            h=sample(TOP,x,z,4,99)-sample(G,x,z,5)
            assert np.isfinite(h) and h>4,(x,z,h)
            extra.setdefault('towers',[]).append([round(x,2),round(z,2),*v.round(5),round(span,2),round(h,2)])
            m['p'].remove(p)
        if extra:
            m['ways']=extra
            save(D/'t'/f.name,j,a)
    assert seen==set(PASSAGES)
    save(D/'far.cut',jfar,afar)

def sample(A,x,z,r=2,q=50):
    u,v=math.floor(x-X0),math.floor(z-Z0)
    cells=A[max(0,v-r):v+r+1,max(0,u-r):u+r+1]
    cells=cells[cells>100]
    return float(np.percentile(cells,q)) if len(cells) else np.nan

def path(q):
    return sh.LineString(np.reshape(q['p'],(-1,3))[:,:2])

def profile(g,y0,y1):
    s=sorted(set(np.r_[np.linspace(0,g.length,math.ceil(g.length/3)+1),
                       np.cumsum(np.linalg.norm(np.diff(g.coords,axis=0),axis=1))[:-1]]))
    p=[]
    for u in s:
        x,z=g.interpolate(u).coords[0]
        if p and math.hypot(x-p[-3],z-p[-2])<.05:continue
        p.extend([round(x,2),round(z,2),round(y0+(y1-y0)*u/g.length,2)])
    return p

def heights(g):
    a=np.array(g.coords)
    v=a[[0,-1]]-a[[1,-2]]
    v/=np.linalg.norm(v,axis=1)[:,None]
    values=[]
    for p,t in zip(a[[0,-1]],v):
        samples=[sample(G,*(p+d*t)) for d in (3,5,7,9)]
        if not np.isfinite(samples).any():samples=[sample(TOP,*p)]
        values.append(float(np.nanmedian(samples)))
    assert np.isfinite(values).all()
    return values

def bridges(osm,E,L):
    d=json.loads((BASE/'structures_ride.json').read_bytes())
    existing={q['id']:q for q in d['decks']}
    # Select mapped bridges missing from the ride data. Short stubs, the
    # boardwalk loop and indoor walkways are not free-standing crossings.
    tree=sh.STRtree(L)
    added=[]
    for wid,(t,g) in osm.items():
        hw=t.get('highway')
        if not hw or t.get('bridge') in (None,'no') or wid in existing:continue
        if hw=='corridor' or t.get('bridge')=='boardwalk' or g.length<3 or wid==625802343:continue
        if hw=='service' and t.get('access')=='no':continue
        hits=[i for i in tree.query(g.interpolate(.5,normalized=True),'dwithin',.05) if E[i]['h']==hw]
        if not hits:continue
        e=E[hits[0]]
        a,b=heights(g)
        over='road' if any(c['hw']=='motorway' and g.intersects(path(c)) for c in d['cuts']) else 'water'
        if wid==934779471: # Greenbelt crosses the creek *under* the highway
            a,b=[sample(G,*p,2) for p in (g.coords[0],g.coords[-1])]
        if wid==164880246:
            board=existing[164880229]
            b=sample(G,*path(board).interpolate(6).coords[0],2)+.1
            board['p'][2]=round(b,2)
            board['p'][5]=round((b+board['p'][8])/2,2)
        assert abs(a-b)<g.length*.1,(wid,a,b)
        rec=dict(id=wid,hw=hw,w=e['w'],n=t.get('name'),p=profile(g,a,b),over=over,
                 ow=bool(e.get('o')),ln=e.get('l',0),bl=bool(e.get('bl')),bt=t['bridge'])
        if wid==164880246:
            rec['p'][-4]=rec['p'][-1]  # level where the two approach slabs overlap
        if wid==934779471:
            # This deck lands on the paved subway floor rather than the
            # bare earth (cut 179890633 runs directly into its first end).
            cut=next(c for c in d['cuts'] if c['id']==179890633)
            rec.update(lower=True,p=profile(g,cut['p'][-1]+.12,b+.12))
        d['decks'].append(rec)
        added.append([wid,hw,round(g.length,1),round(a,2),round(b,2),link(g.centroid)])
    # Restricted railway maintenance ways. First returns continue at bank
    # height over every crossing. Keep bicycle permission at zero. Follow
    # the actual adjoining ways beyond the retaining walls, not their chord.
    for chain in [[10270,10876,10271],[12496,12545,10270],[12533,12534,12495],
                  [12492,12494,12497,12498,12533],[13064,12493,12492],[13576,13578,13577]]:
        left,*middle,right=chain
        parts=[substring(L[left],L[left].length-9,L[left].length),*[L[i] for i in middle],substring(L[right],0,9)]
        assert all(x.coords[-1]==y.coords[0] for x,y in zip(parts,parts[1:]))
        g=sh.LineString([parts[0].coords[0]]+[p for part in parts for p in list(part.coords)[1:]])
        a,b=[sample(G,*p) for p in (g.coords[0],g.coords[-1])]
        assert np.isfinite([a,b]).all()
        returns=np.array([sample(TOP,*g.interpolate(u).coords[0],1) for u in np.arange(0,g.length,1)])
        assert (abs(returns-np.linspace(a,b,len(returns)))<.55).mean()>.80
        for i in chain:
            assert E[i]['bike']==0
            E[i]['access']='no'
        for i in middle:
            if not E[i].get('grade'):continue
            wid=next(w for w,(t,r) in osm.items() if t.get('highway')=='service' and t.get('bridge')=='yes' and
                     t.get('access')=='no' and r.hausdorff_distance(L[i])<.02)
            E[i].update(osm=wid,access='no',bridge='yes')
        d['decks'].append(dict(id=E[middle[0]]['osm'],hw='service',w=E[middle[0]]['w'],n=None,
                        p=profile(g,a,b),over='road',ow=False,ln=0,bl=False,bt='yes',restricted=True))
        added.append([E[middle[0]]['osm'],'service',round(g.length,1),round(a,2),round(b,2),link(g.centroid)])
    # Some wall offsets follow the carriageway only. Include the mapped
    # parallel path at the actual rail crossing on its respective side.
    for c in d['cuts']:
        i={117852396:46663,1134107520:47707,385455592:66075}.get(c['bridge'])
        if i is None:continue
        axis=path(c)
        # At the north cut the path turns away before the portal
        # ends. Include the bend up to the taper in the end wall.
        for s in np.arange(c['s0']-14,c['s1']+(24 if i==47707 else 14),1):
            x,z=axis.interpolate(s).coords[0]
            delta=np.array(axis.interpolate(s+.2).coords[0])-axis.interpolate(s-.2).coords[0]
            norm=np.array([-delta[1],delta[0]])/np.linalg.norm(delta)
            hit=L[i].intersection(sh.LineString([[x,z]-norm*16,[x,z]+norm*16]))
            if hit.is_empty:continue
            offset=(np.array(hit.centroid.coords[0])-[x,z])@norm
            side='l' if offset>0 else 'r'
            c[side]=max(c[side],round(abs(offset)+E[i]['w']/2+.65,2))
        if i==46663:
            # Include the Logan cycleway shoulder through the skewed portal.
            c['l']+=1.5
    # The old cut turned back along the other branch, leaving the mapped
    # layer -1 leg behind a wall. Carry the common landing through the bank.
    c=next(c for c in d['cuts'] if c['bridge']==1134107524)
    assert osm[252988083][0]['layer']=='-1'
    g=sh.LineString([*L[46358].coords,*list(L[46360].coords)[1:]])
    level=sample(G,*L[46358].interpolate(3).coords[0])
    end=c['p'][6*3+2]
    d['cuts'].append(dict(id=252988083,bridge=c['bridge'],hw='path',w=2.4,l=1.9,r=1.9,
        p=profile(g,level,end),s0=7,s1=round(g.length,2),deck=c['deck'],sl=0,rail=True))
    # Smooth bank artefacts along the mapped approach only. Follow class 2
    # at both ends. The island between two decks has first returns but no
    # class 2 ground, so connect those landings, checking against the returns.
    decks={q['id']:q for q in d['decks']}
    d['approaches']=[]
    for i,start,stop in [(32921,-18,None),(34610,0,None),(35608,-14,None),
                         (35663,0,None),(41010,-24,None),(13576,-32,-9)]:
        g=substring(L[i],start,L[i].length if stop is None else stop)
        a,b=[sample(G,*p,1) for p in (g.coords[0],g.coords[-1])]
        if i==32921:b=decks[1017993840]['p'][2]
        if i==34610:
            a,b=decks[220417003]['p'][-1],decks[220417001]['p'][2]
            for s in np.arange(0,g.length,1):
                assert abs(sample(TOP,*g.interpolate(s).coords[0],1)-(a+(b-a)*s/g.length))<.45
        if i==35663:b=a
        assert abs(a-b)<.08*g.length,(i,a,b)
        d['approaches'].append(profile(g,a,b))
    # The bare-earth cell at the sharp turn is on the bank. Use the
    # adjacent path returns on each side of the turn instead.
    bend=sh.LineString([*L[35418].coords,*list(substring(L[32920],0,7).coords)[1:]])
    d['approaches'].append(profile(bend,*[sample(G,*p,1) for p in (bend.coords[0],bend.coords[-1])]))
    # Where the underlying DEM is biased over a wider area, blend toward
    # the local lidar grade gradually so as not to create a new step.
    d['grades']=[]
    for i,start,end in [(40578,-32,None),(41661,0,None),(58754,0,18)]:
        g=substring(L[i],start,end or L[i].length)
        a,b=[sample(G,*p,1) for p in (g.coords[0],g.coords[-1])]
        assert abs(a-b)<.08*g.length
        d['grades'].append(profile(g,a,b))
    # A rail extension must not close a joining way. Encode one bit per
    # side per end, in the same forward frame as structures.ts.
    for q in d['decks']:
        if q['hw']=='rail':continue
        p=np.array(path(q).coords)
        mask=0
        for end in (0,1):
            a=p[-1 if end else 0]
            t=a-p[-2 if end else 1]
            t/=np.linalg.norm(t)
            n=np.array([-t[1],t[0]])*(1 if end else -1)
            for side in (0,1):
                b=a+n*(side-.5)*q['w']
                segment=sh.LineString([b,b+t*2.3])
                if len(tree.query(segment,'dwithin',.45)):
                    mask|=1<<(end*2+side)
        if mask:q['openEnds']=mask
    table('added','osm hw length start_y end_y link',added)
    dump('structures_ride.json',d)
    print('Added decks',len(added))

if __name__=='__main__':
    assert D.resolve()==ROOT/D and BASE.resolve()==ROOT/BASE
    shutil.copytree(BASE,D,dirs_exist_ok=True)
    data=np.load('raw/lidar.npz')
    G,TOP=data['grnd'],data['top']
    X0,Z0=int(data['X0']),int(data['Z0'])
    osm={i:(t,g) for i,t,g in ways() if t.get('bridge') or t.get('building')=='bridge' or t.get('covered') or t.get('layer')=='-1'}
    j,a=read(BASE/'graph.cut')
    E=j['m']['edges']
    _,L=lines(BASE)
    bridges(osm,E,L)
    buildings(osm,E,L)
    routes.enrich(j['m'],D)
    save(D/'graph.cut',j,a)
    # Ground paint inherited from the old unbridged road would now float
    # over the creek. The road deck carries its own centre line.
    for q in json.loads((D/'structures_ride.json').read_bytes())['decks']:
        if q['id']!=220552069:continue
        g=path(q)
        f=D/'t'/('%d_%d.cut'%(g.centroid.x//256,g.centroid.y//256))
        t,a=read(f)
        origin=np.array([t['m']['x'],t['m']['z']])*256
        tri=a['bi'].reshape(-1,3)
        mid=a['bp'].reshape(-1,3)[tri].mean(axis=1)[:,[0,2]]/100+origin
        keep=~sh.contains_xy(g.buffer(q['w']/2,cap_style='flat'),*mid.T)
        assert not keep.all()
        a['bi']=tri[keep].ravel()
        save(f,t,a)
    places()
    install()
