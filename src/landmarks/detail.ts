import * as THREE from 'three';
import type { Ctx } from '../core/types';

export const SHADOW_RANGE = 350; // 270 m view-depth cascade, including some off-screen casters
const size = new THREE.Vector2();
/** Pixels per metre at unit depth. Transition over 30 m at 900p, scaled by viewport and FOV. */
export function detailScale(ctx: Ctx) {
  return THREE.MathUtils.clamp(ctx.renderer.getSize(size).y * ctx.camera.projectionMatrix.elements[5] / 1500, .65, 1.4);
}

export function detailFade(distance: number, scale: number) {
  return 1 - THREE.MathUtils.smoothstep(distance / scale, 76, 88);
}

/** Complementary opaque masks preserve depth writes and keep the low mesh usable as a shadow caster. */
export function fadeMaterial(source: THREE.Material, detail: boolean, fade: THREE.IUniform<number>, ceiling?: THREE.IUniform<number>) {
  const material = source.clone();
  const key = source.customProgramCacheKey();
  material.customProgramCacheKey = () => key + (detail ? ':detail-fade' : ceiling ? ':mid-fade' : ':base-fade');
  material.onBeforeCompile = (s, renderer) => {
    source.onBeforeCompile.call(source, s, renderer);
    s.uniforms.uLandmarkDetail = fade;
    if (ceiling) s.uniforms.uLandmarkCeiling = ceiling;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLandmarkDetail;' + (ceiling ? '\nuniform float uLandmarkCeiling;' : ''))
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float lodPixel = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715))));
        if (lodPixel ${detail ? '>=' : '<'} uLandmarkDetail${ceiling ? ' || lodPixel >= uLandmarkCeiling' : ''}) discard;`);
  };
  return material;
}
