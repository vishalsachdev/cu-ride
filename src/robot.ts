import type { Ctx } from './core/types';
import type { SolidsEx } from './core/solids';
import { readCut } from './core/cut';
import { DATA } from './core/world';

/**
 * Robot cyclist and trap finder. Loaded only through window.CU.robot(...) (tools/robot.mjs, tools/perf.mjs, tools/errs.mjs).
 * It drives the real bike through the input layer and watches the player, the camera, the streaming and the frame times.
 * Everything it learns goes into window.__rob (polled by the node side, so partial results survive a hang) and is returned at the end.
 *
 * Modes:  street (roads), lanes (bike lanes and cycleways), campus (footways and paths), alley (service lanes), wild (straight lines across lawns,
 *         alleys and building corners), route (fixed waypoint loop, used by perf.mjs).
 * fast:   no rendering, accelerated clock. Same physics and collision, the clock runs about 20x faster than real time.
 */
export interface Opt {
  seconds: number; seed?: number; x?: number; z?: number; mode?: string; fast?: boolean; view?: 'first' | 'chase'; label?: string; /** skip the pixel read-back (it stalls the GPU queue), used by perf.mjs */ noPixels?: boolean;
  /** keep the walk inside this box [x0,z0,x1,z1] */ box?: number[];
  /** waypoints for mode "route" (shortest paths on the graph, looped) */ route?: number[][];
}
export interface Finding { type: string; x: number; z: number; deg: number; t: number; sev: 1 | 2 | 3; detail: string; owner: string; n: number; surf?: number; blame?: string }
export interface Live { label: string; mode: string; fast: boolean; seconds: number; km: number; findings: Finding[]; cells: Record<string, number>; frames: Frames; hitches: Hitch[]; done: boolean; phase: string; edges: number; bumps: number; recovers: number; tiles: number; wallSeconds: number; calls: { mean: number; max: number }; tris: { mean: number; max: number }; cost: Record<string, { mean: number; max: number }> }
export interface Frames { n: number; p50: number; p95: number; p99: number; max: number; over16: number; over33: number }
export interface Hitch { x: number; z: number; ms: number; count: number; sys: string; calls: number; tris: number; pending: number; renderMs: number }

