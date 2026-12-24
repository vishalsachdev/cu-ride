import * as THREE from 'three';
import { buildBody, MB, SURF, lin, type BodySpec, type Lamp } from './traffic_body';

/**
 * Procedural road vehicles, no brand marks. Car space: metres, origin on the ground at the middle of the body, forward is -z, +x is the right-hand side.
 * Bodies come from traffic_body.ts (lofted sections, inset glass, arches, lamps); each type has four levels of detail:
 * near (about 6 to 8k triangles, separate glass and wheels), middle (about 1.5k, baked wheels), far (about 200) and a shadow proxy (about 120).
 */
export interface CarType { id: number; name: string; L: number; W: number; H: number; zf: number; zr: number; R: number; track: number; hy: number; ty: number; hx: number; /** near, middle, far, shadow proxy */ lod: THREE.BufferGeometry[]; /** transparent glass for the near level */ glass: THREE.BufferGeometry; lf: Lamp; lr: Lamp; /** share of traffic */ weight: number; bus?: boolean; accel: number; vmax: number; /** index into the wheel styles */ wheel: number; /** share among parked cars (absent: as weight) */ parked?: number; /** driver's place on the seat, car space */ eye?: number[]; /** own model from more.bin: has amber lamps of its own */ own?: boolean; /** twin rear tyres */ dual?: boolean; /** two wheels, leans into the turn */ moto?: boolean; /** head and tail lamp lenses as their own mesh (aKind 0 head, 1 tail); absent on the procedural bodies */ lamps?: THREE.BufferGeometry }
const C = (h: number) => new THREE.Color(h), WHITE = C(0xffffff);
/** Vertex accumulator: shared vertices give smooth normals; boxes use fresh vertices so they stay crisp. */
class Acc {
  pos: number[] = []; col: number[] = []; idx: number[] = []; private map = new Map<number, number>(); private uid = 0;
  vert(key: number, x: number, y: number, z: number, c: THREE.Color = WHITE) { let i = this.map.get(key); if (i === undefined) { i = this.pos.length / 3; this.pos.push(x, y, z); this.col.push(c.r, c.g, c.b); this.map.set(key, i); } return i; }
  fresh(x: number, y: number, z: number, c: THREE.Color) { return this.vert(--this.uid - 1e9, x, y, z, c); }
  /** triangle wound so its normal points along (ox,oy,oz) */
  tri(a: number, b: number, c: number, ox: number, oy: number, oz: number) {
    const p = this.pos, ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2], ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az, vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (nx * ox + ny * oy + nz * oz < 0) this.idx.push(a, c, b); else this.idx.push(a, b, c);
  }
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: THREE.Color) {
    const h = [sx / 2, sy / 2, sz / 2], P = (i: number, j: number, k: number) => this.fresh(cx + h[0] * i, cy + h[1] * j, cz + h[2] * k, c);
    const f = (ax: number[], bx: number[], cx2: number[], dx: number[], o: number[]) => { const a = P(ax[0], ax[1], ax[2]), b = P(bx[0], bx[1], bx[2]), cc = P(cx2[0], cx2[1], cx2[2]), d = P(dx[0], dx[1], dx[2]); this.tri(a, b, cc, o[0], o[1], o[2]); this.tri(a, cc, d, o[0], o[1], o[2]); };
    f([1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1], [1, 0, 0]); f([-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1], [-1, 0, 0]);
    f([-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1], [0, 1, 0]); f([-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [0, -1, 0]);
    f([-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [0, 0, 1]); f([-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [0, 0, -1]);
  }
  /** square-section bar between two points (frame tubes, limbs) */
  bar(a: number[], b: number[], w: number, c: THREE.Color, w2 = w) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length() || 1; d.divideScalar(len);
    const u = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), v = new THREE.Vector3().crossVectors(d, u), cs: number[][][] = [[], []];
    for (let e = 0; e < 2; e++) for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const P = e ? b : a, ww = (e ? w2 : w) / 2; cs[e].push([P[0] + (u.x * su + v.x * sv) * ww, P[1] + (u.y * su + v.y * sv) * ww, P[2] + (u.z * su + v.z * sv) * ww]); }
    const V = cs.map((r) => r.map((p) => this.fresh(p[0], p[1], p[2], c)));
    for (let j = 0; j < 4; j++) { const k = (j + 1) % 4, ox = (cs[0][j][0] + cs[0][k][0]) / 2 - a[0], oy = (cs[0][j][1] + cs[0][k][1]) / 2 - a[1], oz = (cs[0][j][2] + cs[0][k][2]) / 2 - a[2]; this.tri(V[0][j], V[0][k], V[1][k], ox, oy, oz); this.tri(V[0][j], V[1][k], V[1][j], ox, oy, oz); }
    this.tri(V[0][0], V[0][1], V[0][2], -d.x, -d.y, -d.z); this.tri(V[0][0], V[0][2], V[0][3], -d.x, -d.y, -d.z); this.tri(V[1][0], V[1][1], V[1][2], d.x, d.y, d.z); this.tri(V[1][0], V[1][2], V[1][3], d.x, d.y, d.z);
  }
  /** flat disc in the x-plane (wheel arch shadow), facing +x or -x */
  disc(x: number, y: number, z: number, r: number, side: 1 | -1, c: THREE.Color, n = 18) {
    const m = this.fresh(x, y, z, c); let prev = this.fresh(x, y + r, z, c);
    for (let i = 1; i <= n; i++) { const a = (i / n) * Math.PI * 2, q = this.fresh(x, y + Math.cos(a) * r, z + Math.sin(a) * r, c); this.tri(m, prev, q, side, 0, 0); prev = q; }
  }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setIndex(this.idx);
    g.computeVertexNormals(); const n = g.toNonIndexed(); return n;
  }
}

