import { surfaces, closeGaps, joinSteps } from './structures_steps';
import type { TileData } from '../core/types';
import { Heights } from './structures_data';
import { pool, refineLandings } from './structures_ground';
import { sideHeight, splitGround } from './structures_split';

export interface GroundJob {
  tile: Pick<TileData,'ox'|'oz'> & {base:number};
  pos: Uint16Array; lay: Uint8Array; idx: Uint16Array|Uint32Array;
}
export interface Prepared {
  heights: Float32Array; lay: Uint8Array; idx: Uint16Array|Uint32Array;
  originalY: Uint16Array; hold?: Uint8Array; wet: Uint32Array;
}

/** Shared by the worker and the synchronous fallback. Input is copied before
 * ground.ts lowers access ramps, which are reconciled at installation. */
export function prepare(job: GroundJob, H: Heights, low: Set<number>, kerbHeight: number): Prepared {
  const t=job.tile;
  const ground=closeGaps(job,low);
  const src=refineLandings(t,ground,H);
  const cuts=H.data.cuts.filter(c=>{
    if (c.sl) return false;
    const m=Math.max(c.l,c.r)+4;
    return c.x.some((x,i)=>x>t.ox-m && x<t.ox+256+m && c.z[i]>t.oz-m && c.z[i]<t.oz+256+m);
  });
  const split=cuts.length?splitGround(src,t.ox,t.oz,cuts):null;
  const {pos,lay}=split??src;
  let idx=joinSteps(split??src,low);
  if (ground.skirts.length) {
    const all=new (idx instanceof Uint32Array || pos.length/3>65535 ? Uint32Array : Uint16Array)(idx.length+ground.skirts.length);
    all.set(idx); all.set(ground.skirts,idx.length); idx=all;
  }
  const heights=new Float32Array(pos), originalY=new Uint16Array(job.lay.length);
  let hold: Uint8Array | undefined;
  const water=new Map<number,number>();
  for (let i=0;i<lay.length;i++) {
    const u=pos[3*i],v=pos[3*i+2],x=t.ox+u/100,z=t.oz+v/100;
    if (i<originalY.length) originalY[i]=pos[3*i+1];
    if (lay[i]===11) {
      const w=pool(x,z);
      if (w) { heights[3*i+1]=(w.y-t.base)*100; water.set(u*65536+v,heights[3*i+1]); }
      continue;
    }
    if (!H.touches(x,z)) continue;
    const kerb=low.has(lay[i])?0:kerbHeight, y=t.base+pos[3*i+1]/100-kerb;
    const h=split?.side[i]?sideHeight(H,split.sides[split.side[i]-1],x,z,y):H.fix(x,z,y);
    heights[3*i+1]=(h+kerb*(1-H.holdW)-t.base)*100;
    // A late ramp can only lower the part of the kerb still standing.
    if (kerb && H.holdW>0 && i<originalY.length) {
      hold ??= new Uint8Array(originalY.length);
      hold[i]=Math.ceil(255*H.holdW);
    }
  }
  // The shoreline shares x,z with the last ring of water. Even when the
  // bare-earth return was in the stream, terminate the bank above its pool.
  if (water.size) for (let i=0;i<lay.length;i++) if (lay[i]!==11) {
    const level=water.get(pos[3*i]*65536+pos[3*i+2]);
    if (level!==undefined) heights[3*i+1]=Math.max(heights[3*i+1],level+4);
  }
  return {heights,lay,idx,originalY,wet:Uint32Array.from(ground.wet),...(hold && {hold})};
}
