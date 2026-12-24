// node --expose-gc tools/phone_memory.mjs [--desktop] [--before REV] [--outer]
// Static local data. Canvas and GPU calls are stand-ins, never a browser timing.
import {execFileSync} from 'node:child_process';
import {crc32} from 'node:zlib';
import assert from 'node:assert/strict';
import { readFileSync as read } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import * as T from 'three';
import { WebGLAttributes } from 'three/src/renderers/webgl/WebGLAttributes.js';

const phone = !process.argv.includes('--desktop');
const rev = process.argv.includes('--before') ? process.argv[process.argv.indexOf('--before')+1] : '';
const src = new URL('../src/', import.meta.url).href;
const stamp = obj => crc32(JSON.stringify(obj));
const location = new URL('https://test.invalid/?phone=' + Number(phone));
registerHooks({
  resolve(id, c, next) {
    if (id.endsWith('?worker')) return { shortCircuit:true, url:'data:text/javascript,export default globalThis.TileWorker' };
    return next(id.startsWith('.') && !id.endsWith('.ts') && !id.endsWith('.json') && c.parentURL?.endsWith('.ts') ? id+'.ts' : id, c);
  },
  load(url, c, next) {
    if (url.endsWith('.json')) return { shortCircuit:true, format:'module',source:'export default '+read(new URL(url),'utf8') };
    if (!url.endsWith('.ts')) return next(url,c);
    const input = rev && url.startsWith(src)
      ? execFileSync('git',['show',rev+':src/'+url.slice(src.length)],{encoding:'utf8'})
      : read(new URL(url),'utf8');
    const source = input.replaceAll('import.meta.env.DEV','false');
    return { shortCircuit:true, format:'module', source:stripTypeScriptTypes(source,{mode:'transform'}) };
  }
});
class Canvas {
  getContext() {
    return new Proxy({
      createLinearGradient:()=>({addColorStop(){}}), createRadialGradient:()=>({addColorStop(){}}),
      getImageData: (x,y,w,h) => ({data:new Uint8ClampedArray(w*h*4)}),
      measureText: s => ({width:s.length*20, actualBoundingBoxAscent:32}),
    }, {get:(o,k) => o[k] ?? (()=>{})});
  }
}
const queued = [];
class TileWorker {
  postMessage(v, transfer) {
    const data = structuredClone(v,{transfer});
    queued.push(()=>{
      globalThis.postMessage = result => this.onmessage({data:result});
      globalThis.onmessage({data});
    });
  }
  terminate() {}
}
let reads=0, modelReads=0;
Object.assign(globalThis, { requestAnimationFrame:setImmediate, window:globalThis, self:globalThis, TileWorker, location, OffscreenCanvas:Canvas,
  document:{baseURI:location.href, createElement:()=>new Canvas()},
  createImageBitmap:async()=>({close(){}}), fetch:async url=>{
    const path = new URL(url?.url ?? url,location).pathname;
    assert.match(path,/^\/(data|tex|models|landmarks\/hero)\/[\w./-]+$/);
    if (path.endsWith('/graph.cut')) reads++;
    if (path.endsWith('/people.bin')) modelReads++;
    return new Response(read('public'+path));
  }
});
const {readCut} = await import('../src/core/cut.ts');
const {loadHeights,loadIndex,World,DATA} = await import('../src/core/world.ts');
const {createSolids} = await import('../src/core/solids.ts');
const {loadStructures,Heights} = await import('../src/systems/structures_data.ts');
const {cameraClearance} = await import('../src/systems/camera_clearance.ts');
const {createBuildings} = await import('../src/systems/buildings.ts');
await import('../src/workers/buildings.worker.ts');
const {createTraffic} = await import('../src/systems/traffic.ts');
const {GUESTS}=await import('../src/layers/guests.ts');
const {createPeople} = await import('../src/systems/people.ts');
const {createProps} = await import('../src/systems/props.ts');
const {loadGraph, edgeLen} = await import('../src/ui/geo.ts');
const {createStreets} = await import('../src/systems/bike_street.ts');
const heights=await loadHeights(), h0=heights.at, H=new Heights(await loadStructures(DATA));
let calls=0;
heights.at=(x,z)=>{ calls++; return H.fix(x,z,h0(x,z)); };
const pos=new T.Vector3(-17.1,220,-31.9), events=new Map();
const ctx={scene:new T.Scene(),camera:new T.PerspectiveCamera(60,390/844,.25,14000),
  player:{pos,speed:4,heading:-Math.PI/2}, index:await loadIndex(), heights, hidden:new Set(), tiles:new Map(), solids:createSolids(),
  quality:'high', env:{night:0,hour:16.2,wet:0}, time:0, awaitingStart:true, renderer:{initTexture(){}},
  uniforms:{uTime:{value:0},uNight:{value:0},uWind:{value:.5}},
  on(k,f){events.set(k,[...events.get(k)??[],f]);}, emit(k,d){events.get(k)?.forEach(f=>f(d));},
  surfaceAt(x,z){const t=ctx.tiles.get(Math.floor(x/256)+'_'+Math.floor(z/256));return t?.sf[Math.floor(z-t.oz)*256+Math.floor(x-t.ox)]??7;},
  groundAt(x,z){return heights.at(x,z)+(ctx.index.low.includes(ctx.surfaceAt(x,z))?0:ctx.index.kerb);}
};
cameraClearance(ctx);
const mb=n=>+(n/1e6).toFixed(3), ms=n=>+n.toFixed(4);
const graph=await loadGraph(), originalGraph=stamp([graph.nodes,graph.edges]);
const streets=createStreets(), traffic=createTraffic(ctx), buildings=createBuildings(ctx), props=createProps(ctx), people=createPeople(ctx);
const t0=performance.now();
await buildings.init(); const initMs=ms(performance.now()-t0);
await props.init(); await traffic.init(); await people.init();
streets.build(1e6);
assert(streets.ready && streets.nearest(pos.x,pos.z,50));
const assist=stamp([[-256,-256],[-.01,-.01],[4096,2048],[-2049,510],[1450,-757],[-17,-31]]
  .flatMap(([x,z])=>[10,64,128].map(d=>JSON.stringify(streets.nearest(x,z,d,1.5)))));
