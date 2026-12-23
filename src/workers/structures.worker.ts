import { Heights, type Data } from '../systems/structures_data';
import { prepare, type GroundJob } from '../systems/structures_prepare';

let H: Heights, low: Set<number>, kerb: number;
type Request = { data: Data; low:number[]; kerb:number } | { id:number; job:GroundJob };
self.onmessage = (e:MessageEvent<Request>) => {
  const req=e.data;
  if ('data' in req) {
    H=new Heights(req.data); low=new Set(req.low); kerb=req.kerb;
    return;
  }
  const result=prepare(req.job,H,low,kerb);
  // A .cut file can back multiple typed views with one buffer. Transfer it once.
  const buffers=[...new Set(Object.values(result).map(a=>a.buffer as ArrayBuffer))];
  self.postMessage({id:req.id,result},{transfer:buffers});
};
