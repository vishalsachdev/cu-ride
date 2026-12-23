"""Rectify cached 3DEP and NAIP rasters into raw/terrain/. Set TERRAIN_OFFLINE=1 to require the cache."""
import os,requests,concurrent.futures as F,numpy as np
from common import *
from PIL import Image
import rasterio
from pathlib import Path
from scipy.ndimage import map_coordinates
# local-metre grid -> request in EPSG:26916 is avoided; ask per-tile in 4326 with small tiles then resample when building
def get(url,p,tries=5):
    import time
    for i in range(tries):
        try:
            r=requests.get(url,params=p,timeout=60); 
            if r.ok and len(r.content)>2000 and 'json' not in r.headers.get('content-type',''): return r.content
        except Exception: pass
        time.sleep(2*(i+1))
    raise RuntimeError(str(p['bbox']))
NX,NY=16,12
os.makedirs(f'{RAW}/cache',exist_ok=True)
def job(a):
    kind,i,j=a; f=f'{RAW}/cache/{kind}_{i}_{j}'; w=W+(E-W)*i/NX; e=W+(E-W)*(i+1)/NX; n=N-(N-S)*j/NY; s=N-(N-S)*(j+1)/NY
    b=dict(bbox=f'{w},{s},{e},{n}',bboxSR=4326,imageSR=4326,f='image')
    if not os.path.exists(f):
        if os.getenv('TERRAIN_OFFLINE'): raise FileNotFoundError(f)
        if kind=='dem': d=get('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage',{**b,'size':'300,360','format':'tiff','pixelType':'F32','interpolation':'RSP_BilinearInterpolation'})
        else: d=get('https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage',{**b,'size':'1000,1200','format':'jpg','compressionQuality':92})
        open(f+'.p','wb').write(d); os.replace(f+'.p',f)
    return f


def piece(ij):
    i,j=ij
    with rasterio.open(job(('dem',i,j))) as src:
        assert src.crs.to_epsg()==4326 and src.transform.b==src.transform.d==0
        left,bottom,right,top=src.bounds
        d=src.read(1)
    w,e=W+(E-W)*i/NX,W+(E-W)*(i+1)/NX
    n,s=N-(N-S)*j/NY,N-(N-S)*(j+1)/NY
    # The JPEG has no tags. Both ImageServers get the same box and aspect
    # ratio. Require square angular pixels and the requested centre before
    # sharing the TIFF footprint. tools/terrain_photo.py checks all 12 rows.
    with Image.open(job(('naip',i,j))) as photo:
        if not np.allclose([(left+right)/2,(top+bottom)/2,(top-bottom)/(right-left)],
                           [(w+e)/2,(s+n)/2,photo.height/photo.width],rtol=0,atol=1e-7):
            raise ValueError(f'Unexpected image bounds {i},{j}')
        box=np.array([(w-left)/(right-left),(top-n)/(top-bottom),
                      (e-left)/(right-left),(top-s)/(top-bottom)])
        if box.min() < -1e-8 or box.max()>1+1e-8:
            raise ValueError('Incomplete raster coverage')
        box=np.clip(box,0,1)
        x,y,u,v=box*np.tile(d.shape[::-1],2)
        grid=np.meshgrid(y+(np.arange(360)+.5)*(v-y)/360-.5,
                         x+(np.arange(300)+.5)*(u-x)/300-.5,indexing='ij')
        dem=map_coordinates(d,grid,order=1,mode='nearest')
        rgb=photo.convert('RGB').resize((1000,1200),Image.Resampling.BICUBIC,
                                         box=tuple(box*np.tile(photo.size,2)))
    return i,j,dem,rgb


def main():
    dest=Path(RAW)/'terrain'
    dest.mkdir(exist_ok=True)
    dem=np.empty((360*NY,300*NX),'f4')
    img=Image.new('RGB',(1000*NX,1200*NY))
    with F.ThreadPoolExecutor(4) as ex:
        for i,j,d,rgb in ex.map(piece,[(i,j) for j in range(NY) for i in range(NX)]):
            dem[j*360:(j+1)*360,i*300:(i+1)*300]=d
            img.paste(rgb,(i*1000,j*1200))
    assert np.isfinite(dem).all() and 150<dem.min()<dem.max()<350
    np.save(dest/'dem.npy',dem)
    img.save(dest/'naip.jpg',quality=92)
    print(dest,dem.min(),dem.max(),img.size)


if __name__=='__main__':
    main()
