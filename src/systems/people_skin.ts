import { phone } from '../core/device';
import { staticGeometry, staticTexture } from '../core/world_static';
import * as THREE from 'three';
import { bakeFrame, FR, makeRig, NB, NCLIP, PERIOD, type Rig } from './people_pose';
/**
 * Pedestrian bodies from MakeHuman data and CC0 / CC BY garments (pipeline/people5_make.py -> public/models/people/people.{json,bin}, p<k>_c.webp, p<k>_n.webp):
 * 15 archetypes with their own face, hair, clothes and shoes, 2 detail levels each, and one generic far body that also casts the shadows. Skinning reads baked bone
 * matrices (people_pose.ts) from one half-float texture. Each archetype has one 1024 px colour atlas (skin, eyes and shoes in colour, cloth and hair as grey that the
 * instance's colours multiply, alpha = hair cut-out) and one 512 px normal atlas with the folds. The far body uses vertex colours only.
 */
export interface Arch { id: string; fem: number; age: number; height: number; parts: string[]; lods: { level: number; v: number; t: number; vo: number; io: number }[]; pivots: number[][]; palmL: number[]; palmR: number[]; foot: number[]; headc: number[]; skull: number[] }
/** clips side by side in the pose texture, so that its height stays far below what small GPUs allow */ const CC = 4;
export const NV = phone ? 1 : 2; // variants of every clip per body: gait width, which leg carries the weight, which hand holds the strap
export interface Model { arch: Arch[]; far: Arch; geo: THREE.BufferGeometry[][]; farGeo: THREE.BufferGeometry; anim: THREE.DataTexture; rows: number[]; rigs: Rig[]; tris: number[][] }
/** worn or carried things, bits of the look flags (bit 3 = backpack is read by tools/robot) */
export const WEAR = { tote: 0, phones: 8, helmet: 1, glasses: 2, pack: 3, cup: 4, beanie: 5, scarf: 6, phone: 7 };
const tick = () => new Promise<void>((r) => setTimeout(r, 0)), now = () => performance.now();

/** decode one packed mesh (28-byte vertices, u16 indices) into a geometry */
function meshOf(buf: ArrayBuffer, l: { v: number; t: number; vo: number; io: number }): THREE.BufferGeometry {
  const n = l.v, dv = new DataView(buf, l.vo, n * 28), pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), bone = new Float32Array(n * 4), uv = new Uint16Array(n * 2);
  for (let i = 0, o = 0; i < n; i++, o += 28) {
    pos[3 * i] = dv.getInt16(o, true) / 8192; pos[3 * i + 1] = dv.getInt16(o + 2, true) / 8192; pos[3 * i + 2] = dv.getInt16(o + 4, true) / 8192; const reg = dv.getInt16(o + 6, true);
    nor[4 * i] = dv.getInt8(o + 8); nor[4 * i + 1] = dv.getInt8(o + 9); nor[4 * i + 2] = dv.getInt8(o + 10); col[4 * i + 3] = dv.getUint8(o + 11); col[4 * i] = dv.getUint8(o + 12); col[4 * i + 1] = dv.getUint8(o + 13); col[4 * i + 2] = dv.getUint8(o + 14);
    // one float per influence: bone (5 bits) + weight byte * 32 (+ region * 8192 on the first), exact in a float32
    for (let j = 0; j < 4; j++) bone[4 * i + j] = dv.getUint8(o + 16 + j) + dv.getUint8(o + 20 + j) * 32 + (j === 0 ? reg * 8192 : 0);
    uv[2 * i] = dv.getUint16(o + 24, true); uv[2 * i + 1] = dv.getUint16(o + 26, true);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true)); g.setAttribute('aBone', new THREE.BufferAttribute(bone, 4, false)); g.setAttribute('aUv', new THREE.BufferAttribute(uv, 2, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf.slice(l.io, l.io + l.t * 6)), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.2); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
  staticGeometry(g);
  return g;
}

