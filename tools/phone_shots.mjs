// node tools/phone_shots.mjs <build dir> <out prefix> [phone=1|0] "name|cam=x,y,z,tx,ty,tz" ...   (y above ground; world metres, +z south)
// Pictures as a phone gives them: 390x844, touch, dpr 2, the page served by the same kind of host as tools/phone.mjs (Cache-Control, Range for bin/jpg/png/webp). No slow-down: for the picture, not for time.
// Files go to shots/<prefix>_<name>.jpg. Waits until the landmarks near the camera are drawn.
import { mkdirSync as mkd, rmSync, writeFileSync, readFileSync as rf } from 'node:fs'; import { tmpdir } from 'node:os'; import { createServer } from 'node:http'; import { gzipSync } from 'node:zlib'; import { existsSync, readFileSync, statSync, mkdirSync } from 'node:fs'; import { join, resolve, extname } from 'node:path'; import { chromium } from 'playwright'; import { EXE } from './lib.mjs';
// the same lock as tools/phone.mjs: one heavy browser job at a time on this machine, so the timing rows of the others stay true
const lock = join(tmpdir(), 'cu-ride-phone-lock'); let held = false; process.on('exit', () => { if (held) rmSync(lock, { recursive: true, force: true }); }); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
while (!held) { try { mkd(lock); writeFileSync(join(lock, 'pid'), String(process.pid)); held = true; } catch { let pid = 0; try { pid = +rf(join(lock, 'pid'), 'utf8'); process.kill(pid, 0); } catch (e) { if (pid && e.code === 'ESRCH') rmSync(lock, { recursive: true, force: true }); } await new Promise((r) => setTimeout(r, 500)); } }
const [d, prefix, ph, ...shots] = process.argv.slice(2), dir = resolve(d); mkdirSync('shots', { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }, RANGE = ['.bin', '.jpg', '.png', '.webp'];
const srv = createServer((q, s) => { const f0 = join(dir, decodeURIComponent(q.url.split('?')[0])), f = f0.endsWith('/') ? f0 + 'index.html' : f0; if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) { s.writeHead(404); return s.end(); } const x = extname(f), h = { 'Content-Type': mime[x] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }; let b = readFileSync(f), code = 200; const m = /^bytes=(\d*)-(\d*)$/.exec(q.headers.range ?? ''); if (m && RANGE.includes(x)) { const a = m[1] ? +m[1] : b.length - +m[2], e = Math.min(b.length - 1, m[1] && m[2] ? +m[2] : b.length - 1); h['Content-Range'] = `bytes ${a}-${e}/${b.length}`; b = b.subarray(a, e + 1); code = 206; } if (['.html', '.js', '.css', '.json'].includes(x)) { b = gzipSync(b); h['Content-Encoding'] = 'gzip'; } s.writeHead(code, h); s.end(b); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch({ executablePath: EXE, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const sh of shots) {
  const [name, camS] = sh.split('|'), cam = camS?.replace(/^cam=/, '').split(',').map(Number); const cx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), page = await cx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  const [x, , z, tx, , tz] = cam ?? [0, 0, 0, 0, 0, 0], near = cam ? `&x=${Math.round(x)}&z=${Math.round(z)}` : '';
  await page.goto(`${base}?phone=${ph}${near}`, { waitUntil: 'commit' }); await page.waitForFunction(() => window.CU?.ready, null, { timeout: 90000, polling: 200 }).catch(() => errors.push('NOT READY'));
  if (cam) await page.evaluate((c) => { const [x, y, z, a, b, d] = c, C = window.CU, g = C.ctx.heights.at(x, z), k = C.ctx.render; C.ctx.render = (t) => { C.camera.position.set(x, g + y, z); C.camera.lookAt(a, C.ctx.heights.at(a, d) + b, d); C.camera.updateMatrixWorld(); k(t); }; }, cam);
  // the landmarks within 700 m of the camera: wait until none is waiting for its level, then a little for the fade
  await page.waitForFunction(() => (window.CU.ctx.heroPending ?? 0) === 0, null, { timeout: 40000, polling: 300 }).catch(() => errors.push('hero pending'));
  await page.waitForTimeout(6000); const s = await page.evaluate(() => ({ tris: CU.stats.tris, calls: CU.stats.calls, phone: new URLSearchParams(location.search).get('phone') }));
  await page.screenshot({ path: `shots/${prefix}_${name}.jpg`, type: 'jpeg', quality: 88 }); console.log(name, JSON.stringify(s), errors.slice(0, 2).join(' | ')); await cx.close();
}
await b.close(); srv.close(); process.exit(0);
