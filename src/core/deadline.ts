import { unpack } from './columns.ts';
/** Also bounds a stalled body reader, image decoder or worker module. */
export async function within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_,reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('Timed out after '+ms+' ms'));
    },ms);
  });
  try { return await Promise.race([run(controller.signal), expired]); }
  finally { clearTimeout(timer); }
}

/** Backstop for page asset consumers, including relative paths and packed files.
 * A caller's cancellation must win. Requests with their own retry policy (tile,
 * range and catalogue requests) keep it. Buffer ordinary static bodies once so
 * a broken stream is retryable before sharing a Response with other readers. */
/** Hook for a smaller copy of a file (src/core/phone_assets.ts sets it on a phone). Not imported here: the ground and skyline workers import this file for `within`, and a worker has no matchMedia for device.ts. */
let phoneUrl: (url: string) => string = (url) => url;
export function setUrlRewrite(rewrite: (url: string) => string) { phoneUrl = rewrite; }
/** The error screen offers a reload: nothing is asked for again behind it. A worker has no __boot. */
const over = () => !!(globalThis as any).__boot?.error;
/** Big files that the host sends as they are: tools/pack_bins.mjs keeps a packed copy beside each as <file>.pk (gzip, most of them by column: src/core/columns.ts). far.cut has one too; only its worker reads it (src/core/cut.ts). */
const PACKED = /\/(data\/(graph|heights)\.cut|(models\/(rider\/(p\/)?rider5|cars\/(bus|more)|trees\/(p\/)?trees|people\/(p\/)?people)|landmarks\/alma_(near|mid|far))\.bin)$/;
export function assetFetch(native: typeof fetch): typeof fetch {
  const plain = assetFetchPlain(native);
  // A phone asks for the smaller copy of a file (src/core/phone_assets.ts); if that is missing, for the original.
  return async (input,init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : '', small = url && init?.cache !== 'reload' ? phoneUrl(url) : url; // 'reload' = the smaller copy was damaged: the original
    if (url && (!init || init.cache === 'reload' && !/\.cut(\?|$)/.test(url)) && PACKED.test(url.split('?')[0])) { /* 'reload' = the reader could not use what came: for the city data the plain file is there; the models exist only packed */ // the packed copy, inflated and restored here; without it the file itself
      // A cut file can arrive with status 200: inflate it here, so that it is asked for once more past the stored copy.
      // A phone copy that is only there packed (the trees) comes first, then the packed original.
      for (const name of PACKED.test(small.split('?')[0]) && small !== url ? [small,url] : [url]) for (const again of [false,true]) try {
        const z = await (again ? readAll(native,name + '.pk',{cache:'reload'}) : plain(name + '.pk',init));
        if (!z.ok || !z.body) break;
        return new Response(await unpack(z.body), { status: 200 });
      } catch (e) { if (over()) throw e; /* else damaged or cut */ }
    }
    if (small === url) return plain(input,init);
    const r = await plain(small,init).catch(e => { if (over()) throw e; return null; });
    return r?.ok || over() ? r! : plain(input,init);
  };
}
/** The whole file. The limit is for a connection that stands still (15 s without a byte), not for a slow one: the trees need 21 s at 1 Mbit/s. */
async function readAll(native: typeof fetch, input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  const stop = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('No data for 15 s')),15000); };
  try {
    alive();
    const r = await native(input,{...init,signal:stop.signal});
    if (!r.ok || !r.body) return r;
    const parts: BlobPart[] = [], reader = r.body.getReader();
    for (;;) { alive(); const { done, value } = await reader.read(); if (done) break; parts.push(value as BlobPart); (globalThis as any).__boot?.alive?.(); }
    return new Response(await new Blob(parts).arrayBuffer(),r);
  } finally { clearTimeout(timer); }
}
function assetFetchPlain(native: typeof fetch): typeof fetch {
  return async (input,init) => {
    const outer = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const get = (again = false) => {
      const limit = String(input).endsWith('/venues.json') ? AbortSignal.timeout(2500) : AbortSignal.timeout(15000);
      return native(input,{...init,...(again && {cache:'reload' as const}),signal:outer ? AbortSignal.any([outer,limit]) : limit});
    };
    if (init?.cache === 'reload' && !init.signal && !init.headers && typeof input === 'string') return readAll(native,input,init);
    if (init || input instanceof Request) return get();
    // Right after a new version goes online, a file can be missing for some seconds, and a host may
    // answer with a web page. Neither is an answer: ask again, past any stored copy.
    const page = (r: Response) => (r.headers.get('content-type') ?? '').startsWith('text/html') && !/\.html?($|\?)/.test(String(input));
    async function read(again: boolean) {
      if (!String(input).endsWith('/venues.json')) return readAll(native,input,again ? {cache:'reload'} : {});
      const r = await get(again);
      if (!r.ok || !r.body || page(r)) return r;
      return new Response(await r.arrayBuffer(),r);
    }
    for (const wait of [300,1500]) {
      try {
        const r = await read(wait > 300);
        if (r.ok && !page(r)) return r;
      } catch (e) { if (over()) throw e; /* else a transient interruption, including the body */ }
      await new Promise(resolve=>setTimeout(resolve,wait));
      if (over()) throw new Error('Stopped');
    }
    const last = await read(true);
    return page(last) ? new Response(null,{status:404,statusText:'Not Found'}) : last;
  };
}

/** three's texture loader reads pictures through <img>, past assetFetch. After a failure, fetch the
 * file with its retries and hand the bytes to the same loader. */
type ImageLoad = { load(url: string, done?: (image: HTMLImageElement) => void, progress?: (e: ProgressEvent) => void, failed?: (e: unknown) => void): HTMLImageElement };
export function retryImages(loader: { prototype: ImageLoad }) {
  const load = loader.prototype.load;
  loader.prototype.load = function (url,done,progress,failed) {
    const original = url; // a phone loads the smaller copy of a picture. After a failure window.fetch asks for that copy again, or for the original when it is missing; if those bytes are damaged too, 'reload' asks for the original itself
    return load.call(this,phoneUrl(url),done,progress,error => {
      void (async () => {
        const again = async (init?: RequestInit) => {
          if (over()) throw error;
          const r = await fetch(original,init);
          if (!r.ok) throw error;
          const copy = URL.createObjectURL(await r.blob());
          return new Promise<HTMLImageElement>((shown,bad) => load.call(this,copy,shown,undefined,bad)).finally(() => URL.revokeObjectURL(copy));
        };
        return again().catch(() => again({cache:'reload'}));
      })().then(image => done?.(image),() => failed?.(error));
    });
  };
}

/** A picture as a bitmap. When it arrives damaged, the original is asked for once, past the stored copy. */
export async function loadBitmap(url: string, options: ImageBitmapOptions): Promise<ImageBitmap> {
  const get = async (init?: RequestInit) => { const r = await fetch(url,init); if (!r.ok) throw new Error('Missing picture ' + url); return createImageBitmap(await r.blob(),options); };
  return get().catch(() => get({cache:'reload'}));
}
