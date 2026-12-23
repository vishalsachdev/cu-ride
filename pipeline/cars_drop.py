"""Takes car bodies out of public/models/cars/cars.bin: the header entry and the mesh bytes. The wheels and the other bodies stay byte for byte.
Used on 2026-12-22 for three bodies whose source pages are gone (internal/rights-evidence.md); own models in more.bin (pipeline/cars_make.py) stand in.
Run: python3 pipeline/cars_drop.py "compact sedan" minivan pickup"""
import json, struct, sys, zlib, os
F = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public/models/cars/cars.bin'); raw = zlib.decompress(open(F, 'rb').read()); h = struct.unpack('<I', raw[:4])[0]; m = json.loads(raw[4:4 + h]); base = 4 + h + (-(4 + h)) % 4; body = raw[base:]
drop = set(sys.argv[1:]); assert drop <= {t['id'] for t in m['types']}, 'unknown body: ' + str(drop - {t['id'] for t in m['types']}); recs = list(m['wheels'])
for t in m['types']: recs += t['lods'] + [t[k] for k in ('glass', 'lamps') if t.get(k)]
ends = sorted({r['o'] for r in recs}) + [len(body)]; size = {o: ends[i + 1] - o for i, o in enumerate(ends[:-1])}
m['types'] = [t for t in m['types'] if t['id'] not in drop]; keep = list(m['wheels']); out = bytearray()
for t in m['types']: keep += t['lods'] + [t[k] for k in ('glass', 'lamps') if t.get(k)]
for r in keep: o = r['o']; r['o'] = len(out); out += body[o:o + size[o]]; out += b'\0' * (-len(out) % 4)
j = json.dumps(m, separators=(',', ':')).encode(); j += b' ' * (-(4 + len(j)) % 4); z = zlib.compress(struct.pack('<I', len(j)) + j + bytes(out), 9)
open(F + '.tmp', 'wb').write(z); os.replace(F + '.tmp', F); print('left:', [t['id'] for t in m['types']], len(z), 'bytes, meshes', len(body), '->', len(out))
