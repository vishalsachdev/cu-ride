"""Rebuild public/landmarks/hero/index.json from every <slug>.json in the folder (everything except slots.json and index.json). Deterministic: sorted by slug,
so two modellers regenerating it get the same file. Run after adding or editing a landmark JSON:  python3 tools/hero/build_index.py"""
import json, os, glob, sys
D = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'public', 'landmarks', 'hero')
items = []; WALLS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wall_lines.json')))      # walls beyond the collision outline: wall_lines.py
for f in sorted(glob.glob(os.path.join(D, '*.json'))):
    slug = os.path.basename(f)[:-5]
    if slug in ('index', 'slots'): continue
    try: d = json.load(open(f))
    except Exception as e: print('skip', slug, e); continue
    if not os.path.exists(os.path.join(D, d.get('model', slug + '.bin'))): print('warning:', slug, 'has no', d.get('model', slug + '.bin'), '(listed anyway, will not load)', file=sys.stderr)
    if slug in WALLS: d['collideLines'] = (d.get('collideLines') or []) + WALLS[slug]
    d['slug'] = slug; items.append(d)
json.dump({'v': 1, 'landmarks': items}, open(os.path.join(D, 'index.json'), 'w'), separators=(',', ':'), sort_keys=True)
print(f'index.json: {len(items)} landmarks', [i['slug'] for i in items])
