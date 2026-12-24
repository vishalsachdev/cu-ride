import * as THREE from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { phone } from '../core/device';
import type { Ctx, System } from '../core/types';
import { lampUniforms } from './props_mat';
import { DATA } from '../core/world';
import { air, cloudMapCPU, installAir, loadShops, pickShops } from './sky_air';
import { BASE, CIRRUS, VPOW, createSkyMaps } from './sky_clouds';
import { createWeather } from './weather';

installAir(); // before any program is built

/**
 * Light and sky. Early October (day 278) at 40.11 N, 88.23 W, clock time is US Central Daylight Time.
 * - sun path from the usual declination / equation-of-time formulas
 * - sky: single-scattering atmosphere (Rayleigh + Mie, Earth shadow gives real twilight) with volumetric clouds, drawn a slice per frame into maps (sky_clouds.ts); sun disc, moon, stars and rainbow on top
 * - moving cloud shade, haze towards the sun and ground mist in every material (sky_air.ts); weather with a course of its own (weather.ts)
 * - three's native two-cascade SunLight shadow (works in every material, including onBeforeCompile ones)
 * - a small PMREM of the same sky as ambient light, rebuilt only when the hour moves
 */
const LAT = (40.11 * Math.PI) / 180, LON = -88.23, DOY = 278, D2R = Math.PI / 180;
// scattering constants shared by the shader and the CPU copy (fog colour, sun colour)
const RE = 6371e3, RA = 6471e3, HR = 8e3, HM = 1.2e3, BR = [5.8e-6, 13.5e-6, 33.1e-6], BM = 21e-6, SUN_I = 22;
// ozone (Chappuis band) takes green and red out of long slant paths: the sky stays blue at dusk and the horizon goes pink instead of green-yellow. Layer centred at 25 km, 15 km of effective thickness; slant factor of a thin shell
const BO = [0.65e-6, 1.881e-6, 0.085e-6], HO = 15000, RO = RE + 25000;
const ozoneSec = (r: number, cosZ: number) => 1 / Math.sqrt(Math.max(1e-3, 1 - ((r * r) / (RO * RO)) * (1 - cosZ * cosZ)));
/** sun units: the DirectionalLight intensity of a clear noon sun, and the matching sky radiance scale */
const SUN_E = 3.4, SKY_K = 0.4, /** strength of the bike headlight on the road */ BEAM = 2;
declare module '../core/types' { interface Env { nightFill?: number } }

// The rig supplies position, pitch and the 0..22 dimmer in both views. Spread its
// flux over the full lens and limit near-field intensity on leaves and clothing.
export function focusHeadlight(light: THREE.SpotLight) {
  light.color.setRGB(.11, .111, .113);
  light.angle = .49; light.penumbra = 1; light.distance = 20; light.decay = .42;
  light.target.position.set(.09, -.16, -9);
}

/** Solar position: unit vector in the world frame (+x east, +z south, +y up). Hour is CDT clock time. */
export function solar(hour: number, doy = DOY, out = new THREE.Vector3()): THREE.Vector3 {
  const dec = -23.44 * D2R * Math.cos(((2 * Math.PI) / 365) * (doy + 10)), B = ((2 * Math.PI) / 364) * (doy - 81);
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B); // minutes
  const solarTime = hour + (4 * (LON + 75) + eot) / 60, H = (solarTime - 12) * 15 * D2R; // CDT is UTC-5: zone meridian 75 W
  const sinEl = Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H);
  const east = -Math.cos(dec) * Math.sin(H), north = Math.sin(dec) * Math.cos(LAT) - Math.cos(dec) * Math.sin(LAT) * Math.cos(H);
  return out.set(east, sinEl, -north).normalize();
}

/** Same atmosphere as the shader, one direction. Returns linear rgb radiance (before SKY_K). */
export function scatterCPU(d: THREE.Vector3, s: THREE.Vector3, cam = 50, N = 24, NL = 6): number[] {
  const oy = RE + cam, b = oy * d.y, t1 = -b + Math.sqrt(b * b - (oy * oy - RA * RA));
  let oR = 0, oM = 0, oO = 0, prev = 0; const sr = [0, 0, 0], sm = [0, 0, 0], mu = d.dot(s), g = 0.76;
  const pR = (3 / (16 * Math.PI)) * (1 + mu * mu), pM = ((3 / (8 * Math.PI)) * ((1 - g * g) * (1 + mu * mu))) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * mu, 1.5));
  for (let i = 0; i < N; i++) {
    const e = t1 * Math.pow((i + 1) / N, 2.5), dt = e - prev, tm = prev + dt / 2; prev = e;
    const px = d.x * tm, py = oy + d.y * tm, pz = d.z * tm, h = Math.hypot(px, py, pz) - RE, hr = Math.exp(-h / HR) * dt, hm = Math.exp(-h / HM) * dt; oR += hr; oM += hm; oO += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * dt;
    const bb = px * s.x + py * s.y + pz * s.z, cc = px * px + py * py + pz * pz - RE * RE, hit = bb * bb - cc; if (hit > 0 && -bb - Math.sqrt(hit) > 0) continue; // Earth shadow
    const lb = bb, lc = px * px + py * py + pz * pz - RA * RA, lt = -lb + Math.sqrt(lb * lb - lc), ls = lt / NL; let lR = 0, lM = 0;
    for (let j = 0; j < NL; j++) { const k = ls * (j + 0.5), hq = Math.hypot(px + s.x * k, py + s.y * k, pz + s.z * k) - RE; lR += Math.exp(-hq / HR) * ls; lM += Math.exp(-hq / HM) * ls; }
    const lO = HO * ozoneSec(Math.hypot(px, py, pz), (px * s.x + py * s.y + pz * s.z) / Math.hypot(px, py, pz));
    for (let c = 0; c < 3; c++) { const att = Math.exp(-(BR[c] * (oR + lR) + BM * 1.1 * (oM + lM) + BO[c] * (oO + lO))); sr[c] += att * hr; sm[c] += att * hm; }
  }
  return [0, 1, 2].map((c) => SUN_I * (sr[c] * BR[c] * pR + sm[c] * BM * pM));
}
/** Direct sun colour at the ground: transmittance along the sun ray. */
function sunTransmit(elIn: number, alt = 50): number[] {
  const el = Math.max(elIn, 0.0005 - (alt > 100 ? Math.acos(RE / (RE + alt)) : 0)), sd = Math.sin(el), cd = Math.cos(el), oy = RE + alt, b = oy * sd, t1 = -b + Math.sqrt(b * b - (oy * oy - RA * RA)); let oR = 0, oM = 0; const n = 24, oO = HO * ozoneSec(oy, sd);
  for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * t1, h = Math.hypot(cd * t, oy + sd * t) - RE; oR += Math.exp(-h / HR) * (t1 / n); oM += Math.exp(-h / HM) * (t1 / n); }
  return BR.map((r, c) => Math.exp(-(r * oR + BM * 1.1 * oM + BO[c] * oO)));
}

