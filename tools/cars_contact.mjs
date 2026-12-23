// node tools/cars_contact.mjs [cases=8]   CARS_OLD=1 = control. Real bike (its own physics and collisions) and real traffic, stepped together at 1/60 s. The rider is in front of, beside (drifting in) and across a moving car, at 0, 10 and 18 mph, at 13 h and 21 h; then weaves along a street for 60 s.
// FAILS (exit 1) when the outline of a vehicle or a bicycle goes more than 6 cm into the outline of the bike and rider (1.75 m long, 0.5 m wide at the rider, 0.1 m at the wheels). Also: contacts with a bump, highest closing speed of the car at a contact.
import { openCars } from './cars_lib.mjs'; const N = +(process.argv[2] ?? 8); let bad = 0, all = 0;
for (const hour of [13, 21]) {
  const { browser, page, errors } = await openCars(`x=-300&z=-713&a=90&h=${hour}&hud=0&trafficdebug=1`, { w: 320, h: 180 }); page.on('console', (m) => { if (m.text().startsWith('ROW')) console.log(hour + 'h', m.text()); }); await page.waitForTimeout(9000);
  const R = await page.evaluate(async ([N]) => {
    const C = CU.ctx, T = __traffic, S = C.solids, P = C.player, sys = (n) => CU.systems.find((s) => s.name === n), up = {}, dt = 1 / 60, M = 0.44704; C.render = () => {}; for (const n of ['traffic', 'people', 'props', 'bike']) { const s = sys(n) ?? (n === 'bike' ? CU.bike : null); if (s) { up[n] = s.update.bind(s); s.update = () => {}; } }
    let bumps = 0; C.on('bump', () => bumps++); let ctl = {}; const tick = () => { C.time += dt; up.props?.(dt); up.traffic(dt); up.people?.(dt); CU.input.drive({ throttle: 0, brake: 0, steer: 0, sprint: false, lookX: 0, lookY: 0, zoom: 0, ...ctl }); up.bike(dt); };
    const box = (x, z, h, L, W) => { const f = [Math.sin(h), -Math.cos(h)], r = [Math.cos(h), Math.sin(h)]; return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + f[0] * a * L / 2 + r[0] * b * W / 2, z + f[1] * a * L / 2 + r[1] * b * W / 2]); };
    const bike = () => { const f = [Math.sin(P.heading), -Math.cos(P.heading)], r = [Math.cos(P.heading), Math.sin(P.heading)]; return [[0.875, 0.05], [0.875, -0.05], [0.3, -0.25], [-0.45, -0.25], [-0.875, -0.05], [-0.875, 0.05], [-0.45, 0.25], [0.3, 0.25]].map(([a, b]) => [P.pos.x + f[0] * a + r[0] * b, P.pos.z + f[1] * a + r[1] * b]); };
    const deep = (A, B, hs) => { let d = 1e9; for (const h of hs) for (const q of [h, h + Math.PI / 2]) { const ax = Math.sin(q), az = -Math.cos(q), p = A.map((c) => c[0] * ax + c[1] * az), s = B.map((c) => c[0] * ax + c[1] * az); d = Math.min(d, Math.min(Math.max(...p), Math.max(...s)) - Math.max(Math.min(...p), Math.min(...s))); } return d; };
    const over = (skip) => { let w = null; for (const v of T.vehicles()) { if (skip?.has(v.id) || Math.hypot(v.x - P.pos.x, v.z - P.pos.z) > 9) continue; const d = deep(bike(), box(v.x, v.z, v.h, v.t.L, v.t.W), [P.heading, P.heading + 0.334, P.heading - 0.334, P.heading + 0.442, P.heading - 0.442, v.h]); if (d > (w?.d ?? -1e9)) w = { d, v }; } return w; };
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), out = [], pause = () => new Promise((r) => setTimeout(r, 0));
    for (const mode of ['front', 'beside', 'across']) for (const mph of [0, 10, 18]) {
      const sp = mph * M, row = { mode, mph, cases: 0, overlap: 0, deepest: 0, contacts: 0, hitSpeed: 0, low: [] }; const used = new Map(), home = [[-300, -706.5], [-260, -309], [-300, -36]]; let hm = 0; CU.bike.force(home[0][0], home[0][1], Math.PI / 2, 0);
      for (let tries = 0; tries < 14000 && row.cases < N; tries++) {
        ctl = {}; tick(); if (tries % 200 === 0) await pause(); if (tries % 1500 === 1499) { hm = (hm + 1) % 3; CU.bike.force(home[hm][0], home[hm][1], Math.PI / 2, 0); } if (tries % 10) continue;
        const tau = mode === 'across' ? (mph === 18 ? 1.7 : 2) : 0;
        for (const c of T.vehicles()) {
          const d = Math.hypot(c.x - P.pos.x, c.z - P.pos.z); if (d > 55 || c.v < 5 || c.seq[0].p.conn || c.seq[0].s1 - c.s < 38 || Math.abs(c.off) > 0.1 || (used.get(c.id) ?? -99) > C.time - 20) continue;
          const fx = Math.sin(c.h), fz = -Math.cos(c.h), rx = Math.cos(c.h), rz = Math.sin(c.h), side = row.cases % 2 ? 1 : -1; let x, z, h;
          if (mode === 'front') { const g = c.t.L / 2 + 1.5 + Math.max(0, c.v - sp) * 2.2; x = c.x + fx * g + rx * 0.4 * side; z = c.z + fz * g + rz * 0.4 * side; h = c.h; }
          else if (mode === 'beside') { const l = c.t.W / 2 + (mph ? 1 : 0.55), g = mph ? 0.8 : c.v * 2 + c.t.L / 2; x = c.x + fx * g + rx * l; z = c.z + fz * g + rz * l; h = c.h; }
          else { const g = c.v * tau + (mph ? 0 : c.t.L / 2 + 2), l = mph ? sp * tau : 0; x = c.x + fx * g + rx * l * side; z = c.z + fz * g + rz * l * side; h = c.h - side * Math.PI / 2; }
          if ((mode === 'beside' ? S.sweep(x - 0.3, z, x + 0.3, z, 0.4) < 1 : !S.free(x, z, 0.9)) || /* free() keeps clear of cars on purpose */ (mode === 'across' && S.sweep(x, z, x + Math.sin(h) * sp * (tau + 0.6), z - Math.cos(h) * sp * (tau + 0.6), 0.5) < 1) || T.vehicles().some((v) => v !== c && Math.hypot(v.x - x, v.z - z) < v.t.L / 2 + 3)) continue;
          used.set(c.id, C.time); CU.bike.force(x, z, h, sp); P.speed = sp; const b0 = bumps; let was = 0, worst = 0, hit = false; row.cases++;
          for (let i = 0; i < 420; i++) {
            const want = mode === 'beside' && mph ? h - 0.16 * Math.min(1, Math.max(0, i / 60 - 0.3)) * (i < 110 ? 1 : 0) : h, e = wrap(want - P.heading); ctl = mph ? { throttle: P.speed < sp ? 1 : 0, sprint: mph > 15, steer: Math.max(-0.6, Math.min(0.6, e * 3)) } : {};
            tick(); const w = over(); if (w && w.d > 0.06 && w.d > worst) { worst = w.d; row.last = `${w.v.t.name} v${w.v.v.toFixed(1)} t${(i / 60).toFixed(1)} mode${w.v.mode} ${w.v.why}`; } if (w && w.d > -0.12) { if (!hit) row.hitSpeed = Math.max(row.hitSpeed, was); hit = true; } was = w ? w.v.v : 0;
          }
          if (hit || bumps > b0) row.contacts++; if (worst > 0.06) { row.overlap++; row.deepest = Math.max(row.deepest, worst); row.low.push(row.last); } ctl = {}; break;
        }
      }
      delete row.last; row.deepest = +row.deepest.toFixed(2); row.hitSpeed = +row.hitSpeed.toFixed(1); row.low = row.low.slice(0, 3); if (row.cases < N / 2) row.overlap = Math.max(row.overlap, 1), row.low.push('TOO FEW CASES'); out.push(row); console.log('ROW ' + JSON.stringify(row) + ' tries');
    }
    for (const mph of [10, 18]) { // weave along and across the street
      const sp = mph * M; let best = 0, n = 0, inn = false, low = []; const h0 = Math.PI / 2; CU.bike.force(-420, -713, h0, sp);  for (let i = 0; i < 300; i++) { ctl = { brake: 1 }; tick(); } const b0 = bumps;
      for (let i = 0; i < 3600; i++) { const t = i / 60, dir = P.pos.x > -150 ? -1 : P.pos.x < -440 ? 1 : (out.dir ?? 1); out.dir = dir; const e = wrap(h0 * dir + Math.sin(t * 0.55) * 0.55 + Math.max(-0.7, Math.min(0.7, (-719 - P.pos.z) * 0.06)) * dir - P.heading); ctl = { throttle: P.speed < sp ? 1 : 0, sprint: mph > 15, steer: Math.max(-0.7, Math.min(0.7, e * 2.5)) }; tick(); if (i % 200 === 0) await pause(); const w = over(); if (w && w.d > 0.06) { best = Math.max(best, w.d); if (!inn) { n++; low.push(`${w.v.t.name} v${w.v.v.toFixed(1)} mode${w.v.mode} ${w.v.why}`); } inn = true; } else inn = false; }
      out.push({ mode: 'weave 60 s', mph, cases: 1, overlap: n, deepest: +best.toFixed(2), contacts: bumps - b0, low: low.slice(0, 3) });
    }
    return [...out];
  }, [N]);
  for (const r of R) { all += r.cases; bad += r.overlap; if (r.mode.startsWith('weave')) console.log(hour + 'h', JSON.stringify(r)); } console.log('errors', JSON.stringify([...new Set(errors)].filter((e) => !/WebSocket|vite/.test(e)).slice(0, 3))); await browser.close();
}
if (all < 2 * 9 * N * 0.6) { console.log(`FAIL only ${all} of ${2 * 9 * N} cases could be built`); process.exit(2); }
console.log(bad ? `FAIL ${bad} overlaps in ${all} cases` : `PASS 0 overlaps in ${all} cases`); process.exit(bad ? 1 : 0);
