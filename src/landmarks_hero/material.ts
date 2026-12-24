import { landmarkJSON } from './format';
import { loadBitmap } from '../core/deadline';
import { PHONE_TEX } from '../core/phone_assets';
import * as THREE from 'three';
import type { Ctx } from '../core/types';
import { LAMP_GLSL, lampUniforms } from '../systems/props';
import { FAR_GLOW, INTERIOR } from './interior';
/** Materials for hero models: texture arrays built a layer per frame, one program and one material per (building, level): the slot of a vertex (aSlot) picks its row in a small table, so a level is one draw call. */
export interface SlotDef { tex: string | null; tile: number; tint: number[]; rgb: string; rough: number[]; metal: number; ns: number; glass?: number; emit?: number[] }
export const BASE = new URL('landmarks/hero/', document.baseURI).href;
const TEX = new URL('tex/', document.baseURI).href;
export interface Floods { p: { value: THREE.Vector4[] }; d: { value: THREE.Vector4[] }; c: { value: THREE.Vector3 } }
export interface LevelUniforms { fade: { value: number }; flip: { value: number }; floods: Floods; pal: { value: THREE.Vector3[] }; /** halls behind glass, model space: corner and storey height, corner and tone */ hallA: { value: THREE.Vector4[] }; hallB: { value: THREE.Vector4[] }; /** model origin in the world */ org: { value: THREE.Vector3 }; /** 1 when tools/hero/glass.mjs prepared the windows */ rooms: { value: number }; /** slot number of glass, -1 none */ glass: { value: number } }
/** slots a model may have */ const MAX = 16;

const VERT_DECL = 'attribute vec2 uvq;attribute vec2 aSh;attribute float aSlot;flat varying float vSl;varying vec2 vHu;varying vec2 vHs;varying vec3 vHw;varying vec3 vHn;';
const VERT_BODY = 'vSl=aSlot;vHu=uvq*.01;vHs=aSh;vHw=(modelMatrix*vec4(transformed,1.)).xyz;vHn=normalize(mat3(modelMatrix)*objectNormal);';
const DITHER = 'float hd=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));if(uFlip>.5)hd=1.-hd;if(uFade<.999&&hd>=uFade)discard;';
const NIGHT = 'float hN=smoothstep(.08,.5,uNight);';
const FLOOD = `for(int i=0;i<4;i++){vec4 fp=uFlP[i];if(fp.w<=0.)continue;vec3 d=fp.xyz-vHw;float r2=dot(d,d);vec3 l=d*inversesqrt(r2+.01);float cs=dot(-l,uFlD[i].xyz);float sp=smoothstep(uFlD[i].w,uFlD[i].w+.12,cs);outgoingLight+=diffuseColor.rgb*uFlC*fp.w*sp*max(dot(hn,l),0.)/(1.+r2*.004)*hN/3.14159;}`;
/** daylight in a room beside the window, against white paper in the sun = 1 */ const DAY_IN = '.055';
const NEAR_FRAG = {
  decl: `precision highp sampler2DArray;uniform sampler2DArray tC,tN,tA;uniform float uFade,uFlip,uNight,uRooms;uniform vec3 uFlC,uOrg;uniform vec4 uFlP[4],uFlD[4],uHallA[2],uHallB[2],uSA[${MAX}],uSB[${MAX}],uSC[${MAX}];uniform float uSD[${MAX}];flat varying float vSl;
varying vec2 vHu;varying vec2 vHs;varying vec3 vHw;varying vec3 vHn;${LAMP_GLSL}
${INTERIOR}`,
  clip: `${DITHER}int si=int(vSl+.5);vec4 sA=uSA[si],sB=uSB[si],sC=uSC[si];float uLayer=sA.x,uTile=sA.y,uMetal=sA.z,uNS=sA.w;vec2 uRough=vec2(sC.w,uSD[si]);bool gl=sB.w>.5;vec2 huv=vec2(vHu.x,-vHu.y)/uTile;${NIGHT}vec3 hEm=sC.rgb*hN;`,
  map: `vec3 hAlb=uLayer<0.?vec3(1.):texture(tC,vec3(huv,uLayer)).rgb;diffuseColor.rgb*=hAlb*sB.rgb;
if(gl){diffuseColor.rgb=vec3(.012,.015,.017);hEm=winRoom(.12+.88*hN,(1.-smoothstep(0.,.75,uNight))*${DAY_IN})*vec3(.80,.86,.83);}`,
  rough: 'float roughnessFactor=clamp(uLayer<0.?uRough.y:texture(tA,vec3(huv,uLayer)).g*uRough.x+uRough.y,.04,1.);',
  metal: 'float metalnessFactor=uMetal;',
  normal: `if(uNS>0.&&uLayer>=0.){vec3 dp1=dFdx(-vViewPosition),dp2=dFdy(-vViewPosition);vec2 du1=dFdx(huv),du2=dFdy(huv);vec3 p2=cross(dp2,normal),p1=cross(normal,dp1);vec3 T=p2*du1.x+p1*du2.x,B=p2*du1.y+p1*du2.y;float iv=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20));
vec3 mN=texture(tN,vec3(huv,uLayer)).xyz*2.-1.;mN.xy*=uNS;normal=normalize(mat3(T*iv,B*iv,normal)*mN);}`,
  ao: `float hao=gl?1.:vHs.x*(uLayer<0.?1.:mix(1.,texture(tA,vec3(huv,uLayer)).r,.6));reflectedLight.indirectDiffuse*=hao;reflectedLight.indirectSpecular*=mix(1.,hao,.5);`,
  emit: 'totalEmissiveRadiance+=hEm;',
  /* coated double glazing mirrors about 11 % of the sky from the front, more at a flat angle */ spec: 'if(gl){material.specularColor=vec3(.115);material.specularColorBlended=vec3(.115);}', env: 'if(gl)radiance*=1.35;',
  out: `{vec3 hn=normalize(vHn);outgoingLight+=lampLight(vHw,hn)*diffuseColor.rgb/3.14159*hao;${FLOOD}}`,
};
const FAR_FRAG = {
  decl: `uniform float uFade,uFlip,uNight,uGl;uniform vec3 uPal[16];flat varying float vSl;varying vec2 vHs;varying vec3 vHw;varying vec3 vHn;${FAR_GLOW}`,
  clip: DITHER,
  map: 'diffuseColor.rgb*=uPal[int(vHs.y*255.+.5)];',
  rough: 'float roughnessFactor=.85;', metal: 'float metalnessFactor=0.;', normal: '', ao: 'float hao=vHs.x;reflectedLight.indirectDiffuse*=hao;', emit: `if(uGl>=0.&&abs(vHs.y*255.-uGl)<.5){${NIGHT}if(hN>0.)totalEmissiveRadiance+=farGlow()*hN;}`, spec: '', env: '', out: '',
};

