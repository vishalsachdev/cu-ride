import * as THREE from 'three';
import { Builder, M } from './core_kit';
import type { Solids } from '../core/types';
import { NOISE } from '../core/textures';
import { LAMP_GLSL, lampUniforms } from '../systems/props';
import { fadeMaterial } from './detail';
import { phone } from '../core/device';
/** Alma Mater (Lorado Taft, unveiled 11 June 1929): the mother figure in an academic robe stands before a bronze klismos throne with a drum back, arms out,
 *  palms open. Labor (apron, bare chest) and Learning (chiton, scaled aegis) join hands over the throne. Position: OSM node 634161668.
 *  She looks along the axis of the plaza at the corner of Green and Wright: OSM way 561583006, first reach (17.97, 18.56). Photograph IMG 1148 on Commons,
 *  taken from the bed between the two walks, shows her frontal with the Altgeld tower and turret on the right; the bearings fit this axis within a few degrees.
 *  Model, sizes and sources: tools/hero/alma.md, public/landmarks/ALMA_SOURCES.md. Only the coarse geometry casts shadows. */
export const ALMA = { pos: [0.2, -7.3] as [number, number], facing: Math.atan2(-17.97, -18.56) };
const FINE = 'landmarks/alma_near.bin';
/** A phone takes the near level and its two pictures (1.5 MB, 9 MB of graphics memory) after Start, when the rider is within FETCH_WITHIN metres; a ride that begins beside the statue has them behind the title.
 *  They are drawn from NEAR_RANGE on, and the usual start is 32 m away. Until they are there the middle level stands in, then the near one fades in. */
export const ALMA_FILES = [phone ? 'landmarks/alma_mid.bin' : FINE, 'landmarks/alma_mid.bin', 'landmarks/alma_far.bin'];
const FETCH_WITHIN = 120, riding = () => { const C = (window as any).CU; return rode ||= !!C && !C.ctx.awaitingStart && (C.ready || C.ctx.time > 15); }; let rode = false;
const TOP = 1.80;                     // top of the bronze plinth above the pavement (estimate from photographs, plus or minus 0.15)
const NEAR_RANGE = 24, MID_FROM = 18; // complementary screen masks over a six metre transition

/** What a part without a texture is made of. Stored in uv.y, with uv.x exactly 0. */
const KIND = { die: 0, step: .00025, matte: .00040, plinth: .002, lens: .003 };
const DIE = M.stoneGrey(0xffffff), STEP = M.stoneGrey(0xffffff), CAST = M.stoneGrey(0xb9b1a2), LEAF = M.stoneGrey(0x3f6a2c), METAL = M.statue();
const PETALS = [0xe8862a, 0x6b3a9c, 0xf0b63a, 0x7d49ad].map(h => M.stoneGrey(h));
// Plan of base and bronze plinth: two wings and a front block, measured on photographs against its own height.
const WING = 1.70, FRONT = .91, BACK = -1.30, ZWING = .62, ZFRONT = 1.10;
const PLATE = { half: 2.40, back: -.35, side: 2.42, bow: .20, h: .15 };

/** A course that follows the plan: [offset, height] from bottom to top. */
function course(B: Builder, profile: number[][], mat: ReturnType<typeof M.statue>) {
  const ring = (o: number): [number, number][] => [[-WING - o, BACK - o], [-WING - o, ZWING + o], [-FRONT - o, ZWING + o], [-FRONT - o, ZFRONT + o], [FRONT + o, ZFRONT + o], [FRONT + o, ZWING + o], [WING + o, ZWING + o], [WING + o, BACK - o]];
  for (let i = 1; i < profile.length; i++) {
    const lo = ring(profile[i - 1][0]), hi = ring(profile[i][0]), y0 = profile[i - 1][1], y1 = profile[i][1];
    lo.forEach((a, k) => { const n = (k + 1) % lo.length, b = lo[n], c = hi[n], d = hi[k]; B.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]], mat); });
  }
  const [o, y] = profile[profile.length - 1], w = WING + o, f = FRONT + o;
  B.quad([-w, y, ZWING + o], [w, y, ZWING + o], [w, y, BACK - o], [-w, y, BACK - o], mat); B.quad([-f, y, ZFRONT + o], [f, y, ZFRONT + o], [f, y, ZWING + o], [-f, y, ZWING + o], mat);
}

