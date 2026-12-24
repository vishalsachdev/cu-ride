type Indices = Uint16Array | Uint32Array;
interface Surface { pos: Uint16Array; lay: Uint8Array; idx: Indices }

// The baked kerb has an underground foot. Fitting both its top and foot
// to a bridge approach can flatten it completely. Take those faces out
// BEFORE subdivision (bisecting their diagonal also makes slivers).
export function surfaces({pos:p,lay,idx}: Surface) {
  const land = new (idx instanceof Uint32Array ? Uint32Array : Uint16Array)(idx.length);
  let n=0;
  for (let i=0;i<idx.length;i+=3) {
    const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2];
    if (lay[idx[i]]===11) continue;
    if ((p[b]-p[a])*(p[c+2]-p[a+2])===(p[b+2]-p[a+2])*(p[c]-p[a])) {
      // Keep the tile boundary faces. Their other side is in a different job.
      const border=(p[a]===p[b] && p[b]===p[c] && !(p[a]%25600)) ||
        (p[a+2]===p[b+2] && p[b+2]===p[c+2] && !(p[a+2]%25600));
      if (!border) continue;
    }
    land[n++]=idx[i]; land[n++]=idx[i+1]; land[n++]=idx[i+2];
  }
  return land.subarray(0,n);
}

