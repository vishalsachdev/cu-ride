"""Read the snapshot. Intersect full lines and polygon interiors, including holes."""
import csv, json, sys
from pathlib import Path
import numpy as np
import shapely as sh
from common import ll2xz
from paint_flat import read
WORK=Path('raw/ways')
def table(name,fields,rows):
    with (WORK/(name+'.csv')).open('w',newline='') as f:
        w=csv.writer(f)
        w.writerow(fields.split())
        w.writerows(rows)
def link(p):
    return f'http://127.0.0.1:5199/?x={p.x:.2f}&z={p.y:.2f}&raw=1'
def lines(D):
    edges=read(D/'graph.cut')[0]['m']['edges']
    return edges, np.array([sh.LineString(np.reshape(e['p'],(-1,2))) for e in edges])
def ring(p,origin):
    return np.reshape(p,(-1,2))/100+origin
def outline(b,origin):
    g=sh.Polygon(ring(b['p'],origin),[ring(r,origin) for r in b.get('o',[])])
    return g if g.is_valid else sh.make_valid(g)
def walls(D,name,E,L):
    items=[]
    for f in sorted((D/'t').glob('*.cut')):
        m=read(f)[0]['m']
        origin=np.array([m['x'],m['z']])*256
        for b in m['b']:
            items.append((outline(b,origin),b))
    idx=sh.STRtree([g for g,b in items])
    rows=[]
    for i,j in zip(*idx.query(L,'intersects')):
        e=E[i]
        p,b=items[j]
        hit=L[i].intersection(p)
        rows.append([i,e['h'],e.get('n'),e.get('bike'),b['i'],b.get('n'),b['c'],b.get('sid'),b['h'],round(hit.length,2),link(hit.centroid)])
    table(name+'_walls','edge highway street bike building name type source height overlap_m link',rows)
    print('Buildings',len(items),'contacts',len(rows))
def closed(D,name,E,L):
    # Additional collision polygons registered by core/ride_place.ts.
    import ast
    items=[]
    def add(kind,k,p):
        g=sh.Polygon(np.reshape(p,(-1,2)))
        items.append((kind,k,g if g.is_valid else sh.make_valid(g)))
    for h in json.load(open('public/landmarks/hero/index.json'))['landmarks']:
        for p in h.get('collide',[]):add('hero',h['slug'],p)
    for k,v in json.load(open('public/landmarks/core_outlines.json')).items():add('core',k,v['ring'])
    for k,v in json.load(open(D/'venues.json'))['venues'].items():add('venue',k,v['ring'])
    src=(WORK/name/'src/systems/land_map.ts').read_text()
    for k,p in enumerate(ast.literal_eval(src.split('workSites:',1)[1].split('=',1)[1].split(';',1)[0].strip())):add('work',k,p)
    idx=sh.STRtree([g for _,_,g in items])
    rows=[]
    for i,j in zip(*idx.query(L,'intersects')):
        kind,k,g=items[j]
        e=E[i]
        hit=L[i].intersection(g)
        rows.append([i,e['h'],e.get('n'),e['bike'],kind,k,round(hit.length,3),link(hit.centroid)])
    table(name+'_outline','edge highway street bike type name overlap_m link',rows)
    print('Additional polygons',len(items),'contacts',len(rows))
def ways():
    for e in json.load(open('raw/osm.json'))['elements']:
        if e['type']!='way': continue
        a=[p for p in e.get('geometry',[]) if p]
        if len(a)<2:continue
        t=e.get('tags',{})
        x,z=ll2xz(np.array([p['lon'] for p in a]),np.array([p['lat'] for p in a]))
        yield e['id'],t,sh.LineString(np.c_[x,z])
if __name__=='__main__':
    name=sys.argv[1]
    D=WORK/name/'public/data'
    E,L=lines(D)
    walls(D,name,E,L)
    closed(D,name,E,L)
