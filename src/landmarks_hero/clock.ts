import * as THREE from 'three';
import type { Ctx } from '../core/types';
/**
 * Tower clocks that run with the time of the app. `clocks` in a landmark's JSON: [x, y, z, yaw degrees, radius] per dial, in model space (tools/hero/civic_lib.py writes it).
 * One mesh per landmark (one draw call, 400 triangles a dial): dial, hour marks and both hands, in front of the dial built into the model. The hands move once a minute of app time.
 * The mesh is in the scene from the start, so src/core/warm.ts prepares its program behind the title.
 */
export type ClockDef = [number, number, number, number, number];
const RANGE = 700, PALE = [.86, .85, .8], DARK = [.02, .022, .026];
export function createClock(ctx: Ctx, dials: ClockDef[], x: number, y: number, z: number, yaw: number) {
  const P: number[] = [], N: number[] = [], C: number[] = [], hands: number[] = [];
  const tri = (F: THREE.Matrix4, a: number[], b: number[], c: number[], col: number[]) => { const n = new THREE.Vector3(0, 0, 1).transformDirection(F); for (const p of [a, b, c]) { const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(F); P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); C.push(col[0], col[1], col[2]); } };
  const disc = (F: THREE.Matrix4, r: number, d: number, col: number[]) => { for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, b = (i + 1) / 40 * Math.PI * 2; tri(F, [0, 0, d], [r * Math.cos(a), r * Math.sin(a), d], [r * Math.cos(b), r * Math.sin(b), d], col); } };
  /** bar from r0 to r1 at angle a (0 = twelve, clockwise), half widths w0 and w1 */
  const bar = (F: THREE.Matrix4, a: number, r0: number, r1: number, w0: number, w1: number, d: number, col: number[]) => { const s = Math.sin(a), c = Math.cos(a), p = (r: number, w: number) => [s * r + c * w, c * r - s * w, d]; tri(F, p(r0, -w0), p(r0, w0), p(r1, w1), col); tri(F, p(r0, -w0), p(r1, w1), p(r1, -w1), col); };
  const frames = dials.map(([dx, dy, dz, a]) => new THREE.Matrix4().makeRotationY(a * Math.PI / 180).setPosition(dx, dy, dz));
  const draw = (F: THREE.Matrix4, r: number, h: number) => { const m = (h % 1) * Math.PI * 2, H = (h % 12) / 12 * Math.PI * 2; bar(F, H, -.14 * r, .5 * r, .055 * r, .075 * r, .125, DARK); bar(F, H, .5 * r, .6 * r, .075 * r, .004 * r, .125, DARK); bar(F, m, -.18 * r, .88 * r, .045 * r, .02 * r, .14, DARK); };
  dials.forEach((D, i) => { const F = frames[i], r = D[4]; disc(F, r, .085, DARK); disc(F, r * .97, .09, PALE); disc(F, r * .93, .095, DARK); disc(F, r * .6, .1, PALE); for (let k = 0; k < 12; k++) bar(F, k * Math.PI / 6, r * .65, r * .9, r * (k % 3 ? .05 : .085), r * (k % 3 ? .07 : .115), .105, PALE); });
  dials.forEach((D, i) => { hands.push(P.length); draw(frames[i], D[4], 0); hands.push(P.length); });
  const geo = new THREE.BufferGeometry(), pos = new THREE.Float32BufferAttribute(P, 3); pos.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pos); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: 0 }), glow = { value: 0 };
  mat.onBeforeCompile = (s) => { s.uniforms.uGlow = glow; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vec3(1., .86, .62) * uGlow;'); }; mat.customProgramCacheKey = () => 'hero-clock';
  const mesh = new THREE.Mesh(geo, mat); mesh.name = 'hero clock'; mesh.position.set(x, y, z); mesh.rotation.y = yaw; mesh.receiveShadow = true; mesh.castShadow = false; mesh.visible = false; ctx.scene.add(mesh); let minute = -1;
  return {
    /** dist = metres from the camera to the landmark */
    update(dist: number, shown: boolean) {
      mesh.visible = shown && dist < RANGE; if (!mesh.visible) return; glow.value = ctx.env.night * 1.1;
      const now = Math.floor(ctx.env.hour * 60); if (now === minute) return; minute = now;
      const old = P.length; P.length = 0; N.length = 0; C.length = 0; dials.forEach((D, i) => draw(frames[i], D[4], now / 60));
      const each = P.length / dials.length; dials.forEach((_, i) => { for (let k = 0; k < each; k++) pos.array[hands[i * 2] + k] = P[i * each + k]; }); P.length = 0; void old; pos.needsUpdate = true;
    },
    dispose() { ctx.scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}
