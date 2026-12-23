/** Reader for the .cut container: gzip( u32 headerLength, JSON {a:{name:[dtype,offset,count]},m:meta}, payload ). */
const TY: Record<string, any> = { u1: Uint8Array, u2: Uint16Array, u4: Uint32Array, i2: Int16Array, i4: Int32Array, f4: Float32Array };
// Share the decode, including a single retry. Never pin a rejected promise or
// let a later request consume the same broken body from the startup fetch cache.
const graphs = new Map<string, ReturnType<typeof decode>>();
const damaged = new Set<string>();
export function readCut(url: string, signal?: AbortSignal) {
  if (!url.endsWith('/graph.cut')) return decode(url, false, signal);
  if (signal?.aborted) return Promise.reject(signal.reason);
  let job = graphs.get(url);
  if (!job) {
    const fresh = damaged.has(url);
    job = decode(url, fresh).catch(error => {
      if (fresh) throw error;
      damaged.add(url);
      return decode(url, true);
    });
    graphs.set(url, job);
    job.catch(() => graphs.delete(url));
  }
  // Cancellation belongs to the caller, never to the other readers.
  if (!signal) return job;
  return new Promise<Awaited<typeof job>>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once:true});
    job.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
async function decode(url: string, fresh: boolean, signal?: AbortSignal): Promise<{ meta: any; arrays: Record<string, any> }> {
  const tile = url.includes('/data/t/');
  const r = await (tile || fresh || signal ? fetch(url, { signal: signal ?? AbortSignal.timeout(12000), cache: fresh ? 'reload' : 'default' }) : fetch(url)); if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`);
  let buf = await r.arrayBuffer(); const h = new Uint8Array(buf, 0, 2);
  if (h[0] === 0x1f && h[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new Uint32Array(buf, 0, 1)[0], j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), o = 4 + n, arrays: Record<string, any> = {};
  for (const [k, [t, off, c]] of Object.entries(j.a) as any) arrays[k] = new TY[t](buf, o + off, c);
  if (url.endsWith('/graph.cut') && (!Array.isArray(j.m?.nodes) || !Array.isArray(j.m?.edges)))
    throw new Error('Invalid street graph');
  return { meta: j.m, arrays };
}

// One coarse index for buildings, street furniture and parking. Store references
// in source order, not copies of every coordinate per consumer. A way's box
// includes even long segments with neither endpoint inside the requested tile.
export interface Way { p: number[]; h: string; n?: string; w?: number }
const tileIndex = new WeakMap<Way[], Map<string, Way[]>>();
export const WAY_TILE = 256;
export function waysByTile(edges: Way[]) {
  const hit = tileIndex.get(edges);
  if (hit) return hit;
  const bins = new Map<string, Way[]>(), margin = 100; // longest query (wall orientation)
  for (const e of edges) {
    const p = e.p;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < p.length; k += 2) {
      x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]);
      z0 = Math.min(z0, p[k+1]); z1 = Math.max(z1, p[k+1]);
    }
    for (let a = Math.floor((x0-margin)/WAY_TILE); a <= Math.floor((x1+margin)/WAY_TILE); a++)
      for (let b = Math.floor((z0-margin)/WAY_TILE); b <= Math.floor((z1+margin)/WAY_TILE); b++) {
        const key = a + '_' + b;
        let list = bins.get(key);
        if (!list) bins.set(key, list = []);
        list.push(e);
      }
  }
  tileIndex.set(edges, bins);
  return bins;
}
