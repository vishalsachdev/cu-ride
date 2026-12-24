// node tools/landmark_floating.mjs [slug,slug|all] [dir=public/landmarks/hero] [level=0]   pieces of a landmark model that touch nothing. No browser.
// Welds vertices (1 cm), splits the near level into connected pieces, joins pieces that come within GAP (5 cm) of each other (vertex to triangle, edge through triangle),
// and reports every group of pieces that has no point within GAP of the terrain (heights.cut, as tools/landmark_holes.mjs) and none below it.
// A fault is a group that hangs in the air: a beam, a pole, a slab. Groups listed in tools/landmark_floating.json (slug -> [[x, z], ...] world metres, 3 m) are known and judged.
// Control: PLANT=1 puts a 0.6 m box 2.5 m above the ground into the first landmark, and a box 0.03 m over a wall (must NOT be reported as floating); the run fails when the first is missed or the second is reported.
// Exit 1 when a group is found that is not in the known list, or the control fails.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'; import { gunzipSync } from 'node:zlib';
const [only, dir = 'public/landmarks/hero', lvl = '0'] = process.argv.slice(2), GAP = .05;
const L = JSON.parse(readFileSync(dir + '/index.json', 'utf8')).landmarks.filter((l) => !l.base && (!only || only === 'all' || only.split(',').includes(l.slug)));
const hb = gunzipSync(readFileSync('public/data/heights.cut')), hn = hb.readUInt32LE(0), hj = JSON.parse(hb.toString('utf8', 4, 4 + hn)), [ht, ho, hc] = hj.a.h, HA = new { u2: Uint16Array, i2: Int16Array, f4: Float32Array }[ht](hb.buffer.slice(hb.byteOffset + 4 + hn + ho, hb.byteOffset + 4 + hn + ho + hc * (ht === 'f4' ? 4 : 2))), M = hj.m;
const ground = (x, z) => { const u = Math.max(0, Math.min(M.w - 1.001, (x - M.x0) / M.step)), v = Math.max(0, Math.min(M.h - 1.001, (z - M.z0) / M.step)), i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * M.w + i; return M.base + ((HA[k] * (1 - p) + HA[k + 1] * p) * (1 - q) + (HA[k + M.w] * (1 - p) + HA[k + M.w + 1] * p) * q) / 100; };
const KNOWN = existsSync('tools/landmark_floating.json') ? JSON.parse(readFileSync('tools/landmark_floating.json', 'utf8')) : {};
function load(l, li = +lvl) {
  const b = readFileSync(`${dir}/${l.model ?? l.slug + '.bin'}`), h = JSON.parse(b.toString('utf8', 12, 12 + b.readUInt32LE(8))), r = h.levels[li], ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  const P = new Int16Array(ab, r.pos[0], r.pos[1] * 3), I = new (r.idx32 ? Uint32Array : Uint16Array)(ab, r.idx[0], r.idx[1]), S = new Uint8Array(I.length / 3); if (r.groups) for (const [s, a, n] of r.groups) S.fill(s, a / 3, (a + n) / 3);
  return { P: Float64Array.from(P, (v) => v / 100), I: Uint32Array.from(I), S, slots: h.slots };
}
function plant(m, l) { // one box high in the air, one box 3 cm over the model's lowest wall point
  const P = [...m.P], I = [...m.I], S = [...m.S], box = (cx, cy, cz, s) => { const o = P.length / 3; for (const dx of [-1, 1]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) P.push(cx + dx * s / 2, cy + dy * s / 2, cz + dz * s / 2); for (const t of [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]) { I.push(o + t[0], o + t[1], o + t[2]); S.push(0); } };
  const gy = (x, z) => ground(x + l.x, z + l.z) - l.y; box(l.radius + 30, gy(l.radius + 30, 0) + 2.5, 0, .6);
  let top = -1e9, tx = 0, tz = 0, gx = 0, gz = 0; for (let i = 0; i < m.P.length; i += 3) { if (m.P[i + 1] > top) { top = m.P[i + 1]; tx = m.P[i]; tz = m.P[i + 2]; } }
  // a box that hangs 3 cm under the highest point: touches within GAP, must not be a fault (but it is its own group only if it floats; it must join the model)
  box(tx, top - .3 - .03, tz, .6);
  return { ...m, P: Float64Array.from(P), I: Uint32Array.from(I), S: Uint8Array.from(S), planted: [[l.radius + 30, 0], [tx, tz]] };
}
function pieces(m) {
  const n = m.I.length / 3, key = new Map(), vid = new Int32Array(m.P.length / 3); let nv = 0;
  for (let v = 0; v < vid.length; v++) { const k = Math.round(m.P[v * 3] * 100) + ',' + Math.round(m.P[v * 3 + 1] * 100) + ',' + Math.round(m.P[v * 3 + 2] * 100); let id = key.get(k); if (id === undefined) { id = nv++; key.set(k, id); } vid[v] = id; }
  const par = Int32Array.from({ length: nv }, (_, i) => i), find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let t = 0; t < n; t++) { const a = find(vid[m.I[t * 3]]), b = find(vid[m.I[t * 3 + 1]]), c = find(vid[m.I[t * 3 + 2]]); par[b] = a; par[find(c)] = find(a); }
  const piece = new Int32Array(n), ids = new Map(); for (let t = 0; t < n; t++) { const r = find(vid[m.I[t * 3]]); let id = ids.get(r); if (id === undefined) { id = ids.size; ids.set(r, id); } piece[t] = id; }
  return { piece, np: ids.size };
}
const CELL = 1;
function ptTriQ(p, a, b, c) { // closest point of triangle abc to p (Ericson): [squared distance, point]
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], at = (o, d, k) => [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap); let q;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp), cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp), vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
  if (d1 <= 0 && d2 <= 0) q = a;
  else if (d3 >= 0 && d4 <= d3) q = b;
  else if (vc <= 0 && d1 >= 0 && d3 <= 0) q = at(a, ab, d1 / (d1 - d3));
  else if (d6 >= 0 && d5 <= d6) q = c;
  else if (vb <= 0 && d2 >= 0 && d6 <= 0) q = at(a, ac, d2 / (d2 - d6));
  else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) q = at(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
  else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; q = [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]; }
  return [(p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2, q];
}
const ptTri = (p, a, b, c) => ptTriQ(p, a, b, c)[0];
function segTri(p, q, a, b, c) { // segment pq through triangle abc (Moeller-Trumbore on the segment)
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]; if (Math.abs(det) < 1e-12) return false;
  const f = 1 / det, s = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], u = f * (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]); if (u < 0 || u > 1) return false; const qv = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = f * (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]); if (v < 0 || u + v > 1) return false; const t = f * (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]); return t >= 0 && t <= 1;
}
function analyse(m, l) {
  const { piece, np } = pieces(m), n = m.I.length / 3, tri = (t) => [0, 1, 2].map((k) => [m.P[m.I[t * 3 + k] * 3], m.P[m.I[t * 3 + k] * 3 + 1], m.P[m.I[t * 3 + k] * 3 + 2]]);
  const G = new Map(), cellOf = (x, y, z) => Math.floor(x / CELL) + ',' + Math.floor(y / CELL) + ',' + Math.floor(z / CELL);
  for (let t = 0; t < n; t++) { const q = tri(t), lo = [0, 1, 2].map((k) => Math.floor((Math.min(q[0][k], q[1][k], q[2][k]) - GAP) / CELL)), hi = [0, 1, 2].map((k) => Math.floor((Math.max(q[0][k], q[1][k], q[2][k]) + GAP) / CELL)); if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 4000) continue; // a huge sliver: tested from the other side
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) { const c = i + ',' + j + ',' + k; let a = G.get(c); if (!a) G.set(c, a = []); a.push(t); } }
  const par = Int32Array.from({ length: np + 1 }, (_, i) => i), find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; }, join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[b] = a; };
  const G2 = GAP * GAP, seen = new Int32Array(n).fill(-1); let stamp = 0;
  const near = (p, pc) => { for (const t of G.get(cellOf(p[0], p[1], p[2])) ?? []) if (piece[t] !== pc && find(piece[t]) !== find(pc)) { const q = tri(t); if (ptTri(p, q[0], q[1], q[2]) <= G2) join(pc, piece[t]); } };
  const cross = (p, q, pc) => { const lo = [0, 1, 2].map((k) => Math.floor((Math.min(p[k], q[k]) - GAP) / CELL)), hi = [0, 1, 2].map((k) => Math.floor((Math.max(p[k], q[k]) + GAP) / CELL)); stamp++;
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) for (const t of G.get(i + ',' + j + ',' + k) ?? []) { if (seen[t] === stamp || piece[t] === pc || find(piece[t]) === find(pc)) continue; seen[t] = stamp; const w = tri(t); if (segTri(p, q, w[0], w[1], w[2])) join(pc, piece[t]); } };
  for (let t = 0; t < n; t++) { const pc = piece[t], q = tri(t); for (let k = 0; k < 3; k++) { near(q[k], pc); const a = q[k], b = q[(k + 1) % 3], len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), steps = Math.max(1, Math.ceil(len / 2)); near([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], pc);
      for (let s = 0; s < steps; s++) { const u = s / steps, w = (s + 1) / steps; cross([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w], pc); } }
    near([(q[0][0] + q[1][0] + q[2][0]) / 3, (q[0][1] + q[1][1] + q[2][1]) / 3, (q[0][2] + q[1][2] + q[2][2]) / 3], pc); }
  // pieces that reach the ground: a vertex or an edge midpoint within GAP over the terrain, or below it
  const grounded = new Uint8Array(np);
  for (let t = 0; t < n; t++) { const q = tri(t); for (const p of [...q, [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2, (q[0][2] + q[1][2]) / 2], [(q[1][0] + q[2][0]) / 2, (q[1][1] + q[2][1]) / 2, (q[1][2] + q[2][2]) / 2], [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2, (q[0][2] + q[2][2]) / 2]]) if (p[1] <= ground(p[0] + l.x, p[2] + l.z) - l.y + GAP) { grounded[piece[t]] = 1; break; } }
  const gr = new Set(); for (let i = 0; i < np; i++) if (grounded[i]) gr.add(find(i));
  const out = new Map(); for (let t = 0; t < n; t++) { const r = find(piece[t]); if (gr.has(r)) continue; const o = out.get(r) ?? { tris: 0, lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], slots: {}, pieces: new Set(), ts: [] }; o.tris++; o.ts.push(t); o.pieces.add(piece[t]); for (const p of tri(t)) for (let k = 0; k < 3; k++) { o.lo[k] = Math.min(o.lo[k], p[k]); o.hi[k] = Math.max(o.hi[k], p[k]); } const s = m.slots[m.S[t]]; o.slots[s] = (o.slots[s] ?? 0) + 1; out.set(r, o); }
  // how far does the group hang? nearest triangle of any other piece (search 3 cells round) or the terrain, from its vertices; and the move that would seat it:
  // a thin upright plate (a relief hung off a wall) goes the shortest way to what is nearest; anything else drops straight down onto what lies below it (up to 1 m and not more than twice the gap, else it only abuts something at its side), else goes the shortest way. Overlap 2 cm.
  const down = (p, mine) => { let best = 9; const c = [Math.floor(p[0] / CELL), Math.floor(p[1] / CELL), Math.floor(p[2] / CELL)], d = [0, -1, 0];
    for (let j = 0; j >= -2; j--) for (const t of G.get(c[0] + ',' + (c[1] + j) + ',' + c[2]) ?? []) { if (mine.has(t)) continue; const w = tri(t), e1 = [w[1][0] - w[0][0], w[1][1] - w[0][1], w[1][2] - w[0][2]], e2 = [w[2][0] - w[0][0], w[2][1] - w[0][1], w[2][2] - w[0][2]], h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]; if (Math.abs(det) < 1e-9) continue;
      const f = 1 / det, s0 = [p[0] - w[0][0], p[1] - w[0][1], p[2] - w[0][2]], u = f * (s0[0] * h[0] + s0[1] * h[1] + s0[2] * h[2]); if (u < -1e-6 || u > 1 + 1e-6) continue; const q = [s0[1] * e1[2] - s0[2] * e1[1], s0[2] * e1[0] - s0[0] * e1[2], s0[0] * e1[1] - s0[1] * e1[0]], v = f * (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]); if (v < -1e-6 || u + v > 1 + 1e-6) continue; const r = f * (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]); if (r >= -1e-6 && r < best) best = r; }
    return best; };
  const hang = (o) => { const mine = new Set(o.ts), vs = new Map(); for (const t of o.ts) for (let k = 0; k < 3; k++) { const v = m.I[t * 3 + k]; if (!vs.has(v)) vs.set(v, [m.P[v * 3], m.P[v * 3 + 1], m.P[v * 3 + 2]]); }
    let pts = [...vs.values()].sort((a, b) => a[1] - b[1]); pts = pts.length > 300 ? pts.filter((_, i) => i % Math.ceil(pts.length / 300) === 0) : pts; let best = 9, slot = '', vec = null, drop = 9;
    for (const p of pts) { const gt = p[1] - (ground(p[0] + l.x, p[2] + l.z) - l.y); if (gt > -.02 && gt < best) { best = gt; slot = 'ground'; vec = [0, -gt, 0]; } if (gt > -.02) drop = Math.min(drop, gt); const dn = down(p, mine); if (dn < drop) drop = dn;
      const c = [Math.floor(p[0] / CELL), Math.floor(p[1] / CELL), Math.floor(p[2] / CELL)]; for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (let k = -3; k <= 3; k++) for (const t of G.get((c[0] + i) + ',' + (c[1] + j) + ',' + (c[2] + k)) ?? []) { if (mine.has(t)) continue; const q = tri(t), [d2, cp] = ptTriQ(p, q[0], q[1], q[2]), d = Math.sqrt(d2); if (d < best) { best = d; slot = m.slots[m.S[t]]; vec = [cp[0] - p[0], cp[1] - p[1], cp[2] - p[2]]; } } }
    const sz = o.hi.map((v, k) => v - o.lo[k]), plate = (sz[0] < .06 || sz[2] < .06) && sz[1] > .15;
    let mv = null; if (!plate && drop <= 1 && drop <= 2 * best + .1) mv = [0, -drop, 0]; else if (vec && best <= 1) mv = vec; if (mv) { const L2 = Math.hypot(...mv); if (L2 > 1e-6) mv = mv.map((v) => v * (L2 + .02) / L2); else mv = [0, -.02, 0]; }
    return [+best.toFixed(2), slot, mv, drop]; };
  return { np, groups: [...out.values()].map((o) => { const [gap, on, mv, drop] = hang(o); const cx = (o.lo[0] + o.hi[0]) / 2 + l.x, cz = (o.lo[2] + o.hi[2]) / 2 + l.z, g = ground(cx, cz) - l.y; return { x: +cx.toFixed(1), z: +cz.toFixed(1), gap, on, drop: +drop.toFixed(2), mv, verts: [...new Set(o.ts.flatMap((t) => [m.I[t * 3], m.I[t * 3 + 1], m.I[t * 3 + 2]]))], tris: o.tris, pieces: o.pieces.size, size: o.hi.map((v, k) => +(v - o.lo[k]).toFixed(2)), low: +(o.lo[1] - g).toFixed(2), high: +(o.hi[1] - g).toFixed(2), slot: Object.entries(o.slots).sort((a, b) => b[1] - a[1])[0][0], local: [+((o.lo[0] + o.hi[0]) / 2).toFixed(1), +((o.lo[2] + o.hi[2]) / 2).toFixed(1)] }; }).sort((a, b) => b.tris - a.tris) };
}
const MINGAP = +(process.env.MINGAP ?? 0), ALL = {}; let faults = 0, ctl = null;   // MINGAP=0.2: only groups that hang 20 cm or more from anything; OUT=file writes every group as JSON

