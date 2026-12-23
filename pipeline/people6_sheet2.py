"""second half of people6_sheet.py (needs Pillow): .venv/bin/python -I pipeline/people6_sheet2.py OUT.jpg"""
import sys; from PIL import Image, ImageDraw
L = [l.split('\t') for l in open(sys.argv[1] + '.txt').read().split('\n')]; n = 7; im = Image.new('RGB', (n * 260, -(-len(L) // n) * 310), 'white'); d = ImageDraw.Draw(im)
for i, (f, s, k) in enumerate(L): x, y = i % n * 260, i // n * 310; im.paste(Image.open(f).convert('RGB').resize((256, 290)), (x, y)); d.text((x + 4, y + 292), f'{s[:34]} {k}', fill='black')
im.save(sys.argv[1], quality=88)
