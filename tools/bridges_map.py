"""Offline build of structures_map.ts. Existing ODbL extract, tile footprints and USGS levels only.
Run with .venv/bin/python -B tools/bridges_map.py. Does not write tiles."""
import json, gzip, sys, re
from pathlib import Path
from collections import defaultdict
import numpy as np
import shapely as sh
from scipy.spatial import cKDTree
sys.path.insert(0, 'pipeline')
from common import ll2xz
data = Path('public/data')
D = json.loads((data/'structures_ride.json').read_text())
els = json.loads(Path('raw/osm.json').read_text())['elements']
ways = {e['id']:e for e in els if e['type']=='way'}
def line(e):
    return sh.LineString([ll2xz(p['lon'],p['lat']) for p in e['geometry'] if p])
def coords(g):
    return np.round(sh.get_coordinates(g).flatten(),2).tolist()
def center(d):
    return sh.LineString(np.array(d['p']).reshape(-1,3)[:,:2])
def tile(file):
    b=file.read_bytes()
    if b[:2]==b'\x1f\x8b': b=gzip.decompress(b)
    n=int.from_bytes(b[:4],'little')
    j=json.loads(b[4:n+4])
    return {k:np.frombuffer(b,dt,cnt,4+n+o) for k,(dt,o,cnt) in j['a'].items()}, j['m']['base']
# Height restrictions are attached to individual street segments even when several segments describe the same cut.
clearance={}
for c in D['cuts']:
    h=ways[c['id']]['tags'].get('maxheight','')
    match=re.fullmatch(r"""(\d+)'(\d+)" """.strip(),h)
    if match and c['rail']: clearance[c['bridge']]=list(map(int,match.groups()))
creek=sh.union_all([line(e) for e in ways.values() if e.get('tags',{}).get('name')=='Boneyard Creek' and e['tags'].get('waterway') and not e['tags'].get('tunnel') and e.get('geometry')])
fences=[coords(line(e)) for e in ways.values() if e.get('tags',{}).get('fence_type') in ('railing','bars','post_and_rail') and e.get('geometry') and line(e).distance(creek)<12]
# Orient each approach using the highway passing through the crossing node. Group adjacent tracks.
widths=dict(primary=13.6,secondary=11,tertiary=9.5,unclassified=7.6,residential=8.6,service=5.2,cycleway=3,path=3,footway=3,track=4)
roads=[e for e in ways.values() if e.get('tags',{}).get('highway') in widths and e.get('geometry') and not e['tags'].get('bridge')]
nodes=defaultdict(list)
for e in roads:
    for n in e.get('nodes',[]):nodes[n].append(e)
tracks=sh.STRtree([center(r) for r in D['rails'] if 1 not in r['f']])
cross=[]
for e in els:
    t=e.get('tags',{})
    if e['type']!='node' or t.get('railway')!='level_crossing':continue
    p=sh.Point(*ll2xz(e['lon'],e['lat']))
    if not (-5376<p.x<4096 and -3584<p.y<4864) or not len(tracks.query(p,predicate='dwithin',distance=1)):continue
    if not nodes[e['id']]:continue
    road=max(nodes[e['id']],key=lambda r:widths[r['tags']['highway']])
    g=line(road);s=g.project(p);a=g.interpolate(max(0,s-4));b=g.interpolate(s+4)
    u=np.array([b.x-a.x,b.y-a.y]);u/=np.linalg.norm(u) or 1
    cross.append([p.x,p.y,*u,widths[road['tags']['highway']]/2,t.get('crossing:light')=='yes',t.get('crossing:barrier')=='half'])
# Some service crossings are excluded from the pipeline's road-proximity
# heuristic. An explicit level_crossing on the same railway takes precedence.
panels=defaultdict(set)
for x,z,ux,uz,w,_,_ in cross:
    point=sh.Point(x,z)
    for r in D['rails']:
        if 1 in r['f']:continue
        xy=np.array(r['p']).reshape(-1,3)[:,:2]
        dist=np.linalg.norm(xy-[x,z],axis=1)
        if dist.min()>3 or sh.LineString(xy).distance(point)>1:continue
        along=np.abs((xy[:,0]-x)*uz-(xy[:,1]-z)*ux)
        for j in np.flatnonzero((dist<w*2+2)&(along<w+1.4)):
            if r['f'][j]!=2:panels[r['id']].add(int(j))
panels={k:sorted(v) for k,v in panels.items()}
print('extra panel samples',sum(map(len,panels.values())))
approaches=[]
for x,z,ux,uz,w,light,gate in cross:
    for sign in (-1,1):
        dx,dz=ux*sign,uz*sign
        if any(.1<(X-x)*dx+(Z-z)*dz<12 and abs((X-x)*dz-(Z-z)*dx)<2 for X,Z,*_ in cross):continue
        approaches.append([round(x,2),round(z,2),round(dx,5),round(dz,5),w,int(light),int(gate)])
