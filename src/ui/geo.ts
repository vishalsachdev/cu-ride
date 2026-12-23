import { readCut } from '../core/cut';
import { DATA } from '../core/world';
/** Street graph from public/data/graph.cut (OpenStreetMap): lookup of the street under the rider, cross streets, snapping, and bike routing. */
export interface Edge { a: number; b: number; p: number[]; h: string; w: number; n?: string; o?: number; l?: number; bl?: string; len?: number; bike?: number; facility?: 'path' | 'lane' | 'shared' }
export interface Graph { connected: Uint8Array; parking: number[][]; nodes: number[][]; edges: Edge[]; adj: number[][]; grid: Map<number, number[]> }
const CELL = 100, key = (cx: number, cz: number) => (cx + 128) * 512 + (cz + 128);
/** Lower is a bigger street: used to prefer the named main road over a footpath running beside it. */
const RANK: Record<string, number> = { motorway: 0, primary: 1, secondary: 2, tertiary: 3, unclassified: 4, residential: 4, living_street: 4, cycleway: 3, service: 6, pedestrian: 7, footway: 8, path: 8, track: 8, steps: 9, busway: 6 };
const ROAD = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'secondary_link', 'primary_link', 'tertiary_link']);
export const rank = (e: Edge) => RANK[e.h] ?? 6;
export const isRoad = (e: Edge) => ROAD.has(e.h);
/** Cost multiplier for a bike; Infinity means not rideable. Cycleways and quiet streets are cheapest. */
function bikeCost(e: Edge): number {
  if (!directions(e)) return Infinity;
  if (e.facility === 'path') return .8;
  if (e.facility === 'lane') return .9;
  switch (e.h) {
    case 'cycleway': return 0.8; case 'residential': case 'living_street': return e.bl ? 0.85 : 1; case 'tertiary': case 'unclassified': return e.bl ? 0.9 : 1.15; case 'secondary': return e.bl ? 1.1 : 1.6;
    case 'primary': return e.bl ? 1.4 : 2.6; case 'service': return 1.5; case 'pedestrian': case 'path': case 'track': return 2.2; case 'footway': return 3.2;
    case 'secondary_link': case 'tertiary_link': case 'primary_link': return 1.8; default: return Infinity; // steps, motorway, busway
  }
}
export const kindLabel = (e: Edge) => e.n ?? ({ cycleway: 'Bike path', footway: 'Footpath', path: 'Path', pedestrian: 'Pedestrian way', service: 'Service road', steps: 'Steps', track: 'Track' } as Record<string, string>)[e.h] ?? 'Street';
let graph: Graph | null = null, loading: Promise<Graph> | null = null;
export const getGraph = () => graph;
export function loadGraph(): Promise<Graph> {
  return loading ??= (async () => {
    const { meta } = await readCut(DATA + 'graph.cut'), nodes = meta.nodes as number[][], edges = meta.edges as Edge[];
    // Most junctions have only two or three neighbours. Size each list
    // exactly instead of growing tens of thousands of tiny arrays.
    const degree = new Uint32Array(nodes.length), grid = new Map<number, number[]>();
    await new Promise((r) => setTimeout(r)); // let a frame draw between decode and indexing
    for (const e of edges) { degree[e.a]++; degree[e.b]++; }
    const adj = Array.from(degree, n => new Array<number>(n));
    degree.fill(0);
    edges.forEach((e, i) => {
      adj[e.a][degree[e.a]++] = i; adj[e.b][degree[e.b]++] = i;
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const p = e.p;
      for (let k = 0; k < p.length; k += 2) { if (p[k] < x0) x0 = p[k]; if (p[k] > x1) x1 = p[k]; if (p[k + 1] < z0) z0 = p[k + 1]; if (p[k + 1] > z1) z1 = p[k + 1]; }
      // long edges: register each segment's cell instead of the whole bounding box
      if (x1 - x0 > 400 || z1 - z0 > 400) { const seen = new Set<number>(); for (let k = 0; k + 3 < p.length; k += 2) { const n = Math.ceil(Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]) / 50) + 1; for (let s = 0; s <= n; s++) { const t = s / n, kk = key(Math.floor((p[k] + (p[k + 2] - p[k]) * t) / CELL), Math.floor((p[k + 1] + (p[k + 3] - p[k + 1]) * t) / CELL)); if (!seen.has(kk)) { seen.add(kk); (grid.get(kk) ?? (grid.set(kk, []), grid.get(kk)!)).push(i); } } } return; }
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) { const kk = key(cx, cz); (grid.get(kk) ?? (grid.set(kk, []), grid.get(kk)!)).push(i); }
    });
    graph = { nodes, edges, adj, grid, connected: connected(edges, adj), parking: meta.parking ?? [] }; return graph;
  })().catch(error => {
    loading = null;
    throw error;
  });
}
const lengths = new WeakMap<Edge, number>();
export function edgeLen(e: Edge) {
  const cached = e.len ?? lengths.get(e);
  if (cached !== undefined) return cached;
  let s = 0;
  const p = e.p;
  for (let k = 0; k + 3 < p.length; k += 2) s += Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]);
  lengths.set(e, s);
  return s;
}
/** Closest point on a polyline: distance, segment index, parameter. */
export function nearOnEdge(e: Edge, x: number, z: number) {
  const p = e.p; let best = 1e9, seg = 0, tt = 0, px = 0, pz = 0;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], l2 = dx * dx + dz * dz, t = l2 ? Math.max(0, Math.min(1, ((x - p[k]) * dx + (z - p[k + 1]) * dz) / l2)) : 0, qx = p[k] + dx * t, qz = p[k + 1] + dz * t, d = Math.hypot(x - qx, z - qz);
    if (d < best) { best = d; seg = k / 2; tt = t; px = qx; pz = qz; }
  }
  return { d: best, seg, t: tt, x: px, z: pz };
}
/** Edge indices in the cells within radius r of a point. */
export function edgesNear(x: number, z: number, r: number, out: number[] = []): number[] {
  if (!graph) return out; out.length = 0; const seen = new Set<number>();
  for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) { const l = graph.grid.get(key(cx, cz)); if (l) for (const i of l) if (!seen.has(i)) { seen.add(i); out.push(i); } }
  return out;
}
const scratch: number[] = [];
export interface Here { edge: Edge; idx: number; d: number; seg: number; fx: number; fz: number }
/** The street the rider is on. A bigger named street within a few metres beats a footpath beside it. */
export function streetAt(x: number, z: number, maxD = 16): Here | null {
  if (!graph) return null; let best: Here | null = null, bs = 1e9;
  for (const i of edgesNear(x, z, maxD, scratch)) {
    const e = graph.edges[i]; if (e.h === 'steps' || e.h === 'busway' || e.h === 'motorway') continue; const r = nearOnEdge(e, x, z); if (r.d > maxD) continue;
    const score = r.d + (e.n ? 0 : 7) + rank(e) * 0.9; if (score < bs) { bs = score; best = { edge: e, idx: i, d: r.d, seg: r.seg, fx: 0, fz: 0 }; }
  }
  return best;
}
/** Next named street that crosses the current one ahead of the rider, within about 450 m. */
export function crossAhead(here: Here, x: number, z: number, hx: number, hz: number): { name: string; dist: number } | null {
  if (!graph) return null; const g = graph; let e = here.edge, from = x, fromZ = z, travelled = 0;
  const p = e.p, k = here.seg * 2, dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], ahead = dx * hx + dz * hz >= 0; // travelling toward node b?
  let node = ahead ? e.b : e.a, prev = here.idx;
  for (let hop = 0; hop < 6; hop++) {
    const np = g.nodes[node]; travelled += Math.hypot(np[0] - from, np[1] - fromZ); if (travelled > 450) return null; from = np[0]; fromZ = np[1];
    let cross: Edge | null = null, same: number | null = null;
    for (const j of g.adj[node]) { if (j === prev) continue; const o = g.edges[j]; if (o.n && o.n !== e.n && isRoad(o)) { if (!cross || rank(o) < rank(cross)) cross = o; } else if (o.n && o.n === e.n) same = j; else if (!o.n && same === null && o.h === e.h && !e.n) same = j; }
    if (cross && cross.n) return { name: cross.n, dist: travelled };
    if (same === null) return null; prev = same; e = g.edges[same]; node = e.a === node ? e.b : e.a;
  }
  return null;
}
/** Nearest point on a rideable edge: for placing the bike after a map click. Returns the heading along the street, facing the click. */
export function snap(x: number, z: number, maxD = 120): { x: number; z: number; heading: number } | null {
  if (!graph) return null; let best: { d: number; e: Edge; r: ReturnType<typeof nearOnEdge> } | null = null;
  for (let r = 40; r <= maxD && !best; r *= 2) for (const i of edgesNear(x, z, r, scratch)) { const e = graph.edges[i], c = bikeCost(e); if (!isFinite(c) || c > 2.7 || e.h === 'service') continue; const n = nearOnEdge(e, x, z); const sc = n.d + c * 3; if (n.d <= r && (!best || sc < best.d)) best = { d: sc, e, r: n }; }
  if (!best) return null; const p = best.e.p, k = best.r.seg * 2, dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], f = Math.atan2(dx, -dz);
  return { x: best.r.x, z: best.r.z, heading: directions(best.e) === 2 ? f + Math.PI : f };
}
// ---------------------------------------------------------------- routing
export interface Step { at: number; x: number; z: number; icon: 'left' | 'right' | 'straight' | 'flag'; text: string }
export interface Route {
  pts: number[]; cum: number[]; length: number; steps: Step[];
  /** Distance along the line to each waypoint, including the start. */
  stops: number[];
  /** One signed original edge index (one-based) per segment. */
  segments: number[];
}

