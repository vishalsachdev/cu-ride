import { M, rng, type Builder, type Mat } from './core_kit';
import type { Mask, Shell, Style } from './core_shell';
import { frontOf, glassFront, porch } from './core_entries';
/** One entry per campus-core landmark. `style` drives the shared shell (walls from the footprint, roof and wall tops from lidar, windows
 *  from the storey height); `masks` flatten lidar spikes where a hand-built tower, dome or cupola stands; `extras` adds those parts.
 *  Colours and forms come from public photographs and the campus histories named in each comment. */
export interface Spec { style: Style; masks?: Mask[]; extras?: (B: Builder, sh: Shell, lod: boolean) => void; custom?: (B: Builder, rec: { ring: number[]; y: number }, lod: boolean) => void }
const limestone = M.stone(0xd4c9ae), white = M.paint(0xece7da), slate = M.slate(0x5a5855), flatRoof = M.flat(0x5d5c58);
const base = (b = 0xb9ab8c) => M.stone(b);
/** hexastyle-style portico: `n` columns across width w, front plane at local z = 0 facing +z, steps in front. Everything in the builder's current frame. */
function portico(B: Builder, cx: number, y: number, cz: number, rot: number, w: number, n: number, h: number, r: number, order: string, o: { depth?: number; rise?: number; steps?: number; mat?: Mat; pedimentTop?: number } = {}) {
  const mat = o.mat ?? white, depth = o.depth ?? 3, rise = o.rise ?? w * .12, steps = o.steps ?? 3, ent = 1.5;
  B.push(cx, y, cz, rot);
  for (let i = 0; i < steps; i++) B.box(0, -(steps - i) * .17 - .17 + (steps * .17 - steps * .17), (i + 1) * .45 - .2, w + 1.4 + (steps - i) * .5, (steps - i) * .17 + .17, depth + 1.2 + (steps - i) * .9, base(0xb8b0a0));
  for (let i = 0; i < n; i++) { const x = -w / 2 + r * 1.4 + (w - r * 2.8) * i / (n - 1); B.column(x, depth - .9, 0, h, r, mat, order); if (i === 0 || i === n - 1) B.column(x, -.2, 0, h, r, mat, order); }
  B.box(0, h, depth / 2 - .35, w + 1.2, ent, depth + 1.5, mat); // entablature (architrave, frieze, cornice as one block with a projecting cornice below)
  B.box(0, h + ent * .72, depth / 2 - .35, w + 1.9, ent * .28, depth + 2.1, limestone);
  B.pediment(0, h + ent, depth + .7, w + 1.3, rise, depth + 1.2, limestone, M.stone(0xcfc3a6));
  B.pop();
}
/** small Georgian cupola: square base, eight-column lantern, dome, spire. `y` is the ridge height it sits on. */
function cupola(B: Builder, cx: number, y: number, cz: number, s: number, lod: boolean) {
  const dome = M.copper(0x6aa592);
  B.box(cx, y, cz, 5.6 * s, 2.0 * s, 5.6 * s, white); B.box(cx, y + 2.0 * s, cz, 6.2 * s, .35 * s, 6.2 * s, white);
  B.box(cx, y + 2.35 * s, cz, 4.3 * s, .7 * s, 4.3 * s, white);
  const yd = y + 3.05 * s, rr = 1.9 * s, n = 8;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + Math.PI / 8; B.column(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr, yd, 3.1 * s, .2 * s, white, 'tuscan'); }
  if (!lod) B.lathe(cx, cz, [[rr * .9, yd], [rr * .9, yd + 3.0 * s]], M.glass(0x20262c), 8); // dark lantern core between the columns
  const ye = yd + 3.1 * s; B.box(cx, ye, cz, 5.2 * s, .5 * s, 5.2 * s, white);
  B.lathe(cx, cz, [[2.3 * s, ye + .5 * s], [2.2 * s, ye + .8 * s], [1.8 * s, ye + 1.7 * s], [1.1 * s, ye + 2.4 * s], [.5 * s, ye + 2.8 * s], [.3 * s, ye + 3.0 * s]], dome, lod ? 10 : 20);
  B.lathe(cx, cz, [[.28 * s, ye + 3.0 * s], [.1 * s, ye + 3.4 * s], [.06 * s, ye + 5.4 * s], [.001, ye + 5.9 * s]], white, 6);
}
export const SPECS: Record<string, Spec> = {
  // Altgeld Hall (Nathan Ricker, 1897): Romanesque Revival, red brick with sandstone trim, slate roofs, 40 m bell tower (OSM building:part h=40).
  'Altgeld Hall': {
    masks: [{ x0: 7.4, x1: 16.6, z0: 29, z1: 40, cap: 17.4 }],
    extras: (B, sh, lod) => { altgeldTower(B, sh.rec.y, lod); if (!lod) altgeldPortal(B, sh.rec.y); },
    style: { wall: M.brick(0x8a4030), base: base(0xb99a72), trim: M.stone(0xcdb48c), roof: M.slate(0x5a5855), flat: flatRoof, sh: 3.9, plinth: 1.3, bay: 3.8, ww: 1.3, wh: 2.5, sill: 1, cornice: .5, arch: (k) => (k === 0 ? 'round' : 'seg'), stringCourse: [5.2, 9.1] },
  },
  // Foellinger Auditorium (Beaux-Arts, 1907, Charles Platt plan): brick rotunda under a copper dome with finial, tall portico on the north (Quad) front.
  'Foellinger Auditorium': {
    masks: [{ x0: 83, x1: 124, z0: 418.8, z1: 446.5, cap: 17.7 }],
    extras: (B, sh, lod) => foellinger(B, sh.rec.y, lod),
    style: { wall: M.brick(0x9a5a42), base: base(), trim: limestone, roof: M.slate(0x5a5855), flat: flatRoof, sh: 4.6, plinth: 1.2, bay: 4.0, ww: 1.5, wh: 2.9, sill: 1.1, cornice: .6, arch: (k) => (k === 0 ? 'round' : 'none'), stringCourse: [5.8] },
  },
  'Illini Union': {
    masks: [{ x0: 96.5, x1: 105, z0: 11, z1: 21, cap: 22.6 }, { x0: 97.5, x1: 106.5, z0: 80, z1: 90, cap: 22.6 }],
    extras: (B, sh, lod) => { const y = sh.rec.y; cupola(B, 100.7, y + 22.5, 16.2, 1, lod); cupola(B, 102.1, y + 22.5, 85.1, 1, lod);
      // Green Street and the Wright Street court both have columned porticoes.
      portico(B, 100.0, y, -.25, Math.PI, 13.6, 4, 9.6, .5, 'ionic', { depth: 2.6, rise: 2.7, steps: 3 });
      portico(B, 74.3, y, 50.7, -Math.PI / 2, 15.4, 6, 9.6, .5, 'ionic', { depth: 2.6, rise: 2.9, steps: 3 }); },
    style: { wall: M.brick(0x98513a), base: base(0xc2b99f), trim: white, roof: slate, flat: flatRoof, sh: 4.2, plinth: 1.1, bay: 3.7, ww: 1.3, wh: 2.5, sill: 1.0, cornice: .6, stringCourse: [4.6] },
  },
  'Main Library': { extras: (B, sh, lod) => { const f = frontOf(sh, { at: [-59.5, 524.6] }); if (f) porch(B, f, sh.rec.y, { w: 5.2, h: 5.0, depth: 3.4, arch: 'round', cols: 4, r: .36, order: 'ionic', pediment: true }); }, style: { wall: M.brick(0x93502f), base: base(), trim: limestone, roof: slate, flat: flatRoof, sh: 4.4, plinth: 1.2, bay: 3.6, ww: 1.3, wh: 2.6, sill: 1.1, cornice: .6, stringCourse: [5] } },
  'Lincoln Hall': { extras: (B, sh, lod) => { const f = frontOf(sh, { face: [1, 0] }); if (f) porch(B, f, sh.rec.y, { w: 4.0, h: 4.4, depth: 2.2, arch: 'seg', parapet: true }); }, style: { wall: M.brick(0x8e4a35), base: base(), trim: limestone, roof: slate, flat: flatRoof, sh: 4.2, plinth: 1.1, bay: 3.8, ww: 1.3, wh: 2.5, sill: 1.0, cornice: .55, stringCourse: [5.2] } },
  'English Building': { extras: (B, sh, lod) => { const f = frontOf(sh, { face: [1, 0] }); if (f) porch(B, f, sh.rec.y, { w: 3.4, h: 3.9, depth: 2.4, arch: 'none', cols: 2, r: .3, order: 'tuscan', pediment: true }); }, style: { wall: M.brick(0x8a4733), base: base(), trim: limestone, roof: slate, flat: flatRoof, sh: 4.1, plinth: 1.1, bay: 3.6, ww: 1.3, wh: 2.4, sill: 1.0, cornice: .55, stringCourse: [5.1] } },
  'Davenport Hall': { style: { wall: M.brick(0x80402e), base: base(0xaa9a80), trim: M.stone(0xc8b690), roof: slate, flat: flatRoof, sh: 3.8, plinth: 1.1, bay: 3.5, ww: 1.2, wh: 2.3, sill: .95, cornice: .5, arch: (k) => (k === 0 ? 'round' : 'none'), stringCourse: [4.9] } },
  'Noyes Laboratory': { extras: (B, sh, lod) => { const f = frontOf(sh, { face: [-1, 0] }); if (f) porch(B, f, sh.rec.y, { w: 3.6, h: 4.3, depth: 2.4, arch: 'round', parapet: true }); }, style: { wall: M.brick(0x8d4936), base: base(), trim: limestone, roof: slate, flat: flatRoof, sh: 4.0, plinth: 1.1, bay: 3.4, ww: 1.25, wh: 2.4, sill: 1.0, cornice: .5, stringCourse: [5] } },
  'Henry Administration Building': { style: { wall: M.brick(0x92503a), base: base(), trim: limestone, roof: slate, flat: flatRoof, sh: 4.3, plinth: 1.1, bay: 3.7, ww: 1.3, wh: 2.6, sill: 1.1, cornice: .55 } },
  'Harker Hall': { style: { wall: M.brick(0x8a4531), base: base(), trim: limestone, roof: slate, flat: flatRoof, sh: 4.2, plinth: 1.1, bay: 3.5, ww: 1.3, wh: 2.5, sill: 1.0, cornice: .5 } },
  'Natural History Building': { extras: (B, sh, lod) => { const f = frontOf(sh, { face: [-1, 0] }); if (f) porch(B, f, sh.rec.y, { w: 5.0, h: 5.6, depth: 3.0, arch: 'round', mat: M.stone(0xc2a47c), step: 5 }); }, style: { wall: M.brick(0x8f5236), base: base(0xb0a086), trim: M.stone(0xc9b78f), roof: slate, flat: flatRoof, sh: 3.9, plinth: 1.1, bay: 3.4, ww: 1.25, wh: 2.4, sill: 1.0, cornice: .5, arch: (k) => (k === 0 ? 'round' : 'none') } },
  'Engineering Hall': { style: { wall: M.brick(0x8d4a38), base: base(), trim: limestone, roof: slate, flat: flatRoof, sh: 4.3, plinth: 1.1, bay: 3.4, ww: 1.3, wh: 2.6, sill: 1.1, cornice: .5 } },
  'Grainger Engineering Library': { extras: (B, sh, lod) => { const f = frontOf(sh, { face: [0, 1] }); if (f) glassFront(B, f, sh.rec.y, { w: 22, h: 8.4, depth: 3.2, floors: 2, roof: 'slab' }); }, style: { wall: M.brick(0x965a42), base: M.concrete(0xb4b0a6), trim: M.concrete(0xc4c0b6), roof: flatRoof, flat: flatRoof, sh: 4.2, plinth: .6, bay: 3.2, ww: 2.2, wh: 2.6, sill: .9, cornice: .35 } },
  'Beckman Institute': { extras: (B, sh, lod) => { const f = frontOf(sh, { face: [0, 1] }); if (f) glassFront(B, f, sh.rec.y, { w: 26, h: 12.4, depth: 7, floors: 3, roof: 'gable', tint: 0x3a5870 }); }, style: { wall: M.brick(0x8a4a3a), base: M.concrete(0xb4b0a6), trim: M.concrete(0xc4c0b6), roof: flatRoof, flat: flatRoof, sh: 4.2, plinth: .6, bay: 3.0, ww: 2.0, wh: 2.4, sill: 1.0, cornice: .35 } },
  'University of Illinois Observatory': { masks: [{ x0: 188.5, x1: 199, z0: 504.5, z1: 516, cap: 6.2 }], extras: (B, sh, lod) => { const y = sh.rec.y + 6.4; B.lathe(193.6, 510.4, [[3.9, y - .4], [3.9, y + 1.0], [3.6, y + 1.1], [3.5, y + 1.4]], M.stone(0xcfc4aa), 20); B.lathe(193.6, 510.4, [[3.5, y + 1.4], [3.3, y + 2.4], [2.6, y + 3.4], [1.5, y + 4.1], [.5, y + 4.4], [.001, y + 4.45]], M.roofMetal(0x8a9490), lod ? 12 : 28); if (!lod) B.box(193.6, y + 1.4, 509.2, .5, 2.4, 2.4, M.paint(0x3a3b3d)); }, style: { wall: M.brick(0x8a4531), base: base(), trim: limestone, roof: slate, flat: flatRoof, sh: 3.4, plinth: .9, bay: 3.2, ww: 1.1, wh: 1.9, sill: .9, cornice: .4 } },
  'McFarland Memorial Bell Tower': { style: { wall: M.brick(0x8f4b35), base: base(), trim: white, roof: slate, flat: flatRoof, sh: 4, plinth: 1, bay: 3, ww: 1, wh: 2, sill: 1 }, custom: (B, rec, lod) => carillon(B, rec, lod) },
};
/** Altgeld's bell tower: square brick shaft, arched belfry, corbelled parapet with corner pinnacles, slate pyramid (OSM building:part says 40 m, lidar peaks at 42 with the finial). */
function altgeldTower(B: Builder, y: number, lod: boolean) {
  const cx = 12, cz = 35.2, h = 3.8, brick = M.brick(0x8a4030), st = M.stone(0xcdb48c), slt = M.slate(0x5a5855), y0 = y + 17.2, y1 = y + 29.4, y2 = y + 34;
  B.shaft(cx, cz, h, h, y0, y1, brick, { n: 2, w: .95, h: 2.7, yb: y0 + 6.2, arch: 'round', trim: st, glass: M.glass(0x161c24) });
  B.shaft(cx, cz, h + .1, h + .1, y1, y2, brick, { n: 3, w: 1.25, h: 3.4, yb: y1 + 1.1, arch: 'round', trim: st, glass: M.glass(0x0e1114) });
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box(cx + x * h, y0, cz + z * h, .9, y2 - y0, .9, st); // stone quoin piers up the corners
  B.box(cx, y1 - .1, cz, h * 2 + .7, .35, h * 2 + .7, st); B.box(cx, y2 - .1, cz, h * 2 + 1.0, .45, h * 2 + 1.0, st); B.box(cx, y2 + .35, cz, h * 2 + .3, .35, h * 2 + .3, st);
  if (!lod) for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { B.box(cx + x * (h - .2), y2 + .7, cz + z * (h - .2), .9, 1.0, .9, st); B.hip(cx + x * (h - .2), y2 + 1.7, cz + z * (h - .2), .9, .9, 1.1, 0, slt); }
  B.hip(cx, y2 + .7, cz, h * 2 + .2, h * 2 + .2, 6.8, 0, slt, 0, .35);
  B.box(cx, y2 + 7.4, cz, .12, 1.8, .12, st);
}
function foellinger(B: Builder, y: number, lod: boolean) {
  const cx = 102.6, cz = 432.6, copper = M.copper(0x5f9c88), r0 = 16.6, yb = y + 17.7;
  // drum with a stone cornice, then the dome: an ellipsoid 8 m high, ribbed, with a small lantern and a pineapple finial (registrar: 4.5 ft)
  B.lathe(cx, cz, [[r0 + .3, yb - .5], [r0 + .3, yb + .2], [r0 - .2, yb + .2], [r0 - .2, yb + 1.6], [r0 + .4, yb + 1.7], [r0 + .4, yb + 2.0], [r0, yb + 2.0]], limestone, lod ? 24 : 48);
  const prof: [number, number][] = [], n = lod ? 7 : 14; for (let i = 0; i <= n; i++) { const t = (i / n) * (Math.PI / 2) * .96; prof.push([r0 * Math.cos(t), yb + 2.0 + 7.6 * Math.sin(t)]); }
  B.lathe(cx, cz, prof, copper, lod ? 24 : 64, 0, Math.PI * 2, 1, (a) => 1 + .008 * Math.sin(a * 24));
  const yt = yb + 2.0 + 7.6 * Math.sin((Math.PI / 2) * .96), rt = r0 * Math.cos((Math.PI / 2) * .96);
  B.lathe(cx, cz, [[rt + .6, yt - .3], [1.9, yt + .3], [1.7, yt + 2.2], [2.1, yt + 2.5], [1.6, yt + 2.7], [1.1, yt + 3.4], [.3, yt + 3.9]], white, 16);
  B.lathe(cx, cz, [[.2, yt + 3.8], [.55, yt + 4.2], [.6, yt + 4.7], [.3, yt + 5.2], [.001, yt + 5.3]], M.copper(0xb08a3c), 8);
  // north portico on the Quad front: six giant Ionic columns, entablature, pediment, steps. The footprint's north wall is at z = 406.7.
  portico(B, 101.2, y, 406.7, Math.PI, 29.4, 6, 10.6, .62, 'ionic', { depth: 2.6, rise: 3.7, steps: 4 });
  B.box(101.2, y + .5, 406.45, 3.2, 4.8, .25, M.paint(0x2b2118)); for (const dx of [-8.2, 8.2]) B.box(101.2 + dx, y + 1.2, 406.45, 2.2, 4.2, .25, M.paint(0x2b2118)); // doors between the pilasters
}
/** McFarland Memorial Bell Tower (1920s, Georgian Revival), the carillon on the South Quad, 53.6 m by OSM. Modelled whole: podium, brick shaft with quoins and entry porches, arched belfry, octagonal lantern, copper dome. */
function carillon(B: Builder, rec: { ring: number[]; y: number }, lod: boolean) {
  const xs = rec.ring.filter((_, i) => i % 2 === 0), zs = rec.ring.filter((_, i) => i % 2), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, y = rec.y, brick = M.brick(0x8f4b35), st = limestone, dome = M.copper(0x5f9c88), g = M.glass(0x0d1013);
  const hw = 3.9;
  B.box(cx, y - 1.5, cz, 11, 2.7, 11, base(0xb2a68c)); B.box(cx, y + 1.2, cz, 9.4, .5, 9.4, st); // podium and base course
  B.shaft(cx, cz, hw, hw, y + 1.7, y + 22, brick, { n: 0 }); B.shaft(cx, cz, hw - .15, hw - .15, y + 22, y + 38, brick, { n: 1, w: 1.1, h: 3.8, yb: y + 28, arch: 'round', trim: st, glass: g, faces: 'NESW' });
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box(cx + sx * hw, y + 1.7, cz + sz * hw, .8, 36.3, .8, st); // limestone quoins
  B.box(cx, y + 21.9, cz, hw * 2 + .8, .5, hw * 2 + .8, st); B.box(cx, y + 37.8, cz, hw * 2 + .9, .5, hw * 2 + .9, st);
  // entry porches north and south: round-arched doorway under a pediment
  for (const s of [-1, 1]) { const z = cz + s * (hw + 1.1); B.box(cx, y + 1.2, z, 4.6, 6.0, 2.2, st); B.pediment(cx, y + 7.2, z + s * 1.1, 4.8, 1.5, 2.2, st, white, s > 0 ? 0 : Math.PI); B.window(cx, y + 1.4, z + s * 1.12, s > 0 ? 0 : Math.PI, 2.0, 4.4, st, { arch: 'round', trim: st, bars: false, dark: M.glass(0x241a12), depth: .5, sill: false }); }
  // belfry stage: tall round-arched louvres on each face, balustrade, then the lantern
  const yb = y + 38.3; B.shaft(cx, cz, hw - .5, hw - .5, y + 38.3, y + 45.8, brick, { n: 3, w: 1.2, h: 4.8, yb: y + 39.5, arch: 'round', trim: st, glass: g });
  B.box(cx, y + 45.7, cz, hw * 2 + .6, .35, hw * 2 + .6, st);
  if (!lod) { for (let i = -6; i <= 6; i++) for (const s of [-1, 1]) { B.box(cx + i * .62, y + 46.05, cz + s * (hw + .1), .14, .9, .14, white); B.box(cx + s * (hw + .1), y + 46.05, cz + i * .62, .14, .9, .14, white); } B.box(cx, y + 46.95, cz, hw * 2 + .6, .12, hw * 2 + .6, white); }
  const yl = y + 46.1, rl = 2.3; B.box(cx, yl, cz, rl * 2.2, .6, rl * 2.2, white);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; B.column(cx + Math.cos(a) * rl, cz + Math.sin(a) * rl, yl + .6, 2.8, .17, white, 'tuscan'); }
  B.lathe(cx, cz, [[rl * .85, yl + .6], [rl * .85, yl + 3.2]], M.glass(0x1a1f24), 8); B.box(cx, yl + 3.3, cz, rl * 2.4, .45, rl * 2.4, white);
  B.lathe(cx, cz, [[rl * 1.25, yl + 3.75], [rl * 1.15, yl + 4.2], [rl * .8, yl + 5.0], [rl * .4, yl + 5.6], [.2, yl + 5.9]], dome, lod ? 10 : 20);
  B.lathe(cx, cz, [[.22, yl + 5.8], [.08, yl + 6.2], [.05, yl + 7.6], [.001, yl + 8.0]], white, 6);
  void rng;
}

