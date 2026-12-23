/** Data and height logic for bridges, railways and underpasses (no three.js here).
 *  public/data/structures_ride.json is written by pipeline/structures.py from OSM positions and 3DEP lidar heights. */

export interface Line { x: Float32Array; z: Float32Array; y: Float32Array; s: Float32Array; len: number }
export interface Rail extends Line { id: number; k: 'main' | 'siding'; f: Uint8Array }
export interface Deck extends Line { sideJunction?:number; shared?: boolean[]; openEnds?: number; lower?: boolean; restricted?: boolean; id: number; hw: string; w: number; n: string | null; over: string; ow: boolean; ln: number; bl: boolean; rail: boolean; boardwalk: boolean; /** carried on beyond its OSM way, or a footway: the ground under it is kept below the deck */ low?: boolean; ex?: boolean; /** true once extendDeckEnds() has added an approach slab point at each end */ ext?: boolean }
/** A road or path that runs below a deck: heights from the lidar bare earth; pavement edges l (+N side) and r (-N side), N = (-tz, tx). */
export interface Cut extends Line { id: number; bridge: number; hw: string; w: number; l: number; r: number; /** 1: sloped embankment instead of walls */ sl: boolean; /** openings in the wall on the l / r side, [s0, s1, ...]: a street joins there (cut_gates.py) */ gl?: number[]; gr?: number[]; s0: number; s1: number; deck: number; rail: boolean }
export interface Wall { k: string; h: number; x: Float32Array; z: Float32Array }
export interface Culvert { x: number; z: number; dx: number; dz: number; y: number; w: number }
/** Lidar bare earth on a 4 m grid around a deck, h in cm above 200 m (0 = no data), w 0..100 how far to trust it over the DEM */
export interface Zone { x: number; z: number; nx: number; nz: number; s: number; h: Int32Array; w: Int32Array }
/** Water near a deck: level l, on a 1 m grid the distance to water d (dm) and the weight w (0..100) */
export interface Water { x: number; z: number; nx: number; nz: number; l: number; d: Uint8Array; w: Uint8Array }
export interface Data { grades?: Line[]; approaches?: Line[]; waters: Water[]; zones: Zone[];  rails: Rail[]; decks: Deck[]; cuts: Cut[]; walls: Wall[]; culverts: Culvert[] }

