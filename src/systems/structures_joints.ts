import * as THREE from 'three';
import type { TileData } from '../core/types';
import type { Prepared } from './structures_prepare';
import { MeshAcc } from './structures_geo';

interface Edge { lo:number; hi:number; a:number; b:number; layer:number; inset?:[number,number] }
interface Side { surface:Edge[]; walls:Edge[] }
const at = (e:Edge,u:number) => e.a+(e.b-e.a)*(u-e.lo)/(e.hi-e.lo);
const kind = (l:number) => l===11 ? 'water' : l<4 ? 'road' : 'land';

function depth(e:Edge,u:number) {
  return e.inset ? e.inset[0]+(e.inset[1]-e.inset[0])*(u-e.lo)/(e.hi-e.lo) : 0;
}

// Clipping occasionally leaves a notch where the nearest triangle ends
// just inside the tile. Follow its actual edge, including any intermediate
// corners. No extension beyond the shared line or across a missing tile.
function notches(t:TileData,side:number,edges:Edge[],p:Uint16Array|Float32Array,indices:ArrayLike<number>[]) {
  const axis=side&2, u=2-axis, line=(side&1)*25600;
  // Some one-centimetre clipping slivers run almost 3 m into the tile.
  const limit=300, near:Edge[]=[];
  for(const ix of indices) for(let i=0;i<ix.length;i+=3) {
    const a=3*ix[i],b=3*ix[i+1],c=3*ix[i+2];
    if(Math.min(Math.abs(p[a+axis]-line),Math.abs(p[b+axis]-line),Math.abs(p[c+axis]-line))>limit) continue;
    if((p[b]-p[a])*(p[c+2]-p[a+2])===(p[b+2]-p[a+2])*(p[c]-p[a])) continue;
    for(let j=0;j<3;j++) {
      let v=3*ix[i+j],w=3*ix[i+(j+1)%3];
      if(p[v+u]>p[w+u]) [v,w]=[w,v];
      if(p[v+u]===p[w+u]) continue;
      near.push({lo:p[v+u],hi:p[w+u],a:t.meta.base+p[v+1]/100,b:t.meta.base+p[w+1]/100,
        layer:-1,inset:[Math.abs(p[v+axis]-line),Math.abs(p[w+axis]-line)]});
    }
  }
  const extra:Edge[]=[];
  let end=0;
  for(const next of [...edges,{lo:25600,hi:25600}]) {
    if(next.lo>end && next.lo-end<=limit) {
      const spans=near.filter(e=>e.hi>end && e.lo<next.lo);
      const cuts=[end,...new Set(spans.flatMap(e=>[e.lo,e.hi]).filter(v=>v>end && v<next.lo)),next.lo].sort((a,b)=>a-b);
      for(let i=1;i<cuts.length;i++) {
        const lo=cuts[i-1],hi=cuts[i],mid=(lo+hi)/2;
        const e=spans.filter(e=>e.lo<=lo && e.hi>=hi).sort((a,b)=>depth(a,mid)-depth(b,mid))[0];
        if(e && Math.max(depth(e,lo),depth(e,hi))<=limit)
          extra.push({lo,hi,a:at(e,lo),b:at(e,hi),layer:-1,inset:[depth(e,lo),depth(e,hi)]});
      }
    }
    end=Math.max(end,next.hi);
  }
  edges.push(...extra);
  edges.sort((a,b)=>a.lo-b.lo);
}

// Compare actual edge segments, not the entire set of vertices on the tile
// plane (which includes underground feet, duplicate corners and cut walls).
function outline(t:TileData, fixed?:Prepared, water?:ArrayLike<number>) {
  const sides:Side[]=Array.from({length:4},()=>({surface:[],walls:[]}));
  const p=fixed?.heights??t.gp, layers=fixed?.lay??t.gl;
  function scan(ix:ArrayLike<number>) {
    for (let i=0;i<ix.length;i+=3) {
      const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3;
      if (p[a]%25600 && p[a+2]%25600 && p[b]%25600 && p[b+2]%25600) continue;
      const vertical=(p[b]-p[a])*(p[c+2]-p[a+2])===(p[b+2]-p[a+2])*(p[c]-p[a]);
      for(let j=0;j<3;j++) {
        let v=3*ix[i+j], w=3*ix[i+(j+1)%3];
        const axis=p[v]===p[w] ? 0 : 2, u=2-axis;
        if (p[v+axis]%25600 || p[v+axis]!==p[w+axis] || p[v+u]===p[w+u]) continue;
        if (p[v+u]>p[w+u]) [v,w]=[w,v];
        const side=sides[axis+p[v+axis]/25600];
        (vertical?side.walls:side.surface).push({lo:p[v+u],hi:p[w+u],
          a:t.meta.base+p[v+1]/100,b:t.meta.base+p[w+1]/100,layer:layers[v/3]});
      }
    }
  }
  scan(fixed?.idx??t.gi);
  if(water) scan(water);
  for(const [side,{surface}] of sides.entries()) {
    surface.sort((a,b)=>a.lo-b.lo);
    if(surface.reduce((n,e)=>n+e.hi-e.lo,0)<25600) notches(t,side,surface,p,water && fixed?[fixed.idx,water]:[fixed?.idx??t.gi]);
  }
  return sides;
}

