// node tools/cars_measure.mjs  -> triangles and draw calls of traffic + parked cars (traffic group off vs on, same view), update ms, longest load slice
import { open } from './lib.mjs';
const places = [[-1700, 600, 0], [0, 40, 0], [500, -200, 90]], out = [];
for (const [x, z, a] of places) {
  const { browser, page, errors } = await open(`x=${x}&z=${z}&a=${a}&v=first`, { timeout: 150000 });
  await page.waitForTimeout(4000);
  const r = await page.evaluate(async () => {
    const CU = window.CU, g = CU.ctx.scene.getObjectByName('traffic'), fr = (n) => new Promise((res) => { let i = 0; const f = () => (++i >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    const read = async () => { await fr(6); let c = 0, t = 0; for (let i = 0; i < 8; i++) { await fr(1); c += CU.stats.calls; t += CU.stats.tris; } return { calls: c / 8, tris: t / 8 }; };
    g.visible = true; const on = await read(); const ds = window.__traffic.drawStats(); g.visible = false; const off = await read(); g.visible = true;
    const u = []; for (let i = 0; i < 120; i++) { await fr(1); u.push(window.__traffic.updMs); }
    return { on, off, dCalls: on.calls - off.calls, dTris: on.tris - off.tris, drawStats: ds, updMs: u.reduce((p, q) => p + q, 0) / u.length, parked: window.__traffic.parkedCount ?? null, live: window.__traffic.live, load: window.__carLoad };
  });
  out.push({ place: [x, z, a], ...r, errors: errors.slice(0, 3) }); await browser.close();
}
console.log(JSON.stringify(out, null, 1));