const SPECS: BodySpec[] = [
  { name: 'compact sedan', kind: 'car', L: 4.55, W: 1.8, oh: 0.88, rh: 0.93, R: 0.325, clear: 0.14, top: [[0, 0.76], [0.05, 0.8], [0.3, 0.85], [0.36, 0.87], [0.72, 0.91], [0.92, 0.93], [0.985, 0.92], [1, 0.84]], roof: 1.43, cab: [0.315, 0.465, 0.69, 0.835], wins: [[0.5, 0.585], [0.605, 0.672]], hy: 0.7, ty: 0.84, weight: 2.4 },
  { name: 'midsize sedan', kind: 'car', L: 4.9, W: 1.86, oh: 0.95, rh: 1.03, R: 0.345, clear: 0.15, top: [[0, 0.78], [0.05, 0.82], [0.3, 0.88], [0.36, 0.9], [0.72, 0.94], [0.92, 0.96], [0.985, 0.95], [1, 0.86]], roof: 1.46, cab: [0.325, 0.475, 0.7, 0.855], wins: [[0.51, 0.595], [0.612, 0.685]], hy: 0.72, ty: 0.86, weight: 2.6 },
  { name: 'hatchback', kind: 'hatch', L: 4.2, W: 1.79, oh: 0.85, rh: 0.78, R: 0.33, clear: 0.15, top: [[0, 0.74], [0.05, 0.78], [0.3, 0.83], [0.36, 0.86], [0.8, 0.91], [0.96, 0.93], [1, 0.8]], roof: 1.46, cab: [0.315, 0.46, 0.885, 0.975], wins: [[0.5, 0.59], [0.608, 0.862]], hy: 0.68, ty: 0.9, weight: 1.4 },
  { name: 'compact suv', kind: 'suv', L: 4.5, W: 1.84, oh: 0.9, rh: 0.88, R: 0.355, clear: 0.2, clad: 0.4, tum: 0.24, top: [[0, 0.86], [0.05, 0.9], [0.3, 0.96], [0.36, 0.99], [0.9, 1.04], [1, 0.9]], roof: 1.64, cab: [0.33, 0.46, 0.87, 0.985], wins: [[0.5, 0.6], [0.615, 0.85]], hy: 0.84, ty: 0.98, weight: 3.0 },
  { name: 'large suv', kind: 'suv', L: 5.1, W: 2.0, oh: 1.0, rh: 1.1, R: 0.375, clear: 0.24, clad: 0.46, tum: 0.2, top: [[0, 0.96], [0.05, 1.01], [0.3, 1.08], [0.36, 1.12], [0.92, 1.18], [1, 1.0]], roof: 1.92, cab: [0.33, 0.45, 0.9, 0.99], wins: [[0.475, 0.575], [0.592, 0.69], [0.707, 0.885]], hy: 0.94, ty: 1.08, weight: 1.6, accel: 2.1 },
  { name: 'pickup', kind: 'pickup', L: 5.6, W: 2.03, oh: 1.0, rh: 1.2, R: 0.375, clear: 0.26, clad: 0.5, tum: 0.2, top: [[0, 1.0], [0.05, 1.04], [0.25, 1.1], [0.3, 1.13], [0.62, 1.13], [0.64, 1.04], [0.985, 1.04], [1, 0.95]], roof: 1.95, cab: [0.275, 0.365, 0.555, 0.615], wins: [[0.39, 0.485], [0.5, 0.58]], hy: 0.98, ty: 1.04, weight: 1.8, accel: 2.1 },
  { name: 'minivan', kind: 'mini', L: 5.15, W: 1.99, oh: 0.98, rh: 1.0, R: 0.35, clear: 0.17, tum: 0.2, top: [[0, 0.82], [0.05, 0.87], [0.26, 0.93], [0.32, 0.96], [0.9, 1.02], [1, 0.9]], roof: 1.77, cab: [0.27, 0.43, 0.905, 0.985], wins: [[0.465, 0.565], [0.583, 0.7], [0.718, 0.875]], hy: 0.8, ty: 1.0, weight: 0.8, accel: 2.2 },
  { name: 'delivery van', kind: 'van', L: 5.6, W: 2.05, oh: 1.0, rh: 1.25, R: 0.36, clear: 0.22, tum: 0.05, top: [[0, 0.78], [0.05, 0.96], [0.12, 1.04], [0.15, 1.1], [0.985, 1.14], [1, 1.0]], roof: 2.55, cab: [0.12, 0.215, 0.985, 0.998], wins: [[0.235, 0.31]], hy: 0.9, ty: 1.1, weight: 0.7, accel: 1.9, vmax: 0.95 },
  { name: 'bus', kind: 'bus', L: 12.0, W: 2.55, oh: 2.55, rh: 3.3, R: 0.5, clear: 0.34, tum: 0.03, top: [[0, 0.9], [0.01, 1.05], [0.04, 1.1], [1, 1.1]], roof: 3.2, cab: [0.012, 0.03, 0.975, 0.994], wins: [...Array.from({ length: 8 }, (_, i) => [0.1 + i * 0.1, 0.1 + i * 0.1 + 0.085] as [number, number]), [0.045, 0.09] as [number, number]].sort((a, b) => a[0] - b[0]), hy: 0.8, ty: 1.15, weight: 0.6, bus: true, accel: 1.4, vmax: 0.95 },
];
function typeFrom(s: BodySpec, i: number, b: ReturnType<typeof buildBody>[]): CarType {
  const hw = s.W / 2;
  return { id: i, name: s.name, L: s.L, W: s.W, H: s.roof, zf: -s.L / 2 + s.oh, zr: s.L / 2 - s.rh, R: s.R, track: hw * 0.975 - 0.115, hy: s.hy, ty: s.ty, hx: b[0].lf.x, lod: b.map((o) => o.main), glass: b[0].glass!, lf: b[0].lf, lr: b[0].lr, weight: s.weight, bus: s.bus, accel: s.accel ?? 2.4, vmax: s.vmax ?? 1, wheel: 0 };
}
export function buildTypes(): CarType[] { return SPECS.map((s, i) => typeFrom(s, i, [0, 1, 2, 3].map((l) => buildBody(s, l)))); }

