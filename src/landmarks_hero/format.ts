/** Hero model file (tools/hero/kit.py export): 4096-byte header (HERO, u32 version, u32 json length, json) then level data. All numbers little endian.
 *  Per level: pos i16x3 (cm), nrm i8x4, uv i16x2 (cm), sh u8x2 (ambient shade, pane value or slot id on the far level), idx u16|u32; shadow level has pos and idx only. */
export interface LevelRec { kind: 'near' | 'mid' | 'far' | 'shadow'; tris: number; verts: number; idx32: boolean; groups: [slot: number, first: number, count: number][]; pos: [number, number]; nrm?: [number, number]; uv?: [number, number]; sh?: [number, number]; idx: [number, number] }
export interface Header { v: number; name: string; slots: string[]; bounds: number[][]; levels: LevelRec[]; unit: number; /** 1 = prepared by tools/hero/glass.mjs: slot in nrm.w, windows with rooms */ s?: number; /** slot of glass */ glass?: number }
export const HEADER_BYTES = 4096;
export function parseHeader(buf: ArrayBuffer): Header {
  const dv = new DataView(buf), magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'HERO') throw new Error('not a hero model');
  const n = dv.getUint32(8, true); return JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, n)));
}
/** byte range [start, end) of one level in the file */
export function levelBytes(l: LevelRec): [number, number] {
  const idxB = l.idx[1] * (l.idx32 ? 4 : 2), end = l.idx[0] + idxB + ((4 - (idxB % 4)) % 4);
  return [l.pos[0], end];
}

/** A damaged level must fail here, where it is fetched again, and never reach the renderer. `buf` starts at byte `base` of the model. */
export function checkIndices(buf: ArrayBuffer, base: number, l: LevelRec) {
  const at = l.idx[0] - base, idx = l.idx32 ? new Uint32Array(buf, at, l.idx[1]) : new Uint16Array(buf, at, l.idx[1]);
  for (let i = 0; i < idx.length; i++) if (idx[i] >= l.verts) throw new Error('Damaged landmark level');
}

/** Retry a cut or missing catalogue once, then let the ordinary buildings take over. */
export async function landmarkJSON(url: string) {
  const get = async (cache: RequestCache) => {
    const r = await fetch(url, { cache, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('Landmark data unavailable');
    return r.json();
  };
  return get('default').catch(() => get('reload'));
}
