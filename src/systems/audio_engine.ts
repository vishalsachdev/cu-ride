/** The same bounded mixer runs in the AudioWorklet and in tools/audio_render.mjs.
 * No DOM, context clock or game frame rate dependencies in the sample renderer. */
import { bank, RATE, rng } from './audio_synth.ts';

export interface RideState {
  speed: number; rpm: number; surface: number; rough: number; /** the rear wheel is locked and slides */ skid?: boolean; braking: boolean; coasting: boolean; wet: number;
}
export interface Source { gain: number; pan: number; blocked: boolean }
export interface Car extends Source { id: number; bus: boolean; electric: boolean; speed: number; doppler: number }
export interface Frame extends RideState {
  /** rain in the air; `wet` is water on the road, which stays after the rain. Missing: the same as wet */ rain?: number;
  hour: number; night: number; wind: number; heading: number; veg: number; road: number;
  crowd: number; bar: Source; echo: number; roof: number; cars: Car[];
  train: Source & { age: number; doppler: number };
  towers: Source[]; paused: boolean; fx: number; amb: number;
}
export type EventName = 'bell' | 'shift' | 'bump' | 'kerb' | 'crash' | 'land' | 'hop' | 'thunder' | 'altgeld' | 'carillon' | 'horn';
type Bank = ReturnType<typeof bank>;
export type Message = { frame: Frame } | { event: EventName; strength: number; pan?: number; heavy?: boolean } | { level: number } | { waves: Partial<Bank> };
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const TAU = Math.PI * 2;
const FIXED = 25; // 15 rider/city beds, freight rumble and 3 horn pipes, 3 pairs of tyre + motor
const COUNT = 40;
const surfaces = [
  // hiss, tyre body, grit, seam interval in metres (0 means no seams)
  [1,.65,0,5.6], [.95,.68,0,5], [.86,.7,.03,5], [.76,.7,.06,4], [.8,.5,0,6],
  [.67,.64,0,1.52], [.54,.85,.1,.31], [.29,.74,.09,0], [.25,.68,.05,0], [.28,.84,.23,0],
  [.39,.9,.4,0], [1.3,.48,0,0], [.48,.44,0,0], [.62,.39,0,0], [.41,.75,.35,0],
  [.72,.98,1,0], [.32,.69,.17,0], [.55,.55,0,0], [.72,.9,.45,2.2],
];
type Sample = Float32Array;
class Voice {
  data: Sample | null = null;
  at = 0; step = 1; rate = 1; filter = 1; low = 0;
  left = 0; right = 0; l = 0; r = 0; delay = 0; ambient = false;
  tower = -1; strength = 0;
  aim(gain: number, pan: number, rate: number, cutoff: number, sr: number) {
    this.left = gain * Math.sqrt(1 - pan);
    this.right = gain * Math.sqrt(1 + pan);
    this.rate = rate * RATE / sr;
    this.filter = 1 - Math.exp(-TAU * cutoff / sr);
  }
}

// Two staggered, damped reflections and a fourth-order low pass on each ear.
class Ear {
  echo: Float32Array; pos = 0; reflection = 0; dc = 0;
  a = 0; b = 0; c = 0; d = 0; pole: number; dcPole: number;
  constructor(sr: number, seconds: number) {
    this.echo = new Float32Array(Math.round(sr * seconds));
    this.pole = 1 - Math.exp(-TAU * 4150 / sr);
    this.dcPole = 1 - Math.exp(-TAU * 36 / sr);
  }
  mix(x: number, send: number) {
    this.reflection += .21 * (this.echo[this.pos] - this.reflection);
    this.echo[this.pos] = x * send + this.reflection * .39;
    if (++this.pos === this.echo.length) this.pos = 0;
    x += this.reflection;
    this.dc += this.dcPole * (x - this.dc);
    this.a += this.pole * (x - this.dc - this.a);
    this.b += this.pole * (this.a - this.b);
    this.c += this.pole * (this.b - this.c);
    this.d += this.pole * (this.c - this.d);
    const v = this.d * 2.15;
    return .625 * v / Math.sqrt(1 + v * v);
  }
}