// A real kerb or bank must retain two different levels. Join the upper
// edge to the lower profile, only where a baked upright doesn't already do so.
function join(t:TileData,side:number,A:Side,B:Side) {
  const acc=new MeshAcc(), walls=A.walls.concat(B.walls);
  const point=(u:number,y:number,d=0)=>side<2 ? [t.ox+side*256+d,y,t.oz+u/100] : [t.ox+u/100,y,t.oz+(side-2)*256+d];
  for(let i=0,j=0;i<A.surface.length && j<B.surface.length;) {
    const a=A.surface[i],b=B.surface[j],lo=Math.max(a.lo,b.lo),hi=Math.min(a.hi,b.hi);
    if (a.hi<=b.hi) i++;
    if (a.hi>=b.hi) j++;
    if(lo>=hi) continue;
    if(a.inset || b.inset) {
      const sign=(side&1)?-.01:.01;
      const dist=(u:number)=>depth(a,u)+depth(b,u)+Math.abs(at(a,u)-at(b,u))*100;
      const [s,e]=dist(lo)>=dist(hi)?[lo,hi]:[hi,lo];
      acc.quad(point(s,at(a,s),sign*depth(a,s)),point(e,at(a,e),sign*depth(a,e)),
        point(e,at(b,e),-sign*depth(b,e)),point(s,at(b,s),-sign*depth(b,s)),
        [s/200,0,e/200,0,e/200,.05,s/200,.05],[.8,.9,.65]);
      continue;
    }
    if(kind(a.layer)===kind(b.layer)) continue;
    const step=walls.filter(w=>w.lo<=lo && w.hi>=hi);
    if ([lo,hi].every(u=>step.some(w=>at(w,u)<=Math.min(at(a,u),at(b,u))+.001) &&
      step.some(w=>at(w,u)>=Math.max(at(a,u),at(b,u))-.001))) continue;
    // Start at the taller end so a triangular taper has a well-defined normal.
    const [s,e]=Math.abs(at(a,lo)-at(b,lo))>=Math.abs(at(a,hi)-at(b,hi))?[lo,hi]:[hi,lo];
    if(Math.abs(at(a,s)-at(b,s))<.001) continue;
    acc.quad(point(s,at(a,s)),point(e,at(a,e)),point(e,at(b,e)),point(s,at(b,s)),
      [s/200,at(a,s)/2,e/200,at(a,e)/2,e/200,at(b,e)/2,s/200,at(b,s)/2],[.8,.9,.65]);
  }
  return acc;
}

export function groundJoints(scene:THREE.Scene) {
  type Entry={t:TileData; fixed:boolean; sides?:Side[]; faces:Set<THREE.Mesh>};
  const tiles=new Map<string,Entry>();
  return {
    add(t:TileData,mat:THREE.Material,fixed?:Prepared,water?:ArrayLike<number>) {
      const entry:Entry={t,fixed:!!fixed,sides:fixed?outline(t,fixed,water):undefined,faces:new Set()};
      tiles.set(t.key,entry);
      for(const [side,dx,dz] of [[0,-1,0],[1,1,0],[2,0,-1],[3,0,1]]) {
        const other=tiles.get((t.tx+dx)+'_'+(t.tz+dz));
        if(!other || (!fixed && !other.fixed)) continue;
        const acc=join(t,side,(entry.sides??=outline(t))[side],(other.sides??=outline(other.t))[side^1]);
        if(acc.empty) continue;
        const mesh=new THREE.Mesh(acc.geometry(),mat);
        mesh.name='bank joint'; mesh.receiveShadow=true;
        entry.faces.add(mesh); other.faces.add(mesh); scene.add(mesh);
      }
    },
    remove(key:string) {
      for(const mesh of tiles.get(key)?.faces??[]) {
        scene.remove(mesh); mesh.geometry.dispose();
        for(const e of tiles.values()) e.faces.delete(mesh);
      }
      tiles.delete(key);
    }
  };
}
