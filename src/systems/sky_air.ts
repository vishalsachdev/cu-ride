import * as THREE from 'three';
import { lampUniforms, NLAMP } from './props_mat';

/**
 * Air between the eye and the city, for every lit material at once: moving cloud shade on the sun light, haze that glows towards the sun, and
 * ground mist that lies on the low land. three's own shader chunks are extended here, so this file must be imported before the first program is built.
 * The uniform values are plain objects: three clones vectors per material but passes plain objects on by reference, so one write reaches every material.
 */
type V4 = { x: number; y: number; z: number; w: number };
const v4 = (): V4 => ({ x: 0, y: 0, z: 0, w: 0 });
export const air = {
  /** cloud shade: drift offset x, z in metres, cover threshold, strength */ uCS: v4(),
  /** sun slope x, z (metres sideways per metre up), height of the cloud base, softness */ uCSd: v4(),
  /** haze towards the sun: colour added, and how narrow */ uHazeC: v4(),
  /** horizontal direction to the sun; w = 1 when in use */ uHazeD: v4(),
  /** mist: density per metre at the ground, height of the ground, scale height, drift in metres */ uMist: v4(),
  /** colour of the mist; w = share of patches */ uMistC: v4(),
};
/** lit shop windows near the eye: the glass line on the ground (x, z to x, z), and strength 0 to 1 in shopK */
const NSHOP = 6, shops = new Float32Array(NSHOP * 4), shopK = new Float32Array(NSHOP);
let shopList: Float32Array | null = null;
/** where the shops are: measured fronts first, and the other ground-floor uses (OSM, Overture) as points */
export async function loadShops(data: string) {
  try { const [f, u] = await Promise.all(['fronts.json', 'uses.json'].map(async (n) => (await fetch(data + n)).json())), l: number[] = [], seen = new Set<string>(), key = (x: number, z: number) => Math.round(x / 12) + '_' + Math.round(z / 12);
    for (const { r } of f.units) { l.push(r[0], r[1], r[2], r[3]); const mx = (r[0] + r[2]) / 2, mz = (r[1] + r[3]) / 2; for (const a of [-12, 0, 12]) for (const b of [-12, 0, 12]) seen.add(key(mx + a, mz + b)); }
    for (const s of u) if (!seen.has(key(s[2], s[3]))) l.push(s[2] - 2, s[3], s[2] + 2, s[3]);
    shopList = new Float32Array(l); } catch (err) { console.warn('[sky_air] no shop windows', err); }
}
/** the nearest ones; strength falls to nothing before one leaves the list, so nothing pops */
export function pickShops(x: number, z: number) {
  const L = shopList; shopK.fill(0); if (!L) return; const best: [number, number][] = [];
  for (let i = 0; i < L.length; i += 4) { const ax = L[i], az = L[i + 1], bx = L[i + 2] - ax, bz = L[i + 3] - az; if (Math.abs(ax - x) > 80 || Math.abs(az - z) > 80) continue; const t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz || 1))), d = Math.hypot(ax + bx * t - x, az + bz * t - z); if (d < 50) best.push([d, i]); }
  best.sort((a, b) => a[0] - b[0]); const end = Math.min(50, best[NSHOP]?.[0] ?? 50);
  for (let k = 0; k < Math.min(NSHOP, best.length); k++) { const [d, i] = best[k]; for (let j = 0; j < 4; j++) shops[k * 4 + j] = L[i + j]; shopK[k] = Math.min(1, (end - d) / 8); }
}
/**
 * Street lamps for things that move: the rider, people, cars. A material asks for it with `material.defines.AIR_LAMPS = 1.5` (the number is the gain) before its first draw; roads, walls
 * and trees have their own lampLight() and must not. Light comes round a little (cloth, open sky glow) and back up from the lit pavement.
 */
