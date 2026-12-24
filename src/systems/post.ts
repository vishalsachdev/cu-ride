import { createRainImpacts } from './rain_impacts';
import { params as qp } from '../core/params';
import { phone } from '../core/device';
import * as THREE from 'three';
import { EffectComposer, RenderPass, Pass, EffectPass, Effect, EffectAttribute, BlendFunction, SMAAEffect, SMAAPreset, BloomEffect, VignetteEffect, ShaderPass } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import type { Ctx, System } from '../core/types';

/**
 * Own filmic grade instead of a stock tone mapper: a punchy ACES-style curve, a little more colour in the mid tones,
 * an S-curve for contrast, warm highlights / cool shadows, and an exposure that opens up at night (eye adaptation, cheaply).
 */
class GradeEffect extends Effect {
  constructor() {
    super('Grade', /* glsl */ `
      uniform float uExposure; uniform float uSat; uniform float uContrast; uniform float uNight; uniform float uGold; uniform float uWet; uniform float uRain; uniform float uRainLit; uniform float uTime; uniform float uAspect; uniform float uLean;
      uniform float uNightFill; uniform vec2 uSunUV; uniform float uGlow; uniform vec3 uSunCol;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      float h12(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      // Vary shutter length within each depth band. Keep the entire tapered drop inside its cell.
      float sheet(vec2 uv, float cols, float rows, float speed, float len, float dens, float seed){
        vec2 q=vec2((uv.x+uv.y*uLean)*cols*uAspect, uv.y*rows+uTime*speed+seed*7.);
        vec2 id=floor(q), f=fract(q); float h=h12(id+seed), h2=h12(id.yx+seed*3.7);
        if(h>dens) return 0.;
        float x=.14+.72*h2; len*=.38+.62*fract(73.1*h);
        float a=1.-smoothstep(0.,.11,abs(f.x-x));
        float y0=fract(h2*9.1)*(1.-len), t=clamp((f.y-y0)/len,0.,1.);
        float tail=smoothstep(0.,.09,t)*(1.-t)*(1.-t);
        return a*tail*(.5+.5*h);
      }
      vec3 rainOver(vec3 c, vec2 uv){
        float r=sheet(uv,42.,4.,6.4,.54,.13,1.)*.31
               +sheet(uv,98.,7.,6.3,.38,.34,2.)*.74
               +sheet(uv,218.,14.,7.,.28,.59,3.)*.62;
        if(r<=0.) return c;
        // streaks catch whatever light is around them: sample the picture a little away from the streak
        vec3 l=(texture2D(inputBuffer,uv+vec2(.012,0.)).rgb+texture2D(inputBuffer,uv-vec2(.012,0.)).rgb+texture2D(inputBuffer,uv+vec2(0.,.02)).rgb+texture2D(inputBuffer,uv-vec2(0.,.02)).rgb)*.25;
        float ll=dot(l,vec3(.2126,.7152,.0722));
        return c+vec3(.82,.88,1.)*r*uRain*(uRainLit+ll*1.5);
      }
      // ---- wet ground: what stands on the street is mirrored in it, drawn out towards the viewer. The ground shader writes its wetness into the scene alpha (1 = dry, up to 1.5 wet, 2 a puddle).
      // The road is flat and the camera hardly rolls, so everything a road pixel can mirror lies on one straight line up the screen.
      uniform float uWR; uniform sampler2D tScn, tSrc; uniform vec3 uCR, uCU, uCF; uniform vec2 uTan;
      vec3 wetRefl(vec3 c, vec2 uv, float depth){
        float m=clamp(texture2D(tScn,uv).a-1.,0.,1.); if(m<.02||depth>=.99999) return c;
        vec2 nd=(uv*2.-1.)*uTan; vec3 P=(uCF+uCR*nd.x+uCU*nd.y)*-getViewZ(depth); float h=-P.y, d=length(P.xz); if(h<.15||d>160.) return c;
        vec3 f=vec3(P.x,0.,P.z)/d, A=vec3(dot(f,uCR),dot(f,uCU),dot(f,uCF)), B=vec3(uCR.y,uCU.y,uCF.y);
        float be=atan(h,d), pud=smoothstep(.56,.95,m), wet=min(m,.5)*2.;
        vec3 q=A+B*.6; vec2 far=q.xy/q.z/uTan*.5+.5, dir=vec2((far.x-uv.x)/(far.y-uv.y),1.); float top=1.-uv.y, j=h12(uv*917.), e0=-h/d; vec3 s=vec3(0.);
        for(int k=0;k<22;k++){
          vec2 u=uv+dir*top*(float(k)+.25+.5*j)/22.; vec4 t=texture2D(tSrc,u); float l=dot(t.rgb,vec3(.2126,.7152,.0722)); if(l<1e-4) continue;
          float Y=(u.y*2.-1.)*uTan.y, ta=(A.y-Y*A.z)/(Y*B.z-B.y), Dq=l/t.a/(A.z+B.z*ta), r=Dq-d, H=h+ta*Dq; if(r<.2||H<0.) continue;
          float al=atan(H,r), x=al-be, sg=mix(.17,.09,pud), dT=top/22.*2.*uTan.y/(1.+ta*ta)*Dq/sqrt(r*r+H*H);   // lobe over the angle between source and mirror direction, times the angle this sample covers
          float F=.02+.98*pow(1.-sin(min(1.5,(al+be)*.5)),5.);
          s+=t.rgb*F*sg/(3.1416*(sg*sg+x*x))*min(dT,.5);
        }
        c+=s*uWR*wet*3.;
        if(pud>.01){ // standing water: a sharp mirror. The mirrored ray at elevation ta is 2h/(h/d-ta) away
          float w=sin(uTime*5.+d*9.)*.0012; // rain keeps the water moving
          vec3 hc=vec3(0.); float hit=0., pk=0.;
          for(int k=1;k<=14;k++){ float g=(float(k)-.5+.8*(j-.5))/14., ta=mix(e0,h/d*.985,g); vec3 z=A+B*ta; vec2 u=z.xy/z.z/uTan*.5+.5; if(u.y>.998) break; u.x+=w;
            float dz=readDepth(u); if(dz>=.99999) continue; float Ds=-getViewZ(dz)/z.z, Dr=2.*h/(h/d-ta); if(Ds<Dr&&Ds>d+.4){ hc=texture2D(inputBuffer,u).rgb; hit=1.; break; } }
          float F=.02+.98*pow(1.-sin(be),5.); c=mix(c,hc*F+c*(1.-F),hit*pud*.9);
        }
        return c;
      }
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
        vec3 c=max(inputColor.rgb,0.); if(uWR>0.) c=wetRefl(c,uv,depth); c*=uExposure;
        // veiling glare round the low sun: warm, strongest on open sky
        if(uGlow>0.){ vec2 d=(uv-uSunUV)*vec2(uAspect,1.); float r2=dot(d,d); float sky=step(.99995,depth); c+=uSunCol*uGlow*(exp(-r2*14.)*.5+exp(-sqrt(r2)*3.2)*.16)*mix(.3,1.,sky); }
        float l=dot(c,vec3(.2126,.7152,.0722));
        // the eye opens up in the shade: dark parts gain up to 0.6 stop by day, bright ones nothing (hue kept)
        { float k=1.+.36*(1.-uNight)*(1.-smoothstep(.015,.32,l)); c*=k; l*=k; }
        // night: shadows go cool and the picture is lifted a little, never grey
        // only the dark parts lose colour, as for the eye: lamps, lit windows, signals and what they light keep theirs
        float mx0=max(c.r,max(c.g,c.b)), dim=(1.-smoothstep(.06,.4,mx0))*(1.-.85*smoothstep(.12,.5,(mx0-min(c.g,c.b))/max(mx0,1e-4))*step(c.b,c.r)); /* what a lamp, a shop window or a tail light colours keeps that colour, even when it is dim */ c=mix(c,vec3(l)*vec3(.62,.78,1.),uNight*.55*dim);
        // rain: flat light, a little less colour, a cool cast
        c=mix(c,vec3(l)*vec3(.88,.97,1.12),uWet*.24*(1.-.9*uNight));   // uWet here is cloud cover: overcast and rain both give flat, cool light
        // golden hour: deeper, cooler shade and richer warm light
        c*=mix(vec3(1.),vec3(.88,.96,1.14),uGold*(1.-smoothstep(.0,.5,l))*.55);
        // sunlit leaves: camera film and eyes see gold and olive there, not lime. Bright green loses the part of its green above its red, bright yellow a little of its purity
        if(uGold>0.){ float k=min(1.,uGold*1.4)*smoothstep(.05,.32,l); c.g-=max(0.,c.g-max(c.r*.98,c.b))*.8*k; c.b+=max(0.,min(c.r,c.g)-c.b)*.16*k; }
        // strong warm light must not clip to neon yellow: very bright pixels drift towards the light's own luminance, not towards one saturated channel
        { float mx=max(c.r,max(c.g,c.b)); c=mix(c,vec3(dot(c,vec3(.2126,.7152,.0722))),smoothstep(1.1,4.,mx)*.45*(1.-uNight));
          // night: a lit pane or a lamp that is far over range goes amber, not paper white
          c*=mix(vec3(1.),vec3(1.,.8,.58),smoothstep(1.6,7.,mx)*uNight);
          c*=mix(1.,1./(1.+max(mx-1.,0.)*.5),uNight); }   // soft knee: a lit pane keeps its colour and level instead of clipping to white
        c=aces(c);
        // keep the hue of very bright colours from sliding to yellow-white too early
        float g=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(g),c,uSat*(1.+.22*uGold));
        // Preserve detail that the contrast curve would otherwise clip to zero.
        vec3 toe = min(c,vec3(.0005));
        // S-curve about mid grey in display space
        c=pow(c,vec3(1./2.2)); c=clamp((c-.5)*(uContrast+.06*uGold-.1*uWet)+.5,0.,1.); c=pow(c,vec3(2.2));
        // split tone: warm top, cool bottom
        float lw=dot(c,vec3(.2126,.7152,.0722)); c*=mix(vec3(.98,1.,1.02),vec3(1.03,1.0,.95),smoothstep(.15,.7,lw));
        c*=mix(vec3(1.),vec3(1.08,.96,.8),uGold*smoothstep(.25,.8,lw));
        // Adapt only to nearby dark surfaces. The depth test excludes sky and
        // the fade leaves the distant town and lit pools at their original levels.
        if(uNightFill>0. && depth<1. && lw<.022){
          float fill=uNightFill*(1.-smoothstep(18.,48.,-getViewZ(depth)))*(1.-smoothstep(.001,.022,lw));
          c+=fill*(vec3(.0013,.0021,.0039)+toe+min(.68*c,vec3(.005)));
        }
        if(uRain>0.) c=rainOver(c,uv);
        outputColor=vec4(c,inputColor.a);
      }`, { blendFunction: BlendFunction.NORMAL, attributes: EffectAttribute.DEPTH, uniforms: new Map<string, THREE.Uniform>([['uExposure', new THREE.Uniform(.72)], ['uSat', new THREE.Uniform(.93)], ['uContrast', new THREE.Uniform(1.06)], ['uNight', new THREE.Uniform(0)],
        ['uGold', new THREE.Uniform(0)], ['uWet', new THREE.Uniform(0)], ['uRain', new THREE.Uniform(0)], ['uRainLit', new THREE.Uniform(.1)], ['uTime', new THREE.Uniform(0)], ['uAspect', new THREE.Uniform(1.78)], ['uLean', new THREE.Uniform(.05)],
        ['uWR', new THREE.Uniform(0)], ['tScn', new THREE.Uniform(null)], ['tSrc', new THREE.Uniform(null)], ['uCR', new THREE.Uniform(new THREE.Vector3())], ['uCU', new THREE.Uniform(new THREE.Vector3())], ['uCF', new THREE.Uniform(new THREE.Vector3())], ['uTan', new THREE.Uniform(new THREE.Vector2(1, 1))],
        ['uNightFill', new THREE.Uniform(0)], ['uSunUV', new THREE.Uniform(new THREE.Vector2(.5, .5))], ['uGlow', new THREE.Uniform(0)], ['uSunCol', new THREE.Uniform(new THREE.Color(1, .6, .3))]]) });
  }
}

