import { workAt } from './land_rules';
import type { Ctx, TileData } from '../core/types';
import type { SolidsEx } from '../core/solids';
import type { CarType } from './traffic_models';
import { Net } from './traffic_net';

/**
 * Parked cars for one tile. Two sources, both real geometry:
 *  - kerbside: along streets from graph.cut, outside the driving lanes, never near junctions, crossings or bike lanes
 *  - parking lots: stalls laid out by pipeline/cars_data.py from OSM parking polygons and aisles (aligned to the lot)
 * Placement is seeded by edge / lot ids so a tile always fills the same way.
 */
export interface ParkedTile { n: number; /** per car: x, z, heading, type, paint, y, pitch, roll */ rec: Float32Array }
export const REC = 8;
const rng = (seed: number) => { let s = (seed ^ 0x9e3779b9) >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const pickWeighted = <T>(items: T[], w: (t: T) => number, r: number) => { let tot = 0; for (const i of items) tot += w(i); r *= tot; for (const i of items) { r -= w(i); if (r <= 0) return i; } return items[items.length - 1]; };
let lotIndex: Set<string> | null = null;

export async function buildParked(ctx: Ctx, net: Net, t: TileData, types: CarType[], paintW: number[]): Promise<ParkedTile | null> {
  const T = ctx.index.tile, solids = ctx.solids as SolidsEx, out: number[] = [], circles: number[] = [], H = { at: (x: number, z: number) => ctx.groundAt(x, z) };
  const ways = await net.ways(); if (!t.live) return null; const lanes = await net.lanes(t.ox + T / 2, t.oz + T / 2, T * 0.72); if (!t.live) return null;
  const share = (c: CarType) => c.parked ?? c.weight, kerbTypes = types.filter((c) => !c.bus && share(c) > 0), lotTypes = kerbTypes;
  /** surface class of the world point, -1 if its tile is not loaded yet */
  const surf = (x: number, z: number) => { const a = Math.floor(x / T), b = Math.floor(z / T), q = ctx.tiles.get(a + '_' + b); return q ? q.sf[Math.floor(z - b * T) * T + Math.floor(x - a * T)] : -1; };
  /** all nine points of the footprint (three along, three across) stand on road or parking surface */
  const footOk = (x: number, z: number, h: number, ty: CarType) => { const fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h); for (const o of [-ty.L / 2 + 0.3, 0, ty.L / 2 - 0.3]) for (const l of [-ty.W / 2 + 0.1, 0, ty.W / 2 - 0.1]) { const sc = surf(x + fx * o + rx * l, z + fz * o + rz * l); if (sc !== -1 && sc !== 0 && sc !== 2) return false; } return true; };
  const place = (x: number, z: number, h: number, ty: CarType, paint: number) => {
    if (workAt(x,z,Math.hypot(ty.L,ty.W)/2) || !Net.waysFree(ways, x, z, h, ty.L, ty.W) || !Net.waysFree(lanes, x, z, h, ty.L, ty.W) || Net.swept(lanes, x, z, h, ty.L, ty.W)) return; // every way keeps its free strip, and nobody parks where cars drive
    for (let n = 0, i = Math.max(0, out.length - 8 * 60); i < out.length && n < 12; i += 8) if (out[i + 3] === ty.id && (out[i] - x) ** 2 + (out[i + 1] - z) ** 2 < 196) { if (ty.H > 1.95) return; if (out[i + 4] === paint) { paint = (paint + 1 + (n % 3)) % paintW.length; n++; i = Math.max(0, out.length - 8 * 60) - 8; } } // no twins side by side: another colour, and one van at a place
    const fx = Math.sin(h), fz = -Math.cos(h), yF = H.at(x + fx * -ty.zf, z + fz * -ty.zf), yR = H.at(x + fx * -ty.zr, z + fz * -ty.zr), rx = Math.cos(h), rz = Math.sin(h), yRt = H.at(x + rx * 0.9, z + rz * 0.9), yLt = H.at(x - rx * 0.9, z - rz * 0.9);
    out.push(x, z, h, ty.id, paint, (yF + yR + yRt + yLt) / 4, Math.atan2(yF - yR, ty.zr - ty.zf), Math.atan2(yRt - yLt, 1.8));
    // three overlapping discs along the body so the rider and the bike cannot clip the doors
    const n = Math.max(2, Math.ceil((ty.L - 1.8) / 1.3) + 1), half = (ty.L - 1.8) / 2;
    for (let i = 0; i < n; i++) { const o = n === 1 ? 0 : -half + (i * 2 * half) / (n - 1); circles.push(x + fx * o, z + fz * o, ty.W / 2 - 0.02); }
  };
  const pickPaint = (r: number) => { let tot = 0; for (const w of paintW) tot += w; r *= tot; for (let i = 0; i < paintW.length; i++) { r -= paintW[i]; if (r <= 0) return i; } return 0; };

  // ---------------------------------------------------------------- kerbside
  const seen = new Set<number>(), cx = t.ox + T / 2, cz = t.oz + T / 2;
  net.near(cx, cz, T * 0.72, (e) => {
    if (seen.has(e.id)) return; seen.add(e.id);
    const m = e.p.length / 4 | 0, mx = e.p[m * 2], mz = e.p[m * 2 + 1];
    if (mx < t.ox || mx >= t.ox + T || mz < t.oz || mz >= t.oz + T) return; // an edge belongs to the tile that holds its middle vertex
    if (!['residential', 'tertiary', 'unclassified', 'living_street'].includes(e.h) || e.w < Net.PARK_W || e.len < 14) return; // narrower has no room for a parked car and two-way traffic
    const cum = [0]; for (let k = 2; k < e.p.length; k += 2) cum.push(cum[cum.length - 1] + Math.hypot(e.p[k] - e.p[k - 2], e.p[k + 1] - e.p[k - 1]));
    const at = (d: number) => { let i = 1; while (i < cum.length - 1 && cum[i] < d) i++; const k = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), x0 = e.p[i * 2 - 2], z0 = e.p[i * 2 - 1], x1 = e.p[i * 2], z1 = e.p[i * 2 + 1], l = Math.hypot(x1 - x0, z1 - z0) || 1; return { x: x0 + (x1 - x0) * k, z: z0 + (z1 - z0) * k, tx: (x1 - x0) / l, tz: (z1 - z0) / l }; };
    const clearA = net.deg[e.a] > 2 ? 10 : 1.5, clearB = net.deg[e.b] > 2 ? 10 : 1.5;
    for (const side of [1, -1]) {
      if (e.bl && e.bl.includes(side === 1 ? 'R' : 'L')) continue; // bike lane on this side
      const r = rng(e.id * 2 + (side > 0 ? 1 : 0) + 17), occ = (e.h === 'residential' ? 0.5 : 0.34) * (0.4 + 1.2 * r()); if (occ < 0.12) continue;
      // the room between the lane and the kerb: only cars that fit into it park here. On an 8.5 m street that is up to 1.9 m wide; before, all kinds stood there and a lorry touched them
      const right = e.one === -1 ? side < 0 : side > 0, ap = e.id * 2 + (e.one ? (e.one === 1 ? 0 : 1) : right ? 0 : 1), last = net.lanesDir(e, ap & 1) - 1, room = e.w / 2 - (e.one && !right ? -net.path(ap, 0).off! : net.path(ap, last).off!) - 1.16, fit = kerbTypes.filter((c) => c.W <= room); if (!fit.length) continue;
      let d = clearA + r() * 4; const end = e.len - clearB;
      while (d < end) {
        const ty = pickWeighted(fit, share, r()), paint = pickPaint(r()), span = ty.L + 0.85;
        if (d + span > end) break; const gap = r() < occ ? 0 : 1.5 + -Math.log(1 - r() * 0.999) * 5.5 * (1 - occ) / occ * 0.6;
        if (gap > 0) { d += gap; continue; }
        const mid = at(d + span / 2), lat = e.w / 2 - ty.W / 2 - 0.07 - r() * Math.min(0.14, Math.max(0, room - ty.W)), rx = -mid.tz, rz = mid.tx;
        // two-way streets: the right-hand kerb faces the way a->b on side +1, the left kerb faces the opposite way; one-way streets face the flow
        const flow = e.one ? (e.one === 1 ? 0 : Math.PI) : side > 0 ? 0 : Math.PI, h = Math.atan2(mid.tx, -mid.tz) + flow + (r() - 0.5) * 0.03, px = mid.x + rx * lat * side, pz = mid.z + rz * lat * side;
        d += span; const s0 = surf(px, pz);
        if (s0 !== -1 && s0 !== 0 && s0 !== 2) continue; // kerb, grass, sidewalk, bike path: not parkable
        const fx = Math.sin(h), fz = -Math.cos(h); let bad = net.crossingNear(px, pz, 2.5);
        for (const o of [-ty.L / 2 + 0.4, 0, ty.L / 2 - 0.4]) { const qx = px + fx * o, qz = pz + fz * o, s = surf(qx, qz); if (s !== -1 && s !== 0 && s !== 2) bad = true; if (!solids.free(qx, qz, 0.85)) bad = true; }
        if (!bad && footOk(px, pz, h, ty)) place(px, pz, h, ty, paint);
      }
    }
  });

  // ---------------------------------------------------------------- parking lots (stalls from pipeline/cars_data.py)
  if (!lotIndex) lotIndex = new Set(await fetch(new URL('models/cars/lots/index.json', document.baseURI)).then((r) => r.json()).catch(() => []));
  if (!t.live) return null;
  if (lotIndex.has(t.key)) {
    const s: number[] = (await fetch(new URL(`models/cars/lots/${t.key}.json`, document.baseURI)).then((r) => r.json()).catch(() => ({ s: [] }))).s;
    if (!t.live) return null;
    const occ = new Map<number, number>();
    for (let i = 0; i < s.length; i += 4) {
      const lot = s[i + 3]; let o = occ.get(lot); if (o === undefined) { const r = rng(lot * 7 + 3); o = 0.1 + 0.8 * Math.pow(r(), 0.8); occ.set(lot, o); }
      const r = rng(s[i] * 31 + s[i + 1] * 17 + lot); if (r() > o) continue;
      const x = s[i] / 10, z = s[i + 1] / 10, yaw = (s[i + 2] / 10) * (Math.PI / 180), ty = pickWeighted(lotTypes.filter((c) => c.L < 6), share, r()), paint = pickPaint(r());
      // stall depth axis points (cos yaw, sin yaw); the nose goes to one end. Cars in a lot mostly nose in.
      const dir = r() < 0.8 ? yaw : yaw + Math.PI, h = Math.atan2(Math.cos(dir), -Math.sin(dir)) + (r() - 0.5) * 0.05;
      if (x < t.ox || x >= t.ox + T || z < t.oz || z >= t.oz + T) continue;
      const sc = surf(x, z); if (sc !== -1 && sc !== 0 && sc !== 2) continue; // aisles, driveways, walks and grass are not stalls
      { const qx = x + (r() - 0.5) * 0.15, qz = z + (r() - 0.5) * 0.12; if (footOk(qx, qz, h, ty) && solids.free(qx, qz, 0.8)) place(qx, qz, h, ty, paint); }
    }
  }
  if (!out.length) return null;
  solids.addCircles(t.key, 'traffic', circles);
  return { n: out.length / REC, rec: new Float32Array(out) };
}

