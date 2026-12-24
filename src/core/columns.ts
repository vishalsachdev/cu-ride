/** Restores the files that tools/pack_bins.mjs packs by column. Nothing is lost: the bytes that come out are the bytes that went in.
 *  A packed file (<name>.pk) is gzip( 'CLM1', u32 length, u32 check, u32 n, JSON header of n bytes, planes ). The header lists columns
 *  [offset, count, step in bytes, type, bytes kept per value, predictor, lag or width; without a predictor: a factor]. A column is stored as the difference to what its neighbours predict,
 *  all low bytes first, then all second bytes: gzip finds far more in that than in the values as they stand.
 *  `length` and `check` belong to the restored bytes, so a wrong restore ends as an error (the caller then takes the original file) and is never drawn. */
const MAGIC = 0x314d4c43; // 'CLM1'
export type Column = [at: number, count: number, step: number, type: 'u1' | 'u2' | 'u4' | 'c4', bytes: number, predictor: 0 | 1 | 2, lag: number];
/** Gives the thread back after some milliseconds of work, so a restore never holds a frame. A message comes at once; setTimeout would wait 4 ms each time. */
export function slices(ms = 5) {
  let t = performance.now();
  return async () => {
    if (performance.now() - t < ms) return;
    await new Promise<void>((go) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); go(); }; c.port2.postMessage(0); });
    t = performance.now();
  };
}
const CHUNK = 32768;
export async function checkOf(bytes: Uint8Array, rest: () => Promise<void> = async () => {}): Promise<number> {
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length >> 2); let h = 0x811c9dc5 ^ bytes.length;
  for (let i = 0; i < words.length;) { for (const end = Math.min(words.length, i + CHUNK * 4); i < end; i++) { h = Math.imul(h ^ words[i], 16777619); h ^= h >>> 15; } await rest(); }
  for (let i = words.length * 4; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619);
  return h >>> 0;
}
export const isPacked = (buf: ArrayBuffer) => buf.byteLength > 16 && new Uint32Array(buf, 0, 1)[0] === MAGIC;
/** The original bytes; a buffer that is not packed by column comes back as it is. */
export async function restore(buf: ArrayBuffer): Promise<ArrayBuffer> {
  if (!isPacked(buf)) return buf;
  const [, length, check, n] = new Uint32Array(buf, 0, 4), src = new Uint8Array(buf), out = new Uint8Array(length), rest = slices();
  const columns = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 16, n))) as Column[]; let o = 16 + n;
  for (const [at, count, step, type, bytes, predictor, lag] of columns) {
    const size = type === 'u1' ? 1 : type === 'u2' ? 2 : 4, p0 = o, p1 = o + count, p2 = p1 + count, p3 = p2 + count; o += count * bytes;
    if (o > src.length || at + (count - 1) * step + size > length) throw new Error('Packed file is damaged');
    if (type === 'u1' && !predictor && step === 1 && lag < 2) { out.set(src.subarray(p0, o), at); continue; }
    // the values before this one: enough for the lag, or one row of the grid
    const keep = predictor ? new Int32Array(count) : null, cm = type === 'c4' ? new Float32Array(1) : null, cb = cm && new Uint8Array(cm.buffer);
    for (let i = 0; i < count;) {
      const from = i, end = Math.min(count, i + CHUNK);
      for (; i < end; i++) {
        let v = src[p0 + i]; if (bytes > 1) v |= src[p1 + i] << 8; if (bytes > 2) v |= src[p2 + i] << 16; if (bytes > 3) v |= src[p3 + i] << 24;
        if (keep) {
          v = (v >>> 1) ^ -(v & 1);
          if (predictor === 1) v += i >= lag ? keep[i - lag] : 0;
          else { const x = i % lag; v += i < lag ? (x ? keep[i - 1] : 0) : x ? keep[i - 1] + keep[i - lag] - keep[i - lag - 1] : keep[i - lag]; }
          keep[i] = v;
        } else if (lag > 1) v *= lag;
        const q = at + i * step;
        if (cm) { cm[0] = v / 100; out[q] = cb![0]; out[q + 1] = cb![1]; out[q + 2] = cb![2]; out[q + 3] = cb![3]; }
        else { out[q] = v; if (size > 1) out[q + 1] = v >> 8; if (size > 2) { out[q + 2] = v >> 16; out[q + 3] = v >> 24; } }
      }
      if (i > from) await rest();
    }
  }
  if (o !== src.length || await checkOf(out, rest) !== check) throw new Error('Packed file was not restored correctly');
  return out.buffer;
}
/** Reads the body of a packed file. */
export async function unpack(body: ReadableStream): Promise<ArrayBuffer> {
  return restore(await new Response(body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
