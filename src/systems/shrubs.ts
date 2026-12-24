import * as THREE from 'three';
import { LAMP_GLSL, lampUniforms } from './props_mat';
/** street lamps on bushes and hedges, once per vertex: without it a bush beside a lamp was a black hole at night */
export function lampLit(s: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }) {
  Object.assign(s.uniforms, lampUniforms);
  s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vLampB;${LAMP_GLSL}`).replace('#include <project_vertex>', '#include <project_vertex>\nvLampB=lampLight((modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz,normalize(mat3(instanceMatrix)*normal));');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLampB;').replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directDiffuse+=vLampB*diffuseColor.rgb*.3183;');
}
/** Leafy skin for the shrubs near the rider. The per-tile blobs in flora.ts stay as the dark core; this adds cards of small leaves over them within FAR metres,
 *  in one instanced mesh that is filled again when the rider has moved. */
const NEAR = 30, FAR = 42;

/** One metre of a clipped hedge: flat sides that lean in a little, a flat top with a worn edge. x along the hedge, y 0 to 1, sizes come from the instance. */
export function hedgeGeometry(coarse = false): THREE.BufferGeometry {
  const g = (coarse ? new THREE.BoxGeometry(1.04, 1, 1, 2, 2, 2) : new THREE.BoxGeometry(1.04, 1, 1, 3, 4, 3)).translate(0, .5, 0); g.deleteAttribute('uv'); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), lean = 1 - .1 * y, edge = y > .99 && Math.abs(z) > .49; p.setXYZ(i, x, edge ? .94 : y > .99 ? 1 + .02 * Math.sin(x * 9 + z * 7) : y, z * lean * (edge ? .93 : 1)); }
  g.computeVertexNormals(); return g;
}
/** leaf cards that lie in the clipped faces of such a metre, turned only a little out of them: that is what the shears leave */
function hedgeSkin(cards: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = []; let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const n = new THREE.Vector3(), q = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), at = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    const f = i % 7, x = r() * 1.04 - .52; // three of seven on each side, one of seven on top
    if (f < 6) { const y = .06 + .9 * r(), side = f < 3 ? 1 : -1; n.set(0, .1, side).normalize(); at.set(x, y, side * .5 * (1 - .1 * y)); } else { n.set(0, 1, 0); at.set(x, .99, (r() - .5) * .84); }
    q.set(r() - .5, r() - .5, r() - .5).multiplyScalar(.9).add(n).normalize(); a.set(r() - .5, r() - .5, r() - .5).cross(q).normalize(); b.crossVectors(q, a); at.addScaledVector(n, .015 + .03 * r());
    const h = .13 + .05 * r(), k = pos.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { c.copy(at).addScaledVector(a, u * h).addScaledVector(b, v * h); pos.push(c.x, Math.max(0, c.y), c.z); nor.push(n.x, n.y + .15, n.z); uv.push((u + 1) / 2, (v + 1) / 2); }
    idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}

function sprigTexture(): THREE.CanvasTexture {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!; let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < 46; i++) { // small oval leaves with a pale rib, darker ones first
    const a = r() * 6.283, d = Math.sqrt(r()) * 48, x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, l = 9 + r() * 5, w = l * (.42 + r() * .14), v = Math.round(120 + 125 * (i / 46) * (.75 + .25 * r()));
    g.save(); g.translate(x, y); g.rotate(a + (r() - .5) * 1.6); g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -w * 1.5, l, 0); g.quadraticCurveTo(0, w * 1.5, -l, 0); g.fill();
    g.strokeStyle = `rgba(255,255,255,.28)`; g.lineWidth = 1; g.beginPath(); g.moveTo(-l * .8, 0); g.lineTo(l * .85, 0); g.stroke(); g.restore();
  }
  // carry the leaf tone into the clear pixels, so that smaller mip levels get no black rim
  const im = g.getImageData(0, 0, S, S), p = im.data; for (let i = 0; i < p.length; i += 4) if (p[i + 3] < 8) { p[i] = p[i + 1] = p[i + 2] = 150; p[i + 3] = 0; } g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function skinGeometry(cards: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = []; let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    const y = -.12 + 1.1 * ((i + .5) / cards), rr = Math.sqrt(Math.max(0, 1 - Math.min(1, y) ** 2)), th = i * 2.39996; n.set(Math.cos(th) * rr, Math.min(1, y), Math.sin(th) * rr).normalize();
    q.set(r() - .5, r() - .5, r() - .5).multiplyScalar(1.5).add(n).normalize(); a.set(r() - .5, r() - .5, r() - .5).cross(q).normalize(); b.crossVectors(q, a); // card plane leans away from the surface
    const h = .27 + .12 * r(), d = .84 + .16 * r(), k = pos.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { c.copy(n).multiplyScalar(d).addScaledVector(a, u * h).addScaledVector(b, v * h); pos.push(c.x, Math.max(c.y, -.2), c.z); q.copy(n).multiplyScalar(.7).addScaledVector(c, .3).normalize(); nor.push(q.x, q.y + .15, q.z); uv.push((u + 1) / 2, (v + 1) / 2); }
    idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}

export function createShrubSkin(scene: THREE.Scene, quality: string, cam: THREE.IUniform<THREE.Vector3>, /** clipped hedges instead of bushes; pass the bushes' skin to share its material */ hedge?: { material: THREE.Material }) {
  const cap = hedge ? 110 : quality === 'low' ? 90 : quality === 'medium' ? 220 : 420, geo = hedge ? hedgeSkin(quality === 'low' ? 56 : 98) : skinGeometry(quality === 'low' ? 40 : 72), map = hedge ? null : sprigTexture();
  const mat = (hedge?.material as THREE.MeshStandardMaterial) ?? new THREE.MeshStandardMaterial({ map, alphaTest: .45, side: THREE.DoubleSide, roughness: .85, color: 0xffffff });
  if (!hedge) mat.customProgramCacheKey = () => 'shrubskin2';
  if (!hedge) mat.onBeforeCompile = (s) => {
    s.uniforms.uCam = cam; lampLit(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uCam; varying float vSh;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSh=smoothstep(-.2,.75,position.y); transformed*=1.-smoothstep(${NEAR.toFixed(1)},${FAR.toFixed(1)},distance(instanceMatrix[3].xz,uCam.xz));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSh;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=.55+1.35*vSh;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal*=faceDirection; nonPerturbedNormal=normal; // both sides of a leaf card use the outward normal of the bush');
  };
  const mesh = new THREE.InstancedMesh(geo, mat, cap); mesh.setColorAt(0, new THREE.Color(1, 1, 1)); mesh.count = 0; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; scene.add(mesh);
  const at = new THREE.Vector2(1e9, 1e9); let tiles = -1;
  return {
    mesh, material: mat as THREE.Material,
    /** Copy the nearest shrubs out of the tile meshes. Work happens only after 5 m of riding or when a tile came or went. */
    update(src: Map<string, THREE.InstancedMesh>, x: number, z: number) {
      if (src.size === tiles && Math.hypot(x - at.x, z - at.y) < 5) return; tiles = src.size; at.set(x, z);
      const M = mesh.instanceMatrix.array as Float32Array, C = mesh.instanceColor!.array as Float32Array, near: [number, Float32Array, Float32Array, number][] = [];
      for (const t of src.values()) {
        const [cx, cz] = t.userData.c as number[]; if (Math.abs(cx - x) > 128 + FAR + 5 || Math.abs(cz - z) > 128 + FAR + 5) continue; const m = t.instanceMatrix.array as Float32Array, col = t.instanceColor!.array as Float32Array;
        for (let i = 0; i < t.count; i++) { const d = (m[i * 16 + 12] - x) ** 2 + (m[i * 16 + 14] - z) ** 2; if (d < (FAR + 5) ** 2) near.push([d, m, col, i]); }
      }
      if (near.length > cap) near.sort((p, q) => p[0] - q[0]); const n = Math.min(cap, near.length);
      for (let k = 0; k < n; k++) { const [, m, col, i] = near[k]; for (let j = 0; j < 16; j++) M[k * 16 + j] = m[i * 16 + j]; C[k * 3] = col[i * 3]; C[k * 3 + 1] = col[i * 3 + 1]; C[k * 3 + 2] = col[i * 3 + 2]; }
      mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true;
    },
    dispose() { scene.remove(mesh); mesh.dispose(); geo.dispose(); if (!hedge) { mat.dispose(); map!.dispose(); } },
  };
}
