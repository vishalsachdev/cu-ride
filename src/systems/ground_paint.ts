import type { TileData } from '../core/types';

type PaintTile = TileData & { bp?: Uint16Array|Float32Array; bi?: Uint16Array|Uint32Array; bc?: Uint8Array };
type Point = [number, number, number]; // tile centimetres, x z y
const area = (a:Point,b:Point,c:Point) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);

// Keep ax+bz+c >= 0. The input is convex, so a fan is sufficient.
function cut(poly:Point[],a:number,b:number,c:number) {
  const next:Point[]=[];
  let p=poly[poly.length-1], u=a*p[0]+b*p[1]+c;
  for (const q of poly) {
    const v=a*q[0]+b*q[1]+c;
    if (u*v<0) {
      const f=u/(u-v);
      next.push([p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f,p[2]+(q[2]-p[2])*f]);
    }
    if (v>=0) next.push(q);
    p=q; u=v;
  }
  return next;
}

// A straight stripe can cross many metre cells. Rejoin fragments only
// when the hull adds no area and all the road heights lie in one plane.
function combine(points:number[],start:number,covered:number,clockwise:boolean) {
  if (points.length-start<=9) return;
  const pts:Point[]=[];
  for(let j=start;j<points.length;j+=3) pts.push([points[j],points[j+2],points[j+1]]);
  pts.sort((p,q)=>p[0]-q[0] || p[1]-q[1]);
  const hull:Point[]=[];
  for(let pass=0;pass<2;pass++) {
    const first=hull.length;
    for(const p of pts) {
      while(hull.length>first+1 && area(hull[hull.length-2],hull[hull.length-1],p)<=.00001) hull.pop();
      hull.push(p);
    }
    hull.pop(); pts.reverse();
  }
  if (hull.length<3) return;
  let sum=0,largest=0,k=2;
  for(let j=2;j<hull.length;j++){
    const a=area(hull[0],hull[j-1],hull[j]);
    sum+=a;
    if(a>largest){largest=a;k=j;}
  }
  if(!largest || Math.abs(sum-covered)>.0001)return;
  const a=hull[0],b=hull[k-1],c=hull[k];
  for(const p of pts) if(Math.abs(p[2]-a[2]-((b[2]-a[2])*area(a,p,c)+(c[2]-a[2])*area(a,b,p))/largest)>1) return;
  if(clockwise)hull.reverse();
  points.length=start;
  for(let j=2;j<hull.length;j++) for(const p of [hull[0],hull[j-1],hull[j]])points.push(p[0],p[2],p[1]);
}

const cell=(x:number)=>Math.min(255,Math.floor(x/100));
const last=(x:number)=>Math.min(255,Math.ceil(x/100)-1);
const sizes=[[1.3,2.6],[1.5,3],[1.4,2.8],[1.4,2.8],[1.4,2.8],[1.4,2.8],[1.4,2.8],[1.5,3],[1,2],[.95,1.9]];
// Ink bounds within bikeinfra.symbolAtlas (128 x 256 pixels). Separate
// arrow heads from stems so an empty corner can hang over a kerb.
const ink=[
  [[33,5,95,47],[55,46,73,89],[38,96,90,248]],
  [[19,21,109,103],[38,108,90,250]],
  [[27,2,101,53],[55,52,73,255]],
  [[0,32,73,169],[55,168,73,255]],
  [[55,32,128,169],[55,168,73,255]],
  [[30,15,98,62],[0,61,73,177],[55,176,73,255]],
  [[30,15,98,62],[55,61,128,177],[55,176,73,255]],
  [[30,89,99,180]],[[38,16,90,240]]
];

