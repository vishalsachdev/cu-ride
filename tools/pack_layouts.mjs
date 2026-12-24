// Where the columns of each packed file are (tools/pack_bins.mjs): [offset, count, step, type, tries?] with one entry per component. A wrong layout costs bytes, never correctness.
import { readFileSync } from 'node:fs';
const json = (f) => JSON.parse(readFileSync(f, 'utf8')), INDEX = [[0, 0], [1, 1], [1, 2], [1, 3]], TEN = [[0, 0], [1, 1], [0, 10]];
/** n rows of k components */
const rows = (at, n, k, type, step = k * (type === 'u1' ? 1 : type === 'u2' ? 2 : 4)) => Array.from({ length: k }, (_, i) => [at + i * (type === 'u1' ? 1 : type === 'u2' ? 2 : 4), n, step, type]);
/** The trees for a phone: height and crown radius to 10 cm (0.6 % of a tree, less than a pixel). Place, species and flags stay. A value goes to the other side when the nearest one would cross a limit by which src/systems/trees.ts loadTrees draws the kind of a tree. */
export function coarseTrees(raw) {
  const out = Buffer.from(raw), n = raw.readUInt32LE(0), H = 4 + 8 * n, R = H + 2 * n, near = (v) => { const a = Math.round(v / 10) * 10; return [a, a > v ? a - 10 : a + 10]; };
  for (let i = 0; i < n; i++) {
    const h = raw.readUInt16LE(H + 2 * i), r = raw.readUInt16LE(R + 2 * i), kind = treeLimits(h, r), hit = near(h).flatMap((a) => near(r).map((b) => [a, b])).find(([a, b]) => a > 0 && b >= 0 && treeLimits(a, b) === kind) ?? [h, r];
    out.writeUInt16LE(hit[0], H + 2 * i); out.writeUInt16LE(hit[1], R + 2 * i);
  }
  return out;
}
export const treeLimits = (hcm, rcm) => { const h = hcm / 100, r = rcm / 100, q = r / Math.max(1, h); return [h < 2.5, h < 8, h > 8, q < .2, q > .49, q > .45, r / h < .22, r > 0].map(Number).join(''); };
function trees(raw) { const n = raw.readUInt32LE(0); let o = 4; return [[o, n, 4, 'c4'], [o += 4 * n, n, 4, 'c4'], [o += 4 * n, n, 2, 'u2', TEN], [o += 2 * n, n, 2, 'u2', TEN], [o += 2 * n, n, 1, 'u1'], [o + n, n, 1, 'u1']]; }
function alma(raw) { const nv = raw.readUInt32LE(0), ni = raw.readUInt32LE(4); let o = 8; const l = rows(o, nv, 3, 'u2'); o += nv * 6; l.push(...rows(o, nv, 3, 'u1')); o += nv * 3; l.push(...rows(o, nv, 3, 'u1')); o += nv * 3; o += o % 2; l.push(...rows(o, nv, 2, 'u2')); return [...l, [o + nv * 4, ni, 2, 'u2', INDEX]]; }
function people(raw, file) {
  const l = [], seen = new Set(); for (const a of json(file.replace(/bin$/, 'json')).arch) for (const d of a.lods) { if (seen.has(d.vo)) continue; seen.add(d.vo);
    l.push(...rows(d.vo, d.v, 4, 'u2', 28), ...rows(d.vo + 8, d.v, 16, 'u1', 28), ...rows(d.vo + 24, d.v, 2, 'u2', 28), [d.io, d.t * 3, 2, 'u2', INDEX]); }
  return l;
}
function rider(raw, file) {
  const l = []; for (const b of Object.values(json(file.replace(/bin$/, 'json')).blocks)) { const L = b.layout, n = b.v;
    l.push([L.i, b.ind, 2, 'u2', INDEX], ...rows(L.p, n, 3, 'u2'), ...rows(L.g, n, 3, 'u2'), ...rows(L.n, n, 3, 'u1'), ...rows(L.c, n, 3, 'u1'), ...rows(L.b, n, 4, 'u1'), ...rows(L.w, n, 4, 'u1'), ...rows(L.d, n, 1, 'u1'), ...rows(L.r, n, 1, 'u1'), ...rows(L.uv, n, 2, 'u2'));
    for (let k = 0; k < b.morph; k++) l.push(...rows(L.mp + k * n * 6, n, 3, 'u2'), ...rows(L.mn + k * n * 3, n, 3, 'u1')); }
  return l;
}
/** more.bin after its deflate: u32 n, JSON, then meshes of i2 positions, i1 normals, u1 material, u1 shade and u2 indices */
export function cars(raw) {
  const n = raw.readUInt32LE(0), h = JSON.parse(raw.subarray(4, 4 + n)), l = [];
  for (const m of [...h.types.flatMap((t) => [...t.lods, t.lamps, t.glass]), ...Object.values(h.wheels), ...Object.values(h.extra)]) { if (!m) continue; const o = 4 + n + m.o; let p = o + m.n * 9; p += p % 2; l.push(...rows(o, m.n, 3, 'u2'), ...rows(o + m.n * 6, m.n, 3, 'u1'), [p, m.n, 1, 'u1'], [p + m.n, m.n, 1, 'u1']); p += 2 * m.n; p += p % 2; l.push([p, m.nt * 3, 2, 'u2', INDEX]); }
  return l;
}
export const layoutOf = (file) => /trees\.bin$/.test(file) ? trees : /alma_\w+\.bin$/.test(file) ? alma : /people\.bin$/.test(file) ? people : /rider5\.bin$/.test(file) ? rider : null;
/** heights.cut without its gzip: u32 n, JSON, one grid of u2 */
export function heights(raw) { const n = raw.readUInt32LE(0), { a, m } = JSON.parse(raw.subarray(4, 4 + n)), [type, at, count] = a.h; if (type !== 'u2' || count !== m.w * m.h || Object.keys(a).length !== 1) throw new Error('heights.cut has another layout'); return [[4 + n + at, count, 2, 'u2', [[2, m.w]]]]; }