// Older maps only have vehicle directions. Never assume footways are rideable.
function directions(e: Edge) {
  return e.bike ?? (isRoad(e) || e.h === 'cycleway' || e.h === 'service' ? (e.o === 1 ? 1 : e.o === -1 ? 2 : 3) : 0);
}
const allows = (e: Edge, from: number) => !!(directions(e) & (from === e.a ? 1 : 2));

// Largest strongly connected component (iterative Kosaraju). A stop must
// work as a departure too, even on loops or between two one-ways.
function connected(edges: Edge[], adj: number[][]) {
  const seen = new Uint8Array(adj.length), order: number[] = [];
  let largest: number[] = [];
  for (const reverse of [false, true]) {
    seen.fill(0);
    for (let i = adj.length - 1; i >= 0; i--) {
      const root = reverse ? order[i] : i;
      if (seen[root]) continue;
      const stack = [root], group: number[] = [];
      while (stack.length) {
        const n = stack.pop()!;
        if (n < 0) { order.push(~n); continue; }
        if (seen[n]) continue;
        seen[n] = 1;
        if (reverse) group.push(n); else stack.push(~n);
        for (const j of adj[n]) {
          const e = edges[j], m = e.a === n ? e.b : e.a;
          if (!seen[m] && allows(e, reverse ? m : n)) stack.push(m);
        }
      }
      if (group.length > largest.length) largest = group;
    }
  }
  seen.fill(0);
  for (const i of largest) seen[i] = 1;
  return seen;
}

