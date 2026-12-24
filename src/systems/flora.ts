import { clearWalls } from './structures_grass';
import { FIELD_GLSL } from './land_field';
import * as THREE from 'three';
import { phone } from '../core/device';
import type { Ctx, System, TileData } from '../core/types';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createShrubSkin, hedgeGeometry, lampLit } from './shrubs';
import { NOISE, NOISE_TEX, GRASS_TONE, noiseUniform, tuftTexture } from '../core/textures';
import { LAMP_GLSL, lampUniforms } from './props';
import { heroDoor } from './landmarks_hero';

// Small plants. Two parts:
//  1. GPU grass: instanced clumps of blades laid on a grid that follows the rider. Which cells grow what comes from a small
//     local texture (surface class + ground height) that is refreshed in slices as the rider moves, so no per-frame JS allocation.
//  2. Shrubs, hedges, foundation plantings and garden beds: instanced blobs per tile, built once in onTile.
const LW = 96; // local texture side, 1 m texels (rings reach 23 m out, refilled when the rider is 12 m from the centre)
// ground class -> 1 lawn, 4 crop. Class 7 is only "unmapped" in the data: it is mown lawn unless farm or the wg array says otherwise. 2 (tall wild grass) comes only from the tile array wg.
const KIND: Record<number, number> = { 7: 1, 8: 1, 12: 1, 10: 4 };
const SOFT = new Set([7, 8, 12]);

