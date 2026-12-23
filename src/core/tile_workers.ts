/** Dedicated tile workers. A dead worker releases only its own jobs.
 * New tiles can try a fresh instance after a short cooldown. */
export function tileWorkers(make: () => Worker, ms = 10000, size = 2) {
  const workers: Worker[] = [];
  const jobs = new Map<number,{worker:Worker; finish:(value:unknown)=>void}>();
  let next = 0, closed = false;
  function retire(w:Worker) {
    const i=workers.indexOf(w);
    if (i<0) return;
    workers.splice(i,1);
    w.terminate();
    next=performance.now()+1000;
    for (const job of jobs.values()) if (job.worker===w) job.finish(null);
  }
  function fill() {
    while (!closed && workers.length<size && performance.now()>=next) {
      try {
        const w=make();
        w.onmessage=({data})=>{
          const job=jobs.get(data?.id);
          if (job?.worker===w) job.finish(data);
        };
        w.onerror=e=>{ e.preventDefault(); retire(w); };
        w.onmessageerror=()=>retire(w);
        workers.push(w);
      } catch { next=performance.now()+1000; break; }
    }
  }
  fill();
  return {
    run<T extends {id:number}>(request:T, transfer:Transferable[]=[]): Promise<any> {
      fill();
      const w=workers[request.id%workers.length];
      if (!w) return Promise.resolve(null);
      return new Promise(resolve=>{
        const timer=setTimeout(()=>retire(w),ms);
        jobs.set(request.id,{worker:w,finish(value){
          jobs.delete(request.id); clearTimeout(timer); resolve(value);
        }});
        try { w.postMessage(request,transfer); } catch { retire(w); }
      });
    },
    dispose() { closed=true; for (const w of [...workers]) retire(w); },
  };
}