function approach(g: Graph, [x, z]: [number, number]) {
  let best: { i: number; hit: ReturnType<typeof nearOnEdge> } | null = null, score = Infinity;
  for (const radius of [50, 150, 350]) {
    for (const i of edgesNear(x, z, radius, scratch)) {
      const e = g.edges[i];
      if (!g.connected[e.a] || !g.connected[e.b] || !directions(e)) continue;
      const hit = nearOnEdge(e, x, z), cost = hit.d + (e.h === 'service' ? 12 : 0);
      if (cost < score && hit.d <= radius) { score = cost; best = { i, hit }; }
    }
    if (score <= radius) break;
  }
  return best;
}

interface Link extends Edge { source: number }
interface Query { g: Graph; extra: Map<number, number[]>; links: Link[]; points: number[][] }

// Split blocks at the actual projections, locally to this search. Two
// addresses on one street needn't require riding to either end of it.
function insertStops(q: Query, wps: [number, number][]) {
  const { g, extra, links, points } = q, ids: number[] = [];
  const splits = new Map<number, { stop: number; hit: ReturnType<typeof nearOnEdge> }[]>();
  for (const [stop, wp] of wps.entries()) {
    const a = approach(g, wp);
    if (!a) return null;
    if (!splits.has(a.i)) splits.set(a.i, []);
    splits.get(a.i)!.push({ stop, hit: a.hit });
  }
  for (const [source, stops] of splits) {
    const e = g.edges[source], p = e.p;
    let a = e.a, first = 2, start = g.nodes[a];
    function add(b: number, end: number, xy: number[]) {
      if (a === b) return;
      const id = g.edges.length + links.length;
      links.push({ ...e, a, b, p: [...start, ...p.slice(first, end), ...xy], len: undefined, source });
      for (const n of [a, b]) {
        if (!extra.has(n)) extra.set(n, []);
        extra.get(n)!.push(id);
      }
      a = b; first = end; start = xy;
    }
    for (const { stop, hit } of stops.sort((a, b) => a.hit.seg - b.hit.seg || a.hit.t - b.hit.t)) {
      const xy = [hit.x, hit.z];
      if (Math.hypot(hit.x - start[0], hit.z - start[1]) < .01) ids[stop] = a;
      else if (hit.seg === p.length / 2 - 2 && hit.t === 1) ids[stop] = e.b;
      else {
        const b = g.nodes.length + points.length;
        points.push(xy); ids[stop] = b; add(b, 2 * hit.seg + 2, xy);
      }
    }
    add(e.b, p.length - 2, g.nodes[e.b]);
  }
  return ids;
}
const edgeAt = (q: Query, i: number) => q.g.edges[i] ?? q.links[i - q.g.edges.length];
const nodeAt = (q: Query, i: number) => q.g.nodes[i] ?? q.points[i - q.g.nodes.length];
/** Directed A* over the street graph with temporary links at the stops. */
function astar(q: Query, from: number, to: number) {
  const g = q.g, N = g.nodes.length + q.points.length, dist = new Float64Array(N).fill(Infinity), prevE = new Int32Array(N).fill(-1), done = new Uint8Array(N), tg = nodeAt(q, to);
  const heap: [number, number][] = []; // [f, node]
  const push = (f: number, n: number) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const hf = (n: number) => Math.hypot(nodeAt(q, n)[0] - tg[0], nodeAt(q, n)[1] - tg[1]) * 0.8; dist[from] = 0; push(hf(from), from);
  while (heap.length) {
    const [, n] = pop(); if (done[n]) continue; done[n] = 1; if (n === to) break;
    for (const ei of q.extra.has(n) ? (g.adj[n] ?? []).concat(q.extra.get(n)!) : g.adj[n]) {
      const e = edgeAt(q, ei);
      if (!allows(e, n)) continue;
      const m = e.a === n ? e.b : e.a, nd = dist[n] + edgeLen(e) * bikeCost(e);
      if (nd < dist[m]) { dist[m] = nd; prevE[m] = ei; push(nd + hf(m), m); }
    }
  }
  if (!done[to]) return null;
  const path: number[] = [];
  for (let n = to; n !== from;) {
    const ei = prevE[n], e = edgeAt(q, ei);
    path.push((ei + 1) * (e.b === n ? 1 : -1));
    n = e.a === n ? e.b : e.a;
  }
  return path.reverse();
}

