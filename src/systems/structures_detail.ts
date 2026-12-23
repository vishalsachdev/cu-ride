import { box, MeshAcc, tan } from './structures_geo';
import type { Cut, Deck, Line } from './structures_data';
import { clearance } from './structures_map';

type Color = [number,number,number];
const dark: Color = [.09,.10,.11], grey: Color = [.55,.59,.58];
type Detail = Record<'steel'|'marks'|'pier'|'lamp', MeshAcc>;

// Original stroke lettering in a 6 by 10 box. Horizontal yellow bridge plate.
// In particular, 1 and the two prime marks do not occupy a full digit cell.
const digits: Record<string, number[][]> = {
  '0': [[1,0, 5,0, 6,1, 6,9, 5,10, 1,10, 0,9, 0,1, 1,0]],
  '1': [[0,8, 2,10, 2,0]], '2': [[0,8, 0,9, 1,10, 5,10, 6,9, 6,7, 0,1, 0,0, 6,0]],
  '3': [[0,10, 6,10, 2.8,5.8, 5,5.8, 6,4.7, 6,1, 5,0, 1,0, 0,1]],
  '4': [[5,0, 5,10, 0,3, 6,3]], '5': [[6,10, 0,10, 0,5.5, 5,5.5, 6,4.5, 6,1, 5,0, 1,0, 0,1]],
  '6': [[5,10, 2,8, 0,5, 0,1, 1,0, 5,0, 6,1, 6,4, 5,5, 0,5]],
  '7': [[0,10, 6,10, 2,0]], '8': [[1,5, 0,6, 0,9, 1,10, 5,10, 6,9, 6,6, 5,5, 1,5, 0,4, 0,1, 1,0, 5,0, 6,1, 6,4, 5,5]],
  '9': [[1,0, 4,2, 6,5, 6,9, 5,10, 1,10, 0,9, 0,6, 1,5, 6,5]],
  "'": [[0,7, .55,10]], '"': [[0,7, .55,10],[2.7,7, 3.25,10]], '-': [[0,5, 3.6,5]]
};
export function legend(size: number[]) { return size[0] + "'-" + size[1] + '"'; }

export function sign(out: Detail, x: number, y: number, z: number, dx: number, dz: number, text: string) {
  const strokes: number[][] = [];
  let width = 0;
  for (const ch of text) {
    let right = 0;
    for (const path of digits[ch]) strokes.push(path.map((v,i) => {
      if (i%2) return v;
      right = Math.max(right,v);
      return width+v;
    }));
    width += right+3.65;
  }
  width -= 3.65;
  const scale = .077, w = (width+8)*scale, h = 1.29;
  box(out.marks,x,y,z,-dz,dx,w,.065,h,1,[1,.64,.012]);
  const point = (u:number,v:number) => [x-dz*u-dx*.045,y+v,z+dx*u-dz*.045];
  function ink(a:number,b:number,c:number,d:number,t:number) {
    const l=Math.hypot(c-a,d-b), u=(c-a)/l*t/2, v=(d-b)/l*t/2;
    const end = u && v ? .43 : 1;
    out.marks.quad(point(a-end*u-v,b-end*v+u),point(c+end*u-v,d+end*v+u),
      point(c+end*u+v,d+end*v-u),point(a-end*u+v,b-end*v-u),
      [0,0,1,0,1,1,0,1],[.006,.006,.005]);
  }
  for (const s of [-1,1]) {
    const a=w/2-.078,b=h/2-.078;
    ink(-a,s*b,a,s*b,.055); ink(s*a,-b,s*a,b,.055);
  }
  for (const path of strokes) {
    const p=path.map((v,i)=>(v-(i%2?5:width/2))*scale);
    for (let i=0;i+3<p.length;i+=2) ink(p[i],p[i+1],p[i+2],p[i+3],.138);
  }
}

/** Details follow the measured girder, even when an OSM street is split into several cuts. */
export function portal(out: Detail, c: Cut, d: Deck) {
  const i = Math.floor(c.x.length/2), [dx,dz] = tan(c,i);
  const j = Math.floor((d.x.length-1)/2), [tx,tz] = tan(d,j);
  const x = (d.x[j]+d.x[j+1])/2, z = (d.z[j]+d.z[j+1])/2, y = (d.y[j]+d.y[j+1])/2;
  const dot = dx*(-tz)+dz*tx;
  if (Math.abs(dot)<.45 || y-c.y[i]<3) return;
  // Intersection of road and railway axes.
  const s = ((x-c.x[i])*(-tz)+(z-c.z[i])*tx)/dot, X=c.x[i]+s*dx, Z=c.z[i]+s*dz;
  const size = clearance[d.id];
  for (const f of [-1,1]) {
    if (size) {
      const u = f*3.52/dot;
      sign(out,X+u*dx,y-.35,Z+u*dz,tz*f,-tx*f,legend(size));
    }
    const off = f * Math.min(4, (f>0?c.l:c.r)*.62);
    const u = -off*(dx*tx+dz*tz)/dot;
    const lx=X-dz*off+dx*u, lz=Z+dx*off+dz*u;
    box(out.steel,lx,y-1.29,lz,tx,tz,1.24,.43,.11,1,dark);
    box(out.lamp,lx,y-1.36,lz,tx,tz,1.08,.32,.055,1,[1,.88,.63]);
  }
}

export function crossing(out: Detail, rec: number[], ground: (x:number,z:number)=>number) {
  const [x,z,dx,dz,w,light,gate] = rec;
  // dx,dz point away from the crossing. The stop bar spans only the entering lane.
  const point = (s:number,u:number) => [x+s*dx+u*dz,z+s*dz-u*dx];
  const [X,Z] = point(5.8,w+.55), y=ground(X,Z);
  const mark = (s:number,u:number) => { const [a,b]=point(s,u); return [a,ground(a,b)+.022,b]; };
  out.marks.quad(mark(6.9,.15),mark(6.9,w-.25),mark(7.3,w-.25),mark(7.3,.15),[0,0,1,0,1,1,0,1],[.95,.95,.91]);
  if (!light && !gate) return;
  box(out.steel,X,y+1.55,Z,dx,dz,.13,.13,3.2,1,grey);
  if (light) {
    box(out.steel,X,y+2.55,Z,dx,dz,.15,1.03,.09,1,grey);
    for (const u of [-.3,.3]) {
      const [a,b]=point(5.91,w+.55+u);
      box(out.marks,a,y+2.56,b,dx,dz,.19,.37,.37,1,dark);
      box(out.marks,a+dx*.11,y+2.56,b+dz*.11,dx,dz,.04,.245,.245,1,[.46,.008,.003]);
      box(out.marks,a+dx*.18,y+2.72,b+dz*.18,dx,dz,.28,.32,.046,1,dark);
    }
  }
  if (gate) {
    box(out.steel,X,y+1.07,Z,dx,dz,.42,.42,.57,1,grey);
    for (let i=0;i<10;i++) box(out.marks,X-dx*.26,y+1.22+i*.37,Z-dz*.26,dx,dz,.105,.155,.369,1,i%2?[.83,.04,.02]:[.96,.96,.92]);
  }
}

/** The same offset corners as the swept section, also at tile seams. */
export function edge(L: Line, i: number, offset: number) {
  const [dx,dz]=tan(L,i); return [L.x[i]-dz*offset,L.z[i]+dx*offset];
}
