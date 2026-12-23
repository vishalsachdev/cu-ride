/**
 * safePlace: a legal starting place for the rider. Pure data code, no DOM: it runs in the browser and in node tests.
 *
 * Returns the nearest point on a rideable street or path of graph.cut that is outside every building outline (and 1.1 m from its walls),
 * outside every solid the world has loaded, at least 1.5 m from props and 1.1 m from fences, facing along the way in the direction nearest
 * the wish heading. Heading is radians from north, clockwise (0 = -z), like Player.heading.
 *
 * Binding (once, in ride_place.ts): bindPlace({ graph: () => getGraph(), tile: 256, tileMeta: (tx, tz) => ctx.tiles.get(..)?.meta, free: (x, z, r) => ctx.solids.free(x, z, r) }).
 * Tiles that are not loaded are fetched by preparePlace (async); safePlace itself never waits and reports `unchecked` when a tile was missing.
 */
import type { Ctx } from './types';
import { within } from './deadline';
export interface PlaceEdge { access?: string; a: number; b: number; p: number[]; h: string; w: number; n?: string }
export interface PlaceGraph { nodes: number[][]; edges: PlaceEdge[] }
export interface PlaceMeta { b?: { p: number[]; o?: number[][]; h?: number }[]; p?: [string, number, number, any?][]; f?: (string | number)[][] }
export interface PlaceSource {
  edgesNear?(x:number,z:number,r:number):number[];
  outlines?: number[][];
  circles?: number[][];
  deck?(x: number, z: number, fromY?: number, way?: string): number;
  inBounds?(tx: number, tz: number): boolean;
  graph(): PlaceGraph | null; tile: number; tileMeta(tx: number, tz: number): PlaceMeta | null | undefined;
  /** surface class at a world point (index.json layers), undefined when unknown */ surface?(x: number, z: number): number | undefined;
  /** runtime solids: true when a disc of radius r at (x,z) touches nothing */ free?(x: number, z: number, r: number, deck?:number): boolean;
  /** async tile loader used by preparePlace */ loadTile?(tx: number, tz: number): Promise<PlaceMeta | null>;
}
export interface Placed { y?: number; x: number; z: number; heading: number; /** metres moved from the request */ moved: number; /** street name when the edge has one */ name?: string; kind?: string; /** a point passed every test */ ok: boolean; /** at least one tile was not loaded, so building outlines there were not checked */ unchecked: boolean }

