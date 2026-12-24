// Packs a file by column for src/core/columns.ts (see there). Used by tools/pack_bins.mjs.
import { gzipSync } from 'node:zlib'; import { checkOf } from '../src/core/columns.ts';
const SIZE = { u1: 1, u2: 2, u4: 4, c4: 4 };
/** values of one column as 32 bit integers; c4 = a float32 that holds a whole number of centimetres, undefined when one does not */
function read(raw, at, count, step, type) {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.length), v = new Int32Array(count);
  for (let i = 0; i < count; i++) { const q = at + i * step; v[i] = type === 'u1' ? raw[q] : type === 'u2' ? dv.getUint16(q, true) : type === 'u4' ? dv.getInt32(q, true) : Math.round(dv.getFloat32(q, true) * 100); if (type === 'c4' && (!Object.is(Math.fround(v[i] / 100), dv.getFloat32(q, true)))) return; }
  return v;
}
function plan(v, type, predictor, lag) {
  const bits = type === 'c4' ? 32 : SIZE[type] * 8, r = new Uint32Array(v.length); let top = 0;
  for (let i = 0; i < v.length; i++) {
    if (!predictor) { if (lag > 1 && v[i] % lag) return; r[i] = lag > 1 ? v[i] / lag : v[i]; } else {
      const x = i % lag, p = predictor === 1 ? (i >= lag ? v[i - lag] : 0) : i < lag ? (x ? v[i - 1] : 0) : x ? v[i - 1] + v[i - lag] - v[i - lag - 1] : v[i - lag];
      const d = ((v[i] - p) << (32 - bits)) >> (32 - bits); r[i] = (d << 1) ^ (d >> 31);
    }
    top |= r[i];
  }
  const bytes = !(top >>> 8) ? 1 : !(top >>> 16) ? 2 : !(top >>> 24) ? 3 : 4, out = Buffer.alloc(v.length * bytes);
  for (let b = 0; b < bytes; b++) for (let i = 0; i < v.length; i++) out[b * v.length + i] = r[i] >>> (8 * b);
  return { predictor, lag, bytes, out, size: gzipSync(out, { level: 6 }).length };
}
/** `layout`: [offset, count, step, type, [predictor, lag][]?] per column. Without a list of predictors, plain and difference are tried. Bytes that no column names are kept as they are. */
export async function packColumns(raw, layout) {
  const seen = new Uint8Array(raw.length), columns = [], planes = [];
  const add = (at, count, step, type, tries = [[0, 0], [1, 1]]) => {
    if (!count) return; const v = read(raw, at, count, step, type); if (!v) throw new Error('not whole centimetres');
    let best; for (const [p, lag] of tries) { const t = plan(v, type, p, lag); if (!t) continue; if (!best || t.size < best.size) best = t; }
    columns.push([at, count, step, type, best.bytes, best.predictor, best.lag]); planes.push(best.out);
    for (let i = 0; i < count; i++) seen.fill(1, at + i * step, at + i * step + SIZE[type]);
  };
  for (const c of layout) add(...c);
  for (let i = 0; i < raw.length;) { if (seen[i]) { i++; continue; } let e = i; while (e < raw.length && !seen[e]) e++; add(i, e - i, 1, 'u1', [[0, 0]]); i = e; }
  let head = JSON.stringify(columns); while (head.length % 4) head += ' ';
  const fixed = Buffer.alloc(16), copy = new Uint8Array(raw); fixed.write('CLM1'); fixed.writeUInt32LE(raw.length, 4); fixed.writeUInt32LE(await checkOf(copy), 8); fixed.writeUInt32LE(head.length, 12);
  return Buffer.concat([fixed, Buffer.from(head), ...planes]);
}
