import { phone } from '../core/device';
import { staticTexture } from '../core/world_static';
import * as THREE from 'three';
import type { Ctx } from '../core/types';

/**
 * Materials for street furniture and the night-lighting contract.
 *
 * LIGHT BUFFER (for the ground, buildings and anything else that wants lamp light at night):
 *   import { LAMP_GLSL, lampUniforms } from './props';
 *   in onBeforeCompile:  Object.assign(shader.uniforms, lampUniforms);  and put LAMP_GLSL before main() in the fragment shader.
 *   then:  outgoingLight += lampLight(worldPos, worldNormal) * albedo / PI;
 *   (it is already scaled by how far the lamps are switched on, so it is zero by day). The same uniforms are on ctx.uniforms.uLamps.
 * The 16 nearest lamps to the rider are kept in uLamps (xyz = lamp head, w = strength), refreshed a few times a second.
 */
export const NLAMP = 16;
/** about 3000 K warm white (linear RGB): the colour of the LED and high-pressure sodium heads that light these streets */
export const LAMP_COLOUR = [1, .64, .34] as const;
export const lampUniforms = { uLamps: { value: Array.from({ length: NLAMP }, () => new THREE.Vector4(0, -1e4, 0, 0)) }, uLampCol: { value: new THREE.Vector3(...LAMP_COLOUR) },
  /** the rider's headlight on roads, paint, kerbs and walls: position and strength (0 by day), heading (x, z). Written by sky.ts every frame. */ uBeam: { value: new THREE.Vector4(0, -1e4, 0, 0) }, uBeamD: { value: new THREE.Vector2(0, -1) } };
export const LAMP_GLSL = /* glsl */ `
uniform vec4 uLamps[${NLAMP}]; uniform vec3 uLampCol; uniform vec4 uBeam; uniform vec2 uBeamD;
// strength of one lamp head at squared distance r2: a real fall-off (about 1/r2 beyond 4 m), cut softly at 45 m. Round 1 had 1/(1.5+0.02 r2), nearly flat to 10 m: every wall near a lamp was lit like day.
float lampAtt(vec4 L,float r2){ return 2.5*L.w/(2.+r2*.1)*(1.-smoothstep(900.,2000.,r2)); }
// Two overlapping lobes: a pool on the path and a wider, weaker skirt.
// The rig's spot supplies direct light on upright surfaces, including people.
float beamLight(vec3 p, vec3 n){
  vec3 d=p-uBeam.xyz; float a=dot(d.xz,uBeamD);
  if(a<=1.2||a>=19.) return 0.;
  float w=dot(d.xz,vec2(-uBeamD.y,uBeamD.x))/(.53+.18*a);
  float lens=exp(-w*w*1.35)+.22*exp(-w*w*.26);
  float pool=smoothstep(1.2,4.,a)*(1.-.52*smoothstep(5.,14.,a))*(1.-smoothstep(12.,19.,a));
  float up=smoothstep(.45,.94,n.y)*(1.-smoothstep(-.4,.45,d.y));
  float side=.28*max(-dot(n.xz,uBeamD),0.)*(1.-smoothstep(-.7,.6,d.y));
  return uBeam.w*pool*lens*max(up,side);
}
vec3 lampLight(vec3 p, vec3 n){
  vec3 s=vec3(0.);
  for(int i=0;i<${NLAMP};i++){ vec4 L=uLamps[i]; if(L.w<=0.) continue;
    vec3 d=L.xyz-p; float r2=dot(d,d), inv=inversesqrt(r2+.01); vec3 l=d*inv;
    float cone=smoothstep(.04,.5,l.y);                          // a head hangs above and throws light down and out; nothing goes up
    s+=lampAtt(L,r2)*cone*(max(dot(n,l),0.)*.9+.08);            // diffuse plus a little bounce so faces turned away are not black
  }
  s*=uLampCol; if(uBeam.w>0.) s+=vec3(1.,1.01,1.03)*beamLight(p,n);
  s*=.68/(1.+.75*max(s.r,max(s.g,s.b))); // where pools overlap the sum rolls off, so pale concrete keeps its joints
  return s;
}`;

