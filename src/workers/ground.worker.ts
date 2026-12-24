import { within } from '../core/deadline';
/**
 * Ground rasters for one tile, computed off the main thread (ground.ts keeps the main thread slices under 3 ms).
 * Input: surface classes, trees, building footprints and surface side-file segments. Output, all 256 x 256, 1 m texels:
 *   info  RGBA8  r paved (blurred), g low class (blurred), b farm tone from the aerial photo, elsewhere the signed distance to the edge between paving and soil (128 + 100 per m, inside positive), a leaf litter under crowns
 *   dir   half   128 x 128: rg double-angle direction of the walk or road, b confidence, a water (blurred)
 *   ex    RGBA8  r distance to the road edge (x16 m), g half road width (x16), b worn earth, a mulch bed
 *   kind  RGBA8  r surface code (roads: 0 asphalt, 85 concrete, 170 gravel, 255 brick; walks and plazas: 0 the look of the class, 40 asphalt, 85 concrete, 120 concrete plaza, 210 stone, 255 brick), g rural (0..255), b farm greenness, a 0
 * Aerial photo: fetched once on the first farm tile, kept at 2048 px wide (about 4.6 m per pixel).
 */
const N = 256;
const HARD = new Set([0, 1, 2, 3, 4, 5, 6, 13, 17]);
const hash = (a: number, b = 0, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Box blur (radius r), two passes, on a byte plane, in place via tmp. Edges replicate. */
function blur(src: Uint8Array, tmp: Uint8Array, r: number) {
  const k = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    const a = pass ? tmp : src, b = pass ? src : tmp, sx = pass ? N : 1, sy = pass ? 1 : N;
    for (let y = 0; y < N; y++) {
      const o = y * sy; let s = a[o] * (r + 1); for (let i = 1; i <= r; i++) s += a[o + Math.min(i, N - 1) * sx];
      for (let x = 0; x < N; x++) { b[o + x * sx] = (s / k + .5) | 0; s += a[o + Math.min(x + r + 1, N - 1) * sx] - a[o + Math.max(x - r, 0) * sx]; }
    }
  }
}
function fblur(a: Float32Array, tmp: Float32Array, r: number) {
  const k = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    const src = pass ? tmp : a, dst = pass ? a : tmp, sx = pass ? N : 1, sy = pass ? 1 : N;
    for (let y = 0; y < N; y++) {
      const o = y * sy; let s = src[o] * (r + 1); for (let i = 1; i <= r; i++) s += src[o + Math.min(i, N - 1) * sx];
      for (let x = 0; x < N; x++) { dst[o + x * sx] = s / k; s += src[o + Math.min(x + r + 1, N - 1) * sx] - src[o + Math.max(x - r, 0) * sx]; }
    }
  }
}
/** Separable running maximum, radius r, on a float plane. */
function fmax(a: Float32Array, tmp: Float32Array, r: number) {
  for (let pass = 0; pass < 2; pass++) {
    const src = pass ? tmp : a, dst = pass ? a : tmp, sx = pass ? N : 1, sy = pass ? 1 : N;
    for (let y = 0; y < N; y++) { const o = y * sy; for (let x = 0; x < N; x++) { let m = 0; for (let i = Math.max(0, x - r); i <= Math.min(N - 1, x + r); i++) { const v = src[o + i * sx]; if (v > m) m = v; } dst[o + x * sx] = m; } }
  }
}
/** Distance in metres from each masked texel centre to the nearest unmasked texel centre (two-pass chamfer). */
function chamfer(mask: Uint8Array): Float32Array {
  const d = new Float32Array(N * N), R2 = 1.4142;
  for (let i = 0; i < N * N; i++) d[i] = mask[i] ? 1e4 : 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; let v = d[i]; if (!v) continue;
    if (x > 0) v = Math.min(v, d[i - 1] + 1); if (y > 0) { v = Math.min(v, d[i - N] + 1); if (x > 0) v = Math.min(v, d[i - N - 1] + R2); if (x < N - 1) v = Math.min(v, d[i - N + 1] + R2); } d[i] = v;
  }
  for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) {
    const i = y * N + x; let v = d[i]; if (!v) continue;
    if (x < N - 1) v = Math.min(v, d[i + 1] + 1); if (y < N - 1) { v = Math.min(v, d[i + N] + 1); if (x < N - 1) v = Math.min(v, d[i + N + 1] + R2); if (x > 0) v = Math.min(v, d[i + N - 1] + R2); } d[i] = v;
  }
  return d;
}
/** Scanline fill of one polygon (tile-local metres, even-odd) into a byte plane. */
function fillPoly(m: Uint8Array, p: number[], val = 255) {
  let z0 = 1e9, z1 = -1e9; for (let i = 1; i < p.length; i += 2) { z0 = Math.min(z0, p[i]); z1 = Math.max(z1, p[i]); }
  const nv = p.length / 2;
  for (let j = Math.max(0, Math.floor(z0)); j <= Math.min(N - 1, Math.ceil(z1)); j++) {
    const zc = j + .5, xs: number[] = [];
    for (let a = 0, b = nv - 1; a < nv; b = a++) { const za = p[a * 2 + 1], zb = p[b * 2 + 1]; if ((za > zc) !== (zb > zc)) xs.push(p[a * 2] + (zc - za) / (zb - za) * (p[b * 2] - p[a * 2])); }
    xs.sort((u, v) => u - v);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.round(xs[k] - .5)); i <= Math.min(N - 1, Math.round(xs[k + 1] - .5)); i++) m[j * N + i] = val;
  }
}
/** Distance-to-segment mask: marks texels within r of the segment where ok(index) is true. */
function stroke(m: Uint8Array, x0: number, z0: number, x1: number, z1: number, r: number, val: number, ok?: (i: number) => boolean) {
  const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1, h = r + .5;
  if (Math.max(x0, x1) + h < 0 || Math.min(x0, x1) - h > N || Math.max(z0, z1) + h < 0 || Math.min(z0, z1) - h > N) return;
  const ia = Math.max(0, Math.floor(Math.min(x0, x1) - h)), ib = Math.min(N - 1, Math.ceil(Math.max(x0, x1) + h)), ja = Math.max(0, Math.floor(Math.min(z0, z1) - h)), jb = Math.min(N - 1, Math.ceil(Math.max(z0, z1) + h));
  for (let j = ja; j <= jb; j++) for (let i = ia; i <= ib; i++) {
    const px = i + .5 - x0, pz = j + .5 - z0, u = Math.max(0, Math.min(1, (px * dx + pz * dz) / L2)), d = Math.hypot(px - u * dx, pz - u * dz);
    if (d <= r && (!ok || ok(j * N + i))) m[j * N + i] = val;
  }
}