/** Unit wheel (radius 1, axle along x, outer faces at x = +-0.17): tyre with sidewall, alloy with five double spokes and a hub, brake disc and caliper behind. */
export function buildWheel(): THREE.BufferGeometry {
  const m = new MB(), N = 18, rubber = lin(0x0e0e10), alloy = lin(0x9ea4aa), dark = lin(0x131416), disc = lin(0x6a6e73), cal = lin(0x8b1a1a);
  m.lathe(0, 0, 0, [[-0.14, 0.69], [-0.165, 0.78], [-0.13, 0.97], [-0.05, 1], [0.05, 1], [0.13, 0.97], [0.165, 0.78], [0.14, 0.69]], N, rubber, SURF.rubber);
  m.lathe(0, 0, 0, [[0.14, 0.69], [-0.14, 0.69]], N, dark, SURF.alloy, true); // barrel
  m.lathe(0, 0, 0, [[0.14, 0.69], [0.155, 0.64], [0.13, 0.56]], N, alloy, SURF.alloy); // rim lip
  m.lathe(0, 0, 0, [[0.13, 0.2], [0.168, 0.17], [0.172, 0.0]], N, alloy, SURF.chrome); // hub
  m.lathe(0, 0, 0, [[-0.14, 0.69], [-0.14, 0.0]], N, dark, SURF.alloy, true);
  m.lathe(0, 0, 0, [[0.06, 0.52], [0.06, 0.2]], N, disc, SURF.chrome); // brake disc
  for (let k = 0; k < 5; k++) { const c = (k / 5) * Math.PI * 2, p = (r: number, off: number): [number, number, number] => [0.158, Math.cos(c + off) * r, Math.sin(c + off) * r]; for (const o of [-1, 1]) { const a = m.v(p(0.17, o * 0.13), [1, 0, 0], alloy, SURF.alloy), b = m.v(p(0.17, o * 0.13 + 0.12), [1, 0, 0], alloy, SURF.alloy), c2 = m.v(p(0.63, o * 0.06 + 0.08), [1, 0, 0], alloy, SURF.alloy), d = m.v(p(0.63, o * 0.06 - 0.03), [1, 0, 0], alloy, SURF.alloy); m.quad(a, b, c2, d, [1, 0, 0]); } }
  m.box(0.075, 0.55, 0.0, 0.05, 0.2, 0.2, cal, SURF.plastic); // caliper (top, seen through the spokes)
  return m.geometry();
}

