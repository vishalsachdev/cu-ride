// Robot cyclists: trap finder. Examples:
//   node tools/robot.mjs --riders 3 --seconds 40            rendered, 3 browsers, regions with the least coverage, modes rotate
//   node tools/robot.mjs --fast --riders 3 --seconds 900    no rendering, accelerated clock (about 20x), many kilometres
//   node tools/robot.mjs --start -1092,-500 --mode wild     one rider at a place
// Options: --riders N  --seconds S (simulated)  --fast  --mode street|lanes|campus|alley|wild  --start x,z  --deadline S (wall, default 85)  --ready S (wait for the page, default 60)  --seed N  --q low|medium|high  --view first|chase  --tag name
// Always writes shots/robot.json (partial results every 2 s) and merges shots/coverage.json + shots/coverage.svg. Hard timeouts everywhere.
import { open, BASE } from './lib.mjs'; import { mkdirSync, writeFileSync } from 'node:fs';
import { loadGraph, loadCov, mergeCov, coverageReport, pickRegions, pickStart, REGIONS, safe, writeSvg, COV } from './robot_plan.mjs';
mkdirSync('shots', { recursive: true });
const A = process.argv.slice(2), arg = (k, d) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1] === undefined || A[i + 1].startsWith('--') ? true : A[i + 1]; };
const fast = !!arg('fast', false), n = +arg('riders', 3), seconds = +arg('seconds', fast ? 3000 : 40), deadline = +arg('deadline', fast ? 95 : 85) * 1000, seed0 = +arg('seed', Date.now() % 1000), tag = String(arg('tag', fast ? 'fast' : 'run')), view = arg('view', ''), qual = String(arg('q', fast ? 'low' : 'medium'));
const t0 = Date.now(), g = loadGraph(), cov = loadCov(), MODES = ['street', 'lanes', 'campus', 'wild', 'alley'], forced = arg('mode', ''), start = arg('start', '');
const regs = start ? [{ id: 'custom', x: +start.split(',')[0], z: +start.split(',')[1], r: 1, modes: MODES }] : pickRegions(g, cov, n, +arg('skip', 0));
const plan = Array.from({ length: n }, (_, i) => { const r = regs[i % regs.length], modes = r.modes, mode = forced || modes[(i + seed0) % modes.length], [x, z] = start ? [r.x, r.z] : pickStart(g, cov, r, seed0 + i); return { i, region: r.id, mode, x, z, seed: 11 + (seed0 + i) * 97, label: `${tag}${i}-${r.id}-${mode}` }; });
const out = { when: new Date().toISOString(), fast, seconds, partial: true, riders: [], coverage: null }, state = plan.map((p) => ({ ...p, errors: [], live: null, status: 'queued', shots: [] }));
const save = () => { out.riders = state.map((s) => ({ rider: s.i, region: s.region, mode: s.mode, start: [Math.round(s.x), Math.round(s.z)], status: s.status, errors: [...new Set(s.errors)].slice(0, 6), ...(s.live ? summary(s.live) : {}), shots: s.shots })); writeFileSync('shots/robot.json', JSON.stringify(out, null, 1)); };
const summary = (l) => ({ simSeconds: Math.round(l.seconds), wallSeconds: l.wallSeconds, km: l.km, edges: l.edges, bumps: l.bumps, recovers: l.recovers, tiles: l.tiles, frames: l.frames, drawCalls: l.calls, triangles: l.tris, hitches: l.hitches.sort((a, b) => b.ms - a.ms).slice(0, 8), findings: l.findings.sort((a, b) => b.sev - a.sev || b.n - a.n).slice(0, 40) });
process.on('SIGTERM', () => { save(); process.exit(1); });
const done = new Set();
await Promise.all(state.map(async (s) => {
  let b = null;
  try {
    s.status = 'opening'; const o = await safe(open(`x=${Math.round(s.x)}&z=${Math.round(s.z)}&q=${qual}${fast ? '&only=buildings,trees,bikeinfra,landmarks_core,landmarks_venues,props,structures&r=1' : ''}`, { w: 960, h: 540, timeout: +arg('ready', 60) * 1000 }), 240000, 'open', null);
    if (!o || o.error) { s.status = 'open failed'; s.errors.push(String(o?.error)); return; } b = o.browser; const page = o.page; o.errors.forEach((e) => s.errors.push(e)); page.on('console', (m) => { if (m.type() === 'error') s.errors.push(m.text().slice(0, 300)); });
    await page.addStyleTag({ content: '#boot{display:none!important}' }).catch(() => {}); // fast mode has no hud system, so the title card would sit in every screenshot
    s.status = 'riding'; s.t0 = Date.now(); // the deadline counts from here: waiting for a free browser slot does not use it up
    const opt = { seconds, seed: s.seed, x: s.x, z: s.z, mode: s.mode, fast, label: s.label, view: view || (s.i % 2 ? 'first' : 'chase') };
    await safe(page.evaluate((o) => { window.__job = window.CU.robot(o).catch((e) => { window.__robErr = String(e && e.stack || e); }); }, opt), 8000, 'start');
    while (Date.now() - s.t0 < deadline) {
      await new Promise((r) => setTimeout(r, 2000)); const l = await safe(page.evaluate(() => ({ ...window.__rob, err: window.__robErr })), 6000, 'poll', null);
      if (l && !l.error && l.findings) { s.live = l; if (l.err) s.errors.push('ROBOT ' + l.err); save(); if (l.done) break; } else if (!l) s.errors.push('poll timeout');
    }
    s.status = s.live?.done ? 'done' : 'deadline'; save();
    // screenshots of the worst findings (up to 5), rider placed there with the same heading
    const worst = (s.live?.findings ?? []).sort((a, b) => b.sev - a.sev || b.n - a.n).slice(0, 5);
    if (fast && worst.length) { // the fast page runs without sky, hud or rendering: load the full scene once at the first finding for the pictures
      const f0 = worst[0]; await safe(page.goto(`${BASE}?x=${f0.x}&z=${f0.z}&a=${f0.deg}&q=medium`), 30000, 'reload'); await safe(page.waitForFunction(() => window.CU?.ready, null, { timeout: 40000, polling: 300 }), 45000, 'ready'); await page.waitForTimeout(1500).catch(() => {});
    }
    for (const [k, f] of worst.entries()) { if (Date.now() - s.t0 > deadline + 25000) break; const file = `shots/robot_${s.label}_${k}.jpg`; await safe(page.evaluate(([x, z, d]) => window.CU.goto(x, z, d), [f.x, f.z, f.deg]), 4000, 'goto'); await page.waitForTimeout(fast ? 2500 : 1100).catch(() => {}); const ok = await safe(page.screenshot({ path: file, type: 'jpeg', quality: 80 }), 8000, 'shot'); if (!ok?.error) { f.shot = file; s.shots.push({ type: f.type, x: f.x, z: f.z, file }); } }
  } catch (e) { s.errors.push('FATAL ' + e.message); s.status = 'error'; } finally { save(); if (b) await safe(b.close(), 5000, 'close'); if (b) try { b.process()?.kill('SIGKILL'); } catch {} }
}));
// coverage: merge what every rider saw
for (const s of state) if (s.live) mergeCov(cov, s.live.cells ?? {}, s.mode); writeFileSync(COV, JSON.stringify(cov)); writeSvg(g, cov, 'shots/coverage.svg');
out.coverage = coverageReport(g, cov); out.partial = false; save();
// findings file in the shape the specialists need: one line per finding, owner first
const all = state.flatMap((s) => (s.live?.findings ?? []).map((f) => ({ owner: f.owner, type: f.type, sev: f.sev, x: f.x, z: f.z, deg: f.deg, n: f.n, detail: f.detail, shot: f.shot ?? null, rider: s.label })));
all.sort((a, b) => b.sev - a.sev); writeFileSync('shots/robot_findings.json', JSON.stringify(all, null, 1));
for (const r of out.riders) console.log(JSON.stringify({ rider: r.rider, region: r.region, mode: r.mode, status: r.status, simSeconds: r.simSeconds, wallSeconds: r.wallSeconds, km: r.km, tiles: r.tiles, frames: r.frames, errors: r.errors?.length, findings: r.findings?.length, topHitches: (r.hitches ?? []).slice(0, 2) }));
const by = {}; for (const f of all) by[f.type] = (by[f.type] ?? 0) + 1; console.log('findings by type', JSON.stringify(by)); console.log('coverage ALL', JSON.stringify(out.coverage.ALL), '-> shots/robot.json shots/robot_findings.json shots/coverage.svg');
process.exit(0);
