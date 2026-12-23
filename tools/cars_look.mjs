// node tools/cars_look.mjs name "x=..&z=..&a=.. ..." view [view ...]   one browser, many pictures. CARS_OLD=1 = control.
// views: ride (the rider's own camera) | ride:x,z,deg | abs:x,y,z,tx,ty,tz | type:<name part>:dist:height:azimuth (nearest moving one; it is waited for) | veh:N:d:h:az | park:N:d:h:az | hour:H | wait:S
import { openCars } from './cars_lib.mjs'; import { mkdirSync } from 'node:fs'; mkdirSync('shots', { recursive: true });
const [out, params, ...views] = process.argv.slice(2), { browser, page, errors } = await openCars(params); await page.waitForTimeout(4000); let n = 0;
for (const v of views) {
  if (v.startsWith('wait:')) { await page.waitForTimeout(+v.slice(5) * 1000); continue; }
  if (v.startsWith('hour:')) { await page.evaluate((h) => { CU.ctx.env.hour = h; }, +v.slice(5)); await page.waitForTimeout(2500); continue; }
  const got = await page.evaluate(async (v) => { const C = CU, T = __traffic; C.__orig ??= C.ctx.render; C.ctx.render = C.__orig; if (C.__up) C.systems.find((s) => s.name === 'traffic').update = C.__up; const [m, ...a] = v.split(':'), P = C.ctx.player.pos, g = (x, z) => C.ctx.groundAt(x, z); let cam;
    if (m === 'ride') { if (a[0]) { const [x, z, d] = a[0].split(',').map(Number); C.bike.reset(x, z, d * Math.PI / 180, false); await new Promise((r) => setTimeout(r, 8000)); } return 'ride'; }
    if (m === 'abs') { const [x, y, z, tx, ty, tz] = a[0].split(',').map(Number); cam = () => { C.camera.position.set(x, g(x, z) + y, z); C.camera.lookAt(tx, g(tx, tz) + ty, tz); }; }
    else { let q; const near = (l) => l.sort((p, r) => Math.hypot(p.x - P.x, p.z - P.z) - Math.hypot(r.x - P.x, r.z - P.z))[0], d = +a[1], h = +a[2], az = +a[3];
      if (m === 'park') { const p = T.parked().sort((p, r) => Math.hypot(p[0] - P.x, p[1] - P.z) - Math.hypot(r[0] - P.x, r[1] - P.z))[+a[0]]; q = p && { x: p[0], z: p[1], h: p[2], t: T.types[p[3]] }; }
      else if (m === 'veh') q = [...T.vehicles()].sort((p, r) => Math.hypot(p.x - P.x, p.z - P.z) - Math.hypot(r.x - P.x, r.z - P.z))[+a[0]];
      else for (let i = 0; i < 240 && !q; i++) { q = near(T.vehicles().filter((u) => (u.taxi ? 'taxi' : u.t.name).includes(a[0]) && Math.hypot(u.x - P.x, u.z - P.z) < 110)); if (!q) await new Promise((r) => setTimeout(r, 500));  if (!q && i > 30) { q = near(T.vehicles().filter((u) => (u.taxi ? 'taxi' : u.t.name).includes(a[0]) && !u.inside)); if (q) { C.bike.force(q.x - Math.sin(q.h) * 24 + Math.cos(q.h) * 5, q.z + Math.cos(q.h) * 24 + Math.sin(q.h) * 5, q.h); await new Promise((r) => setTimeout(r, 400)); } } }
      C.__q = q; if (!q) return null; cam = () => { const t = q.h + az * Math.PI / 180, x = q.x + Math.sin(t) * d, z = q.z - Math.cos(t) * d; C.camera.position.set(x, g(q.x, q.z) + h, z); C.camera.lookAt(q.x, g(q.x, q.z) + (q.t?.H ?? 1.5) * 0.48, q.z); }; }
    const tr = C.systems.find((s) => s.name === 'traffic'); C.__up ??= tr.update; tr.update = (dt) => { cam(); C.camera.updateMatrixWorld(); C.__up.call(tr, dt); }; C.ctx.render = (t) => { cam(); C.camera.updateMatrixWorld(); C.__orig(t); }; return v; }, v);
  await page.waitForTimeout(700); const f = `shots/${out}_${n++}.jpg`; await page.screenshot({ path: f, type: 'jpeg', quality: 88 });
  console.log(f, got ?? 'NOT FOUND ' + v, JSON.stringify(await page.evaluate(() => ({ ms: +CU.stats.ms.toFixed(1), calls: CU.stats.calls, live: __traffic.live, upd: +__traffic.updMs.toFixed(2), q: CU.__q && [CU.__q.t?.name, CU.__q.live, CU.__q.id, +(CU.__q.v ?? 0).toFixed(1), CU.__q.why, +CU.__q.x.toFixed(0), +CU.__q.z.toFixed(0), CU.camera.position.toArray().map((v) => +v.toFixed(0)).join()] }))));
}
console.log('errors', JSON.stringify([...new Set(errors)].filter((e) => !/WebSocket|vite/.test(e)).slice(0, 4))); await browser.close();