/** Tileable value-noise textures: R large cloud masses, G medium, B fine. */
function noiseTexture(n = 256): THREE.DataTexture {
  const px = new Uint8Array(n * n * 4), hash = (x: number, y: number, s: number) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const vnoise = (u: number, v: number, L: number, s: number) => { const x = u * L, y = v * L, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), f = (a: number, b: number) => hash(((a % L) + L) % L, ((b % L) + L) % L, s);
    return (f(ix, iy) * (1 - sx) + f(ix + 1, iy) * sx) * (1 - sy) + (f(ix, iy + 1) * (1 - sx) + f(ix + 1, iy + 1) * sx) * sy; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) {
    let a = 0, w = 0.5, tot = 0; for (let o = 0; o < 5; o++) { a += w * vnoise(x / n, y / n, 4 << o, c * 17 + o); tot += w; w *= 0.5; }
    px[(y * n + x) * 4 + c] = Math.min(255, Math.max(0, ((a / tot - 0.5) * 1.9 + 0.5) * 255)); px[(y * n + x) * 4 + 3] = 255; // stretch: fbm hugs 0.5
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

const VERT = /* glsl */ `varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }`; // xyww: always on the far plane, so it only shades pixels nothing else covered
const ATMOS = /* glsl */ `#define PI 3.14159265
const float RE=${RE.toFixed(1)}, RA=${RA.toFixed(1)}, HR=${HR.toFixed(1)}, HM=${HM.toFixed(1)}, SUN_I=${SUN_I.toFixed(1)}; const vec3 BR=vec3(${BR.map((v) => v.toExponential(2)).join(',')}); const float BM=${BM.toExponential(2)}; const vec3 BO=vec3(${BO.map((v) => v.toExponential(2)).join(',')}); const float HO=${HO.toFixed(1)}, RO=${RO.toFixed(1)};
float ozSec(float r,float cz){ return 1./sqrt(max(1e-3,1.-r*r/(RO*RO)*(1.-cz*cz))); }
vec2 rs(vec3 o,vec3 d,float r){ float b=dot(o,d),c=dot(o,o)-r*r,h=b*b-c; if(h<0.) return vec2(1e9,-1e9); h=sqrt(h); return vec2(-b-h,-b+h); }
vec3 scatter(vec3 d, vec3 s, out vec3 trans){
  vec3 o=vec3(0.,RE+50.,0.); float t1=rs(o,d,RA).y, oR=0., oM=0., oO=0., prev=0.; vec3 sr=vec3(0.), sm=vec3(0.); float mu=dot(d,s), g=.76;
  float pR=3./(16.*PI)*(1.+mu*mu), pM=3./(8.*PI)*((1.-g*g)*(1.+mu*mu))/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  for(int i=0;i<16;i++){ float e=t1*pow(float(i+1)/16.,2.5), dt=e-prev, tm=prev+.5*dt; prev=e; vec3 p=o+d*tm; float h=length(p)-RE, hr=exp(-h/HR)*dt, hm=exp(-h/HM)*dt; oR+=hr; oM+=hm; oO+=max(0.,1.-abs(h-25000.)/15000.)*dt;
    vec2 eh=rs(p,s,RE); if(eh.x>0.) continue;
    float ls=rs(p,s,RA).y/4., lR=0., lM=0.; for(int j=0;j<4;j++){ vec3 q=p+s*(ls*(float(j)+.5)); float hq=length(q)-RE; lR+=exp(-hq/HR)*ls; lM+=exp(-hq/HM)*ls; }
    float rp=length(p); vec3 att=exp(-(BR*(oR+lR)+BM*1.1*(oM+lM)+BO*(oO+HO*ozSec(rp,dot(p,s)/rp)))); sr+=att*hr; sm+=att*hm; }
  trans=exp(-(BR*oR+BM*1.1*oM+BO*oO)); return SUN_I*(sr*BR*pR+sm*BM*pM);
}`;
/** the ambient map's own, simpler sky */
const FRAG = /* glsl */ `
precision highp float; varying vec3 vDir;
uniform vec3 uSun, uBelow, uCam, uSunCol, uAmb, uFill; uniform float uWetK, uRainK, uOvL, uTime, uCover, uSkyK, uNightK, uDeep, uGrey; uniform sampler2D uNoise; uniform vec2 uWind;
${ATMOS}
float hash13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
// cloud thickness field in 0..1, p in metres on the cloud deck
float thick(vec2 p){ vec2 w=uWind*uTime; float b=texture2D(uNoise,(p+w)/11000.).r, m=texture2D(uNoise,(p+w*1.2)/3100.+.37).g, f=texture2D(uNoise,(p+w*1.5)/820.+.71).b;
  float d=b*.6+m*.28+f*.12; return clamp((d-(1.-uCover))*3.2,0.,1.); }
void main(){
  vec3 d=normalize(vDir); float el=d.y; vec3 col;
  float hz=exp(-max(el,0.)*40.);
  vec3 dd=normalize(vec3(d.x,max(el,.004),d.z)), T;
  col=scatter(dd,uSun,T)*uSkyK;
  // aerial haze: the lowest degrees tend towards the colour fog uses, so far ground and sky meet without a seam
  if(el<.3){ vec3 T2; vec3 hc=scatter(normalize(vec3(d.x,.03,d.z)),uSun,T2)*uSkyK; col=mix(col,hc,hz*.8); }
  float cs=dot(d,uSun);
  // clouds
  if(el>.012&&uWetK<.98){ float t=(2100.-uCam.y)/el; vec2 p=uCam.xz+d.xz*t; float th=thick(p);
    if(th>.002){ vec2 sd=uSun.xz/max(uSun.y,.12); float ts=thick(p+sd*260.), ts2=thick(p+sd*900.);
      float lit=exp(-(ts*1.8+ts2*.9)); float edge=1.-th; float sil=pow(max(cs,0.),6.)*edge*1.3; // silver lining towards the sun
      vec3 sunC=uSunCol*(lit*.95+sil); vec3 amb=uAmb*(.55+.35*(1.-th)); vec3 base=sunC*.6+amb*(.5+.5*lit)*(1.-th*.35);
      float fade=smoothstep(.012,.14,el); float a=smoothstep(0.,.5,th)*fade;
      // far clouds pick up the horizon haze
      base=mix(base,col*1.05,clamp(1.-el*5.,0.,.7)); col=mix(col,base,a); } }
  if(uNightK>0.){ float n=uNightK; col+=vec3(.55,.33,.2)*(exp(-max(el,0.)*6.)*.05*(1.-uDeep)+(exp(-max(el,0.)*16.)*.03+exp(-max(el,0.)*5.)*.007)*uDeep)*n+vec3(.004,.008,.02)*n*mix(.7,.22,uDeep); }
  // overcast and rain: a closed deck. CIE overcast sky: the zenith is three times the horizon; thick and thin patches drift past; rain makes it darker, bluer and lower
  float ovGlow=1.;
  if(uWetK>0.){ float sk=clamp(el,0.,1.); float L=uOvL*(1.+2.*sk)/3.;
    vec2 pc=uCam.xz+d.xz*((2100.-uCam.y)/max(el,.03)); vec2 wv=uWind*uTime;
    float m=texture2D(uNoise,(pc+wv)/4200.).g*.55+texture2D(uNoise,(pc+wv*1.3)/1300.+.3).b*.45; float mott=mix(1.,.62+.8*m,smoothstep(.03,.3,el));
    vec3 gray=vec3(.93,.97,1.05)*L*mott*(1.-.5*uRainK*(.7+.3*(1.-m))); gray=mix(gray,vec3(dot(gray,vec3(.33,.34,.33)))*vec3(.84,.95,1.12),uRainK*.5);
    col=mix(col,gray,uWetK*smoothstep(-.01,.03,el)); ovGlow=mix(1.,.45+.9*mott,uWetK); }
  // night sky glow: a lit city under cloud, brighter and warmer towards the horizon (also the ambient light of the streets)
  col+=uFill*(.55+1.1*exp(-max(el,0.)*3.2))*ovGlow*mix(vec3(1.),vec3(1.3,1.,.72),uWetK*.7);
  // twilight floor: multiple scattering and ozone keep the dusk sky blue long after single scattering has gone dark
  col+=vec3(.30,.45,1.)*.022*smoothstep(-.32,.02,uSun.y)*(1.-uDeep)*(1.-.6*smoothstep(0.,.6,el));
  // a camera set to daylight sees shade a little blue, not ink: walls, clouds and haze round the street mix into the light of the open sky
  col=mix(col,vec3(dot(col,vec3(.25,.6,.15)))*vec3(1.05,1.,.93),uGrey);
  // below the horizon: ground bounce
  col=mix(col,uBelow,1.-smoothstep(-.02,.0,el));
  gl_FragColor=vec4(col,1.);
}`;

/** What is seen: the two sky maps, and what must be sharp or move with the eye. */
const DOME = /* glsl */ `
precision highp float; varying vec3 vDir; uniform sampler2D tA,tB,uNoise; uniform vec4 uDrift,uHazeC,uHazeD; uniform vec3 uSun,uMoon,uDisc,uBelow,uMoonC,uFlashD; uniform float uMix,uNightK,uBow,uFlash,uMoonK;
#define PI 3.14159265
float hash13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec4 look(sampler2D t,vec3 d,vec2 dr){ float e=max(d.y,0.),m=${BASE.toFixed(1)}/max(e,.03); vec3 n=normalize(vec3(d.x*m+dr.x,e*m,d.z*m+dr.y)); return texture2D(t,vec2(atan(n.x,-n.z)/(2.*PI),pow(asin(min(n.y,1.))/(PI*.5),${VPOW.toFixed(3)}))); }
void main(){
  vec3 d=normalize(vDir); float el=d.y; vec3 below=uBelow+uHazeC.rgb*pow(max(.5+.5*dot(d,uHazeD.xyz),0.),uHazeC.w)*uHazeD.w; if(el<-.03){ gl_FragColor=vec4(below,1.); return; }
  vec4 s=mix(look(tA,d,uDrift.xy),look(tB,d,uDrift.zw),uMix); vec3 col=s.rgb; float tr=s.a, up=smoothstep(-.002,.004,el);
  if(uNightK>0.&&tr>.02){ vec3 sc=vec3(0.);
    vec3 q=d*220.; vec3 ci=floor(q), cf=fract(q)-.5; float h=hash13(ci); if(h>.965){ float m=pow((h-.965)/.035,3.)*.9+.04; vec3 o=vec3(hash13(ci+7.1),hash13(ci+3.3),hash13(ci+9.7))-.5; float dist=length(cf-o*.7); sc+=vec3(.85,.9,1.)*m*(1.-smoothstep(.0,.22,dist))*.9; }
    vec3 q2=d*60.; vec3 c2=floor(q2); float h2=hash13(c2+31.); if(h2>.985){ vec3 cf2=fract(q2)-.5; vec3 o2=vec3(hash13(c2+1.7),hash13(c2+5.1),hash13(c2+8.3))-.5; sc+=vec3(1.,.93,.85)*(1.-smoothstep(.0,.2,length(cf2-o2*.6)))*1.3; }
    col+=sc*smoothstep(.02,.35,el)*(1.-.7*uMoonK)*uNightK*tr*tr*.4; }
  float mc=dot(d,uMoon); if(uMoonK>0.&&mc>.9){ vec3 e1=normalize(cross(uMoon,vec3(0.,1.,0.))), e2=cross(e1,uMoon); vec2 uv=vec2(dot(d,e1),dot(d,e2))/.0088; float r2=dot(uv,uv);
    col+=uMoonC*(exp(-(1.-mc)*2600.)*.05+exp(-(1.-mc)*160.)*.012)*uMoonK*(.3+.7*tr);
    if(r2<1.){ vec3 nrm=vec3(uv,-sqrt(1.-r2)); vec3 sl=vec3(dot(uSun,e1),dot(uSun,e2),dot(uSun,uMoon)); float ph=smoothstep(-.04,.16,dot(nrm,sl)), mar=.62+.5*texture2D(uNoise,uv*.16+.41).r;
      col=mix(col,col*.5+uMoonC*mar*ph,(1.-smoothstep(.86,1.,r2))*tr*uMoonK); } }
  float cs=dot(d,uSun); col+=uDisc*smoothstep(.99990,.99997,cs)*tr*tr*up;
  // rainbow: 42 degrees round the point opposite the sun, against the rain that has just passed; the second bow is weak and turned round
  if(uBow>0.){ float a=degrees(acos(clamp(-cs,-1.,1.))), x=(a-40.4)/2.1, y=(53.4-a)/3.2; vec3 b=vec3(smoothstep(.5,.85,x)*(1.-smoothstep(.9,1.1,x)),smoothstep(.22,.5,x)*(1.-smoothstep(.62,.88,x)),smoothstep(-.1,.2,x)*(1.-smoothstep(.3,.55,x)))
      +.16*vec3(smoothstep(.5,.85,y)*(1.-smoothstep(.9,1.1,y)),smoothstep(.22,.5,y)*(1.-smoothstep(.62,.88,y)),smoothstep(-.1,.2,y)*(1.-smoothstep(.3,.55,y))); col+=(mix(vec3(dot(b,vec3(.33))),b,.7)+vec3(.16)*(1.-smoothstep(26.,41.,a)))*uBow*(1.-tr)*smoothstep(.0,.05,el); }
  if(uFlash>0.) col+=vec3(.62,.70,1.)*uFlash*exp(-(1.-dot(d,uFlashD))*7.)*(1.-tr)*(.4+.6*dot(col,vec3(8.)));
  gl_FragColor=vec4(mix(below,col,smoothstep(-.02,.0,el)),1.);
}`;
/** The moon on 5 October 2025, the autumn of the city's data (two days before full): low-precision position from its mean elements. */
function moonAt(hour: number, out: THREE.Vector3) {
  const D = Math.PI / 180, d = 9409 + (hour + 5 - 12) / 24, /* days from J2000 to 5 Oct 2025 */ L = (218.316 + 13.176396 * d) * D, M = (134.963 + 13.064993 * d) * D, F = (93.272 + 13.22935 * d) * D, lon = L + 6.289 * D * Math.sin(M), lat = 5.128 * D * Math.sin(F), ob = 23.44 * D;
  const ra = Math.atan2(Math.sin(lon) * Math.cos(ob) - Math.tan(lat) * Math.sin(ob), Math.cos(lon)), dec = Math.asin(Math.sin(lat) * Math.cos(ob) + Math.cos(lat) * Math.sin(ob) * Math.sin(lon)), H = (280.4606 + 360.9856473 * d + LON) * D - ra;
  return out.set(-Math.cos(dec) * Math.sin(H), Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H), -(Math.sin(dec) * Math.cos(LAT) - Math.cos(dec) * Math.sin(LAT) * Math.cos(H))).normalize();
}

