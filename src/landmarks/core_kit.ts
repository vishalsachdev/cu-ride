import * as THREE from 'three'; import { Vector3 as V } from 'three';
import { materialArrays, NOISE } from '../core/textures';
import { LAMP_GLSL, lampUniforms } from '../systems/props';
/** Parametric kit for the campus landmarks: one merged-geometry builder, one shared material, and architectural parts
 *  (sash windows, columns, cornices, pediments, domes, dormers). World units are metres. Geometry is flat-shaded unless
 *  a part says smooth. Everything is emitted in world-relative space through the builder's current transform. */

// texture layers (public/tex slots, shared with buildings.ts)
export const SLOTS = ['brick', 'brick2', 'limestone', 'shingle', 'metal', 'concrete_wall', 'flatroof', 'concrete', 'paver', 'stucco'];
/** mean linear luminance of each slot's colour map, so tinting keeps the texture's light/dark detail but sets the hue */
const MEAN = [.24, .043, .243, .106, .068, .253, .102, .186, .071, .382];
export type RGB = [number, number, number];
/** l texture layer, k kind (0 textured, 1 glass, 2 bronze, 3 paint, 4 copper), c tint (linear), s metres per texture repeat */
export interface Mat { l: number; k: number; c: RGB; s: number }
export const srgb = (hex: number): RGB => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mk = (l: number, k: number, hex: number, s: number, desat = 0): Mat => { const c = srgb(hex), g = c[0] * .3 + c[1] * .59 + c[2] * .11; return { l, k, c: [c[0] + (g - c[0]) * desat, c[1] + (g - c[1]) * desat, c[2] + (g - c[2]) * desat], s }; };
export const M = {
  brick: (hex = 0x9a4a35) => mk(0, 0, hex, 1.9, .28), brickDark: (hex = 0x6b3426) => mk(0, 0, hex, 1.9, .2),
  stone: (hex = 0xcdbf9c) => mk(2, 0, hex, 2.4), stoneGrey: (hex = 0xa9a79f) => mk(2, 0, hex, 2.4),
  granite: (hex = 0x8a8a86) => mk(5, 0, hex, 1.6), concrete: (hex = 0xb4b0a6) => mk(5, 0, hex, 3),
  slate: (hex = 0x4a4f57) => mk(3, 0, hex, 1.6), shingle: (hex = 0x55524d) => mk(3, 0, hex, 1.8),
  flat: (hex = 0x5b5a56) => mk(6, 0, hex, 3), paving: (hex = 0xa49d8e) => mk(7, 0, hex, 2.5),
  copper: (hex = 0x5e9f8a) => mk(4, 4, hex, 1.4, .35), roofMetal: (hex = 0x6c7a78) => mk(4, 4, hex, 1.4),
  paint: (hex = 0xf0ece2) => mk(5, 3, hex, 4), glass: (hex = 0x24384a) => mk(0, 1, hex, 1), bronze: (hex = 0x6a4a2c) => mk(0, 2, hex, 1), statue: () => mk(0, 5, 0xffffff, 1),
};