let src: PlaceSource | null = null; const extra = new Map<string, PlaceMeta | null>();
export const bindPlace = (s: PlaceSource) => {
  src = s; extra.clear(); sfSeen.clear(); sfLoad = null;
  // Offline callers without the UI's street index build theirs once, before riding.
  const g=s.graph(); if (g && !s.edgesNear) grid(g);
};
/** Surface classes of tiles that are not in the world yet (main.ts binds it, so a start is checked before anything has loaded). */
let sfLoad: ((tx: number, tz: number) => Promise<ArrayLike<number>>) | null = null; const sfSeen = new Map<string, ArrayLike<number>>();
export const bindSurface = (f: (tx: number, tz: number) => Promise<ArrayLike<number>>) => { sfLoad = f; };
const PAVED = new Set([0, 1, 2, 3, 4, 5, 6, 13, 17, 18]);
/** false only when the surface is known and soft (grass, lawn, wood, water ...) */
function surface(x: number, z: number) {
  let s = src!.surface?.(x, z);
  if (s === undefined) { const T = src!.tile, tx = Math.floor(x / T), tz = Math.floor(z / T), a = sfSeen.get(tx + '_' + tz); if (a) s = a[Math.floor(z - tz * T) * T + Math.floor(x - tx * T)]; }
  return s;
}
function paved(x: number, z: number) {
  const s = surface(x,z);
  return s === undefined || PAVED.has(s);
}
const bounds = new WeakMap<number[],number[]>();
function boxOf(p:number[]) {
  let box = bounds.get(p);
  if (!box) {
    box = [Infinity,-Infinity,Infinity,-Infinity];
    for (let i=0;i<p.length;i+=2) {
      box[0]=Math.min(box[0],p[i]); box[1]=Math.max(box[1],p[i]);
      box[2]=Math.min(box[2],p[i+1]); box[3]=Math.max(box[3],p[i+1]);
    }
    bounds.set(p,box);
  }
  return box;
}
export function touchesOutline(p: number[], x: number, z: number, margin = DISC) {
  const box=boxOf(p);
  if (x < box[0]-margin || x > box[1]+margin || z < box[2]-margin || z > box[3]+margin) return false;
  return inRing(p,x,z,1) || (margin > 0 && ringDist(p,x,z,1) < margin);
}
function enclosed(x: number, z: number, margin: number) {
  return src?.circles?.some(([a,b,r]) => Math.hypot(x-a,z-b) < r+margin) ||
    src?.outlines?.some(p => touchesOutline(p,x,z,margin));
}
/** Recovery also needs turning clearance around replacements, even before the walls appear. */
export function inBuilding(x: number, z: number, skip?: (id: number) => boolean): boolean {
  if (!src) return false; if (enclosed(x,z,DISC)) return true; const T = src.tile, cx = Math.floor(x / T), cz = Math.floor(z / T);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const m = metaAt(cx + i, cz + j); for (const b of m?.b ?? []) if (!(skip && skip((b as any).i)) && inRing(b.p, x - (cx + i) * T, z - (cz + j) * T, 0.01)) return true; }
  return false;
}
const NOT_RIDEABLE = new Set(['steps', 'busway', 'motorway', 'motorway_link', 'construction', 'proposed', 'elevator', 'corridor']);
/** lower is better: how willing we are to start the rider on this kind of way */
const PREF: Record<string, number> = { residential: 0, living_street: 0, tertiary: 0, unclassified: 0, cycleway: 0, secondary: 1, pedestrian: 1, path: 1.5, footway: 1.5, track: 3, service: 25 /* alleys, drives and parking aisles only when nothing else is within 50 m */, primary: 3, secondary_link: 4, tertiary_link: 3, primary_link: 5 };
// A swept bicycle (including both wheels) needs more than a rider-sized disc.
const DISC = 1.1, CLEAR_WALL = DISC, CLEAR_PROP = 1.5, CLEAR_FENCE = DISC;
const FLAT_PROPS = new Set(['manhole', 'cabinet_flush']);

const metaAt = (tx: number, tz: number): PlaceMeta | null | undefined => src!.tileMeta(tx, tz) ?? extra.get(tx + '_' + tz);
/** Load the tile metas around a point so the next safePlace can check them. Call before safePlace for a far target (map click, route end). */
export async function preparePlace(x: number, z: number, radius = 200): Promise<void> {
  if (!src?.loadTile) return; const T = src.tile, jobs: Promise<void>[] = [];
  const cx = Math.floor(x / T), cz = Math.floor(z / T), extent = Math.max(1, Math.ceil(radius / T));
  for (let tx = cx-extent; tx <= cx+extent; tx++) for (let tz = cz-extent; tz <= cz+extent; tz++) {
    if (src.inBounds && !src.inBounds(tx,tz)) continue;
    const k = tx + '_' + tz;
    if (sfLoad && !sfSeen.has(k) && !src.tileMeta(tx,tz)) jobs.push(sfLoad(tx,tz).then(a => {
      sfSeen.set(k,a); if (sfSeen.size > 40) sfSeen.delete(sfSeen.keys().next().value!);
    }).catch(() => {}));
    if (!metaAt(tx,tz)) jobs.push(src.loadTile(tx,tz).then(m => {
      if (m) extra.set(k,m); if (extra.size > 40) extra.delete(extra.keys().next().value!);
    }).catch(() => {})); // failures must remain retryable
  }
  await Promise.all(jobs);
}

