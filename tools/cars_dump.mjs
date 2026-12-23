// node tools/cars_dump.mjs "page params" seconds x z radius : dumps every car near a point after some time (for debugging jams)
import { open } from './lib.mjs';
const [params, secs, x, z, r] = process.argv.slice(2); const { browser, page } = await open(params); await page.waitForTimeout(+secs * 1000);
console.log(JSON.stringify(await page.evaluate(([x, z, r]) => { const T = globalThis.__traffic, n = T.net; return T.vehicles().filter((v) => Math.hypot(v.x - x, v.z - z) < r).map((v) => ({ id: v.id, t: v.t.name, x: +v.x.toFixed(1), z: +v.z.toFixed(1), v: +v.v.toFixed(1), stuck: +v.stuck.toFixed(1), seg: v.seq.map((s) => (s.p.conn ? 'C' : 'E') + s.p.ap + (s.cleared ? '*' : '')).join(' '), s: +v.s.toFixed(1), why: v.why, wait: v.waiting, wt: +v.waitT.toFixed(1), commit: v.commit, node: v.node, stop: n.stops.get(v.seq[0].p.ap) ?? null, sig: n.signals.has(v.seq[0].p.node) })); }, [+x, +z, +r]), null, 0));
await browser.close();
