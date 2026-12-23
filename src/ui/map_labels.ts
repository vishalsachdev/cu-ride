import { rank, type Edge } from './geo';

export type Box = {x:number; y:number; w:number; h:number}; // centre and half extents
export type Pin = {x:number; y:number; name:string};
type Project = (x:number,z:number)=>readonly [number,number];
const short = (name:string) => name.replace(/^(North|East|South|West) /, s=>s[0]+' ')
  .replace(/ (Street|Avenue|Road|Drive|Boulevard|Lane|Court|Parkway|Place|Circle|Terrace)$/, (_,s:string)=>
    ' '+({Street:'St',Avenue:'Ave',Road:'Rd',Drive:'Dr',Boulevard:'Blvd',Lane:'Ln',Court:'Ct',Parkway:'Pkwy',Place:'Pl',Circle:'Cir',Terrace:'Ter'} as Record<string,string>)[s]);

/** One collision list for markers, controls, place names and rotated streets.
 * Work only on roads already in the visible map grid, including short blocks. */
export function mapLabels(g:CanvasRenderingContext2D,W:number,H:number,scale:number,size:number,
    pins:Pin[],blocked:Box[],roads:Map<string,Edge[]>,project:Project) {
  const taken=blocked.slice();
  const free=(x:number,y:number,w:number,h:number)=>x-w>=4 && x+w<=W-4 && y-h>=4 && y+h<=H-4 &&
    !taken.some(b=>Math.abs(x-b.x)<w+b.w && Math.abs(y-b.y)<h+b.h);
  const names=new Map<string,Box>();
  g.textAlign='center'; g.textBaseline='middle'; g.lineJoin='round';
  g.font='700 '+size+'px system-ui';
  for(const {x,y,name} of pins) {
    if(!name || x<0 || x>W || y<0 || y>H) continue;
    const widths=new Map<string,number>();
    const width=(s:string)=>{
      if(!widths.has(s)) widths.set(s,g.measureText(s).width);
      return widths.get(s)!;
    };
    // Try one line first, then narrower wraps beside or above the pin.
    for(const limit of [W-24,Math.min(W-24,13*size),W*.48,W*.35]) {
      const lines:string[]=[];
      for(const word of name.split(' ')) {
        const end=lines.length-1, next=lines[end]+' '+word;
        if(end>=0 && width(next)<=limit) lines[end]=next; else lines.push(word);
      }
      const w=Math.max(...lines.map(width))/2+7, line=size*1.24, h=lines.length*line/2+4;
      const safeX=Math.max(w+5,Math.min(W-w-5,x));
      const spots=[[x+w+10,y],[x-w-10,y],[safeX,y-h-10],[safeX,y+h+10],
        [x+w+18,y],[x-w-18,y],[safeX,y-h-18],[safeX,y+h+18]];
      const spot=spots.find(([a,b])=>free(a,b,w,h));
      if(!spot) continue;
      const [a,b]=spot, box={x:a,y:b,w,h};
      names.set(name,box); taken.push(box);
      g.fillStyle='rgba(9,37,31,.96)';
      g.fillRect(a-w+2,b-h+1,2*w-4,2*h-2);
      g.fillStyle='#bcffde';
      lines.forEach((s,j)=>g.fillText(s,a,b+(j-(lines.length-1)/2)*line));
      break;
    }
  }

  const streets=new Set<string>(),maxRank=scale>=.55?4:scale>=.3?3:2;
  const font=Math.max(12,size*.9);
  g.font='600 '+font+'px system-ui'; g.lineWidth=font*.32; g.strokeStyle='#0b141d'; g.fillStyle='#fff8e9';
  const cache=new Map<string,number>();
  for(const kind of ['primary','secondary','tertiary','cycleway','residential','unclassified','living_street']) {
    for(const edge of roads.get(kind)??[]) {
      if(!edge.n || rank(edge)>maxRank || streets.has(edge.n)) continue;
      const p=edge.p;
      for(let i=0;i+3<p.length;i+=2) {
        const [u,v]=project(p[i],p[i+1]), [r,s]=project(p[i+2],p[i+3]);
        const dx=r-u,dy=s-v,len=Math.hypot(dx,dy);
        if(len<Math.max(8,20-scale*6)) continue;
        const text=short(edge.n);
        if(!cache.has(text)) cache.set(text,g.measureText(text).width);
        const hw=cache.get(text)!/2+font*.4, hh=font*.84;
        const w=(Math.abs(dx)*hw+Math.abs(dy)*hh)/len,h=(Math.abs(dx)*hh+Math.abs(dy)*hw)/len;
        // Long roads can cross the whole screen with both ends outside.
        const t=Math.max(0,Math.min(1,((W/2-u)*dx+(H/2-v)*dy)/(len*len)));
        for(const f of [.5,t,.25,.75]) {
          const x=u+dx*f,y=v+dy*f;
          if(!free(x,y,w,h)) continue;
          taken.push({x,y,w,h});streets.add(edge.n);
          g.save();g.translate(x,y);g.rotate(dx<0?Math.atan2(-dy,-dx):Math.atan2(dy,dx));
          g.strokeText(text,0,0);g.fillText(text,0,0);g.restore();
          break;
        }
        if(streets.has(edge.n)) break;
      }
    }
  }
  return {names,streets,taken};
}
