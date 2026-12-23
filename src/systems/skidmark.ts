import * as THREE from 'three';

/**
 * The trace a locked rear wheel leaves: one ribbon, a ring of N short pieces, the oldest overwritten first.
 * One mesh and one plain material; it is in the scene from the start (all pieces empty), so its shader is built with everything else and no frame stalls at the first skid.
 */
export function createSkidMarks(N = 220) {
  const pos = new THREE.BufferAttribute(new Float32Array(N * 12), 3), col = new THREE.BufferAttribute(new Float32Array(N * 16), 4), idx = new Uint16Array(N * 6), g = new THREE.BufferGeometry();
  for (let i = 0; i < N; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
  pos.setUsage(THREE.DynamicDrawUsage); col.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', pos); g.setAttribute('color', col); g.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -30 }), mesh = new THREE.Mesh(g, m);
  mesh.name = 'skid_marks'; mesh.frustumCulled = false; mesh.renderOrder = 1;
  let n = 0, has = false, lx = 0, lz = 0, la = 0; const L = [0, 0, 0], R = [0, 0, 0];
  return {
    mesh,
    /** wheel contact now at (x, z), ground height y, rolling direction (dx, dz), strength 0..1, half width w; soft ground is torn brown, tarmac gets rubber */
    add(x: number, y: number, z: number, dx: number, dz: number, k: number, w: number, soft: boolean) {
      if (has && Math.hypot(x - lx, z - lz) < 0.09) return;
      const l = [x + dz * w, y, z - dx * w], r = [x - dz * w, y, z + dx * w];
      if (has && Math.hypot(x - lx, z - lz) < 0.9) {
        const i = n++ % N, a = soft ? 0.55 : 0.5, c = soft ? [0.05, 0.032, 0.018] : [0.008, 0.008, 0.009]; pos.array.set([...L, ...R, ...l, ...r], i * 12); col.array.set([...c, la * a, ...c, la * a, ...c, k * a, ...c, k * a], i * 16);
        pos.addUpdateRange(i * 12, 12); col.addUpdateRange(i * 16, 16); pos.needsUpdate = col.needsUpdate = true;
      }
      for (let q = 0; q < 3; q++) { L[q] = l[q]; R[q] = r[q]; } lx = x; lz = z; la = has ? k : 0; has = true;
    },
    end() { has = false; },
    dispose() { g.dispose(); m.dispose(); mesh.removeFromParent(); },
  };
}
