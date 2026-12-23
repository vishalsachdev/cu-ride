// How long until Start can be pressed, and what is still missing then. node tools/start_time.mjs ["extra params"]; three fresh browsers, one after another.
import { chromium } from 'playwright'; import { BASE, EXE } from './lib.mjs';
for (let i = 0; i < 3; i++) {
  const b = await chromium.launch({ executablePath: EXE, args: ['--headless=new', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'] }), p = await b.newPage({ viewport: { width: 1600, height: 900 } }), t = Date.now();
  await p.goto(BASE + '?title=1&' + (process.argv[2] ?? ''), { waitUntil: 'commit' }); await p.waitForFunction(() => window.__boot?.error || (document.querySelector('#boot-go') && !document.querySelector('#boot-go').disabled), null, { timeout: 40000, polling: 50 });
  console.log(JSON.stringify({ startMs: Date.now() - t, pending: await p.evaluate(() => window.CU?.ctx.heroPending), error: await p.evaluate(() => window.__boot.error) })); await b.close();
}