const tile=async (tx,tz)=>{
  const key=tx+'_'+tz, {meta,arrays}=await readCut(DATA+'t/'+key+'.cut');
  return {tx,tz,key,ox:tx*256,oz:tz*256,live:true,done:true,meta,...arrays};
};
const tiles=[], radius=process.argv.includes('--outer') ? 2 : 1;
for(let x=-1-radius;x<radius;x++) for(let z=-1-radius;z<radius;z++) {
  const t=await tile(x,z); tiles.push(t); ctx.tiles.set(t.key,t);
}
const sizes=attrs=>[...new Set([...attrs].map(a=>a?.array?.buffer))].reduce((n,b)=>n+(b?.byteLength??0),0);
const attributes=root=>{
  const attrs=new Set();
  root.traverse(o=>{if(o.geometry) for(const a of [o.geometry.index,...Object.values(o.geometry.attributes),o.instanceColor,o.instanceMatrix]) if(a) attrs.add(a);});
  return attrs;
};
let uploads=0;
const gpu=WebGLAttributes({createBuffer:()=>({}),bindBuffer(){},bufferData(){uploads++;},bufferSubData(){}});
function upload(attrs) {
  for(const a of attrs) gpu.update(a,0);
  const n=uploads;
  for(const a of attrs) gpu.update(a,0);
  assert.equal(uploads,n);
}
function checkBuffers(root) {
  const attrs=attributes(root), before=sizes(attrs);
  upload(attrs);
  return [mb(before),mb(sizes(attrs))];
}
let sync=0; calls=0;
for(const t of tiles) {
  const a=performance.now(), job=buildings.onTile(t); sync+=performance.now()-a;
  queued.shift()?.(); await job;
}
const gridCalls=calls, first=ctx.scene.children.find(o=>o.geometry?.attributes.aI);
assert(first);
const shader={uniforms:{},vertexShader:'',fragmentShader:''};
first.material.onBeforeCompile(shader);
const textures=['tC','tA','tN','tF'].map(k=>shader.uniforms[k].value);
function texBytes(tex) {
  const bytes=()=>mb(tex.reduce((s,t)=>s+(t.image.data?.byteLength??0),0));
  const before=bytes();
  for(const t of tex) t.onUpdate?.(t);
  return [before,bytes()];
}
const buildingBuffers=ctx.scene.children.filter(o=>o.geometry?.attributes.aI);
const checkList=list=>checkBuffers({traverse:fn=>list.forEach(fn)});
function fingerprint(list) {
  let sum=0;
  for(const a of attributes({traverse:fn=>list.forEach(fn)})) sum=crc32(a.array,sum);
  return sum;
}
const walls=fingerprint(buildingBuffers);
const bmb=checkList(buildingBuffers), tris=buildingBuffers.reduce((s,o)=>s+o.geometry.index.count/3,0);
const tmb=texBytes(textures);
const b=tiles[0].meta.b.find(b=>!['roof','carport'].includes(b.c));
assert(!ctx.solids.free(tiles[0].ox+b.p[0]/100,tiles[0].oz+b.p[1]/100,.2));
for(const t of tiles) {await props.onTile(t); people.onTile(t); await traffic.onTile(t);}
const propList=[...PROPS.recs.values()].flatMap(r=>[r.tall,r.tallLo,r.signs,r.small,r.fx,r.clear]).filter(Boolean);
const furniture=fingerprint(propList), pm=checkList(propList);
const propShader={uniforms:{},vertexShader:'',fragmentShader:''};
ctx.scene.getObjectByName('street props stand-in').material.onBeforeCompile(propShader);
const propTextures=texBytes(['tC','tN','tA'].map(k=>propShader.uniforms[k].value));
people.update(1/60);
const titleReads=modelReads;
const center=ctx.tiles.get('-1_-1');
center.done=false;
ctx.awaitingStart=false; ctx.emit('start',{}); people.update(1/60);
if(phone && !rev) {await wait(10);assert(!__people.net && !modelReads);}
center.done=true; people.update(1/60);
for(let i=0;i<500 && __people.lods.length<2+(__people.model?.arch.length??0)*(phone && !titleReads ? 1 : 2);i++) await wait(10);
assert(__people.model);
assert.equal(__people.lods.length,2+__people.model.arch.length*(phone && !titleReads ? 1 : 2));
const anim=texBytes([__people.model.anim]);
const cars=checkBuffers(ctx.scene.getObjectByName('traffic')), walkers=checkBuffers(ctx.scene.getObjectByName('people'));
const times=[[],[]], parts={tStep:0,tRender:0,tPre:0,tCyc:0}, count=600;
for(let i=0;i<count+180;i++){
  ctx.time+=1/60; pos.x=-17.1-i/15; ctx.camera.position.copy(pos); ctx.camera.rotation.y=Math.PI/2;
  props.update(1/60);
  const a=performance.now();traffic.update(1/60);const c=performance.now();people.update(1/60);const d=performance.now();
  if(i>=180){times[0].push(c-a);times[1].push(d-c);for(const k in parts) parts[k]+=__traffic[k]/count;}
}
for(const k in parts) parts[k]=ms(parts[k]);
assert(!__traffic.errors && __traffic.live && __people.ags.some(a=>a.on));
assert(__traffic.stops().every(n=>n>0));
const raw=await readCut(DATA+'graph.cut'); edgeLen(graph.edges[0]);
const signatures={walls,furniture,assist,parking:stamp(__traffic.parked()),
  traffic:stamp(__traffic.vehicles().map(v=>[v.x,v.z,v.h,v.v])),people:stamp(__people.ags.filter(a=>a.on).map(a=>[a.x,a.z]))};
