import { closeSleeves } from './rider_sleeves';
import { phone } from '../core/device';
import * as THREE from 'three';
import type { Pose } from './bike_model';

/**
 * The rider: two skinned meshes (cloth, everything else) built by pipeline/rider_{cut,drape,make}.py from a CC0 MakeHuman body (see public/models/rider/SOURCES.md).
 * The clothes were simulated over a full pedal turn; four morph targets (cos, sin, cos 2, sin 2 of the crank angle) play the folds back.
 * 19 bones, bind pose = seated on the bike with the hands curled round the grips and the feet on the pedals, so every runtime motion is a small delta.
 * Legs and arms are solved with two-bone IK, the hands ride the steering group, so the feet stay on the pedals and the hands on the grips.
 * Bike space: metres, forward is -z, +x is the rider's right.
 */
type V3 = THREE.Vector3; const V3 = THREE.Vector3; type Q = THREE.Quaternion; const Q = THREE.Quaternion;
interface Block { v: number; ind: number; /** indices of the part that first person hides; the sleeves and hands follow */ body: number; morph: number; layout: Record<string, number> }
export interface RiderMeta {
  bones: { n: string; p: number; at: [number, number, number] }[]; blocks: { cloth: Block; solid: Block };
  bind: { hip: [number, number, number]; alpha0: number; crank: number; fr: Record<string, number> }; foot: Record<string, { pitch0: number; aL: [number, number, number] }>; hands: Record<string, { wrist: [number, number, number]; l1: number; l2: number }>; seam: Record<'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle', [number, number, number]>; tris: number;
}
export interface Posture { hipX: number; hy: number; hz: number; alpha: number; yaw: number; roll: number; look: number; wob: number; hip0: [number, number]; bb: [number, number]; crank: number; pedalX: number; /** two fingers of each hand on the brake levers 0..1, levers pulled 0..1, side of the bend, first-person view */ cover?: number; pull?: number; knee?: number; first?: boolean }
export interface Rider { group: THREE.Group; pose(p: Pose, k: Posture, steerRel: THREE.Matrix4, night: number, ankle?: (side: number, out: V3) => void): void; setFirstPerson(on: boolean): void; dispose(): void; mats: Record<string, THREE.Material> }


/**
 * One look for everything the rider wears. Colour and baked shade come from the vertices; `aG` is the place on the garment as it was cut (metres), so seams, stitches and weave stay
 * put on the cloth while it moves; `aD` is (part id, roughness). Ids: 0 jacket, 1 trousers, 2 pack, 3 webbing, 4 sock, 10 skin and eyes (picture), 11 hair, 12 helmet, 13 shoe, 14 sole, 15 plain, 16 reflective.
 * The weave is the CC0 ambientCG Fabric026 normal and roughness, laid on along the main axis of the surface.
 */
