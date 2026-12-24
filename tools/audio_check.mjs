// Exercise the bundled browser code with local game data, offline. No page, server, or speaker.
import { build } from 'vite';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
const result = await build({configFile:false,publicDir:false,base:'./',worker:{format:'es'},
  build:{write:false,rollupOptions:{input:'src/systems/audio.ts',preserveEntrySignatures:'strict'}}});
const main = result.output.find(x=>x.type==='chunk'), asset = result.output.find(x=>x.fileName.includes('audio_engine'));
assert(main.code.includes(asset.fileName.split('/').at(-1)));
const {createAudio,roofAt,nearestRail} = await import('data:text/javascript;base64,'+
  Buffer.from(main.code.replaceAll('import.meta.url','"file:///offline/main.js"')).toString('base64'));
const read = path => JSON.parse(readFileSync('public/data/'+path));
const city = read('structures_ride.json'), places = read('places.json');
function line({p,...item}) {
  const x=[], y=[], z=[], s=[];
  for(let i=0;i<p.length;i+=3) {
    const j=i/3; x.push(p[i]); z.push(p[i+1]); y.push(p[i+2]);
    s.push(j ? s[j-1]+Math.hypot(x[j]-x[j-1],z[j]-z[j-1]) : 0);
  }
  return {...item,x,y,z,s,len:s.at(-1)};
}
const data = {decks:city.decks.map(line),rails:city.rails.map(line)};
const d = data.decks.find(d=>d.w>=8 && d.len>20);
const j = Math.floor(d.x.length/2);
assert.equal(roofAt(data,d.x[j],d.y[j]-5,d.z[j]),1);
assert.equal(roofAt(data,d.x[j],d.y[j],d.z[j]),0);
const rail = data.rails.find(r=>r.k==='main' && r.len>500);
assert(nearestRail(data,rail.x[10],rail.z[10]));
assert(!nearestRail(data,1e5,1e5));
const listeners = new Map(), app = {}, messages = [], handlers = new Map();
let audio, worklet, Processor, stored;
const context = {
  sampleRate:44100,
  AudioWorkletProcessor:class {port={postMessage:msg=>audio.node.port.onmessage({data:msg})}},
  registerProcessor(name,ctor) { assert.equal(name,'ride'); Processor=ctor; }
};
class AudioContext {
  state='suspended';
  constructor(){audio=this}
  audioWorklet={addModule:async url=>{
    assert(url.endsWith(asset.fileName.split('/').at(-1)));
    runInNewContext(asset.source.toString(),context);
  }};
  async suspend(){this.state='suspended'}
  async resume(){this.state='running'}
  async close(){this.state='closed'}
}
class AudioWorkletNode {
  constructor(ac,name,opts) {
    assert.equal(name,'ride'); assert.deepEqual(opts.outputChannelCount,[2]);
    worklet=new Processor(); ac.node=this;
  }
  port={postMessage:msg=>{
    const data=structuredClone(msg);
    messages.push(data);
    worklet.port.onmessage({data});
  }};
  connect(){} disconnect(){}
}
const events={addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)};
const vehicles = Array.from({length:120},(_,i)=>({id:i,t:{bus:i===1}}));
Object.assign(globalThis,{...events,AudioContext,AudioWorkletNode,window:app,location:{search:''},
  document:{...events,hidden:false,documentElement:{classList:{contains:()=>true}}},
  localStorage:{getItem:()=>stored,setItem:(_,v)=>stored=v},fetch:async path=>{
    if (/^audio\/\w+\.mp3\?\w+$/.test(path)) return {ok:false,status:404}; // the generated sounds are missing: the ones made in code stay
    assert.equal(path,'data/places.json'); return {json:()=>places};
  },__traffic:{vehicles:()=>vehicles},__people:{ags:Array.from({length:260},(_,i)=>({x:i,z:i,on:true}))}});
const tiles = new Map();
for(let tx=-1;tx<=1;tx++)for(let tz=-1;tz<=1;tz++){
  const key=tx+'_'+tz, bytes=gunzipSync(readFileSync('public/data/t/'+key+'.cut'));
  const n=bytes.readUInt32LE(), {m:meta,a}=JSON.parse(bytes.subarray(4,4+n));
  const tr = a.tr ? new Uint16Array(bytes.buffer,bytes.byteOffset+4+n+a.tr[1],a.tr[2]) : undefined;
  tiles.set(key,{key,tx,tz,meta,tr,sf:bytes.subarray(4+n+a.sf[1])});
}
const pos = {x:0,y:220,z:0};
const ctx = {index:{tile:256},player:{pos,heading:0,speed:6},env:{wet:0,hour:7,night:0},
  uniforms:{uWind:{value:.5}},camera:{matrixWorld:{elements:[1,0,0]}},structuresDbg2:{H:{data}},
  surfaceAt(x,z){return tiles.get(Math.floor(x/256)+'_'+Math.floor(z/256))?.sf[(Math.floor(z)&255)*256+(Math.floor(x)&255)]??7},
  on:(name,cb)=>handlers.set(name,cb),emit:(name,d)=>handlers.get(name)?.(d)};