const M2 = N * 2;
/** Signed distance to the edge between paving (walks, plazas, roads, lots) and soft ground, from the ground mesh itself: 128 + centimetres, inside positive, on a 0.5 m grid.
 * On that grid every cell that touches the line lies on the near side of the middle of a walk over 1.4 m wide, so a straight edge stays exactly straight. Where short pieces of the outline
 * turn steadily they stand for a curve, and the distance is taken to a smooth line through their corners (at most 5 cm off the pieces). */
function pavingEdge(gp: Uint16Array, gi: Uint16Array | Uint32Array, gl: Uint8Array, sf: Uint8Array, lines: number[]): Uint8Array {
  const near = new Float32Array(M2 * M2).fill(1e9), perp = new Float32Array(M2 * M2), out = new Uint8Array(M2 * M2), K = 65536, B = 1048576, seen = new Map<number, number>(), soft = new Set<number>(), ids = new Map<number, number>(), es: number[] = [];
  // Far from a real edge the 1 m class can still say grass on a paved
  // triangle. Interpolation across those cells drew false green contours.
  // Seed from the actual triangle spans, then smooth only real boundaries.
  function span(a:number,b:number,c:number) {
    if (gp[a+2]>gp[b+2]) [a,b]=[b,a];
    if (gp[b+2]>gp[c+2]) [b,c]=[c,b];
    if (gp[a+2]>gp[b+2]) [a,b]=[b,a];
    const za=gp[a+2], zb=gp[b+2], zc=gp[c+2];
    for (let j=Math.ceil((za-25)/50);j*50+25<zc;j++) {
      const z=j*50+25;
      const x=gp[a]+(gp[c]-gp[a])*(z-za)/(zc-za);
      const y=z<zb ? gp[a]+(gp[b]-gp[a])*(z-za)/(zb-za) : gp[b]+(gp[c]-gp[b])*(z-zb)/(zc-zb);
      out.fill(255,j*M2+Math.ceil((Math.min(x,y)-25)/50),j*M2+Math.ceil((Math.max(x,y)-25)/50));
    }
  }
  const vid = (k: number) => { let v = ids.get(k); if (v === undefined) ids.set(k, (v = ids.size)); return v; };      // corners at one place are one corner
  for (let t = 0; t < gi.length; t += 3) { const h = HARD.has(gl[gi[t]]);
    for (let e = 0; e < 3; e++) { const a = gi[t + e] * 3, b = gi[t + (e + 1) % 3] * 3, o = gi[t + (e + 2) % 3] * 3; if (!e && (gp[b] - gp[a]) * (gp[o + 2] - gp[a + 2]) === (gp[b + 2] - gp[a + 2]) * (gp[o] - gp[a])) break;   // an upright face
      if (h && !e) span(a,b,o);
      const ka = vid(gp[a] * K + gp[a + 2]), kb = vid(gp[b] * K + gp[b + 2]); if (ka === kb) continue; const key = Math.min(ka, kb) * B + Math.max(ka, kb); if (!h) { soft.add(key); continue; }
      const was = seen.get(key); if (was !== undefined) { es[was + 6] = 0; continue; } seen.set(key, es.length); es.push(gp[a] / 100, gp[a + 2] / 100, gp[b] / 100, gp[b + 2] / 100, gp[o] / 100, gp[o + 2] / 100, 1, ka, kb); } }
  // the edges that count, and which of them meet at each corner
  const S = 9, use: number[] = [], at = new Map<number, number[]>();
  for (const [key, k] of seen) { if (!es[k + 6]) continue; const x0 = es[k], z0 = es[k + 1];
    const dx = es[k + 2] - x0, dz = es[k + 3] - z0, L = Math.hypot(dx, dz), s = (es[k + 4] - x0) * -dz + (es[k + 5] - z0) * dx < 0 ? -.7 : .7, mx = x0 + dx / 2 + dz / L * s, mz = z0 + dz / 2 - dx / L * s;
    if (!soft.has(key) && (mx < 0 || mz < 0 || mx >= N || mz >= N || HARD.has(sf[(mz | 0) * N + (mx | 0)]))) continue;
    lines.push(x0, z0, es[k + 2], es[k + 3]); use.push(k); for (const v of [es[k + 7], es[k + 8]]) { const l = at.get(v); if (l) l.push(k); else at.set(v, [k]); } }
  // straight runs: pieces in one line count with their whole length
  const up = new Int32Array(es.length / S).map((_, i) => i), root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, len = (k: number) => Math.hypot(es[k + 2] - es[k], es[k + 3] - es[k + 1]);
  const away = (k: number, v: number): [number, number] => { const L = len(k), s = es[k + 7] === v ? 1 : -1; return [(es[k + 2] - es[k]) / L * s, (es[k + 3] - es[k + 1]) / L * s]; };
  const turn = (k: number, m: number, v: number) => { const a = away(k, v), b = away(m, v); return Math.atan2(-(a[0] * b[1] - a[1] * b[0]), -(a[0] * b[0] + a[1] * b[1])); };   // from the way on along k's own line to the way back along m
  for (const [v, l] of at) if (l.length === 2 && Math.abs(turn(l[0], l[1], v)) < .02 + .008 / Math.min(len(l[0]), len(l[1]))) up[root(l[0] / S)] = root(l[1] / S);
  const run = new Float32Array(up.length); for (const k of use) run[root(k / S)] += len(k);
  /** slope of the smooth line at corner v against piece k (0 = along the piece) */
  const slope = (k: number, v: number) => { const l = at.get(v)!; if (l.length !== 2) return 0; const m = l[0] === k ? l[1] : l[0], h = turn(k, m, v), a = run[root(k / S)], b = run[root(m / S)]; if (Math.abs(h) > .6 || a > 6 && b > 6 || a > 6) return 0; return h * (b > 6 ? 1 : len(k) / (len(k) + len(m))); };
  const piece = (x0: number, z0: number, x1: number, z1: number, side: number, e0: boolean, e1: boolean) => { const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 1e-4) return; const nx = -dz / L * side, nz = dx / L * side, R = 1.25;
    const ia = Math.max(0, Math.floor((Math.min(x0, x1) - R) * 2)), ib = Math.min(M2 - 1, Math.ceil((Math.max(x0, x1) + R) * 2)), ja = Math.max(0, Math.floor((Math.min(z0, z1) - R) * 2)), jb = Math.min(M2 - 1, Math.ceil((Math.max(z0, z1) + R) * 2));
    for (let j = ja; j <= jb; j++) for (let i = ia; i <= ib; i++) { const px = i / 2 + .25 - x0, pz = j / 2 + .25 - z0, s = px * nx + pz * nz, w = Math.abs(s); if (w > R) continue; let u = (px * dx + pz * dz) / (L * L); if (u < 0 && !e0) u = 0; else if (u > 1 && !e1) u = 1; const d = Math.hypot(px - u * dx, pz - u * dz), q = j * M2 + i;
      if (d > R || d > near[q] + 1e-4 || d > near[q] - 1e-4 && w <= perp[q]) continue; near[q] = d; perp[q] = w; out[q] = Math.max(0, Math.min(255, Math.round(128 + (s < 0 ? -d : d) * 100))); } };   // at a corner two pieces are equally near: the one faced squarely knows the side
  const rim = (x: number, z: number) => x <= 0 || z <= 0 || x >= N || z >= N;       // cut at the tile border: the line goes on in the next tile
  for (const k of use) { const x0 = es[k], z0 = es[k + 1], x1 = es[k + 2], z1 = es[k + 3], dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz), side = (es[k + 4] - x0) * -dz + (es[k + 5] - z0) * dx < 0 ? -1 : 1, e0 = rim(x0, z0), e1 = rim(x1, z1);
    let m0 = slope(k, es[k + 7]), m1 = slope(k, es[k + 8]); const bulge = L * (Math.abs(m0) + Math.abs(m1)) * .148; if (bulge < .004) { piece(x0, z0, x1, z1, side, e0, e1); continue; } if (bulge > .05) { m0 *= .05 / bulge; m1 *= .05 / bulge; }
    let ax = x0, az = z0; for (let q = 1; q <= 4; q++) { const u = q / 4, y = m0 * (u * u * u - 2 * u * u + u) + m1 * (u * u * u - u * u), bx = x0 + dx * u - dz * y, bz = z0 + dz * u + dx * y; piece(ax, az, bx, bz, side, e0 && q === 1, e1 && q === 4); ax = bx; az = bz; } }
  return out;
}