/** One NaN or infinite pixel turns into a black rectangle over most of the screen once bloom blurs it down its mip chain.
 *  Tested on the bits of the number: GPU compilers may optimise isnan() away. `?pp=bad` paints such pixels magenta on black. */
const cleanPass = (show: boolean) => new ShaderPass(new THREE.ShaderMaterial({
  uniforms: { inputBuffer: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy*.5+.5; gl_Position = vec4(position.xy,1.,1.); }',
  fragmentShader: /* glsl */ `
    uniform highp sampler2D inputBuffer; varying vec2 vUv;
    bool bad(vec4 c){ uvec4 e = floatBitsToUint(c) & uvec4(0x7f800000u); return any(equal(e, uvec4(0x7f800000u))); }
    void main(){
      ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(inputBuffer,0)-1; vec4 c = texelFetch(inputBuffer,p,0); bool b = bad(c);
      if (b) { // take the mean of the good neighbours
        vec4 s = vec4(0.); float n = 0.;
        for (int i=0;i<4;i++) { ivec2 d = i==0?ivec2(1,0):i==1?ivec2(-1,0):i==2?ivec2(0,1):ivec2(0,-1); vec4 q = texelFetch(inputBuffer,clamp(p+d,ivec2(0),top),0); if (!bad(q)) { s += q; n += 1.; } }
        c = n > 0. ? s/n : vec4(0.,0.,0.,1.);
      }
      c.rgb = clamp(c.rgb, vec3(0.), vec3(400.));
      gl_FragColor = ${show ? 'b ? vec4(50.,0.,50.,1.) : vec4(0.,0.,0.,1.)' : 'c'};
    }`,
}), 'inputBuffer');

