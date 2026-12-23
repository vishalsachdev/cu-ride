import * as THREE from 'three';

/**
 * Lofted car bodies. A body is a stack of cross-sections along the length (stations). Each section is a closed ring whose points have roles
 * (underbody, sill, flank rows, belt shoulder, glasshouse points). The skin between two stations and two ring points is a cell; cells in window
 * areas become inset glass with a rubber seal, cells in wheel arches are cut away. Normals are smooth along and across except at crease roles.
 * Vertex attributes: position, normal, colour (multiplies the instance colour only where aSurf.x = 1), aSurf = (paint mix, roughness, metalness, clearcoat).
 * Car space: metres, origin on the ground at the middle of the body, forward is -z, +x is the right-hand side.
 */
export type V3 = [number, number, number];
type C3 = [number, number, number];
export interface BodySpec {
  name: string; L: number; W: number; oh: number; rh: number; R: number; clear: number; top: [number, number][]; roof: number; cab: [number, number, number, number]; wins: [number, number][];
  kind: 'car' | 'hatch' | 'suv' | 'pickup' | 'van' | 'bus' | 'mini'; tum?: number; clad?: number; hy: number; ty: number; weight: number; bus?: boolean; accel?: number; vmax?: number; capR?: 'glass' | 'paint';
}
export const SURF = { paint: [1, 0.34, 0.3, 1], glass: [0, 0.05, 0.6, 1], plastic: [0, 0.74, 0, 0], gloss: [0, 0.3, 0, 0.6], chrome: [0, 0.2, 1, 0], lens: [0, 0.08, 0, 1], rubber: [0, 0.95, 0, 0], alloy: [0, 0.3, 0.9, 0], cloth: [0, 0.95, 0, 0], led: [0, 0.4, 0, 0] } as Record<string, number[]>;
export const lin = (h: number): C3 => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const BLACK = lin(0x101114), DARK = lin(0x1c1d21), GREY = lin(0x2b2d31), SEAL = lin(0x08090a), WHITE: C3 = [1, 1, 1];
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerpTab = (t: [number, number][], u: number) => { if (u <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (u <= t[i][0]) { const k = (u - t[i - 1][0]) / (t[i][0] - t[i - 1][0] || 1); return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * k; } return t[t.length - 1][1]; };
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Mesh accumulator */
export class MB {
  P: number[] = []; N: number[] = []; C: number[] = []; S: number[] = []; I: number[] = [];
  get nv() { return this.P.length / 3; }
  v(p: V3, n: V3, c: C3, s: number[]) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.C.push(c[0], c[1], c[2]); this.S.push(s[0], s[1], s[2], s[3]); return this.P.length / 3 - 1; }
  pos(i: number): V3 { return [this.P[i * 3], this.P[i * 3 + 1], this.P[i * 3 + 2]]; }
  /** triangle wound so its geometric normal agrees with hint */
  tri(a: number, b: number, c: number, h?: V3) {
    if (h) { const A = this.pos(a), g = cross(sub(this.pos(b), A), sub(this.pos(c), A)); if (dot(g, h) < 0) { this.I.push(a, c, b); return; } }
    this.I.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number, h?: V3) { this.tri(a, b, c, h); this.tri(a, c, d, h); }
  /** flat convex polygon with one normal */
  poly(pts: V3[], c: C3, s: number[], hint?: V3) {
    let n: V3 = [0, 0, 0]; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])]; }
    n = norm(n); if (hint && dot(n, hint) < 0) n = mul(n, -1); const ids = pts.map((p) => this.v(p, n, c, s)); for (let i = 1; i + 1 < ids.length; i++) this.tri(ids[0], ids[i], ids[i + 1], n);
  }
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: C3, s: number[]) {
    const x = sx / 2, y = sy / 2, z = sz / 2, P = (i: number, j: number, k: number): V3 => [cx + x * i, cy + y * j, cz + z * k];
    this.poly([P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1)], c, s, [1, 0, 0]); this.poly([P(-1, -1, -1), P(-1, 1, -1), P(-1, 1, 1), P(-1, -1, 1)], c, s, [-1, 0, 0]);
    this.poly([P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1)], c, s, [0, 1, 0]); this.poly([P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)], c, s, [0, -1, 0]);
    this.poly([P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], c, s, [0, 0, 1]); this.poly([P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1)], c, s, [0, 0, -1]);
  }
  /** parametric patch with smooth normals; hint orients it */
  patch(f: (a: number, b: number) => V3, na: number, nb: number, c: C3, s: number[], hint: V3) {
    const ids: number[][] = [], e = 1e-3;
    for (let i = 0; i <= na; i++) { ids.push([]); for (let j = 0; j <= nb; j++) { const a = i / na, b = j / nb, p = f(a, b); let n = norm(cross(sub(f(Math.min(1, a + e), b), f(Math.max(0, a - e), b)), sub(f(a, Math.min(1, b + e)), f(a, Math.max(0, b - e))))); if (dot(n, hint) < 0) n = mul(n, -1); ids[i].push(this.v(p, n, c, s)); } }
    for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) this.quad(ids[i][j], ids[i + 1][j], ids[i + 1][j + 1], ids[i][j + 1], hint);
  }
  /** surface of revolution about an axis along x: radii at x positions, n segments */
  lathe(x0: number, y0: number, z0: number, prof: [number, number][], n: number, c: C3, s: number[], flip = false) {
    const rings: number[][] = prof.map(([x, r], k) => { const out: number[] = []; const dr = (prof[Math.min(k + 1, prof.length - 1)][1] - prof[Math.max(k - 1, 0)][1]), dx = prof[Math.min(k + 1, prof.length - 1)][0] - prof[Math.max(k - 1, 0)][0];
      for (let j = 0; j <= n; j++) { const a = (j / n) * Math.PI * 2, cy = Math.cos(a), sy = Math.sin(a), nn = norm([-dr, dx * cy, dx * sy]); out.push(this.v([x0 + x, y0 + r * cy, z0 + r * sy], flip ? mul(nn, -1) : nn, c, s)); } return out; });
    for (let k = 0; k + 1 < prof.length; k++) for (let j = 0; j < n; j++) { const a = rings[k][j], b = rings[k][j + 1], cc = rings[k + 1][j + 1], d = rings[k + 1][j], m = this.pos(a), h = norm([0, m[1] - y0, m[2] - z0]); this.quad(a, b, cc, d, flip ? mul(h, -1) : h); }
  }
  /** area-weighted vertex normals from the triangles added since (v0, i0), for vertices whose normal was left at zero */
  recalc(v0: number, i0: number) {
    const acc = new Float64Array((this.nv - v0) * 3); for (let t = i0; t < this.I.length; t += 3) { const a = this.I[t], b = this.I[t + 1], c = this.I[t + 2]; if (a < v0 || b < v0 || c < v0) continue; const A = this.pos(a), n = cross(sub(this.pos(b), A), sub(this.pos(c), A)); for (const q of [a, b, c]) { acc[(q - v0) * 3] += n[0]; acc[(q - v0) * 3 + 1] += n[1]; acc[(q - v0) * 3 + 2] += n[2]; } }
    for (let q = v0; q < this.nv; q++) { if (this.N[q * 3] === 0 && this.N[q * 3 + 1] === 0 && this.N[q * 3 + 2] === 0) { const n = norm([acc[(q - v0) * 3], acc[(q - v0) * 3 + 1], acc[(q - v0) * 3 + 2]]); this.N[q * 3] = n[0]; this.N[q * 3 + 1] = n[1]; this.N[q * 3 + 2] = n[2]; } }
  }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('aSurf', new THREE.Float32BufferAttribute(this.S, 4));
    g.setIndex(this.I); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}