export class Engine {
  private B = bank();
  private voices = Array.from({length: COUNT}, () => new Voice());
  private random = rng(456);
  private ears: Ear[];
  private frame?: Frame;
  private lastSurface = -1; private joint = 0; private crank = 0; private rail = 0;
  private bird = 2; private storm = 12; private time = 0;
  private slots = Array.from({length: 3}, () => ({id:-1, armed:false}));
  private target = 0; private level = 0; private fade = 0; private echo = 0;
  private smooth: number;
  readonly sampleRate: number;
  peakVoices = 0; dropped = 0;
  constructor(sr: number) {
    this.sampleRate = sr;
    this.ears = [new Ear(sr,.057), new Ear(sr,.083)];
    this.smooth = 1 - Math.exp(-1 / (.027 * sr));
  }
  get silent() { return this.level === 0 && (!this.fade || !this.frame); }
  get noiseBytes() {
    const b = this.B;
    return [b.air,b.pink,b.brown,b.gravel,b.helmet,b.hiss,b.thunder,b.crowd,b.insects,b.ratchet,b.chain].reduce((s,a)=>s+a.byteLength,0);
  }
  /** Take over recorded or generated waves. A bed that is sounding fades out first (see bed); a hit under way ends with its old wave. */
  private use(waves: Partial<Bank>) { Object.assign(this.B, waves); }
  private bed(i: number, data: Sample, gain: number, rate: number, hz: number, pan = 0, ambient = false) {
    const v = this.voices[i];
    if (v.data !== data) {
      // Motor waveforms share a period. Preserve phase across vehicle changes.
      if (v.data && v.data.length === data.length && data.length < 200) v.data = data;
      else if (v.data && v.l + v.r > 1e-4) { v.ambient = ambient; v.aim(0, pan, rate, hz, this.sampleRate); return; }
      else {
        v.data = data; v.at = this.random() * data.length;
        v.step = rate * RATE / this.sampleRate;
      }
    }
    v.ambient = ambient;
    v.aim(gain, pan, rate, hz, this.sampleRate);
  }
  private hit(data: Sample, strength: number, rate = 1, delay = 0, pan = 0, ambient = false, tower = -1, cutoff = 6000) {
    if (strength <= 0) return;
    for (let i = FIXED; i < COUNT; i++) {
      const v = this.voices[i];
      if (v.data) continue;
      v.data = data; v.at = v.low = 0; v.delay = Math.round(delay * this.sampleRate);
      v.tower = tower; v.ambient = ambient; v.strength = strength;
      v.aim(strength, pan, rate, cutoff, this.sampleRate);
      v.step = v.rate; v.l = v.left; v.r = v.right;
      return;
    }
    this.dropped++;
  }
  receive(msg: Message) {
    if ('frame' in msg) { this.frame = msg.frame; this.traffic(msg.frame); return; }
    if ('waves' in msg) { this.use(msg.waves); return; }
    if ('level' in msg) {
      this.target = clamp(msg.level); this.fade = Math.ceil(.018 * this.sampleRate); return;
    }
    const b = this.B, k = clamp(msg.strength);
    switch (msg.event) {
      case 'bell': this.hit(b.bell,.34); this.hit(b.bell,.24,1.013,.135); break;
      case 'shift': this.hit(b.shift,.6); break;
      case 'hop': this.hit(b.tar,.29,.77); break;
      case 'crash':
        this.hit(b.crash,.36 + k * .63,1.08 - .25 * k);
        this.hit(b.rattle,.4 + k,.99,.018); break;
      case 'land': case 'bump': case 'kerb':
        this.hit(b.kerb,.24 + .48*k, .85 + .19 * this.random());
        if (msg.event === 'kerb') this.hit(b.kerb,.38*k,.89,1.05 / Math.max(1,this.frame?.speed ?? 1));
        break;
      case 'horn': this.hit(b.horn,k * (msg.heavy ? 1.2 : 1),msg.heavy ? .58 : 1,0,msg.pan ?? 0,true,-1,900 + 5200 * k); break;
      case 'thunder': this.hit(b.thunder,6,.96,0,-.34,true); break;
      case 'altgeld': case 'carillon': {
        // Uneven, original quarter signals. The last stroke marks the hour only.
        const tower = msg.event === 'altgeld' ? 0 : 1;
        const pattern = tower ? [1.5,1.19,1.78,1] : [.75,1.125,.94,.56];
        const count = msg.strength % 4 || 4;
        for (let i = 0; i < count; i++)
          this.hit(b.tower,.69,pattern[i], [0,.66,1.68,2.94][i],0,true,tower);
        break;
      }
    }
  }
  private traffic(f: Frame) {
    // Hold slots by vehicle id even when the nearest order flips.
    for (const slot of this.slots) if (!f.cars.some(c => c.id === slot.id)) slot.id = -1;
    for (const c of f.cars) {
      let i = this.slots.findIndex(s => s.id === c.id);
      if (i < 0) {
        i = this.slots.findIndex(s => s.id < 0);
        if (i < 0) continue;
        this.slots[i].id = c.id; this.slots[i].armed = false;
      }
      const slot = this.slots[i], speed = c.speed, v = clamp(speed / 13);
      const g = c.gain * (c.blocked ? .27 : 1), index = 19 + i * 2;
      const freq = c.bus ? 47 + speed * 3 : c.electric ? 176 + speed * 9 : 52 + speed * 5;
      this.bed(index,this.B.air,g * v * (.53 + f.wet * .28),c.doppler * (.65 + v * .36),c.blocked ? 360 : 810 + v * 980,c.pan,true);
      this.bed(index+1,c.electric ? this.B.electric : this.B.motor,g * (c.electric ? .059 : c.bus ? .15 : .095) *
        (.3 + .7 * clamp(speed / 6)),freq * c.doppler / 100,c.blocked ? 190 : 630,c.pan,true);
      if (c.bus && speed > 2) slot.armed = true;
      if (c.bus && slot.armed && speed < .85) {
        this.hit(this.B.hiss,g * .76,.97,0,c.pan,true,-1,c.blocked ? 380 : 3100); slot.armed = false;
      }
    }
    for (let i = 0; i < 3; i++) if (this.slots[i].id < 0) {
      for (let j = 19+i*2; j <= 20+i*2; j++) this.voices[j].left = this.voices[j].right = 0;
    }
  }
  private control(f: Frame, dt: number) {
    const b = this.B, s = surfaces[f.surface] ?? surfaces[0], sp = f.paused ? 0 : f.speed;
    const speed = clamp(sp / 9), v = speed ** .86 * (1 + .27 * clamp(f.rough)), wet = f.wet, rain = f.rain ?? f.wet;
    const t = this.time, gust = .8 + .14 * Math.sin(t*1.7) + .12 * Math.sin(t*.45);
    this.bed(0,b.air,s[0] * v * (.26 + .13 * wet),.64 + speed * .53,1050 + 1750 * s[0] + wet * 660,.07);
    // a locked rear wheel: scrub on dry paving, hiss on wet, stones on loose ground
    const skid = f.skid ? clamp(sp / 3.5) : 0, stones = skid * clamp(s[2] * 2.5), scrub = skid - stones * .6;
    this.bed(1,b.pink,s[1] * v * .38 + scrub * (1 - wet) * .34,.66 + speed*.57 + scrub * .5,185 + 260*speed + scrub * 900,-.1);
    this.bed(2,b.gravel,v * s[2] * .45 + stones * .5,.45 + .78 * speed + stones * .35,2900);
    this.bed(3,b.ratchet,f.coasting ? .73 * clamp(sp / 2) : 0,.2 + speed * 1.36,3500,-.17);
    this.crank += f.rpm * dt / 60;
    const pedal = !f.coasting && f.rpm > 5 && sp > 0;
    this.bed(4,b.chain,pedal ? .48 + .18 * Math.sin(TAU * this.crank) : 0,Math.max(.15,f.rpm / 80),1900,.18);
    const brake = f.braking ? clamp((sp - .55) / 3) : 0;
    this.bed(5,b.air,brake * .16 + scrub * (.07 + .3 * wet),.88 - scrub * .3 * (1 - wet),2100);
    this.bed(6,b.sine,wet * brake * (.023 + .013*Math.sin(13*t)),14 + 4*speed + .41*Math.sin(t*38),2600);
    // Wind axis follows the sky's (14,5) cloud drift. Headwind and crosswind change independently.
    const angle = f.heading - Math.atan2(14,-5);
    const rush = clamp((sp + 2.5*f.wind*Math.cos(angle)) / 12);
    this.bed(7,b.pink,(.055 + .56*rush**1.6)*gust,1.29,320+550*rush,.5*Math.sin(angle));
    if (this.lastSurface !== f.surface) { this.joint = s[3] * .5; this.lastSurface = f.surface; }
    if (s[3] && sp > .4 && (this.joint -= sp*dt) <= 0) {
      this.joint += s[3] * (.93 + .14*this.random());
      const slab = f.surface === 5, brick = f.surface === 6;
      const hit = slab ? b.slab : brick ? b.brick : b.tar;
      const a = (.23 + .77*v) * (slab ? .49 : brick ? .2 : .18);
      this.hit(hit,a,.9 + .2*this.random());
      this.hit(hit,.73*a,.96,1.05/sp);
    }

    const open = 1 - .85 * f.roof;
    this.bed(8,b.brown,.24 * f.road * (1-.56*f.night),.89,440,0,true);
    this.bed(9,b.air,.15 * f.veg * gust * (.34 + f.wind),.75,2900,-.53,true);
    this.bed(10,b.air,.19 * rain * (.45+.55*open),1.18,3600,.36,true);
    this.bed(11,b.helmet,.42 * rain * open,.96 + .05*speed,2900,-.09,true);
    this.bed(12,b.crowd,f.crowd*.87,.98,1750,.24,true);
    this.bed(13,b.insects,2.3 * clamp(f.night*1.55) * (.17+.83*f.veg)*(1-.7*rain),.95,3800,-.28,true);
    this.bed(14,b.room,.083 * f.night * f.bar.gain * (f.bar.blocked ? .36 : 1),1,f.bar.blocked ? 125 : 460,f.bar.pan,true);
    const dawn = f.hour >= 5 && f.hour < 9, day = f.hour >= 5 && f.hour < 20;
    this.bird -= dt * (day ? f.veg * (dawn ? 1.6 : .69) * (1-.75*rain) * (1-f.night) : 0);
    if (this.bird <= 0) {
      this.bird = 2 + this.random()*5;
      const idx = Math.floor(this.random()*b.birds.length);
      this.hit(b.birds[idx],.12 + this.random()*.12,.84 + .14*this.random(),0,this.random()*1.8-.9,true);
    }
    if (rain > .8 && (this.storm -= dt) <= 0) {
      this.storm = 29 + this.random()*53; this.receive({event:'thunder',strength:1});
    }

    const train = f.train, g = train.gain * (train.blocked ? .32 : 1);
    this.bed(15,b.brown,g*.94,train.doppler*1.22,train.blocked ? 155 : 490,train.pan,true);
    const a = train.age, blowing = a < 1.8 || (a > 2.48 && a < 4.2) || (a > 5 && a < 5.6) || (a > 6 && a < 8.3);
    for (let i = 0; i < 3; i++) this.bed(16+i,b.motor,blowing ? g*.079 : 0,
      (i === 0 ? 2.18 : i === 1 ? 2.77 : 3.25) * train.doppler,train.blocked ? 280 : 1250,train.pan,true);
    if (g > .06 && (this.rail -= dt) <= 0) {
      this.rail = .33 / train.doppler;
      this.hit(b.tar,.38*g,.72,0,train.pan,true); this.hit(b.tar,.29*g,.78,.089,train.pan,true);
    }
    for (let i = FIXED; i < COUNT; i++) {
      const v = this.voices[i];
      if (v.data && v.tower >= 0) {
        const src = f.towers[v.tower];
        v.aim(v.strength*src.gain*(src.blocked ? .38 : 1),src.pan,v.step*this.sampleRate/RATE,src.blocked ? 400 : 3500,this.sampleRate);
        if (v.at === 0) { v.l = v.left; v.r = v.right; }
      }
    }
  }

