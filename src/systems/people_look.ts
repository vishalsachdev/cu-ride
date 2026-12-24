import { WEAR } from './people_skin';
/** Pedestrian appearance: which body (archetype from public/models/people), clothes colours, build variation. Colours are sRGB bytes. */
export interface Look { arch: number; scale: number; gx: number; gz: number; head: number; flags: number; c: Uint8Array; fem: boolean; age: number }
export type Rng = () => number;
export const mulberry = (a: number): Rng => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T>(r: Rng, items: [T, number][]): T => { let s = 0; for (const [, w] of items) s += w; let q = r() * s; for (const [v, w] of items) { q -= w; if (q <= 0) return v; } return items[0][0]; };
type RGB = [number, number, number];
const TOPS: [RGB, number][] = [[[28, 38, 78], 3], [[222, 100, 32], 3], [[122, 124, 130], 8], [[54, 56, 62], 7], [[30, 30, 32], 8], [[226, 220, 206], 4], [[240, 238, 232], 4], [[88, 94, 58], 5], [[112, 36, 44], 5], [[205, 152, 42], 4], [[95, 124, 162], 5], [[40, 74, 54], 4], [[160, 70, 38], 3], [[40, 100, 108], 4], [[200, 132, 132], 3], [[170, 40, 40], 4], [[150, 120, 160], 2], [[142, 176, 150], 3], [[70, 110, 170], 4], [[120, 78, 50], 3], [[205, 190, 160], 4], [[54, 82, 120], 3], [[230, 180, 90], 2], [[96, 40, 96], 2], [[186, 214, 224], 3], [[232, 120, 110], 2]];
const JACKETS: [RGB, number][] = [[[26, 34, 68], 3], [[34, 34, 36], 16], [[62, 64, 70], 10], [[84, 88, 56], 8], [[214, 96, 30], 3], [[168, 138, 98], 9], [[110, 112, 118], 8], [[100, 34, 40], 6], [[38, 66, 50], 6], [[190, 150, 70], 4], [[120, 150, 180], 5], [[70, 96, 140], 6], [[150, 70, 50], 3], [[210, 200, 180], 4], [[90, 60, 40], 4]];
const HOODIES: [RGB, number][] = [[[118, 120, 126], 18], [[28, 38, 78], 4], [[222, 100, 32], 4], [[34, 34, 36], 14], [[100, 34, 40], 8], [[60, 90, 70], 6], [[196, 190, 178], 7], [[80, 100, 140], 7], [[150, 110, 160], 4], [[200, 170, 60], 4], [[70, 130, 130], 4], [[190, 90, 90], 3]];
const COATS: [RGB, number][] = [[[34, 34, 38], 18], [[62, 62, 68], 10], [[150, 118, 82], 9], [[26, 34, 60], 8], [[84, 70, 58], 7], [[104, 34, 44], 5], [[70, 82, 64], 5], [[188, 176, 156], 6], [[112, 112, 118], 7], [[44, 60, 74], 4]];
const CARDS: [RGB, number][] = [[[110, 112, 118], 10], [[150, 118, 82], 8], [[40, 52, 80], 8], [[90, 70, 56], 6], [[70, 90, 70], 5], [[130, 40, 50], 4], [[200, 190, 170], 4], [[54, 54, 58], 6]];
const PUFFERS: [RGB, number][] = [[[28, 28, 30], 12], [[214, 96, 30], 6], [[26, 34, 68], 8], [[110, 24, 36], 6], [[70, 110, 80], 5], [[200, 170, 60], 5], [[120, 150, 190], 5], [[196, 196, 200], 5], [[170, 60, 90], 3]];
const DENIMS: [RGB, number][] = [[[84, 110, 150], 14], [[56, 76, 112], 12], [[110, 134, 168], 8], [[36, 44, 66], 6], [[40, 40, 44], 4]];
const SCARVES: [RGB, number][] = [[[28, 28, 30], 10], [[214, 190, 170], 8], [[90, 110, 150], 6], [[150, 60, 80], 6], [[70, 100, 80], 5], [[196, 160, 120], 5], [[60, 50, 90], 4]];
const TURBANS: [RGB, number][] = [[[28, 38, 78], 10], [[34, 34, 36], 8], [[222, 100, 32], 4], [[176, 40, 52], 5], [[230, 224, 210], 4], [[60, 90, 70], 3]];
const BOTTOMS: [RGB, number][] = [[[64, 88, 124], 24], [[36, 48, 76], 14], [[28, 28, 30], 22], [[150, 130, 100], 9], [[90, 92, 96], 8], [[30, 38, 62], 4], [[80, 82, 56], 5], [[200, 196, 186], 3], [[70, 52, 40], 4], [[112, 70, 56], 2], [[110, 120, 140], 6], [[60, 70, 50], 3]];
const LEGGINGS: [RGB, number][] = [[[28, 28, 30], 24], [[40, 44, 62], 8], [[70, 64, 64], 5], [[90, 40, 60], 3], [[50, 70, 60], 3]];
const SKIRTS: [RGB, number][] = [[[40, 44, 52], 10], [[60, 50, 44], 6], [[28, 28, 30], 10], [[90, 60, 70], 4], [[70, 78, 90], 5]];
// no bystander's bag is mustard or orange: the yellow backpack is the player's
const BAGS: [RGB, number][] = [[[28, 28, 30], 22], [[26, 34, 68], 6], [[100, 102, 108], 12], [[84, 88, 56], 8], [[100, 34, 40], 8], [[40, 100, 108], 8], [[160, 40, 40], 6], [[120, 90, 150], 4], [[150, 130, 100], 5]];
type Pal = [RGB, number][];
const KNITS = CARDS;
export interface ArchInfo { id: string; fem: boolean; age: number; pack: boolean; phone: boolean; jog: boolean; outer?: Pal; top?: Pal; bottom?: Pal; hair: [number, number][]; skin: [number, number][]; w: number; /** chance of a woven pattern on the shirt or knit: [stripes, plaid] */ pat?: [number, number]; hat?: boolean; /** the darker skins are painted redder than skin is (red to green 2.4 to 4): this brings the average of each face to 2.35, at the same brightness */ tint?: [number, number, number]; /** tight curls */ coil?: boolean; /** walkers are drawn this much taller: the women's bodies average 1.53 m */ tall?: number }
// hair colour index: 0 black 1 dark brown 2 brown 3 auburn 4 blond 5 grey 6 white 7 jet. skin index 0..7 only shades the archetype's own skin a little (0 as painted, 7 darker)
const HAIR_DARK: [number, number][] = [[0, 6], [7, 5], [1, 3]], HAIR_BROWN: [number, number][] = [[1, 5], [2, 5], [3, 2], [4, 3], [0, 3]], HAIR_OLD: [number, number][] = [[5, 6], [6, 4]], HAIR_MID: [number, number][] = [[1, 4], [2, 3], [5, 3], [4, 1]];
const SK: [number, number][] = [[0, 4], [1, 4], [2, 3], [3, 2]], SKW: [number, number][] = [[0, 3], [1, 3], [2, 3], [3, 3], [4, 2], [5, 2]];
/** same order as pipeline/people6_make.py ARCH */
export const ARCH: ArchInfo[] = [
  { id: 'm_jacket', fem: false, age: 1, pack: true, phone: true, jog: false, outer: JACKETS, bottom: BOTTOMS, hair: HAIR_BROWN, skin: SK, w: 9 },
  { id: 'm_shirt', fem: false, age: 1, pack: true, phone: true, jog: false, top: TOPS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SKW, w: 8, pat: [0.12, 0.5], tint: [0.92, 1.09, 1.26], coil: true },
  { id: 'm_coat', fem: false, age: 2, pack: false, phone: true, jog: false, outer: COATS, top: TOPS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SK, w: 7, tall: 1.04 },
  { id: 'm_knit', fem: false, age: 3, pack: false, phone: false, jog: false, outer: KNITS, top: TOPS, bottom: BOTTOMS, hair: HAIR_OLD, skin: SK, w: 6, pat: [0.15, 0] },
  { id: 'f_hoodie', fem: true, age: 1, pack: true, phone: true, jog: false, outer: HOODIES, bottom: LEGGINGS, hair: HAIR_BROWN, skin: SK, w: 9, tall: 1.045 },
  { id: 'f_puffer', fem: true, age: 1, pack: true, phone: true, jog: false, outer: PUFFERS, top: TOPS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SK, w: 8, tall: 1.068 },
  { id: 'f_coat', fem: true, age: 2, pack: false, phone: true, jog: false, outer: COATS, top: TOPS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SKW, w: 7, tint: [0.8, 1.36, 1.54], coil: true },
  { id: 'f_hijab', fem: true, age: 1, pack: true, phone: true, jog: false, outer: KNITS, top: SCARVES, bottom: SKIRTS, hair: HAIR_DARK, skin: SK, w: 2.2, hat: true, tall: 1.06 },
  { id: 'm_turban', fem: false, age: 1, pack: true, phone: true, jog: false, outer: HOODIES, top: TURBANS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SK, w: 2.2, hat: true, tint: [0.95, 1.05, 1.19] },
  { id: 'f_cardigan', fem: true, age: 2, pack: false, phone: true, jog: false, outer: KNITS, top: TOPS, bottom: BOTTOMS, hair: HAIR_MID, skin: SK, w: 7, tall: 1.02 },
  { id: 'm_jog', fem: false, age: 1, pack: false, phone: false, jog: true, top: TOPS, bottom: LEGGINGS, hair: HAIR_BROWN, skin: SK, w: 1 },
  { id: 'f_jog', fem: true, age: 1, pack: false, phone: false, jog: true, top: TOPS, bottom: LEGGINGS, hair: HAIR_BROWN, skin: SK, w: 1, tall: 1.056 },
  { id: 'f_old', fem: true, age: 3, pack: false, phone: true, jog: false, outer: PUFFERS, bottom: BOTTOMS, hair: HAIR_OLD, skin: SK, w: 6, tall: 1.015 },
  { id: 'm_hoodie', fem: false, age: 1, pack: true, phone: true, jog: false, outer: HOODIES, top: TOPS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SKW, w: 9, tall: 1.05 },
  { id: 'f_long', fem: true, age: 1, pack: true, phone: true, jog: false, outer: JACKETS, top: TOPS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SKW, w: 8, tint: [0.83, 1.28, 1.43], tall: 1.015 },
  { id: 'm_denim', fem: false, age: 1, pack: true, phone: true, jog: false, outer: DENIMS, top: TOPS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SK, w: 7, tint: [1.0, 1.0, 1.08], tall: 1.02 },
  { id: 'f_skirt', fem: true, age: 1, pack: true, phone: true, jog: false, top: TOPS, bottom: SKIRTS, hair: HAIR_DARK, skin: SK, w: 3.5, tall: 1.055 },
  { id: 'm_polo', fem: false, age: 2, pack: false, phone: true, jog: false, top: TOPS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SK, w: 6, tint: [0.83, 1.25, 1.9], coil: true },
  { id: 'm_stripe', fem: false, age: 1, pack: true, phone: true, jog: false, top: TOPS, bottom: BOTTOMS, hair: HAIR_DARK, skin: SK, w: 6, pat: [0.2, 0.3], tint: [0.96, 1.04, 1.15], tall: 1.035 },
];
/** how many of these bodies the loaded model file has (people_skin.ts sets it; 15 until then) */
export const HAVE = { n: 15 };
const NO_RIDE = new Set(['m_coat', 'f_coat', 'm_turban', 'f_hijab', 'f_old', 'f_cardigan', 'f_long', 'f_skirt']);
export const isSkirt = (l: Look) => ARCH[l.arch].id === 'f_skirt' || ARCH[l.arch].id === 'f_hijab', isCoat = (l: Look) => ARCH[l.arch].id === 'm_coat' || ARCH[l.arch].id === 'f_coat';
export type Kind = 'walk' | 'jog' | 'stand' | 'ride';
/** campus 0..1 raises the share of students (age 1) */
export function makeLook(r: Rng, kind: Kind, campus: number, dest: Look): Look {
  const all = ARCH.map((a, i) => ({ a, i })).filter(({ i }) => i < HAVE.n), fit = all.filter(({ a }) => (kind === 'jog' ? a.jog : !a.jog) && !(kind === 'ride' && NO_RIDE.has(a.id))), cand = fit.length ? fit : all;
  const arch = pick(r, cand.map(({ a, i }) => [i, a.w * (a.age === 1 ? 0.5 + campus * 1.2 : a.age === 2 ? 1.2 - campus * 0.5 : 1.0 - campus * 0.5)] as [number, number])), A = ARCH[arch], c = dest.c;
  dest.arch = arch; dest.fem = A.fem; dest.age = A.age;
  dest.scale = 0.95 + r() * 0.09; dest.gx = 0.96 + r() * 0.1; dest.gz = 0.95 + r() * 0.12; dest.head = 1;
  let f = 0; const put = (b: number, p: number) => { if (r() < p) f |= 1 << b; };
  if (A.pack) put(WEAR.pack, 0.18 + 0.4 * campus * (A.age === 1 ? 1.2 : 0.4)); if (!A.jog) { put(WEAR.glasses, A.hat ? 0 : A.age === 3 ? 0.3 : 0.13); put(WEAR.scarf, A.hat ? 0 : A.age === 1 ? 0.03 : 0.08); } if (!A.hat) { put(WEAR.beanie, A.jog ? 0.1 : 0.05); if (!(f & (1 << WEAR.beanie)) && A.age < 3) put(WEAR.phones, A.jog ? 0.35 : A.age === 1 ? 0.11 : 0.04); } if (kind === 'ride') f |= (1 << WEAR.helmet); dest.flags = f;
  const top = pick(r, A.top ?? TOPS), bot = pick(r, A.bottom ?? BOTTOMS), jac = pick(r, A.outer ?? JACKETS), bag = pick(r, BAGS);
  c[0] = top[0]; c[1] = top[1]; c[2] = top[2]; c[4] = bot[0]; c[5] = bot[1]; c[6] = bot[2]; c[8] = jac[0]; c[9] = jac[1]; c[10] = jac[2]; c[12] = bag[0]; c[13] = bag[1]; c[14] = bag[2];
  c[3] = pick(r, A.hair); c[7] = pick(r, [[0, 24], [1, 22], [2, 14], [3, 10], [4, 10], [5, 8]] as [number, number][]); c[11] = pick(r, A.skin); const q = r(), [ps, pp] = A.pat ?? [0, 0]; c[15] = q < ps ? (r() < 0.6 ? 1 : 5) : q < ps + pp ? (r() < 0.6 ? 2 : 3) : 0;
  if (kind === 'ride') { dest.scale = 1; c[15] = 0; } else dest.scale *= A.tall ?? 1; // the bicycle has one size: hands, seat and pedals must meet it
  return dest;
}
export const newLook = (): Look => ({ arch: 0, scale: 1, gx: 1, gz: 1, head: 1, flags: 0, c: new Uint8Array(16), fem: false, age: 1 });