print('clearances',len(clearance),'crossings',len(cross),'approaches',len(approaches),'gates',sum(p[-1] for p in approaches),'lights',sum(p[-2] for p in approaches),'railings',len(fences))
# Identify small holes left by the tile clipper's minimum polygon area. Store only missing
# triangles and adjacent class, in local integer cm. Never cover a lower road with a slab.
shapes=[center(d).buffer(max(d.get('l',0),d.get('r',0),d['w']/2)+5) for d in D['cuts']+D['decks']]
tree=sh.STRtree(shapes)
patches={}; wet=[]
for file in sorted((data/'t').glob('*.cut')):
    ox,oz=[256*int(k) for k in file.stem.split('_')]
    tilebox=sh.box(ox,oz,ox+256,oz+256)
    t,base=tile(file); v=t['gp'].reshape(-1,3); mask=t['gl']==11
    if mask.any():
        w=v[mask].astype(float)/100+[ox,base,oz]; wet.append(w)
    ids=tree.query(tilebox,predicate='intersects')
    if not len(ids):continue
    area=sh.union_all([shapes[i] for i in ids]).intersection(tilebox)
    a,b,c,d=area.bounds
    xy=v[:,[0,2]]/100+[ox,oz]; tri=t['gi'].reshape(-1,3)
    ok=(xy[:,0]>=a-10)&(xy[:,0]<=c+10)&(xy[:,1]>=b-10)&(xy[:,1]<=d+10)
    tri=tri[ok[tri].any(axis=1)]
    pts=xy[tri].mean(axis=1); tri=tri[sh.intersects_xy(area.buffer(8),pts[:,0],pts[:,1])]
    polys=sh.polygons(xy[tri]); valid=sh.is_valid(polys);polys=polys[valid];tri=tri[valid]
    if not len(tri):continue
    missing=area.difference(sh.union_all(polys))
    out=[]; near=sh.STRtree(polys)
    for poly in sh.get_parts(missing):
        if poly.area<.0001 or poly.area>1:continue
        for piece in sh.get_parts(sh.constrained_delaunay_triangles(poly)):
            corners=np.rint((sh.get_coordinates(piece)[:3]-[ox,oz])*100).astype(int)
            if len(set(map(tuple,corners)))<3:continue
            j=near.nearest(piece.centroid);cls=int(t['gl'][tri[j,0]])
            if cls==11:cls=7
            if sh.is_ccw(piece.exterior):corners=corners[::-1]
            out.extend([cls,*corners.flatten().tolist()])
    if out:patches[file.stem]=out
print('patches',sum(len(v)//7 for v in patches.values()))
# Water levels on a sparse 16 m lattice. Level pools at crossings (including water
# beside them); beyond these use a low local shore estimate with gentle transitions.
wet=np.concatenate(wet)
grid=np.unique(np.floor(wet[:,[0,2]]/16).astype(int),axis=0)
grid=np.unique(np.concatenate([grid+o for o in [[0,0],[0,1],[1,0],[1,1]]]),axis=0)
P=grid*16; wt=cKDTree(wet[:,[0,2]])
level=np.array([np.percentile(wet[ids,1],15) if len(ids) else np.nan for ids in wt.query_ball_point(P,32)])
anchors={q['id']:q['l'] for q in D['waters']}
# Merge overlapping crossing pools before assigning levels so neighbouring spans never fight.
groups=[]; pt=sh.points(P); tree=sh.STRtree(pt)
for d in D['decks']:
    g=center(d);ids=set(tree.query(g,predicate='dwithin',distance=d['w']/2+30).tolist())
    if not ids:continue
    vals=[anchors[d['id']]] if d['id'] in anchors else []
    for old in groups[:]:
        if ids.intersection(old[0]):groups.remove(old);ids.update(old[0]);vals.extend(old[1])
    groups.append((ids,vals))
# A pond is one pool, even away from a bridge. Preserve the changing
# longitudinal grade of flowing streams between the level crossings.
for e in ways.values():
    tags=e.get('tags',{})
    if tags.get('natural')!='water' or tags.get('water') in ('river','stream','canal','ditch') or not e.get('geometry'):continue
    g=line(e)
    if not g.is_ring:continue
    ids=set(tree.query(sh.Polygon(g),predicate='dwithin',distance=22.64).tolist())
    if not ids:continue
    vals=[]
    for old in groups[:]:
        if ids.intersection(old[0]):groups.remove(old);ids.update(old[0]);vals.extend(old[1])
    groups.append((ids,vals))
fixed=np.zeros(len(grid),bool)
for ids,vals in groups:
    ix=list(ids);level[ix]=np.median(vals) if vals else np.percentile(level[ix],20);fixed[ix]=True
neighbours=cKDTree(P).query_ball_point(P,25)
for _ in range(10):
    level=np.array([level[i] if fixed[i] else np.mean(level[ids]) for i,ids in enumerate(neighbours)])
assert np.isfinite(level).all()
channel=sh.distance(pt,creek)<20
# Sparse rows keyed by grid x,z. Encoded centimetres above 200, negative for Boneyard.
levels=defaultdict(list)
for (x,z),y,ch in zip(grid.tolist(),level,channel):
    levels[x].extend([z,round((y-200)*100)*(-1 if ch else 1)])
print('water nodes',len(grid),'Boneyard',int(channel.sum()),'levels',level.min(),level.max())
with open('src/systems/structures_map.ts','w') as f:
    print('// Generated by tools/bridges_map.py from the project OSM extract (ODbL), 3DEP and baked tile boundaries. See CREDITS.md.',file=f)
    for name,obj,ty in [('panels',panels,'Record<number, number[]>'),('clearance',clearance,'Record<number, number[]>'),('approaches',approaches,'number[][]'),('fences',fences,'number[][]'),('patches',patches,'Record<string, number[]>'),('levels',levels,'Record<number, number[]>')]:
        print('export const',name+':',ty,'=',json.dumps(obj,separators=(',',':')).replace('],','],\n')+';',file=f)
