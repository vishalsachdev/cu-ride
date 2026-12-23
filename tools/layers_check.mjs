// No server or GPU. Compile real Vite globs into memory and load the chunks there.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { build } from 'vite';
import * as T from 'three';

const harness = resolve('tools/layers-harness.js');
const guide = readFileSync('docs/LAYERS.md','utf8');
const example = resolve('src/layers/guide-example.ts');
const { output } = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  build: { ssr: harness, write: false, target: 'es2022' },
  plugins: [{
    name: 'headless-bike',
    resolveId(id) {
      if (id === harness) return harness;
      if (id === 'guide-example') return example;
    },
    load(id) {
      if (id === example) return guide.split('```ts\n')[1].split('```')[0];
      if (id === harness) return `
        export {default as hello} from 'guide-example';
        export * from '../src/layers/index';
        export * from '../src/layers/wright';
        export * from '../src/systems/bike';
        export * from '../src/core/solids';
        export * from '../src/core/world';
        export * from '../src/core/cut';`;
      // Replace the visual rig only. Read the real axle spacing used by the physics.
      if (id.endsWith('/systems/bike_model.ts')) return `
        import { Object3D } from 'three';
        export const GEO = { axleZ: ${readFileSync(id, 'utf8').match(/axleZ: ([\d.]+)/)[1]} };
        export const buildRig = () => ({ root:new Object3D(), body:new Object3D(), pose(){}, dispose(){} });`;
    }
  }]
});
const chunks = new Map(output.filter(c => c.type === 'chunk').map(c => [new URL(c.fileName, import.meta.url).href, c.code]));
registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('.') || id.startsWith('file:')) {
      const url = new URL(id, context.parentURL).href;
      if (chunks.has(url)) return { url, shortCircuit: true };
    }
    return next(id, context);
  },
  load(url, context, next) {
    return chunks.has(url) ? { format:'module', source:chunks.get(url), shortCircuit:true } : next(url, context);
  }
});
globalThis.document = { baseURI:'https://local.invalid/' };
globalThis.matchMedia = () => ({ matches:false });
const read = name => readFileSync('public/data/' + name);
const graph = gunzipSync(read('graph.cut'));
globalThis.fetch = async url => {
  const name = new URL(url).pathname.slice('/data/'.length);
  assert.match(name, /^(graph\.cut|index\.json|heights\.cut|discover\.json|t\/-?\d+_-?\d+\.cut)$/);
  return new Response(name === 'graph.cut' ? graph : read(name));
};
const lib = await import(new URL(output.find(c => c.isEntry).fileName, import.meta.url));
const { street, starts, onWright, createBike, createSolids, readCut } = lib;
const index = await lib.loadIndex(), heights = await lib.loadHeights();
const places = JSON.parse(read('discover.json'));
const road = (await readCut(lib.DATA+'graph.cut')).meta.edges.filter(e => e.n === 'South Wright Street');
for (let i=1; i<street.length; i++) {
  const a=street[i-1], b=street[i];
  assert(road.some(({p,o}) => p.some((x,j) => j%2===0 && x===a.x && p[j+1]===a.z &&
    [2,-2].some(d => (!o || o===Math.sign(d)) && p[j+d]===b.x && p[j+d+1]===b.z))));
}
const surfaces = new Map();
for (const z of [-1,0,1]) surfaces.set(z, (await readCut(lib.DATA+'t/-1_'+z+'.cut')).arrays.sf);
function context() {
  const handlers = new Map();
  return {
    index, scene:new T.Scene(), camera:new T.PerspectiveCamera(), tiles:new Map(), hidden:new Set(),
    player:{pos:new T.Vector3(), heading:0, speed:0}, env:{wet:0,night:0}, time:0, paused:false,
    solids:createSolids(), heights,
    surfaceAt(x,z) { const tz=Math.floor(z/256); return surfaces.get(tz)[Math.floor(z-tz*256)*256+Math.floor(x+256)]; },
    groundAt(x,z) { return heights.at(x,z)+(index.low.includes(this.surfaceAt(x,z)) ? 0 : index.kerb); },
    on(k,f) { if(!handlers.has(k)) handlers.set(k,[]); handlers.get(k).push(f); },
    emit(k,d) { handlers.get(k)?.forEach(f=>f(d)); }
  };
}
const landmark = name => onWright(places.find(p=>p.name===name).z);
const gates = ['Altgeld Hall','Alma Mater'].map(landmark);
const dt=1/60;
async function robot(start, throttle) {
  const ctx=context(), p=ctx.player, pos=p.pos;
  const c={throttle,steer:0,sprint:false,lookX:0,lookY:0,brake:0,zoom:0};
  const bike=createBike(ctx,{poll:()=>c});
  await new Promise(resolve=>setImmediate(resolve)); // local graph decode
  bike.force(start.x,start.z,0);
  const trace=[];
  let gate=0;
  for (let frame=0;frame<6000;frame++) {
    const target=onWright(pos.z-7);
    c.steer=Math.max(-1,Math.min(1,3*(Math.atan2(target.x-pos.x,7)-p.heading)));
    ctx.time+=dt;
    bike.update(dt);
    trace.push({x:pos.x,z:pos.z});
    assert(Math.abs(pos.x-onWright(pos.z).x)<3);
    if(Math.hypot(pos.x-gates[gate].x,pos.z-gates[gate].z)<=5 && ++gate===gates.length) {
      bike.dispose();
      return trace;
    }
  }
  assert.fail('Robot missed a gate');
}
const traces=[];
for (const start of starts) {
  const runs=[];
  for (const power of [1,.6,.32]) runs.push(await robot(start,power));
  traces.push(runs);
  console.log('Northbound from z',start.z,'measured frames',runs.map(t=>t.length),'seconds',runs.map(t=>(t.length*dt).toFixed(2)));
}
const catalog=lib.catalog(), ids=catalog.map(m=>m.id);
for (const id of ['checkpoint','stories','delivery']) {
  assert(ids.includes(id),id+' missing');
  assert(output.some(c=>c.isDynamicEntry && c.facadeModuleId.endsWith('/'+id+'/index.ts')));
  assert(readFileSync('src/layers/'+id+'/index.ts','utf8').trim().split('\n').length<250);
}
assert.deepEqual(lib.catalog({'./oops/layer.json':'{','./wrong/layer.json':JSON.stringify(catalog[0])},
  {'./oops/index.ts':()=>{},'./wrong/index.ts':()=>{}}),[]);
