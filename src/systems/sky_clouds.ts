import * as THREE from 'three';
import { CLOUD_GLSL } from './sky_air';

/**
 * The sky as a picture that is drawn ahead of time, a slice per frame: atmosphere, cumulus with a lit side, a flat base and a shaded belly, high cirrus,
 * the closed deck of overcast and rain, and the glow of the town. Three maps take turns: two are shown (a slow cross-fade), the third is being drawn.
 * The lookup moves each map along with the wind from the moment it was drawn, so clouds drift smoothly between redraws.
 * Map layout: u = compass angle, v = (elevation / 90 degrees) ^ 0.6, so the low sky, where a flat country shows its clouds, gets most of the rows.
 * Alpha is what still comes through from above: sun disc, moon and stars use it.
 */
export const VPOW = 0.6, BASE = 1300, CIRRUS = 9000;
const VS = /* glsl */ `void main(){ gl_Position=vec4(position.xy,0.,1.); }`;

/** 64^3 tiling noise, drawn by the graphics card at the start: R billows (inverted cell noise in three octaves), G smooth noise */
function noise3D(renderer: THREE.WebGLRenderer, n = 64) {
  const rt = new THREE.WebGL3DRenderTarget(n, n, n, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  rt.texture.wrapR = THREE.RepeatWrapping;
  const m = new THREE.ShaderMaterial({ vertexShader: VS, depthTest: false, depthWrite: false, uniforms: { uZ: { value: 0 } }, fragmentShader: /* glsl */ `precision highp float; uniform float uZ;
vec3 h3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float worley(vec3 p,float n){ vec3 q=p*n,i=floor(q),f=q-i; float d=1.; for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){ vec3 o=vec3(x,y,z); vec3 r=o+h3(mod(i+o,n)+n*3.)-f; d=min(d,dot(r,r)); } return 1.-sqrt(d); }
float vn(vec3 p,float n){ vec3 q=p*n,i=floor(q),f=q-i; f=f*f*(3.-2.*f); float r=0.; for(int k=0;k<8;k++){ vec3 o=vec3(k&1,(k>>1)&1,(k>>2)&1); vec3 w=mix(1.-f,f,o); r+=w.x*w.y*w.z*h3(mod(i+o,n)+n*7.).x; } return r; }
void main(){ vec3 p=vec3(gl_FragCoord.xy/${n.toFixed(1)},uZ); gl_FragColor=vec4(worley(p,4.)*.55+worley(p,8.)*.3+worley(p,16.)*.15, vn(p,4.)*.5+vn(p,8.)*.3+vn(p,16.)*.2,0.,1.); }` });
  const q = quad(m); for (let z = 0; z < n; z++) { m.uniforms.uZ.value = (z + 0.5) / n; renderer.setRenderTarget(rt, z); renderer.render(q.scene, q.cam); } m.dispose(); return rt;
}
function quad(m: THREE.Material) { const scene = new THREE.Scene(), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); const o = new THREE.Mesh(g, m); o.frustumCulled = false; scene.add(o); return { scene, cam: new THREE.Camera() }; }

