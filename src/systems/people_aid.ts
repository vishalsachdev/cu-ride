import * as THREE from 'three';
import { C, Tubes } from './people_ride';
/**
 * Things people move with: a wheelchair with hand rims, a stroller with its hood up, a kick scooter. people.ts moves the person; the clips `chair`, `push`, `pushStand` and `scoot`
 * in people_pose.ts put hands and feet at the same numbers. Space: +z forward, +x left, metres, ground at 0. Plain vertex colours and the bicycles' kind of material, so no new shader is built.
 */
export const AID = { none: 0, chair: 1, stroller: 2, scooter: 3 };
export const CHAIR_R = 0.305;
const BLK = C(0x1a1b1d), GREY = C(0x8d9196), RUB = C(0x161617), CLOTH = C(0x25282d), NAVY = C(0x1f2c4c), TEAL = C(0x35595c);
type P3 = [number, number, number];
/** a sheet of cloth or a plate with thickness, from a function of u,v */
function sheet(t: Tubes, f: (u: number, v: number) => P3, nu: number, nv: number, th: number, col: THREE.Color) {
  const g: THREE.Vector3[][] = []; for (let j = 0; j <= nv; j++) { g.push([]); for (let i = 0; i <= nu; i++) g[j].push(new THREE.Vector3(...f(i / nu, j / nv))); }
  const nrm = (i: number, j: number) => { const a = g[j][Math.min(nu, i + 1)].clone().sub(g[j][Math.max(0, i - 1)]), b = g[Math.min(nv, j + 1)][i].clone().sub(g[Math.max(0, j - 1)][i]); return a.cross(b).normalize(); };
  for (const s of [1, -1]) { const o = t.p.length / 3; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const n = nrm(i, j), p = g[j][i]; t.p.push(p.x + n.x * th * 0.5 * s, p.y + n.y * th * 0.5 * s, p.z + n.z * th * 0.5 * s); t.n.push(n.x * s, n.y * s, n.z * s); t.c.push(col.r, col.g, col.b); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = o + j * (nu + 1) + i, k = q + nu + 1; if (s > 0) t.i.push(q, q + 1, k, q + 1, k + 1, k); else t.i.push(q, k, q + 1, q + 1, k, k + 1); } }
}
/** ring moved sideways */
function ringAt(t: Tubes, x: number, y: number, z: number, R: number, r: number, w: number, col: THREE.Color, seg = 26, sec = 6) { const o = t.p.length; t.ring(y, z, R, r, w, col, seg, sec); for (let k = o; k < t.p.length; k += 3) t.p[k] += x; }
function chairGeo() {
  const t = new Tubes();
  for (const s of [1, -1]) {
    t.path([[s * 0.20, 0.90, -0.27], [s * 0.20, 0.47, -0.20], [s * 0.20, 0.445, 0.20], [s * 0.185, 0.41, 0.30], [s * 0.13, 0.13, 0.42], [s * 0.12, 0.115, 0.50]], 0.0125, BLK, 8); t.tube([s * 0.20, 0.90, -0.27], [s * 0.20, 0.905, -0.36], 0.016, RUB, 0.016, 8); // side frame down to the footrest, push handle
    t.path([[s * 0.20, 0.47, -0.18], [s * 0.21, CHAIR_R, 0], [s * 0.20, 0.44, 0.14]], 0.011, BLK, 7); t.path([[s * 0.20, 0.44, 0.17], [s * 0.21, 0.17, 0.29], [s * 0.21, 0.075, 0.27]], 0.010, GREY, 6); ringAt(t, s * 0.21, 0.066, 0.27, 0.050, 0.016, 0.014, RUB, 16, 5); t.tube([s * 0.19, 0.066, 0.27], [s * 0.23, 0.066, 0.27], 0.012, GREY, 0.012, 7);
    sheet(t, (u, v) => [s * 0.222, 0.50 + 0.13 * v * Math.sin(Math.PI * Math.min(1, u * 0.8 + 0.2)) ** 0.5, -0.17 + 0.33 * u], 8, 2, 0.006, BLK); // clothes guard
  }
  t.tube([-0.21, CHAIR_R, 0], [0.21, CHAIR_R, 0], 0.014, BLK, 0.014, 8); t.tube([-0.2, 0.60, -0.222], [0.2, 0.60, -0.222], 0.009, BLK, 0.009, 6);
  sheet(t, (u, v) => [(u - 0.5) * 0.39, 0.475 - 0.02 * v - 0.014 * Math.sin(Math.PI * u), -0.20 + 0.42 * (1 - v) ], 6, 6, 0.045, CLOTH); sheet(t, (u, v) => [(u - 0.5) * 0.395, 0.49 + 0.36 * v, -0.205 - 0.062 * v - 0.03 * Math.sin(Math.PI * u)], 8, 5, 0.016, CLOTH);
  sheet(t, (u, v) => [(u - 0.5) * 0.25, 0.118 + 0.012 * v, 0.40 + 0.14 * v], 2, 2, 0.012, GREY); sheet(t, (u, v) => [(u - 0.5) * 0.25, 0.62 - 0.2 * v, -0.285 - 0.075 * Math.sin(Math.PI * v) * Math.sin(Math.PI * u)], 6, 5, 0.01, NAVY); // footplate, bag behind the backrest
  return t.build();
}
function wheelGeo() { // the big wheel, axle at the origin, outer side +x
  const t = new Tubes(); t.ring(0, 0, CHAIR_R - 0.014, 0.0135, 0.0135, RUB, 30, 6); t.ring(0, 0, CHAIR_R - 0.032, 0.006, 0.009, GREY, 30, 4); ringAt(t, 0.036, 0, 0, 0.265, 0.0085, 0.0085, GREY, 30, 6); t.tube([-0.025, 0, 0], [0.03, 0, 0], 0.02, GREY, 0.02, 8);
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2, y = Math.sin(a), z = Math.cos(a); t.tube([0.036, y * 0.265, z * 0.265], [0, y * (CHAIR_R - 0.032), z * (CHAIR_R - 0.032)], 0.004, GREY, 0.004, 4, false); }
  for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2, q = a + (k % 4 < 2 ? 0.5 : -0.5), s = k % 2 ? 1 : -1; t.tube([s * 0.02, Math.sin(q) * 0.018, Math.cos(q) * 0.018], [0, Math.sin(a) * (CHAIR_R - 0.034), Math.cos(a) * (CHAIR_R - 0.034)], 0.0013, GREY, 0.0013, 3, false); }
  return t.build();
}
function strollerGeo() {
  const t = new Tubes(), zc = 0.80; t.tube([-0.23, 1.0, 0.375], [0.23, 1.0, 0.375], 0.0155, RUB, 0.0155, 9);
  for (const s of [1, -1]) {
    t.path([[s * 0.23, 1.0, 0.375], [s * 0.245, 0.93, 0.44], [s * 0.245, 0.55, 0.72], [s * 0.225, 0.17, 1.04]], 0.0125, GREY, 7); t.path([[s * 0.245, 0.62, 0.67], [s * 0.255, 0.15, 0.52]], 0.0125, GREY, 7);
    ringAt(t, s * 0.27, 0.135, 0.52, 0.112, 0.022, 0.019, RUB, 22, 6); ringAt(t, s * 0.27, 0.135, 0.52, 0.03, 0.02, 0.012, GREY, 10, 4); for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; t.tube([s * 0.27, 0.135, 0.52], [s * 0.27, 0.135 + Math.sin(a) * 0.1, 0.52 + Math.cos(a) * 0.1], 0.007, GREY, 0.006, 5, false); }
    ringAt(t, s * 0.225, 0.095, 1.05, 0.075, 0.020, 0.017, RUB, 18, 6); ringAt(t, s * 0.225, 0.095, 1.05, 0.022, 0.018, 0.012, GREY, 10, 4); t.tube([s * 0.225, 0.095, 1.05], [s * 0.225, 0.17, 1.04], 0.012, GREY, 0.012, 6);
    sheet(t, (u, v) => { const z = 0.58 + 0.44 * u; return [s * (0.205 + 0.008 * Math.sin(Math.PI * v)), 0.40 + v * (0.34 - 0.16 * u), z]; }, 6, 4, 0.02, TEAL); // side of the seat
  }
  t.tube([-0.25, 0.135, 0.52], [0.25, 0.135, 0.52], 0.01, GREY, 0.01, 6); t.tube([-0.22, 0.42, 0.83], [0.22, 0.42, 0.83], 0.01, GREY, 0.01, 6);
  sheet(t, (u, v) => [(u - 0.5) * 0.41, 0.40 + 0.40 * Math.max(0, 0.45 - v) - 0.06 * Math.max(0, v - 0.75), 0.56 + 0.50 * v], 4, 8, 0.03, TEAL); // backrest, seat, foot end
  sheet(t, (u, v) => { const a = -0.55 + 2.45 * v, x = (u - 0.5) * 2, w = 1 - 0.18 * Math.abs(x) ** 3; return [x * 0.218, 0.70 + Math.sin(a) * 0.30 * w, 0.72 - Math.cos(a) * 0.27 * w + 0.02]; }, 10, 10, 0.012, TEAL); // hood, pulled forward
  sheet(t, (u, v) => { const x = (u - 0.5) * 2; return [x * 0.215, 0.585 - 0.12 * v + 0.05 * (1 - x * x) + 0.008 * Math.sin(u * 17 + v * 5), 0.76 + 0.30 * v]; }, 12, 6, 0.018, C(0xb9ae9a)); // blanket over the seat
  sheet(t, (u, v) => [(u - 0.5) * 0.40, 0.21 + 0.10 * Math.abs(2 * v - 1) ** 2, zc - 0.25 + 0.38 * v], 4, 6, 0.01, BLK); return t.build(); // basket
}
function scooterGeo() {
  const t = new Tubes(); sheet(t, (u, v) => [(u - 0.5) * 0.155 * (1 - 0.25 * Math.max(0, v - 0.85) * 5), 0.128, -0.34 + 0.56 * v], 3, 6, 0.036, BLK); sheet(t, (u, v) => [(u - 0.5) * 0.13, 0.148, -0.31 + 0.46 * v], 2, 2, 0.004, RUB);
  t.path([[0, 0.128, 0.20], [0, 0.18, 0.29], [0, 0.26, 0.315]], 0.021, BLK, 8); t.tube([0, 0.26, 0.315], [0, 1.09, 0.262], 0.0175, GREY, 0.0155, 9); t.tube([-0.255, 1.095, 0.262], [0.255, 1.095, 0.262], 0.0115, BLK, 0.0115, 7);
  for (const s of [1, -1]) { t.tube([s * 0.165, 1.095, 0.262], [s * 0.262, 1.095, 0.262], 0.016, RUB, 0.016, 8); t.path([[s * 0.15, 1.095, 0.275], [s * 0.17, 1.085, 0.31], [s * 0.23, 1.08, 0.312]], 0.0045, GREY, 5); t.tube([s * 0.032, 0.25, 0.316], [s * 0.032, 0.102, 0.345], 0.010, BLK, 0.010, 6); }
  for (const z of [0.345, -0.42]) { t.ring(0.102, z, 0.078, 0.023, 0.020, RUB, 24, 6); t.ring(0.102, z, 0.035, 0.022, 0.014, GREY, 14, 4); t.tube([-0.04, 0.102, z], [0.04, 0.102, z], 0.009, GREY, 0.009, 6); }
  for (const s of [1, -1]) t.tube([s * 0.045, 0.125, -0.33], [s * 0.036, 0.102, -0.42], 0.011, BLK, 0.011, 6); sheet(t, (u, v) => { const a = 0.5 + 1.9 * v; return [(u - 0.5) * 0.055, 0.102 + Math.sin(a) * 0.118, -0.42 - Math.cos(a) * -0.118]; }, 1, 7, 0.005, BLK); t.tube([0, 1.03, 0.275], [0, 1.03, 0.30], 0.02, GREY, 0.024, 9); return t.build();
}
export function createAids(n = 6) {
  const group = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
  const mk = (g: THREE.BufferGeometry, c: number) => { const o = new THREE.InstancedMesh(g, mat, c); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.count = 0; o.visible = false; group.add(o); return o; };
  const chair = mk(chairGeo(), n), wheel = mk(wheelGeo(), n * 2), stroller = mk(strollerGeo(), n), scooter = mk(scooterGeo(), n), all = [chair, wheel, stroller, scooter], M = new THREE.Matrix4(), L = new THREE.Matrix4(), O = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), cnt = [0, 0, 0, 0];
  return {
    group, begin() { cnt.fill(0); },
    /** spin = metres rolled */
    put(kind: number, x: number, y: number, z: number, yaw: number, spin: number) {
      const k = kind === AID.chair ? 0 : kind === AID.stroller ? 2 : 3; if (cnt[k] >= n) return; M.compose(v.set(x, y, z), q.setFromEuler(e.set(0, yaw, 0)), one); all[k].setMatrixAt(cnt[k]++, M); if (k) return;
      for (const s of [1, -1]) { q.setFromEuler(e.set((s * spin) / CHAIR_R, s > 0 ? 0 : Math.PI, s * 0.0, 'YXZ')); L.compose(v.set(s * 0.262, CHAIR_R, 0), q, one); wheel.setMatrixAt(cnt[1]++, O.multiplyMatrices(M, L)); }
    },
    end() { all.forEach((o, k) => { o.count = cnt[k]; o.visible = cnt[k] > 0; if (cnt[k]) o.instanceMatrix.needsUpdate = true; }); },
    dispose() { for (const o of all) { o.geometry.dispose(); o.dispose(); } mat.dispose(); },
  };
}