function inRing(p: number[], x: number, z: number, s: number): boolean {
  let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i] * s, zi = p[i + 1] * s, xj = p[j] * s, zj = p[j + 1] * s; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c;
}
function ringDist(p: number[], x: number, z: number, s: number): number {
  let best = 1e9; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const ax = p[j] * s, az = p[j + 1] * s, ex = p[i] * s - ax, ez = p[i + 1] * s - az, l = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l)); best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t)); } return best;
}
/** Outlines can extend beyond their owner tile. Check the entire in-map
 * neighbourhood before reading even one polygon, including at the map edge. */
function available(x:number,z:number) {
  if (!src) return false;
  const a=Math.floor(x/src.tile), b=Math.floor(z/src.tile);
  if (!src.inBounds) return !!metaAt(a,b);
  if (!src.inBounds(a,b)) return false;
  for (let i=a-1;i<=a+1;i++) for (let j=b-1;j<=b+1;j++)
    if (src.inBounds(i,j) && !metaAt(i,j)) return false;
  return true;
}
/** why a point is not usable, or '' when it is. */
function reject(x: number, z: number, seen: { missing: boolean }, deck = NaN): string {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'coordinates';
  const T = src!.tile, cx = Math.floor(x / T), cz = Math.floor(z / T);
  if (src!.inBounds && !src!.inBounds(cx,cz)) return 'outside';
  if (!available(x,z)) { seen.missing = true; return 'missing'; }
  // Do not let the bike's four-metre map stop clamp a checked point
  // into a different, unchecked position on the following physics step.
  const inset=4;
  if (src!.inBounds && (!src!.inBounds(Math.floor((x-inset)/T),Math.floor((z-inset)/T)) ||
      !src!.inBounds(Math.floor((x+inset)/T),Math.floor((z+inset)/T)))) return 'outside';
  // Check every one-metre water cell intersecting the turn, also at tile seams.
  for (let a = Math.floor(x-DISC); a <= x+DISC; a++) for (let b = Math.floor(z-DISC); b <= z+DISC; b++) {
    const dx = Math.max(0,a-x,x-a-1), dz = Math.max(0,b-z,z-b-1);
    if (dx*dx + dz*dz > DISC*DISC) continue;
    const s = surface(a,b);
    if (s === undefined && sfLoad) { seen.missing = true; return 'missing'; }
    if (s === 11 && !Number.isFinite(deck)) return 'water';
  }
  if (enclosed(x,z,DISC)) return 'building';
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    if (src!.inBounds && !src!.inBounds(cx+i,cz+j)) continue;
    const m=metaAt(cx+i,cz+j);
    if (!m) continue;
    const ox = (cx + i) * T, oz = (cz + j) * T, lx = x - ox, lz = z - oz;
    // Reuse bounding boxes. The original rings are in centimetres.
    for (const b of m.b ?? []) if (touchesOutline(b.p,lx*100,lz*100,CLEAR_WALL*100)) return 'building';
    for (const p of m.p ?? []) if (Math.abs(p[1]-lx)<CLEAR_PROP && !FLAT_PROPS.has(p[0]) && Math.hypot(p[1]-lx,p[2]-lz)<CLEAR_PROP) return 'prop:' + p[0];
    for (const f of m.f ?? []) { // [kind, height, x, z, x, z, ...] open polyline
      for (let k = 2; k + 3 < f.length; k += 2) { const ax = f[k] as number, az = f[k + 1] as number, ex = (f[k + 2] as number) - ax, ez = (f[k + 3] as number) - az, l = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((lx - ax) * ex + (lz - az) * ez) / l)); if (Math.hypot(lx - ax - ex * t, lz - az - ez * t) < CLEAR_FENCE) return 'fence'; }
    }
  }
  if (src!.free && !src!.free(x, z, DISC, deck)) return 'solid';
  return '';
}

