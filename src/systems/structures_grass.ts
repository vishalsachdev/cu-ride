import type { Ctx } from '../core/types';

// Read the actual concrete faces, including the coping, the short end
// walls below each deck and the angled wings at the mouth of a culvert.
// Each upright quad has two triangles. Take its upward edge only.
export function wallFaces({p,idx}:{p:number[];idx:number[]}) {
  const segments:number[]=[];
  for (let i=0;i<idx.length;i+=3) for (let j=0;j<3;j++) {
    const a=3*idx[i+j], b=3*idx[i+(j+1)%3], c=3*idx[i+(j+2)%3];
    if (p[a]===p[b] && p[a+2]===p[b+2] && p[b+1]>p[a+1])
      segments.push(p[a],p[a+2],p[c],p[c+2]);
  }
  return segments;
}

// Keep wall ownership independent of the
// collision switch (riding on a bridge disables the collisions beneath).
const walls=new WeakMap<Ctx,Map<string,number[]>>();
export function setWalls(ctx:Ctx,key:string,lines?:number[]) {
  let map=walls.get(ctx);
  if (lines?.length) {
    if (!map) walls.set(ctx,map=new Map());
    map.set(key,lines);
  } else if (!map?.delete(key)) return;
  const version=ctx as Ctx & { gxVer?:number };
  version.gxVer=(version.gxVer??0)+1;
}

// Apply to the small moving grass grid, including segments from neighbouring
// tiles. The furthest corner is sqrt(.5) from the sample. Include the
// widest card, maximum wind bend and the extra crop row offset.
export function clearWalls(ctx:Ctx,x0:number,z0:number,size:number,kinds:Uint8Array) {
  const map=walls.get(ctx);
  if (!map) return;
  for (const lines of map.values()) for (let i=0;i<lines.length;i+=4) {
    const x=lines[i]-x0-.5,z=lines[i+1]-z0-.5,u=lines[i+2]-x0-.5,v=lines[i+3]-z0-.5;
    const dx=u-x,dz=v-z,den=dx*dx+dz*dz||1;
    const margin=.301+Math.SQRT1_2,r=margin+2.55;
    const left=Math.max(0,Math.ceil(Math.min(x,u)-r)),right=Math.min(size-1,Math.max(x,u)+r);
    if (left>right) continue;
    const top=Math.max(0,Math.ceil(Math.min(z,v)-r)),bottom=Math.min(size-1,Math.max(z,v)+r);
    for (let b=top;b<=bottom;b++) for (let a=left;a<=right;a++) {
      const j=b*size+a,k=kinds[j];
      if (!k) continue;
      const t=Math.max(0,Math.min(1,((a-x)*dx+(b-z)*dz)/den));
      const reach=margin+(k===1?.83:k===4?2.21:2.55);
      if ((a-x-t*dx)**2+(b-z-t*dz)**2<=reach*reach) kinds[j]=0;
    }
  }
}
