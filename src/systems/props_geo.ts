import * as THREE from 'three';

/**
 * Tiny geometry kit for street furniture. A Geo is a template built once per kind from boxes, cylinders and tubes; stamp() then copies it
 * into a growing per-tile buffer with a yaw, a scale and a tint, which is much cheaper than building every lamp from scratch.
 * Template convention: +z is the "front" (the side drivers or sitters see), +y up, origin on the ground.
 */
/** Material layers. 0-5 index the PBR texture arrays; 6+ are flat materials handled in the shader. */
export const L = { metal: 0, wood: 1, concrete: 2, brick: 3, stone: 4, rust: 5, smooth: 6, rubber: 7, glow: 8, cloth: 9, glass: 10 } as const;
/** Emission modes carried per vertex (only used on layer glow): 1 lamp (on at night), 2 signal bulb (id = state slot), 3 always on */
export const EM = { none: 0, lamp: 1, signal: 2, always: 3 } as const;

const tmpC = new THREE.Color();
/** sRGB hex to the linear triple stored in vertex colours */
export const lin = (hex: number): [number, number, number] => { tmpC.setHex(hex); return [tmpC.r, tmpC.g, tmpC.b]; };

export interface Tpl { n: number; pos: Float32Array; nor: Float32Array; uv: Float32Array; col: Uint8Array; em: Uint16Array; idx: Uint16Array; /** collision radius, 0 = none */ r: number }

