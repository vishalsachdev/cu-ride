/** Geometry builders for bridges, track and walls: plain arrays in, THREE.BufferGeometry out.
 *  Profiles are swept along a polyline. A profile is a list of [offset, y] points in the plane across the line, with offset
 *  positive to the +N side (N = (-tz, tx) for tangent (tx, tz)). Walk the outline clockwise (offset to the right, y up)
 *  and every face gets its outward normal; faces are not shared, so all edges stay crisp. */
import * as THREE from 'three';
import type { Line } from './structures_data';

export type P2 = [u: number, y: number, r?: number, g?: number, b?: number];
export class MeshAcc {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; idx: number[] = [];
  get empty() { return !this.idx.length; }
  /** convex quad a,b,c,d, counter-clockwise seen from outside; uv given per vertex; colour per vertex or one rgb */
  quad(a: number[], b: number[], c: number[], d: number[], uvs: number[], col: number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return; nx /= l; ny /= l; nz /= l;
    const k = this.p.length / 3, P = [a, b, c, d];
    for (let i = 0; i < 4; i++) { this.p.push(P[i][0], P[i][1], P[i][2]); this.n.push(nx, ny, nz); this.uv.push(uvs[i * 2], uvs[i * 2 + 1]); this.c.push(col[(i * 3) % col.length], col[(i * 3 + 1) % col.length], col[(i * 3 + 2) % col.length]); }
    this.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  /** End cap, including non-convex outlines such as the rail head or coping. */
  cap(points: number[][], section: number[][], k: number, tint: number[], reverse: boolean) {
    const poly = section.map(v => new THREE.Vector2(v[0],v[1]));
    for (const tri of THREE.ShapeUtils.triangulateShape(poly,[])) {
      if (reverse) tri.reverse();
      const [a,b,c] = tri.map(i => new THREE.Vector3(...points[i]));
      const normal = b.sub(a).cross(c.sub(a)).normalize();
      const base = this.p.length/3;
      for (const j of tri) {
        this.p.push(...points[j]); this.n.push(normal.x,normal.y,normal.z);
        this.c.push(...tint); this.uv.push(section[j][0]/k, section[j][1]/k);
      }
      this.idx.push(base,base+1,base+2);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.idx.length > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1)); g.computeBoundingSphere(); return g;
  }
}
// Shared rail way endpoints have one cross-section even if each way
// approximates the bend differently. Keys die with their own track.
export const joins = new WeakMap<Line, Map<number, number[]>>();
/** unit tangent at sample i (central difference) */
export function tan(L: Line, i: number, out: number[] = [0, 0]) {
  const dir=joins.get(L)?.get(i);
  if (dir) { out[0]=dir[0]; out[1]=dir[1]; return out; }
  const a = Math.max(0, i - 1), b = Math.min(L.x.length - 1, i + 1), dx = L.x[b] - L.x[a], dz = L.z[b] - L.z[a], l = Math.hypot(dx, dz) || 1; out[0] = dx / l; out[1] = dz / l; return out;
}
/** Sweep profile function prof(i) (absolute y) along samples i0..i1 (inclusive). k = metres per texture repeat. */
export function sweep(m: MeshAcc, L: Line, i0: number, i1: number, prof: (i: number) => P2[], k: number, tint: [number, number, number] = [1, 1, 1], closed = false, ends?: [boolean,boolean]) {
  if (closed || ends) for (const j of [i0,i1]) {
    if (!(ends ? ends[j === i0 ? 0 : 1] : j === 0 || j === L.x.length-1)) continue;
    const P = prof(j), [tx,tz] = tan(L,j);
    m.cap(P.map(([u,y]) => [L.x[j]-tz*u,y,L.z[j]+tx*u]),P.map(([u,y])=>[u,y]),k,tint,j===i1);
  }
  const t0 = [0, 0], t1 = [0, 0];
  for (let i = i0; i < i1; i++) {
    tan(L, i, t0); tan(L, i + 1, t1); const A = prof(i), B = prof(i + 1), n = A.length, last = closed ? n : n - 1; let v = 0;
    for (let j = 0; j < last; j++) {
      const a = A[j], b = A[(j + 1) % n], c = B[(j + 1) % n], d = B[j], el = Math.hypot(b[0] - a[0], b[1] - a[1]); const v0 = v; v += el;
      const w = (P: P2, x: number, z: number, tx: number, tz: number) => [x - tz * P[0], P[1], z + tx * P[0]];
      const col = [(a[2] ?? 1) * tint[0], (a[3] ?? 1) * tint[1], (a[4] ?? 1) * tint[2], (b[2] ?? 1) * tint[0], (b[3] ?? 1) * tint[1], (b[4] ?? 1) * tint[2], (c[2] ?? 1) * tint[0], (c[3] ?? 1) * tint[1], (c[4] ?? 1) * tint[2], (d[2] ?? 1) * tint[0], (d[3] ?? 1) * tint[1], (d[4] ?? 1) * tint[2]];
      // a,b at sample i (profile points j, j+1), c,d at sample i+1: normal = profile direction x tangent, outward for a clockwise outline
      m.quad(w(a, L.x[i], L.z[i], t0[0], t0[1]), w(b, L.x[i], L.z[i], t0[0], t0[1]), w(c, L.x[i + 1], L.z[i + 1], t1[0], t1[1]), w(d, L.x[i + 1], L.z[i + 1], t1[0], t1[1]),
        [L.s[i] / k, v0 / k, L.s[i] / k, v / k, L.s[i + 1] / k, v / k, L.s[i + 1] / k, v0 / k], col);
    }
  }
}
/** Oriented box (centre, size along/across/up, heading of "along" as unit vector) */
export function box(m: MeshAcc, cx: number, cy: number, cz: number, ax: number, az: number, sa: number, sc: number, sh: number, k: number, col: [number, number, number] = [1, 1, 1], bottom = true) {
  const hx = sa / 2, hc = sc / 2, nx = -az, nz = ax, y0 = cy - sh / 2, y1 = cy + sh / 2;
  const c = (a: number, b: number, y: number) => [cx + ax * a + nx * b, y, cz + az * a + nz * b];
  const q = (p0: number[], p1: number[], p2: number[], p3: number[], u: number, v: number) => m.quad(p0, p1, p2, p3, [0, 0, u / k, 0, u / k, v / k, 0, v / k], col);
  q(c(-hx, -hc, y1), c(-hx, hc, y1), c(hx, hc, y1), c(hx, -hc, y1), sc, sa);                // top, seen from above
  q(c(-hx, hc, y0), c(hx, hc, y0), c(hx, hc, y1), c(-hx, hc, y1), sa, sh);                   // +N side
  q(c(-hx, -hc, y0), c(-hx, -hc, y1), c(hx, -hc, y1), c(hx, -hc, y0), sa, sh);               // -N side
  q(c(hx, -hc, y0), c(hx, -hc, y1), c(hx, hc, y1), c(hx, hc, y0), sc, sh);                   // far end
  q(c(-hx, -hc, y0), c(-hx, hc, y0), c(-hx, hc, y1), c(-hx, -hc, y1), sc, sh);               // near end
  if (bottom) q(c(-hx, -hc, y0), c(hx, -hc, y0), c(hx, hc, y0), c(-hx, hc, y0), sa, sc);
}