/** outline of the low granite step in front, a shallow bow */
function plate(n: number): [number, number][] {
  const p: [number, number][] = [[-PLATE.half, PLATE.back]];
  for (let i = 0; i <= n; i++) { const t = i / n * 2 - 1; p.push([t * PLATE.half, PLATE.side + PLATE.bow * (1 - t * t)]); }
  p.push([PLATE.half, PLATE.back]); return p;
}

/** Granite base, bronze plinth, step, its small bronze tablet, two concrete bowls with flowers and the two ground lights. Local frame, y = 0 on the pavement.
 *  `mark` receives the material of everything built since the previous call. */
function pedestal(B: Builder, lod: boolean, mark: (kind: number) => void) {
  course(B, lod ? [[.36, -.5], [.36, .35], [.08, .55], [0, .62], [-.005, 1.62]]
    : [[.36, -.5], [.36, .335], [.345, .35], [.27, .36], [.18, .395], [.12, .45], [.092, .53], [.09, .548], [.045, .552], [.062, .566], [.070, .585], [.062, .604], [.040, .620], [.012, .626], [.004, .66], [-.006, 1.610], [-.016, 1.62]], DIE);
  mark(KIND.die);
  course(B, lod ? [[-.012, 1.62], [-.012, TOP]] : [[-.022, 1.62], [-.012, 1.628], [-.012, TOP - .012], [-.022, TOP]], METAL);
  const step = plate(lod ? 4 : 14);
  if (!lod) { const z = 1.80; B.box(0, PLATE.h - .01, z, .52, .022, .17, METAL); }
  mark(KIND.plinth);
  const top = step.slice(1, -1);
  for (let i = 1; i < top.length; i++) { const a = top[i - 1], b = top[i]; B.quad([a[0], PLATE.h, a[1]], [b[0], PLATE.h, b[1]], [b[0], PLATE.h, PLATE.back], [a[0], PLATE.h, PLATE.back], STEP); }
  for (let i = 1; i < step.length; i++) { const a = step[i - 1], b = step[i]; B.quad([a[0], -.6, a[1]], [b[0], -.6, b[1]], [b[0], PLATE.h, b[1]], [a[0], PLATE.h, a[1]], STEP); }
  mark(KIND.step);
  let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const side of [-1, 1]) {
    const x = side * 2.02, z = -1.98;
    B.lathe(x, z, [[.24, -.5], [.24, .04], [.30, .10], [.385, .26], [.415, .42], [.415, .47], [.36, .47], [.34, .42]], CAST, lod ? 8 : 20);
    for (let i = 0; i < (lod ? 0 : 150); i++) {
      const r = .34 * Math.sqrt(rnd()), a = rnd() * 6.283, px = x + r * Math.cos(a), pz = z + r * Math.sin(a), leaf = i < 80, s = leaf ? .075 : .032 + .016 * rnd(), py = .46 + (.13 - .8 * r * r) * (leaf ? .75 : 1) + .03 * rnd(), t = rnd() * 6.283, c = Math.cos(t) * s, d = Math.sin(t) * s, up = (rnd() - .4) * s;
      const m = leaf ? LEAF : PETALS[(i + (side > 0 ? 1 : 0)) % 4]; B.faceN([[px - c, py, pz - d], [px + d, py + up, pz - c], [px + c, py, pz + d], [px - d, py + up * .5, pz + c]], 0, 1, 0, m, .75 + .4 * rnd());
    }
  }
  if (lod) { mark(KIND.matte); return; }
  for (const [x, z] of LIGHTS) { B.push(x, 0, z, Math.atan2(-x, -z)); B.lathe(0, 0, [[.10, -.3], [.10, .03], [.02, .04], [.02, .08], [.001, .08]], M.stoneGrey(0x24241f), 10); B.box(0, .07, 0, .17, .11, .10, M.stoneGrey(0x24241f)); B.pop(); }
  mark(KIND.matte);
  for (const [x, z] of LIGHTS) { B.push(x, 0, z, Math.atan2(-x, -z)); B.quad([-.07, .083, .052], [.07, .083, .052], [.07, .167, .052], [-.07, .167, .052], M.stoneGrey(0xffffff)); B.pop(); }
  mark(KIND.lens);
}
/** Ground lights at the statue end of the garden bed (OSM 1206979623), aimed at the group: seen in Commons photograph IMG 1148. Local x, z. */
const LIGHTS: [number, number][] = [[-1.45, 10.35], [1.45, 10.35]];
const LIGHT_Y = .13;

