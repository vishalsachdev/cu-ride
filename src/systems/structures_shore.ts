import type { TileData } from '../core/types';
import type { Prepared } from './structures_prepare';
import type { Heights } from './structures_data';
import { pool } from './structures_ground';

const SIZE = 25600;
const key = (u:number, v:number) => u*65536+v;

/** The land clipper can round the two banks a centimetre away from the
 * water outline. banks() needs identical corners to build the upright face.
 * Move only interior water vertices, never the path or a tile boundary. */
export function meetShore({heights:p,lay,idx}: Prepared) {
  const land = new Set<number>();
  for (const i of idx) land.add(key(p[3*i],p[3*i+2]));
  for (let i=0; i<lay.length; i++) {
    const j=3*i, u=p[j], v=p[j+2];
    if (lay[i]!==11 || !u || !v || u===SIZE || v===SIZE || land.has(key(u,v))) continue;
    for (const d of [-1,1]) {
      if (land.has(key(u+d,v))) { p[j]+=d; break; }
      if (land.has(key(u,v+d))) { p[j+2]+=d; break; }
    }
  }
}

// The 4 cm lip in prepare() depends on a water vertex being present
// locally. At the boundary use the same world-space pool on either side.
export function borderLip(t:TileData,{heights:p,lay}:Prepared) {
  for (let i=0; i<t.gl.length; i++) {
    const j=3*i, u=p[j], v=p[j+2];
    if (lay[i]<4 || lay[i]===11 || (u%SIZE && v%SIZE)) continue;
    const x=t.ox+u/100,z=t.oz+v/100,w=pool(x,z);
    if (!w || Math.abs(w.y-t.meta.base-p[j+1]/100)>.041) continue;
    p[j+1]=Math.max(p[j+1],(w.y-t.meta.base)*100+4);
  }
}

/** A landing just outside one tile can bisect an edge in the other tile
 * only. Keep added boundary points on the common original edge. */
export function meetBorder(t:TileData, {heights:p,lay,originalY}:Prepared, H:Heights) {
  if (lay.length===originalY.length) return;
  const mids=new Map<number,number[]>();
  for (let i=originalY.length; i<lay.length; i++) {
    const j=3*i, u=p[j], v=p[j+2];
    if ((u%SIZE && v%SIZE) || H.cutCover(t.ox+u/100,t.oz+v/100)) continue;
    const k=key(u,v);
    if (!mids.has(k)) mids.set(k,[]);
    mids.get(k)!.push(i);
  }
  if (!mids.size) return;
  const seen = new Set<number>();
  function fit(a:number,b:number) {
    const x=Math.round((p[3*a]+p[3*b])/2),z=Math.round((p[3*a+2]+p[3*b+2])/2);
    for (const i of mids.get(key(x,z))??[]) {
      if (seen.has(i) || lay[i]!==lay[a]) continue;
      seen.add(i);
      p[3*i+1]=(p[3*a+1]+p[3*b+1])/2;
      fit(a,i); fit(i,b);
    }
  }
  const ix=t.gi;
  for (let i=0; i<ix.length; i+=3) for (let j=0;j<3;j++) {
    const a=ix[i+j], b=ix[i+(j+1)%3];
    if ((p[3*a]===p[3*b] && !(p[3*a]%SIZE)) || (p[3*a+2]===p[3*b+2] && !(p[3*a+2]%SIZE))) fit(a,b);
  }
}

// The renderer skips interior kerb walls in the distance. After refinement
// its original index cutoff would also hide parts of the new surface.
// Keep boundary walls at both distances and leave the source tile intact.
export function groundOrder({heights:p,idx}:Prepared) {
  const order=idx.slice();
  let flat=0, tail=idx.length;
  for(let i=0;i<idx.length;i+=3) {
    const a=3*idx[i], b=3*idx[i+1], c=3*idx[i+2];
    const upright=(p[b]-p[a])*(p[c+2]-p[a+2])===(p[b+2]-p[a+2])*(p[c]-p[a]);
    const skip=upright && p[a]%SIZE && p[a+2]%SIZE && p[b]%SIZE && p[b+2]%SIZE && p[c]%SIZE && p[c+2]%SIZE;
    const j=skip ? (tail-=3) : flat;
    if(!skip) flat+=3;
    order[j]=idx[i]; order[j+1]=idx[i+1]; order[j+2]=idx[i+2];
  }
  return {order,flat};
}