const sys=createAudio(ctx);
for(const t of tiles.values())sys.onTile(t);
const frame=()=>sys.update(1/30);
frame(); assert(!audio && !listeners.has('keydown') && !listeners.has('pointerdown')); // silent until the rider does something
ctx.emit('key','KeyB'); await new Promise(resolve=>setTimeout(resolve,50)); assert(audio,'a riding key starts the sound (R3-09)');
await listeners.get('click')?.(); await new Promise(resolve=>setImmediate(resolve)); assert(app.CUAudio.state.started);
const state=()=>app.CUAudio.zone;
ctx.emit('ride',{speed:6,rough:.4,rpm:72,braking:false,coasting:false,surface:5});
const a = new Float32Array(480);
for(let i=0;i<120;i++)a.set([3+i,5+i,0,-10],4*i);
ctx.emit('cars',{a,n:120}); frame();
assert(state().crowd>0 && state().cars[1].bus && state().cars[0].doppler>1);
a[3]=10; frame(); assert(state().cars[0].doppler<1);
ctx.emit('cars',{a,n:0}); frame(); assert.equal(state().cars.length,0);
const tick=(n)=> {
  const l=new Float32Array(128),r=l.slice();
  for(let i=0;i<n;i++)assert(worklet.process([],[[l,r]]));
  return Math.max(...l.map(Math.abs),...r.map(Math.abs));
};
assert(tick(30)>0);
ctx.emit('key','KeyM'); assert(JSON.parse(stored).muted); assert.equal(tick(12),0);
ctx.emit('key','KeyM'); ctx.emit('key','Minus'); assert(Math.abs(app.CUAudio.state.master-.7)<.001);
assert(tick(12)>0);
document.hidden=true; listeners.get('visibilitychange')(); assert.equal(tick(12),0); assert.equal(audio.state,'suspended');
document.hidden=false; listeners.get('visibilitychange')(); assert.equal(audio.state,'running'); assert(tick(12)>0);
for(const h of [7.25,7.5,7.75,8]) {ctx.env.hour=h; frame(); frame()}
pos.x=103.1; pos.z=779.4; ctx.env.hour=8.25; frame();
pos.x=2500;pos.z=3000;ctx.env.hour=8.5;frame();
assert.deepEqual(messages.filter(m=>m.event).map(m=>[m.event,m.strength]),
  [['altgeld',1],['altgeld',2],['altgeld',3],['altgeld',4],['carillon',1]]);
// a horn: heard from the side it is on, weaker with distance, silent beyond 90 m
{ const n0=messages.length, h0=ctx.player.heading; ctx.player.heading=0;
  for (const [dx,dz] of [[12,0],[-40,0],[0,200]]) ctx.emit('horn',{x:pos.x+dx,z:pos.z+dz,heavy:dx<0});
  const h=messages.slice(n0).filter(m=>m.event==='horn'); ctx.player.heading=h0;
  assert.equal(h.length,2); assert(h[0].pan>.5&&h[1].pan<-.5&&h[0].strength>3*h[1].strength&&h[1].heavy&&!h[0].heavy); }
const bar = places.find(p=>p[1]==='bar');
pos.x=bar[2];pos.z=bar[3];ctx.env.hour=22;ctx.env.night=1;frame();assert(state().bar.gain>.99);
pos.x=rail.x[50];pos.z=rail.z[50];ctx.emit('train');frame();assert(state().train.gain>0);
for(const t of tiles.values())sys.offTile(t);
pos.x=50; pos.z=60; ctx.env.hour=12;
const wall=x=>({p:[x,4000,x+200,4000,x+200,8000,x,8000],h:42});
sys.onTile({key:'0_0',meta:{b:[wall(3400),wall(6600)]}});
frame();assert(state().echo>.5 && state().towers[0].blocked);
sys.offTile({key:'0_0'});ctx.env.hour=13;frame();assert(!state().towers[0].blocked && !state().echo);
for(const t of tiles.values())sys.onTile(t);
// Time only work on the sender. A real MessagePort serialises the payload here.
const {port1,port2}=new MessageChannel();
audio.node.port=port1;
const times=[];
for(let i=0;i<18000;i++) {
  pos.x=Math.sin(i/900)*130; pos.z=Math.cos(i/900)*130;
  const start=performance.now();ctx.emit('cars',{a,n:120});sys.update(1/60);
  times.push(performance.now()-start);
}
port1.close(); port2.close();
times.sort((a,b)=>a-b);
const mean=times.reduce((a,b)=>a+b)/times.length;
console.log('18,000 updates including message copy (ms)',{mean,p99:times[17820],max:times.at(-1),overBudget:times.filter(x=>x>=.3).length});
assert(mean<.3 && times[17820]<.3);
sys.dispose();assert.equal(audio.state,'closed');assert.equal(listeners.size,0);
console.log('Bundled mixer at 44.1 kHz, click gate, controls, hidden silence, resume, teardown, bridges, rail, walls, towers, bars, crowds, traffic passed.');
