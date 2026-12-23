// node tools/hero_pack.mjs [dir=public/landmarks/hero]
// Packs each <slug>.bin into <slug>.hp for plain static hosting (no server compression of .bin files): the 4096-byte header stays as it is, bytes 4096..8191 hold a JSON table
// {"hp":1,"c":[[rawStart,rawEnd,packStart,packEnd],...]} (one chunk per level, exactly the range landmarks_hero.ts asks for), then one gzip blob per level. The loader fetches a level's blob by HTTP range
// and inflates it with DecompressionStream('gzip'). Also sets "pack" on each landmark in index.json. The vite build leaves out every .bin that has a .hp (vite.config.ts).
// Rerun after tools/hero/build_index.py (it rewrites index.json). Round trip is verified byte for byte before anything is written.
// Before packing, tools/hero/glass.mjs puts the slot number into every vertex (one draw call per level) and a room behind every window; the .bin stays as it is.
// Halls and doors from tools/hero/extras.json go into index.json (and halls into the glass), whatever a build script writes into its own JSON.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { gzipSync, gunzipSync } from 'node:zlib'; import { openGlass, transform } from './hero/glass.mjs';
const dir = (process.argv[2] ?? 'public/landmarks/hero').replace(/\/$/, ''), HB = 4096; let rawTotal = 0, packTotal = 0; const done = [];
const EX = JSON.parse(readFileSync(new URL('./hero/extras.json', import.meta.url), 'utf8')), slotFile = [`${dir}/slots.json`, 'public/landmarks/hero/slots.json'].find(existsSync), slots = JSON.parse(readFileSync(slotFile, 'utf8')).slots;
for (const f of readdirSync(dir).filter((f) => f.endsWith('.bin'))) {
  const src = readFileSync(`${dir}/${f}`); if (src.toString('latin1', 0, 4) !== 'HERO') throw new Error(f + ': not a hero file');
  const buf = transform(src, slots, EX[f.replace(/\.bin$/, '')]), n = buf.readUInt32LE(8);
  const h = JSON.parse(buf.toString('utf8', 12, 12 + n)), ranges = h.levels.map((l) => { const idxB = l.idx[1] * (l.idx32 ? 4 : 2); return [l.pos[0], l.idx[0] + idxB + ((4 - (idxB % 4)) % 4)]; });
  let off = 2 * HB; const chunks = [], blobs = [];
  for (const [a, b] of ranges) { const z = gzipSync(buf.subarray(a, b), { level: 9 }); if (!gunzipSync(z).equals(buf.subarray(a, b))) throw new Error(f + ': round trip failed'); chunks.push([a, b, off, off + z.length]); blobs.push(z); off += z.length; }
  const table = Buffer.alloc(HB, 0x20); table.write(JSON.stringify({ hp: 1, c: chunks })); if (JSON.stringify({ hp: 1, c: chunks }).length > HB) throw new Error('table too long');
  const out = Buffer.concat([buf.subarray(0, HB), table, ...blobs]); writeFileSync(`${dir}/${f.replace(/\.bin$/, '.hp')}`, out); rawTotal += src.length; packTotal += out.length; done.push(f.replace(/\.bin$/, ''));
  console.log(f, src.length, '->', out.length, (100 * out.length / src.length).toFixed(0) + '%');
}
const ip = `${dir}/index.json`, idx = JSON.parse(readFileSync(ip, 'utf8')); for (const l of idx.landmarks) if (done.includes(l.slug) && !l.base && (!l.model || l.model === l.slug + '.bin')) l.pack = l.slug + '.hp';
for (const l of idx.landmarks) { // doors = the ones listed in extras.json plus every glass front that starts at the floor
  const E = EX[l.slug] ?? {}; if (E.halls) l.halls = E.halls; if (!done.includes(l.slug)) continue; const D = [...(E.doors ?? [])];
  for (const g of openGlass(readFileSync(`${dir}/${l.slug}.bin`), slots, l)) if (!D.some((d) => d[2] * g[2] + d[3] * g[3] > .9 && Math.hypot(d[0] - g[0], d[1] - g[1]) < 1 && d[4] >= g[4] - .3)) D.push(g);
  if (D.length) l.doors = D; else delete l.doors;
}
writeFileSync(ip, JSON.stringify(idx)); console.log('total', rawTotal, '->', packTotal);
