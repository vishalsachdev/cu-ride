import * as THREE from 'three';
import type { Ctx, TileData } from '../core/types';
import { MeshAcc, box } from './structures_geo';
import { solarRuns, pads } from './land_map';

type RGB = [number,number,number];
const alloy:RGB=[.38,.43,.45], iron:RGB=[.048,.053,.05], yellow:RGB=[.8,.34,.018];
const uv=[0,0,0,1,1,1,1,0];

// All dimensions are illustrative. Each pad is an unobstructed disc of lk 4.
// Draw in local coordinates then rotate the complete model into place.
function equipment(m:MeshAcc, kind:string,x:number,y:number,z:number,angle:number) {
  const first=m.p.length, c=Math.cos(angle), s=Math.sin(angle);
  const block=(a:number,b:number,d:number,w:number,h:number,l:number,color:RGB)=>
    box(m,a,b,d,1,0,w,l,h,1,color);
  if (kind==='container') {
    const blue:RGB=[.052,.145,.215];
    block(0,1.23,0,6,2.58,2.4,blue);
    for (const side of [-1,1]) {
      for (let a=-2.8;a<2.9;a+=.3) block(a,1.24,side*1.21,.13,2.35,.05,[.065,.17,.24]);
      for (const b of [.08,2.48]) block(0,b,side*1.21,6.06,.13,.11,blue);
      for (const d of [-.84,-.18,.18,.84]) block(side*3.04,1.24,d,.07,2.39,.045,alloy);
    }
  } else if (kind==='digger') {
    for (const side of [-1,1]) {
      block(-.68,.32,side*.91,3.5,.76,.53,iron);
      for (let a=-2.2;a<1;a+=.34) block(a,.33,side*1.185,.18,.49,.05,[.12,.12,.105]);
    }
    block(-.85,.88,0,2.96,.45,2.1,iron);
    block(-1.4,1.4,0,2.3,.85,2.24,yellow);
    block(-.52,2.02,-.6,1.42,1.58,1.04,[.036,.096,.13]);
    block(-.52,2.86,-.6,1.55,.14,1.19,yellow);
    for (const a of [-1.21,.17]) for(const d of [-1.11,-.09]) block(a,2,d,.083,1.7,.085,iron);
    // Excavator boom and stick, swept in the vertical plane.
    const arm=(a:number,b:number,u:number,v:number,r:number,color:RGB) => {
      const l=Math.hypot(u-a,v-b), da=(v-b)*r/l, db=(a-u)*r/l;
      const corners=[[a-da,b-db],[a+da,b+db],[u+da,v+db],[u-da,v-db]];
      const p=(i:number,side:number)=>[...corners[i%4],.48+side*r];
      for(let i=0;i<4;i++) m.quad(p(i,-1),p(i+1,-1),p(i+1,1),p(i,1),uv,color);
      for(const k of [-1,1]) m.quad(p(0,k),p(1,k),p(2,k),p(3,k),uv,color);
    };
    arm(-.6,1.32,1.16,3.61,.22,yellow); arm(1.12,3.6,2.83,3,.19,yellow);
    arm(2.78,3.21,3.33,.63,.16,yellow); arm(.28,1.22,1.29,3.37,.065,alloy);
    arm(3.07,3.07,3.53,1.43,.07,iron);
    block(3.17,.33,.48,1.04,.72,1.21,iron);
    for (let i=0;i<5;i++) block(2.57,.105,i*.25,.32,.16,.12,alloy);
  } else if (kind==='gravel') {
    for(let i=0;i<11;i++) {
      const p=(j:number,r:number,h:number)=>{
        const a=j*2*Math.PI/11;
        return [r*Math.cos(a)+h*.16,h,r*Math.sin(a)*.86];
      };
      const k=.21+.04*Math.sin(i*13+x);
      m.quad(p(i,2.38,-.17),p(i+1,2.38,-.17),p(i+1,.31,1.45),p(i,.31,1.45),uv,[k,k*.92,k*.8]);
    }
    block(.23,1.43,0,.64,.06,.55,[.24,.22,.195]);
  } else if (kind==='pipes') {
    for (const a of [-1.5,1.5]) block(a,.06,0,.15,.22,2.1,[.24,.15,.085]);
    for(let j=0;j<5;j++) {
      const p=(a:number,i:number,r:number)=>[a,(j<3?.48:1.035)+r*Math.sin(i*Math.PI/5),
        (j<3?j-1:j-3.5)*.65+r*Math.cos(i*Math.PI/5)];
      for(let i=0;i<10;i++) {
        m.quad(p(-2,i,.32),p(2,i,.32),p(2,i+1,.32),p(-2,i+1,.32),uv,alloy);
        m.quad(p(-2,i,.25),p(2,i,.25),p(2,i+1,.25),p(-2,i+1,.25),uv,iron);
        for(const a of [-2,2]) m.quad(p(a,i,.32),p(a,i+1,.32),p(a,i+1,.25),p(a,i,.25),uv,[.61,.6,.54]);
      }
    }
  } else {
    for (const a of [-1.1,1.1]) {
      block(a,.06,0,.35,.18,1.2,iron); block(a,.64,0,.11,1.2,.11,alloy);
    }
    for (const b of [.65,1.1]) for(let i=-4;i<=4;i++)
      block(i*.35,b,.12,.35,.29,.1,i%2?[.98,.102,.012]:[.9,.9,.87]);
  }
  for (const a of [m.p,m.n]) for(let i=first;i<a.length;i+=3) {
    const u=a[i],v=a[i+2];
    a[i]=u*c-v*s; a[i+2]=u*s+v*c;
    if (a===m.p) { a[i]+=x; a[i+1]+=y; a[i+2]+=z; }
  }
}