/** Unit bicycle wheel (radius 1, axle along x, half width 0.14 before scaling): thin tyre, rim, eight spokes. */
export function buildBikeWheel(): THREE.BufferGeometry {
  const m = new MB(), rubber = lin(0x141416), alloy = lin(0xb4b8bd);
  m.lathe(0, 0, 0, [[-0.1, 0.9], [-0.14, 0.95], [-0.08, 1], [0.08, 1], [0.14, 0.95], [0.1, 0.9]], 18, rubber, SURF.rubber);
  m.lathe(0, 0, 0, [[0.08, 0.9], [-0.08, 0.9]], 18, alloy, SURF.alloy, true);
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), n: [number, number, number] = [1, 0, 0], P = (r: number, w: number): [number, number, number] => [0, c * r - sn * w, sn * r + c * w]; m.quad(m.v(P(0.06, -0.012), n, alloy, SURF.alloy), m.v(P(0.9, -0.008), n, alloy, SURF.alloy), m.v(P(0.9, 0.008), n, alloy, SURF.alloy), m.v(P(0.06, 0.012), n, alloy, SURF.alloy), n); m.quad(m.v(P(0.06, -0.012), [-1, 0, 0], alloy, SURF.alloy), m.v(P(0.06, 0.012), [-1, 0, 0], alloy, SURF.alloy), m.v(P(0.9, 0.008), [-1, 0, 0], alloy, SURF.alloy), m.v(P(0.9, -0.008), [-1, 0, 0], alloy, SURF.alloy), [-1, 0, 0]); }
  return m.geometry();
}

/** Car paints: US fleet mix, about a quarter white and a quarter black, the rest greys, silver, blue and red with a few others. */
export const PAINTS: [number, number][] = [[0xe6e7e5, 15], [0x17181b, 14], [0x7b7f84, 9], [0xb3b7bb, 8], [0x55595e, 5], [0x2a4a7c, 8], [0x1c2742, 3], [0xa3191f, 8], [0x66171f, 2], [0x2c4a3a, 1.8], [0xa89377, 1.8], [0x4a3a30, 1.5], [0xc7651a, 0.7], [0xd8c02a, 0.3], [0x3d5a6b, 1.2]];

/** Simple cyclist: city bike and seated rider in one static pose. Two geometries: the jacket (instance-coloured) and everything else (vertex colours). Wheels are the shared wheel mesh. Bike space: forward -z, ground at y=0. */
export function buildCyclist() {
  const jacket = new Acc(), parts = new Acc(), FR = C(0x2b3a4a), SKIN = C(0xb98a6a), DARK = C(0x1d1f24), SEAT = C(0x16171a), HELMET = C(0xd8d8d2), TYRE2 = C(0x222326);
  const BB = [0, 0.3, 0.08], S = [0, 0.93, 0.27], H = [0, 0.93, -0.4], Hb = [0, 0.74, -0.44], R = [0, 0.34, 0.52], F = [0, 0.34, -0.52];
  for (const [a, b, w] of [[BB, S, 0.035], [S, H, 0.03], [BB, Hb, 0.04], [BB, R, 0.025], [S, R, 0.022], [Hb, F, 0.03]] as [number[], number[], number][]) parts.bar(a, b, w, FR);
  parts.bar([-0.22, 0.98, -0.4], [0.22, 0.98, -0.4], 0.025, DARK); parts.bar([0, 0.93, -0.4], [0, 0.98, -0.4], 0.03, DARK); parts.box(0, 0.96, 0.29, 0.14, 0.05, 0.26, SEAT); // bars, stem, saddle
  for (const sg of [1, -1]) { parts.bar([sg * 0.05, 0.34, -0.5], [sg * 0.05, 0.34, -0.52], 0.02, DARK); parts.bar([sg * 0.05, 0.34, 0.5], [sg * 0.05, 0.34, 0.52], 0.02, DARK); }
  parts.box(0, 0.58, 0.5, 0.05, 0.02, 0.5, TYRE2); // rear mudguard
  const hip = [0, 1.0, 0.28], sh = [0, 1.45, -0.1];
  jacket.bar(hip, sh, 0.3, WHITE, 0.36); parts.box(0, 1.0, 0.28, 0.3, 0.18, 0.26, DARK);
  parts.box(0, 1.66, -0.15, 0.2, 0.22, 0.24, SKIN); parts.box(0, 1.73, -0.15, 0.25, 0.1, 0.3, HELMET);
  for (const sg of [1, -1]) {
    jacket.bar([sg * 0.18, 1.42, -0.1], [sg * 0.2, 1.17, -0.27], 0.1, WHITE); jacket.bar([sg * 0.2, 1.17, -0.27], [sg * 0.2, 0.99, -0.4], 0.085, WHITE); parts.box(sg * 0.2, 0.98, -0.41, 0.09, 0.08, 0.1, DARK); // arm and glove
  }
  return { jacket: jacket.geometry(), parts: parts.geometry() };
}
export const JACKETS = [0xe8d12a, 0xd2421f, 0x2f6fb3, 0x2b2d31, 0x6fb04a, 0xeeeeee, 0xe5772a, 0x7b3f98];