const SLOTS = ['metal', 'wood', 'concrete', 'brick', 'stone', 'rust'];
/** uv repeats per metre, whether the colour map is normalised to its mean (painted metal takes the vertex colour as paint) */
const SCALE = [1.8, 1.6, .9, 1.1, .7, 1.4], NORM = [1, 0, 0, 0, 0, 0], BOOST = [1, 1.9, 1.35, 1.1, 1.25, 1];
const base = new URL('models/props/', document.baseURI).href;

async function loadArrays(size: number, aniso: number) {
  const bmp = async (u: string) => createImageBitmap(await (await fetch(base + u)).blob(), { resizeWidth: size, resizeHeight: size, colorSpaceConversion: 'none' });
  const gain: THREE.Vector3[] = [];
  const mk = async (sfx: string, srgb: boolean) => {
    const c = new OffscreenCanvas(size, size), g = c.getContext('2d', { willReadFrequently: true })!, d = new Uint8Array(size * size * 4 * SLOTS.length), im = await Promise.all(SLOTS.map((s) => bmp(`${s}_${sfx}.webp`)));
    im.forEach((b, i) => { g.drawImage(b, 0, 0); const px = g.getImageData(0, 0, size, size).data; d.set(px, i * size * size * 4); b.close();
      if (sfx === 'c') { const m = [0, 0, 0]; let n = 0; for (let k = 0; k < px.length; k += 244) { for (let c = 0; c < 3; c++) m[c] += Math.pow(px[k + c] / 255, 2.2); n++; } gain[i] = new THREE.Vector3(...m.map((v) => (NORM[i] ? 1 / Math.max(v / n, .02) : BOOST[i]))); } });
    const t = new THREE.DataArrayTexture(d, size, size, SLOTS.length); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  const [c, n, a] = await Promise.all([mk('c', true), mk('n', false), mk('a', false)]); return { c, n, a, gain };
}

export async function createMaterials(ctx: Ctx, atlas: THREE.Texture, sig: THREE.Texture) {
  const lo = phone || ctx.quality === 'low', arr = await loadArrays(lo ? 256 : 512, 8);
  for (const texture of [arr.c, arr.n, arr.a]) staticTexture(texture);
  const shared = { uNight: ctx.uniforms.uNight, uTime: ctx.uniforms.uTime, uSig: { value: sig }, /** how far the eye has opened (1 at noon, about 7 at night), written by props.ts: a signal lamp divides by it, so that it keeps its colour at every hour */ uEye: { value: 1 }, ...lampUniforms };
  const vert = (s: THREE.WebGLProgramParametersWithUniforms, props: boolean) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;${props ? 'attribute vec4 aC; attribute vec2 aE; varying vec4 vC; varying vec2 vEm; varying vec2 vUvP;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;${props ? 'vC=aC; vEm=aE; vUvP=uv;' : ''}`);
  };
  const night = `float lampOn=smoothstep(.08,.4,uNight);`;
  /** painted PBR props: texture arrays by layer, per-vertex tint, emissive lens modes */
  const props = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .7, metalness: 0 });
  props.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { tC: { value: arr.c }, tN: { value: arr.n }, tA: { value: arr.a }, uScale: { value: SCALE }, uGain: { value: arr.gain } });
    vert(s, true);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray tC,tN,tA; uniform float uScale[6]; uniform vec3 uGain[6]; uniform float uNight,uEye; uniform sampler2D uSig; ${LAMP_GLSL}
varying vec3 vWP; varying vec4 vC; varying vec2 vEm; varying vec2 vUvP;`)
      .replace('#include <color_fragment>', `
int ly=int(vC.a*255.+.5); int li=min(ly,5); vec2 tuv=vUvP*uScale[li]; vec3 tp=vec3(tuv,float(li));
vec3 tcol=texture(tC,tp).rgb, tarm=texture(tA,tp).rgb, tnm=texture(tN,tp).xyz*2.-1.;
vec3 tone=tcol*uGain[li];if(ly==0)tone=vec3(mix(1.,dot(tone,vec3(.333)),.45));   // paint and zinc have one colour: the photo gives wear, not hue (its channels, levelled one by one, made pink and blue blotches)
diffuseColor.rgb*=ly<6? vC.rgb*tone : vC.rgb;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor=ly<6? clamp(ly==0? mix(.55,tarm.g,.4) : tarm.g*.9+.05,.12,1.) : (ly==6||ly==10? .16 : ly==7? .9 : ly==9? .85 : int(vEm.x+.5)==2? .3 : .5);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor=ly==0? .3 : ly==5? tarm.b*.7 : 0.;`)
      .replace('#include <normal_fragment_maps>', `
