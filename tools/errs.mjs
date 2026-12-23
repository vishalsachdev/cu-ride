// node tools/errs.mjs "params" [seconds=12]  -> boots the page, waits, prints JSON: load time, state, console errors, and a picture check (black, white or flat frame).
// Hard timeouts: open 240 s (includes waiting for a free browser slot), everything else 10 s each. Exit code 1 when there are errors or a bad frame.
import { open } from './lib.mjs'; import { safe } from './robot_plan.mjs';
const t = +(process.argv[3] ?? 12) * 1000, o = await safe(open(process.argv[2] ?? '', { timeout: 40000 }), 240000, 'open', null);
if (!o) { console.log(JSON.stringify({ error: 'open timed out' })); process.exit(1); }
const { browser, page, errors, loadMs } = o; await page.waitForTimeout(t).catch(() => {});
const state = await safe(page.evaluate(() => window.CU ? { pend: CU.world.pending, ready: CU.world.ready, frames: CU.stats.frames, ms: +CU.stats.ms.toFixed(1), calls: CU.stats.calls, tris: CU.stats.tris, tiles: CU.ctx.tiles.size, cost: Object.fromEntries(Object.entries(CU.cost).map(([k, v]) => [k, +v.toFixed(2)]).filter((e) => e[1] > 0.1)) } : 'no CU'), 10000, 'state');
const pix = await safe(page.evaluate(() => window.CU.robot({ cmd: 'pixels' })), 10000, 'pixels');
const bad = pix.error || pix.mean < 5 || pix.mean > 250 || pix.spread < 3, uniq = [...new Set(errors)].slice(0, 10);
console.log(JSON.stringify({ params: process.argv[2] ?? '', loadMs, state, picture: { ...pix, ok: !bad }, errors: uniq }, null, 1));
await safe(browser.close(), 5000, 'close'); process.exit(uniq.length || bad ? 1 : 0);
