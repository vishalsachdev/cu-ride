"""Full line intersections. Keep junctions too, since OSM often splits an edge exactly at the crossing."""
from ways_audit import WORK,ways,lines,table,sh,np,json
import csv,sys

def main(name):
    base=WORK/name
    D=base/'public/data'
    E,L=lines(D)
    raw=np.load('raw/lidar.npz')
    x0,z0=int(raw['X0']),int(raw['Z0'])
    ground,top=raw['grnd'],raw['top']
    print('Lidar fields',raw.files)
    osm=[];cross=[]
    for i,t,g in ways():
        if t.get('bridge') not in (None,'no'):osm.append((i,g))
        if t.get('railway')=='rail':cross.append(('rail',i,g))
        if t.get('natural')=='water' and g.is_ring:
            cross.append(('water',i,sh.make_valid(sh.Polygon(g))))
        if t.get('waterway') in ('river','stream','canal','ditch','drain'):
            cross.append(('waterway',i,g))
    d=json.loads((D/'structures_ride.json').read_bytes())
    axes=[sh.LineString(np.reshape(q['p'],(-1,3))[:,:2]) for q in d['decks']]
    # The matching criterion checks contact along the line rather than
    # mistaking a perpendicular underpass for a way that carries the deck.
    def matches(geoms,ids):
        results={}
        for j,g in enumerate(geoms):
            tube=g.buffer(.06)
            for i in tree.query(tube,'intersects'):
                if L[i].intersection(tube).length>min(.5,L[i].length*.6):
                    results.setdefault(i,[]).append(str(ids[j]))
        return results
    tree=sh.STRtree(L)
    mapped=matches([q for _,q in osm],[i for i,_ in osm])
    built=matches(axes,[q['id'] for q in d['decks']])
    # Include all street classes, unpaved tracks and all service aisles.
    for i,e in enumerate(E):
        if e['h'] not in ('cycleway','pedestrian','footway','path','steps','corridor','elevator'):
            cross.append(('road',i,L[i]))
    i,j=tree.query([g for _,_,g in cross],'intersects')
    keep=np.array([cross[a][0]!='road' or cross[a][1]!=b for a,b in zip(i,j)])
    i=i[keep];j=j[keep]
    a=np.array([g for _,_,g in cross])
    # Split multi-crossings on the same pair into separate evidence rows.
    geom,pair=sh.get_parts(sh.intersection(a[i],L[j]),return_index=True)
    pts=sh.centroid(geom)
    i,j=i[pair],j[pair]
    x,z=sh.get_x(pts),sh.get_y(pts)
    u,v=np.floor(x-x0).astype(int),np.floor(z-z0).astype(int)
    def local(A):
        ok=(u>=0)&(v>=0)&(u<A.shape[1])&(v<A.shape[0])
        out=np.full(len(pts),np.nan);out[ok]=A[v[ok],u[ok]]
        return [round(y,2) if y>100 else '' for y in out]
    gr,first=local(ground),local(top)
    bh=sh.STRtree([g for _,g in osm])
    nearby={}
    for k,n in zip(*bh.query(pts,'dwithin',.2)):nearby.setdefault(k,[]).append(str(osm[n][0]))
    grades={int(r['edge']):r for r in csv.DictReader((base/'grades.csv').open())}
    def rows():
        for k,(n,m) in enumerate(zip(i,j)):
            kind,other,_=cross[n]
            yield [m,E[m]['h'],kind,other,' '.join(mapped.get(m,[])),' '.join(nearby.get(k,[])),
                   ' '.join(built.get(m,[])),gr[k],first[k],'not stored',int(m in grades),
                   f'http://127.0.0.1:5199/?x={x[k]:.2f}&z={z[k]:.2f}&raw=1']
    table(name+'/crossings','edge hw other_kind other_id osm_bridge_on_edge osm_bridge_at_crossing deck_on_edge ground_m top_m class17 flagged link',rows())
    print(name,len(j),'crossing or junction pairs',len(set(j)),'edges',len(mapped),'mapped bridge edges',len(built),'matched')
    table(name+'/mapped','edge hw osm deck flagged link',([m,E[m]['h'],' '.join(mapped[m]),' '.join(built.get(m,[])),int(m in grades),
         f'http://127.0.0.1:5199/?x={L[m].centroid.x:.2f}&z={L[m].centroid.y:.2f}&raw=1'] for m in sorted(mapped)))
if __name__=='__main__': main(sys.argv[1])
