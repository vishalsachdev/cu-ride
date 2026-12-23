import type { TileData } from '../core/types';
import { greenStreetBounds } from './props_green';

type Mesh = { gp: Uint16Array; gl: Uint8Array; gi: Uint16Array | Uint32Array };
/** Edges of the paving that stand on a kerb: vertex pairs of t.gp. ground.ts gives the kerb exactly this height. */
export const kerbEdges = new WeakMap<Uint16Array, number[]>();

/** Corners that belong together were rounded to the centimetre one by one; a step of 1 cm between them let the sky through. One position for each. */
function weld(t: TileData, index: Uint16Array | Uint32Array) {
  const p = t.gp.slice(), l = t.gl, [west, east] = greenStreetBounds, at = new Map<number, number>(), done = new Uint8Array(l.length);
  for (let i=0; i<index.length; i++) {
    const v=index[i]; if (done[v]) continue; done[v]=1;
    if (l[v]<4 || l[v]>8) continue;
    const x=p[v*3], z=p[v*3+2], wx=t.ox+x/100, wz=t.oz+z/100;
    if (wx<west-12 || wx>east+12 || wz < -76 || wz > -16) continue;
    let rep=-1;
    for (let a=-1;a<=1&&rep<0;a++) for (let b=-1;b<=1;b++) { const q=at.get((x+a)*65536+z+b); if (q!==undefined && Math.abs(p[q*3+1]-p[v*3+1])<5) { rep=q; break; } }
    if (rep<0) { at.set(x*65536+z,v); continue; }
    // the tile border itself stays where it is
    if (x>0 && x<25600) p[v*3]=p[rep*3];
    p[v*3+1]=p[rep*3+1];
    if (z>0 && z<25600) p[v*3+2]=p[rep*3+2];
  }
  return p;
}

/** Where a corner of one paving triangle sits in the middle of a neighbour's side, that side is split there, so both share the corner and
 * cannot part when a kerb ramp lowers one of them (sky showed through as white threads). A side on a kerb is also split where a ramp starts and ends. */
