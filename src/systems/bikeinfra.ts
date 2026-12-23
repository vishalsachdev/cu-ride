import { workAt } from './land_rules';
import * as THREE from 'three';
import { phone } from '../core/device';
import type { Ctx, System, TileData } from '../core/types';
import { NOISE } from '../core/textures';
import { LAMP_GLSL, lampUniforms } from './props';
import { greenRoadAt, greenTile } from './props_green';
import { WAYW } from './props_net';
import { edgesNear, getGraph, isRoad, loadGraph, nearOnEdge } from '../ui/geo';

/**
 * Road paint, bike symbols, signs, flex posts, bike racks with parked bikes and repair stations.
 * Data comes from pipeline/paint.py (OSM tags): tile arrays bp/bi/bc (paint polygons, colour class per vertex) and
 * meta sy (stencils), sg (signs), ps (posts), bk (bike parking places); repair stations are meta.p entries.
 * Per tile: one paint mesh, one furniture mesh, up to three instanced bike meshes.
 */
// paint colour classes written by the builder: 0 white 1 yellow 2 crosswalk 3 green 4 blue (accessible bay) 5 buffer hatch
const PAINT: [number, number, number][] = [[.86, .86, .82], [.80, .46, .05], [.88, .88, .84], [.08, .42, .24], [.08, .28, .62], [.84, .84, .8]];
// stencil quad size in metres [across, along] per symbol type (atlas cells are 1:2)
const SIZE: [number, number][] = [[1.3, 2.6], [1.5, 3], [1.4, 2.8], [1.4, 2.8], [1.4, 2.8], [1.4, 2.8], [1.4, 2.8], [1.5, 3], [1, 2], [.95, 1.9]];
const AW = 512, AH = 1024, CW = 128, CH = 256;
const rnd = (s: number) => () => ((s = (s + 0x6d2b79f5) | 0), (((t) => ((t ^ (t >>> 14)) >>> 0) / 4294967296)(Math.imul(s ^ (s >>> 15), 1 | s) ^ (Math.imul(s ^ (s >>> 7), 61 | s) + s))));

/** Stencil atlas, red channel = coverage. Cell (c, r), top of the cell is "forward". */
function symbolAtlas() {
  const cv = document.createElement('canvas'); cv.width = AW; cv.height = AH; const g = cv.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, AW, AH); g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  const cell = (i: number, f: () => void) => { g.save(); g.translate((i % 4) * CW, Math.floor(i / 4) * CH); g.beginPath(); g.rect(0, 0, CW, CH); g.clip(); f(); g.restore(); };
  const head = (x: number, y: number, a: number, s = 1) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, -34 * s); g.lineTo(30 * s, 6 * s); g.lineTo(-30 * s, 6 * s); g.closePath(); g.fill(); g.restore(); };
  const stem = (x0: number, y0: number, x1: number, y1: number) => { g.lineWidth = 15; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  /** top-down cyclist between y0 (front) and y1 (rear) */
  const bike = (y0: number, y1: number) => {
    const L = y1 - y0, cx = 64, wy = [y0 + L * .17, y0 + L * .83];
    g.lineWidth = 6; for (const y of wy) { g.beginPath(); g.ellipse(cx, y, 9, L * .17, 0, 0, 7); g.stroke(); }
    g.lineWidth = 5; g.beginPath(); g.moveTo(cx, wy[0]); g.lineTo(cx, wy[1]); g.stroke();
    g.lineWidth = 6; g.beginPath(); g.moveTo(cx - 22, y0 + L * .28); g.lineTo(cx + 22, y0 + L * .28); g.stroke();             // handlebar
    g.beginPath(); g.ellipse(cx, y0 + L * .55, 17, L * .2, 0, 0, 7); g.fill();                                              // torso
    g.beginPath(); g.arc(cx, y0 + L * .39, 11, 0, 7); g.fill();                                                              // helmet
    g.lineWidth = 7; g.beginPath(); g.moveTo(cx - 15, y0 + L * .47); g.lineTo(cx - 21, y0 + L * .28); g.moveTo(cx + 15, y0 + L * .47); g.lineTo(cx + 21, y0 + L * .28); g.stroke(); // arms
    g.lineWidth = 8; g.beginPath(); g.moveTo(cx - 8, y0 + L * .66); g.lineTo(cx - 10, y0 + L * .82); g.moveTo(cx + 8, y0 + L * .62); g.lineTo(cx + 10, y0 + L * .76); g.stroke(); // legs
  };
  cell(0, () => { head(64, 40, 0); stem(64, 40, 64, 80); bike(100, 244); });
  cell(1, () => { for (const y of [34, 74]) { g.lineWidth = 11; g.beginPath(); g.moveTo(26, y + 22); g.lineTo(64, y - 6); g.lineTo(102, y + 22); g.stroke(); } bike(112, 246); });
  cell(2, () => { stem(64, 246, 64, 48); head(64, 44, 0, 1.2); });
  cell(3, () => { stem(64, 246, 64, 160); g.lineWidth = 15; g.beginPath(); g.moveTo(64, 160); g.quadraticCurveTo(64, 100, 30, 76); g.stroke(); head(24, 70, -Math.PI * .62, 1.2); });
  cell(4, () => { stem(64, 246, 64, 160); g.lineWidth = 15; g.beginPath(); g.moveTo(64, 160); g.quadraticCurveTo(64, 100, 98, 76); g.stroke(); head(104, 70, Math.PI * .62, 1.2); });
  cell(5, () => { stem(64, 246, 64, 60); head(64, 54, 0, 1.1); g.lineWidth = 13; g.beginPath(); g.moveTo(64, 170); g.quadraticCurveTo(64, 120, 28, 100); g.stroke(); head(22, 94, -Math.PI * .62, 1); });
  cell(6, () => { stem(64, 246, 64, 60); head(64, 54, 0, 1.1); g.lineWidth = 13; g.beginPath(); g.moveTo(64, 170); g.quadraticCurveTo(64, 120, 100, 100); g.stroke(); head(106, 94, Math.PI * .62, 1); });
  cell(7, () => { // accessible bay figure, centred square
    g.translate(14, 78); g.lineWidth = 7; g.beginPath(); g.arc(46, 22, 9, 0, 7); g.fill(); g.beginPath(); g.moveTo(44, 36); g.lineTo(44, 66); g.lineTo(70, 66); g.lineTo(80, 92); g.moveTo(44, 48); g.lineTo(66, 52); g.stroke();
    g.lineWidth = 6; g.beginPath(); g.arc(42, 76, 21, Math.PI * .1, Math.PI * 1.55); g.stroke();
  });
  cell(8, () => bike(20, 236));
  g.fillStyle = '#fff'; g.fillRect(3 * CW, 3 * CH, CW, CH); // cell 15: solid, for polygon paint
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.colorSpace = THREE.NoColorSpace; return t;
}
const cellUV = (i: number) => [(i % 4) / 4, 1 - (Math.floor(i / 4) + 1) / 4, (i % 4 + 1) / 4, 1 - Math.floor(i / 4) / 4] as const; // u0 v0 u1 v1

