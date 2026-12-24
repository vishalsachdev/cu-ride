import { phone } from '../core/device';
import { workAt } from './land_rules';
import * as THREE from 'three';
import type { Ctx, System, TileData } from '../core/types';
import { CLIP, CYCLE } from './people_pose';
import { eyesOf, loadAtlas, loadModel, makeHide, makeSkinDepth, makeSkinMaterial, WEAR, type Model, type SkinShared } from './people_skin';
import { createDogs, type DogSet } from './people_dog';
import { createBikes, RIDERS, RIDERS_DRAWN } from './people_ride';
import { AID, createAids } from './people_aid';
import { loadNet, CELL, cellKey, type Net } from './people_net';
import { ARCH, HAVE, isCoat, isSkirt, makeLook, mulberry, newLook, type Kind, type Look } from './people_look';
import { seatGuests } from '../layers/guests';
import type { SolidsEx } from '../core/solids';
import { landmarkFloor } from './landmarks_hero';
/**
 * Pedestrians. A pooled crowd lives in a ring around the rider and walks the mapped footways of graph.cut (never roads except
 * on mapped crossings, never inside building footprints). Posing is done on the GPU (people_skin.ts reads the poses baked by people_pose.ts); the CPU only moves
 * root points and writes a few numbers per person. Bodies are archetypes (people_look.ts ARCH, people_skin.ts): a near and a mid level each, one generic far body
 * (which also is the shadow proxy that casts the sun shadow while the main pass skips it). The riders of the other bicycles (traffic.ts moves them) are drawn here too.
 */
const POSE = { walk: 0, jog: 1, idle: 2, talk: 3, phone: 4, bench: 5, lawnA: 6, lawnB: 7 };
const CAP = { low: 80, medium: 140, high: 200, ultra: 260 };
const LOD_D = phone ? [0, 29, 150] : [16, 46, 150], LOD_CAP = [20, 48, 1e9], SHADOW_D = phone ? 30 : 60;
// allowed ground classes for a pedestrian: cycleway sidewalk plaza grass lawn wood pitch track sand gravel garden court + parking/driveway
const OK_SURF = new Uint8Array(24); for (const c of [2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 17]) OK_SURF[c] = 1;
const BAD_SURF = new Uint8Array(24); for (const c of [0, 11, 18]) BAD_SURF[c] = 1;
// lawns where people sit: Main Quad, South Quad, Bardeen Quad (bbox centres and sizes from docs/landmarks.json, OSM leisure=park)
const QUADS = [[100.7, 255.6, 72, 289], [111.8, 787.5, 249, 306], [111.4, -229.8, 102, 104]];
// the busiest strips (x0, x1, z): Green Street's two sidewalks from Wright to Fourth, the shops' street
const STRIP = { x0: -439, x1: -41, z: -47, half: 16 };
const PEOPLE_TEX = new URL('models/people/', document.baseURI).href;
/** metres between two who walk side by side: shoulders and swinging arms need 0.6 */ const GAP = 0.7;
const DIRS: Record<string, number> = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
interface Ag {
  on: boolean; pose: number; look: Look; e: number; dir: number; s: number; seg: number; lat: number; latT: number; lane: number; v: number; vd: number; x: number; y: number; z: number; yaw: number; fixYaw: number; fx: number; fz: number;
  ph: number; amp: number; rnd: number; hold: number; waitE: number; waitT: number; lead: number; frozen: boolean; nextE: number; nextDir: number; dodgeT: number; dodgeDir: number; off: number; offz: number; dog: number; bench: number; jog: boolean; chk: number; dist: number; lod: number; push: number; /** 0..1 how solidly it is drawn (fades out right in front of the camera) */ drawn: number; heldT: number; /** clip while moving, clip while still */ mv: number; st: number; /** ground speed as it really is, smoothed: the feet follow this, so nobody walks on the spot when something holds them back */ go: number; /** edge and direction of the last step */ pe: number; pd: number; /** head turned to the left by this much (radians), and where it is going */ turn: number; turnT: number; /** a standing group: its number, 0 = none */ grp: number; /** AID: 1 wheelchair 2 stroller 3 scooter */ aid: number; /** metres rolled */ spin: number; /** who walks beside this one, -1 = nobody */ mate: number; /** a trunk, post, car or railing on the next metres: its place across the path, the distance to keep, until when */ oL: number; oR: number; oT: number;
}
interface Dog { on: boolean; owner: number; x: number; y: number; z: number; yaw: number; ph: number; amp: number; rnd: number; scale: number; breed: number; tone: number; trot: number; lastX: number; lastZ: number; off: number; /** 1 = right behind the owner, where the way is narrow */ heel: number; tight: number }
interface Bench { x: number; z: number; face: number; key: string; taken: boolean }
const mkAg = (): Ag => ({ on: false, pose: 0, look: newLook(), e: -1, dir: 1, s: 0, seg: 1, lat: 0, latT: 0, lane: 0.4, v: 0, vd: 1.3, x: 0, y: 0, z: 0, yaw: 0, fixYaw: 0, fx: 0, fz: 1, ph: 0, amp: 0, rnd: 0, hold: 0, waitE: -1, waitT: 0, lead: -1, frozen: false, nextE: -1, nextDir: 1, dodgeT: 0, off: 0, offz: 0, dodgeDir: 1, dog: -1, bench: -1, jog: false, chk: 0, dist: 0, lod: 0, push: 0, drawn: 1, heldT: 0, mv: 0, st: 8, go: 0, pe: -1, pd: 0, turn: 0, turnT: 0, grp: 0, aid: 0, spin: 0, mate: -1, oL: 0, oR: 0, oT: 0 });
const wrap = (a: number) => { while (a > Math.PI) a -= 6.2832; while (a < -Math.PI) a += 6.2832; return a; };