const line = (p: number[]): Line => {
  const n = p.length / 3, x = new Float32Array(n), z = new Float32Array(n), y = new Float32Array(n), s = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = p[i * 3]; z[i] = p[i * 3 + 1]; y[i] = p[i * 3 + 2]; if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]); }
  return { x, z, y, s, len: s[n - 1] };
};
export async function loadStructures(base: string): Promise<Data> {
  const j = await (await fetch(base + 'structures_ride.json')).json();
  return {
    grades: (j.grades??[]).map(line),
    approaches: (j.approaches??[]).map(line),
    rails: j.rails.map((r: any) => ({ id: r.id, k: r.k, f: Uint8Array.from(r.f), ...line(r.p) })),
    decks: j.decks.map((d: any) => ({ openEnds: d.openEnds, lower: !!d.lower, restricted: !!d.restricted, id: d.id, hw: d.hw, w: d.w, n: d.n, over: d.over, ow: d.ow, ln: d.ln, bl: d.bl, rail: d.hw === 'rail', boardwalk: d.bt === 'boardwalk', low: !!d.ex || (d.hw !== 'rail' && (d.hw === 'footway' || d.hw === 'path' || d.hw === 'cycleway' || d.hw === 'pedestrian')), ex: !!d.ex, ...line(d.p) })),
    cuts: j.cuts.map((c: any) => ({ id: c.id, bridge: c.bridge, hw: c.hw, w: c.w, l: c.l, r: c.r, sl: !!c.sl, gl: c.gl, gr: c.gr, s0: c.s0, s1: c.s1, deck: c.deck, rail: c.rail, ...line(c.p) })),
    walls: j.walls.map((w: any) => { const l = line(w.p.flatMap((v: number, i: number) => (i % 2 ? [v, 0] : [v]))); return { k: w.k, h: w.h, x: l.x, z: l.z }; }),
    culverts: j.culverts,
    waters: (j.waters ?? []).map((q: any) => ({ x: q.x, z: q.z, nx: q.nx, nz: q.nz, l: q.l, d: Uint8Array.from(q.d), w: Uint8Array.from(q.w) })),
    zones: j.zones.map((q: any) => ({ x: q.x, z: q.z, nx: q.nx, nz: q.nz, s: q.s, h: Int32Array.from(q.h), w: Int32Array.from(q.w) })),
  };
}
/** Approach slab: a deck ends exactly at its way's end, and the ground mesh there is a 2 m lattice, so the road surface before the deck can slant away under the deck's first metre (a strip of bank shows between road and deck, and the rider's ground and the drawn ground differ). Each non-rail deck gets one more point EXT metres beyond each end, at the end height: the slab covers the lattice cell and answers onDeck. Girders keep the original range (Deck.ext marks it). */
export const EXT = 2.3, HOLD = 2.8, RAMP = 4;   // RAMP: the ground falls from the held level to the real one over this many metres, in a straight line (the 2 m lattice follows a line, not a curve)
export function extendDeckEnds(d: Deck) {
  const n = d.x.length; if (d.rail || d.ext || n < 2) return; const m = n + 2, x = new Float32Array(m), z = new Float32Array(m), y = new Float32Array(m), s = new Float32Array(m);
  x.set(d.x, 1); z.set(d.z, 1); y.set(d.y, 1);
  for (const [e, q, k] of [[0, 1, 0], [n - 1, n - 2, m - 1]] as const) { const ux = d.x[e] - d.x[q], uz = d.z[e] - d.z[q], l = Math.hypot(ux, uz) || 1; x[k] = d.x[e] + ux / l * EXT; z[k] = d.z[e] + uz / l * EXT; y[k] = d.y[e]; }
  for (let i = 1; i < m; i++) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  d.x = x; d.z = z; d.y = y; d.s = s; d.len = s[m - 1]; d.ext = true;
}
const smooth = (t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
/** Position along a polyline: index i of the segment, fraction u, arc length s, signed offset d (positive on the +N side, N = (-tz, tx); +x east, +z south). */
export interface Hit { i: number; u: number; s: number; d: number; px: number; pz: number }
const hit = (L: Line, i: number, x: number, z: number, o: Hit): Hit | null => {
  const ax = L.x[i], az = L.z[i], ex = L.x[i + 1] - ax, ez = L.z[i + 1] - az, l2 = ex * ex + ez * ez || 1e-9;
  let u = ((x - ax) * ex + (z - az) * ez) / l2;
  // beyond the ends of the whole polyline there is nothing; between segments a little overlap closes the wedge on bends
  if (u < (i === 0 ? 0 : -.15) || u > (i === L.x.length - 2 ? 1 : 1.15)) return null;
  u = u < 0 ? 0 : u > 1 ? 1 : u; const px = ax + ex * u, pz = az + ez * u, l = Math.sqrt(l2);
  o.i = i; o.u = u; o.s = L.s[i] + u * l; o.px = px; o.pz = pz; o.d = ((x - px) * -ez + (z - pz) * ex) / l; return o;
};

/** hit() for a road between walls: round joins, so on the outside of a bend no wedge of bank stays standing in the cut. */
const hitCut = (c: Cut, i: number, x: number, z: number, o: Hit): Hit | null => {
  const h = hit(c, i, x, z, o); if (c.sl) return h;
  const ax = c.x[i], az = c.z[i], ex = c.x[i + 1] - ax, ez = c.z[i + 1] - az, l = Math.hypot(ex, ez) || 1e-9, u = ((x - ax) * ex + (z - az) * ez) / (l * l); if (u >= 0 && u <= 1) return h;
  if (u < 0 ? i === 0 : i === c.x.length - 2) return null; const k = u < 0 ? 0 : 1, px = ax + ex * k, pz = az + ez * k, s = (x - ax) * -ez + (z - az) * ex; o.i = i; o.u = k; o.s = c.s[i + k]; o.px = px; o.pz = pz; o.d = Math.hypot(x - px, z - pz) * (s < 0 ? -1 : 1); return o;
};
/** D20: the approach embankment is carried on to the deck end, this far beyond it (metres) */ const END_FILL = 10, ABUT_SIDE = 8;   // metres: terrain fill beyond a deck end / along its side, and the side slope
/** pavement edge to the line where the ground steps up behind an underpass wall (structures_split.ts) */ const WALL_LINE = .55;
/** where a street joins a walled cut its surface climbs from the cut to its own height over this many metres */ const GATE_W = 9;
/** 1 inside an opening of the wall on the side of d, fading out over 2.5 m along the wall */
const gate = (c: Cut, s: number, d: number) => { const g = d >= 0 ? c.gl : c.gr; if (!g) return 0; let m = 0; for (let i = 0; i < g.length; i += 2) m = Math.max(m, smooth(1 - Math.max(g[i] - s, s - g[i + 1], 0) / 2.5)); return m; };
/** lateral run-out of a sloped embankment, metres */ const SLOPE_W = 9;
const CELL = 32, key = (x: number, z: number) => (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;
class Grid<T extends { L: Line; i: number }> {
  cells = new Map<number, T[]>();
  add(t: T, pad: number) {
    const { L, i } = t, x0 = Math.min(L.x[i], L.x[i + 1]) - pad, x1 = Math.max(L.x[i], L.x[i + 1]) + pad, z0 = Math.min(L.z[i], L.z[i + 1]) - pad, z1 = Math.max(L.z[i], L.z[i + 1]) + pad;
    for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let b = Math.floor(z0 / CELL); b <= Math.floor(z1 / CELL); b++) { const k = (a + 512) * 1024 + b + 512; let c = this.cells.get(k); if (!c) this.cells.set(k, (c = [])); c.push(t); }
  }
  at(x: number, z: number) { return this.cells.get(key(x, z)); }
}

/** Height logic: terrain fixes under bridges (underpasses sit at their real level) and deck heights for things that ride on top. */
export class Heights {
  private paths = new Grid<{ L: Line; i: number; gentle?: boolean }>();
  private railG = new Grid<{ L: Deck; i: number }>();
  private cutG = new Grid<{ L: Cut; i: number }>(); private deckG = new Grid<{ L: Deck; i: number }>(); private voidG = new Grid<{ L: Deck; i: number }>();
  private zoneG = new Map<number, Zone[]>(); private waterG = new Map<number, Water[]>(); private lowG = new Grid<{ L: Deck; i: number }>();
  private corrected = new Set<number>();
  private h = { i: 0, u: 0, s: 0, d: 0, px: 0, pz: 0 };
  constructor(public data: Data) {
    for (const L of data.grades??[]) for(let i=0;i+1<L.x.length;i++) this.paths.add({L,i,gentle:true},16);
    for (const L of data.approaches??[]) for(let i=0;i+1<L.x.length;i++) this.paths.add({L,i},6);
    for (const q of data.zones) for (let a = Math.floor(q.x / CELL); a <= Math.floor((q.x + q.nx * q.s) / CELL); a++) for (let b = Math.floor(q.z / CELL); b <= Math.floor((q.z + q.nz * q.s) / CELL); b++) { const k = (a + 512) * 1024 + b + 512; let l = this.zoneG.get(k); if (!l) this.zoneG.set(k, (l = [])); l.push(q); }
    for (const q of data.waters) for (let a = Math.floor(q.x / CELL); a <= Math.floor((q.x + q.nx) / CELL); a++) for (let b = Math.floor(q.z / CELL); b <= Math.floor((q.z + q.nz) / CELL); b++) { const k = (a + 512) * 1024 + b + 512; let l = this.waterG.get(k); if (!l) this.waterG.set(k, (l = [])); l.push(q); }
    for (const c of data.cuts) for (let i = 0; i < c.x.length - 1; i++) this.cutG.add({ L: c, i }, Math.max(c.l, c.r) + (c.sl ? SLOPE_W + 1 : c.gl || c.gr ? GATE_W + 2 : 2));
    for (const d of data.decks) {
      for (let i = 0; i < d.x.length - 1; i++) {
        if (d.rail) this.railG.add({L:d,i},d.w/2+4);
        else this.deckG.add({ L: d, i }, d.w / 2 + (i === 0 || i === d.x.length - 2 ? END_FILL + 4 : 1));
        if (d.over === 'water' || d.over === '' || d.ex) this.voidG.add({ L: d, i }, d.w / 2 + 2);
        if (d.low) this.lowG.add({ L: d, i }, d.w / 2 + 2.5);
      }
    }
    // Building grids alone ask for 17,689 samples per tile. Most cells
    // have no correction. Include low decks even where touches() is false.
    for (const grid of [this.zoneG, this.waterG, this.paths.cells, this.deckG.cells,
                        this.cutG.cells, this.voidG.cells, this.lowG.cells])
      for (const k of grid.keys()) this.corrected.add(k);
  }
  /** true when this 32 m cell holds a cut or deck void (the ground there may need re-heighting) */
  touches(x: number, z: number) { return !!this.paths.at(x,z) || this.deckG.at(x, z) !== undefined || this.cutG.at(x, z) !== undefined || this.voidG.at(x, z) !== undefined || this.zoneG.has(key(x, z)) || this.waterG.has(key(x, z)); }
  /** Water zone at (x,z): level l, distance to water d (m), weight w 0..1; the strongest zone wins. */
  water(x: number, z: number): { l: number; d: number; w: number } | null {
    const qs = this.waterG.get(key(x, z)); if (!qs) return null; let best: { l: number; d: number; w: number } | null = null;
    for (const q of qs) {
      const u = x - q.x, v = z - q.z, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= q.nx - 1 || j >= q.nz - 1) continue; const a = u - i, b = v - j, k = j * q.nx + i;
      const bil = (g: Uint8Array) => (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + q.nx] * (1 - a) + g[k + q.nx + 1] * a) * b, w = bil(q.w) / 100;
      if (w > 0 && (!best || w > best.w)) best = { l: q.l, d: bil(q.d) / 10, w };
    }
    if (best) best.w *= (1 - this.approach(x, z, 1.5)) * (1 - this.approach(x, z, 3) * smooth(best.d / 1.5));   // on the road or path that leads onto a deck nothing is moved: water and bank stay as baked, together
    return best;
  }
  /** The bank meets the water: within 5 m of it the ground runs from the water level (kerb height included by the caller) to its own height. */
  bank(x: number, z: number, y: number): number { const q = this.water(x, z); if (!q || q.d >= 5) return y; return y + (q.l - y) * (1 - smooth(q.d / 5)) * q.w; }
  /** 0 at the water's edge, 1 away from water: the fill at a deck end never stands in the water. */
  dry(x: number, z: number): number { const q = this.water(x, z); return q ? 1 - q.w * (1 - smooth(q.d / 5)) : 1; }
  /** 0..1: on the road or path that leads onto a deck (half its width plus `pad`, 1.5 m of it fading; from 2 m inside the end to 12 m before it). The path itself (small pad) is never pulled down to water; beside it (large pad) only away from the water's edge. */
  approach(x: number, z: number, pad: number): number {
    const dg = this.deckG.at(x, z); if (!dg) return 0; let m = 0;
    for (const { L, i } of dg) {
      const n = L.x.length - 2; if (i !== 0 && i !== n) continue; const ax = L.x[i], az = L.z[i], ex = L.x[i + 1] - ax, ez = L.z[i + 1] - az, l = Math.hypot(ex, ez) || 1e-9, u = ((x - ax) * ex + (z - az) * ez) / l, d = Math.abs((x - ax) * -ez + (z - az) * ex) / l, slab = L.ext ? EXT : 0;
      for (const beyond of [i === 0 ? slab - u : -99, i === n ? u - (l - slab) : -99]) if (beyond >= -2 && beyond <= 14) m = Math.max(m, smooth((L.w / 2 + pad - d) / 1.5) * smooth((beyond + 2) / 2) * smooth((14 - beyond) / 2));   // a two-point deck is both its first and its last segment
    }
    return m;
  }
  /** Nothing under a footway or carried-on deck stands above its surface: the ground stays 0.2 m under it, with a 1.5 m bank beside. */
  under(x: number, z: number, y: number): number {
    const g = this.lowG.at(x, z); if (!g) return y;
    for (const { L, i } of g) { const h = hit(L, i, x, z, this.h as Hit); if (!h) continue; const slab = L.ext ? EXT : 0, inner = Math.min(h.s - slab, L.len - slab - h.s); if (inner <= 0) continue;   // never on the approach: the ground there carries the path
      // Carry the ground up to a mapped side landing like an end slab.
      const run=L.sideJunction!==undefined && h.d<0 ? Math.min(inner,Math.abs(h.s-L.s[L.sideJunction])) : inner;
      const lim = this.deckY(L, i, h.u) - .2; if (y > lim) y += (lim - y) * smooth((L.w / 2 + 2 - Math.abs(h.d)) / 1.5) * smooth(run / 2); }
    return y;
  }
  /** DEM height y pulled to the lidar bare earth inside a zone (bilinear, only where all four cells have data) */
  zone(x: number, z: number, y: number): number {
    const zs = this.zoneG.get(key(x, z)); if (!zs) return y; let bw = 0, bt = y;
    for (const q of zs) {
      const u = (x - q.x) / q.s - .5, v = (z - q.z) / q.s - .5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= q.nx - 1 || j >= q.nz - 1) continue;
      const k = j * q.nx + i, h00 = q.h[k], h10 = q.h[k + 1], h01 = q.h[k + q.nx], h11 = q.h[k + q.nx + 1]; if (!(h00 || h10 || h01 || h11)) continue;
      // D20: corners without lidar ground drop out of the average and the weight shrinks with the share that is missing, so the correction fades over one cell instead of ending in a step
      const a = u - i, b = v - j, c00 = h00 ? (1 - a) * (1 - b) : 0, c10 = h10 ? a * (1 - b) : 0, c01 = h01 ? (1 - a) * b : 0, c11 = h11 ? a * b : 0, cs = c00 + c10 + c01 + c11;
      const w = ((q.w[k] * (1 - a) + q.w[k + 1] * a) * (1 - b) + (q.w[k + q.nx] * (1 - a) + q.w[k + q.nx + 1] * a) * b) / 100 * smooth(cs * 1.25 - .1);
      if (w > bw) { bw = w; bt = 200 + (h00 * c00 + h10 * c10 + h01 * c01 + h11 * c11) / cs / 100; }
    }
    return bw > 0 ? y + (bt - y) * bw : y;
  }
  /** Surface height of a deck at arc length s, with the end correction already folded in (see endFix). */
  deckY(d: Deck, i: number, u: number) { return d.y[i] + (d.y[i + 1] - d.y[i]) * u; }
  /** D20: lidar bare earth stops short of a deck end, so the terrain fell 1 to 3 m in the last metres of the approach. Within END_FILL of a deck end and its width plus 3 m, terrain is raised to the deck-end level (never lowered, never more than 4 m), fading out sideways and along. */
  abutment(x: number, z: number, y: number): number {
    const dg = this.deckG.at(x, z); if (!dg) return y;
    for (const { L, i } of dg) {
      const n = L.x.length - 2; if (i !== 0 && i !== n) continue; const e = i === 0 ? 0 : n + 1, k = i === 0 ? 0 : 1, ax = L.x[i], az = L.z[i], ex = L.x[i + 1] - ax, ez = L.z[i + 1] - az, l = Math.hypot(ex, ez) || 1e-9;
      const u = ((x - ax) * ex + (z - az) * ez) / (l * l), along = i === 0 ? -u * l : (u - 1) * l; void k; if (along <= -5 || along > END_FILL) continue;
      const px = ax + ex * u, pz = az + ez * u, d = Math.abs(((x - px) * -ez + (z - pz) * ex) / l), top = L.y[e === 0 ? 0 : L.y.length - 1], half = L.w / 2 + ABUT_SIDE;
      if (d > half || top - y <= 0 || top - y > 4) continue;
      // never under the deck (along <= 0 inside its width): that ground is the road or creek the deck crosses; beside the deck and beyond its end the terrain climbs to the deck-end level, the side slope over ABUT_SIDE m so it stays rideable
      const beside = along <= 0 ? (d > L.w / 2 ? smooth((along + 5) / 5) : 0) : smooth((END_FILL - along) / 8);
      y += (top - .05 - y) * beside * smooth((half - d) / ABUT_SIDE) * (1 - this.cutCover(x, z)) * this.dry(x, z);
    }
    return y;
  }
  /** 0..1: how much of (x,z) lies inside an underpass cut's width (a crossing road): the abutment fill must never raise it. */
  cutCover(x: number, z: number): number {
    const cg = this.cutG.at(x, z); if (!cg) return 0; let m = 0;
    for (const { L: c, i } of cg) { const h = hitCut(c, i, x, z, this.h as Hit); if (!h) continue; const e = h.d >= 0 ? c.l : c.r, ad = Math.abs(h.d); m = Math.max(m, smooth((e + (c.sl ? SLOPE_W : .6) + 1.5 - ad) / 1.5)); }
    return m;
  }
  /** Use one approach plane on both sides of each joint. Keep the lower route
   * clear, feather the fill in every direction and never apply a second kerb. */
  holdW = 0;
  endHold(x: number, z: number, y: number): number {
    this.holdW = 0;
    const group = this.deckG.at(x,z); if (!group) return y;
    let sum=0, total=0, minY=Infinity, maxY=-Infinity;
    let lower = false, nearest = Infinity, weight = 0, target = y, limit = Infinity;
    for (const { L, i } of group) {
      if (!L.ext) continue;
      const n = L.x.length, h = hit(L,i,x,z,this.h);
      if (h && Math.abs(h.d) < L.w / 2 + .4) {
        // Where two decks share a landing, keep both approach slabs
        // flush through the overlap, including the ground lattice cell.
        const inner = Math.min(h.s,L.len-h.s) - (L.shared?.[h.s<L.len/2?0:1] ? EXT+1 : 0);
        const run=L.sideJunction!==undefined && h.d<0 ? Math.min(inner,Math.abs(h.s-L.s[L.sideJunction])) : inner;
        limit = Math.min(limit, this.deckY(L,i,h.u) - .016 - .14 * smooth((run-2) / 2));
      }
      if (i !== 0 && i !== n - 2) continue;
      const o = i ? n-2 : 1, q = i ? n-3 : 2;
      const tx = L.x[q]-L.x[o], tz = L.z[q]-L.z[o], len = Math.hypot(tx,tz) || 1;
      const dx = x-L.x[o], dz = z-L.z[o], along = (dx*tx+dz*tz)/len, off = Math.abs(dx*tz-dz*tx)/len;
      const hold = Math.min(HOLD,(L.len-2*EXT)*.25);
      if (along < -12 || along > hold+RAMP || off > L.w/2+5) continue;
      const w = smooth((along+12)/6) * smooth((hold+RAMP-along)/RAMP) * smooth((L.w/2+5-off)/3);
      // Blend the shoulders of neighbouring parallel paths at the same
      // level. Preserve the exact height on each slab and underpass.
      if (w>0) {
        const f=w*w*w*w;
        sum+=f*(L.y[o]-.016); total+=f;
        minY=Math.min(minY,L.y[o]); maxY=Math.max(maxY,L.y[o]);
      }
      const dist = off + Math.abs(along+EXT);
      if (w > weight || (w===weight && dist<nearest)) { lower = !!L.lower; nearest=dist; weight = w; target = L.y[o] - .016; }
    }
    if (weight) {
      if (maxY-minY<.5 && weight<1) target+=(sum/total-target)*smooth((1-weight)*4);
      if (!lower) weight *= 1-this.cutCover(x,z);
      y += (target-y)*weight;
      this.holdW = weight;
    }
    if (limit < Infinity) { y = Math.min(y,limit); this.holdW = 1; }
    return y;
  }
  /** added to the distance from a walled cut's axis: structures_split.ts asks for the height just inside (-) or just outside (+) of a wall line */ bias: Map<Cut, number> | null = null;
  /** Terrain height y at (x,z) after the underpass cuts and deck voids. */
  fix(x: number, z: number, y: number): number {
    if (!this.corrected.has(key(x,z))) { this.holdW = 0; return y; }
    return this.terrain(x, z, y);
  }
  private terrain(x: number, z: number, y: number): number {
    y = this.bank(x, z, this.zone(x, z, y));
    const dv = this.voidG.at(x, z);
    if (dv) for (const { L, i } of dv) {
      const h = hit(L, i, x, z, this.h as Hit); if (!h || Math.abs(h.d) > L.w / 2 + 1.6) continue;
      const wa = smooth(Math.min(h.s, L.len - h.s) / 8), under = this.deckY(L, i, h.u) - 1.6, q = this.water(x, z), top = q && q.d < 5 && q.w > .5 ? Math.max(under, q.l) : under; if (y > top) y += (top - y) * wa;
    }
    y = this.abutment(x, z, y);
    // Restore surveyed approaches where the bank or a missing lidar cell
    // pulls the paved trail down. Blend out radially, including at path ends.
    const paths = this.paths.at(x,z);
    if (paths) {
      let best=256, level=y, gentle=false;
      for (const {L,i,gentle:fade} of paths) {
        const ax=L.x[i], az=L.z[i], dx=L.x[i+1]-ax, dz=L.z[i+1]-az;
        const u=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));
        const d=(x-ax-u*dx)**2+(z-az-u*dz)**2;
        if (d<best) { gentle=!!fade; best=d; level=L.y[i]+u*(L.y[i+1]-L.y[i]); }
      }
      y+=(level-y)*(gentle ? .34*smooth((16-Math.sqrt(best))/14) : smooth((6-Math.sqrt(best))/4));
    }
    const cg = this.cutG.at(x, z); if (!cg) return this.endHold(x, z, this.under(x, z, y));
    let bw = 0, bt = 0;
    for (let q = 0; q < cg.length;) {
      // the nearest segment of each cut speaks for it (the cell lists a cut's segments one after the other); of several cuts the deepest wins
      const c = cg[q].L, b = this.bias?.get(c) ?? 0; const open = !!(c.gl || c.gr); let bf = c.sl ? SLOPE_W : open ? WALL_LINE + GATE_W : WALL_LINE, bs = -1, by = 0, bd = 0, on = false;
      for (; q < cg.length && cg[q].L === c; q++) { const h = hitCut(c, cg[q].i, x, z, this.h as Hit); if (!h) continue; const f = Math.abs(h.d) - (h.d >= 0 ? c.l : c.r) + b; if ((on && Math.abs(h.d)>=Math.abs(bd)) || (!on && f>bf)) continue; bf = f; bs = h.s; bd = h.d; by = c.y[h.i] + (c.y[h.i + 1] - c.y[h.i]) * h.u; on = true; }
      if (!on) continue;
      const a0 = c.s0 - 3, b0 = c.s1 + 3, wa = bs < a0 ? smooth(bs / Math.max(1, a0)) : bs > b0 ? smooth((c.len - bs) / Math.max(1, c.len - b0)) : 1, w = wa * (c.sl ? smooth((SLOPE_W - bf) / SLOPE_W) : bf <= WALL_LINE ? 1 : gate(c, bs, bd) * smooth(1 - (bf - WALL_LINE) / GATE_W));   // walled: a clean step, not a slope
      if (w > bw) { bw = w; bt = by; }
    }
    return this.endHold(x, z, this.under(x, z, bw > 0 ? y + (bt - y) * bw : y));
  }
  nearCut(x:number,z:number) { return this.cutG.at(x,z) || this.railG.at(x,z); }
  nearDeck(x:number,z:number) { return this.deckG.at(x,z); }
  // Open a side only for mapped turns, including a path joining at a bend.
  openSide(d:Deck,i:number,side:number) {
    if (d.sideJunction!==undefined && side<0 && (i===d.sideJunction-1 || i===d.sideJunction)) return true;
    if (i!==0 && i!==d.x.length-2) return false;
    return !!((d.openEnds??0) & (1<<((i===0?0:2)+(side>0?1:0))));
  }
  /** An interior edge at a junction is traversable. A separate road below it is not. */
  joined(d: Deck, x: number, z: number, y: number) {
    const group=this.deckG.at(x,z); if (!group) return false;
    for (const {L,i} of group) {
      if (L===d) continue;
      const h=hit(L,i,x,z,this.h);
      if (h && Math.abs(h.d)<L.w/2-.03 && Math.abs(this.deckY(L,i,h.u)-y)<.55) return true;
    }
    return false;
  }
  /** A saved elevation distinguishes a street below a bridge. On map travel
   * a crossing street must not snap up to an unrelated overhead road. */
  placementDeck(x: number, z: number, fromY = Infinity, way?: string) {
    // A cycleway can itself be a bridge below a motorway.
    if (way && fromY===Infinity) {
      for (const {L,i} of this.deckG.at(x,z)??[]) {
        if (!L.lower || L.hw!==way) continue;
        const h=hit(L,i,x,z,this.h);
        if (h && Math.abs(h.d)<=L.w/2) return this.deckY(L,i,h.u);
      }
    }
    const d = this.deckAt(x,z,fromY);
    if (!d || d.hw.startsWith('motorway')) return NaN;
    // A saved ride can already be on the maintenance deck. Keep its
    // elevation without offering the deck as a new travel destination.
    if (d.restricted && !Number.isFinite(fromY)) return NaN;
    if (way && way !== d.hw && this.cutG.at(x,z)?.some(({L,i}) => {
      const h = hitCut(L,i,x,z,this.h);
      return L.hw === way && h && h.d <= L.l && h.d >= -L.r;
    })) return NaN;
    const y=this.onDeck(x,z,fromY);
    return fromY>y-1.3 ? y : NaN;
  }
  // A graph edge can start partway across a creek, on bare-earth data
  // metres below its deck. Only force the upper level if there is no
  // lower passage, including at stacked road / creek crossings.
  // Where the deck is higher than that, a rider fits below and stays there (White Street, 5.5 m).
  private reaches(d: Deck, x: number, z: number, y: number, fromY: number) {
    return fromY > y - 1.3 || (d.over==='water' && fromY > y - 4.5 && !this.cutCover(x,z));
  }
  /** The deck whose surface onDeck would answer, or null. */
  deckAt(x: number, z: number, fromY: number): Deck | null {
    const dg = this.deckG.at(x, z); if (!dg) return null; let best: Deck | null = null, by = -1e9;
    for (const { L, i } of dg) { const h = hit(L, i, x, z, this.h as Hit); if (!h || Math.abs(h.d) > L.w / 2) continue; const yd = this.deckY(L, i, h.u); if (this.reaches(L,x,z,yd,fromY) && yd > by) { by = yd; best = L; } }
    return best;
  }
  /** Deck surface at (x,z) if a rideable deck is there and `fromY` (the rider's height) says the rider is on it, else NaN. */
  onDeck(x: number, z: number, fromY: number): number {
    const dg = this.deckG.at(x, z); if (!dg) return NaN; let best = NaN;
    for (const { L, i } of dg) {
      const h = hit(L, i, x, z, this.h as Hit); if (!h || Math.abs(h.d) > L.w / 2) continue;
      const yd = this.deckY(L, i, h.u); if (this.reaches(L,x,z,yd,fromY) && (best !== best || yd > best)) best = yd;
    }
    return best;
  }
}
export { hit, hitCut, smooth };