function shareCorners(t: TileData, index: Uint16Array | Uint32Array, ramps: number[], flare: number): Mesh {
  const p = weld(t, index), l = t.gl, [west, east] = greenStreetBounds, open = new Map<string, number>(), C = 200;
  const id = (i: number) => p[i*3]*65536 + p[i*3+2];
  for (let i=0; i<index.length; i+=3) {
    const a=index[i], b=index[i+1], c=index[i+2];
    if (l[a]<4 || l[a]>8) continue;
    const x=t.ox+(p[a*3]+p[b*3]+p[c*3])/300, z=t.oz+(p[a*3+2]+p[b*3+2]+p[c*3+2])/300;
    if (x<west-12 || x>east+12 || z < -76 || z > -16) continue;
    for (let j=0;j<3;j++) {
      const u=id(index[i+j]), v=id(index[i+(j+1)%3]);
      if (u===v) continue;
      const key=u<v?u+'_'+v:v+'_'+u;
      if (!open.delete(key)) open.set(key,i+j);
    }
  }
  const grid = new Map<number, number[]>(), seen = new Set<number>(), cell=(x:number,z:number)=>Math.floor(x/C)*1024+Math.floor(z/C);
  for (const k of open.values()) for (const v of [index[k],index[k%3===2?k-2:k+1]]) {
    if (seen.has(id(v))) continue; seen.add(id(v));
    const c=cell(p[v*3],p[v*3+2]); let g=grid.get(c); if (!g) grid.set(c,g=[]); g.push(v);
  }
  const split = new Map<number, number[][][]>();   // triangle -> points on each side
  for (const k of open.values()) {
    const a=index[k], b=index[k%3===2?k-2:k+1], ax=p[a*3], az=p[a*3+2], dx=p[b*3]-ax, dz=p[b*3+2]-az, len=Math.hypot(dx,dz), pts: number[][]=[];
    if (len<12) continue;
    for (let cx=Math.floor((Math.min(ax,ax+dx)-2)/C); cx<=Math.floor((Math.max(ax,ax+dx)+2)/C); cx++)
      for (let cz=Math.floor((Math.min(az,az+dz)-2)/C); cz<=Math.floor((Math.max(az,az+dz)+2)/C); cz++)
        for (const v of grid.get(cx*1024+cz) ?? []) {
          const qx=p[v*3]-ax, qz=p[v*3+2]-az, u=(qx*dx+qz*dz)/len;
          if (u<3 || u>len-3 || Math.abs(qx*dz-qz*dx)/len>1.6) continue;
          if (Math.abs(p[v*3+1]-p[a*3+1]-(p[b*3+1]-p[a*3+1])*u/len)<6) pts.push([u,p[v*3],p[v*3+1],p[v*3+2]]);
        }
    for (let i=0; i<ramps.length; i+=3) {
      const rx=ramps[i]*100-ax, rz=ramps[i+1]*100-az, u=(rx*dx+rz*dz)/len, w=ramps[i+2]*100;
      if (Math.abs(rx*dz-rz*dx)/len>w || u<-w-flare*100 || u>len+w+flare*100) continue;
      for (const q of [u-w-flare*100,u-w,u,u+w,u+w+flare*100]) if (q>8 && q<len-8 && !pts.some(e=>Math.abs(e[0]-q)<6))
        pts.push([q,Math.round(ax+dx*q/len),Math.round(p[a*3+1]+(p[b*3+1]-p[a*3+1])*q/len),Math.round(az+dz*q/len)]);
    }
    if (!pts.length) continue;
    pts.sort((m,n)=>m[0]-n[0]);
    const tri=k-k%3; let sides=split.get(tri); if (!sides) split.set(tri,sides=[[],[],[]]);
    sides[k%3]=pts.filter((e,i)=>!i||e[0]-pts[i-1][0]>1);
  }
  if (!split.size) return { gp: p, gl: l, gi: index };
  const extra: number[]=[], layers: number[]=[], faces: number[]=[], first=new Map<number,number[]>();
  for (const [tri,sides] of split) {
    const c=[index[tri],index[tri+1],index[tri+2]], layer=l[c[0]], add=(x:number,y:number,z:number)=>{ extra.push(x,y,z); layers.push(layer); return l.length+layers.length-1; };
    const mid=add(...[0,1,2].map(e=>Math.round((p[c[0]*3+e]+p[c[1]*3+e]+p[c[2]*3+e])/3)) as [number,number,number]), ring: number[]=[];
    for (let j=0;j<3;j++) { ring.push(c[j]); for (const [,x,y,z] of sides[j]) ring.push(add(x,y,z)); }
    const f: number[]=[]; for (let j=0;j<ring.length;j++) f.push(ring[j],ring[(j+1)%ring.length],mid);
    first.set(tri,f.slice(0,3)); faces.push(...f.slice(3));
  }
  const n=l.length+layers.length, gp=new Uint16Array(p.length+extra.length), gl=new Uint8Array(n), gi=n>65535?new Uint32Array(index.length+faces.length):new Uint16Array(index.length+faces.length);
  gp.set(p); gp.set(extra,p.length); gl.set(l); gl.set(layers,l.length); gi.set(index); gi.set(faces,index.length);
  for (const [tri,f] of first) gi.set(f,tri);
  return { gp, gl, gi };
}

/** After clipping to the 8 m terrain grid and rounding to cm, a long side
 * opposite two short ones can leave daylight through the T junction. Close
 * only unpaired edges on the high side of Green with a recessed bevel.
 * Reuse the actual top vertices including ramp lowering. No new draw or level. */
