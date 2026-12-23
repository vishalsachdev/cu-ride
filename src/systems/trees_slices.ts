/** Long preparation in short pieces: the browser gets control back between them, so the start screen answers and other downloads are handled meanwhile. */
const channel = new MessageChannel(), waiting: (() => void)[] = [];
channel.port1.onmessage = () => waiting.shift()?.();
/** resolves in a later task (a message: no 4 ms clamp as with timers, and not held back in a hidden tab) */
const nextTask = () => new Promise<void>((done) => { waiting.push(done); channel.port2.postMessage(0); });

/** One line of work. `rest(what)` is called after every small step and ends the piece once it has run for `limit` ms; `longest` keeps the longest piece per kind of work, for tests. */
export function createPace(limit = 5, longest: Record<string, number> = {}) {
  let since = performance.now();
  const pace = {
    longest,
    /** after waiting for something else: a new piece begins here */
    start() { since = performance.now(); },
    async rest(what: string) {
      const ms = performance.now() - since; if (ms > (longest[what] ?? 0)) longest[what] = +ms.toFixed(1);
      if (ms >= limit) { await nextTask(); since = performance.now(); }
    },
    /** runs a job that yields after every small step */
    async run<T>(what: string, job: Generator<void, T>): Promise<T> {
      for (;;) { const step = job.next(); await pace.rest(what); if (step.done) return step.value; }
    },
  };
  return pace;
}
export type Pace = ReturnType<typeof createPace>;
