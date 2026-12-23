// node tools/feel_ride.mjs film <scene>[,<scene>...] [tag]   contact sheet at 10 pictures a second: shots/feelr_<tag>_<scene>.jpg
// node tools/feel_ride.mjs measure [tag]                      numbers with limits; exit 1 when one is out of its band (shots/feelr_<tag>.json)
// node tools/feel_ride.mjs robot [tag]                        robot cyclist without drawing at 4 places, 900 s each, fixed seeds: stuck, wedged, camera in a wall per 10 km; exit 1 over the limits. Alarm for gross failures only: runs with one seed differ by a factor of 2 (new bike 2.4-6.6 stuck, 16-56 bumps; old bike 4.2-7.2, 31-47), so it does not tell the two bikes apart; `measure` does. SEED=n, OLD=1 = the bike before this work
// The game clock is stepped by hand (60 Hz), so nothing depends on how busy the machine is. Steering goes through the same ramp as the keyboard (src/core/input.ts steerRise/steerFall).
import { open, BASE } from './lib.mjs'; import { mkdirSync, writeFileSync, rmSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; mkdirSync('shots', { recursive: true });
const what = process.argv[2] ?? 'measure', tag = process.argv[4] ?? process.argv[3] ?? 'run', extra = process.env.EXTRA ?? '';
const FLAT = [-1284, -25, 0]; // a straight, level, dry street
// each scene: start x,z,heading(deg), speed m/s, seconds, camera (chase, side, front, first), keys(t) -> {w,s,a,d,shift,hop}
export const SCENES = {
  start: { at: FLAT, v: 0, s: 3, cam: 'side', k: (t) => ({ w: t > 0.3 }) },
  startc: { at: FLAT, v: 0, s: 3, cam: 'chase', k: (t) => ({ w: t > 0.3 }) },
  sprint: { at: FLAT, v: 5, s: 3, cam: 'chase', k: () => ({ w: 1, shift: 1 }) },
  sprints: { at: FLAT, v: 5, s: 2, cam: 'side', k: () => ({ w: 1, shift: 1 }) },
  bend: { at: FLAT, v: 6, s: 3, cam: 'chase', k: (t) => ({ w: 1, d: t > 0.3 && t < 1.2, a: t > 1.6 && t < 2.6 }) },
  bendf: { at: FLAT, v: 6, s: 2, cam: 'front', k: (t) => ({ w: 1, d: t > 0.3 && t < 1.3 }) },
  stop: { at: FLAT, v: 7, s: 3, cam: 'side', k: (t) => ({ s: t > 0.3 && t < 2.2 }) },
  skid: { at: FLAT, v: 7, s: 2.4, cam: 'chase', k: (t) => ({ s: t > 0.3 && t < 2 }) },
  walk: { at: FLAT, v: 1.2, s: 3, cam: 'chase', k: (t) => ({ w: t % 0.9 < 0.16 }) },
  hop: { at: FLAT, v: 5, s: 1.6, cam: 'side', k: (t) => ({ w: 1, hop: Math.abs(t - 0.3) < 0.02 }) },
  first: { at: FLAT, v: 5, s: 3, cam: 'first', k: (t) => ({ w: t < 1.6, d: t > 0.3 && t < 1, a: t > 1.1 && t < 1.7, s: t > 2 }) },
  grab: { at: FLAT, v: 6, s: 1.2, cam: 'first', k: (t) => ({ w: t < 0.35, s: t > 0.4 }) },
  corner: { at: [72.7, 52, 180], v: 5, s: 3, cam: 'chase', k: (t) => ({ w: 1, d: t > 1.35 && t < 2.35 }) },
  crash: { at: [73.5, 52, 180], v: 6, s: 4, cam: 'side', k: (t) => ({ w: t < 2.4 || t > 3, d: t > 3 }) },
  crashc: { at: [73.5, 52, 180], v: 6, s: 4, cam: 'chase', k: (t) => ({ w: t < 2.4 || t > 3, d: t > 3 }) },
};
const { browser, page, errors } = await open(what === 'robot' ? 'x=74&z=52&q=low&only=buildings,trees,bikeinfra,landmarks_core,landmarks_venues,props,structures&r=1' : `x=${FLAT[0]}&z=${FLAT[1]}&a=0&h=${process.env.H ?? 14}&hud=0&dyn=0&q=high${what === 'measure' ? '&off=traffic,people' /* the place is a live junction: a car in the 27 m circle is not the bike's fault */ : ''}${extra}`, { w: +(process.env.W ?? 800), h: +(process.env.W ?? 800) * 0.5625, before: async (p) => { await p.routeWebSocket(/./, () => {}); /* no live reload while others save */
  if (process.env.OLD) await p.route(/\/src\/systems\/bike\.ts/, async (r) => r.fulfill({ response: await r.fetch({ url: BASE + 'internal/feel_old/systems/bike.ts' }) })); /* OLD=1: the bike before this work, as the control */ } }); await page.waitForTimeout(3000);
if (errors.length) console.log('early', errors.slice(0, 2));
if (what === 'robot') {
  const sum = { km: 0, bumps: 0, by: {}, list: [] }; for (const [i, [x, z, mode]] of [[73, 52, 'campus'], [-240, -47, 'street'], [1750, -250, 'campus'], [-1000, -300, 'wild']].entries()) {
    await page.evaluate((o) => { window.__rob = null; window.__err = ''; window.CU.robot(o).catch((e) => { window.__err = String(e); }); }, { seconds: 900, seed: 7 + i + 10 * +(process.env.SEED ?? 0), x, z, mode, fast: true, label: 'feel' + i, view: 'chase' });
    const t = Date.now(); let l; do { await page.waitForTimeout(1000); l = await page.evaluate(() => window.__err ? { done: 1, findings: [], km: 0, err: window.__err } : window.__rob && { done: window.__rob.done, findings: window.__rob.findings, km: window.__rob.km, bumps: window.__rob.bumps }); } while (!l?.done && Date.now() - t < 120000);
    console.log(mode, x, z, 'km', l?.km, 'bumps', l?.bumps, l?.err ?? '', JSON.stringify((l?.findings ?? []).map((f) => [f.type, f.x, f.z, f.n, /stuck|wedged/.test(f.type) ? f.detail.slice(-70) : '']))); sum.km += l?.km ?? 0; sum.bumps += l?.bumps ?? 0; for (const f of l?.findings ?? []) sum.by[f.type] = (sum.by[f.type] ?? 0) + (f.n ?? 1);
  }
  const n = (r) => Object.entries(sum.by).reduce((a, [k, v]) => a + (r.test(k) ? v : 0), 0) / sum.km * 10, LIM = { 'stuck or wedged per 10 km': [n(/stuck|trap|recover|reach/), 12], 'bumps per 10 km': [sum.bumps / sum.km * 10, 90], 'camera in a wall per 10 km': [n(/camera/), 0.5] }; let bad = sum.km < 5 ? 1 : 0; for (const [k, [v, m]] of Object.entries(LIM)) { if (v > m) bad++; console.log(v > m ? 'FAIL' : 'ok  ', k, v.toFixed(2), 'limit', m); }
  console.log('SUM', process.env.OLD ? 'old' : 'new', 'seed', process.env.SEED ?? 0, 'km', sum.km.toFixed(1), 'bumps', sum.bumps, JSON.stringify(sum.by)); await browser.close(); process.exit(bad ? 1 : 0);
}
await page.evaluate(() => {
  const C = window.CU, ctx = C.ctx, DT = 1 / 60, F = (window.FR = {}); let hold = true; Object.defineProperty(ctx, 'paused', { get: () => hold, set() {} });
  let st = 0, th = 0; const ramp = (v, w, up, dn) => { const r = w === 0 || Math.sign(w) !== Math.sign(v) ? dn : up; return v + Math.max(-r * DT, Math.min(r * DT, w - v)); };
  F.zero = () => { st = th = 0; };
  F.key = (k) => { st = ramp(st, (k.d ? 1 : 0) - (k.a ? 1 : 0), 3.6, 8); th = ramp(th, k.w ? 1 : 0, 6, 8); if (k.hop) { hold = false; ctx.emit('key', 'KeyX'); hold = true; } F.tick({ throttle: th, brake: k.s ? 1 : 0, steer: st, sprint: !!k.shift }); };
  F.tick = (c) => { hold = false; ctx.time += DT; C.input.drive({ throttle: 0, brake: 0, steer: 0, sprint: false, lookX: 0, lookY: 0, zoom: 0, ...c }); C.bike.update(DT); hold = true; };
  const rig = C.bike.rig, p0 = rig.pose; rig.pose = (p, n) => { F.pose = p; p0(p, n); };
  F.ev = []; for (const e of ['bump', 'crash', 'recover', 'skid', 'slip', 'kerb', 'land', 'hop']) ctx.on(e, (d) => F.ev.push(e));
  F.s = () => { const P = ctx.player, c = C.camera; return { t: ctx.time, x: P.pos.x, y: P.pos.y, z: P.pos.z, h: P.heading, v: P.speed, lean: P.lean, steer: P.steer, pitch: P.pitch, cx: c.position.x, cy: c.position.y, cz: c.position.z, q: c.quaternion.toArray(), fov: c.fov }; };
  const r0 = ctx.render; F.cam = 'chase'; ctx.render = (t) => { const P = ctx.player.pos, h = ctx.player.heading, fx = Math.sin(h), fz = -Math.cos(h), c = C.camera; if (F.cam === 'side' || F.cam === 'front') { if (F.cam === 'side') c.position.set(P.x - fz * 3 - fx * .3, P.y + 1.05, P.z + fx * 3 - fz * .3); else c.position.set(P.x + fx * 4.2, P.y + 1.2, P.z + fz * 4.2); c.up.set(0, 1, 0); c.fov = 42; c.updateProjectionMatrix(); c.lookAt(P.x, P.y + .85, P.z); c.updateMatrixWorld(); } r0(t); };
});
const place = async (at, v, cam = 'chase') => { await page.evaluate(([a, v, cam]) => { const C = window.CU, F = window.FR; F.cam = cam; C.bike.view = cam === 'first' ? 'first' : 'chase'; C.bike.force(a[0], a[1], a[2] * Math.PI / 180, v); F.zero(); for (let i = 0; i < 2; i++) F.tick({ throttle: v ? 1 : 0 }); }, [at, v, cam]); await page.waitForFunction(() => window.CU.world.pending === 0, null, { timeout: 40000, polling: 200 }).catch(() => {}); };
if (what === 'film') {
  for (const name of process.argv[3].split(',')) {
    const sc = SCENES[name]; await place(sc.at, sc.v, sc.cam); await page.waitForTimeout(2500); await place(sc.at, sc.v, sc.cam); const files = [], log = [], n = Math.round(sc.s * 10);
    for (let f = 0; f < n; f++) { const keep = !process.env.ONLY || process.env.ONLY.split(',').includes(String(f + 1)); // ONLY=4,12: just these pictures
      const keys = []; for (let i = 0; i < 6; i++) keys.push(sc.k((f * 6 + i) / 60));
      log.push(await page.evaluate(async (ks) => { for (const k of ks) window.FR.key(k); const n = window.CU.stats.frames; while (window.CU.stats.frames < n + 3) await new Promise((r) => setTimeout(r, 8)); return window.FR.s(); }, keys));
      if (keep) { const p = `shots/_fr_${tag}_${name}_${String(f).padStart(2, '0')}.jpg`; await page.screenshot({ path: p, quality: 86, type: 'jpeg' }); files.push(p); }
    }
    const out = `shots/feelr_${tag}_${name}.jpg`; execFileSync('python3', ['tools/feel_sheet.py', out, process.env.COLS ?? '5', ...files]); files.forEach((f) => rmSync(f)); 
    console.log(out, 'v', log.map((l) => l.v.toFixed(1)).join(' '), 'lean', log.map((l) => (l.lean * 57.3).toFixed(0)).join(' '), 'ev', JSON.stringify(await page.evaluate(() => window.FR.ev.splice(0))));
  }
}
if (what === 'measure') {
  await place(FLAT, 0); const M = await page.evaluate(async (FLAT) => {
    const C = window.CU, ctx = C.ctx, P = ctx.player, F = window.FR, K = 0.44704, deg = 57.29578, r = {}, wait = async () => { for (let i = 0; i < 100 && C.world.pending; i++) await new Promise((q) => setTimeout(q, 100)); }, put = (v = 0, at = FLAT) => { C.bike.force(at[0], at[1], at[2] / deg, v); F.zero(); F.tick({}); F.ev.length = 0; }, D = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)), n2 = (v) => +v.toFixed(2);
    C.bike.view = 'chase'; const wet0 = ctx.env.wet;
    for (const shift of [0, 1]) { put(); const o = {}; for (let i = 1; i <= 1500; i++) { F.key({ w: 1, shift }); if (i % 60 === 0) await wait(); for (const m of [5, 10, 15]) if (!o['to' + m] && P.speed / K >= m) o['to' + m] = n2(i / 60); if (i === 480) o.mph8s = n2(P.speed / K); o.top = Math.max(o.top ?? 0, n2(P.speed / K)); } r[shift ? 'sprint' : 'start'] = o; }
    for (const [n, w] of [['stopDry', 0], ['stopWet', 1]]) { put(18 * K); ctx.env.wet = w; const a = [P.pos.x, P.pos.z]; let i = 0; while (P.speed > 0.1 && i++ < 900) F.key({ s: 1 }); r[n] = { s: n2(i / 60), m: n2(Math.hypot(P.pos.x - a[0], P.pos.z - a[1])), skids: F.ev.filter((e) => e === 'skid').length }; }
    ctx.env.wet = wet0;
    for (const v of [1.4, 4, 7.5]) { put(v); let yaw = 0, dist = 0, h = P.heading, n = 0; for (let i = 0; i < 420; i++) { F.key({ d: 1, w: P.speed < v }); if (i > 90) { yaw += Math.abs(D(P.heading, h)); dist += Math.abs(P.speed) / 60; } h = P.heading; } r['circle' + v] = { v: n2(P.speed), diameter: n2((2 * dist) / yaw) }; }
    { put(6); for (let i = 0; i < 30; i++) F.key({ w: 1 }); const l0 = P.lean, s0 = P.steer; let first = 0, t90 = 0, counter = 0, L = [], yawT = 0; const h0 = P.heading; for (let i = 1; i <= 90; i++) { F.key({ w: 1, d: 1 }); L.push(Math.abs(P.lean - l0) * deg); if (i < 20) counter = Math.min(counter, (P.steer - s0) * deg); if (!yawT && Math.abs(D(P.heading, h0)) * deg > 1) yawT = n2(i / 60); } const end = L[89]; r.lean = { first1deg: n2((L.findIndex((q) => q > 1) + 1) / 60), t90: n2((L.findIndex((q) => q > 0.9 * end) + 1) / 60), headingAfter: yawT, steady: n2(end), counterDeg: n2(counter) }; }
    { put(1.3); let hs = [], ls = []; for (let i = 0; i < 240; i++) { F.key({ w: P.speed < 1.3 }); hs.push(P.steer * deg); ls.push(P.lean * deg); } const span = (a) => n2(Math.max(...a) - Math.min(...a)); r.walk = { steerSpan: span(hs), leanSpan: span(ls) }; }
    { put(5); let i = 0; for (; i < 60; i++) F.key({ s: 1 }); let t = 0; for (; t < 120 && (F.pose?.footDown ?? 0) < 0.8; t++) F.key({}); r.footAfterStop = n2(t / 60); }
    { put(0); const cam = C.camera, A = [], W = [], pos = [], q0 = cam.quaternion.clone(); let w0 = 0; const keys = (t) => ({ w: t < 8, shift: t > 3 && t < 5, d: (t > 4 && t < 5) || (t > 9 && t < 9.5), a: t > 5.5 && t < 7, s: t > 8 && t < 9.4 });
      for (let i = 0; i < 660; i++) { F.key(keys(i / 60)); const ang = 2 * Math.acos(Math.min(1, Math.abs(q0.dot(cam.quaternion)))) * 60 * deg; q0.copy(cam.quaternion); if (i > 1) { W.push(ang); } pos.push([cam.position.x, cam.position.y, cam.position.z]); }
      for (let i = 3; i < pos.length - 3; i++) { const a = [0, 1, 2].map((k) => (pos[i + 3][k] - 2 * pos[i][k] + pos[i - 3][k]) * 400); A.push(Math.hypot(...a)); } const p = (a, f) => { const s = [...a].sort((x, y) => x - y); return n2(s[Math.floor(f * (s.length - 1))]); }; r.camera = { accP95: p(A, 0.95), accMax: p(A, 1), turnP95: p(W, 0.95), turnMax: p(W, 1) }; void w0; }
    // the right-angle bend in the courtyard of the Illini Union, 1.5 m from the wall (finding R9): rides the footway both ways with the keys, as a player does (aims at the next point, never brakes by itself)
    const path = [[72.7, 47], [72.8, 62.5], [57, 62.5]]; r.corner = [];
    for (const rev of [0, 1]) for (const v0 of [3, 5, 7]) { const p = rev ? [...path].reverse() : path; await (async () => { C.bike.force(p[0][0], p[0][1], Math.atan2(p[1][0] - p[0][0], -(p[1][1] - p[0][1])), v0); F.zero(); F.tick({}); await wait(); await new Promise((q) => setTimeout(q, rev || v0 > 3 ? 100 : 5000)); await wait(); })(); C.bike.force(p[0][0], p[0][1], Math.atan2(p[1][0] - p[0][0], -(p[1][1] - p[0][1])), v0); F.zero(); F.ev.length = 0; let k = 1, i = 0, slow = 1e9;
      for (; i < 900 && k < 3; i++) { const q = p[k], e = D(Math.atan2(q[0] - P.pos.x, -(q[1] - P.pos.z)), P.heading), s = Math.sin(P.heading); void s; F.key({ w: 1, d: e > 0.06, a: e < -0.06 }); slow = Math.min(slow, P.speed); if (Math.hypot(q[0] - P.pos.x, q[1] - P.pos.z) < 2.2) k++; }
      r.corner.push({ way: rev ? 'back' : 'out', v0, s: n2(i / 60), done: k === 3, slowest: n2(slow), crash: F.ev.filter((e) => e === 'crash').length, recover: F.ev.filter((e) => e === 'recover').length }); }
    // wet leaves: a clear line through the crown of a leaf tree near the Main Quad, ridden dry and wet with a short steer in it
    { const S = ctx.solids; C.bike.force(100, 200, 0); F.tick({}); await new Promise((q) => setTimeout(q, 4000)); await wait(); let at = null; for (const [k, t] of ctx.tiles) { if (at || !t.tr || !k.startsWith('0_')) continue; for (let i = 0; i + 5 < t.tr.length && !at; i += 6) { const R = t.tr[i + 3] / 100; if (t.tr[i + 5] & 1 || R < 3.5) continue; const x = t.ox + t.tr[i] / 100, z = t.oz + t.tr[i + 1] / 100; for (const [dx, dz, a] of [[2, 0, 0], [-2, 0, 0], [0, 2, 90], [0, -2, 90]]) { const vx = a ? 1 : 0, vz = a ? 0 : -1, X = x + dx, Z = z + dz; if (S.sweep(X - vx * 9, Z - vz * 9, X + vx * 14, Z + vz * 14, 1.1) >= 1 && S.free(X, Z, 1.2)) { at = [X - vx * 7, Z - vz * 7, a]; break; } } } }
      r.leaves = { at: at?.map((q) => n2(q)) }; if (at) for (const [n, w] of [['dry', 0], ['wet', 1]]) { put(5, at); ctx.env.wet = w; let tail = 0; for (let i = 0; i < 150; i++) { F.key({ w: 1, d: i > 40 && i < 75, a: i > 75 && i < 105 }); tail = Math.max(tail, Math.abs(D(-C.bike.rig.root.rotation.y, P.heading)) * deg); } r.leaves[n] = { slips: F.ev.filter((e) => e === 'slip').length, tailDeg: n2(tail), crash: F.ev.filter((e) => e === 'crash' || e === 'recover').length }; } ctx.env.wet = wet0; }
    return r; }, FLAT);
  // limits: [value, low, high]; sources in docs of the numbers: see the report table printed below
  const L = { 'start to 10 mph, s': [M.start.to10, 1.6, 3], 'start to 5 mph, s': [M.start.to5, 0.7, 1.6], 'sprint to 15 mph, s': [M.sprint.to15, 2, 5], 'cruise top, mph': [M.start.top, 16, 21], 'sprint top, mph': [M.sprint.top, 19, 28], 'stop from 18 mph dry, m': [M.stopDry.m, 5, 8], 'stop from 18 mph wet, m': [M.stopWet.m, 7, 13], 'circle at walking pace, m': [M['circle1.4'].diameter, 2.6, 4.5], 'circle at 9 mph, m': [M['circle4'].diameter, 5, 9], 'circle at 17 mph, m': [M['circle7.5'].diameter, 20, 34], 'key to first lean, s': [M.lean.first1deg, 0, 0.15], 'key to 90 % lean, s': [M.lean.t90, 0.2, 0.6], 'countersteer, deg': [M.lean.counterDeg, -8, -0.5], 'wobble at walking pace, deg of bars': [M.walk.steerSpan, 4, 25], 'rear skid on full brake (on and off)': [M.stopDry.skids, 1, 3], 'foot down after a stop, s': [M.footAfterStop, 0, 0.5], 'camera turn max, deg/s': [M.camera.turnMax, 0, 75], 'camera acceleration p95, m/s2': [M.camera.accP95, 0, 9], 'camera acceleration max, m/s2': [M.camera.accMax, 0, 16], 'Union corner done, of 6': [M.corner.filter((c) => c.done).length, 6, 6], 'Union corner crashes + recoveries': [M.corner.reduce((a, c) => a + c.crash + c.recover, 0), 0, 0], 'Union corner slowest ride, s': [Math.max(...M.corner.map((c) => c.s)), 0, 12] };
  Object.assign(L, { 'slips on wet leaves': [M.leaves.wet?.slips ?? -1, 1, 2], 'slips on dry leaves': [M.leaves.dry?.slips ?? -1, 0, 0], 'tail on wet leaves, deg': [M.leaves.wet?.tailDeg ?? -1, 3, 14] });
  let bad = 0; for (const [k, [v, a, b]] of Object.entries(L)) { const ok = v >= a && v <= b; if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', k.padEnd(38), String(v).padStart(7), `  [${a} .. ${b}]`); }
  console.log(JSON.stringify(M)); writeFileSync(`shots/feelr_${tag}.json`, JSON.stringify({ limits: L, raw: M }, null, 1)); process.exitCode = bad ? 1 : 0;
}
console.log('errors', JSON.stringify([...new Set(errors)].slice(0, 3))); await browser.close();