/** Two sign faces and a plain texel: 256 px cells. 0 bike lane (white), 1 bike route (green), 2 solid grey. */
function signAtlas() {
  const cv = document.createElement('canvas'); cv.width = 768; cv.height = 256; const g = cv.getContext('2d')!;
  // plate is 0.4 x 0.6 m, so art is drawn on a 256 x 384 design grid squeezed into the square cell
  const face = (x: number, bg: string, fg: string, text: string, bd: string) => {
    g.save(); g.translate(x, 0); g.scale(1, 2 / 3);
    g.fillStyle = bd; g.fillRect(0, 0, 256, 384); g.fillStyle = bg; g.fillRect(12, 12, 232, 360); g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(22, 22, 212, 340);
    g.fillStyle = fg; g.lineCap = g.lineJoin = 'round'; g.lineWidth = 10; const cx = 128, cy = 150;
    for (const dx of [-46, 46]) { g.beginPath(); g.arc(cx + dx, cy + 30, 30, 0, 7); g.stroke(); }
    g.lineWidth = 9; g.beginPath(); g.moveTo(cx - 46, cy + 30); g.lineTo(cx - 8, cy - 16); g.lineTo(cx + 26, cy - 16); g.lineTo(cx + 46, cy + 30); g.moveTo(cx - 8, cy - 16); g.lineTo(cx + 6, cy + 30); g.lineTo(cx - 46, cy + 30); g.moveTo(cx + 26, cy - 16); g.lineTo(cx + 20, cy - 38); g.lineTo(cx + 38, cy - 38); g.stroke();
    g.font = 'bold 44px "Source Sans 3", Arial, sans-serif'; g.textAlign = 'center'; const [a, b] = text.split(' '); g.fillText(a, cx, 262); g.fillText(b, cx, 316); g.restore();
  };
  face(0, '#f4f4f0', '#111', 'BIKE LANE', '#111'); face(256, '#0f6b3d', '#f4f4f0', 'BIKE ROUTE', '#f4f4f0');
  g.fillStyle = '#9a9ea0'; g.fillRect(512, 0, 256, 256);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}