// Visible perimeter breaks/edges in the same USDA image as the rows. Leave access gaps.
// Fence type, height and post spacing are illustrative.
const fences=[
  [[-1610,4198],[-1632,4481],[-880,4484],[-880,4348]],
  [[-880,4328],[-880,4196],[-1610,4198]],
  [[-1443,2954],[-1498,3095],[-1540,3353],[-1423,3336],[-1423,3223],[-1143,3223],
    [-1151,3170],[-1238,3076],[-1237,3015],[-1189,3015],[-1192,2957],[-1349,2955]],
  [[-1361,2955],[-1443,2954]]
];

function fenceSegments() {
  const by=new Map<string,number[][]>();
  for(const line of fences) for(let i=1;i<line.length;i++) {
    const [a,b]=line[i-1], [u,v]=line[i], n=Math.ceil(Math.hypot(u-a,v-b)/4);
    const dx=(u-a)/n,dz=(v-b)/n;
    for(let j=0;j<n;j++) {
      const x=a+j*dx,z=b+j*dz,key=Math.floor((x+dx/2)/256)+'_'+Math.floor((z+dz/2)/256);
      if (!by.has(key)) by.set(key,[]);
      by.get(key)!.push([x,z,x+dx,z+dz]);
    }
  }
  return by;
}

// One inclined unit face at both levels. A shallow south pitch on the long N-S
// strings keeps their real alignment. Each table is seated independently.
function rack(detail:boolean) {
  const m=new MeshAcc();
  const face=(u:number,v:number,h=0)=>[u,1.44-.98*v+h,v];
  const strip=(a:number,b:number,c:number,d:number,color:RGB,h=0)=>
    m.quad(face(a,b,h),face(a,d,h),face(c,d,h),face(c,b,h),uv,color);
  strip(-.5,-.5,.5,.5,[.027,.066,.125]);
  m.quad(face(-.5,.5),face(-.5,.5,-.085),face(.5,.5,-.085),face(.5,.5),uv,alloy);
  if(detail) {
    for(const u of [-.495,-.25,0,.25,.495]) strip(u-.004,-.5,u+.004,.5,[.19,.265,.32],.01);
    for(const v of [-.495,0,.495]) strip(-.5,v-.004,.5,v+.004,[.155,.22,.26],.012);
    for(const u of [-.29,.29]) box(m,u,.56,0,1,0,.026,.031,1.7,1,alloy);
    box(m,0,1.365,0,1,0,.97,.046,.106,1,alloy);
  }
  return m.geometry();
}