if(ly<6){ vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition); vec2 st0=dFdx(tuv),st1=dFdy(tuv); vec3 N=normal; vec3 q1p=cross(q1,N),q0p=cross(N,q0);
  vec3 T=q1p*st0.x+q0p*st1.x, B=q1p*st0.y+q0p*st1.y; float det=max(dot(T,T),dot(B,B)); float sc=det==0.?0.:inversesqrt(det);
  normal=normalize(mat3(T*sc,B*sc,N)*vec3(tnm.xy*.8,tnm.z)); }`)
      .replace('#include <aomap_fragment>', `float occ=ly<6? mix(1.,tarm.r,.85):1.; reflectedLight.indirectDiffuse*=occ; reflectedLight.indirectSpecular*=occ;`)
      .replace('#include <emissivemap_fragment>', `${night}
if(ly==8){ int m=int(vEm.x+.5); float k=0.; if(m==1) k=lampOn; else if(m==2){ int id=int(vEm.y+.5); k=texelFetch(uSig,ivec2(id&127,id>>7),0).r; } else if(m==3) k=1.;
  totalEmissiveRadiance+=vC.rgb*(m==2?mix(1.7,2.4,uNight)/uEye:m==1?4.:2.5)*k; diffuseColor.rgb*=m==2?.02:.25+.75*(1.-k); /* a signal lens is dark tinted glass; only its lamp gives it colour, and never so much that the colour burns out to white */ }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ vec3 wn=normalize((vec4(normal,0.)*viewMatrix).xyz); reflectedLight.directDiffuse+=lampLight(vWP,wn)*diffuseColor.rgb*RECIPROCAL_PI; }`);
  };
  props.customProgramCacheKey = () => 'props-v2';
  /** see-through parts: shelter panes (layer 10) and chain-link (layer 11), one blended mesh per tile. aE holds the size of the pane in cm; uv runs in metres from its corner. */
  const clear = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .06, metalness: 0, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide });
  clear.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared); vert(s, true);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${LAMP_GLSL}\nvarying vec3 vWP; varying vec4 vC; varying vec2 vEm; varying vec2 vUvP;`)
      .replace('#include <color_fragment>', `
int kindC=int(vC.a*255.+.5);bool link=kindC>=11; vec2 size=vEm*.01; float cov=0.,rim=0.; vec2 fw=max(fwidth(vUvP),vec2(1e-5));
if(kindC==12){
  // iron fence: 19 mm pickets every 12 cm between two rails
  float q=vUvP.x/.12,w=max(fwidth(q),1e-5),k=clamp((.079-abs(fract(q)-.5))/w+.5,0.,1.)*min(1.,.158/w);k=mix(k,.158,smoothstep(.35,1.,w));
  float r1=min(abs(vUvP.y-.16),abs(size.y-.14-vUvP.y));cov=max(k*step(.05,vUvP.y),clamp((.019-r1)/fw.y+.5,0.,1.)*min(1.,.038/fw.y));
}else if(link){
  // 5 cm mesh of 3.6 mm wire, a tube along the top and a tension wire at the foot. Wire thinner than a pixel gives that pixel its share, far off an even veil
  vec2 q=vec2(vUvP.x+vUvP.y,vUvP.x-vUvP.y)*.7071/.05, w=max(fwidth(q),vec2(1e-5)), d=.5-abs(fract(q)-.5), k=clamp((.036-d)/w+.5,0.,1.)*min(vec2(1.),.072/w);
  k=mix(k,vec2(.072),smoothstep(.35,1.,w)); cov=1.-(1.-k.x)*(1.-k.y);
  float top=size.y-vUvP.y; cov=max(cov,clamp((.042-top)/fw.y+.5,0.,1.)*min(1.,.042/fw.y)); cov=max(cov,clamp((.004-abs(vUvP.y-.06))/fw.y+.5,0.,1.)*min(1.,.008/fw.y));
}else{ vec2 e=min(vUvP,size-vUvP); rim=1.-smoothstep(.006,.010+max(fw.x,fw.y),min(e.x,e.y)); }
diffuseColor.rgb=kindC==12? vec3(.02,.02,.022) : link? vec3(.34,.35,.36) : mix(vec3(.10,.16,.15),vec3(.16,.36,.30),rim);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=link? .5 : .05;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=link? .3 : 0.;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ vec3 wn=normalize((vec4(normal,0.)*viewMatrix).xyz); reflectedLight.directDiffuse+=lampLight(vWP,wn)*diffuseColor.rgb*RECIPROCAL_PI; }`)
      .replace('#include <opaque_fragment>', `
// glass: the street behind, a slight green tint and a film of dust, the sky mirrored more at a flat angle, a pale green cut edge
{ vec3 body=reflectedLight.directDiffuse+reflectedLight.indirectDiffuse, shine=reflectedLight.directSpecular+reflectedLight.indirectSpecular;
  float nv=abs(dot(normal,normalize(vViewPosition))), fr=.04+.96*pow(1.-nv,5.), a=link? cov : clamp(max(mix(.10,.62,rim),fr*.9),0.,1.);
  vec3 lit=link? (body+shine)*cov : body*mix(.10,.62,rim)+shine*1.6;
  if(a<.004)discard; gl_FragColor=vec4(lit/a,a); }`);
  };
  clear.customProgramCacheKey = () => 'props-clear-v1';
  /** atlas signs: painted sheeting, a touch glossy, readable at night near lamps */
  const signs = new THREE.MeshStandardMaterial({ map: atlas, roughness: .42, metalness: 0, side: THREE.FrontSide });
  signs.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared); vert(s, false);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uNight; ${LAMP_GLSL}\nvarying vec3 vWP;`)
      .replace('#include <emissivemap_fragment>', `float lampOn=smoothstep(.08,.4,uNight); totalEmissiveRadiance+=diffuseColor.rgb*.05*lampOn;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ vec3 wn=normalize((vec4(normal,0.)*viewMatrix).xyz); reflectedLight.directDiffuse+=lampLight(vWP,wn)*diffuseColor.rgb*RECIPROCAL_PI; }`);
  };
  signs.customProgramCacheKey = () => 'signs-v1';
  /** additive glow billboards, light pools on the ground and lit signal lenses */
  const fx = new THREE.ShaderMaterial({
    uniforms: { ...shared, uFar: { value: 700 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `attribute vec2 aQ; attribute vec3 aA; attribute vec3 aK; attribute vec2 aE; uniform float uNight,uFar,uEye; uniform sampler2D uSig; varying vec2 vQ; varying vec3 vK; varying float vI,vT;