/** Plain resolve copy for the debug paths that keep a separate guard pass. */
const copyPass = () => new ShaderPass(new THREE.ShaderMaterial({
  uniforms: { inputBuffer: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
  vertexShader: 'void main(){ gl_Position = vec4(position.xy,1.,1.); }',
  fragmentShader: 'uniform highp sampler2D inputBuffer; void main(){ gl_FragColor = texelFetch(inputBuffer, ivec2(gl_FragCoord.xy), 0); }',
}), 'inputBuffer');

/** Test only (`?pp=inject`): plants one NaN pixel right of the centre. */
const injectPass = () => new ShaderPass(new THREE.ShaderMaterial({
  uniforms: { inputBuffer: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
  vertexShader: 'void main(){ gl_Position = vec4(position.xy,1.,1.); }',
  fragmentShader: 'uniform highp sampler2D inputBuffer; void main(){ ivec2 p = ivec2(gl_FragCoord.xy), m = textureSize(inputBuffer,0)*5/8; gl_FragColor = p == m ? vec4(uintBitsToFloat(0x7fc00000u)) : texelFetch(inputBuffer,p,0); }',
}), 'inputBuffer');

/** The scene is drawn into its own MSAA target and resolved into the composer's plain input buffer. With the composer itself multisampled, every later full-screen pass
 *  (AO, NaN guard) wrote into a 4x half-float target and resolved it again; here only the scene pass pays for multisampling. `?pp=oldmsaa` restores the composer-wide MSAA. */
class MsaaScenePass extends RenderPass {
  constructor(scene: THREE.Scene, camera: THREE.Camera, readonly rt: THREE.WebGLRenderTarget, private copy: ShaderPass) { super(scene, camera); }
  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, outputBuffer: THREE.WebGLRenderTarget, dt?: number, stencil?: boolean) {
    super.render(renderer, this.rt, outputBuffer, dt, stencil);
    this.copy.render(renderer, this.rt, inputBuffer, dt, stencil);
  }
}

/** Rain only: a small picture (a quarter wide, a sixteenth high) of everything that stands on the street and can be mirrored in it: colour, and in alpha luminance / distance, so filtering keeps the distance of the bright part.
 *  Wet ground and sky are left out. Bright things count in full, dim walls a little. */
class WetSourcePass extends Pass {
  readonly rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  private m: THREE.ShaderMaterial; before: (() => void) | null = null;
  constructor(private src: THREE.WebGLRenderTarget, private cam: THREE.PerspectiveCamera) {
    super('WetSource'); this.needsSwap = false; this.enabled = false;
    this.fullscreenMaterial = this.m = new THREE.ShaderMaterial({ uniforms: { tC: { value: null }, tD: { value: null }, uPx: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2() }, uEx: { value: 1 } }, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy*.5+.5; gl_Position = vec4(position.xy,1.,1.); }',
      fragmentShader: /* glsl */ `uniform sampler2D tC; uniform highp sampler2D tD; uniform vec2 uPx,uNF; uniform float uEx; varying vec2 vUv;
        void main(){ vec3 s=vec3(0.); float a=0.; for(int j=0;j<8;j++) for(int i=0;i<2;i++){ vec2 u=vUv+(vec2(float(i),float(j))-vec2(.5,3.5))*uPx*2.; float dz=texture2D(tD,u).r; vec4 c=texture2D(tC,u); if(dz>=.99999||c.a>1.01||!(c.r+c.g+c.b<1e4)) continue;
          float l=dot(c.rgb,vec3(.2126,.7152,.0722)), z=uNF.x*uNF.y/(uNF.y-dz*(uNF.y-uNF.x)); vec3 v=min(c.rgb*(.8+.8*smoothstep(.08,.4,l*uEx)),vec3(12.)); s+=v; a+=dot(v,vec3(.2126,.7152,.0722))/z; }
          gl_FragColor=vec4(s,a)/16.; }` });
  }
  set exposure(v: number) { this.m.uniforms.uEx.value = v; }
  override render(renderer: THREE.WebGLRenderer) { this.before?.(); const u = this.m.uniforms; u.tC.value = this.src.texture; u.tD.value = this.src.depthTexture; u.uPx.value.set(1 / this.src.width, 1 / this.src.height); u.uNF.value.set(this.cam.near, this.cam.far); renderer.setRenderTarget(this.rt); renderer.render(this.scene, this.camera); }
  override setSize(w: number, h: number) { this.rt.setSize(Math.max(2, w >> 2), Math.max(2, h >> 4)); }
}