// ---------------------------------------------------------------- scanned-and-reduced bodies (public/models/cars/cars.bin, built by tools/cars_import.py)
/** colour (linear) and surface per slot id of the file: paint takes the instance colour, everything else keeps its own */
const SLOT_COL: Record<string, [number, number, number]> = { paint: [1, 1, 1], glass: [0.02, 0.025, 0.03], plastic: [0.045, 0.045, 0.05], gloss: [0.012, 0.012, 0.014], chrome: [0.5, 0.51, 0.53], lens_head: [0.11, 0.12, 0.13], lens_tail: [0.24, 0.014, 0.014], lens_amber: [0.45, 0.18, 0.02], alloy: [0.5, 0.51, 0.53], cloth: [0.02, 0.02, 0.022], seat: [0.085, 0.08, 0.075], drop: [0, 0, 0], rubber: [0.012, 0.012, 0.013],
  white: [0.78, 0.785, 0.78], grey: [0.13, 0.135, 0.14], skirt: [0.03, 0.036, 0.045], yellow: [0.78, 0.5, 0.03], shirt: [1, 1, 1], skin: [0.3, 0.17, 0.11], hair: [0.018, 0.012, 0.009], denim: [0.035, 0.05, 0.085], signal: [0.9, 0.86, 0.7], steel: [0.42, 0.43, 0.44] };