console.log('Vite discovered separate lazy entries, skipped broken manifests. Street segments match the map.');

// Small DOM stand-in. Native layout, screen reader and actual WebGL need a visual pass.
class Element {
  constructor(tag) { this.tag=tag; this.checked=false; this.children=[]; this.style={}; this.events={}; }
  setAttribute(k,v) { this[k]=v; }
  addEventListener(k,f) { this.events[k]=f; }
  append(...nodes) { for(const n of nodes) { if(typeof n!=='string') n.parent=this; this.children.push(n); } }
  replaceChildren(...nodes) { this.children=[]; this.append(...nodes); }
  remove() { if(this.parent) this.parent.children=this.parent.children.filter(n=>n!==this); }
  get textContent() { return this.children.map(n=>typeof n==='string'?n:n.textContent).join(' '); }
  set textContent(s) { this.children=[s]; }
  all(tag) { return [this,...this.children.flatMap(n=>typeof n==='string'?[]:n.all('*'))].filter(n=>tag==='*'||n.tag===tag); }
  change(on) { this.checked=on; this.events.change(); }
}
const host=new Element('div'), store=new Map(), warnings=[];
Object.assign(document,{createElement:tag=>new Element(tag),querySelector:()=>host});
globalThis.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
const saved=k=>JSON.parse(store.get('cuRide.layers.'+k)??'null');
const original=console.warn;
console.warn=(...args)=>warnings.push(args[0]);
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function boot(search,entries,ctx=context()) {
  globalThis.location={search};
  const sys=lib.createLayers(ctx,entries);
  sys.init();
  await settle();
  const body=lib.activitiesPanel(ctx);
  if(search!=='?layers=race') assert.doesNotMatch(body.textContent,/Starting…/);
  return {ctx,sys,body,frame:(t=dt)=>sys.update(t),switches:body.all('input').filter(n=>n.type==='checkbox'),
    dispose(){sys.dispose(); assert.equal(host.children.length,0); assert.equal(ctx.scene.children.length,0);} };
}
const place=(ctx,p)=>ctx.player.pos.set(p.x,0,p.z);
const entry=(id,fn)=>({...catalog[0],id,title:id,load:async()=>({default:fn})});
let good=0,entered=0,left=0,timeout=0,bumps=0,late=0,unused=0,cleaned=0,api;
const fake=[
  entry('good',kit=>{
    api=kit;
    kit.near({x:0,z:0},2,()=>{entered++;},()=>{left++;});
    kit.timer(1,()=>{timeout++;});
    kit.frame(()=>{ good++; });
    kit.best('record',5,'Five');
    kit.best('record',2,'Two');
  }),
  entry('throwing',kit=>{
    kit.marker(kit.ride);
    kit.frame(()=>{throw Error('broken frame');});
  }),
  entry('slow',kit=>{kit.frame(()=>{const t=performance.now();while(performance.now()-t<2){};});}),
  entry('leaking',async kit=>{
    for(let i=0;i<31;i++) kit.marker(kit.ride);
    kit.route([{x:0,z:1},{x:0,z:3}]);
    kit.ring(kit.ride,2);
    kit.bump(()=>{bumps++;});
    kit.prompt('leftover');
    kit.card('leftover','text','javascript:bad()');
    kit.timer(2,()=>{late++;});
    kit.frame(()=>{});
    await kit.data('big.json');
    return ()=>{cleaned++;throw Error('cleanup error');};
  }),
  {...entry('unused',()=>{}),load(){unused++;}},
  entry('reject',kit=>{kit.timer(0,async()=>{throw Error('broken promise');});}),
  {...entry('missing',()=>{}),load:async()=>{throw Error('missing module');}},
];
const fetchData=fetch;
globalThis.fetch=async (url,opts)=>url.endsWith('/big.json')?new Response('['+' '.repeat(2_000_000)+']'):fetchData(url,opts);
const test=await boot('?layers=good,throwing,slow,leaking,reject,missing,unknown,good',fake);
const {ctx,frame,body,switches}=test;
assert.equal(unused,0);
assert.equal(body.all('input').length,fake.length);
assert.equal(switches[0].role,'switch');
assert.match(body.textContent,/Best · Five/);
assert.equal(host.all('a').length,0);
assert(Object.isFrozen(api.ride));
assert.equal(api.world(index.lon0,index.lat0).x,0);
const east=api.world(index.lon0+.01,index.lat0+.01);
// Reference points from the pipeline's WGS84 transverse Mercator projection.
assert(Math.abs(east.x-852.44376)<.01 && Math.abs(east.z+1110.41634)<.01);
const west=api.world(-88.2784,40.06985);
assert(Math.abs(west.x+4265.33925)<.01 && Math.abs(west.z-4440.25636)<.01);
let bell; // Escape inside the panel belongs to src/core/input.ts now; tools/fix3_check.mjs tests it
ctx.on('bell',()=>{bell=true;});
api.sound();
assert(bell);
ctx.paused=true; frame(4);
assert.equal(good+timeout+entered,0);
ctx.paused=false; frame(.5); await settle();
assert.equal(entered,1);
assert.equal(switches[1].checked,false);
assert.match(body.textContent,/throwing stopped/);
assert.deepEqual(saved('enabled'),['good','slow','leaking']);
assert.equal(ctx.scene.children.length,33);
let disposed=0;
for (const mesh of ctx.scene.children) {
  mesh.onBeforeRender();
  for(const item of [mesh.geometry,mesh.material]) item.addEventListener('dispose',()=>disposed++);
}
ctx.emit('bump',3);
const tile={ox:0,oz:0};
const height=ctx.groundAt;
ctx.groundAt=()=>7;
test.sys.onTile(tile);
frame(0);
assert.equal(ctx.scene.children[0].position.y,9.4);
assert(Math.abs(ctx.scene.children.at(-1).geometry.attributes.position.getY(0)-7.06)<.001);
ctx.groundAt=height;
test.sys.offTile(tile);
frame(.5);
assert.equal(timeout,1);
assert.equal(entered,1);
ctx.player.pos.x=10;
frame();
assert.equal(left,1);
switches[3].change(false);
assert.equal(disposed,66);
assert.equal(ctx.scene.children.length,0);
assert.doesNotMatch(host.textContent,/leftover/);
assert.equal(cleaned,1);
ctx.emit('bump',3);
frame(3);
assert.equal(bumps,1);
assert.equal(late,0);
assert.equal(good,5);
for (const prefix of ['slow exceeded 0.5 ms','leaking exceeded 30 calls','leaking exceeded 2000000 bytes'])
  assert.equal(warnings.filter(s=>s.includes(prefix)).length,1,prefix);