const lum = (c: ArrayLike<number>) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

export function createSky(ctx: Ctx): System {
  const { smoothstep: sst, clamp } = THREE.MathUtils, noise = noiseTexture(), wind = new THREE.Vector2(14, 5), down = wind.clone().normalize(), url = new URLSearchParams(location.search);
  // read by the sky maps and the ambient map alike
  const S = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uNightK: { value: 0 }, uDeep: { value: 0 }, uSkyK: { value: SKY_K }, uRainK: { value: 0 }, uOvL: { value: 0.3 }, uFill: { value: new THREE.Color(0, 0, 0) }, uNoise: { value: noise }, uWind: { value: wind } };
  const geo = new THREE.SphereGeometry(1, 32, 16), envMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, depthWrite: false, fog: false, side: THREE.BackSide,
    uniforms: { ...S, uBelow: { value: new THREE.Color() }, uCam: { value: new THREE.Vector3(0, 212, 0) }, uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uTime: { value: 0 }, uCover: { value: 0.4 }, uWetK: { value: 0 }, uGrey: { value: 0 } } });
  // a phone below 'high' (Auto starts at medium there): smaller sky pictures, a 1024 px shadow cascade and a shorter shadow range
  const lean = phone && ctx.quality !== 'high' && ctx.quality !== 'ultra', small = ctx.quality === 'low' || lean, maps = createSkyMaps(ctx.renderer, ATMOS, S, small ? 1024 : 1536, small ? 384 : 576, wind), M = maps.uniforms, [t0, t1] = maps.textures();
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: DOME, depthWrite: false, fog: false, side: THREE.BackSide, uniforms: { tA: { value: t0 }, tB: { value: t1 }, uNoise: S.uNoise, uDrift: { value: maps.drift }, uMix: { value: 1 }, uSun: S.uSun, uNightK: S.uNightK, uHazeC: { value: air.uHazeC }, uHazeD: { value: air.uHazeD },
    uMoon: { value: new THREE.Vector3(0, -1, 0) }, uMoonC: { value: new THREE.Color() }, uMoonK: { value: 0 }, uDisc: { value: new THREE.Color() }, uBelow: { value: new THREE.Color() }, uBow: { value: 0 }, uFlash: { value: 0 }, uFlashD: { value: new THREE.Vector3(1, 0.1, 0).normalize() } } }), D = mat.uniforms;
  const dome = new THREE.Mesh(geo, mat); dome.frustumCulled = false; dome.renderOrder = 1000; dome.scale.setScalar(9000);
  const envDome = new THREE.Mesh(geo, envMat), envScene = new THREE.Scene(); envDome.frustumCulled = false; envScene.add(envDome); envDome.scale.setScalar(900);
  const cube = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: false, depthBuffer: false }), eye = new THREE.CubeCamera(0.1, 2000, cube);
  const sun = new SunLight(0xffffff, SUN_E), pm = new THREE.PMREMGenerator(ctx.renderer), weather = createWeather(ctx), W = weather.state;
  let ovL = 0.3, autoExposure = 1, envRT: THREE.WebGLRenderTarget | null = null, shown = ctx.env.hour, lastHour = -99, lastWet = -9, lastCloud = -9, lastRain = -9, envAt = -9, envDue = false, frame = 0, still = 0, sx = 0, sy = 0, sz = 0, dx = 0, dz = 0, mistY = NaN, open = 1, fast = 0, /** frames left in which the weather counts as changing */ turning = 0, shopAt = 0, lastC = 0, lastR = 0, skew = 0, px = 0, pz = 0, drawn = false;
  const Q = (lean ? { low: [1024, 3], medium: [1024, 3] } as Record<string, [number, number]> : { low: [1024, 3], medium: [1536, 3], high: [2048, 1], ultra: [3072, 1] } as Record<string, [number, number]>)[ctx.quality]; { const c = url.get('shc'); if (c) Q[1] = +c; }
  const sunDir = S.uSun.value, moonDir = D.uMoon.value as THREE.Vector3, tmp = new THREE.Vector3(), fogBase = new THREE.Color(), lightDir = new THREE.Vector3(0, 1, 0), trueSun = new THREE.Color();
  let mistK = 0, mist = 0, grass = 1, grassAim = 1, ring = 0;

  /** Everything that follows from the hour and the weather, except the pictures (sky maps, ambient map). */
  const place = () => {
    const e = ctx.env, hour = shown, el = Math.asin(clamp(solar(hour, DOY, sunDir).y, -1, 1)), cl = Math.min(1, W.cloud), rain = W.rain;
    e.sunDir.copy(sunDir); e.night = sst(-el, -0.02, 0.16); ctx.uniforms.uNight.value = e.night; moonAt(hour, moonDir);
    const T = sunTransmit(el), raw = [...T], dayK = sst(el, -0.03, 0.12);
    // sun light: direct beam colour = atmosphere transmittance; luminance falls with air mass by itself. A quarter of its colour goes, as a camera's white balance follows the light: brick stays brick at 4 PM
    { const l = lum(T), k = 0.12 + 0.5 * (1 - sst(sunDir.y, 0.0, 0.14)); /* the lower the sun, the more of its colour is discounted, so white paint stays white-cream and not yellow */ for (let i = 0; i < 3; i++) T[i] += (l - T[i]) * k;
      // the last two hours before the golden hour: the beam warms up early, as people remember it; at 16:30 the light on the Quad was still noon white
      const w = sst(sunDir.y, 0.1, 0.22) * (1 - sst(sunDir.y, 0.33, 0.5)); T[0] *= 1 + 0.07 * w; T[1] *= 1 - 0.035 * w; T[2] *= 1 - 0.24 * w; }
    trueSun.setRGB(T[0], T[1], T[2]); const gold = sst(sunDir.y, 0.0, 0.08) * (1 - sst(sunDir.y, 0.2, 0.42));
    // where the closed deck stands in front of the sun: a front moves off with the wind, so its trailing edge opens the upwind sky first (same formula as in the sky maps, without the torn edge)
    const sh = Math.hypot(sunDir.x, sunDir.z) || 1, k0 = cl * 2.7 - 1.35 + ((sunDir.x * down.x + sunDir.z * down.y) / sh) * (1 - 0.75 * Math.max(sunDir.y, 0)), cov = cl > 0.001 ? THREE.MathUtils.lerp(sst(k0, -0.16, 0.2), 1, sst(cl, 0.9, 1)) : 0;
    const sunI = SUN_E * dayK * (1 - 0.985 * cov) * (1 + 0.95 * gold), moonUp = sst(moonDir.y, 0.02, 0.2) * e.night * 0.5,
      // Blue hour ends about 50 minutes after sunset.
      deep = sst(-el, 0.075, 0.19);
    // Diffuse town glow plus the visible moon. Wet streets already return
    // much more light through the reflection pass. Leave the sky maps alone.
    e.nightFill = deep * (.78 + .44 * moonUp * (1 - cl)) * (1 - .88 * W.wet);
    // the one shadow-casting light is the sun by day and the moon by night
    if (el > -0.035 || moonUp <= 0.01) { sun.color.copy(trueSun); sun.intensity = sunI; lightDir.copy(sunDir); } else { sun.color.setRGB(0.62, 0.74, 1); sun.intensity = 0.38 * moonUp * (1 - 0.7 * deep) * (1 - 0.9 * cl); lightDir.copy(moonDir); }
    sun.position.copy(lightDir); sun.updateMatrix(); sun.updateMatrixWorld();
    // sky maps
    S.uNightK.value = sst(-el, 0.03, 0.2); S.uDeep.value = deep; S.uRainK.value = rain;
    // dusk: light scattered many times over, which single scattering lacks. Up from sunset, best at 4 to 6 degrees below the horizon, gone at 11
    const dusk = sst(-el, -0.03, 0.055) * (1 - sst(-el, 0.09, 0.2)); M.uDusk.value = dusk; M.uSet.value = sst(-el, -0.12, 0.0) * (1 - sst(-el, 0.07, 0.17));
    const conv = sst(hour, 8.7, 12.5) * (1 - sst(hour, 16.8, 19.6)); // fair-weather cumulus grow with the warmth of the day and die at dusk
    M.uThr.value = cl > 0.96 ? 1 : 0.725 - 0.115 * conv - 0.06 * Math.min(1, cl * 2) - 0.03 * W.clearing; M.uThick.value = 300 + 420 * conv + 250 * W.clearing; M.uCir.value = 0.62 * (1 - cl);
    { const a = sunTransmit(el, BASE), b = sunTransmit(el, CIRRUS), ka = sst(el + 0.02, 0, 0.05), kb = sst(el + 0.053, 0, 0.05), f = SUN_E * (1 + 0.15 * gold); (M.uCloudSun.value as THREE.Color).setRGB(a[0], a[1], a[2]).multiplyScalar(f * ka); (M.uCirSun.value as THREE.Color).setRGB(b[0], b[1], b[2]).multiplyScalar(f * kb * (0.34 + 0.66 * sst(sunDir.y, 0.02, 0.26))); }
    const zen = scatterCPU(tmp.set(0.3, 0.9, 0.3).normalize(), sunDir), zl = lum(zen) * SKY_K; envMat.uniforms.uAmb.value.setRGB(zen[0], zen[1], zen[2]).multiplyScalar(SKY_K * 1.1);
    (M.uCloudAmb.value as THREE.Color).setRGB(...([0, 1, 2].map((c) => (zen[c] * SKY_K * 0.45 + zl * 0.75) * 1.15 + 0.0006 + dusk * [0.006, 0.0105, 0.022][c] + moonUp * [0.0062, 0.0074, 0.0092][c]) as [number, number, number]));
    (M.uTown.value as THREE.Color).setRGB(0.0125, 0.0088, 0.006); (M.uFront.value as THREE.Vector4).set(down.x, down.y, W.clearing, cl > 0.001 ? cl : 0);
    { const e2 = envMat.uniforms; e2.uCover.value = 0.36 + 0.5 * cl; e2.uWetK.value = cl; e2.uSunCol.value.copy(trueSun).multiplyScalar(1.5 * dayK); e2.uGrey.value = 0.42 * dayK; }
    // overcast zenith luminance: a closed deck gives about the diffuse light of a clear sky, spread evenly, and the sun is gone
    ovL = zl * 1.9 + 0.0015; S.uOvL.value = ovL;
    // ground bounce for the underside of the ambient map: grass-and-asphalt albedo under sun + sky
    const sunLum = (0.3 * T[0] + 0.55 * T[1] + 0.15 * T[2]) * sunI * Math.max(sunDir.y, 0), skyLum = 0.8 * dayK + 0.04, g = ((0.18 * (sunLum + skyLum * 0.9)) / Math.PI) * 1.4 + 0.003;
    // night: lamp-lit pavement bounces warm light back up; the sky glow of a lit city (and the moon) fills the shade
    const nb = e.night * (1 + 0.5 * W.wet * cl),
      // twilight: our sky scatters once only, so its light dies at sunset; the real one lasts another half hour. Starts at 5 degrees of sun, peaks at sunset, hands over to the lamps by 9 degrees below
      twl = sst(-el, -0.09, 0.0) * (1 - sst(-el, 0.03, 0.16)), fillK = nb * (0.03 - 0.021 * deep) + moonUp * 0.05 * (1 - 0.86 * deep) + twl * 0.055, nw = nb * (1 - 0.72 * deep);
    envMat.uniforms.uBelow.value.setRGB(g * 1.0 + nw * 0.022 + twl * 0.016, g * 0.98 + nw * 0.016 + twl * 0.015, g * 0.78 + nw * 0.011 + twl * 0.016);
    S.uFill.value.setRGB(fillK * 0.9, fillK * 1.05, fillK * 1.6);
    // eye adaptation target: scene illuminance (sun + sky + moon + a city floor) against a clear noon, damped by a power
    { const E = sunI * lum(T) * Math.max(sunDir.y, 0) + Math.PI * 0.55 * zl * (1 + 0.9 * cl) * (1 - 0.42 * rain) + 0.5 * moonUp + 0.012, En = SUN_E * 0.8 * 0.72 + Math.PI * 0.55 * 0.22; autoExposure = clamp(Math.pow(En / E, 0.78) * (1 - 0.18 * cl), 1, 7.2) * (1 + 0.12 * dayK * (1 - cl)); }
    M.uKnee.value = 0.95 / autoExposure;
    // haze: the colour of the horizon away from the sun, plus a lobe towards it. Same whitening as in the sky maps
    { const az = Math.atan2(sunDir.x, -sunDir.z), at = (da: number) => { const c = scatterCPU(tmp.set(Math.sin(az + da), 0.03, -Math.cos(az + da)).normalize(), sunDir, 50, 14, 4).map((v) => v * SKY_K), l = 0.25 * c[0] + 0.6 * c[1] + 0.15 * c[2]; return c.map((v, i) => (v + (l * [1.02, 1.02, 1.04][i] - v) * 0.35) * (1 + 0.2 * (1 - S.uNightK.value))); };
      const c0 = at(0), c1 = at(0.4), c2 = at(1.9), lobe = c0.map((v, i) => Math.max(0, v - c2[i])), clear = 1 - cl * 0.96, r = clamp((lum(c1) - lum(c2)) / Math.max(1e-5, lum(lobe)), 0.05, 0.98);
      { const top = 0.95 / autoExposure, l = lum(lobe) + lum(c2); if (l > top) { const k = Math.max(0.05, (top + (l - top) * 0.3 - lum(c2)) / Math.max(1e-5, lum(lobe))); for (let i = 0; i < 3; i++) lobe[i] *= Math.min(1, k); } }
      air.uHazeC.x = lobe[0] * clear; air.uHazeC.y = lobe[1] * clear; air.uHazeC.z = lobe[2] * clear; air.uHazeC.w = clamp(Math.log(r) / Math.log(0.5 + 0.5 * Math.cos(0.4)), 2, 60); air.uHazeD.x = sunDir.x / sh; air.uHazeD.z = sunDir.z / sh; air.uHazeD.w = 1;
      const tw = 0.02 * sst(sunDir.y, -0.32, 0.02) * (1 - deep), nk = S.uNightK.value, l = ovL * 0.35 * (1 - 0.4 * rain), town = 1.2 * nk, k = cl * 0.95; fogBase.setRGB(c2[0] + 0.22 * tw + dusk * 0.0085, c2[1] + 0.42 * tw + dusk * 0.0125, c2[2] + tw + dusk * 0.021);
      fogBase.r += (l * 0.95 - fogBase.r) * k; fogBase.g += (l * 0.98 - fogBase.g) * k; fogBase.b += (l * 1.03 - fogBase.b) * k; const tg = town * (1 + 1.6 * cl); fogBase.r += 0.0145 * tg; fogBase.g += 0.0085 * tg; fogBase.b += 0.0045 * tg + 0.004 * nk; }
    // mist on a clear, still morning: it forms before dawn, is thickest at sunrise and has gone by half past nine
    { const m = sst(hour, 4.2, 6.4) * (1 - sst(hour, 8.0, 9.5)) * (1 - sst(cl, 0.1, 0.6)) * (1 - 0.5 * W.wet), s = sunI * 0.03; mist = m > 0.002 ? 0.0078 * m : 0; air.uMist.z = 1.9; air.uMistC.w = 0.8;
      const wl = lum([fogBase.r, fogBase.g, fogBase.b]); air.uMistC.x = (fogBase.r * 0.4 + wl * 0.5) + T[0] * s; air.uMistC.y = (fogBase.g * 0.4 + wl * 0.5) + T[1] * s; air.uMistC.z = (fogBase.b * 0.4 + wl * 0.55) + T[2] * s; mistK = m; }
    // cloud shade on the streets; a low sun shines in under the clouds
    { const u = air.uCS, d = air.uCSd; u.z = M.uThr.value + 0.02; u.w = (M.uThr.value as number) < 0.97 ? 0.6 * sst(sunDir.y, 0.17, 0.36) * (1 - cov) : 0; const sl = Math.max(sunDir.y, 0.15); d.x = sunDir.x / sl; d.y = sunDir.z / sl; d.w = 0.06; }
    // sun disc, moon, rainbow
    { const k = SUN_I * SKY_K * 6 * sst(el, -0.012, 0.004); (D.uDisc.value as THREE.Color).setRGB(raw[0] * k + 0.6 * dayK, raw[1] * k, raw[2] * k); D.uMoonK.value = sst(moonDir.y, -0.01, 0.03) * (0.25 + 0.75 * sst(-el, -0.12, 0.08)); const mt = sunTransmit(Math.asin(clamp(moonDir.y, -1, 1))), ml = 0.32 + 0.34 * (1 - S.uNightK.value); (D.uMoonC.value as THREE.Color).setRGB(mt[0] ** 0.6 * ml * 1.04, mt[1] ** 0.6 * ml, mt[2] ** 0.6 * ml * 0.95);
      D.uBow.value = W.clearing * sst(W.wet, 0.2, 0.5) * dayK * sst(sunDir.y, 0.03, 0.12) * (1 - sst(sunDir.y, 0.55, 0.66)) * (1 - cov) * sst(cl, 0.08, 0.25) * 0.04 * (0.4 + lum(T)); }
    ctx.scene.environmentIntensity = (1 + dayK * 0.32 - 0.14 * gold + 0.25 * e.night) * (1 - 0.2 * rain);
    lastHour = shown; lastWet = W.wet; lastCloud = W.cloud; lastRain = rain; envDue = true;
  };
  /** ambient light, always into the same target: a new texture would make three look up the program of every material again */
  const ambient = () => { const r = ctx.renderer, ac = r.autoClear; r.autoClear = false; eye.update(r, envScene); r.autoClear = ac; envRT = pm.fromCubemap(cube.texture, envRT as any); ctx.scene.environment = envRT.texture; envDue = false; envAt = ctx.time; };

  let focused = false;
  (ctx.env as any).exposure = 1; // eye-adaptation target, read by post.ts
  return {
    name: 'sky',
    init() {
      ctx.scene.background = null; ctx.scene.add(dome, sun);
      sun.castShadow = true; const sh = sun.shadow; sh.mapSize.set(Q[0], Q[0]); sh.camera.far = +(url.get('shr') ?? (lean ? 170 : 270)); if (lean) { // three makes the shadow picture with a colour layer nothing reads (RGBA8, 8 MB at 2048x1024): own target with a 1 byte layer and the same depth texture
        const w = Q[0] * 2, h = Q[0], rt = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }), d = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
        d.format = THREE.DepthFormat; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; d.name = sun.name + '.shadowMap'; rt.depthTexture = d; sh.map = rt; }
      sh.bias = -0.0003; sh.normalBias = 0.05; sh.radius = 1.5;
      ctx.scene.fog = new THREE.FogExp2(0xffffff, 0.00018); place(); ambient(); void loadShops(DATA);
    },
    update(dt) {
      weather.update(dt); const e = ctx.env, cam = ctx.camera.position; let now = ctx.time + skew;
      // the light follows the clock within about a second, the short way round midnight; a big step on the first frames is taken at once
      let dh = e.hour - shown; dh -= Math.round(dh / 24) * 24; const jump = !drawn || Math.hypot(cam.x - px, cam.z - pz) > 400; px = cam.x; pz = cam.z;
      if (jump || Math.abs(dh) < 0.0005) shown = e.hour; else shown = (((shown + dh * (1 - Math.exp(-dt * 3.2))) % 24) + 24) % 24;
      let moved0 = Math.abs(shown - lastHour); moved0 = Math.min(moved0, 24 - moved0);
      const quick = moved0 > 0.004; if (quick || (moved0 > 0 && shown === e.hour) || Math.abs(W.wet - lastWet) > 0.02 || Math.abs(W.cloud - lastCloud) > 0.01 || Math.abs(W.rain - lastRain) > 0.02 || jump) place();
      // exposure: follows the clock at once, and weather slowly, a stop in about two seconds, as an eye or a good camera does. It never looks at the picture, so nothing in view can make it pump
      { const x = (e as any).exposure as number, k = jump ? 1 : fast ? 1 - Math.exp(-dt * 5) : 1 - Math.exp(-dt * 0.45); (e as any).exposure = x * Math.pow(autoExposure / x, k); }
      if (Math.abs(W.cloud - lastC) + Math.abs(W.rain - lastR) > 1e-5) turning = 120; else if (turning > 0) turning--; lastC = W.cloud; lastR = W.rain;
      if (quick) fast = 60; else if (fast > 0) fast--;
      if (jump && air.uCS.w > 0) { // a new place starts in the sun: take a moment of the cloud drift that leaves it in the open for the next minute and a half
        const u = air.uCS, d = air.uCSd, bare = (t: number) => { for (let k = 0; k < 90; k += 9) if (cloudMapCPU(cam.x + d.x * BASE - wind.x * (t + k), cam.z + d.y * BASE - wind.y * (t + k)) > u.z - 0.03) return false; return true; };
        for (let i = 0; i < 80 && !bare(now); i++) { skew += 37; now += 37; } }
      if (lampUniforms.uLampCol.value.x > 0.01 && (jump || ++shopAt % 10 === 0)) pickShops(cam.x, cam.z);
      if (envDue && (jump || ctx.time - envAt > 0.12)) ambient();
      // sky maps: a new picture about every four seconds, faster while the weather turns, faster still while the clock runs
      if (jump) { maps.fill(now, cam); drawn = true; } else maps.update(fast ? 12 : turning > 0 ? 90 : 240, now, cam);
      { const [a, b] = maps.textures(); D.tA.value = a; D.tB.value = b; D.uMix.value = maps.mix(); }
      air.uCS.x = -wind.x * now; air.uCS.y = -wind.y * now; { const gy = ctx.heights.at(cam.x, cam.z); air.uCSd.z = gy + BASE; mistY = Number.isNaN(mistY) || Math.abs(gy - mistY) > 20 ? gy : mistY + clamp(gy - mistY, -dt * 1.5, dt * 1.5); air.uMist.y = mistY; air.uMist.w = now * 0.35;
        if (mist > 0) { // mist lies on grass and thins out over pavement: one of 24 places round the rider is read per frame
          const i = ring++ % 24, r = 14 + (i % 3) * 22, a = i * 0.785, c = ctx.surfaceAt(cam.x + Math.sin(a) * r, cam.z + Math.cos(a) * r); grassAim += ((c >= 7 && c <= 16 ? 1 : 0) - grassAim) * 0.04; grass += (grassAim - grass) * (1 - Math.exp(-dt * 0.8)); }
        air.uMist.x = mist * (0.42 + 0.58 * grass); }
      { // the sun at the rider behind a passing cloud: glare and warm rays follow it
        const u = air.uCS, d = air.uCSd, aim = u.w > 0 ? 1 - u.w * sst(cloudMapCPU(cam.x + d.x * BASE + u.x, cam.z + d.y * BASE + u.y), u.z, u.z + d.w) : 1; open += (aim - open) * (1 - Math.exp(-dt * 3)); e.sunColor.copy(trueSun).multiplyScalar(open); }
      D.uFlash.value = W.flash; if (W.flash > 0) (D.uFlashD.value as THREE.Vector3).set(Math.sin(W.flashAz), 0.16, Math.cos(W.flashAz)).normalize();
      dome.position.copy(cam);
      if (!focused) {
        // The bike is installed after the sky. Its light and target share the bike body.
        const spot = ctx.scene.getObjectByProperty('isSpotLight', true) as THREE.SpotLight | undefined;
        if (spot && spot.target.parent === spot.parent) focusHeadlight(spot);
        focused = true;
      }
      { // the bike headlight, for every shader that reads the lamp buffer: 0.45 m ahead of the saddle, 1 m up
        const p = ctx.player, nb = sst(e.night, 0.05, 0.6), sn = Math.sin(p.heading), cs = -Math.cos(p.heading);
        lampUniforms.uBeam.value.set(p.pos.x + sn * 0.45, p.pos.y + 1, p.pos.z + cs * 0.45, BEAM * nb); lampUniforms.uBeamD.value.set(sn, cs); }
      const f = ctx.scene.fog as THREE.FogExp2; f.color.copy(fogBase); (D.uBelow.value as THREE.Color).copy(fogBase); f.density = 0.00017 * (1 + 4 * W.rain + 1.2 * W.cloud + 1.1 * mistK);
      // shadow cadence
      { // every frame on high and ultra (alternate frames left the shadow a step behind the rider); a still camera and sun only need a slow refresh for people and cars
      const cam2 = ctx.camera.matrixWorld.elements, moved = quick || Math.abs(cam2[12] - sx) + Math.abs(cam2[13] - sy) + Math.abs(cam2[14] - sz) + Math.abs(cam2[8] - dx) + Math.abs(cam2[10] - dz) > 0.002; sx = cam2[12]; sy = cam2[13]; sz = cam2[14]; dx = cam2[8]; dz = cam2[10];
      still = moved ? 0 : still + 1; sun.shadow.autoUpdate = false; if (sun.intensity > 0.004 && (still > 20 ? ++frame % 6 === 0 : ++frame % Q[1] === 0)) sun.shadow.needsUpdate = true; /* stays asked for until a picture is drawn: a phone leaves pictures out (core/idle_cap.ts) */ }
    },
    dispose() { envRT?.dispose(); cube.dispose(); maps.dispose(); pm.dispose(); ctx.scene.remove(dome, sun); },
  };
}
