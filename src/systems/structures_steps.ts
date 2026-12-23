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
