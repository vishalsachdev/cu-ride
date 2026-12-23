import * as THREE from 'three';
import { canvasTex, facade, Geo, rng, TAU, type P2, putMat } from './venue_kit';
import type { Venue } from './venue_types';
/** Memorial Stadium (1923): brick and limestone bowl, tall west press/suite block, east stand with its colonnaded back.
 *  Geometry is the lidar surface itself on a 2 m grid (rakes become real steps, jumps become walls); dressing is generated. */
const inside = (r: P2[], x: number, z: number) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const med = (a: number[]) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
export function buildMemorial(v: Venue, lod: 0 | 1): THREE.Group {
  const g = new Geo(), S = lod ? 6 : 2, Q = lod ? .75 : .25, brickWall = facade({ wall: 'brick', bay: 4, floor: 5.6, top: 60, y0: 5.4, win: [.3, .48, .5], frame: 0xe6dcc4, glass: 0x1f2830 });
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of v.ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  x0 = Math.floor(x0 / S) * S - S; z0 = Math.floor(z0 / S) * S - S; const nx = Math.ceil((x1 - x0) / S) + 2, nz = Math.ceil((z1 - z0) / S) + 2;
  // measured surface, median-filtered so flagpoles and light poles drop out, outside the footprint = ground
  const raw: number[][] = [], H: number[][] = [], out: boolean[][] = [];
  for (let j = 0; j < nz; j++) { raw.push([]); out.push([]); for (let i = 0; i < nx; i++) { const x = x0 + (i + .5) * S, z = z0 + (j + .5) * S, o = !inside(v.ring, x, z); out[j].push(o); let m = 0; if (!o) { const s: number[] = []; for (const [a, b] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) s.push(v.top(x + a * 2, z + b * 2)); m = med(s); } raw[j].push(m); } }
  for (let j = 0; j < nz; j++) { H.push([]); for (let i = 0; i < nx; i++) { const h = raw[j][i]; H[j].push(h < .6 ? 0 : Math.round(h / Q) * Q); } }
  const h = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : H[j][i]), isOut = (i: number, j: number) => i < 0 || j < 0 || i >= nx || j >= nz || out[j][i];
  const seats = canvasTex('seats', 128, 128, (c) => { const r = rng(7); c.fillStyle = '#6f6d68'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#56544f'; for (let y = 0; y < 8; y++) c.fillRect(0, y * 16 + 13, 128, 3); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const o = r() < .07; c.fillStyle = o ? '#d9601f' : '#1f4aa0'; c.fillRect(x * 16 + 2, y * 16 + 3, 12, 9); c.fillStyle = o ? '#a8470f' : '#173a80'; c.fillRect(x * 16 + 2, y * 16 + 12, 12, 3); } });
  seats.repeat.set(1, 1); seats.colorSpace = THREE.SRGBColorSpace; putMat('seats', new THREE.MeshStandardMaterial({ map: seats, roughness: .7 }));
  const rake = (i: number, j: number) => { const c = h(i, j); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const d = Math.abs(h(i + a, j + b) - c); if (d > .1 && d < 1.3) return true; } return false; };
  const cls = (i: number, j: number) => { const c = h(i, j); return c < .3 ? '' : rake(i, j) && c < 38 ? 'seats' : c > 12 ? 'roofGravel' : 'concrete'; };
  // seat rakes are one continuous sloped surface (corner heights averaged over the seat cells around each node), with rows and seats from the texture;
  // flat decks and roofs stay merged runs, walls and risers follow the sloped edge so nothing cracks
  const C: string[][] = []; for (let j = 0; j < nz; j++) { C.push([]); for (let i = 0; i < nx; i++) C[j].push(cls(i, j)); }
  const seatAt = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < nz && C[j][i] === 'seats';
  const nodeH = (ni: number, nj: number) => { let t = 0, n = 0; for (const [a, b] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) if (seatAt(ni + a, nj + b)) { t += h(ni + a, nj + b); n++; } return n ? t / n : NaN; };
  const endH = (ci: number, cj: number, ni: number, nj: number) => (seatAt(ci, cj) ? nodeH(ni, nj) : h(ci, cj));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz;) {
    const c = C[j][i], hh = h(i, j); if (!c) { j++; continue; }
    const xa = x0 + i * S, xb = xa + S, za = z0 + j * S;
    if (c === 'seats') {
      const h00 = nodeH(i, j), h10 = nodeH(i + 1, j), h01 = nodeH(i, j + 1), h11 = nodeH(i + 1, j + 1), zb = za + S, gx = (h10 + h11 - h00 - h01) / (2 * S), gz = (h01 + h11 - h00 - h10) / (2 * S), gl = Math.hypot(gx, gz), rx = gl > .02 ? -gz / gl : 1, rz = gl > .02 ? gx / gl : 0;
      const uv = (x: number, y: number, z: number): P2 => [(x * rx + z * rz) / 4, y / 3.36];
      g.faceUV('seats', [[xa, h01, zb], [xb, h11, zb], [xb, h10, za], [xa, h00, za]], [uv(xa, h01, zb), uv(xb, h11, zb), uv(xb, h10, za), uv(xa, h00, za)], [0, 1, 0]); j++; continue;
    }
    let k = j + 1; while (k < nz && h(i, k) === hh && C[k][i] === c) k++; const zb = z0 + k * S; g.face(c, [[xa, hh, zb], [xb, hh, zb], [xb, hh, za], [xa, hh, za]], [0, 1, 0]); j = k;
  }
  // risers and walls between neighbouring cells: x-facing, then z-facing; outer walls are brick down to below grade
  for (let i = -1; i < nx; i++) for (let j = 0; j < nz;) {
    const a = h(i, j), b = h(i + 1, j); if (Math.abs(a - b) < .1) { j++; continue; }
    const sa = seatAt(i, j), sb = seatAt(i + 1, j); if (sa && sb && Math.abs(a - b) < 1.3) { j++; continue; }
    const oa = isOut(i, j), ob = isOut(i + 1, j), x = x0 + (i + 1) * S, outer = oa || ob, east = a > b ? 1 : -1, wm = outer ? brickWall : 'concrete';
    if (sa || sb) {
      const za = z0 + j * S, zb = za + S, e0 = [endH(i, j, i + 1, j), endH(i + 1, j, i + 1, j)], e1 = [endH(i, j, i + 1, j + 1), endH(i + 1, j, i + 1, j + 1)], hi0 = Math.max(...e0), hi1 = Math.max(...e1), lo0 = outer ? -3 : Math.min(...e0), lo1 = outer ? -3 : Math.min(...e1);
      g.face(wm, east > 0 ? [[x, lo0, za], [x, lo1, zb], [x, hi1, zb], [x, hi0, za]] : [[x, lo1, zb], [x, lo0, za], [x, hi0, za], [x, hi1, zb]], [east, 0, 0]); j++; continue;
    }
    let k = j + 1; while (k < nz && h(i, k) === a && h(i + 1, k) === b && isOut(i, k) === oa && isOut(i + 1, k) === ob && !seatAt(i, k) && !seatAt(i + 1, k)) k++; const za = z0 + j * S, zb = z0 + k * S, hi = Math.max(a, b), lo = outer ? -3 : Math.min(a, b);
    g.face(wm, east > 0 ? [[x, lo, za], [x, lo, zb], [x, hi, zb], [x, hi, za]] : [[x, lo, zb], [x, lo, za], [x, hi, za], [x, hi, zb]], [east, 0, 0]); j = k;
  }
  for (let j = -1; j < nz; j++) for (let i = 0; i < nx;) {
    const a = h(i, j), b = h(i, j + 1); if (Math.abs(a - b) < .1) { i++; continue; }
    const sa = seatAt(i, j), sb = seatAt(i, j + 1); if (sa && sb && Math.abs(a - b) < 1.3) { i++; continue; }
    const oa = isOut(i, j), ob = isOut(i, j + 1), z = z0 + (j + 1) * S, outer = oa || ob, south = a > b ? 1 : -1, wm = outer ? brickWall : 'concrete';
    if (sa || sb) {
      const xa = x0 + i * S, xb = xa + S, e0 = [endH(i, j, i, j + 1), endH(i, j + 1, i, j + 1)], e1 = [endH(i, j, i + 1, j + 1), endH(i, j + 1, i + 1, j + 1)], hi0 = Math.max(...e0), hi1 = Math.max(...e1), lo0 = outer ? -3 : Math.min(...e0), lo1 = outer ? -3 : Math.min(...e1);
      g.face(wm, south > 0 ? [[xb, lo1, z], [xa, lo0, z], [xa, hi0, z], [xb, hi1, z]] : [[xa, lo0, z], [xb, lo1, z], [xb, hi1, z], [xa, hi0, z]], [0, 0, south]); i++; continue;
    }
    let k = i + 1; while (k < nx && h(k, j) === a && h(k, j + 1) === b && isOut(k, j) === oa && isOut(k, j + 1) === ob && !seatAt(k, j) && !seatAt(k, j + 1)) k++; const xa = x0 + i * S, xb = x0 + k * S, hi = Math.max(a, b), lo = outer ? -3 : Math.min(a, b);
    g.face(wm, south > 0 ? [[xb, lo, z], [xa, lo, z], [xa, hi, z], [xb, hi, z]] : [[xa, lo, z], [xb, lo, z], [xb, hi, z], [xa, hi, z]], [0, 0, south]); i = k;
  }
  // playing field: where the surface sits at grade inside the bowl
  let fx0 = 1e9, fx1 = -1e9, fz0 = 1e9, fz1 = -1e9; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (!out[j][i] && H[j][i] === 0) { const x = x0 + (i + .5) * S, z = z0 + (j + .5) * S; if (v.top(x, z) < .6 && Math.abs(x) < 60) { fx0 = Math.min(fx0, x); fx1 = Math.max(fx1, x); fz0 = Math.min(fz0, z); fz1 = Math.max(fz1, z); } }
  const fcx = (fx0 + fx1) / 2, fw = fx1 - fx0 + S, fcz = (fz0 + fz1) / 2, fl = Math.min(fz1 - fz0 + S, 125);
  if (isFinite(fcx)) {
    const tex = canvasTex('field', 256, 1024, (c) => { c.fillStyle = '#3f7a34'; c.fillRect(0, 0, 256, 1024); for (let k = 0; k < 24; k++) { c.fillStyle = k % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.06)'; c.fillRect(0, 112 + k * 33.5, 256, 33.5); } c.fillStyle = '#17306a'; c.fillRect(0, 0, 256, 100); c.fillStyle = '#d9601f'; c.fillRect(0, 924, 256, 100); c.fillStyle = 'rgba(255,255,255,.85)'; for (let k = 0; k <= 20; k++) c.fillRect(8, 112 + k * 40.0 - 1, 240, k % 2 ? 1.5 : 3); c.fillRect(6, 0, 3, 1024); c.fillRect(247, 0, 3, 1024); c.fillRect(0, 98, 256, 4); c.fillRect(0, 922, 256, 4); });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.repeat.set(1, 1); putMat('fieldMat', new THREE.MeshStandardMaterial({ map: tex, roughness: .95 }));
    const fy = .05, W = fw * .5, L = fl * .5; g.faceUV('fieldMat', [[fcx - W, fy, fcz + L], [fcx + W, fy, fcz + L], [fcx + W, fy, fcz - L], [fcx - W, fy, fcz - L]], [[0, 1], [1, 1], [1, 0], [0, 0]]); // CCW seen from above: z+ edge first
    
  }
  if (!lod) {
    // limestone colonnade on the east and west backs: giant columns on the outer brick walls
    for (const side of [-1, 1]) { // find the outer face along x at the stand's z-centre
      let bx = NaN; for (let i = side > 0 ? nx - 1 : 0; side > 0 ? i >= 0 : i < nx; i += -side) if (!out[Math.floor(nz / 2)][i]) { bx = x0 + (side > 0 ? i + 1 : i) * S; break; } if (!isFinite(bx)) continue;
      const top = h(Math.round((bx - x0) / S) - (side > 0 ? 1 : 0), Math.floor(nz / 2)), ch = Math.max(8, top * .78), zs = Math.max(z0 + S * 4, fz0 - 30), ze = Math.min(z1 - S * 4, fz1 + 30), n = Math.floor((ze - zs) / 4);
      for (let k = 0; k <= n; k++) { const z = zs + k * ((ze - zs) / n), cx = bx + side * .6; g.cyl('limestone', cx, z, -1, ch, .85, 12, 'limestone', .72); g.box('limestone', cx, ch, z, 2.1, .8, 2.1); g.box('limestone', cx, -1, z, 2.0, 1.6, 2.0); }
      g.box('limestone', bx + side * .5, ch + .7, (zs + ze) / 2, 1.3, 1.2, ze - zs + 3); // entablature
    }
    // four light towers on the stand roofs and a scoreboard behind the south end
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = fcx + sx * (fw * .5 + 30), z = fcz + sz * (fl * .5 - 6); g.cyl('steel', x, z, 0, 46, .45, 8, 'steel'); g.box('steel', x, 44, z, 5, 3.5, 1.2, 0, 'steel'); }
  }
  return g.build(lod === 0);
}
void TAU;