/** A tile next to this one may have loaded since the cars were placed: drop any car whose footprint now turns out to stand on kerb, grass, a walk or a bike path, and its collision with it. */
export function revalidate(ctx: Ctx, t: TileData, pt: ParkedTile, types: CarType[]): ParkedTile | null {
  const T = ctx.index.tile, solids = ctx.solids as SolidsEx, keep: number[] = [], circles: number[] = [];
  const surf = (x: number, z: number) => { const a = Math.floor(x / T), b = Math.floor(z / T), q = ctx.tiles.get(a + '_' + b); return q ? q.sf[Math.floor(z - b * T) * T + Math.floor(x - a * T)] : -1; };
  let dropped = 0;
  for (let k = 0; k < pt.n; k++) {
    const o = k * REC, x = pt.rec[o], z = pt.rec[o + 1], h = pt.rec[o + 2], ty = types[pt.rec[o + 3]], fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h); let ok = true;
    for (const a of [-ty.L / 2 + 0.3, 0, ty.L / 2 - 0.3]) for (const l of [-ty.W / 2 + 0.1, 0, ty.W / 2 - 0.1]) { const sc = surf(x + fx * a + rx * l, z + fz * a + rz * l); if (sc !== -1 && sc !== 0 && sc !== 2) ok = false; }
    if (!ok) { dropped++; continue; }
    for (let i = 0; i < pt.rec.length && i < REC; i++) keep.push(pt.rec[o + i]);
    const n = Math.max(2, Math.ceil((ty.L - 1.8) / 1.3) + 1), half = (ty.L - 1.8) / 2; for (let i = 0; i < n; i++) { const off = -half + (i * 2 * half) / (n - 1); circles.push(x + fx * off, z + fz * off, ty.W / 2 - 0.02); }
  }
  if (!dropped) return pt;
  solids.remove(t.key, 'traffic'); if (circles.length) solids.addCircles(t.key, 'traffic', circles);
  return keep.length ? { n: keep.length / REC, rec: new Float32Array(keep) } : null;
}

/** one parked car drives off: its record and its collision circles go */
export function takeOut(ctx: Ctx, key: string, pt: ParkedTile, k: number, types: CarType[]): ParkedTile | null {
  const solids = ctx.solids as SolidsEx, keep: number[] = [], circles: number[] = [];
  for (let j = 0; j < pt.n; j++) { if (j === k) continue; const o = j * REC, x = pt.rec[o], z = pt.rec[o + 1], h = pt.rec[o + 2], ty = types[pt.rec[o + 3]], fx = Math.sin(h), fz = -Math.cos(h), n = Math.max(2, Math.ceil((ty.L - 1.8) / 1.3) + 1), half = (ty.L - 1.8) / 2; for (let i = 0; i < REC; i++) keep.push(pt.rec[o + i]); for (let i = 0; i < n; i++) { const off = -half + (i * 2 * half) / (n - 1); circles.push(x + fx * off, z + fz * off, ty.W / 2 - 0.02); } }
  solids.remove(key, 'traffic'); if (circles.length) solids.addCircles(key, 'traffic', circles); return keep.length ? { n: pt.n - 1, rec: new Float32Array(keep) } : null;
}
