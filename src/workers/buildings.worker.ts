import { ShapeUtils, Vector2 } from 'three';
import type { BuildingRec as BuildingBase } from '../core/types';
/** `sid` (source building id shared by roof sections) is in the data (docs/DATA.md) but not yet in the shared type. */
type BuildingRec = BuildingBase & { sid?: string };
/**
 * Builds one tile of ordinary buildings: walls with a window layout per wall (bays), roofs with eaves, parapets, chimneys,
 * porches, balconies and rooftop plant. The fragment shader (buildings_shader.ts) paints windows from the per-wall bay data.
 *
 * Vertex layout (19 floats): pos 3, normal 3, uv 2 (metres along wall, metres up), aI 4, aW 4, colour 3.
 *   aI = style, seed, wall height, kind (+10 = near-only detail, collapsed by the vertex shader beyond ~70 m)
 *   aW wall   = wall length, bay count, flags, floors*64 + door bay + 1
 *   aW detail = building centre x, z, radius, 0
 * kind: 0 facade wall, 1 flat roof, 2 masonry (parapet, chimney), 3 pitched roof, 4 painted trim, 5 equipment, 6 railing, 7 concrete / stone, 8 sign lettering (aW.w = atlas slot, colour = ink), 9 foundation below the wall.
 */
export const GL = 0.5;
const G0 = GL; // wall base sits this far below the ground height so slopes do not show gaps
const K = { WALL: 0, FLAT: 1, MASON: 2, ROOF: 3, TRIM: 4, EQUIP: 5, RAIL: 6, CONC: 7, SIGN: 8, FOUND: 9 };
const GRID = { o: -8, step: 2, n: 133 }; // ground grid sent by buildings.ts (buildings_ground.ts)
type P2 = Vector2;
type V3 = [number, number, number];
const HOUSE = /^(house|detached|semidetached_house|terrace|cabin|bungalow|duplex|farm|residential)$/;
const SMALL = /garage|garages|shed|static|carport|farm_auxiliary|greenhouse|shelter|hut|kiosk|service|barn|roof/;
const HALL = /university|college|school|church|civic|public|library|hospital|government|kindergarten|chapel|cathedral|museum|religious|stadium/;
const APT = /apartments|dormitory|hotel|fraternity|sorority|residential/;
const SHOP = /retail|commercial|supermarket|shop/;
const OFFICE = /office|industrial|warehouse|manufacture|hangar/;
/** Facade classes: 0 frame house, 1 campus apartment, 2 brick commercial block, 3 brick hall, 4 modern lab, 5 flat-roof office, 6 tower (over about 9 floors), 7 garage / outbuilding. */
export function classOf(b: BuildingRec, area: number, floors: number, streetKind: number, r: number) {
  const c = b.c;
  if (SMALL.test(c) || area < 36) return 7;
  if (c === 'residential') return area < 320 ? 0 : 1;
  if (HOUSE.test(c)) return 0;
  if (HALL.test(c)) return r < .22 && !/church|chapel|cathedral/.test(c) ? 4 : 3;
  if (APT.test(c)) return 1;
  if (SHOP.test(c)) return streetKind > 0 || area < 700 ? 2 : 5;
  if (OFFICE.test(c)) return r < .4 ? 4 : 5;
  // unknown ("yes" or empty): decide by size, height and street
  if (area < 240 && b.h < 8) return 0;
  if (b.h <= 4.8 && area > 450) return 5;
  if (streetKind > 0 && b.h < 22) return r < .7 ? 2 : 1;
  if (floors >= 3 && area < 1800) return r < .65 ? 1 : 2;
  return r < .45 ? 5 : r < .7 ? 2 : r < .85 ? 4 : 1;
}
/** Wall material: 0 red brick, 1 dark brick, 2 limestone, 3 lap siding, 4 precast concrete panel, 5 glass, 6 stucco / EIFS, 7 painted concrete block.
 * A mapped material (building:material) wins. Without one the fallback follows what the data knows: the use (class), height, footprint and levels. Year is not in the data. */
import { LOOKS, SHOP_COLOURS, type Look } from './building_looks';
import { FACES, hexc, shopFront, type Band, type FrontBuilding, type FrontUnit, type SignRect } from './shop_fronts';
const LOOK_SID = new Map(LOOKS.filter((l) => l.sid).map((l) => [l.sid!, l])), LOOK_AT = LOOKS.filter((l) => l.at);
function styleFor(b: BuildingRec, cls: number, r: number, area = 0, floors = 2) {
  const m = b.m ?? '';
  if (/glass/.test(m)) return 5;
  if (/brick/.test(m)) return r < .75 ? 0 : 1;
  if (/stone|limestone/.test(m)) return 2;
  if (/concrete|cement/.test(m)) return area < 400 || b.h < 6 ? 7 : 4;
  if (/plaster|stucco/.test(m)) return 6;
  if (/plastic|wood|vinyl/.test(m)) return 3;
  switch (cls) {
    case 0: return r < .58 ? 3 : r < .8 ? 0 : r < .9 ? 1 : 6;
    case 1: return floors <= 4 ? (r < .5 ? 0 : r < .65 ? 1 : r < .85 ? 3 : 6) : (r < .55 ? 0 : r < .7 ? 1 : r < .88 ? 4 : 6); // low apartment blocks are brick or siding; panels only on the taller ones
    case 2: return r < .72 ? 0 : r < .92 ? 1 : 6;
    case 3: return r < .86 ? 0 : 2;
    case 4: return r < .1 ? 5 : r < .42 ? 4 : r < .8 ? 0 : 6; // glass skins only where a tag or the LOOKS table says so; an unknown office is mostly panel or brick
    case 6: return r < .06 ? 5 : r < .52 ? 4 : r < .86 ? 0 : 1; // an unknown tower: panel with windows or brick (Campustown towers are rarely plain glass boxes)
    case 5:
      if (/industrial|warehouse|manufacture|hangar/.test(b.c)) return r < .45 ? 7 : r < .8 ? 4 : 6;
      if (b.h > 14) return r < .35 ? 4 : r < .6 ? 0 : r < .8 ? 1 : 5;
      if (b.h < 6 && area > 450) return r < .3 ? 7 : r < .5 ? 6 : r < .8 ? 0 : 1; // low wide boxes: block, EIFS or brick
      return r < .4 ? 0 : r < .55 ? 1 : r < .68 ? 4 : r < .85 ? 6 : 7;
    default: return r < .4 ? 3 : r < .7 ? 7 : r < .88 ? 6 : 0;
  }
}
const FLOOR_H = [3.0, 3.1, 3.9, 4.2, 3.9, 3.7, 3.4, 3];
const BAY = [3.3, 3.4, 3.7, 3.5, 1.8, 3.2, 4.5, 3]; // target bay width per class
const lin = (c: number) => Math.pow(c / 255, 2.2);
function hex(s: string): V3 | null { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s); if (!m) return null; let h = m[1]; if (h.length === 3) h = h.replace(/./g, (x) => x + x); const v = parseInt(h, 16); return [lin((v >> 16) & 255), lin((v >> 8) & 255), lin(v & 255)].map((x) => Math.min(x, .9)) as V3; }
function strHash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(s: number) { let a = s >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * V6: roof colour. NAIP gives a dark, noisy median (a quarter of all roofs are under lum 70 of 255), so a roof takes half its colour from the
 * photo and half from a palette chosen by a fixed seed of the source building (same for every roof section), then is lifted to a floor.
 * Pitched: charcoal, brown, grey, red-brown, green-grey, tan, slate. Flat: pale membrane on big commercial roofs about a third of the time, else gravel.
 */
const SHINGLE: V3[] = [[.1, .1, .11], [.17, .12, .09], [.2, .19, .18], [.27, .1, .07], [.1, .15, .12], [.3, .24, .16], [.12, .13, .18]];
function roofColour(photo: V3, pitched: boolean, cls: number, area: number, gseed: number): V3 {
  const r = rng(gseed * 40503 + 9), a = r(), b = r(), c = r();
  let t: V3, w = .5;
  if (pitched) t = SHINGLE[Math.floor(a * SHINGLE.length) % SHINGLE.length];
  else if (area > 500 && (cls === 2 || cls === 5 || cls === 4 || cls === 1) && b < .36) { t = [.5, .5, .47]; w = .7; }
  else t = [.17 + .08 * a, .17 + .07 * a, .16 + .06 * a];
  const m = [0, 1, 2].map((i) => photo[i] * (1 - w) + t[i] * w * (.82 + .4 * c)) as V3, lum = m[0] * .3 + m[1] * .59 + m[2] * .11, floor = pitched ? .085 : .12;
  const k = lum < floor ? floor / Math.max(lum, 1e-3) : 1;
  return m.map((v) => Math.min(.8, v * k)) as V3;
}
/** Cleans a ring: drops repeated and collinear points, orients it (outer CCW, hole CW in x,z maths axes). */
function cleanRing(raw: number[], outer: boolean): P2[] {
  let v: P2[] = [];
  for (let i = 0; i < raw.length; i += 2) { const p = new Vector2(raw[i] / 100, raw[i + 1] / 100), q = v[v.length - 1]; if (!q || Math.hypot(p.x - q.x, p.y - q.y) > .04) v.push(p); }
  while (v.length > 1 && Math.hypot(v[0].x - v[v.length - 1].x, v[0].y - v[v.length - 1].y) <= .04) v.pop();
  for (let pass = 0; pass < 2; pass++) { const w: P2[] = []; for (let i = 0; i < v.length; i++) { const a = v[(i + v.length - 1) % v.length], b = v[i], c = v[(i + 1) % v.length], cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), la = Math.hypot(b.x - a.x, b.y - a.y), lc = Math.hypot(c.x - b.x, c.y - b.y); if (Math.abs(cr) < .012 * la * lc && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) > 0) continue; w.push(b); } v = w; }
  if (v.length < 3) return v;
  let s = 0; for (let i = 0; i < v.length; i++) { const j = (i + 1) % v.length; s += v[i].x * v[j].y - v[j].x * v[i].y; }
  if ((s > 0) !== outer) v.reverse();
  return v;
}
const inPoly = (x: number, z: number, r: P2[]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i].y > z) !== (r[j].y > z) && x < ((r[j].x - r[i].x) * (z - r[i].y)) / (r[j].y - r[i].y) + r[i].x) c = !c; return c; };
/** Offsets a ring by w towards its inside (left of travel); negative w grows it. Miter length is clamped. */
function offset(r: P2[], w: number): P2[] {
  return r.map((b, i) => { const a = r[(i + r.length - 1) % r.length], c = r[(i + 1) % r.length], l1 = Math.hypot(b.x - a.x, b.y - a.y) || 1, l2 = Math.hypot(c.x - b.x, c.y - b.y) || 1, n1x = -(b.y - a.y) / l1, n1y = (b.x - a.x) / l1, n2x = -(c.y - b.y) / l2, n2y = (c.x - b.x) / l2, k = 1 + n1x * n2x + n1y * n2y; let mx = (n1x + n2x) / Math.max(.35, k), my = (n1y + n2y) / Math.max(.35, k); const ml = Math.hypot(mx, my); if (ml > 2.6) { mx *= 2.6 / ml; my *= 2.6 / ml; } return new Vector2(b.x + mx * w, b.y + my * w); });
}

