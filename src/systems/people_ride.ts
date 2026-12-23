import * as THREE from 'three';
import type { Look } from './people_look';
/**
 * Other cyclists. traffic.ts moves them (lanes, signals, cars) and writes one record each; people.ts draws the body with the walkers' meshes in the cycling clip;
 * this file draws the bicycle: round tubes, spoked wheels that turn, cranks that turn with the feet, and at night a white front lamp and a red tail lamp.
 * Bike space is the same as the body's: +z forward, +x left, metres, ground at 0. The numbers of saddle, bars and crank are the ones people_pose.ts solves the limbs for.
 */
export interface Rider { on: boolean; look: Look; x: number; y: number; z: number; /** heading as in traffic (0 = north) */ h: number; roll: number; spin: number; /** crank turn 0..1 */ crank: number; /** 0 coasting or standing, 1 pedalling */ rnd: number; paint: number }
export const RIDERS: Rider[] = [];
/** clock time (ctx.time) at which people.ts last drew the riders. traffic.ts lets cyclists exist only while this is fresh: nobody meets a body that is not drawn */
export const RIDERS_DRAWN = { at: -1e9 };
export const CRANK = { y: 0.3, z: 0.09, r: 0.17 }, METRES_PER_TURN = 4.4;
const WR = 0.34, ZR = -0.35, ZF = 0.69;
const FRAMES = [0x24323f, 0x7a1f1c, 0x2e4a3b, 0x1c1d20, 0xb9bcbc, 0x274f86, 0x6b4a2f, 0x3f6f74];

