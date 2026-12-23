import { trimPaint } from './ground_paint';
import { paveIslands } from './ground_paving';
import { smoothShadows } from '../core/shadow_filter';
import { FIELD_GLSL } from './land_field';
import { closeGreenSeams, kerbEdges } from './props_green_seams';
import * as THREE from 'three';
import { phone } from '../core/device';
import { phoneUrl } from '../core/phone_assets';
import { staticTexture } from '../core/world_static';
import type { Ctx, System, TileData } from '../core/types';
import { materialArrays, NOISE, NOISE_TEX, GRASS_TONE, noiseUniform, lawnUniform } from '../core/textures';
import { LAMP_GLSL, lampUniforms } from './props';
import { NLAMP } from './props_mat';
import { greenVerge, paveGreenVerge, greenJunctions, greenTile, greenStreetBounds, type GreenTile } from './props_green';
import { tileWorkers } from '../core/tile_workers';
import W from '../workers/ground.worker?worker';
// Texture array slots (public/tex/<slot>_{c,n,a}.webp)
const SLOTS = ['asphalt', 'asphalt_old', 'sidewalk', 'paver', 'grass', 'meadow', 'leaves', 'soil', 'gravel', 'track', 'court', 'brickst', 'tilled'];
// ground class -> [slot, metres per repeat, tint r,g,b (linear), desaturate]
const CL: Record<number, [number, number, number, number, number, number]> = {
  0: [0, 3.0, .95, .96, .98, .55], 1: [0, 3.4, .92, .93, .94, .55], 2: [0, 3.0, .9, .91, .93, .55], 3: [2, 3, .9, .88, .84, .3], 4: [0, 2.6, .82, .84, .86, .6],
  5: [2, 3.2, 1.12, 1.07, .98, .1], 6: [3, 2.4, 1.5, 1.05, .85, .0], 7: [4, 2.6, 1, 1, 1, 0], 8: [4, 2.6, 1, 1, 1, 0], 9: [6, 3, .95, .8, .6, .1],
  10: [12, 3, .95, .9, .85, .1], 11: [7, 4, .2, .21, .16, .35], 12: [4, 2.2, 1, 1, 1, 0], 13: [9, 3, 1.25, .5, .38, .6], 14: [8, 2, .95, .85, .62, .2],
  15: [8, 2, .62, .56, .47, .3], 16: [7, 2.4, .5, .42, .33, .1], 17: [10, 4, .35, .6, .45, .7], 18: [8, 2.2, .7, .68, .66, .4],
};
export interface BrickSeg { x0: number; z0: number; x1: number; z1: number; w: number }
const T = 256;
function greenUniforms(street?: GreenTile, verge = new Float32Array(256)) {
  const road = street?.road ?? [], green = new Float32Array(24 * 4), paint = new Float32Array(12 * 4);
  const corners = new Float32Array(24 * 3), pits = new Float32Array(32 * 2);
  for (const [i, [a, b, z, slope, half]] of road.entries()) green.set([b, z - a * slope, slope, half], i * 4);
  const marks = [...(street?.green ?? []), ...(street?.dashes ?? [])];
  for (const [i, marking] of marks.entries()) paint.set(marking, i * 4);
  for (const [i, corner] of (street?.corners ?? []).entries()) corners.set(corner, i * 3);
  for (const [i, pit] of (street?.pits ?? []).entries()) pits.set(pit, i * 2);
  return {
    uGreenVerge: { value: verge }, uGreenCount: { value: road.length }, uGreenRoad: { value: green }, uGreenPaint: { value: paint }, uGreenPaintCount: { value: marks.length }, uDashStart: { value: street?.green?.length ?? 0 },
    uGreenCorners: { value: corners }, uGreenCornerCount: { value: street?.corners?.length ?? 0 }, uGreenPits: { value: pits }, uGreenPitCount: { value: street?.pits?.length ?? 0 },
  };
}
const noGreen = greenUniforms();
const WID: Record<string, number> = { primary: 12, secondary: 10.5, tertiary: 9.5, residential: 8.6, unclassified: 7.6, living_street: 6.5, service: 5.2, footway: 2.4, path: 2.4, cycleway: 2.6, pedestrian: 5 };

/** Resolves on a later macrotask (MessageChannel: no 4 ms clamp), so a long job can hand the main thread back between slices. */
const mc = new MessageChannel(), waiting: (() => void)[] = []; mc.port1.onmessage = () => waiting.shift()?.();
const yieldNow = () => new Promise<void>((r) => { waiting.push(r); mc.port2.postMessage(0); });
/** Time-sliced worker: call `await slice.tick()` inside a loop; it yields once the current slice has run 2 ms. */
const slicer = () => { let t0 = performance.now(); return { async tick() { if (performance.now() - t0 > 2) { stat(performance.now() - t0); await yieldNow(); t0 = performance.now(); } }, reset() { t0 = performance.now(); }, since() { return performance.now() - t0; } }; };
/** Longest main-thread slice of ground work since load (read CU.ctx.groundSlices: max ms, count, count over 3 ms). */
export const slices = { max: 0, n: 0, over3: 0, sum: 0, worst: '', by: {} as Record<string, [number, number, number]> };
const stat = (ms: number, what = 'kerb') => { const b = (slices.by[what] ??= [0, 0, 0]); b[0]++; if (ms > b[1]) b[1] = +ms.toFixed(1); if (ms > 3) b[2]++; slices.n++; slices.sum += ms; if (ms > slices.max) { slices.max = ms; slices.worst = what; } if (ms > 3) slices.over3++; };

/** Drawn height above the terrain (m) around lowered kerbs, from the ground triangles themselves: per tile, 2 m cells with corners x, z, level. Filled by lowerRamps, freed with the tile. */
const levels = new Map<string, Map<number, number[]>>();
/** Height of the drawn ground above ctx.heights at a world point near a lowered kerb (0 = road, kerb = full walk), or NaN where the plain rule by surface class holds. */
export const rampLevel = (x: number, z: number): number => {
  const a = Math.floor(x / T), b = Math.floor(z / T), m = levels.get(a + '_' + b); if (!m) return NaN; x -= a * T; z -= b * T; const l = m.get(Math.floor(x / 2) * 512 + Math.floor(z / 2)); if (!l) return NaN;
  for (let i = 0; i < l.length; i += 9) { const x0 = l[i], z0 = l[i + 1], ax = l[i + 3] - x0, az = l[i + 4] - z0, bx = l[i + 6] - x0, bz = l[i + 7] - z0, D = ax * bz - az * bx; if (Math.abs(D) < 1e-6) continue; const px = x - x0, pz = z - z0, u = (px * bz - pz * bx) / D, v = (ax * pz - az * px) / D; if (u >= -.001 && v >= -.001 && u + v <= 1.001) return l[i + 2] * (1 - u - v) + l[i + 5] * u + l[i + 8] * v; }
  return NaN;
};
const FLARE = 1.1, RUN = 1.5;   // kerb ramp: side flare, and the length over which the walk comes down to the road, metres
/** Top edges of the upright faces in the ground mesh (pipeline/seams.py): pairs of vertices, the exact line a kerb stands on. */
function stepEdges(t: TileData): number[] {
  const out: number[] = [], g = t.gp, gi = t.gi; for (let i = 0; i < gi.length; i += 3) { const a = gi[i] * 3, b = gi[i + 1] * 3, c = gi[i + 2] * 3;
    if (g[b] === g[c] && g[b + 2] === g[c + 2] && g[c + 1] < g[b + 1] && (g[a] !== g[b] || g[a + 2] !== g[b + 2])) out.push(gi[i], gi[i + 1]); }
  return out;
}
/** 0..1: how far the kerb is lowered at a tile-local point near the kerb line (1 = flush but for a 1.5 cm lip). */
const rampAt = (q: number[] | undefined, x: number, z: number) => { let m = 0; if (q) for (let i = 0; i < q.length; i += 3) { const d = Math.hypot(x - q[i], z - q[i + 1]) - q[i + 2]; if (d < FLARE) m = Math.max(m, d <= 0 ? 1 : 1 - d / FLARE); } return m; };

