import { staticGeometry, staticTexture } from '../core/world_static';
import * as THREE from 'three';
import { add, ap, limb, mul, nrm, RX, RY, RZ, sub, type M3, type V } from './people_pose';
/**
 * Dogs on a leash: three builds of our own (pipeline/people5_dogs.py -> public/models/people/dogs.{json,bin}), 18 bones, two joints per leg.
 * As with the walkers every clip is solved here once with real foot targets (walk in lateral sequence, trot in diagonal pairs, standing, sitting) and stored as skin matrices in a
 * float texture; the vertex shader blends them. Coat colours: a base, a pale and a dark tone per dog, placed by painted masks.
 */
interface DogMeta { id: string; k: number; joints: Record<'S' | 'E' | 'W' | 'P' | 'H' | 'K' | 'A' | 'Q', number[]>; piv: Record<string, number[]>; lods: { v: number; t: number; vo: number; io: number }[] }
export interface DogState { breed: number; tone: number; scale: number; x: number; y: number; z: number; yaw: number; ph: number; amp: number; trot: number; rnd: number }
export interface DogSet { group: THREE.Group; begin(): void; put(d: DogState, dist: number, hx: number, hy: number, hz: number): void; end(): void; cycle(breed: number, trot: number): number; dispose(): void; meshes: THREE.Mesh[] }
const NB = 18, FR = 24, CLIPS = 4, TAU = Math.PI * 2;
/** base, pale, dark per breed (sRGB) */
const COATS: number[][][] = [
  [[0xc79a5e, 0xe2c79c, 0xa97a40], [0x2a2522, 0x37302b, 0x1a1715], [0x5b3a24, 0x7a5638, 0x412818], [0xdcc49a, 0xefe0c2, 0xc7a773]],
  [[0xa67a48, 0xc9a77a, 0x2b2420], [0x8d6a45, 0xb89a72, 0x221d1a], [0xb08a5c, 0xd6bd96, 0x4a3a2c], [0x4a4038, 0x7d6c5a, 0x1f1b18]],
  [[0xb98146, 0xe9dcc4, 0x9a6a38], [0xe8e2d4, 0xf1ede2, 0x9b7a52], [0x9a9188, 0xcfc6b8, 0x5c544d], [0x8f5f36, 0xd8c2a0, 0x4b3524]],
];
const COLLARS = [0x8c1f1f, 0x1f3f7a, 0x1d1d1f, 0x2f5a3a];
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function pose(m: DogMeta, clip: number, u: number, out: Float32Array) {
  const J = m.joints as unknown as Record<string, V>, w = (k: number, p = 0) => Math.sin(TAU * (u * k + p)), wh = J.S[1] / 0.455, walk = clip === 0, trot = clip === 1, sit = clip === 3, C = cyc(m, clip === 1 ? 1 : 0), duty = trot ? 0.46 : 0.64;
  const mid: V = [0, m.piv.chest[1], m.piv.chest[2]]; let bob = 0, pitch = 0, roll = 0, yaw = 0, neck = 0, head = 0, turn = 0, wag = 0, tail = 0;
  if (walk) { bob = 0.006 * w(2, 0.1); roll = 0.035 * w(1); yaw = 0.03 * w(1, 0.2); neck = 0.16 + 0.05 * w(2, 0.3); head = -0.04; wag = 0.22 * w(1, 0.3); }
  else if (trot) { bob = 0.016 * w(2, 0.12); roll = 0.015 * w(1); neck = -0.02 + 0.025 * w(2, 0.4); wag = 0.14 * w(2); tail = 0.2; }
  else { const sn = sit ? 0 : ss(0.2, 0.7, w(1, 0.55)); bob = 0.002 * w(3); neck = sn * 0.95 + 0.03 * w(2); head = sn * 0.25; turn = 0.5 * w(1, 0.15) * (1 - sn); wag = 0.32 * w(4) * ss(-0.2, 0.6, w(1)); tail = 0.1; }
  const R: M3[] = new Array(NB), Jt: V[] = new Array(NB), T: V[] = new Array(NB), I = RX(0), set = (b: number, r: M3, at: V, rest: V) => { R[b] = r; Jt[b] = at; T[b] = sub(at, ap(r, rest)); }, on = (b: number, q: V) => add(ap(R[b], q), T[b]);
  let root: V = [0, mid[1] + bob, mid[2]], Rt = mul(RY(yaw), mul(RX(pitch), RZ(roll)));
  if (sit) { const th = -0.66, S = J.S, off = ap(RX(th), sub(mid, [0, S[1], S[2]])); Rt = RX(th); root = add([0, S[1] + 0.012, S[2] - 0.02], off); }
  set(0, mul(Rt, RY(-yaw * 0.6 - 0.03 * w(1) * (walk ? 1 : 0))), root, mid); set(1, Rt, root, mid);
  set(2, mul(Rt, mul(RY(turn * 0.45), RX(neck + (sit ? 0.42 : 0)))), on(1, m.piv.neck as V), m.piv.neck as V); set(3, mul(R[2], mul(RY(turn * 0.55), RX(head + (sit ? 0.28 : 0) - neck * 0.35))), on(2, m.piv.head as V), m.piv.head as V);
  set(4, mul(R[0], mul(RY(wag * 0.6), RX(tail + (sit ? -0.55 : 0)))), on(0, m.piv.tail1 as V), m.piv.tail1 as V); set(5, mul(R[4], mul(RY(wag), RX(-tail * 0.4))), on(4, m.piv.tail2 as V), m.piv.tail2 as V); void I;
  for (let s = 0; s < 2; s++) for (let hind = 0; hind < 2; hind++) {
    const sg = s ? -1 : 1, fl = (q: V): V => [q[0] * sg, q[1], q[2]], a = fl(J[hind ? 'H' : 'S']), b = fl(J[hind ? 'K' : 'E']), c = fl(J[hind ? 'A' : 'W']), p = fl(J[hind ? 'Q' : 'P']), base = (hind ? 12 : 6) + s * 3, par = hind ? 0 : 1;
    // paw path: straight back at body speed while it carries weight, then lifted forward
    let dz = 0, dy = 0, pit = 0; // pit > 0: heel (wrist, hock) forward over the toes
    if (walk || trot) {
      let ph = u + (trot ? ((s === 0) === (hind === 1) ? 0 : 0.5) : hind ? s * 0.5 : 0.25 + s * 0.5); ph -= Math.floor(ph);
      if (ph < duty) { const q = ph / duty; dz = C * duty * (0.5 - q); pit = lerp(-0.18, 0.34, q) + 0.5 * ss(0.8, 1, q); }
      else { const t = (ph - duty) / (1 - duty); dz = C * duty * (-0.5 + ss(0, 1, t) * 0.6 + t * 0.4); dy = Math.sin(Math.PI * t) * (trot ? 0.075 : 0.05) * wh; pit = lerp(0.84, -0.18, ss(0, 0.9, t)) + 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.25)) * (hind ? 0.55 : 1); }
      dz += hind ? 0.0 : 0.012;
    }
    let P: V = [p[0], p[1] + dy, p[2] + dz], pole: V = hind ? [sg * 0.12, 0.1, 1] : [sg * 0.12, 0, -1];
    if (sit) { if (hind) { P = [sg * 0.115, p[1], J.S[2] - 0.17 * wh - 0.05]; pit = -1.18; pole = [sg * 0.4, 0.5, 1]; } else P = [p[0], p[1], p[2] - 0.015]; }
    const pr = RX(pit), at = add(P, ap(pr, sub(c, p))); at[1] = Math.max(at[1], p[1] + 0.004); const A = on(par, a), [ma, mb] = limb(a, b, c, nrm([hind ? 1 : -1, 0, 0]), A, at, pole, 0);
    set(base, ma, A, a); set(base + 1, mb, on(base, b), b); set(base + 2, pr, on(base + 1, c), c);
  }
  for (let b = 0; b < NB; b++) { const r = R[b], t = T[b], k = b * 12; out[k] = r[0]; out[k + 1] = r[1]; out[k + 2] = r[2]; out[k + 3] = t[0]; out[k + 4] = r[3]; out[k + 5] = r[4]; out[k + 6] = r[5]; out[k + 7] = t[1]; out[k + 8] = r[6]; out[k + 9] = r[7]; out[k + 10] = r[8]; out[k + 11] = t[2]; }
}
const cyc = (m: DogMeta, trot: number) => (m.joints.S[1] / 0.455) * lerp(0.80, 1.12, trot);

