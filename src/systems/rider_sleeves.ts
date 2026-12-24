import * as THREE from 'three';

// rings of the round end: turn from its edge to its top (rad), share of the plain circle, share of the mean shade and folds. The first two stand below and above the teeth of the cut
const RINGS=[[0,0,0],[0,0,.5],[.4,.4,1],[.8,.8,1],[1.2,1,1]];
const V=THREE.Vector3;

/**
 * First person hides the torso, so each sleeve ends at the shoulder. The cut runs along triangles and is ragged. Put a round end
 * over it that begins below the lowest tooth, a hair outside the cloth, so the sleeve looks whole when the bar is turned far or the rider looks down or aside.
 * Only edges shared with the hidden torso are cuts; the wrists stay open. New vertices follow the same bones and folds as the rim beside them.
 */
export function closeSleeves(g: THREE.BufferGeometry, body: number) {
  const ix=g.index!.array, p=g.getAttribute('position'), n=p.count;
  const torso=new Uint8Array(n);
  for (let i=0;i<body;i++) torso[ix[i]]=1;
  const edges=new Map<number,[number,number]>();
  for (let i=body;i<ix.length;i+=3) for (let j=0;j<3;j++) {
    const a=ix[i+j], b=ix[i+(j+1)%3];
    if (!torso[a] || !torso[b]) continue;
    if (!edges.delete(b*n+a)) edges.set(a*n+b,[a,b]);
  }
  const at=(i:number)=>new V(p.getX(i),p.getY(i),p.getZ(i));
  const place=(i:number)=>p.getX(i)+'_'+p.getY(i)+'_'+p.getZ(i);
  // one entry per new vertex: the rim vertex it copies, its place and its normal
  const from:number[]=[], even:number[]=[], rims:number[][]=[], pos:THREE.Vector3[]=[], nor:THREE.Vector3[]=[], caps:number[]=[];
  for (const side of [-1,1]) {
    // the edges in order round the arm (seams double some vertices, so compare places)
    const next=new Map<string,[number,number]>();
    for (const e of edges.values()) if (p.getX(e[0])*side>0) next.set(place(e[0]),e);
    const loop:[number,number][]=[];
    for (let e=next.values().next().value; e; e=next.get(place(e[1]))) { loop.push(e); next.delete(place(e[0])); }
    if (loop.length<8 || next.size) continue;
    const N=loop.length, rim=loop.map((e)=>at(e[0])), c=new V(), up=new V();
    for (const q of rim) c.addScaledVector(q,1/N);
    rim.forEach((q,i)=>up.add(q.clone().sub(c).cross(rim[(i+1)%N].clone().sub(c))));
    up.normalize().negate(); // away from the elbow: the edges run clockwise seen from there
    const high=rim.map((q)=>q.clone().sub(c).dot(up)), top=Math.max(...high), low=Math.min(...high);
    // the outline as turn and distance, both smoothed: the cloth is folded at the armpit and the cut runs back and forth there
    const ex=rim[0].clone().sub(c).addScaledVector(up,-high[0]).normalize(), ey=up.clone().cross(ex);
    const far=rim.map((q)=>{const r=q.clone().sub(c); return Math.hypot(r.dot(ex),r.dot(ey));});
    const turn=rim.map((q,i)=>{const r=q.clone().sub(c), a=Math.atan2(r.dot(ey),r.dot(ex))+i/N*Math.PI*2; return a-Math.round(a/(Math.PI*2))*Math.PI*2;});
    const soft=(v:number[],w:number)=>v.map((_,i)=>{let s=0; for (let k=-w;k<=w;k++) s+=v[(i+k+N)%N]; return s/(2*w+1);});
    const ang=soft(turn,3).map((a,i)=>a-i/N*Math.PI*2);
    // at each turn as wide as the cloth within 12 degrees, and 3 mm more
    const wide=ang.map((a)=>Math.max(...far.filter((_,j)=>Math.cos(a-turn[j]+j/N*Math.PI*2)>.978))+.003);
    const dist=soft(wide,1).map((d,i)=>Math.max(d,wide[i]));
    const base=n+pos.length, cut=loop.map((e)=>e[0]);
    const R=far.reduce((s,q)=>s+q,0)/N;
    for (const [k,[t,plain,mean]] of RINGS.entries()) for (let i=0;i<N;i++) {
      const r=ex.clone().multiplyScalar(Math.cos(ang[i])).addScaledVector(ey,Math.sin(ang[i])).multiplyScalar(THREE.MathUtils.lerp(dist[i],R,plain));
      from.push(loop[i][0]); even.push(mean); rims.push(cut);
      pos.push(c.clone().addScaledVector(r,Math.cos(t)).addScaledVector(up,(k?top+.003:low-.006)+R*.75*Math.sin(t)));
      nor.push(r.clone().normalize().multiplyScalar(Math.cos(t)*.75).addScaledVector(up,Math.sin(t)).normalize());
    }
    from.push(loop[0][0]); even.push(1); rims.push(cut); pos.push(c.clone().addScaledVector(up,top+.003+R*.75)); nor.push(up.clone());
    for (let i=0;i<N;i++) {
      const j=(i+1)%N, [a,b]=loop[i];
      caps.push(b,a,base+i,b,base+i,base+j);
      for (let k=0;k<RINGS.length;k++) {
        const u=base+k*N+i, v=base+k*N+j;
        if (k<RINGS.length-1) caps.push(v,u,u+N,v,u+N,v+N); else caps.push(v,u,base+RINGS.length*N);
      }
    }
  }
  if (!pos.length) return;
  function extend(a: THREE.BufferAttribute, name='') {
    const size=a.itemSize, len=(n+pos.length)*size;
    const data=a.array instanceof Uint16Array ? new Uint16Array(len) : new Float32Array(len);
    data.set(a.array);
    const blend=!name || name==='color', means=new Map<number[],number[]>();
    if (blend) for (const r of new Set(rims)) means.set(r,Array.from({length:size},(_,j)=>r.reduce((s,q)=>s+a.getComponent(q,j)/r.length,0)));
    for (let i=0;i<pos.length;i++) {
      const o=(n+i)*size, m=means.get(rims[i]);
      for (let j=0;j<size;j++) data[o+j]=m ? THREE.MathUtils.lerp(a.getComponent(from[i],j),m[j],even[i]) : a.getComponent(from[i],j);
      if (name==='position') pos[i].toArray(data,o);
      if (name==='normal') nor[i].toArray(data,o);
      // the weave runs on over the end instead of being pulled into rays, away from the seams drawn at the armhole
      if (name==='aG') for (let j=0;j<3;j++) {
        const d=pos[i].getComponent(j)-p.getComponent(from[i],j);
        data[o+j]=j ? data[o+j]+d : Math.sign(data[o])*(Math.max(.26,Math.abs(data[o]))+Math.abs(d));
      }
    }
    return new THREE.BufferAttribute(data,size);
  }
  const wider=Object.entries(g.attributes).map(([name,a])=>[name,extend(a as THREE.BufferAttribute,name)] as const);
  for (const [name,a] of wider) g.setAttribute(name,a);
  for (const list of Object.values(g.morphAttributes)) if (list)
    for (let i=0;i<list.length;i++) list[i]=extend(list[i] as THREE.BufferAttribute);
  const joined=new Uint16Array(ix.length+caps.length);
  joined.set(ix); joined.set(caps,ix.length);
  g.setIndex(new THREE.BufferAttribute(joined,1));
  g.setDrawRange(0,ix.length);
}