function wearMat(cloth: boolean, nmap: THREE.Texture, rmap: THREE.Texture, seam: RiderMeta['seam'], skin: THREE.Texture | null, night: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, map: skin, side: cloth ? THREE.DoubleSide : THREE.FrontSide }), v3 = (a: number[]) => new V3(a[0], a[1], a[2]);
  m.defines!.AIR_LAMPS = 1.5; m.defines!.OWN_RIDER = 1; m.customProgramCacheKey = () => 'rider_wear_' + cloth;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { fN: { value: nmap }, fR: { value: rmap }, uGlow: night, uElbow: { value: v3(seam.elbow) }, uWrist: { value: v3(seam.wrist) }, uHip: { value: v3(seam.hip) }, uKnee: { value: v3(seam.knee) }, uAnkle: { value: v3(seam.ankle) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aG; attribute vec2 aD; varying vec3 vG; varying vec2 vD;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = aG; vD = aD;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vG; varying vec2 vD; uniform sampler2D fN; uniform sampler2D fR; uniform float uGlow; uniform vec3 uElbow; uniform vec3 uWrist; uniform vec3 uHip; uniform vec3 uKnee; uniform vec3 uAnkle;
      float lineAt(float d, float w) { float f = fwidth(d) + 1e-5; return clamp((w + f * 0.5 - abs(d)) / f, 0.0, 1.0) * min(1.0, 2.0 * w / f + 0.15); }
      float stitch(float d, float along) { float f = fwidth(along) / 0.0055; return lineAt(d, 0.0009) * mix(step(fract(along / 0.0055), 0.62), 0.6, clamp(f * 1.5, 0.0, 1.0)); }
      float ss(float a, float b, float x) { return smoothstep(a, b, x); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float id = floor(vD.x + 0.5), groove = 0.0, thread = 0.0; vec3 gp = vec3(abs(vG.x), vG.yz);
      ${cloth ? `
      if (id < 0.5) { // jacket: zip, side seams, armholes, hem and cuffs
        vec3 fa = uWrist - uElbow; float L = length(fa), t = dot(gp - uElbow, fa) / L, arm = ss(0.19, 0.25, gp.x);
        float hem = vG.y - (0.850 - 0.055 * ss(-0.05, 0.11, vG.z)), cuff = 0.985 * L - t, front = 1.0 - ss(-0.06, -0.03, vG.z);
        groove = max(groove, (1.0 - arm) * max(lineAt(vG.z - 0.012, 0.0014) * (1.0 - ss(1.20, 1.24, vG.y)) * ss(0.09, 0.11, gp.x), front * lineAt(gp.x - 0.011, 0.0012)));
        groove = max(groove, lineAt(gp.x - 0.178 + (vG.y - 1.36) * 0.22, 0.0014) * ss(1.24, 1.27, vG.y));
        thread = max((1.0 - arm) * stitch(hem - 0.024, vG.x + vG.z), arm * step(0.1, t) * stitch(cuff - 0.024, vG.y * 2.0 + vG.z));
        diffuseColor.rgb *= 1.0 - 0.72 * front * (1.0 - arm) * lineAt(gp.x, 0.0042);
      } else if (id < 1.5) { // trousers: outer and inner seam, hem
        float k = clamp((uHip.y - vG.y) / (uHip.y - uAnkle.y), 0.0, 1.0), zc = mix(uHip.z, uAnkle.z, k), xc = mix(uHip.x, uAnkle.x, k), out_ = step(xc, gp.x); vec3 sa = uAnkle - uKnee; float Ls = length(sa), h = 1.12 * Ls - dot(gp - uKnee, sa) / Ls;
        groove = lineAt(vG.z - zc, 0.0015) * step(0.035, abs(gp.x - xc)); thread = max(out_ * step(0.035, gp.x - xc) * stitch(vG.z - zc - 0.007, vG.y), stitch(h - 0.020, vG.x * 1.3 + vG.z));
      } else { // webbing
        groove = 0.35 * (0.5 + 0.5 * sin(vG.y * 2400.0)) * (1.0 - clamp(fwidth(vG.y) * 500.0, 0.0, 1.0)); thread = max(stitch(gp.x - 0.0235, vG.y), stitch(gp.x - 0.0085, vG.y)) * 0.6;
      }
      if (!gl_FrontFacing) { diffuseColor.rgb *= 0.6; thread = 0.0; }` : `
      if (id == 2.0 && vG.z < 5.0) { groove = max(lineAt(gp.x - 0.118, 0.0016), lineAt(vG.y + 0.126, 0.0016)); thread = max(stitch(gp.x - 0.112, vG.y), stitch(vG.y + 0.119, vG.x)); }
      if (id == 13.0) { groove = max(lineAt(vG.z - 0.18, 0.004), lineAt(vG.z - 0.66 - vG.y * 1.4, 0.004)); }`}
      diffuseColor.rgb *= 1.0 - 0.55 * groove; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.02, 0.55 * thread);
      float woven = ${cloth ? '1.0' : 'id < 4.5 || id == 13.0 ? 1.0 : 0.0'}, fs = id < 0.5 ? 6.0 : id < 1.5 ? 9.0 : 7.0;
      vec3 gn = abs(cross(dFdx(vG), dFdy(vG))); vec2 fu = (gn.x > gn.y && gn.x > gn.z ? vG.zy : gn.y > gn.z ? vG.xz : vG.xy) * fs; vec3 weave = texture2D(fN, fu).xyz * 2.0 - 1.0; float grain = texture2D(fR, fu).g;
      diffuseColor.rgb *= mix(1.0, 0.86 + 0.24 * grain, woven);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vD.y + (grain - 0.6) * 0.15 * woven, 0.08, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (woven > 0.5) { vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), q1p = cross(q1, normal), q0p = cross(normal, q0); vec2 st0 = dFdx(fu), st1 = dFdy(fu); vec3 Tn = q1p * st0.x + q0p * st1.x, Bn = q1p * st0.y + q0p * st1.y; float dt = max(dot(Tn, Tn), dot(Bn, Bn)), sc = dt == 0.0 ? 0.0 : inversesqrt(dt); normal = normalize(normal + (Tn * weave.x + Bn * weave.y) * sc * 0.45); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (id == 16.0) totalEmissiveRadiance += vec3(0.8, 0.85, 0.9) * 0.35 * uGlow;');
  };
  return m;
}
/** every range that createRider reads lies inside the file */
function riderFits(k: Block, size: number) {
  const n = k.v, need: Record<string, number> = { i: k.ind * 2, p: n * 6, g: n * 6, n: n * 3, c: n * 3, b: n * 4, w: n * 4, d: n, r: n, ...(k.morph ? { mp: k.morph * n * 6, mn: k.morph * n * 3 } : { uv: n * 4 }) };
  return Object.entries(need).every(([name, bytes]) => k.layout[name] >= 0 && k.layout[name] + bytes <= size);
}
export async function fetchRider(base: string): Promise<{ meta: RiderMeta; buf: ArrayBuffer }> {
  // On a phone the lighter copy first. Description and body always come from one folder: the offsets of one do not fit the bytes of the other.
  let why: unknown;
  for (const dir of phone ? [base + 'p/', base] : [base]) try {
    const [m, b] = await Promise.all([fetch(dir + 'rider5.json'), fetch(dir + 'rider5.bin')]);
    if (!m.ok || !b.ok) throw new Error('rider files missing');
    const meta = (await m.json()) as RiderMeta, buf = await b.arrayBuffer(); if (!meta.bones || !meta.blocks || buf.byteLength < 1000) throw new Error('rider files damaged');
    for (const k of [meta.blocks.cloth, meta.blocks.solid] as (Block | undefined)[]) { if (!k || !riderFits(k, buf.byteLength)) throw new Error('rider file too short'); if (new Uint16Array(buf, k.layout.i, k.ind).some((v) => v >= k.v)) throw new Error('rider files do not belong together'); }
    return { meta, buf };
  } catch (e) { why = e; }
  throw why;
}

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const _a = new V3(), _b = new V3(), _c = new V3(), _q = new Q(), _q2 = new Q(), _u = new Q(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), I = new Q();