export function createPeople(ctx: Ctx): System {
  /** The ground, or the raised floor of a landmark (steps, plaza, porch) where there is one. ctx.groundAt knows only the deck of the rider, and only within 7 m of him: whoever walks a mapped
   *  bridge (edge e) stands on its deck at any distance, and whoever passes below the rider's bridge stays on the ground. */
  const floorAt = (x: number, z: number, e = -1): number => {
    if (e >= 0 && N!.bridge[e]) { const y = ctx.placementDeck?.(x, z) ?? NaN; if (y === y) return y; }
    let g: number; if (Math.abs(x - P.x) < 7.5 && Math.abs(z - P.z) < 7.5) { const c = surf(x, z); g = ctx.heights.at(x, z) + (LOW.has(c) ? 0 : ctx.index.kerb) - (c === WATER ? 0.6 : 0); const n = ctx.groundAt(x, z); if (Math.abs(n - g) < 0.6) g = n; } else g = ctx.groundAt(x, z);
    const d = ctx.placementDeck?.(x, z, g + 0.6) ?? NaN; if (d > g && d - g < 1.9) g = d; // a deck too low to walk under is walked on: its first metres belong to the path that leads onto it
    return Math.max(g, landmarkFloor(x, z));
  };
  const LOW = new Set(ctx.index.low), WATER = ctx.index.layers.water ?? 11;
  const solids = ctx.solids as SolidsEx, T = ctx.index.tile, rng = mulberry(20261221), cap = phone ? 56 : CAP[ctx.quality], DOGS = phone ? 3 : 8;
  let N: Net | null = null; const masks = new Map<string, Uint8Array>(), benches: Bench[] = [];
  const ags: Ag[] = Array.from({ length: cap + 24 }, mkAg), dogs: Dog[] = Array.from({ length: DOGS }, () => ({ on: false, owner: -1, x: 0, y: 0, z: 0, yaw: 0, ph: 0, amp: 0, rnd: 0, scale: 1, breed: 0, tone: 0, trot: 0, lastX: 0, lastZ: 0, off: 0, heel: 0, tight: 0 }));
  // ---- render side: near, middle and far level of the walkers, a shadow proxy, the bicycles, the dogs
  const group = new THREE.Group(); group.name = 'people'; let dogSet: DogSet | null = null; const nightU = { value: 0 }, bikes = createBikes(16, nightU), aids = createAids(6); group.add(bikes.group, aids.group);
  const lift = { value: 0 }; let M: Model | null = null, shared: SkinShared | null = null;
  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, depth: THREE.Material | null, n: number) => {
    const mesh = new THREE.InstancedMesh(geo, mat, n); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = !!depth; mesh.receiveShadow = true; if (depth) mesh.customDepthMaterial = depth; mesh.count = 0; mesh.visible = false;
    const f4 = (name: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a.array as Float32Array; };
    const u4 = (name: string) => { const a = new THREE.InstancedBufferAttribute(new Uint8Array(n * 4), 4, false); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a.array as Uint8Array; };
    return { mesh, geo, pose: f4('aPose'), body: f4('aBody'), c: [u4('aC0'), u4('aC1'), u4('aC2'), u4('aC3')], mat: mesh.instanceMatrix.array as Float32Array, n: 0 };
  };
  type Lod = ReturnType<typeof mk>;
  /** a geometry that shares the static vertex buffers of g but owns its instance attributes */
  const share = (g: THREE.BufferGeometry) => { const o = new THREE.BufferGeometry(); for (const k of Object.keys(g.attributes)) o.setAttribute(k, g.attributes[k]); o.setIndex(g.index); o.boundingSphere = g.boundingSphere; o.boundingBox = g.boundingBox; return o; };
  // near[arch], mid[arch], far (generic body), shadow (generic body, casts only); built when people.bin has loaded (a few ms slices after the first picture)
  const near: Lod[] = [], mid: Lod[] = []; let far: Lod | null = null, shadow: Lod | null = null; const farH = { v: 1.68 }, archH: number[] = [];
  const lods: Lod[] = [];
  const atlases: THREE.Texture[] = [];
  const matList: THREE.Material[] = []; let farDepth: THREE.Material | null = null; const hide = makeHide();
  async function buildRender() {
    const slices: number[] = []; (window as any).__peopleSlices = slices; const m = await loadModel(PEOPLE_TEX, (ms) => slices.push(+ms.toFixed(2))); if (gone) return; if (!m) throw new Error('people files'); HAVE.n = Math.min(ARCH.length, m.arch.length); const sh: SkinShared = { uTime: ctx.uniforms.uTime, anim: m.anim, lift, night: nightU }; shared = sh;
    const tk = () => new Promise<void>((r) => setTimeout(r, 0));
    const fi = m.arch.length, mf = makeSkinMaterial(sh, { row0: m.rows[fi], arch: m.far }); matList.push(mf); farH.v = m.far.height; farDepth = makeSkinDepth(sh, { row0: m.rows[fi], arch: m.far }); for (let a = 0; a < m.arch.length; a++) archH[a] = m.arch[a].height;
    far = mk(share(m.farGeo), mf, null, cap + 40); shadow = mk(share(m.farGeo), hide, farDepth, cap + 40); lods.push(far, shadow); group.add(far.mesh, shadow.mesh); M = m; void createDogs(PEOPLE_TEX, ctx.uniforms.uTime, DOGS).then((d) => { if (d && gone) d.dispose(); else if (d) { dogSet = d; group.add(d.group); } }).catch((e) => console.error('dogs', e));
    const faces = m.arch.map((_, a) => eyesOf(m.geo[a][1]));
    // the detailed bodies follow one by one as their atlases arrive (until then the far body stands in)
    for (let a = 0; a < m.arch.length; a++) {
      try {
        const [c, n] = await Promise.all([loadAtlas(`${PEOPLE_TEX}p${a}_c.webp`, true), loadAtlas(`${PEOPLE_TEX}p${a}_n.webp`, false)]); if (gone) { c.dispose(); n.dispose(); return; } atlases.push(c, n); ctx.renderer.initTexture(c); await tk(); if (gone) return; ctx.renderer.initTexture(n);
        const ma = makeSkinMaterial(sh, { row0: m.rows[a], arch: m.arch[a], tex: { c, n }, face: faces[a], tint: new THREE.Vector3(...(ARCH[a]?.tint ?? [1, 1, 1])), hair: new THREE.Vector2(ARCH[a]?.coil ? 1 : 0, ARCH[a]?.fem ? 0 : 1) }); matList.push(ma); const lm = mk(share(m.geo[a][1]), ma, null, 58);
        if (!phone) {
          const ln = mk(share(m.geo[a][0]), ma, null, 26);
          near[a] = ln; lods.push(ln); group.add(ln.mesh);
        }
        mid[a] = lm; lods.push(lm); group.add(lm.mesh); await tk();
      } catch (e) { console.warn('people atlas', a, e); }
    }
  }
  let gone = false, requested = false, /** after a lost connection the people are asked for again */ retryAt = 0;
  const again = (e: unknown) => { console.warn('[people] not loaded, next try in 10 s', e); if (!M) { requested = false; retryAt = performance.now() + 10000; } };
  async function startPeople() {
    requested = true;
    N ??= await loadNet(phone);
    if (gone) return;
    if (phone) await buildRender(); else void buildRender().catch(again);
  }
  ctx.scene.add(group);

  // ---- ground truth helpers
  const tileOf = (x: number, z: number) => ctx.tiles.get(Math.floor(x / T) + '_' + Math.floor(z / T));
  /** 1 inside a building footprint, 0 free, -1 tile data not ready */
  const blocked = (x: number, z: number) => { if (workAt(x,z,.42)) return 1; const tx = Math.floor(x / T), tz = Math.floor(z / T), m = masks.get(tx + '_' + tz); return m ? m[Math.floor(z - tz * T) * T + Math.floor(x - tx * T)] : -1; };
  const surf = (x: number, z: number) => { const t = tileOf(x, z); return t ? t.sf[Math.floor(z - t.oz) * T + Math.floor(x - t.ox)] : -1; };
  let px = 0, pz = 0, tx = 0, tz = 0;
  /** point and unit tangent on edge e at distance s; returns the segment index as a hint for the next call */
  const sample = (e: number, s: number, hint: number) => {
    const cum = N!.cum[e], p = N!.pts[e]; let k = Math.min(Math.max(hint, 1), cum.length - 1); while (k > 1 && cum[k - 1] > s) k--; while (k < cum.length - 1 && cum[k] < s) k++;
    const L = cum[k] - cum[k - 1] || 1e-6, t = Math.min(1, Math.max(0, (s - cum[k - 1]) / L)); px = p[2 * k - 2] + (p[2 * k] - p[2 * k - 2]) * t; pz = p[2 * k - 1] + (p[2 * k + 1] - p[2 * k - 1]) * t; tx = (p[2 * k] - p[2 * k - 2]) / L; tz = (p[2 * k + 1] - p[2 * k - 1]) / L; return k;
  };
  /** walkability of a whole edge, cached once every sample could be read: 1 ok, 2 bad (inside a building, or mostly on a road), 0 not known yet */
  const checkEdge = (e: number): number => {
    const o = N!.ok[e]; if (o) return o; let road = 0, n = 0, k = 1, wall = false; const deck = N!.bridge[e]; if (deck && !ctx.placementDeck) return 0;
    const hit = (kind: 0 | 1, d: number[], i: number, owner: string) => { if (!kind || owner !== 'buildings') return; const ex = d[i + 2] - d[i], ez = d[i + 3] - d[i + 1], t = Math.max(0, Math.min(1, ((px - d[i]) * ex + (pz - d[i + 1]) * ez) / (ex * ex + ez * ez || 1))); if (Math.hypot(px - d[i] - ex * t, pz - d[i + 1] - ez * t) < 0.3) wall = true; };
    for (let s = 0; s <= N!.len[e]; s += 2) { // nobody wades through a creek, and nobody walks along inside the thickness of a wall
      k = sample(e, s, k); const c = surf(px, pz); if (c < 0) return 0; if (deck) { if ((c === WATER || s === 0) && !Number.isFinite(ctx.placementDeck!(px, pz))) return (N!.ok[e] = c === WATER ? 2 : 1); continue; }
      if (c === WATER && !Number.isFinite(ctx.placementDeck?.(px, pz) ?? NaN)) return (N!.ok[e] = 2); if (N!.len[e] > 3) solids.near(px, pz, 0.3, hit); if (wall) return (N!.ok[e] = 2);
    }
    if (deck) return (N!.ok[e] = 1); k = 1;
    for (let s = 0; s <= N!.len[e]; s += 4) {
      k = sample(e, s, k); const b = blocked(px, pz), c = surf(px, pz); if (b < 0 || c < 0) return 0; n++;
      if (b === 1) return (N!.ok[e] = 2); if (BAD_SURF[c] && !N!.cross[e]) road++; else if ((c === 11 || c === 18) && N!.cross[e]) road += 3;
    }
    return (N!.ok[e] = road > Math.max(1, n * 0.28) ? 2 : 1);
  };
  /** Signals: props.ts emits 'signal' {node,x,z,a,b} (a = main road phase, b = cross road, 0 red 1 yellow 2 green). A pedestrian walks parallel to the green:
   *  along the main axis when a is green, across it when b is green. Crossings with no signal within 36 m use a gap timer (open 16 s in 22 s). */
  const sigs = new Map<number, { x: number; z: number; a: number; b: number }>(), sigOf = new Map<number, { node: number; t: number }>();
  ctx.on('signal', (d: { node: number; x: number; z: number; a: number; b: number }) => { sigs.set(d.node, { x: d.x, z: d.z, a: d.a, b: d.b }); });
  /** 1 walk, 0 wait, -1 no signal here */
  const walkState = (e: number): number => {
    let r = sigOf.get(e); if (!r || (r.node < 0 && ctx.time - r.t > 5)) {
      const p = N!.pts[e], mx = p[p.length >> 1 & ~1], mz = p[(p.length >> 1 & ~1) + 1]; let best = -1, bd = 36; for (const [k, q] of sigs) { const dd = Math.hypot(q.x - mx, q.z - mz); if (dd < bd) { bd = dd; best = k; } }
      sigOf.set(e, (r = { node: best, t: ctx.time }));
    }
    if (r.node < 0) return -1; const q = sigs.get(r.node)!, pr = (window as any).PROPS?.sigNodes?.get(r.node); if (!pr) return -1;
    const p = N!.pts[e], dx = p[p.length - 2] - p[0], dz = p[p.length - 1] - p[1], l = Math.hypot(dx, dz) || 1, par = Math.abs((dx * pr.ax + dz * pr.az) / l) > 0.7;
    return (par ? q.a : q.b) === 2 ? 1 : 0;
  };
  const phaseOf = (e: number) => { const p = N!.pts[e]; return ((Math.floor(p[0] / 48) * 7 + Math.floor(p[1] / 48) * 13) & 1023) % 24; }; // all crossings of one junction share a phase, so a car that turns finds the second one free too
  const crossOk = (e: number) => { const w = walkState(e); return w >= 0 ? w === 1 : (ctx.time + phaseOf(e)) % 24 < 9; }; // no signal: people cross in bunches, and cars get the gap between them
  const hourFactor = () => { const h = ctx.env.hour; return h < 5 ? 0.06 : h < 7 ? 0.06 + (h - 5) * 0.2 : h < 9 ? 0.46 + (h - 7) * 0.27 : h < 18 ? 1 : h < 21 ? 1 - (h - 18) * 0.2 : h < 24 ? 0.4 - (h - 21) * 0.1 : 0.1; };

  // ---- spawning
  const cam = ctx.camera, fwd = new THREE.Vector3(), P = ctx.player.pos;
  let startT = 0, sx0 = 0, sz0 = 0, sh0 = 0; // where and when the ride began: nobody spawns on that first stretch of path (K9)
  /** true for a point that must not receive a new person: within 6 m of the rider, or on the start path for the first minute */
  const spawnBlocked = (x: number, z: number) => { if (workAt(x,z,.8)) return true; if (Math.hypot(x - P.x, z - P.z) < 6) return true; if (startT > 0 && ctx.time - startT < 60) { const ah = (x - sx0) * Math.sin(sh0) - (z - sz0) * Math.cos(sh0), pp = (x - sx0) * Math.cos(sh0) + (z - sz0) * Math.sin(sh0); if (ah > -4 && ah < 80 && Math.abs(pp) < 4.5) return true; } return false; };
  let frameNo = 0, areaBusy = 0.5, areaT = 0, trimT = 0, popTarget = 0, alive = 0;
  let warm = true; // until the crowd first reaches its target, people may appear in view (nobody is looking yet)
  const inView = (x: number, z: number, near: number) => { if (warm) return false; const dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz); return d < near && (dx * fwd.x + dz * fwd.z) / (d || 1) > 0.3; };
  const free = () => { for (let i = 0; i < ags.length; i++) if (!ags[i].on) return i; return -1; };
  function seedAgent(a: Ag, pose: number, x: number, z: number, yaw: number) {
    a.on = true; a.off = a.offz = 0; a.pose = pose; a.x = x; a.z = z; a.y = floorAt(x, z); a.yaw = a.fixYaw = yaw; a.fx = Math.sin(yaw); a.fz = Math.cos(yaw); a.v = a.go = 0; a.pe = -1; a.amp = 0; a.rnd = rng(); a.ph = rng(); a.hold = 0; a.waitE = -1; a.nextE = -1; a.dodgeT = 0; a.lead = -1; a.frozen = false; a.lane = 0.4; a.dog = -1; a.bench = -1; a.e = -1; a.lat = a.latT = 0; a.push = 0; a.drawn = 1; a.heldT = 0; a.jog = false; a.turn = a.turnT = 0; a.grp = 0; a.aid = 0; a.mate = -1; a.oT = 0; a.chk = rng(); a.mv = CLIP.walk; a.st = pose === POSE.bench ? CLIP.bench : pose === POSE.lawnA ? CLIP.lawnA : pose === POSE.lawnB ? CLIP.lawnB : CLIP.idle;
  }
  const has = (a: Ag, b: number) => ((a.look.flags >> b) & 1) === 1, wear = (a: Ag, b: number, on: boolean) => { a.look.flags = on ? a.look.flags | (1 << b) : a.look.flags & ~(1 << b); }, hasPhone = (a: Ag) => ARCH[a.look.arch].phone;
  /** how this person walks and what they do while they stand: hands in pockets, a hand on the bag strap, a cup, a phone, waiting and looking for traffic */
  function habits(a: Ag) {
    const r = rng(), old = a.look.age === 3; wear(a, WEAR.phone, false); wear(a, WEAR.cup, false); wear(a, WEAR.tote, false);
    a.mv = old ? CLIP.old : a.vd > 1.44 ? CLIP.brisk : CLIP.walk; a.st = r < 0.35 ? CLIP.wait : r < 0.6 ? CLIP.idlePocket : CLIP.idle; if (!has(a, WEAR.pack) && a.st === CLIP.wait) a.st = CLIP.idle;
    const q = rng(); if (!old && !a.jog) { if (has(a, WEAR.pack) && q < 0.34) a.mv = CLIP.strap; else if (q < 0.5 && a.vd < 1.4) a.mv = CLIP.pocket; else if (q > 0.93 && hasPhone(a)) { a.mv = CLIP.walkCup; a.st = CLIP.talkCup; wear(a, WEAR.cup, true); } }
    if (a.jog) { a.mv = CLIP.jog; a.st = CLIP.idle; }
    else if (!has(a, WEAR.pack) && (a.mv === CLIP.walk || a.mv === CLIP.brisk || a.mv === CLIP.old) && rng() < 0.28) { wear(a, WEAR.tote, true); a.st = CLIP.idle; } // a cloth bag in the left hand, which then only hangs
  }
  /** a wheelchair, a stroller or a scooter: hands and pace follow from it */
  function giveAid(a: Ag, k: number) {
    a.aid = k; for (const b of [WEAR.phone, WEAR.cup, WEAR.tote]) wear(a, b, false); a.look.scale = 1; // the thing has one size: hands must meet it
    if (k === AID.chair) { a.mv = a.st = CLIP.chair; a.vd = 1.05 + rng() * 0.45; wear(a, WEAR.pack, false); } else if (k === AID.stroller) { a.mv = CLIP.push; a.st = CLIP.pushStand; a.vd = 1.05 + rng() * 0.25; } else { a.mv = a.st = CLIP.scoot; a.vd = 3 + rng() * 1.2; }
    a.v = a.vd * 0.9; a.amp = 1;
  }
  const usePhone = (a: Ag) => { wear(a, WEAR.tote, false); wear(a, WEAR.phone, true); wear(a, WEAR.cup, false); a.mv = CLIP.walkPhone; a.st = CLIP.phone; };
  function placeOnEdge(a: Ag, e: number, s: number, dir: number, lat: number) { a.e = e; a.s = s; a.dir = dir; a.lat = a.latT = lat; a.seg = sample(e, s, 1); a.x = px; a.z = pz; a.fx = tx * dir; a.fz = tz * dir; a.yaw = a.fixYaw = Math.atan2(a.fx, a.fz); a.y = floorAt(a.x, a.z, e); }
  /** a random mapped path point in the spawn ring, accepted by crowd weight; fills px/pz/tx/tz and returns the edge or -1 */
  let pe = -1, ps = 0;
  function pickPath(minD = 24, maxD = 125): boolean {
    const strip = P.x > STRIP.x0 - 60 && P.x < STRIP.x1 + 60 && Math.abs(P.z - STRIP.z) < 70;
    for (let tries = 0; tries < 10; tries++) {
      const ang = rng() < 0.55 ? Math.atan2(fwd.z, fwd.x) + (rng() - 0.5) * 2.2 : rng() * 6.2832, r = minD + rng() ** 1.6 * (maxD - minD); // more people near the rider than far away
      let x = P.x + Math.cos(ang) * r, z = P.z + Math.sin(ang) * r;
      if (strip && rng() < 0.5) { x = Math.max(STRIP.x0, Math.min(STRIP.x1, P.x + (rng() - 0.5) * 110)); z = STRIP.z + (rng() - 0.5) * 2 * STRIP.half; if (Math.hypot(x - P.x, z - P.z) < minD) continue; }
      const onStrip = x > STRIP.x0 && x < STRIP.x1 && Math.abs(z - STRIP.z) < STRIP.half, l = N!.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (!l) continue; const e = l[Math.floor(rng() * l.length)], s = rng() * N!.len[e]; if (checkEdge(e) !== 1) continue;
      sample(e, s, 1); if (inView(px, pz, 50) || spawnBlocked(px, pz)) continue; if (rng() > (0.1 + 0.9 * N!.busy(px, pz) ** 0.8) * (N!.kind[e] === 3 ? 0.55 : 1)) continue; if (crowd(px, pz, 6) >= (onStrip ? 3 : 2) + (rng() < 0.3 ? 1 : 0)) continue; pe = e; ps = s; return true;
    }
    return false;
  }
  // neighbour grid, rebuilt once a frame: 4 m cells hashed into 4096 buckets (collisions only cost an extra distance test)
  const GH = new Int32Array(4096), GN = new Int32Array(cap + 24), gcell = (ci: number, cj: number) => ((ci * 73856093) ^ (cj * 19349663)) & 4095;
  const buildGrid = () => { GH.fill(-1); for (let i = 0; i < ags.length; i++) { const a = ags[i]; if (!a.on) continue; const h = gcell(Math.floor(a.x / 4), Math.floor(a.z / 4)); GN[i] = GH[h]; GH[h] = i; } };
  const campusAt = (x: number, z: number) => N!.busy(x, z);
  /** people already within r metres: the spawner refuses a spot that is crowded, so corners do not fill up with one clump */
  const crowd = (x: number, z: number, r: number) => { let n = 0; const r2 = r * r, ci = Math.floor(x / 4), cj = Math.floor(z / 4), k = Math.ceil(r / 4); for (let di = -k; di <= k; di++) for (let dj = -k; dj <= k; dj++) for (let j = GH[gcell(ci + di, cj + dj)]; j >= 0; j = GN[j]) { const o = ags[j], dx = o.x - x, dz = o.z - z; if (dx * dx + dz * dz < r2) n++; } return n; };
  /** choose clothes, and choose again while somebody nearby already wears the same body and top layer */
  function dress(kind: Kind, campus: number, a: Ag, x: number, z: number) {
    for (let t = 0; t < 8; t++) {
      makeLook(rng, kind, campus, a.look); const c = a.look.c; let twins = 0;
      for (const o of ags) if (o !== a && o.on && o.look.arch === a.look.arch && Math.abs(o.x - x) < 60 && Math.abs(o.z - z) < 60) { const d = o.look.c; if (d[8] === c[8] && d[9] === c[9] && d[10] === c[10] && d[0] === c[0] && d[1] === c[1]) twins++; }
      if (!twins) return;
    }
  }
  function spawnWalker(): number {
    if (!pickPath()) return -1; const i = free(); if (i < 0) return -1; const a = ags[i], e = pe, c = campusAt(px, pz);
    const roll = rng(), dir = rng() < 0.5 ? 1 : -1, jogger = roll < 0.05 * (1.2 - c) && N!.kind[e] !== 2;
    dress(jogger ? 'jog' : 'walk', c, a, px, pz); seedAgent(a, jogger ? POSE.jog : POSE.walk, px, pz, 0); placeOnEdge(a, e, ps, dir, a.lane = 0.3 + rng() * 0.25);
    a.jog = jogger; a.vd = jogger ? 2.7 + rng() * 0.8 : (a.look.age === 3 ? 0.95 : a.look.age === 0 ? 1.1 : 1.15) + rng() * 0.45; a.v = a.vd * 0.9; a.rnd = rng(); habits(a);
    if (!jogger && rng() < 0.15 && hasPhone(a)) { usePhone(a); a.vd *= 0.82; }
    // now and then somebody in a wheelchair, with a stroller or on a scooter (counted, so that a small crowd does not have three)
    if (!jogger && rng() < 0.075) { let nc = 0, ns = 0, nk = 0; for (const o of ags) if (o.on) { if (o.aid === AID.chair) nc++; else if (o.aid === AID.stroller) ns++; else if (o.aid === AID.scooter) nk++; } const q = rng(), k = q < 0.3 ? AID.chair : q < 0.6 ? AID.stroller : AID.scooter, y = a.look.age; if ((k === AID.chair ? nc < 2 && !isSkirt(a.look) && !isCoat(a.look) : k === AID.stroller ? ns < 2 && y !== 1 : nk < 3 && y === 1 && !isSkirt(a.look))) { giveAid(a, k); if (k === AID.scooter) return i; } }
    // a second person walking beside: same edge, speed and direction, other side of the lane
    if (!jogger && rng() < 0.22) { const j = free(); if (j >= 0) { const b = ags[j]; dress('walk', c, b, px, pz); seedAgent(b, POSE.walk, px, pz, 0); placeOnEdge(b, e, ps, dir, 0); b.lead = i; a.mate = j; a.lat = a.latT = a.lane = GAP / 2; b.lat = b.latT = b.lane = -GAP / 2; b.vd = a.vd; b.v = a.v; b.jog = false; habits(b); } }
    else if (!jogger && !a.aid && a.mv !== CLIP.walkPhone && rng() < 0.12) { a.mv = a.look.age === 3 ? CLIP.old : CLIP.walk; wear(a, WEAR.cup, false); wear(a, WEAR.tote, false); if (a.st === CLIP.talkCup) a.st = CLIP.idle; addDog(i); }
    return i;
  }
  function addDog(owner: number) {
    const d = dogs.find((q) => !q.on); if (!d) return; d.on = true; d.owner = owner; d.rnd = rng(); d.breed = Math.floor(rng() * 3); d.tone = Math.floor(rng() * 4); d.scale = 0.93 + rng() * 0.14; d.off = 0.62 + rng() * 0.2; d.amp = 0; d.ph = rng();
    const a = ags[owner]; d.heel = d.tight = 0; d.x = a.x; d.z = a.z; d.yaw = a.yaw; d.lastX = a.x; d.lastZ = a.z; a.dog = dogs.indexOf(d);
  }
  /** one or two people standing on or beside a path, talking, looking at a phone, or waiting */
  let grpNo = 0;
  function spawnStander(): number {
    if (!pickPath(26, 110)) return -1; const e = pe; if (N!.cross[e] || N!.bridge[e] || surf(px, pz) === 0) return -1; /* nobody stops to chat or read on a crossing */ const c = campusAt(px, pz), i = free(); if (i < 0) return -1; const dir = rng() < 0.5 ? 1 : -1, a = ags[i], w = N!.w[e];
    const side = rng() < 0.5 ? 1 : -1, lat = side * Math.max(0, Math.min(w / 2 - 0.15, 1.1)), sx = px + -tz * dir * lat, sz = pz + tx * dir * lat, sc = surf(sx, sz), okSpot = sc >= 0 && !BAD_SURF[sc] && blocked(sx, sz) === 0 && (N!.w[e] >= 2 || sc === 7 || sc === 8 || sc === 5 || sc === 6) && solids.free(sx, sz, 0.35);
    const l = okSpot ? lat : 0; if (!l && !solids.free(px, pz, 0.35)) return -1; dress('stand', c, a, sx, sz); const talk = rng() < 0.62;
    seedAgent(a, talk ? POSE.talk : rng() < 0.7 ? POSE.phone : POSE.idle, px, pz, 0); placeOnEdge(a, e, ps, dir, l); a.x = px + -tz * dir * l; a.z = pz + tx * dir * l; a.hold = ctx.time + 25 + rng() * 80; a.vd = 1.2 + rng() * 0.3; a.lane = l; habits(a); if (a.pose === POSE.phone) { if (hasPhone(a)) usePhone(a); else a.pose = POSE.idle; }
    if (talk) { // partner stands 1.1 m away, facing each other
      const j = free(); if (j < 0) return i; const b = ags[j], ang = (a.rnd > 0.5 ? 0 : Math.PI) + Math.atan2(tx, tz) + (rng() - 0.5) * 0.8, ox = a.x + Math.sin(ang) * 1.05, oz = a.z + Math.cos(ang) * 1.05;
      if (blocked(ox, oz) !== 0 || BAD_SURF[surf(ox, oz)] || !(surf(ox, oz) >= 0) || spawnBlocked(ox, oz) || !solids.free(ox, oz, 0.35)) { if (hasPhone(a)) { a.pose = POSE.phone; usePhone(a); } else a.pose = POSE.idle; return i; }
      dress('stand', c, b, ox, oz); seedAgent(b, rng() < 0.6 ? POSE.talk : POSE.idle, ox, oz, ang + Math.PI); b.e = -1; b.hold = 0; a.hold = 0; a.fixYaw = a.yaw = ang; b.frozen = a.frozen = true;
      b.fixYaw = b.yaw = ang + Math.PI; b.fx = Math.sin(b.yaw); b.fz = Math.cos(b.yaw); a.fx = Math.sin(a.yaw); a.fz = Math.cos(a.yaw); a.e = -1; // free-standing pair: no edge, fixed spots
      a.pose = POSE.talk; a.rnd = rng(); b.rnd = rng(); habits(b); a.st = has(a, WEAR.cup) ? CLIP.talkCup : CLIP.talk; b.st = has(b, WEAR.cup) ? CLIP.talkCup : rng() < 0.72 ? CLIP.listen : CLIP.talk; if (b.st !== CLIP.talk) b.pose = POSE.idle; a.grp = b.grp = ++grpNo;
      if (rng() < 0.45) { // a third one closes the circle; the first two open up toward them
        const k = free(), sd = rng() < 0.5 ? 1 : -1, hx = Math.cos(ang) * sd, hz = -Math.sin(ang) * sd, cx = (a.x + ox) / 2 + hx * 0.92, cz = (a.z + oz) / 2 + hz * 0.92, sf = surf(cx, cz);
        if (k >= 0 && blocked(cx, cz) === 0 && sf >= 0 && !BAD_SURF[sf] && !spawnBlocked(cx, cz) && solids.free(cx, cz, 0.35)) { const q = ags[k], y = Math.atan2(-hx, -hz); dress('stand', c, q, cx, cz); seedAgent(q, POSE.idle, cx, cz, y); q.frozen = true; q.rnd = rng(); habits(q); q.st = has(q, WEAR.cup) ? CLIP.talkCup : CLIP.listen; q.grp = grpNo; for (const o of [a, b]) o.fixYaw = o.yaw = o.yaw + wrap(Math.atan2(cx - o.x, cz - o.z) - o.yaw) * 0.4; }
      }
    }
    return i;
  }
  function nearestPathDir(x: number, z: number): number {
    let best = 1e9, bx = x, bz = z; const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const l = N!.cells.get(cellKey(ci + di, cj + dj)); if (l) for (const e of l) { const p = N!.pts[e]; for (let k = 0; k < p.length; k += 2) { const d = (p[k] - x) ** 2 + (p[k + 1] - z) ** 2; if (d < best) { best = d; bx = p[k]; bz = p[k + 1]; } } } }
    return Math.atan2(bx - x, bz - z);
  }
  function spawnSitter(): number {
    if (!benches.length) return -1;
    for (let tries = 0; tries < 12; tries++) {
      const b = benches[Math.floor(rng() * benches.length)], d = Math.hypot(b.x - P.x, b.z - P.z); if (b.taken || d < 30 || d > 130 || inView(b.x, b.z, 55) || blocked(b.x, b.z) !== 0 || spawnBlocked(b.x, b.z)) continue;
      if (rng() > 0.15 + 0.7 * campusAt(b.x, b.z)) continue; const i = free(); if (i < 0) return -1; const a = ags[i]; let yaw = b.face; if (!Number.isFinite(yaw)) yaw = nearestPathDir(b.x, b.z);
      dress('stand', campusAt(b.x, b.z), a, b.x, b.z); seedAgent(a, POSE.bench, b.x + Math.sin(yaw) * 0.1 + Math.cos(yaw) * (rng() < 0.5 ? 0.3 : -0.3), b.z + Math.cos(yaw) * 0.1 - Math.sin(yaw) * 0, yaw); a.bench = benches.indexOf(b); b.taken = true; wear(a, WEAR.pack, false); wear(a, WEAR.tote, false); { const q = rng(); a.st = q < 0.4 && hasPhone(a) ? CLIP.benchPhone : q < 0.62 ? CLIP.benchLean : CLIP.bench; wear(a, WEAR.phone, a.st === CLIP.benchPhone); } return i;
    }
    return -1;
  }
  const dbg: { lawnCalls: number; lawnMade: number; sitCalls: number; sitMade: number; bike: typeof ctx.player | null } = { lawnCalls: 0, lawnMade: 0, sitCalls: 0, sitMade: 0, bike: null };
  function spawnLawn(): number {
    dbg.lawnCalls++;
    const sites: number[][] = [...QUADS, ...N!.parks.map((q) => [q[0], q[1], 40, 40])].filter((q) => Math.hypot(q[0] - P.x, q[1] - P.z) < 150 + q[3] / 2); if (!sites.length) return -1; for (let tries = 0; tries < 12; tries++) {
      const q = sites[Math.floor(rng() * sites.length)], x = q[0] + (rng() - 0.5) * q[2] * 0.85, z = q[1] + (rng() - 0.5) * q[3] * 0.85, d = Math.hypot(x - P.x, z - P.z); if (d < 30 || d > 135 || inView(x, z, 55) || spawnBlocked(x, z)) continue;
      const c = surf(x, z); if ((c !== 7 && c !== 8) || blocked(x, z) !== 0 || !solids.free(x, z, 1.4) || rng() > 0.25 + 0.75 * campusAt(x, z)) continue;
      const n = 1 + Math.floor(rng() * 3), spin = rng() * 6.2832; let made = -1;
      for (let k = 0; k < n; k++) {
        const i = free(); if (i < 0) break; const ang = spin + (k / n) * 6.2832, ox = x + Math.cos(ang) * 1.3, oz = z + Math.sin(ang) * 1.3, c2 = surf(ox, oz); if ((c2 !== 7 && c2 !== 8) || !solids.free(ox, oz, 0.5) || spawnBlocked(ox, oz)) continue;
        const a = ags[i]; dress('stand', 0.9, a, ox, oz); seedAgent(a, rng() < 0.55 ? POSE.lawnA : POSE.lawnB, ox, oz, Math.atan2(x - ox, z - oz) + (rng() - 0.5) * 0.7); made = i; wear(a, WEAR.pack, false);
      }
      if (made >= 0) { dbg.lawnMade++; return made; }
    }
    return -1;
  }
  function despawn(i: number) { const a = ags[i]; if (!a.on) return; a.on = false; elapsed[i] = 0; if (a.bench >= 0 && benches[a.bench]) benches[a.bench].taken = false; if (a.dog >= 0) dogs[a.dog].on = false; for (const b of ags) { if (b.on && b.lead === i) b.lead = -1; if (b.mate === i) b.mate = -1; } a.mate = -1; }

  // ---- movement
  /** Nobody stands in the rider, in the camera or between the two. Sets (sx0_, sz0_) to this frame's step out of the way and returns true when one is needed. */
  let sx0_ = 0, sz0_ = 0;
  function clearOf(x: number, z: number, dt: number, bike: typeof ctx.player): boolean {
    const sp = Math.abs(bike.speed), bx = bike.pos.x, bz = bike.pos.z, ex = cam.position.x - bx, ez = cam.position.z - bz, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - bx) * ex + (z - bz) * ez) / L2));
    // nearest point of the rider-to-camera line, with a wider berth at the two ends
    let ox = x - bx - ex * t, oz = z - bz - ez * t, d = Math.hypot(ox, oz), R = t > 0.75 ? 1.7 : sp > 0.3 ? Math.min(2.5, 1.3 + 0.22 * sp) : t > 0 ? 1.0 : 1.2;
    const rd = Math.hypot(x - bx, z - bz), RB = sp > 0.3 ? Math.min(2.5, 1.3 + 0.22 * sp) : 1.2;
    if (rd < RB && RB - rd > R - d) { ox = x - bx; oz = z - bz; d = rd; R = RB; }
    if (d >= R) return false;
    const gap = d; if (d < 0.05) { ox = -ez; oz = ex; d = Math.hypot(ox, oz) || 1; } // on the line itself: any side will do
    let ux = ox / d, uz = oz / d;
    if (sp > 0.3) { // a moving bike: out of its line sideways, not along in front of it; with a wall on that side, across to the other
      const hx = Math.sin(bike.heading), hz = -Math.cos(bike.heading), ah = (x - bx) * hx + (z - bz) * hz, pp = (x - bx) * -hz + (z - bz) * hx;
      if (ah > -0.4) { let s = pp >= 0 ? 1 : -1; const fx = bx + hx * ah, fz = bz + hz * ah, room = (k: number) => blocked(fx - hz * k * R, fz + hx * k * R) !== 1 && blocked(fx - hz * k * R * 0.55, fz + hx * k * R * 0.55) !== 1; if (!room(s) && room(-s)) s = -s; /* judged from the bike's line, not from where the person stands: no swinging between two sides */ ux = -hz * s * 0.97 + hx * 0.24; uz = hx * s * 0.97 + hz * 0.24; }
    }
    if (blocked(x + ux * 0.5, z + uz * 0.5) === 1) { const q = ux; ux = -uz; uz = q; if (blocked(x + ux * 0.5, z + uz * 0.5) === 1) { ux = -ux; uz = -uz; } }
    const st = Math.min((sp > 0.3 ? 9 : 2.2) * dt + (sp > 0.3 ? 0.05 : 0), R + 0.1 - gap); sx0_ = ux * st; sz0_ = uz * st; return true;
  }
  let lx = 0, lz = 0; const waiters = new Map<number, number>();
  /** choose the edge to take at the far end of the current one (-2 = turn round) so a kerb stop can be planned before reaching it */
  function planNext(a: Ag) {
    const e = a.e, node = a.dir > 0 ? N!.b[e] : N!.a[e], list = N!.adj.get(node); let best = -2, bw = 0, bd = 0;
    if (list) for (const c of list) {
      if (c === e || checkEdge(c) !== 1) continue; const d = N!.a[c] === node ? 1 : -1; sample(c, d > 0 ? 0.2 : N!.len[c] - 0.2, 1); const dot = tx * d * a.fx + tz * d * a.fz; // how straight on
      const w = Math.exp(2.2 * dot) * (N!.cross[c] ? (waiters.get(c) ?? 0) >= 3 ? 0.1 : 0.55 : 1) * (N!.kind[c] === 1 ? 0.5 : 1) * rng(); /* a crowded kerb sends people another way */ if (dot > -0.6 && w > bw) { bw = w; best = c; bd = d; }
    }
    a.nextE = best; a.nextDir = bd; a.waitT = ctx.time;
  }
  function nextEdge(a: Ag) {
    if (a.nextE === -1) planNext(a); const e = a.e, c = a.nextE; a.nextE = -1; a.waitE = -1;
    if (c < 0) { a.dir = -a.dir; a.s = a.dir > 0 ? 0.01 : N!.len[e] - 0.01; a.seg = 1; return; }
    a.e = c; a.dir = a.nextDir; a.s = a.dir > 0 ? 0 : N!.len[c]; a.seg = 1;
  }
  /** Trunks, posts, parked cars and railings on the next metres: remembers the one that comes closest to somebody (or to a pair, counted as one wide body). They walk round it. */
  let lo = 9; const lookFor = { x: 0, z: 0, fx: 0, fz: 1, mid: 0, far: 0, l: 0, r: 0 };
  const seeSolid = (kind: 0 | 1, d: number[], i: number) => {
    const q = lookFor; let x = d[i], z = d[i + 1], r = 0.04; if (kind) { const ex = d[i + 2] - x, ez = d[i + 3] - z, t = Math.max(0, Math.min(1, ((q.x + q.fx * 0.9 - x) * ex + (q.z + q.fz * 0.9 - z) * ez) / (ex * ex + ez * ez || 1))); x += ex * t; z += ez * t; } else r = d[i + 2];
    const dx = x - q.x, dz = z - q.z, f = dx * q.fx + dz * q.fz; if (f < -0.4 - r || f > q.far + r) return; const l = dz * q.fx - dx * q.fz, g = Math.abs(l - q.mid) - r; if (g < lo) { lo = g; q.l = l; q.r = r; }
  };
  /** clear width on both sides of mid (metres to the right), up to far metres ahead */
  function clearAhead(a: Ag, mid: number, far: number): number { lo = 9; const q = lookFor; q.x = a.x; q.z = a.z; q.fx = a.fx; q.fz = a.fz; q.mid = mid; q.far = far; solids.near(a.x + a.fx * far * 0.5, a.z + a.fz * far * 0.5, far * 0.5 + 0.6, seeSolid); return lo; }
  function lookOut(a: Ag) { const pair = a.mate >= 0, half = pair ? 0.32 + GAP / 2 : 0.32; if (clearAhead(a, pair ? -GAP / 2 : 0, a.v > 2 ? 4 : 2.6) < half) { a.oL = a.lat + lookFor.l; a.oR = lookFor.r + half; a.oT = ctx.time + 0.7; } }
  const bikeOf = () => (dbg.bike ?? ctx.player) as typeof ctx.player;
  const elapsed = new Float64Array(ags.length);
  function stepAgent(a: Ag, i: number, dt: number) {
    const bike = bikeOf();
    const moving = a.e >= 0 && (a.pose <= POSE.jog);
    if (a.e >= 0 && a.hold > 0 && ctx.time > a.hold && a.pose >= POSE.idle && a.pose <= POSE.phone) { a.pose = POSE.walk; a.hold = 0; }
    if (a.lead >= 0) { // companion: copy the leader's place on the path
      const L = ags[a.lead]; if (!L.on) a.lead = -1; else { a.e = L.e; a.dir = L.dir; a.s = L.s - L.dir * 0.12; a.seg = L.seg; a.v = L.v; a.amp = L.amp; a.lat = a.latT = L.lat - GAP; a.jog = false; a.pose = L.pose; a.vd = L.vd; }
    }
    if (a.e >= 0 && (a.lead < 0 || ags[a.lead]?.on)) {
      const w = N!.w[a.e] / 2; let want = moving ? a.vd : 0;
      // approaching the end of the edge: plan the turn, and if it is a street crossing that is not open, stop one metre short of the kerb
      const left = a.dir > 0 ? N!.len[a.e] - a.s : a.s; if (left < 3 && a.nextE === -1 && a.lead < 0) planNext(a);
      let kerb = false; const stopD = 1 + a.rnd * 2.4; // people stop at different distances short of the kerb, so a red light makes a loose group and not a pile
      if (a.nextE >= 0 && N!.cross[a.nextE] && a.lead < 0 && !(crossOk(a.nextE) || ctx.time - a.waitT > 80)) { if (ctx.time - a.waitT > 10 && (waiters.get(a.nextE) ?? 0) >= 4 && a.rnd < 0.4) a.nextE = -2; /* long queue: give up and turn round */ else kerb = true; want = Math.min(want, Math.max(0, left - stopD) * 1.6); }
      a.waitE = kerb && left < stopD + 0.15 ? a.nextE : -1;
      // others on the path: slow behind, step to the side
      let push = 0; const rx = -a.fz, rz = a.fx;
      if (a.dist < 70) for (let di = -1, ci = Math.floor(a.x / 4), cj = Math.floor(a.z / 4); di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let jj = GH[gcell(ci + di, cj + dj)]; jj >= 0; jj = GN[jj]) { // far people are a few pixels tall: skip their courtesy
        const o = ags[jj]; if (o === a || o.dist > 80) continue; const dx = o.x - a.x, dz = o.z - a.z; if (dx * dx + dz * dz > 7) continue;
        if (a.lead >= 0 ? o === ags[a.lead] : o.lead === i) continue; const f = dx * a.fx + dz * a.fz, l = dx * rx + dz * rz; if (f < -0.3 || f > 2.4 || Math.abs(l) > 0.85) continue;
        const same = o.fx * a.fx + o.fz * a.fz, still = o.v < 0.2; // someone standing is passed on the side at a walk; only a person ahead of me in my own lane slows me
        push += (l > 0 ? -1 : 1) * (still ? 0.9 : 0.5); if (f < 1.6 && a.lead < 0 && Math.abs(l) < (still ? 0.5 : 0.85) && (same > 0.3 || (still && same > -0.5))) want = Math.min(want, Math.max(still ? 0.5 : 0.15, o.v * 0.95 - (f < 1 ? 0.5 : 0)));
      }
      // a rider standing or crawling in my way is passed on one side, or waited for; after a few seconds turn back
      if (bike.speed <= 1) {
        const dx = bike.pos.x - a.x, dz = bike.pos.z - a.z, f = dx * a.fx + dz * a.fz, l = dx * rx + dz * rz;
        const far = a.v > 2 ? a.v * 1.3 : 0; if (far && f > 0 && f < 1.6 + far && Math.abs(l) < 1.3) { push += (l > 0 ? -1 : 1) * 1.8; want = Math.min(want, 1.2); } // runners and scooters see it earlier: they need the room
        if (f > -0.3 && f < 3 && Math.abs(l) < 1.1) { push += (l > 0 ? -1 : 1) * 1.6; if (f < 1.8 && Math.abs(l) < 0.85) { want = Math.min(want, f < 1.2 ? 0 : 0.5); if (a.lead < 0 && (a.heldT += dt) > 3) { a.heldT = 0; a.dir = -a.dir; a.seg = 1; a.nextE = -1; a.fx = -a.fx; a.fz = -a.fz; } } }
      }
      a.push += (push - a.push) * Math.min(1, dt * 4);
      // the bike is coming: stop short and step to whichever side is clear
      let dodge = 0; const bx = a.x - bike.pos.x, bz = a.z - bike.pos.z, bd = Math.hypot(bx, bz);
      if (bd < 16 && bike.speed > 1) {
        const bfx = Math.sin(bike.heading), bfz = -Math.cos(bike.heading), ahead = bx * bfx + bz * bfz, perp = bx * -bfz + bz * bfx;
        if (ahead > -1 && ahead < 15 && Math.abs(perp) < 2.6) {
          if (ctx.time > a.dodgeT) { const side = -(bx * rx + bz * rz); a.dodgeDir = Math.abs(side) < 0.5 ? (a.lat >= 0 ? 1 : -1) : side > 0 ? -1 : 1; } a.dodgeT = ctx.time + 1.2; // keep one choice, no dithering
          let amt = Math.min(1.3, w + 0.6); const ex = a.x + rx * a.dodgeDir * (amt - a.dodgeDir * a.lat), ez = a.z + rz * a.dodgeDir * (amt - a.dodgeDir * a.lat), sc = surf(ex, ez);
          if (sc < 0 || BAD_SURF[sc] || blocked(ex, ez) !== 0) amt = Math.max(0.2, w - 0.12); // no room beside the path: hug its edge instead of stepping into the road
          dodge = a.dodgeDir * amt; if (bd < 8) want *= 0.5;
          if (ahead < 5 && ahead > -0.6 && Math.abs(perp) < 1.7) want = 0; // not enough room beside the rider yet: stop and let the bike pass with a metre to spare (K9)
        }
      }
      if (a.lead < 0 && a.dist < 45 && a.v > 0.1 && (frameNo + i) % 15 === 0) lookOut(a);
      let lim = w + (dodge !== 0 ? 1.4 : -0.1), tgt = dodge !== 0 ? dodge : a.lane + a.push + (a.waitE >= 0 ? (a.rnd - 0.5) * Math.min(2.2, w * 1.6) : 0);
      if (ctx.time < a.oT) { const c = a.mate >= 0 ? -GAP / 2 : 0, m = tgt + c - a.oL, far = lim + 0.4 - c; if (Math.abs(m) < a.oR) { let sd = m >= 0 ? 1 : -1; if (Math.abs(a.oL + sd * a.oR) > far && Math.abs(a.oL - sd * a.oR) <= far) sd = -sd; tgt = a.oL - c + sd * a.oR; lim += 0.4; } }
      a.latT = Math.max(a.mate >= 0 ? Math.min(lim, GAP - lim) : -lim, Math.min(lim, tgt));
      if (a.v > 0.1 && a.dist < 60 && a.lead < 0 && a.latT !== 0) { // a wall of the raster in the next metres: take the side step back before getting there, at walking speed (the check further down only keeps one out of the wall)
        sample(a.e, Math.min(N!.len[a.e], Math.max(0, a.s)), a.seg); const fx = a.dir * tx, fz = a.dir * tz; let f = 1;
        for (const d of [0.7, 1.4]) { const ax = px + fx * d, az = pz + fz * d; let g = 1; while (g > 0 && blocked(ax - fz * a.latT * g, az + fx * a.latT * g) === 1) g -= 0.25; f = Math.min(f, Math.max(0, g)); }
        if (f < 1) a.latT *= f;
      }
      if (a.lead < 0) a.v += Math.max(-2.6 * dt, Math.min(1.1 * dt, want - a.v));
      if (a.v > 0.01 && a.lead < 0) {
        const s0 = a.s; a.s += a.dir * a.v * dt * (N!.cross[a.e] ? 1.1 : 1);
        if (kerb && (a.dir > 0 ? N!.len[a.e] - a.s : a.s) < stopD) { a.s = s0; a.v = 0; } // the stop distance is only for a loose group: who is nearer to the kerb already (a short edge, a light that just changed) stops there, still on the sidewalk, and neither jumps nor slides back
        else if (a.s < 0 || a.s > N!.len[a.e]) nextEdge(a);
      }
      a.lat += Math.max(-1.1 * dt, Math.min(1.1 * dt, a.latT - a.lat));
      a.seg = sample(a.e, Math.min(N!.len[a.e], Math.max(0, a.s)), a.seg); const sx = a.dir * tx, sz = a.dir * tz; lx = -sz; lz = sx;
      if (a.pe >= 0 && (a.pe !== a.e || a.pd !== a.dir)) { // new edge, or turned round: the side offset is counted from the new direction, so carry the place over; what is left fades out as a step to the side
        const w0 = w + 1.4, ux = a.x - px, uz = a.z - pz; if (a.lead < 0) a.lat = Math.max(-w0, Math.min(w0, ux * lx + uz * lz));
        a.off = ux - lx * a.lat; a.offz = uz - lz * a.lat;
      }
      a.pe = a.e; a.pd = a.dir;
      let X = px + lx * a.lat + a.off, Z = pz + lz * a.lat + a.offz;
      { // clearance: the step away is a world-space offset, so it also works for people who walk across the rider's line, for companions and for followers
        if (clearOf(X, Z, dt, bike)) { a.off += sx0_; a.offz += sz0_; const l = Math.hypot(a.off, a.offz); if (l > 3.2) { a.off *= 3.2 / l; a.offz *= 3.2 / l; } X = px + lx * a.lat + a.off; Z = pz + lz * a.lat + a.offz; }
        else if (Math.hypot(X - bike.pos.x, Z - bike.pos.z) > 3.5) { const k = 1 - Math.min(1, dt * 0.8); a.off *= k; a.offz *= k; }
      }
      if (a.lead >= 0) { const L = ags[a.lead], dx = X - L.x, dz = Z - L.z, d = Math.hypot(dx, dz); if (d < 0.62) { const k = d > 0.05 ? (0.62 - d) / d : 0, sx2 = d > 0.05 ? dx * k : -lx * 0.62, sz2 = d > 0.05 ? dz * k : -lz * 0.62; a.off += sx2; a.offz += sz2; X += sx2; Z += sz2; } } // whoever steps aside for a bike does not step into the one beside
      if (N!.bridge[a.e]) { const d = (X - px) * lx + (Z - pz) * lz, m = Math.max(0.3, w - 0.15), c = Math.max(-m, Math.min(m, d)); X += lx * (c - d); Z += lz * (c - d); } // nobody steps over the side of a bridge, also not for a bike
      else if (surf(X, Z) === WATER && surf(px, pz) !== WATER) { X = px; Z = pz; a.off = a.offz = 0; a.lat = 0; }
      if (blocked(X, Z) === 1 && blocked(a.x, a.z) === 0 && Math.hypot(a.x - bike.pos.x, a.z - bike.pos.z) < 6 && Math.hypot(a.x - px, a.z - pz) < 3.4) { X = a.x; Z = a.z; a.off = X - px - lx * a.lat; a.offz = Z - pz - lz * a.lat; } // a wall behind somebody who makes room: stay there, never back in front of the bike
      if (blocked(X, Z) === 1) { // a wall at the side: take back only as much of the side step as the wall asks for. (Snapping to the centre line moved the walker by the whole offset, and the courtesy step sent it into the wall again a moment later: a jump of 0.4 to 0.9 m every second or two.)
        const dX = X - px, dZ = Z - pz; let f = 0.9; while (f > 0 && blocked(px + dX * f, pz + dZ * f) === 1) f -= 0.1; f = Math.max(0, f);
        X = px + dX * f; Z = pz + dZ * f; a.lat *= f; a.latT = a.lat; a.off *= f; a.offz *= f; if (a.lead < 0) a.lane *= f; else { const L = ags[a.lead], d = Math.hypot(X - L.x, Z - L.z); if (d < 0.62) { X -= sx * (0.62 - d); Z -= sz * (0.62 - d); } /* in single file */ }
        if (blocked(X, Z) === 1) a.chk = -1; // a path inside a footprint: retire
      }
      a.go += (Math.min(a.v + 0.8, Math.hypot(X - a.x, Z - a.z) / Math.max(dt, 1e-3)) - a.go) * Math.min(1, dt * 9); a.x = X; a.z = Z; if (a.v > 0.1 || a.waitE >= 0) { a.fx += (sx - a.fx) * Math.min(1, dt * 6); a.fz += (sz - a.fz) * Math.min(1, dt * 6); const l = Math.hypot(a.fx, a.fz) || 1; a.fx /= l; a.fz /= l; a.fixYaw = Math.atan2(a.fx, a.fz); }
      // a person waiting at the kerb watches the traffic: face along the crossing
      a.ph += (a.go * dt) / (CYCLE[a.mv] * a.look.scale * a.look.gz * (M ? M.rigs[a.look.arch].stride : 1)); a.ph -= Math.floor(a.ph);
    } else { if (a.lead === -1 && a.e < 0) a.v = 0; a.go = a.v; }
    a.dist < 60 && (a.spin += a.go * dt); a.amp = a.aid === AID.chair || a.aid === AID.scooter ? 1 : a.amp + ((a.go > 0.15 ? 1 : 0) - a.amp) * Math.min(1, dt * 5); // a chair or scooter that stands keeps its pose: the loop only runs with the metres rolled
    a.yaw += wrap(a.fixYaw - a.yaw) * Math.min(1, dt * (a.e >= 0 ? 7 : 4));
    if (a.dist < 60) a.y += (floorAt(a.x, a.z, a.e) - a.y) * Math.min(1, dt * 20); else if (((frameNo + i) & 3) === 0) a.y = floorAt(a.x, a.z, a.e); // distant people: ground height every 4th frame
  }
  /** a dog stands on free ground: no trunk, post, rail or wall within 0.2 m */
  const dogFree = (x: number, z: number) => solids.free(x, z, 0.2);
  /** the leash from the hand to the dog goes through a trunk, post, rail or wall */
  let hitL = false;
  const seeLeash = (kind: 0 | 1, d: number[], i: number) => { const q = lookFor; // lookFor.x,z = hand, fx,fz = vector to the dog
    const ex = q.fx, ez = q.fz, l2 = ex * ex + ez * ez || 1;
    if (!kind) { const t = Math.max(0, Math.min(1, ((d[i] - q.x) * ex + (d[i + 1] - q.z) * ez) / l2)); if (Math.hypot(q.x + ex * t - d[i], q.z + ez * t - d[i + 1]) < d[i + 2] + 0.03) hitL = true; return; }
    const cx = d[i + 2] - d[i], cz = d[i + 3] - d[i + 1], den = ex * cz - ez * cx; if (Math.abs(den) < 1e-9) return; const t = ((d[i] - q.x) * cz - (d[i + 1] - q.z) * cx) / den, u = ((d[i] - q.x) * ez - (d[i + 1] - q.z) * ex) / den; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) hitL = true;
  };
  function leashHits(hx: number, hz: number, x: number, z: number): boolean { const q = lookFor; q.x = hx; q.z = hz; q.fx = x - hx; q.fz = z - hz; hitL = false; solids.near((hx + x) / 2, (hz + z) / 2, Math.hypot(q.fx, q.fz) / 2 + 0.1, seeLeash); return hitL; }
  function stepDog(d: Dog, k: number, dt: number) {
    const o = ags[d.owner]; if (!o.on || o.dog !== k) { d.on = false; return; }
    // trot a little ahead and to the right of the owner, sniffing to a stop now and then
    const t = ctx.time * 0.31 + d.rnd * 30, rx = -o.fz, rz = o.fx;
    // where a post, a tree, a wall or a railing would come between the two, and on a bridge, the dog walks right behind: both pass on the same side
    if ((frameNo + k * 5) % 12 === 0 && o.dist < 85 && (o.e >= 0 && N!.bridge[o.e] || clearAhead(o, d.off / 2, 4) < d.off / 2 + 0.2)) d.tight = ctx.time + 1.2;
    d.heel += Math.max(-dt * 0.8, Math.min(dt * 1.3, (ctx.time < d.tight ? 1 : 0) - d.heel)); const ahead = (0.8 + 0.7 * Math.sin(t) + 0.3 * Math.sin(t * 2.3)) * (1 - d.heel) - 0.8 * d.heel, side = d.off + (0.12 - d.off) * d.heel, tx2 = o.x + o.fx * ahead + rx * side, tz2 = o.z + o.fz * ahead + rz * side;
    const nx = d.x + (tx2 - d.x) * Math.min(1, dt * 5), nz = d.z + (tz2 - d.z) * Math.min(1, dt * 5), sp = Math.hypot(nx - d.x, nz - d.z) / Math.max(dt, 1e-4);
    if (blocked(nx, nz) !== 1) {
      // nothing but free ground under a dog, and a leash that crosses nothing: a step into a post, a trunk, a wall or a rail is not taken (the dog tucks in behind the owner for a moment instead)
      const sc = o.look.scale, hx = o.x - o.fz * 0.27 * sc + o.fx * 0.06, hz = o.z + o.fx * 0.27 * sc + o.fz * 0.06;
      if (o.dist > 100 || (dogFree(nx, nz) && !leashHits(hx, hz, nx, nz))) { d.x = nx; d.z = nz; }
      else if (!dogFree(d.x, d.z) || leashHits(hx, hz, d.x, d.z)) { d.x = nx; d.z = nz; d.tight = ctx.time + 1.2; } // already inside something, or the leash already crosses it (the owner turned, or walked past): go on toward the heel place, never stand there held
      else { d.tight = ctx.time + 1.2; const mx = d.x + (nx - d.x) * 0.5, mz = d.z + (nz - d.z) * 0.5; if (dogFree(mx, mz) && !leashHits(hx, hz, mx, mz)) { d.x = mx; d.z = mz; } }
    } d.y = floorAt(d.x, d.z, o.e);
    d.amp += (Math.min(1, sp / 0.5) - d.amp) * Math.min(1, dt * 8); d.trot += ((sp > 1.35 ? 1 : 0) - d.trot) * Math.min(1, dt * 3); d.ph += (sp * dt) / (dogSet ? dogSet.cycle(d.breed, d.trot) * d.scale : 1); d.ph -= Math.floor(d.ph);
    if (sp > 0.2) d.yaw += wrap(Math.atan2(nx - d.lastX, nz - d.lastZ) - d.yaw) * Math.min(1, dt * 8); d.lastX = d.x; d.lastZ = d.z;
  }

  /** where the eyes go: to a rider who comes close, to whoever speaks in the group, now and then to something at the side. Only the head turns, and only as far as a neck does */
  function gaze(a: Ag, dt: number) {
    const b = bikeOf(), dx = b.pos.x - a.x, dz = b.pos.z - a.z, d = Math.hypot(dx, dz), onPhone = has(a, WEAR.phone); let to = 0;
    const toward = (x: number, z: number) => wrap(Math.atan2(x, z) - a.yaw), sees = onPhone ? 4.5 : 8 + a.rnd * 5, y = toward(dx, dz);
    if (d < sees && Math.abs(y) < 1.9) to = Math.max(-1.05, Math.min(1.05, y)) * (d < 5 ? 1 : 0.85);
    else if (a.grp) { let n = 0, sx = 0, sz = 0; const talker = Math.floor(ctx.time / 3.4 + a.grp * 0.37); for (const o of ags) if (o.on && o.grp === a.grp && o !== a) { if (n === 0 || (talker + n) % 2 === 0) { sx = o.x - a.x; sz = o.z - a.z; } n++; } if (n) to = Math.max(-0.9, Math.min(0.9, toward(sx, sz))); }
    else if (!onPhone) { const t = Math.floor(ctx.time / 2.7 + a.rnd * 9), h = Math.sin(t * 12.9898 + a.rnd * 78.233) * 43758.5453, r = h - Math.floor(h); to = r < 0.3 ? (r - 0.15) * 4.2 : 0; }
    a.turnT = to; a.turn += (to - a.turn) * Math.min(1, dt * 3.6);
  }
  // ---- per frame
  /** writes one instance: where, which clips (moving, still, phase, blend), what is worn */
  function emit(l: Lod, look: Look, m16: ArrayLike<number> | null, x: number, y: number, z: number, yaw: number, mc: number, sc: number, ph: number, amp: number, rnd: number, isFar: boolean, fade: number, turn = 0) {
    const k = l.n++, m = l.mat, o = k * 16, s = isFar ? look.scale * (archH[look.arch] / farH.v) : look.scale, wide = isFar ? (look.fem ? 0.94 : 1.03) * (look.arch === 2 || look.arch === 6 ? 1.1 : 1) : 1;
    if (m16) for (let j = 0; j < 16; j++) m[o + j] = j < 12 ? m16[j] * (isFar ? s / look.scale : 1) : m16[j];
    else { const c = Math.cos(yaw) * s, sn = Math.sin(yaw) * s; m[o] = c; m[o + 1] = 0; m[o + 2] = -sn; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = sn; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1; }
    const q = k * 4; l.pose[q] = mc; l.pose[q + 1] = sc; l.pose[q + 2] = ph; l.pose[q + 3] = amp; l.body[q] = m16 ? 1 : look.gx * wide; l.body[q + 1] = m16 ? 1 : look.gz * wide; l.body[q + 2] = rnd; l.body[q + 3] = look.flags + 512 * Math.round(fade * 16) + 16384 * Math.round(31 + 31 * Math.max(-1, Math.min(1, turn / 1.3)));
    for (let j = 0; j < 4; j++) for (let b = 0; b < 4; b++) l.c[j][q + b] = look.c[j * 4 + b];
  }
  const put = (l: Lod, a: Ag, look: Look, isFar = false, fade = 1) => emit(l, look, null, a.x, a.y, a.z, a.yaw, a.mv, a.st, a.ph, a.amp, a.rnd, isFar, fade, a.turn);
  // ---- the riders of the other bicycles: same bodies, cycling clip, on the bike that people_ride.ts draws
  const rM = new THREE.Matrix4(), rQ = new THREE.Quaternion(), rE = new THREE.Euler(), rV = new THREE.Vector3(), rS = new THREE.Vector3(1, 1, 1);
  function riders(cut: number) {
    bikes.begin(); let nr = 0; RIDERS_DRAWN.at = ctx.time;
    for (const r of RIDERS) {
      if (!r.on || !M) continue; const dx = r.x - cam.position.x, dz = r.z - cam.position.z, d = Math.hypot(dx, dz); if (d > LOD_D[2] || (d > 6 && (dx * fwd.x + dz * fwd.z) / d < cut)) { if (d < 24 && shadow) { rE.set(0, Math.PI - r.h, -r.roll, 'YXZ'); rM.compose(rV.set(r.x, r.y, r.z), rQ.setFromEuler(rE), rS); emit(shadow, r.look, rM.elements, 0, 0, 0, 0, CLIP.cycle, CLIP.cycle, r.crank, 1, r.rnd, true, 1); } continue; }
      rE.set(0, Math.PI - r.h, -r.roll, 'YXZ'); rM.compose(rV.set(r.x, r.y, r.z), rQ.setFromEuler(rE), rS); const rig = M.rigs[r.look.arch], ar = r.look.arch; bikes.put(r, rM, Math.min(1.045, 0.215 + 0.965 * (rig.L1 + rig.L2)) - 0.085, d < 20); r.look.scale = 1;
      const L = !mid[ar] ? 2 : !phone && d < LOD_D[0] && nr < 4 ? 0 : d < LOD_D[1] + 14 && mid[ar].n < 56 ? 1 : 2; if (L === 0) nr++; emit(L === 0 ? near[ar] : L === 1 ? mid[ar] : far!, r.look, rM.elements, 0, 0, 0, 0, CLIP.cycle, CLIP.cycle, r.crank, 1, r.rnd, L === 2, 1);
      if (d < SHADOW_D) emit(shadow!, r.look, rM.elements, 0, 0, 0, 0, CLIP.cycle, CLIP.cycle, r.crank, 1, r.rnd, true, 1);
    }
    bikes.end();
  }
  function flush(l: Lod) {
    l.mesh.count = l.n; l.mesh.visible = l.n > 0;
    if (!l.n) return;
    for (const at of [l.mesh.instanceMatrix, ...['aPose', 'aBody', 'aC0', 'aC1', 'aC2', 'aC3'].map((n) => l.geo.getAttribute(n) as THREE.BufferAttribute)]) { at.clearUpdateRanges(); at.addUpdateRange(0, l.n * at.itemSize); at.needsUpdate = true; }
  }
    // test handle for tools/people_look.mjs
  (window as any).__people = { ags, dogs, benches, floorAt, get net() { return N; }, get lods() { return [...lods]; }, get model() { return M; }, tileOf, blocked, surf, dbg, crossOk, walkState, sigs };
  return {
    name: 'people',
    init() { if (!phone) return startPeople(); },
    onTile(t: TileData) {
      // building footprints as a 1 m mask: nobody spawns or walks inside one
      const m = new Uint8Array(T * T);
      for (const b of t.meta.b) {
        const p = b.p, n = p.length / 2; let z0 = 1e9, z1 = -1e9; for (let i = 0; i < n; i++) { const z = p[2 * i + 1] / 100; if (z < z0) z0 = z; if (z > z1) z1 = z; }
        for (let r = Math.max(0, Math.floor(z0)); r <= Math.min(T - 1, Math.floor(z1)); r++) {
          const zc = r + 0.5, xs: number[] = []; for (let i = 0; i < n; i++) { const j = (i + 1) % n, za = p[2 * i + 1] / 100, zb = p[2 * j + 1] / 100; if ((za <= zc && zb > zc) || (zb <= zc && za > zc)) xs.push(p[2 * i] / 100 + ((zc - za) / (zb - za)) * (p[2 * j] / 100 - p[2 * i] / 100)); }
          xs.sort((u, v) => u - v); for (let i = 0; i + 1 < xs.length; i += 2) for (let c = Math.max(0, Math.floor(xs[i] - 0.3)); c <= Math.min(T - 1, Math.floor(xs[i + 1] + 0.3)); c++) m[r * T + c] = 1;
        }
      }
      masks.set(t.key, m);
      for (const p of t.meta.p) if (p[0] === 'bench' && !workAt(t.ox+p[1],t.oz+p[2],1.2)) { const dir = p[3]?.direction, face = dir !== undefined ? (DIRS[dir] ?? +dir) : NaN; benches.push({ x: t.ox + p[1], z: t.oz + p[2], face: Number.isFinite(face) ? Math.PI - (face * Math.PI) / 180 : NaN, key: t.key, taken: false }); }
    },
    offTile(t: TileData) {
      masks.delete(t.key); for (let i = benches.length - 1; i >= 0; i--) if (benches[i].key === t.key) { for (const a of ags) if (a.on && a.bench === i) despawn(ags.indexOf(a)); benches.splice(i, 1); for (const a of ags) if (a.on && a.bench > i) a.bench--; }
      for (let i = 0; i < ags.length; i++) if (ags[i].on && ags[i].e < 0 && Math.floor(ags[i].x / T) + '_' + Math.floor(ags[i].z / T) === t.key) despawn(i);
    },
    update(dt: number) {
      // HUD sets awaitingStart after init. Wait for a ride and its first
      // complete street before competing with the map for bandwidth.
      if (!requested && performance.now() >= retryAt && !ctx.awaitingStart && tileOf(P.x, P.z)?.done)
        void startPeople().catch(again);
      if (!N || !M) return; frameNo++; ctx.camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize(); for (const l of lods) l.n = 0; nightU.value = ctx.env.night; lift.value = ctx.env.night * 0.05; if (startT === 0) { startT = ctx.time; sx0 = P.x; sz0 = P.z; sh0 = ctx.player.heading; }
      // crowd target from the weight field around the rider and the time of day
      if ((areaT -= dt) < 0) { areaT = 0.5; let s = N.busy(P.x, P.z) * 2, n = 2; for (let k = 0; k < 8; k++) { s += N.busy(P.x + Math.cos(k * 0.785) * 60, P.z + Math.sin(k * 0.785) * 60); n++; } areaBusy = s / n; // side streets get far fewer (the square), the shop strip is always full, and the quads fill at class change (ten to the hour until a few past)
        const h = ctx.env.hour, m = h - Math.floor(h), change = h >= 8 && h < 18 && (m > 0.8 || m < 0.1), onQuad = QUADS.some((q) => Math.abs(P.x - q[0]) < q[2] / 2 + 40 && Math.abs(P.z - q[1]) < q[3] / 2 + 20);
        let w = Math.min(1, areaBusy * 1.5) ** 1.8; if (P.x > STRIP.x0 && P.x < STRIP.x1 && Math.abs(P.z - STRIP.z) < 70) w = 1; if (onQuad && change) w = Math.min(1, w * 1.7 + 0.2);
        popTarget = cap * hourFactor() * (0.04 + 0.96 * w); }
      // too many for this place or hour (the rider rode into a quiet area, or evening fell): retire the farthest person who is out of view, one at a time
      if ((trimT -= dt) < 0) { trimT = 0.25; let n = 0, far = -1, fd = 15; for (let i = 0; i < ags.length; i++) if (ags[i].on) { n++; if (ags[i].dist > fd && !inView(ags[i].x, ags[i].z, 400) && ags[i].lead === -1) { fd = ags[i].dist; far = i; } } if (n > popTarget * 1.1 + 2 && far >= 0) despawn(far); }
      seatGuests(P, ctx.time, (x, z, yaw) => { const i = free(); if (i < 0) return null; seedAgent(ags[i], POSE.talk, x, z, yaw); return ags[i]; }, ARCH); // people an activity asked for
      buildGrid(); waiters.clear(); for (const a of ags) if (a.on && a.waitE >= 0) waiters.set(a.waitE, (waiters.get(a.waitE) ?? 0) + 1);
      alive = 0; for (const a of ags) if (a.on) alive++; if (warm && alive >= popTarget * 0.95 && popTarget > 0) warm = false;
      for (let spawn = 0; spawn < 3 && alive < popTarget; spawn++) {
        const r = rng(); const i = r < 0.09 ? spawnSitter() : r < 0.15 ? spawnLawn() : r < 0.27 ? spawnStander() : spawnWalker(); if (i >= 0) alive++; else break;
      }
      const cut = Math.cos((ctx.camera.fov * ctx.camera.aspect * Math.PI) / 360 + 0.5);
      for (let i = 0; i < ags.length; i++) {
        const a = ags[i]; if (!a.on) continue; const dx = a.x - P.x, dz = a.z - P.z; a.dist = Math.hypot(dx, dz);
        if (a.dist > 150 || (a.dist > 100 && (dx * fwd.x + dz * fwd.z) < 0 && !inView(a.x, a.z, 200))) { despawn(i); continue; }
        if (a.chk -= dt, a.chk < 0) { a.chk = 0.7; if (!tileOf(a.x, a.z) || blocked(a.x, a.z) === 1) { despawn(i); continue; } }
        // Traffic checks pedestrians within 80 m. Keep that whole range,
        // guests and companions at full rate. Never skip tile/jump checks.
        const step = dt + elapsed[i];
        if (phone && a.dist > 85 && a.e >= 0 && a.lead === -1 && a.dog < 0 && !a.frozen &&
            ((frameNo + i) & 1) && step < .05) { elapsed[i] = step; continue; }
        elapsed[i] = 0;
        if ((a.frozen || (a.e < 0 && a.lead < 0)) && a.dist < 14 && clearOf(a.x, a.z, dt, bikeOf()) && blocked(a.x + sx0_, a.z + sz0_) !== 1) { a.x += sx0_; a.z += sz0_; const m = Math.hypot(sx0_, sz0_); if (a.pose < POSE.bench && !a.aid && m > 0.004) { a.go = m / dt; a.amp = Math.min(1, a.amp + dt * 9); a.ph += m / CYCLE[a.mv]; a.ph -= Math.floor(a.ph); } } // a standing person steps clear of the rider and of the camera
        if (a.frozen || (a.e < 0 && a.lead < 0)) { if (a.go > 0.1) a.go *= 0.8; else a.amp *= 0.9; a.y += (floorAt(a.x, a.z) - a.y) * Math.min(1, dt * 10); a.yaw += wrap(a.fixYaw - a.yaw) * Math.min(1, dt * 4); } else stepAgent(a, i, step);
        if (workAt(a.x,a.z,.36)) despawn(i);
      }
      let nA = 0, nB = 0; aids.begin();
      for (const a of ags) {
        if (!a.on) continue; const dx = a.x - cam.position.x, dz = a.z - cam.position.z, d = Math.hypot(dx, dz), front = (dx * fwd.x + dz * fwd.z) / (d || 1);
        // detail level by distance; across 3 m at LOD_D[0] and 8 m at LOD_D[1] both bodies are drawn and dithered into each other, so nothing pops
        const t0 = Math.max(0, Math.min(1, (d - (LOD_D[0] - 1.5)) / 3)), t1 = Math.max(0, Math.min(1, (d - (LOD_D[1] - 4)) / 8));
        let L = !phone && d < LOD_D[0] - 1.5 ? 0 : d < LOD_D[1] - 4 ? 1 : 2; if (L === 0 && nA >= LOD_CAP[0]) L = 1; if (L === 1 && nB >= LOD_CAP[1]) L = 2; const ar = a.look.arch; if (!mid[ar]) L = 2; if (L === 0) nA++; else if (L === 1) nB++;
        a.lod = L; if (d > LOD_D[2]) continue;
        // whoever still gets within an arm's length of the camera (a runner, somebody boxed in) dissolves instead of filling the picture
        const vis = a.drawn = Math.max(0, Math.min(1, (d - 1.1) / 0.6)); if (vis <= 0) continue;
        const seen = !(d > 6 && front < cut);
        if (d < 26) gaze(a, dt); else a.turn = 0;
        if (a.aid && d < 90 && (seen || d < 24)) aids.put(a.aid, a.x, a.y, a.z, a.yaw, a.spin);
        if (seen) {
          if (L === 0) { if (t0 > 0 && mid[ar].n < 56) { put(near[ar], a, a.look, false, (1 - t0) * vis); put(mid[ar], a, a.look, false, t0 * vis); } else put(near[ar], a, a.look, false, vis); }
          else if (L === 1) { if (t1 > 0) { put(mid[ar], a, a.look, false, 1 - t1); put(far!, a, a.look, true, t1); } else if (mid[ar].n < 56) put(mid[ar], a, a.look); else put(far!, a, a.look, true); }
          else put(far!, a, a.look, true);
        }
        if (d < (seen ? SHADOW_D : 24)) put(shadow!, a, a.look, true); // shadow proxy: also people just behind the camera, their shadows fall into view
      }
      riders(cut); aids.end(); for (const l of lods) flush(l);
      // dogs and leashes
      if (dogSet) {
        dogSet.begin();
        for (let k = 0; k < dogs.length; k++) {
          const d = dogs[k]; if (!d.on) continue; stepDog(d, k, dt); const dx = d.x - cam.position.x, dz = d.z - cam.position.z, dd = Math.hypot(dx, dz); if (dd > 100 || (dd > 5 && (dx * fwd.x + dz * fwd.z) / dd < cut)) continue;
          const ow = ags[d.owner], s = ow.look.scale; dogSet.put(d, dd, ow.x - ow.fz * 0.27 * s + ow.fx * 0.06, ow.y + 0.86 * s, ow.z + ow.fx * 0.27 * s + ow.fz * 0.06);
        }
        dogSet.end();
      }
    },
    dispose() { gone = true; RIDERS_DRAWN.at = -1e9; ctx.scene.remove(group); for (const l of lods) { l.mesh.dispose(); l.geo.dispose(); } M?.anim.dispose(); for (const m of matList) m.dispose(); for (const t of atlases) t.dispose(); farDepth?.dispose(); hide.dispose(); bikes.dispose(); aids.dispose(); dogSet?.dispose(); },
  };
}
