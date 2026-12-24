import { waysByTile, WAY_TILE, type Way } from '../core/cut';
import { staticGeometry } from '../core/world_static';
import { greenUnderpassRail, lampBlocked, workAt } from './land_rules';
import * as THREE from 'three';
import type { Ctx, System, TileData } from '../core/types';
import { Geo, Out, L, lin, type Tpl } from './props_geo';
import { buildKinds, type Kind } from './props_kinds';
import { createAtlas, FIXED, SPEEDS, type Atlas } from './props_signs';
import { createMaterials, lampUniforms, LAMP_GLSL, NLAMP } from './props_mat';
import { GREEN_LANTERN, crossesGreenStreet, greenRoadAt, greenTile } from './props_green';
import { loadNet, hash, ROAD, type Net } from './props_net';

export { LAMP_GLSL, lampUniforms };

/**
 * Street furniture. Everything in a tile is merged into at most four meshes: tall things (lamps, signal masts, poles, flags, wires), small things
 * (benches, bins, fences, walls...), sign faces with painted text, and additive glow for lit lamps and signal lenses.
 * Positions come from tile props (OSM) and from walking the street centrelines in graph.cut; only spacing and side are seeded.
 *
 * Contracts for other systems:
 *   signalAhead(x, z, hx, hz)  state of the traffic light a vehicle at (x,z) heading (hx,hz) is approaching: 0 red, 1 yellow, 2 green
 *   ctx.emit('signal', { node, x, z, a, b })  whenever a junction's two phases change (0 red, 1 yellow, 2 green)
 *   lampUniforms + LAMP_GLSL  night light buffer for ground and building shaders (see props_mat.ts)
 */
/** signalised junctions: dense index for the state texture, position, axis of the main road */
interface Sig { idx: number; node: number; x: number; z: number; ax: number; az: number; off: number; a: number; b: number }
const sigNodes = new Map<number, Sig>(), sigGrid = new Map<number, Sig[]>(); let clock = () => 0;
const CYCLE = 66;
/** phase A (main road): green 0-28, yellow 28-32; phase B: green 34-60, yellow 60-64; 2 s all red between */
function phases(t: number): [number, number] { const c = ((t % CYCLE) + CYCLE) % CYCLE; return [c < 28 ? 2 : c < 32 ? 1 : 0, c >= 34 && c < 60 ? 2 : c >= 60 && c < 64 ? 1 : 0]; }
export interface SignalAhead { state: 0 | 1 | 2; dist: number; node: number; x: number; z: number }
/** The nearest signalised junction ahead of a vehicle (within range metres, roughly on its road), or null when there is none. */
export function signalAhead(x: number, z: number, hx: number, hz: number, range = 70): SignalAhead | null {
  const l = Math.hypot(hx, hz) || 1; hx /= l; hz /= l; let best: SignalAhead | null = null;
  for (let i = Math.floor((x - range) / 64); i <= Math.floor((x + range) / 64); i++) for (let j = Math.floor((z - range) / 64); j <= Math.floor((z + range) / 64); j++) for (const s of sigGrid.get(i * 8192 + j) ?? []) {
    const dx = s.x - x, dz = s.z - z, along = dx * hx + dz * hz, side = Math.abs(dx * -hz + dz * hx); if (along < 2 || along > range || side > 14 + along * .1) continue;
    if (!best || along < best.dist) { const [A, B] = phases(clock() + s.off), main = Math.abs(hx * s.ax + hz * s.az) > .7; best = { state: (main ? A : B) as 0 | 1 | 2, dist: along, node: s.node, x: s.x, z: s.z }; }
  }
  return best;
}

/** what the props leave to the systems that draw them better: bike racks, repair stations and route signs are bikeinfra's, walls and rails are structures' */
const SKIP_P = new Set(['bike_rack', 'bike_repair', 'bike_route']), SKIP_F = new Set(['retaining_wall', 'guard_rail', 'jersey_barrier', 'hedge']);
/** kinds that must not stand on a road or on the centre line of a path */
const CLEAR = new Set(['bollard', 'hydrant', 'blue_phone', 'vending', 'water_tap', 'cabinet', 'bin', 'post_box', 'post_box_brown', 'planter', 'flag', 'stop', 'yield', 'bus_stop', 'info', 'memorial', ...SPEEDS.map((v) => 'speed' + v)]);
/** statues and monuments that have their own model: the OSM art record is not drawn a second time */
const OWN_MODEL = /^(Alma Mater|Red Grange)$/i;
/** light buffer strength per lamp head: city cobra heads at 9 m, campus globes at 4 m */
const LAMP_W = { city: 9.5, campus: 4.6 };
let segT = 0, segMax = 0; /** yield to the next frame (at most 0.1 s: a computer without a graphics card needs seconds for a picture, and the street would wait for five of them) and record how long the slice since the last yield took (debug: PROPS.seg) */
const tick = () => { const n = performance.now(); segMax = Math.max(segMax, n - segT); (window as any).PROPS && ((window as any).PROPS.seg = segMax); return new Promise<void>((r) => { let done = false, f = 0, late: ReturnType<typeof setTimeout> | undefined; const go = () => { if (done) return; done = true; clearTimeout(late); if (f) globalThis.cancelAnimationFrame?.(f); segT = performance.now(); r(); }; f = requestAnimationFrame(go); if (!done) late = setTimeout(go, 100); }); };
const yawOf = (nx: number, nz: number) => Math.atan2(nx, nz);
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
interface Rec { tall: THREE.Mesh | null; tallLo: THREE.Mesh | null; small: THREE.Mesh | null; signs: THREE.Mesh | null; clear: THREE.Mesh | null; fx: THREE.Mesh | null; lamps: Float32Array; names: string[]; x0: number; z0: number }

// A single nearest centreline misses the wider of two intersecting
// roads. Index every carriageway including service roads across tile edges.
function roadCells(edges: Way[]) {
  const cells=new Map<number,number[]>(), key=(i:number,j:number)=>i*8192+j;
  for(const {h,p,w=7} of edges) {
    if (!ROAD.test(h) && !/^(service|driveway|busway|motorway|motorway_link)$/.test(h)) continue;
    for(let i=2;i<p.length;i+=2) {
      const x=p[i-2],z=p[i-1],dx=p[i]-x,dz=p[i+1]-z,pad=w/2+3;
      for(let a=Math.floor((Math.min(x,p[i])-pad)/32);a<=Math.floor((Math.max(x,p[i])+pad)/32);a++)
        for(let b=Math.floor((Math.min(z,p[i+1])-pad)/32);b<=Math.floor((Math.max(z,p[i+1])+pad)/32);b++) {
          const k=key(a,b);let list=cells.get(k);if(!list)cells.set(k,list=[]);
          list.push(x,z,dx,dz,1/(dx*dx+dz*dz||1),w/2);
        }
    }
  }
  return cells;
}
function roadTest(net: Net) {
  const bins = waysByTile(net.source);
  const cache = new Map<string, ReturnType<typeof roadCells>>();
  return (x:number,z:number,r:number)=>{
    const k = Math.floor(x/WAY_TILE) + '_' + Math.floor(z/WAY_TILE);
    let cells = cache.get(k);
    if (!cells) {
      cells = roadCells(bins.get(k) ?? []);
      if (cache.size >= 12) cache.delete(cache.keys().next().value!);
      cache.set(k, cells);
    }
    const list=cells.get(Math.floor(x/32)*8192+Math.floor(z/32));if(!list)return false;
    for(let i=0;i<list.length;i+=6) {
      const a=x-list[i],b=z-list[i+1],dx=list[i+2],dz=list[i+3];
      const u=Math.max(0,Math.min(1,(a*dx+b*dz)*list[i+4]));
      if((a-u*dx)**2+(b-u*dz)**2 < (list[i+5]+r)**2)return true;
    }
    return false;
  };
}