const violations=[__traffic.stopRuns,__traffic.redRuns,__traffic.knocks];
for(let i=0;i<3;i++) {globalThis.gc?.();await wait(30);}
console.log({phone,radius,reads,titleReads,initMs,buildingSyncMs:ms(sync/tiles.length),gridCalls,tris,
  signatures,violations,propTextures,buildingMB:bmb,buildingTexturesMB:tmb,propsMB:pm,carsMB:cars,peopleMB:walkers,animationMB:anim,
  tileMB:mb(tiles.reduce((s,t)=>s+t.sf.buffer.byteLength,0)),heightMB:mb(heights.data.buffer.byteLength),
  vehicles:__traffic.live,target:__traffic.target,people:__people.ags.filter(a=>a.on).length,controls:__traffic.stops(),
  medianMs:times.map(t=>ms(t.sort((a,b)=>a-b)[count/2])),parts,
  heapMB:mb(process.memoryUsage().heapUsed),arrayMB:mb(process.memoryUsage().arrayBuffers)});
if(!rev) {
  assert.deepEqual(violations,[0,0,0]);
  // Compare with the original code on the same campus tiles.
  if(radius===1) assert.deepEqual({walls,furniture,assist,parking:signatures.parking},
    {walls:3152556719,furniture:1793015531,assist:827201855,parking:3254616376});
  if(radius===2) {
    assert.deepEqual(__traffic.stops(),[93,10]);
    assert.deepEqual({walls,furniture,assist,parking:signatures.parking},
      {walls:2238907088,furniture:1744828565,assist:827201855,parking:3204370020});
  } else {
    assert.deepEqual(__traffic.stops(),[22,6]);
    if(!phone) assert.deepEqual([signatures.traffic,signatures.people],[2131183698,1671696487]);
  }
  assert.equal(reads,1); assert.equal(graph.edges,raw.meta.edges);
  assert.equal(stamp([graph.nodes,graph.edges]),originalGraph);
  assert(!graph.edges.some(e=>'len' in e || 'cum' in e));
  if(phone) {
    assert.equal(titleReads,0); assert(__traffic.target<=28); assert(__people.ags.length<=96);
    for(const [,after] of [bmb,tmb,pm,propTextures,anim]) assert.equal(after,0);
    assert(cars[1]<cars[0] && walkers[1]<walkers[0]);
  } else {assert.equal(titleReads,1);assert.equal(__people.ags.length,224);}
}
if (!rev) {
  const look={body:__people.model.arch.length-1,top:0x11,coat:0x44,legs:0x22,hair:2};
  GUESTS.add({x:pos.x-5,z:pos.z,face:0,look});
  people.update(1/60);
  assert(__people.ags.some(a=>a.on && a.lead===-2 && a.look.arch===look.body && a.drawn>0));
  GUESTS.clear();
  pos.set(2000,220,2000);
  traffic.update(1/60); people.update(1/60);
  assert(!__people.ags.some(a=>a.on) && !__traffic.live);
  pos.set(-17,220,-31);
}
for(const t of tiles) {
  t.live=false; ctx.tiles.delete(t.key);
  for(const s of [traffic,props,people,buildings]) s.offTile(t);
  ctx.solids.remove(t.key);
}
// Revisit the same key before the previous worker finishes. Deliver newest first.
const old=await tile(-1,-1), next=await tile(-1,-1);
const late=buildings.onTile(old); old.live=false; buildings.offTile(old); ctx.solids.remove(old.key);
const fresh=buildings.onTile(next);
queued.pop()(); await fresh;
const meshes=()=>ctx.scene.children.filter(o=>o.geometry?.attributes.aI);
assert.equal(meshes().length,1);
const one=meshes()[0]; assert(one.geometry.attributes.position.array.length);
checkBuffers(one); queued.shift()(); await late; assert.deepEqual(meshes(),[one]);
buildings.offTile(next);assert(!meshes().length);
ctx.solids.remove(next.key);
if(!rev) {
  // A parking job paused in lanes() must not remove the new visit's solids.
  const net=__traffic.net, original=net.lanes;
  const paused=Promise.withResolvers(), entered=Promise.withResolvers();
  net.lanes=()=>{entered.resolve();return paused.promise;};
  const departed=await tile(-1,-1), obsolete=traffic.onTile(departed);
  await entered.promise; departed.live=false; traffic.offTile(departed); net.lanes=original;
  ctx.solids.addCircles(departed.key,'traffic',[-17,-31,1]);
  paused.resolve(new Map()); await obsolete;
  assert(!ctx.solids.free(-17,-31,.25)); ctx.solids.remove(departed.key);
  // Compare the quick rejection with the full correction at and outside bridges.
  for(let x=ctx.index.x0*256;x<ctx.index.x1*256;x+=32)
    for(let z=ctx.index.z0*256;z<ctx.index.z1*256;z+=32) {
      const y=h0(x,z), expected=H.terrain(x,z,y), hold=H.holdW;
      assert.equal(H.fix(x,z,y),expected);
      assert.equal(H.holdW,hold);
    }
  // Move away during a real World job, then revisit after upload.
  const world=new World(ctx,[buildings]);
  ctx.radius=0;
  async function jump(x,z){
    pos.set(x,220,z);
    for(let n=queued.length,i=0;queued.length===n && i<100;i++) {world.update(10);await wait(2);}
    return ctx.tiles.get(Math.floor(x/256)+'_'+Math.floor(z/256));
  }
  const a=await jump(-17,-31), b=await jump(666,224);
  assert(!a.live && b.live && !b.done);
  queued.pop()(); await wait(0); assert(b.done);
  queued.shift()(); await wait(0); assert(!a.done);
  assert.equal(world.pending,0);
  for(const mesh of meshes()) checkBuffers(mesh);
  const c=await jump(-17,-31); assert(!b.live && c!==a);
  queued.shift()(); await wait(0); assert(c.done && meshes().length===1);
  assert.equal(world.pending,0);
  checkBuffers(meshes()[0]); buildings.offTile(c);
}
for(const s of [traffic,props,people,buildings]) s.dispose?.();
console.log('PASS');
