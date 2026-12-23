import type * as THREE from 'three';
import { area2, Geo, obb, type P2, type V3 } from './venue_kit';
import type { Venue } from './venue_types';
export interface MassOpt {
  /** cell size m */ S: number; /** height jump (m) between neighbouring cells that becomes a wall instead of a slope */ T: number;
  /** wall material for a given top height */ wall: (top: number) => string | THREE.Material; flat: string; pitch: string;
  /** lowest rooftop worth drawing (m); cells below are ground */ min?: number; /** wall skirt below grade, m */ skirt?: number; /** override grid angle (radians) */ angle?: number; /** quantise heights, m */ q?: number;
}
const inside = (r: P2[], x: number, z: number) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const median = (a: number[]) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
/** Roof and wall geometry straight from the lidar surface inside the footprint, on a grid aligned with the footprint's own axes.
 *  Slopes closer than T stay continuous (hip and gable roofs), bigger jumps become walls (parapets, towers, setbacks). Returns the grid helpers for dressing. */
export function massing(g: Geo, v: Venue, o: MassOpt) {
  const { S, T } = o, min = o.min ?? 1.5, sk = o.skirt ?? 2.5, q = o.q ?? .1, box = obb(v.ring), a = o.angle ?? box.a, c = Math.cos(a), s = Math.sin(a);
  const toW = (u: number, w: number): P2 => [u * c - w * s, u * s + w * c], toL = (x: number, z: number): P2 => [x * c + z * s, -x * s + z * c];
  let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9; for (const p of v.ring) { const [u, w] = toL(p[0], p[1]); u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
  u0 = Math.floor(u0 / S) * S - S; w0 = Math.floor(w0 / S) * S - S; const nu = Math.ceil((u1 - u0) / S) + 2, nw = Math.ceil((w1 - w0) / S) + 2;
  const out: boolean[][] = [], H: number[][] = []; let top = 0;
  for (let j = 0; j < nw; j++) { out.push([]); H.push([]); for (let i = 0; i < nu; i++) { const [x, z] = toW(u0 + (i + .5) * S, w0 + (j + .5) * S), isOut = !inside(v.ring, x, z); out[j].push(isOut); let h = 0; if (!isOut) { const m: number[] = []; for (const [da, db] of [[0, 0], [-.3, 0], [.3, 0], [0, -.3], [0, .3]]) { const [xx, zz] = toW(u0 + (i + .5 + da) * S, w0 + (j + .5 + db) * S); m.push(v.top(xx, zz)); } h = median(m); if (h < min) h = Math.max(h, 0); h = Math.round(h / q) * q; } H[j].push(h); top = Math.max(top, h); } }
  const hAt = (i: number, j: number) => (i < 0 || j < 0 || i >= nu || j >= nw ? 0 : H[j][i]), gone = (i: number, j: number) => i < 0 || j < 0 || i >= nu || j >= nw || out[j][i] || H[j][i] < min;
  const wallMat = o.wall(top);
  // smoothed corner heights per cell: average only the neighbours that continue the same surface
  const corner = (i: number, j: number, ci: number, cj: number) => { const h = hAt(i, j); let sum = 0, n = 0; for (const [di, dj] of [[0, 0], [ci * 2 - 1, 0], [0, cj * 2 - 1], [ci * 2 - 1, cj * 2 - 1]]) { const k = i + di, l = j + dj; if (gone(k, l)) continue; const hh = hAt(k, l); if (Math.abs(hh - h) < o.T) { sum += hh; n++; } } return n ? sum / n : h; };
  const P = (u: number, w: number, y: number): V3 => { const [x, z] = toW(u, w); return [x, y, z]; };
  for (let j = 0; j < nw; j++) for (let i = 0; i < nu; i++) {
    if (gone(i, j)) continue; const ua = u0 + i * S, wa = w0 + j * S, ub = ua + S, wb = wa + S, h00 = corner(i, j, 0, 0), h10 = corner(i, j, 1, 0), h11 = corner(i, j, 1, 1), h01 = corner(i, j, 0, 1), rise = Math.max(h00, h10, h11, h01) - Math.min(h00, h10, h11, h01);
    g.faceUV(rise / S > .34 ? o.pitch : o.flat, [P(ua, wa, h00), P(ua, wb, h01), P(ub, wb, h11), P(ub, wa, h10)], [[ua, wa], [ua, wb], [ub, wb], [ub, wa]], [0, 1, 0]);
    // walls toward each of the four neighbours when they are lower by more than T (or gone)
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj, nh = gone(ni, nj) ? -sk : hAt(ni, nj), h = hAt(i, j); if (!(gone(ni, nj) || h - nh > o.T)) continue;
      // edge corners of this cell along the shared edge
      const e0 = di ? (di > 0 ? [h10, h11] : [h00, h01]) : (dj > 0 ? [h01, h11] : [h00, h10]);
      const uu = di ? (di > 0 ? ub : ua) : 0, ww = dj ? (dj > 0 ? wb : wa) : 0; const lo = gone(ni, nj) ? -sk : Math.max(nh, -sk); // lower cell's own top, approximated by its height
      const nlo = gone(ni, nj) ? [-sk, -sk] : [Math.min(lo, e0[0]), Math.min(lo, e0[1])];
      const a: V3 = di ? P(uu, wa, nlo[0]) : P(ua, ww, nlo[0]), b: V3 = di ? P(uu, wb, nlo[1]) : P(ub, ww, nlo[1]), bt: V3 = di ? P(uu, wb, e0[1]) : P(ub, ww, e0[1]), at: V3 = di ? P(uu, wa, e0[0]) : P(ua, ww, e0[0]);
      const al = di ? wa : ua, bl = di ? wb : ub, [nx, nz] = toW(di, dj);
      g.faceUV(wallMat, [a, b, bt, at], [[al, nlo[0]], [bl, nlo[1]], [bl, e0[1]], [al, e0[0]]], [nx, 0, nz]);
    }
  }
  return { top, toW, toL, hAt, a, u0, w0, nu, nw, S, box, gone };
}
void area2;
import { facade, type FacadeSpec } from './venue_kit';
export interface InstCfg { wall: string; bay: number; floor: number; win?: [number, number, number]; glass?: number; frame?: number; arch?: boolean; roofFlat?: string; roofPitch?: string; S?: number; T?: number; y0?: number; lit?: number; min?: number; angle?: number }
/** a lidar-massed building with a window-grid facade, ready for dressing by the caller */
export function institution(g: Geo, v: Venue, lod: 0 | 1, c: InstCfg) {
  return massing(g, v, { S: lod ? 4 : c.S ?? 1.5, T: c.T ?? 1.6, min: c.min, angle: c.angle, wall: (top) => facade({ wall: c.wall, bay: c.bay, floor: c.floor, top, win: c.win, glass: c.glass, frame: c.frame, arch: c.arch, y0: c.y0, lit: c.lit } as FacadeSpec), flat: c.roofFlat ?? 'roofGravel', pitch: c.roofPitch ?? 'slate' });
}