/** Growable triangle soup with position, normal, colour, uv. */
class Acc {
  p = new Float32Array(6000); n = new Float32Array(6000); c = new Float32Array(6000); u = new Float32Array(4000); k = new Float32Array(2000); v = 0;
  private grow(m: number) { if ((this.v + m) * 3 <= this.p.length) return; const s = Math.max(this.p.length * 2, (this.v + m) * 3 + 3000), f = (a: Float32Array, w: number) => { const b = new Float32Array((s / 3) * w); b.set(a); return b; }; this.p = f(this.p, 3); this.n = f(this.n, 3); this.c = f(this.c, 3); this.u = f(this.u, 2); this.k = f(this.k, 1); }
  tri(a: number[], b: number[], c: number[], col: readonly number[], uv: readonly number[], frame = 0) {
    this.grow(3); const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    [a, b, c].forEach((q, i) => { const o = this.v + i; this.p.set(q, o * 3); this.n.set([nx, ny, nz], o * 3); this.c.set(col as number[], o * 3); this.u.set([uv[0], uv[1]], o * 2); this.k[o] = frame; }); this.v += 3;
  }
  quad(a: number[], b: number[], c: number[], d: number[], col: readonly number[], uv: readonly number[], frame = 0) { this.tri(a, b, c, col, uv, frame); this.tri(a, c, d, col, uv, frame); }
  /** Axis-aligned box. */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: readonly number[], uv: readonly number[] = [.8, .5], f = 0) {
    const h = [sx / 2, sy / 2, sz / 2], P = (i: number, j: number, k: number) => [cx + (i ? h[0] : -h[0]), cy + (j ? h[1] : -h[1]), cz + (k ? h[2] : -h[2])];
    this.quad(P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1), c, uv, f); this.quad(P(0, 0, 1), P(0, 1, 1), P(0, 1, 0), P(0, 0, 0), c, uv, f); this.quad(P(0, 1, 0), P(0, 1, 1), P(1, 1, 1), P(1, 1, 0), c, uv, f);
    this.quad(P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1), c, uv, f); this.quad(P(1, 0, 0), P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), c, uv, f);
  }
  /** Quad with its own uv per corner, wound so the normal faces the viewer of a CCW corner order. */
  texQuad(P: number[][], UV: number[][], c: readonly number[]) { for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) { this.tri(P[i], P[j], P[k], c, UV[i]); const o = this.v - 3; [i, j, k].forEach((n, d) => { this.u[(o + d) * 2] = UV[n][0]; this.u[(o + d) * 2 + 1] = UV[n][1]; }); } }
  /** Smooth-shaded tube along a polyline of points, n sides. */
  tube(pts: number[][], r: number, col: readonly number[], uv: readonly number[], n = 6, frame = 0) {
    this.grow(pts.length * n * 6);
    // Keep the cross-section in one frame around planar bends, including the
    // seam of each wheel. Switching axes near vertical used to twist the tubes.
    const closed = pts.length > 2 && pts[0].every((v,i) => Math.abs(v-pts[pts.length-1][i]) < 1e-6);
    const up = pts.every(p => p[2] === pts[0][2]) ? [0,0,1] : pts.every(p => p[0] === pts[0][0]) ? [1,0,0] : [0,1,0];
    const ring = (p: number[], d: number[]) => { let ax = d[1] * up[2] - d[2] * up[1], ay = d[2] * up[0] - d[0] * up[2], az = d[0] * up[1] - d[1] * up[0]; const l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l; const bx = d[1] * az - d[2] * ay, by = d[2] * ax - d[0] * az, bz = d[0] * ay - d[1] * ax; return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a); return { p: [p[0] + (ax * cs + bx * sn) * r, p[1] + (ay * cs + by * sn) * r, p[2] + (az * cs + bz * sn) * r], n: [ax * cs + bx * sn, ay * cs + by * sn, az * cs + bz * sn] }; }); };
    const dir = (i: number) => { const a = pts[i-1] ?? pts[closed ? pts.length-2 : 0], b = pts[i+1] ?? pts[closed ? 1 : i], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l, d[2] / l]; };
    let prev = ring(pts[0], dir(0));
    for (let i = 1; i < pts.length; i++) { const cur = ring(pts[i], dir(i)); for (let j = 0; j < n; j++) { const j2 = (j + 1) % n; this.vert(prev[j], cur[j2], cur[j], col, uv, frame); this.vert(prev[j], prev[j2], cur[j2], col, uv, frame); } prev = cur; }
  }
  private vert(a: any, b: any, c: any, col: readonly number[], uv: readonly number[], frame: number) { [a, b, c].forEach((q, i) => { const o = this.v + i; this.p.set(q.p, o * 3); this.n.set(q.n, o * 3); this.c.set(col as number[], o * 3); this.u.set([uv[0], uv[1]], o * 2); this.k[o] = frame; }); this.v += 3; }
  /** Appends a copy of another soup rotated by ang about y, scaled, moved. */
  copy(o: Acc, x: number, y: number, z: number, ang: number, s = 1, lean = 0, tint?: readonly number[]) {
    this.grow(o.v); const cs = Math.cos(ang), sn = Math.sin(ang), cl = Math.cos(lean), sl = Math.sin(lean);
    for (let i = 0; i < o.v; i++) {
      let px = o.p[i * 3], py = o.p[i * 3 + 1], pz = o.p[i * 3 + 2], nx = o.n[i * 3], ny = o.n[i * 3 + 1], nz = o.n[i * 3 + 2];
      [py, pz] = [py * cl - pz * sl, py * sl + pz * cl]; [ny, nz] = [ny * cl - nz * sl, ny * sl + nz * cl];
      const d = this.v + i; this.p[d * 3] = (px * cs - pz * sn) * s + x; this.p[d * 3 + 1] = py * s + y; this.p[d * 3 + 2] = (px * sn + pz * cs) * s + z; this.n[d * 3] = nx * cs - nz * sn; this.n[d * 3 + 1] = ny; this.n[d * 3 + 2] = nx * sn + nz * cs;
      const f = tint && o.k[i] ? 1 : 0; this.c[d * 3] = f ? tint![0] : o.c[i * 3]; this.c[d * 3 + 1] = f ? tint![1] : o.c[i * 3 + 1]; this.c[d * 3 + 2] = f ? tint![2] : o.c[i * 3 + 2]; this.u[d * 2] = o.u[i * 2]; this.u[d * 2 + 1] = o.u[i * 2 + 1];
    }
    this.v += o.v;
  }
  geometry() {
    const g = new THREE.BufferGeometry(), v = this.v; g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, v * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.n.slice(0, v * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(this.c.slice(0, v * 3), 3)); g.setAttribute('uv', new THREE.BufferAttribute(this.u.slice(0, v * 2), 2)); g.setAttribute('aFrame', new THREE.BufferAttribute(this.k.slice(0, v), 1)); g.computeBoundingSphere(); return g;
  }
}

const col = (hex: number) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b] as const; };
const STEEL = col(0x9aa0a4), DARK = col(0x1b1c1e), RUBBER = col(0x141414), GALV = col(0x8d9296), WHITE = col(0xf2f2ee), POST = col(0xe9e9e4);
const FRAMES = [0xb8322a, 0x276eb8, 0x374452, 0xd9d4c7, 0x308567, 0xe2a31b, 0x934d92, 0x8a8f94, 0xc4602d, 0x2a8a9e, 0x7b1e2c, 0x3a3f46].map(col);