/** The description and the bodies as one pair: offsets from one folder never meet bytes from the other. */
export async function loadPair(url: string, small: boolean): Promise<{ meta: any; buf: ArrayBuffer } | null> {
  let why: unknown;
  for (const dir of small ? [url + 'p/', url] : [url]) for (const init of [undefined, { cache: 'reload' as const }]) try { // damaged: once more, past the stored copies
    const [jr, br] = await Promise.all([fetch(dir + 'people.json', init), fetch(dir + 'people.bin', init)]); if (!jr.ok || !br.ok) { why = 'missing'; break; }
    const meta = await jr.json(), buf = await br.arrayBuffer(); if (meta.stride !== 28) throw new Error('people.bin has another layout');
    for (const a of meta.arch as Arch[]) for (const l of a.lods) {
      if (Math.max(l.io + l.t * 6, l.vo + l.v * 28) > buf.byteLength) throw new Error('people.bin is too short');
      const dv = new DataView(buf, l.io, l.t * 6); for (let i = 0; i < l.t * 6; i += 2) if (dv.getUint16(i, true) >= l.v) throw new Error('people.json and people.bin do not belong together');
    }
    return { meta, buf };
  } catch (e) { why = e; }
  console.warn('people files', why); return null;
}

export async function loadModel(url: string, onSlice?: (ms: number) => void): Promise<Model | null> {
  try {
    const pair = await loadPair(url, phone); if (!pair) return null;
    const { meta, buf } = pair, all: Arch[] = meta.arch, far = all.find((a) => a.id === 'far')!, arch = all.filter((a) => a.id !== 'far');
    const geo: THREE.BufferGeometry[][] = [], tris: number[][] = []; let t0 = now();
    const yieldIf = async () => { const d = now() - t0; if (d > 1.5) { onSlice?.(d); await tick(); t0 = now(); } };
    for (const a of arch) { const g: THREE.BufferGeometry[] = [], t: number[] = []; for (const l of a.lods) { if (phone && l.level === 0) continue; g[l.level] = meshOf(buf, l); t[l.level] = l.t; await yieldIf(); } geo.push(g); tris.push(t); }
    const farGeo = meshOf(buf, far.lods[0]); tris.push([far.lods[0].t]); await yieldIf();
    // bone matrices: one row per (body, variant, clip, frame)
    const bodies = [...arch, far], rowsPer = Math.ceil(NCLIP / CC) * FR, W = NB * 12, LINE = W * NV * CC, data = new Uint16Array(bodies.length * rowsPer * LINE), rows: number[] = [], rigs: Rig[] = [], one = new Float32Array(W), half = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < bodies.length; i++) {
      const rig = makeRig(bodies[i]); rigs.push(rig); rows.push(i * rowsPer);
      for (let v = 0; v < NV; v++) for (let c = 0; c < NCLIP; c++) for (let f = 0; f < FR; f++) { bakeFrame(rig, c, f, 0.137 + 0.0713 * i + 0.4321 * v + 0.0191 * c, one); const o = (i * rowsPer + Math.floor(c / CC) * FR + f) * LINE + ((c % CC) * NV + v) * W; for (let k = 0; k < W; k++) data[o + k] = half(one[k]); if ((f & 7) === 7) await yieldIf(); }
    }
    const tex = new THREE.DataTexture(data, NB * 3 * NV * CC, bodies.length * rowsPer, THREE.RGBAFormat, THREE.HalfFloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
    staticTexture(tex);
    return { arch, far, geo, farGeo, anim: tex, rows, rigs, tris };
  } catch (e) { console.warn('people model', e); return null; }
}

