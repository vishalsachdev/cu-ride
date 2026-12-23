// node tools/perf.mjs [seconds=40] [--q high] [--w 1600 --h 900] [--tag name]
// Fixed scenic loop (robot mode "route"): Altgeld, Main Quad, Foellinger, Armory, Krannert, back through Green St. Same path every run.
// Reports load time, frame p50/p95/p99/max, draw calls, triangles, GPU memory estimate, per-system CPU, hitches with the system that caused them.
// Writes shots/perf.json (and appends one line to shots/perf_history.jsonl). Frame times depend on how many other browsers use the GPU; the result says how many were running.
import { open } from './lib.mjs'; import { writeFileSync, appendFileSync, mkdirSync } from 'node:fs'; import { execSync } from 'node:child_process'; import { safe } from './robot_plan.mjs';
mkdirSync('shots', { recursive: true });
const A = process.argv.slice(2), arg = (k, d) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1]; }, seconds = +(A.find((a) => /^\d+$/.test(a)) ?? 40), q = arg('q', 'high'), W = +arg('w', 1600), H = +arg('h', 900), tag = arg('tag', '');
const LOOP = [[1, 59], [101, 140], [101, 256], [101, 433], [-60, 560], [-14, 300], [20, 100], [1, 59]];
const other = () => { try { return +execSync('pgrep -f "Google Chrome for Testing" | wc -l').toString().trim(); } catch { return -1; } };
const tOpen = Date.now(), o = await safe(open(`x=1&z=59&a=90&q=${q}`, { w: W, h: H, timeout: 90000 }), 300000, 'open', null);
if (!o) { console.log(JSON.stringify({ error: 'open timed out' })); process.exit(1); }
const { browser, page, errors, loadMs } = o, concurrent = other();
const result = { when: new Date().toISOString(), quality: q, viewport: [W, H], loadMs, openWaitMs: Date.now() - tOpen - loadMs, chromeProcesses: concurrent, partial: true };
const save = () => writeFileSync('shots/perf.json', JSON.stringify(result, null, 1));
try {
  await safe(page.evaluate((o) => { window.__job = window.CU.robot(o).catch((e) => { window.__robErr = String(e && e.stack || e); }); }, { seconds, seed: 5, x: 1, z: 59, mode: 'route', route: LOOP, view: 'chase', label: 'perf', noPixels: true }), 8000, 'start');
  const t0 = Date.now(); let l = null;
  while (Date.now() - t0 < seconds * 1000 * 3 + 30000) { await new Promise((r) => setTimeout(r, 2000)); const n = await safe(page.evaluate(() => ({ ...window.__rob, err: window.__robErr })), 6000, 'poll', null); if (n && !n.error && n.findings) { l = n; result.live = { seconds: Math.round(n.seconds), frames: n.frames.n }; if (n.done) break; } }
  if (l) Object.assign(result, { simSeconds: Math.round(l.seconds), km: l.km, frames: l.frames, drawCalls: l.calls, triangles: l.tris, cpuPerSystemMs: Object.fromEntries(Object.entries(l.cost).sort((a, b) => b[1].mean - a[1].mean)), hitches: l.hitches.sort((a, b) => b.ms - a.ms).slice(0, 8), findings: l.findings.filter((f) => /tile|camera|black|white|flat|nan/.test(f.type)).slice(0, 10) });
  result.gpu = await safe(page.evaluate(() => window.CU.robot({ cmd: 'gpu' })), 15000, 'gpu'); result.errors = [...new Set(errors)].slice(0, 8);
  // budget check against the targets in the brief
  const f = result.frames; result.verdict = f ? { frameP50Under12: f.p50 < 12, calls700: result.drawCalls.mean < 700, tris4M: result.triangles.mean < 4e6, noFrameOver30: f.over33 === 0, systemsOver0_5ms: Object.entries(result.cpuPerSystemMs).filter(([, v]) => v.mean > 0.5).map(([k, v]) => `${k} ${v.mean}`) } : 'no data';
  result.partial = false;
} catch (e) { result.error = e.message; } finally { save(); try { appendFileSync('shots/perf_history.jsonl', JSON.stringify({ when: result.when, tag, q, loadMs, p50: result.frames?.p50, p95: result.frames?.p95, p99: result.frames?.p99, calls: result.drawCalls?.mean, tris: result.triangles?.mean, gpuMB: result.gpu ? result.gpu.geometryMB + result.gpu.textureMB : null, chrome: concurrent }) + '\n'); } catch {} await safe(browser.close(), 5000, 'close'); }
console.log(JSON.stringify(result, null, 1)); process.exit(0);