const HEAD = /* glsl */ `
attribute vec4 aMask; attribute vec4 aB; attribute vec4 aW; attribute vec4 dPose; attribute vec4 dMore; attribute vec3 dBase; attribute vec3 dPale; attribute vec3 dDark;
uniform float uTime; uniform highp sampler2D uDog; __V__
void at(float clip, float u, vec3 p, vec3 n, out vec3 po, out vec3 no) {
  float f = u * ${FR}., f0 = floor(f), t = f - f0, base = (dMore.x * ${CLIPS}. + clip) * ${FR}.; int ra = int(base + mod(f0, ${FR}.) + .5), rb = int(base + mod(f0 + 1., ${FR}.) + .5); po = vec3(0.); no = vec3(0.);
  for (int k = 0; k < 4; k++) { float w = aW[k]; if (w <= 0.) continue; int x = int(aB[k] + .5) * 3; vec4 r0 = mix(texelFetch(uDog, ivec2(x, ra), 0), texelFetch(uDog, ivec2(x, rb), 0), t), r1 = mix(texelFetch(uDog, ivec2(x + 1, ra), 0), texelFetch(uDog, ivec2(x + 1, rb), 0), t), r2 = mix(texelFetch(uDog, ivec2(x + 2, ra), 0), texelFetch(uDog, ivec2(x + 2, rb), 0), t);
    po += w * vec3(dot(r0.xyz, p) + r0.w, dot(r1.xyz, p) + r1.w, dot(r2.xyz, p) + r2.w); no += w * vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n)); }
}
void poseDog(inout vec3 p, inout vec3 n) { // dPose = phase, moving 0..1, trot 0..1, random; dMore.x = breed, .y = sits when still
  vec3 q = p, m = n, a, b, na, nb; p = vec3(0.); n = vec3(0.); float mv = dPose.y;
  if (mv > .01) { at(0., dPose.x, q, m, a, na); if (dPose.z > .01) { at(1., dPose.x, q, m, b, nb); a = mix(a, b, dPose.z); na = mix(na, nb, dPose.z); } p += a * mv; n += na * mv; }
  if (mv < .99) { at(dMore.y > .5 ? 3. : 2., fract(uTime / 7. + dPose.w), q, m, a, na); p += a * (1. - mv); n += na * (1. - mv); }
  n = normalize(n); vLoc = q; vMask = aMask; vCol = mix(mix(dBase, dPale, aMask.x), dDark, aMask.y);
}
`;
const V_OUT = 'varying vec3 vLoc; varying vec4 vMask; varying vec3 vCol;';
export async function createDogs(url: string, uTime: { value: number }, n: number): Promise<DogSet | null> {
  let meta: { dogs: DogMeta[]; stride: number }, buf: ArrayBuffer; try { const [a, b] = await Promise.all([fetch(url + 'dogs.json'), fetch(url + 'dogs.bin')]); if (!a.ok || !b.ok) return null; meta = await a.json(); buf = await b.arrayBuffer(); } catch { return null; }
  const D = meta.dogs, data = new Float32Array(D.length * CLIPS * FR * NB * 12), one = new Float32Array(NB * 12); for (let i = 0; i < D.length; i++) { for (let c = 0; c < CLIPS; c++) for (let f = 0; f < FR; f++) { pose(D[i], c, f / FR, one); data.set(one, ((i * CLIPS + c) * FR + f) * NB * 12); } await new Promise<void>((r) => setTimeout(r, 0)); }
  const tex = new THREE.DataTexture(data, NB * 3, D.length * CLIPS * FR, THREE.RGBAFormat, THREE.FloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.needsUpdate = true; staticTexture(tex);
  const uni = (s: any) => { s.uniforms.uTime = uTime; s.uniforms.uDog = { value: tex }; };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }); mat.onBeforeCompile = (s) => {
    uni(s); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + HEAD.replace('__V__', V_OUT)).replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal.xyz); vec3 pP = position; poseDog(pP, objectNormal);').replace('#include <begin_vertex>', 'vec3 transformed = pP;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${V_OUT}
