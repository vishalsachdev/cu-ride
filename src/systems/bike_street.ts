import { phone } from '../core/device';
import { readCut, waysByTile, WAY_TILE, type Way } from '../core/cut';
import { DATA } from '../core/world';

/**
 * Street lookup built from graph.cut (OSM centrelines). Used for steering assist and for putting the rider back on a street.
 * Segments are binned on a 32 m grid; the build is spread over several frames so it never causes a hitch.
 */
const KINDS = /^(residential|tertiary|secondary|primary|unclassified|living_street|service|cycleway|path|pedestrian|track|busway)$/;
export interface Hit { x: number; z: number; /** unit tangent of the segment */ tx: number; tz: number; d: number; w: number; kind: string }
export function createStreets() {
  const C = 32, grid = new Map<number, number[]>(), key = (i: number, j: number) => (i + 2048) * 4096 + j + 2048;
  let local: Map<string, Way[]> | undefined, all: Way[] = [], lastKey = '';
  let segs = new Float32Array(0), width: number[] = [], kinds: string[] = [], n = 0, edges: Way[] = [], at = 0, ready = false;
  const out: Hit = { x: 0, z: 0, tx: 0, tz: 1, d: 0, w: 0, kind: '' };
  async function load() {
    const g = (await readCut(DATA + 'graph.cut')).meta as { edges: Way[] };
    if (phone) { all = g.edges; local = waysByTile(all); ready = true; return; }
    prepare(g.edges);
  }
  function prepare(ways: Way[]) {
    edges = ways.filter(e => KINDS.test(e.h));
    grid.clear();
    at = n = 0;
    let total = 0; for (const e of edges) total += e.p.length / 2 - 1; segs = new Float32Array(total * 4); width = new Array(total); kinds = new Array(total);
  }
  void load().catch(error => console.warn('[bike] no street assist', error));
  function build(budget:number) {
    const stop = Math.min(edges.length, at + budget);
    for (; at < stop; at++) {
      const e = edges[at], p = e.p;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const k = n++; segs[k * 4] = p[i]; segs[k * 4 + 1] = p[i + 1]; segs[k * 4 + 2] = p[i + 2]; segs[k * 4 + 3] = p[i + 3]; width[k] = e.w ?? 4; kinds[k] = e.h;
        for (let a = Math.floor(Math.min(p[i], p[i + 2]) / C); a <= Math.floor(Math.max(p[i], p[i + 2]) / C); a++) for (let b = Math.floor(Math.min(p[i + 1], p[i + 3]) / C); b <= Math.floor(Math.max(p[i + 1], p[i + 3]) / C); b++) { const q = key(a, b); let l = grid.get(q); if (!l) grid.set(q, (l = [])); l.push(k); }
      }
    }
    if (at >= edges.length) { ready = true; edges = []; }
  }
  return {
    get ready() { return ready; },
    /** call once per frame: indexes a slice of edges */
    build(budget = 2500) {
      if (!ready && edges.length) build(budget);
    },
    /**
     * Nearest street to (x,z) within maxD, preferring a tangent that agrees with heading (radians, 0 north, clockwise).
     * Returns a shared object: read it before the next call.
     */
    nearest(x: number, z: number, maxD: number, heading?: number): Hit | null {
      if (!ready) return null;
      const r = Math.ceil(maxD / C), ci = Math.floor(x / C), cj = Math.floor(z / C); let best = 1e9;
      // Phone assist normally searches 10 m. Keep one tile of 32 m bins,
      // including adjacent cells. Wide diagnostic queries can span tiles.
      if (local) {
        const wide = (r + 1) * C > 100;
        const k = wide ? '*' : Math.floor(x / WAY_TILE) + '_' + Math.floor(z / WAY_TILE);
        if (lastKey !== k) {
          prepare(wide ? all : local.get(k) ?? []);
          build(Infinity);
          lastKey = k;
        }
      }
      const hx = heading === undefined ? 0 : Math.sin(heading), hz = heading === undefined ? 0 : -Math.cos(heading);
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        const l = grid.get(key(i, j)); if (!l) continue;
        for (const k of l) {
          const ax = segs[k * 4], az = segs[k * 4 + 1], ex = segs[k * 4 + 2] - ax, ez = segs[k * 4 + 3] - az, ll = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / ll)), px = ax + ex * t, pz = az + ez * t, d = Math.hypot(x - px, z - pz);
          if (d > maxD) continue; const L = Math.sqrt(ll); let tx = ex / L, tz = ez / L; let cost = d;
          if (heading !== undefined) { const dot = tx * hx + tz * hz; if (dot < 0) { tx = -tx; tz = -tz; } cost += (1 - Math.abs(dot)) * 6; }
          if (cost < best) { best = cost; out.x = px; out.z = pz; out.tx = tx; out.tz = tz; out.d = d; out.w = width[k]; out.kind = kinds[k]; }
        }
      }
      return best < 1e9 ? out : null;
    },
  };
}
