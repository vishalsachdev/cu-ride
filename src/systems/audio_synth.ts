/** Seeded, original sounds. Generated once on the audio thread and shared by all voices. */
const TAU = Math.PI * 2;
/** Small seeded generator (mulberry32). */
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export type Wave = Float32Array[];
/** Looping noise. Pink (Kellet filter) is the base of tyres, wind and leaves; brown is traffic rumble. The loop seam is a noise-to-noise join, so it does not click. */
export function noise(kind: 'white' | 'pink' | 'brown', sec: number, sr: number, seed: number): Wave {
  const r = rng(seed), n = Math.floor(sec * sr), o = new Float32Array(n); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    if (kind === 'white') o[i] = w * 0.5;
    else if (kind === 'pink') { b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; o[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; }
    else { br = (br + 0.02 * w) / 1.02; o[i] = br * 3.2; }
  }
  // crossfade the last 30 ms into the first so the loop point is smooth even for brown noise
  const f = Math.floor(0.03 * sr); for (let i = 0; i < f; i++) { const a = i / f; o[i] = o[i] * a + o[n - f + i] * (1 - a); } return [o.slice(0, n - f)];
}

/** One-pole resonator, the building block of formants and bell-ish rings. */
function reson(f: number, bw: number, sr: number) { const r = Math.exp(-Math.PI * bw / sr), c = 2 * r * Math.cos(TAU * f / sr); return { a1: c, a2: -r * r, g: 1 - r, y1: 0, y2: 0, f, bw }; }
function resRun(s: ReturnType<typeof reson>, x: number) { const y = s.g * x + s.a1 * s.y1 + s.a2 * s.y2; s.y2 = s.y1; s.y1 = y; return y; }

