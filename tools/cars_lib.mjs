// Shared by the cars_* tests. CARS_OLD=1 swaps the traffic system for the frozen copy in internal/cars_old (the control), CARS_OLD=head for the committed state c77588ee in internal/cars_head, CARS_OLD=r4 for 8af67429 in internal/cars_r4, CARS_OLD=base for 2504e17b in internal/cars_base (make it with tools/cars_base.sh). Hot reload is switched off, so that another person's save does not restart a run.
import { open } from './lib.mjs';
export async function openCars(params, o = {}) {
  const old = o.old ?? !!process.env.CARS_OLD, before = async (page) => { if (o.before) await o.before(page); const named = ['head', 'dev', 'r4', 'base'].find((k) => k === process.env.CARS_OLD), head = old && named; if (old && !head) await page.route('**/models/cars/cars.bin', (r) => r.continue({ url: r.request().url().replace('cars/cars.bin', 'cars/cars_part_tmp/cars.bin') })); if (old) await page.route(/\/src\/systems\/traffic\.ts(\?.*)?$/, (r) => r.fulfill({ contentType: 'text/javascript', body: `export * from '/internal/cars_${head || 'old'}/traffic.ts';` })); };
  for (let k = 0; ; k++) {
    const r = await open(params, { timeout: 90000, ...o, before, init: () => { const W = window.WebSocket; window.WebSocket = class extends W { constructor(u, p) { if (String(p).includes('vite')) { super('ws://127.0.0.1:9/', p); } else super(u, p); } }; } });
    if (await r.page.evaluate(() => !!window.CU?.ready && !!window.__traffic).catch(() => false)) return r; await r.browser.close(); if (k > 1) throw new Error('page not ready: ' + r.errors.slice(0, 5).join(' | '));
  }
}
