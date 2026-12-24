import { readCut, type Way } from '../core/cut';
import { DATA } from '../core/world';

/**
 * Street network knowledge for the props system, all from graph.cut (OSM) and places.json:
 * which streets exist where, junctions and their approach roads, which parts are campus, and where lamps, speed signs and name posts belong.
 * Nothing is placed by hand. Positions come from walking the real centrelines; only spacing and side are seeded.
 */
export const ROAD = /^(residential|tertiary|secondary|primary|unclassified|living_street|secondary_link|tertiary_link|primary_link)$/;
const PATH = /^(footway|cycleway|path|pedestrian)$/;
/** width of a way with no width in the data, metres */
export const WAYW: Record<string, number> = { footway: 2, path: 2, cycleway: 2.6, pedestrian: 3, steps: 2, service: 3.4, driveway: 3, track: 3 };
const RANK: Record<string, number> = { primary: 5, primary_link: 3, secondary: 4, secondary_link: 3, tertiary: 3, tertiary_link: 2, unclassified: 2, residential: 1, living_street: 1 };
export const hash = (a: number, b = 0, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export interface Edge { a: number; b: number; p: number[]; h: string; w?: number; n?: string; ms?: number; o?: number; sw?: number; x?: number; len: number; cum?: Float32Array }
export interface Appr { /** unit vector leaving the junction along this road */ ux: number; uz: number; w: number; name: string; rank: number; e: number; ms: number }
export interface Lamp { x: number; z: number; /** unit vector from the pole towards where the head points */ nx: number; nz: number; campus: boolean; arm: boolean; /** along a street (not a campus path or a corner) */ street?: boolean }
export interface SpeedSign { x: number; z: number; nx: number; nz: number; v: number }
export interface NamePost { x: number; z: number; names: string[]; dirs: number[]; node: number }
/** Main Quad: the park in OpenStreetMap (way 138183447), its border walks, and the lawn down to the terrace of Foellinger Auditorium; xmin, xmax, zmin, zmax in metres. The map has no lamps there, a student reported that there are none (public issue #9), and photos show none, so the rule adds none */
const QUAD = [52, 152, 104, 532];
export interface Seeds { lamps: Lamp[]; speeds: SpeedSign[]; posts: NamePost[] }

const key = (a: number, b: number) => (a + 2048) * 4096 + (b + 2048);
export async function loadNet() {
  const [cut, places] = await Promise.all([readCut(DATA + 'graph.cut'), fetch(DATA + 'places.json').then((r) => r.json()).catch(() => [] as any[])]);
  return buildNet(cut, places);
}
/** what the placement rules need to know about a tile: the surface class at a world point and whether it lies inside a building */
export interface PlaceEnv { surfaceAt(x: number, z: number): number; inBuilding(x: number, z: number): boolean; /** trees of the tile (TileData.tr, 6 numbers each, cm) and its corner: a lamp keeps clear of trunks */ trees?: Uint16Array; ox?: number; oz?: number }
/** surface classes a post must never stand on or beside: road, service, parking, driveway, cycleway, sidewalk (0-5), water, rail */
export const NO_POST = (s: number) => s <= 5 || s === 11 || s === 18;
export const POST_GAP = 1.6, POST_EDGE = .8;
export function buildNet(cut: { meta: any }, places: any[]) {
  // Only our length and interpolation caches are writable. Keep one shared
  // polyline and node table, including for edges exposed by the lamp audit.
  const edges: Edge[] = cut.meta.edges.map((e: Edge) => ({
    a:e.a, b:e.b, p:e.p, h:e.h, w:e.w, n:e.n, ms:e.ms, o:e.o, sw:e.sw, x:e.x, len:0
  })), nodes: number[][] = cut.meta.nodes, T = 256;
  // ---- lengths, per-tile edge lists (every tile a segment comes within 14 m of), road adjacency
  const tileEdges = new Map<number, number[]>(), nodeRoads = new Map<number, number[]>();
  edges.forEach((e, i) => {
    const p = e.p; let L = 0; for (let k = 2; k < p.length; k += 2) L += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]); e.len = L;
    if (e.h === 'steps' || e.h === 'track' || e.h === 'motorway' || e.h === 'motorway_link' || e.h === 'busway') return;
    if (e.h === 'service' && !e.n) { /* alleys and driveways are not lit and carry no signs */ }
    if (ROAD.test(e.h)) for (const n of [e.a, e.b]) { let l = nodeRoads.get(n); if (!l) nodeRoads.set(n, (l = [])); l.push(i); }
    if (e.h === 'service' || e.h === 'footway' && e.sw) return; // sidewalks and service ways never need lamp seeds
    let last = -1;
    for (let k = 0; k + 3 < p.length || k === 0; k += 2) {
      const x0 = Math.min(p[k], p[k + 2] ?? p[k]) - 14, x1 = Math.max(p[k], p[k + 2] ?? p[k]) + 14, z0 = Math.min(p[k + 1], p[k + 3] ?? p[k + 1]) - 14, z1 = Math.max(p[k + 1], p[k + 3] ?? p[k + 1]) + 14;
      for (let a = Math.floor(x0 / T); a <= Math.floor(x1 / T); a++) for (let b = Math.floor(z0 / T); b <= Math.floor(z1 / T); b++) { const q = key(a, b); if (q === last) continue; let l = tileEdges.get(q); if (!l) tileEdges.set(q, (l = [])); if (l[l.length - 1] !== i) l.push(i); last = q; }
      if (p.length < 4) break;
    }
  });
  // ---- campus: within about 140 m of a university or campus-building place
  const campus = new Set<number>(); for (const q of places as any[]) if (/college_university|campus_building|university/.test(q[1] ?? '')) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) campus.add(key(Math.floor(q[2] / 64) + a, Math.floor(q[3] / 64) + b));
  const isCampus = (x: number, z: number) => campus.has(key(Math.floor(x / 64), Math.floor(z / 64)));
  // ---- junction grid (road nodes with 2+ road ends)
  const jgrid = new Map<number, number[]>(); for (const [n, l] of nodeRoads) if (l.length >= 2) { const q = key(Math.floor(nodes[n][0] / 64), Math.floor(nodes[n][1] / 64)); let c = jgrid.get(q); if (!c) jgrid.set(q, (c = [])); c.push(n); }
  const deg = (n: number) => nodeRoads.get(n)?.length ?? 0;
  /** nearest road node within r metres with at least minDeg road ends */
  function nearJunction(x: number, z: number, r: number, minDeg = 3): number {
    let best = -1, bd = r * r; for (let a = Math.floor((x - r) / 64); a <= Math.floor((x + r) / 64); a++) for (let b = Math.floor((z - r) / 64); b <= Math.floor((z + r) / 64); b++) for (const n of jgrid.get(key(a, b)) ?? []) { if (deg(n) < minDeg) continue; const d = (nodes[n][0] - x) ** 2 + (nodes[n][1] - z) ** 2; if (d < bd) { bd = d; best = n; } } return best;
  }
  const cumOf = (e: Edge) => { if (!e.cum) { const c = new Float32Array(e.p.length / 2); for (let k = 1; k < c.length; k++) c[k] = c[k - 1] + Math.hypot(e.p[k * 2] - e.p[k * 2 - 2], e.p[k * 2 + 1] - e.p[k * 2 - 1]); e.cum = c; } return e.cum; };
  /** point and unit tangent at arc length s (travel a to b) */
  function at(e: Edge, s: number, o: { x: number; z: number; tx: number; tz: number }, from = 0) {
    const c = cumOf(e), p = e.p; let k = Math.max(0, from); while (k < c.length - 2 && c[k + 1] < s) k++;
    const l = c[k + 1] - c[k] || 1, u = Math.max(0, Math.min(1, (s - c[k]) / l)), dx = p[k * 2 + 2] - p[k * 2], dz = p[k * 2 + 3] - p[k * 2 + 1], d = Math.hypot(dx, dz) || 1;
    o.x = p[k * 2] + dx * u; o.z = p[k * 2 + 1] + dz * u; o.tx = dx / d; o.tz = dz / d; return k;
  }
  /** roads leaving a junction with unit directions, sorted by angle */
  const apprCache = new Map<number, Appr[]>();
  function approaches(n: number): Appr[] {
    let r = apprCache.get(n); if (r) return r; r = [];
    for (const ei of nodeRoads.get(n) ?? []) {
      const e = edges[ei], o = { x: 0, z: 0, tx: 0, tz: 0 }, end = e.a === n ? 0 : e.len, s = Math.min(e.len, 7);
      at(e, e.a === n ? s : e.len - s, o); let ux = e.a === n ? o.x - nodes[n][0] : o.x - nodes[n][0], uz = o.z - nodes[n][1]; const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l; void end;
      r.push({ ux, uz, w: e.w ?? 7, name: e.n ?? '', rank: RANK[e.h] ?? 1, e: ei, ms: e.ms ?? 0 });
    }
    r.sort((p, q) => Math.atan2(p.uz, p.ux) - Math.atan2(q.uz, q.ux)); apprCache.set(n, r); return r;
  }
  /** the corner of the junction whose two roads meet closest to a right angle: point beside the kerb, plus the two roads */
  function corner(n: number, skip = 0) {
    const A = approaches(n), m = A.length; if (m < 2) return null; const cand: { i: number; g: number }[] = [];
    for (let i = 0; i < m; i++) { const a = A[i], b = A[(i + 1) % m]; let g = Math.atan2(b.uz, b.ux) - Math.atan2(a.uz, a.ux); if (g <= 0) g += Math.PI * 2; if (g < .5 || g > Math.PI * 1.1) continue; cand.push({ i, g }); }
    cand.sort((p, q) => Math.abs(p.g - Math.PI / 2) - Math.abs(q.g - Math.PI / 2)); const c = cand[skip % Math.max(1, cand.length)]; if (!c) return null;
    const a = A[c.i], b = A[(c.i + 1) % m], back = 1.9, [nx, nz] = nodes[n];
    return { x: nx + a.ux * (b.w / 2 + back) + b.ux * (a.w / 2 + back), z: nz + a.uz * (b.w / 2 + back) + b.uz * (a.w / 2 + back), a, b };
  }
  /** nearest point on any road or path of tile edge list; returns tangent and distance */
  function nearest(tileKey: number, x: number, z: number, maxD: number, roadsOnly = false) {
    let bd = maxD * maxD, r: { x: number; z: number; tx: number; tz: number; d: number; e: number } | null = null;
    for (const ei of tileEdges.get(tileKey) ?? []) {
      const e = edges[ei]; if (roadsOnly && !ROAD.test(e.h)) continue; const p = e.p;
      for (let k = 0; k + 3 < p.length; k += 2) {
        const ax = p[k], az = p[k + 1], ex = p[k + 2] - ax, ez = p[k + 3] - az, l = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l)), cx = ax + ex * t, cz = az + ez * t, d = (x - cx) ** 2 + (z - cz) ** 2;
        if (d < bd) { bd = d; const q = Math.sqrt(l); r = { x: cx, z: cz, tx: ex / q, tz: ez / q, d: Math.sqrt(d), e: ei }; }
      }
    }
    return r;
  }
  // ---- every way that a fence, wall or prop may have to leave open: footways, paths, cycleways, service lanes and driveways (not roads: walls follow those)
  const wayGrid = new Map<number, number[]>(); // 32 m cells -> flat [edge, segment index]
  edges.forEach((e, i) => {
    if (!(e.h in WAYW)) return; const p = e.p;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const x0 = Math.min(p[k], p[k + 2]) - 2, x1 = Math.max(p[k], p[k + 2]) + 2, z0 = Math.min(p[k + 1], p[k + 3]) - 2, z1 = Math.max(p[k + 1], p[k + 3]) + 2;
      for (let a = Math.floor(x0 / 32); a <= Math.floor(x1 / 32); a++) for (let b = Math.floor(z0 / 32); b <= Math.floor(z1 / 32); b++) { const q = key(a, b); let l = wayGrid.get(q); if (!l) wayGrid.set(q, (l = [])); l.push(i, k); }
    }
  });
  const wayWidth = (e: Edge) => Math.max(1.4, Math.min(8, e.w ?? WAYW[e.h] ?? 2));
  /** parts (as fractions 0..1 of the segment a->b) where a path or driveway crosses it, widened by half the way plus margin; sorted and merged */
  function gaps(ax: number, az: number, bx: number, bz: number, margin = .45): number[][] {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < .3) return [];
    const out: number[][] = [], seen = new Set<number>();
    for (let a = Math.floor((Math.min(ax, bx) - 2) / 32); a <= Math.floor((Math.max(ax, bx) + 2) / 32); a++) for (let b = Math.floor((Math.min(az, bz) - 2) / 32); b <= Math.floor((Math.max(az, bz) + 2) / 32); b++) {
      const l = wayGrid.get(key(a, b)); if (!l) continue;
      for (let m = 0; m < l.length; m += 2) {
        const id = l[m] * 4096 + l[m + 1]; if (seen.has(id)) continue; seen.add(id); const e = edges[l[m]], p = e.p, k = l[m + 1];
        const ex = p[k + 2] - p[k], ez = p[k + 3] - p[k + 1], den = dx * ez - dz * ex, w = wayWidth(e) / 2 + margin;
        // closest approach of the two segments, sampled: the fence is cut where it comes within w of the way's centre line
        const el = Math.hypot(ex, ez) || 1, sn = Math.abs(den) / (L * el) || 0;
        if (sn < .12) { // nearly parallel: cut only where the fence really lies on the way
          const dd = Math.abs(((p[k] - ax) * dz - (p[k + 1] - az) * dx) / L); if (dd > w) continue;
          const t0 = ((p[k] - ax) * dx + (p[k + 1] - az) * dz) / (L * L), t1 = ((p[k + 2] - ax) * dx + (p[k + 3] - az) * dz) / (L * L); out.push([Math.min(t0, t1), Math.max(t0, t1)]); continue;
        }
        const t = ((p[k] - ax) * ez - (p[k + 1] - az) * ex) / den, u = ((p[k] - ax) * dz - (p[k + 1] - az) * dx) / den; // a + t d = p + u e
        const reach = w / sn / L; // how far along the fence the way's half width reaches
        // the way segment itself spans u in 0..1; ends are not crossings unless the fence passes within w of them
        const pad = w / el; if (u < -pad || u > 1 + pad) continue; if (t < -reach || t > 1 + reach) continue; out.push([t - reach, t + reach]);
      }
    }
    if (!out.length) return out; out.sort((p, q) => p[0] - q[0]); const m: number[][] = [out[0].slice()];
    for (let i = 1; i < out.length; i++) { const g = m[m.length - 1]; if (out[i][0] <= g[1]) g[1] = Math.max(g[1], out[i][1]); else m.push(out[i].slice()); }
    return m.filter((g) => g[1] > 0 && g[0] < 1);
  }
  /** nearest way centre line within r metres: signed lateral offset d (+ to the right of travel, x east z south), tangent, width */
  function wayAt(x: number, z: number, r: number) {
    let best: { d: number; tx: number; tz: number; w: number; px: number; pz: number; cyc: boolean } | null = null, bd = r;
    for (const [i, k] of ((): number[][] => { const l = wayGrid.get(key(Math.floor(x / 32), Math.floor(z / 32))) ?? []; const o: number[][] = []; for (let m = 0; m < l.length; m += 2) o.push([l[m], l[m + 1]]); return o; })()) {
      const e = edges[i], p = e.p, ax = p[k], az = p[k + 1], ex = p[k + 2] - ax, ez = p[k + 3] - az, ll = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / ll)), cx = ax + ex * t, cz = az + ez * t, d = Math.hypot(x - cx, z - cz);
      if (d < bd) { bd = d; const q = Math.sqrt(ll); best = { d: ((x - cx) * -ez + (z - cz) * ex) / q, tx: ex / q, tz: ez / q, w: wayWidth(e), px: cx, pz: cz, cyc: e.h === 'cycleway' }; }
    }
    return best;
  }
  /** lamps, speed signs and name posts whose position falls inside tile (tx,tz) */
  const unlit = (x: number, z: number) => x > QUAD[0] && x < QUAD[1] && z > QUAD[2] && z < QUAD[3];
  function seed(tx: number, tz: number): Seeds {
    const out: Seeds = { lamps: [], speeds: [], posts: [] }, ox = tx * T, oz = tz * T, inT = (x: number, z: number) => x >= ox && x < ox + T && z >= oz && z < oz + T, o = { x: 0, z: 0, tx: 0, tz: 0 };
    for (const ei of tileEdges.get(key(tx, tz)) ?? []) {
      const e = edges[ei], road = ROAD.test(e.h), rank = RANK[e.h] ?? 0, w = e.w ?? (road ? 7 : 2.5);
      if (e.len < 12) continue; const mid = e.p.length >> 2 << 1, camp = isCampus(e.p[mid], e.p[mid + 1]);
      if (!road && !(PATH.test(e.h) && !e.sw && camp)) continue; // paths are lit on campus only
      const step = camp ? (road ? 30 : 26) : rank >= 4 ? 38 : rank === 3 ? 46 : road ? 62 : 0; if (!step) continue;
      const side0 = hash(ei, 1) < .5 ? 1 : -1; let from = 0, i = 0;
      // main streets are cut into short pieces at every crossing: a piece shorter than the lamp spacing still gets one lamp in its middle (lampSpots drops it when a neighbour is close), or whole blocks stay dark
      const one = road && rank >= 3 && e.len >= 22 && e.len < step * 1.15;
      for (let s = one ? e.len / 2 : step * (.35 + .4 * hash(ei, 2)); s < e.len; s += one ? 1e9 : step * (.92 + .16 * hash(ei, 3, i)), i++) {
        if (road && (s < 11 || s > e.len - 11) && deg(e.a) >= 3 && deg(e.b) >= 3) continue; if (s < 6 || s > e.len - 6) continue;
        from = at(e, s, o, 0); const sd = side0 * (i % 2 ? -1 : 1), rx = -o.tz, rz = o.tx, off = road ? w / 2 + 1.5 + (rank >= 4 ? .7 : 0) : Math.max(2.1, w / 2 + 1.2);
        const x = o.x + rx * off * sd, z = o.z + rz * off * sd; if (!inT(x, z) || unlit(x, z)) continue;
        out.lamps.push({ x, z, nx: -rx * sd, nz: -rz * sd, campus: camp, arm: road && !camp, street: road });
      }
      void from;
      // speed limit: where the posted speed changes along the road, and repeated on long main roads
      if (road && rank >= 2 && e.ms && e.len > 60) {
        const sp = (s: number, dir: 1 | -1) => { at(e, s, o); const tx = o.tx * dir, tz = o.tz * dir, rx = -tz, rz = tx, off = w / 2 + 1.7, x = o.x + rx * off, z = o.z + rz * off; if (inT(x, z)) out.speeds.push({ x, z, nx: -tx, nz: -tz, v: e.ms! }); };
        const differs = (n: number) => { for (const a of approaches(n)) if (a.e !== ei && a.name && a.name === e.n && a.ms && a.ms !== e.ms) return true; return false; };
        if (differs(e.a) || (deg(e.a) >= 3 && hash(ei, 7) < .3)) sp(Math.min(22, e.len * .3), 1); if (!e.o && (differs(e.b) || (deg(e.b) >= 3 && hash(ei, 8) < .3))) sp(e.len - Math.min(22, e.len * .3), -1);
        if (rank >= 3) for (let s = 400; s < e.len - 80; s += 400) sp(s + 60 * hash(ei, s), 1);
      }
    }
    // junction corner lamps and street-name posts, for junctions that lie inside this tile
    for (let a = Math.floor(ox / 64); a < (ox + T) / 64; a++) for (let b = Math.floor(oz / 64); b < (oz + T) / 64; b++) for (const n of jgrid.get(key(a, b)) ?? []) {
      if (deg(n) < 3 || !inT(nodes[n][0], nodes[n][1])) continue;
      const c = corner(n, 0), c2 = corner(n, 1); if (!c) continue; const camp = isCampus(nodes[n][0], nodes[n][1]);
      if (hash(n, 5) < (camp ? .9 : .75) && !unlit(c.x, c.z)) out.lamps.push({ x: c.x, z: c.z, nx: nodes[n][0] - c.x, nz: nodes[n][1] - c.z, campus: camp, arm: !camp }), (() => { const l = out.lamps[out.lamps.length - 1], d = Math.hypot(l.nx, l.nz) || 1; l.nx /= d; l.nz /= d; })();
      const cc = c2 && c2 !== c ? c2 : c, names = [cc.a.name, cc.b.name]; if (!names[0] && !names[1]) continue;
      out.posts.push({ x: cc.x, z: cc.z, names, dirs: [Math.atan2(-cc.a.uz, cc.a.ux), Math.atan2(-cc.b.uz, cc.b.ux)], node: n });
    }
    return out;
  }
  /** a pole-like thing never stands on the carriageway or on the centre line of a path: walk it off the road, then out to the edge of any footway under it. null when nowhere fits */
  function settle(tk: number, surfaceAt: (x: number, z: number) => number, x: number, z: number, extra = 1.3): [number, number] | null {
    if (surfaceAt(x, z) <= 4) {
      const n = nearest(tk, x, z, 25, true); if (!n) return null; let dx = x - n.x, dz = z - n.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; let ok = false;
      for (let k = 1; k <= 12 && !ok; k++) { const px = x + dx * k * .7, pz = z + dz * k * .7; if (surfaceAt(px, pz) > 4) { x = px; z = pz; ok = true; } } if (!ok) return null;
    }
    // out to 1.3 m beside the paved width of any footway or cycleway; up to three tries because paths run side by side (D16: 1.9 m was inside the rider's line)
    for (let it = 0; it < 3; it++) {
      const w = wayAt(x, z, 6); if (!w) break;
      const half = w.w / 2 + extra; if (Math.abs(w.d) >= half) break;
      let sd = w.d >= 0 ? 1 : -1; if (Math.abs(w.d) < .25) { const n = nearest(tk, x, z, 30, true); if (n) sd = ((x - n.x) * -w.tz + (z - n.z) * w.tx) >= 0 ? 1 : -1; } x = w.px - w.tz * sd * half; z = w.pz + w.tx * sd * half;
    }
    return surfaceAt(x, z) <= 4 ? null : [x, z];
  }
  /** D16b: a place where a solid post may stand: off every carriageway, cycleway, path and crossing, at least POST_EDGE from the painted edge of one, not in a building */
  function legal(tk: number, env: PlaceEnv, x: number, z: number): boolean {
    if (NO_POST(env.surfaceAt(x, z)) || env.inBuilding(x, z)) return false;
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; if (NO_POST(env.surfaceAt(x + Math.cos(a) * (POST_EDGE + .05), z + Math.sin(a) * (POST_EDGE + .05)))) return false; }
    const w = wayAt(x, z, 6); if (w && Math.abs(w.d) < w.w / 2 + POST_EDGE) return false;
    const r = nearest(tk, x, z, 25, true); if (r && r.d < (edges[r.e].w ?? 7) / 2 + POST_EDGE) return false;
    return true;
  }
  /** Where the ground beside a street is paved from kerb to shop front (Green Street, both downtowns) no spot is `legal`, because a post may not stand on a sidewalk. There a lamp stands as in the real street:
   *  in the kerb strip, .75 m behind the kerb line, clear of trunks, crossings, doors and other posts, and .9 m off the line people and riders follow along the walk. Slides up to 10 m along the street. */
  function kerbSpot(tk: number, env: PlaceEnv, x: number, z: number, taken: number[]): [number, number] | null {
    const n = nearest(tk, x, z, 25, true); if (!n) return null; let ux = -n.tz, uz = n.tx; if ((x - n.x) * ux + (z - n.z) * uz < 0) { ux = -ux; uz = -uz; }
    const half = (edges[n.e].w ?? 7) / 2, bx = (Math.floor(tk / 4096) - 2048) * T, bz = (tk % 4096 - 2048) * T, tr = env.trees;
    for (let k = 0; k < 15; k++) {
      const s = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 1.4, cx = n.x + n.tx * s, cz = n.z + n.tz * s; let kerb = -1;
      for (let d = Math.max(1.5, half - 2.5); d < half + 6; d += .25) if (env.surfaceAt(cx + ux * d, cz + uz * d) > 4) { kerb = d; break; } if (kerb < 0) continue;
      let off = kerb + .75; { // the mapped walk line sometimes runs right along the kerb of a wide pavement: then the lamp stands a metre behind that line instead of in it
        const w = wayAt(cx + ux * off, cz + uz * off, 3); if (w && Math.abs(w.tx * n.tx + w.tz * n.tz) > .8) { const o = (w.px - cx) * ux + (w.pz - cz) * uz; if (Math.abs(off - o) < .9) off = o + .95; } if (off > kerb + 2.6) continue; }
      const px = cx + ux * off, pz = cz + uz * off; if (px < bx + .8 || px > bx + T - .8 || pz < bz + .8 || pz > bz + T - .8) continue;
      let ok = nearJunction(px, pz, 9, 3) < 0; for (let a = 0; a < 8 && ok; a++) { const c = Math.cos(a * Math.PI / 4), q = Math.sin(a * Math.PI / 4), sf = env.surfaceAt(px + c * .45, pz + q * .45); if (sf <= 4 || sf === 11 || sf === 18 || env.inBuilding(px + c * .8, pz + q * .8)) ok = false; } if (!ok) continue;
      const w = wayAt(px, pz, 5); if (w && Math.abs(w.d) < (Math.abs(w.tx * n.tx + w.tz * n.tz) > .8 ? .9 : w.w / 2 + .5)) continue;
      for (let i = 0; i < taken.length && ok; i += 2) if ((taken[i] - px) ** 2 + (taken[i + 1] - pz) ** 2 < POST_GAP * POST_GAP) ok = false;
      if (tr) for (let i = 0; i + 1 < tr.length && ok; i += 6) if ((bx + tr[i] / 100 - px) ** 2 + (bz + tr[i + 1] / 100 - pz) ** 2 < 2.6) ok = false;
      if (ok) { taken.push(px, pz); return [px, pz]; }
    }
    return null;
  }
  /** The lamps of a tile that the rule adds to the mapped ones (`data`, flat x,z): none within 14 m of a mapped lamp, none within 17 m of another street lamp on the same side of a street. */
  function lampSpots(tk: number, env: PlaceEnv, seeds: Lamp[], data: number[], taken: number[]): (Lamp & { paved: boolean })[] {
    const out: (Lamp & { paved: boolean })[] = [];
    for (const l of seeds) {
      let near = false; for (let i = 0; i < data.length && !near; i += 2) near = (data[i] - l.x) ** 2 + (data[i + 1] - l.z) ** 2 < 196; if (near) continue;
      if (l.street) for (const o of out) if (o.street && (o.x - l.x) ** 2 + (o.z - l.z) ** 2 < 289 && o.nx * l.nx + o.nz * l.nz > 0) { near = true; break; } if (near) continue;
      const a = place(tk, env, l.x, l.z, taken, 5, 9), q = a ?? (l.street ? kerbSpot(tk, env, l.x, l.z, taken) : null); if (q) { out.push({ ...l, x: q[0], z: q[1], paved: !a }); continue; }
      // a corner of a main street that is paved all over (First and Green): the lamp goes to the kerb strip like a street lamp, unless another lamp stands within 14 m of that spot
      if (!l.street) {
        const m = nearest(tk, l.x, l.z, 25, true); if (!m || (RANK[edges[m.e].h] ?? 0) < 3) continue;
        const c = kerbSpot(tk, env, l.x, l.z, taken); if (!c) continue;
        let lit = false; for (const o of out) if ((o.x - c[0]) ** 2 + (o.z - c[1]) ** 2 < 196) { lit = true; break; }
        for (let i = 0; i < data.length && !lit; i += 2) lit = (data[i] - c[0]) ** 2 + (data[i + 1] - c[1]) ** 2 < 196;
        if (lit) taken.length -= 2; else out.push({ ...l, x: c[0], z: c[1], paved: true }); continue;
      }
      // no room on this side: the other side of the street
      const n = l.street ? nearest(tk, l.x, l.z, 25, true) : null, r = n && kerbSpot(tk, env, 2 * n.x - l.x, 2 * n.z - l.z, taken); if (r) out.push({ ...l, x: r[0], z: r[1], nx: -l.nx, nz: -l.nz, paved: true });
    }
    return out;
  }
  /** nearest legal spot to (x,z), at most maxR metres away and POST_GAP from every point in `taken` (flat x,z pairs); the spot is added to `taken`. Candidates run outwards from the road first. clearJ: no spot within that many metres of a junction (riders cut the corner there: the robot hit a lamp at (-3785,-2743) at 7.6 m/s). null when none */
  function place(tk: number, env: PlaceEnv, x: number, z: number, taken: number[], maxR = 5, clearJ = 0): [number, number] | null {
    const free = (px: number, pz: number) => { for (let i = 0; i < taken.length; i += 2) if ((taken[i] - px) ** 2 + (taken[i + 1] - pz) ** 2 < POST_GAP * POST_GAP) return false; return true; };
    const n = nearest(tk, x, z, 25, true); let ox = 0, oz = 0; if (n) { ox = x - n.x; oz = z - n.z; const l = Math.hypot(ox, oz); if (l > .01) { ox /= l; oz /= l; } else { ox = 0; oz = 0; } }
    // posts of two tiles are seeded apart, so each stays 0.8 m inside its own tile: the 1.6 m gap then holds across the border too
    const bx = (Math.floor(tk / 4096) - 2048) * T, bz = (tk % 4096 - 2048) * T, M = POST_GAP / 2, inside = (px: number, pz: number) => px >= bx + M && px <= bx + T - M && pz >= bz + M && pz <= bz + T - M;
    const cand: [number, number, number][] = [[0, x, z]];
    for (let r = .5; r <= maxR + 1e-6; r += .5) for (let a = 0; a < 12; a++) { const t = a * Math.PI / 6, c = Math.cos(t), s = Math.sin(t); cand.push([r + .35 * (1 - (c * ox + s * oz)), x + c * r, z + s * r]); }
    cand.sort((p, q) => p[0] - q[0]);
    for (const [, px, pz] of cand) if (inside(px, pz) && free(px, pz) && legal(tk, env, px, pz) && (!clearJ || nearJunction(px, pz, clearJ, 3) < 0)) { taken.push(px, pz); return [px, pz]; }
    return null;
  }
  return { source: cut.meta.edges as Way[], edges, nodes, isCampus, nearJunction, approaches, corner, nearest, seed, deg, at, gaps, wayAt, tileKey: key, settle, place, legal, lampSpots };
}
export type Net = Awaited<ReturnType<typeof loadNet>>;
