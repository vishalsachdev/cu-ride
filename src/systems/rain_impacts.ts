import * as THREE from 'three';
import type { Ctx } from '../core/types';
import { GEO } from './bike_model';

// A short ballistic fan at each strike. The last slots follow the rear contact
// patch at emission only, so a turn leaves the spray behind in world space.
const STRIKES = 52, SPRAY = 24, N = STRIKES + SPRAY;
export function createRainImpacts(ctx: Ctx) {
  const geom = new THREE.BufferGeometry(), size = { value: 0 }, brightness = { value: 0 };
  const pos = new THREE.BufferAttribute(new Float32Array((STRIKES * 3 + SPRAY) * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const opacity = new THREE.BufferAttribute(new Float32Array(pos.count), 1).setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', pos); geom.setAttribute('strength', opacity);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, // preserve road wetness
    uniforms: { uHeight: size, uLight: brightness },
    vertexShader: `
      attribute float strength; uniform float uHeight; varying float alpha;
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(.008*uHeight*projectionMatrix[1][1]/max(.5,-v.z),1.4,9.);
        alpha=strength*smoothstep(.3,1.,-v.z);
      }`,
    fragmentShader: `
      varying float alpha; uniform float uLight;
      void main(){
        vec2 p=(gl_PointCoord-.5)*vec2(2.6,2.);
        gl_FragColor=vec4(vec3(.74,.86,1.)*uLight,alpha*(1.-smoothstep(.0,1.,dot(p,p))));
      }`,
  });
  const points = new THREE.Points(geom, mat);
  // Warm the same object behind the title even if the first sky is dry.
  points.name = 'pavement splashes and tyre spray'; points.frustumCulled = false; points.visible = false;
  ctx.scene.add(points);
  let seed = 3181, active = false;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const drops = Array.from({length:N}, () => ({ x:0, y:0, z:0, dx:0, dz:0, age:0, life:0, delay:random()*.18, weight:0 }));
  return {
    update(dt: number, height: number) {
      const { player: p, env: e } = ctx, rain = e.rain ?? e.wet;
      const spray = p.speed > 4 && !ctx.paused ? e.wet * Math.min(1, .12 + (p.speed - 4) * .44) : 0;
      if ((globalThis as any).CUSettings?.reduceMotion || (rain<=.02 && spray<=.02)) {
        if (active) for (const d of drops) { d.life=0; d.delay=random()*.18; }
        active=false; points.visible=false; return;
      }
      active = true; size.value = height; brightness.value = .6 - .51*e.night;
      const fx=Math.sin(p.heading), fz=-Math.cos(p.heading);
      let count=0;
      for (let i=0; i<N; i++) {
        const d=drops[i], tyre=i>=STRIKES;
        d.delay-=dt;
        if (d.delay<=0) {
          const k=tyre ? spray : rain;
          d.life=0; d.delay=.14+random()*.13;
          if (k<=.02 || random()>k) continue;
          const angle=random()*Math.PI*2, r=tyre ? 0 : 7.65*random();
          d.x=p.pos.x+(tyre ? -fx*(GEO.axleZ+.13) : r*Math.cos(angle));
          d.z=p.pos.z+(tyre ? -fz*(GEO.axleZ+.13) : r*Math.sin(angle));
          // Surface classes 0..6 are roads, parking, cycleways, sidewalks and plazas.
          const surface = ctx.surfaceAt(d.x,d.z);
          if (surface<0 || surface>6) continue;
          d.y=ctx.groundAt(d.x,d.z)+.015;
          if (!Number.isFinite(d.y) || (tyre && Math.abs(d.y-p.pos.y)>.25)) continue;
          const side=(random()-.5)*1.2;
          d.dx=tyre ? -fx*.7-fz*side : .45*Math.cos(angle);
          d.dz=tyre ? -fz*.7+fx*side : .45*Math.sin(angle);
          d.age=0; d.life=d.delay*(tyre ? 1 : .74); d.weight=(tyre ? .27 : .47)*(.55+.45*random());
        }
        d.age+=dt;
        if (d.age>=d.life || (tyre ? spray : rain)<=.02 || (d.x-p.pos.x)**2+(d.z-p.pos.z)**2>7.8**2) continue;
        // Gravity brings the beads back to the impact height at the end of life.
        const t = d.age, y = d.y + 4.905*t*(d.life-t), alpha = d.weight*(1-t/d.life);
        let dx=d.dx*t, dz=d.dz*t;
        for (let j=0;j<(tyre ? 1 : 3);j++) {
          pos.setXYZ(count,d.x+dx,y-.006*j,d.z+dz); opacity.setX(count++,alpha);
          const x=dx; dx=-.5*x-.866*dz; dz=.866*x-.5*dz;
        }
      }
      points.visible=count>0; geom.setDrawRange(0,count);
      if (count) pos.needsUpdate=opacity.needsUpdate=true;
    },
    dispose() { ctx.scene.remove(points); geom.dispose(); mat.dispose(); },
  };
}
