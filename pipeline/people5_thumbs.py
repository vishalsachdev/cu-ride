"""Contact sheets of the MakeHuman community packs in raw/people5_src (thumbnails only): people5_thumbs.py pack... -> raw/people5_src/sheet_<pack>.jpg"""
import sys, os, glob
from PIL import Image, ImageDraw
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'raw', 'people5_src')
for pk in sys.argv[1:]:
    its = sorted(glob.glob(f'{R}/{pk}/*/*/*.mhclo') + glob.glob(f'{R}/{pk}/skins/*/*.mhmat')); W = 150; n = 12; rows = (len(its) + n - 1) // n
    im = Image.new('RGB', (n * W, rows * (W + 14)), 'white'); d = ImageDraw.Draw(im)
    for i, f in enumerate(its):
        b = os.path.dirname(f); x, y = i % n * W, i // n * (W + 14); th = [t for t in (glob.glob(b + '/*.thumb') + glob.glob(b + '/*thumb*'))]
        if th:
            try: t = Image.open(th[0]).convert('RGB'); t.thumbnail((W, W)); im.paste(t, (x, y))
            except Exception as e: pass
        d.text((x + 2, y + W), os.path.basename(b)[:24], fill='black')
    im.save(f'{R}/sheet_{pk}.jpg', quality=85); print(pk, len(its), im.size)