/** records the kinds as uv, starting at the present end of the builder */
function marker(B: Builder) {
  let from = B.uv.length;
  return (kind: number) => { for (; from < B.uv.length; from += 2) { B.uv[from] = 0; B.uv[from + 1] = kind; } };
}

export function* almaMater(B: Builder, x: number, y: number, z: number, lod: boolean, solids: Solids, tile: string, bronzeFar?: ArrayBuffer): Generator<void> {
  if (!lod) return; // Near and middle use the same pedestal profile in bronzeGeometry.
  B.push(x, y, z, ALMA.facing); pedestal(B, true, marker(B)); B.pop();
  // the bicycle stops at the step and at the base
  const c = Math.cos(ALMA.facing), n = Math.sin(ALMA.facing), out = plate(3); out.push([WING + .36, PLATE.back], [WING + .36, BACK - .36], [-WING - .36, BACK - .36], [-WING - .36, PLATE.back]);
  const w = out.map(([u, v]) => [x + u * c + v * n, z - u * n + v * c]); solids.addSegments(tile, 'landmarks_core', w.flatMap((p, i) => [...p, ...w[(i + 1) % w.length]]));
  solids.addCircles(tile, 'landmarks_core', [-1, 1].flatMap((q) => [x + q * 2.02 * c - 1.98 * n, z - q * 2.02 * n - 1.98 * c, .42]));
  if (bronzeFar) {
    const start = B.pos.length / 3;
    B.push(x, y + TOP, z, ALMA.facing); yield* B.mesh(bronzeFar); B.pop();
    for (let i = start; i < B.pos.length / 3; i++) B.uv[i * 2] = B.uv[i * 2 + 1] = .5;
  }
}

/** Near and middle bronze levels and the inscription, drawn with their own material. */
export interface AlmaExtra { near: THREE.Mesh; mid: THREE.Mesh; sign: THREE.Mesh; nearWeight: THREE.IUniform<number>; relief: THREE.IUniform<number>; mapped: boolean; /** how much of the near level may show: 1, or on a phone growing to 1 after it has come */ came: number; /** phone: the near level is not there yet; called while the rider is close, it fetches and builds it in slices and is gone when that is done */ fetch?: () => void }

/** alma_near.bin / alma_mid.bin: u32 nv, u32 ni; i16 positions (/8192); i8 normals; sqrt-encoded u8 colours (occlusion); u16 uv (/65535); u16 indices.
 *  Base and plinth are built here and appended. */