export function positionAt(r: Route, s: number) {
  let lo = 0, hi = r.cum.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (r.cum[m] <= s) lo = m; else hi = m;
  }
  const t = Math.min(1, Math.max(0, (s - r.cum[lo]) / (r.cum[hi] - r.cum[lo] || 1)));
  return [0, 1].map(k => (1 - t) * r.pts[2 * lo + k] + t * r.pts[2 * hi + k]);
}

function instructions(g: Graph, r: Route, endName: string) {
  const { pts, cum, segments, steps } = r;
  const edge = (i: number) => g.edges[Math.abs(segments[i]) - 1];
  const label = (e: Edge) => e.n ?? (e.facility === 'path' ? 'the bike path' : 'the ' + kindLabel(e).toLowerCase());
  for (let i = 1; i < segments.length; i++) {
    if (segments[i] === segments[i - 1]) continue;
    const at = cum[i], x = pts[i * 2], z = pts[i * 2 + 1];
    // Measure over several metres so crossing offsets don't sound like turns.
    const [ax, az] = positionAt(r, at - 8), [bx, bz] = positionAt(r, at + 8);
    const a = Math.atan2(x - ax, az - z), b = Math.atan2(bx - x, z - bz);
    const angle = Math.atan2(Math.sin(b - a), Math.cos(b - a)) * 180 / Math.PI;
    const deg = Math.abs(angle), next = edge(i), prev = edge(i - 1);
    if (deg < 32 || (deg < 55 && prev.n && prev.n === next.n)) continue;
    // A reversal influences both sides of an adjacent short link. Announce
    // only the actual reversal rather than its neighbours as well.
    if (deg > 155 && segments[i] !== -segments[i - 1] && cum.some((s, k) =>
        Math.abs(s - at) < 8 && segments[k] === -segments[k - 1])) continue;
    const icon = angle > 0 ? 'right' : 'left';
    const verb = deg > 155 ? 'Make a U-turn' : deg > 110 ? 'Sharp ' + icon : deg < 50 ? 'Bear ' + icon : 'Turn ' + icon;
    const text = deg > 155 || (prev.n && prev.n === next.n) ? verb : verb + ' onto ' + label(next);
    const last = steps.at(-1);
    if (last && at - last.at < 12 && last.icon === icon && last.text !== 'Make a U-turn') {
      last.text = text; continue;
    }
    steps.push({ at, x, z, icon, text });
  }
  steps.push({ at: r.length, x: pts.at(-2)!, z: pts.at(-1)!, icon: 'flag', text: 'Arrive at ' + endName });
}