/** Three bike shapes in a bike frame: +x forward, y up, z across. Frame parts have k = 1 so instances can tint them. */
function bikeTemplates(lod: 0 | 1): Acc[] {
  const out: Acc[] = [], T = [0, 0];
  const mk = (kind: 'road' | 'city' | 'mtb') => {
    const RS = lod ? 8 : 28, TS = lod ? 3 : 6, FS = lod ? 3 : 8; // wheel ring segments, tyre and frame tube sides
    const a = new Acc(), wr = .335, tr = kind === 'mtb' ? .032 : kind === 'city' ? .026 : .017, step = kind === 'city', white = [1, 1, 1] as const;
    const hubR = [-.5, wr, 0], hubF = [.5, wr, 0], bb = [0, .27, 0], seat = [-.17, .84, 0], head = [.4, step ? .76 : .78, 0], headB = [.47, .6, 0];
    for (const hx of [-.5, .5]) {
      const wheel = (radius: number, thickness: number, color: readonly number[], sides: number) => {
        const ring = Array.from({length:RS+1}, (_,i) => {
          const q = i * 2 * Math.PI / RS;
          return [hx + Math.cos(q)*radius, wr + Math.sin(q)*radius, 0];
        });
        a.tube(ring, thickness, color, T, sides);
      };
      const tyre = lod ? tr*1.6 : tr;
      wheel(wr-tyre, tyre, RUBBER, TS);
      if (!lod) {
        const rim = wr - 2*tyre;
        wheel(rim, .009, STEEL, 4);
        a.tube([[hx,wr,-.04],[hx,wr,.04]],.022,STEEL,T,6);
        for (let i=0; i<8; i++) {
          const q = i*Math.PI/8 + .4, x = rim*Math.cos(q), y = rim*Math.sin(q);
          a.tube([[hx+x,wr+y,0],[hx-x,wr-y,0]],.0024,STEEL,T,3);
        }
      }
    }
    const fr = (p: number[], q: number[], r = .017) => a.tube([p, q], r, white, T, FS, 1);
    fr(bb, seat); fr(step ? [-.05, .5, 0] : seat, head, step ? .017 : .016); if (step) fr(bb, [-.05, .5, 0]); fr(bb, headB, .02); fr(bb, hubR, .012); fr(seat, hubR, .01); fr(headB, hubF, .014); fr(headB, head, .02);
    const barY = kind === 'city' ? 1.02 : kind === 'road' ? .96 : .98;
    const reach = kind === 'road' ? .2 : .3;
    if (!lod) a.tube([head, [.38, barY, 0]], .012, STEEL, T, 6);
    a.tube([[.38,barY,-reach],[.38,barY,reach]],.012,STEEL,T,lod ? 3 : 7);
    if (!lod) for (const side of [-1,1]) {
      const z=reach*side;
      if (kind==='road') a.tube([[.38,barY,z],[.46,barY,z],[.46,barY-.09,z],[.36,barY-.09,z]],.015,DARK,T,8);
      else a.tube([[.38,barY,z],[.38,barY,z*.64]],.017,DARK,T,8);
    }
    if (!lod) a.tube([[-.17, .84, 0], [-.17, .9, 0]], .012, STEEL, T, 4); a.quad([-.24, .9, -.07], [-.035, .905, -.025], [-.035, .905, .025], [-.24, .9, .07], DARK, T); a.quad([-.24, .9, .07], [-.035, .905, .025], [-.035, .905, -.025], [-.24, .9, -.07], DARK, T);
    if (!lod) { a.tube([[0, .27, -.17], [0, .27, .17]], .01, STEEL, T, 4); a.tube([[0, .27, .17], [.04, .1, .17]], .008, STEEL, T, 4); }
    const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: readonly number[], f = 0) => { const h = [sx / 2, sy / 2, sz / 2], P = (i: number, j: number, k: number) => [cx + (i ? h[0] : -h[0]), cy + (j ? h[1] : -h[1]), cz + (k ? h[2] : -h[2])]; a.quad(P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1), c, T, f); a.quad(P(0, 0, 1), P(0, 1, 1), P(0, 1, 0), P(0, 0, 0), c, T, f); a.quad(P(0, 1, 0), P(0, 1, 1), P(1, 1, 1), P(1, 1, 0), c, T, f); a.quad(P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1), c, T, f); a.quad(P(1, 0, 0), P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), c, T, f); };
    if (kind === 'city') {
      box(-.45, .705, 0, .32, .018, .14, GALV);
      if (!lod) for (const side of [-1,1]) a.tube([[-.58,.705,side*.055],[-.5,wr,side*.04]],.008,STEEL,T,4);
    }
    if (kind === 'mtb' && !lod) a.tube([[-.05, .62, 0], [.2, .7, 0]], .012, white, T, 5, 1);
    return a;
  };
  out.push(mk('road'), mk('city'), mk('mtb')); return out;
}

