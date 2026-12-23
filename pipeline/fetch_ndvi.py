"""Plant index (NDVI) from USDA NAIP infrared aerial photos, public domain, on a 1 m grid of the world frame: raw/ndvi_<year>.npz (nd int8 = NDVI*100, -128 = no data; rgb u1).
Run: fetch_ndvi.py 2019 2023 2025. Files come from the Microsoft Planetary Computer copy (anonymous read token)."""
import sys, os, numpy as np, requests, rasterio
from rasterio.vrt import WarpedVRT
from rasterio.transform import from_origin
from rasterio.enums import Resampling
from concurrent.futures import ThreadPoolExecutor
from common import PROJ, RAW
X0, Z0, NX, NZ = -21*256, -14*256, 38*256, 34*256; ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MULTIRANGE='YES', GDAL_HTTP_MAX_RETRY='4', GDAL_HTTP_RETRY_DELAY='2')
API = 'https://planetarycomputer.microsoft.com/api'; tok = requests.get(f'{API}/sas/v1/token/naip', timeout=30).json()['token']
def run(year):
    fs = requests.get(f'{API}/stac/v1/search', params=dict(collections='naip', bbox='-88.292,40.066,-88.178,40.144', datetime=f'{year}-01-01/{year}-12-31', limit=50), timeout=30).json()['features']
    out = np.zeros((4, NZ, NX), 'u1'); jobs = [(f, r) for f in fs for r in range(0, NZ, 1088)]
    def rd(j):
        f, r = j
        with rasterio.Env(**ENV), rasterio.open(f"{f['assets']['image']['href']}?{tok}") as s, WarpedVRT(s, crs=PROJ, transform=from_origin(X0, -(Z0+r), 1, 1), width=NX, height=1088, resampling=Resampling.average) as v: return r, v.read([1, 2, 3, 4])
    with ThreadPoolExecutor(6) as ex:
        for r, a in ex.map(rd, jobs): m = a.any(0) & ~out[:, r:r+1088].any(0); out[:, r:r+1088][:, m] = a[:, m]
    R, N = out[0].astype('f4'), out[3].astype('f4'); ok = out.any(0); nd = np.where(ok, np.round((N-R)/np.maximum(N+R, 1)*100), -128).astype('i1')
    p = f'{RAW}/ndvi_{year}.npz'; np.savez_compressed(p + '.tmp.npz', nd=nd, rgb=out[:3]); os.replace(p + '.tmp.npz', p)
    print(year, sorted({f['properties']['datetime'][:10] for f in fs}), f'covered {ok.mean():.3f}', 'NDVI median', np.median(nd[ok]), flush=True)
for y in sys.argv[1:]: run(y)