/** Bicycle bell: a small thin dome. Inharmonic partials with short rings; the near-twin partials make the shimmer. */
export function bikeBell(sr: number): Wave {
  const n = Math.floor(sr * 1.5), o = new Float32Array(n), P = [[1, 1, 0.55], [1.004, 0.7, 0.5], [2.71, 0.5, 0.28], [2.73, 0.35, 0.26], [5.15, 0.28, 0.12], [8.4, 0.12, 0.06]], f0 = 1420;
  for (let i = 0; i < n; i++) { const t = i / sr; let s = 0; for (const [m, a, d] of P) if (f0 * m < sr * .46) s += a * Math.sin(TAU * f0 * m * t) * Math.exp(-t / d); o[i] = s * Math.min(1, t / 0.0008) * 0.22 * 1; }
  return [o];
}
/** A short tap on a car horn: two reedy tones a major third apart, each a stack of falling harmonics, slightly out of step. Made from numbers, no recording. */
export function carHorn(sr: number): Wave {
  const n = Math.floor(sr * 0.42), o = new Float32Array(n);
  for (const [f, a] of [[415, 1], [519, .85]]) for (let k = 1; k <= 9 && f * k < sr * .45; k++) {
    const g = a * (k === 1 ? .55 : k < 5 ? .8 : .45) / k, p = k * k * .7, q = TAU * f * k / sr; for (let i = 0; i < n; i++) o[i] += g * Math.sin(q * i + p);
  }
  for (let i = 0; i < n; i++) { const t = i / sr; o[i] *= .2 * Math.min(1, t / .012) * Math.min(1, (n - i) / sr / .05); }
  return [o];
}
/** Joint, seam or plank under a wheel. kind: slab (sidewalk), brick (paver), plank (boardwalk), tar (road seam), kerb */
export function thump(kind: 'slab' | 'brick' | 'plank' | 'tar' | 'kerb', sr: number, seed = 1): Wave {
  const r = rng(seed), dur = { slab: 0.09, brick: 0.07, plank: 0.16, tar: 0.035, kerb: 0.14 }[kind], n = Math.floor(dur * sr), o = new Float32Array(n);
  const body = { slab: 110, brick: 150, plank: 170, tar: 240, kerb: 105 }[kind], lp = { slab: 0.09, brick: 0.2, plank: 0.14, tar: 0.5, kerb: 0.08 }[kind]; let lpv = 0;
  const pl = kind === 'plank' ? reson(330, 60, sr) : null;
  for (let i = 0; i < n; i++) { const t = i / sr; lpv += lp * ((r() * 2 - 1) - lpv); const hit = Math.exp(-t / (dur * 0.2)); let s = Math.sin(TAU * body * t * (1 - 0.3 * t / dur)) * Math.exp(-t / (dur * 0.3)) + lpv * 1.6 * hit; if (pl) s += resRun(pl, i === 0 ? 1.5 : 0) * 3; o[i] = s * Math.min(1, t / 0.0006) * 0.5; }
  return [o];
}
/** A bike and rider meeting something solid: low thud with a pitch drop, a slap of noise on top. */
export function crash(sr: number, seed = 21): Wave {
  const r = rng(seed), n = Math.floor(sr * 0.42), o = new Float32Array(n); let lo = 0, hi = 0, ph = 0;
  for (let i = 0; i < n; i++) { const t = i / sr, w = r() * 2 - 1; ph += TAU * (52 + 70 * Math.exp(-t / 0.035)) / sr; lo += 0.05 * (w - lo); hi += 0.35 * (w - hi); o[i] = (Math.sin(ph) * Math.exp(-t / 0.085) * 0.75 + lo * 2.6 * Math.exp(-t / 0.05) + hi * 0.55 * Math.exp(-t / 0.014)) * Math.min(1, t / 0.0008) * 0.8; }
  return [o];
}
/** Chain, spokes and rack shaken once: short metal partials that hit again and again, each time weaker. */
export function rattle(sr: number, seed = 22): Wave {
  const r = rng(seed), n = Math.floor(sr * 0.5), o = new Float32Array(n);
  for (let k = 0, t0 = 0; k < 11 && t0 < 0.38; k++) { const a = Math.exp(-t0 / 0.13) * (0.5 + 0.5 * r()), P = [620 + r() * 260, 1480 + r() * 700, 2900 + r() * 1300, 4700 + r() * 1500], s = Math.floor(t0 * sr); for (let i = 0; i < 0.06 * sr && s + i < n; i++) { const t = i / sr; let v = 0; for (let q = 0; q < 4; q++) v += Math.sin(TAU * P[q] * t) * Math.exp(-t / (0.018 / (1 + q * 0.6))) * [0.5, 0.45, 0.3, 0.18][q]; o[s + i] += a * v * Math.min(1, t / 0.0005) * 0.3; } t0 += 0.018 + r() * 0.045; }
  return [o];
}
/** Freewheel pawls: 16 clicks, played in a loop at a rate proportional to wheel speed. */
export function ratchet(sr: number, seed = 5, chain = false): Wave {
  const r = rng(seed), per = 1 / 64, n = Math.floor(sr * per * 16), o = new Float32Array(n);
  for (let c = 0; c < 16; c++) { const a = 0.7 + r() * 0.5, f = chain ? (c % 2 ? 1170 : 840) + r() * 130 : 1680 + r() * 480, st = Math.floor(c * per * sr); for (let i = 0; i < 0.006 * sr && st + i < n; i++) { const t = i / sr; o[st + i] += Math.min(1,t/.0004) * a * (Math.sin(TAU * f * t) * Math.exp(-t / (chain ? .0019 : .0011)) + (r() * 2 - 1) * Math.exp(-t / 0.0004) * 0.6); } }
  for (let i = 0; i < n; i++) o[i] *= 0.4; return [o];
}
/** Derailleur shift: a quick two-step tick-clunk. */
export function shiftClick(sr: number): Wave {
  const n = Math.floor(sr * 0.16), o = new Float32Array(n), r = rng(9);
  for (const [t0, a, f] of [[0, 1, 3400], [0.045, 0.7, 1900]]) for (let i = 0; i < 0.03 * sr; i++) { const t = i / sr, k = Math.floor((t0 + t) * sr); if (k < n) o[k] += Math.min(1,t/.0004) * a * (Math.sin(TAU * f * t) * Math.exp(-t / 0.004) + (r() * 2 - 1) * Math.exp(-t / 0.0015) * 0.5); }
  for (let i = 0; i < n; i++) o[i] *= 0.35; return [o];
}