function* bronzeGeometry(buf: ArrayBuffer): Generator<void, THREE.BufferGeometry> {
  const [nv, ni] = new Uint32Array(buf, 0, 2); let o = 8;
  const pos = new Int16Array(buf, o, nv * 3); o += nv * 6; const nor = new Int8Array(buf, o, nv * 3); o += nv * 3;
  const col = new Uint8Array(buf, o, nv * 3); o += nv * 3; if (o % 2) o++; const uvs = new Uint16Array(buf, o, nv * 2); o += nv * 4; const idx = new Uint16Array(buf, o, ni);
  const base = new Builder(false, 0, TOP, 0); pedestal(base, false, marker(base)); yield;
  const count = nv + base.pos.length / 3, p = new Float32Array(count * 3), n = new Float32Array(count * 3), c = new Float32Array(count * 3), t = new Float32Array(count * 2);
  const STEP = 20000; // convert in pieces so no one slice of the load runs long
  for (let s0 = 0; s0 < nv * 3; s0 += STEP) { const e = Math.min(nv * 3, s0 + STEP); for (let i = s0; i < e; i++) { p[i] = pos[i] / 8192; n[i] = nor[i] / 127; const k = col[i] / 255; c[i] = k * k; } yield; }
  for (let i = 0; i < nv * 2; i++) t[i] = uvs[i] / 65535;
  p.set(base.pos, nv * 3); n.set(base.nor, nv * 3); c.set(base.col, nv * 3); t.set(base.uv, nv * 2);
  const indices = count > 65536 ? new Uint32Array(ni + base.idx.length) : new Uint16Array(ni + base.idx.length);
  indices.set(idx); base.idx.forEach((index, i) => { indices[ni + i] = nv + index; });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(t, 2)); yield;
  g.setIndex(new THREE.BufferAttribute(indices, 1)); g.computeBoundingSphere(); return g;
}

/** Waxed bronze after the treatment of 2012 to 2014: dark brown metal, worn warmer on the ridges, green-grey oxide left in the folds, and over it a thin clear
 *  coat that mirrors sky, sun and lamps, so the highlights travel with the viewer. The same function draws the base (polished dark granite), step and planters. */
function bronzeMaterial(uNight: THREE.IUniform<number>, cav: THREE.IUniform<THREE.Texture | null>, cavOn: THREE.IUniform<number>, wet: THREE.IUniform<number>, groundY: THREE.IUniform<number> = { value: 0 }) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 1, clearcoatRoughness: .3 });
  const c = Math.cos(ALMA.facing), n = Math.sin(ALMA.facing), f = (v: number) => v.toFixed(5), [ax, az] = ALMA.pos;
  const spots = LIGHTS.map(([x, z]) => `vec3(${f(ax + x * c + z * n)},uAlmaY+${LIGHT_Y},${f(az - x * n + z * c)})`);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, lampUniforms, { uNight, uCav: cav, uCavOn: cavOn, uAlmaWet: wet, uAlmaY: groundY });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
varying vec3 vWP; varying vec2 vCUv;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vWP=(modelMatrix*vec4(position,1.)).xyz; vCUv=uv;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP; varying vec2 vCUv;
uniform float uNight, uCavOn, uAlmaWet, uAlmaY; uniform sampler2D uCav;
${NOISE}
${LAMP_GLSL}
// one ground light on a surface: diffuse and mirror part, both already times the cosine
vec2 almaSpot(vec3 at,vec3 n,vec3 v,float a){
  vec3 d=at-vWP; float r2=dot(d,d); vec3 l=d*inversesqrt(r2), h=normalize(l+v);
  vec3 aim=normalize(at-vec3(${f(ax)},uAlmaY+3.7,${f(az)}));
  float k=smoothstep(.960,.991,dot(l,aim))*110./r2, nl=max(dot(n,l),0.), nh=max(dot(n,h),0.), a2=a*a, q=nh*nh*(a2-1.)+1.;
  return vec2(nl,min(a2/(3.1416*q*q)*.25/max(dot(l,h)*dot(l,h),.1)*nl,8.))*k;
}`)
      .replace('#include <color_fragment>', `float vOcc=vColor.r; vec3 vPaint=vColor.rgb;