/** The same test for saved positions, street candidates, recovery and late scenery.
 * Only use a saved height to select a level. Never trust it as the ground itself. */
export function bikeSpot(x: number, z: number, fromY?: number, way?: string, seen = {missing:false}) {
  if (!src || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  const y = src.deck?.(x,z,fromY,way);
  if (reject(x,z,seen,y)) return null;
  return { x, z, y: Number.isFinite(y) ? y : undefined };
}

const gridOf = new WeakMap<PlaceGraph, Map<number, number[]>>(), CELL = 100, gk = (cx: number, cz: number) => (cx + 512) * 1024 + (cz + 512);
function grid(g: PlaceGraph) {
  let m = gridOf.get(g); if (m) return m; m = new Map();
  g.edges.forEach((e, i) => { const p = e.p, seen = new Set<number>(); for (let k = 0; k + 3 < p.length; k += 2) { const n = Math.ceil(Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]) / 40) + 1; for (let s = 0; s <= n; s++) { const t = s / n, kk = gk(Math.floor((p[k] + (p[k + 2] - p[k]) * t) / CELL), Math.floor((p[k + 1] + (p[k + 3] - p[k + 1]) * t) / CELL)); if (!seen.has(kk)) { seen.add(kk); (m!.get(kk) ?? (m!.set(kk, []), m!.get(kk)!)).push(i); } } } });
  gridOf.set(g, m); return m;
}
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
interface Cand { x: number; z: number; dx: number; dz: number; sc: number; e: PlaceEdge }

/** Candidate points along edges within r of (x,z): every 2 m of each segment that lies within r. Tangent is the local direction of travel a to b. */
function nearbyEdges(g:PlaceGraph,x:number,z:number,r:number) {
  if (src?.edgesNear) return src.edgesNear(x,z,r);
  const seen = new Set<number>(), m = grid(g);
  for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) for (const i of m.get(gk(cx, cz)) ?? []) seen.add(i);
  return seen;
}
function candidates(g: PlaceGraph, x: number, z: number, r: number): Cand[] {
  const out: Cand[] = [];
  for (const i of nearbyEdges(g,x,z,r)) {
    const e = g.edges[i]; if (e.access === 'no' || NOT_RIDEABLE.has(e.h)) continue; const pen = PREF[e.h] ?? 2, p = e.p;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], ex = p[k + 2] - ax, ez = p[k + 3] - az, L = Math.hypot(ex, ez); if (L < 1e-6) continue;
      const t0 = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (L * L))), tdx = ex / L, tdz = ez / L;
      if (Math.hypot(x - ax - ex * t0, z - az - ez * t0) > r + 3) continue;
      const n = Math.max(1, Math.ceil(L / 2)); // the exact foot of the perpendicular, then every 2 m
      const ts = [t0]; for (let s = 0; s <= n; s++) ts.push(s / n);
      for (const t of ts) { const qx = ax + ex * t, qz = az + ez * t, d = Math.hypot(qx - x, qz - z); if (d <= r) out.push({ x: qx, z: qz, dx: tdx, dz: tdz, sc: d + pen * 2, e }); }
    }
  }
  return out.sort((a, b) => a.sc - b.sc);
}

