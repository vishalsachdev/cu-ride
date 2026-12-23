// node tools/cars_rider.mjs "page params": parks the rider ahead of a fast car and logs what the car does
import { open } from './lib.mjs';
const { browser, page } = await open(process.argv[2] ?? 'x=-14&z=-42&a=160&h=15&off=people'); await page.waitForTimeout(3000);
const r = await page.evaluate(async () => { const T = globalThis.__traffic, C = window.CU, veh = T.vehicles().filter((v) => v.v > 6 && !v.seq[0].p.conn)[0]; if (!veh) return 'no fast car';
  const a = T.ahead(veh, 60); C.goto(a.x, a.z, (a.h * 180) / Math.PI); await new Promise((r) => setTimeout(r, 400)); const P = C.ctx.player, log = [];
  const t1 = performance.now(); await new Promise((res) => { let last = 0; const f = () => { const t = performance.now() - t1; for (const u of T.vehicles()) { const f = u.t.L / 2 - 1.1, fx = Math.sin(u.h), fz = -Math.cos(u.h); for (const o of [0, f, -f]) { const g = Math.hypot(u.x + fx * o - P.pos.x, u.z + fz * o - P.pos.z) - u.t.W / 2; if (t > 1500 && g < (window.__mg ?? 99)) { window.__mg = g; window.__who = [u.t.name, u.v.toFixed(1), u.stuck.toFixed(1), u.seq[0].p.conn ? 'conn' : 'edge', t.toFixed(0), u.waiting, u.ap, u.seq.length]; } } }
 if (t - last > 400) { last = t; log.push([(t / 1000).toFixed(1), veh.v.toFixed(1), Math.hypot(veh.x - P.pos.x, veh.z - P.pos.z).toFixed(1), veh.seq[0].p.conn ? 'c' : 'e', veh.live]); } if (t < 12000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  return { minGap: window.__mg, who: window.__who, target: [a.x.toFixed(1), a.z.toFixed(1)], rider: [P.pos.x.toFixed(1), P.pos.z.toFixed(1)], car: veh.t.name, log: log.map((l) => l.join(' ')) }; });
console.log(JSON.stringify(r, null, 0)); await browser.close();
