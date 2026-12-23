// node tools/cars_shot.mjs name "page params" "view" [more "view"s]   views: abs:x,y,z,tx,ty,tz (y above ground) | veh:N:dist:height:azimuthDeg | park:N:dist:height:azimuthDeg | cars:type:dist:h:az (type index, first moving car of that type)
import { open } from './lib.mjs'; import { mkdirSync } from 'node:fs'; mkdirSync('shots', { recursive: true });
const [out, params, ...views] = process.argv.slice(2); const { browser, page, errors, loadMs } = await open(params); await page.waitForTimeout(+(process.env.WAIT ?? 4000));
if (process.env.BRAKE) await page.evaluate(() => { for (const v of globalThis.__traffic.vehicles()) Object.defineProperty(v, 'brake', { get: () => 1, set: () => {}, configurable: true }); }); // BRAKE=1: every moving car shows its brake lamps
for (let i = 0; i < Math.max(1, views.length); i++) {
  const v = views[i] ?? '';
  await page.evaluate((v) => { const C = window.CU, T = globalThis.__traffic; if (C.__orig) C.ctx.render = C.__orig; C.__orig = C.ctx.render; const k = C.ctx.render; if (!v) return;
    const [m, ...a] = v.split(':'); let c;
    if (m === 'abs') { const [x, y, z, tx, ty, tz] = a[0].split(',').map(Number), g = C.ctx.heights.at(x, z); c = () => { C.camera.position.set(x, g + y, z); C.camera.lookAt(tx, C.ctx.heights.at(tx, tz) + ty, tz); }; }
    else { const [n, d, h, az] = a.map(Number); let get; if (m === 'cyc') get = () => T.cyclists[n] ? { x: T.cyclists[n].x, z: T.cyclists[n].z, h: T.cyclists[n].h } : null; else if (m === 'veh') get = () => T.vehicles()[n] ? { x: T.vehicles()[n].x, z: T.vehicles()[n].z, h: T.vehicles()[n].h } : null; else if (m === 'park') { const p = T.parked().sort((a, b) => Math.hypot(a[0] - C.ctx.player.pos.x, a[1] - C.ctx.player.pos.z) - Math.hypot(b[0] - C.ctx.player.pos.x, b[1] - C.ctx.player.pos.z))[n]; get = () => p && { x: p[0], z: p[1], h: p[2] }; } else get = () => { const q = T.vehicles().filter((u) => u.t.id === n)[0]; return q && { x: q.x, z: q.z, h: q.h }; };
      c = () => { const q = get(); if (!q) return; const ang = q.h + (az * Math.PI) / 180, g = C.ctx.heights.at(q.x, q.z); C.camera.position.set(q.x + Math.sin(ang) * d, g + h, q.z - Math.cos(ang) * d); C.camera.lookAt(q.x, g + 0.8, q.z); }; }
    C.ctx.render = (t) => { c(); C.camera.updateMatrixWorld(); k(t); }; }, v);
  await page.waitForTimeout(900); const f = `shots/${out}${views.length > 1 ? '_' + i : ''}.jpg`; await page.screenshot({ path: f, quality: 90, type: 'jpeg' });
  const s = await page.evaluate(() => ({ ms: +CU.stats.ms.toFixed(1), cpu: Object.fromEntries(Object.entries(CU.cost).filter((e) => e[1] > .1).map(([k, v]) => [k, +v.toFixed(2)])), calls: CU.stats.calls, tris: CU.stats.tris, live: __traffic.live, target: __traffic.target, parked: __traffic.parkedCount() })); console.log(JSON.stringify({ f, loadMs, ...s, errors: [...new Set(errors)].slice(0, 4) }));
}
await browser.close();