/** Tree pits: scraps of lawn under 7 m2 shut in by paving, with a tree in them. The 1 m rasters cannot hold their outline, so the shader draws them by the mesh alone: a clean bed of bark. Marks the cells round each. */
function treePits(gp: Uint16Array, gi: Uint16Array | Uint32Array, gl: Uint8Array, tr: Uint16Array | null, out: (cell: number) => void) {
  if (!tr?.length) return;
  const up = new Map<number, number>(), key = (v: number) => gp[v * 3] * 65536 + gp[v * 3 + 2], find = (k: number) => { let r = k; while (up.get(r)! !== r) r = up.get(r)!; while (up.get(k)! !== r) { const n = up.get(k)!; up.set(k, r); k = n; } return r; };
  const tris: number[] = []; for (let t = 0; t < gi.length; t += 3) { const c = gl[gi[t]]; if (c !== 7 && c !== 8) continue; const k = [key(gi[t]), key(gi[t + 1]), key(gi[t + 2])]; for (const q of k) if (!up.has(q)) up.set(q, q); const r = find(k[0]); up.set(find(k[1]), r); up.set(find(k[2]), find(r)); tris.push(t); }
  const box = new Map<number, number[]>(); for (const t of tris) { const r = find(key(gi[t])); let b = box.get(r); if (!b) box.set(r, (b = [1e9, 1e9, -1e9, -1e9, 0])); const p = [0, 1, 2].map((e) => [gp[gi[t + e] * 3] / 100, gp[gi[t + e] * 3 + 2] / 100]); for (const [x, z] of p) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); } b[4] += Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0])) / 2; }
  for (const b of box.values()) { if (b[4] > 7 || Math.max(b[2] - b[0], b[3] - b[1]) > 4.5 || b[0] < .1 || b[1] < .1 || b[2] > N - .1 || b[3] > N - .1) continue;
    let tree = false; for (let i = 0; tr && i + 1 < tr.length && !tree; i += 6) { const x = tr[i] / 100, z = tr[i + 1] / 100; tree = x > b[0] - .3 && x < b[2] + .3 && z > b[1] - .3 && z < b[3] + .3; } if (!tree) continue;
    for (let j = Math.max(0, Math.floor(b[1] - 1)); j <= Math.min(N - 1, Math.floor(b[3] + 1)); j++) for (let i = Math.max(0, Math.floor(b[0] - 1)); i <= Math.min(N - 1, Math.floor(b[2] + 1)); i++) out(j * N + i); }
}

