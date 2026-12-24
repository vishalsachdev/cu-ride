"""Patch a private copy of the finished map, never run prepare() or rebuild the tiles.

From repository root: .venv/bin/python -B pipeline/facts_patch.py
Re-run after terrain installation. raw/facts/install.csv is the allow-list.
"""
from collections import defaultdict
import csv
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import time
import numpy as np
import shapely as sh
import build_tiles as B
from changes_2025 import world, cm
import facts_crossings as crossing
import facts_graph
import facts_rules as rules
import paint_flat as paint
import removed_trees
import routes

ROOT=Path(__file__).resolve().parents[1]
WORK=ROOT/'raw/facts'
STAGE=WORK/'after'
DATA=STAGE/'public/data'
TREES=Path('public/models/trees/trees.bin')

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def report(name,fields,rows):
    with (WORK/(name+'.csv')).open('w',newline='') as f:
        w=csv.writer(f)
        w.writerow(fields.split())
        w.writerows(rows)

def snapshot(source):
    assert STAGE.resolve()==STAGE and WORK.resolve()==WORK
    target=STAGE/'public'
    if target.exists():
        assert not target.is_symlink()
        shutil.rmtree(target)
    shutil.copytree(source/'public/data',DATA)
    (STAGE/TREES).parent.mkdir(parents=True)
    for p in (TREES,TREES.with_suffix('.bin.pk')):
        shutil.copyfile(source/p,STAGE/p)
    hashes={p.relative_to(STAGE):sha(p) for p in sorted(target.rglob('*')) if p.is_file()}
    report('source','path sha256',hashes.items())
    return hashes

def finish(source,hashes):
    output=WORK/'install'
    temp=WORK/'install.next'
    if temp.exists():shutil.rmtree(temp)
    temp.mkdir()
    rows=[]
    for rel,old in hashes.items():
        new=sha(STAGE/rel)
        if new==old:continue
        (temp/rel).parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(STAGE/rel,temp/rel)
        rows.append([rel,old,new,(temp/rel).stat().st_size])
    assert {p.relative_to(source) for p in (source/'public/data/t').glob('*.cut')}=={p for p in hashes if p.parent==Path('public/data/t')}
    for p,h in hashes.items():
        if sha(source/p)!=h: raise RuntimeError(f'Source changed during run: {p}. Run again.')
    if output.exists():shutil.rmtree(output)
    temp.rename(output)
    report('install','path source_sha256 install_sha256 bytes',rows)
    print('Files to install',len(rows))

def tile(key):
    return DATA/'t'/('%d_%d.cut'%key)

def save(path,j,a):
    # paint_flat.write's compressor carries a timestamp. Use deterministic
    # headers so two runs on the same input have identical install hashes.
    body=bytearray()
    j['a']={}
    for k,v in a.items():
        j['a'][k]=[v.dtype.str[1:],len(body),int(v.size)]
        body.extend(v.tobytes())
        body.extend(bytes(-len(body)%4))
    header=json.dumps(j,separators=(',',':'),ensure_ascii=False).encode()
    header+=b' '*(-len(header)%4)
    path.write_bytes(gzip.compress(struct.pack('<I',len(header))+header+body,8,mtime=0))

