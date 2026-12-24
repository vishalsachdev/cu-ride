"""Takes the tile array `pe` (258 x 258 u1, signed distance to the edge of hard ground, written by landdata_bake.py and terrain_green.py) out of the finished tiles.
No file in src/ or src/workers/ names it (searched 2026-12-24; the decoder `groundInfo` that read it is gone); it was 6.5 percent of the tile download.
  .venv/bin/python pipeline/drop_pe.py [--apply]     dry run by default; a second run with --apply changes 0"""
import glob, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paint_flat
go = '--apply' in sys.argv; n = size = 0
for f in sorted(glob.glob('public/data/t/*.cut')):
    j, A = paint_flat.read(f)
    if 'pe' not in A: continue
    n += 1; size += A['pe'].nbytes
    if go: A.pop('pe'); paint_flat.write(f, j, A)
print('apply' if go else 'dry run', 'tiles with pe', n, 'bytes of pe before packing', size)