const TAU2 = 273.6;   // joints repeat after 180 slabs of 1.52 m or 152 of 1.80 m
/** Slab frames: which straight joint grid a piece of paving belongs to. A mapped walk has one frame per straight piece of its middle line, and the joints go on through its bends; where two walks
 * cross, the wider or longer one runs through. A plaza, or paving with no mapped line, has one square grid per connected piece, along its longest straight sides.
 * tex: RGBA8, 256 wide; 256 rows of cells (r,g frame number), then two texels a frame: angle, joint phase; offset across, seed (0..127) + 128 for a square grid. seam: 0 where two frames meet, 255 from 2 m on. */
function frames(sf: Uint8Array, walks: Float32Array, plaza: Uint8Array, plazaDeg: number[], lines: ArrayLike<number>[], ox: number, oz: number) {
  const id = new Uint16Array(N * N), score = new Float32Array(N * N).fill(-3), off = new Float32Array(N * N), fr: number[] = [0, 0, 0, 0], chain: number[] = [-1], hard = (c: number) => c >= 4 && c <= 6, F = 4, wrap = (v: number) => ((v % TAU2) + TAU2) % TAU2;
  const grid = (deg: number, seed: number) => { const a = ((deg % 90) + 90) % 90 * Math.PI / 180, tx = Math.cos(a), tz = Math.sin(a); fr.push(a, wrap(ox * tx + oz * tz), wrap(-ox * tz + oz * tx), 128 + seed % 128); chain.push(-1); return fr.length / F - 1; };
  for (let k = 0; k + 7 < walks.length; k += 8) {
    let x0 = walks[k] - ox, z0 = walks[k + 1] - oz, x1 = walks[k + 2] - ox, z1 = walks[k + 3] - oz; const w = walks[k + 4], dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < .05) continue;
    const tx = dx / L, tz = dz / L, R = w / 2 + 2.5, sc = 1000 + w * 10 + Math.min(200, walks[k + 7]) * .02 + (walks[k + 5] % 97) * 1e-3; let me = 0;
    for (let j = Math.max(0, Math.floor(Math.min(z0, z1) - R)); j <= Math.min(N - 1, Math.max(z0, z1) + R); j++) for (let i = Math.max(0, Math.floor(Math.min(x0, x1) - R)); i <= Math.min(N - 1, Math.max(x0, x1) + R); i++) {
      const o = j * N + i, c = sf[o]; if (c !== 4 && c !== 5 || plaza[o]) continue; const px = i + .5 - x0, pz = j + .5 - z0, u = Math.max(0, Math.min(L, px * tx + pz * tz)), d = Math.hypot(px - u * tx, pz - u * tz), s = d < w / 2 + .4 ? sc : w / 2 - d;
      if (s < -2.5 || s < score[o] - 1e-4 || s < score[o] + 1e-4 && d >= off[o]) continue;
      if (!me) { let a = Math.atan2(tz, tx), f = 1; if (a < 0) { a += Math.PI; f = -1; } if (a >= Math.PI) { a -= Math.PI; f = -f; } me = fr.length / F; fr.push(a, wrap(walks[k + 6] * f - (x0 * tx + z0 * tz) * f), wrap((x0 * tz - z0 * tx) * f), walks[k + 5] % 128); chain.push(walks[k + 5]); }
      score[o] = s; off[o] = d; id[o] = me; }
  }
  // a walk drawn much wider than its line (a paved street side) gets a square grid along that line, for its whole length
  const nIn = new Map<number, number>(), nOut = new Map<number, number>(), wid = new Map<number, number>(); for (let k = 0; k + 7 < walks.length; k += 8) wid.set(walks[k + 5], walks[k + 4]);
  for (let o = 0; o < N * N; o++) if (id[o]) { const c = chain[id[o]], m = off[o] > wid.get(c)! / 2 + .9 ? nOut : nIn; m.set(c, (m.get(c) ?? 0) + 1); }
  for (let k = 1; k < chain.length; k++) if ((nOut.get(chain[k]) ?? 0) > .6 * (nIn.get(chain[k]) ?? 0)) fr[k * F + 3] |= 128;
  // two walks side by side in one paving are one pour: the shorter one takes the grid of the longer one it touches
  { const cells = new Uint32Array(chain.length), touch = new Map<number, number>(); for (let o = 0; o < N * N; o++) { const a = id[o]; if (!a) continue; cells[a]++; for (const q of [o % N < N - 1 ? o + 1 : -1, o + N]) { const b = q >= 0 && q < N * N ? id[q] : 0; if (!b || b === a || chain[a] === chain[b]) continue; const d = Math.abs(fr[a * F] - fr[b * F]); if (Math.min(d, Math.PI - d) > .14) continue; const h = Math.min(a, b) * 65536 + Math.max(a, b); touch.set(h, (touch.get(h) ?? 0) + 1); } }
    const to = new Uint16Array(chain.length); for (const [h, n] of [...touch].sort((p, q) => q[1] - p[1])) { if (n < 3) break; let a = Math.floor(h / 65536), b = h % 65536; while (to[a]) a = to[a]; while (to[b]) b = to[b]; if (a === b) continue; const d = Math.abs(fr[a * F] - fr[b * F]); if (Math.min(d, Math.PI - d) > .14) continue; if (cells[a] > cells[b]) to[b] = a; else to[a] = b; }
    for (let o = 0; o < N * N; o++) { let a = id[o]; while (to[a]) a = to[a]; id[o] = a; } }
  const pf = plazaDeg.map((d, i) => grid(d, i + 1)); for (let o = 0; o < N * N; o++) if (plaza[o] && hard(sf[o])) id[o] = pf[plaza[o] - 1];
  // connected paving without a line
  const comp = new Int32Array(N * N), size = [0], st: number[] = []; for (let s = 0; s < N * N; s++) { if (id[s] || comp[s] || !hard(sf[s])) continue; const c = size.length; let n = 0; comp[s] = c; st.push(s);
    while (st.length) { const o = st.pop()!, x = o % N, z = (o / N) | 0; n++; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = o + b * N + a; if (x + a < 0 || x + a >= N || z + b < 0 || z + b >= N || id[q] || comp[q] || !hard(sf[q])) continue; comp[q] = c; st.push(q); } } size.push(n); }
  const hist = new Map<number, Float32Array>();
  for (const l of lines) for (let k = 0; k + 3 < l.length; k += 4) { const dx = l[k + 2] - l[k], dz = l[k + 3] - l[k + 1], L = Math.hypot(dx, dz); if (L < .3) continue; const deg = ((Math.atan2(dz, dx) * 180 / Math.PI) % 90 + 90) % 90;
    for (let s = Math.min(1, L / 2); s < L; s += 2) for (const e of [-.8, .8]) { const x = Math.floor(l[k] + dx * s / L - dz / L * e), z = Math.floor(l[k + 1] + dz * s / L + dx / L * e); if (x < 0 || z < 0 || x >= N || z >= N) continue; const c = comp[z * N + x]; if (!c || size[c] < 12) continue; let h = hist.get(c); if (!h) hist.set(c, (h = new Float32Array(90))); h[Math.floor(deg)] += Math.min(2, L); } }
  const cf = new Uint16Array(size.length); for (let c = 1; c < size.length; c++) { if (size[c] < 12) continue; const h = hist.get(c); let best = 0, m = -1; if (h) for (let a = 0; a < 90; a++) { let s = 0; for (let b = -2; b <= 2; b++) s += h[(a + b + 90) % 90]; if (s > m) { m = s; best = a; } }
    let v = 0, w = 0; if (h) for (let b = -2; b <= 2; b++) { const q = h[(best + b + 90) % 90]; v += q * (best + b + .5); w += q; } const deg = w ? v / w : 0; cf[c] = grid(Math.abs(deg - 90 * Math.round(deg / 90)) < 2 ? 0 : Math.round(deg), 7); }
  for (let o = 0; o < N * N; o++) if (comp[o] && cf[comp[o]]) id[o] = cf[comp[o]];
  // the mesh edge crosses cells of lawn: carry the frame three cells outward
  for (let p = 0; p < 3; p++) { const was = id.slice(); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = j * N + i; if (was[o]) continue; id[o] = (i && was[o - 1]) || (i < N - 1 && was[o + 1]) || (j && was[o - N]) || (j < N - 1 && was[o + N]) || 0; } }
  const one = (a: number, b: number) => { if (a === b || !a || !b) return true; if (chain[a] < 0 || chain[a] !== chain[b]) return false; const d = Math.abs(fr[a * F] - fr[b * F]); return Math.min(d, Math.PI - d) < .3; };
  const mask = new Uint8Array(N * N).fill(1); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = j * N + i; if (!hard(sf[o])) continue; if (i < N - 1 && hard(sf[o + 1]) && !one(id[o], id[o + 1])) mask[o] = mask[o + 1] = 0; if (j < N - 1 && hard(sf[o + N]) && !one(id[o], id[o + N])) mask[o] = mask[o + N] = 0; }
  const d = chamfer(mask), seam = new Uint8Array(N * N); for (let o = 0; o < N * N; o++) seam[o] = Math.min(255, d[o] * 127.5);
  const n = fr.length / F, tex = new Uint8Array(N * (N + Math.ceil(n / 128)) * 4), put = (o: number, v: number) => { const q = Math.min(65535, Math.max(0, Math.round(v))); tex[o] = q >> 8; tex[o + 1] = q & 255; };
  for (let o = 0; o < N * N; o++) { tex[o * 4] = id[o] >> 8; tex[o * 4 + 1] = id[o] & 255; }
  for (let k = 0; k < n; k++) { const o = (N * N + k * 2) * 4; put(o, fr[k * F] / Math.PI * 65535); put(o + 2, fr[k * F + 1] / TAU2 * 65535); put(o + 4, fr[k * F + 2] / TAU2 * 65535); tex[o + 6] = fr[k * F + 3]; }
  return { tex, seam };
}

