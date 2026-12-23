/**
 * Baked poses for pedestrians and cyclists. The 23-bone bodies come from pipeline/people5_make.py. Every clip is solved here once per body with real targets
 * (feet on the ground, a hand on the bag strap, on the handlebar, in a pocket), stored as skin matrices in one float texture, and only read and blended by the vertex shader.
 * Body frame: +y up, +z forward, +x the left side, metres. All limbs are two-bone solutions, so a planted foot does not slide: the point of contact (heel, sole, ball of the foot)
 * moves back at exactly body speed, because the phase advances with the distance walked and CYCLE says how far one loop carries the body.
 */
export const NB = 23, FR = 24;
export const CLIP = { walk: 0, brisk: 1, pocket: 2, strap: 3, walkPhone: 4, walkCup: 5, old: 6, jog: 7, idle: 8, idlePocket: 9, phone: 10, wait: 11, talk: 12, listen: 13, talkCup: 14, bench: 15, benchPhone: 16, benchLean: 17, lawnA: 18, lawnB: 19, cycle: 20, chair: 21, push: 22, scoot: 23, pushStand: 24 };
export const NCLIP = 25;
/** seconds per loop for clips driven by time (the walks, jog and cycle are driven by phase) */
export const PERIOD = [1, 1, 1, 1, 1, 1, 1, 1, 9, 10, 9, 11, 7, 9, 8, 10, 9, 11, 10, 9, 1, 1, 1, 6, 9];
/** metres of travel per loop (two steps) for a leg of 0.87 m */
export const CYCLE: Record<number, number> = { 0: 1.38, 1: 1.52, 2: 1.24, 3: 1.36, 4: 1.16, 5: 1.3, 6: 1.0, 7: 2.1, 21: 1.15, 22: 1.28, 23: 24 };
export const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19, 8, 12];
export const B = { pelvis: 0, spine: 1, chest: 2, neck: 3, head: 4, clavL: 5, uarmL: 6, farmL: 7, handL: 8, clavR: 9, uarmR: 10, farmR: 11, handR: 12, thighL: 13, shinL: 14, footL: 15, toeL: 16, thighR: 17, shinR: 18, footR: 19, toeR: 20, fingL: 21, fingR: 22 };

export type V = [number, number, number]; export type M3 = number[]; // row major
const I: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const mul = (a: M3, b: M3): M3 => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return o; };
const tr = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export const ap = (m: M3, v: V): V => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a: V, b: V): V => add(a, b, -1);
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a: V) => Math.sqrt(dot(a, a)), nrm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** right-handed turns: X tips the head forward and the toes down, Y turns to the left, Z leans to the right */
export const RX = (t: number): M3 => { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, c, -s, 0, s, c]; }, RY = (t: number): M3 => { const c = Math.cos(t), s = Math.sin(t); return [c, 0, s, 0, 1, 0, -s, 0, c]; }, RZ = (t: number): M3 => { const c = Math.cos(t), s = Math.sin(t); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const about = (u: V, t: number): M3 => { const [x, y, z] = u, c = Math.cos(t), s = Math.sin(t), C = 1 - c; return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C]; };
/** orthonormal frame with first axis d and second axis as close to h as possible */
const frame = (d: V, h: V): M3 => { const a = nrm(d), b = nrm(add(h, a, -dot(h, a))), c = cross(a, b); return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]]; };
const align = (d0: V, h0: V, d1: V, h1: V): M3 => mul(frame(d1, h1), tr(frame(d0, h0)));
const TAU = Math.PI * 2, clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface RigIn { pivots: number[][]; palmL?: number[]; palmR?: number[]; foot?: number[] }
export interface Rig { P: V[]; L1: number; L2: number; ankY: number; hipY: number; stride: number; palm: [V, V]; heel: number; ball: number; shY: number; shX: number; /** front of the chest */ dz: number }
export function makeRig(a: RigIn): Rig {
  const P = a.pivots as V[], L1 = len(sub(P[B.thighL], P[B.shinL])), L2 = len(sub(P[B.shinL], P[B.footL])), az = P[B.footL][2], f = a.foot ?? [az - 0.06, az + 0.2];
  return { P, L1, L2, ankY: P[B.footL][1], hipY: P[B.thighL][1], stride: (L1 + L2) / 0.87, palm: [(a.palmL ?? [0, -1, 0]) as V, (a.palmR ?? [0, -1, 0]) as V], heel: f[0] - az + 0.012, ball: P[B.toeL][2] - az + 0.012, shY: P[B.uarmL][1], shX: Math.abs(P[B.uarmL][0]), dz: P[B.chest][2] };
}