/** round tubes, rings and boxes with vertex colours */
export class Tubes {
  p: number[] = []; n: number[] = []; c: number[] = []; i: number[] = [];
  tube(a: number[], b: number[], r: number, col: THREE.Color, r2 = r, seg = 8, cap = true) {
    const A = new THREE.Vector3(...(a as [number, number, number])), Bv = new THREE.Vector3(...(b as [number, number, number])), d = Bv.clone().sub(A).normalize(), u = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), v = new THREE.Vector3().crossVectors(d, u), o = this.p.length / 3;
    for (let k = 0; k <= seg; k++) { const t = (k / seg) * Math.PI * 2, x = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t)); for (const [e, rr] of [[A, r], [Bv, r2]] as [THREE.Vector3, number][]) { this.p.push(e.x + x.x * rr, e.y + x.y * rr, e.z + x.z * rr); this.n.push(x.x, x.y, x.z); this.c.push(col.r, col.g, col.b); } }
    for (let k = 0; k < seg; k++) { const q = o + k * 2; this.i.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    if (cap) for (const [e, rr, s] of [[A, r, -1], [Bv, r2, 1]] as [THREE.Vector3, number, number][]) { const m = this.p.length / 3; this.p.push(e.x, e.y, e.z); this.n.push(d.x * s, d.y * s, d.z * s); this.c.push(col.r, col.g, col.b); for (let k = 0; k <= seg; k++) { const t = (k / seg) * Math.PI * 2; this.p.push(e.x + (u.x * Math.cos(t) + v.x * Math.sin(t)) * rr, e.y + (u.y * Math.cos(t) + v.y * Math.sin(t)) * rr, e.z + (u.z * Math.cos(t) + v.z * Math.sin(t)) * rr); this.n.push(d.x * s, d.y * s, d.z * s); this.c.push(col.r, col.g, col.b); if (k) { if (s > 0) this.i.push(m, m + k, m + k + 1); else this.i.push(m, m + k + 1, m + k); } } }
  }
  /** ring about the x axis with an oval section */
  ring(cy: number, cz: number, R: number, r: number, w: number, col: THREE.Color, seg = 28, sec = 7) {
    const o = this.p.length / 3; for (let a = 0; a <= seg; a++) for (let b = 0; b <= sec; b++) { const t = (a / seg) * Math.PI * 2, s = (b / sec) * Math.PI * 2, cr = R + r * Math.cos(s), ny = Math.cos(s) * Math.sin(t), nz = Math.cos(s) * Math.cos(t); this.p.push(w * Math.sin(s), cy + cr * Math.sin(t), cz + cr * Math.cos(t)); this.n.push(Math.sin(s), ny, nz); this.c.push(col.r, col.g, col.b); }
    for (let a = 0; a < seg; a++) for (let b = 0; b < sec; b++) { const q = o + a * (sec + 1) + b, k = q + sec + 1; this.i.push(q, k, q + 1, q + 1, k, k + 1); }
  }
  path(pts: number[][], r: number, col: THREE.Color, seg = 7) { for (let k = 1; k < pts.length; k++) this.tube(pts[k - 1], pts[k], r, col, r, seg, k === 1 || k === pts.length - 1); }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i); return g; }
}
export const C = (h: number) => new THREE.Color(h);
const DARK = C(0x17181a), STEEL = C(0x9a9da0), RUB = C(0x141415), RIM = C(0x6f7275);
function parts() {
  const W = new THREE.Color(1, 1, 1), f = new Tubes(), BB = [0, CRANK.y, CRANK.z], ST = [0, 0.80, -0.135], HT = [0, 0.93, 0.36], HB = [0, 0.77, 0.415], D = [0, 0.735, 0.427];
  f.tube(BB, ST, 0.0155, W); f.tube([0, 0.775, -0.125], [0, 0.895, 0.37], 0.0145, W); f.tube(BB, [0, 0.79, 0.41], 0.018, W); f.tube(HT, HB, 0.02, W);
  for (const s of [1, -1]) { f.tube([s * 0.03, CRANK.y, CRANK.z - 0.02], [s * 0.062, WR, ZR], 0.009, W, 0.008, 6); f.tube([s * 0.015, 0.775, -0.128], [s * 0.062, WR, ZR], 0.0075, W, 0.007, 6); f.path([[s * 0.045, 0.72, 0.432], [s * 0.052, 0.56, 0.50], [s * 0.054, WR, ZF]], 0.0115, W, 6); }
  f.tube([-0.05, 0.735, 0.427], [0.05, 0.735, 0.427], 0.014, W, 0.014, 6); void D;
  f.path([[0, 0.93, 0.36], [0, 1.03, 0.325], [0, 1.045, 0.385]], 0.014, DARK, 7); // stem
  f.path([[0.27, 1.07, 0.235], [0.265, 1.075, 0.30], [0.2, 1.07, 0.375], [0.06, 1.045, 0.388], [-0.06, 1.045, 0.388], [-0.2, 1.07, 0.375], [-0.265, 1.075, 0.30], [-0.27, 1.07, 0.235]], 0.0115, STEEL, 7);
  for (const s of [1, -1]) { f.tube([s * 0.27, 1.07, 0.228], [s * 0.264, 1.074, 0.335], 0.0165, DARK, 0.0165, 8); f.path([[s * 0.235, 1.068, 0.36], [s * 0.25, 1.055, 0.40], [s * 0.285, 1.05, 0.38]], 0.005, STEEL, 5); }
  // mudguards, chain guard, chain
  const arc = (cy: number, cz: number, a0: number, a1: number, n: number) => { const q: number[][] = []; for (let k = 0; k <= n; k++) { const t = a0 + ((a1 - a0) * k) / n; q.push([0, cy + Math.sin(t) * (WR + 0.028), cz + Math.cos(t) * (WR + 0.028)]); } return q; };
  for (const pts of [arc(WR, ZR, 0.35, 2.75, 12), arc(WR, ZF, 0.75, 2.5, 9)]) { const o = f.p.length / 3; for (let k = 0; k < pts.length; k++) for (const s of [-0.026, 0, 0.026]) { const q = pts[k], cz = pts.length === 13 ? ZR : ZF, dy = q[1] - WR, dz = q[2] - cz, l = Math.hypot(dy, dz), dr = s === 0 ? 0.008 : 0; f.p.push(s, q[1] + (dy / l) * dr, q[2] + (dz / l) * dr); f.n.push(s * 12, dy / l, dz / l); f.c.push(DARK.r, DARK.g, DARK.b); } for (let k = 0; k + 1 < pts.length; k++) for (let b = 0; b < 2; b++) { const q = o + k * 3 + b; f.i.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); f.i.push(q, q + 3, q + 1, q + 1, q + 3, q + 4); } }
  f.tube([-0.046, 0.385, ZR + 0.02], [-0.046, 0.385, CRANK.z], 0.005, DARK, 0.005, 5); f.tube([-0.046, 0.30, ZR], [-0.046, 0.215, CRANK.z], 0.005, DARK, 0.005, 5);
  f.tube([0, 1.005, 0.40], [0, 1.005, 0.45], 0.022, DARK, 0.028, 10); f.tube([0, 0.70, -0.265 - 0.02], [0, 0.70, -0.265], 0.018, DARK, 0.018, 8); // lamp housings
  const s = new Tubes(); s.tube([0, -0.33, 0.045], [0, -0.03, 0], 0.0125, STEEL); // seat post and saddle, moved up and down per rider; origin = top of the saddle
  for (let k = 0; k < 7; k++) { const t0 = k / 7, t1 = (k + 1) / 7, w = (t: number) => 0.022 + 0.06 * (1 - t) ** 1.7 * Math.min(1, t * 9 + 0.35), z = (t: number) => -0.125 + 0.27 * t; for (const sd of [1, -1]) s.tube([sd * w(t0) * 0.55, -0.028, z(t0)], [sd * w(t1) * 0.55, -0.028 - (k === 6 ? 0.012 : 0), z(t1)], w(t0) * 0.5, DARK, w(t1) * 0.5, 7, true); }
  const c = new Tubes(); for (const sd of [1, -1]) { c.tube([sd * 0.066, 0, 0], [sd * 0.078, sd * CRANK.r, 0], 0.011, STEEL, 0.009, 6); c.tube([sd * 0.078, sd * CRANK.r, 0], [sd * 0.155, sd * CRANK.r, 0], 0.007, STEEL, 0.007, 5); c.tube([sd * 0.09, sd * CRANK.r, -0.0], [sd * 0.155, sd * CRANK.r, 0.0], 0.019, DARK, 0.019, 6); }
  c.tube([-0.07, 0, 0], [0.07, 0, 0], 0.018, STEEL, 0.018, 8); c.ring(0, 0, 0.088, 0.006, 0.003, STEEL, 26, 4); for (let k = 0; k < 5; k++) { const t = (k / 5) * Math.PI * 2; c.tube([-0.046, 0, 0], [-0.046, Math.sin(t) * 0.088, Math.cos(t) * 0.088], 0.006, STEEL, 0.005, 4, false); } for (let k = 0; k < c.p.length; k += 3) void k;
  const w = new Tubes(); w.ring(0, 0, WR - 0.018, 0.0185, 0.0175, RUB, 30, 7); w.ring(0, 0, WR - 0.043, 0.0075, 0.011, RIM, 30, 5); w.tube([-0.05, 0, 0], [0.05, 0, 0], 0.017, STEEL, 0.017, 8);
  for (let k = 0; k < 24; k++) { const t = (k / 24) * Math.PI * 2, q = t + (k % 4 < 2 ? 0.55 : -0.55), sd = k % 2 ? 1 : -1; w.tube([sd * 0.03, Math.sin(q) * 0.017, Math.cos(q) * 0.017], [0, Math.sin(t) * (WR - 0.045), Math.cos(t) * (WR - 0.045)], 0.0014, STEEL, 0.0014, 3, false); }
  return { frame: f.build(), saddle: s.build(), crank: c.build(), wheel: w.build() };
}
export function createBikes(n: number, night: { value: number }) {
  const g = parts(), group = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
  const mk = (geo: THREE.BufferGeometry, m: THREE.Material, c: number, colour: boolean, cast = true) => { const o = new THREE.InstancedMesh(geo, m, c); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (colour) { o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c * 3).fill(1), 3); o.instanceColor.setUsage(THREE.DynamicDrawUsage); } o.frustumCulled = false; o.castShadow = cast; o.count = 0; o.visible = false; group.add(o); return o; };
  const frame = mk(g.frame, mat, n, true), saddle = mk(g.saddle, mat, n, false), crank = mk(g.crank, mat, n, false, false), wheel = mk(g.wheel, mat, n * 2, false), all = [frame, saddle, crank, wheel];
  const lampG = new THREE.SphereGeometry(1, 10, 6), lampM = new THREE.MeshBasicMaterial({ color: 0xffffff }), lamps = mk(lampG, lampM, n * 2, true, false), cols = FRAMES.map((h) => new THREE.Color(h));
  const M = new THREE.Matrix4(), L = new THREE.Matrix4(), O = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), sc = new THREE.Vector3(), col = new THREE.Color(); let k = 0, wn = 0, ln = 0;
  return {
    group, meshes: [...all, lamps], begin() { k = wn = ln = 0; },
    /** M = where the bike stands; seat = saddle height for this rider */
    put(r: Rider, m: THREE.Matrix4, seat: number, near: boolean) {
      if (k >= n) return; frame.setMatrixAt(k, m); frame.setColorAt(k, cols[r.paint % cols.length]); L.makeTranslation(0, seat, -0.205); saddle.setMatrixAt(k, O.multiplyMatrices(m, L)); v.set(0, CRANK.y, CRANK.z); q.setFromEuler(e.set(r.crank * Math.PI * 2, 0, 0)); L.compose(v, q, one); crank.setMatrixAt(k, O.multiplyMatrices(m, L)); k++;
      for (const z of [ZR, ZF]) { v.set(0, WR, z); q.setFromEuler(e.set(r.spin, 0, 0)); L.compose(v, q, one); wheel.setMatrixAt(wn++, O.multiplyMatrices(m, L)); }
      if (night.value > 0.1) for (const f of [1, 0]) { q.identity(); v.set(0, f ? 1.005 : 0.70, f ? 0.449 : -0.287); sc.set(f ? 0.024 : 0.016, f ? 0.024 : 0.016, 0.01); L.compose(v, q, sc); lamps.setMatrixAt(ln, O.multiplyMatrices(m, L)); if (f) col.setRGB(5, 5.1, 5); else col.setRGB(3.4, 0.07, 0.05); lamps.setColorAt(ln++, col); }
      void near; void M;
    },
    end() { for (const [o, c] of [[frame, k], [saddle, k], [crank, k], [wheel, wn], [lamps, ln]] as [THREE.InstancedMesh, number][]) { o.count = c; o.visible = c > 0; if (c) { o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; } } },
    dispose() { for (const o of [...all, lamps]) { o.geometry.dispose(); o.dispose(); } mat.dispose(); lampM.dispose(); },
  };
}