smoothShadows();   // at import, before any program is built
export function createGround(ctx: Ctx): System {
  interface Ent { objs: THREE.Mesh[]; tex: THREE.Texture[]; mat: THREE.Material[] }
  const by = new Map<string, Ent>(), closed = new WeakSet<TileData>(), verges = new WeakMap<TileData, Float32Array<ArrayBuffer>>();
  let shared: Record<string, any>, patch: (s: any, tu: any) => void, kerb: THREE.MeshStandardMaterial, wpatch: (s: any, tu: any) => void;
  let standIn: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined, blank: THREE.DataTexture | undefined;
  const groundMaterial = (uniforms: Record<string, unknown>) => {
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    material.onBeforeCompile = (shader) => patch(shader, uniforms);
    return material;
  };
  const segsBy = new Map<string, number[]>(), /** pedestrian areas per tile: code, angle, n, x,z.. (paths.json) */ plazaBy = new Map<string, number[]>(), /** lowered kerbs per tile: x, z (tile metres), half width */ rampBy = new Map<string, number[]>(), /** middle lines of the mapped walks per tile (joints.json): x0 z0 x1 z1, width, walk, metres from its start, its length */ walkBy = new Map<string, number[]>();
  const U = { uWet: { value: 0 }, /** 1 while any lamp or the bike's light is on: by day the loop over 16 dark lamps was a fifth of the ground's cost */ uLit: { value: 1 }, uDbg: { value: +(new URLSearchParams(location.search).get('gdbg') ?? 0) } }; (ctx.uniforms as any).uWet = U.uWet; // buildings read the same wetness
  const workers = tileWorkers(() => new W());
  let seq = 0;
  const aerialFull = new URL('data/aerial.jpg', document.baseURI).href, aerialUrl = phoneUrl(aerialFull); // the worker fetches with the native fetch: the phone copy has to be named here

  /** Bins side-file segments [x0,z0,x1,z1,w,kind] per tile (a 2 m margin) so a tile job reads only its own. */
  function binSeg(x0: number, z0: number, x1: number, z1: number, w: number, kind: number) {
    const m = w / 2 + 2, ta = Math.floor((Math.min(x0, x1) - m) / T), tb = Math.floor((Math.max(x0, x1) + m) / T), ja = Math.floor((Math.min(z0, z1) - m) / T), jb = Math.floor((Math.max(z0, z1) + m) / T);
    for (let i = ta; i <= tb; i++) for (let j = ja; j <= jb; j++) { const k = i + '_' + j; let a = segsBy.get(k); if (!a) segsBy.set(k, (a = [])); a.push(x0, z0, x1, z1, w, kind); }
  }

  const mkTex = (d: Uint8Array | Uint16Array, fmt: THREE.PixelFormat, type: THREE.TextureDataType, nearest = false, size = T, high = size) => {
    const x = new THREE.DataTexture(d, size, high, fmt, type); x.minFilter = x.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter; x.generateMipmaps = false; x.wrapS = x.wrapT = THREE.ClampToEdgeWrapping; x.needsUpdate = true; return x;
  };

  return {
    name: 'ground',
    async init() {
      const j = (f: string) => fetch(new URL('data/' + f, document.baseURI).href).then((r) => r.json()).catch(() => []);
      const [t, bk, sf, pt, jo] = await Promise.all([materialArrays(SLOTS, ctx.quality === 'low' ? 512 : 1024, 4), j('brick.json'), j('surface.json'), j('paths.json'), j('joints.json')]);
      for (const l of bk as (string | number)[][]) { const w = l[1] as number; for (let i = 2; i + 3 < l.length; i += 2) binSeg(l[i] as number, l[i + 1] as number, l[i + 2] as number, l[i + 3] as number, w, 3); }
      for (const l of sf as (string | number)[][]) { const w = (WID[l[1] as string] ?? 6), k = l[0] as number; for (let i = 2; i + 3 < l.length; i += 2) binSeg(l[i] as number, l[i + 1] as number, l[i + 2] as number, l[i + 3] as number, w, k); }
      for (const l of (pt.walk ?? []) as number[][]) for (let i = 2; i + 3 < l.length; i += 2) binSeg(l[i], l[i + 1], l[i + 2], l[i + 3], l[1], l[0]);
      for (const l of (pt.plaza ?? []) as number[][]) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 2; i < l.length; i += 2) { x0 = Math.min(x0, l[i]); x1 = Math.max(x1, l[i]); z0 = Math.min(z0, l[i + 1]); z1 = Math.max(z1, l[i + 1]); } for (let i = Math.floor((x0 - 2) / T); i <= Math.floor((x1 + 2) / T); i++) for (let k = Math.floor((z0 - 2) / T); k <= Math.floor((z1 + 2) / T); k++) { const q = i + '_' + k; let a = plazaBy.get(q); if (!a) plazaBy.set(q, (a = [])); a.push(l[0], l[1], (l.length - 2) / 2, ...l.slice(2)); } }
      { const q = (pt.ramp ?? []) as number[]; for (let i = 0; i < q.length; i += 3) { const m = q[i + 2] + 3; for (let a = Math.floor((q[i] - m) / T); a <= Math.floor((q[i] + m) / T); a++) for (let b = Math.floor((q[i + 1] - m) / T); b <= Math.floor((q[i + 1] + m) / T); b++) { const k = a + '_' + b; let l = rampBy.get(k); if (!l) rampBy.set(k, (l = [])); l.push(q[i] - a * T, q[i + 1] - b * T, q[i + 2]); } } }
      (jo as number[][]).forEach((l, id) => { let x = l[1] / 10, z = l[2] / 10, s = 0, len = 0; for (let i = 3; i + 1 < l.length; i += 2) len += Math.hypot(l[i], l[i + 1]) / 10;
        for (let i = 3; i + 1 < l.length; i += 2) { const x1 = x + l[i] / 10, z1 = z + l[i + 1] / 10, m = l[0] / 20 + 2.5; for (let a = Math.floor((Math.min(x, x1) - m) / T); a <= Math.floor((Math.max(x, x1) + m) / T); a++) for (let b = Math.floor((Math.min(z, z1) - m) / T); b <= Math.floor((Math.max(z, z1) + m) / T); b++) { const k = a + '_' + b; let q = walkBy.get(k); if (!q) walkBy.set(k, (q = [])); q.push(x, z, x1, z1, l[0] / 10, id, s, len); } s += Math.hypot(x1 - x, z1 - z); x = x1; z = z1; } });
      const P = new Float32Array(20 * 4), Q = new Float32Array(20 * 4);
      for (const [k, v] of Object.entries(CL)) { P.set([v[0], 1 / v[1], v[5], 0], +k * 4); Q.set([v[2], v[3], v[4], 0], +k * 4); }
      // Per-tile materials share one compiled program (same onBeforeCompile text) but each carries its own tile textures; standard materials cannot re-upload uniforms between draws.
      for (const m of [t.c, t.n, t.a]) staticTexture(m); // a phone: the CPU copy of the material pictures goes after the upload
      shared = { tC: { value: t.c }, tN: { value: t.n }, tA: { value: t.a }, uP: { value: P }, uQ: { value: Q }, uWet: U.uWet, uT: ctx.uniforms.uTime, uNightG: ctx.uniforms.uNight, uDbg: U.uDbg, uLit: U.uLit, ...noiseUniform(), ...lawnUniform(), ...lampUniforms };
      patch = (s: any, tu: any) => {
        Object.assign(s.uniforms, shared, tu);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aL;varying vec2 vW;varying float vWy;flat varying int vLc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 wp_=modelMatrix*vec4(position,1.);vW=wp_.xz;vWy=wp_.y;vLc=int(aL+.5);');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
precision highp sampler2DArray;uniform sampler2DArray tC,tN,tA;uniform sampler2D tI,tD,tX,tY,tLw,tE,tF;uniform vec2 uTO;uniform float uLit,uWet,uDbg,uT,uNightG;uniform vec4 uP[20];uniform vec4 uQ[20];varying vec2 vW;varying float vWy;flat varying int vLc;${NOISE}${NOISE_TEX}
float gLod=0.;vec4 nzl(vec2 p){return textureLod(tNz,p*${(1 / 64).toFixed(6)},max(0.,gLod-3.3));}   // the lawn's tone changes over metres: one sample each
${GRASS_TONE.replace(/\bnz\(/g, 'nzl(')}${FIELD_GLSL}${LAMP_GLSL}
uniform int uDashStart,uGreenCount,uGreenPaintCount,uGreenCornerCount,uGreenPitCount;
uniform vec4 uGreenVerge[64]; // paved depth behind the kerb, two 2 m stations each: north, south, north, south
uniform vec4 uGreenRoad[24],uGreenPaint[12]; // road: end x, intercept, slope, half width; paint: x limits, signed offsets
uniform vec3 uGreenCorners[24];
uniform vec2 uGreenPits[32];
vec3 gN;vec3 gA;float gRough;float gMetal;vec2 gdx,gdy;float gPud=0.,gWetK=0.,gRainG=0.,gShade=0.,gLeafC=0.;
// rain: one ring per 1.1 m cell, born at a random moment, widening and fading (a tilt for the normal)
vec2 pudRip(vec2 p,float seed){vec2 c=floor(p),f=fract(p);float ph=fract(uT*.8+h21(c+seed));vec2 ct=vec2(h21(c+seed+3.1),h21(c+seed+7.7))*.6+.2;vec2 d=f-ct;float r=length(d),R=ph*.45;
  float wave=sin((r-R)*80.)*exp(-abs(r-R)*24.)*(1.-ph)*(1.-ph);return d/(r+1e-3)*wave*step(.3,h21(c+seed+1.3));}
// lamp heads mirrored in a wet surface (normal up): a streak running towards the viewer. Zero by day (strength 0) and when dry.
vec3 wetSpec(vec3 p,float shin){vec3 v=normalize(cameraPosition-p);vec3 s=vec3(0.);
  for(int i=0;i<${NLAMP};i++){vec4 L=uLamps[i];if(L.w<=0.)continue;vec3 d=L.xyz-p;float r2=dot(d,d);vec3 l=d*inversesqrt(r2+.01);
    float nh=max(normalize(l+v).y,0.);s+=lampAtt(L,r2)*pow(nh,shin)*step(.05,l.y)*(1.-smoothstep(1200.,2000.,r2));}
  return s*uLampCol;}
// textureGrad with derivatives taken once outside any branch, so class borders do not give 1 px seams
// smooth noise needs one sample, not four along the slanted pixel: the level is worked out once a pixel (512 texels to 64 units)
vec4 nzs(vec2 p,float s){return textureLod(tNz,p*(s*${(1 / 64).toFixed(6)}),gLod+log2(s));}
vec3 sat(vec3 c,float s){return mix(vec3(dot(c,vec3(.3,.59,.11))),c,s);}`)
          .replace('#include <map_fragment>', `
gdx=dFdx(vW);gdy=dFdy(vW);float pf=max(length(gdx),length(gdy));gLod=log2(max(min(length(gdx),length(gdy)),pf*.4)*8.+1e-6);   // metres per pixel
int vL=vLc;vec2 tq=(vW-uTO)/256.;vec4 ti=texture(tI,tq),td=texture(tD,tq),tx=texture(tX,tq),ty=texture(tY,tq);
float sk=ty.r;bool rural=ty.g>.5;                                  // surface code from the side file; rural = no buildings or sidewalks within about 40 m
bool isLow=vL<=3,isGrass=vL==7||vL==8||vL==12,isWalk=vL==5||vL==4,roadish=vL<=2;
float greenAcross=100.,greenHalf=0.;
if(uGreenCount>0&&(vL==0||vL==5||vL==6||vL==7||vL==8)&&vW.x>=${greenStreetBounds[0]}&&vW.x<=${greenStreetBounds[1]}&&vW.y>-67.&&vW.y<-25.){
  int lo=0,hi=uGreenCount-1;
  for(int i=0;i<5;i++){if(lo>=hi)break;int mid=(lo+hi)/2;if(vW.x<=uGreenRoad[mid].x)hi=mid;else lo=mid+1;}
  vec4 line=uGreenRoad[lo];greenAcross=vW.y-line.y-line.z*vW.x;greenHalf=line.w;
}
bool greenRoad=vL==0&&abs(greenAcross)<=greenHalf+.18;
float inset=abs(greenAcross)-greenHalf;
float verge=0.;
if(greenHalf>0.){int st=clamp(int((vW.x-uTO.x)*.5),0,127);vec4 gv=uGreenVerge[st/2];vec2 ns=(st&1)==0?gv.xy:gv.zw;verge=greenAcross>0.?ns.y:ns.x;}
bool greenWalk=((vL==5||vL==6)&&inset<7.)||((vL==7||vL==8)&&inset<verge);
if(greenWalk){isGrass=false;isWalk=true;}
// The mesh cuts curves into straight pieces; the signed distance to the paving edge (worker, 0.5 m grid) does not. Within a metre of the edge it alone says what is paving and what
// is lawn, so both sides use one full material each and meet on one clean line.
float eD=9.;bool pit=ty.b>.99&&(vL==7||vL==8);   // a tree pit in paving (worker): the mesh is its outline
if(ty.b<=.99&&ti.g<.1&&!greenWalk&&(vL==4||vL==5||vL==6||vL==7||vL==8)){
  eD=texture(tE,tq).r*2.55-1.28;
  if(eD>.5&&isGrass){vL=5;eD=9.;}   // lawn deep inside paving: a crumb the worker took out
  else if(abs(eD)>.5)eD=9.;          // further in the mesh is right anyway
  else if(isGrass&&eD>0.)vL=5;else if(!isGrass&&eD<0.)vL=8;
  isGrass=vL==7||vL==8||vL==12;isWalk=vL==5||vL==4;
}
vec4 pp=uP[vL];
bool brick=!greenRoad&&!greenWalk&&sk>.9&&(roadish||vL==4||vL==5||vL==6);
bool conc=greenRoad||(sk>.2&&sk<.5&&roadish),gravRd=!greenRoad&&sk>.6&&sk<.9&&roadish;
// what a walk or plaza is made of: OSM surface through paths.json (40 asphalt, 85 concrete, 120 concrete plaza, 210 stone paving), else concrete for walks and plazas, asphalt for cycleways
bool hardW=(vL>=4&&vL<=6)&&!brick,asphW=hardW&&!greenWalk&&(vL==4?sk<.3:(sk>.12&&sk<.2)),stoneW=hardW&&!greenWalk&&!asphW&&sk>.78,plazaW=hardW&&!greenWalk&&!asphW&&(vL==6||sk>.42),concW=hardW&&!asphW&&!stoneW;
if(vL==4&&!asphW)pp=uP[5];if(asphW)pp=uP[4];
float sl=brick?11.:conc?2.:gravRd?8.:pp.x,sc=brick?.5:conc?.3:gravRd?.5:pp.y;
// local frame along the road/path from the double-angle field (world axes where the data has no direction)
float conf=step(.12,td.b);vec2 dv=td.rg;float th=.5*atan(dv.y,dv.x);
// snap the orientation (cardinal within 8 degrees, else 6 degree steps) so slab joints stay straight; a raw field drifts a few degrees, which is metres of phase
float dg=th*57.29578;float cd=dg-90.*floor(dg/90.+.5);dg=abs(cd)<8.?dg-cd:floor(dg/6.+.5)*6.;th=dg*.0174533;
vec2 nA=conf>.5?vec2(cos(th),sin(th)):vec2(1.,0.),tA2=vec2(-nA.y,nA.x);
vec2 vL0=vW-uTO-128.;float along=dot(vL0,tA2),across=dot(vL0,nA);   // phase measured from the tile centre, not from the world origin
float alongW=dot(vW,tA2),acrossW=dot(vW,nA);                       // world phase: same on both sides of a tile border when the axes agree
float fSeam=1.,fSeed=0.;bool fGrid=false;   // paving: the frame of its walk or plaza (worker: frames())
if(hardW&&!greenWalk){
  vec2 fp=clamp(vW-uTO,vec2(0.),vec2(255.99));ivec2 fi=ivec2(fp);vec4 f0=texelFetch(tF,fi,0);int fn=int(f0.r*255.+.5)*256+int(f0.g*255.+.5);
  ivec2 fr=ivec2((fn&127)*2,256+(fn>>7));vec4 f1=texelFetch(tF,fr,0),f2=texelFetch(tF,fr+ivec2(1,0),0);
  float fa=(f1.r*65280.+f1.g*255.)*(3.14159265/65535.);tA2=vec2(cos(fa),sin(fa));nA=vec2(-tA2.y,tA2.x);
  vec2 fq=vW-uTO;along=mod(dot(fq,tA2)+(f1.b*65280.+f1.a*255.)*(273.6/65535.),273.6);across=mod(dot(fq,nA)+(f2.r*65280.+f2.g*255.)*(273.6/65535.)+136.8,273.6)-136.8;
  fSeed=floor(f2.b*255.+.5);fGrid=fSeed>127.5;if(fGrid)across=mod(across,273.6);
  fSeam=smoothstep(.02,.24,texture(tE,tq).g);
}
vec2 uv=vW*sc;vec4 n1=nzs(vW,.045),n2=nzs(vW,.31);float big=n1.r,mid=n2.r;
vec3 c=vec3(.2);float lum=.28;float rgh=1.,oil=0.,leaf=ti.a,leafAmt=0.,shoul=0.;gN=vec3(0.,0.,1.);gA=vec3(1.,.95,0.);
float gut=1.-smoothstep(.62,.92,ti.g);      // the strip next to a kerb
float drain=0.,mud=0.;
if(!isGrass&&!greenWalk&&!greenRoad){
  vec3 a=textureGrad(tC,vec3(uv,sl),gdx*sc,gdy*sc).rgb;float k=smoothstep(.35,.65,n2.g);
  c=a;if(k>0.&&!concW)c=mix(a,textureGrad(tC,vec3(uv.yx*.37+.31,sl),gdx*sc*.37,gdy*sc*.37).rgb,k*.55);   // on concrete the photo is only a faint grain
  lum=dot(c,vec3(.3,.59,.11));
  c=mix(c,vec3(lum),pp.z)*uQ[vL].rgb;
  gA=textureGrad(tA,vec3(uv,sl),gdx*sc,gdy*sc).rgb;
  if(pf<.07)gN=mix(textureGrad(tN,vec3(uv,sl),gdx*sc,gdy*sc).xyz*2.-1.,vec3(0.,0.,1.),smoothstep(.035,.07,pf));   // grains of a centimetre: farther off they are flat
}
if(isLow&&brick){c=c*vec3(1.55,.92,.76);c*=mix(.62,1.12,smoothstep(.3,.7,n1.g))*(.85+.3*h21(floor(vW*5.)*.37));c=mix(c,vec3(.07,.065,.05),smoothstep(.55,.8,n2.b)*.35);c=mix(c,vec3(.05,.04,.03),gut*.4);rgh=.95;leafAmt+=gut*.5;}
else if(isLow){
  vec4 n3=nzs(vW,1.9),n4=nzs(vW,.9),n5=nzs(vW+n2.gb*3.,4.7);
  float D=greenRoad?max(0.,greenHalf-abs(greenAcross)):tx.r*15.94,Hh=greenRoad?greenHalf:tx.g*15.94,fdC=1.-smoothstep(.05,.2,pf);
  float age=smoothstep(.2,.8,nz(vW*.0065+7.).r*.65+nz(vW*.019+1.).g*.35);   // street by street: fresh and dark, or sun-faded and grey
  if(gravRd){
    c*=vec3(.95,.86,.7)*mix(.55,.8,n1.g);c=mix(c,c*.6,smoothstep(.5,.8,n2.b)*.5);rgh=.97;leafAmt+=.2;
    float nl=max(1.,floor(2.*Hh/3.+.5)),lw=max(2.*Hh/nl,.5),s=(fract(D/lw)-.5)*lw;float rut=exp(-((abs(s)-.8)/.3)*((abs(s)-.8)/.3));c*=1.-.28*rut*step(.01,Hh);
    c=mix(c,vec3(.03,.06,.015)*(.7+.6*n3.r),smoothstep(.62,.8,n4.g)*(1.-rut)*.5*smoothstep(1.2,.5,abs(D-Hh)+.0));   // a strip of weeds in the middle
  } else {
    if(greenRoad){
      // Concrete street: 4.57 m panels, a joint every 3.6 m from the centre line and along the 0.61 m gutter pan.
      // Everything here stays quiet: panels differ by a few percent, repairs are rare, stains are wide and soft.
      float run=vW.x/4.57, cross=abs(greenAcross), aaj=pf*.55, ax=length(vec2(gdx.x,gdy.x))*.6, az=length(vec2(gdx.y,gdy.y))*.6;   // ax, az: pixel width along and across the street, so far joints stay thin
      vec2 slab=vec2(floor(run),floor(greenAcross/3.6));
      float wob=(n4.r-.5)*.012;
      float transverse=abs(fract(run+.5)-.5)*4.57+wob, longitudinal=min(cross,abs(cross-3.6))+wob;
      float panJ=abs(D-.61), fine=1.-smoothstep(.006,.03,pf);
      float lj=min(longitudinal,panJ),jd=min(transverse,lj);
      float joint=max((1.-smoothstep(.004,.010+ax,transverse))*min(1.,.012/max(ax,.001)),(1.-smoothstep(.004,.010+az,lj))*min(1.,.012/max(az,.001)));
      float sealed=step(.62,h21(vec2(slab.x,7.)))*(1.-smoothstep(.013,.022+ax,transverse+.012*(n5.g-.5)))*min(1.,.03/max(ax,.001));  // some cross joints carry a wide black seal
      float seed=h21(slab*vec2(1.73,3.71)+23.), renewed=step(.9,h21(slab+51.));
      c=mix(vec3(.300,.292,.274),vec3(.352,.342,.318),renewed)*(.93+.13*h21(slab+2.));
      c*=mix(vec3(1.),vec3(1.025,1.,.96),h21(slab+91.));
      c*=.945+.08*n1.g+.03*n3.g;                                              // cloudy weathering
      float grit=nzs(vW,17.).g-.5, sand=h21(floor(vW*120.));
      c*=1.+fine*(.17*grit+.13*(sand-.5)+.03*(n5.b-.5));                      // worn surface, stones showing
      // tyres: two soft darker bands a lane, the oil line between them
      float t1=(cross-.98)/.34,t2=(cross-2.5)/.34,oil1=(cross-1.75)/.3;
      float track=exp(-t1*t1)+exp(-t2*t2), away=1.-smoothstep(2.9,3.4,cross);
      c*=1.-away*(.125*track*(.5+.7*n1.b)+.10*exp(-oil1*oil1)*(.3+n4.g));
      float drip=smoothstep(.7,.82,n5.r*.6+n4.b*.4)*exp(-oil1*oil1*.35)*away;c*=1.-.15*drip*(1.-smoothstep(.02,.08,pf));
      // a crack across one panel in seven, filled with tar
      float ck=abs(nz(vec2(vW.x*.031+slab.y*.37,vW.y*.055)+(n2.rg-.5)*.05).r-.5);
      float crack=smoothstep(.0016+pf*.012,.0006,ck)*step(.86,h21(slab+64.))*(1.-smoothstep(.02,.09,pf));
      // square cut repairs along a cross joint, paler or darker than the panel
      vec2 cut=vec2(.55+.9*h21(slab+37.),.5+.75*h21(slab+14.)),rp=vec2(abs(fract(run+.5)-.5)*4.57,abs(fract(greenAcross/3.6)-(.3+.4*h21(slab+8.)))*3.6)-cut;
      float rd=max(rp.x,rp.y),repaired=step(.9,seed)*(1.-smoothstep(-aaj,aaj+.004,rd)),rim=step(.9,seed)*(1.-smoothstep(.006,.016+aaj,abs(rd)))*min(1.,.02/max(aaj,.001));
      c=mix(c,(seed>.955?vec3(.185,.181,.174):vec3(.385,.374,.348))*(.9+.2*n3.g+.2*grit*fine),repaired*.8);
      c=mix(c,vec3(.075,.073,.07),max(max(joint*.62,sealed*.8),max(crack*.7,rim*.6)));
      // the gutter pan is a little paler, with silt against the kerb
      c*=1.+.05*(1.-smoothstep(.58,.61,D));
      c=mix(c,vec3(.10,.088,.07)*(.7+.6*n3.b),(1.-smoothstep(.0,.26,D))*(.2+.4*n3.g)*step(.001,greenHalf));
      // manhole lids off the wheel tracks and slotted inlets in the gutter
      float mk=floor(vW.x/41.),mu=h21(vec2(mk,5.));
      vec2 md=vec2(vW.x-(mk+.2+.6*mu)*41.,greenAcross-(h21(vec2(mk,9.))>.5?1.78:-1.78));float mr=length(md);
      if(mr<.62){
        float lid=1.-smoothstep(.335-aaj*.5,.345+aaj,mr),frame=1.-smoothstep(.012,.022+aaj,abs(mr-.36)),collar=1.-smoothstep(.55-aaj,.56+aaj,mr);
        vec2 mc2=abs(fract(md/.075)-.5);float knob=smoothstep(.36,.24,max(mc2.x,mc2.y))*(1.-smoothstep(.008,.03,pf));
        c=mix(c,c*.86,collar);c=mix(c,vec3(.085,.078,.072)*(.75+.7*knob),lid);c=mix(c,vec3(.035),frame*.8);
      }
      if(D<.62){
        float ik=floor(vW.x/47.)+(greenAcross>0.?.5:0.);vec2 iq=vec2(vW.x-(floor(vW.x/47.)+.25+.5*h21(vec2(ik,3.)))*47.,D-.3);
        float g0=max(abs(iq.x)-.44,abs(iq.y)-.21),ig=1.-smoothstep(-aaj,aaj+.004,g0);
        float slot=smoothstep(.3,.42,abs(fract(iq.x/.062)-.5))*step(abs(abs(iq.y)-.1),.085);slot=mix(.4,slot,1.-smoothstep(.01,.04,pf));
        c=mix(c,mix(vec3(.012),vec3(.10,.092,.085),slot),ig);
      }
      lum=.31;gN=vec3((n5.rg-.5)*.07+grit*fine*.06,1.);gA=vec3(1.,.94,0.);rgh=.9;
      drain=max(1.-smoothstep(.07,.46,D),max(.3*(1.-smoothstep(.02,.1,jd)),.7*away*min(1.,track)));
    } else if(conc){
      // concrete street: 4.6 m panels, sealed joints, each panel a little different, tracks stained along the lanes
      c*=vec3(1.06,1.03,.97)*1.25;
      float ja=alongW/4.57;vec2 pc2=vec2(floor(ja),floor(acrossW/3.7));
      c*=.8+.32*h21(pc2+2.);c=mix(c,c*vec3(.84,.82,.78),smoothstep(.7,.92,h21(pc2+7.))*.8);c*=.93+.14*n3.g;
      float jt=abs(fract(ja)-.5),lj=abs(fract(acrossW/3.7)-.5);
      c*=1.-.62*smoothstep(.5-(.012+pf)/4.57,.5-.0006,jt)*(1.-smoothstep(.15,.5,pf));c*=1.-.4*smoothstep(.5-(.008+pf)/3.7,.5,lj)*(1.-smoothstep(.15,.5,pf));
      float hc=smoothstep(.012,.0,abs(nzs(vW+n2.rg,3.1).r-.5))*step(.82,h21(pc2+4.))*fdC;c*=1.-.45*hc;
      rgh=.88;
    } else {
      c*=mix(.8,2.05,age)*mix(.78,1.12,smoothstep(.28,.72,n1.g));          // dark fresh asphalt to pale faded grey
      c*=mix(vec3(1.,1.,1.),vec3(1.02,1.,.96),age);
      // repairs: rounded patches in the road frame, soft edge, a thin sealed seam round them
      vec2 pq=vec2(alongW/15.,acrossW/5.);vec2 pc=floor(pq),pfr=fract(pq)-.5;float ph=h21(pc+3.1);
      if(ph>.8){
        vec2 hs=vec2(.12+.27*h21(pc+1.7),.18+.22*h21(pc+8.3)),off=(vec2(h21(pc+4.4),h21(pc+6.1))-.5)*.3;
        vec2 dd=(abs(pfr-off)-hs)*vec2(15.,5.);float sd=length(max(dd,0.))+min(max(dd.x,dd.y),0.)+(n3.r-.5)*.55;
        float inP=1.-smoothstep(-.06,.16,sd);c=mix(c,c*mix(.55,.78,age),inP);c*=1.-.16*smoothstep(.05,.0,abs(sd-.02))*fdC;
      }
      float cr=nzs(vW+(n2.gb-.5)*1.4,1.9).b;c*=1.-.4*smoothstep(.02,.0,abs(cr-.5))*smoothstep(.4,.6,n1.b)*fdC;
      c*=1.-.3*smoothstep(.02,.0,abs(n5.a-.5))*smoothstep(.62,.75,n1.a)*fdC*(.5+age);                  // alligator cracking in bad spots
      float tl=abs(nzs(vec2(along*.045,across*.55)/.9+(n2.rg-.5)*.6,.9).r-.5);float tar=smoothstep(.012,.003,tl)*step(.35,mid+.3*big)*fdC;c=mix(c,vec3(.02),tar*.5);rgh-=.4*tar;  // sealed seams along the lane
      rgh=.92;
    }
    // worn wheel tracks and the oil line between them, lane by lane
    float nl=max(1.,floor(2.*Hh/3.1+.5)),lw=max(2.*Hh/nl,.5),s=(fract(D/lw)-.5)*lw;
    float lane=greenRoad?0.:step(.01,Hh)*(1.-smoothstep(5.6,7.,Hh))*smoothstep(.6,1.4,D)*(vL<=1?1.:0.);
    float trk=exp(-((abs(s)-.78)/.27)*((abs(s)-.78)/.27))*lane*(.45+.55*smoothstep(.2,.65,n1.b+.25*age));
    float ctr=exp(-(s/.15)*(s/.15))*lane;
    c=mix(c,c*(conc?vec3(.9,.89,.86):vec3(.8,.8,.82)),trk*(conc?.5:(1.-age)*.65));c=mix(c,c*1.2,trk*age*(conc?0.:.5));
    float o1=ctr*smoothstep(.45,.75,n4.g+.15*n3.b)*.85;c*=1.-.5*o1;oil=max(oil,o1);
    if(vL==2){float o2=smoothstep(.62,.8,n3.g)*.5;c*=1.-.35*o2;}   // N15: parking-lot stains darken only; as glossy 'oil' they mirrored the sky in pale blotches on the noise lattice
    if(!rural&&!greenRoad){
      // concrete gutter pan along the kerb with a sealed joint, silt at the foot, storm drain grates, manhole covers
      float pan=1.-smoothstep(.36,.46,D);c=mix(c,vec3(.165,.157,.14)*(.85+.3*n3.b)*mix(.8,1.1,age),pan*.8);c*=1.-.45*smoothstep(.04+pf,0.,abs(D-.44))*(1.-smoothstep(.15,.5,pf));
      c=mix(c,vec3(.045,.04,.034)*(.7+.6*n3.b),(1.-smoothstep(.0,.14,D))*.5*step(.001,Hh)*(.4+.6*n3.g));
      leafAmt+=gut*.9*(.4+.6*n4.b);rgh+=gut*.2;
      if(D<.8&&Hh>.5&&length(vec2(texture(tX,tq+vec2(.002,0.)).r-texture(tX,tq-vec2(.002,0.)).r,texture(tX,tq+vec2(0.,.002)).r-texture(tX,tq-vec2(0.,.002)).r))*15.57>.8){/* only where the kerb is near and straight: at a flared corner the grate grew into a black triangle */float la=alongW/43.,cid=floor(la),hd=h21(vec2(cid,floor(acrossW/11.))+11.);if(hd>.55){float u=(fract(la)-.5)*43.;vec2 dq=vec2(u,D-.28);float gr=step(abs(dq.x),.5)*step(abs(dq.y),.2);float bars=.4+.6*step(.5,fract(u*8.));c=mix(c,vec3(.028,.026,.024)*bars,gr*.92);}}
    }
    if(Hh>1.&&!greenRoad){vec2 mcell=floor(vW/16.);if(h21(mcell+7.7)>.62){vec2 mp=(mcell+.2+.6*vec2(h21(mcell+1.1),h21(mcell+2.3)))*16.;float md=length(vW-mp);
      float mh=1.-smoothstep(.36,.4,md),ring=smoothstep(.43,.4,md)*smoothstep(.34,.38,md);c=mix(c,vec3(.04,.034,.03)*(.6+.8*h21(floor(vW*26.))),mh*.95*step(1.1,D));c*=1.-.45*ring*step(1.1,D);}}
  }
}
if(hardW&&!greenWalk){
  vec4 n3=nzs(vW,1.9);float fine=1.-smoothstep(.04,.14,pf);
  float ge=smoothstep(.42,.9,1.-ti.r)*smoothstep(.35,.7,n3.g*.6+n2.b*.4);      // silt and turf creeping in, in patches, where the lawn meets the paving
  if(concW){
    // broom-finished concrete, light and even: the photo only gives grain. Saw cuts follow the path (every 1.52 m across it); a plaza has one square pattern along its long side
    vec3 g=vec3(.325,.312,.286);float grain=clamp(lum/(.173*1.03),.4,2.2)-1.;
    float ja=along/(fGrid?1.8:1.52),jc=across/1.8,ka=pf/1.52;vec2 id=vec2(floor(ja),fGrid?floor(jc):fSeed);
    float jw=.0035+ka*.7,fj=abs(fract(ja)-.5);float joint=smoothstep(.5-jw*1.6,.5-jw*.3,fj)*min(1.,.006/max(ka,.006)*1.4+.35);
    if(fGrid){float fc=abs(fract(jc)-.5);joint=max(joint,smoothstep(.5-jw*1.6,.5-jw*.3,fc)*min(1.,.006/max(ka,.006)*1.4+.35));}
    joint*=(1.-smoothstep(.12,.45,ka))*fSeam;   // where two walks meet there is a plain pour: no joint and no tone of either
    float tone=mix(.5,h21(id+3.),fSeam);
    // poured in runs of about nine slabs: some are old and grey-brown, some were renewed and are paler. Neighbouring slabs differ a little on top of that
    float run=mix(.5,fGrid?h21(floor(id/vec2(4.,3.))+17.):h21(vec2(floor((id.x+floor(4.*h21(vec2(id.y,2.))))/9.),id.y)+17.),fSeam),old=smoothstep(.1,1.,run*.45+n1.b*.55);
    g*=mix(vec3(1.05,1.05,1.055),vec3(.88,.865,.83),old);c=g*(1.+grain*(.13+.09*old))*(.94+.12*tone)*(.94+.12*n2.g);
    c=mix(c,c*vec3(.86,.84,.8),smoothstep(.85,.97,h21(id+7.))*.5*fSeam);                    // an older or damper slab now and then
    c*=1.-.09*smoothstep(.55,.8,n1.g);c*=1.-.5*joint;
    float cs=step(.94,h21(id+9.))*fSeam;if(cs>.5)c*=1.-.4*smoothstep(.012,.0,abs(nzs(vW+n2.rg,3.1).r-.5))*fine;  // a hairline crack in one slab of sixteen
    gN.xy*=.35;rgh=.92;gA.r=mix(1.,gA.r,.4);
  } else if(stoneW){
    // stone paving, 60 x 60 cm, along the plaza
    vec2 q=vec2(along,across)/.6,pid=floor(q),pf2=fract(q)-.5;vec2 ed=(.5-abs(pf2))*.6;float hh=h21(pid);float joint=1.-smoothstep(.005,.005+max(pf*1.3,.002),min(ed.x,ed.y));
    vec3 base=vec3(.3,.285,.26)*(.86+.28*hh)*(.9+.2*n3.g);c=mix(mix(base,vec3(.1,.095,.085),.8*joint),base*.95,smoothstep(.13,.3,pf));gN.xy*=.3;rgh=.85;
  } else if(asphW){
    // a paved asphalt trail: even fine grain, greyed by the sun, a sealed crack here and there
    c=vec3(.125,.123,.118)*(1.+(clamp(lum/.1,.3,2.4)-1.)*.35)*(.88+.24*n2.g)*mix(.85,1.15,smoothstep(.3,.7,n1.g));
    vec4 n6=nzs(vW+n2.gb,2.3);c*=1.-.35*smoothstep(.012,.0,abs(n6.r-.5))*step(.5,n1.b)*fine;gN.xy*=.6;rgh=.93;
  }
  c=mix(c,c*vec3(.7,.63,.5)+vec3(.006,.006,.002),ge*.6);
  leafAmt+=.12+ge*.4;
}
if(greenWalk){
  // Measured from the kerb, so joints run with the street. Facts from the notes (part D) and three Commons photographs (2007 to 2015):
  // a buff strip at the kerb, then broad slabs of a darker tan where people walk, pale cross bands, thin joints.
  bool shops=vW.x>=${greenJunctions.Fourth[0]};
  bool checker=greenAcross>0.&&vW.x>${greenJunctions.Fifth[0]}&&vW.x<${greenJunctions.Sixth[0]};
  float aa=max(.0012,pf*.5),near=1.-smoothstep(.005,.028,pf),strip=shops?1.72:.87,y=inset-strip;
  vec4 n3=nzs(vW,1.9),n9=nzs(vW,9.);
  float sx=vW.x/1.524;vec2 id=vec2(floor(sx),y<0.?-1.:floor(y/1.524)),e;
  e.x=abs(fract(sx+.5)-.5)*1.524;e.y=y<0.?-y:min(abs(fract(y/1.524+.5)-.5)*1.524,y);
  float bx=mod(vW.x,12.192);bool band=shops&&!checker&&y>=0.&&bx<.42;
  if(band){id.x=-id.x;e.x=min(bx,.42-bx);}else if(shops&&!checker&&y>=0.)e.x=min(e.x,abs(bx-.42));
  float axw=max(.0012,length(vec2(gdx.x,gdy.x))*.6),azw=max(.0012,length(vec2(gdx.y,gdy.y))*.6),line=min(e.x,e.y),k1=h21(id+3.),k2=h21(id+41.);
  vec3 buff=vec3(.418,.372,.303),tan2=vec3(.345,.300,.249),grey=vec3(.213,.207,.199);
  vec3 slab=!shops||y<0.||band?buff:checker?(mod(id.x+id.y,2.)<1.?grey:buff*.97):tan2;
  c=slab*(.92+.15*k1)*mix(vec3(1.03,1.,.955),vec3(.975,1.,1.035),k2);
  c*=.91+.10*n1.g+.09*n3.g;                                                   // weathering, wider than a slab
  float walkers=shops&&y>0.?smoothstep(.2,.9,n2.g)*.07:0.;c*=1.-walkers;
  float broom=nzs(vec2(vW.x*9.,vW.y*.35),1.7).g-.5;                            // broom strokes across the walk
  c*=1.+near*(.15*broom+.16*(n9.r-.5)+.09*(h21(floor(vW*140.))-.5));
  c*=1.+.045*near*(smoothstep(.052,.044,line)-smoothstep(.02,.012,line));      // smooth trowelled margin
  // spots of old gum and a few spills where people stand
  vec2 gc=floor(vW/.31),gp=(gc+.15+.7*vec2(h21(gc+2.),h21(gc+6.)))*.31;float gr=.008+.010*h21(gc+8.);
  c*=1.-.36*step(shops?.72:.9,h21(gc+12.))*(1.-smoothstep(gr-aa,gr+aa+.002,length(vW-gp)))*(1.-smoothstep(.006,.02,pf));
  c*=1.-.17*smoothstep(.66,.8,n3.b*.55+n2.b*.45);
  float hair=smoothstep(.010+pf*.4,.002,abs(nz(vW*.085+k1*3.+(n3.rg-.5)*.025).g-.5))*step(.93,k2)*near;c*=1.-.4*hair;
  float seam=max((1.-smoothstep(.0025,.006+axw,e.x))*min(1.,.0075/axw),(1.-smoothstep(.0025,.006+azw,e.y))*min(1.,.0075/azw));
  c=mix(c,vec3(.105,.094,.079),seam*.72);
  c*=1.-.16*(1.-smoothstep(.0,.035,line))*n9.g*near;
  gN=vec3((n9.rg-.5)*.10*near,1.);gN.y+=broom*.10*near;
  drain=.34*(1.-smoothstep(.01,.09,line));
  leafAmt=.02+.10*(1.-smoothstep(.17,.6,inset));
  float pad=0.,corner=0.;vec2 pq=vec2(0.);
  for(int i=0;i<uGreenCornerCount;i++){
    vec3 a=uGreenCorners[i];vec2 d0=vW-a.xy,d=abs(d0);
    if(max(d.x,d.y)>abs(a.z))continue;
    if(a.x>${greenJunctions.Fourth[0]}-16.&&a.x<${greenJunctions.Sixth[0]}+13.)corner=1.;
    // Positive radius for ramps facing across Green. Negative for side streets.
    vec2 halfPad=a.z>0.?vec2(.915,.305):vec2(.305,.915);
    float pe=max(d.x-halfPad.x,d.y-halfPad.y),pk=1.-smoothstep(-aa,aa,pe);
    if(pk>pad){pad=pk;pq=(d0+halfPad)/.61;}
  }
  bool bandB=vW.x<${greenJunctions.Fourth[0]}&&inset<.87;
  if(bandB||corner>.5){
    // clay pavers in running bond, 22 x 10 cm, sand joints; no two alike: brown reds, a few plum and a few sandy ones
    bool soldier=corner<.5&&inset>.77;
    vec2 bs=soldier?vec2(.103,.22):vec2(.22,.103),bu=vec2(vW.x,soldier?inset-.77+.06:inset)/bs;
    if(!soldier)bu.x+=.5*mod(floor(bu.y),2.);
    vec2 bi=floor(bu),bf=fract(bu)-.5,bd=(.5-abs(bf))*bs;float bm=min(bd.x,bd.y),h1=h21(bi+vec2(.37,5.1)),h2=h21(bi*1.7+19.);
    float far=smoothstep(.018,.06,pf),grout=max((1.-smoothstep(.0025,.006+axw,bd.x))*min(1.,.008/axw),(1.-smoothstep(.0025,.006+azw,bd.y))*min(1.,.008/azw));
    vec3 clay=mix(vec3(.176,.089,.068),vec3(.226,.112,.082),h1);clay=mix(clay,vec3(.128,.074,.063),step(.9,h2)*.8);clay=mix(clay,vec3(.248,.146,.108),step(h2,.08)*.8);
    clay=mix(clay,vec3(.192,.097,.073),far*.75);
    if(soldier)clay=mix(clay,vec3(.070,.056,.050)*(.85+.4*h1),.86);
    clay*=(.90+.12*n3.g+.10*n1.g)*(1.+near*(.30*(n9.g-.5)+.12*(broom)));
    clay*=1.-.22*near*(1.-smoothstep(.004,.016,bm));                          // worn, shaded arris
    c=mix(clay,vec3(.118,.100,.078)*(.8+.5*n9.b),grout*.8);
    c=mix(c,vec3(.05,.062,.026),near*grout*smoothstep(.6,.8,n2.b)*.6);        // moss in damp joints
    float bev=(1.-smoothstep(.003,.012,bm))*near;vec2 bn=bd.x<bd.y?vec2(sign(bf.x),0.):vec2(0.,sign(bf.y)*(greenAcross>0.?1.:-1.));
    gN=vec3(vec2(bn.x,-bn.y)*bev*.42+(vec2(h1,h2)-.5)*.07*near+(n9.rg-.5)*.14*near,1.);   // chamfered edges, each brick a little out of level
    rgh=.93;drain=.55*(1.-smoothstep(.004,.03,bm));
  }
  if(pad>0.){
    // cast detectable-warning plates, 61 cm square: truncated domes on a 6 cm grid, a rim, bolt heads
    vec2 pf1=fract(pq),pm=min(pf1,1.-pf1)*.61;float rim=min(pm.x,pm.y);
    vec2 dv1=(fract(pq*10.)-.5)*.061;float dr=length(dv1),vis=1.-smoothstep(.007,.024,pf);
    float dome=1.-smoothstep(.0085,.0125+aa,dr),flank=dome*smoothstep(.004,.010,dr);
    vec3 iron1=vec3(.172,.056,.042)*(.84+.22*n3.g+.16*n9.g);
    vec3 pc3=iron1*mix(1.02,.80,vis);pc3=mix(pc3,mix(iron1*1.5,vec3(.30,.16,.13),n9.b*.5),dome*vis);
    pc3*=1.-.5*vis*(1.-smoothstep(.012,.021,dr))*(1.-dome);                      // the dark ring at the foot of a dome
    pc3=mix(pc3,vec3(.055,.03,.026),(1.-smoothstep(.003,.008+aa,rim))*min(1.,.012/aa));
    pc3=mix(pc3,vec3(.25,.22,.19),.22*smoothstep(.5,.8,n2.b));                  // tracked-in dust
    c=mix(c,pc3,pad);
    vec2 dn=dv1/max(dr,.001);gN=mix(gN,vec3(vec2(dn.x,-dn.y)*flank*vis*.9,1.),pad);rgh=mix(rgh,.72,pad);drain*=1.-pad*.6;
  }
  if(inset<.172){c=vec3(.33,.316,.29)*(.86+.2*n3.r);gN=vec3(0.,0.,1.);}   // under the kerb stone
  lum=dot(c,vec3(.3,.59,.11));
  // beyond the streetscape (side streets, yards) the tone runs out into the town's ordinary concrete
  c=mix(c,vec3(.318,.304,.276)*(.92+.14*k1)*(1.-.45*seam),corner>.5?0.:smoothstep(4.6,6.8,inset)*(shops&&!checker?.0:1.)*(checker?0.:1.));
}
if(brick&&!isLow){c=c*vec3(1.7,.95,.78);c*=.85+.3*h21(floor(vW*5.)*.37);rgh=.92;leafAmt+=.2;}
if(greenRoad&&uGreenPaintCount>0){
  float coverage=0.,tips=0.;
  for(int i=0;i<uGreenPaintCount;i++){
    vec4 p=uGreenPaint[i];
    float edge=min(min(vW.x-p.x,p.y-vW.x),min(greenAcross-p.z,p.w-greenAcross));
    if(edge<=0.)continue;
    float aa=max(.012,pf*.55);
    if(i>=uDashStart){
      float block=abs(mod(vW.x-p.x,1.3)-.65);
      edge=min(edge,.45-block);
      tips=max(tips,smoothstep(0.,aa,edge)*smoothstep(.30,.32+aa,block));
    }
    coverage=max(coverage,smoothstep(0.,aa,edge));
  }
  float wear=.6+.31*smoothstep(.18,.77,n2.g);
  c=mix(c,vec3(.052,.28,.147)*(.86+.2*n1.g),coverage*wear);c=mix(c,vec3(.88,.88,.84),tips*wear);
}
if(isGrass){
  // an early-October mown lawn: slow tone changes (lawn()), blade strokes and clover from a repeating detail texture that blurs to its average with distance,
  // bare earth round trunks and beside walks, mulch against walls, gravel verge on country roads
  vec4 n3=nzs(vW,3.1),n4=nzs(vW,.35);
  vec3 gcol=lawn(vW);
  vec4 L1=textureGrad(tLw,vW*.5,gdx*.5,gdy*.5),L2=L1;if(pf<.16)L2=mix(textureGrad(tLw,vec2(-vW.y,vW.x)*.37+.21,vec2(-gdx.y,gdx.x)*.37,vec2(-gdy.y,gdy.x)*.37),L1,smoothstep(.08,.16,pf));   // farther off both are the same average
  float lb=(L1.r+L2.r)*.5;
  gcol*=(1.+1.35*(lb-.5))*(.82+.36*(L1.b+L2.b)*.5);
  gcol=mix(gcol,gcol*vec3(1.18,1.08,.7),clamp(((L1.g+L2.g)*.5-.5)*1.2,0.,1.));
  { // near the camera: a second, finer layer of blades, then clumps and wear a hand to a pace wide. Gone by 24 m; the textures mip down, so nothing crawls.
    float nr=1.-smoothstep(13.,24.,length(vec3(vW.x,vWy,vW.y)-cameraPosition));
    if(nr>0.){mat2 R=mat2(.8,.6,-.6,.8);vec4 L3=textureGrad(tLw,R*vW*.83+.37,R*gdx*.83,R*gdy*.83),m1=nzs(vW,5.),m2=nzs(vW+31.,1.4);
      gcol*=1.+nr*((L3.r-.47)*1.1+(L3.b-.5)*.35+(m1.g-.5)*.62+(m2.r-.5)*.45);
      gcol=mix(gcol,gcol*vec3(1.28,1.08,.7),nr*smoothstep(.55,.82,m2.b)*.6);
      leafAmt+=.11*nr*smoothstep(.45,.75,m2.g);}
  }
  if(vL==7)gcol=mix(gcol,gcol*vec3(1.22,1.08,.8),smoothstep(.55,.85,n4.b)*.45);                 // unmapped ground is cut less often
  float cm0=cloverMask(vW),clv=L1.a*cm0;gcol=mix(gcol,vec3(.03,.075,.022)*(.8+.6*lb),clv*.85+cm0*.12);       // clover patches
  float dd=step(.9985,h21(floor(vW*22.)+9.))*step(length(fract(vW*22.)-.5),.34)*(1.-smoothstep(.02,.05,pf));gcol=mix(gcol,vec3(.6,.42,.02),dd*.8);  // the odd dandelion
  float lip=smoothstep(.45,.66,ti.r)*(.3+.7*n3.g);gcol=mix(gcol,vec3(.1,.075,.045)*(.7+.6*n3.r),clamp(lip,0.,1.)*.35);
  float wv=tx.b,core=smoothstep(.85,1.,wv),wr=clamp(core*.95+(1.-core)*smoothstep(.12,.5,wv)*smoothstep(.56,.74,n2.g*.7+.4*n3.r)*.8,0.,1.);wr*=smoothstep(.04,.3,wr);
  if(wr>.02){vec3 sc2=textureGrad(tC,vec3(vW*.4,7.),gdx*.4,gdy*.4).rgb;sc2=mix(vec3(dot(sc2,vec3(.3,.59,.11))),sc2,.55)*vec3(.98,.9,.76)*(.8+.5*lb);gcol=mix(gcol,sc2,wr*.85);rgh=.9;mud=wr;}   // dry prairie soil: grey-brown, not rust
  float mu=smoothstep(.42,.62,tx.a+(n3.g-.5)*.35);if(mu>.01){gcol=mix(gcol,vec3(.05,.03,.017)*(.6+.9*lb)*(.8+.4*n3.b),mu);}
  if(rural&&ti.g>.16){shoul=smoothstep(.18,.32,ti.g)*(.75+.5*n3.g);vec3 gv=textureGrad(tC,vec3(vW*.5,8.),gdx*.5,gdy*.5).rgb*vec3(.8,.74,.62)*.62;gcol=mix(gcol,gv,clamp(shoul,0.,1.)*.9);}
  if(pit){vec4 b1=nzs(vW,8.),b2=nzs(vW+3.,2.3);float tn=floor(b2.b*5.)*1.257;vec2 bq=mat2(cos(tn),-sin(tn),sin(tn),cos(tn))*(vW+(b2.rg-.5)*.12)/vec2(.052,.015);float st=mix(.5,h21(floor(bq)),1.-smoothstep(.008,.026,pf));gcol=vec3(.088,.052,.034)*(.6+.9*st)*(.8+.4*b1.b);}   // shredded bark
  c=gcol;rgh=.95;gA=vec3(1.,.95,0.);leafAmt=leafAmt*.25+.015;   // leaves on the lawn are real ones (trees_litter); far off only a faint tint is left
}
if(vL==9){c=mix(c,c*vec3(1.3,.9,.5),smoothstep(.4,.7,big));leaf=max(leaf,.5);leafAmt+=.5;}
float land=floor(ty.a*255.+.5);
if(vL==10){
  float row=abs(fract(vW.x/.76)-.5)*2.;
  float footprint=max(abs(gdx.x),abs(gdy.x))/.76;
  float rw=mix(smoothstep(.25,.7,row),.5,smoothstep(.06,.25,footprint));
  vec3 albedo=fieldTone(land,ti.b,ty.b);
  c=albedo*(1.08-.16*rw)*(.91+.18*n2.b);
  gN=vec3(0.,0.,1.);gA=vec3(1.,.95,0.);rgh=.95;leafAmt=0.;
}
if(vL==15){vec4 n3=nzs(vW,1.9);c=mix(c,vec3(.17,.135,.095)*(.75+.5*n3.g),.35+.3*smoothstep(.35,.7,n1.g*.6+n2.b*.4));float ge=smoothstep(.3,.75,1.-ti.g)*smoothstep(.55,.75,n2.r*.5+n3.g*.5);c=mix(c,vec3(.075,.08,.03)*(.7+.6*n3.r),ge*.5);rgh=.97;}   // building ground: crushed stone trodden into the soil, weeds in patches
if(vL==11){c*=.8+.4*n2.b;rgh=.55;leafAmt+=.3;}
if(vL==16){c*=.8+.4*n2.b;c=mix(c,c*vec3(1.2,.9,.6),smoothstep(.45,.7,mid)*.6);}
// fallen leaves: 10 to 14 cm leaves tumbled in piles; under crowns, in gutters and a thin scatter over the lawn. Far away they turn into an average tint so nothing shimmers.
leafAmt+=leaf*(isGrass?.10:greenWalk||greenRoad?.42:.8);
float la=clamp(leafAmt*(.55+.9*n2.a),0.,1.);
if(la>.03){
  float cov=0.,fa=smoothstep(.1,.3,pf*7.5);vec3 lcol=vec3(0.);
  if(fa<1.&&length(vec3(vW.x,vWy,vW.y)-cameraPosition)>10.){   // nearer they are real, farther only the tint is left
  vec2 q=vW*7.5,ci=floor(q);vec2 j=vec2(h21(ci+1.9),h21(ci+5.3))-.5;vec2 lf=fract(q)-.5-j*.5;float hh=h21(ci+3.7),lq=h21(ci+11.3);
  float an=h21(ci+6.1)*6.283,lsz=.72+.5*h21(ci+8.8);lf=mat2(cos(an),-sin(an),sin(an),cos(an))*lf/lsz;
  // a pointed blade with a toothed edge, a pale midrib and a stalk; one in three is lobed like a maple's
  float lu=clamp(lf.x/.34,-1.,1.),half_=.155*(1.-lu*lu)*(1.-.28*lu),laa=pf*7.5*.6+.012,lm;
  if(lq*7.-floor(lq*7.)>.66){float pa=atan(lf.y,lf.x);lm=1.-smoothstep(-laa,laa,length(lf)-(.17+.085*abs(cos(pa*2.5))+.02*cos(pa*15.)));}
  else lm=(1.-smoothstep(-laa,laa,abs(lf.y)-half_*(1.+.13*sin(lf.x*75.))))*step(abs(lf.x),.34);
  lm=max(lm,(1.-smoothstep(.008,.008+laa,abs(lf.y+.05*lf.x)))*step(-.46,lf.x)*step(lf.x,-.2)*.8);
  lcol=lq<.3?vec3(.24,.14,.02):lq<.6?vec3(.28,.2,.03):lq<.85?vec3(.17,.065,.015):vec3(.1,.055,.02);lcol*=.75+.5*h21(ci+.3);lcol=max(lcol,vec3(.085,.055,.026));   // L8: no black specks on the lawn
  if(!isGrass){lcol=lq<.34?vec3(.46,.29,.045):lq<.6?vec3(.40,.17,.035):lq<.84?vec3(.27,.145,.06):vec3(.31,.27,.075);lcol*=.72+.5*h21(ci+.3);}   // on paving: this week's yellow and orange leaves, not last year's
  lcol*=1.+.35*(1.-smoothstep(.008,.02,abs(lf.y)))*(1.-smoothstep(.01,.03,pf));
  cov=step(hh,la*.75)*lm*(1.-.5*smoothstep(.02,.07,pf));
  cov*=smoothstep(10.,14.,length(vec3(vW.x,vWy,vW.y)-cameraPosition));   // near the rider the leaves are real ones (flora)
  }
  c=mix(c,mix(lcol,vec3(.14,.09,.03),fa),max(cov*(1.-fa),fa*la*.22)*(isGrass?.7:.9));gLeafC=isGrass?0.:cov*(1.-fa);
}
bool inPit=false;
if((greenWalk||isGrass)&&inset<6.&&uGreenPitCount>0){
  for(int i=0;i<uGreenPitCount;i++){
    vec2 d0=vW-uGreenPits[i],d=abs(d0);float edge=max(d.x,d.y);
    if(edge>.78)continue;
    float aap=pf*.55+.002,vis=1.-smoothstep(.008,.026,pf),cutoff=1.-smoothstep(.76-aap,.76+aap,edge);
    vec4 m1=nzs(vW,8.),m2=nzs(vW+3.,2.3);
    // shredded bark: strands lying every way, each its own brown
    vec2 bw=vW+(m2.rg-.5)*.12;float turn=floor(m2.b*5.)*1.257;vec2 bq=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*bw/vec2(.052,.015);
    float strand=h21(floor(bq)),edgeS=smoothstep(.0,.22,.5-abs(fract(bq.y)-.5));
    vec3 soil=vec3(.112,.058,.036)*(.62+.95*mix(.5,strand*(.55+.45*edgeS),vis))*(.8+.4*m1.b);
    vec3 pc3;
    if(vW.x>=${greenJunctions.Fourth[0]}){
      // shop blocks: a flush cast grate gone rust brown, small square holes in panels, the trunk in a round opening
      vec2 gpn=(d0+.7)/.2,gcell=fract(gpn),gh=abs(fract(gcell*5.)-.5);
      float solid=step(.8,max(abs(gcell.x-.5),abs(gcell.y-.5))*2.);
      bool turned=mod(floor(gpn.x)+floor(gpn.y),2.)<1.;float bar=turned?gh.x:gh.y;
      float hole=(1.-solid)*smoothstep(.36,.26,turned?max(gh.x,gh.y*.8):max(gh.x*.8,gh.y));
      vec3 iron=vec3(.118,.073,.057)*(.72+.45*m1.g+.25*m2.r);
      pc3=mix(iron*mix(.86,1.,vis),vec3(.018,.013,.011),hole*vis);
      pc3=mix(pc3,iron*.45,(1.-smoothstep(.003,.007+aap,min(d.x,d.y)))*.7);                 // two halves and their bolts
      float eye=length(d0);pc3=mix(pc3,soil,1.-smoothstep(.27-aap,.27+aap,eye));
      pc3=mix(pc3,iron*1.25,(1.-smoothstep(.016,.022+aap,abs(eye-.29))));
      pc3=mix(pc3,vec3(.03,.026,.024),(1.-smoothstep(.004,.009+aap,abs(edge-.715)))*.9);
      gN=vec3((m1.rg-.5)*.2*vis,1.);rgh=.7;
    } else {
      // First to Fourth: an open bed of bark inside a concrete edging
      float rimP=smoothstep(.665-aap,.665+aap,edge);
      pc3=soil*mix(1.,.55,smoothstep(.55,.66,edge)*(1.-rimP));
      pc3=mix(pc3,vec3(.35,.327,.29)*(.85+.25*m1.g),rimP);
      gN=mix(vec3((vec2(strand,m1.r)-.5)*.75*vis,1.),vec3(0.,0.,1.),rimP);rgh=.97;
    }
    c=mix(c,mix(pc3,c,gLeafC*.8),cutoff);
    inPit=true;
    break;
  }
}
if(vL!=10&&!greenWalk&&!greenRoad)c*=isGrass?1.:.88+.24*big;
// The cut between paving and lawn: a finger of dark soil on the lawn side, blades that lean over the concrete here and there. No blur, no jitter; far away each pixel gets its share of both.
if(eD<9.&&!inPit){
  vec3 soil=vec3(.052,.041,.028);
  float wob=nzs(vW,2.3).g,w=.012+.020*wob,ea=max(pf*.6,.0015);
  float gap=(smoothstep(-w-ea,-w+ea,eD)-smoothstep(-ea,ea,eD-.001))*min(1.,w/pf);
  vec3 other=isGrass?(asphW||(sk>.12&&sk<.2)?vec3(.12,.118,.113):vec3(.30,.288,.262)):lawn(vW);
  c=mix(c,other,clamp(.5-abs(eD)/(pf+1e-4),0.,.5));
  if(isGrass)c*=1.-.30*smoothstep(-.11,-.02,eD);
  c=mix(c,soil,clamp(gap,0.,1.)*.82);
  if(!isGrass&&eD<.10&&pf<.014){
    float q1=.3/256.;
    vec2 gr=vec2(textureLod(tE,tq+vec2(q1,0.),0.).r-textureLod(tE,tq-vec2(q1,0.),0.).r,textureLod(tE,tq+vec2(0.,q1),0.).r-textureLod(tE,tq-vec2(0.,q1),0.).r);
    float gl=length(gr);
    if(gl>.01){
      vec2 tn=vec2(-gr.y,gr.x)/gl;float tuft=smoothstep(.48,.72,nzs(vW,.9).b),blades=0.;vec3 bc=vec3(0.);
      for(int k=0;k<2;k++){
        float st=(dot(vW,tn)+(k==0?.35:-.45)*eD)/(k==0?.0095:.0135)+float(k)*37.;float id=floor(st),h=h21(vec2(id,3.+float(k)));
        float len=(.012+.085*h*h)*tuft,f=abs(fract(st)-.5),b=step(eD,len)*(1.-smoothstep(.30,.42,f+.34*eD/max(len,.001)));
        if(b>blades){blades=b;bc=lawn(vW)*(.75+.9*h21(vec2(id,9.)));}
      }
      c=mix(c,bc,blades*(1.-smoothstep(.006,.014,pf)));
    }
    c*=1.-.22*(1.-smoothstep(0.,.05,eD))*(1.-smoothstep(.006,.014,pf));   // silt and shade under the overhang
  }
}
if(land==4. && vL!=10 && !greenWalk && !greenRoad){
  vec3 grain=textureGrad(tC,vec3(vW*.4,7.),gdx*.4,gdy*.4).rgb;
  c=fieldTone(4.,.55,0.)*(.75+grain*1.6);
}
{ // the upright faces of pipeline/seams.py: the cut side of the turf, or of the slab; the textures above are laid flat and would run down it as stripes
  vec3 fx=vec3(gdx.x,dFdx(vWy),gdx.y),fy=vec3(gdy.x,dFdy(vWy),gdy.y),fn=cross(fx,fy);
  if(abs(fn.y)<.35*length(fn)){
    vec2 al=vec2(vW.x+vW.y,vWy*1.7);vec4 m0=nz(al*2.3),m1=nz(al*.6);
    vec3 gs=textureLod(tC,vec3(al*.5,8.),3.).rgb*vec3(.8,.74,.62)*.62;   // a gravel verge has a gravel side
    if(vLc==7||vLc==8||vLc>8)c=mix(mix(vec3(.105,.088,.058)*(.75+.5*m0.r),lawn(vW),smoothstep(.22,.42,m0.g*.5+m1.b*.5)),gs*(.85+.3*m0.r),clamp(shoul*1.2,0.,1.));   // turf hangs over most of the cut; soil only here and there
    else c=(sk<.3?vec3(.17,.166,.156):vec3(.29,.279,.254))*(.8+.35*m0.r);   // the class of the mesh counts: a walk beside a road has a paved side, not a turf one
    leafAmt=0.;gN=vec3(0.,0.,1.);
  }
}
// wet banks beside water; rain darkens paving
float wb=smoothstep(.03,.4,td.a)*(isLow?0.:1.);c*=mix(1.,.5,wb);rgh=mix(rgh,.45,wb);
{ // rain: paving goes dark and glossy, and puddles collect in low patches and along the kerb. Grass only gets a little darker.
  bool paved=(isLow||isWalk||vL==6)&&!isGrass; gWetK=uWet*(paved?(inPit?.35:1.):isGrass?.85:.4);
  if(paved&&!inPit&&uWet>.3){
    vec2 poolUV=greenRoad?vec2(vW.x*.24,greenAcross*1.6):vW;
    vec4 pool=nzs(poolUV,.94);
    float relief=.42*pool.r+.29*n2.b+.16*n1.g+.13*nzs(vW,4.1).g;
    // a walk holds water along its edges, where the turf stands proud, and in shallow dips
    if(hardW&&!greenWalk)drain=max(.62*(1.-smoothstep(.02,.34,eD)),.22);
    float channel=(greenRoad||greenWalk||hardW)?drain:(isLow?gut*.85:0.);
    gPud=(hardW&&!greenWalk?smoothstep(.685,.715,relief+.36*channel):smoothstep(.67,.77,relief+.36*channel))*smoothstep(.3,.9,uWet);
  }
  if(isGrass&&uWet>.3){float mp=smoothstep(.45,.9,mud)*smoothstep(.45,.6,n2.b*.6+n1.g*.4)*uWet;gPud=max(gPud,mp*.7);gRainG=uWet*(1.-mud);}   // worn soil turns to mud and holds water
  c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.+(isGrass?.75:.3)*gWetK)*mix(1.,mix(hardW&&!greenWalk?.36:.5,.8,gLeafC),gWetK)*mix(1.,mix(.55,.85,gLeafC),gPud);if(gLeafC>0.){gPud*=1.-.8*gLeafC;}}
gShade=(isGrass||vL==10)?0.:1.;diffuseColor.rgb*=c;if(uDbg>.5)diffuseColor.rgb=uDbg>2.5?(vL==5?vec3(1.,0.,0.):vL==4?vec3(0.,0.,1.):vL==6?vec3(1.,1.,0.):vL<=3?vec3(.3):vec3(0.,.4,0.))*.4:uDbg>1.5?vec3(td.rg,td.b):uDbg>1.2?vec3(tx.rgb):ti.rgb;
gRough=clamp(hardW?1.:gA.g*1.05,.35,1.)*rgh;if(isWalk||isLow)gRough=max(gRough,.62);gRough=mix(gRough,.28,oil*.7);gRough=mix(gRough,.2,gWetK*.7);gRough=mix(gRough,.025,gPud);gN.xy*=1.-.85*gPud;if(gPud*uWet>0.)gN.xy+=(pudRip(vW*.9,1.)+pudRip(vW*1.5+4.,7.))*.35*gPud*uWet;if(isGrass){gN.xy*=.5;gRough=mix(mix(.95,.74,gRainG),.12,gPud);}`)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(gRough,.03,1.);')
          .replace('#include <normal_fragment_maps>', 'vec3 wn=normalize(vec3(gN.x,gN.z*1.4,-gN.y));normal=normalize((viewMatrix*vec4(wn,0.)).xyz);')
          .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=mix(.55,1.,gA.r);{vec3 al=max(diffuseColor.rgb,vec3(.004)),ir=reflectedLight.indirectDiffuse/al;reflectedLight.indirectDiffuse=mix(ir,vec3(dot(ir,vec3(.3,.59,.11)))*vec3(1.03,1.,.95),gShade*.75)*al;}   /* paving in the shade is lit by the sky and by walls and ground around it: near neutral, not blue */if(uLit>.5)reflectedLight.directDiffuse+=lampLight(vec3(vW.x,vWy,vW.y),vec3(0.,1.,0.))*diffuseColor.rgb*.3183*.6;reflectedLight.indirectSpecular*=1.-.16*gPud*uNightG;if(gWetK>.02&&uLit>.5)reflectedLight.directSpecular+=wetSpec(vec3(vW.x,vWy,vW.y),mix(40.,500.,gPud))*(gWetK*.09+gPud*.12);')
          // wet-road mask for the reflections in post.ts: scene alpha above 1. Dry ground writes exactly 1, as before
          .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif(uWet>.02&&!isGrass)gl_FragColor.a=1.+mix(gWetK*(.23+.21*smoothstep(.1,.5,lum+.25*(n2.g-.5))),1.,gPud);');
      };
      kerb = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .93, side: THREE.DoubleSide });
      kerb.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, noiseUniform(), lampUniforms, { uLit: U.uLit });
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aK;varying vec2 vK;varying vec3 vKw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvK=aK;vKw=(modelMatrix*vec4(position,1.)).xyz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vK;varying vec3 vKw;uniform float uLit;${NOISE}${NOISE_TEX}${LAMP_GLSL}`)
          .replace('#include <color_fragment>', `#include <color_fragment>
// concrete kerb: light grey, the sun-bleached top lighter, a face that is only a little dirtier, silt at the foot, a hairline joint every 2.4 m
vec4 k1=nz(vKw.xz*1.7),k2=nz(vKw.xz*6.+vKw.y*3.);
float top=smoothstep(.55,.85,vK.y);
float jw=fwidth(vK.x)/2.4,jn=smoothstep(.4965-jw,.4985,abs(fract(vK.x/2.4)-.5))*min(1.,.004/max(jw,.0001));   // was inverted: the whole kerb dark, the joints pale
vec3 kc=mix(vec3(.3,.288,.262),vec3(.36,.346,.318),top)*(.88+.2*k1.r)*(.93+.14*k2.g);
kc*=1.-.28*smoothstep(.45,.0,vK.y)*(.45+.55*k1.g);
kc=mix(kc,vec3(.08,.072,.058),smoothstep(.12,.0,vK.y)*.4*k2.b);
kc=mix(kc,kc*.6,jn);
if(vK.y<-.01)kc=mix(vec3(.075,.058,.036),vec3(.085,.09,.035),smoothstep(-1.,-.55,vK.y+(k1.g-.5)*.6))*(.7+.6*k2.r);   // a bank of soil and turf, no kerb
diffuseColor.rgb=kc;`)
          .replace('#include <aomap_fragment>', `#include <aomap_fragment>
{vec3 al=max(diffuseColor.rgb,vec3(.004)),ir=reflectedLight.indirectDiffuse/al;reflectedLight.indirectDiffuse=mix(ir,vec3(dot(ir,vec3(.3,.59,.11)))*vec3(1.03,1.,.95),.75)*al;}
#if NUM_DIR_LIGHTS>0
// the sunlit road throws light up at a kerb face that is turned away from the sun
{vec3 kn=normalize((vec4(normal,0.)*viewMatrix).xyz);float sunUp=max((vec4(directionalLights[0].direction,0.)*viewMatrix).y,0.);reflectedLight.indirectDiffuse+=directionalLights[0].color*sunUp*.10*(1.-max(kn.y,0.))*diffuseColor.rgb*.3183;}
#endif
if(uLit>.5)reflectedLight.directDiffuse+=lampLight(vKw,normalize((vec4(normal,0.)*viewMatrix).xyz))*diffuseColor.rgb*.3183;`);
      };
      // water: a dark, murky body that mirrors the sky; the tree line and bank mirrored near the shore (shore mask in the alpha of tD), drifting ripples, rain rings when it is wet
      wpatch = (s: any, tu: any) => {
        Object.assign(s.uniforms, noiseUniform(), tu, { uT: ctx.uniforms.uTime, uNight: ctx.uniforms.uNight, uWet: U.uWet });
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWw=(modelMatrix*vec4(position,1.)).xz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vWw;uniform float uT;uniform float uNight;uniform float uWet;uniform sampler2D tD;uniform vec2 uTO;${NOISE}${NOISE_TEX}
float wShore;
// one ring per 1.3 m cell, born at a random moment, widening and fading
vec2 rainRip(vec2 p,float seed){vec2 c=floor(p),f=fract(p);float ph=fract(uT*.7+h21(c+seed));vec2 ct=vec2(h21(c+seed+3.1),h21(c+seed+7.7))*.6+.2;vec2 d=f-ct;float r=length(d),R=ph*.42;
  float wave=sin((r-R)*70.)*exp(-abs(r-R)*22.)*(1.-ph)*(1.-ph);return d/(r+1e-3)*wave*step(.35,h21(c+seed+1.3));}`)
          .replace('#include <color_fragment>', `#include <color_fragment>
wShore=1.-smoothstep(.52,.99,texture(tD,(vWw-uTO)/256.).a);
diffuseColor.rgb=mix(vec3(.011,.026,.03),vec3(.05,.052,.026),wShore*.75)*(.75+.5*nz(vWw*.2).r);`)
          .replace('#include <normal_fragment_maps>', `
vec2 rp=vWw*.55+vec2(uT*.03,uT*.02);vec2 rq=vWw*1.7-vec2(uT*.07,-uT*.05);float e=.13;
float h0=nz(rp).r+.25*nz(rq).g;
float hx=nz(rp+vec2(e,0.)).r+.25*nz(rq+vec2(e,0.)).g;
float hz=nz(rp+vec2(0.,e)).r+.25*nz(rq+vec2(0.,e)).g;
vec2 rr=(rainRip(vWw*.77,1.)+rainRip(vWw*1.31+5.,9.))*uWet*.16;
vec3 wn=normalize(vec3(-(hx-h0)*.034/e+rr.x,1.,-(hz-h0)*.034/e+rr.y));normal=normalize((viewMatrix*vec4(wn,0.)).xyz);`)
          .replace('#include <aomap_fragment>', `#include <aomap_fragment>
{float nv=clamp(dot(normal,normalize(vViewPosition)),0.,1.);float sl=dot(reflectedLight.indirectSpecular,vec3(.333));
vec3 bank=vec3(.05,.075,.045)*sl*.45*(.6+.8*nz(vWw*.9).b);   // dark tree line and wet bank, lit by the same sky
reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular*.82,bank,clamp(wShore*(.7+.4*(1.-nv)),0.,.95));}`);
      };
      blank = mkTex(new Uint8Array(4), THREE.RGBAFormat, THREE.UnsignedByteType, true, 1);
      const pixel = { value: blank };
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Uint16Array([0, 0, 0, 0, 0, 100, 100, 0, 0]), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array([0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0]), 4, true));
      g.setAttribute('aL', new THREE.BufferAttribute(new Uint8Array(3), 1));
      g.setIndex([0, 1, 2]);
      standIn = new THREE.Mesh(g, groundMaterial({ tE: pixel, tF: pixel, tI: pixel, tD: pixel, tX: pixel, tY: pixel, uTO: { value: new THREE.Vector2() }, ...noGreen }));
      standIn.name = 'ground stand-in'; standIn.receiveShadow = true; standIn.visible = false;
      ctx.scene.add(standIn);
    },
    async onTile(t: TileData) {
      const j0 = performance.now();
      paveIslands(t);
      const street = greenTile(t), seam = (t.meta as { seam?: number }).seam === 1;   // seam: pipeline/seams.py has shared all corners and given every step an upright face
      // Structures can replace the entire geometry on water tiles. Give both
      // workers the same topology before either one takes a snapshot.
      if (street && !closed.has(t)) {
        verges.set(t, greenVerge(t, street));   // read from the map before the strip is paved
        paveGreenVerge(t, street, verges.get(t));
        if (!seam) Object.assign(t, closeGreenSeams(t, t.gi, rampBy.get(t.key), FLARE));
        closed.add(t);
      }
      // The marking system reads this tile independently on the same tick.
      trimPaint(t);
      const key = t.key, sl = slicer();
      // 1. hand the rasters to a worker (this synchronous part is the only main-thread cost before the first await)
      const bl: number[] = []; for (const b of t.meta.b) { if (b.p.length < 6) continue; bl.push(b.i, Math.round(b.h * 10), b.p.length / 2); for (let i = 0; i < b.p.length; i++) bl.push(b.p[i]); }
      const id = ++seq, sg = segsBy.get(key), farm = t.sf.indexOf(10) >= 0, tr = t.tr ? t.tr.slice() : null;
      const sfc = t.sf.slice(), idx = ctx.index;
      stat(performance.now() - j0, 'prep');
      const res = await workers.run({ id, ox: t.ox, oz: t.oz, sf: sfc, low: idx.low, tr, bl: new Int32Array(bl), segs: new Float32Array(sg ?? []), plaza: new Float32Array(plazaBy.get(key) ?? []), walks: new Float32Array(walkBy.get(key) ?? []), kb: t.kb ? t.kb.slice() : null, gp: t.gp.slice(), gi: t.gi.slice(), gl: t.gl.slice(), farm, aerialUrl, aerialFull, box: [idx.x0 * T, idx.z0 * T, idx.x1 * T, idx.z1 * T] }, [sfc.buffer, ...(tr ? [tr.buffer] : [])]);
      if (!t.live) return;
      let m0 = performance.now(); const cut = (what: string) => { stat(performance.now() - m0, what); m0 = performance.now(); };
      const base = t.meta.base, N4 = T * T * 4;
      const R = res ?? { info: new Uint8Array(N4), dir: new Uint16Array(N4 / 4), ex: new Uint8Array(N4), kind: new Uint8Array(N4), edge: new Uint8Array(N4 * 2), frame: new Uint8Array(T * (T + 1) * 4) };
      const ent: Ent = { objs: [], tex: [], mat: [] }; by.set(key, ent); (ctx as any).groundDbg = by; (ctx as any).groundSlices = slices;
      // 2. textures: created now, uploaded one per slice so no frame takes four 256 KB uploads at once
      const lk = (t as TileData & { lk?: Uint8Array }).lk;
      if (lk?.length === T*T) for (let i=0;i<lk.length;i++) R.kind[4*i+3]=lk[i];
      const tinfo = mkTex(R.info, THREE.RGBAFormat, THREE.UnsignedByteType), tedge = mkTex(R.edge, THREE.RGFormat, THREE.UnsignedByteType, false, T * 2), tframe = mkTex(R.frame, THREE.RGBAFormat, THREE.UnsignedByteType, true, T, R.frame.length / T / 4), tdir = mkTex(R.dir, THREE.RGBAFormat, THREE.HalfFloatType, false, T / 2), tex = mkTex(R.ex, THREE.RGBAFormat, THREE.UnsignedByteType), tkind = mkTex(R.kind, THREE.RGBAFormat, THREE.UnsignedByteType, true);
      for (const m of [tedge, tframe, tdir]) staticTexture(m); // a phone: no CPU copy after the upload. info, extra and kind stay: flora reads them (tile.gn, gx, gk)
      ent.tex.push(tedge, tframe, tinfo, tdir, tex, tkind);
      (t as any).gx = R.ex; (t as any).gk = R.kind; (t as any).gn = R.info;
      cut('textures');
      for (const x of ent.tex) { try { ctx.renderer.initTexture(x); } catch { /* uploaded at first draw instead */ } cut('upload'); await yieldNow(); m0 = performance.now(); if (!t.live) return dispose(key); }
      // 3. ground and water meshes. Positions stay u16 centimetres on the GPU (the mesh scales by .01), so there is no float copy to make
      const tu = { tE: { value: tedge }, tF: { value: tframe }, tI: { value: tinfo }, tD: { value: tdir }, tX: { value: tex }, tY: { value: tkind }, uTO: { value: new THREE.Vector2(t.ox, t.oz) },
        ...(street ? greenUniforms(street, verges.get(t)) : noGreen) };
      const gm = groundMaterial(tu); ent.mat.push(gm);
      const add = (g: THREE.BufferGeometry, m: THREE.Material, scale = true, sh = true) => { const o = new THREE.Mesh(g, m); o.position.set(t.ox, base, t.oz); if (scale) o.scale.setScalar(.01); o.receiveShadow = sh; o.updateMatrixWorld(); o.matrixAutoUpdate = false; if (scale) g.computeBoundingSphere(); else g.boundingSphere = new THREE.Sphere(new THREE.Vector3(128, 10, 128), 200); /* kerbs: the whole tile, no scan of 100k vertices */ ctx.scene.add(o); ent.objs.push(o); return o; };
      const gi = t.gi, IdxT = gi.constructor as Uint16ArrayConstructor | Uint32ArrayConstructor; let nw = 0; for (let i = 0; i < gi.length; i += 3) if (t.gl[gi[i]] === 11) nw += 3;
      const wi = new IdxT(nw), gix = new IdxT(gi.length - nw); let a = 0, b = 0;
      // the upright faces go last, so that a far tile can leave them out (a sixth of its triangles, under half a pixel high there)
      const gq = t.gp, upright = (i: number) => { const p = gi[i] * 3, q = gi[i + 1] * 3, r = gi[i + 2] * 3; return (gq[q] - gq[p]) * (gq[r + 2] - gq[p + 2]) === (gq[q + 2] - gq[p + 2]) * (gq[r] - gq[p]); }; let flatN = 0;
      for (let pass = 0; pass < 2; pass++) { for (let i = 0; i < gi.length; i += 3) { const wet = t.gl[gi[i]] === 11; if (wet ? pass : +upright(i) !== pass) continue; const dst = wet ? wi : gix, o = wet ? a : b; dst[o] = gi[i]; dst[o + 1] = gi[i + 1]; dst[o + 2] = gi[i + 2]; if (wet) a += 3; else b += 3; } if (!pass) flatN = b; }
      cut('index'); await yieldNow(); m0 = performance.now(); if (!t.live) return dispose(key);
      lowerRamps(t); cut('ramps');
      const n = t.gl.length;
      const pa = new THREE.BufferAttribute(t.gp, 3), nr = new Int8Array(n * 4); for (let i = 0; i < n; i++) nr[i * 4 + 1] = 127;
      const na = new THREE.BufferAttribute(nr, 4, true), la = new THREE.BufferAttribute(t.gl, 1), mk = (ix: ArrayLike<number>) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', pa); g.setAttribute('normal', na); g.setAttribute('aL', la); g.setIndex(new THREE.BufferAttribute(ix as Uint16Array, 1)); return g; };
      add(mk(gix), gm).userData.flat = flatN;
      if (nw) { const wm = new THREE.MeshStandardMaterial({ roughness: .04, metalness: 0, envMapIntensity: 1 }); wm.onBeforeCompile = (s) => wpatch(s, tu); ent.mat.push(wm); add(mk(wi), wm); }
      (ctx as any).gxVer = ((ctx as any).gxVer ?? 0) + 1; cut('meshes');
      // 4. kerbs, in slices; none along country roads (rural mask), where the verge is gravel
      if (t.kb) { await yieldNow(); if (!t.live) return dispose(key); sl.reset(); await kerbMesh(t, R.kind, sl, ent, add); }
    },
    offTile(t) { dispose(t.key); },
    update() {
      U.uWet.value = ctx.env.wet; U.uLit.value = lampUniforms.uLamps.value.some((l) => l.w > 0) || lampUniforms.uBeam.value.w > 0 ? 1 : 0;
      // a 12 cm kerb is under half a pixel from 300 m on: two thirds of the kerb triangles, and the upright faces of the ground, stay out of the frame
      const c = ctx.camera.position, reach = phone && ctx.quality !== 'high' && ctx.quality !== 'ultra' ? 110 : 300; /* a phone below 'high': a pixel is about 0.15 m at 110 m, so the kerb's 12 cm is gone */ for (const e of by.values()) for (const o of e.objs) {
        const near = Math.max(Math.abs(o.position.x + T / 2 - c.x), Math.abs(o.position.z + T / 2 - c.z)) < T / 2 + reach; if (o.material === kerb) o.visible = near; else if (o.userData.flat) o.geometry.drawRange.count = near ? Infinity : o.userData.flat;
      }
    },
    dispose() {
      workers.dispose();
      if (standIn) { ctx.scene.remove(standIn); standIn.geometry.dispose(); standIn.material.dispose(); }
      blank?.dispose();
    },
  };

  function dispose(key: string) {
    levels.delete(key);
    const e = by.get(key); if (!e) return;
    for (const o of e.objs) { ctx.scene.remove(o); o.geometry.dispose(); }
    for (const x of e.tex) x.dispose(); for (const m of e.mat) m.dispose(); by.delete(key);
  }

  /** Walk corners on a lowered kerb come down to the road with it; the next corners inward stay, so the paving between them is the ramp. */
  function lowerRamps(t: TileData) {
    const q = rampBy.get(t.key), kn = (t.meta as { kn?: number[] }).kn, kb = kn ? [...(t.kb ?? []), ...kn] : t.kb; if (!q || !kb || (t as any).ramped) return;   // kn: kerbs of the next tile at the border (pipeline/seams.py), so both sides come down alike
    (t as any).ramped = true;   // the arrays stay with the tile: only once
    const lowSet = new Set(ctx.index.low), C = 8, cell = new Map<number, number[]>(); for (let i = 0; i < q.length; i += 3) { const r = q[i + 2] + FLARE; for (let a = Math.floor((q[i] - r) / C); a <= Math.floor((q[i] + r) / C); a++) for (let b = Math.floor((q[i + 1] - r) / C); b <= Math.floor((q[i + 1] + r) / C); b++) { const k = a * 4096 + b; let l = cell.get(k); if (!l) cell.set(k, (l = [])); l.push(q[i], q[i + 1], q[i + 2]); } }
    const near = new Map<number, number[]>(); for (let i = 0; i < kb.length; i += 4) { const k = Math.floor((kb[i] + kb[i + 2]) / 200 / C) * 4096 + Math.floor((kb[i + 1] + kb[i + 3]) / 200 / C); if (!cell.has(k)) continue; let l = near.get(k); if (!l) near.set(k, (l = [])); l.push(kb[i] / 100, kb[i + 1] / 100, kb[i + 2] / 100, kb[i + 3] / 100); }
    const drop = new Uint8Array(t.gl.length), g = t.gp; for (let v = 0; v < t.gl.length; v++) {
      if (lowSet.has(t.gl[v]) || t.gl[v] === 11) continue; const x = g[v * 3] / 100, z = g[v * 3 + 2] / 100, k = Math.floor(x / C) * 4096 + Math.floor(z / C), l = cell.get(k); if (!l) continue; const f = rampAt(l, x, z); if (f <= 0) continue;
      let d = 9; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const s = near.get(k + a * 4096 + b); if (s) for (let i = 0; i < s.length; i += 4) { const ex = s[i + 2] - s[i], ez = s[i + 3] - s[i + 1], u = Math.max(0, Math.min(1, ((x - s[i]) * ex + (z - s[i + 1]) * ez) / (ex * ex + ez * ez || 1e-9))); d = Math.min(d, Math.hypot(x - s[i] - ex * u, z - s[i + 1] - ez * u)); } }
      if (d < RUN) { const y = g[v * 3 + 1]; g[v * 3 + 1] = Math.max(0, y - Math.round((ctx.index.kerb - .012) * 100 * f * (1 - d / RUN))); drop[v] = y - g[v * 3 + 1]; }
    }
    // the same triangles for groundAt: every triangle in the 2 m cells that a ramp touches
    const hot = new Map<number, number[]>(), gi = t.gi, span = (i: number, f: (k: number) => void) => { const a = gi[i] * 3, b = gi[i + 1] * 3, c = gi[i + 2] * 3; for (let x = Math.floor(Math.min(g[a], g[b], g[c]) / 200), xe = Math.floor(Math.max(g[a], g[b], g[c]) / 200), ze = Math.floor(Math.max(g[a + 2], g[b + 2], g[c + 2]) / 200), zs = Math.floor(Math.min(g[a + 2], g[b + 2], g[c + 2]) / 200); x <= xe; x++) for (let z = zs; z <= ze; z++) f(x * 512 + z); };
    for (let i = 0; i < gi.length; i += 3) if (drop[gi[i]] || drop[gi[i + 1]] || drop[gi[i + 2]]) span(i, (k) => { if (!hot.has(k)) hot.set(k, []); });
    if (hot.size) for (let i = 0; i < gi.length; i += 3) span(i, (k) => { const l = hot.get(k); if (l) for (let e = 0; e < 3; e++) { const v = gi[i + e]; l.push(g[v * 3] / 100, g[v * 3 + 2] / 100, lowSet.has(t.gl[v]) ? 0 : ctx.index.kerb - drop[v] / 100); } });
    if (hot.size) levels.set(t.key, hot);
  }
  /** Kerb with a real profile: vertical face (12 cm), rounded top, flat top. Only between low road classes and high classes (not driveways), never on rural roads. Built in slices of 2 ms. */
  async function kerbMesh(t: TileData, kind: Uint8Array, sl: ReturnType<typeof slicer>, ent: Ent, add: (g: THREE.BufferGeometry, m: THREE.Material, scale?: boolean, sh?: boolean) => THREE.Mesh) {
    const kb = t.kb!; let V = new Float32Array(kb.length * 60 + 720), NN = new Float32Array(V.length), UV = new Float32Array(V.length / 3 * 2), nv = 0;
    const room = (n: number) => { if ((nv + n) * 3 <= V.length) return; const g = (a: Float32Array) => { const b = new Float32Array(a.length * 2); b.set(a); return b; }; V = g(V); NN = g(NN); UV = g(UV); };
    const H = ctx.index.kerb, W = .17, base = t.meta.base, lowSet = new Set(ctx.index.low), ramps = rampBy.get(t.key), cls = (x: number, z: number) => t.sf[Math.max(0, Math.min(T - 1, Math.floor(z))) * T + Math.max(0, Math.min(T - 1, Math.floor(x)))];
    let run = 0, px = NaN, pz = NaN;
    // country road or town: one answer for a whole run of kerb (the longer share), so it never changes in mid-block
    const town = new Uint8Array(kb.length / 4); for (let i = 0; i < kb.length;) { let j = i, a = 0, b = 0; do { const l = Math.hypot(kb[j + 2] - kb[j], kb[j + 3] - kb[j + 1]), m = (Math.min(T - 1, Math.floor((kb[j + 1] + kb[j + 3]) / 200)) * T + Math.min(T - 1, Math.floor((kb[j] + kb[j + 2]) / 200))) * 4 + 1; if (kind[m] > 128) a += l; else b += l; j += 4; } while (j < kb.length && Math.hypot(kb[j] - kb[j - 2], kb[j + 1] - kb[j - 1]) <= 5); if (b >= a) town.fill(1, i / 4, j / 4); i = j; }
    const seam = (t.meta as { seam?: number }).seam === 1, F0 = seam ? -.035 : 0;   // the kerb line is simplified to 3 cm: its face stands just clear of the upright face in the ground mesh
    const pf: [number, number][] = [[F0, -.06], [F0, H + .004 - .035], [F0 + .035 * .45, H + .004 - .035 * .15], [F0 + .035, H + .004], [W, H + .004], [W + .02, -.02]];
    const nm: [number, number][] = [[-1, 0], [-.8, .6], [-.3, .95], [0, 1], [.7, .1]]; // outward normals per face (offset dir, up)
    const y = H + .004, hAt = (h: number, f: number) => (h > 0 ? h * (1 - .88 * f) : h);   // f: how far the kerb is lowered here
    // one triangle, wound so that its front is the side its normal points to: the material is double sided and turns the normal of a back face, which made half of all kerbs a dark pipe
    const tri = (p: number[][], n: number[]) => {
      const [a, b, c] = p, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], back = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
      for (const e of back ? [a, c, b] : [a, b, c]) { V[nv * 3] = e[0]; V[nv * 3 + 1] = e[1]; V[nv * 3 + 2] = e[2]; NN[nv * 3] = n[0]; NN[nv * 3 + 1] = n[1]; NN[nv * 3 + 2] = n[2]; UV[nv * 2] = e[3]; UV[nv * 2 + 1] = e[4]; nv++; }
    };
    // On Green Street the kerb takes its height from the edge of the drawn paving itself, ramps included; the bilinear terrain differs by a few cm and used to bury it.
    const onKerb = seam ? stepEdges(t) : kerbEdges.get(t.gp), fix = seam ? (ctx as any).heightFix as ((x: number, z: number, y: number) => number) | undefined : undefined, edgeBy = new Map<number, number[]>(), gp = t.gp;
    if (onKerb) for (let i = 0; i < onKerb.length; i += 2) { const a = onKerb[i] * 3, b = onKerb[i + 1] * 3; for (let c = Math.floor(Math.min(gp[a], gp[b]) / 400), ce = Math.floor(Math.max(gp[a], gp[b]) / 400); c <= ce; c++) { let l = edgeBy.get(c); if (!l) edgeBy.set(c, (l = [])); l.push(a, b); } }
    const walkY = (x: number, z: number) => {
      let best = .12, y0 = NaN; const l = edgeBy.get(Math.floor(x / 4)); if (l) for (let i = 0; i < l.length; i += 2) {
        const a = l[i], b = l[i + 1], ax = gp[a] / 100, az = gp[a + 2] / 100, dx = gp[b] / 100 - ax, dz = gp[b + 2] / 100 - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - ax - dx * u, z - az - dz * u);
        if (d < best) { best = d; y0 = (gp[a + 1] + (gp[b + 1] - gp[a + 1]) * u) / 100; }
      }
      return y0;
    };
    const vk = (h: number) => Math.max(0, Math.min(1, (h + .06) / (y + .06)));
    // which side is the walk, per piece, and the direction in which its two ends are mitred with their neighbours, or a proud kerb face leaves a notch at every corner
    const nSeg = kb.length / 4, side = new Float32Array(nSeg * 2), stand0 = new Uint8Array(nSeg);
    for (let q = 0; q < nSeg; q++) {
      const i = q * 4, x0 = kb[i] / 100, z0 = kb[i + 1] / 100, x1 = kb[i + 2] / 100, z1 = kb[i + 3] / 100, l = Math.hypot(x1 - x0, z1 - z0); if (l < .02) continue;
      const nx = (z1 - z0) / l, nz = -(x1 - x0) / l, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; let c1 = cls(mx + nx * .35, mz + nz * .35), c2 = cls(mx - nx * .35, mz - nz * .35);
      if (lowSet.has(c1) === lowSet.has(c2)) { c1 = cls(mx + nx * .8, mz + nz * .8); c2 = cls(mx - nx * .8, mz - nz * .8); }
      const s = lowSet.has(c2) ? 1 : -1, lo = lowSet.has(c1) ? c1 : lowSet.has(c2) ? c2 : -1, hi = lowSet.has(c1) ? c2 : c1;
      side[q * 2] = nx * s; side[q * 2 + 1] = nz * s; stand0[q] = lo >= 0 && lo !== 3 && !lowSet.has(hi) && town[q] === 1 ? 1 : 0;
    }
    // a ring of kerb closes on its first piece: the piece before the first is the last of the ring
    const before = new Int32Array(nSeg).fill(-1), after = new Int32Array(nSeg).fill(-1); for (let q = 0, a0 = 0; q < nSeg; q++) {
      const near = (p: number, r: number) => Math.hypot(kb[p * 4 + 2] - kb[r * 4], kb[p * 4 + 3] - kb[r * 4 + 1]) <= 5;
      if (q + 1 < nSeg && near(q, q + 1)) { after[q] = q + 1; before[q + 1] = q; } else { if (q > a0 && near(q, a0)) { after[q] = a0; before[a0] = q; } a0 = q + 1; }
    }
    const mitre = (q: number, o: number) => { const x = side[q * 2], z = side[q * 2 + 1]; if (!seam || o < 0 || !stand0[o]) return [x, z]; const d = 1 + x * side[o * 2] + z * side[o * 2 + 1]; return d < .5 ? [x, z] : [(x + side[o * 2]) / d, (z + side[o * 2 + 1]) / d]; };
    for (let i = 0; i < kb.length; i += 4) {
      if ((i & 15) === 0) { await sl.tick(); if (!t.live) return dispose(t.key); }
      const x0 = kb[i] / 100, z0 = kb[i + 1] / 100, x1 = kb[i + 2] / 100, z1 = kb[i + 3] / 100, l = Math.hypot(x1 - x0, z1 - z0); if (l < .02) continue;
      if (Math.hypot(x0 - px, z0 - pz) > .05) run = 0; px = x1; pz = z1; const u0 = run; run += l;
      // every border here is a 12 cm step in the ground mesh. A kerb covers it along town streets; along driveways, country roads and where the 1 m raster cannot tell the sides, a plain bank of soil closes it (left open, the sky showed through as a white strip)
      const q0 = i / 4, mz = (z0 + z1) / 2, kerbed = stand0[q0] === 1, ax = side[q0 * 2], az = side[q0 * 2 + 1], M0 = mitre(q0, before[q0]), M1 = mitre(q0, after[q0]);
      if (seam && !kerbed) continue;   // the ground mesh has its own upright face there: a low cut edge of turf or paving
      const a = ctx.heights.at(t.ox + x0, t.oz + z0) - base, b = ctx.heights.at(t.ox + x1, t.oz + z1) - base;
      // lowered where a crossing or a path meets it: extra corners at the foot and head of each flare
      const cuts = [0, 1]; if (ramps) for (let k = 0; k < ramps.length; k += 3) { const rx = ramps[k] - x0, rz = ramps[k + 1] - z0, u = (rx * (x1 - x0) + rz * (z1 - z0)) / l, off = Math.abs(rx * (z1 - z0) - rz * (x1 - x0)) / l, rr = ramps[k + 2]; if (off > rr || u < -rr - FLARE || u > l + rr + FLARE) continue; for (const v of [u - rr - FLARE, u - rr, u + rr, u + rr + FLARE]) if (v > .05 && v < l - .05) cuts.push(v / l); }
      // a long straight kerb follows the ground: a corner every 2 m where the ground is not straight between its ends (it used to float over a dip and leave the step open)
      const hs = (e: number) => ctx.heights.at(t.ox + x0 + (x1 - x0) * e, t.oz + z0 + (z1 - z0) * e) - base;
      if (l > 2.5) { const m = Math.ceil(l / 2); let bent = false; for (let k = 1; k < m && !bent; k++) bent = Math.abs(hs(k / m) - a - (b - a) * k / m) > .015; if (bent) for (let k = 1; k < m; k++) cuts.push(k / m); }
      if (edgeBy.size && (seam || (t.oz + mz > -78 && t.oz + mz < -14))) for (let c = Math.floor(Math.min(x0, x1) / 4); c <= Math.floor(Math.max(x0, x1) / 4); c++) for (const v of edgeBy.get(c) ?? []) {
        const qx = gp[v] / 100 - x0, qz = gp[v + 2] / 100 - z0, u = (qx * (x1 - x0) + qz * (z1 - z0)) / l; if (u > .05 && u < l - .05 && Math.abs(qx * (z1 - z0) - qz * (x1 - x0)) / l < .1 && !cuts.some((e) => Math.abs(e * l - u) < .03)) cuts.push(u / l);
      }
      if (cuts.length > 2) cuts.sort((p, q) => p - q);
      // a run of kerb that ends (at a deck slab or a junction) gets a cap, or the open profile shows its dark inside
      /** height of the road beside the kerb and how far the kerb is lowered: from the paving edge where there is one, else from the terrain */
      const stand = (x: number, z: number, y1: number) => { const w = edgeBy.size ? walkY(x, z) : NaN, r0 = rampAt(ramps, x, z); if (Number.isNaN(w)) return { y: y1, f: r0 }; let road = w - H + (H - .012) * r0; if (fix) { const d = fix(t.ox + x, t.oz + z, road + base) - base - road; if (Math.abs(d) > .005) return { y: road + d, f: r0 }; } return { y: road, f: Math.max(-.2, Math.min(1, (1 - (w - road + .002) / H) / .88)) }; };
      const capAt = (cx: number, cz: number, ey: number, dir: number, f: number) => { const n = [(x1 - x0) / l * dir, 0, (z1 - z0) / l * dir]; room(12); for (let k = 1; k < 5; k++) tri([0, k, k + 1].map((j) => { const h = hAt(pf[j][1], f); const M = dir < 0 ? M0 : M1; return [cx + M[0] * pf[j][0], ey + h, cz + M[1] * pf[j][0], 0, vk(h)]; }), n); };
      if (kerbed && (u0 === 0 ? before[q0] < 0 || !seam : before[q0] >= 0 && !stand0[before[q0]])) { const q = stand(x0, z0, a); capAt(x0, z0, q.y, -1, q.f); }
      { const nxt = i + 4 < kb.length ? Math.hypot(kb[i + 4] / 100 - x1, kb[i + 5] / 100 - z1) : 1; if (kerbed && (nxt > .05 ? after[q0] < 0 || !seam : after[q0] >= 0 && !stand0[after[q0]])) { const q = stand(x1, z1, b); capAt(x1, z1, q.y, 1, q.f); } }
      for (let c = 0; c + 1 < cuts.length; c++) {
        const e0 = cuts[c], e1 = cuts[c + 1]; if (e1 - e0 < 1e-4) continue; room(30);
        const E = [e0, e1].map((e) => { const x = x0 + (x1 - x0) * e, z = z0 + (z1 - z0) * e; return { x, z, m: e === 0 ? M0 : e === 1 ? M1 : [ax, az], u: u0 + l * e, ...stand(x, z, e === 0 ? a : e === 1 ? b : hs(e)) }; });
        // Do not stretch a kerb or bank vertically across a retaining wall.
        const runLength = (e1 - e0) * l;
        if (Math.abs(E[1].y - E[0].y) > .35 + .6 * runLength) continue;
        if (!kerbed) { const at = (k: number, h: number, v: number) => [E[k].x, E[k].y + hAt(h, E[k].f), E[k].z, E[k].u, v], n = [-ax, .5, -az], A = at(0, -.04, -1), B = at(1, -.04, -1), Cc = at(1, H + .004, -.5), D = at(0, H + .004, -.5); tri([A, B, Cc], n); tri([A, Cc, D], n); continue; }
        for (let f = 0; f < 5; f++) {
          const at = (k: number, j: number) => { const e = E[k], h = hAt(pf[j][1], e.f); return [e.x + e.m[0] * pf[j][0], e.y + h, e.z + e.m[1] * pf[j][0], e.u, vk(pf[j][1])]; }, n = [ax * nm[f][0], nm[f][1], az * nm[f][0]], A = at(0, f), B = at(1, f), Cc = at(1, f + 1), D = at(0, f + 1);
          tri([A, B, Cc], n); tri([A, Cc, D], n);
        }
      }
    }
    stat(sl.since(), 'kerb'); if (!nv) return;
    const g = new THREE.BufferGeometry(); let m = performance.now();
    for (const [name, arr, k] of [['position', V, 3], ['normal', NN, 3], ['aK', UV, 2]] as [string, Float32Array, number][]) { await yieldNow(); if (!t.live) return dispose(t.key); m = performance.now(); g.setAttribute(name, new THREE.BufferAttribute(arr.slice(0, nv * k), k)); stat(performance.now() - m, 'kerbcopy'); }
    await yieldNow(); if (!t.live) { g.dispose(); return dispose(t.key); } m = performance.now(); add(g, kerb, false); stat(performance.now() - m, 'kerbadd'); void ent;
  }
}
