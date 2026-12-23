// Run in either tree. The export also calls checkTree on its finished copy.
import { lstatSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const limit = 25_000_000;
export function files(root, skip = new Set(), dir = '') {
  const list = [];
  for (const entry of readdirSync(join(root, dir), {withFileTypes:true})) {
    const name = dir ? dir + '/' + entry.name : entry.name;
    if (skip.has(name)) continue;
    if (entry.isDirectory()) list.push(...files(root, skip, name));
    else if (entry.isFile()) list.push(name);
    else throw Error('Link or special file refused at ' + name);
  }
  return list.sort();
}

export function checkTree(root, scan = () => {}) {
  const names = files(root, new Set(['.git','node_modules','dist']));
  const read = f => readFileSync(join(root, f));
  const { assets, credits } = JSON.parse(read('tools/asset-credits.json'));
  const text = read('CREDITS.md').toString();
  for (const [id, terms] of Object.entries(credits)) {
    if (!Array.isArray(terms) || !terms.length || !terms.every(t => t && text.includes(t)))
      throw Error('Missing CREDITS.md entry for ' + id);
  }
  const manifests = new Set(names.filter(n => /^src\/layers\/[a-z][a-z0-9_-]*\/layer\.json$/.test(n)));
  for (const path of manifests) {
    const layer = JSON.parse(read(path));
    if (!layer.author?.trim() || !layer.licence?.trim() || !Array.isArray(layer.sources) ||
        path !== 'src/layers/'+layer.id+'/layer.json' || layer.default !== false)
      throw Error('Check layer details at ' + path);
  }
  const pending = new Set(Object.keys(assets));
  if (!pending.size) throw Error('Empty asset list');
  let tiles = 0;
  for (const name of names) {
    if (lstatSync(join(root, name)).size > limit) throw Error('Over 25 MB at ' + name);
    const b = read(name);
    scan(name, b);
    if (pending.delete(name)) {
      const [id, hash] = assets[name];
      if (!Object.hasOwn(credits, id) || digest(b) !== hash)
        throw Error('Asset needs a new credit review at ' + name);
    } else if (name.startsWith('public/') ||
       !/\.(ts|mjs|js|py|md|html|css|yml)$/.test(name) &&
       !manifests.has(name) && !['LICENSE','LICENSE-APACHE-2.0.txt','.gitignore','.npmrc','package.json','package-lock.json','tsconfig.json','tools/asset-credits.json'].includes(name)) {
      throw Error('No asset credit for ' + name);
    }
    if (name.endsWith('.cut')) {
      const raw = gunzipSync(b, {maxOutputLength:128_000_000});
      const n = raw.readUInt32LE();
      const {a,m} = JSON.parse(raw.subarray(4,4+n));
      for (const [type, offset, count] of Object.values(a)) {
        const size = {u1:1,u2:2,u4:4,i2:2,i4:4,f4:4}[type];
        if (!size || !Number.isInteger(offset) || !Number.isInteger(count) ||
            offset < 0 || count < 0 || 4+n+offset+size*count > raw.length)
          throw Error('Bad array in ' + name);
      }
      if (name.startsWith('public/data/t/')) {
        if (name !== 'public/data/t/' + m.x + '_' + m.z + '.cut') throw Error('Wrong tile address ' + name);
        tiles++;
      }
    }
  }
  if (pending.size) throw Error('Missing asset ' + [...pending][0]);
  const city = JSON.parse(read('public/data/index.json'));
  if (tiles !== (city.x1-city.x0)*(city.z1-city.z0)) throw Error('Incomplete tile grid');
  const { landmarks } = JSON.parse(read('public/landmarks/hero/index.json'));
  for (const model of landmarks) {
    if (model.base || model.pack !== model.slug+'.hp.bin' || !Object.hasOwn(assets,'public/landmarks/hero/'+model.pack))
      throw Error('Unknown landmark source for ' + model.slug);
  }
  console.log('Checked', names.length, 'files for size,', Object.keys(assets).length,
    'assets for credits and changes,', tiles, 'tiles and', landmarks.length, 'landmarks');
  return names;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  if (existsSync(join(root, 'tools/export_allow.json'))) {
    import('./export_public.mjs').then(({prepare}) => prepare(true));
  } else checkTree(root);
}