// Ground runs before the bike infrastructure system. Keep the original
// paint batch and UVs. The common case needs only an interior test.
export function trimPaint(t:PaintTile) {
  const {bp:p,bi:ix,bc:colors,sf,gp:g,gl,gi}=t;
  // Symbols are textured quads. Keep whole symbols, never cut an arrow in half.
  if (t.meta.sy) t.meta.sy=t.meta.sy.filter(([x,z,angle,type])=>{
    const [width,len]=sizes[type]??sizes[0], fx=Math.cos(angle),fz=Math.sin(angle),c=Math.abs(fx),s=Math.abs(fz);
    for (const [l,t,r,b] of ink[type]??ink[0]) {
      const w=(r-l)*width/128, h=(b-t)*len/256;
      const across=((l+r)/256-.5)*width, along=(.5-(b+t)/512)*len;
      const X=x+along*fx-across*fz, Z=z+along*fz+across*fx;
      const dx=(c*h+s*w)/2,dz=(s*h+c*w)/2;
      if (X<dx || X+dx>256 || Z<dz || Z+dz>256) return false;
      for(let j=Math.floor(Z-dz);j<Z+dz;j++) for(let i=Math.floor(X-dx);i<X+dx;i++)
        if (sf[j*256+i]>3 && !(type===8 && sf[j*256+i]===4)) {
          const u=i+.5-X,v=j+.5-Z;
          if (Math.abs(u*fx+v*fz)<(h+c+s)/2 && Math.abs(v*fx-u*fz)<(w+c+s)/2) return false;
        }
    }
    return true;
  });
  if (!p || !ix || !colors || !ix.length) return;
  // A metre cell can straddle a kerb. Flag the exact upright faces, even
  // where the metre sample says road on both sides of a narrow median.
  const rim=new Uint8Array(65536);
  for (let i=0;i<gi.length;i+=3) {
    const b=gi[i+1]*3,c=gi[i+2]*3;
    if (g[b]!==g[c] || g[b+2]!==g[c+2]) continue;
    const a=gi[i]*3;
    for(let z=cell(Math.min(g[a+2],g[b+2]));z<=cell(Math.max(g[a+2],g[b+2]));z++)
      rim.fill(1,z*256+cell(Math.min(g[a],g[b])),z*256+cell(Math.max(g[a],g[b]))+1);
  }
  const bins:number[][]=[];
  let indexed=false;
  function indexRoads() {
    indexed=true;
    for(let i=0;i<gi.length;i+=3) {
      if (gl[gi[i]]>4) continue;
      const a=gi[i]*3,b=gi[i+1]*3,c=gi[i+2]*3;
      const x0=Math.min(g[a],g[b],g[c])>>9,x1=Math.max(g[a],g[b],g[c])>>9;
      const z0=Math.min(g[a+2],g[b+2],g[c+2])>>9,z1=Math.max(g[a+2],g[b+2],g[c+2])>>9;
      for(let z=z0;z<=z1;z++) for(let x=x0;x<=x1;x++) (bins[z*51+x]??=[]).push(i);
    }
  }
  const visited=new Uint32Array(gi.length/3);
  const keep:number[]=[],extra:number[]=[],tints:number[]=[];
  const point=(v:number):Point=>[p[v],p[v+2],p[v+1]];
  const road=(v:number):Point=>[g[v],g[v+2],g[v+1]];
  for(let i=0;i<ix.length;i+=3) {
    const a=3*ix[i],b=3*ix[i+1],c=3*ix[i+2];
    const x0=cell(Math.min(p[a],p[b],p[c])),x1=last(Math.max(p[a],p[b],p[c]));
    const z0=cell(Math.min(p[a+2],p[b+2],p[c+2])),z1=last(Math.max(p[a+2],p[b+2],p[c+2]));
    // Off-street path stripes are a distinct, raised surface.
    const path=colors[ix[i]]<2 && sf[cell((p[a]+p[b]+p[c])/3)+256*cell((p[a+2]+p[b+2]+p[c+2])/3)]===4;
    let all=true,any=false;
    for(let z=z0;z<=z1;z++) for(let x=x0;x<=x1;x++){
      const k=z*256+x;
      if (path?sf[k]===4:sf[k]<4) { any=true; if(rim[k]) all=false; } else all=false;
    }
    if (!any) continue;
    if (all) { keep.push(ix[i],ix[i+1],ix[i+2]); continue; }
    if (!indexed) indexRoads();
    const A=point(a),B=point(b),C=point(c), orig=Math.abs(area(A,B,C));
    if (!orig) continue;
    const start=extra.length;
    let covered=0;
    for(let v=z0*100>>9;v<=((z1+1)*100>>9);v++) for(let u=x0*100>>9;u<=((x1+1)*100>>9);u++)
      for(const h of bins[v*51+u]??[]) {
        if (visited[h/3]===i+1 || (gl[gi[h]]===4)!==path) continue;
        visited[h/3]=i+1;
        const l=3*gi[h],m=3*gi[h+1],n=3*gi[h+2];
        if (Math.max(g[l],g[m],g[n])<=x0*100 || Math.min(g[l],g[m],g[n])>=(x1+1)*100 ||
            Math.max(g[l+2],g[m+2],g[n+2])<=z0*100 || Math.min(g[l+2],g[m+2],g[n+2])>=(z1+1)*100) continue;
        const R=road(gi[h]*3),S=road(gi[h+1]*3),T=road(gi[h+2]*3);
        const det=area(R,S,T);
        if(!det)continue;
        let piece=[A,B,C],r=T;
        for(const s of [R,S,T]) {
          const m=(r[1]-s[1])*Math.sign(det),n=(s[0]-r[0])*Math.sign(det);
          piece=cut(piece,m,n,-m*r[0]-n*r[1]); if(piece.length<3)break;
          r=s;
        }
        if(piece.length<3)continue;
        const height=(q:Point)=>R[2]+((S[2]-R[2])*area(R,q,T)+(T[2]-R[2])*area(R,S,q))/det;
        for(let z=z0;z<=z1;z++) {
          for(let x=x0;x<=x1;x++) {
            const good=(k:number)=>path?sf[k]===4:sf[k]<4;
            if(!good(z*256+x))continue;
            const left=x;
            while(x<x1 && good(z*256+x+1)) x++;
            let q=cut(piece,1,0,-100*left);
            if(q.length)q=cut(q,-1,0,100*(x+1));
            if(q.length)q=cut(q,0,1,-100*z);
            if(q.length)q=cut(q,0,-1,100*(z+1));
            for(let j=2;j<q.length;j++){
              const ar=Math.abs(area(q[0],q[j-1],q[j]));if(ar<.001)continue;
              covered+=ar;
              for(const pt of [q[0],q[j-1],q[j]])extra.push(pt[0],height(pt),pt[1]);
            }
          }
        }
      }
    if(covered>=orig-.001) { extra.length=start; keep.push(ix[i],ix[i+1],ix[i+2]); }
    else {
      combine(extra,start,covered,area(A,B,C)<0);
      // Do not emit tiny isolated chips at the cut (under 16 cm²).
      let end=start;
      for(let j=start;j<extra.length;j+=9) {
        const twice=(extra[j+3]-extra[j])*(extra[j+8]-extra[j+2])-(extra[j+6]-extra[j])*(extra[j+5]-extra[j+2]);
        if (Math.abs(twice)<32) continue;
        for(let k=0;k<9;k++)extra[end++]=extra[j+k];
      }
      extra.length=end;
      for(let j=start;j<end;j+=3) { keep.push((p.length+j)/3);tints.push(colors[ix[i]]); }
    }
  }
  if(extra.length){
    t.bp=new Float32Array(p.length+extra.length);t.bp.set(p);t.bp.set(extra,p.length);
    t.bc=new Uint8Array(colors.length+tints.length);t.bc.set(colors);t.bc.set(tints,colors.length);
  }
  t.bi=(t.bc!.length>=65536 ? Uint32Array : Uint16Array).from(keep);
}
