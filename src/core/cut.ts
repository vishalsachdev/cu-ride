/** Reader for the .cut container: gzip( u32 headerLength, JSON {a:{name:[dtype,offset,count]},m:meta}, payload ). */
const TY: Record<string, any> = { u1: Uint8Array, u2: Uint16Array, u4: Uint32Array, i2: Int16Array, i4: Int32Array, f4: Float32Array };
// Several systems consume the same graph response. Once any decoder detects
// a cut body, bypass the short-lived shared response for all subsequent reads.
let refreshGraph = false;
export async function readCut(url: string, signal?: AbortSignal) {
  const graph = url.endsWith('/graph.cut');
  const fresh = graph && refreshGraph;
  try { return await decode(url, fresh, signal); }
  catch (error) {
    if (!graph || fresh) throw error;
    refreshGraph = true;
    return decode(url, true);
  }
}
async function decode(url: string, fresh: boolean, signal?: AbortSignal): Promise<{ meta: any; arrays: Record<string, any> }> {
  const tile = url.includes('/data/t/');
  const r = await (tile || fresh || signal ? fetch(url, { signal: signal ?? AbortSignal.timeout(12000), cache: fresh ? 'reload' : 'default' }) : fetch(url)); if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`);
  let buf = await r.arrayBuffer(); const h = new Uint8Array(buf, 0, 2);
  if (h[0] === 0x1f && h[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new Uint32Array(buf, 0, 1)[0], j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), o = 4 + n, arrays: Record<string, any> = {};
  for (const [k, [t, off, c]] of Object.entries(j.a) as any) arrays[k] = new TY[t](buf, o + off, c);
  return { meta: j.m, arrays };
}