export function closeGreenSeams(t: TileData, source: Uint16Array | Uint32Array, ramps: number[] = [], flare = 1.1) {
  const { gp: p, gl: l, gi: index } = shareCorners(t, source, ramps, flare), onKerb: number[] = [];
  const edges = new Map<number, number>();
  const [west,east] = greenStreetBounds;
  const ids = new Map<number,number>();
  function vertex(i: number) {
    const key = p[i*3]*65536 + p[i*3+2];
    let id = ids.get(key);
    if (id === undefined) ids.set(key, id = ids.size);
    return id;
  }
  for (let i=0; i<index.length; i+=3) {
    const a=index[i], b=index[i+1], c=index[i+2];
    if (l[a]<4 || l[a]>8) continue;
    const x=t.ox+(p[a*3]+p[b*3]+p[c*3])/300, z=t.oz+(p[a*3+2]+p[b*3+2]+p[c*3+2])/300;
    if (x<west-12 || x>east+12 || z < -76 || z > -16) continue;
    for (let j=0;j<3;j++) {
      const u=vertex(index[i+j]), v=vertex(index[i+(j+1)%3]);
      if (u===v) continue;
      const key = Math.min(u,v)*1048576+Math.max(u,v);
      if (!edges.delete(key)) edges.set(key,i+j);
    }
  }
  // Along a kerb the lip stood 4 cm proud of the kerb face as a coloured thread on the road. There a flap just under the road
  // surface closes the joint instead, out of sight behind and below the kerb.
  const kb = t.kb, kerbs: number[] = [];
  if (kb) for (let i=0; i<kb.length; i+=4) {
    const z=t.oz+(kb[i+1]+kb[i+3])/200;
    if (z > -78 && z < -14) kerbs.push(kb[i],kb[i+1],kb[i+2],kb[i+3]);
  }
  function atKerb(x: number, z: number) {
    for (let i=0; i<kerbs.length; i+=4) {
      const ax=kerbs[i], az=kerbs[i+1], dx=kerbs[i+2]-ax, dz=kerbs[i+3]-az;
      const u=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));
      if (Math.hypot(x-ax-dx*u,z-az-dz*u)<7) return true;
    }
    return false;
  }
  const extra: number[] = [], layers: number[] = [], faces: number[] = [];
  for (const k of edges.values()) {
    const a=index[k], b=index[k%3===2?k-2:k+1];
    const dx=p[b*3]-p[a*3], dz=p[b*3+2]-p[a*3+2], len=Math.hypot(dx,dz);
    // Ground winds upward, so (-dz,dx) points out. Chamfer extends 4 cm
    // horizontally and 3 cm down. Avoid tile boundaries and leave low faces intact.
    const x=t.ox+(p[a*3]+p[b*3])/200, z=t.oz+(p[a*3+2]+p[b*3+2])/200;
    if (x<west || x>east || z < -64 || z > -27 || len<1) continue;
    const n=l.length+layers.length, kerb=atKerb((p[a*3]+p[b*3])/2,(p[a*3+2]+p[b*3+2])/2);
    const push=(v: number, out: number, down: number) => {
      const clamp=(m:number)=>Math.max(0,Math.min(25600,Math.round(m)));
      extra.push(clamp(p[v*3]-dz*out/len),Math.max(0,p[v*3+1]-down),clamp(p[v*3+2]+dx*out/len));
      layers.push(l[v]);
    };
    if (kerb) {
      onKerb.push(a,b);
      push(a,-9,14); push(b,-9,14); push(a,12,15); push(b,12,15);
      faces.push(n+1,n,n+2,n+1,n+2,n+3);
      continue;
    }
    push(a,4,3); push(b,4,3);
    faces.push(b,a,n,b,n,n+1);
  }
  const gp=new Uint16Array(p.length+extra.length), gl=new Uint8Array(l.length+layers.length);
  const gi=gl.length>65535 ? new Uint32Array(index.length+faces.length) : new Uint16Array(index.length+faces.length);
  gp.set(p); gp.set(extra,p.length); gl.set(l); gl.set(layers,l.length);
  gi.set(index); gi.set(faces,index.length);
  kerbEdges.set(gp, onKerb);
  return {gp,gl,gi};
}