const ROLES = [
  ['u0', 'u1', 'sl', 'sill', 'f1', 'f2', 'f3', 'f4', 'f5', 'sh', 'g7', 'g8', 'g9', 'g10', 'g11', 'g12'],
  ['u0', 'u1', 'sill', 'f2', 'f4', 'sh', 'g7', 'g9', 'g10', 'g12'],
  ['u0', 'sill', 'sh', 'g7', 'g9', 'g10', 'g12'],
  ['u0', 'sill', 'sh', 'g9', 'g12'],
];
const CREASE = new Set(['sill', 'sh', 'g7']);
export interface Lamp { x: number; y: number; z: number; w: number; h: number }
export interface BodyOut { main: THREE.BufferGeometry; glass: THREE.BufferGeometry | null; lf: Lamp; lr: Lamp; ind: Lamp }

export function buildBody(s: BodySpec, lod: number): BodyOut {
  const L = s.L, W = s.W, hw = W / 2, z0 = -L / 2, Z = (u: number) => z0 + u * L, [c0, c1, c2, c3] = s.cab, roles = ROLES[lod], H = roles.length, NR = 2 * H - 2, tum = s.tum ?? 0.27, FULL = lod === 0;
  const zf = z0 + s.oh, zr = z0 + L - s.rh, rA = s.R + 0.06;
  const m = new MB(), g = new MB(), ease = (k: number) => 0.85 * k + 0.15 * (3 * k * k - 2 * k * k * k);
  const yb0 = lerpTab(s.top, c0), yb3 = lerpTab(s.top, c3), roofEnd = s.roof - 0.025;
  /** profile numbers at u */
  const prof = (u: number) => {
    const e = Math.min(u, 1 - u), endK = Math.max(0.025, 0.17 / L), t = e < endK ? Math.sqrt(1 - (1 - e / endK) ** 2) : 1, yB = lerpTab(s.top, u) - (1 - t) * 0.05, yU = s.clear + (1 - t) * 0.06 + (1 - sm(0, 0.12, e)) * 0.07, wM = hw * (0.8 + 0.2 * t) * (u < 0.5 ? 1 : 0.985);
    let yR = yB; if (u > c0 && u < c1) yR = yb0 + (roofEnd - yb0) * ease((u - c0) / (c1 - c0)); else if (u >= c1 && u <= c2) { const k = (u - c1) / (c2 - c1 || 1); yR = s.roof - 0.025 * (2 * k - 1) ** 2; } else if (u > c2 && u < c3) yR = yb3 + (roofEnd - yb3) * ease(1 - (u - c2) / (c3 - c2));
    yR = Math.max(yR, yB); const h = yR - yB; return { yB, yU, wM, yR, h, cf: sm(0, 0.07, h), wR: wM * (1 - tum), t };
  };
  /** right-half points by role at u */
  const sect = (u: number, rl: string[] = roles): [number, number][] => {
    const p = prof(u), r: Record<string, [number, number]> = {}, { yB, yU, wM, yR, h, cf, wR } = p, xs = wM * 0.985, sillY = yU + 0.13, yBm = yB - 0.035;
    r.u0 = [0, yU]; r.u1 = [wM * 0.8, yU]; r.sl = [wM * 0.925, yU + 0.045]; r.sill = [wM * 0.955, sillY];
    for (let k = 1; k <= 5; k++) { const f = k / 5; r['f' + k] = [wM * (0.955 + 0.045 * Math.sin(Math.min(1, f / 0.55) * Math.PI / 2) - 0.014 * sm(0.55, 1, f) ** 2), sillY + (yBm - sillY) * f]; }
    r.sh = [xs, yB];
    const tau = [0.1, 0.3, 0.5, 0.7, 0.86, 1], xC = [xs - 0.075, 0, wR, wR * 0.86, wR * 0.45, 0], yC = [yB + 0.012, yB + 0.5 * h, yR - 0.045, yR - 0.006, yR + 0.01, yR + 0.016]; xC[1] = (xC[0] + xC[2]) / 2;
    ['g7', 'g8', 'g9', 'g10', 'g11', 'g12'].forEach((nm, k) => { const xH = xs * (1 - tau[k]), yH = yB + 0.04 * (1 - (1 - tau[k]) ** 2); r[nm] = [lerp(xH, xC[k], cf), lerp(yH, yC[k], cf)]; });
    return rl.map((n) => r[n]);
  };
  // ---- stations
  const us = new Set<number>(), add1 = (u: number) => { if (u >= 0 && u <= 1) us.add(Math.round(u * 5000) / 5000); };
  const endU = FULL ? [0, 0.003, 0.008, 0.016, 0.028, 0.045, 0.07] : lod === 1 ? [0, 0.006, 0.02, 0.05] : [0];
  for (const e of endU) { add1(e); add1(1 - e); } for (const c of [c0, c1, c2, c3]) { add1(c); if (lod === 2) { add1(0.15); add1(0.85); } if (FULL) { add1(c - 0.012); add1(c + 0.012); } else if (lod === 1) { add1(c - 0.015); add1(c + 0.015); } }
  const winEdges: [number, number, number, number][] = s.wins.map(([a, b], i) => { const first = i === 0, last = i === s.wins.length - 1; return [first ? c0 + (a - c0) * 0.4 : a, a, b, last ? b + (c3 - b) * 0.3 : b] as [number, number, number, number]; });
  if (lod < 3) for (const w of winEdges) { for (const e of w) add1(e); if (FULL) { add1(w[1] - 0.006); add1(w[2] + 0.006); } }
  if (FULL) { for (const zc of [zf, zr]) for (let d = -rA - 0.02; d <= rA + 0.02; d += 0.058) add1((zc + d - z0) / L); for (let u = 0.07; u < 0.93; u += 0.5 / L) add1(u); } else if (lod === 1) { for (let u = 0.1; u < 0.9; u += 1.1 / L) add1(u); }
  const list = [...us].sort((a, b) => a - b), uu: number[] = []; for (const u of list) if (!uu.length || (u - uu[uu.length - 1]) * L > (FULL ? 0.008 : 0.05)) uu.push(u);
  const NS = uu.length;
  // ---- vertex grid (full ring, right half then mirrored left half)
  const ringIdx = (k: number) => (k < H ? k : 2 * H - 2 - k), sgn = (k: number) => (k < H ? 1 : -1);
  const grid: V3[][] = [], arch: boolean[][] = [];
  for (let i = 0; i < NS; i++) { const sec = sect(uu[i]), row: V3[] = [], ar: boolean[] = []; for (let k = 0; k < NR; k++) { const j = ringIdx(k), p = sec[j]; row.push([p[0] * sgn(k), p[1], Z(uu[i])]); ar.push(false); } grid.push(row); arch.push(ar); }
  if (FULL) for (let i = 0; i < NS; i++) for (let k = 0; k < NR; k++) { const p = grid[i][k], j = ringIdx(k); if (Math.abs(p[0]) < 0.55 || roles[j] === 'u0' || roles[j].startsWith('g') || roles[j] === 'sh') continue;
    for (const zc of [zf, zr]) { const y = p[1], ry = y < s.R ? rA : y < s.R + rA ? Math.sqrt(rA * rA - (y - s.R) ** 2) : 0; if (ry > 0 && Math.abs(p[2] - zc) < ry) { p[2] = zc + (p[2] >= zc ? ry : -ry); arch[i][k] = true; break; } } }
  // ---- cell classes
  const winOf = (jr: number, um: number, bandUpperRole?: string): boolean => {
    const lo = roles[jr], hi = bandUpperRole ?? roles[jr + 1], i = (): boolean => false; void i;
    if (lo === 'g7' || lo === 'g8') { const lower = lo === 'g7' && hi === 'g8'; return winEdges.some((w) => um >= (lower ? w[0] : w[1]) && um <= (lower ? w[3] : w[2])); }
    if (lo === 'g10' || lo === 'g11') return (um >= c0 + 0.014 && um <= c1 - 0.012) || (um >= c2 + 0.012 && um <= c3 - 0.016 && s.kind !== 'van' && s.kind !== 'bus') || (s.kind === 'bus' && um >= c0 + 0.002 && um <= c1) || (s.kind === 'van' && um >= c0 + 0.008 && um <= c1 - 0.006);
    return false;
  };
  const bandRole = (k: number) => (k < H - 1 ? k : 2 * H - 3 - k), glass: boolean[][] = [], gone: boolean[][] = [];
  for (let i = 0; i + 1 < NS; i++) { glass.push([]); gone.push([]); for (let k = 0; k < NR; k++) { const jr = bandRole(k), um = (uu[i] + uu[i + 1]) / 2; const gl = winOf(jr, um); glass[i].push(gl); const bed = s.kind === 'pickup' && FULL && um > c3 + 0.028 && um < 0.968 && roles[jr] >= 'g7' && roles[jr].startsWith('g');
    const a = arch[i][k] && arch[i][(k + 1) % NR] && arch[i + 1][k] && arch[i + 1][(k + 1) % NR]; gone[i].push(FULL ? gl || a || bed : false); } }
  // ---- normals per band
  const nb: V3[][] = []; for (let i = 0; i < NS; i++) { nb.push([]); for (let k = 0; k < NR; k++) { const k2 = (k + 1) % NR, a = grid[i][k], b = grid[i][k2], ia = Math.max(0, i - 1), ib = Math.min(NS - 1, i + 1), dR = sub(b, a), dU = sub(add(grid[ib][k], grid[ib][k2]), add(grid[ia][k], grid[ia][k2])); let n = cross(dR, dU); const l = Math.hypot(n[0], n[1], n[2]); const mid = mul(add(a, b), 0.5); if (l < 1e-9) n = norm([mid[0], mid[1] - 0.7, 0]); else n = mul(n, 1 / l); nb[i].push(n); } }
  const crease = (k: number) => CREASE.has(roles[ringIdx(k)]);
  const vn = (i: number, k: number, end: 0 | 1): V3 => { const kk = (k + end) % NR; let n = nb[i][k]; const other = end === 0 ? (k + NR - 1) % NR : (k + 1) % NR; if (!crease(kk)) n = add(n, nb[i][other]); return norm(n); };
  const dirt = (y: number): C3 => { const f = 0.8 + 0.2 * sm(0.12, 0.6, y); return [f, f * 0.975, f * 0.94]; };
  const clad = s.clad ?? 0;
  const bandStyle = (jr: number, y1: number, y2: number, um: number, h: number) => {
    const lo = roles[jr], hi = roles[jr + 1]; let surf = SURF.paint, col: 'dirt' | C3 = 'dirt';
    if (lo === 'u0' || lo === 'u1') { surf = SURF.plastic; col = DARK; } else if (Math.max(y1, y2) < clad) { surf = SURF.plastic; col = GREY; }
    else if (lo === 'sh' && hi === 'g7' && h > 0.25 && um > c1 + 0.01 && um < c2 + 0.02) { surf = SURF.gloss; col = BLACK; }
    return { surf, col };
  };
  const out = (i: number, k: number, end: 0 | 1, jr: number, col: 'dirt' | C3, surf: number[], inset = 0) => { const p = grid[i][(k + end) % NR], n = vn(i, k, end), q: V3 = inset ? [p[0] - n[0] * inset, p[1] - n[1] * inset, p[2] - n[2] * inset] : p; void jr; return (inset ? g : m).v(q, n, col === 'dirt' ? dirt(p[1]) : col, surf); };
  for (let i = 0; i + 1 < NS; i++) for (let k = 0; k < NR; k++) {
    const jr = bandRole(k), um = (uu[i] + uu[i + 1]) / 2, pr = prof(um), k2 = (k + 1) % NR, y1 = (grid[i][k][1] + grid[i + 1][k][1]) / 2, y2 = (grid[i][k2][1] + grid[i + 1][k2][1]) / 2;
    if (gone[i][k]) {
      if (!glass[i][k]) continue;
      const IN = 0.016, a = out(i, k, 0, jr, [0.02, 0.025, 0.03], SURF.glass, IN), b = out(i, k, 1, jr, [0.02, 0.025, 0.03], SURF.glass, IN), c = out(i + 1, k, 1, jr, [0.02, 0.025, 0.03], SURF.glass, IN), d = out(i + 1, k, 0, jr, [0.02, 0.025, 0.03], SURF.glass, IN);
      g.quad(a, d, c, b, nb[i][k]); // glass faces outward
      // rubber seal on every edge that meets a cell that stays
      const edges: [number, number, number, number, boolean][] = [[i, k, i, k2, i > 0 && !(gone[i - 1][k] && glass[i - 1][k])], [i + 1, k, i + 1, k2, i + 2 < NS && !(gone[i + 1][k] && glass[i + 1][k])], [i, k, i + 1, k, !(gone[i][(k + NR - 1) % NR] && glass[i][(k + NR - 1) % NR])], [i, k2, i + 1, k2, !(gone[i][k2] && glass[i][k2])]];
      const cen = mul(add(add(grid[i][k], grid[i + 1][k2]), add(grid[i][k2], grid[i + 1][k])), 0.25);
      for (const [ia, ka, ib, kb, need] of edges) { if (!need) continue; const A = grid[ia][ka % NR], B = grid[ib][kb % NR], nA = vn(Math.min(ia, NS - 2), ka % NR, 0), nB = nA; const ai = m.v(A, norm(sub(cen, A)), SEAL, SURF.plastic), bi = m.v(B, norm(sub(cen, B)), SEAL, SURF.plastic), ao = m.v([A[0] - nA[0] * IN, A[1] - nA[1] * IN, A[2] - nA[2] * IN], norm(sub(cen, A)), SEAL, SURF.plastic), bo = m.v([B[0] - nB[0] * IN, B[1] - nB[1] * IN, B[2] - nB[2] * IN], norm(sub(cen, B)), SEAL, SURF.plastic); m.quad(ai, bi, bo, ao, sub(cen, mul(add(A, B), 0.5))); }
      continue;
    }
    const st = bandStyle(jr, y1, y2, um, pr.h), isG = !FULL && glass[i][k], surf = isG ? SURF.glass : st.surf, col: 'dirt' | C3 = isG ? [0.03, 0.035, 0.04] : st.col;
    const a = out(i, k, 0, jr, col, surf), b = out(i, k, 1, jr, col, surf), c = out(i + 1, k, 1, jr, col, surf), d = out(i + 1, k, 0, jr, col, surf); m.quad(a, d, c, b, nb[i][k]);
  }
  // ---- end caps (flat, with their own normals) and the lamp / grille / plate decals on them
  const capRim = (i: number) => grid[i].map((p) => p), lamps: { f: Lamp; r: Lamp; ind: Lamp } = { f: { x: 0, y: 0, z: 0, w: 0, h: 0 }, r: { x: 0, y: 0, z: 0, w: 0, h: 0 }, ind: { x: 0, y: 0, z: 0, w: 0, h: 0 } };
  for (const [i, sg] of [[0, -1], [NS - 1, 1]] as [number, number][]) {
    const rim = capRim(i), cy = rim.reduce((a, p) => a + p[1], 0) / rim.length, cp: V3 = [0, cy, rim[0][2]]; const nrm: V3 = [0, 0, sg], ids = rim.map((p, k) => m.v(p, nrm, FULL || true ? dirt(p[1]) : WHITE, roles[ringIdx(k)] === 'u0' || roles[ringIdx(k)] === 'u1' ? SURF.plastic : SURF.paint)), mid = m.v(cp, nrm, dirt(cy), SURF.paint);
    for (let k = 0; k < NR; k++) m.tri(mid, ids[k], ids[(k + 1) % NR], nrm);
  }
  const front = sect(0), rear = sect(1), yTopF = front[roles.indexOf('sh')][1], yTopR = rear[roles.indexOf('sh')][1], yBotF = front[0][1], yBotR = rear[0][1], zF = Z(0), zRr = Z(1), wF = front[roles.indexOf('sill')][0], wRr = rear[roles.indexOf('sill')][0];
  const sj = roles.indexOf('sh'); void sj;
  if (lod <= 1) {
    const lensC = lin(0xcfd6dc), reflC = lin(0x8a9096), TAIL = lin(0x7a0c12), AMB = lin(0xb86a14);
    // headlamp: bezel, lens dome, inner reflector; set into the upper corners of the front fascia
    const hl = (sg: number, zp: number, dir: number, x0: number, x1: number, yb: number, yt: number, red: boolean, bulge: number) => {
      const xa = sg * x0, xb = sg * x1, hint: V3 = [0, 0, dir];
      const f = (a: number, b: number): V3 => { const x = lerp(xa, xb, a), top = lerp(yt, yt - 0.03, a * a), bot = lerp(yb, yb + 0.02, a), y = lerp(bot, top, b), bu = Math.sin(a * Math.PI) ** 0.5 * Math.sin(b * Math.PI) * bulge; return [x, y, zp + dir * (0.007 + bu)]; };
      if (FULL) { const g2 = (a: number, b: number): V3 => { const q = f(a, b), cx = (xa + xb) / 2, cyy = (yb + yt) / 2; return [lerp(cx, q[0], 1.07), lerp(cyy, q[1], 1.1), zp + dir * 0.004]; }; m.patch(g2, 1, 1, SEAL, SURF.plastic, hint); }
      m.patch(f, FULL ? 6 : 2, FULL ? 3 : 1, red ? lin(0x6a0a10) : lin(0x39424b), SURF.lens, hint);
      if (FULL) {
        m.patch((a, b) => { const q = f(0.1 + a * 0.5, 0.15 + b * 0.5); return [q[0], q[1], zp + dir * 0.016]; }, 2, 1, red ? lin(0xc2261f) : reflC, SURF.chrome, hint);
        m.patch((a, b) => { const q = f(0.12 + a * 0.76, 0.7 + b * 0.16); return [q[0], q[1], zp + dir * 0.016]; }, 4, 1, red ? lin(0xd9a21a) : lin(0xc98a24), SURF.lens, hint);
      }
    };
    const hh = Math.min(0.17, (yTopF - yBotF) * 0.34), hhR = Math.min(0.18, (yTopR - yBotR) * 0.3);
    for (const sg of [1, -1]) { hl(sg, zF, -1, 0.3 * hw, wF * 0.95, yTopF - 0.03 - hh, yTopF - 0.035, false, 0.012); hl(sg, zRr, 1, 0.3 * hw, wRr * 0.96, yTopR - 0.04 - hhR, yTopR - 0.04, true, 0.01); }
    lamps.f = { x: 0.3 * hw + (wF * 0.95 - 0.3 * hw) / 2, y: yTopF - 0.035 - hh / 2, z: zF - 0.012, w: wF * 0.95 - 0.3 * hw, h: hh * 0.8 };
    lamps.r = { x: 0.3 * hw + (wRr * 0.96 - 0.3 * hw) / 2, y: yTopR - 0.04 - hhR / 2, z: zRr + 0.012, w: wRr * 0.96 - 0.3 * hw, h: hhR * 0.8 };
    // lower intake, grille, plates
    const quad2 = (x0: number, x1: number, y0: number, y1: number, z: number, dir: number, c: C3, sf: number[], inset = 0.0, taper = 0) => { const pts: V3[] = [[x0, y0, z], [x1, y0, z], [x1 - taper, y1, z], [x0 + taper, y1, z]]; m.poly(pts.map((p) => [p[0], p[1], p[2] + dir * inset] as V3), c, sf, [0, 0, dir]); };
    for (const [zp, dir, yb, yt, fr] of [[zF, -1, yBotF, yTopF, true], [zRr, 1, yBotR, yTopR, false]] as [number, number, number, number, boolean][]) {
      const wI = (fr ? wF : wRr) * 0.66, cyI = yb + 0.14;
      quad2(-wI, wI, yb + 0.05, yb + 0.19, zp, dir, SEAL, SURF.plastic, 0.006, 0.07);
      if (fr) { const gw = Math.min(0.34 * hw * 1.55, wF * 0.52), gy0 = yb + 0.25, gy1 = Math.max(gy0 + 0.08, yt - 0.075); quad2(-gw, gw, gy0, gy1, zp, dir, SEAL, SURF.plastic, 0.006, 0.03); if (FULL) for (let k = 1; k < 4; k++) { const yy = lerp(gy0, gy1, k / 4); quad2(-gw * 0.96, gw * 0.96, yy - 0.004, yy + 0.004, zp, dir, GREY, SURF.chrome, 0.011, 0); } void cyI; }
      const py = fr ? yb + 0.24 : yt - 0.3 - (yt - yb > 0.7 ? 0 : -0.05), pw = 0.26, ph = 0.075;
      if (FULL || lod === 1) { quad2(-pw - 0.012, pw + 0.012, py - ph - 0.012, py + ph + 0.012, zp, dir, DARK, SURF.plastic, 0.007, 0); quad2(-pw, pw, py - ph, py + ph, zp, dir, lin(0xd6d8cf), SURF.plastic, 0.012, 0); if (FULL) { quad2(-pw, pw, py + ph * 0.45, py + ph, zp, dir, lin(0x3a5a8a), SURF.plastic, 0.014, 0); } }
      if (FULL && !fr) { quad2(-0.07, 0.07, yt - 0.34, yt - 0.3, zp, dir, lin(0xe0e0e0), SURF.lens, 0.01, 0); }
    }
    lamps.ind = { x: 0, y: 0, z: 0, w: 0.14, h: 0.06 };
  }
  // ---- wheel arches: lip, liner and dark well (lod 0), flat decals (lod 1, 2)
  const flankX = (u: number, y: number) => { const sec = sect(u, ROLES[0]).slice(3, 10); for (let k = 0; k + 1 < sec.length; k++) if (y <= sec[k + 1][1]) return lerp(sec[k][0], sec[k + 1][0], (y - sec[k][1]) / (sec[k + 1][1] - sec[k][1] || 1)); return sec[sec.length - 1][0]; };
  for (const zc of [zf, zr]) for (const sg of [1, -1]) {
    const u = (zc - z0) / L;
    if (FULL) {
      const n = 22, xo = (y: number) => flankX(u, y), xi = 0.6, lipN = 26, rl = rA - 0.012;
      const pt = (a: number, r: number, x: number): V3 => [sg * x, s.R + Math.sin(a) * r, zc + Math.cos(a) * r];
      // liner tube (top half plus the vertical sides down to the sill) facing the wheel
      const arc: [number, number][] = []; for (let j = 0; j <= n; j++) { const a = (j / n) * Math.PI; arc.push([a, rl]); }
      const ids: number[][] = []; for (const [x] of [[0], [1]] as [number][]) { const row: number[] = []; for (const [a, r] of arc) { const o = pt(a, r, x ? xi : xo(s.R + Math.sin(a) * r) - 0.01), nn: V3 = norm([0, -Math.sin(a), -Math.cos(a)]); row.push(m.v(o, nn, SEAL, SURF.plastic)); } ids.push(row); }
      for (let j = 0; j < n; j++) m.quad(ids[0][j], ids[0][j + 1], ids[1][j + 1], ids[1][j], [0, -Math.sin((j + 0.5) / n * Math.PI), -Math.cos((j + 0.5) / n * Math.PI)]);
      // inner wall
      const wc = m.v(pt(0, 0, xi), [-sg, 0, 0], SEAL, SURF.plastic), wi = arc.map(([a, r]) => m.v(pt(a, r, xi), [-sg, 0, 0], SEAL, SURF.plastic)); for (let j = 0; j < n; j++) m.tri(wc, wi[j], wi[j + 1], [-sg, 0, 0]);
      // lip: black plastic flare on the outside of the opening
      const rows: number[][] = [0, 1].map((q) => { const out: number[] = []; for (let j = 0; j <= lipN; j++) { const a = (j / lipN) * Math.PI, r = q ? rA + 0.04 : rl, y = s.R + Math.sin(a) * r; out.push(m.v([sg * (xo(Math.min(y, s.R + rA)) + (q ? 0.004 : 0.0055)), y, zc + Math.cos(a) * r], [sg, 0, 0], BLACK, SURF.plastic)); } return out; });
      for (let j = 0; j < lipN; j++) m.quad(rows[0][j], rows[0][j + 1], rows[1][j + 1], rows[1][j], [sg, 0, 0]);
    } else if (lod === 1) {
      const x = sg * (flankX(u, s.R) + 0.004); const mk = (r: number, c: C3, sf: number[], dx: number) => { const nn: V3 = [sg, 0, 0], ids: number[] = [m.v([x + sg * dx, s.R, zc], nn, c, sf)]; for (let j = 0; j <= 10; j++) { const a = (j / 10) * Math.PI * 2; ids.push(m.v([x + sg * dx, s.R + Math.cos(a) * r, zc + Math.sin(a) * r], nn, c, sf)); } for (let j = 1; j <= 10; j++) m.tri(ids[0], ids[j], ids[j + 1], nn); };
      mk(rA, SEAL, SURF.plastic, 0); mk(s.R * 0.98, lin(0x0b0b0c), SURF.rubber, 0.003); mk(s.R * 0.62, lin(0x9aa0a6), SURF.alloy, 0.006);
    } else if (lod === 2) { const x = sg * (flankX(u, s.R) + 0.004), nn: V3 = [sg, 0, 0], ids: number[] = [m.v([x, s.R, zc], nn, SEAL, SURF.plastic)]; for (let j = 0; j <= 7; j++) { const a = (j / 7) * Math.PI * 2; ids.push(m.v([x, s.R + Math.cos(a) * s.R, zc + Math.sin(a) * s.R], nn, SEAL, SURF.plastic)); } for (let j = 1; j <= 7; j++) m.tri(ids[0], ids[j], ids[j + 1], nn); }
  }
  // ---- shut lines, handles, mirrors (lod 0)
  const rp = (u: number, jf: number): V3 => { const sec = sect(u, ROLES[0]), j = Math.min(Math.floor(jf), sec.length - 2), t = jf - j; return [lerp(sec[j][0], sec[j + 1][0], t), lerp(sec[j][1], sec[j + 1][1], t), Z(u)]; };
  const nrmAt = (u: number, jf: number): V3 => { const a = rp(u, Math.max(0, jf - 0.15)), b = rp(u, Math.min(ROLES[0].length - 1, jf + 0.15)); return norm([b[1] - a[1], -(b[0] - a[0]), 0]); };
  const ribbon = (pts: [number, number][], width: number, c: C3, sf: number[], side = 1, lift = 0.0015) => {
    const P = pts.map(([u, jf]) => { const p = rp(u, jf), n = nrmAt(u, jf); return { p: [p[0] * side + n[0] * side * lift, p[1] + n[1] * lift, p[2]] as V3, n: [n[0] * side, n[1], 0] as V3 }; }), ids: number[][] = [];
    for (let i = 0; i < P.length; i++) { const a = P[Math.max(0, i - 1)].p, b = P[Math.min(P.length - 1, i + 1)].p, tg = norm(sub(b, a)), w = norm(cross(P[i].n, tg)); ids.push([m.v(add(P[i].p, mul(w, width / 2)), P[i].n, c, sf), m.v(sub(P[i].p, mul(w, width / 2)), P[i].n, c, sf)]); }
    for (let i = 0; i + 1 < P.length; i++) m.quad(ids[i][0], ids[i][1], ids[i + 1][1], ids[i + 1][0], P[i].n);
  };
  const jr = (nm: string) => ROLES[0].indexOf(nm);
  if (FULL) {
    const doorU: number[] = [winEdges[0]?.[0] ?? c1]; for (let i = 0; i + 1 < s.wins.length; i++) doorU.push((s.wins[i][1] + s.wins[i + 1][0]) / 2); doorU.push(winEdges[winEdges.length - 1]?.[3] ?? c2);
    const hasDoors = s.kind !== 'van' || true;
    if (hasDoors) for (const u of doorU) for (const sg of [1, -1]) ribbon([0, 1, 2, 3, 4].map((q) => [u, jr('sill') + 0.2 + (q / 4) * (jr('sh') - jr('sill') - 0.2)] as [number, number]), 0.006, SEAL, SURF.plastic, sg);
    // door bottom and belt lines
    if (doorU.length > 1) for (const sg of [1, -1]) { ribbon([doorU[0], doorU[doorU.length - 1]].flatMap((u, q, a) => q === 0 ? [[u, jr('sill') + 0.25] as [number, number]] : [[(a[0] + u) / 2, jr('sill') + 0.25] as [number, number], [u, jr('sill') + 0.25] as [number, number]]), 0.005, SEAL, SURF.plastic, sg); }
    // hood line and boot / tailgate line
    for (const sg of [1, -1]) { const k = (jr('g9') + jr('g10')) / 2 - 1.4; ribbon([[0.05, k], [0.065, k], [c0 - 0.008, k]], 0.005, SEAL, SURF.plastic, sg); ribbon([[0.05, k], [0.05, jr('g10') + 0.5], [0.05, jr('g12')]], 0.005, SEAL, SURF.plastic, sg); }
    if (s.kind === 'car') for (const sg of [1, -1]) ribbon([[c3 + 0.012, jr('g8') - 0.5], [c3 + 0.012, jr('g10') - 0.5], [c3 + 0.012, jr('g12')]], 0.005, SEAL, SURF.plastic, sg);
    if (s.kind === 'hatch' || s.kind === 'suv' || s.kind === 'mini') for (const sg of [1, -1]) { ribbon([[c3 - 0.008, jr('sh') - 1.2], [c3 - 0.008, jr('sh') + 0.01], [c3 - 0.008, jr('g8')]], 0.005, SEAL, SURF.plastic, sg); }
    // handles
    for (let q = 0; q < doorU.length - 1; q++) for (const sg of [1, -1]) { const u = doorU[q + 1] - 0.045 / L * 1.0 * (q + 1 < doorU.length - 1 ? 1 : 1.2) - 0.01, p = rp(u, jr('f4')), n = nrmAt(u, jr('f4')); m.box(sg * (p[0] + 0.01 * n[0]), p[1], p[2], 0.016, 0.022, 0.13, lin(0x9a9fa5), SURF.chrome); void n; }
    // mirrors
    for (const sg of [1, -1]) { const u = c0 + (c1 - c0) * 0.62, p = rp(u, jr('g7')), mx = sg * (p[0] + 0.09), my = p[1] + 0.09; m.box(sg * (p[0] + 0.04), p[1] + 0.04, p[2], 0.08, 0.03, 0.04, BLACK, SURF.plastic); m.box(mx, my, p[2], 0.07, 0.11, 0.19, WHITE, SURF.paint); m.box(mx - sg * 0.001, my, p[2] + 0.099, 0.06, 0.09, 0.006, lin(0x30343a), SURF.chrome); }
  }
  // ---- interior (lod 0): dark liner, seats, dash, wheel
  if (FULL) {
    const iv0 = m.nv, ii0 = m.I.length;
    const cu = [c0, (c0 + c1) / 2, c1, ...s.wins.flat(), c2, c3, (c2 + c3) / 2].filter((u) => u >= c0 && u <= c3), cus = [...new Set(cu.map((u) => Math.round(u * 1000) / 1000))].sort((a, b) => a - b), floor = s.clear + 0.14 + (s.kind === 'van' || s.kind === 'bus' ? 0.35 : 0);
    const inner = (u: number): V3[] => { const p = prof(u), xs = p.wM * 0.985 - 0.09, z = Z(u), yb = p.yB - 0.03; return [[0, floor, z], [xs * 0.85, floor, z], [xs, floor + 0.12, z], [xs, yb, z], [p.wR * 0.98 - 0.03, p.yR - 0.07, z], [p.wR * 0.55, p.yR - 0.045, z], [0, p.yR - 0.04, z]]; };
    const rowsP = cus.map(inner), nI = rowsP[0].length, lid: number[][] = rowsP.map((row) => { const ids: number[] = []; for (let k = 0; k < 2 * nI - 2; k++) { const kk = k < nI ? k : 2 * nI - 2 - k, p = row[kk]; ids.push(m.v([p[0] * (k < nI ? 1 : -1), p[1], p[2]], [0, 0, 0], lin(0x24262a), SURF.cloth)); } return ids; });
    const NI = 2 * nI - 2; for (let i = 0; i + 1 < lid.length; i++) for (let k = 0; k < NI; k++) { const a = lid[i][k], b = lid[i][(k + 1) % NI], c = lid[i + 1][(k + 1) % NI], d = lid[i + 1][k], pa = m.pos(a); m.quad(a, b, c, d, [-pa[0], 0.6 - pa[1] * 0 + (floor + 0.6) - pa[1], 0]); }
    for (const [ri, dz] of [[0, 1], [rowsP.length - 1, -1]] as [number, number][]) {
      const row = rowsP[ri], full: V3[] = []; for (let k = 0; k < NI; k++) { const kk = k < nI ? k : 2 * nI - 2 - k, p = row[kk]; full.push([p[0] * (k < nI ? 1 : -1), p[1], p[2]]); }
      const ctr = m.v([0, floor + 0.3, row[0][2]], [0, 0, 0], lin(0x1c1d1f), SURF.cloth), ids = full.map((p) => m.v(p, [0, 0, 0], lin(0x1c1d1f), SURF.cloth));
      for (let k = 0; k < NI; k++) m.tri(ctr, ids[k], ids[(k + 1) % NI], [0, 0, dz]);
    }
    m.recalc(iv0, ii0);
    const seatC = lin(0x2a2724), seatL = lin(0x3a3631), cabL = Z(c3) - Z(c0);
    const rows: number[] = s.kind === 'bus' ? [] : s.kind === 'van' ? [0.95] : s.kind === 'mini' ? [0.95, 1.95, 2.7] : s.kind === 'pickup' ? [0.95, 1.75] : [0.95, 1.9];
    const sy = floor + 0.2; void cabL;
    rows.forEach((f, ri) => { const zc = zf + f, xs = ri === 0 || rows.length === 1 || s.kind === 'van' ? [-0.37, 0.37] : (s.kind === 'car' || s.kind === 'hatch') ? [-0.42, 0, 0.42] : [-0.4, 0.4]; for (const sx of xs) { m.box(sx, sy, zc, 0.46, 0.14, 0.5, seatC, SURF.cloth); m.box(sx, sy + 0.32, zc + 0.24, 0.44, 0.5, 0.1, seatC, SURF.cloth); m.box(sx, sy + 0.66, zc + 0.25, 0.2, 0.14, 0.07, seatL, SURF.cloth); } });
    // dashboard and steering wheel (driver on the left)
    const zd = Z(c0) + 0.2, yd = lerpTab(s.top, c0) - 0.08; m.box(0, yd - 0.1, zd + 0.15, W * 0.74, 0.2, 0.45, lin(0x1d1e21), SURF.plastic);
    const wz = zd + 0.55, wy = yd + 0.06, rake = 0.5;
    for (let j = 0; j < 12; j++) { const a0 = (j / 12) * Math.PI * 2, a1 = ((j + 1) / 12) * Math.PI * 2, r = 0.19, q = (a: number, rr: number): V3 => [-0.37 + Math.cos(a) * rr, wy + Math.sin(a) * rr * Math.cos(rake), wz + Math.sin(a) * rr * Math.sin(rake) * (s.kind === 'bus' ? 0.4 : 1)]; m.quad(m.v(q(a0, r), [0, 1, 0], BLACK, SURF.plastic), m.v(q(a1, r), [0, 1, 0], BLACK, SURF.plastic), m.v(q(a1, r - 0.03), [0, 1, 0], BLACK, SURF.plastic), m.v(q(a0, r - 0.03), [0, 1, 0], BLACK, SURF.plastic), [0, 1, 0]); }
    m.box(-0.37, wy - 0.02, wz - 0.08, 0.05, 0.05, 0.2, BLACK, SURF.plastic);
  }
  // ---- type specific
  extra(s, m, g, { zf0: 0, uf: (zf - z0) / L, ur: (zr - z0) / L, Z, prof, sect, zf, zr, ribbon, jr, rp, nrmAt, lod, c: s.cab });
  const main = m.geometry(), gl = FULL ? g.geometry() : null;
  return { main, glass: gl, lf: lamps.f, lr: lamps.r, ind: lamps.ind };
}

