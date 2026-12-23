import * as THREE from 'three';
import { GUST, LEAF_SAMPLE, type Built } from './trees_model';

type Leaf = { indices: number[]; center: THREE.Vector3; area: number };
const LEAF_CARDS = 84;
const TRUNK_SIDES = 4;
const TRUNK_SECTIONS = 3;
export const SHADOW_TRIS = LEAF_CARDS * 2 + TRUNK_SIDES * TRUNK_SECTIONS * 2;

/** Sample the original crown in 3D and keep each sample's leaf cutout and orientation. */
function sampleCrown(p: THREE.BufferAttribute, leaves: Leaf[]) {
  const distances = new Float64Array(leaves.length).fill(Infinity);
  const cluster = new Int32Array(leaves.length);
  const samples: Leaf[] = [];
  let next = 0;
  while (samples.length < Math.min(LEAF_CARDS, leaves.length)) {
    const sample = leaves[next];
    const slot = samples.push(sample) - 1;
    let farthest = -1;
    for (let i = 0; i < leaves.length; i++) {
      const distance = leaves[i].center.distanceToSquared(sample.center);
      if (distance < distances[i]) { distances[i] = distance; cluster[i] = slot; }
      if (distances[i] > farthest) { farthest = distances[i]; next = i; }
    }
    if (farthest <= 0) break;
  }
  const coverage = new Float32Array(samples.length);
  leaves.forEach((leaf, i) => { coverage[cluster[i]] += leaf.area; });
  return samples.map((leaf, i) => {
    const scale = Math.min(2.6, Math.sqrt(coverage[i] / leaf.area));
    const points = leaf.indices.map((index) => new THREE.Vector3().fromBufferAttribute(p, index).sub(leaf.center).multiplyScalar(scale).add(leaf.center));
    return { leaf, points };
  });
}

/**
 * A vertex table shares one instanced draw per cascade between all species.
 * Two RGBA texels describe each vertex: local xyz/sway and atlas uv plus a leaf flag.
 */
export function* makeShadowTable(trees: Built[]) {
  const width = SHADOW_TRIS * 6;
  const data = new Float32Array(width * trees.length * 4);
  const bounds: THREE.Sphere[] = [];
  for (const [variant, { geo, trunkSegments }] of trees.entries()) {
    yield;
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv'), info = geo.getAttribute('aInfo'), idx = geo.index!.array;
    const leaves: Leaf[] = [];
    for (let k = 0; k < idx.length; k += 3) {
      if (info.getX(idx[k]) < 5) continue;
      const indices = Array.from(idx.slice(k, k + 6));
      const [a, b, c, , d] = indices.map((index) => new THREE.Vector3().fromBufferAttribute(p, index));
      leaves.push({ indices, center: a.clone().lerp(d, .5), area: a.distanceTo(b) * a.distanceTo(c) });
      k += 3;
    }
    let offset = variant * width * 4;
    const box = new THREE.Box3();
    const write = (point: THREE.Vector3, sway = 0, u = 0, v = 0, leaf = 0) => {
      data.set([point.x, point.y, point.z, sway, u, v, 0, leaf], offset);
      offset += 8;
      box.expandByPoint(point);
    };
    // The full model starts with nine vertices per trunk ring, including the bark seam.
    const trunk = new THREE.Vector3(), axis = new THREE.Vector3(), off = geo.getAttribute('aOff');
    for (let level = 0; level < TRUNK_SECTIONS; level++) {
      const lower = Math.round(level * trunkSegments / TRUNK_SECTIONS) * 9;
      const upper = Math.round((level + 1) * trunkSegments / TRUNK_SECTIONS) * 9;
      for (let side = 0; side < TRUNK_SIDES; side++) {
        const a = side * 2, b = a + 2;
        for (const i of [lower + a, lower + b, upper + a, lower + b, upper + b, upper + a]) write(trunk.fromBufferAttribute(p, i).addScaledVector(axis.fromBufferAttribute(off as THREE.BufferAttribute, i), Math.min(1, off.getW(i)) - 1)); // as slim as the drawn trunk
      }
    }
    yield;
    for (const { leaf, points } of sampleCrown(p, leaves)) {
      leaf.indices.forEach((index, k) => write(points[k], info.getZ(index), uv.getX(index), uv.getY(index), 1));
    }
    // Unused vertices remain zero, so their triangles are degenerate.
    bounds.push(box.getBoundingSphere(new THREE.Sphere()));
  }
  const texture = new THREE.DataTexture(data, width, trees.length, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return { texture, bounds };
}

export function treeShadowDepth(table: THREE.Texture, green: THREE.Texture, time: THREE.IUniform, wind: THREE.IUniform) {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: .5 });
  depth.customProgramCacheKey = () => 'tree-shadow-proxy';
  depth.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uProxy: { value: table }, uLeafG: { value: green }, uTime: time, uWindT: wind });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 iA;
      uniform sampler2D uProxy;
      uniform float uTime, uWindT;
      ${GUST}
      varying vec4 vLeaf;
      varying float vOpacity;`).replace('#include <begin_vertex>', `
      int variant = int(iA.z);
      vec4 point = texelFetch(uProxy, ivec2(gl_VertexID * 2, variant), 0);
      vLeaf = texelFetch(uProxy, ivec2(gl_VertexID * 2 + 1, variant), 0);
      vOpacity = iA.w;
      vec3 transformed = point.xyz;
      transformed += windSway(point.w, transformed.y, instanceMatrix[3].xz, uTime, uWindT);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uLeafG;
      varying vec4 vLeaf;
      varying float vOpacity;
      ${LEAF_SAMPLE}`).replace('#include <map_fragment>', `
      if (vLeaf.w > .5) diffuseColor.a = leafSample(uLeafG, vLeaf.xy, dFdx(vLeaf.xy), dFdy(vLeaf.xy)).a;
      diffuseColor.a *= vOpacity;`);
  };
  return depth;
}
