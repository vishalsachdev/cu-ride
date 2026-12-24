import { workAt } from './land_rules';
import { readCut, waysByTile, WAY_TILE, type Way } from '../core/cut';
import { DATA } from '../core/world';

/**
 * Drivable street network for traffic, built from graph.cut (OSM centrelines).
 * A "directed approach" is edge*2+dir (dir 0 runs a to b). A Path is one lane of one approach, offset to the right of the centreline,
 * or a short connector curve through a junction. Cars follow Paths; everything is cached because the same lanes are driven again and again.
 */
const DRIVE = new Set(['residential', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street', 'secondary_link', 'primary_link', 'tertiary_link', 'busway']);
const MPH: Record<string, number> = { primary: 40, secondary: 35, tertiary: 30, residential: 25, unclassified: 25, living_street: 15, primary_link: 30, secondary_link: 25, tertiary_link: 25, busway: 30 };
/** how much traffic a road class attracts, for spawning and for route choice */
export const ROAD_WEIGHT: Record<string, number> = { primary: 3, secondary: 2.4, tertiary: 1.6, residential: 0.5, unclassified: 0.8, living_street: 0.15, primary_link: 1, secondary_link: 1, tertiary_link: 1, busway: 0.6 };
/** a street that runs through a fenced work site is closed to cars */
const inSite = (p: number[]) => { for (let k = 0; k + 3 < p.length; k += 2) { const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], n = Math.ceil(Math.hypot(dx, dz) / 4) || 1; for (let i = 0; i <= n; i++) if (workAt(p[k] + dx * i / n, p[k + 1] + dz * i / n, 0.5)) return true; } return false; };
export interface Edge { id: number; a: number; b: number; p: number[]; len: number; h: string; w: number; lanes: number; one: 0 | 1 | -1; v: number; bus: boolean; bl?: string; n?: string; /** cycleway: cyclists only */ bike: boolean; /** lanes along the way, against it, and in the middle for both (0 or 1), from OSM lane tags; absent where OSM has none */ ln?: [number, number, number]; /** turns per lane along and against the way, leftmost first: 'l|t|tr' */ turns?: [string, string]; /** service road that only a bus route uses */ svc?: boolean }
/** a bus route from OSM: directed approaches in driving order; stops = [index into ap, metres from the start of that approach] flat */
export interface BusRoute { ref: string; name: string; ap: number[]; len: number; stops: number[]; /** metres from the start of the route to each approach */ cum: number[] }
export interface Path { /** metres right of the centre line (lanes only) */ off?: number; key: string; n: number; xz: Float32Array; tan: Float32Array; cum: Float32Array; len: number; ap: number; node: number; lane: number; /** usable range along an edge path (connectors overlap the ends) */ s0: number; s1: number; conn: boolean; v: number; turn: number; edge: Edge | null; /** connector only: metres it eats from the end of the incoming lane and the start of the outgoing lane */ ta: number; tb: number }
export const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Net {
  edges: Edge[] = []; nodes: number[][] = []; out = new Map<number, number[]>(); /** approaches a cyclist may take: cycleways and road lanes marked with a bike lane */ outBike = new Map<number, number[]>(); private grid = new Map<number, number[]>(); private paths = new Map<string, Path>();
  /** stop signs: approach -> 'stop' | 'yield'; signals: node -> {ref: heading of the first approach} */
  deg: Uint8Array = new Uint8Array(0); /** drivable edges meeting at each node: 3 or more is a real junction */ dd: Uint8Array = new Uint8Array(0); /** junction cluster per node: nodes joined by drivable edges under 26 m share one id, so a car holds them together (no gridlock between close junctions) */ cluster: Int32Array = new Int32Array(0); private cross = new Map<number, number>();
  /** rank of a street where no sign or signal is mapped: the larger road goes first */ static rank(h: string) { return h.startsWith('primary') || h.startsWith('trunk') ? 4 : h.startsWith('secondary') ? 3 : h.startsWith('tertiary') ? 2 : h === 'service' ? 0 : 1; }
  /** highest rank of the streets that arrive at a node */ top: Uint8Array = new Uint8Array(0);
  stops = new Map<number, 'stop' | 'yield'>(); signals = new Map<number, { ref: number; off: number }>();
  routes: BusRoute[] = []; /** 1 for approaches that lead only to an end */ dead = new Uint8Array(0);
  static async load(): Promise<Net> {
    const n = new Net(), extra = fetch(new URL('models/cars/lanes.json', document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<{ lanes: Record<string, [number, number, number, string, string]>; routes: BusRoute[] } | null>, g = (await readCut(DATA + 'graph.cut')).meta as { nodes: number[][]; edges: any[] }, bus = new Set<number>(await fetch(new URL('models/cars/bus.json', document.baseURI)).then((r) => r.json()).catch(() => []));
    n.nodes = g.nodes; n.deg = new Uint8Array(g.nodes.length); n.dd = new Uint8Array(g.nodes.length);
    for (const e of g.edges) { n.deg[e.a]++; n.deg[e.b]++; if (e.x) { const p = e.p as number[]; for (let k = 0; k + 3 < p.length; k += 2) { const ck = Net.K(Math.floor((p[k] + p[k + 2]) / 64), Math.floor((p[k + 1] + p[k + 3]) / 64)), cl = n.crossSeg.get(ck), sg = [p[k], p[k + 1], p[k + 2], p[k + 3]]; if (cl) cl.push(sg); else n.crossSeg.set(ck, [sg]); const L = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]), m = Math.max(1, Math.ceil(L / 2)); for (let q = 0; q <= m; q++) { const x = p[k] + ((p[k + 2] - p[k]) * q) / m, z = p[k + 1] + ((p[k + 3] - p[k + 1]) * q) / m, key = Net.K(Math.floor(x / 8), Math.floor(z / 8)); n.cross.set(key, (n.cross.get(key) ?? 0) + 1); } } } }
    const X = await extra, busSvc = new Set<number>(); if (X) for (const q of X.routes) for (const a of q.ap) if (g.edges[a >> 1]?.h === 'service') busSvc.add(a >> 1);
    g.edges.forEach((e, i) => {
      const bikeE = e.h === 'cycleway', svc = busSvc.has(i); if (!DRIVE.has(e.h) && !bikeE && !svc) return; const p = e.p as number[]; let len = 0; for (let k = 2; k < p.length; k += 2) len += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]); if (len < 0.5) return;
      const w = e.w ?? 6, lanes = e.l ?? (w >= 14 ? 5 : w >= 12 ? 4 : 2), v = (e.ms ?? MPH[e.h] ?? 25) * 0.447;
      const ed: Edge = { id: i, a: e.a, b: e.b, p, len, h: e.h, w, lanes, one: e.o ?? 0, v: bikeE ? 5 : v, bus: bus.has(i), bl: e.bl, n: e.n, bike: bikeE }; n.edges[i] = ed; const q = X?.lanes[i]; if (q) { ed.ln = [q[0], q[1], q[2]]; if (q[3] || q[4]) ed.turns = [q[3], q[4]]; } if (svc || (!bikeE && inSite(p))) { ed.svc = true; ed.v = 5; return; }
      if (!bikeE) { n.dd[ed.a]++; n.dd[ed.b]++; }
      for (const d of [0, 1]) { if ((d === 0 && ed.one === -1) || (d === 1 && ed.one === 1)) continue; const s = d ? ed.b : ed.a; if (!bikeE) { let l = n.out.get(s); if (!l) n.out.set(s, (l = [])); l.push(i * 2 + d); } if (bikeE || (e.bl && e.bl.includes(d ? 'L' : 'R'))) { let l = n.outBike.get(s); if (!l) n.outBike.set(s, (l = [])); l.push(i * 2 + d); } }
      for (let k = 0; k + 3 < p.length; k += 2) { const L = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]), m = Math.max(1, Math.ceil(L / 32)); for (let q = 0; q <= m; q++) n.cell(p[k] + ((p[k + 2] - p[k]) * q) / m, p[k + 1] + ((p[k + 3] - p[k + 1]) * q) / m, i); }
    });
    if (X) { n.routes = X.routes.filter((q) => q.ap.every((a) => n.edges[a >> 1])); for (const q of n.routes) { q.cum = []; let s = 0; for (const a of q.ap) { q.cum.push(s); s += n.edges[a >> 1].len; } q.len = s; } }
    n.waysByTile = waysByTile(g.edges);
    { // approaches from which every way ends (a cul-de-sac, the edge of the map): nobody is sent or put there, or it would arrive at a place with no way on
      n.dead = new Uint8Array(g.edges.length * 2); const into = new Map<number, number[]>(), left = new Int32Array(g.edges.length * 2), todo: number[] = [];
      for (const l of n.out.values()) for (const a of l) { const o = n.out.get(n.end(a)) ?? []; left[a] = o.length - (o.includes(a ^ 1) ? 1 : 0); if (!left[a]) todo.push(a); const q = into.get(n.end(a)); if (q) q.push(a); else into.set(n.end(a), [a]); }
      while (todo.length) { const a = todo.pop()!; if (n.dead[a]) continue; n.dead[a] = 1; for (const b of into.get(n.start(a)) ?? []) if (b !== (a ^ 1) && --left[b] === 0) todo.push(b); }
    }
    n.top = new Uint8Array(g.nodes.length); for (const e of n.edges) if (e && !e.bike && !e.svc) { const r = Net.rank(e.h); n.top[e.a] = Math.max(n.top[e.a], r); n.top[e.b] = Math.max(n.top[e.b], r); }
    n.cluster = new Int32Array(g.nodes.length).map((_, i) => i); const find = (a: number): number => { while (n.cluster[a] !== a) { n.cluster[a] = n.cluster[n.cluster[a]]; a = n.cluster[a]; } return a; };
    for (const e of n.edges) if (e && !e.bike && !e.svc && e.len < 26 && n.dd[e.a] >= 3 && n.dd[e.b] >= 3) n.cluster[find(e.a)] = find(e.b);
    { // junction nodes closer than 16 m are one junction too, also when a crossing node splits the link between them: a car must not stop in the first to wait for the second
      const cell = new Map<number, number[]>(), J: number[] = [], nb = (i: number, f: (j: number, d: number) => void) => { const [x, z] = n.nodes[i]; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of cell.get(Net.K(Math.floor(x / 16) + a, Math.floor(z / 16) + b)) ?? []) if (j !== i) { const d = Math.hypot(n.nodes[j][0] - x, n.nodes[j][1] - z); if (d < 16) f(j, d); } };
      for (let i = 0; i < n.nodes.length; i++) if (n.dd[i] >= 3) { J.push(i); const k = Net.K(Math.floor(n.nodes[i][0] / 16), Math.floor(n.nodes[i][1] / 16)), l = cell.get(k); if (l) l.push(i); else cell.set(k, [i]); }
      const via = new Map<number, number[]>(); for (const e of n.edges) if (e && !e.bike && !e.svc && e.len < 16) for (const [s, t] of [[e.a, e.b], [e.b, e.a]]) if (n.dd[s] >= 3 && n.dd[t] === 2) { const l = via.get(t); if (l) l.push(s); else via.set(t, [s]); }
      for (const [m, l] of via) if (l.length > 1 && Math.hypot(n.nodes[l[0]][0] - n.nodes[l[1]][0], n.nodes[l[0]][1] - n.nodes[l[1]][1]) < 26) for (const j of l) n.cluster[find(m)] = find(j);
      for (const i of J) nb(i, (j) => { n.cluster[find(i)] = find(j); });
    }
    for (let i = 0; i < n.cluster.length; i++) n.cluster[i] = find(i);
    return n;
  }
  /** true when a footway or cycleway crossing mapped in OSM passes within about r metres */
  crossingNear(x: number, z: number, r: number) { for (let a = Math.floor((x - r) / 8); a <= Math.floor((x + r) / 8); a++) for (let b = Math.floor((z - r) / 8); b <= Math.floor((z + r) / 8); b++) if (this.cross.has(Net.K(a, b))) return true; return false; }
  private waysByTile = new Map<string, Way[]>();
  private parkingGrids = new Map<string, Map<number, number[]>>();
  /** depth in metres of a body L x W at (x, z, h) in another one, 0 when apart */
  static depth(x: number, z: number, h: number, L: number, W: number, x2: number, z2: number, h2: number, L2: number, W2: number) {
    const dx = x2 - x, dz = z2 - z, c = Math.abs(Math.cos(h - h2)), s = Math.abs(Math.sin(h - h2)); let m = 9;
    for (const [q, a, b, a2, b2] of [[h, L, W, L2, W2], [h2, L2, W2, L, W]]) { const f = Math.sin(q), g = -Math.cos(q); m = Math.min(m, (a + a2 * c + b2 * s) / 2 - Math.abs(dx * f + dz * g), (b + a2 * s + b2 * c) / 2 - Math.abs(-dx * g + dz * f)); if (m <= 0) return 0; } return m;
  }
  /** does a lorry that drives along these lanes sweep over the body: on a straight the strip beside the line is enough, in a bend its corners swing out */
  static swept(g: Map<number, number[]>, x: number, z: number, h: number, L: number, W: number) {
    for (let i = Math.floor((x - 18) / 32); i <= Math.floor((x + 18) / 32); i++) for (let j = Math.floor((z - 18) / 32); j <= Math.floor((z + 18) / 32); j++) { const l = g.get(Net.K(i, j)); if (l) for (let k = 0; k < l.length; k += 5) {
      const dx = l[k + 2] - l[k], dz = l[k + 3] - l[k + 1], d = Math.hypot(dx, dz) || 1, q = Math.atan2(dx, -dz), deep = Math.abs(Math.sin(q - h)) < 0.03 ? 0.2 /* beside it on a straight or a gentle bend: a mirror's width */ : 0.12; const u = Math.max(0, Math.min(d, ((x - l[k]) * dx + (z - l[k + 1]) * dz) / d)); if (Math.hypot(l[k] + dx / d * u - x, l[k + 1] + dz / d * u - z) > 7) continue;
      for (let s = Math.max(0, u - 8); s <= Math.min(d, u + 8) + 0.5; s += 0.75) { const w = Math.min(s, d); if (Net.depth(l[k] + dx / d * w, l[k + 1] + dz / d * w, q, 7.7, 2.5, x, z, h, L, W) > deep) return true; } } } return false;
  }
  /** metres that must stay free beside the line of a way: 1.5 on each side of anything that is driven on (a 3 m lane), 1 for cycleways, 0.6 for walks */
  static clearOf(h: string) { return h === 'cycleway' ? 1 : /^(footway|path|pedestrian|steps|corridor|bridleway|track)$/.test(h) ? 0.6 : 1.5; }
  // Only parking uses this fine grid. Query at the actual stall, even for a
  // kerbside row owned by a different tile. The 100 m margin covers the
  // 18 m search plus the full 32 m cells indexed by segment midpoints.
  ways(x: number, z: number) {
    const key = Math.floor(x / WAY_TILE) + '_' + Math.floor(z / WAY_TILE);
    const hit = this.parkingGrids.get(key);
    if (hit) return hit;
    const g = new Map<number, number[]>();
    for (const e of this.waysByTile.get(key) ?? []) {
      const p = e.p, c = Net.clearOf(e.h);
      for (let k = 0; k + 3 < p.length; k += 2) {
        const dx = p[k+2] - p[k], dz = p[k+3] - p[k+1], m = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 24));
        for (let q = 0; q < m; q++) {
          const x0 = p[k] + dx * q / m, z0 = p[k+1] + dz * q / m;
          const x1 = p[k] + dx * (q+1) / m, z1 = p[k+1] + dz * (q+1) / m;
          const K = Net.K(Math.floor((x0+x1) / 64), Math.floor((z0+z1) / 64)); // midpoint in 32 m cells
          let list = g.get(K);
          if (!list) g.set(K, list = []);
          list.push(x0, z0, x1, z1, c);
        }
      }
    }
    if (this.parkingGrids.size >= 12) this.parkingGrids.delete(this.parkingGrids.keys().next().value!);
    this.parkingGrids.set(key, g);
    return g;
  }
  /** where cars drive within r metres of a point, in the format of ways(): every lane and every turn, with the metres that must stay free beside its line (half a car and a hand; more where a bus runs, more in turns, where the tail cuts the corner). For the parked cars: a street with OSM lane tags has its lanes where the paint is, and that can be the kerb. In slices of 3 ms */
  async lanes(cx: number, cz: number, r: number) {
    const g = new Map<number, number[]>(), seen = new Set<number>(); let t0 = performance.now(); this.near(cx, cz, r, (e) => { if (!e.bike) seen.add(e.id); });
    // a long street that belongs to this tile (its middle point is here) has its parked cars far outside too: the lanes that meet it there count as well
    for (const id of [...seen]) { const p = this.edges[id].p, m = (p.length / 4 | 0) * 2; if (Math.max(Math.abs(p[m] - cx), Math.abs(p[m + 1] - cz)) > r * 0.72) continue; for (let k = 0; k + 3 < p.length; k += 2) { const L = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]), n = Math.max(1, Math.ceil(L / 40)); for (let i = 0; i <= n; i++) { const x = p[k] + (p[k + 2] - p[k]) * i / n, z = p[k + 1] + (p[k + 3] - p[k + 1]) * i / n; if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) > r - 45) this.near(x, z, 30, (e) => { if (!e.bike) seen.add(e.id); }); } } }
    const add = (p: Path, c: number) => { for (let i = 1; i < p.n; i++) { const x0 = p.xz[i * 2 - 2], z0 = p.xz[i * 2 - 1], dx = p.xz[i * 2] - x0, dz = p.xz[i * 2 + 1] - z0, m = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 24)); for (let q = 0; q < m; q++) { const u = q / m, w = (q + 1) / m, K = Net.K(Math.floor((x0 + dx * (u + w) / 2) / 32), Math.floor((z0 + dz * (u + w) / 2) / 32)); let l = g.get(K); if (!l) g.set(K, (l = [])); l.push(x0 + dx * u, z0 + dz * u, x0 + dx * w, z0 + dz * w, c); } } };
    for (const id of seen) { const e = this.edges[id];
      for (const d of [0, 1]) { if ((d === 0 && e.one === -1) || (d === 1 && e.one === 1)) continue; const ap = id * 2 + d, nl = this.lanesDir(e, d); if (e.svc && !this.routes.some((q) => q.ap.includes(ap))) continue;
        for (let l = 0; l < nl; l++) { const a = this.path(ap, l); add(a, e.bus || e.svc ? 1.25 : 1.04);
          for (const b of this.out.get(this.end(ap)) ?? []) { if (b === (ap ^ 1)) continue; const t = this.turnAt(ap, b); if (Math.abs(t) > 2.5 || (nl > 1 && ((t > 0.6 && l !== nl - 1) || (t < -0.6 && l !== 0)))) continue; const f = this.edges[b >> 1], nb = this.lanesDir(f, b & 1), lb = t > 0.6 ? nb - 1 : t < -0.6 ? 0 : Math.max(0, Math.min(nb - 1, nb - nl + l)), pb = this.path(b, lb), key = 'c' + a.key + '>' + pb.key, had = this.paths.has(key); add(this.connector(a, pb), e.bus && f.bus ? 1.7 : 1.35); if (!had) this.paths.delete(key); /* the store is for the ways that are driven */ }
        } }
      if (performance.now() - t0 > 3) { await new Promise((q) => setTimeout(q, 0)); t0 = performance.now(); }
    } return g;
  }
  /** narrower than this no car parks at the kerb: two lorries could not meet beside it */ static readonly PARK_W = 8.5;
  /** true when a body L x W at (x, z, heading) leaves every way near it its free strip */
  static waysFree(g: Map<number, number[]>, x: number, z: number, h: number, L: number, W: number) {
    const c = Math.sin(h), e = -Math.cos(h), a = L / 2, b = W / 2, i0 = Math.floor((x - 18) / 32), i1 = Math.floor((x + 18) / 32), j0 = Math.floor((z - 18) / 32), j1 = Math.floor((z + 18) / 32);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = g.get(Net.K(i, j)); if (l) for (let k = 0; k < l.length; k += 5) {
      const d = l[k + 4], ux = l[k] - x, uz = l[k + 1] - z, vx = l[k + 2] - x, vz = l[k + 3] - z, p0 = ux * c + uz * e, q0 = -ux * e + uz * c, p1 = vx * c + vz * e, q1 = -vx * e + vz * c, dp = p1 - p0, dq = q1 - q0; // the piece in the body's own frame
      if (Math.min(p0, p1) > a + d || Math.max(p0, p1) < -a - d || Math.min(q0, q1) > b + d || Math.max(q0, q1) < -b - d) continue;
      let t0 = 0, t1 = 1; for (const [s, ds, m] of [[p0, dp, a], [q0, dq, b]]) { if (Math.abs(ds) < 1e-9) { if (Math.abs(s) > m) t1 = -1; } else { const r0 = (-m - s) / ds, r1 = (m - s) / ds; t0 = Math.max(t0, Math.min(r0, r1)); t1 = Math.min(t1, Math.max(r0, r1)); } } if (t0 <= t1) return false; // the line runs through the body
      const end = (p: number, q: number) => Math.hypot(Math.max(0, Math.abs(p) - a), Math.max(0, Math.abs(q) - b)) < d; if (end(p0, q0) || end(p1, q1)) return false;
      const ll = dp * dp + dq * dq || 1; for (const sp of [a, -a]) for (const sq of [b, -b]) { const t = Math.max(0, Math.min(1, ((sp - p0) * dp + (sq - q0) * dq) / ll)); if (Math.hypot(p0 + dp * t - sp, q0 + dq * t - sq) < d) return false; }
    } } return true;
  }
  private static K = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
  private cell(x: number, z: number, id: number) { const k = Net.K(Math.floor(x / 64), Math.floor(z / 64)); let l = this.grid.get(k); if (!l) this.grid.set(k, (l = [])); if (l[l.length - 1] !== id) l.push(id); }
  /** edge ids whose geometry passes within about r of the point (callback may see an id twice) */
  near(x: number, z: number, r: number, f: (e: Edge) => void) {
    for (let a = Math.floor((x - r) / 64); a <= Math.floor((x + r) / 64); a++) for (let b = Math.floor((z - r) / 64); b <= Math.floor((z + r) / 64); b++) { const l = this.grid.get(Net.K(a, b)); if (l) for (const id of l) f(this.edges[id]); }
  }
  private sbs = new Map<number, number>(); /** crossings by the middle of each segment, 32 m cells */ private crossSeg = new Map<number, number[][]>();
  /** metres from the middle of the junction to the stop line of an approach: clear of the widest street that crosses it */
  setBack(ap: number) {
    let s = this.sbs.get(ap); if (s !== undefined) return s; const nd = this.end(ap), h = this.endHeading(ap); let half = 0;
    for (const o of this.out.get(nd) ?? []) { const p = this.path(o, 0), a = Math.atan2(p.tan[0], -p.tan[1]); if (Math.abs(Math.sin(a - h)) > 0.5) half = Math.max(half, this.edges[o >> 1].w / 2); }
    s = Math.max(7, Math.min(13, half + 1.6));
    // a footway or cycleway crosses just behind that line: wait before it, so the car does not stand across the path
    const [x, z] = this.nodes[nd], ux = -Math.sin(h), uz = Math.cos(h), cx = Math.floor(x / 32), cz = Math.floor(z / 32); let far = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of this.crossSeg.get(Net.K(cx + a, cz + b)) ?? []) {
      const ex = q[2] - q[0], ez = q[3] - q[1], D = ux * ez - uz * ex; if (Math.abs(D) < 0.5 * Math.hypot(ex, ez) || D === 0) continue; const wx = q[0] - x, wz = q[1] - z, d = (wx * ez - wz * ex) / D, t = (wx * uz - wz * ux) / D;
      if (t >= -0.1 && t <= 1.1 && d > s - 2 && d < s + 7) far = Math.max(far, d);
    }
    if (far) s = Math.max(s, far + 1.9); s = this.lineClear(ap, s); this.sbs.set(ap, s); return s;
  }
  private entries?: Map<number, number[]>;
  /** streets that leave a junction at a flat angle beside one that comes in: metres after the junction where the two still share the ground (filled when the line of the one that comes in is asked for) */
  readonly flat = new Map<number, number>();
  /** moves a stop line back until nobody who drives through the junction touches the car that waits there. Bodies never enter each other, so such a pair stood for good: the one in the junction waited for the one at the line and the other way round. Clear of a car always; of a lorry when four metres are enough */
  private lineClear(ap: number, s0: number, after = 8): number {
    const e = this.edges[ap >> 1], nd = this.end(ap), c = this.cluster[nd]; if (e.bike || e.svc || this.dd[nd] < 3 || this.cluster[this.start(ap)] === c) return s0;
    if (!this.entries) { this.entries = new Map(); for (const l of this.out.values()) for (const o of l) { const k = this.cluster[this.end(o)], q = this.entries.get(k); if (q) q.push(o); else this.entries.set(k, [o]); } }
    const nl = this.lanesDir(e, ap & 1), A = { x: 0, z: 0, tx: 0, tz: 0 }, B = { x: 0, z: 0, tx: 0, tz: 0 }, pose: number[] = [], lorry: number[] = [], out: number[] = [], [nx, nz] = this.nodes[nd];
    // every turn at every node of the junction, with 8 m of the lanes before and after it, driven on two axles
    for (const a of this.entries.get(c) ?? []) { if (a === ap) continue; const ea = this.edges[a >> 1], k = this.lanesDir(ea, a & 1), m = this.nodes[this.end(a)]; if (Math.abs(m[0] - nx) + Math.abs(m[1] - nz) > 45) continue;
      for (const b of this.out.get(this.end(a)) ?? []) { if (b === (a ^ 1) || b === ap) continue; const t = this.turnAt(a, b), eb = this.edges[b >> 1], nb = this.lanesDir(eb, b & 1); if (Math.abs(t) > 2.5) continue;
        for (let l = 0; l < k; l++) { if (k > 1 && ((t > 0.6 && l !== k - 1) || (t < -0.6 && l !== 0))) continue; const pa = this.path(a, l), pb = this.path(b, t > 0.6 ? nb - 1 : t < -0.6 ? 0 : Math.max(0, Math.min(nb - 1, nb - k + l))), key = 'c' + pa.key + '>' + pb.key, had = this.paths.has(key), q = this.connector(pa, pb); if (!had) this.paths.delete(key);
          const on = (d: number, o: typeof A) => (d < 0 ? Net.sample(pa, pa.len - q.ta + d, o) : d > q.len ? Net.sample(pb, q.tb + d - q.len, o) : Net.sample(q, d, o));
          for (let d = -6; d < q.len + after; d += 0.7) for (const [ax, list] of [[1.4, pose], [2.2, lorry]] as const) { on(d + ax, A); on(d - ax, B); const x = (A.x + B.x) / 2, z = (A.z + B.z) / 2; if (Math.abs(x - nx) + Math.abs(z - nz) < 26 + after) { list.push(x, z, Math.atan2(A.x - B.x, -(A.z - B.z))); if (list === pose) out.push(b); } } } } }
    const free = (s: number, L: number, W: number, pose: number[]) => { for (let l = 0; l < nl; l++) { const p = this.path(ap, l), at = p.len - s - 0.4 - 2.45; if (at < 2.5) return false; Net.sample(p, at, A); const h = Math.atan2(A.tx, -A.tz); for (let i = 0; i < pose.length; i += 3) if (Math.abs(pose[i] - A.x) + Math.abs(pose[i + 1] - A.z) < 9 && Net.depth(pose[i], pose[i + 1], pose[i + 2], L, W, A.x, A.z, h, 4.9, 2) > 0) return false; } return true; };
    const far = after > 8 ? 28 : 9; let s = s0; while (s < s0 + far && !free(s, 5, 2.15, pose)) s += 0.5;
    if (s >= s0 + far) return after > 8 ? s0 : this.lineClear(ap, s0, 32); // two streets that run into each other at a flat angle: the line goes back to where they part
    if (after > 8) { const hits = new Set<number>(); for (let l = 0; l < nl; l++) for (let q = s0; q < s; q += 1) { const p = this.path(ap, l); Net.sample(p, p.len - q - 2.85, A); const h = Math.atan2(A.tx, -A.tz); for (let i = 0; i < pose.length; i += 3) if (Math.abs(pose[i] - A.x) + Math.abs(pose[i + 1] - A.z) < 9 && Net.depth(pose[i], pose[i + 1], pose[i + 2], 5, 2.15, A.x, A.z, h, 4.9, 2) > 0) hits.add(out[i / 3]); } for (const b of hits) this.flat.set(b, Math.max(this.flat.get(b) ?? 0, s)); return s; }
    for (let q = s; q <= s + 4; q += 0.5) if (free(q, 7.7, 2.6, lorry)) return q; return s;
  }
  start(ap: number) { const e = this.edges[ap >> 1]; return ap & 1 ? e.b : e.a; }
  end(ap: number) { const e = this.edges[ap >> 1]; return ap & 1 ? e.a : e.b; }
  /** lanes in the direction of travel (rev: against the way) */
  lanesDir(e: Edge, rev: number | boolean = 0) { if (e.ln) return Math.max(1, rev && !e.one ? e.ln[1] : e.ln[0] || e.ln[1]); return e.one ? e.lanes : Math.max(1, Math.floor(e.lanes / 2)); }
  /** the turns a lane allows ('l', 't', 'r' letters), '' where OSM does not say */
  turnsOf(e: Edge, rev: number, lane: number) { const s = e.turns?.[rev && !e.one ? 1 : 0]; return s ? s.split('|')[lane] ?? '' : ''; }
  /** direction change from the end of approach a to the start of approach b, radians, right positive */
  turnAt(a: number, b: number) { const p = this.path(a, 0), q = this.path(b, 0); return wrapPi(Math.atan2(q.tan[0], -q.tan[1]) - Math.atan2(p.tan[p.n * 2 - 2], -p.tan[p.n * 2 - 1])); }
  /** one lane of one approach (0 = leftmost, -1 = the turn lane in the middle): polyline offset to the right of the centreline with smoothed tangents */
  path(ap: number, lane: number, bikeLat?: number): Path {
    const key = bikeLat === undefined ? ap + ':' + lane : ap + 'b' + lane, hit = this.paths.get(key); if (hit) return hit;
    if (this.paths.size > 6000) this.paths.clear(); // cheap eviction; lanes are rebuilt when needed again
    const e = this.edges[ap >> 1], rev = ap & 1, src = e.p, np = src.length / 2, nl = this.lanesDir(e, rev), laneW = e.h === 'residential' || e.h === 'living_street' ? 3.1 : 3.4;
    // room for a parked car at the kerb only where traffic_parked.ts parks any; everywhere else the lane keeps far enough from the centre line that two cars can meet (they used to stand nose to nose with 2 m between the lanes)
    const lane1 = !!e.bl?.includes(rev ? 'L' : 'R'), parks = !lane1 && e.w >= 8.5 && (e.h === 'residential' || e.h === 'tertiary' || e.h === 'unclassified' || e.h === 'living_street'), edge = e.w / 2 - (lane1 ? 2.65 : 1.1);
    // lanes with OSM tags sit where the paint is (same rule as pipeline/paint.py): the marked width shared evenly by all lanes
    let tagged: number | undefined; if (e.ln && bikeLat === undefined) { const [nf, nb, nm] = e.ln, nt = nf + nb + nm, rE = e.w / 2 - (e.bl?.includes('R') ? 1.6 : 0), lE = -e.w / 2 + (e.bl?.includes('L') ? 1.6 : 0), lw = (rE - lE) / nt; tagged = lane < 0 ? (rev ? -1 : 1) * (lE + lw * (nb + nm / 2)) : rev && !e.one ? -(lE + lw * (nb - lane - 0.5)) : (rev ? -1 : 1) * (rE - lw * (nf - lane - 0.5)); }
    const off = bikeLat !== undefined ? bikeLat : tagged !== undefined ? tagged : e.one ? (lane - (nl - 1) / 2) * laneW : nl === 1 ? Math.max(parks ? 1.05 : 1.45, Math.min(0.5 * laneW, edge, parks && e.w <= 10 ? e.w / 2 - 3.05 : 99)) : Math.max(1.45 + lane * 2.7, Math.min((lane + 0.5) * laneW, edge - (nl - 1 - lane) * Math.min(laneW, 3.1)));
    const P = new Float32Array(np * 2), T = new Float32Array(np * 2), cum = new Float32Array(np);
    for (let i = 0; i < np; i++) { const j = rev ? np - 1 - i : i; P[i * 2] = src[j * 2]; P[i * 2 + 1] = src[j * 2 + 1]; }
    const sd = (i: number, o: Float32Array = P) => { const dx = o[i * 2 + 2] - o[i * 2], dz = o[i * 2 + 3] - o[i * 2 + 1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    for (let i = 0; i < np; i++) { const a = i > 0 ? sd(i - 1) : sd(0), b = i < np - 1 ? sd(i) : a; let tx = a[0] + b[0], tz = a[1] + b[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; T[i * 2] = tx; T[i * 2 + 1] = tz; }
    if (e.one && bikeLat === undefined && !e.svc) { const q = this.tip(ap, P, np, lane ? this.path(ap, 0).off! : off, off, e, lane, key); if (q) return q; }
    const xz = new Float32Array(np * 2);
    for (let i = 0; i < np; i++) { const tx = T[i * 2], tz = T[i * 2 + 1], a = i > 0 ? sd(i - 1) : [tx, tz], miter = Math.min(1.5, 1 / Math.max(0.5, tx * a[0] + tz * a[1] > 0 ? Math.sqrt((1 + tx * a[0] + tz * a[1]) / 2) : 0.5)); xz[i * 2] = P[i * 2] - tz * off * miter; xz[i * 2 + 1] = P[i * 2 + 1] + tx * off * miter; }
    for (let i = 1; i < np; i++) cum[i] = cum[i - 1] + Math.hypot(xz[i * 2] - xz[i * 2 - 2], xz[i * 2 + 1] - xz[i * 2 - 1]);
    const p: Path = { off, key, n: np, xz, tan: T, cum, len: cum[np - 1], ap, node: this.end(ap), lane, s0: 0, s1: cum[np - 1], conn: false, v: e.v, turn: 0, edge: e, ta: 0, tb: 0 }; this.paths.set(key, p); return p;
  }
  /** where the two halves of a divided road come together, their inner lanes lay on top of each other (two lines that meet in one point, each with a lane on its left) and cars stood nose to nose. There all lanes move to the right as far as needed, until they run on into the lanes of the undivided street */
  private tip(ap: number, P: Float32Array, np: number, off0: number, off: number, e: Edge, lane: number, key: string): Path | null {
    const seg: number[] = [], need = 1.35, pts: number[] = [], sh: number[] = []; let mx = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < np; i++) { x0 = Math.min(x0, P[i * 2]); x1 = Math.max(x1, P[i * 2]); z0 = Math.min(z0, P[i * 2 + 1]); z1 = Math.max(z1, P[i * 2 + 1]); }
    const seen = new Set<number>(); this.near((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2 + 12, (o) => { if (seen.has(o.id)) return; seen.add(o.id); if (!o.one || o === e || o.bike || o.svc) return; const p = o.p; for (let k = 0; k + 3 < p.length; k += 2) o.one === 1 ? seg.push(p[k], p[k + 1], p[k + 2], p[k + 3]) : seg.push(p[k + 2], p[k + 3], p[k], p[k + 1]); }); if (!seg.length) return null;
    for (let i = 1; i < np; i++) { const ax = P[i * 2 - 2], az = P[i * 2 - 1], dx = P[i * 2] - ax, dz = P[i * 2 + 1] - az, l = Math.hypot(dx, dz) || 1, tx = dx / l, tz = dz / l, m = Math.max(1, Math.ceil(l / 3)); for (let k = i > 1 ? 1 : 0; k <= m; k++) { const x = ax + dx * k / m, z = az + dz * k / m; let D = 99;
      for (let q = 0; q < seg.length; q += 4) { const ex = seg[q + 2] - seg[q], ez = seg[q + 3] - seg[q + 1], L = Math.hypot(ex, ez) || 1; if ((ex * tx + ez * tz) / L > -0.8) continue; const u = Math.max(0, Math.min(1, ((x - seg[q]) * ex + (z - seg[q + 1]) * ez) / (L * L))), wx = seg[q] + ex * u - x, wz = seg[q + 1] + ez * u - z, d = Math.hypot(wx, wz); if (d < D && (d < 0.5 || (-wx * tz + wz * tx < 0 && Math.abs(wx * tx + wz * tz) < d * 0.6))) D = d; } // it runs the other way, on the left
      const s = Math.max(0, need - D / 2 - off0); mx = Math.max(mx, s); pts.push(x, z, tx, tz); sh.push(s); } }
    if (mx < 0.1) return null; const n = sh.length, xz = new Float32Array(n * 2), tan = new Float32Array(n * 2), cum = new Float32Array(n);
    for (let r = 0; r < 2; r++) for (let i = 1; i < n; i++) { const d = Math.hypot(pts[i * 4] - pts[i * 4 - 4], pts[i * 4 + 1] - pts[i * 4 - 3]) * 0.25; sh[i] = Math.max(sh[i], sh[i - 1] - d); const j = n - 1 - i, d2 = Math.hypot(pts[j * 4] - pts[j * 4 + 4], pts[j * 4 + 1] - pts[j * 4 + 5]) * 0.25; sh[j] = Math.max(sh[j], sh[j + 1] - d2); } // at most a quarter of a metre sideways per metre
    for (let i = 0; i < n; i++) { const o = off + sh[i]; xz[i * 2] = pts[i * 4] - pts[i * 4 + 3] * o; xz[i * 2 + 1] = pts[i * 4 + 1] + pts[i * 4 + 2] * o; if (i) cum[i] = cum[i - 1] + Math.hypot(xz[i * 2] - xz[i * 2 - 2], xz[i * 2 + 1] - xz[i * 2 - 1]); }
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = xz[b * 2] - xz[a * 2], dz = xz[b * 2 + 1] - xz[a * 2 + 1], l = Math.hypot(dx, dz) || 1; tan[i * 2] = dx / l; tan[i * 2 + 1] = dz / l; }
    const p: Path = { off, key, n, xz, tan, cum, len: cum[n - 1], ap, node: this.end(ap), lane, s0: 0, s1: cum[n - 1], conn: false, v: e.v, turn: 0, edge: e, ta: 0, tb: 0 }; this.paths.set(key, p); return p;
  }
  /** connector curve from the end of a to the start of b, replacing the last and first metres of the two lanes */
  connector(a: Path, b: Path): Path {
    const key = 'c' + a.key + '>' + b.key, hit = this.paths.get(key); if (hit) return hit;
    const aa = Net.sample(a, Math.max(0, a.len - 0.1), { x: 0, z: 0, tx: 0, tz: 0 }), bb = Net.sample(b, Math.min(b.len, 0.1), { x: 0, z: 0, tx: 0, tz: 0 }), turn = wrapPi(Math.atan2(bb.tx, -bb.tz) - Math.atan2(aa.tx, -aa.tz)), shift = Math.abs((bb.x - aa.x) * -aa.tz + (bb.z - aa.z) * aa.tx), base = Math.abs(turn) < 0.35 && shift > 1 ? 9 + shift * 2.2 : 5.5 + 5 * Math.min(1, Math.abs(turn) / 1.2); // a change of lane at a joint takes a longer, softer curve
    const ta = Math.min(base, a.len * 0.42), tb = Math.min(base, b.len * 0.42);
    const p0 = Net.sample(a, a.len - ta, { x: 0, z: 0, tx: 0, tz: 0 }), p3 = Net.sample(b, tb, { x: 0, z: 0, tx: 0, tz: 0 }), d = Math.hypot(p3.x - p0.x, p3.z - p0.z), k = d * (Math.abs(turn) > 0.5 ? 0.42 : 0.33), N = Math.max(4, Math.min(16, Math.ceil(d / 1.6)));
    const x1 = p0.x + p0.tx * k, z1 = p0.z + p0.tz * k, x2 = p3.x - p3.tx * k, z2 = p3.z - p3.tz * k, xz = new Float32Array((N + 1) * 2), T = new Float32Array((N + 1) * 2), cum = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t, c0 = u * u * u, c1 = 3 * u * u * t, c2 = 3 * u * t * t, c3 = t * t * t;
      xz[i * 2] = c0 * p0.x + c1 * x1 + c2 * x2 + c3 * p3.x; xz[i * 2 + 1] = c0 * p0.z + c1 * z1 + c2 * z2 + c3 * p3.z;
      const dx = 3 * u * u * (x1 - p0.x) + 6 * u * t * (x2 - x1) + 3 * t * t * (p3.x - x2), dz = 3 * u * u * (z1 - p0.z) + 6 * u * t * (z2 - z1) + 3 * t * t * (p3.z - z2), l = Math.hypot(dx, dz) || 1; T[i * 2] = dx / l; T[i * 2 + 1] = dz / l;
      if (i) cum[i] = cum[i - 1] + Math.hypot(xz[i * 2] - xz[i * 2 - 2], xz[i * 2 + 1] - xz[i * 2 - 1]);
    }
    const c: Path = { key, n: N + 1, xz, tan: T, cum, len: cum[N], ap: b.ap, node: a.node, lane: b.lane, s0: 0, s1: cum[N], conn: true, v: Math.min(a.v, b.v, Math.abs(turn) > 0.5 ? 3.2 + 2.2 / Math.max(0.4, Math.abs(turn) * 0.8) : 99), turn, edge: null, ta, tb };
    this.paths.set(key, c); return c;
  }
  private static out = { x: 0, z: 0, tx: 0, tz: 0 };
  /** position and smoothed unit tangent at distance s along a path (shared scratch object) */
  static sample(p: Path, s: number, o = Net.out) {
    s = s < 0 ? 0 : s > p.len ? p.len : s; let lo = 0, hi = p.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.cum[m] <= s) lo = m; else hi = m; }
    const l = p.cum[hi] - p.cum[lo] || 1, k = (s - p.cum[lo]) / l; o.x = p.xz[lo * 2] + (p.xz[hi * 2] - p.xz[lo * 2]) * k; o.z = p.xz[lo * 2 + 1] + (p.xz[hi * 2 + 1] - p.xz[lo * 2 + 1]) * k;
    let tx = p.tan[lo * 2] + (p.tan[hi * 2] - p.tan[lo * 2]) * k, tz = p.tan[lo * 2 + 1] + (p.tan[hi * 2 + 1] - p.tan[lo * 2 + 1]) * k; const n = Math.hypot(tx, tz) || 1; o.tx = tx / n; o.tz = tz / n; return o;
  }
  /** heading of the end of an approach, radians from north */
  endHeading(ap: number) { const p = this.path(ap, 0), t = Net.sample(p, p.len); return Math.atan2(t.tx, -t.tz); }
  /** a stop sign or signal belongs to the approach that ends at a nearby junction, with the sign on its right-hand side */
  nodeNear(x: number, z: number, r: number, f: (node: number) => void) { const seen = new Set<number>(); this.near(x, z, r, (e) => { for (const nd of [e.a, e.b]) { if (seen.has(nd)) continue; seen.add(nd); const q = this.nodes[nd]; if (Math.hypot(q[0] - x, q[1] - z) <= r) f(nd); } }); }
}