export interface SkyMaps { textures: () => [THREE.Texture, THREE.Texture]; drift: THREE.Vector4; mix: () => number; update(frames: number, now: number, cam: THREE.Vector3): void; fill(now: number, cam: THREE.Vector3): void; dispose(): void; uniforms: Record<string, THREE.IUniform> }
/** `atmosphere` is the GLSL with scatter() and its constants, shared with the ambient map; `shared` the uniforms both read. */
export function createSkyMaps(renderer: THREE.WebGLRenderer, atmosphere: string, shared: Record<string, THREE.IUniform>, w: number, h: number, wind: THREE.Vector2): SkyMaps {
  const U: Record<string, THREE.IUniform> = { ...shared, uSize: { value: new THREE.Vector2(w, h) }, uNoise3: { value: null }, uOff: { value: new THREE.Vector2() }, uOff2: { value: new THREE.Vector2() },
    uThr: { value: 0.6 }, uThick: { value: 700 }, uCloudSun: { value: new THREE.Color() }, uCirSun: { value: new THREE.Color() }, uCir: { value: 0.5 }, uCloudAmb: { value: new THREE.Color() }, uTown: { value: new THREE.Color() }, uFront: { value: new THREE.Vector4(0, 0, 0, 0) }, uDusk: { value: 0 }, uSet: { value: 0 }, uKnee: { value: 1 } };
  const FS = /* glsl */ `precision highp float; precision highp sampler3D;
uniform vec3 uSun,uFill,uCloudSun,uCirSun,uCloudAmb,uTown; uniform vec2 uSize,uOff,uOff2,uWind; uniform float uSkyK,uNightK,uDeep,uThr,uThick,uCir,uRainK,uOvL,uDusk,uSet,uKnee; uniform vec4 uFront; uniform sampler2D uNoise; uniform sampler3D uNoise3;
${atmosphere}
${CLOUD_GLSL}
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
// cumulus: the ground plan comes from cloudMap (the same field shades the streets), the flat base sits at one height, tops rise where the plan is thick
float dens(vec3 p,bool fine){ float y=(p.y-${BASE.toFixed(1)})/uThick; if(y<0.||y>1.) return 0.; vec2 q=p.xz+uOff; float c=cloudMap(q)-uThr; if(c<-.05) return 0.;
  float body=c*5.-y*y*1.15-(1.-smoothstep(0.,.07,y))*.5; vec3 s=vec3(q.x,p.y,q.y); float n=texture(uNoise3,s/1150.).r; body-=(1.-n)*1.15-.32; if(fine) body-=(1.-texture(uNoise3,s/290.).r)*.42-.17; return clamp(body*2.2,0.,1.); }
float hg(float mu,float g){ return (1.-g*g)/pow(1.+g*g-2.*g*mu,1.5); }
void main(){
  vec2 uv=gl_FragCoord.xy/uSize; float az=uv.x*2.*PI, e=pow(uv.y,${(1 / VPOW).toFixed(5)})*PI*.5; vec3 d=vec3(sin(az)*cos(e),sin(e),-cos(az)*cos(e)); float el=max(d.y,.004), mu=dot(d,uSun);
  vec3 T,T2; vec3 col=scatter(normalize(vec3(d.x,el,d.z)),uSun,T)*uSkyK, hc=scatter(normalize(vec3(d.x,.03,d.z)),uSun,T2)*uSkyK; col=mix(col,hc,exp(-el*40.)*.8);
  // multiple scattering whitens the clear sky, most of all low down
  { float l=dot(col,vec3(.25,.6,.15)); col=mix(col,vec3(l)*vec3(1.02,1.02,1.04),.16+.22*exp(-el*5.))*(1.+.22*exp(-el*3.)*(1.-uNightK)); }
  // twilight floor and the glow of the town in the haze
  col+=vec3(.22,.42,1.)*.020*smoothstep(-.32,.02,uSun.y)*(1.-uDeep)*(1.-.6*smoothstep(0.,.6,el));
  { vec2 sh=normalize(uSun.xz+1e-5); float to=clamp(.5+.5*dot(normalize(d.xz+1e-5),sh),0.,1.), dh=(el-.13)*9.; col+=uDusk*(mix(vec3(.006,.021,.072),vec3(.016,.026,.046),exp(-el*5.))*mix(1.,.72,to*exp(-el*2.))+vec3(.030,.012,.014)*pow(1.-to,2.)*exp(-dh*dh)); col+=uSet*(vec3(.170,.052,.006)*pow(to,4.)*exp(-el*12.)+vec3(.030,.0125,.004)*pow(to,2.)*exp(-el*7.5)); }
  col+=uTown*(exp(-el*14.)*1.1+exp(-el*4.)*.28)*uNightK+vec3(.0032,.006,.0135)*uNightK*mix(.7,.5,uDeep);
  float tr=1.;
  // high cirrus, combed by the wind; it keeps the sun some minutes longer than the ground
  if(uCir>0.&&el>.02){ vec2 p=d.xz/el*${CIRRUS.toFixed(1)}+uOff2; vec2 q=vec2(p.x*.86+p.y*.5,p.y*.86-p.x*.5); q.y+=(texture2D(uNoise,q/61000.).r-.5)*6000.+(texture2D(uNoise,q/14500.+.7).g-.5)*1300.; q.x+=(texture2D(uNoise,q/23000.+.4).b-.5)*3600.;
    float f=texture2D(uNoise,q/vec2(64000.,19000.)).r*.52+texture2D(uNoise,q/vec2(27000.,8600.)+.3).g*.32+texture2D(uNoise,q/vec2(9800.,3300.)+.6).b*.16, mk=smoothstep(.45,.75,texture2D(uNoise,p/83000.+.13).r);
    float a=smoothstep(.36,1.02,f)*mk*uCir*smoothstep(.02,.16,el); vec3 cc=uCirSun*(.42+.12*hg(mu,.72))+uCloudAmb*.7+uTown*.3*uNightK; cc=mix(cc,cc*T,.35); col=mix(col,cc,a); tr*=1.-a*.7; }
  // cumulus
  if(uThr<.97&&el>.018){ float t0=${BASE.toFixed(1)}/el, len=min(uThick/el,5200.), j=hash12(gl_FragCoord.xy), od=0.; vec3 L=vec3(0.); float tc=1.; const int N=34; float ds=len/float(N);
    float ph=mix(hg(mu,.62),hg(mu,-.18),.45); vec3 sd=normalize(vec3(uSun.x,max(uSun.y,.06),uSun.z));
    for(int i=0;i<N;i++){ vec3 p=d*(t0+ds*(float(i)+j)); float r=dens(p,true); if(r<=0.) continue;
      float lo=0.; for(int k=0;k<5;k++){ float s=22.*pow(1.95,float(k)); lo+=dens(p+sd*s,k<2)*s*.72; }
      float y=clamp((p.y-${BASE.toFixed(1)})/uThick,0.,1.), sg=.030, a=1.-exp(-r*sg*ds);
      float beam=exp(-lo*sg)*ph+.42*exp(-lo*sg*.22)+.16*exp(-lo*sg*.05); // the second and third terms stand for light scattered many times
      vec3 c=uCloudSun*beam*.40+uCloudAmb*(.50+.62*y)+uTown*(1.-y)*.3*uNightK*uNightK;
      L+=tc*a*c; tc*=1.-a; if(tc<.02) break; }
    float air=exp(-t0/26000.), fade=smoothstep(.018,.05,el); L=mix(col*(1.-tc),L,air); vec3 nc=col*tc+L; col=mix(col,nc,fade); tr*=mix(1.,tc,fade); }
  // the closed deck. A front passes with the wind: it covers the far side first and leaves the west open first; deck light after the CIE overcast sky, zenith three times the horizon
  if(uFront.w>0.){ vec2 dh=normalize(d.xz+1e-5), pc=d.xz*(1500./max(el,.03))+uOff; float n1=texture2D(uNoise,pc/9000.).r, n2=texture2D(uNoise,pc/2600.+.3).g, n3=texture2D(uNoise,pc/800.+.7).b;
    float k=uFront.w*2.7-1.35+dot(dh,uFront.xy)*(1.-.75*el)*1.0+(n1-.5)*.9+(n2-.5)*.45; float cov=mix(smoothstep(-.16,.2,k),1.,smoothstep(.9,1.,uFront.w));
    float m=n2*.55+n3*.45, mott=mix(1.,.56+.9*mix(m,n1,.4),smoothstep(.03,.28,el)), edge=(1.-smoothstep(-.1,.65,k));
    vec3 g=vec3(.95,.98,1.03)*uOvL*(1.+2.*el)/3.*mott*(1.-.42*uRainK*(.7+.3*(1.-m)));
    g=mix(g,vec3(dot(g,vec3(.33)))*vec3(.86,.96,1.10),max(uRainK*.5,uFront.z*.65))*(1.-.38*uFront.z); // slate blue behind the rain
    g+=uCloudSun*edge*(.10+.16*pow(max(mu,0.),4.))*(1.-smoothstep(.9,1.,uFront.w)); // the sun catches the torn edge
    g+=uTown*(.85+1.6*exp(-el*3.))*(.35+1.1*mott)*uNightK*.62; // a lit town under low cloud
    col=mix(col,g,cov*smoothstep(-.01,.03,el)); tr*=1.-cov; }
  { float l=dot(col,vec3(.2126,.7152,.0722)); if(l>uKnee) col*=(uKnee+(l-uKnee)*.3)/l; } // highlights roll off as on film
  gl_FragColor=vec4(max(col,0.),tr); }`;
  U.uSun ??= { value: new THREE.Vector3() }; const n3 = noise3D(renderer); U.uNoise3.value = n3.texture;
  const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { ...U }, depthTest: false, depthWrite: false }), q = quad(mat);
  const mk = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping });
  let a = mk(), b = mk(), c = mk(), col = 0, k = 1, k0 = 0, span = 48; const drift = new THREE.Vector4(), /** field offset each map was drawn with */ oA = new THREE.Vector2(), oB = new THREE.Vector2(), oC = new THREE.Vector2(), off = new THREE.Vector2();
  const slice = (rt: THREE.WebGLRenderTarget, x0: number, x1: number) => { const r = renderer, prev = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false; rt.scissorTest = true; rt.scissor.set(x0, 0, x1 - x0, h); rt.viewport.set(0, 0, w, h); r.setRenderTarget(rt); r.render(q.scene, q.cam); r.setRenderTarget(prev); r.autoClear = ac; };
  const at = (now: number, cam: THREE.Vector3) => off.set(cam.x - wind.x * now, cam.z - wind.y * now), stamp = (now: number) => { (U.uOff.value as THREE.Vector2).copy(off); (U.uOff2.value as THREE.Vector2).copy(wind).multiplyScalar(-now * 2.2); };
  // the state of the light is taken when a map is started, so that all its slices agree
  const live = Object.keys(U).filter((n) => { const v = U[n].value; return typeof v === 'number' || v?.isColor || v?.isVector3 || v?.isVector4; }), source: Record<string, THREE.IUniform> = {};
  for (const n of live) { source[n] = U[n]; const v = U[n].value; mat.uniforms[n] = { value: typeof v === 'number' ? v : v.clone() }; }
  const freeze = () => { for (const n of live) { const v = source[n].value; if (typeof v === 'number') mat.uniforms[n].value = v; else mat.uniforms[n].value.copy(v); } };
  return {
    uniforms: U, drift, textures: () => [a.texture, b.texture], mix: () => k,
    /** draw the next slice; `frames` = how many frames one map may take */
    update(frames, now, cam) {
      at(now, cam); if (col > 0 && frames < span) { col = 0; k0 = k; } // the light changes: drop the slow picture and start a quick one, blending on from where we are
      if (col === 0) { oC.copy(off); stamp(now); freeze(); span = frames; }
      // in steady light every third frame draws a strip: two frames out of three cost nothing, and the picture still glides on through k and drift
      const n = span >= 150 ? 3 : 1; col++; if (col % n === 0) slice(c, Math.floor((w * (col - n)) / span), Math.floor((w * col) / span)); k = Math.min(1, k0 + (1 - k0) * (col / span));
      if (col >= span) { const t = a; a = b; b = c; c = t; oA.copy(oB); oB.copy(oC); col = 0; k = 0; k0 = 0; }
      drift.set(oA.x - off.x, oA.y - off.y, oB.x - off.x, oB.y - off.y);
    },
    /** the whole picture at once: the first frame and jumps */
    fill(now, cam) { at(now, cam); stamp(now); freeze(); slice(b, 0, w); slice(a, 0, w); oA.copy(off); oB.copy(off); col = 0; k = 0; k0 = 0; drift.set(0, 0, 0, 0); },
    dispose() { a.dispose(); b.dispose(); c.dispose(); n3.dispose(); mat.dispose(); },
  };
}