/** x, z and (for street waypoints) how far the point sits right of the street centreline */
type Pt = number[];
interface Edge { a: number; b: number; p: number[]; h: string; w: number; n?: string; bl?: string; sv?: string }
const TAU = Math.PI * 2, CELL = 64;
const ROAD = /^(residential|tertiary|secondary|unclassified|living_street|primary|secondary_link|tertiary_link)$/, WALK = /^(cycleway|path|pedestrian|footway)$/;
const KINDS: Record<string, (e: Edge) => boolean> = {
  street: (e) => ROAD.test(e.h) || /^(cycleway|path)$/.test(e.h),
  lanes: (e) => !!e.bl || e.h === 'cycleway' || (ROAD.test(e.h) && (e.w ?? 0) > 6),
  campus: (e) => WALK.test(e.h) || e.h === 'living_street',
  alley: (e) => e.h === 'service' && (e.sv === 'alley' || e.sv === undefined || e.sv === 'pipestem'),
  wild: (e) => e.h === 'service' || ROAD.test(e.h) || WALK.test(e.h),
  route: (e) => ROAD.test(e.h) || /^(cycleway|path|pedestrian|footway)$/.test(e.h),
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ownerOfSystem = (s: string) => (s === 'render' ? 'src/systems/post.ts (render cost, draw calls)' : s === 'other' ? 'unknown (GC, GPU upload or a worker message)' : `src/systems/${s}.ts`);

/** Minimal binary heap for Dijkstra on the graph. */
class Heap {
  private a: [number, number][] = [];
  get size() { return this.a.length; }
  push(k: number, v: number) { const a = this.a; a.push([k, v]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop(): [number, number] { const a = this.a, top = a[0], last = a.pop()!; if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
}

export async function robot(ctx: Ctx, drive: (c: any) => void, reset: (x: number, z: number, h: number) => void, opt: Opt): Promise<Live | any> {
  const CU = (window as any).CU, P = ctx.player, solids = ctx.solids as SolidsEx, mode = opt.mode ?? 'street', fast = !!opt.fast;
  if ((opt as any).cmd?.startsWith('alive:')) return (await import('./robot_alive')).alive(ctx, CU, (opt as any).cmd.slice(6), opt);
  if ((opt as any).cmd) return command(ctx, CU, (opt as any).cmd);

  // ---- graph: adjacency of the walkable kinds, optionally inside a box
  const g = (await readCut(DATA + 'graph.cut')).meta as { nodes: number[][]; edges: Edge[] };
  const keep = KINDS[mode] ?? KINDS.street, box = opt.box;
  const inBox = (n: number) => !box || (g.nodes[n][0] >= box[0] && g.nodes[n][1] >= box[1] && g.nodes[n][0] <= box[2] && g.nodes[n][1] <= box[3]);
  const adj = new Map<number, [Edge, boolean][]>(), add = (n: number, e: Edge, f: boolean) => { let l = adj.get(n); if (!l) adj.set(n, (l = [])); l.push([e, f]); };
  const adjAll = new Map<number, [Edge, boolean][]>(); // every kind, for route planning and wild alley targets
  for (const e of g.edges) {
    if (WALK.test(e.h) || ROAD.test(e.h) || e.h === 'service') { let l = adjAll.get(e.a); if (!l) adjAll.set(e.a, (l = [])); l.push([e, true]); l = adjAll.get(e.b); if (!l) adjAll.set(e.b, (l = [])); l.push([e, false]); }
    if (!keep(e) || !inBox(e.a) || !inBox(e.b)) continue;
    // bike-lane edges: only ride in the direction whose side has the lane
    if (mode === 'lanes' && e.bl && e.bl !== 'LR') { add(e.a, e, e.bl === 'R'); add(e.b, e, e.bl === 'L'); continue; }
    add(e.a, e, true); add(e.b, e, false);
  }
  const nearestNode = (x: number, z: number, map = adj) => { let at = -1, best = 1e18; for (const n of map.keys()) { const d = (g.nodes[n][0] - x) ** 2 + (g.nodes[n][1] - z) ** 2; if (d < best) { best = d; at = n; } } return at; };

  // ---- seeded random (park-miller)
  let seed = opt.seed ?? 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // ---- live record published for polling
  const live: Live = { label: opt.label ?? '', mode, fast, seconds: 0, km: 0, findings: [], cells: {}, frames: { n: 0, p50: 0, p95: 0, p99: 0, max: 0, over16: 0, over33: 0 }, hitches: [], done: false, phase: 'start', edges: 0, bumps: 0, recovers: 0, tiles: 0, wallSeconds: 0, calls: { mean: 0, max: 0 }, tris: { mean: 0, max: 0 }, cost: {} };
  (window as any).__rob = live;
  const T0 = performance.now(), seen = new Set<string>(), tileSet = new Set<string>(), unit = (x: number) => Math.round(x * 10) / 10;
  const deg = () => Math.round(((P.heading * 180) / Math.PI + 360) % 360);

  /** Finds out which data record is closest to the nearest solid, to name the file that makes it. */
  function blame(x: number, z: number): { what: string; owner: string; dist: number } | null {
    let bx = 0, bz = 0, bd = 1e9, bk = '', br = 0;
    solids.near(x, z, 3, (k, d, i) => {
      let cx: number, cz: number, r = 0;
      if (k) { const ax = d[i], az = d[i + 1], ex = d[i + 2] - ax, ez = d[i + 3] - az, l = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l)); cx = ax + ex * t; cz = az + ez * t; }
      else { cx = d[i]; cz = d[i + 1]; r = d[i + 2]; }
      const dd = Math.hypot(x - cx, z - cz) - r; if (dd < bd) { bd = dd; bx = cx; bz = cz; bk = k ? 'segment' : 'circle'; br = r; }
    });
    if (!bk) return null;
    const T = ctx.index.tile, tx = Math.floor(bx / T), tz = Math.floor(bz / T), t = ctx.tiles.get(tx + '_' + tz); if (!t) return { what: bk, owner: 'src/core/solids.ts', dist: bd };
    const lx = bx - t.ox, lz = bz - t.oz;
    // building ring edge within 0.8 m of the solid point
    for (const b of t.meta.b ?? []) { const p = b.p; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length, ax = p[i] / 100, az = p[i + 1] / 100, ex = p[j] / 100 - ax, ez = p[j + 1] / 100 - az, l = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((lx - ax) * ex + (lz - az) * ez) / l)); if (Math.hypot(lx - ax - ex * u, lz - az - ez * u) < 0.8) return { what: `building ${b.n ?? b.i}`, owner: ctx.hidden.has(b.i) ? 'src/systems/landmarks_core.ts or landmarks_venues.ts (hand-made landmark replaces this footprint)' : 'src/systems/buildings.ts (footprint wall)', dist: bd }; } }
    const tr = t.tr; if (tr) for (let i = 0; i < tr.length; i += 6) if (Math.hypot(tr[i] / 100 - lx, tr[i + 1] / 100 - lz) < 1.2) return { what: `tree (${ctx.index.species[tr[i + 4] - 1] ?? '?'}, ${(tr[i + 2] / 100).toFixed(1)} m)`, owner: 'src/systems/trees.ts (trunk solid; data D1 puts trees on roads)', dist: bd };
    for (const f of t.meta.f ?? []) for (let i = 2; i + 1 < f.length; i += 2) if (Math.hypot((f[i] as number) - lx, (f[i + 1] as number) - lz) < 1.5) return { what: `fence/${f[0]}`, owner: 'src/systems/props.ts (fence solids)', dist: bd };
    for (const p of t.meta.p ?? []) if (Math.hypot(p[1] - lx, p[2] - lz) < 1) return { what: `prop ${p[0]}`, owner: 'src/systems/props.ts', dist: bd };
    return { what: `${bk}${br ? ' r=' + br.toFixed(2) : ''} (no data record within 1 m)`, owner: br ? 'src/systems/bikeinfra.ts or trees.ts (circle solid)' : 'src/systems/landmarks_core.ts / venues (segment solid)', dist: bd };
  }

  /** Records one finding, once per type per 12 m cell (n counts repeats). */
  function note(type: string, sev: 1 | 2 | 3, detail: string, owner: string, x = P.pos.x, z = P.pos.z, extra?: Partial<Finding>) {
    // one record per building or tree blamed, one per 12 m cell otherwise; map-edge exits only once
    const bl = extra?.blame, key = type === 'left-map' ? type : bl && /^(building|tree)/.test(bl) ? `${type}|${bl}` : `${type}|${Math.floor(x / 12)}|${Math.floor(z / 12)}`;
    if (seen.has(key)) { const f = live.findings.find((q) => q.type === type && (bl ? q.blame === bl : Math.hypot(q.x - x, q.z - z) < 24)); if (f) f.n++; return; }
    seen.add(key); if (live.findings.filter((q) => q.type === type).length < 40 && live.findings.length < 300) live.findings.push({ type, x: unit(x), z: unit(z), deg: deg(), t: Math.round(live.seconds * 10) / 10, sev, detail, owner, n: 1, surf: ctx.surfaceAt(x, z), ...extra });
  }
  const noteSolid = (type: string, sev: 1 | 2 | 3, detail: string) => { const b = blame(P.pos.x, P.pos.z); note(type, sev, `${detail}${b ? '; nearest solid: ' + b.what : ''}`, b?.owner ?? 'src/systems/bike.ts', P.pos.x, P.pos.z, { blame: b?.what }); };

  // ---- the bike's own events
  const offs: (() => void)[] = [];
  ctx.on('bump', () => { live.bumps++; if (mode !== 'wild' && Math.abs(P.speed) > 2.5 && onRoute()) noteSolid('street-obstacle', 2, `bump at ${P.speed.toFixed(1)} m/s while following a ${cur?.h ?? 'street'} centreline`); });
  ctx.on('recover', (d: any) => { live.recovers++; if (d?.why === 'reset') return; // our own R press, already reported as the stuck that caused it
    replan = true;
    noteSolid('bike-recover-' + (d?.why ?? '?'), (d?.why === 'wedged' || d?.why === 'embedded') && mode !== 'wild' ? 3 : 1, // wild riders ram walls on purpose, so a recover there is expected
    `bike.ts moved the rider to ${unit(d?.x ?? 0)},${unit(d?.z ?? 0)} (${d?.why})`); });

  // ---- route planning
  let replan = false; // bike.ts put the rider somewhere else: plan again from there, as a player would
  let at = -1, cur: Edge | null = null, path: Pt[] = [], prevWp: Pt = [P.pos.x, P.pos.z], tgt: Pt | null = null, routeIdx = 0;
  const visits = new Map<Edge, number>();
  const polyline = (e: Edge, fwd: boolean): Pt[] => {
    const p: Pt[] = []; for (let i = 0; i < e.p.length; i += 2) p.push([e.p[i], e.p[i + 1]]); if (!fwd) p.reverse();
    // ride on the right of the road, in the bike lane when the edge has one; footways and paths are ridden on the centreline
    const off = WALK.test(e.h) ? 0 : Math.max(0, Math.min((e.w ?? 6) / 2 - (e.bl ? 1.0 : 1.4), 3.2));
    return p.slice(1).map((q, i) => { const a = p[i], dx = q[0] - a[0], dz = q[1] - a[1], l = Math.hypot(dx, dz) || 1; return [q[0] - (dz / l) * off, q[1] + (dx / l) * off, off]; });
  };
  /** Appends the next edge from the current node: least-visited first, no U-turn, prefers bike-lane edges in lanes mode. */
  const extend = () => {
    const o = (adj.get(at) ?? []).slice().sort((a, b) => (visits.get(a[0]) ?? 0) - (visits.get(b[0]) ?? 0) + (a[0] === cur ? 5 : 0) - (b[0] === cur ? 5 : 0) - (mode === 'lanes' ? (a[0].bl ? 1.5 : 0) - (b[0].bl ? 1.5 : 0) : 0) + (rnd() - 0.5));
    if (!o.length) { // dead end: turn round on the same edge
      const back = (adjAll.get(at) ?? []).find((q) => q[0] === cur); if (!back || !cur) return false; path.push(...polyline(cur, !back[1])); at = back[1] ? cur.b : cur.a; return true;
    }
    const [e, f] = o[0]; cur = e; visits.set(e, (visits.get(e) ?? 0) + 1); live.edges++; path.push(...polyline(e, f)); at = f ? e.b : e.a; return true;
  };
  /** Shortest path between two graph nodes (Dijkstra over every walkable kind). */
  function dijkstra(from: number, to: number): Pt[] {
    const dist = new Map<number, number>([[from, 0]]), prev = new Map<number, [number, Edge, boolean]>(), h = new Heap(); h.push(0, from);
    while (h.size) { const [d, n] = h.pop(); if (n === to) break; if (d > (dist.get(n) ?? 1e18)) continue; for (const [e, f] of adjAll.get(n) ?? []) { const m = f ? e.b : e.a, len = (e.p.length / 2) * 12 * (WALK.test(e.h) && e.h !== 'cycleway' ? 1.6 : 1), nd = d + len; if (nd < (dist.get(m) ?? 1e18)) { dist.set(m, nd); prev.set(m, [n, e, f]); h.push(nd, m); } } }
    const edges: [Edge, boolean][] = []; for (let n = to; n !== from;) { const q = prev.get(n); if (!q) return []; edges.push([q[1], q[2]]); n = q[0]; }
    return edges.reverse().flatMap(([e, f]) => polyline(e, f));
  }
  const routeNodes = (opt.route ?? []).map(([x, z]) => nearestNode(x, z, adjAll));
  const extendRoute = () => { const a = routeNodes[routeIdx % routeNodes.length], b = routeNodes[(routeIdx + 1) % routeNodes.length]; routeIdx++; path.push(...dijkstra(a, b)); };

  // ---- wild targets: building corners, lawn points, alleys
  const nodeGrid = new Map<string, number[]>(); if (mode === 'wild') for (const [n, l] of adjAll) if (l.some(([e]) => e.h === 'service')) { const k = Math.floor(g.nodes[n][0] / 128) + '_' + Math.floor(g.nodes[n][1] / 128); (nodeGrid.get(k) ?? nodeGrid.set(k, []).get(k)!).push(n); }
  function wildTarget(): Pt {
    const x = P.pos.x, z = P.pos.z, r = rnd();
    if (r < 0.45) { // a building corner within 15..80 m: aims straight at it so the rider grazes the wall
      const T = ctx.index.tile, cs: Pt[] = [], cx = Math.floor(x / T), cz = Math.floor(z / T);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const t = ctx.tiles.get(cx + i + '_' + (cz + j)); if (!t) continue; for (const b of t.meta.b ?? []) for (let k = 0; k < b.p.length; k += 2) { const px = t.ox + b.p[k] / 100, pz = t.oz + b.p[k + 1] / 100, d = Math.hypot(px - x, pz - z); if (d > 15 && d < 80) cs.push([px, pz]); } }
      if (cs.length) return cs[(rnd() * cs.length) | 0];
    }
    if (r < 0.7) { // an alley or service lane node within 200 m
      const c: number[] = []; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) c.push(...(nodeGrid.get(Math.floor(x / 128) + i + '_' + (Math.floor(z / 128) + j)) ?? [])); const ok = c.filter((n) => { const d = Math.hypot(g.nodes[n][0] - x, g.nodes[n][1] - z); return d > 30 && d < 200; });
      if (ok.length) { const n = ok[(rnd() * ok.length) | 0]; return [g.nodes[n][0], g.nodes[n][1]]; }
    }
    const a = P.heading + (rnd() - 0.5) * 2.4, d = 40 + rnd() * 100; return [x + Math.sin(a) * d, z - Math.cos(a) * d]; // across whatever lies ahead
  }

  // ---- detectors ----------------------------------------------------------------------------------------
  let cliffAt = -9, holeT = 0, incompleteT = 0, floatT = 0, insideT = 0, camT = 0, noMoveT = 0, offroadT = 0, aim = 0, lastGround = 0, lastGx = 0, lastGz = 0, lastX = P.pos.x, lastZ = P.pos.z, camStillT = 0, resets = 0, sinceReset = 99, cellT = 0, waitedFor = '';
  const hist: [number, number][] = [], ms: number[] = [], callsS = { n: 0, s: 0 }, trisS = { n: 0, s: 0 }, cs: Record<string, [number, number, number]> = {};
  function onRoute() { return !!tgt === false && path.length > 0 && distToSeg(P.pos.x, P.pos.z, prevWp, path[0]) < 3; }
  function distToSeg(x: number, z: number, a: Pt, b: Pt) { const ex = b[0] - a[0], ez = b[1] - a[1], l = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / l)); return Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t); }

  /** One look at the world, `sd` simulated seconds after the last one. */
  function detect(sd: number) {
    const x = P.pos.x, z = P.pos.z, cam = ctx.camera.position, I = ctx.index, T = I.tile, tx = Math.floor(x / T), tz = Math.floor(z / T);
    sinceReset += sd; live.seconds += sd; tileSet.add(tx + '_' + tz); live.tiles = tileSet.size;
    if (!isFinite(x + z + P.pos.y + cam.x + cam.y + cam.z)) { note('nan', 3, `NaN in player or camera (${P.pos.x},${P.pos.y},${cam.x},${cam.y})`, 'src/systems/bike.ts'); return; }
    const mv = Math.hypot(x - lastX, z - lastZ); live.km += mv / 1000; lastX = x; lastZ = z;
    if ((cellT += sd) > 0.5) { cellT = 0; const k = Math.floor(x / CELL) + '_' + Math.floor(z / CELL); live.cells[k] = (live.cells[k] ?? 0) + 0.5; }
    // streaming holes: the rider stands on a tile that is not loaded (surfaceAt then lies: grass), or one that is only half built
    const t = ctx.tiles.get(tx + '_' + tz), inside = tx >= I.x0 && tz >= I.z0 && tx < I.x1 && tz < I.z1;
    if (!inside) { if (sinceReset > 2) { note('left-map', 1, `rider is outside the tile grid at ${tx}_${tz}`, 'src/core/world.ts (map edge: no wall, no road end)'); } }
    else if (!t) { holeT += sd; if (holeT > 0.25) note('tile-hole', 3, `no tile ${tx}_${tz} under the rider for ${holeT.toFixed(1)} s (pending ${CU.world.pending}); surfaceAt returns grass, bike rides on bare terrain`, 'src/core/world.ts (load order or radius) / src/systems/ground.ts'); } else holeT = 0;
    if (t && !t.done) { if ((incompleteT += sd) > 4) note('tile-incomplete', 2, `tile ${tx}_${tz} not finished by every system after ${incompleteT.toFixed(0)} s under the rider (pending ${CU.world.pending})`, 'src/core/world.ts / the system whose onTile is slowest (see hitches)'); } else incompleteT = 0;
    // height of the rider above the ground: falling through or floating
    if (t) {
      const gr = ctx.groundAt(x, z), rel = P.pos.y - gr;
      if (rel < -0.3 && live.seconds - cliffAt > 2) note('below-ground', 3, `rider y is ${rel.toFixed(2)} m under ground`, 'src/systems/bike.ts or src/systems/ground.ts (groundAt vs mesh)');
      floatT = rel > 0.7 && Math.abs(P.speed) < 20 ? floatT + sd : 0; if (floatT > 0.4) note('floating', 2, `rider is ${rel.toFixed(2)} m above groundAt for ${floatT.toFixed(1)} s`, 'src/systems/bike.ts');
      // terrain cliffs: groundAt jumps more than 0.7 m within 1.5 m of travel (bad DEM cell, kerb mis-class, water edge)
      if (mv > 0 && mv < 1.5 && lastGround && Math.abs(gr - lastGround) > 0.7 && (cliffAt = live.seconds) >= 0) note('terrain-cliff', 2, `groundAt jumps ${(gr - lastGround).toFixed(2)} m in ${mv.toFixed(2)} m of travel (surface ${ctx.surfaceAt(lastGx, lastGz)} to ${ctx.surfaceAt(x, z)})`, 'pipeline/build_tiles.py (heights.cut DEM cells, finding D2) / src/main.ts groundAt', x, z);
      lastGround = gr; lastGx = x; lastGz = z;
      // the rider disc is overlapping a solid and bike.ts is not pushing it out
      insideT = !solids.free(x, z, 0.12) ? insideT + sd : 0; if (insideT > 1.2) noteSolid('inside-solid', 3, `rider centre inside a solid for ${insideT.toFixed(1)} s`);
    }
    // camera
    if (t) {
      const cg = ctx.groundAt(cam.x, cam.z); camT = CU.bike.view !== 'first' && !solids.free(cam.x, cam.z, 0.1) && cam.y < cg + 6 ? camT + sd : 0; // first person sits on the rider, so a wall touch is not a camera fault
      if (camT > 0.3) { const b = blame(cam.x, cam.z); note('camera-in-wall', 2, `camera at ${unit(cam.x)},${unit(cam.y)},${unit(cam.z)} is inside a solid (rider ${unit(Math.hypot(cam.x - x, cam.z - z))} m away, bike.ts keeps the camera at least 0.9 m back)${b ? '; ' + b.what : ''}`, 'src/systems/bike.ts (camera sweep) / ' + (b?.owner ?? 'solids'), x, z, { blame: b?.what }); }
      if (cam.y < cg + 0.1) note('camera-underground', 2, `camera ${(cam.y - cg).toFixed(2)} m above ground`, 'src/systems/bike.ts (camera)');
      if (Math.hypot(cam.x - x, cam.z - z) > 15) note('camera-detached', 2, `camera ${unit(Math.hypot(cam.x - x, cam.z - z))} m from the rider`, 'src/systems/bike.ts (camera)');
    }
    // stuck: commanded forward for 3 s and moved less than 1 m
    hist.push([x, z]); if (hist.length > Math.round(3 / Math.max(sd, 0.008))) hist.shift();
    const h0 = hist[0]; noMoveT = hist.length > 5 && Math.hypot(x - h0[0], z - h0[1]) < 1 && sinceReset > 3 ? noMoveT + sd : 0;
    // road surface under a road centreline: wrong class means the surface raster or the graph is off
    if (t && mode !== 'wild' && cur && /^(residential|tertiary|secondary|unclassified)$/.test(cur.h) && !tgt && path[0] && Math.abs(P.speed) > 2 && distToSeg(x, z, prevWp, path[0]) < 2.2 && [7, 8, 9, 10, 16, 11].includes(P.surface)) {
      // test the street's own centreline too: grass there means the surface raster is wrong, grass only at the lane offset means the width is
      const ex = path[0][0] - prevWp[0], ez = path[0][1] - prevWp[1], l = Math.hypot(ex, ez) || 1, off = path[0][2] ?? 0, cx = x + (ez / l) * off, cz = z - (ex / l) * off, cs = ctx.surfaceAt(cx, cz), centreBad = [7, 8, 9, 10, 16, 11].includes(cs);
      offroadT += sd; if (offroadT > 1) note(centreBad ? 'road-surface-mismatch' : 'lane-offset-on-grass', centreBad ? 2 : 1, centreBad ? `surface class ${cs} under the centreline of ${cur.h} ${cur.n ?? '(unnamed)'}, width ${cur.w} m` : `ride line ${off.toFixed(1)} m right of the ${cur.h} centre (${cur.n ?? 'unnamed'}, w ${cur.w} m) is on surface ${P.surface}, centre is on ${cs}: road raster narrower than the data width`, 'pipeline/build_tiles.py (surface raster vs graph width) / src/systems/ground.ts');
    } else offroadT = 0;
  }

  // ---- black and white frames: read a grid of pixels right after the render, in the same task
  const gl = ctx.renderer.getContext() as WebGL2RenderingContext, px = new Uint8Array(4);
  let frameNo = 0, pxSkip = 0; const origRender = ctx.render; let renderMs = 0, prevRender = 0;
  function pixels(): { mean: number; spread: number; dark: number; bright: number } {
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, old = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    let s = 0, lo = 255, hi = 0, dark = 0, bright = 0, n = 0; for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) { gl.readPixels(Math.floor(((i + 0.5) / 8) * w), Math.floor(((j + 0.5) / 5) * h), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const l = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]; s += l; lo = Math.min(lo, l); hi = Math.max(hi, l); n++; if (l < 6) dark++; if (l > 248) bright++; }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, old); return { mean: s / n, spread: hi - lo, dark: dark / n, bright: bright / n };
  }
  if (!fast) ctx.render = (dt: number) => {
    const t0 = performance.now(); origRender(dt); renderMs = performance.now() - t0;
    if (++frameNo % 150 === 0 && live.seconds > 1 && !opt.noPixels) { pxSkip = 3; const q = pixels(); if (q.dark > 0.9 || q.mean < 5) note('black-frame', 3, `frame is black (mean ${q.mean.toFixed(1)}, ${(q.dark * 100) | 0}% dark samples)`, 'src/systems/post.ts / the system drawn last'); else if (q.bright > 0.9 || q.mean > 250) note('white-frame', 3, `frame is white (mean ${q.mean.toFixed(1)})`, 'src/systems/post.ts / sky.ts'); else if (q.spread < 3) note('flat-frame', 2, `frame has no contrast (spread ${q.spread.toFixed(1)}, mean ${q.mean.toFixed(0)})`, 'src/systems/post.ts / sky.ts'); }
  };
  else ctx.render = () => {};

  // ---- control
  let aimT = 0, wildT = 0, escT = 0, escX = 0, escZ = 0, escSide = 1;
  function control(sd: number) {
    const x = P.pos.x, z = P.pos.z;
    if (replan) { replan = false; tgt = null; path = []; cur = null; aimT = 0; if (mode !== 'wild') { at = nearestNode(x, z); prevWp = [x, z]; path.push([g.nodes[at][0], g.nodes[at][1]]); } }
    if (mode === 'wild') {
      if (!tgt || Math.hypot(tgt[0] - x, tgt[1] - z) < 3 || (wildT += sd) > 14) { tgt = wildTarget(); wildT = 0; }
      path = [tgt];
    } else {
      while (path.length < 4) { if (mode === 'route') extendRoute(); else if (!extend()) break; if (mode === 'route' && !path.length) break; }
      const look = 3 + Math.abs(P.speed) * 0.6; while (path.length > 1 && Math.hypot(path[0][0] - x, path[0][1] - z) < look) { prevWp = path.shift()!; aimT = 0; }
    }
    const q = path[0]; if (!q) { drive({ throttle: 0, brake: 1, steer: 0 }); return; }
    aimT += sd;
    // wild mode: a wall in the way is the rider's fault. Back off like a player (hold the brake to reverse, steer away). It is a trap only when reversing does not work either
    if (mode === 'wild') {
      if (escT > 0) {
        escT -= sd; drive({ throttle: 0, brake: 1, steer: escSide, sprint: false });
        if (escT <= 0) { hist.length = 0; noMoveT = 0; if (Math.hypot(x - escX, z - escZ) < 0.8) noMoveT = 3.1; /* could not reverse out: reported as a trap below */ else { const a = P.heading + Math.PI + escSide * 0.8, d = 30 + rnd() * 50; tgt = [x + Math.sin(a) * d, z - Math.cos(a) * d]; wildT = 0; } }
        else return;
      } else if (noMoveT > 1.2) { escT = 2.6; escSide = rnd() < 0.5 ? -1 : 1; escX = x; escZ = z; noMoveT = 0; return; }
    }
    const want = Math.atan2(q[0] - x, -(q[1] - z)), e = wrap(want - P.heading), sp = P.speed, big = Math.abs(e) > 0.9 && sp > 3;
    drive({ throttle: big ? 0 : 1, brake: Math.abs(e) > 0.7 && sp > 4 ? 1 : 0, steer: Math.max(-1, Math.min(1, e * 2.6)), sprint: Math.abs(e) < 0.15 && path.length > 2 && mode !== 'wild' });
    // trap handling: press R like a player would, then plan again from the nearest street node
    const lost = mode !== 'wild' && aimT > 25 + Math.hypot(q[0] - x, q[1] - z) / 3;
    if (noMoveT > 3 || lost) {
      const ahead = ctx.surfaceAt(x + Math.sin(P.heading) * 1.3, z - Math.cos(P.heading) * 1.3), wet = ahead === 11 || P.surface === 11 || ctx.surfaceAt(x + Math.sin(P.heading) * -1.3, z + Math.cos(P.heading) * 1.3) === 11;
      if (noMoveT > 3 && wet) note('blocked-by-water', 3, `no movement for ${noMoveT.toFixed(1)} s next to water (surface here ${P.surface}, ahead ${ahead}): bike.ts blocks water cells, nothing frees the rider`, 'src/systems/bike.ts (water block with no exit) / data: water polygon on a path or road (finding B1)');
      else if (noMoveT <= 3 && !(blame(x, z)?.dist! < 1.5)) note('robot-lost', 1, `waypoint ${unit(q[0])},${unit(q[1])} not reached in ${aimT.toFixed(0)} s, no solid within 1.5 m, speed ${P.speed.toFixed(1)}, heading error ${Math.round((e * 180) / Math.PI)} deg (controller, not necessarily the world)`, 'tools/robot (controller) unless the heading error is small: then check traffic/people blocking');
      else noteSolid(mode === 'wild' && noMoveT > 3 ? 'trap-unrecoverable' : noMoveT > 3 ? 'stuck' : 'cannot-reach-waypoint', 3, noMoveT > 3 ? `${mode === 'wild' ? 'cannot reverse out either (moved under 0.8 m in 2.6 s); ' : ''}no movement for ${noMoveT.toFixed(1)} s with throttle on (${mode}, edge ${cur?.h ?? 'none'} ${cur?.n ?? ''}, speed ${P.speed.toFixed(1)})` : `waypoint ${unit(q[0])},${unit(q[1])} not reached in ${aimT.toFixed(0)} s`);
      noMoveT = 0; aimT = 0; hist.length = 0; resets++; sinceReset = 0; ctx.emit('key', 'KeyR'); tgt = null; path = []; cur = null;
      if (mode === 'wild' ? resets % 2 === 0 : resets % 3 === 0) { const n = nearestNode(P.pos.x, P.pos.z, adjAll); if (n >= 0) { reset(g.nodes[n][0], g.nodes[n][1], P.heading); } }
      replan = true; // the bike moves P on its next update: plan from there, not from where it was stuck
    }
  }

  // ---- start
  const sx = opt.x ?? P.pos.x, sz = opt.z ?? P.pos.z;
  if (mode === 'wild') { at = nearestNode(sx, sz, adjAll); } else { at = nearestNode(sx, sz); }
  if (at < 0) { live.phase = 'no graph near start'; live.done = true; return live; }
  const n0 = g.nodes[at]; let h0 = 0;
  if (mode === 'route') { extendRoute(); } else if (mode !== 'wild') { extend(); }
  if (path[0]) h0 = Math.atan2(path[0][0] - n0[0], -(path[0][1] - n0[1])); else h0 = rnd() * TAU;
  // spawn checks: does the start node sit inside a solid or on a missing tile?
  const startFree = solids.free(n0[0], n0[1], 0.5), startTile = ctx.tiles.has(Math.floor(n0[0] / ctx.index.tile) + '_' + Math.floor(n0[1] / ctx.index.tile));
  reset(n0[0], n0[1], h0); await new Promise((r) => setTimeout(r, 60));
  const moved = Math.hypot(P.pos.x - n0[0], P.pos.z - n0[1]);
  if (!startTile) note('spawn-no-tile', 3, `start node ${unit(n0[0])},${unit(n0[1])} has no loaded tile`, 'src/core/world.ts', n0[0], n0[1]);
  else if (!startFree || moved > 1.5) note('spawn-in-solid', moved > 4 ? 3 : 2, `graph node ${unit(n0[0])},${unit(n0[1])} is inside a solid; bike.reset moved the rider ${moved.toFixed(1)} m`, 'src/systems/buildings.ts / trees.ts (solid on a street node) or pipeline graph', n0[0], n0[1]);
  ctx.paused = false; if (opt.view) CU.bike.view = opt.view;
  prevWp = [P.pos.x, P.pos.z]; lastX = P.pos.x; lastZ = P.pos.z; live.phase = 'riding';

  // ---- frame recording shared by both modes
  const names = Object.keys(CU.cost); let prevCost: Record<string, number> = { ...CU.cost }, lastDelta = { sys: 'other', ms: 0 }, lastCalls = 0, lastTris = 0, lastRender = 0, lastPending = 0;
  function frameStats(d: number, x: number, z: number) {
    ms.push(d); live.frames.n = ms.length;
    for (const k of Object.keys(CU.cost)) { const v = CU.cost[k], c = cs[k] ?? (cs[k] = [0, 0, 0]); c[0] += v; c[1] = Math.max(c[1], v); c[2]++; }
    callsS.n++; callsS.s += CU.stats.calls; live.calls.max = Math.max(live.calls.max, CU.stats.calls); trisS.n++; trisS.s += CU.stats.tris; live.tris.max = Math.max(live.tris.max, CU.stats.tris);
    // which system's running average rose most in the frame that just ended
    let best = { sys: 'other', ms: 0 }; for (const k of Object.keys(CU.cost)) { const dv = CU.cost[k] - (prevCost[k] ?? 0); if (dv > best.ms) best = { sys: k, ms: dv }; } prevCost = { ...CU.cost };
    const hit = best.ms > 0.35 ? best : lastDelta.ms > 0.35 ? lastDelta : { sys: prevRender > 8 ? 'render' : 'other', ms: 0 };
    // d is the interval that ended now; the work that made it long was done in the previous frame
    const skip = pxSkip > 0; if (pxSkip > 0) pxSkip--; // the pixel read stalls the pipeline for a couple of frames
    if (d > 33 && live.seconds > 3 && sinceReset > 1.5 && !skip) {
      const k = hit.sys + '|' + Math.floor(x / 50) + '|' + Math.floor(z / 50), f = live.hitches.find((q) => q.sys + '|' + Math.floor(q.x / 50) + '|' + Math.floor(q.z / 50) === k);
      if (f) { f.count++; if (d > f.ms) { f.ms = Math.round(d); f.calls = lastCalls; f.tris = lastTris; f.pending = lastPending; f.renderMs = Math.round(lastRender); } }
      else if (live.hitches.length < 40) live.hitches.push({ x: Math.round(x), z: Math.round(z), ms: Math.round(d), count: 1, sys: hit.sys, calls: lastCalls, tris: lastTris, pending: lastPending, renderMs: Math.round(lastRender) });
    }
    lastDelta = best; prevRender = renderMs; lastCalls = CU.stats.calls; lastTris = CU.stats.tris; lastRender = renderMs; lastPending = CU.world.pending;
  }
  function publish() {
    const s = ms.slice().sort((a, b) => a - b), pc = (k: number) => +(s[Math.min(s.length - 1, (s.length * k) | 0)] ?? 0).toFixed(1);
    live.frames = { n: s.length, p50: pc(0.5), p95: pc(0.95), p99: pc(0.99), max: +(s[s.length - 1] ?? 0).toFixed(1), over16: s.filter((v) => v > 16.7).length, over33: s.filter((v) => v > 33).length };
    live.calls.mean = Math.round(callsS.s / Math.max(1, callsS.n)); live.tris.mean = Math.round(trisS.s / Math.max(1, trisS.n));
    live.cost = Object.fromEntries(Object.entries(cs).map(([k, v]) => [k, { mean: +(v[0] / Math.max(1, v[2])).toFixed(2), max: +v[1].toFixed(2) }]));
    live.km = +live.km.toFixed(3); live.wallSeconds = +((performance.now() - T0) / 1000).toFixed(1);
  }

  // ---- the loops
  const bikeSys = fast ? (CU.systems as any[]).find((s) => s.name === 'bike') : null;
  if (!fast) {
    await new Promise<void>((done) => {
      let last = performance.now(), pub = 0;
      const f = (now: number) => {
        const d = now - last; last = now; const sd = Math.min(0.05, d / 1000);
        detect(sd); frameStats(d, P.pos.x, P.pos.z); control(sd);
        if ((pub += d) > 1000) { pub = 0; publish(); }
        if (live.seconds < opt.seconds && performance.now() - T0 < opt.seconds * 1000 * 4 + 20000) requestAnimationFrame(f); else done();
      };
      requestAnimationFrame(f);
    });
  } else {
    // accelerated: step the bike by hand, never wait for a frame; stop to let tiles stream in when the rider gets ahead of them
    let lastCell = '', pubAt = 0; const SD = 0.05, T = ctx.index.tile;
    const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
    while (live.seconds < opt.seconds && performance.now() - T0 < opt.seconds * 1000 + 30000) {
      const t0 = performance.now();
      while (performance.now() - t0 < 25 && live.seconds < opt.seconds) {
        const c = Math.floor(P.pos.x / T) + '_' + Math.floor(P.pos.z / T);
        if (c !== lastCell) { // wait for the 3x3 tiles around the rider
          lastCell = c; const cx = Math.floor(P.pos.x / T), cz = Math.floor(P.pos.z / T), w0 = performance.now();
          const need = () => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = cx + i + '_' + (cz + j), tx = cx + i, tz = cz + j; if (tx < ctx.index.x0 || tz < ctx.index.z0 || tx >= ctx.index.x1 || tz >= ctx.index.z1) continue; const t = ctx.tiles.get(k); if (!t || !t.done) return k; } return ''; };
          let miss = need(); while (miss && performance.now() - w0 < 8000) { CU.world.update(30); await sleep(8); miss = need(); }
          if (miss) note('tile-never-loaded', 3, `tile ${miss} not complete after 8 s in fast mode (pending ${CU.world.pending})`, 'src/core/world.ts (retry) or the slowest onTile');
          waitedFor = miss; sinceReset = Math.max(sinceReset, 0);
        }
        control(SD); bikeSys.update(SD); detect(SD);
      }
      CU.world.update(4); if (performance.now() - pubAt > 800) { pubAt = performance.now(); publish(); } await sleep(0);
    }
  }
  void waitedFor;
  drive(null); ctx.render = origRender; publish(); live.done = true; live.phase = 'done'; offs.length = 0; return live;
}