/** The nearest legal start to (x, z). Always returns a point; `ok` is false only when nothing legal exists within 600 m (then the nearest street point is returned). */
function* streetSearch(x:number,z:number,heading?:number,radii=[40,80,200,600]): Generator<void,Placed> {
  const g = src?.graph(); if (!src || !g || !Number.isFinite(x) || !Number.isFinite(z)) return { x, z, heading: heading ?? 0, moved: 0, ok: false, unchecked: true };
  const seen = { missing: false }; let fallback: Cand | null = null, walled: Placed | null = null;
  for (const r of radii) {
    const list = candidates(g, x, z, r); fallback ??= list[0] ?? null; let tried = 0;
    for (const c of list) {
      yield;
      if (++tried > 4000) break; const spot = bikeSpot(c.x,c.z,undefined,c.e.h,seen); if (!spot) continue;
      if (spot.y === undefined && !paved(c.x, c.z)) { walled ??= { ...spot, heading: Math.atan2(c.dx, -c.dz), moved: Math.hypot(c.x - x, c.z - z), name: c.e.n, kind: c.e.h, ok: true, unchecked: false }; continue; }
      // face along the way, in the direction nearest the wish; no wish means toward the request when the point moved, else along the stored direction.
      // A direction is good when 14 m ahead are open, the next metres are paved, and (without a wish) it does not turn its back on the place asked for
      const mx = x - c.x, mz = z - c.z, md = Math.hypot(mx, mz), want = heading ?? (md > 3 ? Math.atan2(mx, -mz) : Math.atan2(c.dx, -c.dz));
      let dx = c.dx, dz = c.dz; if (angDiff(Math.atan2(dx, -dz), want) > Math.PI / 2) { dx = -dx; dz = -dz; }
      function* clear(ux:number,uz:number):Generator<void,boolean> {
        if (heading===undefined && md>8 && (ux*mx+uz*mz)/md<=-.2) return false;
        if (![3,6].every(d=>[0,1.2,-1.2].some(o=>paved(c.x+ux*d-uz*o,c.z+uz*d+ux*o)))) return false;
        // The first view should not be a wall. Yield between probes so
        // dense scenery cannot multiply the cost of an entire direction.
        for (let d=3;d<=14;d+=2.2) {
          yield;
          const why=reject(c.x+ux*d,c.z+uz*d,{missing:false});
          if (why==='building' || why==='solid') return false;
        }
        return true;
      }
      let good=yield* clear(dx,dz);
      if (!good && (yield* clear(-dx,-dz))) { dx=-dx; dz=-dz; good=true; }
      const at: Placed = { ...spot, heading: Math.atan2(dx, -dz), moved: Math.hypot(c.x - x, c.z - z), name: c.e.n, kind: c.e.h, ok: true, unchecked: false };
      if (good || (spot.y !== undefined && md < 1)) return at; walled ??= at;
    }
    if (walled) return faceOut(walled);
  }
  const c = fallback; if (!c) return { x, z, heading: heading ?? 0, moved: 0, ok: false, unchecked: seen.missing };
  return { x: c.x, z: c.z, heading: Math.atan2(c.dx, -c.dz), moved: Math.hypot(c.x - x, c.z - z), name: c.e.n, kind: c.e.h, ok: false, unchecked: seen.missing };
}
/** Synchronous API for offline tools. In the ride, advance only one slice per frame. */
export function safePlace(x:number,z:number,heading?:number):Placed {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !available(x,z))
    return {x,z,heading:heading??0,moved:0,ok:false,unchecked:true};
  const search=streetSearch(x,z,heading);
  for (;;) { const p=search.next(); if (p.done) return p.value; }
}

/** A mall can be many interlocking buildings. Reject interior points
 * against the nearby rings first, without repeating all nine tiles'
 * water, prop and fence tests at thousands of obviously indoor points. */