/** The great round-arched entrance at the foot of Altgeld's tower, on the Green Street side: a stone porch with a deep arch and steps. */
function altgeldPortal(B: Builder, y: number) {
  const st = M.stone(0xcdb48c), cx = 12, zf = 30.2, zw = 31.35, hw = 3.1, top = y + 4.7;
  B.holedWall(cx + hw, zf, cx - hw, zf, 0, -1, y, top, st, [{ s: hw, w: 2.9, y0: y + .5, y1: y + 4.3 }]);
  B.oq(cx - hw, zf, cx - hw, zw, -1, 0, y, y, top, top, st); B.oq(cx + hw, zw, cx + hw, zf, 1, 0, y, y, top, top, st);
  B.box(cx, top, (zf + zw) / 2, hw * 2 + .6, .4, zw - zf + .6, st); B.box(cx, top + .4, (zf + zw) / 2, hw * 2 + .3, .25, zw - zf + .3, M.stone(0xb8a07a));
  B.window(cx, y + .5, zf, Math.PI, 2.9, 3.8, st, { arch: 'round', trim: st, bars: false, dark: M.glass(0x1d1814), depth: .8, sill: false });
  for (let i = 0; i < 3; i++) B.box(cx, y - .5 + i * .17, zf - .5 - (2 - i) * .4, hw * 2 + .4 + (2 - i) * .6, .5, 1.2, M.stone(0xb0a58e));
  B.box(cx, y + 4.2, zf - .03, hw * 2 + .4, .45, .25, M.stone(0xdac49c)); // impost course over the arch
}
