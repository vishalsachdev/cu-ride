/** Sample the world here. Only compact control messages cross into the audio thread. */
import { within } from '../core/deadline';
import { latest } from '../core/latest';
import type { Ctx, System, TileData } from '../core/types';
import type { Data, Rail } from './structures_data';
import type { Frame, Source, Car, EventName, Message } from './audio_engine';
import processor from './audio_engine.ts?worker&url';

const clamp = (x: number) => Math.max(0,Math.min(1,x));
const towers = [[.9,59.3],[103.1,779.4]]; // docs/landmarks.json
const silent = (): Source => ({gain:0,pan:0,blocked:false});
interface Vehicle { id: number; t: { bus?: boolean; electric?: boolean } }
interface Person { x: number; z: number; on: boolean }
type Shared = typeof globalThis & {
  __traffic?: { vehicles(): Vehicle[] };
  __people?: { ags: Person[] };
};
const shared = globalThis as Shared;

// Rasterise facades once as tiles arrive. The first 80 m of each path are checked
// for intervening walls. Stop short of the emitter's own facade.
const CELL = 5;
class Facades {
  private tiles = new Map<string,Uint8Array>();
  private lastX = Infinity; private lastZ = Infinity; private cells?: Uint8Array;
  private n: number;
  private tile: number;
  constructor(tile: number) { this.tile = tile; this.n = Math.ceil(tile/CELL); }
  add(t: TileData) {
    const a = new Uint8Array(this.n*this.n);
    for (const b of t.meta.b) {
      const p = b.p;
      for (let i = 0, j = p.length-2; i < p.length; j = i, i+=2) {
        const x = p[j]/(100*CELL), z = p[j+1]/(100*CELL), dx = p[i]/(100*CELL)-x, dz = p[i+1]/(100*CELL)-z;
        const n = Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dz))*2));
        for (let k = 0; k <= n; k++) {
          const cx = Math.floor(x + dx*k/n), cz = Math.floor(z + dz*k/n);
          if (cx < 0 || cz < 0 || cx >= this.n || cz >= this.n) continue;
          const o = cz*this.n+cx;
          a[o] = Math.max(a[o],Math.min(255,b.h));
        }
      }
    }
    this.tiles.set(t.key,a); this.lastX = Infinity;
  }
  remove(t: TileData) { this.tiles.delete(t.key); this.lastX = Infinity; }
  at(x: number,z: number) {
    const a = Math.floor(x/this.tile), b = Math.floor(z/this.tile);
    if (a !== this.lastX || b !== this.lastZ) {
      this.lastX = a; this.lastZ = b; this.cells = this.tiles.get(a+'_'+b);
    }
    return this.cells?.[Math.floor((z-b*this.tile)/CELL)*this.n+Math.floor((x-a*this.tile)/CELL)] ?? 0;
  }
  blocked(x: number,z: number,dx: number,dz: number,d: number,height: number) {
    for (let s = 4; s < Math.min(80,d-5); s += 3)
      if (this.at(x+dx*s/d,z+dz*s/d) > 2 + height*s/d) return true;
    return false;
  }
  canyon(x: number,z: number) {
    let echo = 0;
    for (let i = 0; i < 4; i++) {
      const dx = Math.cos(i*Math.PI/4), dz = Math.sin(i*Math.PI/4);
      let l = 0, r = 0;
      for (let s = 6; s <= 38; s += 4) {
        l = Math.max(l,this.at(x+dx*s,z+dz*s)/(s+6));
        r = Math.max(r,this.at(x-dx*s,z-dz*s)/(s+6));
      }
      echo = Math.max(echo,Math.min(l,r));
    }
    return clamp(echo)*.76;
  }
}

