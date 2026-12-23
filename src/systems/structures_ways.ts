import { ShapeUtils, Vector2 } from 'three';
import { box, type MeshAcc } from './structures_geo';
import type { TileMeta } from '../core/types';

interface Passage { i:number; p:number[]; bottom:number; top:number }
interface Extras {
  passages?: Passage[];
  towers?: [x:number,z:number,dx:number,dz:number,halfWidth:number,height:number][];
}
export const wayDetails = (m:TileMeta) => (m as TileMeta & {ways?:Extras}).ways;

// Follow the actual roof ring, including oblique and non-rectangular ends.
// Glazing and mullions are illustrative. The opening itself has no wall solid.
function passage(m:MeshAcc, {p,bottom,top}:Passage) {
  const v:Vector2[]=[];
  for(let i=0;i<p.length;i+=2)v.push(new Vector2(p[i],p[i+1]));
  if (!ShapeUtils.isClockWise(v)) v.reverse();
  const trim=[.65,.63,.58], glass=[.17,.29,.37];
  for(const f of ShapeUtils.triangulateShape(v,[])) {
    for(const y of [bottom,top]) {
      const k=m.p.length/3;
      for(const i of f) {
        m.p.push(v[i].x,y,v[i].y); m.n.push(0,y===top?1:-1,0);
        m.uv.push(v[i].x/3,v[i].y/3); m.c.push(...trim);
      }
      // Earcut returns CCW in x,z, which faces down in world space.
      m.idx.push(k,y===top?k+2:k+1,y===top?k+1:k+2);
    }
  }
  for(let i=0;i<v.length;i++) {
    const a=v[i], b=v[(i+1)%v.length], len=a.distanceTo(b);
    if (len<.01) continue;
    const point=(u:number,y:number)=>[a.x+(b.x-a.x)*u,y,a.y+(b.y-a.y)*u];
    const band=(u:number,w:number,y:number,h:number,c:number[]) =>
      m.quad(point(u,y),point(w,y),point(w,h),point(u,h),[0,0,(w-u)*len/3,0,(w-u)*len/3,(h-y)/3,0,(h-y)/3],c);
    const lo=bottom+.22*(top-bottom), hi=top-.16*(top-bottom);
    band(0,1,bottom,lo,trim); band(0,1,hi,top,trim);
    band(0,1,lo,hi,glass);
    const n=Math.max(1,Math.round(len/1.5));
    for(let j=1;j<n;j++) {
      const [x,,z]=point(j/n,lo);
      box(m,x,(lo+hi)/2,z,(b.x-a.x)/len,(b.y-a.y)/len,.08,.1,hi-lo,1,[.52,.52,.5]);
    }
  }
}

export function wayMeshes(extras:Extras, out:{steel:MeshAcc;concrete:MeshAcc}, ground:(x:number,z:number)=>number) {
  for(const p of extras.passages??[]) passage(out.concrete,p);
  const feet:number[]=[];
  for(const [x,z,dx,dz,w,h] of extras.towers??[]) {
    const y=ground(x,z);
    const bar=(a:number,b:number,l:number,width:number,height:number,size:number) =>
      box(out.steel,x+a*dx-b*dz,y+height,z+a*dz+b*dx,dx,dz,l,width,size,1,[.47,.5,.52]);
    // Keep a narrow steel support centred on the surveyed node. No ground
    // cross member or broad solid disc spanning the road under the wires.
    for(const a of [-.33,.33])for(const b of [-w,w]) {
      const u=x+a*dx-b*dz,v=z+a*dz+b*dx,base=ground(u,v)-y-.25;
      bar(a,b,.15,.15,(h+base)/2,h-base);
      feet.push(u,v,.09);
    }
    for(let j=1;j<=Math.ceil(h/3);j++) {
      const level=h*j/Math.ceil(h/3);
      for(const a of [-.33,.33])bar(a,0,.09,w*2,level,.1);
      for(const b of [-w,w])bar(0,b,.66,.09,level,.1);
    }
    for(const level of [.82,.94])bar(0,0,.24,Math.min(12,h*.66),level*h,.19);
  }
  return feet;
}
