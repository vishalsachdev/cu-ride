// node tools/opening_list.mjs <address of a build> : writes src/core/opening_files.ts, the files a phone asks for before Start when it stands at the usual starting place. Run it again when a system asks for other files at the start.
import { webkit } from 'playwright'; import { writeFileSync } from 'node:fs';
const U = process.argv[2].replace(/\/$/, ''), b = await webkit.launch(), p = await (await b.newContext({ viewport: { width: 440, height: 956 }, screen: { width: 440, height: 956 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })).newPage(), seen = new Map(), images = new Set(); setTimeout(() => { console.log('FAIL time limit'); process.exit(1); }, 60000).unref();
p.on('request', r => { const u = new URL(r.url()).pathname; if (r.resourceType() === 'image') images.add(u); else if (!seen.has(u)) seen.set(u, seen.size); });
await p.goto(U + '/?title=1&noearly=1'); await p.waitForFunction(() => document.getElementById('boot-go')?.disabled === false, null, { timeout: 45000 }); await b.close();
// the original names: the fetch hook picks the phone copy and the packed copy. far.cut.pk keeps its name, only a worker reads it, past the hook. Left out: code, pictures loaded by <img>, tiles and car parks (they belong to a place), landmark models (they load in parts)
const list = [...new Set([...seen.keys()].filter(u => /^\/(data|tex|models|landmarks)\//.test(u) && !/^\/data\/t\/|\/lots\/|\.hp(\.bin)?$/.test(u)).map(u => u.slice(1).replace(/\/p\/(?=[^/]+$)/, '/').replace(/(?<!far\.cut)\.pk$/, '')))];
const tex = list.filter(u => u.startsWith('tex/'));
writeFileSync('src/core/opening_files.ts', `/** Written by tools/opening_list.mjs. Each system asks for its files only when its turn comes; on a phone every such turn costs a round trip, about twelve in a row. main.ts asks for them ahead, in the order of need and a few at a time. A name that is missing or no longer used does no harm. */
export const OPENING: string[] = [
${list.map(u => `  '${u}',`).join('\n')}
];
`); console.log(list.length, 'files,', tex.length, 'textures; pictures by <img>, not in the list:', [...images].filter(u => u.length > 3).length); process.exit(0);
