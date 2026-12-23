// How long the landmarks beside the rider take. node tools/hero_wait.mjs "x=..&z=.."  prints pending count over time, and network time per file
import { chromium } from 'playwright'; import { BASE, EXE } from './lib.mjs';
const b = await chromium.launch({ executablePath: EXE, args: ['--headless=new', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'] }), p = await b.newPage({ viewport: { width: 1600, height: 900 } }), t = Date.now(), log = [];
p.on('response', (r) => /\.hp/.test(r.url()) && log.push([Date.now() - t, r.url().split('/').pop(), r.request().headers().range?.slice(6)]));
await p.goto(BASE + '?raw=1&hud=0&' + (process.argv[2] ?? 'x=120&z=250'), { waitUntil: 'commit' }); let last = ''; let zero = 0;
while (Date.now() - t < 25000) { const s = await p.evaluate(() => window.CU ? CU.ctx.heroPending + ' tiles ' + CU.world.ready + '/' + CU.world.pending + ' frames ' + CU.stats.frames : 'no app').catch(() => 'x'); const k = s.split(' ')[0]; if (k !== last) { console.log(Date.now() - t, s); last = k; } if (k === '0' && ++zero > 25) break; await p.waitForTimeout(100); }
console.log(log.length, 'ranges, first', log[0]?.[0], 'last', log.at(-1)?.[0]); console.log(log.map((l) => l.join(' ')).join(' | ').slice(0, 1800)); await b.close();