export const VARY = 'varying vec3 vCol; varying vec3 vLocal; varying vec2 vUvA; flat varying vec4 vInfo; varying float vFade;';
const VARY_G = 'vec3 vCol; vec3 vLocal; vec2 vUvA; vec4 vInfo; float vFade;';
const HAIRC = 'const vec3 HAIRC[8] = vec3[8](vec3(.018, .015, .014), vec3(.040, .026, .018), vec3(.095, .055, .030), vec3(.155, .050, .022), vec3(.38, .25, .12), vec3(.27, .26, .25), vec3(.60, .59, .57), vec3(.010, .010, .011));';
const SKIN_HEAD = /* glsl */ `
attribute vec4 aBone; attribute vec4 aCol; attribute vec2 aUv;
attribute vec4 aPose; attribute vec4 aBody; attribute vec4 aC0; attribute vec4 aC1; attribute vec4 aC2; attribute vec4 aC3;
uniform float uTime; uniform highp sampler2D uAnim; uniform float uRow0; uniform float uPeriod[${NCLIP}]; uniform vec3 uHeadC; uniform vec3 uSkull; __VARY__
const float FRn = ${FR}.;
${HAIRC}
const vec3 SHOEC[6] = vec3[6](vec3(1.), vec3(.42), vec3(.75, .78, .85), vec3(1.05, .82, .62), vec3(.55, .62, .85), vec3(.95, .85, .72));
const vec3 HELM[6] = vec3[6](vec3(.62, .62, .60), vec3(.03, .03, .035), vec3(.05, .12, .30), vec3(.42, .06, .05), vec3(.10, .22, .14), vec3(.30, .31, .33));
float gReg = 0.;
void infl(int k, out int b, out float w) { float v = aBone[k]; if (k == 0) { gReg = floor(v / 8192.); v -= gReg * 8192.; } float wb = floor(v / 32.); b = int(v - wb * 32. + .5); w = wb / 255.; }
float gVar = 0., gHead = 0.; vec3 gPiv = vec3(0.);
void skinClip(float clip, float u, vec3 p, vec3 n, out vec3 po, out vec3 no) {
  float f = u * FRn, f0 = floor(f), t = f - f0, base = uRow0 + floor(clip / 4. + .01) * FRn; int x0 = int(mod(clip, 4.) * ${NV}. + gVar + .5) * 69; int ra = int(base + mod(f0, FRn) + .5), rb = int(base + mod(f0 + 1., FRn) + .5);
  po = vec3(0.); no = vec3(0.); gHead = 0.;
  for (int k = 0; k < 4; k++) { int b; float w; infl(k, b, w); if (w <= 0.) continue; int x = x0 + b * 3;
    vec4 r0 = mix(texelFetch(uAnim, ivec2(x, ra), 0), texelFetch(uAnim, ivec2(x, rb), 0), t), r1 = mix(texelFetch(uAnim, ivec2(x + 1, ra), 0), texelFetch(uAnim, ivec2(x + 1, rb), 0), t), r2 = mix(texelFetch(uAnim, ivec2(x + 2, ra), 0), texelFetch(uAnim, ivec2(x + 2, rb), 0), t);
    po += w * vec3(dot(r0.xyz, p) + r0.w, dot(r1.xyz, p) + r1.w, dot(r2.xyz, p) + r2.w); no += w * vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n)); if (b == 4 || b == 3) { gHead += b == 4 ? w : w * .4; gPiv = vec3(dot(r0.xyz, uHeadC) + r0.w, 0., dot(r2.xyz, uHeadC) + r2.w); } }
}
vec3 srgb(vec3 c) { c = pow(c / 255., vec3(2.2)); return mix(vec3(dot(c, vec3(.3, .59, .11))), c, .74) * .92 + .004; } // worn cloth is never a pure hue
void poseSkin(inout vec3 p, inout vec3 n) {
  float w00; int b00; infl(0, b00, w00); int reg = int(gReg + .5), fl = int(mod(aBody.w, 512.) + .5); vFade = floor(mod(aBody.w, 16384.) / 512.) / 16.; float turn = (floor(aBody.w / 16384.) - 31.) / 31. * 1.3; float rnd = aBody.z; gVar = floor(fract(rnd * 7.31) * ${NV}.);
  vLocal = p; vUvA = aUv; vInfo = vec4(float(reg), .9, 0., 0.); vCol = vec3(1.);
  #define WORN(b) (((fl >> b) & 1) == 1)
  bool off = (reg == 6 && !WORN(3)) || (reg == 11 && !WORN(7)) || (reg == 12 && !WORN(1)) || (reg == 13 && !WORN(2)) || (reg == 14 && !WORN(4)) || (reg == 15 && (!WORN(5) || WORN(1))) || (reg == 16 && !WORN(6)) || (reg == 17 && !WORN(0)) || (reg == 18 && (!WORN(8) || WORN(1)));
  if (off) { p = vec3(0., -9., 0.); return; }
  if (reg == 1 && (WORN(1) || WORN(5))) { vec3 d = (p - uHeadC) / (uSkull * 1.03); float l = length(d), k = smoothstep(-.15, .15, d.y); if (l > 1.) p = mix(p, uHeadC + d / l * uSkull * 1.03, k); } // hair lies flat under a hat
  float mc = aPose.x, sc = aPose.y, ph = aPose.z, amp = aPose.w, uS = fract(uTime / uPeriod[int(sc + .5)] + rnd * 7.31); vec3 q = p, m = n;
  if (amp > .985) skinClip(mc, ph, q, m, p, n);
  else if (amp < .015) skinClip(sc, uS, q, m, p, n);
  else { vec3 pb, nb; skinClip(sc, uS, q, m, p, n); skinClip(mc, ph, q, m, pb, nb); p = mix(p, pb, amp); n = mix(n, nb, amp); }
  if (gHead > .01 && abs(turn) > .02) { float a = turn * gHead, c = cos(a), s = sin(a); vec2 d = p.xz - gPiv.xz; p.xz = gPiv.xz + vec2(d.x * c + d.y * s, d.y * c - d.x * s); n.xz = vec2(n.x * c + n.z * s, n.z * c - n.x * s); } // the head turns to what it looks at
  n = normalize(n); p.xz *= aBody.xy;
  // colour by region: skin, eyes, shoes come in colour; cloth and hair multiply a grey detail value (mean one half) by the instance colour
  int hc = int(aC0.w + .5) & 7, pat = int(aC3.w + .5) & 7; float br = 1. + (fract(rnd * 3.77) - .5) * .2;
  if (reg == 0) { float k = aC2.w / 7.; vCol = mix(vec3(1.06, 1.05, 1.04), vec3(.70, .66, .63), k); vInfo.y = .52; vInfo.w = float(hc) + .98 * fract(rnd * 11.7); }
  else if (reg == 1) { vCol = HAIRC[hc] * 2.; vInfo.y = .58; }
  else if (reg == 2) { vCol = srgb(aC0.rgb) * 2. * br; }
  else if (reg == 3) { vCol = srgb(aC1.rgb) * 2. * br; vInfo.y = .92; }
  else if (reg == 4) { vCol = SHOEC[int(aC1.w + .5) % 6]; vInfo.y = .6; }
  else if (reg == 5) { vCol = srgb(aC2.rgb) * 2. * br; vInfo.y = .86; }
  else if (reg == 6 || reg == 16) { vCol = srgb(aC3.rgb) * 2.; vInfo.y = .8; if (reg == 16) vCol = mix(vCol, vec3(.5, .42, .34), .35); }
  else if (reg == 10) { vCol = srgb(aC0.rgb) * 2.; }
  else if (reg == 11) vInfo.y = .3;
  else if (reg == 12) { vCol = HELM[int(fract(rnd * 5.17) * 6.)] * 2.; vInfo.y = .35; }
  else if (reg == 17) { vCol = fract(rnd * 9.1) < .55 ? vec3(1.45, 1.35, 1.15) : srgb(aC3.rgb) * 2.; vInfo.y = .95; }
  else if (reg == 18) vInfo.y = .4;
  else if (reg == 15) { vCol = srgb(aC3.rgb) * 1.8; }
  else if (reg == 7 || reg == 8) vInfo.y = .12;
  else if (reg == 13) vInfo.y = .25;
  if ((reg == 2 || reg == 5) && pat > 0) vInfo.z = float(pat);
}
`;
const FRAG_PARS = /* glsl */ `
${VARY}
uniform float uLift; uniform vec4 uArm;
#if ATLAS
uniform sampler2D uTexC; uniform sampler2D uTexN; uniform vec3 uHeadC; uniform vec3 uSkull;
/** eye: distance from the middle, height, front */ uniform vec3 uFace; uniform vec3 uTint; /** tight curls 0 or 1, beard shadow 0 or 1 */ uniform vec2 uHair; uniform float uNight;
${HAIRC}
#endif
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(h12(i), h12(i + vec2(1., 0.)), f.x), mix(h12(i + vec2(0., 1.)), h12(i + 1.), f.x), f.y); }
`;
const FRAG_COLOR = /* glsl */ `
  int reg = int(vInfo.x + .5); float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  if (vFade < .97 && vFade <= ign) discard; // dithered cross-fade between detail levels
#if ATLAS
  float under = 0., strand = 0.; vec4 at = texture2D(uTexC, vUvA); vec3 base = at.rgb; vec2 uvx = dFdx(vUvA), uvy = dFdy(vUvA); float dist = length(vViewPosition);
  if (reg == 1) { // strands run down from the crown (tight curls: small clumps); the edge of the hair breaks up into them
    vec3 hd = vLocal - uHeadC; float an = atan(hd.x, hd.z), near1 = 1. - smoothstep(5., 13., dist), n;
    if (uHair.x > .5) n = vn(vec2(an * 26., hd.y * 260.)) * .6 + vn(vec2(an * 55. + 7., hd.y * 520.)) * .4;
    else n = vn(vec2(an * 24., hd.y * 14.)) * .5 + vn(vec2(an * 62. + 9., hd.y * 24.)) * .5;
    vec2 ts = vec2(textureSize(uTexC, 0)); float lod = max(log2(max(length(uvx * ts), length(uvy * ts)) + 1e-6), ts.x > 600. ? 2.6 : 1.), soft = textureLod(uTexC, vUvA, lod).a, up = smoothstep(.12, .4, length(hd.xz) / uSkull.x);
    if (at.a < .30 + .3 * ign || soft < .36 + (n - .5) * .55 * near1) discard;
    strand = (n - .5) * near1 * up; base *= 1. + strand * 1.1;
  } else if (reg == 9 && at.a < .30 + .3 * ign) discard;
#else
  vec3 base = pow(vBase, vec3(2.2));
#endif
  bool grey = reg == 1 || reg == 2 || reg == 3 || reg == 5 || reg == 6 || reg == 10 || reg == 12 || reg == 15 || reg == 16 || reg == 17;
  if (grey) base = pow(base, vec3(1. / 2.2)); // stored as plain grey, mean one half
  diffuseColor.rgb = base * vCol;
#if ATLAS
  if (reg == 0) { // skin: the painted colour of the darker skins is redder than skin is; brows and the shade of a shaved beard take the hair's colour
    diffuseColor.rgb *= uTint; vec3 q = vec3(abs(vLocal.x) - uFace.x, vLocal.yz - uFace.yz);
    diffuseColor.rgb = mix(diffuseColor.rgb, min(HAIRC[int(vInfo.w)] * .8 + diffuseColor.rgb * .15, diffuseColor.rgb * .6), .85 * smoothstep(.078, .100, q.y)); // where thin hair lets the scalp through, it is not a red patch
    if (dist < 14. && q.z > -.05 && abs(q.y) < .13) { float who = fract(vInfo.w); vec3 sk = diffuseColor.rgb, hairc = min(HAIRC[int(vInfo.w)] * .8 + sk * .15, sk * .6);
      float bx = clamp(q.x / .022, -1., 1.), by = q.y - (.0160 + .003 * who) - .003 * (1. - bx * bx) - .0015 * bx, th = (.0031 + .0013 * uHair.y) * (1. - .5 * max(bx, 0.)), br = (1. - smoothstep(th * .5, th * 1.6, abs(by))) * (1. - smoothstep(.017, .026, abs(q.x + .001)));
      sk = mix(sk, hairc, br * (.6 + .3 * vn(vec2(q.x * 900. + q.y * 500., q.y * 260.))) * .8);
      if (uHair.y > .5) sk = mix(sk, hairc, .3 * (1. - smoothstep(-.062, -.040, q.y - abs(vLocal.x) * .25)) * smoothstep(-.035, -.005, q.z) * smoothstep(.25, .75, who));
      float brow = smoothstep(.034, .075, q.y); under = brow; diffuseColor.rgb = sk * (1. - .28 * brow); } // the hair shades the top of the forehead
  }
  if (!gl_FrontFacing && reg != 1) diffuseColor.rgb *= .7; // the inside of a sleeve or hood lies in shade
#endif
#if ATLAS
  if (vInfo.z > .5) { int pat = int(vInfo.z + .5); float aa = clamp(dist * .0016, .0004, .02); vec2 sa = vec2(abs(vLocal.x), vLocal.y) - uArm.xy; float al = dot(sa, uArm.zw), ac = sa.x * uArm.w - sa.y * uArm.z; vec2 vPat = al > .03 && sa.x > .004 && ac < .10 ? vec2(ac + vLocal.z * .7, al + .017) : vec2(vLocal.x, vLocal.y); // plain woven patterns follow the sleeve; the change of direction is the armhole seam
    if (pat == 1 || pat == 5) { float w = pat == 1 ? .052 : .03, y = abs(fract(vPat.y / w) - .5) * w; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(pat == 1 ? .55 : .02) * base * 1.6, smoothstep(w * .32 - aa, w * .32 + aa, y) * .9 * (1. - smoothstep(.2, .6, aa / w))); }
    else if (pat == 2 || pat == 3) { vec2 w = vec2(.074), q = abs(fract(vPat / w) - .5) * w; vec2 b = smoothstep(w * .27 - aa, w * .27 + aa, q), l = 1. - smoothstep(.0022, .0022 + aa, abs(q - .010)); vec3 c = diffuseColor.rgb; c *= (1. - .55 * b.x) * (1. - .55 * b.y); if (pat == 2) c = mix(c, vec3(.5, .47, .4) * base * 2., .28 * max(l.x, l.y)); diffuseColor.rgb = c; }
  }
  if (dist < 9. && (reg == 2 || reg == 3 || reg == 5 || reg == 16)) { float k = 1. - smoothstep(4., 9., dist); diffuseColor.rgb *= 1. + (h12(floor(vUvA * 1500.)) - .5) * .16 * k; } // weave
#endif
`;
const FRAG_NORMAL = /* glsl */ `
#if ATLAS
  if (reg == 1) { normal = normalize(vNormal); normal = normalize(normal + normalize(cross((viewMatrix * vec4(0., 1., 0., 0.)).xyz, normal) + 1e-4) * strand * 1.3); } else if (dist < 22.) { vec3 tn = texture2D(uTexN, vUvA).xyz * 2. - 1.; tn.xy *= vec2(1., -1.) * (reg == 1 ? .6 : reg == 0 ? .8 : 1.1) * uFold; vec3 vp = -vViewPosition, q0 = dFdx(vp), q1 = dFdy(vp), N = normal; vec2 s0 = dFdx(vUvA), s1 = dFdy(vUvA); vec3 q1p = cross(q1, N), q0p = cross(N, q0), T = q1p * s0.x + q0p * s1.x, Bt = q1p * s0.y + q0p * s1.y; float det = max(dot(T, T), dot(Bt, Bt)), sc = det == 0. ? 0. : inversesqrt(det);
    normal = normalize(T * (tn.x * sc) + Bt * (tn.y * sc) + N * max(tn.z, .2)); }
#endif
`;
export interface SkinShared { uTime: { value: number }; anim: THREE.Texture; lift: { value: number }; night: { value: number } }
export interface SkinOpts { row0: number; arch: Arch; tex?: { c: THREE.Texture; n: THREE.Texture }; /** see uFace and uHair */ face?: THREE.Vector3; tint?: THREE.Vector3; hair?: THREE.Vector2 }
const PERIODS = { value: PERIOD.slice() };
const armOf = (a: Arch) => { const s = a.pivots[6], w = a.pivots[8], d = [w[0] - s[0], w[1] - s[1]], l = Math.hypot(d[0], d[1]) || 1; return new THREE.Vector4(s[0], s[1], d[0] / l, d[1] / l); };
const setPose = (s: any, sh: SkinShared, o: SkinOpts) => { s.uniforms.uTime = sh.uTime; s.uniforms.uAnim = { value: sh.anim }; s.uniforms.uRow0 = { value: o.row0 }; s.uniforms.uPeriod = PERIODS; s.uniforms.uHeadC = { value: new THREE.Vector3(...o.arch.headc) }; s.uniforms.uSkull = { value: new THREE.Vector3(...o.arch.skull) }; s.uniforms.uArm = { value: armOf(o.arch) }; };
/** where the eyes of a body are: mean distance from the middle, height and front (region 8 of the mesh) */
export function eyesOf(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position').array, b = g.getAttribute('aBone').array; let n = 0, x = 0, y = 0, z = 0;
  for (let i = 0; i * 3 < p.length; i++) if (Math.floor(b[4 * i] / 8192) === 8) { n++; x += Math.abs(p[3 * i]); y += p[3 * i + 1]; z += p[3 * i + 2]; }
  return n ? new THREE.Vector3(x / n, y / n, z / n) : new THREE.Vector3(9, 9, 9);
}
/** MeshStandardMaterial whose vertex stage skins from the bone texture; with an atlas it also cuts out hair and bends the normal by the fold map */
export function makeSkinMaterial(sh: SkinShared, o: SkinOpts) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, side: o.tex ? THREE.DoubleSide : THREE.FrontSide }), A = o.tex ? 1 : 0;
  mat.defines!.AIR_LAMPS = 1.2; mat.onBeforeCompile = (s) => {
    setPose(s, sh, o); s.uniforms.uLift = sh.lift; if (o.tex) { s.uniforms.uNight = sh.night; s.uniforms.uTexC = { value: o.tex.c }; s.uniforms.uTexN = { value: o.tex.n }; s.uniforms.uFold = { value: 1.0 }; s.uniforms.uFace = { value: o.face ?? new THREE.Vector3(9, 9, 9) }; s.uniforms.uTint = { value: o.tint ?? new THREE.Vector3(1, 1, 1) }; s.uniforms.uHair = { value: o.hair ?? new THREE.Vector2() }; }
    const extra = A ? '' : 'varying vec3 vBase;\n';
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + extra + SKIN_HEAD.replace('__VARY__', VARY)).replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal.xyz); vec3 pP = position; poseSkin(pP, objectNormal);' + (A ? '' : ' vBase = aCol.rgb;')).replace('#include <begin_vertex>', 'vec3 transformed = pP;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#define ATLAS ${A}\n${extra}uniform float uFold;\n#include <common>\n` + FRAG_PARS).replace('#include <color_fragment>', FRAG_COLOR).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = vInfo.y;\n#if ATLAS\n roughnessFactor += .3 * under - strand * .5;\n#endif').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NORMAL)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  { // the headlight gives about 6 units 6 m ahead: pale clothes clip to white. Compress strong direct light, keep its hue.
    vec3 dl = reflectedLight.directDiffuse; float dm = max(dl.r, max(dl.g, dl.b)); reflectedLight.directDiffuse = dl / (1. + max(0., dm - .8) * .9);
    vec3 ds = reflectedLight.directSpecular; float sm = max(ds.r, max(ds.g, ds.b)); reflectedLight.directSpecular = ds / (1. + max(0., sm - .4) * 2.);
    if (reg == 0) { float lu = dot(reflectedLight.directDiffuse, vec3(.33)) / max(.02, dot(diffuseColor.rgb, vec3(.33))); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(.10, .025, .012) * smoothstep(0., .25, lu) * (1. - smoothstep(.25, .9, lu)); } // light that bleeds into skin at the edge of the shade