const LAMPS = /* glsl */ `
#ifdef AIR_LAMPS
uniform vec4 uAirL[${NLAMP}]; uniform vec4 uAirC; uniform vec4 uAirS[${NSHOP}]; uniform float uAirSK[${NSHOP}];
vec3 airLamps(vec3 viewPos,vec3 n){ vec3 p=cameraPosition-(vec4(viewPos,0.)*viewMatrix).xyz, w=(vec4(n,0.)*viewMatrix).xyz; float s=0.;
  for(int i=0;i<${NLAMP};i++){ vec4 L=uAirL[i]; if(L.w<=0.) continue; vec3 d=L.xyz-p; float r2=dot(d,d); if(r2>1600.) continue; vec3 l=d*inversesqrt(r2+.01);
    s+=2.5*L.w/(2.+r2*.1)*(1.-smoothstep(700.,1600.,r2))*(max(dot(w,l)*.72+.28,0.)+.16*max(-w.y*.6+.4,0.))*smoothstep(-.1,.4,l.y); }
  float g=0.; for(int i=0;i<${NSHOP};i++){ if(uAirSK[i]<=0.) continue; vec4 S=uAirS[i]; vec2 e=S.zw-S.xy, q=p.xz-S.xy; q-=e*clamp(dot(q,e)/max(dot(e,e),.01),0.,1.); float r2=dot(q,q); // nearest point of the glass
    g+=uAirSK[i]*(1.-smoothstep(150.,400.,r2))/(1.+r2*.07)*(max(-dot(w.xz,q)*inversesqrt(r2+.2),0.)*.75+.2); }
  float cl=max(uAirC.r,max(uAirC.g,uAirC.b)); return (uAirC.rgb*s+vec3(1.,.92,.80)*cl*.9*g)*float(AIR_LAMPS)/(1.+.3*(s+g)); }
#endif`;
/** Cloud field shared by the sky (what you see) and the ground (what shades you): about 0 to 1, p in metres. */
export const CLOUD_GLSL = /* glsl */ `
float csH(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float csN(vec2 p){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return mix(mix(csH(i),csH(i+vec2(1.,0.)),f.x),mix(csH(i+vec2(0.,1.)),csH(i+1.),f.x),f.y); }
float cloudMap(vec2 p){ return csN(p/1500.)*.6+csN(vec2(p.x*.8+p.y*.6,p.y*.8-p.x*.6)/560.+17.3)*.4; }`;
const MAIN = `${CLOUD_GLSL}
uniform vec4 uCS,uCSd;
float sunCloud(vec3 viewPos){ if(uCS.w<=0.) return 1.; vec3 w=cameraPosition-(vec4(viewPos,0.)*viewMatrix).xyz; return 1.-uCS.w*smoothstep(uCS.z,uCS.z+uCSd.w,cloudMap(w.xz+uCSd.xy*(uCSd.z-w.y)+uCS.xy)); }
`;
let done = false;
export function installAir() {
  if (done) return; done = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>, rep = (k: string, a: string, b: string) => { if (!C[k].includes(a)) { console.warn('[sky_air] three changed: ' + k); return false; } C[k] = C[k].replace(a, b); return true; };
  for (const n of ['standard', 'physical', 'lambert', 'phong', 'toon', 'basic', 'points', 'dashed']) { const s = (THREE.ShaderLib as any)[n]; if (!s) continue; for (const k in air) s.uniforms[k] = { value: (air as any)[k] };
    s.uniforms.uAirL = { value: lampUniforms.uLamps.value.map((v) => ({ toArray: (a: number[], o: number) => v.toArray(a, o) })) }; s.uniforms.uAirS = { value: shops }; s.uniforms.uAirSK = { value: shopK }; s.uniforms.uAirC = { value: { get x() { return lampUniforms.uLampCol.value.x; }, get y() { return lampUniforms.uLampCol.value.y; }, get z() { return lampUniforms.uLampCol.value.z; }, w: 1 } }; }
  if (rep('lights_fragment_begin', 'getSunLightInfo( sunLight, directLight );', 'getSunLightInfo( sunLight, directLight ); directLight.color *= sunCloud( vViewPosition );')) C.lights_pars_begin += `\n#if NUM_SUN_LIGHTS > 0\n${MAIN}\n#endif\n${LAMPS}\n`;
  // Only the rider has a spot light. Keep it off the rider's clothing and
  // fade it in past the front wheel to prevent a hot disc on very close leaves.
  rep('lights_pars_begin', 'light.color = spotLight.color * spotAttenuation;', `
    #ifdef OWN_RIDER
      light.color = vec3(0.);
    #else
      light.color = spotLight.color * spotAttenuation * smoothstep(.55,1.9,lightDistance);
    #endif`);
  // Rough brown metal (including the stadium's dark bronze) also reflects a
  // broad patch of sky when the narrow reflection points down at the ground.
  // Reuse the filtered sky already sampled for this normal. Leave bright glints,
  // gold, steel, glazing and non-metals alone. The normal AO pass follows.
  C.lights_fragment_maps += `
#if defined(STANDARD) && defined(ENVMAP_TYPE_PMREM) && defined(RE_IndirectSpecular) && defined(RE_IndirectDiffuse)
  if(material.metalness >= .29){
    vec3 alloy = material.diffuseColor;
    float bronze = smoothstep(.004,.014,alloy.r-alloy.g)*smoothstep(.002,.009,alloy.g-alloy.b)
                 *(1.-smoothstep(.33,.48,alloy.r));
    vec3 broadSky = irradiance*RECIPROCAL_PI;
    float edge = 1.-saturate(dot(geometryNormal,geometryViewDir));
    radiance += bronze*(.85+.55*edge*edge)*max(vec3(0.),1.35*broadSky-radiance);
  }
#endif
`;
  C.lights_fragment_end += `\n#ifdef AIR_LAMPS\nreflectedLight.directDiffuse += airLamps( vViewPosition, normal ) * diffuseColor.rgb * RECIPROCAL_PI;\n#endif\n`;
  C.fog_pars_vertex = C.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth; varying vec3 vFogW;');
  C.fog_vertex = C.fog_vertex.replace('vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z; vFogW = ( vec4( mvPosition.xyz, 0. ) * viewMatrix ).xyz;');
  C.fog_pars_fragment = C.fog_pars_fragment.replace('varying float vFogDepth;', `varying float vFogDepth; varying vec3 vFogW; uniform vec4 uHazeC,uHazeD,uMist,uMistC;
float mtH(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float mtN(vec2 p){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return mix(mix(mtH(i),mtH(i+vec2(1.,0.)),f.x),mix(mtH(i+vec2(0.,1.)),mtH(i+1.),f.x),f.y); }`);
  rep('fog_fragment', 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );', /* glsl */ `
  float fogL=length(vFogW); vec3 fogDir=vFogW/max(fogL,.001); float fogMu=pow(max(.5+.5*dot(fogDir,uHazeD.xyz),0.),uHazeC.w);
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor+uHazeC.rgb*fogMu*uHazeD.w, fogFactor );
  if(uMist.x>0.){ // optical depth of an exponential layer along the ray, with drifting banks
    float y0=max(cameraPosition.y-uMist.y,0.)/uMist.z, y1=max(cameraPosition.y+vFogW.y-uMist.y,0.)/uMist.z, dy=y1-y0, a=exp(-y0), b=exp(-y1), lay=uMist.x*fogL*smoothstep(8.,95.,fogL)*(abs(dy)>.01?(a-b)/dy:a); // clear round the rider, a bank further off
    if(lay>.004){ vec2 mp=cameraPosition.xz+vFogW.xz*min(1.,240./max(fogL,1.)); float bank=mtN(mp/58.+vec2(uMist.w,uMist.w*.4)/58.)*.65+mtN(mp/19.-vec2(uMist.w*.7,0.)/19.)*.35;
    float od=lay*mix(1.,smoothstep(.22,.78,bank)*2.,uMistC.w);
    gl_FragColor.rgb=mix(gl_FragColor.rgb,uMistC.rgb+uHazeC.rgb*fogMu*uHazeD.w*.45,1.-exp(-od)); } }`);
}
/** the same field on the CPU, for the light at the rider and on the sun disc */
const fr = Math.fround, fract = (v: number) => v - Math.floor(v);
const h = (x: number, y: number) => { let a = fract(fr(x * 0.1031)), b = fract(fr(y * 0.1031)), c = a; const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d; return fract((a + b) * c); };
const n = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v; };
export const cloudMapCPU = (x: number, z: number) => n(x / 1500, z / 1500) * 0.6 + n((x * 0.8 + z * 0.6) / 560 + 17.3, (z * 0.8 - x * 0.6) / 560 + 17.3) * 0.4;
