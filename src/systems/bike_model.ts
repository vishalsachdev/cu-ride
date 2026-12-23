import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createRider, fetchRider, type Rider } from './rider5';

/**
 * Procedural city/gravel bike and rider. Bike space: metres, origin on the ground midway between the axles, forward is -z, +x is the rider's right.
 * Textures (CC0, ambientCG) live in public/models/bike; everything else is generated.
 */
type N3 = [number, number, number];
type V3 = THREE.Vector3;
const V3 = THREE.Vector3, UP = new V3(0, 1, 0), TAU = Math.PI * 2;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _one = new V3(1, 1, 1);

// ---------------------------------------------------------------- bike dimensions (700x38c city/gravel, medium frame)
export const GEO = {
  wheelR: 0.348, axleZ: 0.52, bb: [0.285, 0.09] as [number, number], crank: 0.17, stT: 0.55, stA: (73 * Math.PI) / 180,
  htTop: [0.80, -0.32] as [number, number], htLen: 0.15, htA: (71 * Math.PI) / 180, saddle: [0.935, 0.29] as [number, number], hip: [1.01, 0.26] as [number, number],
  thigh: 0.44, shin: 0.43, upperArm: 0.3, forearm: 0.27, ankleLocal: [0.10, 0.10] as [number, number], // ankle (y,z) above the pedal axle, in foot space
  pedalX: 0.112, chainring: 0.085, cog: 0.042,
};

// ---------------------------------------------------------------- geometry helpers
function cyl(a: N3, b: N3, r0: number, r1 = r0, seg = 10) {
  const A = new V3(...a), B = new V3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1);
  g.applyMatrix4(_m.compose(A.clone().add(B).multiplyScalar(0.5), _q.setFromUnitVectors(UP, d.normalize()), _one)); return g;
}
function ball(p: N3, r: number, sx = 1, sy = 1, sz = 1, w = 14, h = 10) { const g = new THREE.SphereGeometry(r, w, h); g.scale(sx, sy, sz); g.translate(...p); return g; }
function box(p: N3, s: N3, rot?: N3) { const g = new THREE.BoxGeometry(...s); if (rot) g.applyMatrix4(_m.makeRotationFromEuler(new THREE.Euler(...rot))); g.translate(...p); return g; }
const merged = (l: THREE.BufferGeometry[]) => { if (l.some((x) => !x.index)) l = l.map((x) => (x.index ? x.toNonIndexed() : x)); const g = mergeGeometries(l, false)!; l.forEach((x) => x.dispose()); return g; };
function colored(g: THREE.BufferGeometry, c: number) { const n = g.attributes.position.count, a = new Float32Array(n * 3), k = new THREE.Color(c); for (let i = 0; i < n; i++) { a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }

/** Elliptical sections swept along a path: torso, limbs, shoe, saddle. Ends are rounded. sec = [rx, rz] per path point. */
export function loft(path: N3[], sec: [number, number][], o: { seg?: number; cap?: number; ref?: N3; u?: number; v?: number } = {}) {
  const seg = o.seg ?? 16, cap = o.cap ?? 3, ref = new V3(...(o.ref ?? [0, 0, 1])), n = path.length, P = path.map((p) => new V3(...p));
  type R = { c: V3; s: V3; f: V3; rx: number; rz: number; k: number; t: number };
  const rings: R[] = [], T = P.map((_, i) => P[Math.min(n - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize());
  const mk = (i: number, c: V3, k: number, t: number): R => { const s = new V3().crossVectors(T[i], ref).normalize(), f = new V3().crossVectors(s, T[i]); return { c, s, f, rx: sec[i][0], rz: sec[i][1], k, t }; };
  const r0 = (sec[0][0] + sec[0][1]) / 2, r1 = (sec[n - 1][0] + sec[n - 1][1]) / 2;
  for (let j = cap; j >= 1; j--) { const a = (j / cap) * Math.PI / 2; rings.push(mk(0, P[0].clone().addScaledVector(T[0], -r0 * Math.sin(a)), Math.cos(a), -1)); }
  for (let i = 0; i < n; i++) rings.push(mk(i, P[i], 1, i));
  for (let j = 1; j <= cap; j++) { const a = (j / cap) * Math.PI / 2; rings.push(mk(n - 1, P[n - 1].clone().addScaledVector(T[n - 1], r1 * Math.sin(a)), Math.cos(a), 99)); }
  const pos: number[] = [], uv: number[] = [], idx: number[] = []; let acc = 0, prev = rings[0].c;
  const total = rings.reduce((s, r, i) => s + (i ? r.c.distanceTo(rings[i - 1].c) : 0), 0) || 1;
  rings.forEach((r, i) => { if (i) acc += r.c.distanceTo(prev); prev = r.c; for (let j = 0; j <= seg; j++) { const a = (j / seg) * TAU, ca = Math.cos(a) * r.rx * r.k, sa = Math.sin(a) * r.rz * r.k; pos.push(r.c.x + r.s.x * ca + r.f.x * sa, r.c.y + r.s.y * ca + r.f.y * sa, r.c.z + r.s.z * ca + r.f.z * sa); uv.push((j / seg) * (o.u ?? 2), (acc / total) * (o.v ?? 1.5)); } });
  const build = (flip: boolean) => { idx.length = 0; for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; if (flip) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1); } };
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const test = () => { g.setIndex(idx); g.computeVertexNormals(); const mid = (cap + (n >> 1)) * (seg + 1), p = g.attributes.position, nn = g.attributes.normal, c = rings[cap + (n >> 1)].c; return (p.getX(mid) - c.x) * nn.getX(mid) + (p.getY(mid) - c.y) * nn.getY(mid) + (p.getZ(mid) - c.z) * nn.getZ(mid) > 0; };
  build(false); if (!test()) { build(true); test(); }
  const nn = g.attributes.normal; // weld the seam normals so the shading has no crease
  for (let i = 0; i < rings.length; i++) { const a = i * (seg + 1), b = a + seg; const x = nn.getX(a) + nn.getX(b), y = nn.getY(a) + nn.getY(b), z = nn.getZ(a) + nn.getZ(b), l = Math.hypot(x, y, z) || 1; nn.setXYZ(a, x / l, y / l, z / l); nn.setXYZ(b, x / l, y / l, z / l); }
  return g;
}

// ---------------------------------------------------------------- textures
const base = new URL('models/bike/', document.baseURI).href, tl = new THREE.TextureLoader();
function fab(name: string, rep: [number, number], srgb = false) { const t = tl.load(base + name); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
/** Chevron tread heightfield -> tangent-space normal map. One tile = one knob pair; the tyre UV repeats it around the wheel. */
function treadNormal() {
  const W = 128, H = 128, h = new Float32Array(W * H), set = (x: number, y: number, v: number) => { x = ((x % W) + W) % W; if (y >= 0 && y < H) h[y * W + x] = Math.max(h[y * W + x], v); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = y / H, cx = Math.abs(v - 0.5) * 2; // 0 centre .. 1 edge
    if (cx < 0.22) { const k = ((x + 8) % 32) / 32; if (k > 0.25) set(x, y, 1); } // centre ribs with gaps
    else if (cx > 0.3 && cx < 0.82) { const sl = (v < 0.5 ? 1 : -1) * 0.9, k = (((x + y * sl) % 64) + 64) % 64 / 64; if (k < 0.55) set(x, y, 1); } // slanted shoulder knobs
  }
  const out = new Uint8Array(W * H * 4), at = (x: number, y: number) => h[Math.max(0, Math.min(H - 1, y)) * W + ((x + W) % W)];
  // blur once so the knob edges bevel instead of aliasing
  const b = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b[y * W + x] = (at(x, y) * 4 + at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) / 8; h.set(b);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const dx = at(x + 1, y) - at(x - 1, y), dy = at(x, y + 1) - at(x, y - 1), l = Math.hypot(dx * 2.2, dy * 2.2, 1), i = (y * W + x) * 4; out[i] = ((-dx * 2.2) / l * 0.5 + 0.5) * 255; out[i + 1] = ((dy * 2.2) / l * 0.5 + 0.5) * 255; out[i + 2] = (1 / l * 0.5 + 0.5) * 255; out[i + 3] = 255; }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
/** Chain: dark plates with bright pins and see-through gaps, tiled once per two links. */
const chainTex = () => canvasTex(64, 16, (g) => { g.clearRect(0, 0, 64, 16); g.fillStyle = '#2b2c2f'; g.fillRect(2, 2, 26, 12); g.fillRect(36, 2, 26, 12); g.fillStyle = '#8b8f94'; g.beginPath(); g.arc(8, 8, 3, 0, TAU); g.arc(54, 8, 3, 0, TAU); g.arc(30, 8, 3, 0, TAU); g.fill(); });
const helmetTex = () => canvasTex(512, 256, (g) => { g.fillStyle = '#f2f3f0'; g.fillRect(0, 0, 512, 256); g.fillStyle = '#17191c'; for (let i = 0; i < 8; i++) { const x = (i + 0.5) * 64; for (const [y, hh, w] of [[40, 70, 11], [110, 80, 14]]) { g.beginPath(); g.ellipse(x, y + hh / 2, w, hh / 2, 0, 0, TAU); g.fill(); } } g.fillStyle = '#d6532a'; g.fillRect(0, 214, 512, 10); });

// ---------------------------------------------------------------- materials
export function makeMats() {
  const std = (c: number, r: number, m = 0, extra: object = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...extra });
  const fabric = (c: number, tex: string, rep: [number, number], ns: number, sheen = 0.6) => new THREE.MeshPhysicalMaterial({ color: c, map: fab(tex + '_c.webp', rep, true), normalMap: fab(tex + '_n.webp', rep), normalScale: new THREE.Vector2(ns, ns), roughnessMap: fab(tex + '_r.webp', rep), roughness: 1, sheen, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x889099) });
  const rubberMap = (rep: [number, number]) => ({ map: fab('rubber_c.webp', rep, true), normalMap: fab('rubber_n.webp', rep), roughnessMap: fab('rubber_r.webp', rep) });
  const tread = treadNormal(); tread.repeat.set(1, 1);
  const chainMap = chainTex(), lens = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), tail = new THREE.MeshBasicMaterial({ color: 0xff2010, toneMapped: false });
  return {
    paint: new THREE.MeshPhysicalMaterial({ color: 0xcf4f1e, roughness: 0.4, metalness: 0.35, clearcoat: 0.9, clearcoatRoughness: 0.12 }),
    alu: std(0xcfd2d6, 0.3, 0.95), dark: std(0x17181b, 0.45, 0.65), plastic: std(0x121316, 0.55, 0.05), steel: std(0x6f757b, 0.5, 0.85),
    rubber: std(0x1d1e20, 0.9, 0, rubberMap([2, 1])), grip: std(0x1b1c1e, 0.95, 0, rubberMap([3, 1])), saddle: std(0x1a1614, 0.62, 0, { ...rubberMap([2, 2]) }),
    tyre: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, normalMap: tread, normalScale: new THREE.Vector2(1.3, 1.3) }),
    reflA: std(0xffa31a, 0.3, 0.1, { emissive: 0xff7a00, emissiveIntensity: 0.15 }), reflR: std(0xd01818, 0.25, 0.1, { emissive: 0xff0000, emissiveIntensity: 0.2 }), reflW: std(0xe6e8ea, 0.2, 0.2),
    chain: new THREE.MeshStandardMaterial({ map: chainMap, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.8 }), chainMap,
    bottle: new THREE.MeshPhysicalMaterial({ color: 0x3c90d8, roughness: 0.25, clearcoat: 0.6 }), bag: fabric(0xd8a01c, 'jacket', [2, 2], 0.9, 0.3),
    jacket: fabric(0x1f4152, 'jacket', [2.2, 1.6], 1.2), pants: fabric(0x383b42, 'pants', [2.5, 2.5], 1.0, 0.4),
    skin: new THREE.MeshPhysicalMaterial({ color: 0xb07a58, roughness: 0.62, sheen: 0.4, sheenColor: new THREE.Color(0xffb090), sheenRoughness: 0.5 }), hair: std(0x2a1d16, 0.8),
    helmet: new THREE.MeshPhysicalMaterial({ map: helmetTex(), roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.2 }), glasses: std(0x0d1014, 0.12, 0.2),
    glove: std(0x15171a, 0.85, 0, rubberMap([1, 1])), shoe: std(0x3a3f47, 0.8), sole: std(0xe9e6df, 0.7), reflective: std(0xdfe5e9, 0.35, 0.25, { emissive: 0xdfe5e9, emissiveIntensity: 0 }),
    lens, tail, util: utilMat(),
  };
}
export type Mats = ReturnType<typeof makeMats>;