def buildings(shapes):
    before=[]; targets={}; floor=[]; paint_parts=[]; found=set()
    for path in sorted((DATA/'t').glob('*.cut')):
        j,a=paint.read(path)
        m=j['m']
        tx,tz=m['x'],m['z']
        origin=np.array([tx,tz])*256
        dirty=False
        if 'bc' in a:
            f=a['bi'].reshape(-1,3)
            v=a['bp'].reshape(-1,3)[:,[0,2]]/100+origin
            paint_parts.extend(sh.polygons(v[f[(a['bc'][f]==2).all(1)]]))
        if 'tr' in a:
            t=a['tr'].reshape(-1,6)
            hit=rules.trunk_conflict(t[:,0]/100+origin[0],t[:,1]/100+origin[1])
            if hit.any():
                assert hit.sum()==1
                a['tr']=t[~hit].ravel()
                dirty=True
        for b in list(m['b']):
            if rules.no_such(b['i']) or b['c']=='bridge' and rules.park_bridge(world(b,tx,tz),b['c'],b['h']):
                g=world(b,tx,tz)
                assert g.centroid.distance(sh.Point(*((154.22,281.25) if rules.no_such(b['i']) else (82.41,-841.47))))<(4 if rules.no_such(b['i']) else .1)
                targets[b['i']]=(g,None)
                m['b'].remove(b)
                dirty=True
                continue
            if b['i'] in rules.OUTLINES:
                g=world(b,tx,tz)
                new=rules.replacement(g,shapes)
                if new is not None:
                    assert new.is_valid and not new.interiors
                    assert (new.centroid.x//256,new.centroid.y//256)==(tx,tz)
                    targets[b['i']]=(g,b)
                    b['p']=cm(new.exterior,tx,tz)
                    b.pop('o',None)
                    dirty=True
                elif not g.equals_exact(shapes[rules.OUTLINES[b['i']][3]],.001,normalize=True):
                    raise ValueError(f"Changed outline {b['i']}")
            if b.get('pt') or b['i'] in rules.ROOFS:
                g=world(b,tx,tz)
                fix=rules.measured(g,b.get('sid') if b.get('pt') else None,b['y'])
                if fix:
                    i,h=fix
                    assert b['i']==i and not b.get('r')
                    found.add(i)
                    targets[i]=(g,b)
                    source='lidar-section' if b.get('pt') else 'lidar-flat'
                    if b['h']!=h or b.get('hs')!=source:
                        before.append([i,b.get('n'),b['y'],b['h'],h,rules.ROOFS[i][4]])
                        b.update(h=h,hs=source)
                        for key in ('multi','mu','rh','ra','r'):b.pop(key,None)
                        dirty=True
            if 'l' in b:
                rules.floors(b)
                if 'l' not in b:
                    floor.append([b['i'],b['sourceLevels'],b['h'],b.get('rh',0),b.get('sid'),'section' if b.get('pt') else 'pitched' if b.get('r') else 'short'])
                    dirty=True
        if dirty:save(path,j,a)
    assert found==set(rules.ROOFS),set(rules.ROOFS)-found
    report('roof_changes','i name base old new absolute',before)
    report('floors','i source_levels eave rise sid reason',floor)
    print('Roofs, floor tags, existing crosswalk triangles',len(before),len(floor),len(paint_parts))
    far(targets)
    front=DATA/'fronts.json'
    if front.exists():
        obj=json.loads(front.read_bytes())
        old=json.dumps(obj)
        for q in obj['buildings']:
            if q['b'] in targets:rules.frontage(q,targets[q['b']][1])
        if old!=json.dumps(obj):write_json(front,obj)
    return paint_parts

def far(targets):
    j,a=paint.read(DATA/'far.cut')
    hits=[];modified=False
    for i,(g,b) in targets.items():
        if g.area<45:continue
        expected=sh.Polygon(g.simplify(.8).exterior)
        matches=[]
        for key,rows in j['m'].items():
            origin=np.array(key.split('_'),float)*1024
            if np.max(np.abs(np.array(g.centroid.coords[0])-origin-512))>550:continue
            for n,r in enumerate(rows):
                if len(r)<11:continue
                p=sh.Polygon(np.reshape(r[5:],(-1,2))/10+origin)
                if expected.centroid.distance(p.centroid)<1 and abs(expected.area-p.area)<max(4,.06*p.area):
                    matches.append((key,n,r))
        if not matches and b is None:continue
        assert len(matches)==1,(i,len(matches))
        key,n,r=matches[0]
        new=[round(b['h'],1),*r[1:]] if b else [0]*5
        if i in rules.OUTLINES:
            shape=world(b,int(g.centroid.x//256),int(g.centroid.y//256)).simplify(.8)
            new[:5]=r[:5]
            new[5:]=[round(v*10) for v in (np.array(shape.exterior.coords)[:-1]-np.array(key.split('_'),float)*1024).ravel().tolist()]
        if new!=r:
            hits.append([i,key,n,r[0],new[0]])
            j['m'][key][n]=new
            modified=True
    report('far','i block row old new',hits)
    if modified:save(DATA/'far.cut',j,a)

def stripes(key,pieces):
    path=tile(key)
    j,a=paint.read(path)
    origin=np.array(key)*256
    ground=paint.Ground(a['gp'],a['gi'],a['gl'])
    # Restrict to class-0 pavement, using actual triangles, not metre cells.
    faces=a['gi'].reshape(-1,3)
    road=faces[a['gl'][faces[:,0]]==0]
    coords=a['gp'].reshape(-1,3)[:,[0,2]]/100+origin
    if not len(road):return
    pavement=sh.union_all(sh.polygons(coords[road]),grid_size=.01)
    triangles=[]
    for part in B.polys(sh.intersection(sh.union_all(pieces),pavement,grid_size=.01)):
        if part.area<.002:continue
        v,f=B.tri(part)
        if not len(f):continue
        x,z=(v-origin).T
        y=ground.at(x,z)
        assert np.isfinite(y).all(),key
        triangles.extend(np.c_[x,y,z][f.reshape(-1,3)])
    if not triangles:return
    t,_=paint.flat(ground,np.array(triangles),np.full(len(triangles),2,'u1'))
    q=np.rint(t*100).astype(int)
    assert q.min()>=0 and q.max()<=65535
    u,v,w=q[:,:,[0,2]].transpose(1,0,2)
    keep=(v[:,0]-u[:,0])*(w[:,1]-u[:,1])!=(w[:,0]-u[:,0])*(v[:,1]-u[:,1])
    q=q[keep].reshape(-1,3)
    n=len(a.get('bc',[]))
    a['bp']=np.append(a.get('bp',[]),q).astype('u2')
    a['bc']=np.append(a.get('bc',[]),np.full(len(q),2)).astype('u1')
    a['bi']=np.append(a.get('bi',[]),np.arange(n,n+len(q))).astype('u4' if n+len(q)>65535 else 'u2')
    save(path,j,a)

def streets(ways,nodes,relations,existing):
    added=crossing.recover(ways,nodes,B.road_width,existing)
    by_tile=defaultdict(list)
    old=sh.STRtree(existing)
    for n,line,kind,width in added:
        for p in crossing.polygons(line,kind,width):
            near=old.query(p,'intersects')
            if len(near):p=p.difference(sh.union_all(old.geometries[near]))
            if p.is_empty:continue
            x,z,u,v=np.floor(np.array(p.bounds)/256).astype(int)
            for tx in range(x,u+1):
                for tz in range(z,v+1):
                    if tile((tx,tz)).exists():by_tile[tx,tz].append(p)
    for key,pieces in by_tile.items():stripes(key,pieces)
    report('paint','node kind length coordinates',[(n,k,l.length,l.wkt) for n,l,k,w in added])
    count=0
    for x,z,*rest in rules.racks(ways,relations):
        key=(x//256,z//256)
        path=tile(key)
        if not path.exists():continue
        j,a=paint.read(path)
        rows=j['m'].setdefault('bk',[])
        row=[round(v,2) if isinstance(v,float) else v for v in [x%256,z%256,*rest]]
        if not any(r[:2]==row[:2] for r in rows):
            rows.append(row)
            save(path,j,a)
            count+=1
    print('Crossing spans, new rack rows',len(added),count)

def graph(ways):
    path=DATA/'graph.cut'
    j,a=paint.read(path)
    g=j['m']
    original=json.dumps(g)
    circles={(*p,*q):i for i,t,v,_ in ways if t.get('junction')=='roundabout' and 'oneway' not in t
             for p,q in zip(v.round(2).tolist(),v[1:].round(2).tolist())}
    changes=[]
    for i,e in enumerate(g['edges']):
        wid=circles.get(tuple(e['p'][:4]))
        if wid and not e.get('o'):
            e['o']=1
            changes.append([wid,i])
    report('directions','way edge',changes)
    added=facts_graph.repair(g,ways,B.paint.width_metres)
    print('Roundabout edges and grade-separated ways',len(changes),len(added))
    old=[e.get('bike') for e in g['edges']]
    routes.enrich(g,DATA)
    report('permissions','edge old new',[(i,m,e['bike']) for i,(m,e) in enumerate(zip(old,g['edges'])) if m!=e['bike']])
    if original!=json.dumps(g):save(path,j,a)

def write_json(path,obj):
    path.write_text(json.dumps(obj,separators=(',',':'),ensure_ascii=False))

def directory():
    uses=json.loads((DATA/'uses.json').read_bytes())
    places=json.loads((DATA/'places.json').read_bytes())
    added=[]
    elements=json.loads((ROOT/'raw/osm.json').read_bytes())['elements']
    prior=len(places)
    for name,cls,x,z in rules.add_places(places,elements,B.ll2xz):
        if not any(u[0]==name and np.hypot(u[2]-x,u[3]-z)<15 for u in uses):
            added.append([name,cls,x,z])
    if len(places)!=prior:write_json(DATA/'places.json',places)
    # A future rebuild may already have imported both points.
    if not added:
        for u in uses:
            if u[0]=='Fernie’s High Horse' and u[4]>=0 and any(v[4]==u[4] and v[0]=='Embassy Tavern' for v in uses):
                u[4:]=[-1,-1]
                write_json(DATA/'uses.json',uses)
        return
    write_json(DATA/'uses.json',uses+added)
    subprocess.run([sys.executable,'-B',ROOT/'pipeline/use_owners.py'],cwd=STAGE,check=True)
    assigned=json.loads((DATA/'uses.json').read_bytes())[len(uses):]
    for row in assigned:
        conflicts=[u[0] for u in uses if row[4]>=0 and u[4]==row[4] and np.hypot(row[2]-u[2],row[3]-u[3])<5]
        print('New business and conflicts',row,conflicts)
        if conflicts:row[4:]=[-1,-1]
    write_json(DATA/'uses.json',uses+assigned)

def trees():
    p=STAGE/TREES
    raw=p.read_bytes()
    a=removed_trees.city_trees(raw)
    keep=~rules.trunk_conflict(*a[:2])
    if keep.all():return
    assert (~keep).sum()<=2
    new=struct.pack('<I',int(keep.sum()))+b''.join(v[keep].tobytes() for v in a)
    pk=p.with_suffix('.bin.pk')
    packed=gzip.decompress(pk.read_bytes())
    assert packed==raw or packed[:4]==b'CLM1' # packed by column: tools/pack_bins.mjs checks it and writes it again after this
    p.write_bytes(new)
    pk.write_bytes(gzip.compress(new,9,mtime=0))
    assert gzip.decompress(pk.read_bytes())==new

def main():
    os.chdir(ROOT)
    start=time.monotonic()
    hashes=snapshot(ROOT)
    ways,nodes,relations=B.load_osm()
    existing=buildings(rules.outlines(ways))
    streets(ways,nodes,relations,existing)
    graph(ways)
    directory()
    trees()
    finish(ROOT,hashes)
    print('Elapsed seconds',round(time.monotonic()-start,2))

if __name__=='__main__':main()
