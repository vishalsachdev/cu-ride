import type { LevelRec } from './format';
/**
 * Byte layout of a packed hero level before gzip (tools/hero_pack.mjs encodes, the loader decodes), same size and place as the plain level.
 * Positions and uv: per component, the difference to the vertex before (16 bit, wraps), low bytes of all vertices, then high bytes. Normals and shades: one plane per byte of a vertex.
 * Indices: difference to the index before, zigzag, one plane per byte. Models are made of unwelded faces, so neighbours are close and the indices run in steps of one: gzip then
 * finds what the plain layout hides (near level of Altgeld 2.6 MB -> 0.9 MB, exactly the same numbers after decoding).
 * Plain functions with erasable types only: node reads this file as it is (tools/hero_pack.mjs checks every level with it).
 * The work is cut into slices of 16384 values (`slices`): the loader gives the main thread back between slices, so a phone does not stall for 100 ms on a big level.
 */
interface Part { at: number; n: number; comps: number; width: 1 | 2 | 4; delta: boolean }
const parts = (r: LevelRec): Part[] => {
  const v = r.verts, p: Part[] = [{ at: r.pos[0], n: v, comps: 3, width: 2, delta: true }];
  if (r.nrm) p.push({ at: r.nrm[0], n: v, comps: 4, width: 1, delta: false }, { at: r.uv![0], n: v, comps: 2, width: 2, delta: true }, { at: r.sh![0], n: v, comps: 2, width: 1, delta: false });
  p.push({ at: r.idx[0], n: r.idx[1], comps: 1, width: r.idx32 ? 4 : 2, delta: true });
  return p;
};
/** Encodes (dir 1) or decodes (dir -1) a level in place; `buf` holds the bytes from `base` (the level's first byte in the model file). Yields after every slice of work. */
export function* slices(buf: Uint8Array, base: number, r: LevelRec, dir: 1 | -1): Generator<void> {
  for (const q of parts(r)) {
    const o = q.at - base, size = q.n * q.comps * q.width, src = buf.slice(o, o + size), { n, comps, width } = q;
    for (let k = 0; k < comps; k++) {
      let prev = 0;
      const bits = width * 8, mask = width === 4 ? 0xffffffff : (1 << bits) - 1; // arithmetic below stays in 32 bits
      for (let i = 0; i < n; i++) {
        if ((i & 16383) === 16383) yield;
        const a = o + k * width * n + i; // plane position of vertex i
        if (dir === 1) {
          const e = (i * comps + k) * width; let v = src[e]; if (width > 1) v |= src[e + 1] << 8; if (width > 2) v |= (src[e + 2] << 16) | (src[e + 3] << 24);
          let d = v;
          if (q.delta) { d = (v - prev) & mask; prev = v & mask; if (comps === 1) { const s = width === 4 ? d | 0 : (d << 16) >> 16; d = (width === 4 ? (s << 1) ^ (s >> 31) : ((s << 1) ^ (s >> 15)) & 0xffff) >>> 0; } }
          for (let b = 0; b < width; b++) buf[a + b * n] = (d >>> (8 * b)) & 255;
        } else {
          let d = 0; for (let b = 0; b < width; b++) d |= src[a - o + b * n] << (8 * b);
          d >>>= 0;
          let v = d;
          if (q.delta) { if (comps === 1) d = ((d >>> 1) ^ -(d & 1)) >>> 0; v = (prev + d) & mask; prev = v; }
          const e = o + (i * comps + k) * width; buf[e] = v & 255; if (width > 1) buf[e + 1] = (v >>> 8) & 255; if (width > 2) { buf[e + 2] = (v >>> 16) & 255; buf[e + 3] = (v >>> 24) & 255; }
        }
      }
    }
  }
}
/** The same work in one go (tools). */
export function reshuffle(buf: Uint8Array, base: number, r: LevelRec, dir: 1 | -1): void { for (const _ of slices(buf, base, r, dir)) void _; }
