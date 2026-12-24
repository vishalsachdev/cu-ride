import type { Ctx, TileData } from '../core/types';
import { createSolids, type SolidsEx } from '../core/solids';
import type { Data } from './structures_data';
import type { Mesh, Object3D } from 'three';

// The riding surface can go under a building or a bridge. Keep the
// overhead bounds separate from the bike's ground-level obstacles.
interface Cover { x0:number; x1:number; z0:number; z1:number; y:number }
function bounds(p:ArrayLike<number>,y:number) {
  const b={x0:Infinity,x1:-Infinity,z0:Infinity,z1:-Infinity,y};
  for (let i=0;i<p.length;i+=2) {
    b.x0=Math.min(b.x0,p[i]); b.x1=Math.max(b.x1,p[i]);
    b.z0=Math.min(b.z0,p[i+1]); b.z1=Math.max(b.z1,p[i+1]);
  }
  return b;
}
const details=new WeakMap<Ctx,SolidsEx>();
export function cameraDetails(ctx:Ctx) {
  let s=details.get(ctx);
  // Smaller cells separate closely spaced porch columns.
  if (!s) {s=createSolids(3); details.set(ctx,s);}
  return s;
}

// Capture tall vertical faces before the landmark releases its vertex
// arrays. An outline alone misses recessed arches and projecting piers.
// Exclude upper storeys, treads and horizontal faces. Never change the
// riding footprint because of a decorative detail.
export function landmarkWalls(ctx:Ctx,key:string,x:number,z:number,yaw:number,
    p:ArrayLike<number>,idx:ArrayLike<number>) {
  const s=Math.sin(yaw)*.01,c=Math.cos(yaw)*.01,lines:number[]=[];
  const seen=new Set<string>();
  for (let i=0;i<idx.length;i+=3) {
    const a=idx[i]*3,b=idx[i+1]*3,d=idx[i+2]*3;
    const lo=Math.min(p[a+1],p[b+1],p[d+1]),hi=Math.max(p[a+1],p[b+1],p[d+1]);
    if (lo>190 || hi<125 || hi-lo<100) continue;
    const u=p[b]-p[a],v=p[b+2]-p[a+2],w=p[d]-p[a],q=p[d+2]-p[a+2];
    if (Math.abs(u*q-v*w)>30) continue;
    const j=u*u+v*v>w*w+q*q?b:d;
    if ((p[j]-p[a])**2+(p[j+2]-p[a+2])**2<36) continue;
    // Both triangles of a quad normally project to the same edge.
    const start=p[a]+','+p[a+2],end=p[j]+','+p[j+2];
    const edge=start<end ? start+'|'+end : end+'|'+start;
    if (seen.has(edge)) continue;
    seen.add(edge);
    lines.push(x+c*p[a]+s*p[a+2],z-s*p[a]+c*p[a+2],
               x+c*p[j]+s*p[j+2],z-s*p[j]+c*p[j+2]);
  }
  if (lines.length) cameraDetails(ctx).addSegments(key,'facade',lines);
}
export function dropLandmarkWalls(ctx:Ctx,key:string) { details.get(ctx)?.remove(key); }