/** Pitched, swept tone with a few harmonics, a building block for birds. f is Hz as a function of 0..1 time. */
function tone(o: Float32Array, sr: number, t0: number, dur: number, f: (u: number) => number, amp: number, harm: number[] = [1], vib = 0, attack = 0.012) {
  let ph = 0; const s = Math.floor(t0 * sr), n = Math.floor(dur * sr);
  for (let i = 0; i < n && s + i < o.length; i++) { const u = i / n, t = i / sr, fr = f(u) * (1 + vib * Math.sin(TAU * 38 * t)); ph += TAU * fr / sr; let v = 0; for (let h = 0; h < harm.length; h++) if (fr * (h + 1) < sr * .46) v += harm[h] * Math.sin(ph * (h + 1)); o[s + i] += amp * v * Math.min(t / attack, 1, (dur - t) / 0.02) * 1; }
}
/** Eight small-bird phrases for early October: chickadee, cardinal, sparrow, robin, nuthatch, jay, crow. */
export function birds(sr: number): Wave[] {
  const r = rng(77), out: Wave[] = [], mk = (sec: number) => new Float32Array(Math.floor(sec * sr));
  { const o = mk(1.0); tone(o, sr, 0.02, 0.32, (u) => 3900 - 150 * u, 0.3); tone(o, sr, 0.42, 0.42, (u) => 3350 - 80 * u, 0.3); out.push([o]); } // chickadee "fee-bee"
  { const o = mk(1.1); tone(o, sr, 0.02, 0.1, () => 3500, 0.2, [1, 0.4], 0.01); for (let k = 0; k < 4; k++) { tone(o, sr, 0.2 + k * 0.17, 0.09, () => 3300 + r() * 200, 0.2, [1, 0.5], 0.02); } tone(o, sr, 0.95, 0.12, () => 4000, 0.18); out.push([o]); } // chick-a-dee-dee
  { const o = mk(1.6); for (let k = 0; k < 5; k++) tone(o, sr, 0.05 + k * 0.28, 0.24, (u) => 3400 * Math.pow(0.42, u * 1.0) + 600, 0.28 - k * 0.02, [1, 0.25], 0.004); out.push([o]); } // cardinal "cheer"
  { const o = mk(1.2); for (let k = 0; k < 6; k++) tone(o, sr, 0.04 + k * 0.15 + r() * 0.03, 0.05, () => 3100 + r() * 700, 0.2, [1, 0.6, 0.3]); out.push([o]); } // sparrow chatter
  { const o = mk(1.9); let t = 0.05; for (let k = 0; k < 7; k++) { const a = 2300 + r() * 1400, b = 2300 + r() * 1400, d = 0.09 + r() * 0.1; tone(o, sr, t, d, (u) => a + (b - a) * u, 0.22, [1, 0.2], 0.01); t += d + 0.04 + r() * 0.06; } out.push([o]); } // robin warble
  { const o = mk(1.1); for (let k = 0; k < 4; k++) tone(o, sr, 0.04 + k * 0.17, 0.12, (u) => 1600 + 160 * Math.sin(u * 6), 0.22, [1, 0.7, 0.5, 0.3]); out.push([o]); } // nuthatch "yank"
  { const o = mk(0.9), c1 = [reson(1100, 160, sr), reson(2400, 300, sr)]; for (let k = 0; k < 2; k++) { const s = Math.floor((0.05 + k * 0.38) * sr), n = Math.floor(0.3 * sr); let ph = 0; for (let i = 0; i < n && s + i < o.length; i++) { const u = i / n; ph += TAU * (900 - 380 * u) / sr; let src = 0; for (let h = 1; h <= 14; h++) src += Math.sin(ph * h) / h; const y = c1[0].g * 0 + resRun(c1[0], src * 0.4) + resRun(c1[1], src * 0.3) * 0.7; o[s + i] += y * 1.2 * Math.min(1, u * 12) * Math.min(1, (1 - u) * 8) * (0.8 + 0.2 * Math.sin(i / sr * 160)); } } out.push([o]); } // crow caw
  { const o = mk(0.8); for (let k = 0; k < 2; k++) tone(o, sr, 0.05 + k * 0.3, 0.2, (u) => 2300 + 700 * u, 0.2, [1, 0.8, 0.6, 0.5, 0.3], 0.03); out.push([o]); } // jay
  return out;
}