interface Arm { /** wrist target in chest space (as in the rest pose) */ to?: V; pole?: V; /** or a hanging arm: forward swing, elbow bend, outward angle */ sw?: number; el?: number; ab?: number; /** finger direction and palm direction, chest space; missing = follows the forearm, palm to the thigh */ dir?: V; palm?: V; fist?: number; world?: boolean }
interface Leg { /** ankle target, body frame */ to: V; pitch: number; toe?: number; yaw: number; pole: V }
interface Pose { hip: V; pel: M3; spine: M3; chest: M3; neck: M3; head: M3; arm: [Arm, Arm]; leg: [Leg, Leg]; shrug: number }

/** where the ankle is, and how the foot is tilted, at gait phase p for a stride of C metres; duty = share of the loop the foot is down */
function foot(r: Rig, p: number, C: number, duty: number, strike: number, push: number, lift: number): [number, number, number, number] {
  p -= Math.floor(p); const h = r.ankY, hl = r.heel, bl = r.ball;
  const stance = (q: number): [number, number, number, number] => { // q 0..1 through stance; the point of contact runs back linearly
    const s = C * duty * (0.5 - q) + 0.02, a = q < 0.16 ? -strike * (1 - ss(0, 0.16, q)) : push * ss(0.52, 1, q) ** 1.5; // + = heel up
    const pv = a < 0 ? hl : bl, c = Math.cos(a), sn = Math.sin(a), dy = h, dz = -pv; // ankle about the pivot on the ground
    return [s - 0.03 + pv + dz * c + dy * sn, dy * c - dz * sn, a, Math.max(0, a) * 0.85];
  };
  if (p < duty) return stance(p / duty);
  const t = (p - duty) / (1 - duty), a = stance(1), b = stance(0), e = t * t * (3 - 2 * t) * 0.55 + t * 0.45, y = Math.sin(Math.PI * Math.min(1, t * 1.05)) * lift * (1 - 0.35 * t), pt = lerp(a[2], b[2], ss(0, 0.8, t));
  return [lerp(a[0], b[0], e), lerp(a[1], b[1], ss(0.1, 1, t)) + y, pt, Math.max(0, a[3] * (1 - ss(0, 0.35, t)))];
}