void main(){
  int m=int(aE.x+.5); float on=1.; if(m==1) on=smoothstep(.08,.4,uNight); else if(m==2){ int id=int(aE.y+.5); on=texelFetch(uSig,ivec2(id&127,id>>7),0).r*smoothstep(.2,1.,uNight)*1.6/uEye; }
  vec3 cw=(modelMatrix*vec4(position,1.)).xyz; float d=distance(cw,cameraPosition), R=aA.x; vT=aA.y;
  float fade=aA.y<.5? 1.-smoothstep(uFar*.8,uFar,d) : (1.-smoothstep(uFar*.6,uFar*.9,d))*mix(.3,1.,smoothstep(35.,75.,d));   // near the rider the light buffer lights the ground itself; further out only this pool does
  vQ=aQ; vK=aK; vI=on*fade*aA.z; if(vI<.002){ gl_Position=vec4(2.,2.,2.,1.); return; }
  if(aA.y<.5){ vec4 mv=modelViewMatrix*vec4(position,1.); mv.xy+=aQ*R*(1.+.012*(m==2? max(d-50.,0.) : d)); /* the halo of a signal lamp stays off the lens above and below it while the lenses can be told apart */ gl_Position=projectionMatrix*mv; }
  else gl_Position=projectionMatrix*modelViewMatrix*vec4(position+vec3(aQ.x*R,0.,aQ.y*R),1.);
}`,
    fragmentShader: `varying vec2 vQ; varying vec3 vK; varying float vI,vT;
void main(){ float r=length(vQ); if(r>1.) discard; float f= vT<.5? pow(1.-r,2.4)+.6*pow(1.-r,12.) : pow(1.-r,1.7);
  // pools are shaped by a warm falloff, glows by a hot core
  gl_FragColor=vec4(vK*vI*f,0.); }`   /* alpha 0: the scene alpha carries the wet-road mask (post.ts) */,
  });
  return { props, signs, clear, fx, shared };
}