/** Cheap integer hash for seeded placement (no Math.random so tiles rebuild identically). */
const hash = (a: number, b = 0, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export function createFlora(ctx: Ctx): System {
  const tiles = new Map<string, THREE.InstancedMesh>(), q = ctx.quality;
  // ---------------- grass: alpha-tested tufts (crossed cards of several curved blades) on three rings that follow the rider
  const tex = [0, 1].map(() => { const d = new Float32Array(LW * LW * 4), t = new THREE.DataTexture(d, LW, LW, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; });
  const org = [new THREE.Vector2(1e9, 1e9), new THREE.Vector2(1e9, 1e9)]; // world xz of texel (0,0) per buffer
  const gE = new Float32Array(LW * LW); // distance to the drawn edge of paving, metres, inside positive (ground.worker.ts)
  const G = LW + 4, gK = new Uint8Array(G * G), gY = new Float32Array(LW * LW), gW = new Uint8Array(LW * LW), gT = new Float32Array(LW * LW); // class grid with a 2 m border; height, bare-earth and farm-tone per texel
  (ctx as any).floraDbg = { tex, org, get live() { return live; } };
  let seen = -1, live = 0, fillRow = G, fillOrg = new THREE.Vector2(), fillIdx = 1, gxSeen = -1;
  const GU = { tL: { value: tex[0] as THREE.Texture }, uOrg: { value: new THREE.Vector2(1e9, 1e9) }, uCam: { value: new THREE.Vector3() }, uWindT: { value: new THREE.Vector2() }, uT: { value: 0 } };
  let clock = 0; // shared time at the last frame. The grass has its own time, which stands still under "Reduce motion" and goes on from there
  /** Tuft card geometry: `cards` quads crossed at equal angles. aux.x = card index. Unit size: width 1 (x from -.5 to .5), height 1. */
  const tuft = (cards: number): THREE.BufferGeometry => {
    const pos: number[] = [], uv: number[] = [], aux: number[] = [], idx: number[] = [];
    for (let k = 0; k < cards; k++) { const b = pos.length / 3; pos.push(-.5, 0, 0, .5, 0, 0, -.5, 1, 0, .5, 1, 0); uv.push(0, 0, 1, 0, 0, 1, 1, 1); aux.push(k, k, k, k); idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aux', new THREE.Float32BufferAttribute(aux, 1));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0), 3)); // dummy: without it three falls back to flat shading; the shader writes its own normal
    g.setIndex(idx); return g;
  };
  const mkMat = (cell: number, n: number, ring: [number, number], wide: number, high: number, cards: number, keep: [number, number]) => {
    // the same standard material the lawn under them uses (rough 0.95, normal up): in shade the ground catches sky light at grazing angles, and Lambert tufts did not, so they showed as dark pepper
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0xffffff, map: tuftTexture(), alphaTest: .42, roughness: .95, metalness: 0, depthWrite: false /* the ambient occlusion pass reads depth and turned single blades black: it now sees the lawn under them */ });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, GU, noiseUniform(), lampUniforms, { uWind: ctx.uniforms.uWind, uNight: ctx.uniforms.uNight, uCell: { value: cell }, uN: { value: n }, uRing: { value: new THREE.Vector2(...ring) }, uWide: { value: wide }, uHigh: { value: high }, uCards: { value: cards }, uKeep: { value: new THREE.Vector2(...keep) } });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
uniform sampler2D tL;uniform vec2 uOrg,uRing,uKeep;uniform vec3 uCam;uniform float uT,uWind,uCell,uWide,uHigh,uCards;uniform int uN;attribute float aux;varying vec3 vCol,vWp;${NOISE}${NOISE_TEX}${GRASS_TONE}${FIELD_GLSL}
float sdE(ivec2 p){float r=texelFetch(tL,clamp(p,ivec2(0),ivec2(${LW - 1})),0).r;return r<=0.?-r:-fract(r)/.3;}   // metres from the edge of paving, on it positive
float gy(ivec2 p){return texelFetch(tL,clamp(p,ivec2(0),ivec2(${LW - 1})),0).g;}`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
int id=gl_InstanceID;vec2 cell=floor(uCam.xz/uCell)-float(uN/2)+vec2(float(id%uN),float(id/uN));
vec2 r=vec2(h21(cell*1.13+.5),h21(cell*.77+3.1));vec2 w=(cell+r)*uCell;float r3=h21(cell+9.3),r4=h21(cell*1.7+2.1);
vec2 lp=w-uOrg;ivec2 li=ivec2(floor(lp));bool ok=li.x>=0&&li.y>=0&&li.x<${LW - 1}&&li.y<${LW - 1};
vec4 lt=ok?texelFetch(tL,li,0):vec4(0.);float kind=lt.r;
float cd=distance(w,uCam.xz);
float vis=(1.-smoothstep(uRing.y*.82,uRing.y,cd))*smoothstep(uRing.x-1.,uRing.x,cd);
bool crop=kind>3.5;
float land=floor(lt.a/65536.),tone=mod(floor(lt.a/256.),256.)/255.,grn=mod(lt.a,256.)/255.;
float green=land==9.?1.:land==8.?0.:smoothstep(.54,.78,grn);
float pr=smoothstep(.62,.8,nz(w*.018+.3).r);   // taller patches inside wild grass
float cm=cloverMask(w);
float hgt=kind<.5?0.:kind<1.5?uHigh*(.65+.7*r3)*(1.-.55*cm):kind<2.5?(.32+.3*r3)*(1.+pr*.6):mix(.16+.13*r3,.51+.27*r3,green);
float wd=uWide*(.75+.5*r3)*(kind>3.5?mix(1.25,1.85,green):kind>1.5?2.4:1.);
// wild grass and crops are thinned on the near rings: the cards are big, so a sparser set already covers the ground
float kp=kind>3.5?uKeep.y:kind>1.5?uKeep.x:1.;if(r4>kp)hgt=0.;
if(crop){
  w.x=(floor(w.x/.76)+.5)*.76+(r.x-.5)*.12;
  // Taper over the outer half of each quality setting's last ring.
  if(uRing.y>9.)vis*=1.-smoothstep(uRing.y*(.51+.12*r3),uRing.y,cd);
}
if(hgt>0.&&kind<3.5&&fract(kind)<.36){vec2 e=lp-.5,f=fract(e);ivec2 b=ivec2(floor(e));float sd=mix(mix(sdE(b),sdE(b+ivec2(1,0)),f.x),mix(sdE(b+ivec2(0,1)),sdE(b+ivec2(1,1)),f.x),f.y);if(sd>-min(.5,wd*(.22+.25*r3)))hgt=0.;}   // no blade reaches over the paving
hgt*=vis*smoothstep(.2,1.,lt.b);   // thinner and shorter towards bare earth, no line where it stops
float y0=0.;{vec2 f=fract(lp);ivec2 b=li;y0=mix(mix(gy(b),gy(b+ivec2(1,0)),f.x),mix(gy(b+ivec2(0,1)),gy(b+ivec2(1,1)),f.x),f.y);}
float yaw=r.y*3.14159+aux*3.14159/uCards;vec2 cs=vec2(cos(yaw),sin(yaw));
float ang2=r.x*6.2832;vec2 lean=vec2(cos(ang2),sin(ang2));
float sway=sin(uT*(1.6+r3)+w.x*.35+w.y*.27)*.5+.5;float bendAmt=(kind>1.5?.1+.25*r3+uWind*.2*sway:.03+.06*r3+uWind*.03*sway)*(crop?.55:1.);
float v=position.y,hx=position.x*wd;
vec3 bPos=vec3(w.x+cs.x*hx,y0,w.y+cs.y*hx);
bPos.y+=hgt*v*(1.-.2*bendAmt*v);bPos.xz+=lean*bendAmt*v*v*hgt;
if(hgt<.003){bPos=vec3(w.x,y0-5.,w.y);}
if(r3>.5)vMapUv.x=1.-vMapUv.x;
// colour: the ground colour at this spot (lawn(), shared with the ground shader), dark at the roots and light at the tips; straw for wild grass, the field tone for crops
vec3 base=lawn(w)*(.85+.3*r4);
if(crop)base=fieldTone(land,tone,grn);
else if(kind>1.5){base=mix(base*vec3(1.55,1.3,.7)+vec3(.02,.016,0.),vec3(.2,.17,.07)*(.75+.5*r3),.35+.4*pr);}
float tn=h21(cell*2.3+7.7);   // each tuft its own tone, shaded at the root and light at the tips; never far below the lawn, so no black specks
vCol=base*mix(.6,1.5,smoothstep(0.,1.,v))*(.86+.36*tn)*1.36;
// Tuft texture is linear grey (mean 215/255). Cancel this on crops.
if(crop)vCol=base*(255./215.)*mix(.88,1.14,v)*(.87+.26*tn);
if(kind<1.5)vCol*=mix(vec3(1.),vec3(1.22,1.08,.72),smoothstep(.7,1.,h21(cell*.91+5.))*v);
vWp=bPos;
`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);   // tufts take the ground normal so they light exactly like the lawn under them\n#ifdef USE_TANGENT\nvec3 objectTangent=vec3(tangent.xyz);\n#endif')
        .replace('#include <begin_vertex>', 'vec3 transformed=bPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n#ifdef USE_SHADOWMAP\nworldPosition.xyz=vec3(bPos.x,y0+.02,bPos.z);\n#endif');
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0')).replace('#include <common>', `#include <common>\nvarying vec3 vCol,vWp;${LAMP_GLSL}`).replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=vCol;').replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directDiffuse+=lampLight(vWp,vec3(0.,1.,0.))*vCol*.3183*.6;');
    };
    return m;
  };
  const meshes: THREE.Mesh[] = [], fdbg = +(new URLSearchParams(location.search).get('fdbg') ?? -1); // ?fdbg=0|1|2 shows one grass ring only
  const addRing = (cell: number, n: number, ring: [number, number], wide: number, high: number, cards: number, keep: [number, number]) => {
    const g = tuft(cards) as THREE.InstancedBufferGeometry; g.instanceCount = n * n; const o = new THREE.Mesh(g, mkMat(cell, n, ring, wide, high, cards, keep)); o.frustumCulled = false; o.receiveShadow = true; o.castShadow = false; o.renderOrder = 50; /* after every other solid thing, as they write no depth */ o.visible = false; ctx.scene.add(o); meshes.push(o);
  };

  // ---------------- shrubs and hedges
  const ico = new THREE.IcosahedronGeometry(1, phone ? 0 : 1); /* a phone: the 20-sided blob (80 sides on a computer): about 1,100 bushes in sight, the leaf skin covers the ones within 42 m */ ico.deleteAttribute('normal'); ico.deleteAttribute('uv'); const sg = mergeVertices(ico), sm = new THREE.MeshStandardMaterial({ roughness: .95, color: 0xffffff });
  { const p = sg.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), s = .8 + .28 * Math.abs(Math.sin(x * 7.3 + z * 3.1) * Math.cos(y * 5.7 + x * 2.9)); p.setXYZ(i, x * s, Math.max(y * s, -.15), z * s); } sg.computeVertexNormals(); }
  sm.onBeforeCompile = (s) => {
    lampLit(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSw;varying float vSy;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSy=position.y;vSw=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vSw;varying float vSy;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float lf=fbm(vSw.xz*9.+vSw.y*7.);diffuseColor.rgb*=(.45+.75*smoothstep(-.1,.9,vSy))*(.65+.7*lf);`);
  };
  const skin = createShrubSkin(ctx.scene, q, GU.uCam as THREE.IUniform<THREE.Vector3>);
  const hg = hedgeGeometry(phone), hedgeSkin = createShrubSkin(ctx.scene, q, GU.uCam as THREE.IUniform<THREE.Vector3>, skin), hedgeTiles = new Map<string, THREE.InstancedMesh>();
  const SHR = [[.05, .13, .03], [.035, .09, .035], [.07, .15, .03], [.3, .035, .03] /* burning bush */, [.13, .11, .03] /* yellowing */, [.03, .07, .045], /* autumn beds: chrysanthemums, yellow, rust, purple, cream */ [.5, .3, .03], [.32, .075, .025], [.2, .05, .17], [.5, .46, .36]].map((a) => new THREE.Color(...(a as [number, number, number])));
  const pick = (h: number) => (h < .42 ? 0 : h < .62 ? 1 : h < .8 ? 2 : h < .86 ? 3 : h < .93 ? 4 : 5);

  /** Is (x,z) tile-local a soft ground class (lawn, grass, garden)? Plantings stay off paving. */
  const soft = (t: TileData, x: number, z: number) => { if (x < 0 || z < 0 || x >= 256 || z >= 256) return false; const c = t.sf[(z | 0) * 256 + (x | 0)]; return c === 7 || c === 8 || c === 16; };

  function plants(t: TileData) {
    const out: number[] = []; // x,z,rx,ry,species,rotation
    // 1. garden beds (OSM garden / flowerbed): jittered 1.7 m grid
    for (let j = 0; j < 256; j += 2) for (let i = 0; i < 256; i += 2) { if (t.sf[j * 256 + i] !== 16) continue; const h = hash(t.tx * 256 + i, t.tz * 256 + j, 5); if (h > .5) continue; const x = i + hash(i, j, 1) * 2, z = j + hash(i, j, 2) * 2; const mum = hash(i >> 3, j >> 3, 21) + .3 * hash(i, j, 22) < .62; out.push(x, z, mum ? .24 + .12 * hash(i, j, 3) : .35 + .4 * hash(i, j, 3), mum ? .22 + .1 * hash(i, j, 4) : .3 + .55 * hash(i, j, 4), mum ? 6 + Math.floor(4 * hash(i >> 2, j >> 2, 23)) : pick(hash(i, j, 6)), 0); } // domes of flowers in groups of one colour, shrubs between them
    // 2. hedges: see hedges()
    // 3. foundation plantings: low buildings get a shrub bed along some walls where the ground outside is lawn
    for (const b of t.meta.b) {
      if (b.h > 15 || b.p.length < 8 || ctx.hidden.has(b.i)) continue; const r = b.p, nv = r.length / 2;
      for (let e = 0; e < nv; e++) {
        const ax = r[e * 2] / 100, az = r[e * 2 + 1] / 100, bx = r[((e + 1) % nv) * 2] / 100, bz = r[((e + 1) % nv) * 2 + 1] / 100, l = Math.hypot(bx - ax, bz - az); if (l < 4) continue;
        if (hash(b.i, e, 11) > .55) continue; // not every wall has a bed
        const dx = (bx - ax) / l, dz = (bz - az) / l; let nx = dz, nz = -dx;
        const mx = ax + dx * l / 2 + nx * .8, mz = az + dz * l / 2 + nz * .8; if (inside(r, mx * 100, mz * 100)) { nx = -nx; nz = -nz; }
        const sp = 1.6 + hash(b.i, e, 12) * .8, n = Math.floor((l - 1.2) / sp), sp0 = pick(hash(b.i, e, 13));
        for (let s = 0; s < n; s++) { const u = .6 + s * sp, x = ax + dx * u + nx * .85, z = az + dz * u + nz * .85, wx = t.ox + x, wz = t.oz + z; if (heroDoor(wx, wz) || heroDoor(wx + dx * .75, wz + dz * .75) || heroDoor(wx - dx * .75, wz - dz * .75) /* a wide shrub beside a door must not reach into it */ || !soft(t, x, z) || !soft(t, x + nx * .8, z + nz * .8)) continue; const h = hash(b.i, e * 50 + s, 14); out.push(x, z, .42 + .22 * h, .4 + .45 * hash(b.i, s, 15), hash(b.i, s, 16) < .75 ? sp0 : pick(h), 0); }
      }
    }
    return out;
  }
  /** Hedges from OSM barrier=hedge, clipped: metre pieces along the line, all of one height and width. The map gives the line; the height is the data's own default where nobody measured it. */
  function hedges(t: TileData) {
    const out: number[] = []; // x, z, length, height, heading
    for (const f of t.meta.f ?? []) {
      if (f[0] !== 'hedge') continue; const hh = +f[1] || 1.3;
      for (let k = 2; k + 3 < f.length; k += 2) {
        const x0 = +f[k], z0 = +f[k + 1], x1 = +f[k + 2], z1 = +f[k + 3], l = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(l)); if (l < .05) continue;
        for (let s = 0; s < n; s++) { const u = (s + .5) / n; out.push(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, l / n + (s === 0 || s === n - 1 ? .12 : 0), hh, Math.atan2(-(z1 - z0), x1 - x0)); }
      }
    }
    if (!out.length) return; const n = out.length / 5, mesh = new THREE.InstancedMesh(hg, sm, n);
    for (let i = 0; i < n; i++) {
      const [x, z, l, h, a] = out.slice(i * 5, i * 5 + 5); qy.setFromAxisAngle(up, a); m4.compose(ps.set(t.ox + x, ctx.groundAt(t.ox + x, t.oz + z) - .05, t.oz + z), qy, sc.set(l, h, .9)); mesh.setMatrixAt(i, m4);
      col.setRGB(.052, .1, .028).multiplyScalar(1 + .16 * hash(i >> 1, 7, t.tx)); mesh.setColorAt(i, col);
    }
    mesh.receiveShadow = true; mesh.castShadow = false; mesh.computeBoundingSphere(); mesh.userData.c = [t.ox + 128, t.oz + 128]; ctx.scene.add(mesh); hedgeTiles.set(t.key, mesh);
  }
  const inside = (r: number[], px: number, pz: number) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1]; if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) c = !c; } return c; };

  const m4 = new THREE.Matrix4(), col = new THREE.Color(), qy = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  /** Refill of the local texture, 8 rows of the class grid per frame, then one pass that turns the grid into the texture. kind = ground class mapped through KIND (2 = wg), plus .3 x the distance to paving in its fraction (on paving: minus the distance to its edge), height = ground y, b = how much grass grows (edges, bare earth, mulch). */
  const tileAt = (() => { let kx = NaN, kz = NaN, tl: TileData | undefined; return (x: number, z: number) => { const a = Math.floor(x / 256), b = Math.floor(z / 256); if (a !== kx || b !== kz || !tl?.live) { /* a tile that was not there yet, or was dropped, is looked up again */ kx = a; kz = b; tl = ctx.tiles.get(a + '_' + b); } return tl; }; })();
  const fillSlice = () => {
    for (let r = 0; r < 8 && fillRow < G; r++, fillRow++) {
      const z = fillOrg.y + fillRow - 2 + .5, inner = fillRow >= 2 && fillRow < LW + 2;
      for (let i = 0; i < G; i++) {
        const x = fillOrg.x + i - 2 + .5, c = ctx.surfaceAt(x, z), tl = tileAt(x, z); let kd = KIND[c] ?? 0;
        if (kd === 1 && tl) { const wg = (tl as any).wg as Uint8Array | undefined; if (wg && wg[(Math.floor(z - tl.oz)) * 256 + Math.floor(x - tl.ox)]) kd = 2; }
        const lk = tl && (tl as TileData & { lk?: Uint8Array }).lk;
        const land = lk?.length === 65536 ? lk[Math.floor(z-tl!.oz)*256+Math.floor(x-tl!.ox)] : 0;
        if (land===4) kd=0;
        if (land===7 && kd) kd=1;
        gK[fillRow * G + i] = kd;
        if (inner && i >= 2 && i < LW + 2) {
          const o = (fillRow - 2) * LW + (i - 2); gY[o] = ctx.heights.at(x, z) + (ctx.index.low.includes(c) ? 0 : ctx.index.kerb) - (c === 11 ? .6 : 0) - .01;
          let wv = 0, tone = 0; if (tl) { const gx = (tl as any).gx as Uint8Array | undefined, gn = (tl as any).gn as Uint8Array | undefined, gk = (tl as any).gk as Uint8Array | undefined, p = (Math.floor(z - tl.oz) * 256 + Math.floor(x - tl.ox)) * 4; if (gx) wv = Math.max(gx[p + 2] > 200 ? 255 : gx[p + 2], gx[p + 3] > 110 ? 255 : 0); if (gn && gk && kd === 4) tone = gn[p + 2] * 256 + gk[p + 2]; }
          { const gn = tl && ((tl as any).gn as Uint8Array | undefined); gE[o] = gn && c !== 10 ? (gn[(Math.floor(z - tl!.oz) * 256 + Math.floor(x - tl!.ox)) * 4 + 2] - 128) / 100 : -1.28; }
          gW[o] = wv; gT[o] = tone + (kd===4 ? land*65536 : 0);
        }
      }
    }
    if (fillRow >= G) {
      clearWalls(ctx,fillOrg.x-2,fillOrg.y-2,G,gK);
      const o = tex[fillIdx], d = o.image.data as Float32Array;
      for (let j = 0; j < LW; j++) for (let i = 0; i < LW; i++) {
        const k = (j * LW + i) * 4, g = (j + 2) * G + i + 2, kd = gK[g], rr = kd === 4 ? 2 : 1;
        const same = (a: number, b: number) => (gK[g + b * G + a] === kd ? 1 : 0) as number;
        d[k] = kd ? kd + Math.max(0, -gE[j * LW + i]) * .3 : Math.min(0, -gE[j * LW + i]); d[k + 1] = gY[j * LW + i];
        let cov = kd ? (same(rr, 0) + same(-rr, 0) + same(0, rr) + same(0, -rr)) / 4 : 1;
        const wv = gW[j * LW + i]; if (wv) cov *= 1 - Math.min(1, wv / 170); // bare earth under trunks, worn lips beside walks, mulch against walls
        d[k + 2] = cov; d[k + 3] = gT[j * LW + i];
      }
      o.needsUpdate = true; org[fillIdx].copy(fillOrg); live = fillIdx; fillIdx = 1 - fillIdx; GU.tL.value = o; GU.uOrg.value.copy(fillOrg);
    }
  };

  return {
    name: 'flora',
    init() {
      const L = q === 'low', M = q === 'medium';
      // [cell m, instances per side, ring from-to m, card width, tuft height, cards, keep fraction of wild grass / crops]
      if (phone && (L || M)) { // a phone below 'high': a third of the grass cards (about 40,000 triangles in place of 100,000), the tufts a little wider so the lawn still closes up
        addRing(.15, 64, [0, 5.2], .26, .06, 3, [.3, .18]);
        addRing(.34, 52, [3.8, 10], .6, .066, 2, [.6, .25]);
        addRing(1.1, 40, [8.5, 20], 1.6, .085, 2, [1, .75]);
        return;
      }
      addRing(L ? .13 : M ? .105 : .09, L ? 84 : M ? 104 : 124, [0, 6.4], .2, .06, 3, [.3, .18]);
      addRing(L ? .3 : M ? .25 : .21, L ? 64 : M ? 80 : 100, [4.4, 12], .46, .066, 2, [.6, .25]);
      if (!L) addRing(M ? .85 : .6, M ? 56 : 80, [9.5, M ? 22 : 23.5], 1.3, .085, 2, [1, .75]);
    },
    onTile(t: TileData) {
      hedges(t); const a = plants(t); if (!a.length) return; const n = a.length / 6, mesh = new THREE.InstancedMesh(sg, sm, n);
      for (let i = 0; i < n; i++) {
        const x = a[i * 6], z = a[i * 6 + 1], rx = a[i * 6 + 2], ry = a[i * 6 + 3], sp = a[i * 6 + 4], y = ctx.groundAt(t.ox + x, t.oz + z);
        qy.setFromAxisAngle(up, hash(i, t.tx, t.tz) * 6.28); m4.compose(ps.set(t.ox + x, y + ry * .35, t.oz + z), qy, sc.set(rx, ry, rx)); mesh.setMatrixAt(i, m4);
        col.copy(SHR[sp]).multiplyScalar(.85 + .3 * hash(i, 7, t.tx)); mesh.setColorAt(i, col);
      }
      mesh.receiveShadow = true; mesh.castShadow = false; mesh.computeBoundingSphere(); mesh.userData.c = [t.ox + 128, t.oz + 128]; ctx.scene.add(mesh); tiles.set(t.key, mesh);
    },
    offTile(t) { for (const map of [tiles, hedgeTiles]) { const m = map.get(t.key); if (m) { ctx.scene.remove(m); m.dispose(); map.delete(t.key); } } },
    update() {
      const p = ctx.player.pos, c = ctx.camera.position;
      GU.uCam.value.set(p.x, p.y, p.z);
      const now = ctx.uniforms.uTime.value; if (!(globalThis as any).CUSettings?.reduceMotion) GU.uT.value += now - clock; clock = now;
      // refresh the local texture when the rider is 10 m from its centre, a slice per frame
      if (fillRow >= G) { const cx = org[live].x + LW / 2, cz = org[live].y + LW / 2, gv = (ctx as any).gxVer ?? 0; if (Math.hypot(p.x - cx, p.z - cz) > 12 || ((ctx.tiles.size !== seen || gv !== gxSeen) && ctx.tiles.size > 0)) { seen = ctx.tiles.size; gxSeen = gv; fillOrg.set(Math.round(p.x - LW / 2), Math.round(p.z - LW / 2)); fillRow = 0; } }
      if (fillRow < G) fillSlice();
      const ready = org[live].x < 1e8;
      meshes.forEach((m, i) => { m.visible = ready && ctx.tiles.size > 0 && (fdbg < 0 || fdbg === i); });
      // shrubs: hide tiles that are far away
      for (const m of tiles.values()) { const d = Math.hypot(m.userData.c[0] - c.x, m.userData.c[1] - c.z); m.visible = d < 330; }
      for (const m of hedgeTiles.values()) m.visible = Math.hypot(m.userData.c[0] - c.x, m.userData.c[1] - c.z) < 500;
      skin.update(tiles, p.x, p.z); hedgeSkin.update(hedgeTiles, p.x, p.z);
    },
    dispose() { for (const m of meshes) { ctx.scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); } tex.forEach((t) => t.dispose()); hedgeSkin.dispose(); skin.dispose(); hg.dispose(); },
  };
}