/** Three seconds of a cricket field, stereo. Early October evenings are cool, so chirps are slow (about 1.3 a second, 4 pulses each). */
export function crickets(sr: number): Wave {
  const dur = 3, n = Math.floor(sr * dur), L = new Float32Array(n), R = new Float32Array(n), r = rng(31);
  for (let c = 0; c < 9; c++) {
    const f = 3300 + r() * 480, rate = 1.15 + r() * 0.3, ph = r(), pan = r(), a = 0.05 + r() * 0.05, pp = 0.034 + r() * 0.006, period = 1 / rate; let cs = Math.round(dur * rate); const per = dur / cs; // whole chirps per loop
    for (let k = 0; k < cs; k++) for (let p = 0; p < 4; p++) { const t0 = ((k + ph) * per + p * pp) % dur, s = Math.floor(t0 * sr), len = Math.floor(0.016 * sr); for (let i = 0; i < len; i++) { const t = i / sr, v = a * Math.sin(TAU * f * t) * Math.sin(Math.PI * i / len) ** 2, j = (s + i) % n; L[j] += v * (1 - pan); R[j] += v * pan; } }
    void period;
  }
  return [L, R];
}

/** Crowd murmur: no words, just the sound of many people talking on a quad. Glottal source through vowel formants, in phrases. */
export function babble(sr: number, voices = 18, sec = 10, seed = 12): Wave {
  const r = rng(seed), n = Math.floor(sr * sec), L = new Float32Array(n), R = new Float32Array(n);
  const V = [[730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010], [570, 840, 2410], [300, 870, 2240], [660, 1720, 2410]];
  for (let v = 0; v < voices; v++) {
    const fem = r() < 0.5, f0 = fem ? 180 + r() * 70 : 95 + r() * 40, pan = r(), a = 0.5 / Math.sqrt(voices) * (0.5 + r()), res = [reson(500, 90, sr), reson(1500, 110, sr), reson(2500, 160, sr)];
    let ph = 0, t = r() * 2;
    while (t < sec) { // a phrase of several syllables, then a pause
      const syl = 2 + Math.floor(r() * 7), base = f0 * (0.9 + r() * 0.3);
      for (let k = 0; k < syl; k++) {
        const d = 0.11 + r() * 0.14, vow = V[Math.floor(r() * V.length)], s0 = Math.floor(t * sr), len = Math.floor(d * sr), fm = fem ? 1.12 : 1;
        for (let i = 0; i < len; i++) {
          const j = (s0 + i) % n, u = i / len, fr = base * (1 + 0.12 * Math.sin(u * 2.5 + k) - 0.08 * (k / syl)); ph += fr / sr; if (ph >= 1) ph -= 1;
          const src = (1 - 2 * ph) * 0.9 + (r() * 2 - 1) * 0.12, e = Math.sin(Math.PI * u) ** 1.5;
          for (let q = 0; q < 3; q++) { const re = res[q]; // glide the resonator toward the syllable's vowel
            const tf = vow[q] * fm; if ((i & 63) === 0) { const nr = reson(re.f + (tf - re.f) * 0.5, re.bw, sr); re.a1 = nr.a1; re.a2 = nr.a2; re.g = nr.g; re.f = nr.f; } }
          const y = (resRun(res[0], src) * 0.55 + resRun(res[1], src) * 1.0 + resRun(res[2], src) * 0.8) * e * a; L[j] += y * (1 - pan); R[j] += y * pan;
        }
        t += d + 0.015;
      }
      t += 0.35 + r() * (r() < 0.3 ? 3 : 1.2);
    }
  }
  // seamless loop: voices wrap around the end (index % n), and the nearly-silent gap before wrap hides the join; fade 40 ms at the seam
  const f = Math.floor(0.04 * sr); for (let i = 0; i < f; i++) { const w = i / f; for (const c of [L, R]) { c[i] *= w; c[n - 1 - i] *= w; } }
  return [L, R];
}

/**
 * A tower bell struck once. Real bells have a hum tone an octave down, a prime, a minor third, a fifth and a nominal an octave up,
 * each ringing for a different time. Rendered at f0 and shifted by playback rate for other notes.
 */
