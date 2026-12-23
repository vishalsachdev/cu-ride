"""Recover explicitly marked street nodes left uncovered by way-based paint."""
from collections import defaultdict
import numpy as np
import shapely as sh

# Fifth and Green has four sets of bars drawn in bikeinfra.ts.
MANUAL={5727889988,5727889989,5727889990,5727889991}
MARKED={'zebra','lines','ladder','ladder:skewed'}

def recover(ways,nodes,width,existing):
    targets={n:(t,x,z) for n,t,x,z in nodes if t.get('highway')=='crossing'
             and t.get('crossing:markings') in MARKED and n not in MANUAL}
    roads=defaultdict(list)
    cross=defaultdict(list)
    for i,t,a,nd in ways:
        h=t.get('highway')
        if not h or t.get('area')=='yes': continue
        road=h in ('motorway','motorway_link','residential','living_street','unclassified','busway','primary','secondary','tertiary','primary_link','secondary_link','tertiary_link')
        path='crossing' in (t.get('footway'),t.get('path'),t.get('cycleway'))
        if not road and not path: continue
        for j,n in enumerate(nd):
            if n not in targets: continue
            # Follow the crossing's local segment, including closed ways,
            # instead of drawing a chord between distant corners.
            d=a[min(len(a)-1,j+1)]-a[max(0,j-1)]
            length=np.linalg.norm(d)
            if length<.01: continue
            if road and not (t.get("bridge") or t.get("tunnel")): roads[n].append((d/length,width(t,i)))
            elif path: cross[n].append((d/length,i))
    tree=sh.STRtree(existing)
    result=[]
    bands=[]
    for n,(t,x,z) in targets.items():
        if n not in roads or not (-5376<=x<4096 and -3584<=z<4864):continue
        p=sh.Point(x,z)
        if len(tree.query(p,'dwithin',2.0)):continue
        mark=t['crossing:markings']
        kind='ladder' if mark.startswith('ladder') else mark
        axes=[]
        for v,i in cross[n]:
            if any(abs(v@u)>.9 for u in axes):continue
            axes.append(v)
        if not axes:
            u,_=roads[n][0]
            axes=[np.array([-u[1],u[0]])]
        for v in axes:
            normal,w=min(roads[n],key=lambda r:abs(r[0]@v))
            sin=abs(v[0]*normal[1]-v[1]*normal[0])
            if sin<.4:continue
            half=w/(2*sin)
            line=sh.LineString([[x,z]-v*half,[x,z]+v*half])
            # Suppress overlapping spans on paired nodes of a divided street.
            for u,band in bands:
                if abs(u@v)>.9 and band.intersects(line):
                    line=line.difference(band)
            for seg in sh.get_parts(line):
                if seg.length<.65:continue
                result.append((n,seg,kind,3.2))
                bands.append((v,seg.buffer(1.6,cap_style='flat')))
    return result

def polygons(line,kind,width):
    # Same spacing, bar sizes and paint classes as paint.build.
    u,v=np.array(line.coords)[[0,-1]]
    d=(v-u)/line.length
    right=np.array([-d[1],d[0]])
    if kind!='zebra':
        for side in (-width/2,width/2):
            yield sh.LineString([u+side*right,v+side*right]).buffer(.125,cap_style='flat')
    if kind!='lines':
        count=max(1,int((line.length-.5)/1.2))
        for j in range(count):
            c=(u+v)/2+(j-(count-1)/2)*1.2*d
            yield sh.Polygon([c+a*.25*d+b*(width/2-.1)*right for a,b in ((1,1),(-1,1),(-1,-1),(1,-1))])