// ---- aerial photo (farm tone), loaded on demand
type Aerial = { d: Uint8ClampedArray; w: number; h: number } | null;
let aerial: Promise<Aerial> | null = null, patience = 0;
/** `url` is the smaller copy on a phone; `full` is asked for when that one is missing or damaged. A tile waits for its farm tone at most until 2.5 s after the request; the download goes on for the tiles that come later. */
function loadAerial(url: string, full = url): Promise<Aerial> {
  if (!aerial) {
    patience = performance.now() + 2500;
    aerial = within(60000, signal => readAerial(url,signal).catch(e => { if (url === full || signal.aborted) throw e; return readAerial(full,signal); }))
      .catch(() => { aerial=null; return null; });
  }
  return Promise.race([aerial, new Promise<null>(r => setTimeout(r,Math.max(0,patience-performance.now()),null))]);
}
async function readAerial(url: string, signal: AbortSignal) {
  const r = await fetch(url,{signal});
  if (!r.ok) throw new Error('No aerial');
  const bm = await createImageBitmap(await r.blob(), {resizeWidth:2048, resizeQuality:'medium'});
  try {
    signal.throwIfAborted();
    const g = new OffscreenCanvas(bm.width,bm.height).getContext('2d',{willReadFrequently:true})!;
    g.drawImage(bm,0,0);
    return {d:g.getImageData(0,0,bm.width,bm.height).data,w:bm.width,h:bm.height};
  } finally { bm.close(); }
}