  render(left: Float32Array, right: Float32Array) {
    left.fill(0); right.fill(0);
    const f = this.frame;
    if (!f) return;
    const n = left.length, dt = n / this.sampleRate;
    this.time += dt; this.control(f,dt);
    let active = 0;
    for (let i = 0; i < COUNT; i++) {
      const v = this.voices[i], data = v.data;
      if (!data) continue;
      const loop = i < FIXED, volume = v.ambient ? f.amb : f.paused ? 0 : f.fx;
      const l = v.left * volume, r = v.right * volume;
      if (loop && !l && !r && v.l + v.r < 1e-6) continue;
      active++;
      const start = Math.min(v.delay,n); v.delay -= start;
      if (v.at === 0 && !loop) { v.l = l; v.r = r; }
      let at = v.at, low = v.low;
      const alpha = this.smooth;
      for (let j = start; j < n; j++) {
        const k = at | 0, next = k+1 === data.length ? 0 : k+1;
        const x = data[k] + (data[next] - data[k]) * (at-k);
        low += v.filter * (x-low);
        v.l += alpha * (l-v.l); v.r += alpha * (r-v.r);
        left[j] += v.l*low; right[j] += v.r*low;
        v.step += alpha * (v.rate-v.step); at += v.step;
        if (at >= data.length) {
          if (!loop) { v.data = null; break; }
          at -= data.length;
        }
      }
      v.at = at; v.low = low;
    }
    this.peakVoices = Math.max(this.peakVoices,active);
    for (let i = 0; i < n; i++) {
      this.echo += this.smooth * (.49*f.echo - this.echo);
      left[i] = this.level * this.ears[0].mix(left[i],this.echo);
      right[i] = this.level * this.ears[1].mix(right[i],this.echo);
      if (this.fade > 0) { this.level += (this.target-this.level)/this.fade; this.fade--; }
    }
  }
}

// Loaded as a module by audioWorklet.addModule, also importable directly in Node.
declare const sampleRate: number;
declare const AudioWorkletProcessor: { new(): { port: MessagePort } };
declare function registerProcessor(name: string, ctor: typeof AudioWorkletProcessor): void;
if (typeof registerProcessor === 'function') {
  registerProcessor('ride', class extends AudioWorkletProcessor {
    private engine = new Engine(sampleRate);
    private notify = false;
    constructor() {
      super();
      this.port.onmessage = (e: MessageEvent<Message>) => {
        if ("level" in e.data) this.notify = e.data.level === 0;
        this.engine.receive(e.data);
      };
    }
    process(_: Float32Array[][], outputs: Float32Array[][]) {
      this.engine.render(outputs[0][0],outputs[0][1]);
      if (this.notify && this.engine.silent) { this.notify = false; this.port.postMessage('silent'); }
      return true;
    }
  });
}