#if ATLAS
    if (reg == 0 && uNight > 0.) { // lamps at night: the lamp code gives matt light only, and skin has a sheen that does not depend on how dark it is. Kept small: every tone must stay the tone it has by day. Pale faces under a lamp are held back so that they do not burn out
      float E = dot(reflectedLight.directDiffuse, vec3(.33)) / max(.004, dot(diffuseColor.rgb, vec3(.33))), fr = 1. - saturate(dot(normal, normalize(vViewPosition)));
      reflectedLight.directDiffuse /= 1. + max(0., max(reflectedLight.directDiffuse.r, reflectedLight.directDiffuse.g) - .2) * 1.7 * uNight;
      reflectedLight.directSpecular += vec3(1., .86, .68) * min(E, .8) * (.003 + .014 * fr * fr) * uNight; reflectedLight.indirectDiffuse += (diffuseColor.rgb * .6 + vec3(.010, .008, .007)) * uLift; }
#endif
#if ATLAS
    if (reg == 1) { // the soft band of light that lies across hair on the upper front of the head, broken up by the strands: without it a plain cap reads as a helmet. Only where direct light falls
      float E = min(1., 3. * dot(reflectedLight.directDiffuse, vec3(.33)) / max(.004, dot(diffuseColor.rgb, vec3(.33)))), off = (normal.y - .52) * 3., bnd = exp(-off * off) * smoothstep(-.2, .35, normal.z);
      reflectedLight.directSpecular += (diffuseColor.rgb * .5 + vec3(.020, .019, .017)) * E * bnd * (.6 + saturate(.5 + strand * 2.)) * (1. - uNight); } // by day only: under a lamp it turned dark hair grey and patchy