const SLOT_SURF: Record<string, number[]> = { paint: SURF.paint, glass: SURF.glass, plastic: SURF.plastic, gloss: SURF.gloss, chrome: SURF.chrome, lens_head: SURF.lens, lens_tail: SURF.lens, lens_amber: SURF.lens, alloy: SURF.alloy, cloth: SURF.cloth, seat: SURF.cloth, drop: SURF.plastic, rubber: SURF.rubber, white: [0, 0.4, 0.05, 0.6], grey: [0, 0.6, 0.2, 0], skirt: [0, 0.45, 0.1, 0.5], yellow: [0, 0.5, 0, 0.3], shirt: [1, 0.9, 0, 0], skin: SURF.cloth, hair: SURF.cloth, denim: SURF.cloth, signal: [0, 0.4, 0, 0.5], steel: [0, 0.45, 0.6, 0] };
interface MeshRec { n: number; nt: number; ctr: number[]; half: number; o: number; hw?: number }
interface TypeRec { id: string; name: string; L: number; W: number; H: number; zf: number; zr: number; R: number; track: number; weight: number; accel: number; vmax: number; bus: boolean; wheel: number; lods: MeshRec[]; glass: MeshRec | null; lf: Lamp; lr: Lamp; hy: number; ty: number; hx: number; lamps?: MeshRec }
/** Offline: serialise the procedural bus (4 levels + glass + lamps) into one small binary (tools/cars_bake.ts writes public/models/cars/bus.bin). */
export function bakeBus(): Uint8Array {
  const si = SPECS.findIndex((c) => c.bus), b = [0, 1, 2, 3].map((l) => buildBody(SPECS[si], l)), t = typeFrom(SPECS[si], si, b), geos = [...t.lod, t.glass], parts: Uint8Array[] = [], metas: any[] = []; let off = 0;
  const push = (a: ArrayBufferView) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (u.length % 4)) % 4, c = new Uint8Array(u.length + pad); c.set(u); parts.push(c); off += c.length; };
  for (const g of geos) {
    const P = g.getAttribute('position') as THREE.BufferAttribute, n = P.count, idx = g.index!, nt = idx.count / 3, N = g.getAttribute('normal') as THREE.BufferAttribute, C = g.getAttribute('color') as THREE.BufferAttribute | undefined, A = g.getAttribute('aSurf') as THREE.BufferAttribute | undefined;
    g.computeBoundingBox(); const bb = g.boundingBox!, ctr = [(bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2], half = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) / 2 * 1.0001, m: any = { n, nt, ctr, half, o: off, hasA: !!C };
    const q = new Int16Array(n * 3), nr = new Int8Array(n * 3), col = new Uint16Array(n * 3), sf = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { q[i * 3 + k] = Math.round((P.getComponent(i, k) - ctr[k]) / half * 32767); nr[i * 3 + k] = Math.round(N.getComponent(i, k) * 127); if (C) col[i * 3 + k] = Math.round(C.getComponent(i, k) * 65535); } if (A) for (let k = 0; k < 4; k++) sf[i * 4 + k] = Math.round(A.getComponent(i, k) * 255); }
    push(q); push(nr); push(col); push(sf); push(new Uint16Array(idx.array as ArrayLike<number>)); metas.push(m);
  }
  const head = new TextEncoder().encode(JSON.stringify({ type: { name: t.name, L: t.L, W: t.W, H: t.H, zf: t.zf, zr: t.zr, R: t.R, track: t.track, hy: t.hy, ty: t.ty, hx: t.hx, lf: t.lf, lr: t.lr, weight: t.weight, accel: t.accel, vmax: t.vmax }, meshes: metas })), hp = (4 - ((head.length + 4) % 4)) % 4, out = new Uint8Array(4 + head.length + hp + off);
  new DataView(out.buffer).setUint32(0, head.length, true); out.set(head, 4); let p = 4 + head.length + hp; for (const u of parts) { out.set(u, p); p += u.length; } return out;
}
/** the baked bus mesh, converted in slices of at most about 4000 vertices so that no frame stalls (each slice is timed and awaited) */
async function bakedMesh(buf: ArrayBuffer, base: number, m: any): Promise<THREE.BufferGeometry> {
  const n = m.n, o = base + m.o, k = m.half / 32767, al = (x: number) => x + ((4 - (x % 4)) % 4), q = new Int16Array(buf, o, n * 3); let p = o + al(n * 6); const nr = new Int8Array(buf, p, n * 3); p += al(n * 3); const col = new Uint16Array(buf, p, n * 3); p += al(n * 6); const sf = new Uint8Array(buf, p, n * 4); p += n * 4; const idx = new Uint16Array(buf, p, m.nt * 3);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), CH = 4000, g = new THREE.BufferGeometry();
  for (let i0 = 0; i0 < n; i0 += CH) { timed(() => { for (let i = i0 * 3; i < Math.min(n, i0 + CH) * 3; i++) { pos[i] = q[i] * k + m.ctr[i % 3]; nor[i] = nr[i] / 127; } }, 'bus'); await tick(); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (m.hasA) { const c = new Float32Array(n * 3), a = new Float32Array(n * 4); for (let i0 = 0; i0 < n; i0 += CH) { timed(() => { for (let i = i0 * 3; i < Math.min(n, i0 + CH) * 3; i++) c[i] = col[i] / 65535; for (let i = i0 * 4; i < Math.min(n, i0 + CH) * 4; i++) a[i] = sf[i] / 255; }, 'bus'); await tick(); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(a, 4)); }
  g.setIndex(new THREE.BufferAttribute(idx.slice(), 1)); timed(() => g.computeBoundingSphere(), 'bus bounds'); await tick(); timed(() => g.computeBoundingBox(), 'bus bbox'); return g;
}
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
function meshOf(buf: ArrayBuffer, base: number, m: MeshRec): THREE.BufferGeometry {
  const n = m.n, o = base + m.o, q = new Int16Array(buf, o, n * 3), nr = new Int8Array(buf, o + n * 6, n * 3); let p = o + n * 9; p += p % 2; p += 2 * n; p += p % 2; const idx = new Uint16Array(buf, p, m.nt * 3);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), k = m.half / 32767;
  for (let i = 0; i < n; i++) { pos[i * 3] = q[i * 3] * k + m.ctr[0]; pos[i * 3 + 1] = q[i * 3 + 1] * k + m.ctr[1]; pos[i * 3 + 2] = q[i * 3 + 2] * k + m.ctr[2]; nor[i * 3] = nr[i * 3] / 127; nor[i * 3 + 1] = nr[i * 3 + 1] / 127; nor[i * 3 + 2] = nr[i * 3 + 2] / 127; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx.slice(), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
/** second half of a mesh: per-vertex colour and surface from the slot and the baked occlusion */
function meshAttrs(g: THREE.BufferGeometry, buf: ArrayBuffer, base: number, m: MeshRec, slots: string[]): void {
  const n = m.n, o = base + m.o; let p = o + n * 9; p += p % 2; const sl = new Uint8Array(buf, p, n), ao = new Uint8Array(buf, p + n, n), col = new Float32Array(n * 3), sf = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const nm = slots[sl[i]] ?? 'plastic', c = SLOT_COL[nm] ?? SLOT_COL.plastic, su = SLOT_SURF[nm] ?? SURF.plastic, a = ao[i] / 255; let r = c[0], gg = c[1], b = c[2]; if (sl[i] === 13 && !slots[13]) { r = gg = b = 0.28; } else if (sl[i] === 14 && !slots[14]) { r = 0.25; gg = 0.03; b = 0.03; } col[i * 3] = r * a; col[i * 3 + 1] = gg * a; col[i * 3 + 2] = b * a; sf[i * 4] = su[0]; sf[i * 4 + 1] = su[1]; sf[i * 4 + 2] = su[2]; sf[i * 4 + 3] = su[3]; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(sf, 4));
}
/** types in cars.bin whose source model could not be cleaned (lead's review 2026-12-22) */
const REJECTED = new Set<string>(); // none left: every body on the road is our own (more.bin), cars.bin holds wheels only
/** lamp lens mesh: colour of the unlit lens per vertex and aKind (0 head, 1 tail or amber) that the lamp material reads */
function lampAttrs(g: THREE.BufferGeometry, buf: ArrayBuffer, base: number, m: MeshRec, slots: string[]): void {
  const n = m.n, o = base + m.o; let p = o + n * 9; p += p % 2; const sl = new Uint8Array(buf, p, n), ao = new Uint8Array(buf, p + n, n), col = new Float32Array(n * 3), kind = new Float32Array(n);
  for (let i = 0; i < n; i++) { const nm = slots[sl[i]] ?? 'lens_head', c = SLOT_COL[nm] ?? SLOT_COL.lens_head, a = 0.5 + 0.5 * ao[i] / 255; kind[i] = nm === 'lens_head' ? 0 : nm !== 'lens_amber' ? 1 : g.attributes.position.getX(i) > 0 ? 2 : 3; /* 2 right, 3 left indicator */ col[i * 3] = c[0] * a; col[i * 3 + 1] = c[1] * a; col[i * 3 + 2] = c[2] * a; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
}
/** Loads the reduced bodies. Decompression runs off the main thread; each mesh is built in its own task so no frame stalls. Resolves null on any failure (the caller falls back to buildTypes). */
export const carLoad = { maxSliceMs: 0, totalMs: 0, slices: 0, worst: '' , log: [] as string[] };
const timed = <T,>(f: () => T, tag = ''): T => { const t0 = performance.now(), r = f(), d = performance.now() - t0; if (d > carLoad.maxSliceMs) carLoad.worst = tag; carLoad.log.push(tag + ':' + d.toFixed(1)); carLoad.maxSliceMs = Math.max(carLoad.maxSliceMs, d); carLoad.totalMs += d; carLoad.slices++; return r; };
export interface Extra { driver?: THREE.BufferGeometry; topper?: THREE.BufferGeometry }
/** Own models (pipeline/cars_make.py): bus, pickup, vans, trucks, motorcycle. The bus takes the place of the older procedural one. */
async function loadMore(url: string, types: CarType[], wheels: THREE.BufferGeometry[]): Promise<Extra> {
  const r = await fetch(url); if (!r.ok) throw new Error('no more.bin'); const z = await r.arrayBuffer(), buf = new Uint8Array(z, 0, 1)[0] !== 0x78 ? z /* more.bin.pk, already inflated by src/core/deadline.ts */ : await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(), hl = new DataView(buf).getUint32(0, true), base = 4 + hl;
  const head = timed(() => JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), 'more json') as { slots: string[]; types: any[]; wheels: Record<string, MeshRec>; extra: Record<string, MeshRec> };
  const make = async (m: MeshRec, tag: string, attrs = true) => { const g = timed(() => meshOf(buf, base, m), tag); await tick(); if (attrs) { timed(() => meshAttrs(g, buf, base, m, head.slots), tag + ' attrs'); await tick(); } return g; };
  const styles: Record<string, number> = {}, made: CarType[] = []; const ws: THREE.BufferGeometry[] = []; for (const k in head.wheels) { styles[k] = wheels.length + ws.length; ws.push(await make(head.wheels[k], 'wheel ' + k)); }
  for (const t of head.types) {
    const lod: THREE.BufferGeometry[] = []; for (let l = 0; l < 4; l++) lod.push(await make(t.lods[l], t.name + l, l < 3)); const lamps = await make(t.lamps, t.name + ' lamps', false); timed(() => lampAttrs(lamps, buf, base, t.lamps, head.slots), t.name + ' lamp attrs');
    made.push({ id: 0, name: t.name, L: t.L, W: t.W, H: t.H, zf: t.zf, zr: t.zr, R: t.R, track: t.track, hy: t.hy, ty: t.ty, hx: t.hx, lod, glass: t.glass ? await make(t.glass, t.name + ' glass', false) : new THREE.BufferGeometry(), lf: t.lf, lr: t.lr, weight: t.weight, parked: t.parked, bus: t.bus || undefined, accel: t.accel, vmax: t.vmax, wheel: typeof t.wheel === 'number' ? t.wheel : styles[t.wheel], lamps, own: true, eye: t.eye ?? undefined, dual: !!t.dual, moto: t.name === 'motorcycle' || undefined });
  }
  const extra: Extra = {}; for (const k of ['driver', 'topper'] as const) if (head.extra[k]) extra[k] = await make(head.extra[k], k);
  if (made.some((t) => t.bus)) for (let i = types.length - 1; i >= 0; i--) if (types[i].bus) types.splice(i, 1);
  wheels.push(...ws); types.push(...made); types.forEach((t, i) => (t.id = i)); return extra;
}
export async function loadCarModels(url: string): Promise<{ types: CarType[]; wheels: THREE.BufferGeometry[]; extra: Extra } | null> {
  try {
    const r = await fetch(url); if (!r.ok || !r.body) return null;
    const buf = await new Response(r.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(), hl = new DataView(buf).getUint32(0, true);
    const meta = timed(() => JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), 'json') as { types: TypeRec[]; wheels: MeshRec[]; slots: string[] }, base = 4 + hl + ((4 - ((4 + hl) % 4)) % 4);
    const wheels: THREE.BufferGeometry[] = []; for (const w of meta.wheels) { const g = timed(() => meshOf(buf, base, w), 'wheel'); await tick(); timed(() => meshAttrs(g, buf, base, w, meta.slots), 'wheel attrs'); wheels.push(g); await tick(); }
    const types: CarType[] = [];
    meta.types = meta.types.filter((t) => !REJECTED.has(t.id)); // still torn at 2 m: not shown until a clean source replaces them
    for (let i = 0; i < meta.types.length; i++) {
      const t = meta.types[i], lod: THREE.BufferGeometry[] = [];
      for (let l = 0; l < 4; l++) { const g = timed(() => meshOf(buf, base, t.lods[l]), t.name + ' lod' + l); lod.push(g); await tick(); if (l < 3) { timed(() => meshAttrs(g, buf, base, t.lods[l], meta.slots), t.name + ' attrs' + l); await tick(); } }
      const glass = t.glass ? timed(() => meshOf(buf, base, t.glass!), t.name + ' glass') : new THREE.BufferGeometry(); await tick();
      let lampG: THREE.BufferGeometry | undefined; if (t.lamps) { lampG = timed(() => meshOf(buf, base, t.lamps!), t.name + ' lamps'); timed(() => lampAttrs(lampG!, buf, base, t.lamps!, meta.slots), t.name + ' lamp attrs'); }
      types.push({ id: i, name: t.name, L: t.L, W: t.W, H: t.H, zf: t.zf, zr: t.zr, R: t.R, track: t.track, hy: t.hy, ty: t.ty, hx: t.hx, lod, glass, lf: t.lf, lr: t.lr, weight: t.weight, bus: t.bus || undefined, accel: t.accel, vmax: t.vmax, wheel: t.wheel, lamps: lampG }); await tick();
    }
    const extra = await loadMore(url.replace('cars.bin', 'more.bin'), types, wheels).catch((e) => { console.warn('own vehicle models failed', e); return {} as Extra; }); if (!types.length) return null; // no own models: the caller falls back to the procedural bodies
    // only when that failed: the older procedural bus, baked offline into bus.bin
    if (!types.some((t) => t.bus)) try {
      const br = await fetch(url.replace('cars.bin', 'bus.bin')); if (!br.ok) throw new Error('no bus.bin');
      const bb = await br.arrayBuffer(), bh = new DataView(bb).getUint32(0, true), bm = JSON.parse(new TextDecoder().decode(new Uint8Array(bb, 4, bh))), bbase = 4 + bh + ((4 - ((4 + bh) % 4)) % 4), gs: THREE.BufferGeometry[] = [];
      for (const m of bm.meshes) { gs.push(await bakedMesh(bb, bbase, m)); await tick(); }
      const q = bm.type; wheels.push(buildWheel()); types.push({ id: types.length, name: q.name, L: q.L, W: q.W, H: q.H, zf: q.zf, zr: q.zr, R: q.R, track: q.track, hy: q.hy, ty: q.ty, hx: q.hx, lod: gs.slice(0, 4), glass: gs[4], lf: q.lf, lr: q.lr, weight: q.weight, bus: true, accel: q.accel, vmax: q.vmax, wheel: wheels.length - 1 });
    } catch {
      const si = SPECS.findIndex((c) => c.bus), bb: ReturnType<typeof buildBody>[] = []; for (let l = 0; l < 4 && si >= 0; l++) { bb.push(timed(() => buildBody(SPECS[si], l), 'bus build ' + l)); await tick(); }
      const pb = si >= 0 ? typeFrom(SPECS[si], si, bb) : null; if (pb) { pb.id = types.length; pb.wheel = wheels.length; wheels.push(buildWheel()); types.push(pb); }
    }
    if (typeof window !== 'undefined') (window as any).__carLoad = carLoad;
    return { types, wheels, extra };
  } catch (e) { console.warn('car models failed, using procedural bodies', e); return null; }
}
