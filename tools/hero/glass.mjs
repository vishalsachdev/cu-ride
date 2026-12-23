// Prepares a hero model for the runtime, called by tools/hero_pack.mjs for every .bin (the .bin itself stays as the build script wrote it):
//  1. slot number of every vertex in the unused fourth byte of its normal, so a whole level is one mesh and one draw call (src/landmarks_hero/material.ts reads the slot's values from a table);
//  2. the room behind every window, for the interior the glass shader draws. Panes in one plane that touch or stand less than 0.35 m apart are one window. On glass, which has no texture:
//       uv.x = metres from the middle of the window (right positive, seen from outside), uv.y = metres above its lower edge (both in cm, as before)
//       sh.x (0..255) = 0 skylight | 1..120 height of a window of its own, in 5 cm | 128..238 a wide or tall glass wall: storey height 2.5 + (v - 128) / 22 m, rooms 5.2 m wide | 250, 251 hall 0 or 1 ("halls")
//       sh.y (0..255) = the pane value of the window (lit when <= .34) | for glass walls: share of lit rooms (0..15) * 16 + seed (0..15)
//     The middle level takes the values of the near level, so no light changes when the levels swap.
// extras: tools/hero/extras.json { "<slug>": { "halls": [[x0, y0, z0, x1, y1, z1, storey height, tone 0 cool .. 1 warm]], "doors": [[x, z, nx, nz, width]] } }  halls in model space, doors in world metres
// node tools/hero/glass.mjs <slug> [min area]     lists the windows and glass walls of a model
import { readFileSync } from 'node:fs'; import { pathToFileURL } from 'node:url';
export const HB = 4096, ROOM_W = 5.2;
export const header = (b) => JSON.parse(b.toString('utf8', 12, 12 + b.readUInt32LE(8)));
const pad = (n) => (4 - (n % 4)) % 4;
export function readLevel(b, l) {
  const at = b.byteOffset, n = l.verts, cut = (T, o, c) => new T(b.buffer.slice(at + o, at + o + c * T.BYTES_PER_ELEMENT));
  return { pos: cut(Int16Array, l.pos[0], n * 3), nrm: l.nrm && cut(Int8Array, l.nrm[0], n * 4), uv: l.uv && cut(Int16Array, l.uv[0], n * 2), sh: l.sh && cut(Uint8Array, l.sh[0], n * 2), idx: cut(l.idx32 ? Uint32Array : Uint16Array, l.idx[0], l.idx[1]) };
}
/** glass polygons of a level: runs of triangles that share an edge with the one before */
function panes(L, groups) {
  const out = []; let cur = null;
  for (const [, first, count] of groups) for (let i = first; i < first + count; i += 3) {
    const t = [L.idx[i], L.idx[i + 1], L.idx[i + 2]];
    if (cur && i !== first && cur.t.at(-1)[0] === t[0] && t.filter((v) => cur.t.at(-1).includes(v)).length === 2) cur.t.push(t); else out.push(cur = { t: [t] });
  }
  for (const p of out) {
    const a = p.t[0], P = (v) => [L.pos[v * 3] / 100, L.pos[v * 3 + 1] / 100, L.pos[v * 3 + 2] / 100]; let n = [0, 0, 0], area = 0;
    for (const [i, j, k] of p.t) { const A = P(i), B = P(j), C = P(k), u = B.map((x, q) => x - A[q]), w = C.map((x, q) => x - A[q]), c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; n = n.map((x, q) => x + c[q]); area += Math.hypot(...c) / 2; }
    const l = Math.hypot(...n) || 1; p.n = n.map((x) => x / l); p.area = area; p.hv = L.sh[a[0] * 2 + 1]; p.flat = Math.abs(p.n[1]) > .6;
    const h = Math.hypot(p.n[0], p.n[2]) || 1; p.tx = p.n[2] / h; p.tz = -p.n[0] / h; const V = [...new Set(p.t.flat())].map(P); p.d = V.reduce((s, v) => s + (v[0] * p.n[0] + v[2] * p.n[2]) / h, 0) / V.length;
    const U = V.map((v) => v[0] * p.tx + v[2] * p.tz), Y = V.map((v) => v[1]); Object.assign(p, { u0: Math.min(...U), u1: Math.max(...U), v0: Math.min(...Y), v1: Math.max(...Y), c: [0, 1, 2].map((q) => V.reduce((s, v) => s + v[q], 0) / V.length) });
  }
  return out;
}
const place = (c) => { let h = 2166136261; for (const x of c) h = Math.imul(h ^ Math.round(x * 10), 16777619) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
/** windows: panes of one plane with gaps under 0.35 m */
function windows(ps, halls) {
  const up = ps.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, by = new Map();
  ps.forEach((p, i) => { if (p.flat) return; const k = Math.round(Math.atan2(p.n[2], p.n[0]) * 60 / Math.PI) % 120; (by.get(k) ?? by.set(k, []).get(k)).push(i); });
  for (const l of by.values()) { l.sort((a, b) => ps[a].u0 - ps[b].u0); for (let i = 0; i < l.length; i++) { const p = ps[l[i]]; for (let j = i + 1; j < l.length; j++) { const q = ps[l[j]]; if (q.u0 > p.u1 + .35) break; if (Math.abs(p.d - q.d) < .3 && q.v0 < p.v1 + .35 && p.v0 < q.v1 + .35) up[root(l[j])] = root(l[i]); } } }
  const g = new Map(); ps.forEach((p, i) => { const r = root(i); (g.get(r) ?? g.set(r, []).get(r)).push(p); });
  return [...g.values()].map((m) => {
    const u0 = Math.min(...m.map((p) => p.u0)), u1 = Math.max(...m.map((p) => p.u1)), v0 = Math.min(...m.map((p) => p.v0)), v1 = Math.max(...m.map((p) => p.v1)), A = m.reduce((s, p) => s + p.area, 0), c = [0, 1, 2].map((q) => m.reduce((s, p) => s + p.c[q] * p.area, 0) / (A || 1)), w = u1 - u0, h = v1 - v0, p0 = m[0];
    const W = { m, u0, u1, v0, v1, w, h, A, c, n: p0.n, uc: (u0 + u1) / 2, uc0: (u0 + u1) / 2, vb: v0, lit: m.filter((p) => p.hv <= 87).reduce((s, p) => s + p.area, 0) / (A || 1) }, seed = Math.abs(Math.round(c[0] * 7.3 + c[1] * 3.1 + c[2] * 11.7)) % 16;
    const hall = halls.findIndex((b) => [0, 1, 2].every((q) => c[q] > Math.min(b[q], b[q + 3]) - .8 && c[q] < Math.max(b[q], b[q + 3]) + .8));
    if (p0.flat) { W.sh = 0; W.hv = p0.hv; } else if (hall >= 0) { W.sh = 250 + hall; W.hv = p0.hv; }
    else if (w <= 4.6 && h <= 5) { W.sh = Math.max(1, Math.min(120, Math.round(h / .05))); const v = m.reduce((a, b) => (b.area > a.area ? b : a)).hv, r = place(c); W.hv = v <= 87 ? Math.floor(r * 88) : 88 + Math.floor(r * 168); } // lit or dark as built; the rest of the value is the seed of the room, and the scripts use few values, so take it from the place
    else {
      const nF = Math.max(1, Math.round(h / 4.2)), low = h < 2.6, FH = Math.max(2.6, Math.min(7.4, nF === 1 ? h + (low ? 1.3 : .35) : h / nF)), nR = Math.max(1, Math.round(w / ROOM_W));
      W.sh = 128 + Math.round((FH - 2.5) * 22); W.vb = v0 - (nF === 1 ? (low ? .9 : .05) : 0); W.uc -= nR * ROOM_W / 2; W.hv = Math.min(15, Math.round(W.lit * 15)) * 16 + seed; W.wall = true;
    }
    return W;
  });
}
/** glass that reaches down to the floor (glass doors, lobbies, shop fronts), as world entries [x, z, nx, nz, width] for "doors": nothing may be planted in front of it */
export function openGlass(b, slots, J) {
  const h = header(b), l = levelOf(h, 'near'), g = l.groups.filter((g) => slots[h.slots[g[0]]]?.glass); if (!g.length) return []; const a = (J.yaw ?? 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return windows(panes(readLevel(b, l), g), []).filter((w) => !w.m[0].flat && w.v0 < 1.1 && w.v0 > -5.5 && w.v1 > 1.6 && w.h >= 1.9 && w.w >= .7).map((w) => { const x = w.m[0].tx * w.uc0 + w.n[0] * w.m[0].d, z = w.m[0].tz * w.uc0 + w.n[2] * w.m[0].d; return [J.x + x * c + z * s, J.z - x * s + z * c, w.n[0] * c + w.n[2] * s, -w.n[0] * s + w.n[2] * c, w.w].map((v, i) => +v.toFixed(i === 2 || i === 3 ? 3 : 1)); });
}
const levelOf = (h, k) => h.levels.find((l) => l.kind === k);
export function transform(b, slots, extras = {}) {
  const h = header(b); if (h.s) return b; const isGlass = (s) => !!slots[h.slots[s]]?.glass, halls = extras.halls ?? [], body = []; let off = HB, near = null;
  const put = (T) => { const o = off, u = Buffer.from(T.buffer, T.byteOffset, T.byteLength), z = Buffer.alloc(pad(u.length)); body.push(u, z); off += u.length + z.length; return o; };
  const levels = h.levels.map((l) => {
    const L = readLevel(b, l), textured = l.kind === 'near' || l.kind === 'mid';
    if (!textured) { const r = { ...l, groups: l.kind === 'shadow' ? [[0, 0, l.idx[1]]] : l.groups }; r.pos = [put(L.pos), l.verts]; if (L.nrm) { r.nrm = [put(L.nrm), l.verts]; r.uv = [put(L.uv), l.verts]; r.sh = [put(L.sh), l.verts]; } r.idx = [put(L.idx), l.idx[1]]; return r; }
    const pos = [], nrm = [], uv = [], sh = [], idx = [], add = (v, s, U = L.uv[v * 2], V = L.uv[v * 2 + 1], a = L.sh[v * 2], q = L.sh[v * 2 + 1], n = null) => { pos.push(L.pos[v * 3], L.pos[v * 3 + 1], L.pos[v * 3 + 2]); nrm.push(...(n ?? [L.nrm[v * 4], L.nrm[v * 4 + 1], L.nrm[v * 4 + 2]]), s); uv.push(U, V); sh.push(a, q); return pos.length / 3 - 1; };
    for (const [s, first, count] of l.groups) if (!isGlass(s)) { const map = new Map(); for (let i = first; i < first + count; i++) { const v = L.idx[i]; let w = map.get(v); if (w === undefined) map.set(v, w = add(v, s)); idx.push(w); } }
    const gg = l.groups.filter((g) => isGlass(g[0])); 
    if (gg.length) {
      const ws = windows(panes(L, gg), halls); if (l.kind === 'near') near = ws;
      else if (near) for (const w of ws) { let best = null, bd = 1.2; for (const q of near) { const d = Math.hypot(q.c[0] - w.c[0], q.c[1] - w.c[1], q.c[2] - w.c[2]); if (d < bd && q.n[0] * w.n[0] + q.n[2] * w.n[2] > .8) { bd = d; best = q; } } if (best && !!best.wall === !!w.wall) Object.assign(w, { sh: best.sh, hv: best.hv, uc: best.uc, vb: best.vb }); }
      for (const w of ws) w.m.forEach((p, k) => {
        // panes of one glass wall do not lie in one perfect plane: a step of the stored normal (half a degree) per pane breaks the mirrored sky at the bars, as on a real wall
        const r = (k * 2654435761 + Math.round(p.u0 * 100) * 40503) >>> 0, a = p.t[0][0], N = [L.nrm[a * 4], L.nrm[a * 4 + 1], L.nrm[a * 4 + 2]], j = w.m.length > 1 ? (r % 3) - 1 : 0, e = w.m.length > 1 ? ((r >> 5) % 3) - 1 : 0, C = (x) => Math.max(-127, Math.min(127, Math.round(x))), T = p.flat ? N : [C(N[0] + p.tx * j), C(N[1] + e), C(N[2] + p.tz * j)], map = new Map();
        for (const t of p.t) for (const v of t) { let q = map.get(v); if (q === undefined) { const x = L.pos[v * 3] / 100, y = L.pos[v * 3 + 1] / 100, z = L.pos[v * 3 + 2] / 100; map.set(v, q = add(v, gg[0][0], p.flat ? 0 : C16((x * p.tx + z * p.tz - w.uc) * 100), p.flat ? 0 : C16((y - w.vb) * 100), w.sh, w.hv, T)); } idx.push(q); }
      });
    }
    const n = pos.length / 3, big = n > 65535, r = { ...l, verts: n, idx32: big, groups: [[0, 0, idx.length]] };
    r.pos = [put(Int16Array.from(pos)), n]; r.nrm = [put(Int8Array.from(nrm)), n]; r.uv = [put(Int16Array.from(uv)), n]; r.sh = [put(Uint8Array.from(sh)), n]; r.idx = [put(big ? Uint32Array.from(idx) : Uint16Array.from(idx)), idx.length]; r.tris = idx.length / 3; return r;
  });
  const H = Buffer.from(JSON.stringify({ ...h, s: 1, glass: h.slots.findIndex((_, i) => isGlass(i)), levels })); if (H.length > HB - 12) throw new Error('header too long');
  const head = Buffer.alloc(HB); head.write('HERO', 'latin1'); head.writeUInt32LE(1, 4); head.writeUInt32LE(H.length, 8); H.copy(head, 12); return Buffer.concat([head, ...body]);
}
const C16 = (x) => Math.max(-32768, Math.min(32767, Math.round(x)));
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const D = 'public/landmarks/hero/', slots = JSON.parse(readFileSync(D + 'slots.json')).slots, [slug, min = 12] = process.argv.slice(2), b = readFileSync(D + slug + '.bin'), h = header(b), l = levelOf(h, 'near'), ws = windows(panes(readLevel(b, l), l.groups.filter((g) => slots[h.slots[g[0]]]?.glass)), []);
  console.log(slug, 'windows', ws.length, 'walls', ws.filter((w) => w.wall).length); for (const w of ws.filter((w) => w.A >= +min).sort((a, b) => b.A - a.A).slice(0, 40)) console.log(`c ${w.c.map((x) => x.toFixed(1))} n ${w.n.map((x) => x.toFixed(2))} w ${w.w.toFixed(1)} h ${w.h.toFixed(1)} y0 ${w.v0.toFixed(2)} lit ${w.lit.toFixed(2)} panes ${w.m.length} sh ${w.sh}`);
}