export function createProps(ctx: Ctx): System {
  let onRoad:ReturnType<typeof roadTest>;
  let net: Net, atlas: Atlas, K: Record<string, Kind>, mats: Awaited<ReturnType<typeof createMaterials>>;
  let standIn: THREE.Mesh | undefined, standClear: THREE.Mesh | undefined;
  const recs = new Map<string, Rec>(), rackCache = new Map<number, Kind>(); clock = () => ctx.time;
  const sigData = new Uint8Array(128 * 64), sigTex = new THREE.DataTexture(sigData, 128, 64, THREE.RedFormat, THREE.UnsignedByteType); sigTex.minFilter = sigTex.magFilter = THREE.NearestFilter; sigTex.needsUpdate = true;
  (ctx.uniforms as any).uLamps = lampUniforms.uLamps; (ctx.uniforms as any).uLampCol = lampUniforms.uLampCol;
  const stats = { lamps: 0, signals: 0, stops: 0, names: 0, speeds: 0, fences: 0 }, dbg: Record<string, any[]> = { stop: [], post: [], speed: [], put: [], cut: [], dropped: [], foot: [] }; (window as any).PROPS = { stats, recs, sigNodes, dbg, signalAhead, tris: () => { const o: Record<string, number> = {}; for (const r of recs.values()) for (const k of ['tall', 'tallLo', 'small', 'signs'] as const) { const m = r[k]; if (m) o[k] = (o[k] ?? 0) + (m.geometry.index!.count / 3); } return o; }, kinds: () => Object.fromEntries(Object.entries(K).map(([k, v]) => [k, (v.main.idx.length + (v.sign?.idx.length ?? 0)) / 3])) };

  const rack = (n: number): Kind => { let k = rackCache.get(n); if (!k) { const g = new Geo(); g.colour(0x9fa4a8, L.metal); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * .8; g.tube([[x - .3, 0, 0], [x - .3, .72, 0], [x - .22, .84, 0], [x + .22, .84, 0], [x + .3, .72, 0], [x + .3, 0, 0]], .022, 6); } k = { main: g.build() }; rackCache.set(n, k); } return k; };
  const fenceBits = (() => { const post = new Geo().colour(0xb7b9ba, L.metal).cyl(.03, .03, 1, 6, 0, 0, 0, true).build(), wpost = new Geo().colour(0xbcae98, L.wood).box(.11, 1, .11, 0, .5, 0).build(); const ipost = new Geo().colour(0x1a1a1c, L.metal).cyl(.035, .035, 1, 6, 0, 0, 0, true).build(); return { post, wpost, ipost }; })();

  async function build(t: TileData, names: string[]) {
    segT = performance.now();
    const ox = t.ox, oz = t.oz, T = ctx.index.tile, tk = net.tileKey(t.tx, t.tz), oT = new Out(), oTL = new Out(), oS = new Out(), oG = new Out(), oC = new Out();
    const streetTile = greenTile(t);
    const circles: number[] = [], segs: number[] = [], lamps: number[] = [], dataLamps: number[] = [];
    const fx = { pos: [] as number[], q: [] as number[], a: [] as number[], k: [] as number[], e: [] as number[], idx: [] as number[], n: 0 };
    const glow = (x: number, y: number, z: number, R: number, col: number[], type: number, inten: number, mode: number, id = 0) => {
      for (const q of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { fx.pos.push(x - ox, y, z - oz); fx.q.push(q[0], q[1]); fx.a.push(R, type, inten); fx.k.push(col[0], col[1], col[2]); fx.e.push(mode, id); }
      fx.idx.push(fx.n, fx.n + 1, fx.n + 2, fx.n, fx.n + 2, fx.n + 3); fx.n += 4;
    };
    // buildings of this tile as polygons (m), to keep seeded poles out of them
    const bs = t.meta.b.map((b) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]); } return { b: b.p, x0: x0 / 100 - .5, x1: x1 / 100 + .5, z0: z0 / 100 - .5, z1: z1 / 100 + .5 }; });
    const inBuilding = (wx: number, wz: number) => { const x = wx - ox, z = wz - oz; for (const q of bs) { if (x < q.x0 || x > q.x1 || z < q.z0 || z > q.z1) continue; let c = false; const p = q.b; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] / 100 > z) !== (p[j + 1] / 100 > z) && x < ((p[j] - p[i]) / 100) * (z - p[i + 1] / 100) / ((p[j + 1] - p[i + 1]) / 100) + p[i] / 100) c = !c; if (c) return true; } return false; };
    // Test the whole base, including the part in an adjacent surface cell.
    // Keep valid locations. For a conflict try successively larger rings,
    // requiring a free verge or island and room for any crossing path.
    const clearBase=(x:number,z:number,r:number,moving:boolean)=>{
      if(onRoad(x,z,r))return false;
      for(let i=Math.floor(x-r);i<=x+r;i++)for(let j=Math.floor(z-r);j<=z+r;j++) {
        const a=Math.max(i-x,x-i-1,0),b=Math.max(j-z,z-j-1,0);
        if(a*a+b*b>r*r)continue;
        const layer=ctx.surfaceAt(i+.5,j+.5);
        if(layer<=1 || (moving && (layer<=4 || layer===11 || layer===18)))return false;
      }
      if(!moving)return true;
      if(inBuilding(x,z) || workAt(x,z,r) || greenRoadAt(x,z,r))return false;
      const way=net.wayAt(x,z,r+4);
      if(way && Math.hypot(x-way.px,z-way.pz)<way.w/2+r)return false;
      for(let i=0;i<circles.length;i+=3)
        if(Math.hypot(x-circles[i],z-circles[i+1])<r+circles[i+2]+.5)return false;
      for(let i=0;t.tr && i<t.tr.length;i+=6)
        if(Math.hypot(x-ox-t.tr[i]/100,z-oz-t.tr[i+1]/100)<r+.5)return false;
      return true;
    };
    const verge=(x:number,z:number,r:number):[number,number]=>{
      if(clearBase(x,z,r,false))return [x,z];
      for(let ring=1;ring<=88;ring++) {
        const count=6*ring;
        for(let j=0;j<count;j++){
          const theta=j*2*Math.PI/count,a=x+.25*ring*Math.cos(theta),b=z+.25*ring*Math.sin(theta);
          if(clearBase(a,b,r+.08,true))return [a,b];
        }
      }
      return [x,z];
    };
    const hit = (k: Kind, x: number, z: number, yaw: number, s = 1) => { const c = Math.cos(yaw), sn = Math.sin(yaw); for (const h of k.hit ?? []) circles.push(x + (h[0] * c + h[1] * sn) * s, z + (-h[0] * sn + h[1] * c) * s, h[2] * s); };
    const put = (kind: string | Kind, x: number, z: number, yaw = 0, s = 1, tint = 1, uv?: number[], k2?: Kind) => {
      const k = typeof kind === 'string' ? K[kind] : kind; if (!k) return;
      if (typeof kind === 'string' && CLEAR.has(kind)) { const q = settle(x, z); if (!q) return; x = q[0]; z = q[1]; }
      if (typeof kind==='string' && CLEAR.has(kind) && k.hit) [x,z]=verge(x,z,k.hit[0][2]*s);
      if (k.foot && typeof kind === 'string' && kind !== 'green_shelter') { const q = aside(k.foot, x, z, yaw, s) ?? aside(k.foot, x, z, yaw, s, .9) ?? aside(k.foot, x, z, yaw, s, .35) ?? aside(k.foot, x, z, yaw, s, -9); /* last: as mapped on a walk, but never on a cycle path or road */ if (!q) { if (dbg.dropped.length < 4000) dbg.dropped.push([kind, Math.round(x), Math.round(z)]); return; } if (dbg.foot.length < 4000) dbg.foot.push([kind, q[0], q[1], x, z, yaw, k.foot[0] * s, k.foot[1] * s]); x = q[0]; z = q[1]; }
      if (workAt(x,z,kind==='picnic'?2:kind==='bench'||kind==='bench_nb'?1.2:.45)) return;
      if (dbg.put.length < 8000) dbg.put.push([typeof kind === 'string' ? kind : 'rack', Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
      const y = ctx.groundAt(x, z), out = k.tall ? oT : oS;
      out.stamp(k.main, x - ox, y, z - oz, yaw, s, tint); if (k.tall) oTL.stamp(k.lo ?? k.main, x - ox, y, z - oz, yaw, s, tint); if (k.sign) oG.stamp(k.sign, x - ox, y, z - oz, yaw, s, 1, uv); if (k.clear) oC.stamp(k.clear, x - ox, y, z - oz, yaw, s); hit(k, x, z, yaw, s); void k2;
    };
    /** Street furniture leaves every path and lane its full width: the footprint (half width, half depth) is moved straight away from the way it reaches into, at most 5 m, onto ground that is no road, water, rail or building. null when there is no such place */
    const aside = (foot: [number, number], x0: number, z0: number, yaw: number, s: number, cap = 9): [number, number] | null => {
      const half = (w: { w: number; cyc: boolean }) => (w.cyc ? w.w / 2 : Math.min(w.w / 2, cap)) + .2;   // cap: what a walk keeps on each side of its line where there is no room for all of it; a cycle path always keeps its width
      const c = Math.cos(yaw), sn = Math.sin(yaw), pts: number[][] = []; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) { const u = a * foot[0] * s, v = b * foot[1] * s; pts.push([u * c + v * sn, -u * sn + v * c]); }
      let x = x0, z = z0; for (let it = 0; it < 6; it++) {
        let worst = .02, mx = 0, mz = 0; const w0 = net.wayAt(x, z, 8);
        for (const [a, b] of pts) { const w = net.wayAt(x + a, z + b, 6); if (!w) continue; const lack = half(w) - Math.hypot(x + a - w.px, z + b - w.pz); if (lack <= 0) continue;
          // which side: the one its middle is on; right on the line, away from the street
          const m = w0 && Math.abs(w0.tx * w.tx + w0.tz * w.tz) > .8 ? w0.d * Math.sign(w0.tx * w.tx + w0.tz * w.tz) : (x - w.px) * -w.tz + (z - w.pz) * w.tx; let side = Math.sign(m); if (Math.abs(m) < .3) { const n = net.nearest(tk, x, z, 30, true); side = n && (x - n.x) * -w.tz + (z - n.z) * w.tx < 0 ? -1 : 1; }
          const need = side === Math.sign(w.d) ? lack : half(w) + Math.abs(w.d); if (need > worst) { worst = need; mx = -w.tz * side * need; mz = w.tx * side * need; } }
        if (!mx && !mz) break; x += mx; z += mz; if (Math.hypot(x - x0, z - z0) > 5) return null; if (it === 5) return null;
      }
      for (const [a, b] of pts) { const c0 = ctx.surfaceAt(x + a, z + b); if (x === x0 && z === z0 ? c0 === 0 : c0 <= 3 || c0 === 11 || c0 === 18 || inBuilding(x + a, z + b)) return null; }
      return [x, z];
    };
    const nearRoad = (x: number, z: number, d = 30) => net.nearest(tk, x, z, d, true);
    /** a pole-like thing never stands on the carriageway or on the centre line of a path: walk it off the road, then out to the edge of any footway under it. null when nowhere fits */
    const settle = (x: number, z: number, extra = 1.3): [number, number] | null => net.settle(tk, (a, b) => ctx.surfaceAt(a, b), x, z, extra);
    const placeStreetFurniture = (kind: string, x: number, z: number, yaw = 0) => {
      const r = K[kind].hit![0][2], p = settle(x, z, r + .12);
      if (!p || Math.hypot(x - p[0], z - p[1]) > 1.25) return;
      const [px, pz] = p;
      for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
        if (ctx.surfaceAt(px + dx, pz + dz) <= 4 || inBuilding(px + dx, pz + dz)) return;
      }
      for (let i = 0; i < circles.length; i += 3) if (Math.hypot(px - circles[i], pz - circles[i + 1]) < r + circles[i + 2]) return;
      if (streetTile?.pits?.some(([a,b]) => Math.hypot(px-a,pz-b)<r+.8)) return;
      if (greenRoadAt(px,pz,r+.18)) return;
      put(kind, px, pz, yaw);
    };
    /** unit vector from (x,z) to the nearest road centre; null when none close */
    const toRoad = (x: number, z: number, d = 25) => { const n = nearRoad(x, z, d); if (!n) return null; const dx = n.x - x, dz = n.z - z, l = Math.hypot(dx, dz) || 1; return { nx: dx / l, nz: dz / l, n }; };
    const addLamp = (x0: number, z0: number, nx: number, nz: number, campus: boolean, fixed = false) => {
      const q = fixed ? [x0, z0] : settle(x0, z0); if (!q) return; const [x, z] = verge(q[0],q[1],.235);
      if (lampBlocked(x,z)) return;
      const street = greenRoadAt(x, z, 4.5);
      if (street) {
        const side = z > street.centre ? -1 : 1, inv = side / Math.hypot(1, street.slope);
        nx = -street.slope * inv; nz = inv;
      }
      const globe = campus && !street, h = street ? GREEN_LANTERN.height : globe ? 4.1 : 9.1, arm = street ? GREEN_LANTERN.reach : globe ? 0 : 2.3;
      const hx = x + nx * arm, hz = z + nz * arm, y = ctx.groundAt(x, z), yaw = yawOf(nx, nz);
      put(street ? 'lamp_green' : globe ? 'lamp_campus' : 'lamp_city', x, z, yaw, 1, .92 + .16 * hash(x * 7, z * 3));
      if (street) {
        put('green_banner_blue', x, z, yaw);
        // The lower head glows but does not compete with road lights for the 16 slots.
        glow(x - nx * 1.55, y + 3.97, z - nz * 1.55, .22, [2.4,1.55,.85], 0, 1, 1);
      }
      lamps.push(hx, y + h, hz, street ? 7.4 : globe ? LAMP_W.campus : LAMP_W.city);
      glow(hx, y + h - .05, hz, globe ? .24 : .4, globe ? [3.2, 2.1, 1.1] : [3.4, 2.2, 1.2], 0, 1, 1);
      glow(hx, ctx.groundAt(hx, hz) + .07, hz, street ? 14 : globe ? 9 : 16, globe ? [.06, .037, .019] : [.07, .044, .022], 1, 1, 1);
    };
    // ---------- data props
    const stopSeen = new Set<string>(), sigList: number[][] = [], poles: { x: number; z: number; can: boolean; yaw: number }[] = [], pylons: { x: number; z: number; yaw: number }[] = [];
    const stopSign = (kind: string, x: number, z: number, dirTag?: string) => {
      const n = nearRoad(x, z, 30); if (!n) return; const e = net.edges[n.e], j = net.nearJunction(x, z, 40, 3);
      let dir = 1; if (j >= 0) dir = ((net.nodes[j][0] - n.x) * n.tx + (net.nodes[j][1] - n.z) * n.tz) >= 0 ? 1 : -1; else if (dirTag === 'backward') dir = -1; else if (dirTag !== 'forward') dir = ((x - n.x) * -n.tz + (z - n.z) * n.tx) >= 0 ? 1 : -1;
      const hx = n.tx * dir, hz = n.tz * dir, key = `${n.e}|${dir}|${Math.round(n.x / 8)}|${Math.round(n.z / 8)}`; if (stopSeen.has(key)) return; stopSeen.add(key);
      const off = (e.w ?? 7) / 2 + 1.4, px = n.x - hz * off, pz = n.z + hx * off; if (px < ox || px >= ox + T || pz < oz || pz >= oz + T) return;
      put(kind, px, pz, yawOf(-hx, -hz)); stats.stops++; if (dbg.stop.length < 8000) dbg.stop.push([Math.round(px), Math.round(pz), +(-hx).toFixed(2), +(-hz).toFixed(2), j]);
    };
    const picnics: number[][] = [];
    const stops: number[][] = []; for (const p of t.meta.p) if (p[0] === 'bus_stop') stops.push([ox + p[1], oz + p[2], p[3]?.shelter === 'yes' ? 1 : 0]);
    for (const p of t.meta.p) {
      const [kind, lx, lz, tags] = p, x = ox + lx, z = oz + lz, h = hash(x * 3.1, z * 1.7);
      if (SKIP_P.has(kind) || workAt(x,z)) continue;
      switch (kind) {
        case 'lamp': { const c = net.isCampus(x, z), r = toRoad(x, z, 20); addLamp(x, z, r && !c ? r.nx : 0, r && !c ? r.nz : 1, c); dataLamps.push(x, z); break; }
        case 'stop': case 'yield': stopSign(kind, x, z, tags?.direction); break;
        case 'signal': sigList.push([x, z]); break;
        case 'bus_stop': {
          const n = nearRoad(x, z, 30); let nx = 0, nz = 1; if (n) { const dir = ((x - n.x) * -n.tz + (z - n.z) * n.tx) >= 0 ? 1 : -1; nx = -n.tx * dir; nz = -n.tz * dir; }
          put('bus_stop', x, z, yawOf(nx, nz));
          if (tags?.shelter === 'yes' && n) { const ax = x - n.x, az = z - n.z, l = Math.hypot(ax, az) || 1, sx = x + ax / l * 1.9, sz = z + az / l * 1.9; if (!inBuilding(sx, sz)) put('bus_shelter', sx, sz, yawOf(-ax / l, -az / l)); }
          break; }
        case 'bench': { const d = tags?.direction ? +tags.direction : NaN; let nx: number, nz: number; if (!isNaN(d)) { nx = Math.sin(d * Math.PI / 180); nz = -Math.cos(d * Math.PI / 180); } else { const r = toRoad(x, z, 18); if (r) { nx = r.nx; nz = r.nz; } else { nx = Math.sin(h * 6.28); nz = Math.cos(h * 6.28); } } put(tags?.backrest === 'no' ? 'bench_nb' : 'bench', x, z, yawOf(nx, nz)); break; }
        case 'bin':
          if (!tags?.name && greenRoadAt(x, z, 9)) placeStreetFurniture('green_bin', x, z, h * 6.28);
          else put(tags?.name ? 'cabinet' : 'bin', x, z, h * 6.28, tags?.name ? .75 : 1);
          break;
        case 'post_box': put(/UPS/i.test(tags?.name ?? '') ? 'post_box_brown' : 'post_box', x, z, yawOf(...((r) => (r ? [r.nx, r.nz] : [0, 1]) as [number, number])(toRoad(x, z, 20)))); break;
        case 'bollard':
          if (!tags?.passage && greenRoadAt(x, z, 4)) { placeStreetFurniture('green_bollard', x, z); break; }
          // Preserve the existing narrow model in tagged passages.
        case 'hydrant': case 'blue_phone': case 'vending': case 'water_tap': case 'cabinet': case 'manhole': { const r = toRoad(x, z, 20); put(kind, x, z, kind === 'manhole' ? h * 6 : r ? yawOf(r.nx, r.nz) : h * 6.28); break; }
        case 'info': { const d = tags?.direction ? +tags.direction : NaN; put('info', x, z, isNaN(d) ? h * 6.28 : yawOf(Math.sin(d * Math.PI / 180), -Math.cos(d * Math.PI / 180)), 1, 1, undefined); break; }
        case 'memorial': { const d = tags?.direction ? +tags.direction.split(';')[0] : NaN; put('memorial', x, z, isNaN(d) ? yawOf(...((r) => (r ? [r.nx, r.nz] : [0, 1]) as [number, number])(toRoad(x, z, 30))) : yawOf(Math.sin(d * Math.PI / 180), -Math.cos(d * Math.PI / 180))); break; }
        case 'art': { if (OWN_MODEL.test(tags?.name ?? '') || /mural|painting/i.test(tags?.name ?? '')) break; /* paint on a wall or a drain is no sculpture */ /* its own model (landmarks_core, core_alma) draws it: the generic art shape stood on the plinth as a blue-white blade */ const m = /([\d.]+)\s*('|ft)?/.exec(tags?.height ?? ''), ht = m ? (m[2] ? +m[1] * .3048 : +m[1]) : 2.6; put('art' + Math.floor(hash(x, z, 4) * 3), x, z, h * 6.28, Math.max(.6, Math.min(3.5, ht / 3))); break; }
        case 'flag': put('flag', x, z, yawOf(Math.sin(h * 6.28), Math.cos(h * 6.28)), 1, 1, FIXED[h < .8 ? 'flag' : 'orange']); break;
        case 'picnic': { const q = settle(x, z, 2.0); if (!q || picnics.some((o) => (o[0] - q[0]) ** 2 + (o[1] - q[1]) ** 2 < 18)) break; picnics.push(q); const n = nearRoad(q[0], q[1], 30); put('picnic', q[0], q[1], n ? yawOf(n.tx, n.tz) + (h < .5 ? 0 : Math.PI / 2) : h * 6.28); break; } // D17: off the path edge by table half-width, none within 4.2 m of another
        case 'planter':
          if (greenRoadAt(x, z, 5)) placeStreetFurniture('green_planter', x, z);
          else put('planter', x, z, 0, .9 + .3 * h);
          break;
        case 'fountain': put(tags?.name ? 'fountain' : 'fountain_drink', x, z, h * 6.28); break;
        case 'shelter': { if (inBuilding(x, z)) break; const st = stops.find((q) => (q[0] - x) ** 2 + (q[1] - z) ** 2 < 100); if (st) { if (!st[2]) { const r = toRoad(x, z, 30); put('bus_shelter', x, z, r ? yawOf(r.nx, r.nz) : 0); } break; } const n = nearRoad(x, z, 30); put('shelter', x, z, n ? yawOf(n.tz, -n.tx) : (h < .5 ? 0 : Math.PI / 2)); break; }
        case 'gate': { const n = nearRoad(x, z, 15); put('gate', x, z, n ? Math.atan2(-n.tx, -n.tz) : h * 3.14); break; }
        case 'pole': { const [a,b]=verge(x,z,.2); poles.push({ x:a,z:b,can:h<.3,yaw:-1 }); break; }
        case 'pylon': { const [a,b]=verge(x,z,2.6); pylons.push({ x:a,z:b,yaw:-1 }); break; }
      }
    }
    await tick(); if (!t.live) return null;
    // ---------- signals: mast arms on every approach of the junction, lenses wired to the phase texture
    const done = new Set<number>();
    for (const [sx, sz] of sigList) {
      let node = net.nearJunction(sx, sz, 45, 3); if (node < 0) node = net.nearJunction(sx, sz, 35, 2); if (node < 0 || done.has(node)) continue; done.add(node);
      const A = net.approaches(node), [nx, nz] = net.nodes[node]; if (A.length < 2) continue;
      let main = A[0]; for (const a of A) if (a.rank * 100 + a.w > main.rank * 100 + main.w) main = a;
      let sg = sigNodes.get(node); if (!sg) { if (sigNodes.size >= 1300) continue; sg = { idx: sigNodes.size, node, x: nx, z: nz, ax: main.ux, az: main.uz, off: hash(node, 9) * CYCLE, a: -1, b: -1 }; sigNodes.set(node, sg); const q = Math.floor(nx / 64) * 8192 + Math.floor(nz / 64); let l = sigGrid.get(q); if (!l) sigGrid.set(q, (l = [])); l.push(sg); }
      for (const a of A) {
        const grp = Math.abs(a.ux * main.ux + a.uz * main.uz) > .7 ? 0 : 1; let cw = 7; for (const b of A) if (b !== a && Math.abs(b.ux * a.ux + b.uz * a.uz) < .8) cw = Math.max(cw, b.w);
        const rx=a.uz,rz=-a.ux,off=a.w/2+1.3,back=cw/2+2.4;
        const [px,pz]=verge(nx+a.ux*back+rx*off,nz+a.uz*back+rz*off,.28);
        const need=(px-nx)*rx+(pz-nz)*rz+(a.w>12?1.6:.7), ar = [5, 6.5, 8, 10].find((v) => v >= need) ?? 10, yaw = yawOf(a.ux, a.uz), base = sg.idx * 6 + grp * 3, c = Math.cos(yaw), sn = Math.sin(yaw), gy = ctx.groundAt(px, pz);
        const onGreen = greenRoadAt(nx, nz) && A.some(p => p.name === 'East Green Street');
        const mast = K[(onGreen ? 'signal_green' : 'signal') + ar];
        if (onGreen) {
          const cross = A.find(b => b.name && Math.abs(b.ux*a.ux + b.uz*a.uz) < .5);
          const plate = cross && atlas.name(cross.name);
          if (cross && plate) {
            names.push(cross.name);
            oG.stamp(K.blade.sign!, px-ox-ar*.21*c+.12*sn, gy+6.02, pz-oz+ar*.21*sn+.12*c, yaw, 2.05, 1, plate);
          }
        }
        oT.stamp(mast.main, px - ox, gy, pz - oz, yaw, 1, 1, undefined, base); oTL.stamp(mast.lo!, px - ox, gy, pz - oz, yaw, 1, 1, undefined, base); hit(mast, px, pz, yaw);
        for (const hx of [-ar * .42, -ar * .82]) for (let i = 0; i < 3; i++) { const lx = hx, lz = .22, wx = px + lx * c + lz * sn, wz = pz - lx * sn + lz * c; glow(wx, gy + 5.35 + .33 - i * .33, wz, .3, [[3, .25, .15], [3, 2.1, .2], [.25, 3, .9]][i], 0, 1, 2, base + i); }
      }
      stats.signals++;
    }
    // ---------- seeded: lamps along lit streets, speed signs, street-name posts
    const seeds = net.seed(t.tx, t.tz); await tick(); if (!t.live) return null;
    // D16b: seeded lamps, speed signs and name posts go to the nearest legal spot (off carriageway, cycleway, path and crossing, 0.5 m clear of their edges, 1.6 m from any other post), or are dropped
    const env = { surfaceAt: (a: number, b: number) => ctx.surfaceAt(a, b), inBuilding, trees: t.tr }, taken: number[] = [...dataLamps]; for (const q of poles) taken.push(q.x, q.z);
    for (const l of net.lampSpots(tk, env, seeds.lamps, dataLamps, taken)) addLamp(l.x, l.z, l.nx, l.nz, l.campus, true);
    await tick(); if (!t.live) return null;
    for (const q of seeds.speeds) { const v = SPEEDS.reduce((b, s) => Math.abs(s - q.v) < Math.abs(b - q.v) ? s : b, SPEEDS[0]); const p = net.place(tk, env, q.x, q.z, taken, 3); if (!p) continue; put(K['speed' + v], p[0], p[1], yawOf(q.nx, q.nz)); stats.speeds++; if (dbg.speed.length < 8000) dbg.speed.push([Math.round(p[0]), Math.round(p[1]), v]); }
    for (const q0 of seeds.posts) {
      const sq = net.place(tk, env, q0.x, q0.z, taken, 4); if (!sq) continue; const q = { ...q0, x: sq[0], z: sq[1] };
      put('namepost', q.x, q.z, 0); if (dbg.post.length < 8000) dbg.post.push([Math.round(q.x), Math.round(q.z)]); const y = ctx.groundAt(q.x, q.z);
      q.names.forEach((nm, i) => { if (!nm) return; const r = atlas.name(nm); if (!r) return; names.push(nm); oG.stamp(K.blade.sign!, q.x - ox, y + 3.0 - i * .24, q.z - oz, q.dirs[i], 1, 1, r); stats.names++; });
    }
    for (const [x,z] of streetTile?.beds ?? []) {
      const w = net.wayAt(x,z,3);
      if (w && Math.abs(w.d)<1.12) continue;
      if (inBuilding(x,z) || greenRoadAt(x,z,.83)) continue;
      put(x < -438.79 ? 'green_limestone' : 'green_bed',x,z);
    }
    // V1 N9/N10 and part D. Use the stop on the documented side. The
    // shelter tagged at the opposite Second Street stop is a separate record.
    for (const [x,z] of stops) {
      const road = greenRoadAt(x,z,4);
      if (!road) continue;
      const ne = Math.abs(x+719.15)<.3 && z<road.centre;
      const sw = Math.abs(x+454.31)<.3 && z>road.centre;
      if (!ne && !sw) continue;
      const dir = ne ? 1 : -1, cx = x + dir*2.4, cz = road.centre-dir*(road.halfWidth+1.8);
      put('green_shelter',cx,cz,ne ? 0 : Math.PI);
      segs.push(cx-1.7,cz-dir*.8,cx+1.7,cz-dir*.8, cx-dir*1.7,cz-dir*.8,cx-dir*1.7,cz+dir*.8);
    }
    for (const [kind, x, z] of streetTile?.furniture ?? []) placeStreetFurniture(kind, x, z);
    // ---------- fences, walls, guard rails (OSM lines)
    const quad2 = (o: Out, a: number[], b: number[], y0: number, y1: number, u0: number, u1: number, col: [number, number, number], layer: number, vS: number, two = true) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
      o.quad([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [[u0, 0], [u1, 0], [u1, vS], [u0, vS]], [nx, 0, nz], col, layer);
      if (two) o.quad([[b[0], y0, b[1]], [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]]], [[u1, 0], [u0, 0], [u0, vS], [u1, vS]], [-nx, 0, -nz], col, layer);
    };
    let n = 0;
    // a mapped fence that only runs round such a statue is its plinth or wall, which the model has
    const own = t.meta.p.filter((p) => p[0] === 'art' && OWN_MODEL.test(p[3]?.name ?? ''));
    const observedRails = streetTile?.rails?.map(([x, z, u, v]) => ['green_rail', .74, x - ox, z - oz, u - ox, v - oz]) ?? [];
    for (const f of [...(t.meta.f ?? []), ...observedRails]) {
      const underpass = f[0]==='fence' && greenUnderpassRail(ox+Number(f[2]),oz+Number(f[3]));
      const kind = f[0] as string, hh = underpass ? 1.06 : +f[1] || (kind === 'wall' ? 1.2 : 1.4), pts: number[][] = []; for (let i = 2; i + 1 < f.length; i += 2) pts.push([+f[i], +f[i + 1]]); if (pts.length < 2 || SKIP_F.has(kind) || own.some((o) => pts.every((p) => Math.hypot(p[0] - o[1], p[1] - o[2]) < 7))) continue;
      const h0 = hash(f[2] as number, f[3] as number), gy = (p: number[]) => ctx.groundAt(ox + p[0], oz + p[1]); let acc = 0; stats.fences++;
      const kerbDistance = (a: number[], b: number[]) => {
        const x = ox + (a[0] + b[0]) / 2, z = oz + (a[1] + b[1]) / 2, road = greenRoadAt(x, z, 2.8);
        return road && Math.abs(b[1] - a[1]) < Math.abs(b[0] - a[0]) * .37 ? Math.abs(z - road.centre) - road.halfWidth : Infinity;
      };
      let nearestKerb = Infinity;
      if (kind === 'fence' && hh < .9 && streetTile) {
        for (let i = 1; i < pts.length; i++) nearestKerb = Math.min(nearestKerb, kerbDistance(pts[i - 1], pts[i]));
      }
      // the line is cut open wherever a footway, path, cycleway or driveway crosses it, with a post at each cut end
      const pairs: number[][][] = [], cutEnd: boolean[] = [];
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1], gs = net.gaps(ox + a[0], oz + a[1], ox + b[0], oz + b[1]); let u = 0;
        const part = (u0: number, u1: number, c: boolean) => { if ((u1 - u0) * Math.hypot(b[0] - a[0], b[1] - a[1]) < .15) return; pairs.push([[a[0] + (b[0] - a[0]) * u0, a[1] + (b[1] - a[1]) * u0], [a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1]]); cutEnd.push(c); };
        for (const g of gs) { if (dbg.cut.length < 400) dbg.cut.push([Math.round((ox + a[0] + (b[0] - a[0]) * (g[0] + g[1]) / 2) * 10) / 10, Math.round((oz + a[1] + (b[1] - a[1]) * (g[0] + g[1]) / 2) * 10) / 10, kind as any]); if (g[0] > u) part(u, Math.min(1, g[0]), true); u = Math.max(u, g[1]); if (u >= 1) break; } if (u < 1) part(u, 1, false);
      }
      for (let pi = 0; pi < pairs.length; pi++) {
        const a = pairs[pi][0], b = pairs[pi][1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < .05) continue; const ya = gy(a), yb = gy(b), ym = (ya + yb) / 2;
        // Only the side facing the road is solid. The garden-side rail and short returns cannot form a closed collision loop.
        const observed = kind === 'green_rail';
        if (observed && [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]].some(([x, z]) => {
          const surface = ctx.surfaceAt(ox + x, oz + z);
          return surface !== 5 && surface !== 6;
        })) continue;
        const streetRail = observed || (nearestKerb < Infinity && kerbDistance(a, b) <= nearestKerb + .27);
        if (underpass) {
          // Follow the grade beneath the railway. Keep both the model and its
          // collision line split at the same mapped entrances as the old fence.
          const g = new Geo().colour(0x383b3c,L.metal), count = Math.ceil(l/2.25);
          let prev=a, bottom=ya-.05;
          for (let j=0;j<=count;j++) {
            const p=[a[0]+(b[0]-a[0])*j/count,a[1]+(b[1]-a[1])*j/count], y=gy(p)-.05;
            g.box(.066,hh,.066,p[0],y+hh/2,p[1],true);
            if (j) {
              const run=l/count, rise=y-bottom;
              g.colour(0xaaa9a2,L.concrete).push((prev[0]+p[0])/2,(bottom+y)/2+.125,(prev[1]+p[1])/2,
                Math.atan2(b[0]-a[0],b[1]-a[1]),-Math.atan2(rise,run))
                .box(.15,.25,Math.hypot(run,rise)).pop().colour(0x383b3c,L.metal);
              for (const h of [.62,hh]) g.tube([[prev[0],bottom+h,prev[1]],[p[0],y+h,p[1]]],.034,6);
            }
            prev=p; bottom=y;
          }
          oS.stamp(g.build(),0,0,0,0,1,1);
          segs.push(ox+a[0],oz+a[1],ox+b[0],oz+b[1]);
          n++; continue;
        }
        // split long runs so the ribbon follows the ground
        const m = Math.max(1, Math.ceil(l / 4)); for (let s = 0; s < m; s++) {
          const p0 = [a[0] + (b[0] - a[0]) * s / m, a[1] + (b[1] - a[1]) * s / m], p1 = [a[0] + (b[0] - a[0]) * (s + 1) / m, a[1] + (b[1] - a[1]) * (s + 1) / m], y0 = ya + (yb - ya) * s / m - .05, y1 = ya + (yb - ya) * (s + 1) / m - .05, sl = l / m;
          if (kind === 'wall' || kind === 'retaining_wall') {
            const brick = kind === 'wall' && h0 < .55, layer = brick ? L.brick : kind === 'wall' ? L.stone : L.concrete, tw = brick ? [.95, .92, .9] as [number, number, number] : [1, 1, 1] as [number, number, number], th = .16;
            // foot and top both follow the ground at the ends of the bay, so bays meet; the foot goes down past the lowest ground on either side. (Level boxes used to hang over a slope as steps.)
            const nx = (p1[1] - p0[1]) / sl, nz = -(p1[0] - p0[0]) / sl, low = (p: number[], g: number) => Math.min(g, ...[-.8, .8].map((d) => gy([p[0] + nx * d, p[1] + nz * d]))) - .35, g0 = gy(p0), g1 = gy(p1), b0 = low(p0, g0), b1 = low(p1, g1), t0 = g0 + hh - .05, t1 = g1 + hh - .05;
            for (const sd of [-1, 1]) { const [c0, c1, u0, u1, lo0, lo1, hi0, hi1] = sd < 0 ? [p0, p1, acc, acc + sl, b0, b1, t0, t1] as const : [p1, p0, acc + sl, acc, b1, b0, t1, t0] as const, ax = nx * th * sd, az = nz * th * sd;
              oS.quad([[c0[0] + ax, lo0, c0[1] + az], [c1[0] + ax, lo1, c1[1] + az], [c1[0] + ax, hi1, c1[1] + az], [c0[0] + ax, hi0, c0[1] + az]], [[u0, lo0 - t0 + hh], [u1, lo1 - t0 + hh], [u1, hi1 - t0 + hh], [u0, hi0 - t0 + hh]], [ax / th, 0, az / th], tw, layer); }
            oS.quad([[p0[0] - nx * th, t0, p0[1] - nz * th], [p1[0] - nx * th, t1, p1[1] - nz * th], [p1[0] + nx * th, t1, p1[1] + nz * th], [p0[0] + nx * th, t0, p0[1] + nz * th]], [[acc, 0], [acc + sl, 0], [acc + sl, .3], [acc, .3]], [0, 1, 0], tw, layer);
            const ex = nz, ez = -nx;   // unit vector from p1 back to p0
            if (s === 0 && pi === 0) oS.quad([[p0[0] + nx * th, b0, p0[1] + nz * th], [p0[0] - nx * th, b0, p0[1] - nz * th], [p0[0] - nx * th, t0, p0[1] - nz * th], [p0[0] + nx * th, t0, p0[1] + nz * th]], [[0, 0], [.32, 0], [.32, t0 - b0], [0, t0 - b0]], [ex, 0, ez], tw, layer);
            if (s === m - 1 && pi === pairs.length - 1) oS.quad([[p1[0] - nx * th, b1, p1[1] - nz * th], [p1[0] + nx * th, b1, p1[1] + nz * th], [p1[0] + nx * th, t1, p1[1] + nz * th], [p1[0] - nx * th, t1, p1[1] - nz * th]], [[0, 0], [.32, 0], [.32, t1 - b1], [0, t1 - b1]], [-ex, 0, -ez], tw, layer);
          } else if (kind === 'guard_rail') { quad2(oS, p0, p1, y0 + .45, y0 + .78, acc, acc + sl, [.62, .64, .65], L.metal, .33); }
          else if (kind !== 'fence_iron' && hh >= 1.55 && h0 < .6 && !net.isCampus(ox + a[0], oz + a[1])) { quad2(oS, p0, p1, y0, y0 + hh, acc, acc + sl, [.9, .85, .78], L.wood, hh); }
          else if (kind !== 'fence_iron' && streetRail) {
            const g = new Geo().colour(0x222428, L.metal);
            for (const h of [.12, hh]) g.tube([[p0[0], y0 + h, p0[1]], [p1[0], y1 + h, p1[1]]], .024, 4);
            const bars = Math.max(1, Math.round(sl / .19));
            for (let q = 0; q < bars; q++) {
              const u = (q + .5) / bars, x = p0[0] + (p1[0] - p0[0]) * u, y = y0 + (y1 - y0) * u, z = p0[1] + (p1[1] - p0[1]) * u;
              g.box(.019, hh - .08, .019, x, y + hh / 2, z, true);
            }
            oS.stamp(g.build(), 0, 0, 0, 0, 1, 1);
          }
          else if (kind !== 'fence_iron' && hh < 1.05) {   // low rail round a planting bed: a concrete edge, black bars between two rails (OSM: fence_type bars, 0.5 m, concrete and metal)
            quad2(oS, p0, p1, y0, y0 + .15, acc, acc + sl, [1, 1, 1], L.concrete, .15); for (const h of [.2, hh - .02]) quad2(oS, p0, p1, y0 + h, y0 + h + .03, acc, acc + sl, [.05, .05, .055], L.metal, .03);
            const nb = Math.max(1, Math.round(sl / .15)); for (let q = 0; q < nb; q++) { const u = (q + .5) / nb, w = .008 / sl, at = (v: number) => [p0[0] + (p1[0] - p0[0]) * v, p0[1] + (p1[1] - p0[1]) * v]; quad2(oS, at(u - w), at(u + w), y0 + .1, y0 + hh, 0, .02, [.05, .05, .055], L.metal, hh); }
          }
          else {   // chain-link, or iron pickets (they were solid panels): one pane per bay, in the see-through mesh
            const o = oC.n; oC.quad([[p0[0], y0, p0[1]], [p1[0], y1, p1[1]], [p1[0], y1 + hh, p1[1]], [p0[0], y0 + hh, p0[1]]], [[acc, 0], [acc + sl, 0], [acc + sl, hh], [acc, hh]], [-(p1[1] - p0[1]) / sl, 0, (p1[0] - p0[0]) / sl], [1, 1, 1], kind === 'fence_iron' ? 12 : 11);
            for (let q = 0; q < 4; q++) { oC.em[(o + q) * 2] = Math.round(sl * 100); oC.em[(o + q) * 2 + 1] = Math.round(hh * 100); }
          }
          acc += sl; if (kind === 'guard_rail' || kind === 'fence' || kind === 'fence_iron') { const px = p0[0], pz = p0[1]; if (kind === 'fence_iron') oS.stamp(fenceBits.ipost, px, y0, pz, 0, hh + .05, 1); else if (kind === 'fence' && hh >= 1.05 && !(hh >= 1.55 && h0 < .6)) oS.stamp(fenceBits.post, px, y0, pz, 0, hh + .08, 1); else if (kind === 'fence') oS.stamp(hh < 1.05 ? fenceBits.ipost : fenceBits.wpost, px, y0, pz, 0, hh + (hh < 1.05 ? .05 : .1), 1); else oS.stamp(fenceBits.wpost, px, y0, pz, 0, .85, .8); }
        }
        if (cutEnd[pi] && kind === 'fence_iron') oS.stamp(fenceBits.ipost, b[0], yb - .05, b[1], 0, hh + .05, 1); else if (cutEnd[pi] && kind === 'fence') { if (hh >= 1.05 && !(hh >= 1.55 && h0 < .6)) oS.stamp(fenceBits.post, b[0], yb - .05, b[1], 0, hh + .08, 1); else oS.stamp(hh < 1.05 ? fenceBits.ipost : fenceBits.wpost, b[0], yb - .05, b[1], 0, hh + (hh < 1.05 ? .05 : .1), 1); }
        if (hh >= .9 || streetRail) segs.push(ox + a[0], oz + a[1], ox + b[0], oz + b[1]); n++; void ym;
      }
    }
    if (n % 7 === 0) await tick(); if (!t.live) return null;
    // ---------- utility poles and pylons with sagging wires
    const link = (list: { x: number; z: number; yaw: number }[], maxD: number, maxLinks: number) => {
      const L2: number[][] = [], cnt = new Array(list.length).fill(0);
      list.forEach((a, i) => { const c = list.map((b, j) => ({ j, d: j === i ? 1e9 : Math.hypot(a.x - b.x, a.z - b.z) })).filter((q) => q.d < maxD).sort((p, q) => p.d - q.d); for (const q of c) { if (cnt[i] >= maxLinks) break; if (cnt[q.j] >= maxLinks && q.j < i) continue; if (L2.some((l) => (l[0] === i && l[1] === q.j) || (l[0] === q.j && l[1] === i))) continue; L2.push([i, q.j]); cnt[i]++; cnt[q.j]++; } });
      for (const [i, j] of L2) { const a = list[i], b = list[j], yw = yawOf(b.x - a.x, b.z - a.z); if (a.yaw < 0) a.yaw = yw; if (b.yaw < 0) b.yaw = yw; }
      list.forEach((a, i) => { if (a.yaw < 0) a.yaw = hash(i, a.x) * 6.28; });
      return L2;
    };
    const wires = (list: { x: number; z: number; yaw: number }[], links: number[][], kind: string, rad: number, sagK: number, observed = false) => {
      const att = K[kind].wire!, g = new Geo(); g.colour(0x161616, L.rubber);
      for (const [i, j] of links) {
        const a = list[i], b = list[j]; if (!observed && crossesGreenStreet(a.x, a.z, b.x, b.z)) continue;
        for (const [wx, wy] of att) {
          const pa = [a.x + wx * Math.cos(a.yaw), wy, a.z - wx * Math.sin(a.yaw)], pb = [b.x + wx * Math.cos(b.yaw), wy, b.z - wx * Math.sin(b.yaw)], ya = ctx.groundAt(a.x, a.z) + wy, yb = ctx.groundAt(b.x, b.z) + wy, d = Math.hypot(pb[0] - pa[0], pb[2] - pa[2]), pts: number[][] = [];
          for (let k = 0; k <= 8; k++) { const u = k / 8; pts.push([pa[0] + (pb[0] - pa[0]) * u - ox, ya + (yb - ya) * u - 4 * sagK * d * u * (1 - u), pa[2] + (pb[2] - pa[2]) * u - oz]); }
          g.tube(pts, rad, 3);
        }
      }
      if (g.idx.length) { const w = g.build(); oT.stamp(w, 0, 0, 0, 0, 1, 1); oTL.stamp(w, 0, 0, 0, 0, 1, 1); }
    };
    for (const [x0,z0,u0,v0,can] of streetTile?.wires ?? []) {
      const [x,z]=verge(x0,z0,.2),[u,v]=verge(u0,v0,.2);
      const yaw = yawOf(u-x,v-z);
      put(can ? 'pole_can' : 'pole',x,z,yaw);
      put('pole',u,v,yaw);
      wires([{x,z,yaw},{x:u,z:v,yaw}],[[0,1]],'pole',.016,.031,true);
    }
    { const lk = link(poles, 75, 2); poles.forEach((p) => put(p.can ? 'pole_can' : 'pole', p.x, p.z, p.yaw)); wires(poles, lk, 'pole', .014, .025); }
    { const lk = link(pylons, 520, 2); pylons.forEach((p) => put('pylon', p.x, p.z, p.yaw)); wires(pylons, lk, 'pylon', .05, .02); }
    await tick(); if (!t.live) return null;
    // ---------- meshes
    if (circles.length) ctx.solids.addCircles(t.key, 'props', circles); if (segs.length) ctx.solids.addSegments(t.key, 'props', segs);
    const mk = (o: Out, mat: THREE.Material, cast: boolean) => { const g = o.geometry(); if (!g) return null; staticGeometry(g); const m = new THREE.Mesh(g, mat); m.position.set(ox, 0, oz); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); ctx.scene.add(m); return m; };
    let fxm: THREE.Mesh | null = null;
    if (fx.n) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(fx.pos, 3)); g.setAttribute('aQ', new THREE.Float32BufferAttribute(fx.q, 2)); g.setAttribute('aA', new THREE.Float32BufferAttribute(fx.a, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(fx.k, 3)); g.setAttribute('aE', new THREE.Float32BufferAttribute(fx.e, 2)); g.setIndex(fx.n < 65535 ? new THREE.Uint16BufferAttribute(fx.idx, 1) : new THREE.Uint32BufferAttribute(fx.idx, 1));
      g.computeBoundingSphere(); g.boundingSphere!.radius += 16; staticGeometry(g); fxm = new THREE.Mesh(g, mats.fx); fxm.position.set(ox, 0, oz); fxm.matrixAutoUpdate = false; fxm.updateMatrix(); fxm.renderOrder = 5; ctx.scene.add(fxm);
    }
    const clear = mk(oC, mats.clear, false); if (clear) clear.renderOrder = 4;
    stats.lamps += lamps.length / 4;
    return { clear, tall: mk(oT, mats.props, true), tallLo: mk(oTL, mats.props, false), small: mk(oS, mats.props, true), signs: mk(oG, mats.signs, true), fx: fxm, lamps: new Float32Array(lamps), names, x0: ox, z0: oz } as Rec;
  }

  const drop = (r: Rec) => { for (const m of [r.tall, r.tallLo, r.small, r.signs, r.clear, r.fx]) if (m) { ctx.scene.remove(m); m.geometry.dispose(); } for (const nm of r.names) atlas.release(nm); stats.lamps -= r.lamps.length / 4; };
  // ---------- per-frame: distance culling, lamp buffer, signal phases
  const near = Array.from({ length: NLAMP }, () => ({ d: 1e9, x: 0, y: 0, z: 0, w: 0, f: 1 })); let lampT = -1, sigT = 0; const lastP = new THREE.Vector3(1e9, 0, 1e9);
  const on = () => smooth(.08, .4, ctx.uniforms.uNight.value);
  return {
    name: 'props',
    async init() {
      net = await loadNet(); onRoad=roadTest(net); (window as any).PROPS.wayAt = net.wayAt; atlas = createAtlas(8); K = buildKinds(); mats = await createMaterials(ctx, atlas.tex, sigTex); mats.signs.alphaTest = .4;
      const geometry = new Out();
      const g = new Geo().colour(0x24262a, L.metal).quad([[0, 0, 0], [0, 0, 1], [1, 0, 1], [1, 0, 0]], [[0, 0], [0, 1], [1, 1], [1, 0]]);
      geometry.stamp(g.build(), 0, 0, 0, 0, 1, 1);
      standIn = new THREE.Mesh(geometry.geometry()!, mats.props);
      standIn.name = 'street props stand-in'; standIn.receiveShadow = true; standIn.visible = false;
      ctx.scene.add(standIn);
      standClear = new THREE.Mesh(standIn.geometry, mats.clear); standClear.name = 'street glass stand-in'; standClear.receiveShadow = true; standClear.visible = false; ctx.scene.add(standClear);
    },
    async onTile(t: TileData) {
      const names: string[] = [];
      let r: Rec | null = null;
      try { r = await build(t, names); }
      finally { if (!r) for (const name of names) atlas.release(name); }
      if (!r) return;
      if (!t.live) { drop(r); return; }
      recs.set(t.key, r);
    },
    offTile(t: TileData) { const r = recs.get(t.key); if (r) { drop(r); recs.delete(t.key); } },
    update() {
      const p = ctx.player.pos, now = ctx.time, o = on(), night = ctx.uniforms.uNight.value; mats.shared.uEye.value = ((ctx.env as { exposure?: number }).exposure ?? 1) / (1 + 1.2 * ctx.env.wet * night); // a wet road at night mirrors the signals: there the lamp may be stronger
      for (const r of recs.values()) {
        const dx = Math.max(r.x0 - p.x, 0, p.x - r.x0 - 256), dz = Math.max(r.z0 - p.z, 0, p.z - r.z0 - 256), d = Math.hypot(dx, dz);
        // tall things switch to a coarse model beyond about 100 m of their tile; small things and signs fade out sooner
        const hi = d < 100; if (r.tall) { r.tall.visible = hi; r.tall.castShadow = d < 80; } if (r.tallLo) r.tallLo.visible = !hi;
        if (r.small) { r.small.visible = d < 130; r.small.castShadow = d < 60; } if (r.clear) r.clear.visible = d < 90; if (r.signs) { r.signs.visible = d < 140; r.signs.castShadow = false; } if (r.fx) r.fx.visible = night > .02;
      }
      atlas.flush(now);
      // nearest lamps feed the light buffer (positions every 0.25 s, strength every frame so dusk fades in)
      if (now - lampT > .25 || p.distanceToSquared(lastP) > 9) {
        lampT = now; lastP.copy(p); for (const q of near) q.d = 1e9;
        for (const r of recs.values()) {
          if (Math.abs(r.x0 + 128 - p.x) > 230 || Math.abs(r.z0 + 128 - p.z) > 230) continue;
          for (let i = 0; i < r.lamps.length; i += 4) {
            const dx = r.lamps[i] - p.x, dz = r.lamps[i + 2] - p.z, d = dx * dx + dz * dz; if (d > 3600) continue;
            let k = 0; for (let j = 1; j < NLAMP; j++) if (near[j].d > near[k].d) k = j; if (d < near[k].d) { const q = near[k]; q.d = d; q.x = r.lamps[i]; q.y = r.lamps[i + 1]; q.z = r.lamps[i + 2]; q.w = r.lamps[i + 3]; }
          }
        }
        // when the buffer is full, lamps near its edge fade out, so one that swaps in or out as the rider moves does so at zero strength
        let full = true, dm = 0; for (const q of near) { if (q.d > 1e8) full = false; else dm = Math.max(dm, q.d); }
        const dmax = full ? Math.sqrt(dm) : 1e9; for (const q of near) { const d = Math.sqrt(q.d); q.f = full ? 1 - smooth(dmax * .72, dmax, d) : 1; }
      }
      for (let i = 0; i < NLAMP; i++) { const q = near[i]; lampUniforms.uLamps.value[i].set(q.x, q.y, q.z, q.d < 1e8 ? q.w * o * q.f : 0); }
      // traffic signal phases for junctions near the rider; texture rewritten only when a state changes
      if (now - sigT > .1) {
        sigT = now; let dirty = false;
        for (const s of sigNodes.values()) {
          const [a, b] = phases(now + s.off); if (a === s.a && b === s.b) continue;
          for (let c = 0; c < 3; c++) { sigData[s.idx * 6 + c] = a === c ? 255 : 0; sigData[s.idx * 6 + 3 + c] = b === c ? 255 : 0; }
          s.a = a; s.b = b; dirty = true; ctx.emit('signal', { node: s.node, x: s.x, z: s.z, a, b });
        }
        if (dirty) sigTex.needsUpdate = true;
      }
    },
    dispose() {
      for (const r of recs.values()) drop(r); recs.clear();
      if (standIn) { ctx.scene.remove(standIn); standIn.geometry.dispose(); } if (standClear) ctx.scene.remove(standClear);
    },
  };
}
void ROAD; void lin; void (null as unknown as Tpl);
