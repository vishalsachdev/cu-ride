// node tools/hero_pack.mjs [dir=public/landmarks/hero]
// Packs each <slug>.bin into <slug>.hp.bin for plain static hosting (no server compression of .bin files): the 4096-byte header stays as it is, bytes 4096..8191 hold a JSON table
// {"hp":2,"c":[[rawStart,rawEnd,packStart,packEnd],...]} (one chunk per level, exactly the range landmarks_hero.ts asks for), then one gzip blob per level (hp 2: the bytes of a level are laid out by src/landmarks_hero/shuffle.ts before gzip and put back by the loader; 2.6 MB become 1.0 MB for the near level of Altgeld). The loader fetches a level's blob by HTTP range
// and inflates it with DecompressionStream('gzip'). Also sets "pack" on each landmark in index.json. The vite build leaves out every .bin that has a .hp.bin (vite.config.ts).
// The name ends in .bin on purpose: on Cloudflare Pages only files with an extension from its cache list (bin, jpg, png, webp ...) answer a Range request with 206; a .hp answered 200 with the whole file (checked on the live host 12-23).
// Blobs lie far, shadow, mid, near. "early" in index.json is the end of the far blob: the loader fetches bytes 0..early in one request (header, table and the far level, 50 KB) and the other levels only when the rider comes close.
// Rerun after tools/hero/build_index.py (it rewrites index.json). Round trip is verified byte for byte before anything is written.
// Before packing, tools/hero/glass.mjs puts the slot number into every vertex (one draw call per level) and a room behind every window; the .bin stays as it is.
// Halls and doors from tools/hero/extras.json go into index.json (and halls into the glass), whatever a build script writes into its own JSON.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { gzipSync, gunzipSync } from 'node:zlib'; import { openGlass, transform } from './hero/glass.mjs'; import { reshuffle } from '../src/landmarks_hero/shuffle.ts';
const dir = (process.argv[2] ?? 'public/landmarks/hero').replace(/\/$/, ''), HB = 4096; let rawTotal = 0, packTotal = 0; const done = [], earlyOf = {};
const EX = JSON.parse(readFileSync(new URL('./hero/extras.json', import.meta.url), 'utf8')), slotFile = [`${dir}/slots.json`, 'public/landmarks/hero/slots.json'].find(existsSync), slots = JSON.parse(readFileSync(slotFile, 'utf8')).slots;
for (const f of readdirSync(dir).filter((f) => f.endsWith('.bin') && !f.endsWith('.hp.bin'))) {
  const src = readFileSync(`${dir}/${f}`); if (src.toString('latin1', 0, 4) !== 'HERO') throw new Error(f + ': not a hero file');
  const buf = transform(src, slots, EX[f.replace(/\.bin$/, '')]), n = buf.readUInt32LE(8);
  const h = JSON.parse(buf.toString('utf8', 12, 12 + n)), ranges = h.levels.map((l) => { const idxB = l.idx[1] * (l.idx32 ? 4 : 2); return [l.pos[0], l.idx[0] + idxB + ((4 - (idxB % 4)) % 4)]; });
  let off = 2 * HB; const chunks = [], blobs = [], order = ['far', 'shadow', 'mid', 'near'], at = (l) => order.indexOf(l.kind); let early = 0;
  for (const i of h.levels.map((_, i) => i).sort((p, q) => at(h.levels[p]) - at(h.levels[q]))) {
    const [a, b] = ranges[i], rec = h.levels[i], plain = buf.subarray(a, b), enc = Uint8Array.from(plain); reshuffle(enc, a, rec, 1); const back = Uint8Array.from(enc); reshuffle(back, a, rec, -1);
    if (!Buffer.from(back).equals(plain)) throw new Error(f + ': byte layout round trip failed'); const z = gzipSync(enc, { level: 9 }); if (!Buffer.from(gunzipSync(z)).equals(Buffer.from(enc))) throw new Error(f + ': round trip failed');
    chunks.push([a, b, off, off + z.length]); blobs.push(z); off += z.length; if (rec.kind === 'far') early = off;
  }
  chunks.sort((p, q) => p[0] - q[0]); earlyOf[f.replace(/\.bin$/, '')] = early;
  const table = Buffer.alloc(HB, 0x20); table.write(JSON.stringify({ hp: 2, c: chunks })); if (JSON.stringify({ hp: 2, c: chunks }).length > HB) throw new Error('table too long');
  const out = Buffer.concat([buf.subarray(0, HB), table, ...blobs]); writeFileSync(`${dir}/${f.replace(/\.bin$/, '.hp.bin')}`, out); rawTotal += src.length; packTotal += out.length; done.push(f.replace(/\.bin$/, ''));
  console.log(f, src.length, '->', out.length, (100 * out.length / src.length).toFixed(0) + '%');
}
const ip = `${dir}/index.json`, idx = JSON.parse(readFileSync(ip, 'utf8')); for (const l of idx.landmarks) if (done.includes(l.slug) && !l.base && (!l.model || l.model === l.slug + '.bin')) { l.pack = l.slug + '.hp.bin'; l.early = earlyOf[l.slug]; }
for (const l of idx.landmarks) { // doors = the ones listed in extras.json plus every glass front that starts at the floor
  const E = EX[l.slug] ?? {}; if (E.halls) l.halls = E.halls; if (!done.includes(l.slug)) continue; const D = [...(E.doors ?? [])];
  for (const g of openGlass(readFileSync(`${dir}/${l.slug}.bin`), slots, l)) if (!D.some((d) => d[2] * g[2] + d[3] * g[3] > .9 && Math.hypot(d[0] - g[0], d[1] - g[1]) < 1 && d[4] >= g[4] - .3)) D.push(g);
  if (D.length) l.doors = D; else delete l.doors;
}
writeFileSync(ip, JSON.stringify(idx)); console.log('total', rawTotal, '->', packTotal);
