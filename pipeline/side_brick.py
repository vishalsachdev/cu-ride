"""Side file public/data/brick.json: highways OSM tags as brick, setts or paving stones. [[hw, width, x,z,...]] in world metres.
Ground shader rasterises these into a per-tile mask so brick streets show brick instead of asphalt."""
import json,collections,numpy as np,sys,os
sys.path.insert(0,os.path.dirname(__file__))
from common import *
WID=dict(primary=12,secondary=10.5,tertiary=9.5,residential=8.6,unclassified=7.6,living_street=6.5,service=5.2,footway=2.4,path=2.4,cycleway=2.6,pedestrian=5)
els=json.load(open(f'{RAW}/osm.json'))['elements']; out=[]; c=collections.Counter()
DECKS={d['id'] for d in json.load(open(f'{OUT}/structures_ride.json'))['decks']} if os.path.exists(f'{OUT}/structures_ride.json') else set()   # a way drawn as a deck is not ground
for e in els:
    t=e.get('tags',{})
    if e['type']!='way' or e['id'] in DECKS or t.get('highway') not in WID or t.get('surface') not in('brick','bricks','paving_stones','sett','cobblestone','unhewn_cobblestone','clay'): continue
    g=[p for p in e.get('geometry',[]) if p]
    if len(g)<2: continue
    x,z=ll2xz(np.array([p['lon'] for p in g]),np.array([p['lat'] for p in g]))
    w=float(str(t.get('width','')).split(';')[0].replace('m','') or 0) if str(t.get('width','')).replace('.','').replace('m','').isdigit() else WID[t['highway']]
    out.append([t['highway'],round(w,1),*[round(float(v),1) for q in zip(x,z) for v in q]]); c[(t['highway'],t['surface'])]+=1
json.dump(out,open(f'{OUT}/brick.json','w'),separators=(',',':')); print(len(out),c.most_common(12))
