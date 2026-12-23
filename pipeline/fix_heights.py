"""Patch building heights in the finished tiles where the lidar saw empty ground (see pipeline/heights_rule.py); build_tiles.py applies the same rule on a rebuild.
.venv/bin/python pipeline/fix_heights.py [--apply] [--stale]   default is a dry run. Sources (levels, mapped height) come from raw/roofs_r3.pkl, matched by building number and class.
--stale lists the opposite error: stored height differing from mapped levels by more than 2 floors, footprint over 300 m2 (not changed)."""
import gzip, json, os, pickle, struct, sys, glob, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import heights_rule
T = 256; APPLY = '--apply' in sys.argv
rec = {b['i']: b for b in pickle.load(open('raw/roofs_r3.pkl', 'rb'))}
cnt = collections.Counter(); named = []; stale = []; mismatch = 0
for path in sorted(glob.glob('public/data/t/*.cut')):
    raw = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', raw[:4])[0]; j = json.loads(raw[4:4 + n]); body = raw[4 + n:]; changed = 0
    tx, tz = map(int, os.path.basename(path)[:-4].split('_'))
    for b in j['m']['b']:
        if b.get('hs') in ('lidar-section','lidar-flat'): continue
        r = rec.get(b['i'])
        if r is None or r['c'] != b['c']: mismatch += 1; continue
        area = r['g'].area; top = b['h'] + (b.get('rh', 0) if b.get('r') else 0)
        f = r.get('f')
        if '--stale' in sys.argv and f and area > 300 and b['h'] > 2.5 and abs(b['h'] - (f * 3.2 + .6)) > 6.4 and 'pt' not in b:
            stale.append((round(tx * T + b['p'][0] / 100), round(tz * T + b['p'][1] / 100), b['c'], b.get('n'), f, round(b['h'], 1), round(area)))
        mh = heights_rule.missing_height(b['c'], area, f, r.get('h'), r.get('n'), r.get('osm'), top)
        if not mh: continue
        cnt[mh[1]] += 1
        if area > 600 or r.get('n'): named.append((mh[1], round(mh[0], 1), b['c'], r.get('n'), round(area), r.get('osm'), round(tx * T + b['p'][0] / 100), round(tz * T + b['p'][1] / 100)))
        b['h'] = round(mh[0], 2); b.pop('rh', None); b.pop('ra', None); b['r'] = 0; b['hs'] = mh[1]; changed += 1
    if changed and APPLY:
        h = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode(); h += b' ' * (-len(h) % 4)
        with open(path + '.n', 'wb') as fh: fh.write(gzip.compress(struct.pack('<I', len(h)) + h + body, 8))
        os.replace(path + '.n', path)
print('apply' if APPLY else 'dry run', dict(cnt), 'unmatched records', mismatch)
for x in sorted(named, key=lambda q: -q[4])[:60]: print(x)
if stale:
    print('STALE', len(stale))
    for x in sorted(stale, key=lambda q: -q[6])[:40]: print(x)
