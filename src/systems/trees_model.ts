import * as THREE from 'three';
import { boughs, type Bough } from './trees_conifer.ts';
/**
 * Procedural tree models: a branching skeleton (trunk, leaders, scaffold branches, twigs) with tapered bark tubes, plus
 * leaf-cluster cards that carry photographed CC0 leaves (public/models/trees/leaves_*.webp).
 * Units are metres for a reference tree of the habit's own H and R; instances scale it to the measured height and crown radius.
 * Every branch seeds its own random stream from its parent, so the reduced LOD keeps the same skeleton and silhouette as the full one.
 */
export interface Habit {
  name: string; /** reference height and crown radius, m */ H: number; R: number; /** trunk base radius, m */ tr: number; /** bare trunk fraction of H */ fork: number;
  /** excurrent (single leader, whorled branches: conifers) */ exc?: boolean;
  /** level-1 count, angle range from vertical (rad), reach factor */ n1: number; a1: [number, number]; l1: number;
  n2: number; a2: number; l2: number; n3: number; a3: number; l3: number;
  /** upward tendency early, droop late (arching) */ up: number; grav: number;
  /** crown envelope: bottom (frac of H), superellipse exponent; cone for conifers */ cb: number; ep: number; cone?: number;
  /** leaf cell, alternate cell, card size m, cards per metre of twig, cards only at branch tips */ cell: number; alt: number; cs: number; cd: number; tips?: boolean;
  /** bark layer 0..4 and tint */ bark: number; tint: [number, number, number]; /** how crooked the branches grow, 1 = straight limbs */ crook?: number;
  /** conifers: growth form of each of the two variants, see trees_conifer.ts */ forms?: [string, string];
}
export const HABITS: Habit[] = [
  { name: 'oak', H: 16, R: 8.5, tr: .36, fork: .2, n1: 9, a1: [.55, 1.35], l1: 1, n2: 5, a2: .8, l2: .5, n3: 6, a3: .9, l3: .5, up: .2, grav: .5, cb: .13, ep: 2.5, cell: 0, alt: 11, cs: 1.5, cd: 3.8, bark: 0, tint: [.95, .9, .86], crook: 2.4 },
  { name: 'maple', H: 15, R: 6.6, tr: .28, fork: .16, n1: 10, a1: [.3, 1.0], l1: 1, n2: 5, a2: .7, l2: .5, n3: 6, a3: .9, l3: .5, up: .3, grav: .25, cb: .1, ep: 2.2, cell: 1, alt: 12, cs: 1.43, cd: 3.8, bark: 1, tint: [.9, .85, .8] },
  { name: 'elm', H: 21, R: 9, tr: .45, fork: .3, n1: 8, a1: [.22, .7], l1: 1.15, n2: 7, a2: .6, l2: .46, n3: 6, a3: .8, l3: .5, up: .55, grav: 1.3, cb: .2, ep: 1.9, cell: 2, alt: 13, cs: 1.36, cd: 4.4, bark: 0, tint: [.78, .74, .7], crook: 1.8 },
  { name: 'ash', H: 18, R: 5.6, tr: .3, fork: .26, n1: 11, a1: [.22, .85], l1: .95, n2: 5, a2: .7, l2: .5, n3: 6, a3: .8, l3: .5, up: .4, grav: .2, cb: .18, ep: 2.0, cell: 3, alt: 3, cs: 1.5, cd: 3.5, bark: 1, tint: [.75, .72, .7] },
  { name: 'locust', H: 17, R: 8, tr: .28, fork: .34, n1: 6, a1: [.4, 1.1], l1: 1.1, n2: 5, a2: .8, l2: .5, n3: 6, a3: .9, l3: .5, up: .1, grav: .3, cb: .25, ep: 3.0, cell: 4, alt: 4, cs: 1.57, cd: 3.4, bark: 1, tint: [.48, .44, .37], crook: 2.8 },
  { name: 'linden', H: 16, R: 6, tr: .28, fork: .14, n1: 12, a1: [.35, 1.05], l1: .95, n2: 5, a2: .7, l2: .5, n3: 6, a3: .9, l3: .5, up: .35, grav: .3, cb: .08, ep: 2.0, cell: 5, alt: 5, cs: 1.43, cd: 4.1, bark: 4, tint: [.8, .78, .74] },
  { name: 'sycamore', H: 23, R: 10.5, tr: .5, fork: .22, n1: 6, a1: [.4, 1.0], l1: 1.05, n2: 5, a2: .8, l2: .5, n3: 6, a3: .9, l3: .5, up: .3, grav: .5, cb: .18, ep: 2.4, cell: 6, alt: 6, cs: 1.86, cd: 3.5, bark: 2, tint: [1, 1, 1], crook: 2 },
  { name: 'ornamental', H: 6.5, R: 3.5, tr: .15, fork: .2, n1: 9, a1: [.5, 1.2], l1: 1, n2: 5, a2: .9, l2: .5, n3: 5, a3: .9, l3: .5, up: .2, grav: .3, cb: .12, ep: 2.2, cell: 14, alt: 7, cs: 1.07, cd: 2.7, bark: 4, tint: [.5, .42, .4], crook: 2.6 },
  { name: 'spruce', H: 19, R: 4, tr: .26, fork: .06, exc: true, n1: 30, a1: [1.2, 1.5], l1: 1, n2: 4, a2: 1.0, l2: .4, n3: 0, a3: 0, l3: 0, up: -.05, grav: .5, cb: .0, ep: 1, cone: 1.05, cell: 8, alt: 8, cs: 1.5, cd: 8, bark: 3, tint: [.7, .6, .55], forms: ['norway', 'blue'] },
  { name: 'pine', H: 20, R: 5.5, tr: .27, fork: .25, exc: true, n1: 20, a1: [1.1, 1.5], l1: 1, n2: 3, a2: .9, l2: .4, n3: 0, a3: 0, l3: 0, up: .2, grav: .1, cb: .2, ep: 1, cone: .7, cell: 9, alt: 9, cs: 1.32, cd: 0, tips: true, bark: 3, tint: [.8, .62, .5], forms: ['white', 'austrian'] },
  { name: 'cypress', H: 15, R: 2.3, tr: .2, fork: .04, exc: true, n1: 34, a1: [.7, 1.1], l1: 1, n2: 3, a2: .7, l2: .4, n3: 0, a3: 0, l3: 0, up: .3, grav: .0, cb: .0, ep: 1, cone: .8, cell: 15, alt: 15, cs: 1.0, cd: 7, bark: 3, tint: [.75, .55, .45], forms: ['arborvitae', 'juniper'] },
  { name: 'ginkgo', H: 15, R: 4.8, tr: .24, fork: .14, exc: true, n1: 16, a1: [.7, 1.2], l1: 1, n2: 4, a2: .8, l2: .4, n3: 0, a3: 0, l3: 0, up: .35, grav: .1, cb: .05, ep: 2, cone: 0, cell: 10, alt: 10, cs: 1.36, cd: 4.4, bark: 4, tint: [.78, .72, .66] },
  { name: 'round', H: 13, R: 5.2, tr: .22, fork: .18, n1: 9, a1: [.4, 1.1], l1: 1, n2: 5, a2: .8, l2: .5, n3: 6, a3: .9, l3: .5, up: .3, grav: .4, cb: .1, ep: 2.2, cell: 7, alt: 14, cs: 1.36, cd: 3.2, bark: 4, tint: [.9, .88, .84] },
];
export interface Built { geo: THREE.BufferGeometry; /** frame width and height for impostor baking, m */ w: number; h: number; /** crown centre height */ cy: number; tris: number; wood: number; trunkSegments: number; /** conifers: where the boughs are, for the reduced tree */ boughs?: Bough[] }
type V = THREE.Vector3;
/** mulberry32 */ const rngOf = (s: number) => { let a = s >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hash = (a: number, b: number) => Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
const BARK_M = 1.1; // metres of bark texture per repeat
/** the bark photographs are brighter than bark: these factors bring the mean reflectance of each layer to about .14 to .2 (0 oak and elm, 1 maple, 3 conifer, 4 smooth); 2 is the plane tree, see barkTone */
const BARK_K = [[.62, .62, .62], [.82, .82, .82], [1, 1, 1], [.56, .56, .56], [.62, .58, .84]]; // the smooth one was yellow-green
/** plane trees shed their bark: brown plates low on the trunk, pale skin higher up */
const barkTone = (h: Habit, y: number): number[] => { const k = BARK_K[h.bark]; if (h.bark !== 2) return h.tint.map((v, i) => v * k[i]); const t = Math.min(1, Math.max(0, (y / h.H - .08) / .3)), s = t * t * (3 - 2 * t); return [.3, .25, .2].map((v, i) => v + ([.68, .66, .62][i] - v) * s); };
/** Trunk diameter from height and crown: D = .557 (H CD)^.809 cm (Jucker et al. 2017, eq. 6; 108,753 trees), because the survey gives no diameters. */
export const trunkRadius = (h: number, r: number) => .00557 / 2 * Math.pow(Math.max(1, h * 2 * r), .809);
export const MID_CARD_SCALE = 1.6;
/** conifers in the middle distance: one spray in so many */ const KEEP: Record<string, number> = { norway: 4.5, blue: 4.7, white: 2.9, austrian: 2.9, arborvitae: 5.4, juniper: 5 };
// The packed atlas preserves cutoff coverage down to eight texels per cell.
// Limit the footprint for nearly edge-on cards so a tiny mip cannot erase them.
export const LEAF_SAMPLE = /* glsl */ `
vec4 leafSample(sampler2D atlas, vec2 uv, vec2 dx, vec2 dy) {
  float limit = min(1., .03125 * inversesqrt(max(1e-12, max(dot(dx,dx), dot(dy,dy)))));
  return textureGrad(atlas, uv, dx*limit, dy*limit);
}`;
/** A card half turns to the eye, so a crown is made of leaves seen from their flat side and not of streaks; one that stands on edge is folded away (size 0) before it would flip over.
 *  o: vertex from the card's centre, f: the card's own normal, v: towards the eye, all in one frame; keep: how much of its own direction a card keeps (flat conifer sprays more than leafy boughs) */
export const CARD_TURN = /* glsl */ `
vec3 cardTurn(vec3 o, vec3 f, vec3 v, float keep, out float size) {
  float d = dot(f, v); if (d < 0.) { f = -f; d = -d; } size = smoothstep(.02, .2, d);
  vec3 n = normalize(mix(v, f, keep + .4 * d)), a = cross(f, n), b = cross(a, o); return o + b + cross(a, b) / (1. + dot(f, n));
}`;
/** Gusts run across the town: strength 0 to 1 at a place and a time. The shadows use the same words. */
export const GUST = /* glsl */ `
float gust(vec2 p, float t) { return smoothstep(-.7, 1.5, sin(p.x * .021 + p.y * .013 - t * .55) + .7 * sin(p.x * .047 - p.y * .031 - t * .93 + 1.7)); }
vec3 windSway(float sway, float y, vec2 p, float t, float w) {
  float ph = p.x * .13 + p.y * .17, amp = sway * .012 * y * (.25 + 1.5 * w * gust(p, t));
  return amp * vec3(.6 + sin(t * 1.1 + ph) + .5 * sin(t * 2.3 + ph * 1.7), 0., .7 * sin(t * .9 + ph + 1.));
}`;
/** Builds one tree; hands control back after every main limb, so that nobody has to wait for a whole tree (createPace in trees_slices.ts). `full`: the same tree in full detail, from which the reduced one (lod 1) takes its leaves. */
export function* growTree(h: Habit, seed: number, lod: 0 | 1, full?: Built, form = h.forms?.[Math.round((seed - 1000) / 7919) & 1]): Generator<void, Built> {
  if (lod && !full) throw new Error('the reduced tree needs the full one');
  const source = lod ? full : undefined;
  const P: number[] = [], O: number[] = [], F: number[] = [], N: number[] = [], U: number[] = [], C: number[] = [], I: number[] = [], X: number[] = [], B0: number[] = [], B1: number[] = [];
  /** the bough that is being built: foot xyz and its lowest point (above the ground), end xyz and 0; the shader draws a bough back as a whole */ let bough: number[] | null = null;
  const cc = new THREE.Vector3(0, h.H * (h.cb + (1 - h.cb) * .5), 0), ex = new THREE.Vector3(1, 1.15, 1);
  // no crown is a turned vase: bays and bulges, the same ones in both levels of detail
  const er = rngOf(hash(seed, 55)), eph = [er() * 6.28, er() * 6.28, er() * 6.28], lob = (y: number, az: number) => 1 + (h.cone ? .4 : 1) * (.15 * Math.sin(2 * az + eph[0] + y / h.H * 3) + .12 * Math.sin(3 * az + eph[1] - y / h.H * 5) + .08 * Math.sin(5 * az + eph[2] + y / h.H * 7));
  // crown envelope radius (m) at height y: superellipse for round crowns, power cone for conifers
  const env = (y: number) => { const t = y / h.H; if (t >= 1 || t < 0) return 0; if (h.cone) return h.R * Math.pow(Math.max(0, 1 - Math.max(0, t - h.cb) / (1 - h.cb)), h.cone) * (t < h.cb ? t / Math.max(.01, h.cb) : 1) + .15; const c = h.cb + (1 - h.cb) / 2, k = (t - c) / ((1 - h.cb) / 2); return h.R * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(k), h.ep)), 1 / h.ep) * (k < -1 ? 0 : 1) + (t < h.cb ? 0 : .2); };
  const sides = (lvl: number) => (lod ? [5, 3, 3, 3] : [8, 6, 4, 3])[Math.min(lvl, 3)];
  const maxLvl = lod ? (h.exc ? 1 : 2) : h.n3 > 0 ? 3 : 2;
  const leafCard = h.cs * .7, GIRTH = trunkRadius(h.H, h.R) / (h.tr * .85); // real over modelled trunk radius of the reference tree
  let tris = 0, wood = 0, minY = 0, maxY = 0, maxR = 0;
  /** off: from the card centre (wood: from the branch axis) to the vertex; rank 0..1 decides which cards a small crown keeps (wood: GIRTH); face: the card's own flat normal */
  const ZERO = new THREE.Vector3();
  const vtx = (p: V, n: V, u: number, v: number, c: number[], info: number[], off: V = ZERO, rank = 0, face: V = ZERO) => { O.push(off.x, off.y, off.z, rank); F.push(face.x, face.y, face.z, bough ? 1 : 0); if (form) for (let k = 0; k < 4; k++) { B0.push(bough ? bough[k] : 0); B1.push(bough ? bough[k + 4] : 0); } P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z); U.push(u, v); C.push(c[0], c[1], c[2]); I.push(info[0], info[1], info[2], info[3]); };
  const aoAt = (p: V) => { const r = Math.hypot(p.x, (p.y - cc.y) * .8, p.z) / Math.max(1.5, h.R), lowFade = Math.min(1, .62 + p.y / (h.H * .55)); return Math.min(1, (.34 + .78 * Math.pow(Math.min(1, r), 1.2))) * lowFade; };
  /** tapered tube along pts */
  function tube(pts: V[], rad: number[], lvl: number, sway: number) {
    const REP = Math.max(1, Math.round(2 * Math.PI * rad[rad.length >> 1] * GIRTH / BARK_M)), S = bough ? (lod || rad[0] < .05 ? 3 : 4) : sides(lvl), base = P.length / 3, up = new THREE.Vector3(0, 1, 0); let prevU = new THREE.Vector3(1, 0, 0), dist = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], t = b.clone().sub(a).normalize(); if (i) dist += pts[i].distanceTo(pts[i - 1]);
      const u = prevU.clone().addScaledVector(t, -prevU.dot(t)); if (u.lengthSq() < 1e-6) u.copy(up).cross(t); u.normalize(); prevU = u; const w = new THREE.Vector3().crossVectors(t, u);
      for (let j = 0; j <= S; j++) { const ang = (j / S) * Math.PI * 2, n = u.clone().multiplyScalar(Math.cos(ang)).addScaledVector(w, Math.sin(ang)), root = lvl ? 0 : Math.exp(-Math.max(0, pts[i].y) / .24), p = pts[i].clone().addScaledVector(n, rad[i] * (1 + root * (.13 * Math.cos(3 * ang + eph[0]) + .1 * Math.cos(2 * ang + eph[1])))); vtx(p, n, (j / S) * REP, dist / BARK_M, barkTone(h, pts[i].y), [h.bark, lvl === 0 ? (form ? (h.cell === 15 ? .3 : h.cell === 8 ? .55 : .75) + .2 * (pts[i].y / h.H) /* deep inside its boughs */ : .8 + .2 * (pts[i].y / h.H)) : Math.min(1, lvl > 1 ? aoAt(pts[i]) * .7 : (aoAt(pts[i]) + .15) * (1 - .5 * i / pts.length)) /* twigs inside a crown are dark against the leaves, not pale rods */, Math.min(1, sway * (lvl === 0 ? Math.pow(Math.max(0, pts[i].y) / pts[pts.length - 1].y, 2) * .2 : .35 + .65 * i / (pts.length - 1))), 0], n.clone().multiplyScalar(rad[i]), GIRTH); }
    }
    for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < S; j++) { const a = base + i * (S + 1) + j, b = a + 1, c = a + S + 1, d = c + 1; X.push(a, b, c, b, d, c); tris += 2; wood += 2; }
    for (const p of pts) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); maxR = Math.max(maxR, Math.hypot(p.x, p.z)); }
  }
  /** one leaf-cluster card: twig base at `at`, long axis along `ax`, flat face turned by `faceHint` */
  function card(at: V, ax: V, faceHint: V, size: number, cell: number, r: () => number, sway: number, br: number, early: number[]) {
    const f = faceHint.clone().addScaledVector(ax, -faceHint.dot(ax)); if (f.lengthSq() < 1e-4) f.set(0, 1, 0).addScaledVector(ax, -ax.y); f.normalize(); // card normal, perpendicular to axis
    const s = f.clone().cross(ax).normalize(), c = at.clone().addScaledVector(ax, size * .32), ao = h.exc ? .22 + .78 * aoAt(c) : aoAt(c), sh = .8 + .35 * r(); if (ao < .3 && r() < .5) return;
    const col = (cell & 3) / 4, row = cell >> 2, e = .004, u0 = col + e, u1 = col + .25 - e, v0 = 1 - (row + 1) / 4 + e, v1 = 1 - row / 4 - e, flip = r() < .5, rnd = .55 * (1 - Math.min(1, .62 * c.y / h.H + .38 * Math.hypot(c.x, c.z) / h.R)) + .3 * br + .15 * r(), base = P.length / 3;
    const info = [10 + cell, ao, sway, rnd], rgb = [sh, sh, sh], rank = r(), mid = at.clone().addScaledVector(ax, size * .42), n = new THREE.Vector3(), off = new THREE.Vector3();
    for (const [i, j] of [[-.5, 0], [.5, 0], [-.5, 1], [.5, 1]]) {
      const p = at.clone().addScaledVector(s, i * size).addScaledVector(ax, j * size - size * .08); off.copy(p).sub(mid);
      // the normal follows the crown volume and opens like a cushion over the card, so light runs softly over a cluster instead of switching from card to card
      n.copy(p).sub(cc).multiply(NSQ).normalize().multiplyScalar(.75).addScaledVector(off, .28 / size).addScaledVector(f, f.y < 0 ? -.12 : .12).normalize();
      vtx(p, n, (i < 0) !== flip ? u0 : u1, j ? v1 : v0, rgb, info, off, rank, f);
    }
    early.push(rnd, base);
    X.push(base, base + 1, base + 2, base + 1, base + 3, base + 2); tris += 2; for (const p of [c]) { maxY = Math.max(maxY, p.y + size * .5); maxR = Math.max(maxR, Math.hypot(p.x, p.z) + size * .5); }
  }
  /** a spray of a conifer: its foot stays on the bough whatever its size */
  function spray(at: V, ax: V, f: V, light: V, size: number, ao: number, sway: number, rank: number, rnd: number, sh: number, flip: boolean, scale: number, comb = 0) {
    const half = h.cell === 8, wide = half ? .5 : 1, s = f.clone().cross(ax).normalize(), col = (h.cell & 3) / 4, row = h.cell >> 2, e = .004, u0 = col + (comb ? .125 + e * .5 : e), u1 = col + (half && !comb ? .125 - e * .5 : .25 - e), v0 = 1 - (row + 1) / 4 + e, v1 = 1 - row / 4 - e, base = P.length / 3, n = new THREE.Vector3(), off = new THREE.Vector3();
    if (comb) { if (s.y > 0) s.negate(); flip = false; } // twigs hang down
    for (const [i, j] of [[-.5, 0], [.5, 0], [-.5, 1], [.5, 1]]) {
      off.copy(s).multiplyScalar((comb ? (i + .39) * comb : i) * wide * size * scale).addScaledVector(ax, (j - .02) * size * scale); n.copy(light).addScaledVector(off, .22 / (size * scale)).normalize();
      vtx(at.clone().add(off), n, (i < 0) !== flip ? u0 : u1, j ? v1 : v0, [sh, sh, sh], [10 + h.cell, ao, sway, rnd], off, rank, f);
    }
    X.push(base, base + 1, base + 2, base + 1, base + 3, base + 2); tris += 2; const end = at.clone().addScaledVector(ax, size * scale); maxY = Math.max(maxY, end.y); maxR = Math.max(maxR, Math.hypot(end.x, end.z) + size * .15);
  }
  const early: number[] = []; // [score, first vertex] of every card: which leaves turn first
  const NSQ = new THREE.Vector3(1, .75, 1);
  const gold = 2.399963, rotAbout = (d: V, axis: V, a: number) => d.clone().applyAxisAngle(axis, a);
  /** grow a branch; pts are generated with upward then drooping curvature and cut where they leave the crown envelope */
  function branch(p0: V, dir: V, len: number, r0: number, lvl: number, sd: number, sway: number, tone = -1) {
    const r = rngOf(sd), own = r(), brR = tone < 0 ? own : .7 * tone + .3 * own, crook = 1.25 * (h.crook ?? 1.5), pts: V[] = [p0.clone()], dirs: V[] = [dir.clone()], n = Math.max(lvl >= 3 || lod ? 2 : 3, Math.round(len / (lod ? (lvl === 1 ? 2.6 : 3.2) : lvl === 1 ? 1.1 : 1.45))), d = dir.clone().normalize(), p = p0.clone(), step = len / n;
    // the bends belong to places along the branch, not to its points: both levels of detail bend the same way
    const wp = [r() * 6.28, r() * 6.28, r() * 6.28, r() * 6.28], wob = (i: number, k: number) => { const s = i * step; return Math.sin(s * 1.1 + wp[k]) + .8 * Math.sin(s * 2.3 + wp[(k + 1) % 4]); };
    for (let i = 1; i <= n; i++) {
      const t = i / n; d.y += (h.up * (1 - t) * .35 - h.grav * t * t * (lvl ? .45 : 0) * (h.exc ? 1 : 1)) * step * .35 + (wob(i, 0) * .022) * crook * step; d.x += wob(i, 1) * .034 * crook * step; d.z += wob(i, 2) * .034 * crook * step; d.normalize(); p.addScaledVector(d, step);
      if (lvl > 0 && (Math.hypot(p.x, p.z) > env(p.y) * lob(p.y, Math.atan2(p.z, p.x)) * 1.06 || p.y > h.H * 1.01 || p.y < h.H * .05)) { if (i < 3) return; break; } pts.push(p.clone()); dirs.push(d.clone());
    }
    if (pts.length < 3) return;
    const rad = pts.map((_, i) => Math.max(h.exc ? .024 : .016, r0 * (1 - .88 * Math.pow(i / (pts.length - 1), .85)) * (1 + (h.exc ? 0 : .42) * Math.exp(-i * step / (2.5 * r0)))));
    tube(pts, rad, lvl, sway); const total = pts.length - 1;
    const lenA = pts.reduce((s, q, i) => s + (i ? q.distanceTo(pts[i - 1]) : 0), 0), pick = (t: number) => { const f = t * total, i = Math.min(total - 1, Math.floor(f)), k = f - i; return { p: pts[i].clone().lerp(pts[i + 1], k), d: dirs[i].clone().lerp(dirs[i + 1], k).normalize(), r: rad[i] * (1 - k) + rad[i + 1] * k }; };
    // children
    const nc = [0, h.n2, h.n3, 0][lvl], ang = [0, h.a2, h.a3, 0][lvl], lf = [0, h.l2, h.l3, 0][lvl];
    if (lvl < maxLvl && nc > 0) {
      const cnt = Math.max(2, Math.round(nc * (lvl === 2 ? .65 : 1) * Math.min(1.4, lenA / (lvl === 1 ? 6 : 3))));
      for (let k = 0; k < cnt; k++) {
        const t = .22 + .76 * ((k + r()) / cnt), q = pick(t), az = k * gold + r() * .8, a = ang * (.7 + .5 * r()), ax = new THREE.Vector3().crossVectors(q.d, new THREE.Vector3(0, 1, 0)); if (ax.lengthSq() < 1e-4) ax.set(1, 0, 0); ax.normalize();
        const twin = k === 0 && lvl === 1 && !h.exc; // limbs of broad trees part into two nearly equal ones
        const nd = rotAbout(rotAbout(q.d, ax, twin ? a * .55 : a), q.d, az); nd.y += .12 * h.up; nd.normalize();
        branch(q.p, nd, lenA * lf * (1 - .45 * t) * (.7 + .6 * r()) * (twin ? 1.35 : 1), q.r * (twin ? .82 : .55 + .2 * r()), lvl + 1, hash(sd, k + 17), sway, brR);
      }
    }
    // leaf cards on the outer part of the last two wood levels
    if (!source && (lvl >= maxLvl - 1 || (lvl === 1 && !h.exc)) && (h.cd > 0 || h.tips)) { // on a big limb only a few, towards its end: they hide where it is cut off
      const cnt = h.tips ? (lvl === maxLvl ? 11 : lvl === 1 ? 9 : 0) : Math.round(lenA * h.cd * 1.2 * (lvl === maxLvl ? 1 : lvl === 1 ? .28 : .5)), q0 = h.tips ? .98 : lvl === 1 && !h.exc ? .5 : .3;
      for (let k = 0; k < cnt; k++) {
        const t = h.tips ? .42 + .57 * Math.sqrt((k + r()) / cnt) /* needles along the outer half of a bough: tufts at the tips alone hung in the air */ : q0 + (1 - q0) * ((k + r()) / cnt), q = pick(Math.min(.999, t)), jit = new THREE.Vector3(r() - .5, r() - .5, r() - .5).multiplyScalar(leafCard * .5), out = q.p.clone().sub(cc).normalize();
        const ax = q.d.clone().multiplyScalar(.6).add(new THREE.Vector3(r() - .5, (r() - .5) * .8, r() - .5).multiplyScalar(1.2)).addScaledVector(out, .5).normalize();
        const faceHint = new THREE.Vector3(r() - .5, .5 + r(), r() - .5).addScaledVector(out, .6 + (h.exc ? 0 : .4));
        card(q.p.clone().add(jit), h.exc ? q.d.clone().lerp(new THREE.Vector3(0, -.15, 0), .2).normalize() : ax, h.exc ? new THREE.Vector3(r() * .6 - .3, 1, r() * .6 - .3) : faceHint, leafCard * (.86 + .28 * r()), r() < .3 ? h.alt : h.cell, r, sway, brR, early);
      }
    }
  }
  // trunk
  const r0 = rngOf(seed), yTop = h.exc ? h.H * .985 : h.H * h.fork, tp: V[] = [], tr: number[] = [], lean = new THREE.Vector2((r0() - .5) * .09 * yTop * (h.exc ? .25 : 1), (r0() - .5) * .09 * yTop * (h.exc ? .25 : 1)), ph = r0() * 6.28; // at most 2.5 degrees each way: street and campus trees are staked and pruned
  const low = [-.35, .02, .2, .5, 1], ys = [...low, ...Array.from({ length: Math.max(2, Math.round((yTop - 1) / 1.5)) }, (_, i, a = Math.max(2, Math.round((yTop - 1) / 1.5))) => 1 + (yTop - 1) * (i + 1) / a)], nT = ys.length - 1 + (h.exc ? 0 : 2);
  /** the trunk's axis and radius at a height */
  const axisAt = (y: number) => { const t = Math.max(0, y) / yTop; return new THREE.Vector3(lean.x * t * t + Math.sin(t * 5 + ph) * .22 * h.tr * t, y, lean.y * t * t + Math.cos(t * 4.3 + ph) * .22 * h.tr * t); }, girthAt = (y: number) => { const t = Math.max(0, y) / yTop; return h.tr * (h.exc ? 1 - .93 * Math.pow(t, .8) : 1 - .34 * t); };
  for (const y of ys) { tp.push(axisAt(y)); tr.push(girthAt(y) * (1 + .5 * Math.exp(-Math.max(0, y) / .24))); }
  if (!h.exc) for (const [up, k] of [[.5, .72], [.8, .08]]) { tp.push(axisAt(yTop).setY(yTop + up * girthAt(yTop))); tr.push(girthAt(yTop) * k); } // a rounded crotch, not a cut pipe
  if (lod && form) { const some = (_: unknown, i: number) => i < 2 || i % 3 === 0 || i === tp.length - 1, r2 = tr.filter(some); tube(tp.filter(some), r2, 0, 1); } else tube(tp, tr, 0, 1);
  const made: Bough[] = [];
  if (form) { // conifers: the same boughs in both levels; the reduced tree keeps every few-th spray, larger, and the stems of the longer boughs
    const r = rngOf(hash(seed, 311)), list = full?.boughs ?? boughs(form, h.H, h.R, h.tr, leafCard, axisAt, r), every = lod ? KEEP[form] : 1; let pass = 0, k = 0;
    for (const b of list) {
      if ((++k & 7) === 0) yield; if (!lod) made.push(b);
      const foot = b.pts[0], tip = b.pts[b.pts.length - 1].clone(); let low = 1e9; for (const s of b.sprays) low = Math.min(low, s.at.y + Math.min(0, s.ax.y) * s.size - (s.comb ? .45 * s.comb : .12) * s.size);
      { const d = new THREE.Vector3(tip.x - foot.x, 0, tip.z - foot.z), l = d.length() || 1; let far = l; d.divideScalar(l); for (const s of b.sprays) far = Math.max(far, (s.at.x + s.ax.x * s.size - foot.x) * d.x + (s.at.z + s.ax.z * s.size - foot.z) * d.z); tip.addScaledVector(d, Math.min(1, far - l)); }
      bough = [foot.x, foot.y, foot.z, low, tip.x, tip.y, tip.z, 0];
      if (!lod) tube(b.pts, b.rad, 1, 1); else if (k % 3 === 0 && foot.distanceTo(b.pts[b.pts.length - 1]) > h.R * .3) tube([b.pts[0], b.pts[b.pts.length - 1]], [b.rad[0], b.rad[b.rad.length - 1]], 1, 1);
      for (const s of b.sprays) { const rank = r(), rnd = r(), sh = .84 + .3 * r(), flip = r() < .5; if (lod) { pass += 1 / every; if (pass < 1) continue; pass -= 1; } spray(s.at, s.ax, s.face, s.n, s.size, s.ao, .35 + .65 * s.t, rank, .02 + .96 * rnd, sh, flip, lod ? MID_CARD_SCALE * .92 : 1, s.comb); }
    }
    bough = null;
  }
  const nB = form ? 0 : lod && h.exc ? Math.ceil(h.n1 * .5) : h.n1;
  for (let i = 0; i < nB; i++) {
    yield;
    const r = rngOf(hash(seed, i + 101)); let y: number, a: number, len: number, rr: number;
    if (h.exc) { // whorled around a single leader, longest at the lower third
      const tt = (i + r() * .8) / nB; y = h.H * (h.fork + (1 - h.fork) * tt * .96); a = h.a1[0] + (h.a1[1] - h.a1[0]) * (.15 + .85 * tt); len = Math.max(.5, env(y) * (.85 + .3 * r()) / Math.sin(Math.min(1.45, a)) * .95); rr = tr[0] * (.2 - .12 * tt);
      const base = axisAt(y); branch(new THREE.Vector3(base.x, y, base.z), new THREE.Vector3(Math.sin(a) * Math.cos(i * gold), Math.cos(a), Math.sin(a) * Math.sin(i * gold)), len, Math.max(.025, rr), 1, hash(seed, i + 7), 1); continue;
    }
    const u = r(), lead = i < Math.max(2, nB * .35); a = lead ? h.a1[0] + (h.a1[1] - h.a1[0]) * .45 * u : h.a1[0] + (h.a1[1] - h.a1[0]) * (.4 + .6 * u); y = h.H * h.fork * (lead ? 1 : .64 + .36 * (1 - a / h.a1[1] * .8)); y = Math.min(y, yTop);
    const base = axisAt(y), az = i * gold + r() * .6, hereR = env(h.H * (h.fork + .35)) || h.R;
    len = (lead ? (h.H - y) * 1.05 / Math.max(.55, Math.cos(a)) * .85 : hereR * 1.05 / Math.max(.45, Math.sin(a)) * .9) * h.l1 * (.8 + .35 * r()); len = Math.min(len, h.R * 1.9);
    branch(new THREE.Vector3(base.x, y, base.z), new THREE.Vector3(Math.sin(a) * Math.cos(az), Math.cos(a), Math.sin(a) * Math.sin(az)), len, Math.max(h.tr * (lead ? .56 : .42) * (.8 + .3 * r()), Math.min(h.tr * .6, len * .02)), 1, hash(seed, i + 7), 1);
  }
  if (!source && !form) { // the top and the outside of a crown turn first, whole boughs before single leaves; the score becomes a rank, so an amount of .3 turns 30 % of the leaves of any tree
    const o = Array.from({ length: early.length / 2 }, (_, i) => i).sort((a, b) => early[a * 2] - early[b * 2]);
    o.forEach((c, k) => { for (let j = 0; j < 4; j++) I[(early[c * 2 + 1] + j) * 4 + 3] = .02 + .96 * k / o.length; });
  }
  if (source && !form) {
    // Keep a deterministic subset of the original foliage across the whole crown.
    // Scaling the retained cards around their centres gives comparable foliage
    // coverage while the photo atlas keeps each leaf at the same physical size.
    const pos = source.geo.getAttribute('position'), normals = source.geo.getAttribute('normal');
    const uv = source.geo.getAttribute('uv'), color = source.geo.getAttribute('color'), info = source.geo.getAttribute('aInfo');
    const idx = source.geo.index!.array, pickLeaf = rngOf(hash(seed, 81));
    const offs = source.geo.getAttribute('aOff'), faces = source.geo.getAttribute('aFace');
    const point = new THREE.Vector3(), center = new THREE.Vector3(), normal = new THREE.Vector3(), off = new THREE.Vector3(), face = new THREE.Vector3();
    let taken = 0;
    const keep = .37;
    for (let k = 0; k < idx.length; k += 3) {
      const a = idx[k];
      if (info.getX(a) < 5) continue;
      k += 3; if ((++taken & 255) === 0) yield;
      if (pickLeaf() >= keep) continue;
      const base = P.length / 3;
      center.fromBufferAttribute(pos, a).sub(off.fromBufferAttribute(offs, a)); face.fromBufferAttribute(faces, a);
      const rank = pickLeaf();
      for (let j = a; j <= a + 3; j++) {
        point.fromBufferAttribute(pos, j).sub(center).multiplyScalar(MID_CARD_SCALE).add(center);
        normal.fromBufferAttribute(normals, j);
        vtx(point, normal, uv.getX(j), uv.getY(j), [color.getX(j), color.getY(j), color.getZ(j)],
            [info.getX(j), info.getY(j), info.getZ(j), info.getW(j)], off.copy(point).sub(center), rank, face);
        maxY = Math.max(maxY, point.y);
        maxR = Math.max(maxR, Math.hypot(point.x, point.z));
      }
      X.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      tris += 2;
    }
  }
  yield;
  // exc species: cards along whorls only; the leader tip gets a final tuft
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aInfo', new THREE.Float32BufferAttribute(I, 4)); g.setAttribute('aOff', new THREE.Float32BufferAttribute(O, 4)); g.setAttribute('aFace', new THREE.Int8BufferAttribute(F.map((v) => Math.round(v * 127)), 4, true)); g.setIndex(X);
  if (form) { g.setAttribute('aBough0', new THREE.Float32BufferAttribute(B0, 4)); g.setAttribute('aBough1', new THREE.Float32BufferAttribute(B1, 4)); }
  void ex; g.computeBoundingSphere();
  return { geo: g, w: Math.max(h.R * 1.9, maxR * 2) * 1.04, h: Math.max(h.H, maxY) * 1.03, cy: cc.y, tris, wood, trunkSegments: nT, boughs: made };
}
