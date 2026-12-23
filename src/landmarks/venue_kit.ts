import * as THREE from 'three';
/** Shared toolbox for the landmark venues: metre-UV geometry builder, PBR materials from public/tex, window-grid facade shader. */
export type V3 = [number, number, number];
export type P2 = [number, number];
const TEX = new URL('tex/', document.baseURI).href, loader = new THREE.TextureLoader(), base = new Map<string, THREE.Texture>();
function baseTex(slot: string, sfx: 'c' | 'n' | 'a') {
  const k = slot + sfx; let t = base.get(k); if (!t) { t = loader.load(`${TEX}${slot}_${sfx}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (sfx === 'c') t.colorSpace = THREE.SRGBColorSpace; base.set(k, t); } return t;
}
/** a clone shares the GPU image but has its own repeat, so one slot can serve several scales */
function scaled(slot: string, sfx: 'c' | 'n' | 'a', scale: number) { const t = baseTex(slot, sfx).clone(); t.repeat.set(1 / scale, 1 / scale); if (t.image) t.needsUpdate = true; return t; }
export interface MatSpec { slot?: string; scale?: number; color?: number; rough?: number; metal?: number; side?: THREE.Side; emissive?: number; env?: number; opacity?: number; /** big smooth shells self-shadow into stripes at low sun: do not receive shadow */ noRecv?: boolean }
const cache = new Map<string, THREE.MeshStandardMaterial>();
/** Named materials. Every Poly Haven slot is already credited in public/tex/sources.json. */
const SPECS: Record<string, MatSpec> = {
  brick: { slot: 'brick', scale: 1.7, color: 0xd0b4a2 }, brickDark: { slot: 'brick2', scale: 1.7, color: 0xffffff }, brickBrown: { slot: 'brick2', scale: 1.7, color: 0xd9b89a },
  limestone: { slot: 'stucco', scale: 3, color: 0xe9dfc8, rough: 1 }, sandstone: { slot: 'stucco', scale: 3, color: 0xd6bd92 },
  concrete: { slot: 'stucco', scale: 3, color: 0xd6d1c7 }, saucer: { slot: 'stucco', scale: 4, color: 0xd9d4ca, rough: .85, noRecv: true }, board: { slot: 'stucco', scale: 2.5, color: 0xcbbda3 }, concreteDark: { slot: 'stucco', scale: 3, color: 0x8d8a84 }, panel: { slot: 'concrete_wall', scale: 3, color: 0xcfc6b8 },
  roofGravel: { slot: 'flatroof', scale: 3, color: 0xffffff }, slate: { slot: 'shingle', scale: 2.2, color: 0x9a9a9a }, redTile: { slot: 'shingle', scale: 2.2, color: 0xc07a60 },
  metal: { slot: 'metal', scale: 2, color: 0xbdbdbd, metal: .6, rough: .5 }, copper: { slot: 'metal', scale: 2, color: 0x6fae98, metal: .5, rough: .55 }, steel: { slot: 'metal', scale: 2, color: 0x9aa0a6, metal: .8, rough: .4 },
  paver: { slot: 'paver', scale: 2, color: 0xcfc3b5 }, asphalt: { slot: 'asphalt', scale: 3, color: 0xffffff }, gravel: { slot: 'gravel', scale: 2, color: 0xdddddd }, track: { slot: 'track', scale: 3, color: 0xb84a30 },
  grass: { slot: 'grass', scale: 3, color: 0xa9b878 }, whitePaint: { color: 0xe9e6df, rough: .7 }, black: { color: 0x15171a, rough: .6 }, wood: { slot: 'siding', scale: 2, color: 0xb59470 }, woodRed: { slot: 'siding', scale: 2, color: 0x9a3a2c },
  glass: { color: 0x141f26, rough: .08, metal: .3, env: .8 }, glassBlue: { color: 0x2a4a60, rough: .05, metal: .35, env: 1.8 }, door: { color: 0x2c2018, rough: .5 }, orange: { color: 0xe3611f, rough: .6 }, navy: { color: 0x15305c, rough: .6 },
  green: { color: 0x3a5a2e, rough: .9 }, water: { color: 0x4a6a6a, rough: .05, metal: .1, env: 1.2 }, gold: { color: 0xc9a24a, rough: .35, metal: .8 }, white: { color: 0xffffff, rough: .8 },
};
/** call once before building: loads the base images so clones are valid */
export async function preloadKit() { const slots = new Set<string>(); for (const s of Object.values(SPECS)) if (s.slot) slots.add(s.slot); await Promise.all([...slots].flatMap((s) => (['c', 'n', 'a'] as const).map((x) => loader.loadAsync(`${TEX}${s}_${x}.webp`).then((t) => { const b = baseTex(s, x); b.image = t.image; b.needsUpdate = true; })))); }
export function mat(name: string): THREE.MeshStandardMaterial {
  let m = cache.get(name); if (m) return m; const s = SPECS[name]; if (!s) throw new Error('venue material ' + name);
  m = new THREE.MeshStandardMaterial({ color: s.color ?? 0xffffff, roughness: s.rough ?? 1, metalness: s.metal ?? 0, side: s.side ?? THREE.FrontSide, envMapIntensity: s.env ?? 1 });
  if (s.slot) { const sc = s.scale ?? 2; m.map = scaled(s.slot, 'c', sc); m.normalMap = scaled(s.slot, 'n', sc); m.normalScale.set(.8, .8); m.roughnessMap = scaled(s.slot, 'a', sc); m.roughness = s.rough ?? 1; if (s.metal) m.metalnessMap = m.roughnessMap; }
  m.userData.noRecv = !!s.noRecv; cache.set(name, m); return m;
}
export function putMat(name: string, m: THREE.MeshStandardMaterial) { cache.set(name, m); }
/** small canvas-drawn textures: seats, grass stripes, clock faces. Cached by key. */
const canvases = new Map<string, THREE.CanvasTexture>();
export function canvasTex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  let t = canvases.get(key); if (t) return t; const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; canvases.set(key, t); return t;
}
/** deterministic random so the same seed gives the same detail */
export function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---- window-grid facade material: brick/stone plus glazing, lit at night -------------------------------------------------
export interface FacadeSpec { wall: string; bay: number; floor: number; top: number; y0?: number; win?: [number, number, number]; /** window width, height as fractions of bay/floor, sill centre fraction */ glass?: number; frame?: number; night?: [number, number, number]; arch?: boolean; lit?: number }
let nightU: { value: number } = { value: 0 };
export const setNightUniform = (u: { value: number }) => { nightU = u; };
export function facade(s: FacadeSpec): THREE.MeshStandardMaterial {
  const key = JSON.stringify(s), hit = cache.get('F' + key); if (hit) return hit; const src = mat(s.wall), m = src.clone(); m.map = src.map; m.normalMap = src.normalMap; m.roughnessMap = src.roughnessMap; m.metalnessMap = src.metalnessMap;
  const sc = SPECS[s.wall].scale ?? 2, w = s.win ?? [.5, .55, .5], u = { uBay: { value: s.bay }, uFloor: { value: s.floor }, uTop: { value: s.top }, uY0: { value: s.y0 ?? 1 }, uWin: { value: new THREE.Vector3(...w) }, uGlass: { value: new THREE.Color(s.glass ?? 0x1c2a34) }, uFrame: { value: new THREE.Color(s.frame ?? 0xd8d2c4) }, uSc: { value: sc }, uLit: { value: s.lit ?? .5 }, uArch: { value: s.arch ? 1 : 0 }, uNightC: { value: new THREE.Color(...(s.night ?? [1, .75, .42])) }, uNight: nightU };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBay,uFloor,uTop,uY0,uSc,uLit,uArch,uNight;uniform vec3 uWin,uGlass,uFrame,uNightC;float gM,gL;vec3 gE;\nfloat hh(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}')
      .replace('#include <map_fragment>', `#include <map_fragment>
      { vec2 m=vMapUv*uSc; vec2 cell=vec2(m.x/uBay,(m.y-uY0)/uFloor); vec2 id=floor(cell),f=fract(cell); float rows=floor((uTop-uY0)/uFloor);
        vec2 q=abs(f-vec2(.5,uWin.z)); vec2 hw=uWin.xy*.5; if(uArch>.5&&f.y>uWin.z) { float ay=(f.y-uWin.z-hw.y+hw.x/uFloor*uBay*.0)/max(hw.x,.01); q.y=max(0.,f.y-uWin.z-hw.y*.55)*1.3; }
        float inW=step(q.x,hw.x)*step(q.y,hw.y)*step(0.,id.y)*step(id.y,rows-1.)*step(m.y,uTop-.3);
        float fr=step(q.x,hw.x+.035)*step(q.y,hw.y+.035)*step(0.,id.y)*step(id.y,rows-1.)*step(m.y,uTop-.3);
        float mull=step(abs(q.x),.012)+step(abs(f.y-uWin.z),.012); float rn=hh(id);
        vec3 gl=uGlass*(.8+.5*hh(id+3.))+vec3(.1,.13,.16)*smoothstep(.5,1.,f.y)*.6; gM=inW*(1.-.5*mull); gL=step(1.-uLit,rn)*inW;
        // lit windows: 2700 to 4000 K, own brightness, some with blinds, brighter towards the ceiling
        float slat=hh(id+5.)<.3?mix(.8,.45+.6*smoothstep(.2,.55,abs(fract(m.y/.11)-.5)*2.),1.-smoothstep(.03,.1,fwidth(m.y))):.75+.5*hh(floor(m*vec2(1.7,1.1))+id);
        float hb=hh(id+11.); gE=mix(vec3(1.,.40,.11),uNightC*vec3(1.,.85,.88),hh(id+7.))*(.045+.3*hb*hb)*slat*(.7+.5*f.y)*(1.-.6*mull);
        diffuseColor.rgb=mix(diffuseColor.rgb,uFrame,fr*(1.-inW)); diffuseColor.rgb=mix(diffuseColor.rgb,gl,gM); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.09,gM);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=mix(metalnessFactor,.25,gM);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=gE*gL*uNight;');
  };
  m.customProgramCacheKey = () => 'venue-facade'; cache.set('F' + key, m); return m;
}

// ---- geometry builder ------------------------------------------------------------------------------------------------------
interface Buf { p: number[]; n: number[]; u: number[]; i: number[] }
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const area2 = (r: P2[]) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
export class Geo {
  private b = new Map<string, Buf>(); mats = new Map<string, THREE.Material>();
  private get(k: string, m?: THREE.Material) { let o = this.b.get(k); if (!o) { o = { p: [], n: [], u: [], i: [] }; this.b.set(k, o); } if (m) this.mats.set(k, m); return o; }
  /** material by name, or an explicit instance registered under a key */
  private slot(m: string | THREE.Material): [string, Buf] { if (typeof m === 'string') { return [m, this.get(m, this.mats.get(m) ?? mat(m))]; } const k = m.uuid; return [k, this.get(k, m)]; }
  /** planar convex polygon. pts counter-clockwise seen from outside; `out` flips them if the hint disagrees. UV in metres. */
  face(m: string | THREE.Material, pts: V3[], out?: V3) {
    const [, o] = this.slot(m); let a = pts; let n = norm(cross(sub(a[1], a[0]), sub(a[a.length - 1], a[0]))); if (a.length > 3) { let s: V3 = [0, 0, 0]; for (let i = 0; i < a.length; i++) { const p = a[i], q = a[(i + 1) % a.length]; s = [s[0] + (p[1] - q[1]) * (p[2] + q[2]), s[1] + (p[2] - q[2]) * (p[0] + q[0]), s[2] + (p[0] - q[0]) * (p[1] + q[1])]; } n = norm(s); }
    if (out && dot(n, out) < 0) { a = [...pts].reverse(); n = [-n[0], -n[1], -n[2]]; }
    let u: V3, v: V3; if (Math.abs(n[1]) > .85) { u = [1, 0, 0]; v = [0, 0, n[1] > 0 ? 1 : -1]; } else { u = norm(cross([0, 1, 0], n)); v = [0, 1, 0]; if (Math.abs(n[1]) > .3) { v = norm(cross(n, u)); } }
    // walls: u runs along the wall so the bottom-left corner is the origin of the texture
    const p0 = a[0], base = o.p.length / 3; for (const p of a) { o.p.push(p[0], p[1], p[2]); o.n.push(n[0], n[1], n[2]); const d = sub(p, p0); o.u.push(dot(d, u), dot(d, v)); }
    for (let i = 1; i < a.length - 1; i++) o.i.push(base, base + i, base + i + 1);
  }
  /** polygon with explicit uvs (CCW from the facing side, no auto flip) */
  faceUV(m: string | THREE.Material, pts: V3[], uvs: P2[], out?: V3) {
    const [, o] = this.slot(m); let n = norm(cross(sub(pts[1], pts[0]), sub(pts[pts.length - 1], pts[0]))); if (out && dot(n, out) < 0) { pts = [...pts].reverse(); uvs = [...uvs].reverse(); n = [-n[0], -n[1], -n[2]]; } const base = o.p.length / 3;
    pts.forEach((p, i) => { o.p.push(p[0], p[1], p[2]); o.n.push(n[0], n[1], n[2]); o.u.push(uvs[i][0], uvs[i][1]); }); for (let i = 1; i < pts.length - 1; i++) o.i.push(base, base + i, base + i + 1);
  }
  quad(m: string | THREE.Material, a: V3, b: V3, c: V3, d: V3, out?: V3) { this.face(m, [a, b, c, d], out); }
  /** smooth parametric surface from rows[i][j]; quads (i,j)-(i+1,j)-(i+1,j+1)-(i,j+1). flip reverses winding. */
  surf(m: string | THREE.Material, rows: V3[][], flip = false, wrapJ = false, uv?: (i: number, j: number, du: number, dv: number) => [number, number]) {
    const [, o] = this.slot(m), R = rows.length, C = rows[0].length, base = o.p.length / 3, nrm: V3[] = new Array(R * C).fill(0).map(() => [0, 0, 0] as V3), cj = wrapJ ? C : C - 1;
    const id = (i: number, j: number) => i * C + (j % C);
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < cj; j++) { const a = rows[i][j], b = rows[i + 1][j], c = rows[i + 1][(j + 1) % C], d = rows[i][(j + 1) % C], n = cross(sub(b, a), sub(d, a)), n2 = cross(sub(c, b), sub(c, d)); for (const k of [id(i, j), id(i + 1, j), id(i, j + 1)]) { nrm[k][0] += n[0]; nrm[k][1] += n[1]; nrm[k][2] += n[2]; } for (const k of [id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]) { nrm[k][0] += n2[0]; nrm[k][1] += n2[1]; nrm[k][2] += n2[2]; } }
    const us: number[] = [], vs: number[] = []; for (let i = 0; i < R; i++) { vs.push(i ? vs[i - 1] + Math.hypot(...sub(rows[i][0], rows[i - 1][0])) : 0); } for (let j = 0; j < C; j++) { us.push(j ? us[j - 1] + Math.hypot(...sub(rows[Math.floor(R / 2)][j], rows[Math.floor(R / 2)][j - 1])) : 0); }
    const s = flip ? -1 : 1; for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { const p = rows[i][j], n = norm(nrm[id(i, j)]); o.p.push(p[0], p[1], p[2]); o.n.push(n[0] * s, n[1] * s, n[2] * s); const t = uv ? uv(i, j, us[j], vs[i]) : [us[j], vs[i]]; o.u.push(t[0], t[1]); }
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) { const a = base + id(i, j), b = base + id(i + 1, j), c = base + id(i + 1, j + 1), d = base + id(i, j + 1); flip ? o.i.push(a, d, b, b, d, c) : o.i.push(a, b, d, b, c, d); }
    if (wrapJ) { // closing seam shares the first column but needs its own uv; duplicate it
      const e0 = o.p.length / 3; for (let i = 0; i < R; i++) { const p = rows[i][0], k = base + id(i, 0); o.p.push(p[0], p[1], p[2]); o.n.push(o.n[k * 3], o.n[k * 3 + 1], o.n[k * 3 + 2]); const t = uv ? uv(i, C, us[C - 1] + Math.hypot(...sub(rows[Math.floor(R / 2)][0], rows[Math.floor(R / 2)][C - 1])), vs[i]) : [us[C - 1] + Math.hypot(...sub(rows[Math.floor(R / 2)][0], rows[Math.floor(R / 2)][C - 1])), vs[i]]; o.u.push(t[0], t[1]); }
      for (let i = 0; i < R - 1; i++) { const a = base + id(i, C - 1), b = base + id(i + 1, C - 1), c = e0 + i + 1, d = e0 + i; flip ? o.i.push(a, d, b, b, d, c) : o.i.push(a, b, d, b, c, d); }
    }
  }
  /** axis-aligned (then rotated about y) box standing on y0 */
  box(m: string | THREE.Material, cx: number, y0: number, cz: number, w: number, h: number, d: number, rot = 0, top?: string | THREE.Material) {
    const c = Math.cos(rot), s = Math.sin(rot), P = (x: number, y: number, z: number): V3 => [cx + x * c + z * s, y0 + y, cz - x * s + z * c], hw = w / 2, hd = d / 2;
    const k = (x: number, z: number): V3 => [x * c + z * s, 0, -x * s + z * c];
    this.face(m, [P(-hw, 0, hd), P(hw, 0, hd), P(hw, h, hd), P(-hw, h, hd)], k(0, 1)); this.face(m, [P(hw, 0, -hd), P(-hw, 0, -hd), P(-hw, h, -hd), P(hw, h, -hd)], k(0, -1));
    this.face(m, [P(hw, 0, hd), P(hw, 0, -hd), P(hw, h, -hd), P(hw, h, hd)], k(1, 0)); this.face(m, [P(-hw, 0, -hd), P(-hw, 0, hd), P(-hw, h, hd), P(-hw, h, -hd)], k(-1, 0));
    this.face(top ?? m, [P(-hw, h, hd), P(hw, h, hd), P(hw, h, -hd), P(-hw, h, -hd)], [0, 1, 0]);
  }
  /** walls and optional flat cap from a ring (any winding) between y0 and y1 */
  prism(wall: string | THREE.Material, ring: P2[], y0: number, y1: number, cap?: string | THREE.Material | null, inset = 0) {
    const cw = area2(ring) > 0 ? 1 : -1, cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < .05) continue; this.face(wall, [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [(a[0] + b[0]) / 2 - cx, 0, (a[1] + b[1]) / 2 - cz].map((v, k) => v) as V3); void cw; }
    if (cap !== null) this.cap(cap ?? wall, ring, y1);
  }
  /** horizontal polygon (ear-clipped) facing up, or down when up=false */
  cap(m: string | THREE.Material, ring: P2[], y: number, up = true, holes: P2[][] = []) {
    const [, o] = this.slot(m), all = [...ring, ...holes.flat()], vs = ring.map((p) => new THREE.Vector2(p[0], p[1])), hs = holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))), tris = THREE.ShapeUtils.triangulateShape(vs, hs), base = o.p.length / 3;
    for (const p of all) { o.p.push(p[0], y, p[1]); o.n.push(0, up ? 1 : -1, 0); o.u.push(p[0], p[1]); }
    for (const t of tris) { const [a, b, c] = t, A = all[a], B = all[b], C = all[c], cr = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); /* cr>0: a->b->c is clockwise from above in x,z; three wants CCW from the facing side */ const upwards = cr < 0; (upwards === up) ? o.i.push(base + a, base + b, base + c) : o.i.push(base + a, base + c, base + b); }
  }
  /** lathe around a vertical axis: profile [radius,y] points bottom to top */
  lathe(m: string | THREE.Material, cx: number, cz: number, prof: P2[], seg = 24, flip = false, a0 = 0, a1 = Math.PI * 2, uvm = 1) {
    const rows: V3[][] = prof.map(([r, y]) => { const row: V3[] = []; for (let j = 0; j <= seg; j++) { const a = a0 + (a1 - a0) * j / seg; row.push([cx + Math.sin(a) * r, y, cz + Math.cos(a) * r]); } return row; });
    this.surf(m, rows, flip, false, uvm === 1 ? undefined : (_i, _j, du, dv) => [du * uvm, dv * uvm]);
  }
  cyl(m: string | THREE.Material, cx: number, cz: number, y0: number, y1: number, r: number, seg = 16, capM?: string | THREE.Material | null, r1 = r) { this.lathe(m, cx, cz, [[r, y0], [r1, y1]], seg, true); if (capM !== null) { const ring: P2[] = []; for (let j = 0; j < seg; j++) { const a = Math.PI * 2 * j / seg; ring.push([cx + Math.sin(a) * r1, cz + Math.cos(a) * r1]); } this.cap(capM ?? m, ring, y1); } }
  /** gable or hip roof over a rectangle (centre, size, rotation): ridge along local x when w>=d. hip=true clips the ends. */
  roof(m: string | THREE.Material, cx: number, y0: number, cz: number, w: number, d: number, rise: number, rot = 0, hip = false, end?: string | THREE.Material) {
    const c = Math.cos(rot), s = Math.sin(rot), P = (x: number, y: number, z: number): V3 => [cx + x * c + z * s, y0 + y, cz - x * s + z * c], hw = w / 2, hd = d / 2, k = (x: number, z: number): V3 => [x * c + z * s, 0, -x * s + z * c], rl = hip ? Math.max(0, hw - hd) : hw;
    const slope = (x: number, z: number): V3 => { const o = k(x, z); return [o[0], .6, o[2]]; };
    this.face(m, [P(-hw, 0, hd), P(hw, 0, hd), P(rl, rise, 0), P(-rl, rise, 0)], slope(0, 1));
    this.face(m, [P(hw, 0, -hd), P(-hw, 0, -hd), P(-rl, rise, 0), P(rl, rise, 0)], slope(0, -1));
    if (hip) { this.face(m, [P(hw, 0, hd), P(hw, 0, -hd), P(rl, rise, 0)], slope(1, 0)); this.face(m, [P(-hw, 0, -hd), P(-hw, 0, hd), P(-rl, rise, 0)], slope(-1, 0)); }
    else { this.face(end ?? m, [P(hw, 0, hd), P(hw, 0, -hd), P(hw, rise, 0)], k(1, 0)); this.face(end ?? m, [P(-hw, 0, -hd), P(-hw, 0, hd), P(-hw, rise, 0)], k(-1, 0)); }
  }
  /** vertical pyramid-ish spire over a ring-like n-gon */
  pyramid(m: string | THREE.Material, cx: number, y0: number, cz: number, r: number, h: number, n = 4, rot = Math.PI / 4, r1 = 0) { const rows: V3[][] = [[], []]; for (let j = 0; j <= n; j++) { const a = rot + Math.PI * 2 * j / n; rows[0].push([cx + Math.sin(a) * r, y0, cz + Math.cos(a) * r]); rows[1].push([cx + Math.sin(a) * r1, y0 + h, cz + Math.cos(a) * r1]); } for (let j = 0; j < n; j++) this.face(m, [rows[0][j], rows[1][j], rows[1][j + 1], rows[0][j + 1]].reverse() as V3[], [Math.sin(rot + Math.PI * 2 * (j + .5) / n), .5, Math.cos(rot + Math.PI * 2 * (j + .5) / n)]); }
  /** tapered post / column between two rectangles, rotated about y; size = [width, depth] */
  loft(m: string | THREE.Material, cx: number, cz: number, y0: number, y1: number, s0: P2, s1: P2, rot = 0) {
    const c = Math.cos(rot), s = Math.sin(rot), P = (w: number, d: number, y: number, sx: number, sz: number): V3 => { const x = w * sx / 2, z = d * sz / 2; return [cx + x * c + z * s, y, cz - x * s + z * c]; }, k = (x: number, z: number): V3 => [x * c + z * s, 0, -x * s + z * c];
    const A = (sx: number, sz: number) => P(s0[0], s0[1], y0, sx, sz), B = (sx: number, sz: number) => P(s1[0], s1[1], y1, sx, sz);
    this.face(m, [A(-1, 1), A(1, 1), B(1, 1), B(-1, 1)], k(0, 1)); this.face(m, [A(1, -1), A(-1, -1), B(-1, -1), B(1, -1)], k(0, -1)); this.face(m, [A(1, 1), A(1, -1), B(1, -1), B(1, 1)], k(1, 0)); this.face(m, [A(-1, -1), A(-1, 1), B(-1, 1), B(-1, -1)], k(-1, 0));
    this.face(m, [B(-1, 1), B(1, 1), B(1, -1), B(-1, -1)], [0, 1, 0]);
  }
  get empty() { return this.b.size === 0; }
  triCount() { let n = 0; for (const b of this.b.values()) n += b.i.length / 3; return n; }
  /** one mesh per material; positions are local to the group */
  build(shadow = true): THREE.Group {
    const g = new THREE.Group(); for (const [k, b] of this.b) { if (!b.i.length) continue; const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3)); ge.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2)); ge.setIndex(b.i.length / 3 > 21000 || b.p.length / 3 > 65000 ? new THREE.Uint32BufferAttribute(b.i, 1) : new THREE.Uint16BufferAttribute(b.i, 1)); ge.computeBoundingSphere(); const me = new THREE.Mesh(ge, this.mats.get(k)!); me.castShadow = shadow; me.receiveShadow = !(this.mats.get(k)?.userData.noRecv); g.add(me); }
    return g;
  }
}
/** frees geometry only; materials are shared and live for the session */
export function disposeGroup(g: THREE.Object3D) { g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); }); }
export const TAU = Math.PI * 2;
/** oriented bounding rectangle of a ring: centre, axes (unit, local x) and half sizes, by trying each edge direction */
export function obb(ring: P2[]) {
  let best: { c: P2; a: number; hw: number; hd: number; ar: number } | null = null;
  for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length], a = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(a), s = Math.sin(a); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const r of ring) { const x = r[0] * c + r[1] * s, z = -r[0] * s + r[1] * c; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } const ar = (x1 - x0) * (z1 - z0); if (!best || ar < best.ar - 1e-6) { const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; best = { c: [mx * c - mz * s, mx * s + mz * c], a, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, ar }; } }
  return best!;
}
