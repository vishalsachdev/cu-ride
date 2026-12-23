import { M, type Builder, type Mat } from './core_kit';
import type { Shell } from './core_shell';
/** Entrances and signature fronts for the campus halls. Positions come from the footprint (the longest wall that faces the named direction, or the
 *  wall nearest a given point), so they follow the data. Forms follow public photographs of each building (Wikimedia Commons; the University's
 *  building pages): a pedimented limestone porch, a round-arched Romanesque porch, a limestone pavilion with a balustrade, a glazed atrium. */
export interface Front { x: number; z: number; nx: number; nz: number; ang: number; L: number }
/** the point on an outer wall nearest `at`, or the middle of the longest outer wall whose outward normal points along `face` */
export function frontOf(sh: Shell, o: { face?: [number, number]; at?: [number, number]; t?: number }): Front | null {
  const r = sh.rings[0].r; let best: Front | null = null, score = -1;
  if (o.at) { const q = sh.nearest(o.at[0], o.at[1]); return { x: q.x, z: q.z, nx: -q.nx, nz: -q.nz, ang: Math.atan2(-q.nx, -q.nz), L: 0 }; }
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1], L = Math.hypot(bx - ax, bz - az); if (L < 8) continue;
    const [nx, nz] = sh.outward(0, ax, az, bx, bz), d = nx * o.face![0] + nz * o.face![1]; if (d < .85) continue;
    if (L > score) { score = L; const t = o.t ?? .5; best = { x: ax + (bx - ax) * t, z: az + (bz - az) * t, nx, nz, ang: Math.atan2(nx, nz), L }; }
  }
  return best;
}
const stone = M.stone(0xd2c6a8), stoneD = M.stone(0xb7aa8c), white = M.paint(0xeeeadd), wood = M.paint(0x2a1f17), brass = M.copper(0xb08a3c);
function steps(B: Builder, w: number, d: number, n: number, mat: Mat) { for (let i = 0; i < n; i++) B.box(0, -(n - i) * .17, (n - i) * .0 + i * .0, w + (n - i) * .9, .17 * (n - i), d + (n - i) * .45 + .3, mat); }
/** a stone porch standing out from the wall: two piers and a header around a recessed door, optional free columns and a pediment */
export function porch(B: Builder, f: Front, y: number, o: { w: number; h: number; depth: number; arch: 'round' | 'seg' | 'none'; cols?: number; r?: number; order?: string; pediment?: boolean; step?: number; parapet?: boolean; mat?: Mat; tymp?: Mat }) {
  const m = o.mat ?? stone, pw = .75, hw = o.w / 2, hh = o.h + (o.arch === 'round' ? 0 : .0), top = o.h + 1.0, d = o.depth, n = o.step ?? 4;
  B.push(f.x, y, f.z, f.ang);
  steps(B, o.w + pw * 2, d, n, stoneD); B.box(0, 0, d / 2 - .05, o.w + pw * 2 + .6, .12, d + .4, stoneD);
  for (const s of [-1, 1]) B.box(s * (hw + pw / 2), 0, d / 2 - .05, pw, top, d, m);              // piers
  B.box(0, o.h, d / 2 - .05, o.w + pw * 2, top - o.h, d, m);                                        // header over the door
  B.box(0, top, d / 2 - .05, o.w + pw * 2 + .5, .35, d + .35, m); B.box(0, top + .35, d / 2 - .05, o.w + pw * 2 + .25, .18, d + .15, stoneD); // cornice
  if (o.parapet && !B.lod) for (let i = -Math.floor((o.w + pw * 2) / .6 / 2); i <= Math.floor((o.w + pw * 2) / .6 / 2); i++) B.box(i * .6, top + .53, d - .2, .22, .85, .22, white); // balusters
  if (o.parapet) B.box(0, top + 1.38, d - .2, o.w + pw * 2 + .1, .16, .4, m);
  if (!B.lod) {
    B.window(0, 0, d, 0, o.w, o.h, m, { arch: o.arch, trim: m, bars: false, dark: M.glass(0x1c1612), depth: Math.min(d - .15, .7), sill: false });
    B.box(0, .0, d - .4, o.w * .5, o.h - (o.arch === 'round' ? o.w * .5 : .5), .08, wood); // door leaves seen through the opening
  } else B.quad([-hw, 0, d + .01], [hw, 0, d + .01], [hw, o.h, d + .01], [-hw, o.h, d + .01], M.glass(0x1c1612));
  const c = o.cols ?? 0, r = o.r ?? .42;
  for (let i = 0; i < c; i++) { const x = -hw - pw / 2 + ((o.w + pw) * i) / Math.max(1, c - 1); B.column(x, d + .9, 0, top + .1, r, white, o.order ?? 'ionic'); }
  if (c) { B.box(0, top + .1, d / 2 + .5, o.w + pw * 2 + 1.6, .9, d + 1.6, m); }
  if (o.pediment) B.pediment(0, top + (c ? 1.0 : .53), d + .5 - 0, o.w + pw * 2 + 1.2, Math.min(2.4, o.w * .22), d + .8, m, o.tymp ?? stoneD);
  B.pop();
}
/** a glazed entrance block: curtain wall in a steel grid, a canopy and a roof of glass (atrium) or a slab */
export function glassFront(B: Builder, f: Front, y: number, o: { w: number; h: number; depth: number; mullion?: number; roof?: 'slab' | 'lean' | 'gable'; floors?: number; tint?: number }) {
  const g = M.glass(o.tint ?? 0x2f4a5e), steel = M.paint(0x3b3f44), conc = M.concrete(0xc4c0b6), hw = o.w / 2, d = o.depth, mu = o.mullion ?? 1.5, nf = o.floors ?? 1;
  B.push(f.x, y, f.z, f.ang);
  B.box(0, -.25, d / 2, o.w + .6, .3, d + .6, conc);                                                // base slab
  B.quad([-hw, 0, d], [hw, 0, d], [hw, o.h, d], [-hw, o.h, d], g);                                // front glass
  B.quad([hw, 0, d], [hw, 0, 0], [hw, o.h, 0], [hw, o.h, d], g, .8); B.quad([-hw, 0, 0], [-hw, 0, d], [-hw, o.h, d], [-hw, o.h, 0], g, .8);
  if (!B.lod) {
    const nm = Math.max(2, Math.round(o.w / mu));
    for (let i = 0; i <= nm; i++) { const x = -hw + (o.w * i) / nm; B.box(x, 0, d + .03, .12, o.h, .14, steel); }
    for (let k = 0; k <= nf * 2; k++) B.box(0, (o.h * k) / (nf * 2), d + .03, o.w, .1, .16, steel);   // transoms
    for (const s of [-1, 1]) for (let i = 1; i < 4; i++) B.box(s * hw, 0, (d * i) / 4, .12, o.h, .12, steel);
    B.box(0, 0, d + .02, 2.4, 2.3, .1, M.glass(0x0e1a24)); B.box(0, 2.3, d + .02, 2.4, .1, .16, steel);   // door frame
    B.box(0, 2.9, d + .6, o.w * .5, .15, 1.6, conc); for (const s of [-1, 1]) B.box(s * o.w * .24, 2.3, d + 1.3, .08, .62, .08, steel); // canopy over the door
  }
  const top = o.h;
  if (o.roof === 'lean') { B.face([[-hw, top, d], [hw, top, d], [hw, top + 3.2, 0], [-hw, top + 3.2, 0]], g); B.quad([-hw, top, d], [-hw, top + 3.2, 0], [-hw, top, 0], [-hw, top, 0], g, .7); }
  else if (o.roof === 'gable') { B.face([[-hw, top, d], [hw, top, d], [hw, top + 2.6, d / 2], [-hw, top + 2.6, d / 2]], g); B.face([[hw, top, 0], [-hw, top, 0], [-hw, top + 2.6, d / 2], [hw, top + 2.6, d / 2]], g); B.faceN([[-hw, top, d], [-hw, top, 0], [-hw, top + 2.6, d / 2]], -1, 0, 0, g, .8); B.faceN([[hw, top, d], [hw, top, 0], [hw, top + 2.6, d / 2]], 1, 0, 0, g, .8); }
  else { B.box(0, top, d / 2, o.w + .4, .3, d + .4, conc); }
  B.pop();
}
