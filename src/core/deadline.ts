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
export function assetFetch(native: typeof fetch): typeof fetch {
  return async (input,init) => {
    const outer = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const get = (again = false) => {
      const limit = String(input).endsWith('/venues.json') ? AbortSignal.timeout(2500) : AbortSignal.timeout(15000);
      return native(input,{...init,...(again && {cache:'reload' as const}),signal:outer ? AbortSignal.any([outer,limit]) : limit});
    };
    if (init || input instanceof Request) return get();
    // Right after a new version goes online, a file can be missing for some seconds, and a host may
    // answer with a web page. Neither is an answer: ask again, past any stored copy.
    const page = (r: Response) => (r.headers.get('content-type') ?? '').startsWith('text/html') && !/\.html?($|\?)/.test(String(input));
    async function read(again: boolean) {
      const r = await get(again);
      if (!r.ok || !r.body || page(r)) return r;
      return new Response(await r.arrayBuffer(),r);
    }
    for (const wait of [300,1500]) {
      try {
        const r = await read(wait > 300);
        if (r.ok && !page(r)) return r;
      } catch { /* transient interruption, including the body */ }
      await new Promise(resolve=>setTimeout(resolve,wait));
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
    return load.call(this,url,done,progress,error => {
      void (async () => {
        const r = await fetch(url);
        if (!r.ok) throw error;
        const copy = URL.createObjectURL(await r.blob()), free = () => URL.revokeObjectURL(copy);
        load.call(this,copy,image => { free(); done?.(image); },undefined,e => { free(); failed?.(e); });
      })().catch(() => failed?.(error));
    });
  };
}
