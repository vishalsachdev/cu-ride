/** Kit of real shop fronts for streets with a cited table (pipeline/green_street.json -> public/data/fronts.json). Geometry goes into the tile's building mesh: no extra draw call.
 * Everything is measured in the frame of one unit as a person on the pavement sees it: s metres from the LEFT end, n metres out of the wall (negative = into the building), y world height relative to the tile base.
 * Kinds and style codes the fragment shader knows (buildings_shader.ts, kind 4): 0 paint, 150 lit soffit, 160 timber, 200 shop glass with a room behind it, 202 plain dark glass, 204 poster, 205 menu board, 210 light-box face.
 * Parts with detail = true vanish beyond the radius of the building + 70 m. Parallel faces that look the same way stay 2 cm or more apart (tools/bld_coplanar.mjs). */
export type V3 = [number, number, number];
export type Mat = 'paint' | 'brick' | 'dark' | 'stone' | 'wood';
/** Colours are sRGB hex. All fields optional: what the table does not say comes from the kind of business and a fixed seed. */
export interface FrontStyle {
  /** openings from left to right: gN glass with N panes, wN window with a high sill, fN folding door of N leaves, d door, D double door, p pier, sN blank panel */ pat?: string;
  /** depth of the glass behind the wall */ set?: number; /** frame colour */ fr?: string; /** entrance depth */ rd?: number;
  /** base under the glass */ bs?: { h?: number; c?: string; m?: Mat }; /** end piers */ pr?: { w?: number; c?: string; m?: Mat; n?: number }; /** height of the bar under the transom */ tr?: number;
  /** band above the glass */ fa?: { h?: number; c?: string; m?: Mat; n?: number; cap?: string };
  /** name on the band: raised letters, light box, painted, none */ sg?: { t?: 'raise' | 'box' | 'flat' | 'none'; c?: string; bg?: string; h?: number; at?: number; y?: number; T?: string };
  /** sign at right angles to the wall */ bl?: { t?: 'rect' | 'round' | 'tall'; at?: number; c?: string; i?: string; w?: number; h?: number; y?: number; T?: string };
  /** awning or canopy */ aw?: { t: 'slope' | 'round' | 'flat' | 'stripe'; c?: string; c2?: string; d?: number; from?: number; to?: number; each?: 1; y?: number };
  /** blinds: share of the glass, kind 1 roller 2 slats 3 papered over */ bd?: [number, number]; /** posters on the glass */ po?: number; /** menu board by the door */ me?: 1; /** name on the glass */ vi?: 1;
  /** open for business (0 dark) */ lit?: number; /** cut corner entrance at the left or right end */ cor?: 'l' | 'r'; /** rail in front */ rail?: { d: number; c?: string };
  /** theatre canopy: a lit box over the door with the name on three sides */ mq?: { w?: number; d?: number; h?: number; at?: number; c?: string; bg?: string; ink?: string; T?: string };
}
export interface FrontUnit { /** building number */ b: number; /** left and right end, world metres, as seen from the street */ r: [number, number, number, number]; /** 1 retail 2 restaurant 3 office or bank 4 bar 5 salon 6 cafe 7 convenience 8 clothes 9 empty */ k: number; n?: string; /** height of the unit, else the ground floor of the building */ T?: number; f?: FrontStyle }
/** Rows of windows above the ground floor, from the bottom up; the last band goes to the roof. */
export interface Band { rows: number; /** top above the pavement, m */ to?: number; cls?: number; st?: number; c?: string; win?: number; bay?: number; trim?: number; /** a balcony at every n-th bay */ bal?: number; balc?: string; /** a projecting course under the band */ co?: string; /** coloured panels on the piers between the windows, chosen by seed, within the share chr of the front */ chk?: string[]; chr?: [number, number];
  /** pilasters between the windows of the street walls */ pl?: { c?: string; w?: number; n?: number }; /** heads over the windows of the street walls (a arched hood, f flat stone head) and s: a sill */ hd?: { c: string; t: 'a' | 'f'; s?: 1 } }
/** Face of a wall: N E S W, the nearest compass direction it looks to. */
export type Face = 'N' | 'E' | 'S' | 'W';
export const FACES: Record<string, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
export interface FrontBuilding { /** street faces, e.g. "SE": only these walls get cornices, heads and pilasters; the others are side walls (without it every wall is treated alike) */ fs?: string; /** side walls: material, colour, window spacing (none = blank) */ sd?: { st?: number; c?: string; bay?: number };
  /** cornice of the street walls: colour, height, depth, distance of the brackets, colour of the frieze, top above the roof line; a raised middle part (tri gable, step, arch) of width w and height h */ cr?: { c: string; h?: number; d?: number; br?: number; fz?: string; up?: number }; pd?: { t: 'tri' | 'step' | 'arch'; w: number; h: number; at?: number; c?: string; f?: Face; m?: Mat }[];
  /** lettering on the upper wall */ tx?: { T: string; y: number; h: number; c?: string; bg?: string; f?: Face; at?: number; w?: number; r?: 1 }[]; /** bay window: share along the wall, width, depth, foot and top above the pavement */ bw?: { at: number; w: number; d?: number; y0: number; y1: number; c: string; f?: Face }[]; b: number; /** height of the ground floor, m */ gf: number; /** wall of ground-floor stretches without a unit */ g?: { st?: number; c?: string; win?: number; bay?: number }; up: Band[] }