export function createBikeInfra(ctx: Ctx): System {
  /** where hoops stand and where they were mapped, for tools/way_clear.mjs */ const rackLog: (string | number)[][] = []; (window as any).RACKS = rackLog;
  /** one parked bike: shape 0..2, position, yaw, lean, frame colour index */
  type Bike = { v: number; x: number; y: number; z: number; yaw: number; lean: number; ci: number };
  type Rec = { objs: THREE.Object3D[]; bikes: Bike[] };
  // Parked bikes are rebuilt into instance buffers a few times a second from the tiles near the rider: full model close, a coarse one out to about 100 m,
  // nothing beyond. Only the instances shown are counted, so the triangle bill follows what is near and not how many bikes the loaded ring holds.
  const lean = phone && ctx.quality !== 'high' && ctx.quality !== 'ultra', NEAR = lean ? 10 : 16, MID = lean ? 60 : 100, CAP = [260, 900], pools: THREE.InstancedMesh[][] = [[], []], tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpS = new THREE.Vector3(1, 1, 1), tmpP = new THREE.Vector3(), tmpC = new THREE.Color();
  let dirty = true, lastX = 1e9, lastZ = 1e9;
  const refill = (recs: Iterable<[string, Rec]>, px: number, pz: number, T: number) => {
    const n = [[0, 0, 0], [0, 0, 0]];
    for (const [k, rec] of recs) {
      if (!rec.bikes.length) continue; const [x, z] = k.split('_').map(Number), dx = Math.max(x * T - px, 0, px - (x + 1) * T), dz = Math.max(z * T - pz, 0, pz - (z + 1) * T); if (dx * dx + dz * dz > MID * MID) continue;
      for (const b of rec.bikes) {
        const d2 = (b.x - px) ** 2 + (b.z - pz) ** 2, lod = d2 < NEAR * NEAR ? 0 : d2 < MID * MID ? 1 : -1; if (lod < 0) continue;
        const i = n[lod][b.v]; if (i >= CAP[lod]) continue; n[lod][b.v]++; const m = pools[lod][b.v], f = FRAMES[b.ci % FRAMES.length];
        tmpE.set(b.lean, b.yaw, 0, 'YXZ'); tmpQ.setFromEuler(tmpE); tmpM.compose(tmpP.set(b.x, b.y, b.z), tmpQ, tmpS); m.setMatrixAt(i, tmpM); m.setColorAt(i, tmpC.setRGB(f[0], f[1], f[2]));
      }
    }
    for (let l = 0; l < 2; l++) for (let v = 0; v < 3; v++) { const m = pools[l][v]; m.count = n[l][v]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  };
  const by = new Map<string, Rec>(); let paint: THREE.MeshStandardMaterial, furn: THREE.MeshStandardMaterial, bikeMat: THREE.MeshStandardMaterial, sym: THREE.Texture, signs: THREE.Texture, rack: Acc, greenRack: Acc, tick = 0;
  const frameShader = (s: any) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFrame;').replace('#include <color_vertex>', THREE.ShaderChunk.color_vertex.replace('vColor.rgb *= instanceColor.rgb;', 'vColor.rgb *= mix(vec3(1.),instanceColor.rgb,aFrame);')); };

  /** Inverted-U rack template: legs up, half circle on top, in the y-z plane (the bike plane), centred on x = 0. */
  function makeRack(finish = GALV) {
    const a = new Acc(), uv = [.005, .5], pts: number[][] = [[0, 0, -.375], [0, .55, -.375]]; for (let i = 1; i < 10; i++) { const q = Math.PI - (i / 10) * Math.PI; pts.push([0, .55 + Math.sin(q) * .375, Math.cos(q) * .375]); } pts.push([0, .55, .375], [0, 0, .375]);
    a.tube(pts, .024, finish, uv, 7); for (const z of [-.375, .375]) a.quad([-.05, .004, z - .05], [-.05, .004, z + .05], [.05, .004, z + .05], [.05, .004, z - .05], finish, uv); return a;
  }

  return {
    name: 'bikeinfra',
    init() {
      sym = symbolAtlas(); signs = signAtlas();
      paint = new THREE.MeshStandardMaterial({ vertexColors: true, map: sym, roughness: .72, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
      paint.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWp;varying vec3 vWp3;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp3=(modelMatrix*vec4(position,1.)).xyz;vWp=vWp3.xz;'); Object.assign(s.uniforms, lampUniforms);
        // coverage from the atlas, then wear: fading, chips and dirt in world space so the asphalt shows through
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vWp;varying vec3 vWp3;${NOISE}${LAMP_GLSL}`).replace('#include <map_fragment>', `
float cov=texture2D(map,vMapUv).r;float w1=fbm(vWp*.33),w2=vn(vWp*7.),w3=vn(vWp*23.);
float wear=1.-.4*smoothstep(.5,.82,w1)-.18*w2-.1*w3;
diffuseColor.rgb*=vColor.rgb*(.92+.1*w2);diffuseColor.a=cov*clamp(wear,.35,1.)*.96;`).replace('#include <color_fragment>', '').replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directDiffuse+=lampLight(vWp3,vec3(0.,1.,0.))*diffuseColor.rgb*.3183*.6;   // paint is lit by the street lamps like the asphalt under it; before, it went black at night');
      };
      furn = new THREE.MeshStandardMaterial({ vertexColors: true, map: signs, roughness: .47, metalness: .22 });
      furn.defines!.AIR_LAMPS = 1.25;
      bikeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .43, metalness: .21 }); bikeMat.defines!.AIR_LAMPS = 1.3; bikeMat.onBeforeCompile = frameShader;
      rack = makeRack(); greenRack = makeRack(col(0x41484f));
      for (const lod of [0, 1] as const) for (const a of bikeTemplates(lod)) {
        const mesh = new THREE.InstancedMesh(a.geometry(), bikeMat, CAP[lod]); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = lod === 0; mesh.receiveShadow = true; mesh.setColorAt(0, new THREE.Color()); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ctx.scene.add(mesh); pools[lod].push(mesh);
      }
    },
    async onTile(t: TileData) {
      if ((t.meta as any).bk?.length && !getGraph()) { await loadGraph().catch(() => {}); if (!t.live) return; }   // racks need the paths beside them
      const objs: THREE.Object3D[] = [], base = t.meta.base, ox = t.ox, oz = t.oz, m: any = t.meta;
      const add = (o: THREE.Object3D, sh: boolean) => { o.castShadow = sh; o.receiveShadow = true; o.updateMatrixWorld(); o.matrixAutoUpdate = false; ctx.scene.add(o); objs.push(o); };
      const gy = (x: number, z: number) => ctx.groundAt(ox + x, oz + z);
      // ---- paint polygons + stencil quads
      const bp = (t as any).bp as Uint16Array | undefined, bi = (t as any).bi as Uint16Array | Uint32Array | undefined, bc = (t as any).bc as Uint8Array | undefined, sy = m.sy as number[][] | undefined;
      const street = greenTile(t), stencils = [...(sy ?? [])];
      for (const [x, side, type] of street?.symbols ?? []) {
        const r = greenRoadAt(x, -46, 6)!;
        const offset = type === 1 ? (r.halfWidth - 1.6) / 2 : r.halfWidth - .8;
        stencils.push([x - ox, r.centre + side * offset - oz, Math.atan(r.slope) + (side < 0 ? Math.PI : 0), type]);
      }
      // Repeat the mapped north lane stripe on the traffic side, including its
      // breaks at crossings. Work in the same paint batch and keep the road heights.
      const second: number[] = [];
      if (street && bi && bp && bc) for (let k = 0; k < bi.length; k += 3) {
        const a = bi[k], b = bi[k + 1], c = bi[k + 2];
        if (bc[a] !== 0) continue;
        const x = ox + (bp[a*3] + bp[b*3] + bp[c*3]) / 300;
        const z = oz + (bp[a*3+2] + bp[b*3+2] + bp[c*3+2]) / 300;
        const r = greenRoadAt(x, z);
        if (!r || Math.abs(z - r.centre + r.halfWidth - 1.6) > .22) continue;
        const span = Math.max(bp[a*3+2], bp[b*3+2], bp[c*3+2]) - Math.min(bp[a*3+2], bp[b*3+2], bp[c*3+2]);
        if (span < 55) second.push(a, b, c);
      }
      // The tile has bars at Second, Third and Fourth, paired lines at Sixth
      // and Wright. Only Fifth lacks paint on the four mapped crossing ways.
      const bars: number[][] = [];
      for (const [x,z,u,v] of street?.bars ?? []) {
        const length = Math.hypot(u-x,v-z), n = Math.floor(length/1.2);
        for (let i = 0; i < n; i++) {
          const f = .5 + (i-(n-1)/2)*1.2/length;
          bars.push([x+(u-x)*f-ox,z+(v-z)*f-oz,(u-x)/length,(v-z)/length]);
        }
      }
      const nv = bp ? bp.length / 3 : 0, ns = stencils.length + bars.length, V = nv + second.length + ns * 4, pos = new Float32Array(V * 3), cc = new Float32Array(V * 3), uv = new Float32Array(V * 2), nr = new Float32Array(V * 3), idx = new Uint32Array((bi?.length ?? 0) + second.length + ns * 6);
      const solid = cellUV(15), su = (solid[0] + solid[2]) / 2, sv = (solid[1] + solid[3]) / 2;
      const hfix = (ctx as any).heightFix as ((x: number, z: number, y: number) => number) | undefined;   // structures.ts: the same re-heighting the ground vertices get (underpass cuts, deck approaches), so paint stays on its road
      for (let i = 0; i < nv; i++) { const px = bp![i * 3] / 100, pz = bp![i * 3 + 2] / 100, py = bp![i * 3 + 1] / 100; pos.set([px, (hfix ? hfix(ox + px, oz + pz, base + py) - base : py) + .012, pz], i * 3); cc.set(PAINT[bc![i]] ?? PAINT[0], i * 3); uv[i * 2] = su; uv[i * 2 + 1] = sv; nr[i * 3 + 1] = 1; }
      if (bi) idx.set(bi);
      let vi = nv, ii = bi?.length ?? 0;
      for (const a of second) {
        pos.set([pos[a*3],pos[a*3+1],pos[a*3+2]+.32], vi*3);
        cc.set(PAINT[0],vi*3); nr[vi*3+1]=1; uv.set([su,sv],vi*2);
        idx[ii++] = vi++;
      }
      for (const [x,z,dx,dz] of bars) {
        for (const [a,b] of [[-.25,-1.5],[-.25,1.5],[.25,1.5],[.25,-1.5]]) {
          const px = x+dx*a-dz*b, pz = z+dz*a+dx*b;
          pos.set([px,ctx.heights.at(ox+px,oz+pz)-base+.012,pz],vi*3);
          cc.set(PAINT[2],vi*3); nr[vi*3+1]=1; uv.set([su,sv],vi*2); vi++;
        }
        idx.set([vi-4,vi-3,vi-2,vi-4,vi-2,vi-1],ii); ii+=6;
      }
      for (const [x, z, ang, ty] of stencils) {
        const [w, l] = SIZE[ty] ?? SIZE[0], fx = Math.cos(ang), fz = Math.sin(ang), rx = -fz, rz = fx, [u0, v0, u1, v1] = cellUV(ty === 9 ? 0 : ty);
        const colr = (ty === 0 || ty === 9) && greenRoadAt(ox + x, oz + z) ? [1, 1, .97] : PAINT[0];
        // corners: back-left, back-right, front-right, front-left; picture x runs to the rider's right
        const cs = [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]];
        for (let k = 0; k < 4; k++) { const [sx, sf, uu, vv] = cs[k], px = x + rx * sx * w / 2 + fx * sf * l / 2, pz = z + rz * sx * w / 2 + fz * sf * l / 2; pos.set([px, gy(px, pz) - base + .014, pz], (vi + k) * 3); cc.set(colr, (vi + k) * 3); uv[(vi + k) * 2] = uu; uv[(vi + k) * 2 + 1] = vv; nr[(vi + k) * 3 + 1] = 1; }
        idx.set([vi, vi + 1, vi + 2, vi, vi + 2, vi + 3], ii); vi += 4; ii += 6;
      }
      if (V) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nr, 3)); g.setAttribute('color', new THREE.BufferAttribute(cc, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); const o = new THREE.Mesh(g, paint); o.position.set(ox, base, oz); add(o, false); o.renderOrder = 1; }
      // ---- furniture: signs, flex posts, racks, repair stations
      const F = new Acc(), r = rnd((t.tx * 73856093) ^ (t.tz * 19349663)), bikeAt: number[][][] = [[], [], []]; let hasF = false;
      for (const [x, z, ang, kind] of m.sg ?? []) { // plate faces oncoming traffic (against the travel angle)
        const y0 = gy(x, z), H = 2.15, fx = -Math.cos(ang), fz = -Math.sin(ang), rx = fz, rz = -fx /* to the right of the rider who reads it: the plate faces him, the post stands behind */, w = .2, h = .3, uvr = [kind * 256 / 768, 0, (kind * 256 + 256) / 768, 1];
        F.tube([[x, y0, z], [x, y0 + H, z]], .028, GALV, [.8, .5], 5);
        const c = (sx: number, sy2: number, off: number) => [x + rx * sx * w + fx * off, y0 + H - .05 + sy2 * h, z + rz * sx * w + fz * off];
        const q = [[-1, -1, uvr[0], 0], [1, -1, uvr[2], 0], [1, 1, uvr[2], 1], [-1, 1, uvr[0], 1]], P = q.map(([sx, sy2]) => c(sx, sy2, .04)), UV = q.map(([, , u, v]) => [u, v]);
        F.texQuad(P, UV, WHITE); hasF = true;
        const B = [c(-1, -1, .031), c(1, -1, .031), c(1, 1, .031), c(-1, 1, .031)]; F.quad(B[1], B[0], B[3], B[2], STEEL, [(512 + 128) / 768, .5]);
      }
      // Flexible lane posts (x, z, radius).
      const postsOnLane: number[][] = [];
      for (const [x, z] of m.ps ?? []) { const y0 = gy(x, z); postsOnLane.push([ox + x, oz + z, .05]); F.tube([[x, y0, z], [x, y0 + .95, z]], .035, POST, [.8, .5], 6); F.tube([[x, y0 + .7, z], [x, y0 + .8, z]], .037, STEEL, [.8, .5], 6); hasF = true; }
      const circles: number[] = [];
      for (const p of m.p ?? []) if (p[0] === 'bike_repair') {
        // free-standing stainless post, tool panel with tethered tools, pump with T handle, hanging arm for the bike (generic, no brand marks)
        const x = p[1], z = p[2], y0 = gy(x, z), q = Math.round((((x * 7.3 + z * 3.1) % 1) + 1) % 1 * 4) % 4, sw = q % 2 ? 1 : 0, ex = sw ? 0 : 1, ez = sw ? 1 : 0, TEAL = col(0x2f5d62), RED = col(0xb8302a);
        F.box(x, y0 + .7, z, .1, 1.4, .1, STEEL); F.box(x, y0 + 1.42, z, .13, .05, .13, DARK); F.box(x, y0 + .06, z, .26, .12, .26, GALV);
        F.box(x + ez * .075, y0 + 1.0, z + ex * .075, ex * .3 + ez * .05, .5, ez * .3 + ex * .05, TEAL);                      // tool panel on one face
        F.box(x, y0 + 1.33, z, ex * .78 + ez * .04, .035, ez * .78 + ex * .04, STEEL);                                          // arm: the bike hangs by its saddle nose
        for (const sd of [-1, 1]) F.box(x + ex * .38 * sd, y0 + 1.3, z + ez * .38 * sd, .03, .08, .03, STEEL);
        for (let i = 0; i < 3; i++) F.tube([[x + ez * .13 + ex * (-.1 + i * .1), y0 + 1.17 - i * .05, z - ex * .13 + ez * (-.1 + i * .1)], [x + ez * .13 + ex * (-.1 + i * .1), y0 + 1.2 - i * .12, z - ex * .13 + ez * (-.1 + i * .1)]], .006, DARK, [.8, .5], 3);
        F.tube([[x - ez * .12, y0 + .15, z + ex * .12], [x - ez * .12, y0 + .8, z + ex * .12]], .032, RED, [.8, .5], 8); F.box(x - ez * .12, y0 + .83, z + ex * .12, ex * .2 + ez * .03, .03, ez * .2 + ex * .03, DARK);   // pump and T handle
        circles.push(ox + x, oz + z, .3); hasF = true;
      }
      // racks: rows of inverted U along the row axis with two bikes per U
      const inHouse = (wx: number, wz: number) => { const X = (wx - ox) * 100, Z = (wz - oz) * 100; for (const b of t.meta.b) { let c = false; const p = b.p; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > Z) !== (p[j + 1] > Z) && X < (p[j] - p[i]) * (Z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; if (c) return true; } return false; };
      // Check the entire footprint before creating either the mesh or its solids.
      // Five samples cover the length, with room for the offset bikes and handlebars.
      const graph = getGraph(), placed: [number,number,number][] = [];
      const rackSite = (wx: number, wz: number, d: number[], compact: boolean): [number, number] | null => {
        if (!graph) return null;
        const edges = edgesNear(wx,wz,18).map(i => graph.edges[i]).filter(e => nearOnEdge(e,wx,wz).d < 17);
        const street = greenRoadAt(wx,wz,4.5);
        const half = compact ? .475 : .95;
        const samples = [0,-half,half,-half/2,half/2];
        const fits = (x: number, z: number, moved: boolean) => {
          if (workAt(x,z,1.25)) return false;
          // A displaced second row must not collapse onto the first.
          for (const [u,v,h] of placed) {
            if (Math.abs((x-u)*d[1]-(z-v)*d[0])<.65 && Math.abs((x-u)*d[0]+(z-v)*d[1])<half+h) return false;
          }
          for (const k of samples) {
            const a=x+d[0]*k, b=z+d[1]*k;
            if (street && greenRoadAt(a,b)) return false;
            if (moved || street) {
              const c=ctx.surfaceAt(a,b);
              if (c<=4 || c===11 || c===18 || inHouse(a,b) || (street && moved && c!==5 && c!==6)) return false;
            }
            for (const e of edges) {
              const width = Math.max(1.4, e.w ?? WAYW[e.h] ?? (isRoad(e) ? 7 : 2));
              if (nearOnEdge(e,a,b).d < width/2+(compact ? .24 : .56)) return false;
            }
          }
          return true;
        };
        if (fits(wx,wz,false)) return [wx,wz];
        if (street) {
          // Keep the mapped position along Green, only slide toward the sidewalk.
          const side = wz > street.centre ? 1 : -1;
          for (let s=.25; s<=2.5; s+=.25) if (fits(wx,wz+side*s,true)) return [wx,wz+side*s];
        } else {
          for (let s=.25; s<=4; s+=.25) for (const q of [s,-s]) {
            const x=wx+d[0]*q, z=wz+d[1]*q;
            if (fits(x,z,true)) return [x,z];
          }
        }
        return null;
      };
      let nb = 0;
      for (const [x, z, ang, cap, ty, L, W2] of m.bk ?? []) {
        const along = [Math.cos(ang), Math.sin(ang)], across = [-along[1], along[0]], posts = ty === 'bollard';
        const nU = Math.max(1, Math.ceil(cap / 2)), rows = W2 > 2.8 ? 2 : 1, perRow = Math.ceil(nU / rows), sp = L > 1 ? Math.min(.9 + .3 * (L < perRow * .9 ? 0 : 1), L / perRow) : .9;
        for (let k = 0; k < nU; k++) {
          const row = k % rows, i = Math.floor(k / rows), lx = (i - (perRow - 1) / 2) * Math.max(sp, .75), lz = rows === 2 ? (row ? 1 : -1) * Math.min(W2 / 2 - .9, 1.3) : 0;
          const wx = ox + x + along[0]*lx + across[0]*lz, wz = oz + z + along[1]*lx + across[1]*lz;
          // If there is space only for the mapped hoop, omit the generated bikes.
          const full = !posts && rackSite(wx,wz,across,false);
          const q = full || rackSite(wx,wz,across,true), yaw = Math.atan2(-across[1], across[0]);
          const half = full ? .95 : .475;
          if (rackLog.length < 6000) rackLog.push([q ? 'rack' : 'rack gone', q?.[0] ?? wx, q?.[1] ?? wz, wx, wz, yaw, half, 0]);
          if (!q) continue;
          placed.push([q[0],q[1],half]);
          const px=q[0]-ox, pz=q[1]-oz, py=gy(px,pz), street=greenRoadAt(wx,wz,4.5);
          // Acc.copy rotates local +z by ang. Three rotates bike +x by -yaw in the x,z plane.
          if (posts) { circles.push(q[0],q[1],.07); F.tube([[px, py, pz], [px, py + .9, pz]], .045, GALV, [.8, .5], 6); hasF = true; continue; }
          F.copy(street ? greenRack : rack, px, py, pz, ang); hasF = true; const nb0 = nb;
          if (full) for (const sd of [-1, 1]) {
            if (nb > 190 || r() > .62) continue; const ox2 = along[0] * sd * .2, oz2 = along[1] * sd * .2, v = Math.floor(r() * 3), by_ = (bikeAt[v] ??= []);
            by_.push([px + ox2, py, pz + oz2, yaw + (r() < .5 ? 0 : Math.PI) + (r() - .5) * .12, r() * 12 | 0, (r() - .5) * .12]); nb++;
          }
          // Overlapping rounds give the bike a sliding contact even at the wheels.
          const parked = nb>nb0, step = parked ? .32 : .18;
          for (let j=-2; j<=2; j++) circles.push(q[0]+across[0]*step*j, q[1]+across[1]*step*j, parked ? .32 : .11);
        }
      }
      if (hasF && F.v) { const o = new THREE.Mesh(F.geometry(), furn); o.position.set(ox, 0, oz); add(o, true); (o as any).userData.far = 200; }
      // parked bikes: kept as plain records, drawn through the shared instance pools (see refill)
      const mine: Bike[] = []; for (let v = 0; v < 3; v++) for (const [x, y, z, yaw, ci, lean] of bikeAt[v]) mine.push({ v, x: ox + x, y, z: oz + z, yaw, lean, ci }); if (mine.length) dirty = true;
      if (circles.length) ctx.solids.addCircles(t.key, 'bikeinfra', circles);
      const rec: Rec = { objs, bikes: mine }; by.set(t.key, rec);
      if (postsOnLane.length) {
        // Flexible lane posts still yield to paths. Racks were checked at placement.
        const put = () => {
          if (by.get(t.key) !== rec) return; const c: number[] = [];
          for (const [x,z,r] of postsOnLane) {
            const blocked = edgesNear(x,z,r+.32).some(i => {
              const e=getGraph()!.edges[i];
              return e.h!=='steps' && nearOnEdge(e,x,z).d < r+.32;
            });
            if (!blocked) c.push(x,z,r);
          }
          if (c.length) ctx.solids.addCircles(t.key, 'bikeinfra', c);
        };
        if (getGraph()) put(); else loadGraph().then(put, () => {});
      }
    },
    offTile(t) {
      const rec = by.get(t.key); if (!rec) return;
      for (const o of rec.objs) { ctx.scene.remove(o); (o as THREE.Mesh).geometry.dispose(); }
      if (rec.bikes.length) dirty = true;
      ctx.solids.remove(t.key, 'bikeinfra'); by.delete(t.key);
    },
    update() {
      // furniture and bikes are only worth drawing near the rider; paint stays on for the whole ring. Distance is to the tile square.
      const p = ctx.player.pos, T = ctx.index.tile;
      tick++;
      if (dirty || (p.x - lastX) ** 2 + (p.z - lastZ) ** 2 > 9) { dirty = false; lastX = p.x; lastZ = p.z; refill(by, p.x, p.z, T); }
      if (tick % 15) return;
      for (const [k, rec] of by) {
        const [x, z] = k.split('_').map(Number), dx = Math.max(x * T - p.x, 0, p.x - (x + 1) * T), dz = Math.max(z * T - p.z, 0, p.z - (z + 1) * T), d = Math.hypot(dx, dz);
        for (const o of rec.objs) { const f = o.userData.far; if (f) o.visible = d < f; }
      }
    },
    dispose() { for (const rec of by.values()) for (const o of rec.objs) ctx.scene.remove(o); for (const l of pools) { for (const m of l) { ctx.scene.remove(m); m.geometry.dispose(); m.dispose(); } l.length = 0; } by.clear(); },
  };
}