interface Req {
  id: number; ox: number; oz: number; sf: Uint8Array; low: number[]; tr: Uint16Array | null; bl: Int32Array; segs: Float32Array; plaza: Float32Array; walks: Float32Array; kb: Uint16Array | null; gp: Uint16Array; gi: Uint16Array | Uint32Array; gl: Uint8Array; farm: boolean; aerialUrl: string; aerialFull?: string; box: [number, number, number, number];
}
self.onmessage = async (e: MessageEvent<Req>) => {
  const q = e.data, sf = q.sf, lowSet = new Set(q.low);
  const paved = new Uint8Array(N * N), low = new Uint8Array(N * N), walk = new Uint8Array(N * N), wat = new Uint8Array(N * N), tmp = new Uint8Array(N * N), roadM = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) { const c = sf[i]; if (HARD.has(c)) paved[i] = 255; if (lowSet.has(c)) low[i] = 255; if (c === 4 || c === 5) walk[i] = 255; if (c === 11) wat[i] = 255; if (c === 0 || c === 1) roadM[i] = 1; }
  // urban evidence: buildings, sidewalks and plazas, for the rural test
  const urb = new Uint8Array(N * N), bm = new Uint8Array(N * N), mulch = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) { const c = sf[i]; if (c === 5 || c === 6) urb[i] = 255; }
  // building footprints: [id, h*10, n, x,z (cm) ...]
  const bl = q.bl, ring: number[] = [];
  for (let k = 0; k < bl.length;) {
    const id = bl[k], h = bl[k + 1] / 10, n = bl[k + 2]; k += 3; ring.length = 0; for (let i = 0; i < n * 2; i++) ring.push(bl[k + i] / 100); k += n * 2;
    if (n < 3) continue; fillPoly(bm, ring);
    if (h > 15 || n < 4) continue;
    // foundation beds: the same walls flora.ts plants (hash(i, e, 11) <= .55, wall of 4 m or more), one strip of 1.7 m
    for (let e = 0; e < n; e++) {
      const ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[((e + 1) % n) * 2], bz = ring[((e + 1) % n) * 2 + 1], l = Math.hypot(bx - ax, bz - az); if (l < 4 || hash(id, e, 11) > .55) continue;
      const dx = (bx - ax) / l, dz = (bz - az) / l; let nx = dz, nz = -dx;
      // outward side: the one that is not inside the ring (test the point .8 m out)
      const mx = ax + dx * l / 2 + nx * .8, mz = az + dz * l / 2 + nz * .8; let inside = false;
      for (let a = 0, b = n - 1; a < n; b = a++) { const xi = ring[a * 2], zi = ring[a * 2 + 1], xj = ring[b * 2], zj = ring[b * 2 + 1]; if ((zi > mz) !== (zj > mz) && mx < ((xj - xi) * (mz - zi)) / (zj - zi) + xi) inside = !inside; }
      if (inside) { nx = -nx; nz = -nz; }
      const w = .9 + .5 * hash(id, e, 21), sx0 = ax + dx * .5, sz0 = az + dz * .5, sx1 = bx - dx * .5, sz1 = bz - dz * .5;
      stroke(mulch, sx0 + nx * w * .5, sz0 + nz * w * .5, sx1 + nx * w * .5, sz1 + nz * w * .5, w * .5 + .15, 255, (i) => { const c = sf[i], bx2 = bm[i]; return !bx2 && (c === 7 || c === 8 || c === 16); });
    }
  }
  for (let i = 0; i < N * N; i++) if (bm[i]) urb[i] = 255;
  blur(urb, tmp, 22);
  // surface side file: [x0,z0,x1,z1,w,kind] kind 1 concrete, 2 gravel, 3 brick
  const kindR = new Uint8Array(N * N), segs = q.segs;
  for (let s = 0; s + 5 < segs.length; s += 6) {
    const k = segs[s + 5], code = k > 10 ? k : k === 3 ? 255 : k === 1 ? 85 : 170;
    stroke(kindR, segs[s] - q.ox, segs[s + 1] - q.oz, segs[s + 2] - q.ox, segs[s + 3] - q.oz, segs[s + 4] / 2, code, (i) => { const c = sf[i]; return k > 10 ? (c === 4 || c === 5) && kindR[i] !== 255 : k === 3 ? HARD.has(c) && c !== 3 : c <= 2; });
  }
  // pedestrian areas: one paving and one joint direction each, also on the walks that cross them
  const plazaA = new Float32Array(N * N).fill(NaN), plazaI = new Uint8Array(N * N), plazaDeg: number[] = [];
  for (let k = 0; k + 2 < q.plaza.length;) {
    const code = q.plaza[k], ang = q.plaza[k + 1], n = q.plaza[k + 2], pg: number[] = []; for (let i = 0; i < n; i++) pg.push(q.plaza[k + 3 + i * 2] - q.ox, q.plaza[k + 4 + i * 2] - q.oz); k += 3 + n * 2;
    plazaDeg.push(ang); const m = new Uint8Array(N * N); fillPoly(m, pg); for (let i = 0; i < n - 1; i++) stroke(m, pg[i * 2], pg[i * 2 + 1], pg[i * 2 + 2], pg[i * 2 + 3], .8, 255);
    for (let i = 0; i < N * N; i++) if (m[i] && sf[i] >= 4 && sf[i] <= 6 && kindR[i] !== 255) { kindR[i] = code; plazaA[i] = ang * Math.PI / 180; plazaI[i] = Math.min(255, plazaDeg.length); }
  }
  // brick walks: the mapped line is often narrower than the drawn walk, so grow brick by 2 m around walk cells (the shader shows it only on walks), never onto roads
  for (let pass = 0; pass < 2; pass++) {
    const from = kindR.slice(); for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const o = j * N + i; if ((from[o] && from[o] < 100) || from[o] === 255 || sf[o] <= 3) continue; let hit = false;
      for (let b = -1; b <= 1 && !hit; b++) for (let a = -1; a <= 1; a++) { const n = o + b * N + a; if (from[n] === 255 && sf[n] > 3) { hit = true; break; } }
      if (hit) kindR[o] = 255;
    }
  }
  blur(paved, tmp, 2); blur(low, tmp, 2); blur(walk, tmp, 2); blur(wat, tmp, 3);
  // The mapped line is narrower than the drawn path here and there, and the mesh edge crosses 1 m cells of lawn: carry the paving code three cells outward, or asphalt shows as dark triangles beside concrete
  for (let pass = 0; pass < 3; pass++) { const was = kindR.slice(); for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const o = j * N + i, c = sf[o]; if (was[o]) continue; let hit = 0;
      if (c <= 2) { for (const k of [o - 1, o + 1, o - N, o + N]) if (sf[k] === c && was[k] > hit && was[k] < 255) hit = was[k]; if (hit) kindR[o] = hit; continue; }
      if (c < 4 || c > 8) continue; for (const k of [o - 1, o + 1, o - N, o + N, o - N - 1, o - N + 1, o + N - 1, o + N + 1]) { const n = sf[k]; if (c > 6 && n <= 2 && was[k] < 255) { if (was[k] > hit) hit = was[k]; continue; } if (n < 4 || n > 8 || (was[k] === 0 && (n > 6 || c < 7)) || (c < 7 && n !== c && !(c === 4 && n === 5))) continue; const v = was[k] || (n === 4 ? 40 : 85); if (v !== 255 && v > hit) hit = v; } if (hit) kindR[o] = hit; } }
  const info = new Uint8Array(N * N * 4), dir = new Float32Array(N * N * 4), ex = new Uint8Array(N * N * 4), kind = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { info[i * 4] = paved[i]; info[i * 4 + 1] = low[i]; dir[i * 4 + 3] = wat[i] / 255; kind[i * 4] = kindR[i]; const u = urb[i] / 255; kind[i * 4 + 1] = (255 * (1 - Math.min(1, Math.max(0, (u - .012) / .03)))) | 0; ex[i * 4 + 3] = mulch[i]; }
  // wear: bare soil round trunks, thin turf under crowns, leaf litter under broadleaf crowns, worn lips along walks
  const wear = new Uint8Array(N * N);
  if (q.tr) for (let k = 0; k < q.tr.length; k += 6) {
    const cx = q.tr[k] / 100, cz = q.tr[k + 1] / 100, cr = q.tr[k + 3] / 100, R = cr * 1.15 + 1, needle = q.tr[k + 5] & 1, core = .45 + cr * .09;
    for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(N - 1, Math.ceil(cz + R)); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(N - 1, Math.ceil(cx + R)); i++) {
      const dd = Math.hypot(i + .5 - cx, j + .5 - cz), d = dd / R; if (d >= 1) continue; const o = (j * N + i);
      if (!needle) { const v = (255 * (1 - d * d) * .9) | 0; if (v > info[o * 4 + 3]) info[o * 4 + 3] = v; }
      const w = dd < core ? 255 : Math.max(0, Math.min(1, (1 - d) * 1.6) * (needle ? 120 : cr > 4.5 ? 70 : 30)) | 0;   // bare at the trunk; thin turf only under big, dense crowns
      if (w > wear[o]) wear[o] = w;
    }
  }
  const walkW = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) walkW[i] = walk[i] > 40 || (sf[i] === 6) ? 255 : 0; blur(walkW, tmp, 1);
  for (let i = 0; i < N * N; i++) { const c = sf[i]; if (c === 7 || c === 8 || c === 12) { const w = Math.min(60, walkW[i] * .25) | 0; if (w > wear[i]) wear[i] = w; } else wear[i] = 0; ex[i * 4 + 2] = wear[i]; }
  // road geometry for wheel tracks: distance to the edge, and the half width of the road across it
  const D = chamfer(roadM), H = new Float32Array(D), ft = new Float32Array(N * N); fmax(H, ft, 7);
  for (let i = 0; i < N * N; i++) { if (!roadM[i]) continue; ex[i * 4] = Math.min(255, Math.max(0, (D[i] - .5) * 16)) | 0; ex[i * 4 + 1] = Math.min(255, (H[i] - .5) * 16) | 0; }
  // direction field: structure tensor of the gradient of (walk - low), smoothed over about 6 m
  const jxx = new Float32Array(N * N), jzz = new Float32Array(N * N), jxz = new Float32Array(N * N);
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const o = j * N + i, d = (a: number) => walk[a] - low[a], gx = d(o + 1) - d(o - 1), gz = d(o + N) - d(o - N); jxx[o] = gx * gx; jzz[o] = gz * gz; jxz[o] = gx * gz; }
  for (const f of [jxx, jzz, jxz]) fblur(f, ft, 6);
  for (let i = 0; i < N * N; i++) {
    const vx = jxx[i] - jzz[i], vz = 2 * jxz[i], m = Math.hypot(vx, vz), o = i * 4; if (m < 40) continue;
    dir[o] = vx / m; dir[o + 1] = vz / m; dir[o + 2] = Math.min(1, Math.sqrt(m) * 1.2 / 255);
  }
  for (let i = 0; i < N * N; i++) if (plazaA[i] === plazaA[i]) { const o = i * 4; dir[o] = Math.cos(2 * plazaA[i]); dir[o + 1] = Math.sin(2 * plazaA[i]); dir[o + 2] = 1; }
  // the direction and water fields are smooth over metres: send them at 128 x 128 (a quarter of the upload)
  const M = N / 2, dir2 = new Float32Array(M * M * 4);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) for (let c = 0; c < 4; c++) { const a = ((2 * j) * N + 2 * i) * 4 + c; dir2[(j * M + i) * 4 + c] = (dir[a] + dir[a + 4] + dir[a + N * 4] + dir[a + N * 4 + 4]) / 4; }
  const hd = new Uint16Array(M * M * 4); const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const half = (v: number) => { f32[0] = v; const x = u32[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 127 + 15, m = (x >>> 13) & 0x3ff; if (e <= 0) return s; if (e >= 31) return s | 0x7c00; return s | (e << 10) | m; };
  for (let i = 0; i < hd.length; i++) hd[i] = half(dir2[i]);
  // farm tone from the aerial photo (4 m texels, smoothed): info.b luminance, kind.b greenness
  if (q.farm) {
    const ae = await loadAerial(q.aerialUrl, q.aerialFull);
    if (ae) {
      const [bx0, bz0, bx1, bz1] = q.box, S = 64, lum = new Float32Array(S * S), grn = new Float32Array(S * S);
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        const wx = q.ox + (i + .5) * 4, wz = q.oz + (j + .5) * 4, u = Math.min(ae.w - 1, Math.max(0, ((wx - bx0) / (bx1 - bx0)) * ae.w)) | 0, v = Math.min(ae.h - 1, Math.max(0, ((wz - bz0) / (bz1 - bz0)) * ae.h)) | 0, o = (v * ae.w + u) * 4, r = ae.d[o], g = ae.d[o + 1], b = ae.d[o + 2];
        lum[j * S + i] = (.3 * r + .59 * g + .11 * b) / 255; grn[j * S + i] = Math.max(-.3, Math.min(.3, (g - (r + b) / 2) / 255)) / .3 * .5 + .5;
      }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const fx = Math.max(0, Math.min(S - 1.001, (i + .5) / 4 - .5)), fy = Math.max(0, Math.min(S - 1.001, (j + .5) / 4 - .5)), x0 = fx | 0, y0 = fy | 0, px = fx - x0, py = fy - y0, k = y0 * S + x0, o = (j * N + i) * 4;
        const bil = (a: Float32Array) => (a[k] * (1 - px) + a[k + 1] * px) * (1 - py) + (a[k + S] * (1 - px) + a[k + S + 1] * px) * py;
        info[o + 2] = Math.min(255, bil(lum) * 255 * 1.6) | 0; kind[o + 2] = Math.min(255, bil(grn) * 255) | 0;
      }
    }
  }
  treePits(q.gp, q.gi, q.gl, q.tr, (o) => { kind[o * 4 + 2] = 255; });
  const lines: number[] = [], edge = pavingEdge(q.gp, q.gi, q.gl, sf, lines), fr = frames(sf, q.walks, plazaI, plazaDeg, [lines, q.kb ? Float32Array.from(q.kb, (v) => v / 100) : []], q.ox, q.oz);
  // the drawn edge and the meeting lines of two joint grids go in one texture
  const es = new Uint8Array(M2 * M2 * 2), sm = fr.seam; for (let j = 0; j < M2; j++) { const z = Math.max(0, Math.min(N - 1, j / 2 - .25)), z0 = z | 0, z1 = Math.min(N - 1, z0 + 1), v = z - z0; for (let i = 0; i < M2; i++) { const x = Math.max(0, Math.min(N - 1, i / 2 - .25)), x0 = x | 0, x1 = Math.min(N - 1, x0 + 1), u = x - x0, o = j * M2 + i; es[o * 2] = edge[o]; es[o * 2 + 1] = (sm[z0 * N + x0] * (1 - u) + sm[z0 * N + x1] * u) * (1 - v) + (sm[z1 * N + x0] * (1 - u) + sm[z1 * N + x1] * u) * v; } }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = j * N + i, e = j * 2 * M2 + i * 2; if (sf[o] !== 10) info[o * 4 + 2] = (edge[e] + edge[e + 1] + edge[e + M2] + edge[e + M2 + 1]) >> 2; }   // the same in the middle of each metre, for the flora
  (self as any).postMessage({ id: q.id, info, dir: hd, ex, kind, edge: es, frame: fr.tex }, [es.buffer, fr.tex.buffer, info.buffer, hd.buffer, ex.buffer, kind.buffer]);
};