// exact zero marks parts without a texture
bool plain=vCUv.x==0., die=plain&&vCUv.y<.0001, tread=plain&&vCUv.y>.0001&&vCUv.y<.0003, matte=plain&&vCUv.y>.0003&&vCUv.y<.001, lens=plain&&vCUv.y>.0025, metal=!(die||tread||matte||lens);
vec3 cv=(metal&&!plain)?mix(vec3(vOcc,.5,.5),texture2D(uCav,vCUv).rgb,uCavOn):vec3(1.,.5,.5);
float occ=cv.r, fold=smoothstep(.0,-.75,(cv.g-.5)*2.+(cv.b-.5)*.7), ridge=smoothstep(.12,.95,(cv.g-.5)*2.+(cv.b-.5)*.8);
vec2 L=vec2(vWP.x-(${f(ax)}),vWP.z-(${f(az)})); L=vec2(L.x*${f(c)}-L.y*${f(n)},L.x*${f(n)}+L.y*${f(c)});
float cloud=fbm(vec2(vWP.x+.73*vWP.z,vWP.y*.55+.41*vWP.z)*2.3), run=vn(vec2((L.x+L.y*.8)*16.,vWP.y*1.1)), rough=.4, met=0.;
if(metal){
  float patina=clamp(fold*.95+(1.-smoothstep(.12,.62,occ))*.55+(cloud-.5)*.75+(run-.5)*.34-.10+(plain?.42:0.),0.,1.);
  vec3 brown=mix(vec3(.178,.117,.080),vec3(.345,.232,.156),clamp(.35+.55*ridge+.9*(cloud-.5),0.,1.));
  diffuseColor.rgb=mix(brown,vec3(.058,.066,.054),patina*.80);
  met=mix(.94,.34,patina); rough=mix(.40,.66,patina)-.05*ridge+.06*(run-.5)-.08*uAlmaWet;
}else if(die){
  // speckled dark granite, polished
  float px=length(fwidth(vWP)), g1=vn(vec2(L.x-L.y,vWP.y-.5*(L.x+L.y))*165.), g2=vn(vec2(L.x-L.y,vWP.y-.5*(L.x+L.y)).yx*330.), k=1.-smoothstep(.002,.010,px);
  float speck=mix(.5,smoothstep(.30,.78,g1*.65+g2*.35),k);
  diffuseColor.rgb=mix(vec3(.026,.027,.029),vec3(.118,.113,.107),speck)*(.9+.25*(cloud-.5));
  float joint=min(abs(abs(L.x)-${FRONT}),9.)*step(L.y,${f(ZWING + .02)}); diffuseColor.rgb*=1.-.5*(1.-smoothstep(.003,.003+px,joint))*step(${f(ZWING - .3)},L.y);
  rough=vWP.y-uAlmaY>.63?.20:.34;
}else if(tread){
  float px=max(fwidth(L.x)+fwidth(L.y),.001); vec2 q=vec2(L.x/.80+.5*step(1.62,L.y),L.y/.66); vec2 e=abs(fract(q)-.5); float j=min((.5-e.x)*.80,(vWP.y-uAlmaY>.145?(.5-e.y)*.66:9.));
  float gr=vn(vWP.xz*150.+vWP.y*170.);
  diffuseColor.rgb=vec3(.40,.36,.325)*(.80+.18*vn(floor(q)*7.3)+.30*(gr-.5)*(1.-smoothstep(.003,.014,px))+.12*(cloud-.5))*(1.-.5*(1.-smoothstep(.003,.003+px,j))*min(1.,.012/px))*(1.-.38*uAlmaWet);
  rough=.80-.35*uAlmaWet;
}else{ diffuseColor.rgb=lens?vec3(.5):vPaint*(.85+.3*vn(vWP.xz*40.+vWP.y*50.))*(1.-.25*uAlmaWet); rough=lens?.2:.85-.3*uAlmaWet; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=met;')
      .replace('#include <normal_fragment_maps>', `
#ifdef USE_NORMALMAP_OBJECTSPACE
if(metal&&!plain&&uCavOn>0.){
  vec3 mt=texture2D(normalMap,vNormalMapUv).rgb;
  if(max(mt.r,max(mt.g,mt.b))>.16) normal=normalize(mix(normal,normalize(normalMatrix*(mt*2.-1.)),uCavOn));
}
#endif`)
      .replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal=normal;')
      .replace('#include <clearcoat_normal_fragment_maps>', '')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
material.clearcoat=metal?.55+.35*uAlmaWet:die?0.:uAlmaWet*.5;
material.clearcoatRoughness=clamp((metal?.30-.12*uAlmaWet+.10*(cloud-.5):.12)+.35*fold,.08,1.);`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
vec3 wn=normalize((vec4(normal,0.)*viewMatrix).xyz), wv=normalize(cameraPosition-vWP);
float so=clamp(pow(occ+max(dot(wn,wv),0.),.6+occ)-1.+occ,0.,1.);
float twilight=smoothstep(.04,.32,uNight)*(1.-smoothstep(.4,1.,uNight));
if(tread) reflectedLight.indirectDiffuse*=1.-.55*twilight;
reflectedLight.indirectDiffuse*=occ; reflectedLight.indirectSpecular*=so; clearcoatSpecularIndirect*=so;
reflectedLight.directSpecular*=mix(.35,1.,occ);
vec3 lamp=lampLight(vWP,wn);
reflectedLight.directDiffuse+=lamp*diffuseColor.rgb*RECIPROCAL_PI*(metal?1.3:tread?.6-.35*twilight:.6);
float on=smoothstep(.12,.45,uNight);
if(on>0. && !lens){
  float a=max(rough*rough,.05); vec2 f=almaSpot(${spots[0]},wn,wv,a)+almaSpot(${spots[1]},wn,wv,a);
  vec3 warm=vec3(1.,.74,.48)*ALMA_FLOOD*on;
  reflectedLight.directDiffuse+=warm*f.x*diffuseColor.rgb*RECIPROCAL_PI*(1.-.75*met);
  reflectedLight.directSpecular+=warm*f.y*mix(vec3(die?.016:.04),diffuseColor.rgb*1.25+.04,met)*mix(.4,1.,occ);
}
if(lens) totalEmissiveRadiance+=vec3(1.,.80,.55)*on*1.6;`);
    s.fragmentShader = s.fragmentShader.replace(/ALMA_FLOOD/g, '.30');
  };
  m.customProgramCacheKey = () => 'alma-bronze-v3e';
  return m;
}