/** Built in three slices (arrays, bones, meshes) with a pause between them so no slice of the load runs long. */
const pause = () => new Promise<void>((r) => setTimeout(r, 0));
export async function createRider(d: { meta: RiderMeta; buf: ArrayBuffer }, parent: THREE.Object3D, warm?: (o: THREE.Object3D) => Promise<void>): Promise<Rider> {
  const { meta, buf } = d, nb = meta.bones.length, group = new THREE.Group(); group.visible = !warm; parent.add(group);
  const lut = new Float32Array(256); for (let i = 0; i < 256; i++) lut[i] = lin(i / 255);
  const scaled = (a: ArrayLike<number>, k: number) => { const o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] * k; return o; };
  /** cloth and everything else are two meshes: only the cloth carries the fold shapes */
  const geometry = async (b: Block) => {
    const L = b.layout, n = b.v, g = new THREE.BufferGeometry(), set = (k: string, a: Float32Array | Uint16Array, s: number) => g.setAttribute(k, new THREE.BufferAttribute(a, s));
    set('position', scaled(new Int16Array(buf, L.p, n * 3), 1 / 8192), 3); set('normal', scaled(new Int8Array(buf, L.n, n * 3), 1 / 127), 3); set('aG', scaled(new Int16Array(buf, L.g, n * 3), 1 / 8192), 3); await pause();
    const c = new Uint8Array(buf, L.c, n * 3), col = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) col[i] = lut[c[i]]; set('color', col, 3); set('skinIndex', Uint16Array.from(new Uint8Array(buf, L.b, n * 4)), 4); set('skinWeight', scaled(new Uint8Array(buf, L.w, n * 4), 1 / 255), 4);
    const idn = new Uint8Array(buf, L.d, n), r = new Uint8Array(buf, L.r, n), ad = new Float32Array(n * 2); for (let i = 0; i < n; i++) { ad[i * 2] = idn[i]; ad[i * 2 + 1] = r[i] / 255; } set('aD', ad, 2); g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, L.i, b.ind), 1)); await pause();
    if (!b.morph) set('uv', scaled(new Uint16Array(buf, L.uv, n * 2), 1 / 65535), 2);
    else { g.morphTargetsRelative = true; const mp: THREE.BufferAttribute[] = [], mn: THREE.BufferAttribute[] = []; for (let k = 0; k < b.morph; k++) { mp.push(new THREE.BufferAttribute(scaled(new Int16Array(buf, L.mp + k * n * 6, n * 3), 1 / 32768), 3)); mn.push(new THREE.BufferAttribute(scaled(new Int8Array(buf, L.mn + k * n * 3, n * 3), 1 / 127), 3)); } g.morphAttributes.position = mp; g.morphAttributes.normal = mn; await pause(); }
    return g;
  };
  const geos = [await geometry(meta.blocks.cloth), await geometry(meta.blocks.solid)];
  closeSleeves(geos[0], meta.blocks.cloth.body);
  // ---- bones at the bind pose (all bind rotations are identity, so every pose value is a world-space delta)
  const bones: THREE.Bone[] = [], bind = meta.bones.map((b) => new V3(...b.at)), par = meta.bones.map((b) => b.p), id: Record<string, number> = {};
  meta.bones.forEach((b, i) => { const o = new THREE.Bone(); o.name = b.n; id[b.n] = i; bones.push(o); if (b.p >= 0) { bones[b.p].add(o); o.position.copy(bind[i]).sub(bind[b.p]); } else o.position.copy(bind[i]); });
  group.add(bones[0]); 
  // two fingers of each hand get their own joint (the file has one bone per hand): everything on the hand within reach of the tips of the index and middle finger, measured along the skin
  const digits: { h: number; at: V3 }[] = []; { const s0 = meta.blocks.solid, L = s0.layout, n = s0.v, q = new Int16Array(buf, L.p, n * 3), I0 = new Uint16Array(buf, L.i, s0.ind), D = new Uint8Array(buf, L.d, n), si = geos[1].attributes.skinIndex as THREE.BufferAttribute, sw = geos[1].attributes.skinWeight as THREE.BufferAttribute;
    for (const S of ['R', 'L']) { const hb = id['hand' + S], s = S === 'R' ? 1 : -1, on = (i: number) => { let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hb) w += sw.getComponent(i, k); return w > 0.6 && D[i] === 10; };
      const key = (i: number) => q[i * 3] + '_' + q[i * 3 + 1] + '_' + q[i * 3 + 2], same = new Map<string, number>(), list: number[] = [], rep = new Map<number, number>(); for (let i = 0; i < n; i++) if (on(i)) { const k = key(i); let r = same.get(k); if (r === undefined) { same.set(k, (r = i)); list.push(i); } rep.set(i, r); }
      const X = (i: number) => (q[i * 3] * s) / 8192, Y = (i: number) => q[i * 3 + 1] / 8192, Z = (i: number) => q[i * 3 + 2] / 8192, adj = new Map<number, Set<number>>(); for (let t = 0; t < I0.length; t += 3) { const a = [rep.get(I0[t]), rep.get(I0[t + 1]), rep.get(I0[t + 2])]; for (let k = 0; k < 3; k++) { const u = a[k], v = a[(k + 1) % 3]; if (u !== undefined && v !== undefined && u !== v) { if (!adj.has(u)) adj.set(u, new Set()); if (!adj.has(v)) adj.set(v, new Set()); adj.get(u)!.add(v); adj.get(v)!.add(u); } } }
      const dist = new Map<number, number>(), open: number[] = [], RANGE = 0.095; for (const [x0, x1] of [[0.2, 0.229], [0.23, 0.243]]) { let b = -1; for (const i of list) if (X(i) > x0 && X(i) < x1 && Y(i) < 0.965 && (b < 0 || Z(i) > Z(b))) b = i; if (b >= 0) { dist.set(b, 0); open.push(b); } }
      while (open.length) { let k = 0; for (let i = 1; i < open.length; i++) if (dist.get(open[i])! < dist.get(open[k])!) k = i; const u = open.splice(k, 1)[0], du = dist.get(u)!; for (const v of adj.get(u) ?? []) { const dv = du + Math.hypot(X(u) - X(v), Y(u) - Y(v), Z(u) - Z(v)); if (dv < RANGE && dv < (dist.get(v) ?? 9)) { if (!dist.has(v)) open.push(v); dist.set(v, dv); } } }
      const nb1 = bones.length, at = new V3(-0.02 * s, -0.014, -0.071).add(bind[hb]); if (!dist.size) continue; // the knuckles
      const o = new THREE.Bone(); o.name = 'grab' + S; bones.push(o); bones[hb].add(o); o.position.copy(at).sub(bind[hb]); digits.push({ h: nb1, at });
      for (const [i, r] of rep) { const d1 = dist.get(r); if (d1 === undefined) continue; const t = Math.min(1, Math.max(0, (RANGE - d1) / 0.035)), w = t * t * (3 - 2 * t); si.setXYZW(i, hb, nb1, 0, 0); sw.setXYZW(i, 1 - w, w, 0, 0); }
    } }
  await pause();
  const tl = new THREE.TextureLoader(), tex = (u: string, wrap = true) => { const t = tl.load(new URL(u, document.baseURI).href); if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; else { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; } t.anisotropy = 4; return t; };
  const nmap = tex('models/bike/jacket_n.webp'), rmap = tex('models/bike/jacket_r.webp'), skin = tex('models/rider/skin.webp', false), glow = { value: 0 };
  const mats: Record<string, THREE.MeshStandardMaterial> = { cloth: wearMat(true, nmap, rmap, meta.seam, null, glow), solid: wearMat(false, nmap, rmap, meta.seam, skin, glow) }, mlist = [mats.cloth, mats.solid];
  group.updateWorldMatrix(true, true); const skeleton = new THREE.Skeleton(bones);
  const make = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D) => { const o = new THREE.SkinnedMesh(g, m); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; to.add(o); o.bind(skeleton, group.matrixWorld); return o; };
  const meshes = geos.map((g, i) => { const o = make(g, mlist[i], group); o.name = i ? 'rider_solid' : 'rider_cloth'; return o; }), folds = meshes[0].morphTargetInfluences!;
  // compile both programs on throw-away triangles that share the real materials, so the first frame with the rider does not stall on a shader build
  if (warm) {
    const tmp = new THREE.Group(), tg = mlist.map((m, i) => { const t = new THREE.BufferGeometry(), z = (s: number) => new THREE.BufferAttribute(new Float32Array(3 * s), s); for (const [k, s] of [['position', 3], ['normal', 3], ['color', 3], ['aG', 3], ['aD', 2], ['skinWeight', 4], ['uv', 2]] as [string, number][]) if (i || k !== 'uv') t.setAttribute(k, z(s)); t.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(12), 4)); t.setIndex([0, 1, 2]); if (!i) { t.morphTargetsRelative = true; t.morphAttributes.position = [z(3), z(3), z(3), z(3)]; t.morphAttributes.normal = [z(3), z(3), z(3), z(3)]; } make(t, m, tmp); return t; });
    try { await warm(tmp); } catch (e) { console.warn('[rider] precompile', e); } tg.forEach((t) => t.dispose());
  }
  group.visible = true;
  // ---- IK data
  const bk = (nme: string) => id[nme], dirOf = (a: number, b: number) => bind[b].clone().sub(bind[a]).normalize(), len = (a: number, b: number) => bind[b].distanceTo(bind[a]);
  const I_ = { pelvis: bk('pelvis'), spine: bk('spine'), chest: bk('chest'), neck: bk('neck'), head: bk('head') };
  const side = [1, -1].map((s) => { const S = s > 0 ? 'R' : 'L'; const t = bk('thigh' + S), sh = bk('shin' + S), ft = bk('foot' + S), u = bk('uarm' + S), f = bk('farm' + S), h = bk('hand' + S), cl = bk('clav' + S); const ft_ = meta.foot[S];
    return { s, t, sh, ft, u, f, h, cl, dT: dirOf(t, sh), dS: dirOf(sh, ft), dU: dirOf(u, f), dF: dirOf(f, h), lT: len(t, sh), lS: len(sh, ft), lU: len(u, f), lF: len(f, h), aL: new V3(...ft_.aL), p0: ft_.pitch0, wrist: new V3(...meta.hands[S].wrist) }; });
  const hipBind = bind[side[0].t].clone().add(bind[side[1].t]).multiplyScalar(0.5), hipBind0 = new V3(...meta.bind.hip), fr = meta.bind.fr;
  const rel: Q[] = bones.map(() => new Q()), wp: V3[] = bones.map(() => new V3()), qh0 = new Q().setFromEuler(new THREE.Euler(-fr.head, 0, 0)), rt0 = new Q().setFromEuler(new THREE.Euler(-meta.bind.alpha0, 0, 0)).invert();
  const Rt = new Q(), relTot = new Q(), kneeP = new V3(), elbP = new V3(), K = new V3(), E = new V3(), W = new V3(), A = new V3(), H = new V3(), S_ = new V3();
  const ik = (a: V3, t: V3, l1: number, l2: number, pole: V3, out: V3) => {
    const d0 = a.distanceTo(t), d = Math.max(Math.abs(l1 - l2) + 0.005, Math.min(l1 + l2 - 0.002, d0)), dir = _a.copy(t).sub(a).normalize(), aa = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - aa * aa));
    const pp = _b.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize(); return out.copy(a).addScaledVector(dir, aa).addScaledVector(pp, h);
  };
  const ank = [new V3(), new V3()], pit = [0, 0], kneeK = [0, 0];
  const swing = (o: Q, from: V3, to: V3) => o.setFromUnitVectors(from, to);
  const fk = (i: number, p: number, rp: Q) => { wp[i].copy(bind[i]).sub(bind[p]).applyQuaternion(rp).add(wp[p]); };
  const rider: Rider = {
    group, mats,
    setFirstPerson(on) { [meta.blocks.cloth, meta.blocks.solid].forEach((b, i) => geos[i].setDrawRange(on ? b.body : 0, on ? geos[i].index!.count - b.body : b.ind)); },
    pose(p, k, steerRel, night, ankle) {
      const fd = p.footDown;
      // ---- torso chain
      _e.set(-k.alpha, k.yaw, k.roll, 'YXZ'); Rt.setFromEuler(_e); relTot.copy(Rt).multiply(rt0);
      rel[I_.pelvis].copy(I).slerp(relTot, 0.32); rel[I_.spine].copy(I).slerp(relTot, 0.67); rel[I_.chest].copy(relTot);
      // head: keeps looking ahead (pitch compensation as the old rig), turns with p.look
      _e.set(k.alpha * 0.82 - 0.1 + k.wob, -Math.max(-0.7, Math.min(0.7, p.look)), 0, 'XYZ'); _q.setFromEuler(_e); _e.set(0.1, 0, 0); _q2.setFromEuler(_e);
      _q2.multiply(_u.setFromAxisAngle(_a.set(0, 0, 1), p.lean * 0.75)); /* the eyes stay nearer to the level than the body */ rel[I_.head].copy(Rt).multiply(_q2).multiply(_q).multiply(qh0.clone().invert()); rel[I_.neck].copy(I).slerp(rel[I_.head], 0.5);
      // hips follow the saddle; the pelvis bone is placed so the hip midpoint lands there
      H.set(hipBind0.x + k.hipX, hipBind0.y + (k.hy - k.hip0[0]), hipBind0.z + (k.hz - k.hip0[1]));
      const stand = Math.max(0, Math.min(1, p.sprint)); for (let i = 0; i < 2; i++) {
        const sd = side[i], ang = p.crank + (sd.s > 0 ? 0 : Math.PI), pitch = 0.14 * Math.sin(ang - 0.4) - stand * 0.3 * (0.5 + 0.5 * Math.cos(ang)), cp = Math.cos(pitch), sp = Math.sin(pitch), an = ank[i]; pit[i] = pitch;
        an.set(sd.s * k.pedalX + sd.aL.x, k.bb[0] - 0.17 * Math.cos(ang) + 0.008 + sd.aL.y * cp - sd.aL.z * sp, k.bb[1] - 0.17 * Math.sin(ang) + sd.aL.y * sp + sd.aL.z * cp);
        if (sd.s < 0 && fd > 0) { const w = p.walk ?? 0, back = w ? 0.13 * Math.cos(w) : 0, up = w ? 0.05 * Math.max(0, Math.sin(w)) : 0; _a.set(-0.27 - p.lean * 0.3, 0.012 + sd.aL.y + up, 0.04 + sd.aL.z + back); an.lerp(_a, fd); an.y += 0.05 * Math.sin(Math.PI * fd); pit[i] = pitch * (1 - fd); }
        const dx = H.x + sd.s * 0.1076 - an.x, dz = H.z - an.z, R = sd.lT + sd.lS - 0.006, top = an.y + Math.sqrt(Math.max(0.01, R * R - dx * dx - dz * dz)); if (H.y > top) H.y = top;
      }
      wp[I_.pelvis].copy(hipBind).sub(bind[I_.pelvis]).applyQuaternion(rel[I_.pelvis]).negate().add(H);
      fk(I_.spine, I_.pelvis, rel[I_.pelvis]); fk(I_.chest, I_.spine, rel[I_.spine]); fk(I_.neck, I_.chest, rel[I_.chest]); fk(I_.head, I_.neck, rel[I_.neck]);
      for (const sd of side) { fk(sd.t, I_.pelvis, rel[I_.pelvis]); fk(sd.u, I_.chest, rel[I_.chest]); fk(sd.cl, I_.chest, rel[I_.chest]); }
      // ---- arms: wrist rides the steering group
      for (const sd of side) {
        W.copy(sd.wrist).applyMatrix4(steerRel); S_.copy(wp[sd.u]); kneeP.set(sd.s * 0.3, -0.9, 0.1).normalize();
        ik(S_, W, sd.lU, sd.lF, kneeP, E);
        swing(rel[sd.u], sd.dU, _c.copy(E).sub(S_).normalize()); swing(rel[sd.f], sd.dF, _c.copy(W).sub(E).normalize()); rel[sd.h].setFromRotationMatrix(_m.extractRotation(steerRel));
        rel[sd.cl].copy(rel[I_.chest]).slerp(rel[sd.u], 0.3); wp[sd.f].copy(E); wp[sd.h].copy(W);
      }
      for (let i = 0; i < 2; i++) kneeK[i] += (((k.knee ?? 0) === side[i].s ? 1 : 0) - kneeK[i]) * 0.08; // the inside knee opens into the bend
      // ---- legs: pedal axle + ankling, the left foot goes to the ground when stopped
      for (const sd of side) {
        const i = sd.s > 0 ? 0 : 1, fpitch = pit[i]; A.copy(ank[i]);
        kneeP.set(sd.s * (0.28 + 0.2 * fd + 0.45 * kneeK[i]), 0.1, -1).normalize(); ik(wp[sd.t], A, sd.lT, sd.lS, kneeP, K);
        swing(rel[sd.t], sd.dT, _c.copy(K).sub(wp[sd.t]).normalize()); swing(rel[sd.sh], sd.dS, _c.copy(A).sub(K).normalize()); rel[sd.ft].setFromAxisAngle(_a.set(1, 0, 0), fpitch - sd.p0);
        wp[sd.sh].copy(K); wp[sd.ft].copy(A);
      }
      // ---- write the bones
      for (let i = 0; i < nb; i++) {
        const b = bones[i], pi = par[i];
        if (pi < 0) { b.position.copy(wp[i]); b.quaternion.copy(rel[i]); continue; }
        _a.copy(wp[i]).sub(wp[pi]).applyQuaternion(_q.copy(rel[pi]).invert()); b.position.copy(_a); b.quaternion.copy(_q).multiply(rel[i]);
      }
      // index and middle finger: off the grip onto the lever, then pulling it in
      for (const d of digits) bones[d.h].rotation.x = 0.85 * (k.cover ?? 0) - 0.38 * (k.pull ?? 0);
      glow.value = Math.min(1, night); folds[0] = Math.cos(p.crank); folds[1] = Math.sin(p.crank); folds[2] = Math.cos(2 * p.crank); folds[3] = Math.sin(2 * p.crank); void ankle;
    },
    dispose() { geos.forEach((g) => g.dispose()); Object.values(mats).forEach((m) => m.dispose()); [nmap, rmap, skin].forEach((t) => t.dispose()); skeleton.dispose(); group.removeFromParent(); },
  };
  return rider;
}