/** Dynamic resolution steps of the render scale; the scaler walks this ladder to hold 60 fps. */
/** Dynamic resolution: render scale of the buffers, 0.05 steps down to 0.5. Cost is about a fixed part plus the pixel part (measured: 6.7 ms + 12.7 ms x scale^2 at 1600x900, high), so a step is computed, not crawled. */
const TARGET = 14.5, OVER = 17.6;
/** Share of late pictures on a 60 Hz display (33 ms in place of 17). The median cannot see them until they are half of all: on a MacBook Air 38 to 48 % came late at "High 1.5" on the Quad and it still read 16.7 ms. */
const late = (d: number[]) => d.filter((v) => v > 20).length / d.length;

export function createPost(ctx: Ctx): System {
  const impacts = createRainImpacts(ctx);
  let fused = false, wetPass: WetSourcePass | null = null, sceneRT: THREE.WebGLRenderTarget | undefined, grade: GradeEffect, composer: EffectComposer, bloom: BloomEffect, W = 1, H = 1, base = 1, scale = 1;
  const fixed = qp.get('dyn') === '0'; // ?dyn=0 pins the full resolution for benchmarks
  let autoQ: { level: number; label: string } | null = null, aoPass: InstanceType<typeof N8AOPostPass> | null = null;
  /** A phone on Auto starts at its own top step and has more below it than a computer: the pixels first, then the tree detail, then the ambient occlusion. Its last step down, 'low', is a fresh page load. */
  const phoneAuto = () => phone && ctx.quality === 'medium' && !!(ctx as any).auto;
  const levels = (): { label: string; s: number; ms: number; bal: boolean; ao: boolean }[] => {
    const b = base, s1 = Math.min(1, 1.25 / b), ms = (s: number) => (b * s >= 1.249 ? 2 : 4);
    if (phoneAuto()) {
      const L = [{ label: 'Phone 1.25', s: s1, ms: 2, bal: false, ao: true }, { label: 'Phone balanced', s: s1, ms: 2, bal: true, ao: true }, { label: 'Phone light', s: Math.min(1, 1 / b), ms: 2, bal: true, ao: false }]; // one sample count for all: another one makes the driver build every pipeline again, a freeze of 2 s in Safari
      return L.filter((x, i) => !i || x.s !== L[i - 1].s || x.ms !== L[i - 1].ms || x.bal !== L[i - 1].bal || x.ao !== L[i - 1].ao);
    }
    const L = [{ label: 'High ' + +b.toFixed(2), s: 1, ms: ms(1), bal: false, ao: true }]; // 2 samples once pixels are small (effective ratio 1.25 or more)
    if (s1 < 0.999) L.push({ label: 'High 1.25', s: s1, ms: 2, bal: false, ao: true }); L.push({ label: 'Balanced', s: s1, ms: 0, bal: true, ao: true }); return L;
  };
  let lvl = -1, mf: number[] = [], skip = 0, overT = 0, applied = false, measuring = false;
  /** what is kept for the session: 'B' = Balanced on a computer, whose number depends on the display (1 or 2) */
  const levelName = () => (!phoneAuto() && lvl === levels().length - 1 ? 'B' : String(lvl));
  const keep = (v: string) => { try { sessionStorage.setItem('cuRide.auto', v); } catch { /* private mode */ } };
  const setLevel = (i: number) => { const L = levels()[i]; lvl = i; apply(L.s); (ctx as any).setMsaa?.(L.ms); (ctx as any).treeBalance?.(L.bal); if (aoPass && !L.ao) { /* only ever stepping down: the occlusion pass leaves for good and gives its buffers back */ composer.removePass(aoPass); for (const v of Object.values(aoPass)) (v as { isWebGLRenderTarget?: boolean; dispose?(): void } | null)?.isWebGLRenderTarget && (v as { dispose(): void }).dispose(); aoPass = null; } autoQ!.label = L.label; win.length = 0; since = 0; overN = 0; };
  let rodeAt = 0, rode = false, settled = false, ahead = false, sun: any = null; ctx.on('start', () => { rode = true; rodeAt = performance.now(); });
  const sunP = new THREE.Vector3(); let ex = -1, since = 0, overN = 0, started = false, probing = 0; const win: number[] = [];
  /** The canvas keeps its full size (resizing it costs a frame of 130 to 290 ms); only the buffers behind it shrink, and the last pass stretches them over the canvas. */
  const log: number[][] = []; let lastMed = 0; (ctx as any).scaleLog = log;
  const apply = (s: number) => {
    log.push([+ctx.time.toFixed(1), s, +lastMed.toFixed(1), probing]);
    const r = ctx.renderer, c: any = composer; if (Math.abs(r.getPixelRatio() - base) > 1e-6) r.setPixelRatio(base); composer.setSize(W, H, false); scale = s;
    if (s >= 0.999) { if (sceneRT) { const v = r.getDrawingBufferSize(new THREE.Vector2()); sceneRT.setSize(v.x, v.y); } return; }
    const v = r.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(2, Math.round(v.x * s)), h = Math.max(2, Math.round(v.y * s));
    c.inputBuffer.setSize(w, h); c.outputBuffer.setSize(w, h); c.depthRenderTarget?.setSize(w, h); for (const p of c.passes) p.setSize(w, h); sceneRT?.setSize(w, h);
  };
  return {
    name: 'post',
    init() {
      autoQ = ctx.quality === 'low' || qp.get('dyn') === '0' ? null : ((ctx as any).auto as { level: number; label: string } | null ?? null);
      const { scene, camera, renderer, quality } = ctx, dbg = new Set((qp.get('pp') ?? '').split(',')) /* debug: noao, nomsaa, raw */, hi = quality === 'high' || quality === 'ultra';
      // MSAA on the scene pass cleans thin geometry (window mullions, wires, spokes, rims) before it is tone mapped: 4 samples on high and ultra, 2 on medium (measured: window trim went from crawling lines to clean)
      composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: dbg.has('msaa2') ? 2 : dbg.has('msaa4') ? 4 : dbg.has('nomsaa') ? 0 : quality === 'low' ? 0 : quality === 'medium' || phone ? 2 : 4 });
      if (dbg.has('outns')) { composer.outputBuffer.samples = 0; composer.outputBuffer.dispose(); } // experiment
      const ms = dbg.has('msaa2') ? 2 : dbg.has('msaa4') ? 4 : dbg.has('nomsaa') ? 0 : quality === 'low' ? 0 : quality === 'medium' || phone ? 2 : 4;
      if (dbg.has('oldmsaa') || ms === 0) composer.addPass(new RenderPass(scene, camera));
      else {
        composer.multisampling = 0; const v = renderer.getDrawingBufferSize(new THREE.Vector2());
        sceneRT = new THREE.WebGLRenderTarget(v.x, v.y, { type: THREE.HalfFloatType, samples: ms, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); sceneRT.texture.generateMipmaps = false; sceneRT.depthTexture = new THREE.DepthTexture(v.x, v.y, THREE.FloatType); // float depth, as the composer's own buffers: the depth blit needs equal formats
        fused = !(dbg.has('noclean') || dbg.has('inject') || dbg.has('bad')); // the resolve copy also does the NaN guard, so no separate full-screen pass
        composer.addPass(new MsaaScenePass(scene, camera, sceneRT, fused ? cleanPass(false) : copyPass()));
        if (!dbg.has('nowet')) composer.addPass(wetPass = new WetSourcePass(sceneRT, camera));
        const c: any = composer, blit = c.blitDepthBuffer.bind(composer); c.blitDepthBuffer = (t: THREE.WebGLRenderTarget) => blit(t === composer.inputBuffer ? sceneRT! : t); // depth for AO and sky mask comes from the scene target
      }
      if (quality !== 'low' && !dbg.has('noao')) {
        const ao = new N8AOPostPass(scene, camera);
        ao.autoDetectTransparency = false; ao.configuration.transparencyAware = false; // transparency-aware mode renders the scene again: far too dear
        ao.setQualityMode('Performance');
        // radius ~1.4 m reads as contact shadow under wheels, eaves and tree trunks; the falloff and depth-aware upsample keep halos off silhouettes
        Object.assign(ao.configuration, { aoRadius: 1.4, distanceFalloff: 0.7, intensity: quality === 'medium' ? 2.2 : 2.8, halfRes: quality !== 'ultra' && !dbg.has('aofull'), gammaCorrection: false, aoSamples: quality === 'ultra' ? 16 : hi ? 10 : phone ? 6 : 8, denoiseSamples: quality === 'ultra' ? 8 : 4, denoiseRadius: 8, denoiseIterations: dbg.has('di1') ? 1 : 2, depthMips: dbg.has('dm1') });
        composer.addPass(aoPass = ao);
      }
      if (dbg.has('inject')) composer.addPass(injectPass()); // positive control for the guard below
      if (!dbg.has('noclean') && !fused) composer.addPass(cleanPass(dbg.has('bad')));
      bloom = new BloomEffect({ intensity: 0.32, luminanceThreshold: 1.25, luminanceSmoothing: 0.4, mipmapBlur: true, radius: 0.72, levels: phone && quality !== 'high' ? 5 : 7 });
      grade = new GradeEffect();
      const smaa = new SMAAEffect({ preset: { low: SMAAPreset.LOW, medium: SMAAPreset.MEDIUM, high: SMAAPreset.HIGH, ultra: SMAAPreset.ULTRA }[quality] });
      composer.addPass(new EffectPass(camera, ...[dbg.has('nobloom') ? null : bloom, grade, dbg.has('nosmaa') ? null : smaa, new VignetteEffect({ darkness: 0.3, offset: 0.35 })].filter((e): e is Effect => !!e))); // pp=nobloom,nosmaa: profiling only
      (ctx as any).setMsaa = (n: number) => { if (sceneRT && sceneRT.samples !== n) { sceneRT.samples = n; sceneRT.dispose(); (window as any).CU?.warm?.again(); } }; // takes effect at the next render (one buffer reallocation)
      (ctx as any).sceneTarget = () => sceneRT ?? composer.inputBuffer; // what the scene is drawn into: src/core/warm.ts compiles and touches with it
      (ctx as any).composer = composer; (ctx as any).renderScale = () => scale; // tools/gpu.mjs times each pass through this
      if (phone && !dbg.has('raw')) { // the driver has nothing to do while the other systems load: let it build the shaders of the passes now, side by side, not one after another in the first frame
        const found = new Set<THREE.Material>(), seen = new Set<object>(), quad = new THREE.Mesh(new THREE.PlaneGeometry().deleteAttribute('normal')), /* the same inputs and the same target as the real draw, or three builds a second program */ stage = new THREE.Scene().add(quad), prev = renderer.getRenderTarget();
        const walk = (v: any, depth: number) => { if (!v || typeof v !== 'object' || seen.has(v) || ArrayBuffer.isView(v) || v === scene || v === camera || v === renderer || v.isTexture || v.isWebGLRenderTarget) return; seen.add(v); if (v.isShaderMaterial) { found.add(v); return; } if (depth) for (const x of Object.values(v)) walk(x, depth - 1); };
        const n8 = aoPass as any; if (n8?.depthMipsSupported && !n8.configuration.depthMips) { n8.depthMipsSupported = false; n8.configureAOPass(n8.configuration.depthBufferType, false); n8.effectShaderQuad.material.uniforms.depthMipAtlas.value = null; n8.depthMipAtlas.releaseTarget(); } // what N8AO does in its first render: before it, this would build a shader that is thrown away
        for (const p of composer.passes) {
          found.clear(); walk(p, 4);
          for (const m of found) { quad.material = m; renderer.setRenderTarget(p.renderToScreen && m === (p as any).fullscreenMaterial ? null : composer.outputBuffer); try { renderer.compile(quad, camera, stage); } catch (e) { console.warn('[post] early shader', e); } }
        }
        renderer.setRenderTarget(prev); quad.geometry.dispose();
      }
      ctx.render = dbg.has('raw') ? () => renderer.render(scene, camera) : (dt) => composer.render(dt);
      ctx.resize = (w, h) => {
        W = w; H = h;
        const ratio = renderer.getPixelRatio(), changed = ratio !== base;
        const balanced = lvl === levels().length - 1;
        base = ratio;
        if (!changed) { apply(scale); return; }
        ahead = false; overT = since = overN = 0; mf = []; win.length = 0; skip = 8;
        if (autoQ && lvl >= 0) {
          // The middle High step disappears at 1x. Preserve Balanced by name.
          const last = levels().length - 1;
          setLevel(phoneAuto() ? Math.min(lvl, last) : balanced ? last : Math.min(lvl, last - 1));
          if (!measuring) keep(levelName());
        } else apply(1);
      };
    },
    update(dt) {
      const u = grade.uniforms, n = ctx.env.night, e = ctx.env;
      // dusk and night exposure: about +1.3 stops when the sun is well down, and a bit lower in the glare of high noon
      u.get('uNightFill')!.value = e.nightFill ?? 0; u.get('uNight')!.value = n; const tgt = ((e as any).exposure as number) ?? 1; if (ex < 0) ex = tgt; ex += (tgt - ex) * (1 - Math.exp(-dt * 2.5)); u.get('uExposure')!.value = 0.78 * ex;
      // golden hour factor: a bell over sun elevation of about 2 to 16 degrees
      { // reflections in wet ground: only in rain, and nothing at all runs when it is dry
        const wr = wetPass && e.wet > 0.05 ? Math.min(1, e.wet) * (0.4 + 0.6 * n) : 0; u.get('uWR')!.value = wr; if (wetPass) wetPass.enabled = wr > 0;
        if (wr > 0) wetPass!.before = () => { const c = ctx.camera, m = c.matrixWorld.elements, /* at render time: the bike moves the camera after this update */ ty = Math.tan((c.fov * Math.PI) / 360) / c.zoom; u.get('tScn')!.value = sceneRT!.texture; u.get('tSrc')!.value = wetPass!.rt.texture; wetPass!.exposure = u.get('uExposure')!.value; (u.get('uCR')!.value as THREE.Vector3).set(m[0], m[1], m[2]); (u.get('uCU')!.value as THREE.Vector3).set(m[4], m[5], m[6]); (u.get('uCF')!.value as THREE.Vector3).set(-m[8], -m[9], -m[10]); (u.get('uTan')!.value as THREE.Vector2).set(ty * c.aspect, ty); }; }
      const sy = e.sunDir.y, sk = THREE.MathUtils.smoothstep; e.rainSplit = true; const rain = e.rain ?? e.wet, cloud = Math.min(1, Math.max(e.cloud ?? 0, rain)), gold = sk(sy, 0.02, 0.1) * (1 - sk(sy, 0.2, 0.5)) * (1 - cloud);
      u.get('uGold')!.value = gold; u.get('uWet')!.value = cloud; u.get('uRain')!.value = !(globalThis as any).CUSettings?.reduceMotion && rain > 0.02 ? Math.min(1, rain * 1.2) : 0; u.get('uRainLit')!.value = 0.3 - 0.22 * n; if (!(globalThis as any).CUSettings?.reduceMotion) u.get('uTime')!.value = (u.get('uTime')!.value + dt) % 1000; /* else the puddles stand still too, and go on from there */ u.get('uAspect')!.value = W / H;
      impacts.update(dt, H*base*scale);
      u.get('uLean')!.value = 0.05 + Math.min(0.2, ctx.player.speed * 0.012);
      // sun glare: project the sun to the screen; only while it is in front of the camera and near the horizon
      sunP.copy(ctx.camera.position).addScaledVector(e.sunDir, 1000).project(ctx.camera); const front = sunP.z < 1 && sy > -0.02;
      (u.get('uSunUV')!.value as THREE.Vector2).set(sunP.x * 0.5 + 0.5, sunP.y * 0.5 + 0.5); u.get('uGlow')!.value = front ? (0.12 + 0.5 * gold) * (1 - cloud) * sk(sy, -0.02, 0.05) : 0; (u.get('uSunCol')!.value as THREE.Color).copy(e.sunColor); bloom.intensity = 0.32 * (1 - 0.4 * n) + 0.12 * gold;
      if (autoQ && !fixed && !applied && W > 1) { // automatic quality: start at the level kept for this session, or at the top
        applied = true; if (autoQ.level === 99) { autoQ.label = 'Medium'; measuring = false; } else { const last = levels().length - 1; setLevel(Math.min(Math.max(0, autoQ.level), phoneAuto() || autoQ.level === 98 ? last : last - 1)); /* a number under 98 is a High step: on another display it must not become Balanced */ measuring = autoQ.level < 0; skip = 8; }
      }
      // The level is chosen behind the title, with the shadow redrawn every frame as when riding: a step reallocates the buffers and, with another sample count, makes the driver build every pipeline again.
      const warm = (window as any).CU?.warm, title = !rode && ctx.paused; (ctx as any).levelOpen = title && !!autoQ && autoQ.level !== 99 && !settled; if (fixed || ctx.time < 2.5 || (ctx.paused && !title)) return;
      if (title) { const w = (window as any).CU?.world; if (!autoQ ? started && !overN : autoQ.level === 99) settled = true; /* a fixed quality only checks its render scale once */ if (settled || document.hidden || !(w && w.ready >= 9 && w.pending === 0 && warm?.idle)) { skip = Math.max(skip, 4); win.length = since = 0; mf = []; return; } sun ??= ctx.scene.children.find((o: any) => o.isLight && o.castShadow); if (sun) sun.shadow.needsUpdate = true; }
      // level chosen: build the pipelines of the next step down too (its sample count), in case the ride needs it, then go back
      if (title && !measuring && autoQ && autoQ.level !== 99) { const L = levels(), n = L[Math.min(lvl + 1, L.length - 1)].ms, ms = L[lvl].ms; if (!ahead && n !== ms) { ahead = true; (ctx as any).setMsaa?.(n); return; } if (ahead) (ctx as any).setMsaa?.(ms); settled = true; return; }
      // dynamic resolution on the median of 48-frame windows (a vsynced display makes the frame time 8.3, 16.7, 25 ms ...). The first window after the start picks the scale the cost model predicts;
      // later it only steps down, and only after three windows in a row over budget, so one spike changes nothing. It never goes up again (a rider sees every step), and never below an effective pixel ratio of 1.25.
      const rodeFor = rode ? (performance.now() - rodeAt) / 1000 : 0; if (phone && rode && rodeFor < 4) { mf = []; win.length = since = 0; skip = 8; return; } // right after Start the frames are slow from loading, not from the picture
      if (autoQ && measuring) { // about a second on the start screen, once the first tiles are up: step down the ladder until the median frame fits a 60 Hz display
        const w = (window as any).CU?.world; if (document.hidden || !(w && ((w.ready >= 9 && w.pending === 0) || (phone && rode && rodeFor > 15)))) return; if (phone && !warm?.idle && !(rode && rodeFor > 15)) { mf = []; skip = 8; return; } /* on a line that never stops loading, or at the edge of the map with fewer than nine tiles, measure after 15 s all the same */ if (skip > 0) { skip--; return; }
        mf.push(dt * 1000); if (mf.length < 30) return; const so = [...mf].sort((a, b) => a - b), m = so[15], locked = so[3] >= 15.8; mf = []; lastMed = m; // locked: a 60 Hz display shows 16.7 for everything that fits, so only a median over 15.5 that is not locked steps down
        if (m <= 15.5 || (locked && m <= 17.4 && late(so) <= .1)) { measuring = false; keep(levelName()); } else if (lvl < levels().length - 1) { setLevel(lvl + 1); skip = 8; } else { measuring = false; keep('M'); } // Medium starts with the next page load: a reload here would throw a rider out about 12 s into the ride
        return;
      }
      win.push(dt * 1000); if (win.length > 48) win.shift(); since++; if (since < 48) return; since = 0;
      const med = [...win].sort((a, b) => a - b)[24], fix = 5, floor = Math.min(1, 1.25 / base), span = win.reduce((a, b) => a + b, 0), slow = med > OVER || (med > 15.5 && late(win) > .15); lastMed = med; win.length = 0;
      if (autoQ) { // riding: no steps, except one level down after about 10 s of overload; a good window takes its time off again
        overT = slow ? overT + span : Math.max(0, overT - span); if (overT >= 10000 && autoQ.level !== 99 && lvl < levels().length - 1) { overT = 0; setLevel(lvl + 1); keep(levelName()); } return;
      }
      if (med <= OVER) { overN = 0; started = true; return; }
      if (started && ++overN < 3) return;
      overN = 0; const t = Math.max(floor, Math.min(scale - 0.05, scale * Math.sqrt(Math.max(0.05, (TARGET - fix) / Math.max(fix + 1, med - fix))))); started = true; if (t < scale - 0.001) apply(Math.max(floor, Math.floor(t * 20) / 20));
    },
    dispose() { impacts.dispose(); composer.dispose(); },
  };
}