export function almaFarMaterial(fade: THREE.IUniform<number>, night: THREE.IUniform<number>, wet: THREE.IUniform<number>, groundY = 0) {
  return fadeMaterial(bronzeMaterial(night, { value: null }, { value: 0 }, wet, { value: groundY }), false, fade);
}

/** Cut letters. Left half: the front of the block. Right half: the wing on the viewer's left. Words and places read from Commons photographs of 2011 and 2014. */
function inscription(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); const k = phone ? .5 : 1; c.width = 2048 * k; c.height = 768 * k; const g = c.getContext('2d')!; g.scale(k, k); // a phone: 2 MB of graphics memory instead of 8
  const line = (t: string, x: number, y: number, px: number, w: number) => {
    let sp = px * .06; const set = () => { g.font = `${px}px "Trajan Pro","Cinzel","Palatino Linotype","Palatino","Book Antiqua",Georgia,serif`; (g as any).letterSpacing = `${sp}px`; };
    set(); sp = Math.max(0, sp + (w - g.measureText(t).width) / t.length); if (sp > px * .28) sp = px * .28; set(); g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#fff'; g.fillText(t, x + sp / 2, y);
  };
  const S = 1024 / 1.82; // pixels per metre
  line('ALMA MATER', 512, .20 * S, .185 * S, 1.20 * S);
  ['TO THY HAPPY CHILDREN', 'OF THE FUTURE', 'THOSE OF THE PAST', 'SEND GREETINGS'].forEach((t, i) => line(t, 512, (.355 + i * .088) * S, .078 * S, [.92, .56, .72, .62][i] * S));
  ['GIVEN TO THE UNIVERSITY', 'BY THE SCULPTOR', 'THE ALUMNI FUND', 'AND THE SENIOR CLASSES OF', '1923·1924·1925·1926', '1927·1928·1929'].forEach((t, i) => line(t, 1536, (.12 + i * .100) * S, .082 * S, [1.02, .66, .68, 1.12, .80, .58][i] * S));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/** both inscriptions as one mesh, 3 mm in front of the stone */
