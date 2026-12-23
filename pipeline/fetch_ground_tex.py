"""Ground data and materials for systems/ground.ts.
  python pipeline/fetch_ground_tex.py            extra CC0 ground materials (Poly Haven) -> public/tex/<slot>_{c,n,a}.webp
  python pipeline/fetch_ground_tex.py surface    side file public/data/surface.json from raw/osm.json:
      [[kind, highway, x,z,x,z,...]] kind 1 concrete (surface=concrete, concrete:plates, concrete:lanes), 2 gravel or dirt (gravel, fine_gravel,
      compacted, unpaved, dirt, ground, pebblestone). World metres. The ground shader draws concrete panels and gravel roads from it.
"""
import sys,os,json,collections
sys.path.insert(0,os.path.dirname(__file__))
from common import ROOT
KIND={'concrete':1,'concrete:plates':1,'concrete:lanes':1,'gravel':2,'fine_gravel':2,'compacted':2,'unpaved':2,'dirt':2,'ground':2,'pebblestone':2}
HW=('primary','secondary','tertiary','residential','unclassified','living_street','service','trunk')
def deck_ids():
    """OSM ids of the ways structures.ts draws as decks (public/data/structures_ride.json): they have no surface on the ground below."""
    from common import OUT
    f=f'{OUT}/structures_ride.json'
    return {d['id'] for d in json.load(open(f))['decks']} if os.path.exists(f) else set()
def surface():
    import numpy as np
    from common import RAW,OUT,ll2xz
    els=json.load(open(f'{RAW}/osm.json'))['elements']; out=[]; c=collections.Counter(); decks=deck_ids()
    for e in els:
        t=e.get('tags',{})
        if e['type']!='way' or t.get('highway') not in HW or t.get('surface') not in KIND or e['id'] in decks: continue   # a way drawn as a deck is not ground
        g=[p for p in e.get('geometry',[]) if p]
        if len(g)<2: continue
        x,z=ll2xz(np.array([p['lon'] for p in g]),np.array([p['lat'] for p in g]))
        hw='residential' if t['highway']=='trunk' else t['highway']
        out.append([KIND[t['surface']],hw,*[round(float(v),1) for q in zip(x,z) for v in q]]); c[(t['highway'],t['surface'])]+=1
    json.dump(out,open(f'{OUT}/surface.json','w'),separators=(',',':')); print(len(out),'ways',c.most_common(10))
def materials():
    import requests,io
    from PIL import Image
    S=dict(sidewalk='concrete_floor_02',brickst='brick_floor_003',tilled='brown_mud_dry')
    UA={'User-Agent':'open-map-build/1.0'}
    for s,a in S.items():
        f=requests.get(f'https://api.polyhaven.com/files/{a}',headers=UA,timeout=40).json()
        for key,sfx in(('Diffuse','c'),('nor_gl','n'),('arm','a')):
            u=f[key]['1k']['jpg']['url']; im=Image.open(io.BytesIO(requests.get(u,headers=UA,timeout=60).content)).convert('RGB').resize((1024,1024)); im.save(f'{ROOT}/public/tex/{s}_{sfx}.webp',quality=84 if sfx!='n' else 88)
        print(s,a,flush=True)
    json.dump(S,open(f'{ROOT}/public/tex/ground_sources.json','w'),indent=1)
if __name__=='__main__':
    surface() if sys.argv[1:2]==['surface'] else materials()