export function roofAt(data: Data | undefined,x: number,y: number,z: number) {
  if (!data) return 0;
  for (const d of data.decks) {
    const radius = d.w*.5;
    // Arc length bounds every point on the deck, even on curves.
    if (Math.abs(d.x[0]-x) > d.len+radius || Math.abs(d.z[0]-z) > d.len+radius) continue;
    for (let i = 1; i < d.x.length; i++) {
      const ax = d.x[i-1], az = d.z[i-1], dx = d.x[i]-ax, dz = d.z[i]-az;
      if (Math.abs(ax-x) > radius+Math.abs(dx) || Math.abs(az-z) > radius+Math.abs(dz)) continue;
      const u = ((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz || 1);
      if (u >= 0 && u <= 1 && Math.hypot(x-ax-u*dx,z-az-u*dz) < radius &&
        d.y[i-1]+u*(d.y[i]-d.y[i-1]) > y+1.8) return 1;
    }
  }
  return 0;
}

// Follow the measured main line, fading at its ends instead of extrapolating across town.
export function nearestRail(data: Data | undefined,x: number,z: number) {
  let best = 1150**2, line: Rail | undefined, along = 0;
  for (const r of data?.rails ?? []) {
    if (r.k !== 'main' || r.len < 90) continue;
    if (Math.abs(r.x[0]-x) > r.len+1150 || Math.abs(r.z[0]-z) > r.len+1150) continue;
    for (let i = 0; i < r.x.length; i++) {
      const dx = r.x[i]-x, dz = r.z[i]-z, d = dx*dx+dz*dz;
      if (d < best) { best = d; line = r; along = r.s[i]; }
    }
  }
  if (!line) return;
  const dir = along > line.len*.5 ? -1 : 1;
  const base = Math.min(line.len,Math.max(0,along-175*dir));
  return {line,dir,base,age:0,dist:0};
}

export function createAudio(ctx: Ctx): System {
  const q = new URLSearchParams(location.search); if (q.get('audio') === '0') return { name: 'audio' };
  let ac: AudioContext | null = null, node: AudioWorkletNode | null = null, disposed = false;
  const saved = (() => { try { return JSON.parse(localStorage.getItem('cu-ride-audio') ?? '{}') ?? {}; } catch { return {}; } })();
  const vol = { master: saved.master ?? .8, fx: saved.fx ?? 1, amb: saved.amb ?? 1 };
  let muted = !!saved.muted;
  const walls = new Facades(ctx.index.tile);
  const trees = new Map<string,Uint16Array>();
  const tile = ctx.index.tile;
  function canopy(x: number,z: number) {
    const tx = Math.floor(x/tile), tz = Math.floor(z/tile);
    const a = trees.get(tx+'_'+tz);
    if (!a) return 0;
    return a[Math.floor((z-tz*tile)/32)*8+Math.floor((x-tx*tile)/32)];
  }
  const structures = () => (ctx as Ctx & {structuresDbg2?: {H: {data: Data}}}).structuresDbg2?.H.data;
  const f: Frame = { speed:0,rpm:0,surface:0,rough:0,braking:false,coasting:false,wet:0,
    heading:0,wind:0,hour:ctx.env.hour,night:0,veg:0,road:0,crowd:0,bar:silent(),roof:0,echo:0,
    towers:[silent(),silent()],train:{...silent(),age:0,doppler:1},cars:[],paused:false,fx:vol.fx,amb:vol.amb };
  let traffic: ArrayLike<number> = [], count = 0, train: ReturnType<typeof nearestRail>;
  let cooldown = 14, zoneTime = 0, elapsed = 0, quarter = Math.floor(ctx.env.hour*4);
  let bars: [string,string,number,number][] = [];
  let px = 0, pz = 0, rightX = 1, rightZ = 0;
  function locate(x: number,z: number,ref: number,range: number,height = 0,out = silent()): Source {
    const dx = x-px, dz = z-pz, d = Math.hypot(dx,dz);
    out.gain = clamp((range-d)/(range*.27))*ref/(ref+d);
    out.pan = .88*(dx*rightX+dz*rightZ)/Math.max(d,2);
    out.blocked = d < range && walls.blocked(px,pz,dx,dz,d,height);
    return out;
  }
  function vegetation() {
    let road = 0, green = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const s = ctx.surfaceAt(px+10*i,pz+10*j);
      if (s <= 3) road++;
      if ((s >= 7 && s <= 10) || s === 16) green++;
    }
    const foliage = canopy(px-13,pz-13)+canopy(px+13,pz-13)+canopy(px-13,pz+13)+canopy(px+13,pz+13);
    f.veg = clamp(green/25 + foliage/48); f.road = clamp(road/12);
  }
  function people() {
    let crowd = 0;
    for (const p of shared.__people?.ags ?? []) {
      if (crowd >= 7) break;
      if (!p.on) continue;
      const d2 = (px-p.x)**2+(pz-p.z)**2;
      if (d2 < 900) crowd += (1-d2/900) * (walls.blocked(px,pz,p.x-px,p.z-pz,Math.sqrt(d2),0) ? .18 : 1);
    }
    f.crowd = clamp((crowd-.85)/6);
  }
  function venues() {
    f.bar.gain = 0;
    for (const [,,x,z] of bars) {
      if (Math.abs(x-px)>51 || Math.abs(z-pz)>51) continue;
      const src = locate(x,z,14,51);
      if (src.gain > f.bar.gain) f.bar = src;
    }
  }
  function acoustics() {
    f.roof = roofAt(structures(),px,ctx.player.pos.y,pz);
    f.echo = Math.max(f.roof,walls.canyon(px,pz));
    for (let i = 0; i < towers.length; i++) locate(towers[i][0],towers[i][1],96,465,40,f.towers[i]);
  }
  // Refresh one part of the scene per message. On a jump, refresh everything
  // before the first new chime so it cannot sound from the previous location.
  const samples = [vegetation,people,venues,acoustics];
  let part = 0, sampleX = Infinity, sampleZ = Infinity;
  function freight(dt: number) {
    f.train.gain = 0;
    if (!train && (cooldown -= dt) <= 0) {
      train = nearestRail(structures(),px,pz); cooldown = train ? 115+Math.random()*95 : 4;
    }
    if (!train) return;
    const r = train.line, s = train.base+train.dir*18*(train.age += dt);
    if (s < 0 || s > r.len || train.age > 44) { train = undefined; return; }
    let lo = 0, hi = r.s.length-1;
    while (hi-lo > 1) { const mid = (lo+hi)>>1; if (r.s[mid] < s) lo = mid; else hi = mid; }
    const u = (s-r.s[lo])/(r.s[hi]-r.s[lo] || 1);
    const x = r.x[lo]+u*(r.x[hi]-r.x[lo]), z = r.z[lo]+u*(r.z[hi]-r.z[lo]);
    const src = locate(x,z,86,1450,0,f.train), d = Math.hypot(x-px,z-pz);
    const doppler = 343/(343+Math.min(36,Math.max(-36,train.dist ? (d-train.dist)/dt : 0)));
    train.dist = d;
    src.gain *= clamp(Math.min(train.age*2,44-train.age,s/26,(r.len-s)/26));
    f.train.doppler = doppler; f.train.age = train.age;
  }
  const ids = new Int32Array(3), dist = new Float32Array(3);
  const carsOut: Car[] = Array.from({length:3}, () => ({...silent(),id:0,bus:false,electric:false,speed:0,doppler:1}));
  function cars() {
    ids.fill(-1); dist.fill(8100);
    for (let i = 0; i < count; i++) {
      const d = (traffic[4*i]-px)**2+(traffic[4*i+1]-pz)**2;
      if (d >= dist[2]) continue;
      let j = 2;
      while (j && d < dist[j-1]) { dist[j] = dist[j-1]; ids[j] = ids[j-1]; j--; }
      dist[j] = d; ids[j] = i;
    }
    const vehicles = shared.__traffic?.vehicles();
    let n = 0;
    const vx = Math.sin(f.heading)*ctx.player.speed, vz = -Math.cos(f.heading)*ctx.player.speed;
    for (const i of ids) if (i >= 0) {
      const x = traffic[i*4], z = traffic[i*4+1], dx = traffic[i*4+2], dz = traffic[i*4+3];
      const closing = ((vx-dx)*(x-px)+(vz-dz)*(z-pz))/Math.max(1,Math.hypot(x-px,z-pz));
      const item = vehicles?.[i], id = item?.id ?? i, bus = !!item?.t.bus;
      const car = carsOut[n];
      locate(x,z,8,90,0,car);
      car.id = id; car.bus = bus;
      // Traffic currently labels buses but has no powertrain field.
      car.electric = !bus && (item?.t.electric ?? id%5 === 3);
      car.speed = Math.hypot(dx,dz);
      car.doppler = 343/(343-Math.min(60,Math.max(-60,closing)));
      f.cars[n++] = car;
    }
    f.cars.length = n;
  }
  function say(text: string) { ctx.emit('caption', text); }
  const send = (msg: Message) => node?.port.postMessage(msg);
  const sound = (event: EventName,strength = 1) => { if (!document.hidden) send({event,strength}); };
  function level() { send({level:document.hidden || muted ? 0 : vol.master}); }
  function visibility() {
    if (!node || !ac) return;
    level();
    if (!document.hidden) void ac.resume();
  }
  const activation = latest();
  async function start() {
    if (ac || disposed || document.hidden) return;
    const current = activation.begin();
    quarter = Math.floor(ctx.env.hour*4);
    try {
      const audio = ac = new AudioContext({latencyHint:'interactive'});
      await within(8000,()=>audio.resume());
      if (!current()) return;
      await within(8000,()=>audio.audioWorklet.addModule(processor));
      if (!current()) return;
      node = new AudioWorkletNode(audio,'ride',{numberOfInputs:0,outputChannelCount:[2]});
      node.port.onmessage = () => { if (document.hidden && !disposed) void audio.suspend(); };
      node.connect(audio.destination);
      visibility();
      say(muted ? 'Sound muted. Press M for sound.' : 'Sound on. M mutes. Use - and = for volume.');
      if (q.get('chime')) sound('altgeld',4);
      void fetch('data/places.json').then(r => r.json()).then(p => {
        if (!current()) return;
        bars = p.filter((a: string[]) => a[1] === 'bar' || a[1] === 'pub');
      }).catch(() => {}); // optional
    } catch (e) {
      console.warn('[audio] could not start', e); node = null;
      if (ac && ac.state !== 'closed') void ac.close();
      ac = null;
    }
  }
  addEventListener('click',start,true);
  document.addEventListener('visibilitychange',visibility);
  const save = () => { try { localStorage.setItem('cu-ride-audio', JSON.stringify({ ...vol, muted })); } catch { /* private mode */ } };
  const api = {
    setVolume(k: keyof typeof vol,v: number) {
      vol[k] = clamp(v); if (k === 'master') level(); save(); ctx.emit('audio',{...vol,muted});
    },
    setMuted(m: boolean) { muted = m; level(); save(); ctx.emit('audio',{...vol,muted}); say(m ? 'Sound muted. Press M for sound.' : 'Sound on'); },
    get state() { return {...vol,muted,started:!!node}; }, get engine() { return node; }, get zone() { return f; },
  };
  (window as any).CUAudio = api;
  ctx.on('key', (c: string) => { if (disposed) return; void start(); if (c === 'KeyM') api.setMuted(!muted); else if (c === 'Minus' || c === 'NumpadSubtract') { api.setVolume('master', vol.master - 0.1); say('Volume ' + Math.round(vol.master * 100) + '%'); } else if (c === 'Equal' || c === 'NumpadAdd') { api.setVolume('master', vol.master + 0.1); say('Volume ' + Math.round(vol.master * 100) + '%'); } });
  ctx.on('ride',r => {
    f.speed = r.speed; f.surface = r.surface; f.rough = r.rough;
    f.rpm = r.rpm; f.coasting = r.coasting; f.braking = r.braking;
  });
  ctx.on('cars',d => { traffic = d?.a ?? d ?? []; count = d?.n ?? traffic.length/4; });
  ctx.on('bell',() => sound('bell')); ctx.on('gear',() => sound('shift')); ctx.on('hop',() => sound('hop'));
  ctx.on('crash',d => sound('crash',d.speed/8*(.55+.45*d.head)));
  ctx.on('land',d => sound('land',d.impact/4));
  ctx.on('skid',d => { f.skid = !!d?.on; }); ctx.on('slip',() => sound('bump',.3));
  ctx.on('bump',v => sound('bump',typeof v === 'number' ? v/7 : .45));
  ctx.on('horn',h => {
    if (document.hidden) return; const dx = h.x-ctx.player.pos.x, dz = h.z-ctx.player.pos.z, d = Math.hypot(dx,dz); if (d > 90) return;
    const side = (dx*Math.cos(ctx.player.heading)+dz*Math.sin(ctx.player.heading))/Math.max(d,1);
    send({event:'horn',strength:.75/(1+(d/11)**2),pan:Math.max(-.8,Math.min(.8,side*.8)),heavy:!!h.heavy});
  });
  ctx.on('kerb',d => sound('kerb',d.height*5+d.speed*.05));
  ctx.on('chime',d => sound(d?.which === 'carillon' ? 'carillon' : 'altgeld',4));
  ctx.on('train',() => { cooldown = 0; });

  return {
    name:'audio',
    onTile(t) {
      walls.add(t);
      if (!t.tr) return;
      const counts = new Uint16Array(64);
      for (let i = 0; i+5 < t.tr.length; i += 6) {
        const x = Math.min(7,Math.floor(t.tr[i]/3200)), z = Math.min(7,Math.floor(t.tr[i+1]/3200));
        counts[z*8+x]++;
      }
      trees.set(t.key,counts);
    },
    offTile(t) { walls.remove(t); trees.delete(t.key); },
    update(dt) {
      if (!node || document.hidden || (elapsed += dt) < 1/30) return;
      dt = elapsed; elapsed = 0;
      px = ctx.player.pos.x; pz = ctx.player.pos.z;
      const m = ctx.camera.matrixWorld.elements; rightX = m[0]; rightZ = m[2];
      f.hour = ctx.env.hour; f.night = ctx.env.night; f.heading = ctx.player.heading;
      f.wind = ctx.uniforms.uWind.value; f.wet = ctx.env.wet; f.rain = (ctx.env as any).rain ?? ctx.env.wet;
      f.paused = ctx.paused; f.fx = vol.fx; f.amb = vol.amb;
      const now = Math.floor(f.hour*4);
      if (now !== quarter || Math.abs(px-sampleX)+Math.abs(pz-sampleZ) > 24) {
        for (const sample of samples) sample();
        part = 0; zoneTime = .04;
      } else if ((zoneTime -= dt) <= 0) {
        samples[part](); part = (part+1)%samples.length; zoneTime += .045;
      }
      sampleX = px; sampleZ = pz;
      cars(); freight(dt); send({frame:f});
      if (now !== quarter) {
        quarter = now;
        const i = f.towers[0].gain >= f.towers[1].gain ? 0 : 1;
        if (f.towers[i].gain > 0) sound(i ? 'carillon' : 'altgeld',now%4 || 4);
      }
    },
    dispose() {
      disposed = true; activation.cancel(); removeEventListener('click',start,true);
      document.removeEventListener('visibilitychange',visibility);
      node?.disconnect(); node = null; void ac?.close();
      if ((window as any).CUAudio === api) delete (window as any).CUAudio;
    },
  };
}