/** rect in the sign atlas (u0, v0, u1, v1; v up), width : height, share of the height that is capital letter */
export type SignRect = [number, number, number, number, number, number];
const lin = (c: number) => Math.pow(c / 255, 2.2);
export const hexc = (h: string): V3 => { const v = parseInt(h.slice(1), 16); const c = [lin((v >> 16) & 255), lin((v >> 8) & 255), lin(v & 255)], g = c[0] * .3 + c[1] * .59 + c[2] * .11; return c.map((q) => (g + (q - g) * .8) * .92) as V3; }; // painted boards outdoors are duller than a colour chart
type Poly = (pts: V3[], n: V3, uv: number[][], inf: number[], aw: number[], col: number[]) => void;
const FR = ['#1b1b1c', '#2c2a28', '#8d8f90', '#3b2a20', '#d9d6cd', '#23302a'], PAL = ['#2b2d30', '#332f2c', '#3a3f42', '#4a4038', '#5b564f', '#26282a', '#3d3a36', '#6a6863', '#423a34', '#8a8176'];
/** What a front looks like when the table is silent: drawn from the kind of business and the seed, never from a brand. */
export function fill(u: FrontUnit, l: number, h: number): Required<Pick<FrontStyle, 'pat' | 'set' | 'fr' | 'rd'>> & FrontStyle {
  const r = (k: number) => { const x = Math.sin(h * .0137 + k * 12.9898) * 43758.5453; return x - Math.floor(x); }, f = u.f ?? {}, w = Math.max(1, Math.round((l - 2) / 1.5));
  const a = Math.max(1, Math.round(w * (.25 + .5 * r(1)))), c = Math.max(1, w - a), wide = l > 7, dd = u.k === 7 || u.k === 8 || u.k === 3 || (wide && r(2) < .5) ? 'D' : 'd';
  const pat = l < 3.2 ? 'dg1' : l < 5 ? (r(3) < .5 ? `d g${w}` : `g${w} d`) : u.k === 4 && r(4) < .6 ? `w${a} ${dd} w${c}` : u.k === 2 && r(4) < .25 && wide ? `f${a + 2} ${dd} g${c}` : r(5) < .33 ? `${dd} g${w}` : r(5) < .5 ? `g${w} ${dd}` : `g${a} ${dd} g${c}`;
  const main = f.pr?.m && f.pr.m !== 'brick' && f.pr.c ? f.pr.c : r(6) < .5 && f.fr ? f.fr : PAL[Math.floor(r(6) * PAL.length)];
  return { pat, set: .1 + .12 * r(7), fr: FR[Math.floor(r(8) * FR.length)], rd: r(9) < .45 ? 0 : r(9) < .8 ? .6 : .95, ...f,
    bs: { h: u.k === 8 || u.k === 7 ? .2 : u.k === 4 ? .8 : .3 + .35 * r(10), c: main, m: 'paint', ...f.bs }, pr: { w: .2 + .2 * r(11), c: main, m: 'paint', n: .03, ...f.pr }, fa: { c: main, m: 'paint', n: .06, ...f.fa } };
}
export interface FrontIn { poly: Poly; /** left end */ x: number; z: number; /** along the wall to the right */ rx: number; rz: number; nx: number; nz: number; l: number; /** building floor and top of the unit */ fl: number; top: number; gnd: (x: number, z: number) => number; seed: number; H: number; /** detail data: building centre and radius */ dW: number[]; u: FrontUnit; hash: number; sign: (t: string) => SignRect | undefined; K: Record<string, number> }
export function shopFront(o: FrontIn) {
  const { poly, l, seed, H, dW, u, K, nx, nz, rx, rz } = o, f = fill(u, l, o.hash), P = (s: number, n: number, y: number): V3 => [o.x + rx * s + nx * n, y, o.z + rz * s + nz * n], N: V3 = [nx, 0, nz], R: V3 = [rx, 0, rz], L: V3 = [-rx, 0, -rz], UP: V3 = [0, 1, 0], DN: V3 = [0, -1, 0], Z = [0, 0, 0, 0];
  const col = (h: string | undefined, d: V3): V3 => (h ? hexc(h) : d), kindOf = (m?: Mat): [number, number, number] => (m === 'brick' ? [K.MASON, 0, 1] : m === 'dark' ? [K.MASON, 1, 1] : m === 'stone' ? [K.CONC, 0, 2.2] : m === 'wood' ? [K.TRIM, 160, 1] : [K.TRIM, 0, 1]);
  /** a flat piece; mat gives kind and style */
  const quad = (p: V3[], n: V3, uv: number[][], m: [number, number, number], c: V3, det = false) => poly(p, n, uv, [m[1], seed, H, m[0] + (det ? 10 : 0)], det ? dW : Z, m[2] === 1 ? c : [c[0] * m[2], c[1] * m[2], c[2] * m[2]]);
  const PT = kindOf();
  /** box from s0 to s1, n0 to n1, y0 to y1; no: faces left out (b back, t top, u under, l left, r right) */
  const box = (s0: number, s1: number, n0: number, n1: number, y0: number, y1: number, m: [number, number, number], c: V3, det = false, no = 'b') => {
    if (s1 - s0 < .004 || y1 - y0 < .004) return; const w = s1 - s0, d = n1 - n0, a = l - s0, b = l - s1;
    quad([P(s0, n1, y0), P(s1, n1, y0), P(s1, n1, y1), P(s0, n1, y1)], N, [[a, y0 - o.fl], [b, y0 - o.fl], [b, y1 - o.fl], [a, y1 - o.fl]], m, c, det);
    if (!no.includes('b')) quad([P(s0, n0, y0), P(s1, n0, y0), P(s1, n0, y1), P(s0, n0, y1)], [-nx, 0, -nz], [[a, y0], [b, y0], [b, y1], [a, y1]], m, c, det);
    if (!no.includes('l')) quad([P(s0, n0, y0), P(s0, n1, y0), P(s0, n1, y1), P(s0, n0, y1)], L, [[0, y0], [d, y0], [d, y1], [0, y1]], m, c, det);
    if (!no.includes('r')) quad([P(s1, n0, y0), P(s1, n1, y0), P(s1, n1, y1), P(s1, n0, y1)], R, [[0, y0], [d, y0], [d, y1], [0, y1]], m, c, det);
    if (!no.includes('t')) quad([P(s0, n0, y1), P(s1, n0, y1), P(s1, n1, y1), P(s0, n1, y1)], UP, [[0, 0], [w, 0], [w, d], [0, d]], m, c, det);
    if (!no.includes('u')) quad([P(s0, n0, y0), P(s1, n0, y0), P(s1, n1, y0), P(s0, n1, y0)], DN, [[0, 0], [w, 0], [w, d], [0, d]], m, [c[0] * .8, c[1] * .8, c[2] * .8], det);
  };
  /** lettering on a face with normal M; mode 1 painted, 2 raised (the shader gives it depth); h = height of a capital */
  const text = (T: string, cx: number, cn: number, cy: number, M: V3, h: number, maxW: number, ink: V3, mode: number, maxH = 9, turn = false) => {
    const a = o.sign(T); if (!a) return 0; let hq = h / a[5], w = hq * a[4]; const k = Math.min(1, maxW / w, maxH / hq); hq *= k; w *= k; const c = P(cx, cn, cy), q: V3 = [M[2], 0, -M[0]]; // q = to the right for a reader in front of the face
    const e = (i: number, j: number): V3 => (turn ? [c[0] + q[0] * j * hq * .5, c[1] - i * w * .5, c[2] + q[2] * j * hq * .5] : [c[0] + q[0] * i * w * .5, c[1] + j * hq * .5, c[2] + q[2] * i * w * .5]);
    poly([e(-1, -1), e(1, -1), e(1, 1), e(-1, 1)], M, [[a[0], a[1]], [a[2], a[1]], [a[2], a[3]], [a[0], a[3]]], [mode, seed, (a[3] - a[1]) / hq, K.SIGN + 10], dW, ink); return w; };
  // ---- floor of this unit at its own door, so that a door never floats above a sloping pavement
  const el: { k: string; n: number; a: number; b: number }[] = [], pr = f.pr!, fa = f.fa!, bs = f.bs!, cw = f.cor ? Math.min(1.7, l * .3) : 0, sA = f.cor === 'l' ? cw : 0, sB = f.cor === 'r' ? l - cw : l, pw = Math.min(pr.w!, (sB - sA) * .15), a0 = sA + pw, a1 = sB - pw;
  const tok = [...f.pat.matchAll(/([a-zA-Z])(\d*)/g)].map((m) => ({ k: m[1], n: +(m[2] || 1) })).filter((t) => !(f.cor && (t.k === 'd' || t.k === 'D') && u.k !== 3)), fix = (k: string) => (k === 'd' ? 1.16 : k === 'D' ? 2.05 : k === 'p' ? .36 : 0);
  if (!tok.some((t) => 'gwfs'.includes(t.k))) tok.push({ k: 'g', n: 1 });
  { let W = tok.reduce((q, t) => q + (fix(t.k) ? 0 : t.n), 0); const F = tok.reduce((q, t) => q + fix(t.k), 0), sp = a1 - a0, kF = Math.min(1, (sp - .5) / Math.max(.1, F)), per = (sp - F * kF) / W; let x = a0; for (const t of tok) { const w = fix(t.k) ? fix(t.k) * kF : t.n * per; el.push({ ...t, a: x, b: x + w }); x += w; } }
  const door = el.find((e) => e.k === 'd' || e.k === 'D'), dc = door ? (door.a + door.b) / 2 : f.cor ? (f.cor === 'l' ? .6 : l - .6) : l / 2, gp = P(dc, .6, 0), fl = Math.max(o.fl - 1.2, Math.min(o.fl + .6, o.gnd(gp[0], gp[2]) + .03));
  let lo = 1e9; for (let k = 0; k <= 8; k++) for (const n of [0, .3]) { const g = P(l * k / 8, n, 0); lo = Math.min(lo, o.gnd(g[0], g[2])); } lo = Math.min(lo - .12, fl - .05);
  const T = o.top - fl, fh = Math.min(T - 2.3, fa.h ?? Math.max(.55, Math.min(1, T * .2))), tt = fl + T - fh, bb = fl + bs.h!, gt = fl + (f.tr ?? (tt - fl > 3.05 ? Math.min(2.7, tt - fl - .45) : 0)), set = f.set, top = o.top;
  const cF = hexc(f.fr), cB = col(bs.c, [.1, .1, .1]), cP = col(pr.c, [.1, .1, .1]), cA = col(fa.c, [.1, .1, .1]), mB = kindOf(bs.m), mP = kindOf(pr.m), mA = kindOf(fa.m), lit = f.lit ?? (u.k === 9 ? 0 : 1), hs = (k: number) => { const x = Math.sin((o.hash + 1) * .0713 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const bd = f.bd ?? (u.k === 9 ? (hs(3) < .3 ? [1, 3] : hs(3) < .5 ? [.9, 1] : [0, 0]) : u.k === 3 || u.k === 5 ? [hs(2) * .5, 1 + Math.floor(hs(4) * 2)] : hs(1) < .3 ? [.15 + .2 * hs(2), 1] : [0, 0]), roomH = tt - fl + .1;
  const pane = (s0: number, s1: number, n: number, y0: number, y1: number, M: V3 = N, n1 = n) => poly([P(s0, n, y0), P(s1, n1, y0), P(s1, n1, y1), P(s0, n, y1)], M, [[l - s0, y0 - fl], [l - s1, y0 - fl], [l - s1, y1 - fl], [l - s0, y1 - fl]], [200, seed, H, K.TRIM], [l, roomH, u.k + 16 * bd[1], hs(5)], [bd[0], lit, hs(6)]);
  /** a door set of one or two leaves between s0 and s1 with the glass at depth n */
  const leaves = (s0: number, s1: number, n: number, dbl: boolean, y1: number) => {
    const hd = Math.min(2.28, y1 - fl - .1); pane(s0, s1, n, fl + .02, y1); const F = (a: number, b: number, c: number, d: number, dep = .05, det = false) => box(a, b, n, n + dep, c, d, PT, cF, det, 'bu');
    F(s0, s0 + .06, fl, y1); F(s1 - .06, s1, fl, y1); F(s0 + .06, s1 - .06, fl + hd, fl + hd + .08); if (y1 - fl - hd > .25) F(s0 + .06, s1 - .06, y1 - .06, y1);
    const L0: [number, number, number][] = dbl ? [[s0 + .06, (s0 + s1) / 2 - .006, 1], [(s0 + s1) / 2 + .006, s1 - .06, 0]] : [[s0 + .06, s1 - .06, hs(7) < .5 ? 1 : 0]];
    for (const [a, b, h] of L0) { F(a, a + .075, fl + .03, fl + hd, .03); F(b - .075, b, fl + .03, fl + hd, .03); F(a + .075, b - .075, fl + .03, fl + .27, .03); F(a + .075, b - .075, fl + hd - .1, fl + hd, .03);
      const x = h ? b - .11 : a + .11; box(x - .014, x + .014, n + .07, n + .1, fl + .85, fl + 1.35, PT, [.45, .45, .44], true, ''); for (const y of [.9, 1.29]) box(x - .01, x + .01, n + .03, n + .07, fl + y, fl + y + .02, PT, [.45, .45, .44], true, 'b'); }
  };
  const step: V3 = [.34, .33, .31];
  // ---- openings
  for (const e of el) {
    const { a, b, k, n } = e, w = b - a;
    if (k === 'p') { box(a, b, -set - .3, pr.n! - .02, lo, tt, mP, cP, false, 'btu'); continue; }
    if (k === 's') { box(a, b, -set - .02, -.03, lo, tt, mP, cP, false, 'btu'); continue; }
    if (k === 'd' || k === 'D') {
      const rd = Math.max(0, f.rd), nd = -set - rd; box(a, b, nd - .02, -.04, lo, fl + .015, [K.CONC, 0, 1], step, false, 'bulr'); // threshold
      const y1 = rd > .2 ? Math.min(tt, fl + 3) : tt; leaves(a, b, nd, k === 'D', y1);
      if (rd > .2) { // porch: two cheeks, a lit soffit, a panel above it
        for (const [s, M] of [[a, R], [b, L]] as [number, V3][]) { const q = s + (M === R ? .022 : -.022); poly([P(q, nd, fl), P(q, -set - .02, fl), P(q, -set - .02, y1), P(q, nd, y1)], M, [[0, 0], [rd, 0], [rd, y1 - fl], [0, y1 - fl]], [202, seed, H, K.TRIM], [rd, y1 - fl, 0, 0], cF); }
        quad([P(a, nd, y1), P(b, nd, y1), P(b, -set, y1), P(a, -set, y1)], DN, [[0, 0], [w, 0], [w, rd], [0, rd]], [K.TRIM, lit ? 150 : 0, 1], [.5, .48, .42]);
        if (tt - y1 > .02) pane(a, b, -set, y1, tt); if (tt - y1 > .02) box(a, b, -set, -set + .05, y1, y1 + .07, PT, cF, false, 'b');
      }
      continue;
    }
    // glass: base panel with a sill, one large pane, frame bars in front of it
    const sill = k === 'w' ? fl + Math.max(.95, bs.h!) : k === 'f' ? fl + .06 : bb, np = Math.max(1, n), bw = k === 'f' ? .075 : .05, ns = -set;
    if (sill - lo > .03) { box(a, b, ns - .1, ns + .06, lo, sill - .04, mB, cB, false, 'btulr'); box(a, b, ns - .1, ns + .11, sill - .04, sill, PT, k === 'w' ? step : cF, false, 'blr'); }
    if (sill - fl > .42 && bs.m !== 'brick' && bs.m !== 'dark' && bs.m !== 'stone') for (let i = 0; i < np; i++) box(a + w * i / np + .1, a + w * (i + 1) / np - .1, ns + .06, ns + .085, fl + .1, sill - .14, mB, [cB[0] * 1.25 + .01, cB[1] * 1.25 + .01, cB[2] * 1.25 + .01], true, 'b'); // raised field
    pane(a, b, ns, sill, tt);
    for (let i = 0; i <= np; i++) { const x = Math.max(a, Math.min(b - bw, a + w * i / np - bw / 2)); box(x, x + bw, ns, ns + .06, sill, tt, PT, cF, i > 0 && i < np && np > 4, 'btu'); }
    box(a, b, ns, ns + .04, tt - .06, tt, PT, cF, false, 'blrt'); if (gt > sill + .8) box(a, b, ns, ns + .045, gt - .035, gt + .035, PT, cF, false, 'blr');
    if (k === 'f') for (const y of [.75, 1.5, 2.2]) if (fl + y < tt - .2 && Math.abs(fl + y - gt) > .14) box(a, b, ns, ns + .035, fl + y, fl + y + .05, PT, cF, true, 'blr');
  }
  // ---- end piers, corner entrance
  /** side of a part at an end of the unit: only what stands out of the wall, because behind it lies the plane of the neighbouring wall */
  const end = (s: number, M: V3, n1: number, y0: number, y1: number, m: [number, number, number], c: V3) => quad([P(s, 0, y0), P(s, n1, y0), P(s, n1, y1), P(s, 0, y1)], M, [[0, y0], [n1, y0], [n1, y1], [0, y1]], m, c);
  for (const [a, b, o1] of [[sA, sA + pw, 'l'], [sB - pw, sB, 'r']] as [number, number, string][]) { box(a, b, -set - .3, pr.n!, lo, tt, mP, cP, false, 'btu' + o1); if (pr.n! > .001) end(o1 === 'l' ? a : b, o1 === 'l' ? L : R, pr.n!, lo, tt, mP, cP); }
  if (f.cor) { // the corner of the ground floor is cut: a door on the diagonal, a post at the corner, a lit ceiling. The neighbouring wall leaves out the same 1.7 m.
    const c = f.cor === 'l' ? 0 : l, d = f.cor === 'l' ? 1 : -1, A = P(c + d * cw, -.05, 0), B = P(c + d * .05, -cw, 0), fr2: FrontIn = { ...o }; void fr2;
    const [lx, lz, qx, qz] = f.cor === 'l' ? [B[0], B[2], A[0], A[2]] : [A[0], A[2], B[0], B[2]], dl = Math.hypot(qx - lx, qz - lz), ex = (qx - lx) / dl, ez = (qz - lz) / dl, M: V3 = [-ez, 0, ex], Q = (s: number, n: number, y: number): V3 => [lx + ex * s + M[0] * n, y, lz + ez * s + M[2] * n];
    const mid = (M[0] * nx + M[2] * nz) > 0 ? 1 : -1, MM: V3 = [M[0] * mid, 0, M[2] * mid];
    const bar = (s0: number, s1: number, n1: number, y0: number, y1: number, cc: V3) => { quad([Q(s0, n1 * mid, y0), Q(s1, n1 * mid, y0), Q(s1, n1 * mid, y1), Q(s0, n1 * mid, y1)], MM, [[0, 0], [1, 0], [1, 1], [0, 1]], PT, cc); for (const [s, sg] of [[s0, -1], [s1, 1]]) quad([Q(s, 0, y0), Q(s, n1 * mid, y0), Q(s, n1 * mid, y1), Q(s, 0, y1)], [ex * sg, 0, ez * sg], [[0, 0], [1, 0], [1, 1], [0, 1]], PT, cc); };
    poly([Q(0, 0, lo), Q(dl, 0, lo), Q(dl, 0, tt), Q(0, 0, tt)], MM, [[dl, lo - fl], [0, lo - fl], [0, tt - fl], [dl, tt - fl]], [200, seed, H, K.TRIM], [dl, roomH, u.k, hs(5)], [0, lit, hs(6)]);
    const m = dl / 2; for (const [a, b, y0, y1] of [[0, .12, lo, tt], [dl - .12, dl, lo, tt], [m - .98, m - .9, fl, fl + 2.3], [m + .9, m + .98, fl, fl + 2.3], [m - .06, m + .06, fl, fl + 2.3], [m - .98, m + .98, fl + 2.3, fl + 2.4], [m - .9, m - .06, fl, fl + .25], [m + .06, m + .9, fl, fl + .25], [.12, m - .98, fl + .02, fl + bs.h!], [m + .98, dl - .12, fl + .02, fl + bs.h!]] as number[][]) bar(a, b, .05, y0, y1, cF);
    const co = P(c, 0, 0); quad([[co[0], tt, co[2]], [A[0], tt, A[2]], [B[0], tt, B[2]]], DN, [[0, 0], [1, 0], [0, 1]], [K.TRIM, lit ? 150 : 0, 1], [.5, .48, .42]); quad([[co[0], fl + .012, co[2]], [A[0], fl + .012, A[2]], [B[0], fl + .012, B[2]]], UP, [[0, 0], [1, 0], [0, 1]], [K.CONC, 0, 1], step);
    const s0 = c + d * .02, s1 = c + d * .34; box(Math.min(s0, s1), Math.max(s0, s1), -.34, -.02, lo, tt, mP, cP, false, 'tu');
  }
  // ---- band with the name
  const nA = fa.n!, sg = f.sg ?? {}, st = sg.t ?? (hs(8) < .45 ? 'raise' : hs(8) < .75 ? 'box' : 'flat'), dark = cA[0] * .3 + cA[1] * .59 + cA[2] * .11 < .22, ink = col(sg.c, dark ? [.86, .84, .78] : [.05, .05, .055]);
  box(.005, l - .005, -set - .02, nA, tt, top - .02, mA, cA, false, 'btlr'); end(.005, L, nA, tt, top - .02, mA, cA); end(l - .005, R, nA, tt, top - .02, mA, cA);
  if (fa.cap) box(.0, l, 0, nA + .07, top - .13, top - .02, PT, hexc(fa.cap), false, 'b');
  const cy = tt + (sg.y ?? .5) * (fh - (fa.cap ? .13 : 0)), cx = l * (sg.at ?? .5), nm = sg.T ?? u.n;
  if (nm && st !== 'none') {
    const h = sg.h ?? Math.max(.34, Math.min(.62, fh * .5));
    if (st === 'box') { const a = o.sign(nm); if (a) { const hq = Math.min(fh * .92, h / a[5] * .92), w = Math.min(l - .7, hq * a[4] * 1.02 + .3), c = col(sg.bg, [.8, .78, .72]); box(cx - w / 2, cx + w / 2, nA, nA + .16, cy - hq / 2, cy + hq / 2, [K.TRIM, lit ? 210 : 0, 1], c); text(nm, cx, nA + .185, cy, N, h, w - .2, col(sg.c, c[0] * .3 + c[1] * .59 + c[2] * .11 < .2 ? [.86, .84, .78] : [.05, .05, .055]), 1, hq); } }
    else text(nm, cx, nA + (st === 'raise' ? .08 : .025), cy, N, h, l - .5, ink, st === 'raise' ? 2 : 1, fh * 1.05);
  }
  if (f.vi && u.n) { const g = el.filter((e) => e.k === 'g').sort((a, b) => b.b - b.a - a.b + a.a)[0]; if (g) text(u.n, (g.a + g.b) / 2, -set + .025, fl + 1.55, N, .16, (g.b - g.a) * .8, [.75, .73, .68], 1); }
  // ---- sign at right angles to the wall, for the rider who comes along the street
  if (f.bl && (f.bl.T ?? u.n)) {
    const b = f.bl, t = b.t ?? 'rect', w = b.w ?? (t === 'tall' ? .6 : t === 'round' ? 1.1 : 1.4), h = b.h ?? (t === 'tall' ? 2.1 : t === 'round' ? w : .86), s = Math.max(.25, Math.min(l - .25, l * (b.at ?? .5))), y = fl + Math.max(2.6 + h / 2, b.y ?? T - fh * .5), n0 = nA + .14, n1 = n0 + w, th = .065, cc = col(b.c, cA), ci = col(b.i, cc[0] * .3 + cc[1] * .59 + cc[2] * .11 < .22 ? [.86, .84, .78] : [.05, .05, .055]), mt: [number, number, number] = [K.TRIM, lit ? 210 : 0, 1], TX = b.T ?? u.n!;
    for (const q of t === 'round' ? [y] : [y + h / 2 - .1, y - h / 2 + .1]) box(s - .02, s + .02, nA, n0 + .03, q - .02, q + .02, PT, [.04, .04, .04], false, 'b');
    if (t === 'round') { const c = (n0 + n1) / 2, r = w / 2, m = 20, e = (i: number, ss: number): V3 => P(ss, c + r * Math.cos(i / m * Math.PI * 2), y + r * Math.sin(i / m * Math.PI * 2)); for (const [ss, M] of [[s - th, L], [s + th, R]] as [number, V3][]) for (let i = 0; i < m; i += 2) quad([P(ss, c, y), e(i, ss), e(i + 1, ss), e(i + 2, ss)], M, [[0, 0], [1, 0], [1, 1], [0, 1]], mt, cc); for (let i = 0; i < m; i++) { const g = (i + .5) / m * Math.PI * 2; quad([e(i, s - th), e(i + 1, s - th), e(i + 1, s + th), e(i, s + th)], [nx * Math.cos(g), Math.sin(g), nz * Math.cos(g)], [[0, 0], [1, 0], [1, 1], [0, 1]], PT, [.05, .05, .05]); } }
    else { box(s - th, s + th, n0, n1, y - h / 2, y + h / 2, PT, [.05, .05, .05], false, 'lr'); quad([P(s - th, n0, y - h / 2), P(s - th, n1, y - h / 2), P(s - th, n1, y + h / 2), P(s - th, n0, y + h / 2)], L, [[0, 0], [1, 0], [1, 1], [0, 1]], mt, cc); quad([P(s + th, n0, y - h / 2), P(s + th, n1, y - h / 2), P(s + th, n1, y + h / 2), P(s + th, n0, y + h / 2)], R, [[0, 0], [1, 0], [1, 1], [0, 1]], mt, cc); }
    for (const [sg2, M] of [[-1, L], [1, R]] as [number, V3][]) t === 'tall' ? text(TX, s + sg2 * (th + .025), (n0 + n1) / 2, y, M, w * .5, h * .9, ci, 1, w * .95, true) : text(TX, s + sg2 * (th + .025), (n0 + n1) / 2, y, M, h * .5, w * (t === 'round' ? .82 : .9), ci, 1, h * (t === 'round' ? .6 : .85));
  }
  // ---- theatre canopy
  if (f.mq) { const m = f.mq, w = Math.min(l - .3, m.w ?? l * .6), d = Math.min(1.5, m.d ?? 1.4), h = m.h ?? 1, cx = l * (m.at ?? .5), y0 = Math.max(fl + 2.9, tt + .1), c = col(m.c, [.4, .03, .03]), bg = col(m.bg, [.8, .78, .72]), nm2 = m.T ?? u.n; box(cx - w / 2, cx + w / 2, nA + .02, d, y0, y0 + h, PT, c, false, 'bu'); quad([P(cx - w / 2, nA + .02, y0), P(cx + w / 2, nA + .02, y0), P(cx + w / 2, d, y0), P(cx - w / 2, d, y0)], DN, [[0, 0], [1, 0], [1, 1], [0, 1]], [K.TRIM, 210, 1], [.8, .7, .5]);
    box(cx - w / 2 + .1, cx + w / 2 - .1, d, d + .03, y0 + .12, y0 + h - .12, [K.TRIM, 210, 1], bg, false, 'b'); if (nm2) text(nm2, cx, d + .055, y0 + h / 2, N, m.h ? h * .4 : .4, w - .4, col(m.ink, [.05, .05, .05]), 1, h - .3);
    for (const [s, M] of [[cx - w / 2 - .02, L], [cx + w / 2 + .02, R]] as [number, V3][]) quad([P(s, nA + .1, y0 + .12), P(s, d - .08, y0 + .12), P(s, d - .08, y0 + h - .12), P(s, nA + .1, y0 + h - .12)], M, [[0, 0], [1, 0], [1, 1], [0, 1]], [K.TRIM, 210, 1], bg); }
  // ---- awnings
  if (f.aw) {
    const A = f.aw, d = Math.min(1.5, A.d ?? 1.2), y1 = fl + (A.y ?? tt - fl + (A.t === 'flat' ? -.19 : .02)), y0 = Math.max(fl + 2.35, y1 - d * .62), c = col(A.c, cA), c2 = A.c2 ? hexc(A.c2) : c, gl = el.filter((e) => 'gwf'.includes(e.k)), sp: number[][] = A.each ? gl.flatMap((e) => { const m = Math.max(1, Math.round((e.b - e.a) / 2.2)); return Array.from({ length: m }, (_, i) => [e.a + (e.b - e.a) * i / m + .08, e.a + (e.b - e.a) * (i + 1) / m - .08]); }) : [[l * (A.from ?? 0) + .1, l * (A.to ?? 1) - .1]], n0 = .02;
    const FAB: [number, number, number] = [K.TRIM, 0, 1], under: V3 = [c[0] * .35 + .02, c[1] * .35 + .02, c[2] * .35 + .02];
    for (const [a, b] of sp) {
      if (A.t === 'flat') { const m: V3 = c; box(a, b, n0, d, y1 - .02, y1 + .2, FAB, m, false, 'bu'); quad([P(a, n0, y1 - .02), P(b, n0, y1 - .02), P(b, d, y1 - .02), P(a, d, y1 - .02)], DN, [[0, 0], [1, 0], [1, 1], [0, 1]], [K.TRIM, lit ? 150 : 0, 1], [.3, .28, .25]); const k = Math.max(2, Math.round((b - a) / 3)); if (o.top > y1 + .8) for (let i = 0; i < k; i++) { const s = a + .25 + (b - a - .5) * i / (k - 1), yy = Math.min(o.top + .5, y1 + 1.2); for (const [q, M] of [[-.015, L], [.015, R]] as [number, V3][]) quad([P(s + q, nA, yy), P(s + q, d - .1, y1 + .19), P(s + q, d - .07, y1 + .19), P(s + q, nA, yy + .04)], M, [[0, 0], [1, 0], [1, 1], [0, 1]], FAB, [.05, .05, .05], true); } continue; }
      if (A.t === 'round') { const m = 6, w = b - a, pt = (s: number, i: number): V3 => { const g = i / m * Math.PI / 2; return P(s, n0 + d * Math.sin(g), y0 + (y1 - y0) * Math.cos(g)); }; for (let i = 0; i < m; i++) { const g = (i + .5) / m * Math.PI / 2; quad([pt(a, i), pt(b, i), pt(b, i + 1), pt(a, i + 1)], [nx * Math.sin(g), Math.cos(g), nz * Math.sin(g)], [[0, 0], [w, 0], [w, 1], [0, 1]], FAB, c); for (const [s, M] of [[a, L], [b, R]] as [number, V3][]) quad([P(s, n0, y0), pt(s, i), pt(s, i + 1)], M, [[0, 0], [1, 0], [1, 1]], FAB, c); } quad([P(a, d + n0, y0), P(b, d + n0, y0), P(b, d + n0, y0 - .18), P(a, d + n0, y0 - .18)], N, [[0, 0], [w, 0], [w, 1], [0, 1]], FAB, c); quad([P(a, n0, y0 - .02), P(b, n0, y0 - .02), P(b, d, y0 - .02), P(a, d, y0 - .02)], DN, [[0, 0], [1, 0], [1, 1], [0, 1]], [K.TRIM, 150, 1], under); continue; }
      const m = A.t === 'stripe' ? Math.max(3, Math.round((b - a) / .38)) : 1, sl = Math.hypot(d, y1 - y0), ns: V3 = [nx * (y1 - y0) / sl, d / sl, nz * (y1 - y0) / sl];
      for (let i = 0; i < m; i++) { const s0 = a + (b - a) * i / m, s1 = a + (b - a) * (i + 1) / m, cc = i % 2 ? c2 : c; quad([P(s0, n0, y1), P(s1, n0, y1), P(s1, d, y0), P(s0, d, y0)], ns, [[s0, 0], [s1, 0], [s1, 1], [s0, 1]], FAB, cc); quad([P(s0, d, y0), P(s1, d, y0), P(s1, d, y0 - .22), P(s0, d, y0 - .22)], N, [[s0, 0], [s1, 0], [s1, 1], [s0, 1]], FAB, cc); }
      quad([P(a, n0, y1 - .04), P(b, n0, y1 - .04), P(b, d - .02, y0 - .04), P(a, d - .02, y0 - .04)], [-ns[0], -ns[1], -ns[2]], [[0, 0], [1, 0], [1, 1], [0, 1]], [K.TRIM, 150, 1], under); quad([P(a, d - .03, y0), P(b, d - .03, y0), P(b, d - .03, y0 - .22), P(a, d - .03, y0 - .22)], [-nx, 0, -nz], [[0, 0], [1, 0], [1, 1], [0, 1]], FAB, under);
      for (const [s, M] of [[a, L], [b, R]] as [number, V3][]) quad([P(s, n0, y1), P(s, d, y0), P(s, d, y0 - .22), P(s, n0, y1 - .3)], M, [[0, 0], [1, 0], [1, 1], [0, 1]], FAB, c);
    }
  }
  // ---- small things on and beside the glass (near only)
  const gl = el.filter((e) => e.k === 'g' || e.k === 'w'), np = f.po ?? (u.k === 9 ? 0 : Math.floor(hs(9) * 3)); for (let i = 0; i < np && gl.length; i++) { const e = gl[i % gl.length], w = .42 + .2 * hs(11 + i), h = w * (1.25 + .3 * hs(14 + i)), s = e.a + .15 + (e.b - e.a - .3 - w) * hs(17 + i); if (e.b - e.a < w + .4) continue; const y = fl + (e.k === 'w' ? 1.1 : .85) + .5 * hs(20 + i); quad([P(s, -set + .022, y), P(s + w, -set + .022, y), P(s + w, -set + .022, y + h), P(s, -set + .022, y + h)], N, [[1 + i * 2, 0], [i * 2, 0], [i * 2, 1], [1 + i * 2, 1]], [K.TRIM, 204, 1], [hs(23 + i), hs(26 + i), .5], true); }
  if (f.me ?? (u.k === 2 && hs(12) < .5 ? 1 : 0)) { const s = door && door.a - a0 > .3 ? door.a - .62 : (door?.b ?? a0) + .12; if (s > a0 && s + .5 < a1) { box(s, s + .5, -set, -set + .085, fl + 1.15, fl + 1.85, PT, [.03, .03, .03], true); quad([P(s + .03, -set + .108, fl + 1.18), P(s + .47, -set + .108, fl + 1.18), P(s + .47, -set + .108, fl + 1.82), P(s + .03, -set + .108, fl + 1.82)], N, [[1, 0], [0, 0], [0, 1], [1, 1]], [K.TRIM, 205, 1], [.5, .5, .5], true); } }
  if (f.rail) { const d = f.rail.d, c = col(f.rail.c, [.02, .02, .022]); for (const [a, b] of door ? [[.1, door.a - .1], [door.b + .1, l - .1]] : [[.1, l - .1]]) if (b - a > .8) { const g = P((a + b) / 2, d, 0), y = Math.min(fl, o.gnd(g[0], g[2])); for (const q of [.1, .95]) box(a, b, d - .02, d + .02, y + q, y + q + .05, PT, c, false, ''); const m = Math.round((b - a) / .14); for (let i = 0; i <= m; i++) { const s = a + (b - a - .02) * i / m; box(s, s + .02, d - .01, d + .01, y + .15, y + .95, PT, c, true, 'tu'); } for (const s of [a, b - .06]) box(s, s + .06, d - .03, d + .03, y - .1, y + 1.05, PT, c, false, 'u'); } }
}
