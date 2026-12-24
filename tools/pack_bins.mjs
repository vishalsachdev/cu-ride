// node tools/pack_bins.mjs : writes <file>.pk for the big files that the host sends as they are (Cloudflare Pages does not compress octet-stream): trees, people, the phone copy of people,
// the rider, the bus, the Alma Mater meshes, and the street graph, the ground heights and the far buildings. A .pk is gzip -9; where pack_layouts.mjs knows the columns of a file, they are packed first
// (tools/columns.mjs), and graph.cut and far.cut as records (tools/records.mjs). Every file is checked by the code that reads it in the browser: src/core/deadline.ts assetFetch and src/core/cut.ts.
// vite.config.ts leaves the raw .bin out of dist/ when a .pk sits beside it; the .cut files stay, a damaged .pk ends there. Rerun after pipeline/extract_trees.py, a people rebuild or a change of one of these files (npm run build does).
import { readFileSync, writeFileSync } from 'node:fs'; import { gzipSync, gunzipSync, inflateSync } from 'node:zlib'; import { isDeepStrictEqual } from 'node:util';
import { packColumns } from './columns.mjs'; import { graphRecords, farRecords } from './records.mjs'; import { layoutOf, heights, cars, coarseTrees } from './pack_layouts.mjs'; import { isPacked, restore } from '../src/core/columns.ts'; import { readRecords } from '../src/core/records.ts';
const open = async (pk) => restore(new Uint8Array(gunzipSync(pk)).buffer), plain = (f) => gunzipSync(readFileSync(f)), text = (b) => JSON.parse(b.subarray(4, 4 + b.readUInt32LE(0))).m;
const same = async (pk, raw) => Buffer.from(await open(pk)).equals(raw), sameObjects = async (pk, m) => { const got = await readRecords(await open(pk)); return isDeepStrictEqual(got, m) && JSON.stringify(got) === JSON.stringify(m); }; // the text also proves the order of the keys
async function write(f, size, make, right, columns = true) {
  try { const old = readFileSync(f + '.pk'); if (isPacked(new Uint8Array(gunzipSync(old)).buffer) === columns && await right(old)) return; /* already right: another Node packs the same bytes differently. The scripts in pipeline/ leave a plain gzip: it works, but it is larger */ } catch { /* missing or damaged: write it */ }
  const pk = gzipSync(await make(), { level: 9 }); if (!await right(pk)) throw new Error(f + ' round trip'); writeFileSync(f + '.pk', pk); console.log(f, size, '->', pk.length);
}
for (const f of ['public/models/trees/trees.bin', 'public/models/people/people.bin', 'public/models/people/p/people.bin', 'public/models/rider/rider5.bin', 'public/models/rider/p/rider5.bin', 'public/models/cars/bus.bin', 'public/landmarks/alma_near.bin', 'public/landmarks/alma_mid.bin', 'public/landmarks/alma_far.bin']) {
  const raw = readFileSync(f), layout = f.endsWith('alma_far.bin') ? null : layoutOf(f); // alma_far is 28 kB in another layout
  await write(f, raw.length, () => layout ? packColumns(raw, layout(raw, f)) : raw, (pk) => same(pk, raw), !!layout);
}
{ const f = 'public/models/trees/trees.bin', all = readFileSync(f), raw = coarseTrees(all); await write('public/models/trees/p/trees.bin', all.length, () => packColumns(raw, layoutOf(f)(raw)), (pk) => same(pk, raw)); } // a phone; there is no unpacked copy, without this one it takes trees.bin.pk
{ const f = 'public/models/cars/more.bin', raw = inflateSync(readFileSync(f)); await write(f, readFileSync(f).length, () => packColumns(raw, cars(raw)), (pk) => same(pk, raw)); } // the packed copy holds the inflated file: traffic_models.ts reads both
{ const f = 'public/data/heights.cut', raw = plain(f); await write(f, readFileSync(f).length, () => packColumns(raw, heights(raw)), (pk) => same(pk, raw)); }
for (const [f, records] of [['public/data/graph.cut', graphRecords], ['public/data/far.cut', farRecords]]) { const m = text(plain(f)); await write(f, readFileSync(f).length, () => { const { raw, layout } = records(m); return packColumns(raw, layout); }, (pk) => sameObjects(pk, m)); }