#endif
    if (reg != 0 && reg != 7 && reg != 8) { float rim = 1. - saturate(dot(normal, normalize(vViewPosition))); reflectedLight.indirectDiffuse *= 1. + rim * rim * rim * (reg == 1 ? .9 : .45); } // fibres that stand off the cloth catch light at the outline
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uLift; } // a little sky light at night so dark coats are not black cut-outs`);
  };
  mat.customProgramCacheKey = () => 'people10-skin-' + A;
  return mat;
}
export function makeSkinDepth(sh: SkinShared, o: SkinOpts) {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (s) => { setPose(s, sh, o); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + SKIN_HEAD.replace('__VARY__', VARY_G)).replace('#include <begin_vertex>', 'vec3 transformed = position; { vec3 dn = normal.xyz; poseSkin(transformed, dn); }'); };
  depth.customProgramCacheKey = () => 'people6-depth';
  return depth;
}
/** material for the shadow-only proxy: its vertices leave the clip volume, so the main pass rasterises nothing */
export function makeHide() {
  const m = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', 'vec4 mvPosition = vec4(0., 0., 1., 1.); gl_Position = vec4(2., 2., 2., 1.);'); };
  m.customProgramCacheKey = () => 'people-hide';
  return m;
}
const loader = () => new THREE.ImageBitmapLoader().setOptions({
  premultiplyAlpha: 'none', colorSpaceConversion: 'none',
  ...(phone ? {resizeWidth:256, resizeHeight:256} : {})
});
/** one atlas; the bitmap is decoded off the main thread */
export async function loadAtlas(url: string, srgb: boolean): Promise<THREE.Texture> {
  const b = await loader().loadAsync(url), t = new THREE.Texture(b as any); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
  if (phone) t.onUpdate = () => b.close();
  return t;
}