export function planRoute(wps: [number, number][], endName: string): Route | null {
  if (!graph || wps.length < 2) return null;
  const q: Query = { g: graph, extra: new Map(), links: [], points: [] };
  const ids = insertStops(q, wps);
  if (!ids) return null;
  const pts = [...nodeAt(q, ids[0])], cum = [0], stops = [0], segments: number[] = [];
  for (let i = 1; i < ids.length; i++) {
    const path = astar(q, ids[i - 1], ids[i]);
    if (!path) return null;
    for (const signed of path) {
      const id = Math.abs(signed) - 1, e = edgeAt(q, id), p = e.p, d = Math.sign(signed);
      const source = id < graph.edges.length ? id : q.links[id - graph.edges.length].source;
      for (let j = d > 0 ? 2 : p.length - 4; j >= 0 && j < p.length; j += d * 2) {
        const len = Math.hypot(p[j] - pts.at(-2)!, p[j + 1] - pts.at(-1)!);
        if (!len) continue;
        pts.push(p[j], p[j + 1]); cum.push(cum.at(-1)! + len); segments.push(d * (source + 1));
      }
    }
    stops.push(cum.at(-1)!);
  }
  const r: Route = { pts, cum, length: cum.at(-1)!, stops, segments, steps: [] };
  instructions(graph, r, endName);
  return r;
}

// Metres per second in dry, unsprinted runs (tools/routes_check.mjs).
const pace: Record<string, number> = {
  quad: 3122/462, engineering: 1015/158, green: 1815/260, urbana: 2548/383,
  parks: 1600/253, architecture: 2262/354, fitness: 14584/2083, family: 843/131,
};
export function rideTime(length: number, id = '') {
  const seconds = length / (pace[id] ?? (27789 / 4084));
  return seconds < 60 ? 'under 1 min' : 'about ' + Math.round(seconds / 60) + ' min';
}

/** OpenStreetMap at a place in the ride. Inverse of project() in src/layers/graphics.ts; the same sum is in hosting/public/tools/triage.mjs, where a test compares both ways. */
export function osmHere({ lat0, lon0 }: { lat0: number; lon0: number }, { x, z }: { x: number; z: number }) {
  const rad = Math.PI / 180, e2 = 0.00669437999014, a = 6378137; let lat = lat0, n = a;
  for (let i = 0; i < 6; i++) { const phi = lat * rad, m = a * (1 - e2) / (1 - e2 * Math.sin((lat + lat0) * rad / 2) ** 2) ** 1.5; n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2); lat = lat0 + (-z - x * x * Math.tan(phi) / (2 * n)) / (rad * m); }
  return `https://www.openstreetmap.org/#map=19/${lat.toFixed(5)}/${(lon0 + x / (rad * n * Math.cos(lat * rad))).toFixed(5)}`;
}