// The clipper drops corners a few centimetres wide, where a paving edge cuts
// through the metre grid. Elsewhere the baked upright faces hide the hole, but
// surfaces() has just taken them out. Follow the open sides round each hole
// and close it, also where one long side faces two short ones: such a hole has
// no area in plan, yet opens as soon as its corners get different heights.
// skirts: faces to add after joinSteps, which would pair them up again.
// wet: the same small holes in the water, which is a mesh of its own.
export function closeGaps(src: Surface, low: Set<number>): Surface & {skirts:number[]; wet:number[]} {
  const {pos:p,lay}=src, idx=surfaces(src), skirts:number[]=[], pond:number[]=[];
  const byPoint=new Map<number,number>(), id=new Uint32Array(lay.length), n=lay.length+1;
  const key=(i:number)=>p[3*i]*65536+p[3*i+2];
  for (let i=0;i<lay.length;i++) {
    const k=key(i), j=byPoint.get(k);
    if (j===undefined) byPoint.set(k,i); id[i]=j??i;
  }
  // Pair the sides within one level first: where a verge lies over the edge of
  // the road, two of its triangles and one of the road share a side.
  const open=[0,1,2].map(()=>new Map<number,number>()), edges=new Map<number,number>(); let up=0;
  for (let i=0;i<src.idx.length;i+=3) {
    const a=3*src.idx[i],b=3*src.idx[i+1],c=3*src.idx[i+2];
    const turn=(p[b]-p[a])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c]-p[a]);
    if (!turn) continue;
    up||=Math.sign(turn);
    const c0=lay[src.idx[i]], own=open[c0===11?2:low.has(c0)?1:0];
    for (let j=0;j<3;j++) {
      const u=id[src.idx[i+j]], v=id[src.idx[i+(j+1)%3]];
      if (!own.delete(v*n+u)) own.set(u*n+v,i+j);
    }
  }
  for (const own of open) for (const [e,at] of own) if (!edges.delete((e%n)*n+Math.floor(e/n))) edges.set(e,at);
  // Walk against the triangles, so that the filling faces up as they do.
  const next=new Map<number,number[]>();
  for (const [e,at] of edges) {
    const u=Math.floor(e/n), v=e%n, x=p[3*u]===p[3*v], z=p[3*u+2]===p[3*v+2];
    if (x && !(p[3*u]%25600) || z && !(p[3*u+2]%25600)) continue;
    const l=next.get(v); if (l) l.push(at); else next.set(v,[at]);
  }
  const extra:number[]=[], add:number[]=[], addLay:number[]=[], made=new Map<number,number>();
  const after=(at:number)=>at%3===2?at-2:at+1, start=(at:number)=>id[src.idx[at]];
  // One vertex of the wanted level at a corner: that of the neighbours, else a new one.
  const corner=(q:number,down:boolean,ring:number[],cls:number)=>{
    for (const at of ring) for (const v of [src.idx[at],src.idx[after(at)]]) if (id[v]===q && low.has(lay[v])===down && lay[v]!==11) return v;
    const k=2*q+ +down; let v=made.get(k);
    if (v===undefined) {
      v=lay.length+addLay.length; made.set(k,v); addLay.push(cls);
      const from=ring.map(at=>[src.idx[at],src.idx[after(at)]]).flat().find(v=>id[v]===q)!;
      add.push(p[3*q],Math.max(0,p[3*from+1]+(lay[from]===11?(down?60:72):low.has(lay[from])===down?0:down?-12:12)),p[3*q+2]);
    }
    return v;
  };
  // A hole can end at the tile border, where it has no side of its own. Follow
  // those from their first corner, and let the border close them.
  const come=new Set<number>(); for (const l of next.values()) for (const at of l) come.add(start(at));
  const rim=(u:number,v:number)=>p[3*u]===p[3*v] && !(p[3*u]%25600) || p[3*u+2]===p[3*v+2] && !(p[3*u+2]%25600);
  const first=[...next].filter(([u])=>!come.has(u)), rest=[...next].filter(([u])=>come.has(u));
  for (const [from,list] of [...first,...rest]) while (list.length) {
    const ring=[list.pop()!], seen=[from];
    let q=start(ring[0]);
    while (q!==from && ring.length<48) {
      const l=next.get(q); if (!l?.length || seen.includes(q)) break;
      // More than one hole meets here: take the way that turns back most sharply.
      let best=0;
      if (l.length>1) {
        const o=seen[seen.length-1], ang=(t:number)=>{
          const x0=p[3*o]-p[3*q],z0=p[3*o+2]-p[3*q+2],x1=p[3*t]-p[3*q],z1=p[3*t+2]-p[3*q+2];
          return Math.abs(Math.atan2(x0*z1-z0*x1,x0*x1+z0*z1));
        };
        for (let j=1;j<l.length;j++) if (ang(start(l[j]))<ang(start(l[best]))) best=j;
      }
      seen.push(q); ring.push(l.splice(best,1)[0]); q=start(ring[ring.length-1]);
    }
    if (q!==from && ring.length>1 && !seen.includes(q) && rim(from,q)) seen.push(q);
    else if (q!==from || ring.length<3) {
      // A dead end. Its other sides may belong to a hole that does close.
      for (let j=1;j<ring.length;j++) next.get(seen[j])!.push(ring[j]);
      continue;
    }
    let ax=0,wet=0,lows=0,cls=-1,clsLow=-1;
    for (let j=1;j+1<seen.length;j++) ax+=(p[3*seen[j]]-p[3*from])*(p[3*seen[j+1]+2]-p[3*from+2])-(p[3*seen[j]+2]-p[3*from+2])*(p[3*seen[j+1]]-p[3*from]);
    for (const at of ring) { const c=lay[src.idx[at]]; if (c===11) wet++; else if (low.has(c)) { lows++; clsLow=c; } else cls=c; }
    if (Math.abs(ax)>10000) continue;   // over half a square metre is no sliver
    if (wet===ring.length) {
      const v=ring.map(at=>src.idx[at]); if (seen.length>v.length) v.push(src.idx[after(ring[ring.length-1])]);
      if (ax*up>0) for (let j=1;j+1<v.length;j++) pond.push(v[0],v[j],v[j+1]);
      continue;
    }
    if (ax*up<0 && !wet) {
      // Not a hole but a flap: the verge lies over the edge of the road. Give
      // its free sides an upright face down to the road.
      if (lows) for (const at of ring) {
        const h=src.idx[at], g=src.idx[after(at)]; if (low.has(lay[h])) continue;
        const a=corner(id[h],true,ring,clsLow), b=corner(id[g],true,ring,clsLow);
        skirts.push(a,b,g,a,g,h);
      }
      continue;
    }
    const down=lows>ring.length-wet-lows, c=down?clsLow:cls;
    const v=seen.map(q=>corner(q,down,ring,c));
    // Cut off the ear with the shortest new side: a long narrow hole becomes a zigzag.
    const left=seen.slice(), sign=ax<0?-1:1;
    while (left.length>2) {
      const m=left.length; let best=0, least=Infinity;
      for (let j=0;j<m;j++) {
        const a=3*left[(j+m-1)%m],b=3*left[j],c=3*left[(j+1)%m];
        const turn=((p[b]-p[a])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c]-p[a]))*sign;
        const len=(p[c]-p[a])**2+(p[c+2]-p[a+2])**2+(turn<0?1e12-turn:0);
        if (len<least) { least=len; best=j; }
      }
      extra.push(v[(best+m-1)%m],v[best],v[(best+1)%m]);
      left.splice(best,1); v.splice(best,1);
    }
  }
  if (!extra.length && !addLay.length) return {pos:p,lay,idx,skirts,wet:pond};
  const total=lay.length+addLay.length;
  const pos=new Uint16Array(3*total), layers=new Uint8Array(total);
  pos.set(p); pos.set(add,p.length); layers.set(lay); layers.set(addLay,lay.length);
  const out=new (total>65535 || idx instanceof Uint32Array ? Uint32Array : Uint16Array)(idx.length+extra.length);
  out.set(idx); out.set(extra,idx.length);
  return {pos,lay:layers,idx:out,skirts,wet:pond};
}

