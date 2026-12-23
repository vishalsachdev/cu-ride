"""Restore grade-separated OSM paths without rebuilding or renumbering road edges."""
from collections import Counter, defaultdict

def repair(graph, ways, width):
    nodes,edges=graph['nodes'],graph['edges']
    # A clipped or edited path is deliberately incomplete. Restore only
    # whole absent bridges and tunnels, never a line cut at a newer wall.
    by_point=defaultdict(list)
    for n,xy in enumerate(nodes): by_point[tuple(xy)].append(n)
    interior=defaultdict(list)
    segments=set()
    for i,e in enumerate(edges):
        p=list(zip(e['p'][::2],e['p'][1::2]))
        for j,q in enumerate(p[1:-1],1): interior[q].append((i,j))
        if e['h'] in ('footway','cycleway','path','pedestrian','track'):
            segments.update(zip(p,p[1:]))
    degree=Counter()
    pending=[]
    for wid,t,a,nd in ways:
        h=t.get('highway')
        if not h or t.get('area')=='yes':continue
        degree.update(set(nd))
        if h not in ('footway','cycleway','path','pedestrian','track'):continue
        if not (t.get('bridge') not in (None,'no') or t.get('tunnel') not in (None,'no')):continue
        p=[tuple(q) for q in a.round(2).tolist()]
        if any((x,y) in segments for x,y in zip(p,p[1:])):continue
        if not all(-5376<x<4096 and -3584<z<4864 for x,z in p):continue
        pending.append((wid,t,p,nd))
    splits=defaultdict(dict)
    def node(q):
        if not by_point[q]:
            by_point[q].append(len(nodes))
            nodes.append(list(q))
        if len(by_point[q])!=1: raise ValueError(f'Ambiguous path junction {q}')
        n=by_point[q][0]
        for i,j in interior[q]:splits[i][j]=n
        return n
    for wid,t,p,nd in pending:
        start=0
        for j in range(1,len(nd)):
            if degree[nd[j]]<2 and j!=len(nd)-1:continue
            h=t['highway']
            w=width(t.get('width')) or {'cycleway':3,'path':2.4,'pedestrian':5,'track':3}.get(h,1.8 if t.get('footway')=='sidewalk' else 2.1)
            e=dict(a=node(p[start]),b=node(p[j]),h=h,w=round(w,2),grade=1,
                   p=[v for q in p[start:j+1] for v in q],osm=wid)
            if t.get('footway')=='sidewalk':e['sw']=1
            if 'crossing' in (t.get('footway'),t.get('cycleway'),t.get('path')):e['x']=1
            if t.get('name'):e['n']=t['name']
            for k in ('bridge','tunnel','access','foot'):
                if k in t:e[k]=t[k]
            if t.get('oneway') in ('yes','1','true','-1'):e['o']=-1 if t['oneway']=='-1' else 1
            edges.append(e)
            start=j
    for i,at in splits.items():
        e=edges[i]
        points=sorted({0:e['a'],**at,len(e['p'])//2-1:e['b']}.items())
        for (lo,a),(hi,b) in zip(points,points[1:]):
            part=dict(e,a=a,b=b,p=e['p'][2*lo:2*hi+2])
            if lo: edges.append(part)
            else: edges[i]=part
    return [w for w,*_ in pending]
