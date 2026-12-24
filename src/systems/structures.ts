import { staticGeometry } from '../core/world_static';
import { setWalls, wallFaces } from './structures_grass';
import { meetShore, meetBorder, borderLip, groundOrder } from './structures_shore';
import { groundJoints } from './structures_joints';
import { wayDetails, wayMeshes } from './structures_ways';
import { landDetail } from './land_detail';
import { prepare, type Prepared, type GroundJob } from './structures_prepare';
import { crossing, edge, portal } from './structures_detail';
import { approaches, fences, panels } from './structures_map';
import { Floor, banks } from './structures_ground';
import * as THREE from 'three';
import type { Ctx, System, TileData } from '../core/types';
import { DeckRide, Heights, extendDeckEnds, loadStructures, type Cut, type Data, type Line, type Rail } from './structures_data';
import { MeshAcc, box, joins, sweep, tan, type P2 } from './structures_geo';
import { heroCovers, heroReady } from './landmarks_hero';
import { apart, CAP, FACE, MIN_STEP, SPLIT, edgeOf } from './structures_split';

/**
 * Bridges, railway and underpasses.
 *  - Track: ballast bed with embankment shoulders, rails, instanced sleepers, level-crossing panels.
 *  - Rail viaducts: plate girders. Road and path bridges have closed slabs, railings and end supports.
 *  - Underpasses: the terrain is one height field built from a blurred DEM, so roads under a deck would ride over a hump.
 *    Heights.fix() puts them back to lidar bare earth (heights.at, the baked ground meshes), retaining walls fill the step.
 *  - Decks that people ride on answer ctx.groundAt when the rider is at deck height (wrapper installed in init).
 * Positions: OSM. Heights: 3DEP lidar (pipeline/structures.py).
 */
const SLEEPER_GAP = .5, GAUGE = 1.435;
type Run = [idx: number, i0: number, i1: number];
interface Bucket { rails: Run[]; decks: Run[]; cuts: Run[]; walls: Run[]; culverts: number[] }
const MATS = ['lamp', 'stone', 'ballast', 'slope', 'concrete', 'pier', 'steel', 'rail', 'asphalt', 'marks', 'sleeper'] as const;
type MatName = (typeof MATS)[number];

