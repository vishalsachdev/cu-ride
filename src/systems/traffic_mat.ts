import * as THREE from 'three';

/** Materials shared by the traffic system and the model viewer. One physical material draws paint, trim, plastic, chrome, lamps and tyres: roughness, metalness,
 *  clear coat and whether the instance colour applies come per vertex from the aSurf attribute (see traffic_body.ts). */
export function carMaterials() {
  const body = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.4, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 1.1 });
  body.defines!.AIR_LAMPS = 0.6; body.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec4 aSurf;\nvarying vec4 vSurf;\n' + sh.vertexShader.replace('#include <color_vertex>', `
      vSurf = aSurf; vColor = vec4(color, 1.0);
      #ifdef USE_INSTANCING_COLOR
        vColor = vec4(color * mix(vec3(1.0), instanceColor.xyz, aSurf.x), 1.0);
      #endif`);
    sh.fragmentShader = 'varying vec4 vSurf;\n' + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.z;')
      .replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('material.clearcoat = clearcoat;', 'material.clearcoat = clearcoat * vSurf.w;'));
  };
  body.customProgramCacheKey = () => 'carbody1';
  // glass for the near level: reflection at full strength, what is behind shows at 55 per cent
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0e12, roughness: 0.04, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const proxy = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  // lamp lenses (their own mesh per type): unlit they are dark glossy lens colour; the per-instance iLamp (head, tail, right and left indicator level) drives the emission, values above 1 bloom
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.14, metalness: 0.1, envMapIntensity: 1.2 });
  lamp.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aKind;\nattribute vec4 iLamp;\nvarying vec4 vLamp;\nvarying float vKind;\n' + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n vKind = aKind; vLamp = iLamp;');
    sh.fragmentShader = 'varying vec4 vLamp;\nvarying float vKind;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vKind < 0.5 ? vec3(1.0, 0.93, 0.78) * vLamp.x : vKind < 1.5 ? vec3(0.62, 0.006, 0.004) * vLamp.y : vec3(1.0, 0.36, 0.015) * (vKind < 2.5 ? vLamp.z : vLamp.w);');
  };
  lamp.customProgramCacheKey = () => 'carlamp2';
  return { body, glass, proxy, lamp };
}