interface XCtx { zf0: number; uf: number; ur: number; Z: (u: number) => number; prof: (u: number) => any; sect: (u: number, r?: string[]) => [number, number][]; zf: number; zr: number; ribbon: (p: [number, number][], w: number, c: C3, s: number[], side?: number, lift?: number) => void; jr: (n: string) => number; rp: (u: number, j: number) => V3; nrmAt: (u: number, j: number) => V3; lod: number; c: number[] }
function extra(s: BodySpec, m: MB, _g: MB, x: XCtx) {
  const { Z, lod } = x, L = s.L, W = s.W;
  if (s.kind === 'pickup' && lod === 0) {
    const u0 = s.cab[3] + 0.028, u1 = 0.968, zb0 = Z(u0), zb1 = Z(u1), n = 10, DK = lin(0x1b1c1f), yf = 0.82;
    const sec = (u: number) => x.sect(u)[x.jr('g7') - (lod === 0 ? 0 : 0)] ; void sec;
    const xw = (u: number) => x.sect(u)[10][0], yw = (u: number) => x.sect(u)[9][1];
    m.box(0, yf, (zb0 + zb1) / 2, xw((u0 + u1) / 2) * 2, 0.02, zb1 - zb0, DK, SURF.plastic);
    for (let i = 0; i < 7; i++) m.box(0, yf + 0.011, zb0 + 0.15 + i * ((zb1 - zb0 - 0.3) / 6), xw((u0 + u1) / 2) * 1.9, 0.004, 0.035, lin(0x0b0b0c), SURF.plastic);
    for (const sg of [1, -1]) for (let i = 0; i < n; i++) { const ua = u0 + (u1 - u0) * (i / n), ub = u0 + (u1 - u0) * ((i + 1) / n), A: V3 = [sg * xw(ua), yf, Z(ua)], B: V3 = [sg * xw(ub), yf, Z(ub)], C: V3 = [sg * xw(ub), yw(ub), Z(ub)], D: V3 = [sg * xw(ua), yw(ua), Z(ua)]; const ia = m.v(A, [-sg, 0, 0], DK, SURF.plastic), ib = m.v(B, [-sg, 0, 0], DK, SURF.plastic), ic = m.v(C, [-sg, 0, 0], DK, SURF.plastic), id = m.v(D, [-sg, 0, 0], DK, SURF.plastic); m.quad(ia, ib, ic, id, [-sg, 0, 0]); }
    m.poly([[-xw(u0), yf, zb0], [xw(u0), yf, zb0], [xw(u0), yw(u0), zb0], [-xw(u0), yw(u0), zb0]], DK, SURF.plastic, [0, 0, 1]);
    m.poly([[-xw(u1), yf, zb1], [xw(u1), yf, zb1], [xw(u1), yw(u1) , zb1], [-xw(u1), yw(u1), zb1]], DK, SURF.plastic, [0, 0, -1]);
  }
  if (s.kind === 'bus' && lod <= 1) {
    const teal = lin(0x3b4047), orange = lin(0x9aa0a6); // neutral two-tone band, no operator livery
    if (lod === 0) { const ra = (s.R + 0.16) / L, uf = x.zf0 + 0, spans = [[0.02, x.uf - ra], [x.uf + ra, x.ur - ra], [x.ur + ra, 0.98]]; void uf; for (const sg of [1, -1]) for (const [a, b] of spans) { const n = Math.max(2, Math.ceil((b - a) * L / 1.5)), pts = Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n); x.ribbon(pts.map((u) => [u, x.jr('f1')] as [number, number]), 0.2, teal, SURF.gloss, sg, 0.003); x.ribbon(pts.map((u) => [u, x.jr('f2') + 0.3] as [number, number]), 0.07, orange, SURF.gloss, sg, 0.003); } }
    m.box(0, s.roof + 0.1, Z(0.45), 1.5, 0.22, 2.6, lin(0xa4a9ae), SURF.plastic); m.box(0, s.roof + 0.09, Z(0.8), 1.3, 0.2, 1.6, lin(0xa4a9ae), SURF.plastic);
    m.box(0, s.roof - 0.4, Z(0.0) - 0.002, 1.7, 0.2, 0.01, lin(0x080808), SURF.glass); // destination sign
  }
  if ((s.kind === 'suv' || s.kind === 'mini') && lod === 0) for (const sg of [1, -1]) { const u0 = s.cab[1] + 0.03, u1 = s.cab[2] - 0.03, w = x.prof(0.6).wR * 0.93; m.box(sg * w, s.roof - 0.012, (Z(u0) + Z(u1)) / 2, 0.035, 0.03, Z(u1) - Z(u0), lin(0x15161a), SURF.plastic); }
  void L;
}