/** One material for every plain painted/metal/plastic/rubber part: colour from vertex colours, roughness, metalness and glow from the vertex attribute rm (x, y, z).
 *  rm.z above 90 marks the two lamp lenses (100 head, 101 tail): they glow with the uniforms uLens and uTail, set by the night factor. Fewer draw calls than one material per look. */
function utilMat() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 }), u = { uLens: { value: new THREE.Color(0.5, 0.5, 0.5) }, uTail: { value: new THREE.Color(0.5, 0.05, 0.03) } };
  m.userData.u = u; m.customProgramCacheKey = () => 'bike_util';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 rm; varying vec3 vRM;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM = rm;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRM; uniform vec3 uLens; uniform vec3 uTail;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vRM.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vRM.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = diffuseColor.rgb * vRM.z; if (vRM.z > 90.0) { totalEmissiveRadiance = vRM.z > 100.5 ? uTail : uLens; diffuseColor.rgb = vec3(0.0); roughnessFactor = 1.0; metalnessFactor = 0.0; }');
  };
  return m;
}

// ---------------------------------------------------------------- wheel
function tyreGeometry() {
  // lathe-like sweep of a flattened-round section around the axle; sidewall is tan, tread black (vertex colours)
  const R = GEO.wheelR, w = 0.019, rc = R - w, around = 120, prof = 24, pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], tan = new THREE.Color(0x9b8260), blk = new THREE.Color(0x1b1c1e);
  for (let i = 0; i <= around; i++) { const a = (i / around) * TAU, ca = Math.cos(a), sa = Math.sin(a); for (let j = 0; j <= prof; j++) { const t = (j / prof) * TAU, ct = Math.cos(t), st = Math.sin(t), ex = Math.sign(ct) * Math.pow(Math.abs(ct), 0.75), er = Math.sign(st) * Math.pow(Math.abs(st), 0.62); const x = ex * w, r = rc + er * w * 0.97; pos.push(x, sa * r, ca * r); uv.push(i / around * 66, (Math.atan2(st, ct) / TAU + 1) % 1); const side = Math.abs(ct) > 0.78 || st < -0.35; const c = side ? tan : blk; col.push(c.r, c.g, c.b); } }
  for (let i = 0; i < around; i++) for (let j = 0; j < prof; j++) { const a = i * (prof + 1) + j, b = a + prof + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal; if (n.getY(0) * p.getY(0) + n.getZ(0) * p.getZ(0) < -1e-6 && p.getZ(0) > 0) { /* wound inward */ }
  // outward check at the tread crown of ring 0
  const j = Math.round(prof / 4), v = j, c0 = rc * 0 + 0; void c0; if (n.getZ(v) * p.getZ(v) < 0) { for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  return g;
}
function wheelParts(disc: boolean) {
  const R = GEO.wheelR, rimO = 0.311, rimI = 0.285, parts: THREE.BufferGeometry[] = [];
  // rim: box section lathe around the axle (axis x)
  const prof = [new THREE.Vector2(rimI, -0.012), new THREE.Vector2(rimO - 0.004, -0.0125), new THREE.Vector2(rimO, -0.009), new THREE.Vector2(rimO, 0.009), new THREE.Vector2(rimO - 0.004, 0.0125), new THREE.Vector2(rimI, 0.012), new THREE.Vector2(rimI + 0.002, 0.004), new THREE.Vector2(rimI + 0.002, -0.004), new THREE.Vector2(rimI, -0.012)];
  const rim = new THREE.LatheGeometry(prof, 72); rim.rotateZ(Math.PI / 2); parts.push(rim);
  const hub = cyl([-0.05, 0, 0], [0.05, 0, 0], 0.016, 0.016, 14); parts.push(hub); for (const s of [-1, 1]) { const f = new THREE.CylinderGeometry(0.036, 0.036, 0.004, 24); f.rotateZ(Math.PI / 2); f.translate(s * 0.034, 0, 0); parts.push(f); }
  // 32 spokes, crossed: each spoke leaves the hub flange and meets the rim at an offset angle
  for (let i = 0; i < 32; i++) { const s = i & 1 ? 1 : -1, a0 = (i / 32) * TAU, a1 = a0 + s * 0.52 * (i & 2 ? 1 : -1) * 0.5 + (s * 0.12), x0 = s * 0.034; parts.push(cyl([x0, Math.sin(a0) * 0.034, Math.cos(a0) * 0.034], [s * 0.0015, Math.sin(a1) * (rimI + 0.003), Math.cos(a1) * (rimI + 0.003)], 0.0009, 0.0009, 3)); }
  
  void R; return merged(parts);
}

// ---------------------------------------------------------------- the rig
export interface Pose { steer: number; lean: number; crank: number; wheel: number; effort: number; brake: number; sprint: number; footDown: number; look: number; t: number; vib: number; speed: number;
  /** smoothed acceleration m/s2; spring travel of the body, m; crash reaction forward and to the right (about 1 = hard hit); roll of the bike under a standing rider, rad */ surge?: number; bob?: number; lurch?: number; lurchS?: number; rock?: number; /** 0..1 wet ground */ wet?: number;
  /** turn of the rear wheel when it is locked, going up or down in a hop (1..-1), phase of the foot pushing back, side of the bend (1 right), first-person view */ wheelR?: number; air?: number; walk?: number; corner?: number; first?: boolean }
export interface Rig {
  root: THREE.Group; body: THREE.Group; eyeFP: THREE.Vector3; headLight: THREE.SpotLight; lightTarget: THREE.Object3D;
  warm?: (o: THREE.Object3D) => Promise<void>; pose(p: Pose, night: number): void; setFirstPerson(on: boolean): void; /** the chase lens stands inside the rider: hide all of the person, never half of it */ hideRider(on: boolean): void; dispose(): void; bell(): void;
}
export function buildRig(): Rig {
  const M = makeMats(), root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const Y = GEO.wheelR, Z = GEO.axleZ, [bby, bbz] = GEO.bb, mesh = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D = body, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; to.add(o); return o; };
  const disposables: { dispose(): void }[] = [];
  // static parts sharing a parent and material are merged into one mesh when the rig is finished (fewer draw calls)
  const batch = new Map<string, { to: THREE.Object3D; m: THREE.Material; gs: THREE.BufferGeometry[]; shadow: boolean }>();
  const asUtil = (g: THREE.BufferGeometry, m: THREE.Material): THREE.Material => {
    let c: THREE.Color, r = 0.5, me = 0.2, em = 0;
    if (m === M.lens || m === M.tail) { c = new THREE.Color(0); r = 1; me = 0; em = m === M.lens ? 100 : 101; }
    else if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial && !(m as any).isMeshPhysicalMaterial && (m as any).vertexColors !== true && !(m as any).map && m !== M.chain) { const sm = m as THREE.MeshStandardMaterial; c = sm.color; r = sm.roughness; me = sm.metalness; em = sm.emissive.getHex() ? sm.emissiveIntensity * 0.6 : 0; }
    else if ((m as any).isMeshPhysicalMaterial && m === M.bottle) { c = (m as THREE.MeshPhysicalMaterial).color; r = 0.22; me = 0; }
    else if (m === M.saddle || m === M.grip || m === M.rubber) { c = (m as THREE.MeshStandardMaterial).color; r = (m as THREE.MeshStandardMaterial).roughness; me = 0; }
    else return m;
    const n = g.attributes.position.count, col = new Float32Array(n * 3), rm = new Float32Array(n * 3); for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; rm[i * 3] = r; rm[i * 3 + 1] = me; rm[i * 3 + 2] = em; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('rm', new THREE.BufferAttribute(rm, 3)); return M.util;
  };
  const bat = (g: THREE.BufferGeometry, m0: THREE.Material, to: THREE.Object3D = body, shadow = true) => { const m = asUtil(g = g.clone(), m0); if (m !== m0 && !m0.userData.casts) shadow = false; const k = to.uuid + m.uuid + shadow; let b = batch.get(k); if (!b) batch.set(k, (b = { to, m, gs: [], shadow })); b.gs.push(g); };

  // ---- frame (merged, one draw call)
  const stTop: [number, number] = [bby + GEO.stT * Math.sin(GEO.stA), bbz + GEO.stT * Math.cos(GEO.stA)];
  const ux = Math.sin(GEO.htA), uz = Math.cos(GEO.htA), htTop = GEO.htTop, htBot: [number, number] = [htTop[0] - GEO.htLen * ux, htTop[1] - GEO.htLen * uz];
  const P = (yz: [number, number], x = 0): N3 => [x, yz[0], yz[1]];
  const fr: THREE.BufferGeometry[] = [];
  fr.push(cyl(P(GEO.bb), P(stTop), 0.0165, 0.0155, 12)); // seat tube
  fr.push(cyl(P([stTop[0] - 0.012, stTop[1] - 0.004]), P([htTop[0] - 0.012, htTop[1] + 0.012]), 0.0145, 0.0165, 12)); // top tube
  fr.push(cyl(P(GEO.bb), P([htBot[0] + 0.012, htBot[1] + 0.006]), 0.0215, 0.0195, 12)); // down tube
  fr.push(cyl(P(htBot), P(htTop), 0.0235, 0.0235, 14)); // head tube
  for (const s of [-1, 1]) {
    fr.push(cyl([s * 0.028, bby, bbz], [s * 0.066, Y, Z], 0.0105, 0.0075, 8)); // chainstay
    fr.push(cyl([s * 0.014, stTop[0] - 0.045, stTop[1] - 0.005], [s * 0.066, Y + 0.004, Z], 0.0075, 0.0065, 8)); // seatstay
    fr.push(ball([s * 0.067, Y, Z], 0.016, 0.4, 1.3, 1.3, 10, 8)); // dropout
  }
  fr.push(cyl([0.0, bby, bbz], [0.0, bby, bbz], 0.0, 0.0, 3)); fr.pop();
  fr.push(box([0, bby, bbz], [0.07, 0.04, 0.045])); // BB shell
  fr.push(ball(P(stTop), 0.019)); fr.push(ball([0, htTop[0] - 0.012, htTop[1] + 0.012], 0.02)); // lugs/welds
  for (const s of [-1, 1]) { fr.push(cyl([s * 0.054, 0.64, -0.425], [s * 0.054, 0.64, -0.425], 0, 0, 3)); fr.pop(); }
  bat(merged(fr), M.paint);

  // seatpost, clamp, saddle
  const sp = new THREE.CylinderGeometry(0.0145, 0.0145, 0.16, 12); sp.translate(0, 0.08, 0); const post = merged([sp, ball([0, 0, 0], 0.001)]); void post;
  bat(merged([cyl(P(stTop), P([GEO.saddle[0] - 0.035, GEO.saddle[1] + 0.003]), 0.0145, 0.0145, 12), cyl([-0.03, GEO.saddle[0] - 0.025, GEO.saddle[1] + 0.0], [0.03, GEO.saddle[0] - 0.025, GEO.saddle[1] + 0.0], 0.0055, 0.0055, 6), cyl(P(stTop), P([stTop[0] + 0.012, stTop[1]]), 0.021, 0.021, 12)]), M.dark, body, false);
  const sz = GEO.saddle[1] - 0.118; bat(loft([[0, GEO.saddle[0] + 0.0, sz - 0.075], [0, GEO.saddle[0] + 0.002, sz - 0.03], [0, GEO.saddle[0] + 0.012, sz + 0.03], [0, GEO.saddle[0] + 0.014, sz + 0.07]], [[0.018, 0.016], [0.034, 0.02], [0.067, 0.027], [0.07, 0.028]], { ref: [0, 1, 0], cap: 4, seg: 14 }), M.saddle);
  // rear rack, tail light, reflector
  const rack: THREE.BufferGeometry[] = [], ry = 0.66; for (const s of [-1, 1]) { rack.push(cyl([s * 0.066, Y, Z], [s * 0.062, ry, Z - 0.16], 0.0045, 0.0045, 6), cyl([s * 0.062, ry, Z - 0.16], [s * 0.062, ry, Z + 0.16], 0.0045, 0.0045, 6), cyl([s * 0.014, stTop[0] - 0.045, stTop[1] + 0.02], [s * 0.062, ry, Z - 0.16], 0.0045, 0.0045, 6)); }
  rack.push(box([0, ry + 0.004, Z + 0.0], [0.13, 0.006, 0.3]), cyl([-0.062, ry, Z + 0.16], [0.062, ry, Z + 0.16], 0.0045, 0.0045, 6)); bat(merged(rack), M.dark, body, false);
  bat(new THREE.BoxGeometry(0.05, 0.03, 0.02).translate(0, ry - 0.025, Z + 0.175), M.tail, body, false);
  bat(new THREE.BoxGeometry(0.06, 0.05, 0.008).translate(0, ry - 0.075, Z + 0.172), M.reflR, body, false);
  // bottle + cage on the down tube
  const bt = new V3(0, bby + 0.19, bbz - 0.13), bq = new THREE.Quaternion().setFromUnitVectors(UP, new V3(0, htBot[0] - bby, htBot[1] - bbz).normalize());
  const bottle = merged([new THREE.CylinderGeometry(0.036, 0.036, 0.18, 16), (() => { const g = new THREE.CylinderGeometry(0.014, 0.032, 0.03, 16); g.translate(0, 0.105, 0); return g; })(), (() => { const g = new THREE.CylinderGeometry(0.013, 0.013, 0.02, 12); g.translate(0, 0.13, 0); return g; })()]);
  const bm = new THREE.Object3D(); bm.position.copy(bt).add(new V3(0, 0.0, 0).applyQuaternion(bq)); bm.quaternion.copy(bq); bm.position.add(new V3(0, 0.035, -0.03).applyQuaternion(bq)); bm.updateMatrix(); bat(bottle.applyMatrix4(bm.matrix), M.bottle);
  const cageG = merged([...[0, 0.05, 0.09].map((h) => { const t = new THREE.TorusGeometry(0.041, 0.0025, 5, 20); t.rotateX(Math.PI / 2); t.translate(0, h - 0.0, 0); return t; }), cyl([0.041, -0.02, 0], [0.041, 0.11, 0], 0.0025, 0.0025, 4), cyl([-0.041, -0.02, 0], [-0.041, 0.11, 0], 0.0025, 0.0025, 4)]), cage = new THREE.Object3D(); cage.position.copy(bm.position).add(new V3(0, -0.04, 0).applyQuaternion(bq)); cage.quaternion.copy(bq); cage.updateMatrix(); bat(cageG.applyMatrix4(cage.matrix), M.dark);

  // ---- wheels
  const tyreG = tyreGeometry(), rimG = wheelParts(true), mkWheel = (z: number, parent: THREE.Object3D, y = Y) => {
    const g = new THREE.Group(); g.position.set(0, y, z); parent.add(g); mesh(tyreG, M.tyre, g); bat(rimG, M.alu, g, false);
    // spoke reflector, valve, hub cap: small coloured bits
    const small = merged([box([0.003, 0.26, 0.0], [0.012, 0.03, 0.01]), box([-0.003, -0.26, 0.0], [0.012, 0.03, 0.01]), cyl([0, 0.3, 0.0], [0, 0.3, 0], 0, 0)]); bat(small, M.reflA, g, false); return g;
  };
  const rearW = mkWheel(Z, body);
  // cassette (rotates with the rear wheel)
  const cas: THREE.BufferGeometry[] = []; for (let i = 0; i < 9; i++) { const r = 0.017 + i * 0.0035; const c = new THREE.CylinderGeometry(r, r, 0.0025, 20); c.rotateZ(Math.PI / 2); c.translate(0.047 - i * 0.0045, 0, 0); cas.push(c); } bat(merged(cas), M.steel, rearW, false);
  // brake rotors are separate so they can be darker than the rims
  const rotor = (() => { const d = new THREE.RingGeometry(0.048, 0.078, 48, 1); d.rotateY(Math.PI / 2); d.translate(-0.034, 0, 0); const d2 = d.clone(); d2.scale(-1, 1, 1); return merged([d, d2]); })();
  bat(rotor, M.steel, rearW, false);

  // ---- steering: head frame (tilted to the head-tube axis) holds the steer group
  const phi = Math.atan2(uz, ux), headFrame = new THREE.Group(); headFrame.position.set(0, htBot[0], htBot[1]); headFrame.rotation.x = phi; body.add(headFrame);
  const steer = new THREE.Group(); headFrame.add(steer);
  const toH = (y: number, z: number, x = 0): N3 => { const dy = y - htBot[0], dz = z - htBot[1]; return [x, dy * Math.cos(phi) + dz * Math.sin(phi), -dy * Math.sin(phi) + dz * Math.cos(phi)]; };
  const FA = toH(Y, -Z); // front axle in steer-local space
  const crownY = -0.035, fk: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) fk.push(cyl([s * 0.05, crownY, -0.006], [s * 0.05, FA[1], FA[2]], 0.0125, 0.008, 10));
  fk.push(cyl([-0.055, crownY, -0.006], [0.055, crownY, -0.006], 0.014, 0.014, 10), cyl([0, crownY, -0.006], [0, 0.22, 0], 0.0115, 0.0115, 10), ball([0, 0.225, 0], 0.014), cyl([0, 0.17, 0], [0, 0.205, 0], 0.0175, 0.0175, 10)); // crown, steerer, cap, spacers
  bat(merged(fk), M.paint, steer);
  const sx = 0.0, bar0: N3 = [0, 0.285, -0.131]; // bar centre in steer space
  bat(merged([cyl([0, 0.2, 0], [0, 0.285, -0.125], 0.0145, 0.0145, 12), cyl([-0.021, 0.285, -0.131], [0.021, 0.285, -0.131], 0.0175, 0.0175, 14), cyl([0, 0.185, 0], [0, 0.214, 0], 0.0185, 0.0185, 14)]), M.dark, steer, false);
  // flat bar with 9 deg backsweep and a slight upsweep
  const bar: THREE.BufferGeometry[] = [], grips: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) { bar.push(cyl([s * 0.0, bar0[1], bar0[2]], [s * 0.15, bar0[1], bar0[2]], 0.0112, 0.0112, 10), cyl([s * 0.15, bar0[1], bar0[2]], [s * 0.315, bar0[1] + 0.012, bar0[2] + 0.052], 0.0112, 0.0112, 10)); grips.push(cyl([s * 0.19, bar0[1] + 0.003, bar0[2] + 0.0208], [s * 0.305, bar0[1] + 0.011, bar0[2] + 0.0475], 0.0165, 0.0165, 14)); grips.push(cyl([s * 0.305, bar0[1] + 0.011, bar0[2] + 0.0475], [s * 0.315, bar0[1] + 0.012, bar0[2] + 0.052], 0.019, 0.019, 14)); }
  bat(merged(bar), M.alu, steer); bat(merged(grips), M.grip, steer);
  // brake levers, bell, light, cables
  const lev: THREE.BufferGeometry[] = [], levers: THREE.Group[] = []; for (const s of [-1, 1]) {
    lev.push(cyl([s * 0.146, bar0[1], bar0[2]], [s * 0.17, bar0[1] + 0.0015, bar0[2] + 0.0075], 0.0165, 0.0165, 14), loft([[s * 0.158, bar0[1] - 0.006, bar0[2] - 0.012], [s * 0.162, bar0[1] - 0.012, bar0[2] - 0.034]], [[0.012, 0.009], [0.009, 0.007]], { seg: 10, cap: 3, ref: [0, 1, 0] }));
    // blade: from the hinge outward in front of the grip, two fingers long, the tip turned a little forward
    const g = new THREE.Group(); g.position.set(s * 0.162, bar0[1] - 0.013, bar0[2] - 0.036); steer.add(g); levers.push(g);
    bat(loft([[0, 0, 0], [s * 0.028, -0.004, -0.008], [s * 0.06, -0.007, 0.002], [s * 0.095, -0.008, 0.016], [s * 0.112, -0.008, 0.017]], [[0.006, 0.005], [0.0055, 0.004], [0.006, 0.0035], [0.0065, 0.0035], [0.006, 0.004]], { seg: 10, cap: 3, ref: [0, 1, 0] }), M.alu, g, false);
  }
  bat(merged(lev), M.dark, steer, false);
  const bell = mesh(merged([ball([0, 0.012, 0], 0.025, 1, 0.62, 1, 18, 10), cyl([0, 0, 0], [0, 0.006, 0], 0.012, 0.012, 8)]), M.alu, steer); bell.position.set(-0.075, bar0[1] + 0.012, bar0[2] + 0.002);
  bat(new THREE.CylinderGeometry(0.019, 0.019, 0.06, 16).rotateX(Math.PI / 2).translate(0.09, bar0[1] + 0.034, bar0[2] - 0.034), M.plastic, steer);
  bat(new THREE.CircleGeometry(0.0155, 16).rotateY(Math.PI).translate(0.09, bar0[1] + 0.034, bar0[2] - 0.0655), M.lens, steer, false);
  bat(new THREE.BoxGeometry(0.04, 0.02, 0.006).translate(-0.045, bar0[1] - 0.022, bar0[2] - 0.02), M.reflW, steer, false);
  const cab = (pts: N3[], r = 0.0014) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new V3(...p))), 24, r, 5); // cable housing
  bat(merged([cab([[-0.158, bar0[1] - 0.006, bar0[2] - 0.03], [-0.13, 0.31, -0.19], [-0.1, 0.32, -0.16], [-0.045, 0.18, -0.028]]), cab([[0.158, bar0[1] - 0.006, bar0[2] - 0.03], [0.13, 0.31, -0.19], [0.1, 0.34, -0.17], [0.05, 0.12, -0.05], [0.052, -0.1, -0.06], [0.056, FA[1] + 0.09, FA[2] - 0.02]])]), M.plastic, steer, false);
  // front wheel on the fork
  const frontW = mkWheel(0, steer, 0); frontW.position.set(0, FA[1], FA[2]); frontW.parent!.updateMatrix();
  // counter-rotate the wheel so its axle stays in the world plane: wheel spins about its own x axis, which is already the steer-frame x axis
  bat(cyl([-0.056, 0, 0], [0.056, 0, 0], 0.007, 0.007, 8), M.steel, frontW, false); bat(rotor.clone(), M.steel, frontW, false);
  // down-tube cables and rear derailleur
  const cabs: THREE.BufferGeometry[] = [cab([[0.0, htBot[0] - 0.02, htBot[1] + 0.03], [0.012, 0.45, -0.2], [0.014, 0.33, 0.0], [0.03, bby + 0.02, bbz + 0.2], [0.03, Y + 0.02, Z - 0.06]], 0.0013), cab([[-0.0, htBot[0] - 0.03, htBot[1] + 0.03], [-0.012, 0.43, -0.2], [-0.014, 0.3, 0.0], [-0.034, bby + 0.03, bbz + 0.2], [-0.05, Y + 0.0, Z - 0.02]], 0.0013)];
  bat(merged(cabs), M.plastic, body, false);
  const der: THREE.BufferGeometry[] = [box([0.045, Y - 0.03, Z + 0.018], [0.014, 0.06, 0.02]), cyl([0.05, Y - 0.04, Z - 0.0], [0.05, Y - 0.1, Z - 0.03], 0.007, 0.006, 6), cyl([0.045, Y - 0.1, Z - 0.03], [0.045, Y - 0.145, Z - 0.075], 0.005, 0.005, 6)];
  for (const [yy, zz] of [[Y - 0.105, Z - 0.03], [Y - 0.15, Z - 0.075]]) { const j = new THREE.CylinderGeometry(0.0125, 0.0125, 0.006, 14); j.rotateZ(Math.PI / 2); j.translate(0.047, yy, zz); der.push(j); }
  bat(merged(der), M.dark, body, false);
  // disc brake callipers
  bat(box([-0.05, Y + 0.075, Z - 0.002], [0.016, 0.04, 0.03]), M.dark, body, false); bat(box([-0.05, FA[1] + 0.07, FA[2] + 0.015], [0.016, 0.04, 0.03]), M.dark, steer, false);

  // ---- drivetrain
  const crank = new THREE.Group(); crank.position.set(0, bby, bbz); body.add(crank);
  const teeth = 42, rr = GEO.chainring, ringShape = new THREE.Shape(); for (let i = 0; i < teeth * 2; i++) { const a = (i / (teeth * 2)) * TAU, r = i & 1 ? rr - 0.003 : rr + 0.002; ringShape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  const hole = new THREE.Path(); hole.absarc(0, 0, 0.072, 0, TAU, true); ringShape.holes.push(hole);
  const ring = new THREE.ExtrudeGeometry(ringShape, { depth: 0.003, bevelEnabled: false }); ring.rotateY(Math.PI / 2); ring.translate(0.036, 0, 0);
  const spider: THREE.BufferGeometry[] = []; for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; spider.push(cyl([0.036, 0, 0], [0.036, Math.sin(a) * 0.075, Math.cos(a) * 0.075], 0.006, 0.0045, 5)); }
  bat(merged([ring, ...spider]), M.dark, crank);
  const crankArms: THREE.BufferGeometry[] = [cyl([-0.04, 0, 0], [0.04, 0, 0], 0.014, 0.014, 12)]; for (const s of [-1, 1]) { const y = s > 0 ? -GEO.crank : GEO.crank; crankArms.push(cyl([s * 0.056, 0, 0], [s * 0.056, y, 0], 0.013, 0.009, 8), cyl([s * 0.056, y, 0], [s * 0.11, y, 0], 0.0055, 0.0055, 6)); }
  bat(merged(crankArms), M.alu, crank);
  const pedals: THREE.Group[] = []; for (const s of [1, -1]) { const g = new THREE.Group(); g.position.set(0, s > 0 ? -GEO.crank : GEO.crank, 0); crank.add(g); const pb = merged([box([s * GEO.pedalX, 0, 0], [0.1, 0.014, 0.1]), cyl([s * 0.06, 0, 0], [s * GEO.pedalX + s * 0.05, 0, 0], 0.006, 0.006, 6), ...[[-0.035, -0.035], [0.035, -0.035], [-0.035, 0.035], [0.035, 0.035]].map(([a, b]) => cyl([s * GEO.pedalX + a, 0.006, b], [s * GEO.pedalX + a, 0.012, b], 0.0012, 0.0012, 4))]); const rfG = new THREE.BoxGeometry(0.008, 0.012, 0.03).translate(s * (GEO.pedalX + 0.05), 0, 0); asUtil(pb, M.dark); asUtil(rfG, M.reflA); bat(merged([pb, rfG]), M.util, g, false); pedals.push(g); }
  // chain: textured band around chainring, cog and the lower run
  const cx = 0.043, c1 = [bby, bbz], c2 = [Y, Z], cp: [number, number][] = [], r1 = rr - 0.002, r2 = GEO.cog;
  { const dy = c2[0] - c1[0], dz = c2[1] - c1[1], d = Math.hypot(dy, dz), ang = Math.atan2(dy, dz), gam = Math.acos((r1 - r2) / d);
    // angles run from +z toward +y; tangent normals sit at ang +- gam. Wrap the far side of each circle, joined by straight runs.
    const arc = (cy: number, cz: number, r: number, a0: number, a1: number, n: number) => { for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; cp.push([cy + Math.sin(a) * r, cz + Math.cos(a) * r]); } };
    arc(c1[0], c1[1], r1, ang + gam, ang - gam + TAU, 22); arc(c2[0], c2[1], r2, ang - gam, ang + gam, 10); }
  const cpath = cp.map((p) => new V3(cx, p[0], p[1])), curve = new THREE.CatmullRomCurve3(cpath, true, 'catmullrom', 0.2), chainPts = curve.getSpacedPoints(160), chainLen = curve.getLength();
  { const pos: number[] = [], uvs: number[] = [], ind: number[] = []; for (let i = 0; i < chainPts.length; i++) { const p = chainPts[i], q = chainPts[(i + 1) % chainPts.length], t = q.clone().sub(p).normalize(), n = new V3(1, 0, 0), s = new V3().crossVectors(t, n).normalize(); const w = 0.0045; for (const e of [-1, 1]) pos.push(p.x, p.y + s.y * w * e, p.z + s.z * w * e), uvs.push((i / (chainPts.length - 1)) * chainLen / 0.0254, e > 0 ? 1 : 0); if (i < chainPts.length - 1) { const a = i * 2; ind.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(ind); g.computeVertexNormals(); const cm = mesh(g, M.chain, body, false); cm.frustumCulled = false; }
  // chain loop scroll per radian of crank
  const chainPerRad = rr / 0.0254;

  const hipsL = new V3(), tmp = new V3(), tmp2 = new V3();
  // The previous procedural rider is kept only as the fallback when the rider files cannot be loaded.
  function makeSimple() {
  const rider = new THREE.Group(); body.add(rider);
  // torso group: origin at the hip joint, local +y runs up the spine
  const torso = new THREE.Group(); rider.add(torso);
  const jmesh = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D) => { bat(g, m, to); };
  jmesh(loft([[0, -0.06, 0], [0, 0.07, 0.005], [0, 0.21, 0.0], [0, 0.33, -0.015], [0, 0.44, -0.02], [0, 0.52, 0.0], [0, 0.585, 0.01]], [[0.172, 0.126], [0.186, 0.136], [0.164, 0.12], [0.176, 0.128], [0.19, 0.136], [0.17, 0.112], [0.09, 0.08]], { seg: 28, cap: 4, u: 2, v: 1.6 }), M.jacket, torso);
  // hem band and collar so the jacket has an edge, plus a front zip and reflective back strip
  const hem = new THREE.TorusGeometry(0.17, 0.007, 6, 28); hem.rotateX(Math.PI / 2); hem.scale(1.07, 1, 0.8); hem.translate(0, -0.05, 0); jmesh(hem, M.jacket, torso);
  const col = new THREE.TorusGeometry(0.075, 0.017, 8, 20); col.rotateX(Math.PI / 2); col.translate(0, 0.575, 0.01); jmesh(col, M.jacket, torso);
  jmesh(box([0, 0.3, -0.142], [0.012, 0.52, 0.004], [0.0, 0, 0]), M.dark, torso);
  const strip = new THREE.TorusGeometry(0.19, 0.01, 5, 24, Math.PI * 0.55); strip.rotateX(Math.PI / 2); strip.rotateY(Math.PI * 0.0); strip.scale(1, 1, 0.78); strip.rotateY(Math.PI * 0.72); strip.translate(0, 0.2, 0.0); jmesh(strip, M.reflective, torso);
  // trousers pelvis (shows below the jacket hem)
  const pelv = jmesh(loft([[0, -0.1, 0.0], [0, -0.02, 0.0], [0, 0.07, 0.0]], [[0.145, 0.11], [0.163, 0.118], [0.16, 0.115]], { seg: 22, cap: 4 }), M.pants, torso);
  void pelv;
  // backpack
  const pack = jmesh(loft([[0, 0.08, 0.17], [0, 0.26, 0.175], [0, 0.44, 0.16]], [[0.115, 0.06], [0.135, 0.075], [0.105, 0.055]], { seg: 20, cap: 4, ref: [0, 0, 1] }), M.bag, torso); void pack;
  jmesh(box([0, 0.27, 0.245], [0.16, 0.03, 0.01]), M.reflective, torso);
  // shoulder balls and arms
  const sh = [-1, 1].map((s) => { const b = new THREE.Group(); b.position.set(s * 0.178, 0.488, 0); torso.add(b); jmesh(new THREE.SphereGeometry(0.052, 12, 8).scale(1, 1.05, 1), M.jacket, b); return b; });
  const limb = (len: number, radii: number[], mat: THREE.Material, seg = 14) => { const n = radii.length, path: N3[] = [], sec: [number, number][] = []; for (let i = 0; i < n; i++) { path.push([0, (i / (n - 1)) * len, 0]); sec.push([radii[i], radii[i]]); } return mesh(loft(path, sec, { seg, cap: 3, u: 2, v: 1.4 }), mat, rider); };
  const arms = [-1, 1].map((s) => ({ s, up: limb(GEO.upperArm, [0.055, 0.052, 0.046, 0.043], M.jacket), lo: limb(GEO.forearm, [0.046, 0.042, 0.036, 0.033], M.jacket), el: new THREE.Object3D() }));
  const cuff = new THREE.TorusGeometry(0.034, 0.008, 6, 14); void cuff;
  // legs
  const legs = [-1, 1].map((s) => ({ s, th: limb(GEO.thigh, [0.088, 0.086, 0.074, 0.062], M.pants, 16), sn: limb(GEO.shin, [0.062, 0.062, 0.05, 0.042], M.pants, 14), kn: new THREE.Object3D(), foot: new THREE.Group() }));
  // shoe
  const shoeGeo = () => { const up = loft([[0, 0.034, -0.118], [0, 0.044, -0.06], [0, 0.052, 0.01], [0, 0.065, 0.085], [0, 0.07, 0.15]], [[0.036, 0.02], [0.05, 0.03], [0.045, 0.034], [0.04, 0.044], [0.037, 0.035]], { ref: [0, 1, 0], seg: 14, cap: 4 }); const so = loft([[0, 0.014, -0.122], [0, 0.015, 0.0], [0, 0.016, 0.16]], [[0.04, 0.012], [0.052, 0.012], [0.042, 0.012]], { ref: [0, 1, 0], seg: 14, cap: 3 }); const co = new THREE.TorusGeometry(0.04, 0.012, 6, 14); co.rotateX(Math.PI / 2); co.translate(0, 0.108, 0.1); return { up: merged([up, co]), so }; };
  const sg = shoeGeo(); for (const l of legs) { jmesh(sg.up, M.shoe, l.foot); jmesh(sg.so, M.sole, l.foot); rider.add(l.foot); const cl = new THREE.TorusGeometry(0.047, 0.006, 6, 14); cl.rotateX(Math.PI / 2); cl.translate(0, 0.09, 0.1); jmesh(cl, M.reflective, l.foot); }
  // neck, head, helmet, glasses
  const neck = new THREE.Group(); neck.position.set(0, 0.57, 0.005); torso.add(neck);
  jmesh(new THREE.CylinderGeometry(0.043, 0.05, 0.1, 12).translate(0, 0.04, 0), M.skin, neck);
  const head = new THREE.Group(); head.position.set(0, 0.075, -0.005); neck.add(head);
  jmesh(ball([0, 0.1, -0.012], 0.1, 0.78, 0.96, 0.92, 20, 14), M.skin, head); jmesh(ball([0, 0.04, -0.045], 0.06, 0.95, 0.75, 1.05, 14, 10), M.skin, head);
  jmesh(ball([0, 0.086, -0.1], 0.016, 0.9, 1.2, 1.1, 8, 6), M.skin, head); for (const s of [-1, 1]) jmesh(ball([s * 0.078, 0.1, 0.0], 0.02, 0.4, 1.2, 0.9, 8, 6), M.skin, head);
  jmesh(ball([0, 0.1, 0.032], 0.095, 0.82, 0.9, 0.78, 14, 10), M.hair, head);
  { const hg = new THREE.SphereGeometry(1, 28, 16, 0, TAU, 0, 1.85); hg.scale(0.102, 0.098, 0.128); hg.rotateY(Math.PI); hg.rotateX(0.06); hg.translate(0, 0.138, 0); jmesh(hg, M.helmet, head); }
  jmesh(merged([box([0, 0.16, -0.12], [0.11, 0.008, 0.05], [0.25, 0, 0])]), M.plastic, head);
  for (const s of [-1, 1]) jmesh(cyl([s * 0.085, 0.13, -0.01], [s * 0.04, -0.02, -0.04], 0.0045, 0.0045, 4), M.plastic, head);
  const gl = jmesh(loft([[-0.085, 0.108, -0.085], [0, 0.108, -0.1], [0.085, 0.108, -0.085]], [[0.01, 0.026], [0.012, 0.028], [0.01, 0.026]], { ref: [0, 1, 0], cap: 2, seg: 10 }), M.glasses, head); void gl;
  for (const s of [-1, 1]) jmesh(cyl([s * 0.088, 0.108, -0.078], [s * 0.085, 0.108, -0.0], 0.0025, 0.0025, 4), M.glasses, head);
  // gloves: fist wrapped round the grip, parented to the steer group so they follow the bars exactly
  const wrist: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(s * 0.245, bar0[1] + 0.01 + 0.0085, bar0[2] + 0.033); g.rotation.y = s * -0.2; steer.add(g);
    const palm = new THREE.CapsuleGeometry(0.036, 0.05, 6, 12); palm.rotateZ(Math.PI / 2); palm.scale(1, 0.9, 0.9); palm.translate(0, 0.014, 0.012); jmesh(palm, M.glove, g);
    for (let f = 0; f < 4; f++) { const t = new THREE.TorusGeometry(0.0235, 0.0095, 6, 12, Math.PI * 1.25); t.rotateY(Math.PI / 2); t.rotateX(Math.PI * 0.12); t.translate(-0.033 + f * 0.022, -0.002, -0.004); jmesh(t, M.glove, g); }
    const th = new THREE.CapsuleGeometry(0.011, 0.03, 4, 8); th.rotateX(Math.PI / 2 - 0.4); th.translate(0.0, 0.016, -0.036); jmesh(th, M.glove, g);
    jmesh(new THREE.CylinderGeometry(0.036, 0.04, 0.05, 12).rotateX(Math.PI / 2).translate(0, 0.018, 0.058), M.jacket, g); // cuff
    const w = new THREE.Object3D(); w.position.set(0, 0.022, 0.07); g.add(w); wrist.push(w);
  }

    return { torso, head, neck, legs, arms, sh, wrist };
  }
  let simple: ReturnType<typeof makeSimple> | null = null, rd: Rider | null = null, fpOn = false, invInit = false, disposed = false, steerRel0 = new THREE.Matrix4(), invHead = new THREE.Matrix4(), steerRel = new THREE.Matrix4();

  // ---- lights
  const headLight = new THREE.SpotLight(0xfff0d8, 0, 34, 0.2, 0.8, 1.0); /* a narrow beam aimed at the road 11 m ahead: it lights the ground from about 4 m out to 20 m, not a pool under the wheel */ headLight.castShadow = false; const lightTarget = new THREE.Object3D(); lightTarget.position.set(0, 0, -11); body.add(headLight, lightTarget); headLight.target = lightTarget; headLight.position.set(0.09, 1.03, -0.45);
  const tailGlow = new THREE.PointLight(0xff2010, 0, 2.2, 2); tailGlow.position.set(0, ry - 0.025, Z + 0.25); body.add(tailGlow);
  // the rear lamp mirrored in wet asphalt: one thin streak on the ground from under the lamp towards the viewer, about where a mirror would show it
  const streakG = new THREE.PlaneGeometry(1, 1), streakU = { uK: { value: 0 } }, streakM = new THREE.ShaderMaterial({ uniforms: streakU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
    vertexShader: 'varying vec2 vS; varying vec3 vP; void main() { vec3 b = modelMatrix[3].xyz; vec2 d = cameraPosition.xz - b.xz; float D = max(length(d), .1); d /= D; float t = D * .73 / (.73 + max(cameraPosition.y - b.y, .3)); vS = uv; vec3 p = b + vec3(d.x, 0., d.y) * t * mix(.12, 1.75, uv.y) + vec3(-d.y, 0., d.x) * position.x * .13; vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }',
    fragmentShader: 'varying vec2 vS; varying vec3 vP; uniform float uK; void main() { float x = (vS.x - .5) * 2., e = smoothstep(0., .5, vS.y) * (1. - smoothstep(.5, 1., vS.y)), g = .85 + .15 * sin(vP.x * 97. + sin(vP.z * 83.) * 3.); gl_FragColor = vec4(vec3(.26, .004, .002) * uK * e * g * exp(-x * x * 5.), 1.); }' }), streak = new THREE.Mesh(streakG, streakM);
  streak.position.set(0, 0.07, Z + 0.25); streak.frustumCulled = false; streak.visible = false; root.add(streak);

  const flush = () => {
    for (const b of batch.values()) mesh(merged(b.gs), b.m, b.to, b.shadow); batch.clear();
    // small parts are not worth a shadow-pass draw call
    body.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.castShadow && !m.geometry.boundingSphere) { m.geometry.computeBoundingSphere(); if (m.geometry.boundingSphere!.radius < 0.07) m.castShadow = false; } });
  };
  flush();
  // ---- animation
  const eyeFP = new V3(), M4 = new THREE.Matrix4(), steerM = new THREE.Matrix4(), wr = [new V3(), new V3()], sho = [new V3(), new V3()], rot = new THREE.Quaternion(), eul = new THREE.Euler();
  let fp = false, bellT = 0;
  const ik = (a: V3, t: V3, l1: number, l2: number, pole: V3, out: V3) => { // two-bone IK: elbow/knee position into out
    const d = Math.max(Math.abs(l1 - l2) + 0.005, Math.min(l1 + l2 - 0.002, a.distanceTo(t))), dir = tmp.copy(t).sub(a).normalize(), aa = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - aa * aa));
    const pp = tmp2.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize(); out.copy(a).addScaledVector(dir, aa).addScaledVector(pp, h); return out;
  };
  const place = (o: THREE.Object3D, a: V3, b: V3) => { o.position.copy(a); o.quaternion.setFromUnitVectors(UP, tmp.copy(b).sub(a).normalize()); };
  const K = new V3(), ankle = new V3(), pole = new V3(), hipP = new V3(), ped = new V3(), E = new V3(), pl = new V3();
  const [bY, bZ] = GEO.bb;

  const applySimpleFP = () => { const { torso, legs, sh, arms } = simple!, on = fpOn; torso.visible = !on; legs.forEach((l) => { l.th.visible = l.sn.visible = l.kn.visible = !on; l.foot.visible = !on; }); sh.forEach((b) => (b.visible = !on)); arms.forEach((a) => (a.up.visible = !on)); };
  const rig: Rig = {
    root, body, eyeFP, headLight, lightTarget,
    bell() { bellT = 1; },
    setFirstPerson(on) { fp = on; fpOn = on; rd?.setFirstPerson(on); if (simple) applySimpleFP(); },
    hideRider(on) { if (rd) rd.group.visible = !on; },
    pose(p, night) {
      steer.rotation.y = -p.steer; frontW.rotation.x = -p.wheel; rearW.rotation.x = -(p.wheelR ?? p.wheel); crank.rotation.x = p.crank; for (const g of pedals) g.rotation.x = -p.crank;
      (M.chainMap as THREE.Texture).offset.x = -p.crank * chainPerRad; M.chainMap.wrapS = THREE.RepeatWrapping;
      // handlebar bell wobble
      bellT = Math.max(0, bellT - 0.05); bell.rotation.z = Math.sin(p.t * 90) * 0.12 * bellT;
      // lights follow the night factor
      const n = Math.min(1, night); M.util.userData.u.uLens.value.setScalar(0.5 + n * 7); headLight.intensity = n > 0.05 ? 22 * n : 0; /* only for what the beam in props_mat.ts does not reach: cars, people, trunks */ headLight.visible = true;
      const blink = 0.55 + 0.45 * (Math.sin(p.t * 9) > 0 ? 1 : 0.35); M.util.userData.u.uTail.value.setRGB((0.5 + n * 5) * blink, 0.05 * blink, 0.03 * blink); tailGlow.intensity = n * 0.012 * blink; /* a faint glow close behind */ streakU.uK.value = n * (p.wet ?? 0) * blink; streak.visible = streakU.uK.value > 0.02;
      M.reflective.emissiveIntensity = n * 0.35;
      // ---- posture
      const fd = p.footDown, sp = p.sprint, ef = p.effort, bk = p.brake;
      // weight: into the pedals at the start, back and upright under braking, thrown forward by a hit; the hips stay over the wheels when the bike rocks
      const go = Math.max(0, Math.min(1, (p.surge ?? 0) / 2.2)) * (1 - fd), slow = Math.max(0, Math.min(1, -(p.surge ?? 0) / 4.5)) * (1 - fd), hit = p.lurch ?? 0, air = p.air ?? 0, side = p.corner ?? 0, inn = p.lean * 0.07, rock = p.rock ?? 0;
      const hipX = inn + Math.sin(p.crank) * 0.008 * ef + rock * 0.85 + (p.lurchS ?? 0) * 0.06, hy = GEO.hip[0] + (0.05 + 0.02 * Math.sin(p.crank) ** 2) * sp + 0.05 * air - 0.06 * fd + Math.sin(p.crank * 2) * 0.003 * ef + p.vib * 0.6 + (p.bob ?? 0) + 0.05 * Math.abs(hit), hz = GEO.hip[1] - 0.09 * fd - 0.22 * sp - 0.03 * go + 0.03 * slow - 0.07 * hit;
      const alpha = 0.93 - 0.13 * sp + 0.13 * go - 0.17 * slow - 0.02 * bk - 0.5 * fd + 0.32 * hit - (p.bob ?? 0) * 1.5;
      headFrame.updateMatrix(); steer.updateMatrix(); steerM.multiplyMatrices(headFrame.matrix, steer.matrix); steer.updateMatrixWorld(false);
      if (!invInit) { invHead.copy(headFrame.matrix).invert(); invInit = true; }
      const cover = Math.min(1, bk * 2.2), pull = Math.max(0, bk - 0.35) / 0.65; levers[0].rotation.y = 0.24 * pull; levers[1].rotation.y = -0.24 * pull;
      if (rd) {
        steerRel.multiplyMatrices(steerM, invHead);
        // first person: only the arms are drawn; the shoulders stay behind the eye and level with it, so no open sleeve swings into the picture
        if (fp) rd.pose(p, { hipX: 0.05, hy: GEO.hip[0], hz: GEO.hip[1] + 0.05, alpha: 0.93, yaw: -p.steer * 0.25, roll: 0, look: 0, wob: 0, hip0: GEO.hip, bb: GEO.bb, crank: GEO.crank, pedalX: GEO.pedalX, cover, pull, first: true }, steerRel, night);
        else rd.pose(p, { hipX, hy: hy - 0.05 * fd, hz, alpha, yaw: Math.sin(p.crank) * 0.035 * ef - p.steer * 0.2 + sp * Math.sin(p.crank) * 0.04, roll: -p.lean * 0.38 + Math.sin(p.crank) * 0.03 * ef * (1 - 0.6 * sp) - rock * 0.9 - (p.lurchS ?? 0) * 0.22, look: p.look, wob: Math.sin(p.t * 1.7) * 0.01 - 0.3 * hit, hip0: GEO.hip, bb: GEO.bb, crank: GEO.crank, pedalX: GEO.pedalX, cover, pull, knee: side }, steerRel, night);
      }
      if (simple) {
        const { torso, head, neck, arms, legs, wrist } = simple;
      torso.position.set(hipX, hy, hz); eul.set(-alpha, Math.sin(p.crank) * 0.035 * ef - p.steer * 0.2 + sp * Math.sin(p.crank) * 0.04, -p.lean * 0.3 + Math.sin(p.crank) * 0.03 * ef * (1 + sp) + fd * 0.0, 'YXZ'); torso.quaternion.setFromEuler(eul); torso.updateMatrix();
      head.rotation.set(alpha * 0.82 - 0.1 + Math.sin(p.t * 1.7) * 0.01, -Math.max(-0.7, Math.min(0.7, p.look)), 0); neck.rotation.x = 0.1;
      // arms: shoulders in body space, wrists from the (rotated) steer chain
      for (let i = 0; i < 2; i++) { sho[i].set((i ? 1 : -1) * 0.178, 0.488, 0).applyMatrix4(torso.matrix); wrist[i].updateMatrix(); const g = wrist[i].parent!; g.updateMatrix(); wr[i].copy(wrist[i].position).applyMatrix4(g.matrix).applyMatrix4(steerM); }
      for (let i = 0; i < 2; i++) { const a = arms[i], s = a.s; pole.set(s * 0.55, -0.7, 0.1).normalize(); ik(sho[i], wr[i], GEO.upperArm, GEO.forearm, pole, E); place(a.up, sho[i], E); place(a.lo, E, wr[i]); a.el.position.copy(E); }
      // legs: pedal axle + ankling, left foot goes to the ground when stopped
      for (let i = 0; i < 2; i++) {
        const l = legs[i], s = l.s, ang = p.crank + (s > 0 ? 0 : Math.PI), py = bY - GEO.crank * Math.cos(ang), pz = bZ - GEO.crank * Math.sin(ang), pitch = 0.14 * Math.sin(ang - 0.4) + (s > 0 ? 0 : 0);
        ped.set(s * GEO.pedalX, py + 0.008, pz); const cp = Math.cos(pitch), sp2 = Math.sin(pitch), [ay, az] = GEO.ankleLocal;
        ankle.set(ped.x, ped.y + ay * cp - az * sp2, ped.z + ay * sp2 + az * cp); // rotX(pitch) applied to (0, ay, az)
        let fpitch = pitch, fy = 0;
        if (s < 0 && fd > 0) { const gx = -0.27 - p.lean * 0.3, gy = 0.0 + 0.012, gz = 0.04; pl.set(gx, gy + 0.1, gz + 0.1); ankle.lerp(pl, fd); fpitch = pitch * (1 - fd); fy = 0.15 * fd; }
        hipP.set(s * 0.1 + hipX, hy - 0.01, hz + 0.0); ik(hipP, ankle, GEO.thigh, GEO.shin, pole.set(s * 0.28 + s * fd * 0.2, 0.1, -1).normalize(), K);
        place(l.th, hipP, K); place(l.sn, K, ankle); l.kn.position.copy(K);
        l.foot.position.set(ankle.x, ankle.y - (ay * Math.cos(fpitch) - az * Math.sin(fpitch)), ankle.z - (ay * Math.sin(fpitch) + az * Math.cos(fpitch))); l.foot.position.set(ankle.x, ankle.y - (ay * Math.cos(fpitch) - az * Math.sin(fpitch)), ankle.z - (ay * Math.sin(fpitch) + az * Math.cos(fpitch)));
        l.foot.rotation.set(fpitch, s * 0.07, 0); void fy;
      }
      }
      // first-person eye: a point behind and above the head so the bars, hands and wheel stay in view
      eyeFP.set(0.066 + p.lean * 0.05 + rock * 0.8, GEO.hip[0] + 0.41 + p.vib + (p.bob ?? 0) * 0.8 + 0.05 * sp - 0.05 * fd, GEO.hip[1] - 0.21 - 0.05 * sp - 0.03 * go - 0.04 * slow - 0.1 * hit); // a hand's width right of the middle, so the front wheel shows beside the stem
    },
    dispose() { disposed = true; rd?.dispose(); body.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); disposables.forEach((d) => d.dispose()); },
  };
  // The rider loads after the first picture. Only if it cannot load does the old procedural rider appear (never as a flash first).
  const useSimple = (why: unknown) => { if (disposed || rd || simple) return; console.warn('[rider] using the simple rider:', why); simple = makeSimple(); flush(); applySimpleFP(); rider_hide(); };
  const rider_hide = () => {};
  const from = new URL('models/rider/', document.baseURI).href, warmUp = (o: THREE.Object3D) => (rig.warm ? rig.warm(o) : Promise.resolve());
  fetchRider(from).then((d) => { if (!disposed) return createRider(d, body, warmUp).then((r) => { if (disposed) { r.dispose(); return; } rd = r; r.group.traverse((o) => { (o as THREE.Mesh).frustumCulled = false; }); r.setFirstPerson(fpOn); }); }).catch(useSimple);
  void hipsL; void M4; void rot; void sx; void cage; void tmp2;
  return rig;
}