// Identify corners shared by road and verge in plan, then pair opposite
// edges. Reuse the surface indices so even late ramp drops affect both.
// No extra vertex buffer, material or draw. Runs in the structures worker.
export function joinSteps({pos:p,lay,idx}: Surface, low: Set<number>) {
  const id=new Uint32Array(lay.length), byPoint=new Map<number,number>();
  const key=(i:number)=>p[3*i]*65536+p[3*i+2];
  for (let i=0;i<lay.length;i++) if (low.has(lay[i])) byPoint.set(key(i),i+1);
  if (!byPoint.size) return idx;
  for (let i=0;i<lay.length;i++) if (!low.has(lay[i]) && lay[i]!==11) {
    const k=key(i), r=byPoint.get(k);
    if (r) { id[i]=r; id[r-1]=r; }
  }
  for (let i=0;i<lay.length;i++) if (low.has(lay[i])) id[i]=id[byPoint.get(key(i))!-1];
  const edges=new Map<number,number>(), stride=lay.length+1, steps:number[]=[];
  for (let i=0;i<idx.length;i+=3) {
    const u=id[idx[i]], v=id[idx[i+1]], w=id[idx[i+2]];
    if (!(u&&v || v&&w || w&&u)) continue;
    for (let j=0;j<3;j++) {
      const a=idx[i+j], b=idx[i+(j+1)%3], x=id[a], z=id[b];
      if (!x || !z || x===z) continue;
      const reverse=z*stride+x, prior=edges.get(reverse);
      if (prior===undefined) { edges.set(x*stride+z,i+j); continue; }
      edges.delete(reverse);
      const c=idx[prior], d=idx[prior%3===2?prior-2:prior+1];
      if (low.has(lay[a])===low.has(lay[c])) continue;
      // Follow each top edge in reverse. Finish each face on the
      // verge so its flat material attribute comes from the high side.
      if (low.has(lay[a])) steps.push(b,a,d,b,d,c);
      else steps.push(d,c,b,d,b,a);
    }
  }
  if (!steps.length) return idx;
  const result=new (idx instanceof Uint32Array ? Uint32Array : Uint16Array)(idx.length+steps.length);
  result.set(idx); result.set(steps,idx.length);
  return result;
}