function nearbyWalls(x:number,z:number) {
  const T=src!.tile, a=Math.floor(x/T), b=Math.floor(z/T);
  const walls:{p:number[];u:number;v:number;scale:number;box:number[]}[]=[];
  function add(p:number[],u:number,v:number,scale:number) {
    const box=boxOf(p), r=80*scale;
    if (u+r>=box[0] && u-r<=box[1] && v+r>=box[2] && v-r<=box[3])
      walls.push({p,u,v,scale,box});
  }
  for (const p of src!.outlines??[]) add(p,x,z,1);
  for (let i=a-1;i<=a+1;i++) for (let j=b-1;j<=b+1;j++) {
    if (src!.inBounds && !src!.inBounds(i,j)) continue;
    for (const {p} of metaAt(i,j)?.b??[]) add(p,(x-i*T)*100,(z-j*T)*100,100);
  }
  let first=0;
  for (const {p,u,v,scale} of walls) if (touchesOutline(p,u,v,0))
    first=Math.max(first,Math.floor(ringDist(p,u,v,1)/scale+DISC));
  let last=0;
  function inside(dx:number,dz:number) {
    for (let i=0;i<walls.length;i++) {
      const j=(last+i)%walls.length, {p,u,v,scale,box}=walls[j];
      const a=u+dx*scale,b=v+dz*scale;
      if(a<box[0] || a>box[1] || b<box[2] || b>box[3]) continue;
      if (inRing(p,a,b,1)) { last=j; return true; }
    }
    return false;
  }
  return {first,inside};
}

/** Where there is no street tangent to follow, give the rider room
 * to set off instead of facing straight back into the obstacle. */
function faceOut(p:Placed) {
  if (!src?.free || p.y!==undefined) return p;
  for (const turn of [0,1,-1,2,-2,3,-3,4]) {
    const a=p.heading+turn*Math.PI/4, u=Math.sin(a), v=-Math.cos(a);
    let d=.5;
    for (;d<=10;d+=.5) {
      const x=p.x+d*u, z=p.z+d*v;
      if (!src.free(x,z,.5) || surface(x,z)===11) break;
    }
    if (d>10) return {...p,heading:a};
  }
  return p;
}

export function* nearbyPlace(x:number,z:number,heading?:number,exact=false,fromY?:number): Generator<void,Placed|null> {
  if (!available(x,z)) return null;
  // When a landmark encloses the bike, R should use the same nearest
  // exit as a late landmark, without first looking for a street view.
  const exit = fromY!==undefined && enclosed(x,z,0);
  const {first,inside}=nearbyWalls(x,z);
  yield;
  if (!exact && !exit && first<=40) {
    const street=yield* streetSearch(x,z,heading,[40]);
    if (street.ok) return street;
  }
  // Keep the nearest checked dry ground as a fallback while looking
  // for local paving. Never pass a clear bank just to reach a far street.
  let dry:Placed|undefined;
  for (let r=first;r<=160;r++) {
    if (r>40 && dry) return faceOut(dry);
    const count=Math.max(1,Math.ceil(Math.PI*r));
    for (let i=0;i<count;i++) {
      yield;
      const a=i*2*Math.PI/count, dx=r*Math.cos(a), dz=r*Math.sin(a);
      if (dry && !paved(x+dx,z+dz)) continue;
      // Skip whole-disc checks in the middle of a pond. A bridge
      // can still supply a rideable deck over a water cell.
      if (surface(Math.floor(x+dx),Math.floor(z+dz))===11 &&
          !Number.isFinite(src!.deck?.(x+dx,z+dz,fromY))) continue;
      if (inside(dx,dz)) continue;
      const spot=bikeSpot(x+dx,z+dz,fromY);
      if (!spot) continue;
      const p={...spot,heading:heading??0,moved:r,ok:true,unchecked:false};
      if (exact) return p;
      if (exit || r>40 || spot.y!==undefined || paved(p.x,p.z)) return faceOut(p);
      dry??=p;
    }
  }
  return null;
}

/** undefined means more work next frame. Keep room for the final check,
 * two wheel samples and publication of the new position. */
export function placementFrame(search:ReturnType<typeof nearbyPlace>) {
  const stop=performance.now()+2;
  do {
    const p=search.next();
    if (p.done) return p.value;
  } while (performance.now()<stop);
  return undefined;
}

/** The streamer owns local tile retries. Holding a request must never
 * move the streamer away from the very tiles we are waiting for. */
