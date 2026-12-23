"""Fabric atlas for pedestrians: five CC0 photographed fabrics from ambientCG packed into one 3x2 atlas of 256 px tiles.
Writes public/models/people/fabric_c.webp (luminance detail, mean 0.5 = neutral, shader doubles it) and fabric_n.webp (OpenGL normal map).
Tiles: 0 jacket weave Fabric030, 1 cotton Fabric045, 2 twill Fabric062, 3 knit Fabric026, 4 plaid Fabric051 (all CC0, https://ambientcg.com).
Run: .venv/bin/python pipeline/people_fabric.py   (downloads into raw/people_fab, not committed)"""
import io, os, sys, urllib.request, zipfile
import numpy as np
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'people_fab'); OUT = os.path.join(ROOT, 'public', 'models', 'people')
IDS = ['Fabric030', 'Fabric045', 'Fabric062', 'Fabric026', 'Fabric051']
T = 256
def fetch(i):
    d = os.path.join(RAW, i); c = os.path.join(d, f'{i}_1K-JPG_Color.jpg')
    if not os.path.exists(c):
        os.makedirs(d, exist_ok=True); req = urllib.request.Request(f'https://ambientcg.com/get?file={i}_1K-JPG.zip', headers={'User-Agent': 'Mozilla/5.0'})
        zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(req, timeout=120).read())).extractall(d)
    return c, os.path.join(d, f'{i}_1K-JPG_NormalGL.jpg')
col = Image.new('RGB', (T * 3, T * 2)); nor = Image.new('RGB', (T * 3, T * 2))
for k, i in enumerate(IDS):
    c, n = fetch(i); a = np.asarray(Image.open(c).convert('RGB').resize((T, T), Image.LANCZOS), dtype=np.float32) / 255
    l = a @ np.array([.3, .59, .11], dtype=np.float32); l = l / max(l.mean(), 1e-4)
    if i == 'Fabric051': l = np.clip(l, 0, 2.2)
    g = np.clip(l * 0.5, 0, 1); col.paste(Image.fromarray((np.stack([g] * 3, -1) * 255).astype(np.uint8)), ((k % 3) * T, (k // 3) * T))
    nor.paste(Image.open(n).convert('RGB').resize((T, T), Image.LANCZOS), ((k % 3) * T, (k // 3) * T))
os.makedirs(OUT, exist_ok=True); col.save(os.path.join(OUT, 'fabric_c.webp'), quality=82); nor.save(os.path.join(OUT, 'fabric_n.webp'), quality=82); print('ok')