function signGeometry() {
  const h = 768 / 1024 * 1.82, y = 1.50 - h / 2, a = new THREE.PlaneGeometry(1.82, h).translate(0, y, ZFRONT + .003), b = new THREE.PlaneGeometry(1.82, h).rotateY(-Math.PI / 2).translate(-WING - .003, y, (ZWING + BACK) / 2);
  const g = new THREE.BufferGeometry(), v: number[] = [], n: number[] = [], t: number[] = [], ix: number[] = [];
  [a, b].forEach((p, k) => { const u = p.getAttribute('uv'); v.push(...p.getAttribute('position').array); n.push(...p.getAttribute('normal').array); for (let i = 0; i < 4; i++) t.push(u.getX(i) / 2 + k / 2, u.getY(i)); ix.push(...Array.from(p.index!.array, (i) => i + 4 * k)); });
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2)); g.setIndex(ix); return g;
}

/** Cut into polished stone the letters are rough and light: only the coverage comes from the texture, so that small sizes get no dark rim. */
function signMaterial(map: THREE.Texture, uNight: THREE.IUniform<number>) {
  const m = new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: .06, roughness: .9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (s) => { s.uniforms.uNight = uNight; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
    .replace('#include <map_fragment>', 'diffuseColor.a*=smoothstep(.05,.75,texture2D(map,vMapUv).a); diffuseColor.rgb=vec3(.60,.575,.52);')
    .replace('#include <aomap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*mix(vec3(.10),vec3(.075,.058,.040),smoothstep(.12,.45,uNight));'); };
  m.customProgramCacheKey = () => 'alma-sign-v3'; return m;
}

/** Built in slices (a yield between parts) so no frame carries more than one geometry parse or texture upload. */
export function* almaExtras(x: number, y: number, z: number, fade: THREE.IUniform<number>, uNight: THREE.IUniform<number>, near: ArrayBuffer, mid: ArrayBuffer, wet = { value: 0 }): Generator<void, AlmaExtra> {
  const cav: THREE.IUniform<THREE.Texture | null> = { value: null }, cavOn: THREE.IUniform<number> = { value: 0 }, off: THREE.IUniform<number> = { value: 0 };
  const nearWeight = { value: 0 };
  const mk = function* (buf: ArrayBuffer, material: THREE.Material) {
    const geo = yield* bronzeGeometry(buf);
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y + TOP, z); m.rotation.y = ALMA.facing; m.receiveShadow = true; m.visible = false;
    return m;
  };
  const nearMesh = yield* mk(near, fadeMaterial(bronzeMaterial(uNight, cav, cavOn, wet, { value: y }), true, nearWeight)); yield;
  const midMesh = yield* mk(mid, fadeMaterial(bronzeMaterial(uNight, cav, off, wet, { value: y }), false, nearWeight, fade)); yield;
  const tex = inscription(); yield;

  const sign = new THREE.Mesh(signGeometry(), fadeMaterial(signMaterial(tex, uNight), true, fade)); sign.position.set(x, y, z); sign.rotation.y = ALMA.facing; sign.visible = false;
  const extra: AlmaExtra = { near: nearMesh, mid: midMesh, sign, nearWeight, relief: cavOn, mapped: false, came: phone ? 0 : 1 };
  // maps load in the background; the statue shows with vertex colours until they arrive
  const base = document.baseURI, ld = new THREE.TextureLoader();
  const prep = (t: THREE.Texture) => { t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; return t; };
  let nrmTex: THREE.Texture | undefined, cavTex: THREE.Texture | undefined, disposed = false;
  const ready = () => {
    if (!nrmTex || !cavTex || disposed) return;
    const mat = nearMesh.material as THREE.MeshStandardMaterial;
    mat.normalMap = nrmTex; mat.normalMapType = THREE.ObjectSpaceNormalMap; mat.needsUpdate = true;
    cav.value = cavTex; extra.mapped = true;
  };
  const maps = () => {
    ld.load(new URL('landmarks/alma_nrm.jpg', base).href, (t) => { if (disposed) return t.dispose(); nrmTex = prep(t); ready(); }, undefined, (e) => console.error('[landmark] alma normal map', e));
    ld.load(new URL('landmarks/alma_cav.jpg', base).href, (t) => { if (disposed) return t.dispose(); cavTex = prep(t); ready(); }, undefined, (e) => console.error('[landmark] alma relief map', e));
  };
  nearMesh.material.addEventListener('dispose', () => {
    disposed = true; nrmTex?.dispose(); cavTex?.dispose(); tex.dispose();
  });
  if (!phone) maps(); else {
    let build: Generator<void, THREE.BufferGeometry> | undefined, asked = 0, tries = 0, coming = false;
    const failed = (e: unknown) => { build = undefined; asked = performance.now(); console.warn('[landmark] alma near level', e); }; // the middle level stays; once more after 20 s, past the stored copy
    extra.fetch = () => {
      if (disposed) return;
      if (build) { let r; try { r = build.next(); } catch (e) { return failed(e); } if (!r.done) return; nearMesh.geometry.dispose(); nearMesh.geometry = r.value; extra.fetch = undefined; maps(); return; }
      if (coming || tries > 4 || (tries && performance.now() - asked < 20000)) return;
      coming = true;
      void fetch(new URL(FINE, base).href, tries++ ? { cache: 'reload' } : undefined).then(async (r) => { if (!r.ok) throw new Error(`${FINE}: ${r.status}`); const buf = await r.arrayBuffer(); build = bronzeGeometry(buf); }).catch(failed).finally(() => { coming = false; });
    };
  }
  return extra;
}