/** A browser may still hold the slot table of an earlier visit: a slot it does not know takes the plain one of its family (bronze_statue: bronze), so a statue is never stone. */
const slotOf = (slots: Record<string, SlotDef>, name = ''): SlotDef => slots[name] ?? slots[name.split('_')[0]] ?? slots['concrete'];

export class HeroMaterials {
  slots: Record<string, SlotDef> = {};
  arr?: { c: THREE.DataArrayTexture; n: THREE.DataArrayTexture; a: THREE.DataArrayTexture };
  layers: string[] = [];
  ready = false; building?: Promise<void>; lastUse = 0;
  constructor(private ctx: Ctx, private frame: () => Promise<void>) {}
  async loadSlots() { if (Object.keys(this.slots).length) return; this.slots = (await landmarkJSON(BASE + 'slots.json')).slots; this.layers = [...new Set(Object.values(this.slots).map((s) => s.tex).filter(Boolean) as string[])]; }
  /** Builds the three texture arrays one layer per frame; resolves when every layer is on the GPU. */
  ensure(): Promise<void> {
    this.lastUse = performance.now(); if (this.ready) return Promise.resolve();
    return (this.building ??= this.build().catch(error => { this.building = undefined; throw error; }));
  }
  private async build() {
    await this.loadSlots(); const size = this.ctx.quality === 'low' ? 256 : 512, N = this.layers.length, tex: THREE.DataArrayTexture[] = [];
    const side = (sfx: string) => Math.min(size, PHONE_TEX?.[sfx] ?? size); // phone: 512 colour, 256 normal and AO/roughness (smaller files in tex/p/)
    // download and decode together (6 at a time), then upload one layer per frame
    const want = ['c', 'n', 'a'].flatMap((sfx) => this.layers.map((l) => [`${TEX}${l}_${sfx}.webp`, side(sfx)] as const)), got = new Map<string, Promise<ImageBitmap>>(), lanes: Promise<unknown>[] = Array.from({ length: 6 }, () => Promise.resolve());
    want.forEach(([u, px], i) => { const p = lanes[i % 6].then(async () => loadBitmap(u, { resizeWidth: px, resizeHeight: px, colorSpaceConversion: 'none' })); got.set(u, p); lanes[i % 6] = p.catch(() => {}); });
    try {
      for (const [sfx, srgb] of [['c', true], ['n', false], ['a', false]] as const) {
        const size = side(sfx), cv = new OffscreenCanvas(size, size), g = cv.getContext('2d', { willReadFrequently: true })!;
        const d = new Uint8Array(size * size * 4 * N), t = new THREE.DataArrayTexture(d, size, size, N); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        for (let i = 0; i < N; i++) {
          const bmp = await got.get(`${TEX}${this.layers[i]}_${sfx}.webp`)!;
          if (i % 4 === 3) await this.frame(); g.drawImage(bmp, 0, 0); d.set(g.getImageData(0, 0, size, size).data, i * size * size * 4); bmp.close();
        }
        // one upload and one mipmap pass per array: uploading layer by layer regenerated the mipmaps of the whole array each time (150 to 430 ms stalls near Altgeld)
        tex.push(t); t.needsUpdate = true; this.ctx.renderer.initTexture(t); await this.frame();
      }
    } catch (error) {
      for (const t of tex) t.dispose();
      for (const image of got.values()) void image.then(b => b.close(), () => {});
      throw error;
    }
    this.arr = { c: tex[0], n: tex[1], a: tex[2] }; this.ready = true;
    for (const t of tex) { (t.image as any).data = null; t.layerUpdates.clear(); }   // GPU holds it now
  }
  /** Frees the arrays (call when no building is resident). */
  free() { if (!this.arr) return; for (const t of Object.values(this.arr)) t.dispose(); this.arr = undefined; this.ready = false; this.building = undefined; }
  shared(): Record<string, THREE.IUniform> { return { ...(this.arr ? { tC: { value: this.arr.c }, tN: { value: this.arr.n }, tA: { value: this.arr.a } } : {}), /* the far palette material needs no textures */ uNight: this.ctx.uniforms.uNight, ...lampUniforms }; }
  /** The material of one level: textured PBR and glass for every slot in `names`, or the far palette material. */
  make(names: string[], far: boolean, lu: LevelUniforms): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }), sh = this.shared(), F = far ? FAR_FRAG : NEAR_FRAG, A: THREE.Vector4[] = [], B: THREE.Vector4[] = [], C: THREE.Vector4[] = [], D: number[] = [];
    for (let i = 0; i < MAX; i++) {
      const def = slotOf(this.slots, names[i]), flat = new THREE.Color(def.rgb), tint = def.tex ? def.tint : [flat.r, flat.g, flat.b], e = def.emit ?? [0, 0, 0];
      A.push(new THREE.Vector4(def.tex ? this.layers.indexOf(def.tex) : -1, def.tile || 1, def.metal, def.tex ? def.ns : 0)); B.push(new THREE.Vector4(tint[0], tint[1], tint[2], def.glass ?? 0)); C.push(new THREE.Vector4(e[0], e[1], e[2], def.rough[0])); D.push(def.rough[1]);
    }
    const own = { uSA: { value: A }, uSB: { value: B }, uSC: { value: C }, uSD: { value: D }, uFade: lu.fade, uFlip: lu.flip, uFlP: lu.floods.p, uFlD: lu.floods.d, uFlC: lu.floods.c, uPal: lu.pal, uHallA: lu.hallA, uHallB: lu.hallB, uOrg: lu.org, uRooms: lu.rooms, uGl: lu.glass };
    m.customProgramCacheKey = () => (far ? 'hero-far' : 'hero-near');
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, sh, own);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_DECL}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BODY}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${F.decl}`).replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${F.clip}`)
        .replace('#include <map_fragment>', F.map).replace('#include <roughnessmap_fragment>', F.rough).replace('#include <metalnessmap_fragment>', F.metal)
        .replace('#include <normal_fragment_maps>', F.normal).replace('#include <aomap_fragment>', F.ao).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${F.emit}`).replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${F.spec}`).replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${F.env}`).replace('#include <opaque_fragment>', `${F.out}\n#include <opaque_fragment>`);
    };
    return m;
  }
}
export function palette(slots: Record<string, SlotDef>, names: string[]): THREE.Vector3[] {
  const p = Array.from({ length: 16 }, () => new THREE.Vector3(.5, .5, .5)); names.slice(0, 16).forEach((n, i) => { const c = new THREE.Color(slotOf(slots, n)?.rgb ?? '#888888'); p[i].set(c.r, c.g, c.b); }); return p;
}
export const proxyMaterial = () => { const m = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); return m; };