// SETTLE=1: seat every floating group (hang 5 cm to 1 m, not in the known list) by the move that hang() found, in the near level, and write the .bin back. Run it after a model was built and before hero_pack.mjs; running it again changes nothing.
const SETTLE = !!process.env.SETTLE, LEVELS = SETTLE ? [0] : [+lvl];   // only the near level: the lower ones come from decimation, which splits off fragments that nobody sees from 110 m
for (const l of L) {
  const t0 = Date.now(), file = `${dir}/${l.model ?? l.slug + '.bin'}`; let moved = 0, left = 0; const out = [];
  for (const li of LEVELS) {
    let m = load(l, li); const P = process.env.PLANT && l === L[0] && li === 0; if (P) m = plant(m, l);
    const r = analyse(m, l), ok = (c) => c.slot === 'bell_bronze' || (KNOWN[l.slug] ?? []).some((k) => Math.hypot(k[0] - c.x, k[1] - c.z) < 3), bad = r.groups.filter((c) => c.gap >= MINGAP && !ok(c)); ALL[l.slug + (li ? '/' + li : '')] = r.groups.map(({ verts, ...g }) => g); if (!P && li === LEVELS[0]) faults += bad.length;
    if (SETTLE) { const buf = readFileSync(file), hd = JSON.parse(buf.toString('utf8', 12, 12 + buf.readUInt32LE(8))), lv = hd.levels[li], pos = new Int16Array(buf.buffer, buf.byteOffset + lv.pos[0], lv.pos[1] * 3);
      for (const g of bad) if (g.mv && g.gap >= .05 && g.gap <= 1) { for (const v of g.verts) for (let k = 0; k < 3; k++) pos[v * 3 + k] = Math.round((m.P[v * 3 + k] + g.mv[k]) * 100); moved++; } else left++;
      if (moved) writeFileSync(file, buf); }
    out.push(`L${li} pieces ${r.np} groups ${r.groups.length} new ${bad.length}`);
    if (!SETTLE || li === 0) { console.log(`${l.slug.padEnd(11)} ${out.at(-1)}  ${((Date.now() - t0) / 1000).toFixed(1)} s`); for (const g of bad.slice(0, +(process.env.N ?? 12))) { const { verts, ...q } = g; console.log('   FLOAT', JSON.stringify(q)); } }
    if (P) { const hit = (pt) => r.groups.some((g) => Math.hypot(g.local[0] - pt[0], g.local[1] - pt[1]) < 1.5); ctl = { floating: hit(m.planted[0]), touching: hit(m.planted[1]) }; console.log('control', JSON.stringify(ctl)); }
  }
  if (SETTLE) console.log(`${l.slug.padEnd(11)} seated ${moved}, left ${left}  ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(ALL));
if (ctl && (!ctl.floating || ctl.touching)) { console.log('CONTROL FAILED'); process.exit(2); }
console.log('new faults', faults); process.exit(faults ? 1 : 0);