self.onmessage = (e: MessageEvent<{ id: number; b: BuildingRec[]; base: number; st: Float32Array; gs: Float32Array; uses: Float32Array; noFix?: boolean; noDress?: boolean; dm?: number; wy?: Float32Array; ox?: number; oz?: number; fr?: { i: number; b?: FrontBuilding; u: FrontUnit[] }[]; rects?: Record<string, SignRect> }>) => {
  const { id, b: bs, base, st: streets, gs, uses, noFix, noDress, dm = 255, wy = new Float32Array(0), ox = 1e9, oz = 1e9 } = e.data, frontOf = new Map((e.data.fr ?? []).map((f) => [f.i, f])), rects = e.data.rects ?? {}, chk: number[] = [], units: number[] = [], unitTop: number[] = [], looks: number[] = [], boards: { x: number; z: number; l: number; nx: number; nz: number; y: number }[] = [], diag: number[] = [], nUse = uses.length / 7 | 0, uWhy = new Int8Array(nUse); // uWhy: per mapped place, 0 no owner, 1 owner not a shop class, 2 no street wall, 3 too close to a neighbour, 4 unit not drawn, 5 drawn
  /** Ground height (relative to the tile base) at tile-local x, z: bilinear on the 2 m grid sampled from the app's height source. */
  const gnd = (x: number, z: number) => { const u = Math.max(0, Math.min(GRID.n - 1.001, (x - GRID.o) / GRID.step)), v = Math.max(0, Math.min(GRID.n - 1.001, (z - GRID.o) / GRID.step)), i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * GRID.n + i; return (gs[k] * (1 - p) + gs[k + 1] * p) * (1 - q) + (gs[k + GRID.n] * (1 - p) + gs[k + GRID.n + 1] * p) * q; };
  /** Mapped ways (footway, path, cycleway, service, steps) of this tile: x0 z0 x1 z1 halfwidth. A generated porch, step or canopy must stay clear of them. */
  const pcount = [0, 0, 0, 0, 0, 0, 0]; // porches, porches on a way as first placed, moved, dropped, stoops, stoops on a way (dropped), still on a way after placement
  const onWay = (x: number, z: number, pad: number) => { for (let i = 0; i < wy.length; i += 5) { const ax = wy[i], az = wy[i + 1], dx = wy[i + 2] - ax, dz = wy[i + 3] - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); if (Math.hypot(ax + dx * t - x, az + dz * t - z) < wy[i + 4] + pad) return true; } return false; };
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], W: number[] = [], C: number[] = [], X: number[] = [];
  /** Emits a planar polygon (3 or 4 points); winding is chosen so the front face looks along n. */
  const guard = { x: 0, z: 0, r: 1e9, id: 0, y0: -1e9, y1: 1e9 }, bad: string[] = [];
  const poly = (pts: V3[], n: V3, uv: number[][], inf: number[], aw: number[], col: number[]) => {
    for (const q of pts) if (!(Math.hypot(q[0] - guard.x, q[2] - guard.z) < guard.r) || !(q[1] > guard.y0 && q[1] < guard.y1)) { if (bad.length < 20) bad.push(`b${guard.id} ${q.map((v) => Math.round(v)).join(',')} r${Math.round(guard.r)} ${new Error().stack?.split('\n')[2]?.trim().slice(-40)}`); return; } // a vertex far from its building is a bug: drop the face
    const [a, b, c] = pts, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx; if (gx * gx + gy * gy + gz * gz < 1e-10) return;
    const flip = gx * n[0] + gy * n[1] + gz * n[2] < 0, o = P.length / 3;
    pts.forEach((p, i) => { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); U.push(uv[i][0], uv[i][1]); I.push(inf[0], inf[1], inf[2], inf[3]); W.push(aw[0], aw[1], aw[2], aw[3]); C.push(col[0], col[1], col[2]); });
    if (flip) { X.push(o, o + 2, o + 1); if (pts.length > 3) X.push(o, o + 3, o + 2); } else { X.push(o, o + 1, o + 2); if (pts.length > 3) X.push(o, o + 2, o + 3); }
  };
  const WH: number[] = [1, 1, 1];
  /** Roof sections of one source building: shared style, joint footprint area and height, and the rings that decide which walls are interior. */
  const groups = new Map<string, { i: number; ring: P2[]; h: number; area: number }[]>();
  for (const b of bs) if (b.sid) { const ring = cleanRing(b.p, true); if (ring.length < 3) continue; let l = groups.get(b.sid); if (!l) groups.set(b.sid, (l = [])); l.push({ i: b.i, ring, h: b.h, area: Math.abs(ShapeUtils.area(ring)) }); }
  /** One malformed footprint must not cost the whole tile: a failed building is dropped after rolling back its vertices. */
  const build = (b: BuildingRec) => {
    const outer = cleanRing(b.p, true); if (outer.length < 3) return;
    const holes = (b.o ?? []).map((r) => cleanRing(r, false)).filter((r) => r.length >= 3), rings = [outer, ...holes];
    const grp = b.sid ? groups.get(b.sid) ?? null : null, gseed = b.sid ? strHash(b.sid) : b.i, sib = grp ? grp.filter((o) => o.i !== b.i) : [];
    const gArea = grp ? grp.reduce((a, o) => a + o.area, 0) : 0, gH = grp ? grp.reduce((a, o) => Math.max(a, o.h), b.h) : b.h;
    let y0 = b.y - base - GL; const rnd = rng(b.i * 2654435761), rg = rng(gseed * 2654435761 + 17), seed = (gseed * 7919) % 1000 / 1000, rc0 = b.k.map(lin) as V3;
    const area = Math.abs(ShapeUtils.area(outer));
    let ccx = 0, ccz = 0, rad = 0; for (const p of outer) { ccx += p.x; ccz += p.y; } ccx /= outer.length; ccz /= outer.length; for (const p of outer) rad = Math.max(rad, Math.hypot(p.x - ccx, p.y - ccz));
    guard.x = ccx; guard.z = ccz; guard.r = rad + 14; guard.id = b.i; guard.y0 = y0 - 6; guard.y1 = y0 + b.h + (b.rh ?? 0) + 14;
    // nearest street per wall: front wall, shopfront and street kind
    const near = (x: number, z: number) => { let bd = 1e9, bx = 0, bz = 0, bk = 0; for (let i = 0; i < streets.length; i += 5) { const ax = streets[i], az = streets[i + 1], dx = streets[i + 2] - ax, dz = streets[i + 3] - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; bx = px; bz = pz; bk = streets[i + 4]; } } return { d: bd, x: bx, z: bz, k: bk }; };
    const cn = near(ccx, ccz), open = b.c === 'roof' || b.c === 'carport';
    const rr = rg(), r1 = rg(), r2 = rg(), r3 = rg();
    const fr = noFix ? undefined : frontOf.get(b.i), fbd = fr?.b, tb = fbd?.up[fbd.up.length - 1]; // storeys and shop units from the cited table
    const look: Look | undefined = tb ? { style: tb.st, colour: tb.c, bay: tb.bay, win: tb.win, trim: tb.trim, name: '', source: '' } : (b.sid ? LOOK_SID.get(b.sid) : undefined) ?? LOOK_AT.find((l) => { const x = l.at![0] - ox, z = l.at![1] - oz; return inPoly(x, z, outer) || sib.some((o) => inPoly(x, z, o.ring)); }); // a facade with a public source
    if (look && !tb) looks.push(b.i, LOOKS.indexOf(look));
    let floors = Math.max(1, Math.min(40, Math.round(b.h / 3.1)));
    let cls = classOf(b, Math.max(area, gArea), floors, cn.d < 40 ? cn.k : 0, r1);
    if ((cls === 0 || cls === 3) && hasUse.has(b.i) && !/church|chapel|cathedral|stadium/.test(b.c)) cls = b.h > 9.5 ? 1 : 2; // a mapped business in it: a commercial block, not a house
    if (gH >= 28 && (cls === 1 || cls === 2 || cls === 4 || cls === 5) && !/stadium|church|chapel|cathedral/.test(b.c)) cls = 6; // a tower: glass, metal panel or brick with glass strips
    floors = b.l && b.h / +b.l > 2.2 && b.h / +b.l < 6 ? +b.l : Math.max(1, Math.min(40, Math.round((b.h - (cls === 0 ? .3 : 0)) / FLOOR_H[cls])));
    if (look?.floors) floors = Math.min(look.floors, Math.max(1, Math.floor((b.h - .5) / 3))); // the count is for the tallest part: a low section of the same building gets what fits
    if (tb) cls = tb.cls ?? (cls === 0 || cls === 7 ? 2 : cls);
    if (cls === 0 && b.h > 9.5 && Math.max(area, gArea) > 300) cls = 1; // a "house" that tall and wide is an apartment block
    let H = b.h + GL; const style = look?.style ?? styleFor(b, cls, rr, Math.max(area, gArea), floors), fcol = look?.colour ? hex(look.colour) : b.fc ? hex(b.fc) : null;
    const bay = look?.bay ?? (cls === 2 && style <= 1 ? 2.5 + .8 * rg() : cls === 4 ? BAY[4] : BAY[cls] * (.86 + .26 * rg())); // window spacing (m): one value per building
    const wallCol = look?.colour && fcol ? fcol : fcol && (style === 3 || style === 4 || style === 6 || style === 7) ? (fcol[0] > .85 && fcol[1] > .85 && fcol[2] > .85 ? [.97, .97, .96] : fcol) : WH;
    const pitched = !!b.r && !fbd && !open && cls !== 4 && cls !== 5 && cls !== 6;
    const flat = !pitched, parapet = flat && !open && (b.h > 5 || area > 120);
    const rc = roofColour(rc0, pitched, cls, Math.max(area, gArea), gseed);
    const drs = rng(gseed * 2246822519 + 7), dBelt = drs(), dBelt5 = drs(), dPier = drs(), dPier5 = drs(), dressOn = !noDress, tower6 = cls === 6, deck = b.c === 'parking' && (b.l ?? 0) >= 2; // multi-storey car park: open floors between slabs
    const tkS = (seed * 6.3) % 1, ltS = look?.trim, trimBase: V3 = ltS === 1 ? [.62, .59, .52] : ltS === 2 ? [.46, .43, .36] : ltS === 3 ? [.07, .07, .07] : ltS === 4 ? [.2, .13, .1] : cls === 3 ? [.48, .45, .375] : tkS < .4 ? [.46, .43, .36] : tkS < .62 ? [.33, .32, .3] : tkS < .76 ? [.2, .135, .1] : tkS < .88 ? [.55, .53, .47] : [.1, .1, .1];
    // ridge frame for pitched roofs
    let cx = 0, cz = 0, ax = 1, az = 0, hl = 1, hw = 1; const rh = b.rh ?? 0;
    if (pitched) { ax = Math.cos(b.ra!); az = Math.sin(b.ra!); let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9; for (const p of outer) { const a = p.x * ax + p.y * az, c = -p.x * az + p.y * ax; a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, c); c1 = Math.max(c1, c); } const am = (a0 + a1) / 2, cm = (c0 + c1) / 2; cx = am * ax - cm * az; cz = am * az + cm * ax; hl = (a1 - a0) / 2; hw = Math.max(.5, (c1 - c0) / 2); }
    const roofY = (x: number, z: number) => { if (!pitched) return H; const dx = x - cx, dz = z - cz, a = Math.abs(dx * ax + dz * az), c = Math.abs(-dx * az + dz * ax); let k = 1 - c / hw; if (b.r === 2) k = Math.min(k, (hl - a) / hw); return H + rh * Math.max(-.5, k); };

    // ---- walls
    type Wall = { p: P2; q: P2; l: number; nx: number; nz: number; ring: number; i: number; street: number; sk: number; op: P2; oq: P2; ol: number; sub: number; fr: boolean; unit?: { use: number; slot: number; j?: number; k?: number }; fu?: FrontUnit; prim?: boolean };
    const walls: Wall[] = [];
    rings.forEach((r, ri) => { for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], l = Math.hypot(q.x - p.x, q.y - p.y); if (l < .05) continue; const nx = (q.y - p.y) / l, nz = -(q.x - p.x) / l, mx = (p.x + q.x) / 2, mz = (p.y + q.y) / 2, s = ri === 0 ? near(mx, mz) : { d: 1e9, x: 0, z: 0, k: 0 }; const facing = s.d < 60 && ((s.x - mx) * nx + (s.z - mz) * nz) / (s.d || 1) > .45; walls.push({ p, q, l, nx, nz, ring: ri, i, street: facing ? s.d : 1e9, sk: facing ? s.k : 0, op: p, oq: q, ol: l, sub: 0, fr: false }); } });
    let front = -1, fd = 1e9; walls.forEach((w, i) => { if (w.ring === 0 && w.l >= 2.6 && w.street < fd - (w.l > 6 ? 1.5 : 0)) { fd = w.street; front = i; } });
    // a building not near a street fronts its longest outer wall
    if (front < 0) { let bl = 0; walls.forEach((w, i) => { if (w.ring === 0 && w.l > bl) { bl = w.l; front = i; } }); }
    /** Earcut on a messy footprint can return slivers that bridge across a courtyard or outside the building: keep a triangle only if its centre is inside the shape. */
    const triOk = (a: P2, c: P2, d: P2, shape: P2[] = outer) => { const x = (a.x + c.x + d.x) / 3, z = (a.y + c.y + d.y) / 3, ar = Math.abs((c.x - a.x) * (d.y - a.y) - (d.x - a.x) * (c.y - a.y)) / 2, le = Math.max(Math.hypot(c.x - a.x, c.y - a.y), Math.hypot(d.x - c.x, d.y - c.y), Math.hypot(a.x - d.x, a.y - d.y)); if (le > 18 && ar < .004 * le * le) return false; return inPoly(x, z, shape) && (shape !== outer || !holes.some((h) => inPoly(x, z, h))); };
    // door bay plan of a wall (also used before the walls are emitted, to find the ground at the front door)
    const bayPlan = (l: number, fr: boolean, ent: boolean): [number, number] => {
      const dr = fr || ent, minL = cls === 0 ? 2.1 : 2.4; let nb = l < minL ? 0 : Math.max(1, Math.round(l / bay)), doorBay = -1;
      if (cls === 7) nb = fr && l > 2.6 && /garage/.test(b.c) ? 1 : 0;
      if (dr && nb > 0 && cls !== 7) doorBay = cls === 0 ? Math.min(nb - 1, Math.floor(nb * (.2 + .6 * r2))) : Math.floor((nb - 1) / 2 + (nb % 2 === 0 ? r3 * 1.99 - 1 : 0) + .5);
      if (cls === 7 && nb === 1) doorBay = 0;
      if (dr && nb === 0 && l > 1.6 && cls !== 7) { nb = 1; doorBay = 0; }
      return [nb, doorBay];
    };
    // the floor sits at the ground of the front door, not at the median ground of the outline: a door never hangs above the pavement on a slope.
    // The roof keeps its absolute height (H grows by what the floor drops). The wall base below the floor is a plain foundation (skirt) down to the lowest ground.
    if (!noFix && !open && front >= 0) {
      const fw = walls[front], [nb0, db0] = bayPlan(fw.l, true, false), bw0 = fw.l / Math.max(1, nb0), du0 = nb0 > 0 && db0 >= 0 ? (db0 + .5) * bw0 : fw.l / 2, ex0 = (fw.q.x - fw.p.x) / fw.l, ez0 = (fw.q.y - fw.p.y) / fw.l;
      const gd = gnd(fw.p.x + ex0 * du0 + fw.nx * .8, fw.p.y + ez0 * du0 + fw.nz * .8) + .15, dF = Math.max(-1.5, Math.min(1.5, y0 + GL - gd));
      if (Math.abs(dF) > .06) { y0 -= dF; H += dF; }
    }
    guard.y0 = y0 - 14; guard.y1 = y0 + b.h + (b.rh ?? 0) + 18;
    // ground-floor uses (pipeline/uses.py) inside the footprint decide where a shopfront stands; OSM building=retail / commercial counts as a known use too
    const useIn: { x: number; z: number; c: number; s: number; j: number; k: number }[] = [];
    if (!fr) for (let j = 0; j < nUse; j++) if (useOwner[j] === b.i) useIn.push({ x: uses[j * 7], z: uses[j * 7 + 1], c: uses[j * 7 + 2], s: uses[j * 7 + 3], j, k: uses[j * 7 + 6] });
    const tagShop = !fr && SHOP.test(b.c), shopOK = !open && (cls === 1 || cls === 2 || cls === 4 || cls === 5 || cls === 6) && (useIn.length > 0 || tagShop);
    if (shopOK && !look?.floors) floors = Math.max(Math.ceil((H - GL - .9) / 4.2), Math.max(1, Math.min(floors, Math.floor((b.h - 3.4) / 2.9) + 1))); // a shop ground floor is 3.4 m or more: fewer, taller storeys above it than the level count would give; and never taller than 4.2 m (a tower mapped with few levels gets more, lower storeys)
    const fhw = (H - GL - .9) / floors, old = cls === 2 && style <= 1 && floors >= 2 && floors <= 5;
    if (useIn.length && !shopOK) { diag.push(b.i, 1, cls, floors, b.h); for (const u of useIn) uWhy[u.j] = 1; }
    // street-facing walls become shop units: one per business, split between two businesses at the midpoint of their points
    const W2: Wall[] = [];
    if (shopOK) {
      const sw: number[] = []; walls.forEach((w, wi) => { if (w.ring === 0 && w.l > 3 && (wi === front || w.street < 30)) sw.push(wi); });
      if (useIn.length && !sw.length) { diag.push(b.i, 2, cls, floors, b.h); for (const u of useIn) uWhy[u.j] = 2; }
      const bucket = new Map<number, typeof useIn>();
      for (const u of useIn) { let bd = 1e9, bi = -1; for (const wi of sw) { const w = walls[wi], dx = w.q.x - w.p.x, dz = w.q.y - w.p.y, t = Math.max(0, Math.min(1, ((u.x - w.p.x) * dx + (u.z - w.p.y) * dz) / (w.l * w.l))), d = Math.hypot(w.p.x + dx * t - u.x, w.p.y + dz * t - u.z); if (d < bd) { bd = d; bi = wi; } } if (bi >= 0) { let l = bucket.get(bi); if (!l) bucket.set(bi, (l = [])); l.push(u); } }
      walls.forEach((w, wi) => {
        const isF = wi === front; w.fr = isF;
        if (!sw.includes(wi) || (!bucket.has(wi) && !tagShop)) { W2.push(w); return; }
        const ex = (w.q.x - w.p.x) / w.l, ez = (w.q.y - w.p.y) / w.l, us = (bucket.get(wi) ?? []).map((u) => ({ u, t: Math.max(0, Math.min(w.l, (u.x - w.p.x) * ex + (u.z - w.p.y) * ez)) })).sort((a, c) => a.t - c.t), keep: typeof us = [];
        for (const e of us) if (!keep.length || e.t - keep[keep.length - 1].t > 2.6) keep.push(e); else uWhy[e.u.j] = 3;
        if (!keep.length) { W2.push({ ...w, unit: { use: 1, slot: -1 } }); return; }
        keep.forEach((e, k) => { const a = k ? (keep[k - 1].t + e.t) / 2 : 0, c = k + 1 < keep.length ? (e.t + keep[k + 1].t) / 2 : w.l, P = new Vector2(w.p.x + ex * a, w.p.y + ez * a), Q = new Vector2(w.p.x + ex * c, w.p.y + ez * c); W2.push({ ...w, p: P, q: Q, l: c - a, sub: k, unit: { use: e.u.c, slot: e.u.s, j: e.u.j, k: e.u.k } }); uWhy[e.u.j] = 4; });
      });
      // a wall without a business of its own belongs to the shop round the corner: same use, same colour
      const nw = W2.length; for (let pass = 0; pass < 3; pass++) for (let i = 0; i < nw; i++) { const w = W2[i]; if (!w.unit || w.unit.k !== undefined) continue; for (const o of W2) if (o.unit?.k !== undefined && (o.q.distanceTo(w.p) < 1.6 || o.p.distanceTo(w.q) < 1.6)) { w.unit = { use: o.unit.use, slot: -1, k: o.unit.k }; break; } }
    } else if (fr?.u.length) { // walls cut where the units of the table begin and end; what is left between them is plain wall
      const best = new Map<FrontUnit, { w: Wall; l: number }>();
      for (const w of walls) {
        w.fr = false; if (w.ring !== 0) { W2.push(w); continue; } const ex = (w.q.x - w.p.x) / w.l, ez = (w.q.y - w.p.y) / w.l, cut: { a: number; b: number; u: FrontUnit }[] = [];
        for (const u of fr.u) { // r = left and right end as seen from the street = from q towards p
          const [xa, za, xb, zb] = u.r, dx = xb - xa, dz = zb - za, dl = Math.hypot(dx, dz) || 1; if (-(dx * ex + dz * ez) / dl < .93) continue;
          const tr = (xa - ox - w.p.x) * ex + (za - oz - w.p.y) * ez, tl = (xb - ox - w.p.x) * ex + (zb - oz - w.p.y) * ez, off = (((xa + xb) / 2 - ox) - w.p.x) * w.nx + (((za + zb) / 2 - oz) - w.p.y) * w.nz; if (Math.abs(off) > 1.6) continue;
          let a = Math.max(0, tl), c = Math.min(w.l, tr); if (a < .35) a = 0; if (c > w.l - .35) c = w.l; if (c - a > 1) cut.push({ a, b: c, u });
        }
        cut.sort((m, n) => m.a - n.a); let x = 0; const part = (a: number, c: number, u?: FrontUnit) => { if (c - a < .02) return; const s: Wall = { ...w, p: new Vector2(w.p.x + ex * a, w.p.y + ez * a), q: new Vector2(w.p.x + ex * c, w.p.y + ez * c), l: c - a, sub: a > 0 ? 1 : 0, fu: u }; W2.push(s); if (u && (best.get(u)?.l ?? 0) < c - a) best.set(u, { w: s, l: c - a }); };
        for (const c of cut) { if (c.a < x) c.a = x; if (c.b - c.a < 1) continue; part(x, c.a); part(c.a, c.b, c.u); x = c.b; } part(x, w.l);
      }
      for (const { w } of best.values()) w.prim = true;
    } else for (const w of walls) { w.fr = false; W2.push(w); }
    if (front >= 0 && !shopOK && !fr?.u.length && !(fbd?.fs && !fbd.fs.split('').some((c) => walls[front].nx * FACES[c][0] + walls[front].nz * FACES[c][1] > .75))) walls[front].fr = true;
    const detailInf = [style, seed, H, 0], dW = [ccx, ccz, rad + 8, 0];
    let gLow = 1e9, wLow = 1e9;
    /** Plain foundation where the ground drops below the wall base: concrete skirt down to the ground along the wall (1 m steps), never above the wall. */
    const skirt = (A: number[], B: number[], nx: number, nz: number, u0: number, aw: number[]) => {
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]), n = Math.max(1, Math.ceil(len)); let ga = gnd(A[0], A[1]); gLow = Math.min(gLow, ga);
      for (let k = 1; k <= n; k++) {
        const x = A[0] + (B[0] - A[0]) * k / n, zq = A[1] + (B[1] - A[1]) * k / n, xa = A[0] + (B[0] - A[0]) * (k - 1) / n, za = A[1] + (B[1] - A[1]) * (k - 1) / n, gb = gnd(x, zq); gLow = Math.min(gLow, gb);
        const ba = Math.min(ga - .12, y0), bb = Math.min(gb - .12, y0);
        if (!noFix && (ba < y0 - .01 || bb < y0 - .01)) { const ka = u0 + len * (k - 1) / n, kb = u0 + len * k / n; poly([[xa, ba, za], [x, bb, zq], [x, y0, zq], [xa, y0, za]], [nx, 0, nz], [[ka, ba - y0], [kb, bb - y0], [kb, 0], [ka, 0]], [style, seed, H, K.FOUND], aw, [1, 1, 1]); wLow = Math.min(wLow, ba, bb); }
        ga = gb;
      }
    };

    /** Another building stands directly against this wall. */
    const walled = (w: { nx: number; nz: number; street: number }) => { const v = walls.find((q) => q.nx === w.nx && q.nz === w.nz && q.ring === 0); if (!v) return false; const x = (v.p.x + v.q.x) / 2 + v.nx, z = (v.p.y + v.q.y) / 2 + v.nz; return bs.some((o) => o.i !== b.i && Math.abs(o.p[0] / 100 - x) < 90 && Math.abs(o.p[1] / 100 - z) < 90 && inPoly(x, z, cleanRing(o.p, true))); };
    /** Does this wall belong to a street front of the table (cornice, window heads, pilasters)? A cut corner between two fronts counts too. */
    const isFace = (w: { nx: number; nz: number; ring: number; ol: number; street: number }, one?: string) => w.ring === 0 && !one && !fbd?.fs ? w.street <= 32 && !walled(w) : w.ring === 0 && [...(one ?? fbd?.fs ?? '')].some((c) => { const f = FACES[c]; return w.nx * f[0] + w.nz * f[1] > (!one && w.ol < 4.5 ? .3 : .75); });
    const unitTopOf = (u: FrontUnit) => Math.min(H - .3, G0 + (u.T ?? fbd?.gf ?? 3.8));
    /** Wall of a building in the table, from wall parameter ua to ub (m) and height yb up: the ground storey (left out where a shop front stands), then the bands. Each band is a quad of its own with rows counted from its foot. */
    const bandWall = (A: number[], B: number[], ua: number, ub: number, yb: number, w: Wall, cls: number) => {
      const { l, nx, nz } = w, put = (v0: number, v1: number, shift: number, HH: number, st: number, col: V3, nb: number, fl: number, rows: number, dr: number) => { const a = Math.max(v0, yb), c = Math.min(v1, H); if (c - a < .02) return; poly([[A[0], y0 + a, A[1]], [B[0], y0 + a, B[1]], [B[0], y0 + c, B[1]], [A[0], y0 + c, A[1]]], [nx, 0, nz], [[ua, a - shift], [ub, a - shift], [ub, c - shift], [ua, c - shift]], [st, seed, HH, K.WALL], [l, nb, fl, rows * 64 + dr + 1], col); };
      const wv = 512 * Math.floor(rng(b.i * 131 + w.i * 977)() * 16), bn = (bb: number | undefined) => { const q = bb ?? 3.4; return l < 1.9 ? 0 : Math.max(1, Math.round(l / q)); }, g = fbd!.g ?? {}, u0 = fbd!.up[0], gT = w.fu ? unitTopOf(w.fu) : G0 + fbd!.gf, gst = g.st ?? u0?.st ?? style, gc = g.c ?? u0?.c, colOf = (c?: string, st = 0): V3 => (c ? hexc(c) : WH as V3);
      const face = !!fbd!.fs && isFace(w);
      if (fbd!.fs && !face && !w.fu && (fbd!.sd || w.street > 32)) { // side or back wall away from a street: plain, with a few windows when the table gives a spacing
        const s = fbd!.sd ?? {}, n = s.bay && w.ring === 0 ? bn(s.bay) : 0, k = Math.max(1, Math.round((H - G0 - .9) / 3.9)); put(0, H, 0, H, s.st ?? u0?.st ?? style, colOf(s.c ?? u0?.c), n, 1 + wv + 262144 * 2 + 2097152 * 4, k, -1); return; }
      if (!w.fu) put(0, G0 + fbd!.gf, 0, G0 + .9 + fbd!.gf * 3, gst, colOf(gc), bn(g.bay ?? u0?.bay), (u0?.cls ?? 2) + wv + 262144 * (g.win ?? 0) + 2097152 * (u0?.trim ?? 0), 3, -1);
      let v = G0 + fbd!.gf; if (w.fu && gT < v - .02) put(gT, v, 0, G0 + .9 + 90, gst, colOf(gc), 0, 2, 1, -1); // plain wall between a low unit and the storey line
      fbd!.up.forEach((q: Band, i) => {
        const last = i === fbd!.up.length - 1, top = last || !q.to ? H : Math.min(H, G0 + q.to); if (top - v < .3) return; const full = !last && q.to ? G0 + q.to : top, cut = full > H + .5, fh = (full - v - (last ? .9 : 0)) / q.rows, HH = last ? H - v + G0 + fh : G0 + .9 + fh * (q.rows + 3), nb = cut && H - v < fh * .85 ? 0 : bn(q.bay), bw = l / Math.max(1, nb), st = q.st ?? style, a0 = w.fu && i === 0 ? Math.max(v, gT) : v;
        put(a0, top, v - G0 - fh, HH, st, colOf(q.c), nb, (q.cls ?? 1) + wv + 262144 * (q.win ?? 0) + 2097152 * (q.trim ?? 0), last ? q.rows + 1 : q.rows + 3, -1);
        if (face && (q.pl || q.hd) && yb < v + .1 && nb > 0) { // the sizes of the openings repeat those of the shader (window types 2 to 5)
          const wt = q.win ?? 0, sx = Math.min(bw - .45, wt === 3 ? 1.85 : wt === 4 ? bw - .35 : Math.min(1.7, Math.max(.95, .98 + (fh - 3.6) * .28))), si = wt === 3 ? fh * .22 : wt === 4 ? .6 : fh * .19, sy = Math.min(fh - si - .3, wt === 3 ? Math.min(2.6, Math.max(1.6, fh * .47)) : wt === 4 ? fh - 1 : Math.min(3.6, Math.max(1.7, fh * .53)));
          if (q.pl) { const pw = q.pl.w ?? .42, c = q.pl.c ? hexc(q.pl.c) : colOf(q.c); for (let k = 0; k <= nb; k++) { const u = k * bw, a = Math.max(ua, u - pw / 2), e = Math.min(ub, u + pw / 2); if (e - a > .1) wbox(w, a, e, 0, q.pl.n ?? .13, y0 + a0 + .2, y0 + Math.min(top, H - (fbd!.cr ? (fbd!.cr.h ?? .8) - .3 : .4)), q.pl.c ? K.TRIM : K.MASON, c); } }
          if (q.hd && wt >= 2 && wt <= 5) { const c = hexc(q.hd.c), ex = (w.q.x - w.p.x) / l, ez = (w.q.y - w.p.y) / l, N3: V3 = [nx, 0, nz], inf = [0, seed, H, K.TRIM], z = [0, 0, 0, 0];
            for (let r = 0; r < q.rows; r++) for (let k = 0; k < nb; k++) { const u = (k + .5) * bw, yt = y0 + v + r * fh + si + sy; if (yt > y0 + H - .3 || u - sx / 2 < ua || u + sx / 2 > ub) continue;
              if (q.hd.s) wbox(w, u - sx / 2 - .1, u + sx / 2 + .1, 0, .1, yt - sy - .16, yt - sy, K.TRIM, c);
              if (q.hd.t === 'f') { wbox(w, u - sx / 2 - .14, u + sx / 2 + .14, 0, .09, yt, yt + .26, K.TRIM, c); continue; }
              const R = wt === 5 ? sx / 2 : sx * .72, cy = wt === 5 ? yt - R : yt + .1 - R, g0 = wt === 5 ? 0 : Math.acos(Math.min(1, (sx / 2 + .08) / R)), m = wt === 5 ? 8 : 5, Q = (g: number, rr: number, n: number): V3 => [w.p.x + ex * (u + rr * Math.cos(g)) + nx * n, cy + rr * Math.sin(g), w.p.y + ez * (u + rr * Math.cos(g)) + nz * n];
              for (let i = 0; i < m; i++) { const a = g0 + (Math.PI - 2 * g0) * i / m, e = g0 + (Math.PI - 2 * g0) * (i + 1) / m, h = (a + e) / 2; poly([Q(a, R, .1), Q(e, R, .1), Q(e, R + .2, .1), Q(a, R + .2, .1)], N3, [[0, 0], [1, 0], [1, 1], [0, 1]], inf, z, c); poly([Q(a, R + .2, 0), Q(e, R + .2, 0), Q(e, R + .2, .1), Q(a, R + .2, .1)], [ex * Math.cos(h), Math.sin(h), ez * Math.cos(h)], [[0, 0], [1, 0], [1, 1], [0, 1]], inf, z, c); poly([Q(a, R, 0), Q(e, R, 0), Q(e, R, .1), Q(a, R, .1)], [-ex * Math.cos(h), -Math.sin(h), -ez * Math.cos(h)], [[0, 0], [1, 0], [1, 1], [0, 1]], inf, z, [c[0] * .6, c[1] * .6, c[2] * .6]); } } }
        }
        if (q.co && (!fbd!.fs || face) && yb < v + .1) ledge(w, ua, ub, y0 + v + (fbd!.fs ? .03 : -.12), .16, .1, hexc(q.co));
        if (q.chk && w.ring === 0 && nb > 1 && yb < v + .1) { const ex = (w.q.x - w.p.x) / l, ez = (w.q.y - w.p.y) / l, hw = Math.min(.95, bw / 2 - .95); if (hw > .3) for (let r = 0; r < q.rows; r++) for (let k = 1; k < nb; k++) { const u = k * bw, s = 1 - u / l; if (u - hw < ua || u + hw > ub || (q.chr && (s < q.chr[0] || s > q.chr[1]))) continue; const c = hexc(q.chk[Math.floor(rng(b.i * 7 + w.i * 131 + r * 977 + k * 31 + i)() * q.chk.length)]), y1 = y0 + v + r * fh + .2, y2 = y0 + v + (r + 1) * fh - .1, P = (a: number, y: number): V3 => [w.p.x + ex * a + nx * .03, y, w.p.y + ez * a + nz * .03]; poly([P(u - hw, y1), P(u + hw, y1), P(u + hw, y2), P(u - hw, y2)], [nx, 0, nz], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, seed, H, K.TRIM], [0, 0, 0, 0], c); } }
        if (q.bal && w.ring === 0 && w.street < 60 && nb > 1) for (let r = 0; r < q.rows; r++) for (let k = Math.floor(q.bal / 2); k < nb; k += q.bal) { const u = (k + .5) * bw, yy = v + r * fh; if (yy < yb || u < ua || u > ub) continue; const h = Math.min(.95, bw / 2 - .15); balcony(w, u, h, y0 + yy + .02, q.balc ? hexc(q.balc) : [.05, .05, .055]); }
        v = top;
      });
    };
    const wbox = (w: Wall, u0: number, u1: number, n0: number, n1: number, ya: number, yb: number, kind: number, col: number[]) => { const ex = (w.q.x - w.p.x) / w.l, ez = (w.q.y - w.p.y) / w.l, P = (u: number, n: number, y: number): V3 => [w.p.x + ex * u + w.nx * n, y, w.p.y + ez * u + w.nz * n], inf = [0, seed, H, kind], z = [0, 0, 0, 0], a = u1 - u0, d = n1 - n0, h = yb - ya, F = (p: V3[], n: V3, x: number, y: number) => poly(p, n, [[0, 0], [x, 0], [x, y], [0, y]], inf, z, col);
      F([P(u0, n1, ya), P(u1, n1, ya), P(u1, n1, yb), P(u0, n1, yb)], [w.nx, 0, w.nz], a, h); F([P(u0, n0, ya), P(u0, n1, ya), P(u0, n1, yb), P(u0, n0, yb)], [-ex, 0, -ez], d, h); F([P(u1, n0, ya), P(u1, n1, ya), P(u1, n1, yb), P(u1, n0, yb)], [ex, 0, ez], d, h); if (kind !== K.RAIL) { F([P(u0, n0, yb), P(u1, n0, yb), P(u1, n1, yb), P(u0, n1, yb)], [0, 1, 0], a, d); F([P(u0, n0, ya), P(u1, n0, ya), P(u1, n1, ya), P(u0, n1, ya)], [0, -1, 0], a, d); } };
    const ledge = (w: Wall, a: number, c: number, y: number, h: number, d: number, col: number[]) => wbox(w, a, c, 0, d, y, y + h, K.TRIM, col);
    const balcony = (w: Wall, u: number, h: number, y: number, col: number[]) => { wbox(w, u - h, u + h, 0, 1.15, y - .16, y, K.CONC, [.8, .79, .76]); wbox(w, u - h, u + h, .05, 1.12, y, y + 1, K.RAIL, col); };
    W2.forEach((w, wi) => {
      const { p, q, l, nx, nz } = w, isFront = w.fr, ent = !!w.unit, gy0 = y0 + GL;
      if (open) return; // carports and canopies get posts instead of walls
      // parts of one building: wall stretches that coincide with a sibling's wall are interior, or start above the lower sibling's roof
      const cov: { a: number; b: number; h: number }[] = [];
      if (w.ring === 0 && sib.length) { const ex0 = (q.x - p.x) / l, ez0 = (q.y - p.y) / l; for (const o of sib) for (let k = 0; k < o.ring.length; k++) { const a = o.ring[k], c = o.ring[(k + 1) % o.ring.length], ol = Math.hypot(c.x - a.x, c.y - a.y); if (ol < .2 || ((c.x - a.x) * ex0 + (c.y - a.y) * ez0) / ol > -.96) continue; const da = (a.x - p.x) * ez0 - (a.y - p.y) * ex0, dc = (c.x - p.x) * ez0 - (c.y - p.y) * ex0; if (Math.abs(da) > .4 || Math.abs(dc) > .4) continue; const ta = (a.x - p.x) * ex0 + (a.y - p.y) * ez0, tc = (c.x - p.x) * ex0 + (c.y - p.y) * ez0, lo = Math.max(0, Math.min(ta, tc)), hi = Math.min(l, Math.max(ta, tc)); if (hi - lo > .25) cov.push({ a: lo / l, b: hi / l, h: o.h }); } }
      const shopClear = !cov.some((c) => c.a <= .5 && c.b >= .5) && cov.reduce((q, c) => q + Math.max(0, c.b - c.a), 0) < .5, clear = cov.length === 0, exw = (q.x - p.x) / l, ezw = (q.y - p.y) / l, gy = gy0;
            // oriented box: e = along wall, n = outwards; (du, dn) centre in wall frame, half sizes, y range
            const obox = (cu: number, cn2: number, hu: number, hn: number, ya: number, yb: number, kind: number, col: number[], detail = true, top = true) => {
              const st = style; if (ya <= gy0 + .01 && kind !== K.RAIL) { let m = 1e9; for (const [su, sn] of [[-hu, -hn], [hu, -hn], [hu, hn], [-hu, hn]]) m = Math.min(m, gnd(p.x + exw * (cu + su) + nx * (cn2 + sn), p.y + ezw * (cu + su) + nz * (cn2 + sn))); ya = Math.min(ya, m - .08); } // steps, decks and stoops reach down to the ground
              const px = p.x + exw * cu + nx * cn2, pz = p.y + ezw * cu + nz * cn2, inf = [st, seed, H, kind + (detail ? 10 : 0)], aw2 = detail ? dW : [0, 0, 0, 0], h = yb - ya;
              const c: V3[] = [[px - exw * hu - nx * hn, 0, pz - ezw * hu - nz * hn], [px + exw * hu - nx * hn, 0, pz + ezw * hu - nz * hn], [px + exw * hu + nx * hn, 0, pz + ezw * hu + nz * hn], [px - exw * hu + nx * hn, 0, pz - ezw * hu + nz * hn]];
              for (let s = 0; s < 4; s++) { const a = c[s], d = c[(s + 1) % 4], sl = Math.hypot(d[0] - a[0], d[2] - a[2]), sn: V3 = [-(d[2] - a[2]) / sl, 0, (d[0] - a[0]) / sl]; if (s === 0 && cn2 - hn < .005) continue; /* the side that lies on the wall is never seen */ poly([[a[0], ya, a[2]], [d[0], ya, d[2]], [d[0], yb, d[2]], [a[0], yb, a[2]]], sn, [[0, 0], [sl, 0], [sl, h], [0, h]], inf, aw2, col); }
              if (top) poly([[c[0][0], yb, c[0][2]], [c[1][0], yb, c[1][2]], [c[2][0], yb, c[2][2]], [c[3][0], yb, c[3][2]]], [0, 1, 0], [[0, 0], [2 * hu, 0], [2 * hu, 2 * hn], [0, 2 * hn]], inf, aw2, col);
              if (h < .4 && kind === K.TRIM) poly([[c[0][0], ya, c[0][2]], [c[1][0], ya, c[1][2]], [c[2][0], ya, c[2][2]], [c[3][0], ya, c[3][2]]], [0, -1, 0], [[0, 0], [2 * hu, 0], [2 * hu, 2 * hn], [0, 2 * hn]], inf, aw2, [.8, .79, .75]); // pale ceiling under porch roofs and canopies
            };
      /** Bottom of the wall at parameter m along it: 0 from the ground, a sibling's height when it stands on a lower neighbour, -1 when interior. */
      const ybAt = (m: number) => { let h = -1; for (const c of cov) if (m >= c.a && m <= c.b) h = Math.max(h, c.h); return h < 0 ? 0 : h >= b.h - .05 ? -1 : h + GL; };
      const shop = ent;
      // bays: whole number per wall, window always inside its bay
      let [nb, doorBay] = bayPlan(l, isFront, ent);
      const garage = cls === 7 && doorBay === 0 && /garage/.test(b.c);
      const balc = cls === 1 && isFront && !shop && nb >= 2 && floors >= 2 && floors < 8;
      const porch = cls === 0 && isFront && l >= 5 && r2 < .72 && fd > 3.5 && nb > 0;
      const wvar = shop ? (w.unit!.k ?? gseed) % 16 : Math.floor(rng(b.i * 131 + wi * 977)() * 16), flags = cls + (isFront ? 8 : 0) + (shop ? 16 : 0) + (garage ? 32 : 0) + (balc ? 64 : 0) + (porch ? 128 : 0) + 512 * wvar + 8192 * (w.unit?.use ?? 0) + (old ? 131072 : 0) + 262144 * (look?.win ?? 0) + 2097152 * (look?.trim ?? 0);
      // long walls of blocks get an entrance every 12 to 20 m (the shader paints the door and a stair-glazed bay above it, the stoops follow below)
      const perOK = !shop && !fbd && !open && w.ring === 0 && clear && !tower6 && (cls === 1 || cls === 2 || cls === 3 || cls === 5) && nb >= 8 && l >= (isFront ? 24 : 40) && dressOn && !deck && !!(dm & 8), per = perOK ? Math.max(4, Math.min(10, Math.round((12 + 8 * ((seed * 7.3) % 1)) / (l / nb)))) : 0, phase = per ? (doorBay >= 0 ? doorBay % per : Math.floor(per / 2)) : 0;
      const aw = [l, nb + 256 * per, flags, floors * 64 + doorBay + 1];
      const cuts = [0, 1]; if (pitched && b.r === 1 && w.ring === 0) { const c = (v: P2) => -(v.x - cx) * az + (v.y - cz) * ax, c0 = c(p), c1 = c(q); if (c0 * c1 < 0) cuts.splice(1, 0, c0 / (c0 - c1)); }
      for (const c of cov) cuts.push(c.a, c.b); cuts.sort((m, n) => m - n);
      const flatTop = !pitched ? H : 0;
      for (let k = 0; k + 1 < cuts.length; k++) {
        const s = cuts[k], t = cuts[k + 1]; if (t - s < 1e-4) continue; const yb = ybAt((s + t) / 2); if (yb < 0) continue;
        const A = [p.x + (q.x - p.x) * s, p.y + (q.y - p.y) * s], B = [p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t];
        const ha = pitched ? Math.max(H, roofY(A[0], A[1])) : H, hb = pitched ? Math.max(H, roofY(B[0], B[1])) : H; // gable and hip walls rise to the roof surface void flatTop;
        if (fbd && !pitched) bandWall(A, B, l * s, l * t, yb, w, cls);
        else poly([[A[0], y0 + yb, A[1]], [B[0], y0 + yb, B[1]], [B[0], y0 + hb, B[1]], [A[0], y0 + ha, A[1]]], [nx, 0, nz], [[l * s, yb], [l * t, yb], [l * t, hb], [l * s, ha]], [style, seed, H, K.WALL], aw, wallCol);
        if (yb === 0 && !(fbd && w.fu)) { wLow = Math.min(wLow, y0); skirt(A, B, nx, nz, l * s, aw); }
      }
      // ---- dressing of plain walls: plinth, belt courses, bay piers (real relief, 4 to 12 cm: a shadow line the shader cannot make). Shop fronts and table buildings keep their own.
      if (!fbd && !shop && !open && w.ring === 0 && clear && l >= 2.6 && cls !== 7 && dressOn) {
        const V = (u: number, n: number, y: number): V3 => [p.x + exw * u + nx * n, y, p.y + ezw * u + nz * n], z0 = [0, 0, 0, 0], N3: V3 = [nx, 0, nz];
        /** Block proud of the wall by d, wall-aligned texture coordinates, front, top, ends and (for projecting courses) the shaded underside. */
        const slab = (u0: number, u1: number, d: number, ya: number, yt: number, kind: number, col: number[], top = true, under = false) => {
          if (u1 - u0 < .05 || yt - ya < .02) return; const inf = [style, seed, H, kind], c2 = col.map((k) => k * .66), v0 = ya - y0, v1 = yt - y0, ms = kind === K.MASON, zf = ms ? [0, 1.07, 0, 0] : z0, ze = ms ? [0, .8, 0, 0] : z0, ce = ms ? (style === 0 ? [.42, .19, .13] : style === 1 ? [.27, .19, .155] : col.map((k) => k * .7)) : col.map((k) => k * .9), ie = ms ? [style, seed, H, K.TRIM] : inf; // brick piers: the shader scales the brick by aW.y (a pier is a little lighter in front, darker on its sides)
          poly([V(u0, d, ya), V(u1, d, ya), V(u1, d, yt), V(u0, d, yt)], N3, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], inf, zf, col);
          if (top) poly([V(u0, 0, yt), V(u1, 0, yt), V(u1, d, yt), V(u0, d, yt)], [0, 1, 0], [[u0, 0], [u1, 0], [u1, d], [u0, d]], inf, zf, col);
          if (under) poly([V(u0, 0, ya), V(u1, 0, ya), V(u1, d, ya), V(u0, d, ya)], [0, -1, 0], [[u0, 0], [u1, 0], [u1, d], [u0, d]], inf, z0, c2);
          poly([V(u0, 0, ya), V(u0, d, ya), V(u0, d, yt), V(u0, 0, yt)], [-exw, 0, -ezw], [[u0, v0], [u0 + d, v0], [u0 + d, v1], [u0, v1]], ie, ze, ce);
          poly([V(u1, 0, ya), V(u1, d, ya), V(u1, d, yt), V(u1, 0, yt)], [exw, 0, ezw], [[u1, v0], [u1 + d, v0], [u1 + d, v1], [u1, v1]], ie, ze, ce);
        };
        const stoneT = seed * 3.1 % 1, stone: V3 = stoneT < .4 ? [.5, .47, .4] : stoneT < .75 ? [.42, .4, .37] : [.55, .52, .45], fnd = cls === 0 ? G0 + .4 : cls === 3 ? G0 + .9 : G0 + .35, fh2 = (H - G0 - (cls === 6 ? .5 : .9)) / floors;
        // plinth: water table of cast stone along the whole wall, the shader paints the foundation below it
        if (cls <= 6 && dm & 1) slab(0, l, cls === 3 ? .07 : .05, y0, y0 + fnd, K.CONC, cls === 0 && style === 3 ? [.55, .54, .5] : stone, true);
        const brickish = style <= 2, belt = !deck && (cls === 2 || cls === 3 || (cls === 1 && brickish && dBelt < .45) || (cls === 5 && style <= 1 && dBelt5 < .3));
        // corner boards of frame houses: the board stands 3 cm proud at both ends of the wall, in the trim colour the shader uses
        if ((dm & 32) && cls === 0 && style === 3 && l >= 2.6) {
          const pal: V3[] = [[.62, .6, .55], [.36, .43, .5], [.58, .5, .36], [.4, .46, .36], [.66, .65, .62], [.45, .24, .2], [.26, .32, .4], [.52, .56, .48]], pc2 = fcol && wallCol !== WH ? wallCol : seed < .2 ? pal[0] : seed < .34 ? pal[1] : seed < .48 ? pal[2] : seed < .6 ? pal[3] : seed < .72 ? pal[4] : seed < .84 ? pal[5] : seed < .92 ? pal[6] : pal[7], tl = pc2[0] * .3 + pc2[1] * .59 + pc2[2] * .11, ts = (seed * 7.7) % 1, tc: V3 = tl > .55 ? (ts < .4 ? [.22, .24, .26] : ts < .6 ? [.3, .38, .3] : [.9, .9, .88]) : [.88, .87, .84], top = y0 + H - .16;
          slab(0, .13, .03, y0 + fnd, top, K.TRIM, tc, false); slab(l - .13, l, .03, y0 + fnd, top, K.TRIM, tc, false);
        }
        // multi-storey car park: each floor is a dark open strip between the slab edge and a guard wall, with columns every 7 to 8 m
        if (deck && floors >= 2 && l >= 6 && (dm & 64)) {
          const fd2 = (H - G0 - .3) / floors, dark: V3 = [.05, .05, .056], conc: V3 = [.5, .49, .46], inf2 = [style, seed, H, K.TRIM], nc = Math.max(1, Math.round(l / 7.5)), cw = l / nc;
          for (let r = 0; r < floors; r++) {
            const ya = y0 + G0 + r * fd2, y1b = r === floors - 1 ? y0 + H - .55 : ya + fd2 - .32, y0b = ya + (r === 0 ? .3 : .95); // the ground floor is open to the knee, the others behind a 0.95 m guard wall
            if (r > 0) slab(0, l, .04, ya + .02, y0b, K.CONC, conc, false); // guard wall hides the windows the shader would paint
            if (y1b - y0b > .4) for (let k = 0; k < nc; k++) { const ua = k * cw + .27, ub = (k + 1) * cw - .27; poly([V(ua, .03, y0b), V(ub, .03, y0b), V(ub, .03, y1b), V(ua, .03, y1b)], N3, [[0, 0], [1, 0], [1, 1], [0, 1]], inf2, z0, dark); }
            slab(0, l, .07, ya + fd2 - .34 > y0 + H - .6 ? y0 + H - .9 : ya + fd2 - .34, ya + fd2 - .02 > y0 + H - .5 ? y0 + H - .55 : ya + fd2 - .02, K.CONC, conc, true, true); // slab edge
          }
          for (let k = 0; k <= nc; k++) slab(Math.max(0, k * cw - .22), Math.min(l, k * cw + .22), .08, y0 + fnd, y0 + H - .55, K.CONC, conc, false);
        }
        // belt courses at the floor lines (same lines the shader uses for its paint)
        if ((dm & 2) && belt && !tower6 && floors >= 2 && l >= 4) for (let r = 1; r < floors; r++) { const y = y0 + G0 + r * fh2; if (y + .4 > y0 + H) continue; slab(0, l, .045, y - .01, y + (cls === 3 ? .17 : .13), K.TRIM, trimBase, true, true); }
        // bay piers: the vertical rhythm of a masonry block, projecting 7 cm, on the bay boundaries
        const bw2 = nb > 0 ? l / nb : 0;
        if ((dm & 4) && !deck && nb >= 3 && bw2 >= 2.3 && l >= 7 && floors >= 2 && !tower6 && ((cls === 2 && brickish && dPier < .55) || (cls === 3 && brickish && dPier < .6) || (cls === 1 && brickish && dPier < .4) || (cls === 5 && style <= 1 && dPier5 < .3))) {
          const hi = y0 + H - (cls === 2 || cls === 3 ? .72 : .5), lo = y0 + fnd, pw = cls === 3 ? .5 : .36, d = .09;
          for (let k = 1; k < nb; k++) { const u = k * bw2; if (isFront && (k === doorBay || k === doorBay + 1)) continue; slab(u - pw / 2, u + pw / 2, d, lo, hi, K.MASON, wallCol, false); }
        }
      }
      // parapet and cornice on flat roofs, built on shared mitered corners
      const under = !!fbd && w.ring === 0 && sib.some((o) => o.h > b.h + 1 && [.12, .5, .88].some((t) => inPoly(w.op.x + (w.oq.x - w.op.x) * t - nx * .3, w.op.y + (w.oq.y - w.op.y) * t - nz * .3, o.ring))) ? .03 : 0; // a higher part of the same building rises in this very plane: the parapet stands 3 cm behind it
      const buried = !!fbd && w.ring === 0 && sib.some((o) => o.h > b.h + 1 && inPoly((w.op.x + w.oq.x) / 2 + nx * .3, (w.op.y + w.oq.y) / 2 + nz * .3, o.ring)); // this wall looks into the higher part: no parapet inside it
      if (parapet && w.ring >= 0 && w.sub === 0 && !buried) {
        const { op: p, oq: q, ol: l } = w;
        const ph = cls === 3 ? .75 : cls === 2 ? (old ? 1 : .8) : .55, cap = .08;
        const r = rings[w.ring], inner = offset(r, .28), j = (w.i + 1) % r.length, pi = inner[w.i], qi = inner[j], inf = [style, seed, H, K.MASON], z = [0, 0, 0, 0];
        const col = wallCol;
        const tk = (seed * 6.3) % 1, lt = look?.trim, co: V3 = lt === 1 ? [.62, .59, .52] : lt === 2 ? [.46, .43, .36] : lt === 3 ? [.07, .07, .07] : lt === 4 ? [.2, .13, .1] : cls === 3 ? [.48, .45, .375] : tk < .4 ? [.46, .43, .36] : tk < .62 ? [.33, .32, .3] : tk < .76 ? [.2, .135, .1] : tk < .88 ? [.55, .53, .47] : [.1, .1, .1], cm = (k: number): V3 => [co[0] * k, co[1] * k, co[2] * k];
        const ix = nx * under, iz = nz * under; poly([[p.x - ix, y0 + H, p.y - iz], [q.x - ix, y0 + H, q.y - iz], [q.x - ix, y0 + H + ph, q.y - iz], [p.x - ix, y0 + H + ph, p.y - iz]], [nx, 0, nz], [[0, H], [l, H], [l, H + ph], [0, H + ph]], inf, z, col);
        poly([[p.x, y0 + H + ph, p.y], [q.x, y0 + H + ph, q.y], [qi.x, y0 + H + ph, qi.y], [pi.x, y0 + H + ph, pi.y]], [0, 1, 0], [[0, 0], [l, 0], [l, .28], [0, .28]], [style, seed, H, K.TRIM], z, cm(.9)); // coping
        poly([[pi.x, y0 + H, pi.y], [qi.x, y0 + H, qi.y], [qi.x, y0 + H + ph, qi.y], [pi.x, y0 + H + ph, pi.y]], [-nx, 0, -nz], [[0, 0], [l, 0], [l, ph], [0, ph]], inf, z, col);
        void cap;
        // projecting cornice on masonry blocks (shadowed underside gives the line its depth)
        if (fbd) {
          if (isFace(w)) { // what the table says about the top of a street front; every part has a face of its own 2 cm or more from the next
            const o: Wall = { ...w, p, q, l }, ro = rings[0], nr = ro.length, prev = walls.find((v) => v.ring === 0 && v.i === (w.i + nr - 1) % nr), next = walls.find((v) => v.ring === 0 && v.i === j), ex = (q.x - p.x) / l, ez = (q.y - p.y) / l;
            const join = (v: Wall | undefined) => !!v && isFace(v) && v.nx * nx + v.nz * nz > -.3, cr = fbd.cr;
            const course = (ya: number, yc: number, d: number, col: V3) => { const og = offset(ro, -d), ma = join(prev), mb = join(next), A = ma ? og[w.i] : { x: p.x + nx * d, y: p.y + nz * d }, B = mb ? og[j] : { x: q.x + nx * d, y: q.y + nz * d }, T4 = [0, seed, H, K.TRIM], uv = [[0, 0], [l, 0], [l, 1], [0, 1]];
              poly([[A.x, ya, A.y], [B.x, ya, B.y], [B.x, yc, B.y], [A.x, yc, A.y]], [nx, 0, nz], uv, T4, z, col); poly([[p.x, ya, p.y], [q.x, ya, q.y], [B.x, ya, B.y], [A.x, ya, A.y]], [0, -1, 0], uv, T4, z, col.map((k) => k * .65)); poly([[p.x, yc, p.y], [q.x, yc, q.y], [B.x, yc, B.y], [A.x, yc, A.y]], [0, 1, 0], uv, T4, z, col.map((k) => k * .95));
              if (!ma) poly([[p.x, ya, p.y], [A.x, ya, A.y], [A.x, yc, A.y], [p.x, yc, p.y]], [-ex, 0, -ez], uv, T4, z, col); if (!mb) poly([[q.x, ya, q.y], [B.x, ya, B.y], [B.x, yc, B.y], [q.x, yc, q.y]], [ex, 0, ez], uv, T4, z, col); };
            if (cr) { const c = hexc(cr.c), h = cr.h ?? .8, d = cr.d ?? .45, yT = y0 + H + Math.min(ph - .06, cr.up ?? ph - .06), cap = Math.min(.2, h * .3);
              if (d < .12) course(yT - h, yT, d, c); else { course(yT - cap, yT, d, c); course(yT - cap - .14, yT - cap, d * .62, c); course(yT - h, yT - cap - .14, .06, cr.fz ? hexc(cr.fz) : c); course(yT - h - .1, yT - h, .12, c); }
              if (cr.br && d >= .12) { const m = Math.max(1, Math.round(l / cr.br)), bh = h - cap - .14; for (let k = 0; k <= m; k++) { const u = Math.max(.12, Math.min(l - .12, l * k / m)); wbox(o, u - .08, u + .08, .06, d * .55, yT - cap - .14 - bh * .85, yT - cap - .14, K.TRIM, c); } } }
            if (fbd.pd) for (const g of fbd.pd) { if (!isFace(w, g.f ?? fbd.fs![0]) || l < g.w * .8 || walls.some((v) => v.ring === 0 && v.l > l + .01 && isFace(v, g.f ?? fbd.fs![0]))) continue; // stands on the parapet, 30 cm thick
              const c0 = g.c ? hexc(g.c) : wallCol as V3, kd = g.m === 'stone' ? K.CONC : g.c && !g.m ? K.TRIM : K.MASON, st4 = kd === K.MASON ? style : 0, gw = Math.min(g.w, l - .1), mid = l * (1 - (g.at ?? .5)), yb0 = y0 + H + ph - .02, W3 = (u: number, n: number, y: number): V3 => [p.x + ex * u + nx * n, y, p.y + ez * u + nz * n], pr: number[][] = [];
              if (g.t === 'tri') pr.push([-gw / 2, 0], [0, g.h], [gw / 2, 0]); else if (g.t === 'arch') for (let i = 0; i <= 8; i++) pr.push([-gw / 2 * Math.cos(i / 8 * Math.PI), g.h * Math.sin(i / 8 * Math.PI)]); else pr.push([-gw / 2, 0], [-gw / 2, g.h * .5], [-gw / 4, g.h * .5], [-gw / 4, g.h], [gw / 4, g.h], [gw / 4, g.h * .5], [gw / 2, g.h * .5], [gw / 2, 0]);
              const cu = (u: number) => Math.max(.02, Math.min(l - .02, mid + u)), inf4 = [st4, seed, H, kd];
              for (let i = 0; i + 1 < pr.length; i++) { const [ua4, ya] = pr[i], [uc, yc] = pr[i + 1], a = cu(ua4), e = cu(uc); if (e - a > .01) for (const [n, s] of [[.025, 1], [-.28, -1]]) poly([W3(a, n, yb0), W3(e, n, yb0), W3(e, n, yb0 + yc), W3(a, n, yb0 + ya)], [nx * s, 0, nz * s], [[a, H + ph], [e, H + ph], [e, H + ph + yc], [a, H + ph + ya]], inf4, z, c0); const hx = -(yc - ya), hy = e - a, hl = Math.hypot(hx, hy) || 1; poly([W3(a, .06, yb0 + ya), W3(e, .06, yb0 + yc), W3(e, -.3, yb0 + yc), W3(a, -.3, yb0 + ya)], [ex * hx / hl, hy / hl, ez * hx / hl], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, seed, H, K.TRIM], z, cm(.95)); } }
            if (!cr && (cls === 2 || cls === 3)) course(y0 + H - .34, y0 + H - .04, cls === 3 ? .22 : .3, cm(1)); // ends flush with the neighbour, so two cornices of one row never run into each other
            const main = (f?: string) => isFace(w, f ?? fbd!.fs![0]) && !walls.some((v) => v.ring === 0 && v.l > l + .01 && isFace(v, f ?? fbd!.fs![0]));
            for (const t of fbd.tx ?? []) { if (!main(t.f)) continue; const a = rects[t.T]; if (!a) continue; let hq = t.h / a[5], tw = hq * a[4]; const k = Math.min(1, (t.w ?? l - .6) / tw); hq *= k; tw *= k; const mid = l * (1 - (t.at ?? .5)), yy = y0 + G0 + t.y; if (t.bg) wbox(o, Math.max(.05, mid - tw / 2 - .35), Math.min(l - .05, mid + tw / 2 + .35), 0, .05, yy - hq / 2 - .05, yy + hq / 2 + .05, K.TRIM, hexc(t.bg));
              const n0 = t.bg ? .075 : t.r ? .1 : .13, P3 = (u: number, y: number): V3 => [p.x + ex * u + nx * n0, y, p.y + ez * u + nz * n0]; poly([P3(mid + tw / 2, yy - hq / 2), P3(mid - tw / 2, yy - hq / 2), P3(mid - tw / 2, yy + hq / 2), P3(mid + tw / 2, yy + hq / 2)], [nx, 0, nz], [[a[0], a[1]], [a[2], a[1]], [a[2], a[3]], [a[0], a[3]]], [t.r ? 2 : 1, seed, (a[3] - a[1]) / hq, K.SIGN + 10], [ccx, ccz, rad + 60, 0], t.c ? hexc(t.c) : [.85, .83, .78]); }
            for (const g of fbd.bw ?? []) { if (!main(g.f)) continue; const mid = l * (1 - g.at), a = mid - g.w / 2, e = mid + g.w / 2, d = g.d ?? .7, c = hexc(g.c), Y0 = y0 + G0 + g.y0, Y1 = y0 + G0 + g.y1, m = Math.max(1, Math.round(g.w / 1.1)); // bay window: a box with dark panes on three sides
              wbox(o, a, e, 0, d, Y0, Y1, K.TRIM, c); wbox(o, a - .1, e + .1, 0, d + .1, Y1, Y1 + .18, K.TRIM, c); const W3 = (u: number, n: number, y: number): V3 => [p.x + ex * u + nx * n, y, p.y + ez * u + nz * n], g0 = Y0 + .75, g1 = Y1 - .25, inf5 = [202, seed, H, K.TRIM];
              for (let i = 0; i < m; i++) { const s0 = a + .1 + (g.w - .2) * i / m + .05, s1 = a + .1 + (g.w - .2) * (i + 1) / m - .05, ww = s1 - s0; poly([W3(s0, d + .025, g0), W3(s1, d + .025, g0), W3(s1, d + .025, g1), W3(s0, d + .025, g1)], [nx, 0, nz], [[0, 0], [ww, 0], [ww, g1 - g0], [0, g1 - g0]], inf5, [ww, g1 - g0, 0, 0], [.62, .6, .55]); }
              for (const [u, s] of [[a - .025, -1], [e + .025, 1]]) poly([W3(u, .12, g0), W3(u, d - .1, g0), W3(u, d - .1, g1), W3(u, .12, g1)], [ex * s, 0, ez * s], [[0, 0], [d - .22, 0], [d - .22, g1 - g0], [0, g1 - g0]], inf5, [d - .22, g1 - g0, 0, 0], [.62, .6, .55]); }
          }
        }
        if ((cls === 2 || cls === 3 || (dressOn && (dm & 16) && cls !== 0 && cls !== 7)) && w.ring === 0 && !pitched && !fbd && ph > .1) { // the outer edge is the outline grown by the overhang, so the pieces meet in mitred corners
          const mas = style <= 2, ov = cls === 3 ? .22 : cls === 2 ? .3 : mas ? .17 : .09 + .06 * ((seed * 5.7) % 1), ch = cls === 2 || cls === 3 ? .3 : mas ? .26 : .22 + .12 * ((seed * 9.3) % 1), yb = y0 + H - ch - .04, og = offset(r, -ov), pe = og[w.i], qe = og[j], T4 = [style, seed, H, K.TRIM], cc = mas || cls === 2 || cls === 3 ? cm : (k: number): V3 => { const m = (seed * 4.4) % 1 < .5 ? [.3, .31, .32] : [.6, .6, .58]; return [m[0] * k, m[1] * k, m[2] * k]; };
          poly([[pe.x, yb, pe.y], [qe.x, yb, qe.y], [qe.x, yb + ch, qe.y], [pe.x, yb + ch, pe.y]], [nx, 0, nz], [[0, 0], [l, 0], [l, ch], [0, ch]], T4, z, cc(1));
          poly([[p.x, yb, p.y], [q.x, yb, q.y], [qe.x, yb, qe.y], [pe.x, yb, pe.y]], [0, -1, 0], [[0, 0], [l, 0], [l, ov], [0, ov]], T4, z, cc(.65));
          poly([[p.x, yb + ch, p.y], [q.x, yb + ch, q.y], [qe.x, yb + ch, qe.y], [pe.x, yb + ch, pe.y]], [0, 1, 0], [[0, 0], [l, 0], [l, ov], [0, ov]], T4, z, cc(.95));
        }
      }
      if (w.fu && fbd) shopFront({ poly: poly as any, x: q.x, z: q.y, rx: -exw, rz: -ezw, nx, nz, l, fl: gy0, top: y0 + unitTopOf(w.fu), gnd, seed, H, dW: [ccx, ccz, rad + 8, 0], u: w.prim ? w.fu : { ...w.fu, n: undefined, f: { ...w.fu.f, pat: l < 3 ? 's1' : 'g2', sg: { t: 'none' }, bl: undefined, aw: undefined } }, hash: strHash((w.fu.n ?? '') + w.fu.r.join()), sign: (s) => rects[s], K });
      // ---- shopfront: sign board with lettering, storefront columns, a thick awning on supports (the glass, bulkhead, transom and recessed door are shader work)
      if (shop && w.ring === 0 && (!shopClear || fhw < 2.2)) diag.push(b.i, shopClear ? 4 : 3, cls, floors, fhw);
      // a shop wall already drawn in (almost) the same plane, on an outline that doubles back or on an overlapping footprint: the second one gives way
      let cut0 = 0, cut1 = 0, twin = false;
      if (shop && w.ring === 0 && shopClear && fhw >= 2.2) for (const o of boards) { if (o.nx * nx + o.nz * nz < .99 || Math.abs(o.y - gy0) > 6) continue; const off = (o.x - p.x) * nx + (o.z - p.y) * nz; if (Math.abs(off) > .22) continue; const t0 = (o.x - p.x) * exw + (o.z - p.y) * ezw, a = Math.min(t0, t0 + o.l), c = Math.max(t0, t0 + o.l); if (c < .005 || a > l - .005) continue; if (Math.min(c, l) - Math.max(a, 0) > l * .5) twin = true; else if (a <= 0) cut0 = Math.max(cut0, c + .03); else cut1 = Math.max(cut1, l - a + .03); }
      if (shop && w.ring === 0 && shopClear && fhw >= 2.2 && !twin) {
        boards.push({ x: p.x, z: p.y, l, nx, nz, y: gy0 });
        const un = w.unit!, fl0 = gy0, rr2 = rng(b.i * 977 + wi * 31 + 5), h1 = rr2(), h2 = rr2(), h3 = rr2(), bh = fhw >= 3.8 ? .85 : fhw >= 3.2 ? .72 : .6, boardTop = fl0 + fhw - .06, boardBot = boardTop - bh + .0;
        // board and frame colours: one list for the worker and the shader (building_looks.ts), chosen by the name of the business, so a corner shop has one colour on all its walls
        const bi = wvar % SHOP_COLOURS.length, bcol = SHOP_COLOURS[bi], lum = bcol[0] * .3 + bcol[1] * .59 + bcol[2] * .11;
        const ink: V3 = lum > .4 ? [.07, .07, .08] : h2 < .45 ? [.95, .93, .85] : h2 < .8 ? [.97, .97, .96] : [.92, .75, .32];
        // where the wall meets the next one in an inner corner the parts of both would cross: they stop 22 cm short of it
        const rg0 = rings[0], inner = (i: number) => { const a = rg0[(i + rg0.length - 1) % rg0.length], b0 = rg0[i], c0 = rg0[(i + 1) % rg0.length], la = Math.hypot(b0.x - a.x, b0.y - a.y) || 1, lc = Math.hypot(c0.x - b0.x, c0.y - b0.y) || 1; return ((b0.x - a.x) * (c0.y - b0.y) - (b0.y - a.y) * (c0.x - b0.x)) / (la * lc) < -.05; };
        const e0 = p.distanceTo(w.op) < .01 && inner(w.i) ? Math.max(.22, cut0) : cut0, e1 = q.distanceTo(w.oq) < .01 && inner((w.i + 1) % rg0.length) ? Math.max(.22, cut1) : cut1, bm = (l + e0 - e1) / 2, bhw = (l - e0 - e1) / 2;
        obox(bm, .06, bhw - .06, .06, boardBot, boardTop, K.TRIM, bcol, false, false); // sign board
        obox(bm, .075, bhw - .02, .075, boardBot - .03, boardBot, K.TRIM, [bcol[0] * .5 + .2, bcol[1] * .5 + .2, bcol[2] * .5 + .18], false); obox(bm, .075, bhw - .02, .075, boardTop, boardTop + .04, K.TRIM, [bcol[0] * .5 + .2, bcol[1] * .5 + .2, bcol[2] * .5 + .18], false); // thin trim above and below the board
        unitTop.push(boardTop); units.push((p.x + q.x) / 2, (p.y + q.y) / 2, un.use, un.slot, p.x, p.y, q.x, q.y, nx, nz); if (un.j !== undefined) uWhy[un.j] = 5;
        if (un.slot >= 0) { // one sign inside the unit: letters about 40 cm tall, the strip shrinks until the whole name fits the width, the quad is cropped to the unit
          const sl = Math.floor(un.slot), fr = Math.max(.12, un.slot - sl || .5); let th = Math.min(bh - .12, .78); th = Math.min(th, (l - .6) / (fr * 10.67)); th = Math.max(th, .2);
          const tw = Math.min(l - .12, th * 10.67), cr = tw / (th * 10.67), uA = .5 - cr / 2, uB = .5 + cr / 2, cy = (boardBot + boardTop) / 2, n0 = .15, u0 = l / 2 - tw / 2, u1 = l / 2 + tw / 2;
          poly([[p.x + exw * u0 + nx * n0, cy - th / 2, p.y + ezw * u0 + nz * n0], [p.x + exw * u1 + nx * n0, cy - th / 2, p.y + ezw * u1 + nz * n0], [p.x + exw * u1 + nx * n0, cy + th / 2, p.y + ezw * u1 + nz * n0], [p.x + exw * u0 + nx * n0, cy + th / 2, p.y + ezw * u0 + nz * n0]], [nx, 0, nz], [[1 - uA, 0], [1 - uB, 0], [1 - uB, 1], [1 - uA, 1]], [0, seed, H, K.SIGN + 10], [ccx, ccz, rad + 8, sl], ink); }
        if (l > 2.8) for (const cu of [e0 + .22, l - e1 - .22]) if (!boards.some((o) => { const dx = p.x + exw * cu - o.x, dz = p.y + ezw * cu - o.z, t = -dx * o.nz + dz * o.nx; return Math.abs(o.nx * nx + o.nz * nz) < .9 && Math.abs(dx * o.nx + dz * o.nz) < .45 && Math.abs(t) > .3 && Math.abs(t) < o.l - .3; })) obox(cu, .09, .2, .09, fl0 - .3, boardTop + .08, K.TRIM, bcol, false); // columns at the ends of the unit
        const hasAwn = un.use !== 3 && boardBot - .02 - fl0 >= 2.7 && l > 2.8 && (h3 < .6 || un.use === 2 || un.use === 4);
        if (!hasAwn && l > 4 && h1 > .7 && boardBot - fl0 > 2.5) { const bu = l - .5; obox(bu, .42, .012, .24, boardTop - .1, boardTop - .075, K.TRIM, [.08, .08, .09], false); obox(bu, .42, .02, .22, boardTop - .1 - Math.min(.5, bh - .15), boardTop - .1, K.TRIM, bcol, false); } // a small blade sign beside the board, above the glass, in the shop's own colour
        if (hasAwn) { // awning: fabric, valance, side wedges, underside and two thin support arms
          const a0 = .12 + (e0 ? 1.3 : 0), a1 = l - .12 - (e1 ? 1.3 : 0), ytop = boardBot - .02, ybot = Math.min(fl0 + 2.5, ytop - .35), o = 1.25 + .3 * h2, vh = .22, pal: V3[] = [[.05, .2, .12], [.3, .04, .05], [.05, .08, .22], [.55, .5, .38], [.12, .12, .13], [.4, .3, .15], [.08, .3, .32], [.6, .22, .1], [.82, .78, .68]], col = pal[(wvar + 4) % 9], ai = [h2 < .5 ? 100 : style, seed, H, K.TRIM + 10];
          const P = (u: number, n: number, y: number): V3 => [p.x + exw * u + nx * n, y, p.y + ezw * u + nz * n], sl = Math.hypot(o, ytop - ybot), ns: V3 = [nx * (ytop - ybot) / sl, o / sl, nz * (ytop - ybot) / sl];
          poly([P(a0, .1, ytop), P(a1, .1, ytop), P(a1, o, ybot), P(a0, o, ybot)], ns, [[a0, 0], [a1, 0], [a1, o], [a0, o]], ai, dW, col);
          poly([P(a0, o, ybot), P(a1, o, ybot), P(a1, o, ybot - vh), P(a0, o, ybot - vh)], [nx, 0, nz], [[a0, 0], [a1, 0], [a1, vh], [a0, vh]], ai, dW, col);
          poly([P(a0, .1, ytop - .03), P(a1, .1, ytop - .03), P(a1, o, ybot - vh), P(a0, o, ybot - vh)], [-ns[0], -ns[1], -ns[2]], [[a0, 0], [a1, 0], [a1, 1], [a0, 1]], [150, seed, H, K.TRIM + 10], dW, [col[0] * .5 + .12, col[1] * .5 + .12, col[2] * .5 + .1]); // underside, st 150 glows warm at night
          for (const [u, sg] of [[a0, -1], [a1, 1]] as [number, number][]) poly([P(u, .1, ytop), P(u, o, ybot), P(u, o, ybot - vh), P(u, .1, ytop - .03)], [exw * sg, 0, ezw * sg], [[0, 0], [1, 0], [1, 1], [0, 1]], ai, dW, col);
          for (const u of l > 5 ? [.45, l / 2, l - .45] : [.45, l - .45]) for (const sg of [-1, 1]) poly([P(u - .012 * sg, .1, ytop - .06), P(u - .012 * sg, o - .03, ybot - vh), P(u - .012 * sg, o - .03, ybot - vh + .03), P(u - .012 * sg, .1, ytop - .03)], [exw * sg, 0, ezw * sg], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, seed, H, K.TRIM + 10], dW, [.1, .1, .1]);
        }
      }
      // doors, steps, porches, canopies, balconies: near-only detail
      if ((isFront || per > 0) && w.ring === 0 && clear) {
        const bw = l / Math.max(1, nb), du = nb > 0 && doorBay >= 0 ? (doorBay + .5) * bw : l / 2, ex = (q.x - p.x) / l, ez = (q.y - p.y) / l, mx = p.x + ex * du, mz = p.y + ez * du, gy = y0 + GL;
        /** Does a block u0 +- hu along the wall, n from -.1 to d out, touch a mapped way? (0.2 m grid of points, 0.3 m margin) */
        const wayIn = (uc: number, hu: number, d: number, pad = .3) => { if (!wy.length) return false; for (let n2 = -.1; n2 <= d + .001; n2 += .2) for (let u = uc - hu; u <= uc + hu + .001; u += .2) if (onWay(p.x + ex * u + nx * n2, p.y + ez * u + nz * n2, .3)) return true; return false; };
        let porchU = -1, porchW = 0;
        if (cls === 0 && porch && nb > 0) {
          pcount[0]++; const pw0 = Math.min(l - 1.4, 2.4 + r3 * 2.2), u00 = Math.max(pw0 / 2 + .2, Math.min(l - pw0 / 2 - .2, du));
          if (!wayIn(u00, pw0 / 2 + .2, 2.9)) { porchU = u00; porchW = pw0; }
          else { pcount[1]++; // on a way: a narrower porch or one slid along the wall, still covering the door; else none
            search: for (const pw1 of [pw0, Math.max(1.8, pw0 - .8)]) for (const sh of [0, .6, -.6, 1.2, -1.2, 1.8, -1.8, 2.4, -2.4]) { const uc = Math.max(pw1 / 2 + .2, Math.min(l - pw1 / 2 - .2, u00 + sh)); if (Math.abs(uc - du) > pw1 / 2 - .45 || wayIn(uc, pw1 / 2 + .2, 2.9)) continue; porchU = uc; porchW = pw1; pcount[2]++; break search; }
            if (porchU < 0) pcount[3]++; }
          if (porchU >= 0 && wayIn(porchU, porchW / 2 + .2, 2.9)) pcount[6]++;
        }
        if (cls === 0 && porch && nb > 0 && porchU >= 0) {
          const pw = porchW, pd = 1.9, u0 = porchU, deck = gy + .5;
          obox(u0, pd / 2, pw / 2, pd / 2, gy - .2, deck, K.TRIM, [.62, .6, .56]); // deck
          obox(u0, pd + .35, Math.min(.8, pw / 2), .35, gy, gy + .25, K.CONC, [.55, .55, .53]); obox(u0, pd + .17, Math.min(.8, pw / 2), .17, gy + .25, gy + .5, K.CONC, [.55, .55, .53]); // steps
          for (const sgn of [-1, 1]) { const pu = u0 + sgn * (pw / 2 - .1); obox(pu, pd - .12, .08, .08, deck, deck + 2.1, K.TRIM, [.85, .84, .8], true, false); obox(pu, pd - .12, .11, .11, deck, deck + .14, K.TRIM, [.8, .79, .75]); obox(pu, pd - .12, .11, .11, deck + 2.03, deck + 2.1, K.TRIM, [.8, .79, .75], true, false); } // posts with base and cap
          obox(u0, pd / 2 + .1, pw / 2 + .12, pd / 2 + .15, deck + 2.15, deck + 2.4, K.TRIM, [rc[0] * .6 + .02, rc[1] * .6 + .02, rc[2] * .6 + .02]); // porch roof slab, .25 m thick
          obox(u0, pd + .27, pw / 2 + .17, .03, deck + 2.12, deck + 2.42, K.TRIM, [.9, .89, .86]); // fascia board along the front edge
          obox(u0, pd / 2 + .1, pw / 2 + .08, pd / 2 + .1, deck + 2.1, deck + 2.16, K.TRIM, [.78, .77, .73], true, false); // pale beadboard ceiling under the roof
          obox(u0, pd - .12, pw / 2 - .1, .02, deck + .1, deck + .95, K.RAIL, [.85, .84, .8]); // front rail
        } else if (nb > 0 && (doorBay >= 0 || per > 0) && cls !== 7 && !shop) for (let db = per ? phase : doorBay; db < (per ? nb : doorBay + 1); db += per || 1) {
          const du = (db + .5) * bw, dw = cls === 0 ? .8 : 1.1, dcu = l >= 2 * (dw + .3) ? Math.max(dw + .3, Math.min(l - dw - .3, du)) : du;
          pcount[4]++; if (wayIn(du, dw + .1, 1.15, .05)) { pcount[5]++; continue; } // steps and canopy would stand in a mapped way: the door stays, the stoop is left out
          obox(du, .55, cls === 3 ? 1.6 : dw, .55, gy - .2, gy + .12, K.CONC, cls === 3 ? [.6, .57, .5] : [.55, .54, .51]); // stoop
          if (cls !== 0 && H - GL >= 3.7) { obox(dcu, .9, dw + .3, .9, gy + 2.62, gy + 2.85, K.TRIM, [.12, .12, .13]); obox(dcu, 1.82, dw + .3, .02, gy + 2.55, gy + 2.85, K.TRIM, [.16, .16, .17]); for (const sg of [-1, 1]) obox(dcu + sg * (dw + .15), 1.7, .015, .015, gy + 1.9, gy + 2.62, K.TRIM, [.2, .2, .2]); } // entrance canopy: slab, front edge, two hanger rods
          if (cls === 3) obox(du, 1.3, 1.6, .2, gy - .2, gy - .02, K.CONC, [.6, .57, .5]); // a wide step in front of a hall door
        }
        if (balc) for (let bi = 0; bi < nb; bi++) {
          if (bi % 2 !== 1) continue; const fhh = (H - GL - .8) / floors;
          for (let f = 1; f < floors; f++) { const yy = y0 + GL + .8 + f * fhh + .02, cu = (bi + .5) * bw; obox(cu, .45, Math.min(.85, bw / 2 - .25), .45, yy - .12, yy, K.CONC, [.7, .69, .66]); obox(cu, .88, Math.min(.85, bw / 2 - .25), .015, yy, yy + .95, K.RAIL, [.12, .12, .13]); }
        }
      }
      void garage;
    });
    if (wLow < 1e8 && gLow < 1e8) chk.push(b.i, gLow, wLow); // ground check: lowest ground on the outline vs the wall's lower edge, both tile-relative

    // ---- carport / canopy: posts under the slab, slab edge, nothing floating
    if (open) {
      const colp: number[] = [.5, .5, .52], pk = [style, seed, H, K.CONC], pz = [0, 0, 0, 0];
      const near1 = (x: number, z: number) => bs.some((o) => { if (o.i === b.i || o.c === 'roof' || o.c === 'carport') return false; for (let k = 0; k < o.p.length; k += 2) { const m = (k + 2) % o.p.length, ax = o.p[k] / 100, az = o.p[k + 1] / 100, dx = o.p[m] / 100 - ax, dz = o.p[m + 1] / 100 - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(ax + dx * t - x, az + dz * t - z) < .4) return true; } return false; });
      const post = (x: number, z: number) => { if (near1(x, z)) return; /* the neighbour's wall carries the roof here */ const hs = .1, e: V3[] = [[x - hs, 0, z - hs], [x + hs, 0, z - hs], [x + hs, 0, z + hs], [x - hs, 0, z + hs]]; for (let k = 0; k < 4; k++) { const A = e[k], B = e[(k + 1) % 4]; poly([[A[0], y0 + GL * .5, A[2]], [B[0], y0 + GL * .5, B[2]], [B[0], y0 + H - .25, B[2]], [A[0], y0 + H - .25, A[2]]], [(B[2] - A[2]) / (2 * hs), 0, -(B[0] - A[0]) / (2 * hs)], [[0, 0], [2 * hs, 0], [2 * hs, H], [0, H]], pk, pz, colp); } };
      for (const w of walls) { if (w.ring !== 0) continue; const { p, q, l, nx, nz } = w, n = Math.max(1, Math.ceil(l / 4.5)); for (let k = 0; k < n; k++) { const t = k / n; post(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t); }
        poly([[p.x, y0 + H - .25, p.y], [q.x, y0 + H - .25, q.y], [q.x, y0 + H, q.y], [p.x, y0 + H, p.y]], [nx, 0, nz], [[0, 0], [l, 0], [l, .25], [0, .25]], [style, seed, H, K.TRIM], pz, [.55, .55, .56]); }
      const all = rings.flat(), f = ShapeUtils.triangulateShape(outer, holes);
      for (const [a, c, d] of f) if (triOk(all[a], all[c], all[d])) poly([[all[a].x, y0 + H - .25, all[a].y], [all[c].x, y0 + H - .25, all[c].y], [all[d].x, y0 + H - .25, all[d].y]], [0, -1, 0], [[all[a].x, all[a].y], [all[c].x, all[c].y], [all[d].x, all[d].y]], [style, seed, H, K.FLAT], pz, [.3, .3, .3]);
    }
    // ---- driveway from a garage door to the street
    if (cls === 7 && front >= 0 && /garage/.test(b.c) && fd > 3.5 && fd < 40) {
      const w = walls[front], ex = (w.q.x - w.p.x) / w.l, ez = (w.q.y - w.p.y) / w.l, mx = (w.p.x + w.q.x) / 2, mz = (w.p.y + w.q.y) / 2, len = Math.min(10, fd - 1.8), hw2 = 1.45, yy = y0 + GL + .05;
      poly([[mx - ex * hw2, yy, mz - ez * hw2], [mx + ex * hw2, yy, mz + ez * hw2], [mx + ex * hw2 + w.nx * len, yy, mz + ez * hw2 + w.nz * len], [mx - ex * hw2 + w.nx * len, yy, mz - ez * hw2 + w.nz * len]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [style, seed, H, K.CONC], [0, 0, 0, 0], [.5, .5, .48]);
    }
    // ---- roof
    const rInf = [style, seed, H, pitched ? K.ROOF : K.FLAT], z4 = [0, 0, 0, 0];
    if (!pitched) {
      const all = rings.flat(), f = ShapeUtils.triangulateShape(outer, holes);
      const roofCol = open ? [.5, .5, .5] : rc;
      for (const [a, c, d] of f) { if (!triOk(all[a], all[c], all[d])) continue; poly([[all[a].x, y0 + H, all[a].y], [all[c].x, y0 + H, all[c].y], [all[d].x, y0 + H, all[d].y]], [0, 1, 0], [[all[a].x, all[a].y], [all[c].x, all[c].y], [all[d].x, all[d].y]], rInf, z4, roofCol); }
    } else {
      // overhang: the eave ring is the footprint grown by .4 m; the roof plane just continues down past the wall top
      const ring = holes.length ? outer : offset(outer, -(cls === 0 ? .45 : .3)), lines: ((x: number, z: number) => number)[] = [(x, z) => -(x - cx) * az + (z - cz) * ax];
      if (b.r === 2) for (const sa of [1, -1]) for (const sc of [1, -1]) lines.push((x, z) => { const a = (x - cx) * ax + (z - cz) * az, c = -(x - cx) * az + (z - cz) * ax; return (hl - sa * a) - (hw - sc * c); });
      const rall = [...ring, ...holes.flat()], f = ShapeUtils.triangulateShape(ring, holes); let tr = f.filter((t) => triOk(rall[t[0]], rall[t[1]], rall[t[2]], ring)).map((t) => t.map((i) => [rall[i].x, rall[i].y])); // courtyards stay open: the holes go into the triangulation
      for (const ln of lines) { const nx: number[][][] = []; for (const t of tr) { const d = t.map((p) => ln(p[0], p[1])); if (d.every((v) => v >= -1e-4) || d.every((v) => v <= 1e-4)) { nx.push(t); continue; } const pos: number[][] = [], neg: number[][] = []; for (let i = 0; i < 3; i++) { const a = t[i], c = t[(i + 1) % 3], da = d[i], dc = d[(i + 1) % 3]; if (da >= 0) pos.push(a); if (da <= 0) neg.push(a); if (da * dc < 0) { const k = da / (da - dc), m = [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k]; pos.push(m); neg.push(m); } } for (const g of [pos, neg]) for (let i = 1; i + 1 < g.length; i++) nx.push([g[0], g[i], g[i + 1]]); } tr = nx; }
      for (const t of tr) {
        const v = t.map((p) => [p[0], y0 + roofY(p[0], p[1]), p[1]] as V3), ux = v[1][0] - v[0][0], uy = v[1][1] - v[0][1], uz = v[1][2] - v[0][2], vx = v[2][0] - v[0][0], vy = v[2][1] - v[0][1], vz = v[2][2] - v[0][2];
        let n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const l = Math.hypot(...n); if (l < 1e-6) continue; n = [n[0] / l, n[1] / l, n[2] / l]; if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
        const uv = v.map((p) => { const dx = p[0] - cx, dz = p[2] - cz; return Math.abs(n[0] * ax + n[2] * az) > .3 ? [-dx * az + dz * ax, dx * ax + dz * az] : [dx * ax + dz * az, -dx * az + dz * ax]; });
        poly(v, n, uv, rInf, z4, rc);
      }
      // fascia on every eave edge, soffit under the level ones
      const fas = [.93, .92, .9], tint = (style === 3 && wallCol !== WH ? wallCol : fas), ninf = [style, seed, H, K.TRIM];
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length], l = Math.hypot(q.x - p.x, q.y - p.y); if (l < .05) return; const nx = (q.y - p.y) / l, nz = -(q.x - p.x) / l, ya = roofY(p.x, p.y), yb = roofY(q.x, q.y);
        poly(((o) => [[p.x + nx * o, y0 + ya - .2, p.y + nz * o], [q.x + nx * o, y0 + yb - .2, q.y + nz * o], [q.x + nx * o, y0 + yb, q.y + nz * o], [p.x + nx * o, y0 + ya, p.y + nz * o]] as V3[])(holes.length ? .04 : 0), [nx, 0, nz], [[0, 0], [l, 0], [l, .2], [0, .2]], ninf, z4, style === 3 ? tint : fas);
        if (Math.abs(ya - yb) < .12 && !holes.length) { const w2 = outer[i], q2 = outer[(i + 1) % outer.length]; poly([[p.x, y0 + H - .02, p.y], [q.x, y0 + H - .02, q.y], [q2.x, y0 + H - .02, q2.y], [w2.x, y0 + H - .02, w2.y]], [0, -1, 0], [[0, 0], [l, 0], [l, .5], [0, .5]], ninf, z4, [.7, .7, .68]); }
      });
      // chimney on the ridge
      if (cls === 0 && area > 60 && r3 < .5) {
        for (let tries = 0; tries < 6; tries++) { const a = (rnd() - .5) * hl * 1.3, c = (rnd() - .5) * hw * .5, x = cx + ax * a - az * c, zz = cz + az * a + ax * c; if (!inPoly(x, zz, outer) || !inPoly(x + .5, zz + .5, outer) || !inPoly(x - .5, zz - .5, outer)) continue; const yb = y0 + roofY(x, zz) - .5, yt = y0 + H + rh + .95, inf = [0, seed, H, K.MASON], hs = .33; const e: V3[] = [[x - hs, 0, zz - hs], [x + hs, 0, zz - hs], [x + hs, 0, zz + hs], [x - hs, 0, zz + hs]]; for (let s = 0; s < 4; s++) { const A = e[s], B = e[(s + 1) % 4]; poly([[A[0], yb, A[2]], [B[0], yb, B[2]], [B[0], yt, B[2]], [A[0], yt, A[2]]], [(B[2] - A[2]) / (2 * hs), 0, -(B[0] - A[0]) / (2 * hs)], [[0, 0], [2 * hs, 0], [2 * hs, yt - yb], [0, yt - yb]], inf, z4, WH); } poly(e.map((q) => [q[0], yt, q[2]] as V3), [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, seed, H, K.CONC], z4, [.5, .5, .5]); break; }
      }
    }
    // ---- dormers on the street slope of a pitched house roof: face, two cheeks, small roof that lands on the main roof plane
    if (pitched && cls === 0 && front >= 0 && rh > 1.4 && hw > 2.6 && !holes.length && r2 < .55) {
      const fw = walls[front], sx = -az, sz = ax, dotn = fw.nx * sx + fw.nz * sz, sg = Math.sign(dotn), slope = rh / hw, hd = 2.1, cf = hw * .55, back = hd / slope, free = b.r === 2 ? hl - hw - 1 : hl - 1.6;
      if (Math.abs(dotn) > .85 && cf - back > .3 && free > .8) {
        const nd = free > 3.2 && fw.l > 9 ? 2 : 1, nxv = sx * sg, nzv = sz * sg, hwd = .75;
        for (let k = 0; k < nd; k++) {
          const ao = nd === 1 ? (r3 - .5) * free * .8 : (k - .5) * Math.min(free * 1.1, 4.8), fx = cx + ax * ao + nxv * cf, fz = cz + az * ao + nzv * cf, bx = fx - nxv * back, bz = fz - nzv * back;
          const L1: P2 = new Vector2(fx - ax * hwd, fz - az * hwd), R1: P2 = new Vector2(fx + ax * hwd, fz + az * hwd), L2 = new Vector2(bx - ax * hwd, bz - az * hwd), R2 = new Vector2(bx + ax * hwd, bz + az * hwd);
          if (![L1, R1, L2, R2].every((q) => inPoly(q.x, q.y, outer))) continue;
          const yf = y0 + roofY(fx, fz), yt = yf + hd, yk = y0 + roofY(bx, bz), di = [style, seed, G0 + hd + .25, K.WALL], dc = (flagsD: number, nbn: number) => [1.5, nbn, flagsD, 64];
          poly([[L1.x, yf, L1.y], [R1.x, yf, R1.y], [R1.x, yt, R1.y], [L1.x, yt, L1.y]], [nxv, 0, nzv], [[0, G0], [2 * hwd, G0], [2 * hwd, G0 + hd], [0, G0 + hd]], di, dc(256 + 512 * Math.floor(r3 * 15), 1), wallCol);
          poly([[R1.x, yf, R1.y], [R2.x, yk, R2.y], [R1.x, yt, R1.y]], [ax, 0, az], [[0, G0], [back, G0], [0, G0 + hd]], di, dc(256, 0), wallCol);
          poly([[L1.x, yf, L1.y], [L2.x, yk, L2.y], [L1.x, yt, L1.y]], [-ax, 0, -az], [[0, G0], [back, G0], [0, G0 + hd]], di, dc(256, 0), wallCol);
          const q1: V3 = [L1.x - ax * .2 + nxv * .22, yt + .1, L1.y - az * .2 + nzv * .22], q2: V3 = [R1.x + ax * .2 + nxv * .22, yt + .1, R1.y + az * .2 + nzv * .22], q3: V3 = [R2.x + ax * .2, yk + .02, R2.y + az * .2], q4: V3 = [L2.x - ax * .2, yk + .02, L2.y - az * .2];
          const ux = q2[0] - q1[0], uz = q2[2] - q1[2], vx = q4[0] - q1[0], vy = q4[1] - q1[1], vz = q4[2] - q1[2]; let dn: V3 = [-uz * vy, uz * vx - ux * vz, ux * vy]; const dl = Math.hypot(...dn) || 1; dn = [dn[0] / dl, dn[1] / dl, dn[2] / dl]; if (dn[1] < 0) dn = [-dn[0], -dn[1], -dn[2]];
          poly([q1, q2, q3, q4], dn, [[0, 0], [2, 0], [2, 2], [0, 2]], rInf, z4, rc);
        }
      }
    }
    // ---- rooftop plant (near-only) and stair bulkhead on flat roofs
    if (flat && !open && cls !== 0 && cls !== 7 && area > 150) {
      const n = Math.min(6, Math.floor(area / 220) + (area > 120 ? 1 : 0)), box = (x: number, z: number, hx: number, hz: number, h: number, kind: number, col: number[], detail: boolean) => {
        const yb = y0 + H, e: V3[] = [[x - hx, 0, z - hz], [x + hx, 0, z - hz], [x + hx, 0, z + hz], [x - hx, 0, z + hz]], inf = [kind === K.MASON ? style : 0, seed, H, kind + (detail ? 10 : 0)], aw2 = detail ? dW : z4;
        for (let s = 0; s < 4; s++) { const A = e[s], B = e[(s + 1) % 4], sl = Math.hypot(B[0] - A[0], B[2] - A[2]); poly([[A[0], yb, A[2]], [B[0], yb, B[2]], [B[0], yb + h, B[2]], [A[0], yb + h, A[2]]], [(B[2] - A[2]) / sl, 0, -(B[0] - A[0]) / sl], [[0, 0], [sl, 0], [sl, h], [0, h]], inf, aw2, col); }
        poly(e.map((q) => [q[0], yb + h, q[2]] as V3), [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], inf, aw2, col);
      }, fits = (x: number, z: number, hx: number, hz: number) => { for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (!inPoly(x + sx * (hx + 1.2), z + sz * (hz + 1.2), outer)) return false; for (const h of holes) if (inPoly(x, z, h)) return false; return true; };
      const minx = Math.min(...outer.map((p) => p.x)), maxx = Math.max(...outer.map((p) => p.x)), minz = Math.min(...outer.map((p) => p.y)), maxz = Math.max(...outer.map((p) => p.y));
      const put: number[][] = []; let placed = 0; for (let t = 0; t < 40 && placed < n + 1; t++) {
        const x = minx + rnd() * (maxx - minx), zz = minz + rnd() * (maxz - minz), hx = .6 + rnd() * .9, hz = .5 + rnd() * .6; if (!fits(x, zz, hx, hz) || put.some((o) => Math.abs(o[0] - x) < o[2] + Math.max(1.5, hx) + .3 && Math.abs(o[1] - zz) < o[3] + Math.max(1.4, hz) + .3)) continue; put.push([x, zz, placed === 0 && floors >= 3 ? 1.5 : hx, placed === 0 && floors >= 3 ? 1.4 : hz]);
        if (placed === 0 && floors >= 3) { box(x, zz, 1.5, 1.4, 2.6, K.MASON, wallCol, false); } // stair bulkhead
        else { box(x, zz, hx, hz, .8 + rnd() * .5, K.EQUIP, [.36, .38, .4], true); }
        placed++;
      }
    }
  };
  /** Each mapped place belongs to the building whose footprint holds it, or the nearest footprint within 4 m (map points often fall on the pavement in front of the door). */
  // owner and alternative building of each mapped place come with the data (pipeline/use_owners.py): the same answer in every tile
  const useOwner = new Int32Array(nUse), useAlt = new Int32Array(nUse), hasUse = new Set<number>(), ids = new Set<number>(bs.map((q: BuildingRec) => q.i));
  for (let j = 0; j < nUse; j++) { useOwner[j] = uses[j * 7 + 4]; useAlt[j] = uses[j * 7 + 5]; }
  const buildAll = () => { for (const o of useOwner) if (o >= 0) hasUse.add(o); for (const b of bs) { const n0 = P.length / 3, x0 = X.length; try { build(b); } catch (err) { P.length = n0 * 3; N.length = n0 * 3; U.length = n0 * 2; I.length = n0 * 4; W.length = n0 * 4; C.length = n0 * 3; X.length = x0; } } };
  buildAll();
  // a place whose unit could not be drawn (its wall is hidden behind a tower or a podium) moves to the lowest other footprint within reach, then the tile is built again
  let moved = 0; for (let j = 0; j < nUse; j++) if (uWhy[j] === 4 && useAlt[j] >= 0 && ids.has(useAlt[j]) && ids.has(useOwner[j])) { useOwner[j] = useAlt[j]; moved++; }
  if (moved) { P.length = N.length = U.length = I.length = W.length = C.length = X.length = 0; looks.length = units.length = boards.length = unitTop.length = diag.length = chk.length = 0; uWhy.fill(0); hasUse.clear(); buildAll(); }
  const r = { id, bad, pc: pcount, chk: new Float32Array(chk), units: new Float32Array(units), unitTop: new Float32Array(unitTop), looks, diag: new Float32Array(diag), uw: uWhy, p: new Float32Array(P), n: new Float32Array(N), u: new Float32Array(U), i: new Float32Array(I), w: new Float32Array(W), c: new Float32Array(C), x: new Uint32Array(X) };
  (self as any).postMessage(r, [r.uw.buffer, r.p.buffer, r.n.buffer, r.u.buffer, r.i.buffer, r.w.buffer, r.c.buffer, r.x.buffer]);
};