const FWD: V = [0, 0, 1], look0 = (u: number, seed: number) => 0.3 * Math.sin(TAU * (u + seed)) * ss(0, 0.7, Math.sin(TAU * (2 * u + seed * 3)));
function evalPose(r: Rig, clip: number, u: number, seed: number): Pose {
  const hv = (k: number) => { const x = Math.sin(seed * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); }, w = (k: number, ph = 0) => Math.sin(TAU * (u * k + ph)), K = CLIP, sY = r.shY, cz = r.dz, br = w(3) * 0.008;
  const hang = (sw: number, el: number, ab = 0.1): Arm => ({ sw, el, ab });
  const stand = (dx: number, dz: number, yaw: number, s: number): Leg => ({ to: [s * dx, r.ankY, dz], pitch: 0, yaw: s * yaw, pole: [s * 0.12, 0, 1] });
  const o: Pose = { hip: [0, r.hipY - 0.008, 0], pel: I, spine: I, chest: I, neck: I, head: I, arm: [hang(0.02, 0.22), hang(0.02, 0.24)], leg: [stand(0.1, 0, 0.12, 1), stand(0.1, 0, 0.12, -1)], shrug: 0 };
  const trunk = (lean: number, yaw: number, roll: number, nod: number, turn: number, tilt: number) => { o.spine = mul(RY(yaw * 0.5), mul(RX(lean * 0.5), RZ(roll * 0.5))); o.chest = o.spine; o.neck = mul(RY(turn * 0.4), RX(nod * 0.4)); o.head = mul(RY(turn * 0.6), mul(RX(nod * 0.6), RZ(tilt))); };
  // hands with a job (chest space: the numbers are places on the resting body)
  const pocket = (s: number): Arm => ({ to: [s * (r.shX + 0.005), sY - 0.475, cz + 0.105], pole: [s * 0.75, -0.2, -1], dir: [-s * 0.62, -0.62, 0.42], palm: [-s * 0.4, 0, -1], fist: 0.5 });
  const strapH = (s: number): Arm => ({ to: [s * 0.125, sY - 0.20, cz + 0.165], pole: [s * 0.62, -1, -0.15], dir: [-s * 0.35, 0.8, 0.12], palm: [s * 0.15, -0.1, -1], fist: 1.35 });
  const phoneH = (k = 0): Arm => ({ to: [-0.075, sY - 0.215 + k, cz + 0.285], pole: [-0.5, -1, -0.25], dir: [0.3, 0.72, 0.6], palm: [0.12, 0.6, -0.78], fist: 0.45 });
  const cupH = (k = 0): Arm => ({ to: [-0.19, sY - 0.27 + k, cz + 0.27], pole: [-0.35, -1, -0.5], dir: [0.42, 0.1, 0.9], palm: [0.9, 0, -0.42], fist: 0.75 });
  if (clip === K.chair) { // one loop = one push on the hand rims: hands run forward with the rim, let go, swing back below it. The chair (people_aid.ts) is built to the same numbers
    const p = u < 0.42 ? u / 0.42 : 1 - (u - 0.42) / 0.58, e = p * p * (3 - 2 * p), th = -0.5 + 1.55 * e, off = u < 0.42 ? 0 : 0.05 * Math.sin(Math.PI * (u - 0.42) / 0.58), R = 0.265 + off; o.hip = [0, 0.545, -0.03]; o.pel = RX(-0.1); trunk(0.10 + 0.16 * e, 0, 0, -0.06 - 0.1 * e, 0, 0);
    for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1; o.leg[s] = { to: [sg * 0.085, r.ankY + 0.13, r.L1 + 0.05], pitch: -0.12, yaw: sg * 0.08, pole: [sg * 0.1, 1, 0.6] }; o.arm[s] = { world: true, to: [sg * (0.315 + off * 0.8), 0.33 + R * Math.cos(th) + 0.055, 0.0 + R * Math.sin(th) - 0.03], pole: [sg * 0.75, 0.1, -1], dir: [-sg * 0.15, -0.75 + 0.3 * e, 0.62], palm: [-sg, -0.25, 0], fist: 0.75 - off * 6 }; }
    return o;
  }
  if (clip === K.scoot) { // on the deck, one foot behind the other, both hands on the bar
    o.hip = [0.01 + 0.006 * w(1), r.hipY + 0.115, -0.09]; o.pel = mul(RY(-0.3), RZ(0.02 * w(1))); trunk(0.10 + br, 0.42, 0, -0.08, 0.06 + look0(u, seed), 0); o.leg = [{ to: [0.035, r.ankY + 0.15, 0.115], pitch: 0, yaw: -0.05, pole: [0.15, 0, 1] }, { to: [-0.045, r.ankY + 0.15, -0.205], pitch: 0, yaw: -0.55, pole: [-0.35, 0, 1] }];
    for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1; o.arm[s] = { world: true, to: [sg * 0.225, 1.10, 0.265], pole: [sg * 0.8, -1, -0.3], dir: [-sg * 0.25, -0.12, 0.95], palm: [0, -1, -0.2], fist: 0.9 }; } return o;
  }
  if (clip <= K.jog || clip === K.push) {
    const jog = clip === K.jog, old = clip === K.old, C = CYCLE[clip] * r.stride, duty = jog ? 0.36 : old ? 0.68 : 0.62, ph = [u, u + 0.5];
    const width = (jog ? 0.035 : old ? 0.085 : 0.055) + 0.02 * hv(1), tout = 0.06 + 0.12 * hv(2); let y = r.hipY - (jog ? 0.035 : 0.012);
    const F = ph.map((p) => foot(r, p, C, duty, jog ? 0.12 : old ? 0.16 : 0.34, jog ? 0.75 : old ? 0.42 : 0.72, jog ? 0.13 : old ? 0.03 : 0.045));
    // the hips ride as high as the legs allow, smoothed over the loop
    let sum = 0, n = 0; for (let k = -4; k <= 4; k++) { let m = r.hipY - (jog ? 0.05 : 0.010); for (const q of [0, 0.5]) { const f = foot(r, u + q + k / 36, C, duty, jog ? 0.12 : old ? 0.16 : 0.34, jog ? 0.75 : old ? 0.42 : 0.72, 0.04), pp = u + q + k / 36, pf = pp - Math.floor(pp); if (pf < duty) m = Math.min(m, f[1] + Math.sqrt(Math.max(0.01, ((r.L1 + r.L2) * 0.993) ** 2 - f[0] * f[0]))); } const g = Math.exp(-k * k / 8); sum += m * g; n += g; } y = sum / n; if (jog) y += 0.028 * Math.sin(TAU * 2 * (u - 0.24));
    const s1 = Math.sin(TAU * (u + 0.03)), c1 = Math.cos(TAU * u), sway = 0.018 * (old ? 1.5 : 1) * Math.sin(TAU * (u - 0.02)), yaw = -(jog ? 0.12 : 0.075) * c1, list = (old ? 0.045 : 0.05 + 0.03 * hv(3)) * Math.sin(TAU * (u - 0.04));
    o.hip = [sway, y, 0]; o.pel = mul(RY(yaw), RZ(list * 0.8)); const lean = (jog ? 0.16 : old ? 0.2 : clip === K.brisk ? 0.07 : 0.035) + (hv(4) - 0.5) * 0.04;
    trunk(lean + 0.012 * Math.cos(TAU * 2 * u), -yaw * 2.1, -list * 1.35, (old ? 0.02 : -lean * 0.55) + (hv(5) - 0.5) * 0.08, yaw * 1.0, list * 0.4 + (hv(6) - 0.5) * 0.05);
    for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1, f = F[s]; o.leg[s] = { to: [sg * width + sway * 0.25, f[1], f[0]], pitch: f[2], toe: f[3], yaw: sg * tout, pole: [sg * 0.07, 0, 1] }; }
    const amp = (jog ? 0.52 : old ? 0.2 : clip === K.brisk ? 0.42 : clip === K.walk ? 0.31 : 0.26) * (0.82 + 0.36 * hv(7)), el0 = jog ? 1.5 : 0.16 + 0.14 * hv(8), lag = 0.04;
    for (let s = 0; s < 2; s++) { const q = -Math.cos(TAU * (u - lag + s * 0.5)) * 1, sw = (jog ? -0.12 : -0.04) + amp * q, el = el0 + (jog ? 0.16 : 0.34) * Math.max(0, q + 0.25) * (jog ? 1 : amp * 2.2); o.arm[s] = { sw, el, ab: (jog ? 0.16 : 0.09) + 0.05 * hv(9), fist: jog ? 0.8 : 0.12 + 0.2 * hv(10) }; }
    if (clip === K.push) for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1; o.arm[s] = { world: true, to: [sg * 0.175, 1.015, 0.36], pole: [sg * 0.7, -1, -0.5], dir: [-sg * 0.1, -0.05, 1], palm: [0, -1, -0.15], fist: 0.85 }; }
    if (clip === K.pocket) o.arm = [pocket(1), pocket(-1)]; if (clip === K.strap) { if (hv(11) < 0.5) o.arm[0] = strapH(1); else o.arm[1] = strapH(-1); }
    if (clip === K.walkPhone) { o.arm[1] = phoneH(0.006 * c1); o.neck = RX(0.2); o.head = RX(0.27); } if (clip === K.walkCup) o.arm[1] = cupH(0.006 * c1); void s1; return o;
  }
  if (clip === K.cycle) { // one loop = one turn of the crank; the bike is built to the same numbers (people_bike.ts)
    const lean = 0.42; o.hip = [0.008 * w(1), Math.min(1.045, 0.215 + 0.965 * (r.L1 + r.L2)), -0.235]; o.pel = mul(RX(0.2), RZ(0.03 * w(1))); trunk(lean, 0, -0.03 * w(1), -0.42 + 0.02 * w(1), 0.12 * w(1, 0.2) * 0, 0);
    for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1, a = TAU * (u + s * 0.5), py = 0.3 + Math.cos(a) * 0.17, pz = 0.09 + Math.sin(a) * 0.17, pt = 0.14 - 0.2 * Math.cos(a + 0.7), d = r.ball - 0.012, h = r.ankY + 0.012; o.leg[s] = { to: [sg * 0.115, py + h * Math.cos(pt) + d * Math.sin(pt), pz - d * Math.cos(pt) + h * Math.sin(pt)], pitch: pt, yaw: sg * 0.05, pole: [sg * 0.06, 0.2, 1] }; o.arm[s] = { world: true, to: [sg * 0.292, 1.088, 0.205], pole: [sg * 0.85, -1, -0.3], dir: [-sg * 0.36, -0.05, 0.9], palm: [-sg * 0.1, -1, -0.25], fist: 0.9 }; }
    return o;
  }
  const mir = hv(20) < 0.5 ? 1 : -1, look = 0.38 * w(1, seed) * ss(-0.2, 0.7, w(2, seed * 3)); // now and then a look to the side
  if (clip <= K.talkCup || clip === K.pushStand) { // standing: the weight is on one leg, the other knee is loose, the hips tip toward the free side
    const sh = mir * (0.034 + 0.006 * w(1, 0.3)); o.hip = [sh, r.hipY - 0.016, -0.005]; o.pel = RZ(mir * 0.055); const free: Leg = { to: [-mir * (0.125 + 0.05 * hv(21)), r.ankY + 0.004, 0.06 + 0.07 * hv(22)], pitch: 0, yaw: -mir * (0.2 + 0.25 * hv(23)), pole: [-mir * 0.3, 0, 1] }, load: Leg = { to: [mir * 0.075, r.ankY, -0.02], pitch: 0, yaw: mir * 0.1, pole: [mir * 0.1, 0, 1] };
    o.leg = mir > 0 ? [load, free] : [free, load]; const roll = -mir * 0.075; let nod = 0.03 + 0.03 * w(2, 0.4), turn = look, tilt = (hv(24) - 0.5) * 0.12, lean = 0.015 + br; o.arm = [hang(0.0 + 0.02 * w(1), 0.2 + 0.1 * hv(25), 0.1 + (mir > 0 ? 0.03 : 0)), hang(0.02 - 0.02 * w(1), 0.26 + 0.1 * hv(26), 0.1)];
    if (clip === K.pushStand) { for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1; o.arm[s] = { world: true, to: [sg * 0.175, 1.015, 0.345], pole: [sg * 0.7, -1, -0.5], dir: [-sg * 0.1, -0.05, 1], palm: [0, -1, -0.15], fist: 0.85 }; } lean = 0.06; }
    if (clip === K.idlePocket) { o.arm = [pocket(1), pocket(-1)]; o.shrug = 0.05; }
    if (clip === K.phone) { o.arm[1] = phoneH(0.008 * w(2)); if (hv(27) < 0.5) o.arm[0] = { ...pocket(1) }; else o.arm[0] = { to: [0.03, sY - 0.235, cz + 0.29], pole: [0.6, -1, -0.2], dir: [-0.55, 0.45, 0.6], palm: [-0.6, 0.2, -0.75], fist: 0.7 }; nod = 0.5 + 0.03 * w(1); turn = -0.05; lean = 0.05; }
    if (clip === K.wait) { o.arm[hv(28) < 0.5 ? 0 : 1] = strapH(hv(28) < 0.5 ? 1 : -1); turn = 0.55 * Math.sign(w(1, 0.1)) * ss(0.1, 0.6, Math.abs(w(1, 0.1))); nod = 0; }
    if (clip === K.talk) { const e = 0.5 + 0.5 * w(1, 0.7), g = ss(0.15, 0.6, e); o.arm[1] = { to: [-0.19 + 0.06 * w(4) * g, sY - 0.43 + 0.15 * g + 0.045 * w(6, 0.2) * g, cz + 0.15 + 0.09 * g + 0.03 * w(5) * g], pole: [-0.5, -1, -0.4], dir: [0.3 + 0.2 * w(3) * g, 0.12 + 0.28 * g, 0.9], palm: [0.7, 0.55 * g - 0.1, 0.05], fist: 0.12 + 0.25 * (1 - g) }; if (hv(29) < 0.45) o.arm[0] = pocket(1); else o.arm[0] = hv(33) < 0.5 ? hang(0.05, 0.4, 0.1) : { to: [0.19, sY - 0.43 + 0.09 * g + 0.02 * w(5), cz + 0.15 + 0.06 * g], pole: [0.5, -1, -0.4], dir: [-0.35, 0.1, 0.9], palm: [-0.8, 0.4 * g, 0.05], fist: 0.25 }; nod = 0.05 * w(4) + 0.02; turn = 0.12 * w(1); tilt = 0.05 * w(2); }
    if (clip === K.listen) { if (hv(30) < 0.55) { o.arm = [{ to: [-0.085, sY - 0.255, cz + 0.2], pole: [0.9, -0.75, 0.2], dir: [-1, 0.12, -0.12], palm: [0.1, -0.2, -1], fist: 0.5 }, { to: [0.075, sY - 0.215, cz + 0.225], pole: [-0.9, -0.75, 0.2], dir: [0.95, 0.12, -0.3], palm: [0.2, -0.2, -1], fist: 0.45 }]; } else o.arm = [pocket(1), hang(0.05, 0.3)]; nod = 0.04 + 0.07 * Math.max(0, w(5)) * ss(0, 0.6, w(1)); turn = 0.06 * w(1); tilt = 0.08 * (hv(31) - 0.5) + 0.03 * w(1); }
    if (clip === K.talkCup) { const sip = ss(0.75, 0.98, w(1)); o.arm[1] = { ...cupH(0.27 * sip) }; o.arm[1].to = [-0.19 + 0.1 * sip, sY - 0.27 + 0.235 * sip, cz + 0.27 - 0.075 * sip]; if (hv(32) < 0.6) o.arm[0] = pocket(1); nod = 0.03 - 0.12 * sip + 0.05 * w(4) * (1 - sip); }
    trunk(lean, 0.05 * w(1, 0.2), roll, nod, turn, tilt); return o;
  }
  if (clip <= K.benchLean) {
    o.hip = [0, 0.535, 0]; o.pel = RX(-0.14); const k = hv(33); for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1; o.leg[s] = { to: [sg * (0.1 + 0.03 * hv(34 + s)), r.ankY, r.L1 - 0.02 + 0.09 * (hv(36 + s) - 0.5)], pitch: 0, yaw: sg * 0.15, pole: [sg * 0.12, 1, 0.55] }; o.arm[s] = { world: true, to: [sg * 0.13, 0.665, 0.245], pole: [sg * 0.9, 0.1, -0.7], dir: [-sg * 0.25, -0.12, 1], palm: [0, -1, -0.1], fist: 0.1 }; }
    if (k < 0.5) { const s = seed > 0.5 ? 0 : 1, sg = s ? -1 : 1; o.leg[s] = { to: [-sg * 0.02, r.ankY + 0.03, r.L1 + 0.13], pitch: 0.28, yaw: 0, pole: [sg * 0.12, 1, 0.55] }; } // ankles crossed
    let lean = 0.0 + br, nod = 0.1 + 0.03 * w(2), turn = look * 1.2;
    if (clip === K.benchPhone) { o.arm[1] = { ...phoneH(-0.05), to: [-0.05, sY - 0.29, cz + 0.27] }; o.arm[0] = { to: [0.05, sY - 0.30, cz + 0.27], pole: [0.6, -1, -0.2], dir: [-0.5, 0.45, 0.65], palm: [-0.55, 0.2, -0.8], fist: 0.7 }; nod = 0.52; turn = 0; lean = 0.12; }
    if (clip === K.benchLean) { lean = 0.62; nod = -0.3 + 0.03 * w(2); for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1; o.arm[s] = { world: true, to: [sg * 0.035, 0.665, 0.545], pole: [sg * 1, -0.6, -0.3], dir: [-sg * 0.7, -0.25, 0.6], palm: [-sg * 0.6, 0, -0.7], fist: 0.7 }; } }
    trunk(lean, 0.04 * w(1), 0, nod, turn, 0.04 * w(1, 0.3)); return o;
  }
  if (clip === K.lawnA) { o.hip = [0, 0.105, 0]; o.pel = RX(-0.42); o.leg = [{ to: [0.13, 0.085, r.L1 + r.L2 - 0.05], pitch: -1.2, yaw: 0.25, pole: [0.2, 1, 0] }, { to: [-0.10, r.ankY, 0.50], pitch: 0.0, yaw: -0.1, pole: [-0.1, 1, 0.1] }]; for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1; o.arm[s] = { world: true, to: [sg * 0.27, 0.075, -0.34], pole: [sg * 0.35, 0.2, -1], dir: [sg * 0.45, -0.2, -0.85], palm: [0, -1, 0.1], fist: -0.2 }; } trunk(0.06 + br, 0.03 * w(1), 0, 0.16 + 0.03 * w(2), look, 0.05 * w(1)); return o; }
  // cross-legged on the grass
  o.hip = [0, 0.115, 0]; o.pel = RX(-0.05); o.leg = [{ to: [-0.12, 0.075, 0.31], pitch: 0.7, yaw: -1.2, pole: [1, 0.42, 0.5] }, { to: [0.14, 0.065, 0.24], pitch: 0.7, yaw: 1.2, pole: [-1, 0.42, 0.5] }];
  if (hv(40) < 0.5) for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1; o.arm[s] = { world: true, to: [sg * 0.21, 0.29, 0.20], pole: [sg * 0.8, 0.2, -0.6], dir: [sg * 0.1, -0.25, 1], palm: [0, -1, -0.2], fist: 0.3 }; } else o.arm = [{ world: true, to: [0.1, 0.27, 0.24], pole: [1, -0.1, -0.3], dir: [-0.8, -0.1, 0.4], palm: [-0.3, 0.6, -0.5], fist: 0.5 }, { world: true, to: [-0.1, 0.26, 0.25], pole: [-1, -0.1, -0.3], dir: [0.8, -0.1, 0.4], palm: [0.3, 0.6, -0.5], fist: 0.5 }];
  trunk(0.16 + br, 0.04 * w(1), 0, 0.14 + 0.05 * w(2), look * 1.3, 0.05 * w(1)); return o;
}