float dh(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float dn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(dh(i), dh(i + vec3(1, 0, 0)), f.x), mix(dh(i + vec3(0, 1, 0)), dh(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(dh(i + vec3(0, 0, 1)), dh(i + vec3(1, 0, 1)), f.x), mix(dh(i + vec3(0, 1, 1)), dh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `float bare = vMask.z, dd = length(vViewPosition), fk = 1. - smoothstep(6., 16., dd); { vec3 c = vCol; // hair: short strands that run back along the body, clumps, darker between them
  if (fk > 0.) { float st = dn(vec3(vLoc.x * 420., vLoc.y * 420. + vLoc.z * 90., vLoc.z * 85.)), cl = dn(vLoc * vec3(70., 70., 26.)); c *= mix(1., (.62 + .5 * st) * (.78 + .44 * cl), fk * (1. - bare)); }
  c *= mix(.42, 1., vMask.w); if (bare > .3) c = bare > .8 ? vec3(.012, .008, .006) : vec3(.014, .012, .012); diffuseColor.rgb = c; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = bare > .8 ? .08 : bare > .3 ? .35 : .82;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n { vec3 dl = reflectedLight.directDiffuse; float dm = max(dl.r, max(dl.g, dl.b)); reflectedLight.directDiffuse = dl / (1. + max(0., dm - .8) * .9); float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.); reflectedLight.indirectDiffuse *= 1. + rim * .8 * (1. - bare); } // light caught in the hair along the outline`);
  }; mat.customProgramCacheKey = () => 'people5-dog';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); depth.onBeforeCompile = (s) => { uni(s); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + HEAD.replace('__V__', V_OUT.replaceAll('varying ', ''))).replace('#include <begin_vertex>', 'vec3 transformed = position; { vec3 nn = normal.xyz; poseDog(transformed, nn); }'); }; depth.customProgramCacheKey = () => 'people5-dog-depth';
  const group = new THREE.Group(), geoOf = (l: { v: number; t: number; vo: number; io: number }) => {
    const N = l.v, dv = new DataView(buf, l.vo, N * 24), p = new Float32Array(N * 3), nr = new Int8Array(N * 4), m = new Uint8Array(N * 4), b = new Uint8Array(N * 4), w = new Uint8Array(N * 4);
    for (let i = 0, o = 0; i < N; i++, o += 24) { for (let k = 0; k < 3; k++) { p[3 * i + k] = dv.getInt16(o + 2 * k, true) / 8192; nr[4 * i + k] = dv.getInt8(o + 8 + k); m[4 * i + k] = dv.getUint8(o + 12 + k); } m[4 * i + 3] = dv.getUint8(o + 11); for (let k = 0; k < 4; k++) { b[4 * i + k] = dv.getUint8(o + 16 + k); w[4 * i + k] = dv.getUint8(o + 20 + k); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nr, 4, true)); g.setAttribute('aMask', new THREE.BufferAttribute(m, 4, true)); g.setAttribute('aB', new THREE.BufferAttribute(b, 4, false)); g.setAttribute('aW', new THREE.BufferAttribute(w, 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf.slice(l.io, l.io + l.t * 6)), 1)); return g;
  };
  const INST = ['dPose', 'dMore', 'dBase', 'dPale', 'dDark'], sets = D.map((d) => d.lods.map((l, k) => {
    const g = geoOf(l), o = new THREE.InstancedMesh(g, mat, n); staticGeometry(g); o.frustumCulled = false; o.receiveShadow = true; o.castShadow = k === 0; o.customDepthMaterial = depth; o.count = 0; o.visible = false; for (const a of INST) { const q = new THREE.InstancedBufferAttribute(new Float32Array(n * (a === 'dPose' || a === 'dMore' ? 4 : 3)), a === 'dPose' || a === 'dMore' ? 4 : 3); q.setUsage(THREE.DynamicDrawUsage); g.setAttribute(a, q); } group.add(o); return o;
  }));
  // leash: a thin ribbon tube that hangs in a curve from the hand to the collar
  const LS = 9, SD = 4, lp = new Float32Array(n * (LS + 1) * SD * 3), li: number[] = []; for (let d = 0; d < n; d++) for (let k = 0; k < LS; k++) for (let j = 0; j < SD; j++) { const a = (d * (LS + 1) + k) * SD + j, b = (d * (LS + 1) + k) * SD + ((j + 1) % SD); li.push(a, b, a + SD, b, b + SD, a + SD); }
  const lg = new THREE.BufferGeometry(), lpa = new THREE.BufferAttribute(lp, 3); lpa.setUsage(THREE.DynamicDrawUsage); lg.setAttribute('position', lpa); lg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(lp.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); lg.setIndex(li); const lm = new THREE.MeshStandardMaterial({ color: 0x3a1f1c, roughness: 0.8, side: THREE.DoubleSide }), leash = new THREE.Mesh(lg, lm); leash.frustumCulled = false; leash.visible = false; group.add(leash);
  // collar
  const cg = new THREE.TorusGeometry(1, 0.085, 6, 22), cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), collars = new THREE.InstancedMesh(cg, cm, n); collars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); collars.frustumCulled = false; collars.count = 0; collars.visible = false; group.add(collars);
  const cnt = D.map(() => [0, 0]), M = new THREE.Matrix4(), L = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color(), N0 = new THREE.Matrix4(); let nl = 0;
  /** where the neck is now (rows of the baked neck bone, walk / trot / still blended the way the shader does it) */
  const neckOf = (d: DogState, o: THREE.Matrix4) => { const t = o.elements; t.fill(0); t[15] = 1; const add2 = (clip: number, u: number, w: number) => { const f = Math.floor(u * FR), r = u * FR - f; for (const [fr, k] of [[f % FR, 1 - r], [(f + 1) % FR, r]] as [number, number][]) { const b = ((d.breed * CLIPS + clip) * FR + fr) * NB * 12 + 2 * 12; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) t[j * 4 + i] += data[b + i * 4 + j] * k * w; } }; if (d.amp > 0.01) { add2(0, d.ph, d.amp * (1 - d.trot)); if (d.trot > 0.01) add2(1, d.ph, d.amp * d.trot); } if (d.amp < 0.99) { const u = uTime.value / 7 + d.rnd; add2(sits(d) ? 3 : 2, u - Math.floor(u), 1 - d.amp); } };
  const sits = (d: DogState) => (d.rnd * 13.7) % 1 < 0.45;
  return {
    group, meshes: [...sets.flat(), leash, collars], cycle: (b, t) => cyc(D[b], t) * D[b].k,
    begin() { for (const k of cnt) k[0] = k[1] = 0; nl = 0; },
    put(d, dist, hx, hy, hz) {
      const l = dist < 18 ? 0 : 1, o = sets[d.breed][l], i = cnt[d.breed][l]++, k = D[d.breed].k * d.scale, g = o.geometry; q.setFromAxisAngle(up, d.yaw); M.compose(v.set(d.x, d.y, d.z), q, s3.set(k, k, k)); o.setMatrixAt(i, M);
      (g.getAttribute('dPose') as THREE.BufferAttribute).setXYZW(i, d.ph, d.amp, d.trot, d.rnd); (g.getAttribute('dMore') as THREE.BufferAttribute).setXYZW(i, d.breed, sits(d) ? 1 : 0, 0, 0); const t = COATS[d.breed][d.tone % 4]; ['dBase', 'dPale', 'dDark'].forEach((a, j) => { c.setHex(t[j]); (g.getAttribute(a) as THREE.BufferAttribute).setXYZ(i, c.r, c.g, c.b); });
      if (dist > 45) return; const J = D[d.breed], P = J.piv.neck, H = J.piv.head; neckOf(d, N0); const ax = Math.atan2(H[1] - P[1], H[2] - P[2]); L.compose(v.set(0, P[1] + (H[1] - P[1]) * 0.56, P[2] + (H[2] - P[2]) * 0.56), q.setFromEuler(e.set(-ax, 0, 0)), s3.set(0.080, 0.086, 0.12)); L.premultiply(N0).premultiply(M); collars.setMatrixAt(nl, L); collars.setColorAt(nl, c.setHex(COLLARS[Math.floor(d.rnd * 97) % 4])); v.set(0, 0.9, -0.1).applyMatrix4(L);
      const len = Math.hypot(hx - v.x, hy - v.y, hz - v.z), sag = 0.05 + Math.max(0, 1.5 - len) * 0.32, r = 0.0055 + dist * 0.0003, sx = -(hz - v.z), sz = hx - v.x, sl = Math.hypot(sx, sz) || 1; for (let a = 0; a <= LS; a++) { const t2 = a / LS, X = lerp(hx, v.x, t2), Y = lerp(hy, v.y, t2) - sag * 4 * t2 * (1 - t2), Z = lerp(hz, v.z, t2); for (let j = 0; j < SD; j++) { const b = ((nl * (LS + 1) + a) * SD + j) * 3, cs = Math.cos((j / SD) * TAU) * r, sn = Math.sin((j / SD) * TAU) * r; lp[b] = X + (sx / sl) * cs; lp[b + 1] = Y + sn; lp[b + 2] = Z + (sz / sl) * cs; } } nl++;
    },
    end() { sets.forEach((s, b) => s.forEach((o, l) => { const k = cnt[b][l]; o.count = k; o.visible = k > 0; if (k) { o.instanceMatrix.needsUpdate = true; for (const a of INST) (o.geometry.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true; } })); leash.visible = collars.visible = nl > 0; collars.count = nl; lg.setDrawRange(0, nl * LS * SD * 6); if (nl) { lpa.needsUpdate = true; collars.instanceMatrix.needsUpdate = true; collars.instanceColor!.needsUpdate = true; } },
    dispose() { for (const o of sets.flat()) { o.geometry.dispose(); o.dispose(); } mat.dispose(); depth.dispose(); tex.dispose(); lg.dispose(); lm.dispose(); cg.dispose(); cm.dispose(); collars.dispose(); },
  };
}