/** d = distance from the camera to the statue; detail = the shared detail mesh is showing (tile done, fade > 0). */
export function almaUpdate(e: AlmaExtra, d: number, detail: boolean) {
  if (e.fetch) { if (d < NEAR_RANGE + 2 || (d < FETCH_WITHIN && riding())) e.fetch(); } else if (e.came < 1) e.came = Math.min(1, e.came + .03);
  const weight = e.nearWeight.value = e.came * (1 - THREE.MathUtils.smoothstep(d, MID_FROM, NEAR_RANGE));
  e.relief.value = e.mapped ? 1 - THREE.MathUtils.smoothstep(d, 11, MID_FROM) : 0;
  e.near.visible = detail && weight > 0; e.mid.visible = detail && weight < 1; e.sign.visible = detail;
}
export const almaMeshes = (e: AlmaExtra) => [e.near, e.mid, e.sign];

/** Hidden one-triangle copies of the statue's materials (near without and with its maps, middle, far, inscription): src/core/warm.ts draws each once behind the title, so meeting the statue on a ride builds no shader. */
export function almaStandIns(uNight: THREE.IUniform<number>, tri: () => THREE.BufferGeometry): THREE.Mesh[] {
  const dot = () => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); t.needsUpdate = true; return t; }, cav = { value: dot() }, off = { value: 0 }, fade = { value: 0 };
  const near = bronzeMaterial(uNight, cav, off, off), mid = bronzeMaterial(uNight, cav, off, off);
  const near2 = fadeMaterial(near, true, fade) as THREE.MeshStandardMaterial; near2.normalMap = dot(); near2.normalMapType = THREE.ObjectSpaceNormalMap;
  const sign = signMaterial(dot(), uNight);
  return [fadeMaterial(near, true, fade), near2, fadeMaterial(mid, false, off, fade), almaFarMaterial(fade, uNight, off), fadeMaterial(sign, true, fade)].map((m, i) => { const g = tri(); if (i === 4) g.deleteAttribute('color'); const o = new THREE.Mesh(g, m); o.receiveShadow = i < 4; o.visible = false; o.name = 'alma stand-in'; return o; });
}
