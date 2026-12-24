// Writes the street graph and the far buildings for src/core/records.ts (see there). Used by tools/pack_bins.mjs. Throws when a file holds something the layout cannot carry without loss.
const whole = (v, k, what) => { const n = Math.round(v * k); if (!Object.is(n / k, v) || Math.abs(n) > 2 ** 30) throw new Error(`${what}: ${v} is not a multiple of 1/${k}`); return n; };
function file(magic, head, columns) {
  head.n = Object.entries(columns).map(([k, v]) => [k, v.length]); let j = Buffer.from(JSON.stringify(head)); if (j.length % 4) j = Buffer.concat([j, Buffer.alloc(4 - j.length % 4, 32)]);
  const top = Buffer.alloc(8); top.write(magic); top.writeUInt32LE(j.length, 4); let at = 8 + j.length; const layout = [];
  const body = Object.entries(columns).map(([k, v]) => { layout.push([at, v.length, 4, 'u4']); at += v.length * 4; return Buffer.from(Int32Array.from(v).buffer); });
  return { raw: Buffer.concat([top, j, ...body]), layout };
}
export function graphRecords(m) {
  const c = { x: [], z: [], kind: [], a: [], b: [], inner: [], dx: [], dz: [] }, kinds = [], values = {}, ids = {}; let next = 0; // nodes are numbered as the ways first meet them: a new node is the next number, so most values are 0
  for (const [x, z, ...more] of m.nodes) { if (more.length) throw new Error('node with more than two values'); c.x.push(whole(x, 100, 'node')); c.z.push(whole(z, 100, 'node')); }
  for (const e of m.edges) {
    const keys = Object.keys(e), id = keys.join(); let k = kinds.findIndex((l) => l.join() === id); if (k < 0) k = kinds.push(keys) - 1;
    c.kind.push(k); c.a.push(next - e.a); next = Math.max(next, e.a + 1); c.b.push(next - e.b); next = Math.max(next, e.b + 1); c.inner.push(e.p.length / 2 - 2); let X = c.x[e.a], Z = c.z[e.a];
    const p = e.p.map((v) => whole(v, 100, 'way')), l = p.length; if (l < 4 || l % 2 || p[0] !== X || p[1] !== Z || p[l - 2] !== c.x[e.b] || p[l - 1] !== c.z[e.b]) throw new Error('a way does not end at its nodes');
    for (let i = 2; i < l - 2; i += 2) { c.dx.push(p[i] - X); c.dz.push(p[i + 1] - Z); X = p[i]; Z = p[i + 1]; }
    for (const key of keys) if (key !== 'a' && key !== 'b' && key !== 'p') { const t = JSON.stringify(e[key]), d = ids[key] ??= new Map(); if (!d.has(t)) { d.set(t, d.size); (values[key] ??= []).push(e[key]); } (c['v_' + key] ??= []).push(d.get(t)); }
  }
  const { nodes, edges, ...rest } = m; void nodes; void edges; return file('GRF1', { keys: Object.keys(m), kinds, values, rest }, c);
}
export function farRecords(m) {
  const c = { points: [], h: [], y: [], red: [], green: [], blue: [] }, blocks = []; for (let j = 0; j < 5; j++) c['x' + j] = [], c['z' + j] = []; // corners 1, 2, 3, 4 and the others apart: each has its own habits
  for (const [key, rows] of Object.entries(m)) {
    blocks.push([key, rows.length]);
    for (const b of rows) {
      if (!b.length) { c.points.push(-1); continue; } if (b.length < 5 || b.length % 2 === 0) throw new Error('far row with ' + b.length + ' values');
      c.points.push((b.length - 5) / 2); c.h.push(whole(b[0], 10, 'height')); c.y.push(whole(b[1], 10, 'ground')); ['red', 'green', 'blue'].forEach((k, i) => c[k].push(whole(b[2 + i], 1, k) - (i ? b[1 + i] : 0)));
      for (let w = 5; w < b.length; w++) { const j = (w - 5) >> 1, v = whole(b[w], 1, 'corner'); c[(w % 2 ? 'x' : 'z') + Math.min(j, 4)].push(v - (j === 3 ? b[w - 2] + b[w - 6] - b[w - 4] : j ? b[w - 2] : 0)); }
    }
  }
  return file('FAR1', { blocks }, c);
}