/** The one material all core landmarks share: texture-array look (like buildings) with glass/bronze/copper/paint kinds. */
export async function makeMaterial(ctx: { uniforms: { uNight: { value: number } }; quality: string }) {
  const t = await materialArrays(SLOTS, ctx.quality === 'low' ? 512 : 1024, 8);
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, lampUniforms, { tC: { value: t.c }, tN: { value: t.n }, tA: { value: t.a }, uNight: ctx.uniforms.uNight, uMean: { value: MEAN } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aL;varying vec2 vU;varying vec3 vWp,vWn;flat varying vec2 vL;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvU=uv;vL=aL;vWp=(modelMatrix*vec4(position,1.)).xyz;vWn=normalize(mat3(modelMatrix)*normal);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler2DArray;uniform sampler2DArray tC,tN,tA;uniform float uNight;uniform float uMean[10];varying vec2 vU;varying vec3 vWp,vWn;flat varying vec2 vL;${NOISE}\n${LAMP_GLSL}\nvec3 bN=vec3(0,0,1);float bR=.9,bM=0.,bAO=1.;vec3 bE=vec3(0);`)
      .replace('#include <color_fragment>', `
int ly=int(vL.x+.5),kd=int(vL.y+.5);vec3 nn=normalize(vWn);vec3 c=vec3(1.);
if(kd==0||kd==4){c=texture(tC,vec3(vU,float(ly))).rgb;float lum=dot(c,vec3(.2126,.7152,.0722));float mean=ly==0?uMean[0]:ly==1?uMean[1]:ly==2?uMean[2]:ly==3?uMean[3]:ly==4?uMean[4]:ly==5?uMean[5]:ly==6?uMean[6]:ly==7?uMean[7]:ly==8?uMean[8]:uMean[9];
 c=vColor.rgb*clamp(lum/mean,.35,2.2);c*=.88+.24*fbm(vWp.xz*.35+vWp.y*.2);bN=texture(tN,vec3(vU,float(ly))).xyz*2.-1.;vec3 ar=texture(tA,vec3(vU,float(ly))).rgb;bR=clamp(ar.g,.45,1.);bAO=ar.r;
 if(kd==4){bM=.35;bR=clamp(bR*.7,.3,.7);c*=.9+.3*fbm(vWp.xz*1.3+vWp.y*.7);}
}
else if(kd==1){c=vColor.rgb*(.6+.8*h21(floor(vWp.xz*.7)+floor(vWp.y/3.)));bR=.07;bAO=1.;
 float lit=step(.64,h21(floor(vWp.xz*.45)+floor(vWp.y/3.5)*7.3));float hb=h21(floor(vWp.xz*.45)+floor(vWp.y/3.5));bE=mix(vec3(1.,.40,.11),vec3(1.,.63,.37),h21(floor(vWp.xz*.45)+11.))*uNight*lit*(.045+.3*hb*hb)*(.6+.8*vn(vWp.xz*1.3+vWp.y*1.7));}
else if(kd==2){float st=smoothstep(.3,.95,nn.y)*fbm(vWp.xz*5.+vWp.y*3.);c=mix(vColor.rgb,vec3(.18,.36,.28),st*.55);c*=.8+.4*fbm(vWp.xz*9.+vWp.y*6.);bM=.8;bR=.38+.2*st;}
else if(kd==5){float gd=clamp((vColor.r-vColor.b*1.15)*5.,0.,1.);c=vColor.rgb*(.9+.2*fbm(vWp.xz*14.+vWp.y*9.));bM=mix(.06,.65,gd);bR=mix(.72,.36,gd);bAO=1.;}
else{c=vColor.rgb*(.94+.1*fbm(vWp.xz*2.+vWp.y));bR=.55;}
diffuseColor.rgb*=c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=bR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=bM;')
      .replace('#include <normal_fragment_maps>', `vec3 Tn=abs(nn.y)>.7?vec3(1,0,0):normalize(cross(vec3(0,1,0),nn)+vec3(1e-5));vec3 Bn=cross(nn,Tn);vec3 wn=normalize(Tn*bN.x*.8+Bn*bN.y*.8+nn*max(.2,bN.z));normal=normalize((viewMatrix*vec4(wn,0.)).xyz);`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=mix(.6,1.,bAO);if(kd!=1)reflectedLight.directDiffuse+=lampLight(vWp,normalize(vWn))*diffuseColor.rgb*.3183;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=bE;');
  };
  return mat;
}

type P = [number, number, number];
/** Merged-geometry builder with a transform stack so parts are authored in a building's local frame. */
export class Builder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; al: number[] = []; idx: number[] = [];
  /** triangles budget guard and LOD switch: parts check `lod` to skip fine detail */
  constructor(public lod = false, public ox = 0, public oy = 0, public oz = 0) {}
  private stack: THREE.Matrix4[] = []; m = new THREE.Matrix4(); private nm = new THREE.Matrix3();
  push(x = 0, y = 0, z = 0, rotY = 0, scale = 1) { this.stack.push(this.m.clone()); this.m.multiply(new THREE.Matrix4().makeTranslation(x, y, z)).multiply(new THREE.Matrix4().makeRotationY(rotY)).multiply(new THREE.Matrix4().makeScale(scale, scale, scale)); this.nm.getNormalMatrix(this.m); }
  pop() { this.m = this.stack.pop()!; this.nm.getNormalMatrix(this.m); }
  get tris() { return this.idx.length / 3; }
  private tv = new V(); private tn = new V();
  /** add a vertex (local coords -> builder space); returns its index */
  vert(p: P, n: P, u: number, v: number, mat: Mat, shade = 1): number {
    const t = this.tv.set(p[0], p[1], p[2]).applyMatrix4(this.m), q = this.tn.set(n[0], n[1], n[2]).applyMatrix3(this.nm).normalize();
    const i = this.pos.length / 3; this.pos.push(t.x - this.ox, t.y - this.oy, t.z - this.oz); this.nor.push(q.x, q.y, q.z); this.uv.push(u, v); this.col.push(mat.c[0] * shade, mat.c[1] * shade, mat.c[2] * shade); this.al.push(mat.l, mat.k); return i;
  }
  /** planar uv from the transformed normal, so textures stay upright and continuous across parts */
  private planar(p: P, n: V, mat: Mat): [number, number] {
    const w = this.tv.set(p[0], p[1], p[2]).applyMatrix4(this.m), s = mat.s;
    if (Math.abs(n.y) > .7) return [w.x / s, -w.z / s];
    const tx = n.z, tz = -n.x, l = Math.hypot(tx, tz) || 1; // cross(up, n)
    return [(w.x * tx + w.z * tz) / l / s, w.y / s];
  }
  /** flat convex polygon (fan). Winding CCW seen from the front. */
  face(pts: P[], mat: Mat, shade = 1) {
    const a = new V(...pts[0]), b = new V(...pts[1]), c = new V(...pts[2]), n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(); const nw = n.clone().applyMatrix3(this.nm).normalize();
    const ids = pts.map((p) => { const [u, v] = this.planar(p, nw, mat); return this.vert(p, [n.x, n.y, n.z], u, v, mat, shade); });
    for (let i = 1; i < pts.length - 1; i++) this.idx.push(ids[0], ids[i], ids[i + 1]);
  }
  quad(a: P, b: P, c: P, d: P, mat: Mat, shade = 1) { this.face([a, b, c, d], mat, shade); }
  /** polygon wound so that it faces the given direction, whatever order the points came in */
  faceN(pts: P[], nx: number, ny: number, nz: number, mat: Mat, shade = 1) {
    const a = new V(...pts[0]), b = new V(...pts[1]), c = new V(...pts[2]), n = b.sub(a).cross(c.sub(a)); this.face(n.x * nx + n.y * ny + n.z * nz >= 0 ? pts : pts.slice().reverse(), mat, shade);
  }
  /** axis-aligned box in the local frame, centre x/z, bottom y. Optional separate material for the top. */
  box(cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, mat: Mat, top?: Mat, rot = 0) {
    if (rot) this.push(cx, 0, cz, rot), cx = cz = 0;
    const x0 = cx - sx / 2, x1 = cx + sx / 2, z0 = cz - sz / 2, z1 = cz + sz / 2, y1 = y0 + sy;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], mat); this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], mat);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], mat); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], mat);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top ?? mat);
    if (rot) this.pop();
  }
  /** extruded polygon (CCW from above in x,z with +z south means clockwise on screen; the winding is fixed internally) */
  prism(ring: number[], y0: number, y1: number, mat: Mat, cap?: Mat | null) {
    const o = ringOut(ring); for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, ax = ring[i], az = ring[i + 1], bx = ring[j], bz = ring[j + 1], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < .01) continue; const nx = o * dz / L, nz = -o * dx / L; void nx; void nz; this.wall(ax, az, bx, bz, y0, y1, mat, o); }
    if (cap) this.cap([ring], y1, cap);
  }
  /** one wall quad between two ground points; o is the ring orientation from ringOut so the face looks outward */
  wall(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, mat: Mat, o: number) {
    if (o > 0) this.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], mat); else this.quad([bx, y0, bz], [ax, y0, az], [ax, y1, az], [bx, y1, bz], mat);
  }
  /** horizontal polygon (with holes) facing up, triangulated by earcut through three's ShapeUtils */
  cap(rings: number[][], y: number, mat: Mat, down = false) {
    const outer = rings[0], pts = (r: number[]) => { const a: THREE.Vector2[] = []; for (let i = 0; i < r.length; i += 2) a.push(new THREE.Vector2(r[i], r[i + 1])); return a; };
    const oc = pts(outer), hs = rings.slice(1).map(pts), tri = THREE.ShapeUtils.triangulateShape(oc, hs), all = oc.concat(...hs), n: P = [0, down ? -1 : 1, 0];
    const ids = all.map((p) => { const w = this.tv.set(p.x, y, p.y).applyMatrix4(this.m); return this.vert([p.x, y, p.y], n, w.x / mat.s, -w.z / mat.s, mat); });
    for (const t of tri) { // triangulateShape returns indices with unknown handedness; force upward facing
      const [a, b, c] = t, ax = all[a].x, az = all[a].y, bx = all[b].x, bz = all[b].y, cx = all[c].x, cz = all[c].y, cr = (bx - ax) * (cz - az) - (bz - az) * (cx - ax); // y-up face normal sign = -cr for x,z with +z toward viewer
      if ((cr < 0) !== down) this.idx.push(ids[a], ids[b], ids[c]); else this.idx.push(ids[a], ids[c], ids[b]);
    }
  }
  /** revolve a profile [r,y] (bottom to top) around the local y axis at (cx,cz), smooth normals; start/sweep in radians */
  lathe(cx: number, cz: number, prof: [number, number][], mat: Mat, seg = 24, a0 = 0, sweep = Math.PI * 2, shade = 1, wob?: (a: number, y: number) => number) {
    const rows: number[][] = [], ns: [number, number][] = [];
    for (let i = 0; i < prof.length; i++) { const p0 = prof[Math.max(0, i - 1)], p1 = prof[Math.min(prof.length - 1, i + 1)], dr = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dr, dy) || 1; ns.push([dy / l, -dr / l]); } // outward normal of the profile
    let vlen = 0;
    for (let i = 0; i < prof.length; i++) { if (i) vlen += Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]); const row: number[] = []; for (let j = 0; j <= seg; j++) { const a = a0 + sweep * j / seg, ca = Math.cos(a), sa = Math.sin(a), r = prof[i][0] * (wob ? wob(a, prof[i][1]) : 1); row.push(this.vert([cx + ca * r, prof[i][1], cz + sa * r], [ca * ns[i][0], ns[i][1], sa * ns[i][0]], (a * Math.max(r, .05)) / mat.s, vlen / mat.s, mat, shade)); } rows.push(row); }
    for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < seg; j++) { const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j + 1], d = rows[i + 1][j]; this.idx.push(a, c, b, a, d, c); }
  }
  /** tapered capsule from a to b (statuary limbs, torsos): radius r0 at a, r1 at b, rounded ends, smooth normals */
  limb(a: P, b: P, r0: number, r1: number, mat: Mat, seg = 8, shade = 1) {
    const A = new V(...a), Bv = new V(...b), ax = Bv.clone().sub(A), len = ax.length(); if (len < 1e-4) return; ax.divideScalar(len);
    const up = Math.abs(ax.y) > .95 ? new V(1, 0, 0) : new V(0, 1, 0), u = new V().crossVectors(ax, up).normalize(), w = new V().crossVectors(ax, u);
    // rows along the axis: cap start, body, cap end (hemispheres approximated by 3 rings)
    const rows: [number, number][] = [[-r0, 0], [-r0 * .7, r0 * .72], [-r0 * .3, r0 * .96], [0, r0], [len, r1], [len + r1 * .3, r1 * .96], [len + r1 * .7, r1 * .72], [len + r1, 0]]; const ids: number[][] = [];
    for (let i = 0; i < rows.length; i++) { const [t, r] = rows[i], row: number[] = []; const prevT = rows[Math.max(0, i - 1)], nextT = rows[Math.min(rows.length - 1, i + 1)], dr = nextT[1] - prevT[1], dt = nextT[0] - prevT[0], nl = Math.hypot(dr, dt) || 1; const nr = dt / nl, na = -dr / nl;
      for (let j = 0; j <= seg; j++) { const ang = (j / seg) * Math.PI * 2, c = Math.cos(ang), s2 = Math.sin(ang), rx = u.x * c + w.x * s2, ry = u.y * c + w.y * s2, rz = u.z * c + w.z * s2; row.push(this.vert([A.x + ax.x * t + rx * r, A.y + ax.y * t + ry * r, A.z + ax.z * t + rz * r], [rx * nr + ax.x * na, ry * nr + ax.y * na, rz * nr + ax.z * na], j / seg, t / mat.s, mat, shade)); } ids.push(row); }
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < seg; j++) { const p = ids[i][j], q = ids[i][j + 1], r = ids[i + 1][j + 1], s3 = ids[i + 1][j]; this.idx.push(p, r, q, p, s3, r); }
    // ring orientation depends on u x w; fix by checking the first triangle against its normal
    this.fixWinding(this.idx.length - (rows.length - 1) * seg * 6);
  }
  /** make triangles from index `from` agree with their vertex normals (used by procedural surfaces whose handedness varies) */
  fixWinding(from: number) {
    for (let i = from; i < this.idx.length; i += 3) { const a = this.idx[i], b = this.idx[i + 1], c = this.idx[i + 2], P = this.pos, N = this.nor; const e1 = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]], e2 = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]], n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (n[0] * (N[3 * a] + N[3 * b] + N[3 * c]) + n[1] * (N[3 * a + 1] + N[3 * b + 1] + N[3 * c + 1]) + n[2] * (N[3 * a + 2] + N[3 * b + 2] + N[3 * c + 2]) < 0) { this.idx[i + 1] = c; this.idx[i + 2] = b; } }
  }
  /** column with base, slightly swelling shaft and a capital. order: 'doric' | 'ionic' | 'corinthian' | 'tuscan' */
  column(x: number, z: number, y0: number, h: number, r: number, mat: Mat, order = 'ionic') {
    const seg = this.lod ? 8 : 20, bh = r * .55, ch = order === 'doric' || order === 'tuscan' ? r * .7 : r * 1.15, sh = h - bh - ch - r * .25;
    const prof: [number, number][] = [[r * 1.35, y0], [r * 1.35, y0 + bh * .35], [r * 1.18, y0 + bh * .55], [r * 1.12, y0 + bh], [r * 1.0, y0 + bh + .01]];
    const n = this.lod ? 2 : 5; for (let i = 1; i <= n; i++) { const t = i / n, sw = 1 + .035 * Math.sin(Math.PI * t * .9) - .16 * t * t * (order === 'doric' ? 1 : .8); prof.push([r * sw, y0 + bh + sh * t]); }
    const yt = y0 + bh + sh; prof.push([r * .86, yt + .02], [r * .95, yt + ch * .15]);
    if (order === 'doric' || order === 'tuscan') prof.push([r * 1.15, yt + ch * .45], [r * 1.35, yt + ch * .75]); else prof.push([r * 1.05, yt + ch * .4]);
    this.lathe(x, z, prof, mat, seg);
    const yc = y0 + h - r * .25; // abacus
    if (order === 'ionic' && !this.lod) { this.box(x, yt + ch * .35, z, r * 3.1, ch * .5, r * 2.4, mat); for (const s of [-1, 1]) this.lathe(x + s * r * 1.35, z, [[.001, yt + ch * .45], [r * .5, yt + ch * .45], [r * .5, yt + ch * .25], [.001, yt + ch * .25]], mat, 10, 0, Math.PI * 2); }
    if (order === 'corinthian' && !this.lod) this.lathe(x, z, [[r * 1.0, yt], [r * 1.25, yt + ch * .5], [r * 1.55, yt + ch * .95]], mat, seg);
    this.box(x, yc, z, r * 3.1, r * .25, r * 3.1, mat);
  }
  /** wall quad from a->b whose face looks along (nx,nz), with a sloped or flat top/bottom */
  oq(ax: number, az: number, bx: number, bz: number, nx: number, nz: number, a0: number, b0: number, a1: number, b1: number, mat: Mat, shade = 1) {
    if (nz * (bx - ax) - nx * (bz - az) > 0) this.quad([ax, a0, az], [bx, b0, bz], [bx, b1, bz], [ax, a1, az], mat, shade); else this.quad([bx, b0, bz], [ax, a0, az], [ax, a1, az], [bx, b1, bz], mat, shade);
  }
  /** flat wall a->b facing (nx,nz) with rectangular openings (s = centre along the wall, w width, y0..y1); returns the point at s */
  holedWall(ax: number, az: number, bx: number, bz: number, nx: number, nz: number, y0: number, y1: number, mat: Mat, ops: { s: number; w: number; y0: number; y1: number }[] = []) {
    const L = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L, dz = (bz - az) / L, cuts = new Set<number>([0, L]); for (const o of ops) { cuts.add(o.s - o.w / 2); cuts.add(o.s + o.w / 2); }
    const ss = [...cuts].filter((v) => v >= 0 && v <= L).sort((a, b) => a - b);
    for (let i = 0; i + 1 < ss.length; i++) { const s0 = ss[i], s1 = ss[i + 1], m = (s0 + s1) / 2, op = ops.filter((o) => Math.abs(o.s - m) < o.w / 2).sort((a, b) => a.y0 - b.y0); let ya = y0;
      for (const o of op) { if (o.y0 > ya) this.oq(ax + dx * s0, az + dz * s0, ax + dx * s1, az + dz * s1, nx, nz, ya, ya, o.y0, o.y0, mat); ya = o.y1; }
      if (y1 > ya) this.oq(ax + dx * s0, az + dz * s0, ax + dx * s1, az + dz * s1, nx, nz, ya, ya, y1, y1, mat); }
  }
  /** rectangular tower/drum shaft with evenly spaced arched or square windows on each face. per: openings per face, [w,h,yb]. */
  shaft(cx: number, cz: number, hx: number, hz: number, y0: number, y1: number, mat: Mat, o: { n?: number; w?: number; h?: number; yb?: number; arch?: 'round' | 'seg' | 'none'; trim?: Mat; glass?: Mat; faces?: string } = {}) {
    const faces: [number, number, number, number, number, number, string][] = [[cx - hx, cz - hz, cx + hx, cz - hz, 0, -1, 'N'], [cx + hx, cz - hz, cx + hx, cz + hz, 1, 0, 'E'], [cx + hx, cz + hz, cx - hx, cz + hz, 0, 1, 'S'], [cx - hx, cz + hz, cx - hx, cz - hz, -1, 0, 'W']];
    for (const [ax, az, bx, bz, nx, nz, nm] of faces) { const L = Math.hypot(bx - ax, bz - az), n = o.faces && !o.faces.includes(nm) ? 0 : (o.n ?? 0), ops: { s: number; w: number; y0: number; y1: number }[] = [];
      for (let i = 0; i < n; i++) ops.push({ s: (L * (i + .5)) / n, w: o.w ?? 1, y0: o.yb ?? 0, y1: (o.yb ?? 0) + (o.h ?? 2) });
      this.holedWall(ax, az, bx, bz, nx, nz, y0, y1, mat, this.lod ? [] : ops);
      if (!this.lod) for (const p of ops) { const dx = (bx - ax) / L, dz = (bz - az) / L; this.window(ax + dx * p.s, p.y0, az + dz * p.s, Math.atan2(nx, nz), p.w, p.y1 - p.y0, mat, { arch: o.arch ?? 'none', trim: o.trim, dark: o.glass, depth: .35 }); } }
  }
  /** sash window set into a wall. (x,z) is the base centre on the wall surface, n the outward normal angle (rotation about y). */
  window(x: number, y: number, z: number, ang: number, w: number, h: number, wallMat: Mat, o: { arch?: 'round' | 'seg' | 'none'; trim?: Mat; sill?: boolean; depth?: number; bars?: boolean; dark?: Mat } = {}) {
    const d = o.depth ?? .22, trim = o.trim ?? M.stone(), glass = o.dark ?? M.glass(), arch = o.arch ?? 'none';
    this.push(x, y, z, ang);
    // local frame: +z points out of the wall. Reveal sides, head and sill make the opening read as recessed.
    const hw = w / 2, ah = arch === 'none' ? 0 : arch === 'round' ? hw : hw * .45, hs = h - ah; // height of the straight part
    const g = -d; const dk = M.paint(0x3a3631);
    this.quad([-hw, 0, g], [hw, 0, g], [hw, hs, g], [-hw, hs, g], glass);
    this.quad([-hw, 0, 0], [-hw, 0, g], [-hw, hs, g], [-hw, hs, 0], wallMat, .6); this.quad([hw, 0, g], [hw, 0, 0], [hw, hs, 0], [hw, hs, g], wallMat, .6);
    if (arch === 'none') this.quad([-hw, hs, g], [hw, hs, g], [hw, hs, 0], [-hw, hs, 0], wallMat, .5);
    else { // arched head: glass fan, reveal soffit, and a stone ring around round arches
      const n = this.lod ? 4 : 10, f = (x: number) => arch === 'round' ? Math.sqrt(Math.max(0, hw * hw - x * x)) : ah * (1 - (x / hw) ** 2), arc: number[] = [];
      for (let i = 0; i <= n; i++) arc.push(-hw + 2 * hw * i / n);
      for (let i = 0; i < n; i++) { const x0 = arc[i], x1 = arc[i + 1], y0 = hs + f(x0), y1 = hs + f(x1);
        this.face([[x0, hs, g], [x1, hs, g], [x1, y1, g], [x0, y0, g]], glass); this.quad([x0, y0, g], [x1, y1, g], [x1, y1, 0], [x0, y0, 0], wallMat, .5);
        this.quad([x0, y0 + 0, 0], [x1, y1, 0], [x1, hs + ah, 0], [x0, hs + ah, 0], wallMat); // spandrel: wall between the arch and the rectangular opening
        if (!this.lod && arch === 'round') { const t = .2; this.quad([x0, y0, .03], [x1, y1, .03], [x1 * (1 + t / hw), hs + f(x1) * (1 + t / hw), .03], [x0 * (1 + t / hw), hs + f(x0) * (1 + t / hw), .03], trim); } }
    }
    if (o.bars !== false && !this.lod) { // sash: meeting rail, two vertical bars, glazing bars
      const bw = .04, pm = M.paint(0xeeeadd), zf = g + .015; this.quad([-hw, hs * .5 - bw, zf], [hw, hs * .5 - bw, zf], [hw, hs * .5 + bw, zf], [-hw, hs * .5 + bw, zf], pm);
      this.quad([-bw, 0, zf], [bw, 0, zf], [bw, hs, zf], [-bw, hs, zf], pm); for (const s of [-.5, .5]) this.quad([s * hw - bw, 0, zf], [s * hw + bw, 0, zf], [s * hw + bw, hs, zf], [s * hw - bw, hs, zf], pm);
      for (const f of [.25, .75]) this.quad([-hw, hs * f - bw * .6, zf], [hw, hs * f - bw * .6, zf], [hw, hs * f + bw * .6, zf], [-hw, hs * f + bw * .6, zf], pm);
    }
    void dk;
    if (o.sill !== false && !this.lod) this.box(0, -.12, .1, w + .5, .14, .34, trim); // stone sill
    if (arch === 'none' && !this.lod) this.box(0, h, .05, w + .45, .24, .3, trim); // lintel
    this.pop();
  }
  /** pyramid or hip roof on a rectangle (local frame), rotated by rot about its centre. ridgeLen < len gives a hip, == 0 a pyramid. */
  hip(cx: number, y: number, cz: number, len: number, wid: number, rise: number, ridge: number, mat: Mat, rot = 0, over = 0) {
    this.push(cx, y, cz, rot); const a = len / 2 + over, b = wid / 2 + over, r = ridge / 2;
    this.face([[-a, 0, b], [a, 0, b], [r, rise, 0], [-r, rise, 0]], mat); this.face([[a, 0, -b], [-a, 0, -b], [-r, rise, 0], [r, rise, 0]], mat);
    this.face([[a, 0, b], [a, 0, -b], [r, rise, 0]], mat); this.face([[-a, 0, -b], [-a, 0, b], [-r, rise, 0]], mat); this.pop();
  }
  /** gable roof, ridge along local x. Gable ends get a triangle in endMat. */
  gable(cx: number, y: number, cz: number, len: number, wid: number, rise: number, mat: Mat, endMat: Mat, rot = 0, over = 0) {
    this.push(cx, y, cz, rot); const a = len / 2, b = wid / 2 + over, ao = a + over * .3;
    this.face([[-ao, 0, b], [ao, 0, b], [ao, rise, 0], [-ao, rise, 0]], mat); this.face([[ao, 0, -b], [-ao, 0, -b], [-ao, rise, 0], [ao, rise, 0]], mat);
    const bb = wid / 2; this.face([[ao, 0, bb], [ao, 0, -bb], [ao, rise * bb / b, 0]], endMat); this.face([[-ao, 0, -bb], [-ao, 0, bb], [-ao, rise * bb / b, 0]], endMat); this.pop();
  }
  /** triangular pediment, local +z out of the building: recessed tympanum, raking cornice, sloped lead/stone top.
   *  (cx,y,cz) is the centre of the front plane at the entablature top. */
  pediment(cx: number, y: number, cz: number, w: number, rise: number, depth: number, stone: Mat, tymp: Mat, rot = 0) {
    this.push(cx, y, cz, rot); const hw = w / 2, t = .5, pr = .35; // t: rake band thickness (vertical), pr: projection forward
    this.faceN([[-hw, 0, -.3], [hw, 0, -.3], [0, rise, -.3]], 0, 0, 1, tymp);
    for (const s of [-1, 1]) {
      const sl = rise / hw, X = (x: number) => x, ye = (x: number) => rise - Math.abs(x) * sl; void X;
      this.faceN([[s * hw, 0, pr], [0, rise, pr], [0, rise + t, pr], [s * hw, t, pr]], 0, 0, 1, stone);            // rake front
      this.faceN([[s * hw, 0, pr], [0, rise, pr], [0, rise, -depth], [s * hw, 0, -depth]], 0, -1, 0, stone, .6);     // soffit
      this.faceN([[s * hw, t, pr], [0, rise + t, pr], [0, rise + t, -depth], [s * hw, t, -depth]], 0, 1, 0, stone);  // top of the rake (roof)
      this.faceN([[s * hw, 0, pr], [s * hw, t, pr], [s * hw, t, -depth], [s * hw, 0, -depth]], s, 0, 0, stone, .85); // end
      this.faceN([[s * hw, 0, -.3], [0, rise, -.3], [0, rise, pr], [s * hw, 0, pr]], 0, -1, 0, stone, .5); void ye;
    }
    this.faceN([[-hw, 0, pr], [hw, 0, pr], [hw, 0, -.3], [-hw, 0, -.3]], 0, -1, 0, stone, .6); // underside of the horizontal cornice
    this.box(0, -.35, .1, w + .6, .35, .7, stone); // entablature top moulding
    this.pop();
  }
  /** pre-meshed sculpture (tools/core_alma_mesh.py): i16 positions, i8 normals, sqrt-encoded u8 colours, u16 indices; kind 5 shader */
  *mesh(buf: ArrayBuffer): Generator<void> {
    const [nv, ni] = new Uint32Array(buf, 0, 2); let o = 8;
    const pos = new Int16Array(buf, o, nv * 3); o += nv * 6; const nor = new Int8Array(buf, o, nv * 3); o += nv * 3;
    const col = new Uint8Array(buf, o, nv * 3); o += nv * 3; if (o % 2) o++; const idx = new Uint16Array(buf, o, ni);
    const base = this.pos.length / 3, mat = M.statue();
    for (let i = 0; i < nv; i++) {
      if (i % 1500 === 1499) yield;
      const r = col[i * 3] / 255, g = col[i * 3 + 1] / 255, b = col[i * 3 + 2] / 255;
      this.vert([pos[i * 3] / 8192, pos[i * 3 + 1] / 8192, pos[i * 3 + 2] / 8192], [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]], 0, 0, mat, 1);
      const k = this.col.length - 3; this.col[k] = r * r; this.col[k + 1] = g * g; this.col[k + 2] = b * b;
    }
    for (let i = 0; i < ni; i++) this.idx.push(base + idx[i]);
  }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('aL', new THREE.Float32BufferAttribute(this.al, 2)); g.setIndex(this.idx.length > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1)); g.computeBoundingSphere(); return g;
  }
}

/** orientation of a ring in (x,z): +1 when walking the ring puts the exterior on the left in a y-up, +z-south frame (outward normal = (dz,-dx) rotated), -1 otherwise */
export function ringOut(r: number[]): number { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return a > 0 ? 1 : -1; }
export const ptIn = (r: number[], x: number, z: number) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
/** deterministic random for generated detail */
export const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
