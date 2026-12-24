import { readCut } from '../core/cut';
import { DATA } from '../core/world';
/**
 * Walkable network from graph.cut (OSM footways, paths, pedestrian streets, shared cycleways) plus a "how busy is it here" field
 * derived from Overture places (cafes, bars, campus buildings, shops ...). Nothing here is invented: every pedestrian lives on a mapped path.
 */
export interface Net {
  n: number; pts: Float32Array[]; cum: Float32Array[]; len: Float32Array; a: Int32Array; b: Int32Array; w: Float32Array; cross: Uint8Array; kind: Uint8Array; /** 1 = the way runs on a bridge or boardwalk */ bridge: Uint8Array;
  parks: number[][]; adj: Map<number, number[]>; cells: Map<number, number[]>; ok: Uint8Array; nodes: number[][];
  /** 0..1 crowd weight at a world point */ busy(x: number, z: number): number;
}
export const CELL = 32;
export const cellKey = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
const WALK = new Set(['footway', 'pedestrian', 'path', 'cycleway']);
export async function loadNet(sliced = false): Promise<Net> {
  const [{ meta }, places] = await Promise.all([readCut(DATA + 'graph.cut'), fetch(DATA + 'places.json').then((r) => r.json() as Promise<[string, string | null, number, number][]>)]);
  const keep = (meta.edges as any[]).filter((e) => WALK.has(e.h) && e.p.length >= 4 &&
    !e.tunnel && !['private', 'no', 'customers'].includes(e.foot ?? e.access)), n = keep.length;
  const net: Net = { n, pts: [], cum: [], len: new Float32Array(n), a: new Int32Array(n), b: new Int32Array(n), w: new Float32Array(n), cross: new Uint8Array(n), kind: new Uint8Array(n), bridge: new Uint8Array(n), adj: new Map(), cells: new Map(), parks: places.filter((q) => q[1] === 'park').map((q) => [q[2], q[3]]), ok: new Uint8Array(n), nodes: meta.nodes, busy: () => 0 };
  // A deferred build runs during the ride. Yield between batches and publish
  // only the complete network so no one can spawn on a half-indexed path.
  let start = performance.now();
  for (let i = 0; i < keep.length; i++) {
    if (sliced && !(i & 255) && performance.now()-start > 2) {
      await new Promise(resolve => setTimeout(resolve, 0));
      start = performance.now();
    }
    const e = keep[i];
    const p = Float32Array.from(e.p), m = p.length / 2, cum = new Float32Array(m); for (let k = 1; k < m; k++) cum[k] = cum[k - 1] + Math.hypot(p[2 * k] - p[2 * k - 2], p[2 * k + 1] - p[2 * k - 1]);
    net.pts.push(p); net.cum.push(cum); net.len[i] = cum[m - 1]; net.a[i] = e.a; net.b[i] = e.b; net.w[i] = e.w ?? 1.8; net.cross[i] = e.x ? 1 : 0; net.bridge[i] = e.bridge ? 1 : 0; net.kind[i] = e.h === 'cycleway' ? 1 : e.h === 'pedestrian' ? 2 : e.sw ? 3 : 0; // 3 = sidewalk along a street
    for (const nd of [e.a, e.b]) { let l = net.adj.get(nd); if (!l) net.adj.set(nd, (l = [])); l.push(i); }
    // register in every 32 m cell the polyline touches, sampled every 8 m so long edges do not skip cells
    const seen = new Set<number>(); for (let d = 0; d <= net.len[i] + 4; d += 8) { const q = Math.min(d, net.len[i]); let s = 1; while (s < m - 1 && cum[s] < q) s++; const t = (q - cum[s - 1]) / (cum[s] - cum[s - 1] || 1), x = p[2 * s - 2] + (p[2 * s] - p[2 * s - 2]) * t, z = p[2 * s - 1] + (p[2 * s + 1] - p[2 * s - 1]) * t, k = cellKey(Math.floor(x / CELL), Math.floor(z / CELL)); if (!seen.has(k)) { seen.add(k); let l = net.cells.get(k); if (!l) net.cells.set(k, (l = [])); l.push(i); } }
  }
  // crowd weight field from pipeline/people_busy.py: gzip(u8 grid), 32 m cells
  const bf = await (await fetch(DATA + 'people_busy.json')).json(), raw = Uint8Array.from(atob(bf.data), (c) => c.charCodeAt(0)), grid = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  net.busy = (x, z) => { const i = Math.floor((x - bf.x0) / bf.cell), j = Math.floor((z - bf.z0) / bf.cell); return i < 0 || j < 0 || i >= bf.w || j >= bf.h ? 0 : grid[j * bf.w + i] / 255; };
  return net;
}