export function cameraClearance(ctx:Ctx) {
  const solids=ctx.solids as SolidsEx, extra=cameraDetails(ctx);
  const covers=new Map<string,Cover[]>(), bridges:Cover[]=[];
  let data:Data|undefined;
  // Ordinary porch uprights are four vertical quads of detail trim.
  // Read the finished building batch once, never raycast a tile per frame.
  function added({child}:{child:Object3D}) {
    const g=(child as Mesh).geometry, info=g?.attributes.aI;
    if (!info || !g.attributes.aW || !g.index) return;
    const p=g.attributes.position.array, idx=g.index.array, lines:number[]=[];
    for (let i=0;i<idx.length;i+=3) {
      if (info.array[4*idx[i]+3]!==14) continue;
      const a=3*idx[i],b=3*idx[i+1],d=3*idx[i+2];
      if (Math.abs(p[a+1]-p[b+1])>.001 || Math.abs(p[d+1]-p[a+1]-2.1)>.01) continue;
      lines.push(child.position.x+p[a],child.position.z+p[a+2],child.position.x+p[b],child.position.z+p[b+2]);
    }
    if (lines.length) {
      extra.addSegments(child.uuid,'porch',lines);
      child.addEventListener('removed',()=>extra.remove(child.uuid));
    }
  }
  ctx.scene.addEventListener('childadded',added);
  function onTile(t:TileData) {
    const m=t.meta as TileData['meta'] & {ways?:{passages?:{p:number[];bottom:number}[]}};
    const list=m.ways?.passages?.map(a=>bounds(a.p,a.bottom))??[];
    for (const r of m.b) if (r.c==='roof'||r.c==='carport')
      list.push(bounds(r.p.map((v,i)=>v*.01+(i%2?t.oz:t.ox)),r.y+r.h));
    if (list.length) covers.set(t.key,list);
  }
  function covered(x:number,z:number,y:number) {
    const next=(ctx as Ctx & {structuresDbg2?:{H:{data:Data}}}).structuresDbg2?.H.data;
    if (next!==data) {
      data=next; bridges.length=0;
      for (const c of data?.cuts??[]) {
        const p:number[]=[];
        for (let i=0;i<c.x.length;i++) if (c.s[i]>=c.s0-4 && c.s[i]<=c.s1+4)
          p.push(c.x[i],c.z[i]);
        const b=bounds(p,c.deck), w=Math.max(c.l,c.r);
        b.x0-=w; b.z0-=w; b.x1+=w; b.z1+=w; bridges.push(b);
      }
    }
    function near(b:Cover) {
      return y<b.y-1 && x>b.x0-6 && x<b.x1+6 && z>b.z0-6 && z<b.z1+6;
    }
    if (bridges.some(near)) return true;
    const a=Math.floor(x/256),b=Math.floor(z/256);
    for (let i=a-1;i<=a+1;i++) for(let j=b-1;j<=b+1;j++)
      if (covers.get(i+'_'+j)?.some(near)) return true;
    return !extra.free(x,z,3.6);
  }
  function sweep(x:number,z:number,u:number,v:number,r:number,pass:number) {
    const t=solids.sweep(x,z,u,v,r,pass);
    // A projection can overlap the rider's anchor. Do not collapse the
    // whole camera arm because the start of the ray is already touching.
    const f=extra.sweep(x,z,u,v,r);
    return f===0?t:Math.min(t,f);
  }
  function clearEye(x:number,z:number) {
    return solids.free(x,z,.08) && extra.free(x,z,.08);
  }
  function resolve(p:{x:number;z:number}) {
    extra.resolve(p,.265); solids.resolve(p,.265);
  }
  // Constrain the travel from the previous *world* position too. A
  // column entering the sightline must not teleport the lens across it.
  function slide(x:number,z:number,p:{x:number;z:number},limit:number) {
    const dx=p.x-x,dz=p.z-z,l=Math.hypot(dx,dz);
    if (l>limit) {p.x=x+dx*limit/l; p.z=z+dz*limit/l;}
    // Resolve a little outside the hard limit for continued tangential motion.
    resolve(p);
    const u=p.x-x,v=p.z-z;
    const clear=(a:number,b:number)=>Math.min(
      solids.sweep(x,z,x+a,z+b,.251),extra.sweep(x,z,x+a,z+b,.251));
    const stop=clear(u,v);
    if (stop<1 && (!extra.free(x,z,.25)||!solids.free(x,z,.25))) return;
    const k=Math.min(stop<1?stop*.99:1,limit/(Math.hypot(u,v)||1));
    p.x=x+u*k; p.z=z+v*k;
    if (stop<.5) {
      // At a convex corner, the straight chord between two legal points
      // can cut the corner. Take a tangent step in the freer direction.
      const scale=Math.min(1,limit/(Math.hypot(dx,dz)||1));
      for (const angle of [.45,-.45,.9,-.9,1.35,-1.35]) {
        const c=Math.cos(angle)*scale,s=Math.sin(angle)*scale;
        const a=dx*c-dz*s,b=dz*c+dx*s;
        if (clear(a,b)===1) {p.x=x+a;p.z=z+b;break;}
      }
    }
  }
  return {covered,sweep,slide,resolve,clearEye,onTile,offTile:(t:TileData)=>covers.delete(t.key),
    dispose:()=>ctx.scene.removeEventListener('childadded',added)};
}
