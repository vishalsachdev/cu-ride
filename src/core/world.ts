import { within } from './deadline';
import { preparePlace, safePlaceAsync } from './place';
import { outsideOpeningView } from './opening';
import { readCut } from './cut';
import type { CityIndex, Ctx, System, TileData } from './types';
export const DATA = new URL('data/', document.baseURI).href;
// Placement checks both the surface and the building outlines before the
// streamer starts. Hand the same decode to the streamer once, never a failure.
const prepared = new Map<string, ReturnType<typeof readCut>>();
export function placementTile(tx: number, tz: number) {
  const key = tx + '_' + tz;
  const found = prepared.get(key);
  if (found) return found;
  const job = readCut(DATA + 't/' + key + '.cut');
  if (prepared.size >= 9) prepared.delete(prepared.keys().next().value!);
  prepared.set(key, job);
  job.catch(() => { if (prepared.get(key) === job) prepared.delete(key); });
  return job;
}
// Only startup waits for the cold tile transfer. Keep the ordinary short
// search and retry window for map travel and already loaded neighbourhoods.
export async function startPlace(...args:Parameters<typeof safePlaceAsync>) {
  // Out of time is no failure yet: what has arrived may be enough, and the search asks once more.
  await within(12000,()=>preparePlace(args[0],args[1])).catch(()=>{});
  return safePlaceAsync(...args);
}
function takeTile(key: string) {
  const job = prepared.get(key);
  prepared.delete(key);
  return job ?? readCut(DATA + 't/' + key + '.cut');
}
export async function loadHeights() {
  const { meta: m, arrays: a } = await readCut(DATA + 'heights.cut'), h = a.h as Uint16Array;
  return { meta: m, data: h, at(x: number, z: number) { const u = Math.max(0, Math.min(m.w - 1.001, (x - m.x0) / m.step)), v = Math.max(0, Math.min(m.h - 1.001, (z - m.z0) / m.step)), i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * m.w + i; return m.base + ((h[k] * (1 - p) + h[k + 1] * p) * (1 - q) + (h[k + m.w] * (1 - p) + h[k + m.w + 1] * p) * q) / 100; } };
}
export async function loadIndex(): Promise<CityIndex> {
  const r = await fetch(DATA + 'index.json', { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('City index unavailable');
  return r.json();
}
/** Streams tiles near the player: fetch near-first, then run each system's onTile inside a per-frame time budget. */
export class World {
  private loading = new Set<string>(); private jobs: { t: TileData; s: System; d: number }[] = []; private busy = 0; ready = 0; /** while this says so, finished tiles are not marked done (behind the title: until their programs and buffers are on the GPU) */ hold: () => boolean = () => false; private fin: { tile: TileData; scan: number }[] = []; /** jobs that held the main thread for 5 ms or more: [system, tile, kind, ms, wall-clock s]; read it from CU.world.slow while riding */ slow: [string, string, string, number, number][] = []; /** key -> [attempts, retry not before (ms)] */ private failed = new Map<string, [number, number]>(); private left = new Map<TileData, number>();
  constructor(private ctx: Ctx, private systems: System[]) {
    // Back on the line: ask at once for what failed, not up to 30 s later. The rider stops in front of a missing street.
    globalThis.addEventListener?.('online', () => { for (const f of this.failed.values()) f[1] = 0; });
  }
  dist(k: string) { const [x, z] = k.split('_').map(Number), T = this.ctx.index.tile, p = this.ctx.player.pos; return Math.max(Math.abs((x + 0.5) * T - p.x), Math.abs((z + 0.5) * T - p.z)) / T; /* in tiles; a (2R+1) square is <= R+0.5 */ }
  get pending() { return this.loading.size + this.jobs.length + this.busy; }
  update(budgetMs: number) {
    if (this.fin.length && !this.hold()) {
      const through = this.ctx.uploads?.through ?? Infinity;
      this.fin = this.fin.filter(({ tile, scan }) => {
        if (!tile.live) return false;
        if (scan > through) return true;
        tile.done = true;
        return false;
      });
    }
    const { ctx } = this, I = ctx.index, T = I.tile, cx = Math.floor(ctx.player.pos.x / T), cz = Math.floor(ctx.player.pos.z / T), R = ctx.radius, want: [number, string][] = [];
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) { const x = cx + i, z = cz + j, k = x + '_' + z; if (x < I.x0 || z < I.z0 || x >= I.x1 || z >= I.z1 || ctx.tiles.has(k) || this.loading.has(k) || (this.failed.get(k)?.[1] ?? 0) > performance.now()) continue;
      // Always prepare all nine required tiles. Only defer outer tiles
      // outside the opening view, and release them immediately on Start.
      if ((Math.abs(i) > 1 || Math.abs(j) > 1) && outsideOpeningView(ctx, (x + .5) * T, (z + .5) * T, T * Math.SQRT1_2)) continue;
      const d = this.dist(k); if (d <= R + 0.5001) want.push([d, k]);
    }
    want.sort((a, b) => a[0] - b[0]); for (const [, k] of want) { if (this.loading.size >= 8) break; void this.load(k); }
    // one unload per frame: freeing a tile touches every system
    for (const [k, t] of ctx.tiles) if (this.dist(k) > R + 1.6) { t.live = false; ctx.tiles.delete(k); this.left.delete(t); this.jobs = this.jobs.filter((j) => j.t !== t); for (const s of this.systems) s.offTile?.(t); ctx.solids.remove(k); break; }
    if (!this.jobs.length) return; for (const j of this.jobs) j.d = this.dist(j.t.key); this.jobs.sort((a, b) => a.d - b.d); const t0 = performance.now();
    while (this.jobs.length && performance.now() - t0 < budgetMs) {
      const { t, s } = this.jobs.shift()!, end = () => { const n = this.left.get(t); if (n === undefined) return; if (n <= 1) { this.finish(t); this.left.delete(t); } else this.left.set(t, n - 1); };
      const j0 = performance.now(); const note = (kind: string) => { const ms = performance.now() - j0; if (ms >= 5) { this.slow.push([s.name, t.key, kind, +ms.toFixed(1), +(performance.now() / 1000).toFixed(1)]); if (this.slow.length > 60) this.slow.shift(); } };
      try { const r = s.onTile!(t); note('sync'); if (r) { this.busy++; r.catch((e) => console.error(`[${s.name}] ${t.key}`, e)).finally(() => { this.busy--; end(); }); } else end(); } catch (e) { console.error(`[${s.name}] ${t.key}`, e); end(); }
    }
  }
  private finish(tile: TileData) {
    const uploads = this.ctx.uploads;
    if (uploads || this.hold()) this.fin.push({ tile, scan: (uploads?.frame ?? 0) + 1 });
    else tile.done = true;
  }
  private async load(k: string) {
    this.loading.add(k);
    try { const { meta, arrays } = await takeTile(k), [tx, tz] = k.split('_').map(Number), T = this.ctx.index.tile, t = { live: true, done: false, key: k, tx, tz, ox: tx * T, oz: tz * T, meta, ...arrays } as TileData; if (this.dist(k) > this.ctx.radius + 1.6) return; this.ctx.tiles.set(k, t); this.ready++; this.failed.delete(k); const js = this.systems.filter((s) => s.onTile).map((s) => ({ t, s, d: 0 })); if (!js.length) this.finish(t); else this.left.set(t, js.length); this.jobs.push(...js); }
    catch (e) { const n = (this.failed.get(k)?.[0] ?? 0) + 1; this.failed.set(k, [n, performance.now() + Math.min(30000, 500 * 2 ** n)]);
      if (n === 3) {
        const [x, z] = k.split('_').map(Number), T = this.ctx.index.tile, p = this.ctx.player.pos;
        if (Math.abs(x - Math.floor(p.x / T)) <= 1 && Math.abs(z - Math.floor(p.z / T)) <= 1)
          this.ctx.emit('missingStreet', k);
      }
      if (n < 3) console.warn('[world] retry', k, e); else console.error('[world]', k, e); } finally { this.loading.delete(k); }
  }
}