const M = new THREE.Matrix4(), V = new THREE.Vector3(), N3 = new THREE.Matrix3();
export class Geo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; em: number[] = []; idx: number[] = [];
  c: [number, number, number] = [1, 1, 1]; layer: number = L.metal; mode = 0; id = 0; r = 0;
  private m = new THREE.Matrix4(); private stack: THREE.Matrix4[] = [];
  colour(hex: number, layer: number = this.layer) { this.c = lin(hex); this.layer = layer; this.mode = 0; this.id = 0; return this; }
  emit(mode: number, id = 0) { this.mode = mode; this.id = id; return this; }
  /** push a local transform: translate, yaw about y, pitch about x (tilt, applied first), uniform scale */
  push(x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0, s = 1) { this.stack.push(this.m.clone()); M.compose(V.set(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')), new THREE.Vector3(s, s, s)); this.m.multiply(M); return this; }
  pop() { this.m.copy(this.stack.pop()!); return this; }
  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) {
    V.set(x, y, z).applyMatrix4(this.m); this.pos.push(V.x, V.y, V.z);
    N3.getNormalMatrix(this.m); V.set(nx, ny, nz).applyMatrix3(N3).normalize(); this.nor.push(V.x, V.y, V.z);
    this.uv.push(u, v); this.col.push(Math.round(this.c[0] * 255), Math.round(this.c[1] * 255), Math.round(this.c[2] * 255), this.layer); this.em.push(this.mode, this.id);
    return this.pos.length / 3 - 1;
  }
  /** one flat quad, corners counter-clockwise seen from the normal side; uv given for the 4 corners */
  quad(p: number[][], uv: number[][], n?: number[]) {
    const a = new THREE.Vector3(...p[0]), b = new THREE.Vector3(...p[1]), c = new THREE.Vector3(...p[2]), nn = n ? new THREE.Vector3(...n) : b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const i = p.map((q, k) => this.vert(q[0], q[1], q[2], nn.x, nn.y, nn.z, uv[k][0], uv[k][1])); this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]); return this;
  }
  /** axis aligned box centred at (x,y,z). Face texture runs along the face's longer side, so wood grain follows slats. */
  box(sx: number, sy: number, sz: number, x = 0, y = 0, z = 0, skipBottom = false) {
    const h = [sx / 2, sy / 2, sz / 2], F = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
    F.forEach(([n, u, v], fi) => {
      if (skipBottom && fi === 3) return;
      const du = 2 * h[u.findIndex((q) => q)], dv = 2 * h[v.findIndex((q) => q)], long = du >= dv;
      const pt = (su: number, sv: number) => [0, 1, 2].map((i) => [x, y, z][i] + (n[i] + u[i] * su + v[i] * sv) * h[i]);
      const uv = (su: number, sv: number) => long ? [(su + 1) * du / 2, (sv + 1) * dv / 2] : [(sv + 1) * dv / 2, (su + 1) * du / 2];
      this.quad([pt(-1, -1), pt(1, -1), pt(1, 1), pt(-1, 1)], [uv(-1, -1), uv(1, -1), uv(1, 1), uv(-1, 1)], n);
    });
    return this;
  }
  /** vertical (y axis) cone frustum, base at y, r0 at the bottom, r1 at the top */
  cyl(r0: number, r1: number, h: number, seg = 8, x = 0, y = 0, z = 0, capTop = true, capBot = false) {
    const circ = Math.PI * (r0 + r1), slope = (r0 - r1) / h, nl = Math.hypot(1, slope);
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); this.vert(x + ca * r0, y, z + sa * r0, ca / nl, slope / nl, sa / nl, (i / seg) * circ, 0); this.vert(x + ca * r1, y + h, z + sa * r1, ca / nl, slope / nl, sa / nl, (i / seg) * circ, h); }
    const b = this.pos.length / 3 - (seg + 1) * 2; for (let i = 0; i < seg; i++) { const a = b + i * 2; this.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const cap = (yy: number, r: number, ny: number) => { if (r <= 0) return; const c0 = this.vert(x, yy, z, 0, ny, 0, 0, 0), s0 = this.pos.length / 3; for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; this.vert(x + Math.cos(a) * r, yy, z + Math.sin(a) * r, 0, ny, 0, Math.cos(a) * r, Math.sin(a) * r); } for (let i = 0; i < seg; i++) ny > 0 ? this.idx.push(c0, s0 + i + 1, s0 + i) : this.idx.push(c0, s0 + i, s0 + i + 1); };
    if (capTop) cap(y + h, r1, 1); if (capBot) cap(y, r0, -1); return this;
  }
  /** flat round face looking along +z */
  disc(r: number, seg: number, x: number, y: number, z: number) {
    const p = Array.from({ length: seg }, (_, i) => { const a = ((i + .5) / seg) * Math.PI * 2; return this.vert(x + Math.cos(a) * r, y + Math.sin(a) * r, z, 0, 0, 1, .5, .5); });
    for (let i = 1; i < seg - 1; i++) this.idx.push(p[0], p[i], p[i + 1]); return this;
  }
  /** upper half sphere (or full when full is true), squashed by sy */
  dome(r: number, seg = 8, x = 0, y = 0, z = 0, sy = 1, full = false) {
    const rows = Math.max(3, seg >> 1), b = this.pos.length / 3, y0 = full ? -rows : 0;
    for (let j = y0; j <= rows; j++) { const t = (j / rows) * Math.PI / 2, cy = Math.sin(t), cr = Math.cos(t); for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); this.vert(x + ca * cr * r, y + cy * r * sy, z + sa * cr * r, ca * cr, cy / sy, sa * cr, (i / seg) * r * 6.28, cy * r * 1.6); } }
    const R = rows - y0; for (let j = 0; j < R; j++) for (let i = 0; i < seg; i++) { const a = b + j * (seg + 1) + i, c = a + seg + 1; this.idx.push(a, a + 1, c, a + 1, c + 1, c); }
    return this;
  }
  /** square-section tube along a polyline of [x,y,z] (wires, bent arms) */
  tube(pts: number[][], r: number, sides = 4) {
    const up = new THREE.Vector3(0, 1, 0), tg = new THREE.Vector3(), s = new THREE.Vector3(), u2 = new THREE.Vector3(); let acc = 0;
    pts.forEach((p, k) => {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)]; tg.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); s.crossVectors(tg, Math.abs(tg.y) > .95 ? V.set(1, 0, 0) : up).normalize(); u2.crossVectors(s, tg).normalize();
      if (k) acc += Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1], p[2] - pts[k - 1][2]);
      for (let i = 0; i <= sides; i++) { const an = (i / sides) * Math.PI * 2 + Math.PI / sides, c = Math.cos(an), d = Math.sin(an); this.vert(p[0] + (s.x * c + u2.x * d) * r, p[1] + (s.y * c + u2.y * d) * r, p[2] + (s.z * c + u2.z * d) * r, s.x * c + u2.x * d, s.y * c + u2.y * d, s.z * c + u2.z * d, (i / sides) * r * 6, acc); }
    });
    const b = this.pos.length / 3 - pts.length * (sides + 1); for (let k = 0; k < pts.length - 1; k++) for (let i = 0; i < sides; i++) { const a = b + k * (sides + 1) + i, c = a + sides + 1; this.idx.push(a, c, a + 1, a + 1, c, c + 1); }
    return this;
  }
  /** convex polygon prism in the xy plane (stop sign octagon, yield triangle, rectangles); front at +z. Front and back faces use atlas rects. */
  sign(pts: number[][], thick: number, front: number[], back: number[], w: number, h: number, edge: number[]) {
    const t = thick / 2, map = (q: number[], r: number[]) => [r[0] + (q[0] / w + .5) * (r[2] - r[0]), r[1] + (q[1] / h + .5) * (r[3] - r[1])], n = pts.length;
    const f = pts.map((q) => { const u = map(q, front); return this.vert(q[0], q[1], t, 0, 0, 1, u[0], u[1]); });
    for (let i = 1; i < n - 1; i++) this.idx.push(f[0], f[i], f[i + 1]);
    const bk = pts.map((q) => { const u = map([-q[0], q[1]], back); return this.vert(q[0], q[1], -t, 0, 0, -1, u[0], u[1]); });
    for (let i = 1; i < n - 1; i++) this.idx.push(bk[0], bk[i + 1], bk[i]);
    const e = [(edge[0] + edge[2]) / 2, (edge[1] + edge[3]) / 2];
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], dx = b[1] - a[1], dy = -(b[0] - a[0]), l = Math.hypot(dx, dy) || 1, i0 = this.vert(a[0], a[1], t, dx / l, dy / l, 0, e[0], e[1]), i1 = this.vert(b[0], b[1], t, dx / l, dy / l, 0, e[0], e[1]), i2 = this.vert(b[0], b[1], -t, dx / l, dy / l, 0, e[0], e[1]), i3 = this.vert(a[0], a[1], -t, dx / l, dy / l, 0, e[0], e[1]); this.idx.push(i0, i3, i2, i0, i2, i1); }
    return this;
  }
  /** The materials draw front faces only, so every triangle is wound to face the way its normals point. Without this, shapes listed clockwise were inside out: bins looked like half pipes, and a sign showed its face, mirrored, from behind. */
  private wind() {
    const p = this.pos, q = this.nor, x = this.idx; for (let i = 0; i < x.length; i += 3) {
      const a = x[i] * 3, b = x[i + 1] * 3, c = x[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      if ((uy * vz - uz * vy) * (q[a] + q[b] + q[c]) + (uz * vx - ux * vz) * (q[a + 1] + q[b + 1] + q[c + 1]) + (ux * vy - uy * vx) * (q[a + 2] + q[b + 2] + q[c + 2]) < 0) { const k = x[i + 1]; x[i + 1] = x[i + 2]; x[i + 2] = k; }
    }
  }
  build(): Tpl { this.wind(); const n = this.pos.length / 3; return { n, pos: new Float32Array(this.pos), nor: new Float32Array(this.nor), uv: new Float32Array(this.uv), col: new Uint8Array(this.col), em: new Uint16Array(this.em), idx: new Uint16Array(this.idx), r: this.r }; }
}

