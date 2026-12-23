import * as THREE from 'three';

// Only edges shared with the hidden torso are shoulder cuts. The wrist
// rings remain untouched. Use the very same rim indices for every pose.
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
  const caps:number[]=[], rims:number[][]=[[],[]];
  for (const [a,b] of edges.values()) {
    const side=Number(p.getX(a)>0);
    rims[side].push(a);
    caps.push(b,a,n+side);
  }
  if (!rims.every(r=>r.length>=3)) return;
  // A rounded end with the jacket's colour, weave and fold deltas.
  // Each centre follows the upper arm like the nearest rim vertex.
  function extend(a: THREE.BufferAttribute, name='') {
    const size=a.itemSize;
    const data=a.array instanceof Uint16Array ? new Uint16Array((n+2)*size) : new Float32Array((n+2)*size);
    data.set(a.array);
    for (const [side,ring] of rims.entries()) {
      for (let j=0;j<size;j++) {
        const mean=ring.reduce((v,i)=>v+a.getComponent(i,j),0)/ring.length;
        data[(n+side)*size+j]=name.startsWith('skin') ? a.getComponent(ring[0],j) : mean;
      }
      if (name==='position'||name==='normal') {
        const dir=new THREE.Vector3(side ? -.48 : .48,.86,.2).normalize();
        if (name==='position') dir.multiplyScalar(.045).add(new THREE.Vector3().fromArray(data,(n+side)*3));
        dir.toArray(data,(n+side)*3);
      }
    }
    return new THREE.BufferAttribute(data,size);
  }
  for (const [name,a] of Object.entries(g.attributes)) g.setAttribute(name,extend(a as THREE.BufferAttribute,name));
  for (const list of Object.values(g.morphAttributes)) if (list)
    for (let i=0;i<list.length;i++) list[i]=extend(list[i] as THREE.BufferAttribute);
  const joined=new Uint16Array(ix.length+caps.length);
  joined.set(ix); joined.set(caps,ix.length);
  g.setIndex(new THREE.BufferAttribute(joined,1));
  g.setDrawRange(0,ix.length);
}
