"""Poly Haven CC0 materials for bridges and railway -> public/tex/st_<slot>_{c,n,a}.webp (1K), used by systems/structures.ts."""
import requests,io,json
from PIL import Image
from common import ROOT
S=dict(ballast='gravel_floor_03',deck='rough_concrete',pier='dirty_concrete',steel='rusty_metal_04',rail='rust_coarse_01')
UA={'User-Agent':'open-map-build/1.0'}
for s,a in S.items():
    f=requests.get(f'https://api.polyhaven.com/files/{a}',headers=UA,timeout=40).json()
    for key,sfx in(('Diffuse','c'),('nor_gl','n'),('arm','a')):
        u=f[key]['1k']['jpg']['url']; im=Image.open(io.BytesIO(requests.get(u,headers=UA,timeout=60).content)).convert('RGB').resize((1024,1024)); im.save(f'{ROOT}/public/tex/st_{s}_{sfx}.webp',quality=82 if sfx!='n' else 86)
    print(s,a,flush=True)
json.dump(S,open(f'{ROOT}/public/tex/st_sources.json','w'),indent=1)