export function landDetail(ctx:Ctx) {
  const fence=fenceSegments();
  const material=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.83});
  const glass=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.36,metalness:.19});
  const geometry=[rack(false),rack(true)];
  const built=new Map<string,THREE.Mesh>();
  const rows=new Set<string>();
  const farms=[true,false].map(south=>({
    south, x:south?-1300:-1330,z:south?4340:3140, meshes:[] as THREE.InstancedMesh[],
    queue:[] as number[][], runs:solarRuns.filter(r=>(r[2]>0)===south)
  }));
  function update() {
    const p=ctx.camera?.position ?? ctx.player.pos;
    for(const farm of farms) {
      const distance=Math.hypot(farm.x-p.x,farm.z-p.z);
      if(distance<1100 && !farm.meshes.length && !farm.queue.length) {
        // Build once per farm. Small instanced batches keep the detailed level local.
        const groups=new Map<number,number[]>();
        for(const [a,b,len] of farm.runs) {
          const n=Math.max(1,Math.round(Math.abs(len)/(farm.south?4:6))), step=Math.abs(len)/n;
          for(let i=0;i<n;i++) {
            const u=step*(i+.5),x=a+(farm.south?0:u),z=b+(farm.south?u:0);
            const key=Math.floor(x/128)*256+Math.floor(z/128);
            if(!groups.has(key)) groups.set(key,[]);
            groups.get(key)!.push(x,z,step);
          }
        }
        const dist=(a:number[])=>Math.hypot(p.x-a[0],p.z-a[1]);
        farm.queue=Array.from(groups.values()).sort((a,b)=>dist(b)-dist(a));
      }
      if(distance<1100 && farm.queue.length) {
        // Prioritize the closest rows and spread first upload over several frames.
        const matrix=new THREE.Matrix4(), center=new THREE.Vector3();
        for(let j=0;j<2 && farm.queue.length;j++) {
          const batch=farm.queue.pop()!;
          const mesh=new THREE.InstancedMesh(geometry[0],glass,batch.length/3);
          const bounds=new THREE.Box3();
          for(let i=0;i<batch.length;i+=3) {
            const x=batch[i],z=batch[i+1],step=batch[i+2];
            center.set(x,ctx.heights.at(x,z)+.12,z);
            matrix.makeScale(farm.south?2.76:step-.05,1,farm.south?step-.05:2.76);
            mesh.setMatrixAt(i/3,matrix.setPosition(center));
            bounds.expandByPoint(center);
          }
          mesh.name='solar'; mesh.receiveShadow=true;
          // Bound both levels, including the posts, without a second matrix scan.
          mesh.boundingSphere=bounds.expandByScalar(5).getBoundingSphere(new THREE.Sphere());
          ctx.scene.add(mesh); farm.meshes.push(mesh);
        }
      }
      for(const mesh of farm.meshes) {
        mesh.visible=distance<1100;
        const sphere=mesh.boundingSphere!;
        const near=mesh.visible && sphere.distanceToPoint(p)<(ctx.quality==='low'?90:155);
        mesh.geometry=geometry[+near]; mesh.castShadow=near;
      }
    }
  }
  function onTile(t:TileData) {
    // Same source runs and orientation as the instanced tables. Clip at
    // tile seams so unloading either neighbour cannot open a hole in this one.
    const row:number[]=[];
    for(const [x,z,len] of solarRuns) {
      if(len>0 && x>=t.ox && x<t.ox+256) {
        const lo=Math.max(z+.025,t.oz), hi=Math.min(z+len-.025,t.oz+256);
        if(hi>lo) row.push(x,lo,x,hi);
      } else if(len<0 && z>=t.oz && z<t.oz+256) {
        const lo=Math.max(x+.025,t.ox), hi=Math.min(x-len-.025,t.ox+256);
        if(hi>lo) row.push(lo,z,hi,z);
      }
    }
    if(row.length) { ctx.solids.addSegments(t.key,'panels',row); rows.add(t.key); }
    const segments=fence.get(t.key);
    const local=pads.filter(([,x,z])=>x>=t.ox && x<t.ox+256 && z>=t.oz && z<t.oz+256);
    if(!segments && !local.length) return;
    const m=new MeshAcc(), lines:number[]=[], circles:number[]=[];
    for(const [kind,x,z,a] of local) {
      equipment(m,kind,x,ctx.groundAt(x,z),z,a);
      const r=kind==='gravel'?2.1:kind==='barrier'?.38:1.2;
      const end=kind==='digger'?3:kind==='container'?2:kind==='gravel'?0:1;
      for(let i=-end;i<=end;i++) circles.push(x+i*Math.cos(a),z+i*Math.sin(a),r);
    }
    for(const [x,z,X,Z] of segments??[]) {
      // Leave mapped entrances, paths and panel pads clear, including across tile seams.
      let blocked=false;
      for(let i=0;i<=10;i++) {
        const u=Math.floor(x+(X-x)*i/10)-t.ox,v=Math.floor(z+(Z-z)*i/10)-t.oz;
        if(u<0 || u>=256 || v<0 || v>=256) continue;
        const k=v*256+u,s=t.sf[k];
        if(s<=6 || s===11 || (t as TileData & {lk?:Uint8Array}).lk?.[k]===7) blocked=true;
      }
      if(blocked) continue;
      const y=ctx.heights.at(x,z)+.12, Y=ctx.heights.at(X,Z)+.12;
      box(m,x,y+.79,z,1,0,.065,.065,2.04,1,alloy,false);
      for(const h of [.24,.72,1.19,1.74])
        m.quad([x,y+h,z],[X,Y+h,Z],[X,Y+h+.034,Z],[x,y+h+.034,z],uv,[.16,.18,.17]);
      lines.push(x,z,X,Z);
    }
    if(m.empty) return;
    if(lines.length) ctx.solids.addSegments(t.key,'solar',lines);
    if(circles.length) ctx.solids.addCircles(t.key,'work',circles);
    const mesh=new THREE.Mesh(m.geometry(),material);
    mesh.name=local.length?'work':'solar fence'; mesh.receiveShadow=true; mesh.castShadow=!!local.length;
    ctx.scene.add(mesh); built.set(t.key,mesh);
  }
  function remove(key:string) {
    if(rows.delete(key)) ctx.solids.remove(key,'panels');
    const mesh=built.get(key); if(!mesh) return;
    ctx.scene.remove(mesh); mesh.geometry.dispose(); built.delete(key);
    ctx.solids.remove(key,'solar'); ctx.solids.remove(key,'work');
  }
  return {onTile,update,remove,dispose(){
    for(const key of rows) remove(key);
    for(const key of built.keys()) remove(key);
    for(const farm of farms) for(const mesh of farm.meshes) {ctx.scene.remove(mesh); mesh.dispose();}
    geometry.forEach(g=>g.dispose()); material.dispose(); glass.dispose();
  }};
}