/** The moving bike owns a single level. Only its centre advances it. Wheel,
 * camera, scenery and water probes must never make a transition. */
export class DeckRide {
  active = false;
  current: Deck | null = null;
  private level = NaN;
  private h:Hit={i:0,u:0,s:0,d:0,px:0,pz:0};
  constructor(private H:Heights, private terrain:(x:number,z:number)=>number) {}

  // A saved deck height comes from placementDeck. An absent one explicitly
  // means the street below, including on a stacked crossing.
  reset(x:number,z:number,y?:number) {
    this.active=true;
    this.current=y===undefined ? null : this.H.deckAt(x,z,y);
    this.level=this.current ? this.height(x,z) : NaN;
  }
  near(x:number,z:number) { return !!(this.H.nearDeck(x,z) || this.H.nearCut(x,z)); }
  height(x:number,z:number) {
    const d=this.current;
    if (!d) return NaN;
    for (const {L,i} of this.H.nearDeck(x,z)??[]) if (L===d) {
      const h=hit(L,i,x,z,this.h);
      if (h && Math.abs(h.d)<=d.w/2) return this.H.deckY(d,i,h.u);
    }
    return NaN;
  }
  // At the outer corners of a slab a coarse land triangle can straddle
  // two banks. Use the existing approach plane at the seam and blend
  // back to the triangulated floor over the wheelbase.
  approach(x:number,z:number,y:number) {
    const group=this.H.nearDeck(x,z);
    if(!group) return y;
    let weight=0,target=y;
    for(const {L,i} of group) {
      if(i!==0 && i!==L.x.length-2)continue;
      const j=i?i+1:0,k=i?i:i+1,dx=L.x[k]-L.x[j],dz=L.z[k]-L.z[j],l=Math.hypot(dx,dz);
      const a=x-L.x[j],b=z-L.z[j],u=(a*dx+b*dz)/l;
      if (u>0 || u< -1.2 || Math.abs(L.y[j]-y)>.55) continue;
      const w=smooth(1+u/1.2)*smooth((L.w/2+.5-Math.abs(a*dz-b*dx)/l)/.5);
      if(w>weight){ weight=w;target=L.y[j]-.016; }
    }
    return y+(target-y)*weight;
  }
  /** The end planes cut the entire width. */
  private end(d:Deck,x:number,z:number) {
    const n=d.x.length-1;
    for (const j of [0,n]) {
      const k=j?n-1:1, dx=d.x[k]-d.x[j],dz=d.z[k]-d.z[j], len=Math.hypot(dx,dz);
      const a=x-d.x[j],b=z-d.z[j];
      if (a*dx+b*dz<=0 && Math.abs(a*dz-b*dx)<=(d.w/2+.2)*len) return true;
    }
    return false;
  }
  private landing(d:Deck,x:number,z:number,level:number) {
    // The ends of adjoining paths can miss the side of a shared slab by
    // centimetres. Only allow a step onto its level, within a wheel radius.
    for (const {L,i} of this.H.nearDeck(x,z)??[]) {
      if (L===d || (i!==0 && i!==L.x.length-2)) continue;
      const j=i?i+1:0, k=i?i:i+1;
      const dx=L.x[k]-L.x[j],dz=L.z[k]-L.z[j],l=Math.hypot(dx,dz);
      const a=x-L.x[j],b=z-L.z[j];
      if (Math.abs(a*dx+b*dz)<.32*l && Math.abs(a*dz-b*dx)<L.w/2*l && Math.abs(L.y[j]-level)<.2) return true;
    }
    const j=d.sideJunction;
    for(const i of j===undefined?[0,d.x.length-2]:[0,d.x.length-2,j-1,j]){
      const h=hit(d,i,x,z,this.h);
      if(h && Math.abs(h.d)<=d.w/2 && this.H.openSide(d,i,h.d))return true;
    }
    return false;
  }
  /** Return false on contact. Do not snap to either side of a vertical face. */
  move(x:number,z:number,a:number,b:number) {
    const H=this.H, d=this.current, group=H.nearDeck(a,b);
    if (!d && !group && !H.nearDeck(x,z) && !H.nearCut(x,z) && !H.nearCut(a,b)) return true;
    const from=d ? this.level : this.terrain(x,z);
    // Allow a kerb plus a steep bank over this distance. Taller vertical
    // faces are retaining walls, even when their tile is still loading.
    const reach=.13+Math.min(.09,.6*Math.hypot(a-x,b-z));
    if (d) {
      const prior=this.height(a,b);
      const tangent=this.h.i;
      const across=(l:Deck,i:number)=>Math.abs((a-x)*(l.z[i+1]-l.z[i])-(b-z)*(l.x[i+1]-l.x[i]))/(l.s[i+1]-l.s[i]);
      // At a fork the new deck may start inside the old one. Transfer at
      // the crossed end plane, before the two profiles diverge.
      for(const {L,i} of group??[]) {
        if (L===d || (i!==0 && i!==L.x.length-2)) continue;
        const h=hit(L,i,a,b,this.h);
        if (h && Math.abs(h.d)<=L.w/2 && (!Number.isFinite(prior) || across(L,i)<across(d,tangent)) && this.end(L,x,z) && Math.abs(L.y[i]-from)<=reach) {
          this.current=L;this.level=this.H.deckY(L,i,h.u);return true;
        }
      }
      if (Number.isFinite(prior)) { this.level=prior; return true; }
    }
    const ground=this.terrain(a,b);
    let covered=false;
    for(const {L,i} of group??[]) {
      const h=hit(L,i,a,b,this.h);
      if(!h || Math.abs(h.d)>L.w/2) continue;
      const y=H.deckY(L,i,h.u);
      // A continuous shared landing, or an entrance crossed from outside.
      const entering=this.end(L,x,z) || this.landing(L,a,b,from);
      if (Math.abs(y-from)<=(entering ? .24 : reach) && (d || entering)) {
        this.current=L; this.level=y; return true;
      }
      if (y-ground<2.25 && !H.cutCover(a,b)) covered=true;
    }
    const exit=d && (this.end(d,a,b) || this.landing(d,x,z,from));
    if (d && !exit) return false;
    if (covered || Math.abs(ground-from)>(exit ? .24 : reach)) return false;
    this.current=null;this.level=NaN;
    return true;
  }
  /** Reject a disc straddling a rail or wedged between bank and soffit
   * even before the destination's tile has installed its walls. */
  clear(x:number,z:number,r:number,y:number) {
    const H=this.H;
    for(const {L,i} of H.nearDeck(x,z)??[]) {
      const h=hit(L,i,x,z,this.h); if(!h || Math.abs(h.d)>L.w/2+r)continue;
      const top=H.deckY(L,i,h.u);
      if (Number.isFinite(y)) {
        if(Math.abs(top-y)<.24 && Math.abs(h.d)>L.w/2-r && !H.openSide(L,i,h.d) && !H.joined(L,x,z,y)) return false;
      } else if (!H.cutCover(x,z) && top-this.terrain(x,z)<2.25) return false;
    }
    return true;
  }
}