/** two-bone limb from joint a (now at A) toward the wrist or ankle target; returns the world turns of both bones */
export function limb(ra: V, rb: V, rc: V, hinge0: V, A: V, C: V, pole: V, bend: number): [M3, M3] {
  const l1 = len(sub(rb, ra)), l2 = len(sub(rc, rb)); let d = sub(C, A), D = len(d); const mx = (l1 + l2) * 0.998, mn = Math.abs(l1 - l2) + 0.03; if (D > mx || D < mn) { D = clamp(D, mn, mx); } d = nrm(d);
  const a = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(1e-6, l1 * l1 - a * a)), p = nrm(add(pole, d, -dot(pole, d))), K = add(add(A, d, a), p, h), E = add(A, d, D), u = sub(K, A), f = sub(E, K); let hn = cross(u, f); if (len(hn) < 1e-5) hn = cross(p, d); hn = nrm(hn); void bend;
  return [align(sub(rb, ra), hinge0, u, hn), align(sub(rc, rb), hinge0, f, hn)];
}

/** writes NB x 12 floats: rows of the 3x4 skin matrix per bone */
function bake(r: Rig, o: Pose, out: Float32Array) {
  const P = r.P, R: M3[] = new Array(NB), T: V[] = new Array(NB), J: V[] = new Array(NB); // J = where the joint is now
  const set = (b: number, m: M3, at: V) => { R[b] = m; J[b] = at; const q = ap(m, P[b]); T[b] = sub(at, q); }, on = (par: number, q: V): V => add(ap(R[par], q), T[par]);
  const mid: V = [0, (P[B.thighL][1] + P[B.thighR][1]) / 2, (P[B.thighL][2] + P[B.thighR][2]) / 2], pj = add(o.hip, ap(o.pel, sub(P[0], mid))); set(0, o.pel, pj);
  set(B.spine, mul(o.pel, o.spine), on(0, P[B.spine])); set(B.chest, mul(R[B.spine], o.chest), on(B.spine, P[B.chest])); set(B.neck, mul(R[B.chest], o.neck), on(B.chest, P[B.neck])); set(B.head, mul(R[B.neck], o.head), on(B.neck, P[B.head]));
  for (let s = 0; s < 2; s++) {
    const sg = s ? -1 : 1, [cl, ua, fa, ha, fi] = s ? [B.clavR, B.uarmR, B.farmR, B.handR, B.fingR] : [B.clavL, B.uarmL, B.farmL, B.handL, B.fingL], a = o.arm[s], Rc = R[B.chest];
    set(cl, mul(Rc, RZ(sg * (o.shrug - (a.to ? 0 : 0.06)))), on(B.chest, P[cl])); const S = on(cl, P[ua]), h0 = nrm(cross(sub(P[fa], P[ua]), sub(P[ha], P[fa]))); let mU: M3, mF: M3, dir: V, palm: V;
    if (a.to) { const C = a.world ? a.to : on(B.chest, a.to), pole = a.world ? a.pole! : ap(Rc, a.pole!); [mU, mF] = limb(P[ua], P[fa], P[ha], h0, S, C, pole, 0); dir = a.world ? a.dir! : ap(Rc, a.dir!); palm = a.world ? a.palm! : ap(Rc, a.palm!); }
    else { // a hanging arm swings in a plane turned a little inward; the elbow only bends forward
      const sw = a.sw!, e = a.el!, ab = a.ab!, u: V = [sg * Math.sin(ab), -Math.cos(sw) * Math.cos(ab), Math.sin(sw)], f: V = [sg * (Math.sin(ab) - 0.34 * Math.sin(e)), -Math.cos(sw + e), Math.sin(sw + e)], uw = ap(Rc, nrm(u)), fw = ap(Rc, nrm(f)), hn = nrm(cross(uw, fw)); mU = align(sub(P[fa], P[ua]), h0, uw, hn); mF = align(sub(P[ha], P[fa]), h0, fw, hn); dir = ap(Rc, nrm([f[0] - sg * 0.05, f[1], f[2] + 0.02])); palm = ap(Rc, [-sg, 0, -0.28]);
    }
    // the hand's turn about the forearm is shared with the forearm, so the wrist does not pinch
    const d0 = sub(P[fi], P[ha]), n0 = r.palm[s]; let mH = align(d0, n0, dir, palm); const ax = nrm(ap(mF, sub(P[ha], P[fa]))), c0 = ap(mF, n0), c1 = ap(mH, n0), q0 = nrm(add(c0, ax, -dot(c0, ax))), q1 = nrm(add(c1, ax, -dot(c1, ax))), tw = Math.atan2(dot(cross(q0, q1), ax), dot(q0, q1)); mF = mul(about(ax, tw * 0.5), mF);
    set(ua, mU, S); set(fa, mF, on(ua, P[fa])); set(ha, mH, on(fa, P[ha])); const fx = nrm(cross(d0, n0)); set(fi, mul(mH, about(fx, a.fist ?? 0.15)), on(ha, P[fi]));
  }
  for (let s = 0; s < 2; s++) {
    const [th, sh, ft, to] = s ? [B.thighR, B.shinR, B.footR, B.toeR] : [B.thighL, B.shinL, B.footL, B.toeL], g = o.leg[s], H = on(0, P[th]), [mT, mS] = limb(P[th], P[sh], P[ft], [1, 0, 0], H, g.to, g.pole, 0), Y = RY(g.yaw), rest = Math.atan2(P[to][0] - P[ft][0], P[to][2] - P[ft][2]); // the rest foot points a little outward
    const Fm = mul(Y, mul(RX(g.pitch), RY(-rest))); set(th, mT, H); set(sh, mS, on(th, P[sh])); set(ft, Fm, on(sh, P[ft])); set(to, mul(Y, mul(RX(g.pitch - (g.toe ?? 0)), RY(-rest))), on(ft, P[to]));
  }
  for (let b = 0; b < NB; b++) { const m = R[b], t = T[b], k = b * 12; out[k] = m[0]; out[k + 1] = m[1]; out[k + 2] = m[2]; out[k + 3] = t[0]; out[k + 4] = m[3]; out[k + 5] = m[4]; out[k + 6] = m[5]; out[k + 7] = t[1]; out[k + 8] = m[6]; out[k + 9] = m[7]; out[k + 10] = m[8]; out[k + 11] = t[2]; }
}
void FWD;
/** one frame of one clip: NB x 12 floats into out */
export function bakeFrame(rig: Rig, clip: number, f: number, seed: number, out: Float32Array) { bake(rig, evalPose(rig, clip, f / FR, seed), out); }
