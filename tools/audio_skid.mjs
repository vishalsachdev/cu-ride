// node tools/audio_skid.mjs  brakes, then skids, on four grounds, through the real mixer. Fails if a skid is no louder than braking, clips, or goes on after the wheel turns again.
import { readFileSync, writeFileSync } from 'node:fs'; import { stripTypeScriptTypes } from 'node:module'; import assert from 'node:assert/strict';
const load = (s) => 'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(s)).toString('base64');
const { Engine } = await import(load(readFileSync('src/systems/audio_engine.ts', 'utf8').replace('./audio_synth.ts', load(readFileSync('src/systems/audio_synth.ts', 'utf8')))));
const rate = 48000, n = 128, blank = { gain: 0, blocked: false, pan: 0 }, all = [];
for (const [name, surface, wet] of [['dry asphalt', 0, 0], ['wet asphalt', 0, 1], ['gravel', 10, 0], ['grass', 9, 0]]) {
  const e = new Engine(rate), f = { speed: 7, rpm: 0, surface, rough: .26, braking: true, coasting: true, wet, hour: 13, night: 0, wind: .3, heading: 0, veg: .1, road: .1, crowd: 0, bar: blank, roof: 0, echo: 0, towers: [blank, blank], train: { ...blank, age: 0, doppler: 1 }, cars: [], paused: false, fx: 1, amb: 1 };
  e.receive({ level: .8 }); const sum = [0, 0, 0], cnt = [0, 0, 0]; let peak = 0;
  for (let i = 0; i < 5 * rate / n; i++) {
    const t = i * n / rate, part = t < 1.5 ? -1 : t < 2.5 ? 0 : t > 2.7 && t < 3.7 ? 1 : t > 4 ? 2 : -1; f.skid = t >= 2.5 && t < 3.7; if (i % 12 === 0) e.receive({ frame: { ...f } });
    const l = new Float32Array(n), r = new Float32Array(n); e.render(l, r); for (let k = 0; k < n; k++) { peak = Math.max(peak, Math.abs(l[k]), Math.abs(r[k])); all.push(l[k], r[k]); if (part >= 0) { sum[part] += l[k] * l[k] + r[k] * r[k]; cnt[part]++; } }
  }
  const db = sum.map((s, i) => 10 * Math.log10(s / cnt[i])); console.log(name.padEnd(12), 'brake', db[0].toFixed(1), 'skid', db[1].toFixed(1), 'after', db[2].toFixed(1), 'dB, peak', peak.toFixed(2));
  assert(db[1] - db[0] > 2 && db[1] - db[0] < 14, name + ' skid level'); assert(Math.abs(db[2] - db[0]) < 1.5, name + ' goes on'); assert(peak < .9, name + ' peak');
}
const b = Buffer.alloc(all.length * 2); all.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2)); writeFileSync('raw/skid.s16', b); console.log('sample: raw/skid.s16 (48 kHz stereo)');
