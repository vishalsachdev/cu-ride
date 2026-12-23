import * as THREE from 'three';
import type { BusRoute } from './traffic_net';

/**
 * Destination signs of the buses: route number and colour name as mapped in OpenStreetMap ("5E GREEN"), drawn as an amber dot matrix.
 * One texture holds a row per route, one instanced mesh draws the front and the kerb-side sign of every bus, so all signs cost one draw call.
 */
const COLS = 112, ROWS = 16, DOT = 4;
export interface BusSigns { mesh: THREE.InstancedMesh; /** texture row of a route, -1 without a name */ row(r: BusRoute): number; set(i: number, m: THREE.Matrix4, row: number): void; dispose(): void }
/** "MTD 5E Green Weekday - Daytime AM" -> "5E GREEN" */
export const signText = (r: BusRoute) => { const w = r.name.replace(/^MTD\s+/, '').split(/\s+(?:Weekday|Saturday|Sunday|Limited|-)/)[0].trim(); return (w || r.ref).toUpperCase(); };
export function busSigns(routes: BusRoute[], L: number, cap: number): BusSigns {
  const names = [...new Set(routes.map(signText))].slice(0, 63), n = Math.max(1, names.length), H = Math.min(64, 2 ** Math.ceil(Math.log2(n))), cv = document.createElement('canvas'); cv.width = COLS * DOT; cv.height = H * ROWS * DOT;
  const g = cv.getContext('2d')!, lo = document.createElement('canvas'); lo.width = COLS; lo.height = ROWS; const q = lo.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#050505'; g.fillRect(0, 0, cv.width, cv.height);
  names.forEach((t, k) => {
    q.fillStyle = '#000'; q.fillRect(0, 0, COLS, ROWS); q.fillStyle = '#fff'; q.textBaseline = 'middle'; q.textAlign = 'center'; let px = 15; do { q.font = `700 ${px}px "Arial Narrow", Arial, sans-serif`; px--; } while (q.measureText(t).width > COLS - 4 && px > 8); q.fillText(t, COLS / 2, ROWS / 2 + 1);
    const d = q.getImageData(0, 0, COLS, ROWS).data; for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const a = d[(j * COLS + i) * 4] / 255; if (a < 0.35) continue; g.fillStyle = `rgb(255,${Math.round(128 * a)},${Math.round(8 * a)})`; g.fillRect(i * DOT + 0.4, (k * ROWS + j) * DOT + 0.4, DOT - 0.8, DOT - 0.8); }
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  // two quads in car space: over the windscreen (leaning back with the glass) and behind the front door
  const a = -L / 2, P: number[] = [], U: number[] = [], quad = (c: number[][]) => { for (const i of [0, 1, 2, 0, 2, 3]) { P.push(...c[i]); U.push([0, 1, 1, 0][i], [0, 0, 1, 1][i]); } };
  quad([[0.86, 2.53, a + 0.245], [-0.86, 2.53, a + 0.245], [-0.86, 2.775, a + 0.31], [0.86, 2.775, a + 0.31]]); quad([[1.302, 2.67, a + 2.86], [1.302, 2.67, a + 1.76], [1.275, 2.83, a + 1.76], [1.275, 2.83, a + 2.86]]);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); const rowA = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1); rowA.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('iRow', rowA);
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.7, 1.7, 1.7), side: THREE.DoubleSide }); mat.onBeforeCompile = (sh) => { sh.vertexShader = 'attribute float iRow;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>\n vMapUv.y = 1.0 - (iRow + 1.0 - uv.y) / ${H.toFixed(1)};`); }; mat.customProgramCacheKey = () => 'bussign' + H;
  const mesh = new THREE.InstancedMesh(geo, mat, cap); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false; mesh.name = 'bus signs';
  return { mesh, row: (r) => names.indexOf(signText(r)), set(i, m, row) { m.toArray(mesh.instanceMatrix.array as Float32Array, i * 16); rowA.array[i] = Math.max(0, row); rowA.needsUpdate = true; mesh.instanceMatrix.needsUpdate = true; }, dispose() { geo.dispose(); mat.dispose(); tex.dispose(); } };
}
