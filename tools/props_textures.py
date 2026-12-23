"""CC0 Poly Haven materials for street furniture -> public/models/props/<slot>_{c,n,a}.webp (512 px: colour, GL normal, AO/rough/metal)."""
import requests,io,json,concurrent.futures as F
from PIL import Image
S=dict(metal='blue_metal_plate',wood='brown_planks_03',concrete='concrete_pavement',brick='brick_wall_006',stone='concrete_wall_008',rust='rusty_metal_02')
UA={'User-Agent':'open-map-build/1.0'}; OUT='public/models/props/'
def one(kv):
    s,a=kv; f=requests.get(f'https://api.polyhaven.com/files/{a}',headers=UA,timeout=40).json()
    for key,sfx in(('Diffuse','c'),('nor_gl','n'),('arm','a')):
        u=f[key]['1k']['jpg']['url']; Image.open(io.BytesIO(requests.get(u,headers=UA,timeout=60).content)).convert('RGB').resize((512,512)).save(f'{OUT}{s}_{sfx}.webp',quality=82)
    return s,a
with F.ThreadPoolExecutor(6) as ex:
    for r in [ex.submit(one,kv) for kv in S.items()]:
        try: print(*r.result(),flush=True)
        except Exception as e: print('FAIL',repr(e)[:150],flush=True)
json.dump(S,open(OUT+'sources.json','w'),indent=1)