/** Growing vertex buffers for one tile mesh */
export class Out {
  n = 0; ni = 0; private cap = 4096; pos = new Float32Array(this.cap * 3); nor = new Float32Array(this.cap * 3); uv = new Float32Array(this.cap * 2); col = new Uint8Array(this.cap * 4); em = new Uint16Array(this.cap * 2); idx = new Uint32Array(this.cap * 3);
  private grow(n: number, ni: number) {
    if (this.ni + ni > this.idx.length) { const a = new Uint32Array(Math.max(this.idx.length * 2, this.ni + ni)); a.set(this.idx); this.idx = a; }
    if (this.n + n <= this.cap) return; while (this.n + n > this.cap) this.cap *= 2;
    const g = <T extends Float32Array | Uint8Array | Uint16Array>(a: T, k: number): T => { const b = new (a.constructor as any)(this.cap * k); b.set(a); return b; };
    this.pos = g(this.pos, 3); this.nor = g(this.nor, 3); this.uv = g(this.uv, 2); this.col = g(this.col, 4); this.em = g(this.em, 2);
  }
  /** copy a template. yaw turns it about y; uvRect remaps template uv (0..1) into an atlas rectangle; tint scales colour. */
  stamp(t: Tpl, x: number, y: number, z: number, yaw = 0, s = 1, tint = 1, uvRect?: number[], emBase = 0) {
    this.grow(t.n, t.idx.length); const c = Math.cos(yaw), sn = Math.sin(yaw), o = this.n;
    for (let i = 0; i < t.n; i++) {
      const px = t.pos[i * 3] * s, py = t.pos[i * 3 + 1] * s, pz = t.pos[i * 3 + 2] * s, nx = t.nor[i * 3], nz = t.nor[i * 3 + 2], k = o + i;
      this.pos[k * 3] = x + px * c + pz * sn; this.pos[k * 3 + 1] = y + py; this.pos[k * 3 + 2] = z - px * sn + pz * c;
      this.nor[k * 3] = nx * c + nz * sn; this.nor[k * 3 + 1] = t.nor[i * 3 + 1]; this.nor[k * 3 + 2] = -nx * sn + nz * c;
      if (uvRect) { this.uv[k * 2] = uvRect[0] + t.uv[i * 2] * (uvRect[2] - uvRect[0]); this.uv[k * 2 + 1] = uvRect[1] + t.uv[i * 2 + 1] * (uvRect[3] - uvRect[1]); } else { this.uv[k * 2] = t.uv[i * 2] * s; this.uv[k * 2 + 1] = t.uv[i * 2 + 1] * s; }
      const l = t.col[i * 4 + 3]; this.col[k * 4] = Math.min(255, t.col[i * 4] * tint); this.col[k * 4 + 1] = Math.min(255, t.col[i * 4 + 1] * tint); this.col[k * 4 + 2] = Math.min(255, t.col[i * 4 + 2] * tint); this.col[k * 4 + 3] = l;
      this.em[k * 2] = t.em[i * 2]; this.em[k * 2 + 1] = t.em[i * 2 + 1] + (t.em[i * 2] === 2 ? emBase : 0);
    }
    for (let i = 0; i < t.idx.length; i++) this.idx[this.ni + i] = t.idx[i] + o; this.n += t.n; this.ni += t.idx.length;
  }
  /** raw triangle strip helper for fences and walls: adds a quad with given corners, normal and uv */
  quad(p: number[][], uv: number[][], n: number[], col: [number, number, number], layer: number) {
    this.grow(4, 6); const o = this.n; for (let k = 0; k < 4; k++) { const i = o + k; this.pos.set(p[k], i * 3); this.nor.set(n, i * 3); this.uv.set(uv[k], i * 2); this.col[i * 4] = col[0] * 255; this.col[i * 4 + 1] = col[1] * 255; this.col[i * 4 + 2] = col[2] * 255; this.col[i * 4 + 3] = layer; this.em[i * 2] = 0; this.em[i * 2 + 1] = 0; }
    this.idx.set([o, o + 1, o + 2, o, o + 2, o + 3], this.ni); this.n += 4; this.ni += 6;
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.n) return null; const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 3), 3)); g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2));
    g.setAttribute('aC', new THREE.BufferAttribute(this.col.slice(0, n * 4), 4, true)); g.setAttribute('aE', new THREE.BufferAttribute(this.em.slice(0, n * 2), 2));
    g.setIndex(new THREE.BufferAttribute(n < 65535 ? new Uint16Array(this.idx.subarray(0, this.ni)) : this.idx.slice(0, this.ni), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