switches[2].change(false);
test.dispose();
globalThis.fetch=fetchData;
const restored=await boot('',fake,ctx);
assert.deepEqual(restored.switches.map(n=>n.checked),fake.map(e=>e.id==='good'));
restored.dispose();
assert.equal(unused,0);
let resume;
const race=await boot('?layers=race',[entry('race',async kit=>{
  await new Promise(resolve=>{resume=resolve;});
  kit.marker(kit.ride);
  kit.best('race',10,'Too late');
  return ()=>{late++;};
})]);
race.switches[0].change(false);
resume(); await settle();
assert.equal(late,1);
assert.equal(saved('race.best'),null);
race.dispose();
console.log('Passed selection, persistence, budgets, isolation, cleanup, pause, timers, geography and near/leave.');

warnings.length=0;
const actual=await boot('?layers=checkpoint');
const radios=actual.body.all('input').filter(n=>n.type==='radio');
assert.equal(radios.length,3);
const {medalFrames}=await catalog.find(m=>m.id==='checkpoint').load();
for(const [i,runs] of traces.entries()) {
  assert.deepEqual(runs.map(t=>t.length),medalFrames[i]);
  for (const [j,trace] of runs.entries()) {
    radios[i].change(true);
    place(actual.ctx,starts[i]);
    actual.frame();
    for(const p of trace) { place(actual.ctx,p); actual.frame(); }
    assert(host.textContent.includes(['Gold','Silver','Bronze'][j]),host.textContent);
  }
}
assert.equal(Object.keys(saved('checkpoint.best')).length,3);
actual.dispose();
const story=await boot('?layers=stories');
place(story.ctx,places[0]); story.frame();
assert(host.textContent.includes(places[0].fact));
assert.equal(host.all('a')[0].href,places[0].src);
story.frame(19);
assert.equal(host.all('article').length,0);
story.dispose();
const parcel=await boot('?layers=delivery');
const pickup=landmark('Lincoln Hall');
function move(p) {place(parcel.ctx,p); parcel.frame();}
move(pickup);
parcel.ctx.emit('bump',2);
for(let z=pickup.z-1;z>=gates[1].z;z-=1) move(onWright(z));
assert.match(host.textContent,/Delivered · 90 points/);
assert.equal(saved('delivery.best').parcel.value,90);
move(pickup); parcel.frame(91);
assert.match(host.textContent,/Time ran out/);
move(gates[1]); move(pickup); move(gates[1]);
assert.match(host.textContent,/returned after map travel/);
parcel.dispose();
console.warn=original;
assert.deepEqual(warnings.filter(s=>!s.includes('exceeded')),[]);
console.log('Nine medal replays, real story and link, delivery score, expiry and travel reset passed.');

// Run both snippets exactly as written in the contributor guide.
const hello=lib.catalog({'./hello/layer.json':guide.split('```json\n')[1].split('```')[0]},
  {'./hello/index.ts':async()=>({default:lib.hello})});
assert.equal(hello.length,1);
const demo=await boot('?layers=hello',hello);
let bells=0;
demo.ctx.on('bell',()=>bells++);
place(demo.ctx,places[0]); demo.frame(); demo.frame();
demo.ctx.player.pos.z+=50; demo.frame();
place(demo.ctx,places[0]); demo.frame();
assert.equal(saved('hello.best').visits.value,2);
assert.equal(bells,1);
demo.switches[0].change(false);
assert.equal(demo.ctx.scene.children.length,0);
demo.dispose();
store.clear();
const byDefault=await boot('',[{...hello[0],default:true}]);
assert.equal(byDefault.switches[0].checked,true);
byDefault.dispose();
const free=await boot('?layers=',hello);
assert.deepEqual(saved('enabled'),[]);
free.dispose();
console.log('Guide example compiled, counted two visits and rang once. Defaults and explicit free riding passed.');
