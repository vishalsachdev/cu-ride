"""CC0 photographed materials (Poly Haven) -> public/tex/<slot>_{c,n,a}.webp : colour, GL normal, AO/rough/metal."""
import requests,io,json,sys,concurrent.futures as F
from PIL import Image
from common import ROOT
S=dict(asphalt='asphalt_02',asphalt_old='worn_asphalt',concrete='concrete_pavement',paver='brick_pavement_02',grass='leafy_grass',meadow='sparse_grass',leaves='forest_leaves_03',soil='brown_mud_leaves_01',gravel='gravel_floor_02',track='clay_plaster',court='concrete_floor_painted',
 brick='brick_wall_006',brick2='brick_wall_10',limestone='concrete_wall_008',stucco='painted_plaster_wall',siding='weathered_plank_siding',concrete_wall='concrete_panels',shingle='grey_roof_01',flatroof='gravel_concrete_03',metal='metal_plate_02')
UA={'User-Agent':'open-map-build/1.0'}
def one(kv):
    s,a=kv
    f=requests.get(f'https://api.polyhaven.com/files/{a}',headers=UA,timeout=40).json(); out=[]
    for key,sfx in(('Diffuse','c'),('nor_gl','n'),('arm','a')):
        if key not in f: out.append(key+' missing'); continue
        u=f[key]['1k']['jpg']['url']; im=Image.open(io.BytesIO(requests.get(u,headers=UA,timeout=60).content)).convert('RGB').resize((1024,1024)); im.save(f'{ROOT}/public/tex/{s}_{sfx}.webp',quality=84 if sfx!='n' else 88)
    return s,a,out
with F.ThreadPoolExecutor(6) as ex:
    for r in [ex.submit(one,kv) for kv in S.items()]:
        try: print(*r.result(),flush=True)
        except Exception as e: print('FAIL',repr(e)[:150],flush=True)
json.dump(S,open(f'{ROOT}/public/tex/sources.json','w'),indent=1)