/** Small one-off commands for errs.mjs and perf.mjs. */
async function command(ctx: Ctx, CU: any, cmd: string): Promise<any> {
  if (cmd === 'pixels') { // render once, read the picture back in the same task
    return new Promise((res) => { const o = ctx.render; ctx.render = (dt: number) => { o(dt); ctx.render = o; const gl = ctx.renderer.getContext() as WebGL2RenderingContext, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, b = new Uint8Array(4); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); let s = 0, lo = 255, hi = 0, n = 0; for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) { gl.readPixels(Math.floor(((i + 0.5) / 8) * w), Math.floor(((j + 0.5) / 5) * h), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b); const l = 0.2126 * b[0] + 0.7152 * b[1] + 0.0722 * b[2]; s += l; lo = Math.min(lo, l); hi = Math.max(hi, l); n++; } res({ mean: +(s / n).toFixed(1), spread: +(hi - lo).toFixed(1), w, h }); }; setTimeout(() => res({ error: 'no frame' }), 3000); });
  }
  if (cmd === 'gpu') { // rough GPU memory: unique geometry attributes and indices, plus textures with a third more for mipmaps
    const geos = new Set<any>(), texs = new Set<any>(), mats = new Set<any>(); let calls = 0;
    ctx.scene.traverse((o: any) => { calls++; if (o.geometry) geos.add(o.geometry); const m = o.material; for (const q of Array.isArray(m) ? m : m ? [m] : []) { mats.add(q); for (const v of Object.values(q)) if (v && (v as any).isTexture) texs.add(v); } if (o.instanceMatrix) geos.add({ attributes: { i: o.instanceMatrix }, __inst: true }); });
    let gb = 0; for (const g of geos) { for (const a of Object.values(g.attributes ?? {}) as any[]) gb += (a.array?.byteLength ?? 0); gb += g.index?.array?.byteLength ?? 0; }
    let tb = 0; for (const t of texs) { const im = t.image; const w = im?.width ?? im?.naturalWidth ?? 0, h = im?.height ?? im?.naturalHeight ?? 0; tb += w * h * 4 * (t.generateMipmaps === false ? 1 : 1.33); }
    return { objects: calls, geometries: geos.size, textures: texs.size, materials: mats.size, geometryMB: +(gb / 1048576).toFixed(1), textureMB: +(tb / 1048576).toFixed(1), info: { geometries: ctx.renderer.info.memory.geometries, textures: ctx.renderer.info.memory.textures, programs: ctx.renderer.info.programs?.length ?? 0 } };
  }
  return { error: 'unknown cmd ' + cmd, CU: !!CU };
}