export function createStructures(ctx: Ctx): System {
  const land = landDetail(ctx), joints=groundJoints(ctx.scene);
  const BASE = new URL('data/', document.baseURI).href, TEX = new URL('tex/', document.baseURI).href, T = ctx.index.tile;
  let D: Data, H: Heights, orig: (x: number, z: number) => number, raw: (x: number, z: number) => number; const mats = {} as Record<MatName, THREE.MeshStandardMaterial>;
  const buckets = new Map<string, Bucket>(), built = new Map<string, THREE.Object3D[]>(), pending = new Map<TileData,Prepared>(), done = new WeakSet<THREE.BufferAttribute>(), wallSegs = new Map<string, number[]>();
  const floors = new Map<string, Floor>();
  /** Solids are flat (no height). Walls under a deck cross the path of a rider on that deck, so they are switched off while the rider is on a deck. */
  let ride: DeckRide;
  let solidsOff = false, lower = false;
  const deckSides = new Map<string, [number[],number[]]>(), signs = new Map<string, number[][]>();
  const panelEnds = new Map<string,number>();
  const panelKey = (r: Rail,i:number) => r.x[i]+'_'+r.z[i];
  const portals = new Map<number, Cut>();
  const sleeperGeo = new THREE.BoxGeometry(2.6, .2, .26), sleeperTint = new THREE.Color();
  const tk = (x: number, z: number) => Math.floor(x / T) + '_' + Math.floor(z / T), bk = (k: string) => { let b = buckets.get(k); if (!b) buckets.set(k, (b = { rails: [], decks: [], cuts: [], walls: [], culverts: [] })); return b; };
  /** split a polyline into runs of consecutive samples whose segment midpoints fall in one tile */
  function bucketLine(L: Line, idx: number, name: 'rails' | 'decks' | 'cuts' | 'walls') {
    let cur = '', start = 0;
    for (let i = 0; i < L.x.length - 1; i++) {
      // Assign a span crossing the city boundary to its last loadable tile.
      const x=(L.x[i]+L.x[i+1])/2, z=(L.z[i]+L.z[i+1])/2;
      const k = name==='decks' ? tk(Math.max(ctx.index.x0*T,Math.min(ctx.index.x1*T-1,x)), Math.max(ctx.index.z0*T,Math.min(ctx.index.z1*T-1,z))) : tk(x,z);
      if (k !== cur) { if (cur) bk(cur)[name].push([idx, start, i]); cur = k; start = i; }
    }
    if (cur) bk(cur)[name].push([idx, start, L.x.length - 1]);
  }
  function material(name: MatName, c?: string, k?: { rough?: number; metal?: number; color?: number }) {
    const m = new THREE.MeshStandardMaterial({ color: k?.color ?? 0xffffff, roughness: k?.rough ?? .9, metalness: k?.metal ?? 0, vertexColors: true, side: THREE.DoubleSide });
    if (c) {
      const ld = new THREE.TextureLoader(), get = (f: string, srgb: boolean) => { const t = ld.load(TEX + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
      m.map = get(`${c}_c.webp`, true); m.normalMap = get(`${c}_n.webp`, false); const a = get(`${c}_a.webp`, false); m.aoMap = a; m.roughnessMap = a; if (k?.metal) m.metalnessMap = a; m.roughness = 1; m.normalScale.set(1, 1);
    }
    return m;
  }

  const baseAt = (x: number,z: number) => H.fix(x,z,raw(x,z));
  // ------------------------------------------------------------------ track
  /** Cross-section of a track bed at sample i: ballast top and shoulders, plus an embankment slope on each side down into the terrain. */
  function bedProfile(L: Line, i: number, y: number): { top: P2[]; l: P2[]; r: P2[] } {
    const t = tan(L, i), nx = -t[1], nz = t[0], side = (sg: number) => {
      let drop = 1; for (let it = 0; it < 3; it++) { const u = 2.1 + 1.75 * drop; drop = Math.min(7, Math.max(.3, y - ctx.heights.at(L.x[i] + nx * u * sg, L.z[i] + nz * u * sg) + .3)); }   // ends 0.3 m inside the ground so no gap shows
      return [2.1 + 1.75 * drop, y - drop] as [number, number];
    }, a = side(-1), b = side(1);
    return { top: [[-2.1, y - .12, .85, .85, .82], [-1.8, y, 1, 1, 1], [1.8, y, 1, 1, 1], [2.1, y - .12, .85, .85, .82]], l: [[-a[0], a[1], .8, .78, .6], [-2.1, y - .12, 1, .98, .9]], r: [[2.1, y - .12, 1, .98, .9], [b[0], b[1], .8, .78, .6]] };
  }
  function buildTrack(tile: TileData, runs: Run[], out: Record<MatName, MeshAcc>, objs: THREE.Object3D[]) {
    const sl: number[] = [];   // sleeper x, y, z, yaw
    for (const [wi, i0, i1] of runs) {
      const r = D.rails[wi] as Rail, ye = new Float32Array(r.x.length);
      for (let i = i0; i <= i1; i++) ye[i] = r.f[i] === 2 ? baseAt(r.x[i],r.z[i]) - .212 : r.f[i] === 1 ? r.y[i] : Math.max(r.y[i], baseAt(r.x[i],r.z[i]) + .06);   // never buried by the blurred terrain
      const L: Line = r;
      for (let i = i0; i < i1; i++) {
        const br = r.f[i] === 1 && r.f[i + 1] === 1, xing = r.f[i] === 2 || r.f[i + 1] === 2;
        if (br) sweep(out.ballast, L, i, i + 1, (j) => [[-2.85, ye[j], 1, 1, 1], [2.85, ye[j], 1, 1, 1]], 2);
        else if (xing) {
          // Recessed timber panels. Keep the flangeways and both running faces exposed.
          for (const [lo,hi,n] of [[-2.45,-.805,6],[-.66,.66,5],[.805,2.45,6]]) {
            const w=(hi-lo)/n;
            for (let k=0;k<n;k++) {
              const a=lo+k*w+.004, b=a+w-.008;
              sweep(out.sleeper,L,i,i+1,j=>[[a,ye[j]+.06],[a,ye[j]+.219],[b,ye[j]+.219],[b,ye[j]+.06]],1,[.31,.22,.15],true,
                [i===0 ? panelEnds.get(panelKey(r,i))===1 : r.f[i-1]!==2 && r.f[i]!==2, i+2===r.x.length ? panelEnds.get(panelKey(r,i+1))===1 : r.f[i+1]!==2 && r.f[i+2]!==2]);
            }
          }
        }
        else {
          const pf = [] as ReturnType<typeof bedProfile>[]; for (const j of [i, i + 1]) pf[j - i] = bedProfile(L, j, ye[j]);
          sweep(out.ballast, L, i, i + 1, (j) => pf[j - i].top, 2.4);
          // The grass shoulder is separate from the terrain. At a bridge head
          // its wide toe can sweep through a wall despite the terrain split.
          for (const side of ['l','r'] as const) {
            const near = [i,i+1].some(j=>{
              const profile=pf[j-i][side];
              for (let k=0;k<=6;k++) {
                const [x,z]=edge(L,j,profile[0][0]+(profile[1][0]-profile[0][0])*k/6);
                if (H.cutCover(x,z)>.01) return true;
              }
              return false;
            });
            if (!near) sweep(out.slope,L,i,i+1,j=>pf[j-i][side],3);
          }
        }
        // rails: simplified I section, swept; heads polished, the rest rusty
        const yb = (j: number) => ye[j] + .055;
        for (const sg of [-1, 1]) sweep(out.rail, L, i, i + 1, (j) => {
          const c = sg * (GAUGE / 2 + .04), y = yb(j), rs = [.66, .58, .52] as const, hd = [.95, .93, .9] as const;
          const q = (u: number, h: number, v: readonly number[]): P2 => [c + u, y + h, v[0], v[1], v[2]];
          return [q(-.075, 0, rs), q(-.075, .025, rs), q(-.015, .045, rs), q(-.015, .115, rs), q(-.04, .13, rs), q(-.04, .17, hd), q(.04, .17, hd), q(.04, .13, rs), q(.015, .115, rs), q(.015, .045, rs), q(.075, .025, rs), q(.075, 0, rs)];
        }, 1.2, [1, 1, 1], true);
        if (!xing) {
          const a = L.s[i], b = L.s[i + 1], t = tan(L, i); let s = Math.ceil(a / SLEEPER_GAP) * SLEEPER_GAP;
          for (; s < b; s += SLEEPER_GAP) { const u = (s - a) / (b - a || 1); sl.push(L.x[i] + (L.x[i + 1] - L.x[i]) * u, ye[i] + (ye[i + 1] - ye[i]) * u - .045, L.z[i] + (L.z[i + 1] - L.z[i]) * u, Math.atan2(-t[0], -t[1])); }
        }
      }
    }
    if (sl.length) {
      const n = sl.length / 4, im = new THREE.InstancedMesh(sleeperGeo, mats.sleeper, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
      let seed = tile.tx * 7919 + tile.tz * 104729 + 17; const rnd = () => ((seed = (seed * 1664525 + 1013904223) | 0), (seed >>> 8) / 16777216);
      for (let i = 0; i < n; i++) {
        e.set(0, sl[i * 4 + 3], 0); q.setFromEuler(e); p.set(sl[i * 4], sl[i * 4 + 1], sl[i * 4 + 2]); m.compose(p, q, one); im.setMatrixAt(i, m);
        const conc = rnd() < .3, v = .75 + rnd() * .5; sleeperTint.setRGB(conc ? .5 * v : .22 * v, conc ? .47 * v : .16 * v, conc ? .43 * v : .11 * v); im.setColorAt(i, sleeperTint);
      }
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); im.receiveShadow = true; ctx.scene.add(im); objs.push(im);
    }
  }

  // ------------------------------------------------------------------ decks
  const FOOT = new Set(['footway', 'path', 'cycleway', 'pedestrian']);
  function buildDecks(runs: Run[], out: Record<MatName, MeshAcc>, sides: [number[],number[]], ends: number[]) {
    for (const [di,i0,i1] of runs) {
      const d = D.decks[di], h = d.w/2, y = d.y, n = d.x.length-1;
      if (d.rail) {
        const cut=portals.get(d.id);
        const depth=cut?.hw==='path' ? Math.min(1.25,Math.max(.4,cut.deck-Math.min(...cut.y)-2.15)) : 1.25;
        sweep(out.steel,d,i0,i1,j=>[[-3.3,y[j]-depth],[-3.3,y[j]+.55],[-2.85,y[j]+.55],[-2.85,y[j]-.02],[2.85,y[j]-.02],[2.85,y[j]+.55],[3.3,y[j]+.55],[3.3,y[j]-depth]],1.6,[.61,.64,.66],true);
        for (const sg of [-1,1]) {
          const a=sg*3.31;
          for (const v of [-depth+.06,.49]) sweep(out.steel,d,i0,i1,j=>[[a-.12,y[j]+v-.05],[a-.12,y[j]+v+.05],[a+.12,y[j]+v+.05],[a+.12,y[j]+v-.05]],1,[.41,.44,.46],true);
          for (let i=i0;i<i1;i++) {
            const [dx,dz]=tan(d,i), [x,z]=edge(d,i,a);
            box(out.steel,x,y[i]+(.55-depth)/2,z,dx,dz,.11,.2,depth+.4,1,[.47,.49,.51]);
          }
        }
        const c=portals.get(d.id);
        if (c && !i0) portal(out,c,d);
      } else {
        const foot=FOOT.has(d.hw), depth=foot?.35:.85, half=h+.16;
        const top=d.boardwalk?out.sleeper:foot?out.concrete:out.asphalt;
        sweep(top,d,i0,i1,j=>[[-half,y[j]],[half,y[j]]],3,d.boardwalk?[.42,.29,.19]:[.9,.9,.9]);
        sweep(out.concrete,d,i0,i1,j=>[[half,y[j]],[half,y[j]-depth],[-half,y[j]-depth],[-half,y[j]]],2.6,[.85,.86,.84],false,[i0===0,i1===n]);
        const a=Math.max(1,i0), b=Math.min(n-1,i1);
        if (i0<i1) {
          for (const sg of [-1,1]) {
            const u=sg*h, curb=foot?.09:.22;
            const interior=(j:number)=>{
              if (j<0 || j>=n) return true;
              // Open a side entrance only at a mapped junction on the landing.
              if (H.openSide(d,j,sg)) return true;
              const [x,z]=edge(d,j,u), [X,Z]=edge(d,j+1,u);
              return H.joined(d,(x+X)/2,(z+Z)/2,(y[j]+y[j+1])/2);
            };
            // Protect the approach slab as well, even when the tile boundary
            // leaves only that one segment in this bucket.
            for (let i=i0;i<i1;i++) {
              if (interior(i)) continue;
              const start=interior(i-1), end=interior(i+1);
              const rail=(v:number,w:number,hh:number,concrete=false) =>
                sweep(concrete?out.concrete:out.steel,d,i,i+1,j=>[[u-w,y[j]+v],[u-w,y[j]+v+hh],[u+w,y[j]+v+hh],[u+w,y[j]+v]],2,
                  concrete?[.86,.86,.83]:[.47,.53,.52],true,[start,end]);
              rail(-.02,.145,curb+.02,true);
              for (const v of [.59,1.12]) rail(v,.038,.065);
              const [x,z]=edge(d,i,u), [X,Z]=edge(d,i+1,u), [dx,dz]=tan(d,i);
              sides[d.lower?1:0].push(x,z,X,Z);
              // A rider on the bank and the chase camera also see the
              // slab edge and abutment. Keep the full lower passage open.
              const mx=(x+X)/2,mz=(z+Z)/2;
              if (!H.cutCover(mx,mz) && !H.cutCover(x,z) && !H.cutCover(X,Z) &&
                  (y[i]+y[i+1])/2-depth-baseAt(mx,mz)<1.85) ends.push(x,z,X,Z);
              const count=Math.max(1,Math.ceil((d.s[i+1]-d.s[i])/2.4));
              for (let k=0;k<count+(end?1:0);k++) {
                const f=k/count;
                box(out.steel,x+(X-x)*f,y[i]+(y[i+1]-y[i])*f+.58+curb/2,z+(Z-z)*f,dx,dz,.09,.1,1.18-curb,1,[.5,.53,.53]);
              }
            }
            if (!foot && a<b && !d.restricted) {
              const g=sg*h*.6;
              sweep(out.steel,d,a,b,j=>[[g-.2,y[j]-depth-.75],[g-.2,y[j]-depth+.02],[g+.2,y[j]-depth+.02],[g+.2,y[j]-depth-.75]],1.6,[.54,.56,.57],true,[a===1,b===n-1]);
              if (!d.ow && d.w>6) sweep(out.marks,d,a,b,j=>[[sg*.15-.05,y[j]+.012,.92,.68,.1],[sg*.15+.05,y[j]+.012,.92,.68,.1]],3);
            }
          }
          for (let i=a;i<b;i++) {
            const [dx,dz]=tan(d,i);
            if (d.boardwalk) for (let s=Math.ceil(d.s[i]/.25)*.25;s<d.s[i+1];s+=.25) {
              const f=(s-d.s[i])/(d.s[i+1]-d.s[i]);
              box(out.marks,d.x[i]+(d.x[i+1]-d.x[i])*f,y[i]+(y[i+1]-y[i])*f,d.z[i]+(d.z[i+1]-d.z[i])*f,dx,dz,.012,d.w-.31,.01,1,[.095,.064,.043]);
            }
          }
        }
      }
      // Bearings and short end walls in place of guessed piers through waterways.
      for (const j of [d.rail?0:1,d.rail?n:n-1]) {
        if (j<i0 || j>i1 || (j===i1 && j!==n)) continue;
        const [dx,dz]=tan(d,j), x=d.x[j], z=d.z[j], dir=j>n/2?1:-1;
        if (!d.rail) box(out.marks,x,y[j]-.008,z,dx,dz,.055,d.w-.32,.025,1,[.11,.105,.095]);
        const cap=y[j]-(d.rail?1.24:FOOT.has(d.hw)?.34:.84);
        const g=baseAt(x,z);
        if (H.cutCover(x,z)>.5 || H.water(x,z)?.d===0) continue;
        const bottom=Math.min(g-.36,cap-.7);
        box(out.pier,x+dir*.32,(cap+bottom)/2,z+dir*.32,dx,dz,.72,d.w,cap-bottom,2.5,[.76,.76,.73]);
      }
    }
  }

  // ------------------------------------------------------------------ underpass walls
  /** One wall line of a cut, sampled every metre or less: face position, direction away from the road, road level, coping level, the step the ground makes there. */
  interface WallLine { x: Float32Array; z: Float32Array; ox: Float32Array; oz: Float32Array; s: Float32Array; bot: Float32Array; top: Float32Array; step: Float32Array; seg: Int32Array; skip: Uint8Array }
  const wallLines = new Map<number, WallLine>(), walled = () => (walledCuts ??= D.cuts.filter((c) => !c.sl)); let walledCuts: Cut[] | null = null;
  function wallLine(ci: number, sg: 1 | -1): WallLine {
    const k = ci * 2 + (sg > 0 ? 1 : 0); let w = wallLines.get(k); if (w) return w;
    const c = D.cuts[ci];
    const pad=Math.max(c.l,c.r)+3;
    const x0=Math.min(...c.x)-pad, z0=Math.min(...c.z)-pad, x1=Math.max(...c.x)+pad, z1=Math.max(...c.z)+pad;
    const neighbours=walled().filter(p=>{
      if(p===c) return false;
      const d=Math.max(p.l,p.r)+3;
      return p.x.some((x,i)=>x>=x0-d && x<=x1+d && p.z[i]>=z0-d && p.z[i]<=z1+d);
    });
    const e = (sg > 0 ? c.l : c.r), pts: number[][] = [], n = c.x.length;
    for (let i = 0; i < n - 1; i++) {
      const t0 = tan(c, i), t1 = tan(c, i + 1), m = Math.max(1, Math.ceil((c.s[i + 1] - c.s[i]) / .75));
      for (let q = 0; q < m + (i === n - 2 ? 1 : 0); q++) {
        const u = q / m, off = (o: number) => [(c.x[i] - t0[1] * o * sg) * (1 - u) + (c.x[i + 1] - t1[1] * o * sg) * u, (c.z[i] + t0[0] * o * sg) * (1 - u) + (c.z[i + 1] + t1[0] * o * sg) * u];
        const o0 = off(e + SPLIT), o1 = off(e + SPLIT + 1), l1 = Math.hypot(o1[0] - o0[0], o1[1] - o0[1]) || 1, ux = (o1[0] - o0[0]) / l1, uz = (o1[1] - o0[1]) / l1; for (let k = 0; k < 4; k++) { const f = edgeOf(c, o0[0], o0[1]); if (f !== f || Math.abs(f) > 1) break; o0[0] -= ux * f; o0[1] -= uz * f; }   // on a bend: out to the true edge
        const to = (o: number) => [o0[0] + ux * o, o0[1] + uz * o], f = to(FACE - SPLIT), a = o0, b = to(FACE + CAP + .05 - SPLIT);
        let skip = 0, inside = false; const both = new Map<Cut, number>([[c, 1]]); for (const p of neighbours) { const v = edgeOf(p, a[0], a[1]); if (!(v < .2)) continue; if (v <= -.2) { inside = true; continue; } const same = edgeOf(p, b[0], b[1]) > v; both.set(p, same ? 1 : -1); if (same && (v < -.01 || (v <= .01 && D.cuts.indexOf(p) < ci))) skip = 1; }   // a second cut with its edge on the same line
        const sides = (v: number) => new Map([...both].map(([p, q]) => [p, q * v] as [Cut, number])); H.bias = sides(-.2); const lo = H.fix(a[0], a[1], raw(a[0], a[1])); H.bias = sides(.2); const h0 = H.fix(a[0], a[1], raw(a[0], a[1])), h1 = H.fix(b[0], b[1], raw(b[0], b[1])); H.bias = null;
        pts.push([f[0], f[1], ux, uz, (lo + h0) / 2 + (lo - h0) / 2 * apart(h0 - lo), Math.max(h0, h1) + ctx.index.kerb + .05, h0 - lo, Math.min(i, n - 2), skip || (inside && h0 - lo < .2) ? 1 : 0]);
      }
    }
    // the coping runs smoothly over the lumps of the bank: running maximum over 2 m each way, then the mean of that, so it is never under the ground
    const N = pts.length, mx = pts.map((_, i) => { let m = -1e9; for (let j = Math.max(0, i - 3); j <= Math.min(N - 1, i + 3); j++) m = Math.max(m, pts[j][5]); return m; });
    const col = (q: number) => Float32Array.from(pts, (p) => p[q]), s = new Float32Array(N); for (let i = 1; i < N; i++) s[i] = s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    w = { x: col(0), z: col(1), ox: col(2), oz: col(3), s, bot: col(4), top: Float32Array.from(mx, (_, i) => { let m = 0, q = 0; for (let j = Math.max(0, i - 3); j <= Math.min(N - 1, i + 3); j++) { m += mx[j]; q++; } return m / q; }), step: col(6), seg: Int32Array.from(pts, (p) => p[7]), skip: Uint8Array.from(pts, (p) => p[8]) };
    // where a railway runs over the wall line the coping stays below the ballast
    const left=Math.min(...w.x)-5, right=Math.max(...w.x)+5, north=Math.min(...w.z)-5, south=Math.max(...w.z)+5;
    for (const L of D.rails) for (let j = 0; j < L.x.length - 1; j++) { const ax = L.x[j], az = L.z[j];
      if (ax<left || ax>right || az<north || az>south) continue;
      const ex = L.x[j + 1] - ax, ez = L.z[j + 1] - az, l2 = ex * ex + ez * ez || 1e-9; for (let i = 0; i < N; i++) { if (Math.abs(w.x[i] - ax) > 40 || Math.abs(w.z[i] - az) > 40) continue; const u = ((w.x[i] - ax) * ex + (w.z[i] - az) * ez) / l2; if (u < 0 || u > 1) continue; if (Math.hypot(w.x[i] - ax - ex * u, w.z[i] - az - ez * u) < 3.6) w.top[i] = Math.max(w.bot[i] + .1, Math.min(w.top[i], L.y[j] + (L.y[j + 1] - L.y[j]) * u - .5)); } }
    wallLines.set(k, w); return w;
  }
  /** Cast concrete retaining walls with a coping, exactly on the line where the ground mesh is cut open (splitGround). Texture runs in metres along the wall and up it. */
  function buildCuts(runs: Run[], out: Record<MatName, MeshAcc>, solid: number[]) {
    const K = 2.5, COPE = .24, LIP = .06;
    for (const [ci, i0, i1] of runs) {
      const c = D.cuts[ci] as Cut; if (c.sl) continue; const g: [number, number, number] = c.rail ? [.85, .85, .83] : [.95, .95, .92];
      for (const sg of [1, -1] as const) {
        const w = wallLine(ci, sg), N = w.x.length, wall = (i: number) => i >= 0 && i < N && w.step[i] >= MIN_STEP, need = (i: number) => i >= 0 && i < N - 1 && !(w.skip[i] && w.skip[i + 1]) && (wall(i) || wall(i + 1));
        // Use a quiet aggregate texture with continuous, non-periodic variation along each face.
        const phase = ci*13.2 + sg*4;
        const u = (i:number) => w.s[i]/K + .28*Math.sin(w.s[i]*.53+phase);
        const prof = (i: number) => {
          const b = w.bot[i]-.25, t = Math.max(b+.3,w.top[i]), m = t-COPE, s = w.s[i];
          const tone = .95 + .13*Math.sin(s*.27+phase) + .08*Math.cos(s*.69-phase) + .04*Math.sin(s*2.11);
          return [[0,b,.59*tone],[0,m,1.06*tone],[-LIP,m,.68],[-LIP,t,1.22],[CAP,t,1.26],[CAP,b,.8],[0,b,.59*tone]];
        };
        const at = (i: number, p: number[]) => [w.x[i] + w.ox[i] * p[0], p[1], w.z[i] + w.oz[i] * p[0]], c3 = (v: number) => [g[0] * v, g[1] * v, g[2] * v];
        for (let i = 0; i < N - 1; i++) {
          if (!need(i) || w.seg[i]<i0 || w.seg[i]>=i1) continue; const A = prof(i), B = prof(i + 1);
          for (let j = 0; j < A.length - 1; j++) {
            const [p, q] = sg > 0 ? [i, i + 1] : [i + 1, i], P = sg > 0 ? A : B, Q = sg > 0 ? B : A, vv = (o: number[]) => (j === 1 || j === 3 || j===5 ? o[0] : o[1]) / K;   // level faces: across the wall, upright faces: height
            out.pier.quad(at(p, P[j]), at(p, P[j + 1]), at(q, Q[j + 1]), at(q, Q[j]), [u(p), vv(P[j]), u(p), vv(P[j + 1]), u(q), vv(Q[j + 1]), u(q), vv(Q[j])], [...c3(P[j][2]), ...c3(P[j + 1][2]), ...c3(Q[j + 1][2]), ...c3(Q[j][2])]);
          }
          for (const j of [i,i+1]) if (!need(j===i?i-1:i+1)) {
            const section=prof(j).slice(0,-1);
            out.pier.cap(section.map(p=>at(j,p)),section,K,g,(j===i)===(sg<0));
          }
          if (c.rail) {
            const dx=w.oz[i], dz=-w.ox[i];
            // Recessed drain with steel bars, above pavement and below coping.
            if (Math.floor(w.s[i]/6)!==Math.floor(w.s[i+1]/6) && w.step[i]>.8) {
              const [x,y,z]=at(i,[-.025,w.bot[i]+.26]);
              box(out.marks,x,y,z,dx,dz,.46,.06,.16,1,[.046,.045,.04]);
              // Unequal mineral trails below the sill, tapering to the pavement.
              const wet = (a:number,b:number) => [x+a*dx+w.ox[i]*.016,y-b,z+a*dz+w.oz[i]*.016];
              for (let r=-1;r<=1;r++) {
                const seed = Math.sin(phase+i*3.75+r*5.21), a=.14*r+.03*seed, b=.3+.11*seed;
                out.marks.quad(wet(a-.052,.07),wet(a+.052,.07),wet(a+.024,b),wet(a-.013,b),
                  [0,0,1,0,1,1,0,1],[.065,.06,.052,.087,.081,.07,.18,.168,.15,.145,.13,.109]);
              }
              for (let r=-2;r<=2;r++) box(out.steel,x+r*.08*dx-w.ox[i]*.04,y,z+r*.08*dz-w.oz[i]*.04,dx,dz,.022,.023,.17,1,[.38,.37,.34]);
            }
            // Interrupt the handrail at the girder and at all mapped wall openings.
            const clear=(j:number)=>Math.abs(c.s[w.seg[j]]-(c.s0+c.s1)/2)>6 && w.step[j]>.62;
            if (clear(i) && clear(i+1)) {
              const post=(j:number)=> {
                const [x,y,z]=at(j,[.17,w.top[j]+.5]);
                box(out.steel,x,y,z,dx,dz,.075,.08,1.06,1,[.34,.41,.42]);
              };
              const start=!need(i-1)||!clear(i-1), end=!need(i+1)||!clear(i+2);
              if (start || i%3===0) post(i);
              if (end) post(i+1);
              for (const h of [.53,1.04]) {
                const section=(j:number)=>[[.13,w.top[j]+h-.03],[.13,w.top[j]+h+.03],[.21,w.top[j]+h+.03],[.21,w.top[j]+h-.03]];
                const A=section(i),B=section(i+1), tint=[.43,.48,.49];
                for (let j=0;j<4;j++) {
                  const q=(j+1)%4;
                  out.steel.quad(at(i,A[j]),at(i,A[q]),at(i+1,B[q]),at(i+1,B[j]),[0,0,0,.06,.75,.06,.75,0],tint);
                }
                if (start) out.steel.cap(A.map(p=>at(i,p)),A,1,tint,false);
                if (end) out.steel.cap(B.map(p=>at(i+1,p)),B,1,tint,true);
              }
            }
          }
          if (Math.max(w.step[i], w.step[i + 1]) > .8) solid.push(w.x[i] - w.ox[i] * .1, w.z[i] - w.oz[i] * .1, w.x[i + 1] - w.ox[i + 1] * .1, w.z[i + 1] - w.oz[i + 1] * .1);
        }
      }
    }
  }

  // ------------------------------------------------------------------ guard rails, retaining walls, culverts
  function buildWalls(runs: Run[], out: Record<MatName, MeshAcc>, solid: number[]) {
    for (const [wi, i0, i1] of runs) {
      const w = D.walls[wi], L: Line = { x: w.x, z: w.z, y: new Float32Array(w.x.length), s: new Float32Array(w.x.length), len: 0 };
      for (let i = 0; i < w.x.length; i++) { L.y[i] = ctx.heights.at(w.x[i], w.z[i]) + (i ? 0 : 0); if (i) L.s[i] = L.s[i - 1] + Math.hypot(w.x[i] - w.x[i - 1], w.z[i] - w.z[i - 1]); }
      if (w.k === 'retaining_wall') {
        // a landmark hero model replaces what stood inside its hide ring (Krannert: a stained slab at x 424, z 205): no OSM retaining wall there, drawn or solid
        // the foot reaches below the lowest ground on either side and half way to the next corner: at its free end a wall 40 cm deep hung over the bank
        const foot = L.y.map((y, j) => { let lo = y; for (const k of [j - 1, j + 1]) { const n = L.x.length > k && k >= 0 ? k : j, l = Math.hypot(w.x[n] - w.x[j], w.z[n] - w.z[j]) || 1, dx = (w.x[n] - w.x[j]) / l, dz = (w.z[n] - w.z[j]) / l; for (let s = 0; s <= l / 2; s += 2) for (const d of [-1.2, 0, 1.2]) lo = Math.min(lo, ctx.heights.at(w.x[j] + dx * s - dz * d, w.z[j] + dz * s + dx * d)); } return Math.max(lo, y - 2.5) - .4; });
        const covered = (i: number) => heroCovers((w.x[i] + w.x[i + 1]) / 2, (w.z[i] + w.z[i + 1]) / 2);
        for (let a = i0; a < i1;) { if (covered(a)) { a++; continue; } let b = a + 1; while (b < i1 && !covered(b)) b++; sweep(out.pier, L, a, b, (j) => [[-.2, foot[j]], [-.2, L.y[j] + w.h], [.2, L.y[j] + w.h + .05], [.2, foot[j]]], 2.6, [.95, .95, .92], true,[a===0 || covered(a-1),b===L.x.length-1 || covered(b)]); a = b; }
        for (let i = i0; i < i1; i++) if (!covered(i)) solid.push(w.x[i], w.z[i], w.x[i + 1], w.z[i + 1]);
        continue;
      }
      else if (w.k==='railing') {
        for (const v of [.45,1.07]) sweep(out.steel,L,i0,i1,j=>[[-.04,L.y[j]+v],[-.04,L.y[j]+v+.06],[.04,L.y[j]+v+.06],[.04,L.y[j]+v]],1,[.35,.41,.39],true);
        for (let i=i0;i<i1;i++) {
          const [dx,dz]=tan(L,i), count=Math.ceil((L.s[i+1]-L.s[i])/2);
          for (let k=0;k<count+(i===L.x.length-2?1:0);k++) {
            const u=k/count;
            box(out.steel,L.x[i]+(L.x[i+1]-L.x[i])*u,L.y[i]+(L.y[i+1]-L.y[i])*u+.54,L.z[i]+(L.z[i+1]-L.z[i])*u,dx,dz,.09,.09,1.14,1,[.35,.41,.39]);
          }
        }
      }
      else if (w.k === 'jersey_barrier') sweep(out.concrete, L, i0, i1, (j) => [[-.3, L.y[j]], [-.12, L.y[j] + .8], [.12, L.y[j] + .8], [.3, L.y[j]]], 2.5, [.9, .9, .88], true);
      else {
        sweep(out.steel, L, i0, i1, (j) => [[-.04, L.y[j] + .5], [-.07, L.y[j] + .6], [-.07, L.y[j] + .82], [-.04, L.y[j] + .88], [.04, L.y[j] + .88], [.04, L.y[j] + .5]], 1.5, [.78, .8, .8], true);
        for (let i = i0; i < i1; i++) { const t = tan(L, i); for (let s = Math.ceil(L.s[i] / 1.9) * 1.9; s < L.s[i + 1]; s += 1.9) { const u = (s - L.s[i]) / (L.s[i + 1] - L.s[i] || 1); box(out.steel, L.x[i] + (L.x[i + 1] - L.x[i]) * u + t[1] * .2, L.y[i] + .45, L.z[i] + (L.z[i + 1] - L.z[i]) * u - t[0] * .2, t[0], t[1], .1, .14, .9, 1, [.45, .45, .45]); } }
      }
      for (let i = i0; i < i1; i++) solid.push(w.x[i], w.z[i], w.x[i + 1], w.z[i + 1]);
    }
  }
  /** Headwall where a piped creek or ditch comes out into the open: a slab across the pipe mouth, two angled wing walls and the dark opening. Only drawn where open water is in front of it. */
  function buildCulvert(cv: number, tile: TileData, out: Record<MatName, MeshAcc>) {
    const c = D.culverts[cv], lx = c.x + c.dx * 2.2 - tile.ox, lz = c.z + c.dz * 2.2 - tile.oz;
    if (lx < 0 || lz < 0 || lx >= T || lz >= T || tile.sf[Math.floor(lz) * T + Math.floor(lx)] !== 11) return;
    const w = Math.max(1.2, c.w) + 1.0, ax = -c.dz, az = c.dx, g = ctx.heights.at(c.x - c.dx, c.z - c.dz), y0 = c.y - .35, top = Math.max(g + .2, c.y + 1.0);
    box(out.pier, c.x - c.dx * .35, (y0 + top) / 2, c.z - c.dz * .35, ax, az, w, .5, top - y0, 2.5, [.9, .9, .88]);
    for (const sg of [-1, 1]) { const ca = Math.cos(.6), sa = Math.sin(.6), wx = ax * ca * sg + c.dx * sa, wz = az * ca * sg + c.dz * sa; box(out.pier, c.x + ax * sg * w / 2 + wx * .55 - c.dx * .35, (y0 + top) / 2 - .1, c.z + az * sg * w / 2 + wz * .55 - c.dz * .35, wx * sg, wz * sg, 1.1, .35, top - y0 - .2, 2.5, [.85, .85, .83]); }
    box(out.marks, c.x + c.dx * .0, c.y + .4, c.z + c.dz * .0, ax, az, Math.max(1, c.w), .02, .8, 1, [.015, .015, .015]);
  }

  // ------------------------------------------------------------------ ground fix
  let worker: Worker | undefined, serial=0, retryAfter=0;
  const jobs=new Map<number,{tile:TileData; finish:(result?:Prepared)=>void}>();
  function retire() {
    worker?.terminate(); worker=undefined; retryAfter=performance.now()+2000;
    for (const job of jobs.values()) job.finish();
    jobs.clear();
  }
  function startWorker() {
    if (typeof Worker==='undefined') return;
    try {
      worker=new Worker(new URL('../workers/structures.worker.ts',import.meta.url),{type:'module'});
      const current=worker;
      worker.onmessage=({data})=>{
        if (current!==worker) return;
        jobs.get(data.id)?.finish(data.result); jobs.delete(data.id);
      };
      worker.onerror=worker.onmessageerror=()=>{ if (current===worker) retire(); };
      worker.postMessage({data:D,low:ctx.index.low,kerb:ctx.index.kerb});
    } catch { retire(); }
  }
  function prepareTile(t:TileData) {
    const job:GroundJob={
      tile:{ox:t.ox,oz:t.oz,base:t.meta.base},
      pos:t.gp, lay:t.gl, idx:t.gi
    };
    const install=(result?:Prepared)=>{
      if (!t.live) return;
      const data=result??prepare(job,H,new Set(ctx.index.low),ctx.index.kerb);
      if (!fixGround(t,data)) pending.set(t,data);
    };
    if (!worker && performance.now()>=retryAfter) startWorker();
    if (!worker) { install(); return; }
    // Keep original buffers live for the other systems and for worker failure.
    const id=++serial;
    return new Promise<Prepared|undefined>(finish=>{
      const timer=setTimeout(retire,8000);
      jobs.set(id,{tile:t,finish(result){clearTimeout(timer); finish(result);}});
      try { worker!.postMessage({id,job}); } catch { retire(); }
    }).then(install);
  }
  /** Ground arrives asynchronously. Replace a complete geometry, never grow an uploaded
   * index in place while another draw still has the old vertex attributes bound. */
  function fixGround(t: TileData, data: Prepared) {
    const entry = (ctx as any).groundDbg?.get(t.key);
    if (!entry) return false;
    const meshes = (entry.objs as THREE.Mesh[]).filter(o => o.geometry.hasAttribute('aL'));
    if (!meshes.length) return false;
    const land = meshes[0], water = meshes[1], old = land.geometry;
    if (done.has(old.getAttribute('position') as THREE.BufferAttribute)) return true;
    const {heights,lay,idx,originalY}=data;
    for (let i=0;i<t.gl.length;i++) if (t.gp[3*i+1]!==originalY[i]) {
      heights[3*i+1]+=(t.gp[3*i+1]-originalY[i])*(1-(data.hold?.[i]??0)/255);
    }
    if (water) meetShore(data);
    borderLip(t,data);
    meetBorder(t,data,H);
    const pa = new THREE.BufferAttribute(heights,3), la = new THREE.BufferAttribute(lay,1);
    const nr = new Int8Array(lay.length*4); for (let i=1; i<nr.length; i+=4) nr[i]=127;
    const na = new THREE.BufferAttribute(nr,4,true);
    for (const o of meshes) {
      const prior = o.geometry, g = new THREE.BufferGeometry(), own = prior.index!.array as Uint16Array|Uint32Array;
      const all = o===land ? idx : data.wet.length ? new (own.constructor as Uint32ArrayConstructor)([...own,...data.wet]) : own;
      g.setAttribute('position',pa); g.setAttribute('normal',na); g.setAttribute('aL',la);
      g.setIndex(new THREE.BufferAttribute(all,1));
      g.computeBoundingSphere(); o.geometry=g; prior.dispose();
    }
    joints.add(t,mats.slope,data,water?.geometry.index?.array);
    done.add(pa);
    floors.set(t.key,new Floor(t,meshes));
    if (water) {
      const bank = banks(t,land.geometry,water.geometry,H,raw);
      for (const [acc,mat] of [[bank.grass,mats.slope],[bank.concrete,mats.pier],[bank.stone,mats.stone]] as const) {
        if (acc.empty) continue;
        const o = new THREE.Mesh(acc.geometry(),mat); o.name='shoreline'; o.receiveShadow=true; staticGeometry(o.geometry);
        ctx.scene.add(o); built.get(t.key)!.push(o);
      }
    }
    const {order,flat}=groundOrder(data);
    land.geometry.setIndex(new THREE.BufferAttribute(order,1));
    land.userData.flat=flat;
    return true;
  }
  function touchesFix(t: TileData) {
    for (let x = t.ox; x < t.ox + T; x += 32) for (let z = t.oz; z < t.oz + T; z += 32) if (H.touches(x, z)) return true; return false;
  }

  return {
    name: 'structures',
    async init() {
      await heroReady; D = await loadStructures(BASE); H = new Heights(D);
      const hs = ctx.heights, h0 = hs.at.bind(hs); raw = h0; orig = (x, z) => H.zone(x, z, h0(x, z)); (ctx as any).structuresDbg2 = { orig, H };
      // The pipeline already fits both ends to the approach. A second pull to the
      // blurred bank introduced a dip at Country Club and separated shared nodes.
      // Suppress isolated first-return steps with a two-sided grade constraint.
      for (const d of D.decks) if (!d.rail) {
        for (const dir of [1,-1]) for (let i=dir>0?1:d.y.length-2; i>=0 && i<d.y.length; i+=dir) {
          const j=i-dir, rise=.08*Math.abs(d.s[i]-d.s[j]);
          d.y[i]=Math.min(d.y[i],d.y[j]+rise);
        }
      }
      // Fit a common landing for parallel sidewalks, ramp forks and short
      // connecting links. Never average vertically separated routes.
      const landings = D.decks.filter(d=>!d.rail).flatMap(d=>[0,d.x.length-1].map(i=>({d,i})));
      for (const {d,i} of landings) {
        const shared=landings.filter(({d:b,i:j})=> b!==d &&
          Math.hypot(d.x[i]-b.x[j],d.z[i]-b.z[j])<(d.w+b.w)/2+.5 && Math.abs(d.y[i]-b.y[j])<.24);
        for (const {d:b,i:j} of shared) {
          if (Math.hypot(d.x[i]-b.x[j],d.z[i]-b.z[j])<.1) (d.shared??=[])[i?1:0]=true;
          const y=(d.y[i]+b.y[j])/2;
          d.y[i]=b.y[j]=y;
        }
      }
      // Boneyard south walk (graph 54776/54777). The general shoreline
      // falloff was pulling this paved bank down to the pool. Fit the two
      // mapped approaches to today's lidar and the common service landing.
      const bridge=D.decks.find(d=>d.id===137624138);
      if (bridge) {
        const walk=[[1.31,-147.21],[18.75,-146.77],[31.38,-146.75],[42.84,-146.79],[53.46,-145.82],[53.49,-141.16]];
        const x=Float32Array.from(walk,p=>p[0]),z=Float32Array.from(walk,p=>p[1]);
        const y=Float32Array.from(walk,([a,b],i)=>i===2?bridge.y[0]:orig(a,b));
        const s=new Float32Array(x.length);
        for(let i=1;i<x.length;i++)s[i]=s[i-1]+Math.hypot(x[i]-x[i-1],z[i]-z[i-1]);
        (D.approaches??=[]).push({x,z,y,s,len:s[s.length-1]});
      }
      for (const d of D.decks) extendDeckEnds(d);
      // Southwoods Trail (71009, width 1.2 m) joins Boardwalk Trail at
      // graph node 50960, midway along a single mapped bridge. Split the
      // two rail runs at the turn, preserving the surveyed deck profile.
      const boardwalk=D.decks.find(d=>d.id===164880229);
      if (boardwalk) {
        const d=boardwalk,j=d.x.findIndex((x,i)=>Math.hypot(x-1515.59,d.z[i]+1940.17)<.35);
        if (j>0 && j<d.x.length-1) {
          const f=.6/(d.s[j]-d.s[j-1]),g=.6/(d.s[j+1]-d.s[j]);
          for(const key of ['x','z','y','s'] as const) {
            const a=d[key],v=a[j];
            d[key]=Float32Array.of(...a.subarray(0,j),v+(a[j-1]-v)*f,v,v+(a[j+1]-v)*g,...a.subarray(j+1));
          }
          d.sideJunction=j+1;
        }
      }
      H = new Heights(D); (ctx as any).structuresDbg2.H = H;
      hs.at = (x: number, z: number) => H.fix(x, z, h0(x, z));
      (ctx as any).heightFix = (x: number, z: number, y: number) => H.fix(x, z, y);
      // ctx.heights.at is now the patched surface; walls and piers want the terrain without the underpass cuts

      ctx.placementDeck = (x,z,fromY,way) => H.placementDeck(x,z,fromY,way);
      // only answers for points near the rider: systems that build whole tiles also call groundAt and must get the terrain
      const g0 = ctx.groundAt.bind(ctx), P = ctx.player.pos;
      const terrain=(x:number,z:number)=>{
        if (H.touches(x,z) || s0(x,z)===lay.water) {
          const floor = floors.get(tk(x,z))?.at(x,z);
          if (floor !== undefined && Number.isFinite(floor)) return ride.active ? ride.approach(x,z,floor) : floor;
        }
        return g0(x,z);
      };
      ride=new DeckRide(H,terrain);
      (ctx as Ctx & {deckRide:DeckRide}).deckRide=ride;
      ctx.groundAt=(x,z)=>{
        if (Math.abs(x-P.x)>=7 || Math.abs(z-P.z)>=7) return g0(x,z);
        const y=ride.active ? ride.height(x,z) : H.onDeck(x,z,P.y);
        return Number.isFinite(y) ? y : terrain(x,z);
      };
      const s0 = ctx.surfaceAt.bind(ctx), lay = ctx.index.layers; ctx.surfaceAt = (x: number, z: number) => { if (Math.abs(x - P.x) < 7 && Math.abs(z - P.z) < 7) { const d = ride.active ? (Number.isFinite(ride.height(x,z)) ? ride.current : null) : H.deckAt(x, z, P.y); if (d) return d.rail ? lay.rail : d.hw === 'cycleway' ? lay.cycleway : FOOT.has(d.hw) ? lay.sidewalk : d.hw === 'service' ? lay.service : lay.road; } return s0(x, z); };   // a rider on a deck reads the deck's surface, not the bank under it
      for (const c of D.cuts) if (c.rail && (!portals.has(c.bridge) || portals.get(c.bridge)!.w<c.w)) portals.set(c.bridge,c);
      for (const a of approaches) {
        const k=tk(a[0],a[1]); if (!signs.has(k)) signs.set(k,[]);
        signs.get(k)!.push(a); bk(k);
      }
      for (const f of fences) D.walls.push({k:'railing',h:1.1,x:Float32Array.from(f.filter((_,i)=>!(i%2))),z:Float32Array.from(f.filter((_,i)=>i%2))});
      for (const r of D.rails) for (const i of panels[r.id]??[]) r.f[i]=2;
      const first = new Map<string,[Rail,number]>();
      for (const r of D.rails) for (const j of [0,r.f.length-1]) if (r.f[j]===2 || r.f[j?j-1:1]===2) {
        const k=panelKey(r,j), other=first.get(k);
        panelEnds.set(k,(panelEnds.get(k)??0)+1);
        if (!other) { first.set(k,[r,j]); continue; }
        const [b,i]=other, u=tan(r,j), v=tan(b,i), sign=u[0]*v[0]+u[1]*v[1]>0?1:-1;
        const x=u[0]+sign*v[0], z=u[1]+sign*v[1], len=Math.hypot(x,z);
        if (!joins.has(b)) joins.set(b,new Map());
        if (!joins.has(r)) joins.set(r,new Map());
        joins.get(b)!.set(i,[sign*x/len,sign*z/len]); joins.get(r)!.set(j,[x/len,z/len]);
      }
      D.rails.forEach((r, i) => bucketLine(r, i, 'rails')); D.decks.forEach((d, i) => bucketLine(d, i, 'decks')); D.cuts.forEach((c, i) => bucketLine(c, i, 'cuts')); D.walls.forEach((w, i) => bucketLine({ x: w.x, z: w.z, y: w.x, s: w.x, len: 0 }, i, 'walls'));
      D.culverts.forEach((c, i) => bk(tk(c.x, c.z)).culverts.push(i));
      startWorker();
      mats.lamp=material('lamp'); mats.lamp.emissive.setRGB(1,.83,.56);
      mats.stone = material('stone','h_rockface');
      mats.ballast = material('ballast', 'st_ballast', { rough: 1 }); mats.concrete = material('concrete', 'st_deck', { color: 0xc8ccd0 }); mats.pier = material('pier', 'st_pier'); mats.steel = material('steel', 'st_steel', { metal: .55, color: 0xe8e0d8 }); mats.rail = material('rail', 'st_rail', { metal: .8 });
      // Keep the original concrete grain but reduce the contrast of baked stains.
      mats.pier.normalScale.setScalar(.43);
      mats.pier.aoMapIntensity = .4;
      mats.pier.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
          THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',
            'diffuseColor.rgb *= mix(vec3(.315,.301,.275), sampledDiffuseColor.rgb, .23);'));
      };
      mats.slope = material('slope', 'grass', { color: 0xa8b484 }); mats.asphalt = material('asphalt', 'asphalt'); mats.marks = material('marks'); mats.marks.polygonOffset = true; mats.marks.polygonOffsetFactor = -2; mats.marks.polygonOffsetUnits = -4; mats.sleeper = material('sleeper'); mats.sleeper.vertexColors = true; sleeperGeo.setAttribute('color',new THREE.BufferAttribute(new Float32Array(sleeperGeo.getAttribute('position').count*3).fill(1),3));
    },
    onTile(t: TileData) {
      land.onTile(t);
      const affected = touchesFix(t) || t.gl.includes(ctx.index.layers.water);
      if (!affected) joints.add(t,mats.slope);
      const details=wayDetails(t.meta);
      if (!affected && !buckets.has(t.key) && !details) return;
      const b = bk(t.key);
      const out = {} as Record<MatName, MeshAcc>; for (const m of MATS) out[m] = new MeshAcc(); const objs: THREE.Object3D[] = [], solid: number[] = [];
      if (details) {
        const feet=wayMeshes(details,out,baseAt);
        if (feet.length) ctx.solids.addCircles(t.key,'towerFeet',feet);
      }
      buildTrack(t, b.rails, out, objs); const sides:[number[],number[]]=[[],[]];
      buildDecks(b.decks,out,sides,solid);
      for (const rec of signs.get(t.key)??[]) crossing(out,rec,baseAt);
      if (sides[0].length || sides[1].length) { deckSides.set(t.key,sides); if (solidsOff) ctx.solids.addSegments(t.key,'deckSides',sides[lower?1:0]); }
      buildCuts(b.cuts, out, solid); buildWalls(b.walls, out, solid); for (const c of b.culverts) buildCulvert(c, t, out);
      if (!out.pier.empty) setWalls(ctx,t.key,wallFaces(out.pier));
      for (const m of MATS) { const a = out[m]; if (a.empty) continue; const o = new THREE.Mesh(a.geometry(), mats[m]); staticGeometry(o.geometry); o.name=m; o.receiveShadow = true; o.castShadow = m !== 'ballast' && m !== 'slope' && m !== 'marks' && m !== 'rail'; ctx.scene.add(o); objs.push(o); }
      if (solid.length) { wallSegs.set(t.key, solid); if (!solidsOff) ctx.solids.addSegments(t.key, 'structures', solid); }
      built.set(t.key, objs); (ctx as any).structuresDbg = built;
      if (affected) return prepareTile(t);
    },
    offTile(t: TileData) {
      setWalls(ctx,t.key);
      joints.remove(t.key);
      land.remove(t.key);
      if (wayDetails(t.meta)?.towers) ctx.solids.remove(t.key,'towerFeet');
      for (const [id,job] of jobs) if (job.tile===t) { jobs.delete(id); job.finish(); }
      if (deckSides.has(t.key) && solidsOff) ctx.solids.remove(t.key,'deckSides');
      if (wallSegs.has(t.key) && !solidsOff) ctx.solids.remove(t.key,'structures');
      pending.delete(t); floors.delete(t.key); deckSides.delete(t.key); wallSegs.delete(t.key); const o = built.get(t.key); if (!o) return;
      for (const x of o) { ctx.scene.remove(x); (x as THREE.Mesh).geometry !== sleeperGeo && (x as THREE.Mesh).geometry?.dispose(); (x as THREE.InstancedMesh).isInstancedMesh && (x as THREE.InstancedMesh).dispose(); } built.delete(t.key);
    },
    update() {
      land.update();
      if (!H) return; const p = ctx.player.pos, deck = ride.active ? ride.current : H.deckAt(p.x, p.z, p.y), on = !!deck;
      mats.lamp.emissiveIntensity=.55+ctx.env.night*2.1;
      if (on !== solidsOff || lower !== !!deck?.lower) {
        lower=!!deck?.lower;
        for (const [k,a] of deckSides) {
          if (solidsOff) ctx.solids.remove(k,'deckSides');
          if (on) ctx.solids.addSegments(k,'deckSides',a[lower?1:0]);
        }
      }
      if (on !== solidsOff) {
        solidsOff = on;
        for (const [k, a] of wallSegs) { if (on) ctx.solids.remove(k, 'structures'); else ctx.solids.addSegments(k, 'structures', a); }
      }
      for (const [t,data] of pending) { if (!t.live || fixGround(t,data)) pending.delete(t); }
    },
    dispose() { land.dispose(); retire(); for (const m of Object.values(mats)) { m.map?.dispose(); m.normalMap?.dispose(); m.aoMap?.dispose(); m.dispose(); } sleeperGeo.dispose(); },
  };
}
