import { hitCut, type Cut, type Heights, type Hit } from './structures_data';
const H0: Hit = { i: 0, u: 0, s: 0, d: 0, px: 0, pz: 0 };

/** Distance from a cut's pavement edge (l / r) to the wall face, and to the line where the ground mesh is cut open (hidden under the coping, which covers face .. face + CAP). */
export const FACE = .3, SPLIT = .55, CAP = .5, MIN_STEP = .35;
/** 0..1: how far the two sides of a wall line come apart for a step of h metres: below MIN_STEP the ground stays closed, the full step from twice that */
export const apart = (h: number) => { const t = Math.max(0, Math.min(1, h / MIN_STEP - 1)); return t * t * (3 - 2 * t); };

/** Signed distance (m) from (x,z) to the line where cut c opens the ground: negative on the road side, NaN beyond its ends. */
export function edgeOf(c: Cut, x: number, z: number): number {
  let best = NaN;
  for (let i = 0; i < c.x.length - 1; i++) { const h = hitCut(c, i, x, z, H0); if (!h) continue; const f = Math.abs(h.d) - (h.d >= 0 ? c.l : c.r) - SPLIT; if (!(best <= f)) best = f; }
  return best;
}

export interface Soup { /** u16 centimetres above the mesh origin */ pos: Uint16Array; lay: Uint8Array; idx: Uint16Array | Uint32Array; /** per vertex: 0 ordinary, else 1 + index into sides */ side: Uint16Array; /** which wall lines a doubled corner lies on: -.2 road side, +.2 retained side */ sides: Map<Cut, number>[] }
/**
 * Cuts a tile's ground mesh open along the walls of its underpasses. The ground is a lattice, so a triangle with one corner on the
 * road and one on the bank used to slant through the wall. Every triangle that crosses a wall line is divided on it, and the corners
 * on the line are doubled: one copy goes to road level, the other to the level of the bank (structures.ts fixGround does the heights).
 * Returns null when no triangle touches a wall line.
 */
