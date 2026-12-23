"""Fetch the CC0 Poly Haven materials the hero system adds to public/tex (h_<name>_{c,n,a}.webp, 512 px).
Run once: .venv/bin/python tools/hero/fetch_tex.py   Writes public/tex/hero_sources.json. Licence: CC0 (polyhaven.com/license)."""
import requests, io, json, os
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
S = dict(h_brickbuff='brick_wall_12', h_rockface='old_stone_wall', h_sandstone='old_sandstone_02', h_clay='clay_roof_tiles_03',
         h_slate='grey_roof_tiles_02', h_painted='exterior_wall_cladding_03', h_board='concrete_slab_wall_02')
UA = {'User-Agent': 'open-map-build/1.0'}
for slot, asset in S.items():
    f = requests.get(f'https://api.polyhaven.com/files/{asset}', headers=UA, timeout=40).json()
    for key, sfx in (('Diffuse', 'c'), ('nor_gl', 'n'), ('arm', 'a')):
        u = f[key]['1k']['jpg']['url']
        im = Image.open(io.BytesIO(requests.get(u, headers=UA, timeout=60).content)).convert('RGB').resize((512, 512), Image.LANCZOS)
        im.save(f'{ROOT}/public/tex/{slot}_{sfx}.webp', quality=84 if sfx != 'n' else 90)
    print(slot, asset)
json.dump(S, open(f'{ROOT}/public/tex/hero_sources.json', 'w'), indent=1)