export function towerBell(sr: number, f0: number, ring: number): Wave {
  const n = Math.floor(sr * ring * 1.25), o = new Float32Array(n), P = [[0.5, 0.55, 1.0], [1, 1, 0.8], [1.2, 0.55, 0.55], [1.5, 0.4, 0.4], [2, 0.5, 0.45], [2.5, 0.2, 0.25], [3, 0.14, 0.18], [4.1, 0.1, 0.1], [5.4, 0.16, 0.05], [6.8, 0.12, 0.04], [8.6, 0.09, 0.03], [11.3, 0.06, 0.02]];
  for (let i = 0; i < n; i++) { const t = i / sr; let s = 0; for (const [m, a, d] of P) if (f0 * m < sr * .46) s += a * Math.sin(TAU * f0 * m * t + 0.3 * m) * Math.exp(-t / (d * ring * 0.45)); s += (Math.sin(TAU * f0 * 5.7 * t) * Math.exp(-t / 0.05)) * 0.2; o[i] = s * Math.min(1, t / 0.002) * 0.14; }
  return [o];
}
// Short mono tables. Keep a continuous loop by wrapping each grain, including its decay.
export const RATE = 16000;
const wave = (sec: number) => new Float32Array(Math.round(sec * RATE));
function grains(count: number, helmet: boolean) {
  const o = wave(2), random = rng(count);
  for (let k = 0; k < count; k++) {
    const start = Math.floor(random() * o.length), amp = random() ** 2;
    const pitch = helmet ? 550 + random() * 480 : 950 + random() * 1800;
    const decay = helmet ? .007 : .002;
    for (let i = 0; i < RATE * decay * 6; i++) {
      const t = i / RATE, ring = Math.sin(TAU * pitch * t);
      o[(start + i) % o.length] += amp * Math.min(1, i / 6) * Math.exp(-t / decay) *
        (ring + (random() - .5) * (helmet ? .8 : 2));
    }
  }
  return o;
}

// Bass leaking through a doorway. Syncopated kicks and a few soft, detuned chord stabs.
function room() {
  const o = wave(4);
  for (let i = 0; i < 8; i++) {
    const t = i * .5, f = [82, 82, 82, 98, 73, 73, 73, 92][i];
    tone(o, RATE, t, .31, u => 54 + 68 * Math.exp(-u * 15), .45, [1,.25]);
    tone(o, RATE, t + .09, .24, () => f, .22, [1,.4,.15]);
    if (i === 1 || i === 4 || i === 6)
      for (const ratio of [2, 2.51, 3.02]) tone(o, RATE, t + .29, .38, () => f * ratio, .065, [1,.22], 0, .08);
  }
  return o;
}

function periodic(harmonics: number[]) {
  // 100 Hz reference, one complete cycle.
  const o = wave(.01);
  for (let i = 0; i < o.length; i++)
    harmonics.forEach((a, h) => o[i] += a * Math.sin(TAU * i / o.length * (h + 1)));
  return o;
}

export function bank() {
  const pink = noise('pink', 2, RATE, 1)[0], brown = noise('brown', 2, RATE, 3)[0];
  const air = noise('white', 2, RATE, 4)[0], hiss = air.slice(0, RATE);
  for (let i = 0; i < hiss.length; i++) {
    const t = i / RATE;
    hiss[i] *= Math.min(1, t * 48) * Math.exp(-5 * t) * (1 + .25 * Math.sin(19 * t));
  }
  const thunder = wave(4), random = rng(513);
  let low = 0;
  for (let i = 0; i < thunder.length; i++) {
    const t = i / RATE;
    low += .023 * (random() - .5 - low);
    thunder[i] = low * Math.min(1, t * 7) * Math.exp(-.85 * t) *
      (.7 + .26 * Math.sin(t * 9) + .16 * Math.sin(t * 17));
  }
  const samples = {
    pink, brown, air, hiss, thunder, room: room(), helmet: grains(47, true), gravel: grains(544, false),
    sine: periodic([1]), motor: periodic([1,.57,.26,.18,.07]), electric: periodic([1,.07,.21,.03]),
    insects: crickets(RATE)[0], crowd: babble(RATE, 12, 4)[0], ratchet: ratchet(RATE)[0], chain: ratchet(RATE,12,true)[0],
    bell: bikeBell(RATE)[0], shift: shiftClick(RATE)[0], crash: crash(RATE)[0], rattle: rattle(RATE)[0], horn: carHorn(RATE)[0],
    slab: thump('slab', RATE)[0], brick: thump('brick', RATE)[0], kerb: thump('kerb', RATE)[0], tar: thump('tar', RATE)[0],
    tower: towerBell(RATE, 330, 2.8)[0], birds: birds(RATE).map(w => w[0]),
  };
  // Taper individual hits. The looping tables already wrap at a phase boundary or crossfade.
  for (const o of [samples.tower, samples.bell, samples.shift, samples.crash, samples.rattle,
    samples.slab, samples.brick, samples.kerb, samples.tar, hiss, thunder]) {
    const n = Math.min(o.length >> 2, o === samples.tower ? 6400 : 320);
    for (let i = 0; i < n; i++) o[o.length - 1 - i] *= i / n;
  }
  return samples;
}