export function splitGround(src: { pos: Uint16Array; lay: Uint8Array; idx: ArrayLike<number> }, ox: number, oz: number, cuts: Cut[]): Soup | null {
  let pos: number[] = [], lay: number[] = [], idx: number[] | null = null; const n0 = src.lay.length, P = src.pos, X = (v: number) => (v < n0 ? P[v * 3] : pos[(v - n0) * 3]) / 100 + ox, Z = (v: number) => (v < n0 ? P[v * 3 + 2] : pos[(v - n0) * 3 + 2]) / 100 + oz;
  const Y = (v: number) => (v < n0 ? P[v * 3 + 1] : pos[(v - n0) * 3 + 1]), LA = (v: number) => (v < n0 ? src.lay[v] : lay[v - n0]);
  const near: { c: Cut; f: Map<number, number>; x0: number; x1: number; z0: number; z1: number }[] = [];
  for (const c of cuts) { const m = Math.max(c.l, c.r) + 3; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < c.x.length; i++) { x0 = Math.min(x0, c.x[i]); x1 = Math.max(x1, c.x[i]); z0 = Math.min(z0, c.z[i]); z1 = Math.max(z1, c.z[i]); } near.push({ c, f: new Map(), x0: x0 - m, x1: x1 + m, z0: z0 - m, z1: z1 + m }); }
  const fOf = (q: (typeof near)[0], v: number) => { let f = q.f.get(v); if (f === undefined) { const x = X(v), z = Z(v); f = x < q.x0 || x > q.x1 || z < q.z0 || z > q.z1 ? NaN : edgeOf(q.c, x, z); q.f.set(v, f); } return f; };
  const EPS = .025; let touched = false; const inBox = new Uint8Array(n0); for (let v = 0; v < n0; v++) { const x = X(v), z = Z(v); for (const q of near) if (x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1) { inBox[v] = 1; break; } }
  const far: number[] = [], work: number[] = []; for (let i = 0; i < src.idx.length; i += 3) (inBox[src.idx[i]] || inBox[src.idx[i + 1]] || inBox[src.idx[i + 2]] ? work : far).push(src.idx[i], src.idx[i + 1], src.idx[i + 2]);
  if (!work.length) return null; idx = work;
  for (const q of near) {
    const next: number[] = [], made = new Map<number, number>();
    const mid = (a: number, b: number, fa: number, fb: number) => {
      const k = a < b ? a * 4194304 + b : b * 4194304 + a; let v = made.get(k); if (v !== undefined) return v; const lo = a < b ? a : b, hi = a < b ? b : a, fl = a < b ? fa : fb, fh = a < b ? fb : fa, u = fl / (fl - fh);
      v = n0 + lay.length; pos.push(Math.round((X(lo) + (X(hi) - X(lo)) * u - ox) * 100), Math.round(Y(lo) + (Y(hi) - Y(lo)) * u), Math.round((Z(lo) + (Z(hi) - Z(lo)) * u - oz) * 100)); lay.push(LA(lo)); q.f.set(v, 0); made.set(k, v); return v;
    };
    for (let i = 0; i < idx.length; i += 3) {
      const t = [idx[i], idx[i + 1], idx[i + 2]], f = t.map((v) => fOf(q, v)); let neg = 0, posi = 0; for (const a of f) { if (a < -EPS) neg++; else if (a > EPS) posi++; }
      if (f[0] !== f[0] || f[1] !== f[1] || f[2] !== f[2] || !neg || !posi) { next.push(t[0], t[1], t[2]); continue; }
      // walk the triangle's outline and collect the polygon on each side (both keep the winding)
      const A: number[] = [], B: number[] = [];
      for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3], fa = f[k], fb = f[(k + 1) % 3]; if (fa <= EPS) A.push(a); if (fa >= -EPS) B.push(a); if ((fa < -EPS && fb > EPS) || (fa > EPS && fb < -EPS)) { const m = mid(a, b, fa, fb); A.push(m); B.push(m); } }
      for (const g of [A, B]) for (let k = 1; k + 1 < g.length; k++) next.push(g[0], g[k], g[k + 1]);
    }
    idx = next;
  }
  // corners on a wall line: one copy per side, told apart by where the triangle's centre lies
  const nv = n0 + lay.length, copies = new Map<string, number>(), side: number[] = [], sides: Map<Cut, number>[] = [], sideNo = new Map<string, number>(); let extra = 0; const ePos: number[] = [], eLay: number[] = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2]; let mx = NaN, mz = 0;
    for (let k = 0; k < 3; k++) {
      const v = idx[i + k]; let code = ''; const m = new Map<Cut, number>();
      near.forEach((q, qi) => { if (!(Math.abs(fOf(q, v)) <= EPS)) return; if (mx !== mx) { mx = (X(a) + X(b) + X(c)) / 3; mz = (Z(a) + Z(b) + Z(c)) / 3; } const fm = edgeOf(q.c, mx, mz); if (fm !== fm) return; m.set(q.c, fm < 0 ? -.2 : .2); code += qi + (fm < 0 ? '-' : '+'); }); if (!m.size) continue;
      const key = v + ':' + code; let w = copies.get(key);
      if (w === undefined) { let sn = sideNo.get(code); if (sn === undefined) { sides.push(m); sideNo.set(code, sn = sides.length); } w = nv + extra++; copies.set(key, w); ePos.push(v < n0 ? P[v * 3] : pos[(v - n0) * 3], Y(v), v < n0 ? P[v * 3 + 2] : pos[(v - n0) * 3 + 2]); eLay.push(LA(v)); side.push(sn); }
      idx[i + k] = w; touched = true;
    }
  }
  if (!touched) return null;
  const total = nv + extra, op = new Uint16Array(total * 3), ol = new Uint8Array(total), os = new Uint16Array(total); op.set(P); op.set(pos, n0 * 3); op.set(ePos, nv * 3); ol.set(src.lay); ol.set(lay, n0); ol.set(eLay, nv); os.set(side, nv);
  const oi = total > 65535 ? new Uint32Array(far.length + idx.length) : new Uint16Array(far.length + idx.length); oi.set(far); oi.set(idx, far.length); pos = []; lay = [];
  return { pos: op, lay: ol, idx: oi, side: os, sides };
}

/** Height of a corner on one or more wall lines, on the side(s) it belongs to; where the step is too small for a wall, the middle of all sides, so no gap opens. */
export function sideHeight(H: Heights, on: Map<Cut, number>, x: number, z: number, y: number): number {
  H.bias = on; const own = H.fix(x, z, y); let lo = own, hi = own; const cs = [...on.keys()], alt = new Map<Cut, number>(); H.bias = alt;
  for (let m = 0; m < 1 << cs.length; m++) { cs.forEach((c, i) => alt.set(c, m >> i & 1 ? .2 : -.2)); const h = H.fix(x, z, y); if (h < lo) lo = h; if (h > hi) hi = h; }
  H.bias = null; const m = (lo + hi) / 2; return m + (own - m) * apart(hi - lo);
}