export function tilesDone(ctx:Ctx,x:number,z:number) {
  const I=ctx.index, a=Math.floor(x/I.tile), b=Math.floor(z/I.tile);
  if (a<I.x0 || a>=I.x1 || b<I.z0 || b>=I.z1) return false;
  for (let i=a-1;i<=a+1;i++) for (let j=b-1;j<=b+1;j++)
    if (i>=I.x0 && i<I.x1 && j>=I.z0 && j<I.z1 && !ctx.tiles.get(i+'_'+j)?.done) return false;
  return true;
}
interface Recovery {
  x:number; z:number; start:number; deadline:number;
  search:ReturnType<typeof nearbyPlace>; apply:(p:Placed)=>void;
}
const jobs=new WeakMap<Ctx,Recovery>();
export const recovering=(ctx:Ctx)=>jobs.has(ctx);
export function cancelRecovery(ctx:Ctx) {
  if (jobs.delete(ctx)) ctx.emit('placementStatus','');
}
export function recover(ctx:Ctx,x:number,z:number,h:number,exact:boolean,apply:(p:Placed)=>void) {
  if (jobs.has(ctx)) return;
  const search=nearbyPlace(x,z,h,exact,ctx.player.pos.y);
  jobs.set(ctx,{x,z,search,apply,start:ctx.time,deadline:performance.now()+3000});
  advanceRecovery(ctx);
  if (jobs.has(ctx)) {
    ctx.player.speed=0;
    ctx.emit('placementStatus','Checking nearby streets…');
  }
}
export function advanceRecovery(ctx:Ctx) {
  const job=jobs.get(ctx);
  if (!job) return;
  if (ctx.time-job.start<3 && performance.now()<job.deadline) {
    if (!tilesDone(ctx,job.x,job.z)) return;
    const p=placementFrame(job.search);
    if (p===undefined) return;
    // A car or a late wall may have moved into a previously clear fallback.
    if (p && bikeSpot(p.x,p.z,p.y,p.kind)) {
      cancelRecovery(ctx);
      job.apply(p);
      return;
    }
  }
  cancelRecovery(ctx);
  ctx.emit('placementStatus','No clear spot found. Try again shortly.');
}

/** Travel can run before streaming starts. Never race an unchecked jump
 * against the neighbourhood fetch. The caller retains the previous ride. */
export async function safePlaceAsync(x: number, z: number, heading?: number, resume?: { y?: number }): Promise<Placed> {
  const fail = { x, z, heading: 0, moved: 0, ok: false, unchecked: true };
  if (!src || !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(heading ?? 0)) return fail;
  const T = src.tile;
  if (src.inBounds && !src.inBounds(Math.floor(x/T), Math.floor(z/T))) return fail;
  const limit=performance.now()+3000;
  do {
    await within(Math.max(1,limit-performance.now()),()=>preparePlace(x,z)).catch(()=>{});
    if (available(x,z)) break;
    if (!src.loadTile || performance.now()>=limit) return fail;
    await new Promise(r=>setTimeout(r,Math.min(150,limit-performance.now())));
  } while (performance.now()<limit);
  if (!available(x,z)) return fail;
  if (resume) {
    const spot=bikeSpot(x,z,Number.isFinite(resume.y)?resume.y:undefined);
    if (spot) return {...spot,heading:heading??0,moved:0,ok:true,unchecked:false};
  }
  const search=nearbyPlace(x,z,heading);
  do {
    const p=placementFrame(search);
    if (p!==undefined) return p??fail;
    await new Promise<void>(resolve=>typeof requestAnimationFrame==='function'
      ? requestAnimationFrame(()=>resolve()) : setTimeout(resolve,0));
  } while (performance.now()<limit);
  return fail;
}

/** Which tile-local test would reject a point: for tools and tests. */
export const whyNot = (x: number, z: number): string => (src ? reject(x, z, { missing: false }, src.deck?.(x,z)) : 'unbound');
