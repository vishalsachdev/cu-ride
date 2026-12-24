import { phone } from '../core/device';
import { staticGeometry } from '../core/world_static';
import { workAt } from './land_rules';
import * as THREE from 'three';
import type { Ctx, System, TileData } from '../core/types';
import { buildTypes, buildWheel, loadCarModels, PAINTS, type CarType, type Extra } from './traffic_models';
import { RIDERS, RIDERS_DRAWN, METRES_PER_TURN, type Rider } from './people_ride';
import { makeLook, mulberry, newLook } from './people_look';
import { carMaterials } from './traffic_mat';
import { signalAhead } from './props';
import { Net, ROAD_WEIGHT, wrapPi, type BusRoute, type Path } from './traffic_net';
import { busSigns, type BusSigns } from './traffic_signs';
import { buildParked, revalidate, takeOut, pickWeighted, REC, type ParkedTile } from './traffic_parked';

/**
 * Moving traffic and parked cars.
 * Cars follow lane Paths cut from the real street graph (right-hand side, one-way, lane counts, speed limits, OSM stop signs and signals).
 * Speed is the minimum of: limit, curve speed ahead, a stop line (sign, red light), and a Krauss safe speed behind whatever is on the
 * path ahead (other cars, the rider and where the rider will be in a second or two). Crossing conflicts: the car nearer the conflict point goes.
 * Rendering is instanced: per type one moving mesh and one parked mesh (paint, glass, trim groups), one wheel mesh each, lamp quads and night light pools.
 */
interface Seg { p: Path; s0: number; s1: number; stopT: number; cleared: boolean; crossed?: boolean; /** seconds since the light went green, yellow */ green?: number; yel?: number; /** stops for this yellow */ halt?: boolean; /** goes right on red after its stop */ rtor?: boolean; /** index into the bus route */ ri?: number }
class Veh {
  live = false; id = 0; pi = 0; t!: CarType; paint = 0; seq: Seg[] = []; prev: Seg | null = null; s = 0; v = 0; x = 0; z = 0; y = 0; h = 0; pitch = 0; roll = 0; spin = 0; steer = 0; brake = 0; blink = 0; ax = 0; yawRate = 0; k = 1; lane = 0; stuck = 0; waiting = false; waitT = 0; node = -1; dN = 99; inside = false; ap = -1; why = ''; commit = -1; /** next controlled junction ahead (cluster id), metres to its centre, the approach used */ jc = -1; jd = 99; jap = -1; /** sideways offset from the path, now and wanted */ off = 0; offT = 0; commitAp = -1; commitTurn = 0; /** metres to the next line where it has not been let in */ toLine = 1e9; /** time of its last claim */ commitT = 0; /** a cyclist's sideways direction, turned smoothly so that a bend in the way makes no jump */ hn = NaN; /** who held it up at the last full check, and at which approach */ heldBy = -1; heldAp = -1; /** stands in the junction for people on the crossing: it keeps only its place, not its way */ paused = false; /** it could go now but for the others */ asks = false; /** waits for a gap in other traffic (not for room behind the junction): seconds, and the piece of the way that ends at the line */ wish = 0; wi = 0; commitHead = 0; hOld = 0; born = 0; dwell = 0; acc = 0; skip = false;
  /** why it is off its path: 0 not, 1 round a standing rider, 2 passing a bicycle, 3 bus stop, 4 leaving a parking space, 5 changing lanes */ mode = 0; /** sideways metres per metre driven */ rate = 0.55; /** approaches after the last one in seq */ plan: number[] = []; laneT = 0; passT = 0; passKey = 0; hornT = 0; flash = 0; hardT = 0; taxi = false; shirt = 0; drl = false; route: BusRoute | null = null; rk = 0; /** next entry of route.stops */ sp = 0; wait = 0; hold = 0; sign = -1; /** seconds left of backing out of a knot, seconds held by another body */ back = 0; heldT = 0; /** free metres to a bicycle it stays behind, and its speed */ keep = 1e9; keepV = 0; /** seconds it stands because of the rider who stands in its way; seconds to the next look whether it may drive through the line in front of it; it may */ held = 0; lookT = 0; may = false; backT = -99; asksT = false; jx = 0; jz = 0; jamT = 0; jamN = 0; slipT = 0; offOk = 0; /** there is room to go round them, only the line in front is missing */ way = false; rw = ''; mw = '';
  /** id of whoever it waits for now (-1 the rider, -2 a person, 0 nobody); touch: it is their body; seconds within 4 m of (sx, sz), red lights and bus stops not counted */ on = 0; touch = false; still = 0; sx = 0; sz = 0; /** the circle of vehicles that wait for each other (lowest id), until when that is known */ ring = 0; ringT = -99; /** keeps clear for this one until then */ yieldTo = 0; yieldT = -99; /** the way out of the junction was full at the last look */ full = false; /** whose body its last move would have entered, and when */ hit = 0; hitT = -99; /** times it backed off to get round the rider */ tries = 0; /** stands to let a car round the rider */ lets = false; /** the light in front of it: 0 green or none, 1 yellow, 2 red */ lamp = 0;
}
const SHIRTS = [0x2b2f3a, 0x6b1f24, 0x35506e, 0xb9b4a8, 0x1c1d20, 0x5a6b4a, 0x8a4f2a, 0x9aa3ad];
const TAUS = [0.5, 1.0, 1.5, 2.0, 2.6, 3.2];
const DEBUG = new URLSearchParams(location.search).has('trafficdebug');
const STEPS = [0.5, 1.5, 2.5, 3.5, 4.5, 6, 8, 10, 12.5, 15, 18, 22, 26, 31, 37, 44, 52];
const MAXV = 116;

export function createTraffic(ctx: Ctx): System {
  let types: CarType[] = [];
  const net: { v: Net | null } = { v: null }, tiles = new Map<string, ParkedTile>(), tileCtl = new Map<string, { stops: number[]; sigs: number[] }>();
  const paintCol = PAINTS.map(([h]) => new THREE.Color(h)), paintW = PAINTS.map((p) => p[1]);
  const hi = ctx.quality === 'low' ? 0 : ctx.quality === 'medium' ? 1 : ctx.quality === 'high' ? 2 : 3;
  const MAXN = phone ? 24 : [28, 52, 82, 98][hi], PARK_R = phone ? 80 : [70, 100, 130, 170][hi], POOL_N = 24;
  const group = new THREE.Group(); group.name = 'traffic';

  // ---------------------------------------------------------------- materials and instanced meshes
  // per type and level of detail: near (full body, transparent glass, real wheels), middle (baked wheels), far; parked cars come first in each buffer, moving cars after them
  const mat = carMaterials(), cap = [110, 280, 700], LODN = 3, NEAR_D = phone ? 18 : [26, 30, 34, 38][hi], MID_D = phone ? 48 : [64, 76, 90, 104][hi];
  const mk = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], n: number, color = false) => { const o = new THREE.InstancedMesh(g, m, n); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (color) { o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); o.instanceColor.setUsage(THREE.DynamicDrawUsage); } o.frustumCulled = false; o.castShadow = false; o.count = 0; o.visible = false; group.add(o); return o; };
  let bodies!: THREE.InstancedMesh[][], lampMs!: (THREE.InstancedMesh | null)[], glasses!: (THREE.InstancedMesh | null)[], proxies!: THREE.InstancedMesh[], wheelsNear!: THREE.InstancedMesh[], nT = 0, parkN!: Int32Array[], nProx!: Int32Array, parkWS!: Int32Array, wmS!: Int32Array, cnt!: Int32Array[], pcnt!: Int32Array, parkBlob = 0;
  /** builds the instanced meshes once the car types exist (scanned bodies loaded, or the procedural ones as a fallback) */
  const DRV = 40; let drivers: THREE.InstancedMesh | null = null, toppers: THREE.InstancedMesh | null = null, signs: BusSigns | null = null, drvN = 0, topN = 0, sigN = 0; const shirtCol = SHIRTS.map((h) => new THREE.Color(h)), TAXI = new THREE.Color(0xf2b705);
  const setup = (ts: CarType[], wheelGeos: THREE.BufferGeometry[], extra: Extra = {}) => {
    if (extra.driver) { drivers = mk(extra.driver, mat.body, DRV, true); drivers.name = 'drivers'; } if (extra.topper) { toppers = mk(extra.topper, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: 0xffe9b0, emissiveIntensity: 0 }), 12); toppers.name = 'taxi signs'; }
    types = ts; nT = ts.length;
    bodies = ts.map((t) => t.lod.slice(0, LODN).map((g, l) => mk(g, mat.body, cap[l], true))); glasses = ts.map((t, i) => { if (!t.glass.index) return null; const o = new THREE.InstancedMesh(t.glass, mat.glass, cap[0]); o.instanceMatrix = bodies[i][0].instanceMatrix; o.frustumCulled = false; o.count = 0; o.visible = false; o.renderOrder = 2; group.add(o); return o; });
    // lamp lenses of the near level: same instance index as the body, per-instance head and tail level (iLamp) drive the emission
    lampMs = ts.map((t, i) => { if (!t.lamps) return null; const g = t.lamps; g.setAttribute('iLamp', new THREE.InstancedBufferAttribute(new Float32Array(cap[0] * 4), 4)); (g.getAttribute('iLamp') as THREE.InstancedBufferAttribute).setUsage(THREE.DynamicDrawUsage); const o = new THREE.InstancedMesh(g, mat.lamp, cap[0]); o.instanceMatrix = bodies[i][0].instanceMatrix; o.frustumCulled = false; o.count = 0; o.visible = false; o.renderOrder = 1; group.add(o); return o; });
    proxies = ts.map((t) => { const o = mk(t.lod[3], mat.proxy, 900); o.castShadow = true; return o; });
    wheelsNear = wheelGeos.map((g) => mk(g, mat.body, cap[0] * 4 + 60));
    // The per-instance transforms, paint and light levels stay writable.
    for (const meshes of [...bodies, glasses, lampMs, proxies, wheelsNear, [drivers, toppers]])
      for (const mesh of meshes) if (mesh) staticGeometry(mesh.geometry);
    parkN = ts.map(() => new Int32Array(LODN)); nProx = new Int32Array(nT); parkWS = new Int32Array(wheelGeos.length); wmS = new Int32Array(wheelGeos.length); cnt = ts.map(() => new Int32Array(LODN)); pcnt = new Int32Array(nT);
  };
  const NC = 14, riderOf = new Map<Veh, Rider>(), lookRng = mulberry(77123); // the other cyclists: people.ts draws body and bike from these records
  // lamps: unit quads in car space, coloured per instance (basic material, so values above 1 glow into the bloom)
  const quad = new THREE.PlaneGeometry(1, 1), lamps = new THREE.InstancedMesh(quad, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAXV * 8); lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXV * 8 * 3), 3); lamps.frustumCulled = false; lamps.count = 0; lamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(lamps);
  const lampM = lamps.material as THREE.MeshBasicMaterial;
  // contact shadow under every car: dark soft ellipse on the road (the real shadow comes from the proxy bodies)
  const blobTex = (() => { const S = 64, d = new Uint8Array(S * S * 4); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = (i / (S - 1)) * 2 - 1, y = (j / (S - 1)) * 2 - 1, r = Math.pow(Math.abs(x), 3.2) + Math.pow(Math.abs(y), 3.2), a = Math.max(0, 1 - r) ** 1.6; const k = (j * S + i) * 4; d[k] = d[k + 1] = d[k + 2] = 0; d[k + 3] = Math.round(a * 255); } const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.needsUpdate = true; t.magFilter = t.minFilter = THREE.LinearFilter; return t; })();
  const blobG = new THREE.PlaneGeometry(1, 1); blobG.rotateX(-Math.PI / 2);
  const blobs = new THREE.InstancedMesh(blobG, new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, color: 0x000000 }), 1100); blobs.frustumCulled = false; blobs.count = 0; blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage); blobs.renderOrder = 1; group.add(blobs);
  // headlight pools on the road at night
  // dipped beams on the road: two soft lobes, one per lamp, brightest 6 to 12 m ahead, a flat cut-off on the oncoming side and a longer kerb side, gone by 30 m
  // light on the road ahead of a car: a grid that takes the ground's heights at 12 places (three across, every 10 m along), so it lies on crowns, slopes and kerbs and never hangs in front of anybody.
  // It multiplies what is there (result = ground x (1 + light)), so paint stays brighter than asphalt and it follows whatever night exposure the sky sets; it cannot turn into a pale sheet
  const PL = 30, PW = 13, poolH = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(POOL_N * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute), poolK = new THREE.InstancedBufferAttribute(new Float32Array(POOL_N), 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
  const poolG = new THREE.PlaneGeometry(1, 1, 8, 15); poolG.rotateX(-Math.PI / 2); poolG.translate(0, 0, -0.5); poolH.forEach((a, i) => poolG.setAttribute('hh' + i, a)); poolG.setAttribute('kk', poolK);
  const poolM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: { uN: { value: 0 } },
    vertexShader: `attribute vec4 hh0, hh1, hh2; attribute float kk; varying vec2 vP; varying float vK;
float along(vec4 h, float t) { t = clamp(t, 0., 1.) * 3.; return t < 1. ? mix(h.x, h.y, t) : t < 2. ? mix(h.y, h.z, t - 1.) : mix(h.z, h.w, t - 2.); }
void main() { float t = -position.z, s = position.x * 2.; vP = vec2(position.x * ${PW.toFixed(1)}, t * ${PL.toFixed(1)}); vK = kk; float m = along(hh1, t), h = s < 0. ? mix(m, along(hh0, t), -s) : mix(m, along(hh2, t), s);
  vec4 w = instanceMatrix * vec4(position.x, 0., position.z, 1.); w.y = h + .035; gl_Position = projectionMatrix * viewMatrix * modelMatrix * w; }`,
    fragmentShader: `uniform float uN; varying vec2 vP; varying float vK;
void main() { float a = vP.y, w = 1.05 + .105 * a, l = abs(vP.x), side = 0.; for (int i = 0; i < 2; i++) { float q = (vP.x + (i == 0 ? .62 : -.62)) / w; side += exp(-q * q * 1.4) * .6; }
  float I = side * smoothstep(.2, 4.5, a) * (1. - smoothstep(9., ${PL.toFixed(1)}, a)) * (1. - smoothstep(${(PW * 0.3).toFixed(2)}, ${(PW * 0.5).toFixed(2)}, l)); gl_FragColor = vec4(vec3(1., .93, .8) * I * vK * uN, 1.); }` });
  const pools = new THREE.InstancedMesh(poolG, poolM, POOL_N); pools.name = 'headlight on the road'; pools.frustumCulled = false; pools.count = 0; pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(pools);

  // ---------------------------------------------------------------- scratch
  const M = new THREE.Matrix4(), W = new THREE.Matrix4(), Lm = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), p3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), sc = new THREE.Vector3(), col = new THREE.Color();
  const sp = { x: 0, z: 0, tx: 0, tz: 0 }, sq = { x: 0, z: 0, tx: 0, tz: 0 };

  // ---------------------------------------------------------------- vehicles
  const pool: Veh[] = Array.from({ length: MAXV }, (_, i) => { const v = new Veh(); v.id = i; v.pi = i; return v; }); let live: Veh[] = [], seed = 12345, spawnCool = 0, targetN = 0, targetT = 0, nextId = 1;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const P = ctx.player, cam = ctx.camera, camF = new THREE.Vector3();
  const pred = new Float32Array(MAXV * TAUS.length * 6); // per car and look-ahead time: three body discs (centre, front, rear) as x,z pairs
  const nb = new Int16Array(MAXV * 3 + 200);
  const disc = new Float32Array((MAXV * 3 + 190) * 3); let nd = 0; const owner = new Int16Array(MAXV * 3 + 190);
  /** bicycles cars have to pass with care: the rider (k = -1) and the other cyclists */
  interface Bk { x: number; z: number; h: number; v: number; k: number } const bk: Bk[] = Array.from({ length: 20 }, () => ({ x: 0, z: 0, h: 0, v: 0, k: 0 })); let nBk = 0;

  /** position at offset off (m, may be negative) from the centre along the vehicle's route; also fills sp.tx/tz */
  const pathAt = (v: Veh, off: number, o = sp) => {
    let i = 0, s = v.s + off, seg = v.seq[0];
    if (s < seg.s0) { const pv = v.prev; if (pv) { Net.sample(pv.p, pv.s1 + (s - seg.s0), o); return o; } Net.sample(seg.p, seg.s0, o); o.x += o.tx * (s - seg.s0); o.z += o.tz * (s - seg.s0); return o; }
    while (s > seg.s1 && i + 1 < v.seq.length) { s = v.seq[i + 1].s0 + (s - seg.s1); seg = v.seq[++i]; }
    Net.sample(seg.p, s, o); if (s > seg.s1) { o.x += o.tx * (s - seg.s1); o.z += o.tz * (s - seg.s1); } return o;
  };
  /** the path plus the sideways move of a car that goes round something: at most half a metre per metre driven */
  const pointAt = (v: Veh, off: number, o = sp) => { pathAt(v, off, o); if (v.off !== 0 || v.offT !== 0) { const m = v.rate * Math.max(0, off), l = v.off + Math.max(-m, Math.min(m, v.offT - v.off)); o.x += -o.tz * l; o.z += o.tx * l; } return o; };
  /** a rider who stands in the lane is passed at a slow pace, on whichever side has room; on the left only when nothing comes the other way */
  let fixed = (x: number, z: number, r: number) => (ctx.solids as any).free(x, z, r) as boolean; // houses, poles and parked cars only; set below, before moving cars are added to the answer
  /** a car has waited long behind the standing rider and only those who come the other way keep it there: they let it pass. Where, along which way, on which side of it, and until when */
  const LET = { v: null as Veh | null, id: 0, x: 0, z: 0, tx: 0, tz: 0, off: 0, until: -1, cool: -1 };
  /** in a real junction, not on the joint of two pieces of one street */ const inJ = (v: Veh) => v.inside && big(v.node);
  /** metres this one may still drive when it lets that car pass: to its line, or 11 m short of the rider; 1e9 when it is past, too near, or not concerned */
  const letGap = (v: Veh) => {
    const dx = v.x - LET.x, dz = v.z - LET.z, a = dx * LET.tx + dz * LET.tz, f = v.t.L / 2; if (Math.abs(a) > 90 || Math.abs(-dx * LET.tz + dz * LET.tx - LET.off) > 2.2 || inJ(v)) return 1e9; const c = Math.sin(v.h) * LET.tx - Math.cos(v.h) * LET.tz, w = LET.v!;
    if (c > 0.8) { const d = (w.x - v.x) * LET.tx + (w.z - v.z) * LET.tz - w.t.L / 2 - f - 1; return d < v.v * v.v / 6 - 0.2 ? 1e9 : Math.max(0, d); } // the lane beside: it stays behind the car that wants to come over
    if (c > -0.8 || a < 8) return 1e9;
    let d = a - f - 11, D = -v.s; for (let i = 0; i < v.seq.length; i++) { const g = v.seq[i]; if (g.p.conn && big(g.p.node) && D - f < d) { if (v.toLine > 1e8) return 1e9; d = v.toLine; break; } D += i ? g.s1 - g.s0 : g.s1; } // never in the middle of a junction
    return d < v.v * v.v / 6 - 0.2 ? 1e9 : Math.max(0, d);
  };
  const goRound = (v: Veh) => {
    const hx = Math.sin(v.h), hz = -Math.cos(v.h), dx = P.pos.x - v.x, dz = P.pos.z - v.z, al = dx * hx + dz * hz;
    if (v.mode === 1) { if (al < -v.t.L / 2 - 2.5 || Math.hypot(dx, dz) > 30 || P.speed > 2) v.offT = 0; return; } if (v.mode && !((v.mode === 2 || v.mode === 5 || v.mode === 6) && v.v < 0.3)) return; /* a change of lanes ends only while it drives: who stands in the middle of one plans from there */
    if (!v.may && (frameN + v.id) % 8) return; // the search costs time: every eighth frame is enough
    if ((v.way = false, idleT < 12) /* they may ride on; the horn came at 6 s */ || Math.max(v.stuck, v.held) < 2.5 || P.speed > 0.5 || al < -v.t.L / 2 - 0.5 || al > 14) return;
    // the frame of its way where it passes the rider: also out of a turn, into the street where the rider stands
    let at = 0, bd = 1e9, px = 0, pz = 0, tx = hx, tz = hz; for (let d = al < 1 ? -Math.ceil(v.t.L / 2) : 0; d <= 16; d += 1) { const a = pathAt(v, d, sp), q = Math.hypot(P.pos.x - a.x, P.pos.z - a.z); if (q < bd) { bd = q; at = d; px = a.x; pz = a.z; tx = a.tx; tz = a.tz; } } const la = -(P.pos.x - px) * tz + (P.pos.z - pz) * tx - v.off; if (Math.abs(la) > 2.6 || at > 15) return;
    const free = (t: number) => { for (const o of live) if (o !== v) { const ox = o.x - px, oz = o.z - pz, a = at + ox * tx + oz * tz, b0 = -ox * tz + oz * tx, anti = Math.sin(o.h) * tx - Math.cos(o.h) * tz < 0, b1 = b0 + (anti ? -1 : 1) * (o.offT - o.off), b = Math.abs(b1 - t) < Math.abs(b0 - t) ? b1 : b0 /* where it is or will be */; if (a > -7 && a < (anti ? (o.v > 0.5 && !o.lets ? 60 : o.waiting || o.lets ? Math.min(24, at + Math.abs(t) / 0.55 + 1 + (v.t.L + o.t.L) / 2) /* it stands at its line and I am back in my lane before it */ : 24) : at + 1.5 + o.t.L / 2 /* who stands further on is a queue to join */) && Math.abs(b - t) < (v.t.W + o.t.W) / 2 + 0.25 && !(a < 0 && o.v < 0.3)) { fb = o.id; fbA = anti; return false; } } return true; }; let fb = 0, fbA = false, wants = false, side = 0;
    const e0 = v.seq[0].p.edge, off0 = v.seq[0].p.off ?? 0, line = v.toLine < al + v.t.L && !v.may, road = (o: number, side: number) => { if (Math.abs(o) < 0.45) return true; for (const d of [-2, 0, 2]) { const q = o + side * (v.t.W / 2 - 0.1), x = px + tx * d - tz * q, z = pz + tz * d + tx * q; if (ctx.surfaceAt(x, z) !== 0 || !fixed(x, z, 0.15)) return false; } return true; };
    // on the left it must not stop in front of a line: it would stand across both lanes. So it passes there only when it may drive on through the junction (v.may)
    const c0 = 0.33 + 0.6 * Math.abs(Math.sin(P.heading - Math.atan2(tx, -tz))); if (DEBUG) v.rw = `at${at} la${la.toFixed(1)} line${+line} tl${v.toLine.toFixed(0)} ${[c0 + 0.6, c0 + 0.95].map((c) => [v.off + la + v.t.W / 2 + c, v.off + la - v.t.W / 2 - c].map((o, i) => `${i ? 'L' : 'R'}${o.toFixed(1)} road${+road(o, i ? -1 : 1)} free${free(o) ? 1 : 'x' + fb}`).join(' ')).join(' ')}`;
    // drives round them in thought first: the nose or the tail must not come near them on the way
    const clear = (o: number) => { const a = v.offT, m = v.mode, r = v.rate; v.offT = o; v.mode = 1; v.rate = 0.55; let ok = true; for (let d = 1; ok && d < at + v.t.L + 3; d += 1) ok = !intoRider(v, d); v.offT = a; v.mode = m; v.rate = r; return ok; };
    let tight = false; for (const c of [c0 + 0.6, c0 + 0.95, c0 + 1.35]) { const w = v.t.W / 2 + c, L = v.off + la - w, R = v.off + la + w; for (const o of [R, L]) { const lined = line && !(e0 && (e0.one || off0 + o - v.t.W / 2 > -0.3)) /* a lane of its own direction may be used up to the line */; if ((v.held > 20 || !(o === R ? la > 0.5 && L > -4.6 : la < -0.5 && R < 2.4)) /* on the side away from them, as long as that may still work */ && (o === R ? R < 2.4 && road(R, 1) : L > -4.6 && road(L, -1))) { if (lined && o < -0.7) v.way = true; /* it asks for its turn also while cars come the other way: they come out of the same junction */ if (!free(o)) { if (!(lined && o < -0.7) || v.lamp === 0) { wants = true; side = o; } if (v.held > 8) v.on = fb; continue; } if (!clear(o)) { if (!(lined && o < -0.7) || v.may) tight = true; continue; } if (lined && o < -0.7) continue; v.offT = o; v.mode = 1; v.rate = 0.55; api.rounds++; return; } } }
    if (wants && v.held > (idleT > 30 ? 8 : 16) && ctx.time > LET.cool && (!LET.v || LET.v === v)) { if (!LET.v) { LET.v = v; LET.id = v.id; LET.until = ctx.time + 30; api.lets++; } LET.x = px; LET.z = pz; LET.tx = tx; LET.tz = tz; LET.off = side; }
    if (tight && v.back <= 0 && ctx.time - v.backT > 8 * (1 + v.tries)) { v.back = 2.6; v.backT = ctx.time; v.tries++; } // too close to steer round them: back a little first
    v.may = false;
  };

  let hornX = 1e9, hornZ = 1e9;
  /** the way past the next junction leads by the standing rider: take another turn there */
  const turnOff = (v: Veh, left = false) => { // left = it waits for a gap in the oncoming cars to turn left round the rider: straight on or right is quicker
    const n = net.v!, g = v.seq[0], a = g.p; if (a.conn || v.route || Math.hypot(P.pos.x - v.x, P.pos.z - v.z) > 60 || g.s1 - v.s < v.t.L / 2 + 1) return false;
    const near = (p: Path, s0: number, s1: number) => { for (let s = s0; s <= s1; s += 1) { Net.sample(p, s, sq); if (Math.hypot(P.pos.x - sq.x, P.pos.z - sq.z) < v.t.W / 2 + 1.35) return true; } return false; };
    let hit = left; if (!left && near(a, v.s, a.len - 6)) return false; /* they stand on this side of the junction */ for (let i = 1; i < v.seq.length && i < 4 && !hit; i++) hit = near(v.seq[i].p, v.seq[i].s0, Math.min(v.seq[i].s1, v.seq[i].s0 + 30)); if (!hit) return false;
    const now = v.seq[2]?.p.ap, nl = n.lanesDir(a.edge!, a.ap & 1); let best = -1, bw = 0;
    for (const ap of n.out.get(a.node) ?? []) { if (ap === (a.ap ^ 1) || ap === now || n.dead[ap] || n.edges[ap >> 1].h === 'busway') continue; const t = n.turnAt(a.ap, ap); if (Math.abs(t) > 2.3 || (left && t < -0.5) || (nl > 1 && !left && ((t > 0.6 && a.lane < nl - 1) || (t < -0.6 && a.lane > 0)))) continue; const lb = t > 0.6 ? n.lanesDir(n.edges[ap >> 1], ap & 1) - 1 : 0, b = n.path(ap, lb); if (!left && (near(n.connector(a, b), 0, 99) || near(b, 0, Math.min(25, b.len)))) continue; const w = (Math.abs(t) < 0.45 ? 3 : t > 0 ? 2 : 1) + rnd(); if (w > bw) { bw = w; best = ap; } }
    if (best < 0) return false; v.plan = [best]; v.seq.length = 1; g.s1 = a.len; g.cleared = false; g.stopT = 0; if (v.commit >= 0) v.commit = -1; v.heldAp = -1; zoneT[v.pi] = -1; while (v.seq.length < 5 && extend(v)); return true;
  };
  /** choose the approach that follows approach a: weighted by turn, road class and name; a bus follows its route */
  const pickNext = (v: Veh, a: number): number => {
    const n = net.v!; if (v.route) { const k = v.rk + v.plan.length + 1; if (v.route.ap[k - 1] === a && k < v.route.ap.length) return v.route.ap[k]; }
    const ea = n.edges[a >> 1], outs = n.out.get(n.end(a)); if (!outs) return -1; const cand: [number, number][] = []; let tot = 0; const lanes = n.lanesDir(ea, a & 1);
    for (const ap of outs) {
      if (ap === (a ^ 1)) continue; const e = n.edges[ap >> 1], turn = n.turnAt(a, ap), at = Math.abs(turn); if (at > 2.5) continue;
      let w = at < 0.45 ? 1 : turn > 0 ? 0.45 : 0.35; w *= Math.pow(ROAD_WEIGHT[e.h] ?? 0.5, 0.6); if (ea.n && ea.n === e.n) w *= 2.2; if (v.t.bus) w *= e.bus ? 40 : 0.02; if (e.h === 'busway' && !v.t.bus) w *= 0.001; if (n.dead[ap]) w *= 1e-4; if (heavy(v.t) && (e.h === 'residential' || e.h === 'living_street')) w *= 0.3; if (turn < -0.45 && lanes === 1 && !ea.ln?.[2] && Net.rank(ea.h) >= 2) w *= 0.5; cand.push([ap, w]); tot += w;
    }
    let r = rnd() * tot; for (const [c, w] of cand) { r -= w; if (r <= 0) return c; } return cand.length ? cand[0][0] : -1;
  };
  const heavy = (t: CarType) => t.H > 2.75;
  /** the first real turn on the way after approach a (0 straight on, for the next 130 m) and the metres to it */
  const turnAfter = (v: Veh, a: number, from: number): [number, number] => { const n = net.v!; let d = 0, p = a; for (let i = from; i < v.plan.length; i++) { const t = n.turnAt(p, v.plan[i]); if (Math.abs(t) > 0.6) return [t, d]; p = v.plan[i]; d += n.edges[p >> 1].len; if (d > 130) break; } return [0, d]; };
  /** the lane for approach ap: what the arrows allow for the turn at its end, else left lane for left, right lane for right, else the lane it came in */
  const laneFor = (v: Veh, ap: number, from: number, wish: number): number => {
    const n = net.v!, e = n.edges[ap >> 1], rev = ap & 1, nl = n.lanesDir(e, rev), [t, d] = turnAfter(v, ap, from); if (t < -0.6 && e.ln?.[2] && d + e.len < 75 && !n.turnsOf(e, rev, 0).includes('l') && !heavy(v.t)) return -1; if (nl === 1) return 0; const here = d === 0 ? t : 0, L = here < -0.6 ? 'l' : here > 0.6 ? 'r' : 't'; let c = Array.from({ length: nl }, (_, i) => i);
    if (n.turnsOf(e, rev, 0)) { const f = c.filter((i) => n.turnsOf(e, rev, i).includes(L)); if (f.length) c = f; }
    if (v.t.bus || heavy(v.t)) return t < -0.6 && d < 60 ? c[0] : c[c.length - 1]; if (t < -0.6) return c[0]; if (t > 0.6) return c[c.length - 1]; wish = Math.max(0, Math.min(nl - 1, wish)); return c.reduce((q, i) => (Math.abs(i - wish) < Math.abs(q - wish) ? i : q), c[0]);
  };
  /** adds the next junction and lane to the end of the way */
  const extend = (v: Veh) => {
    const n = net.v!, last = v.seq[v.seq.length - 1], a = last.p; if (a.conn) return false;
    while (v.plan.length < 4) { const q = pickNext(v, v.plan.length ? v.plan[v.plan.length - 1] : a.ap); if (q < 0) break; v.plan.push(q); } if (!v.plan.length) return false;
    const ap = v.plan.shift()!; if (v.route) v.rk++; const e = n.edges[ap >> 1], rev = ap & 1, nl = n.lanesDir(e, rev), nlA = n.lanesDir(a.edge!, a.ap & 1), turn = n.turnAt(a.ap, ap), wish = turn > 0.6 ? nl - 1 : turn < -0.6 ? 0 : a.lane < 0 ? 0 : nl - nlA + a.lane;
    const lane = laneFor(v, ap, 0, wish), b = n.path(ap, lane), c = n.connector(a, b); last.s1 = Math.min(last.s1, a.len - c.ta);
    v.seq.push({ p: c, s0: 0, s1: c.len, stopT: 0, cleared: false }, { p: b, s0: c.tb, s1: b.len, stopT: 0, cleared: false, ri: v.route ? v.rk : undefined }); return true;
  };
  /** is the strip at sideways place off (from the path) free of cars and bicycles, back and ahead */
  const stripFree = (v: Veh, off: number, back: number, ahead: number) => {
    const hx = Math.sin(v.h), hz = -Math.cos(v.h), w = v.t.W / 2;
    for (const o of live) { if (o === v) continue; const dx = o.x - v.x, dz = o.z - v.z; if (dx * dx + dz * dz > 6400) continue; const a = dx * hx + dz * hz, l = v.off - dx * hz + dz * hx, c = Math.cos(o.h - v.h), len = (v.t.L + o.t.L) / 2; if (Math.abs(l - off) > w + o.t.W / 2 + 0.3) continue; if (a < -len && o.v < 0.6) continue; const cl = o.v * c - v.v; if (a > 0 ? a < len + ahead + Math.max(0, -cl) * 2 : -a < len + back + Math.max(0, cl) * 3) return false; }
    for (let i = 0; i < nBk; i++) { const b = bk[i], dx = b.x - v.x, dz = b.z - v.z, a = dx * hx + dz * hz, l = v.off - dx * hz + dz * hx; if (Math.abs(l - off) < w + 1.3 && a > -v.t.L / 2 - back - Math.max(0, b.v - v.v) * 3 && a < v.t.L / 2 + ahead) return false; }
    return true;
  };
  /** moves to another lane of the same street: the car keeps its place and slides over */
  const changeLane = (v: Veh, lane: number) => {
    const n = net.v!, sg = v.seq[0], old = sg.p, np = n.path(old.ap, lane), k = np.len / old.len, d = np.off! - old.off!; if (!stripFree(v, v.off + d, 3, 5)) return false;
    // the junction after this street is planned again from the new lane
    const nx = v.seq[2]; if (nx) { const later: number[] = []; for (let i = 2; i < v.seq.length; i += 2) later.push(v.seq[i].p.ap); v.plan.unshift(...later); if (v.route) v.rk -= later.length; }
    v.seq.length = 1; sg.p = np; sg.s0 *= k; sg.s1 = np.len; v.s *= k; v.off -= d; v.offT = 0; v.mode = 5; v.rate = Math.min(0.3, 0.09 + 0.5 / Math.max(2, v.v)); v.lane = lane; while (v.seq.length < 5 && extend(v)); api.laneChanges++; return true;
  };

  const inView = (x: number, z: number, near = 150) => { const dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz); return d < 6 || (d < near && (dx * camF.x + dz * camF.z) / d > 0.35); };
  const tileLoaded = (x: number, z: number) => ctx.tiles.has(Math.floor(x / 256) + '_' + Math.floor(z / 256));

  const queued = new Map<string, number>(); /** share of the wanted number of cars: falls while too many stand */ let ease = 1, street = ''; // the street the rider is on
  function trySpawn() {
    // just arrived (the start, a map jump): fill the streets that are already in sight, mostly ahead, so the city does not begin empty
    const filling = fill > 0, ahead = filling && rnd() < 0.6, n = net.v!, ang = ahead ? Math.atan2(camF.x, -camF.z) + (rnd() - 0.5) * 1.4 : rnd() * Math.PI * 2, r = filling ? 45 + rnd() * 200 : 80 + rnd() * 215, px = P.pos.x + Math.sin(ang) * r, pz = P.pos.z - Math.cos(ang) * r, cands: [number, number][] = [], seen = new Set<number>(); let tot = 0;
    n.near(px, pz, 40, (e) => { if (seen.has(e.id)) return; seen.add(e.id); if (e.bike || e.h === 'busway' || e.len < 25) return; for (const d of [0, 1]) { if ((d === 0 && e.one === -1) || (d === 1 && e.one === 1) || n.dead[e.id * 2 + d]) continue; const w = (ROAD_WEIGHT[e.h] ?? 0.5) * (e.bus ? 2 : 1) * (e.n && e.n === street ? 3 : 1) * (e.n && (queued.get(e.n) ?? 0) > 7 ? 0.02 : 1); cands.push([e.id * 2 + d, w]); tot += w; } });
    if (!cands.length) return false; let k = rnd() * tot, ap = cands[0][0]; for (const [c, w] of cands) { k -= w; if (k <= 0) { ap = c; break; } }
    const e = n.edges[ap >> 1], nl = n.lanesDir(e, ap & 1); let lane = Math.floor(rnd() * nl); for (let i = 0; i < nl && n.turnsOf(e, ap & 1, lane) && !n.turnsOf(e, ap & 1, lane).includes('t'); i++) lane = (lane + 1) % nl; const p = n.path(ap, lane), s = 8 + rnd() * Math.max(1, p.len - 18 - n.setBack(ap)); if (p.len < 26) return false;
    Net.sample(p, s, sp); if (!tileLoaded(sp.x, sp.z) || (filling ? Math.hypot(sp.x - P.pos.x, sp.z - P.pos.z) < 40 : inView(sp.x, sp.z, 250))) return false;
    for (const o of live) if (Math.hypot(o.x - sp.x, o.z - sp.z) < 16) return false;
    const calm = e.h === 'residential' || e.h === 'living_street' ? 0.25 : 1, near2 = (c: CarType) => (heavy(c) || c.name === 'cargo van') && live.some((o) => o.t === c && Math.hypot(o.x - sp.x, o.z - sp.z) < 90), t = pickWeighted(types.filter((c) => !c.bus && !near2(c)), (c) => c.weight * (heavy(c) ? calm : 1), rnd());
    const v = put(t, [{ p, s0: 0, s1: p.len, stopT: 0, cleared: false }], s, lane); if (!v) return false;
    if (t.L < 5 && !t.moto && rnd() < 0.035) { v.taxi = true; v.paint = -2; } v.v = Math.min(p.v, 9) * 0.8; return true;
  }
  /** takes a vehicle from the pool and puts it on its way at s metres of the first segment */
  function put(t: CarType, seq: Seg[], s: number, lane: number, route: BusRoute | null = null, rk = 0, plan: number[] = []): Veh | null {
    const v = pool.find((o) => !o.live); if (!v) return null; const p = seq[0].p; Net.sample(p, s, sp);
    zoneT[v.pi] = -1; v.live = true; v.t = t; v.paint = t.bus ? -1 : paintOf(t); for (let i = 0; i < 9 && !t.bus && live.some((o) => o.t === t && o.paint === v.paint); i++) v.paint = i < 5 ? paintOf(t) : Math.floor(rnd() * paintCol.length); /* no twins on the road */ v.seq = seq; v.prev = null; v.s = s; v.v = 0; v.k = t.moto ? 1 + rnd() * 0.15 : 0.9 + rnd() * 0.2; v.lane = lane; v.stuck = 0; v.commit = -1; v.wish = 0; v.paused = false; v.heldBy = v.heldAp = -1; v.toLine = 1e9; v.waiting = false; v.waitT = 0; v.off = v.offT = 0; v.mode = 0; v.rate = 0.55; v.brake = 0; v.blink = 0; v.ax = v.yawRate = v.roll = v.pitch = v.steer = 0; v.spin = rnd() * 6; v.x = sp.x; v.z = sp.z; v.h = Math.atan2(sp.tx, -sp.tz); v.hOld = v.h; v.born = ctx.time; v.id = nextId++;
    v.plan = plan; v.route = route; v.rk = rk; v.sp = 0; v.dwell = v.wait = v.back = v.heldT = v.hold = v.hornT = v.flash = v.hardT = v.laneT = v.passT = v.passKey = v.acc = 0; v.taxi = false; v.shirt = Math.floor(rnd() * SHIRTS.length); v.drl = rnd() < 0.55; v.sign = route ? signs?.row(route) ?? -1 : -1; v.jc = v.commitAp = -1; v.jd = 99; v.held = v.lookT = v.tries = 0; v.may = false; v.on = v.still = v.ring = 0; v.ringT = v.yieldT = -99; v.sx = v.x; v.sz = v.z; v.touch = v.lets = false;
    let guard = 0; while (v.seq.length < 5 && guard++ < 3) if (!extend(v)) break;
    if (v.seq.length < 3) { v.live = false; return null; } v.y = ctx.groundAt(v.x, v.z); live.push(v); return v;
  }
  /** work vehicles are mostly white */
  const paintOf = (t: CarType) => (t.name === 'cargo van' ? (rnd() < 0.72 ? 0 : pickWeightedIdx()) : heavy(t) ? [0, 0, 0, 5, 9, 2][Math.floor(rnd() * 6)] : pickWeightedIdx());

  // ---------------------------------------------------------------- buses: a timetable that runs without the rider. Every route of the hour has one bus per HEADWAY seconds; a bus becomes real when its place comes near and out of sight
  const HEADWAY = 600, CRUISE = 5.2, onRoad = new Set<string>(); let busCool = 0;
  /** weekday service by the names in OSM: day routes by day, evening and night routes later */
  const runs = (r: BusRoute, h: number) => { const nm = r.name; if (/Saturday|Sunday|Limited|Danville/.test(nm)) return false; const late = /Night|Evening/.test(nm); if (h < 5.5 || h >= 24) return false; if (late) return h >= 19; if (/ AM$/.test(nm)) return h < 12; if (/ PM$/.test(nm)) return h >= 12 && h < 19.5; return h >= 6 && h < 19.5; };
  function spawnBuses() {
    const n = net.v!, bt = types.find((c) => c.bus), h = ctx.env.hour; if (!bt || live.filter((v) => v.route).length >= 8) return;
    for (let q = 0; q < n.routes.length; q++) {
      const r = n.routes[q]; if (r.len < 400 || !runs(r, h)) continue; const per = HEADWAY * CRUISE, first = ((ctx.time * CRUISE + ((q * 2654435761) >>> 0) % 100000 / 100000 * per) % per);
      for (let d = first; d < r.len - 60; d += per) {
        const nr = Math.round((ctx.time * CRUISE - d) / per), key = q + ':' + nr; if (onRoad.has(key)) continue; let lo = 0, hi = r.cum.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (r.cum[m] <= d) lo = m; else hi = m - 1; }
        const ap = r.ap[lo], e = n.edges[ap >> 1], p0 = e.p; if (Math.abs(p0[0] - P.pos.x) + Math.abs(p0[1] - P.pos.z) > 500 + e.len || e.svc || e.len < 16) continue;
        const lane = n.lanesDir(e, ap & 1) - 1, p = n.path(ap, lane), s = Math.max(7, Math.min(p.len - 9, d - r.cum[lo])); Net.sample(p, s, sp); const dist = Math.hypot(sp.x - P.pos.x, sp.z - P.pos.z);
        if (dist > 290 || dist < (fill > 0 ? 45 : 90) || !tileLoaded(sp.x, sp.z) || (fill <= 0 && inView(sp.x, sp.z, 260))) continue; let bad = false; for (const o of live) if (Math.hypot(o.x - sp.x, o.z - sp.z) < 22) bad = true; if (bad) continue;
        const v = put(bt, [{ p, s0: 0, s1: p.len, stopT: 0, cleared: false, ri: lo }], s, lane, r, lo); if (!v) return; v.v = 5; onRoad.add(key); while (v.sp * 2 < r.stops.length && (r.stops[v.sp * 2] < lo || (r.stops[v.sp * 2] === lo && r.stops[v.sp * 2 + 1] < s + 8))) v.sp++; return;
      }
    }
    if (onRoad.size > 60) onRoad.clear();
  }
  /** now and then a car parked at the kerb pulls out, when there is room ahead of it and nobody comes, bicycles first */
  let leaveCool = 12;
  function leaveKerb() {
    const n = net.v!; let best: [string, number, number, number, number] | null = null, bd = 1e9;
    for (const [key, pt] of tiles) { const t = ctx.tiles.get(key); if (!t || Math.abs(t.ox + 128 - P.pos.x) > 230 || Math.abs(t.oz + 128 - P.pos.z) > 230) continue;
      for (let k = 0; k < pt.n; k++) { const o = k * REC, x = pt.rec[o], z = pt.rec[o + 1], d = Math.hypot(x - P.pos.x, z - P.pos.z); if (d < 16 || d > 95 || rnd() > 0.2) continue; const w = Math.abs(d - 40); if (w >= bd) continue; const h = pt.rec[o + 2], ty = types[pt.rec[o + 3]]; let ap = -1, s = 0, off = 0;
        n.near(x, z, 8, (e) => { if (ap >= 0 || e.bike || e.len < 40) return; for (const d2 of [0, 1]) { if ((d2 === 0 && e.one === -1) || (d2 === 1 && e.one === 1)) continue; const q = e.id * 2 + d2, p = n.path(q, n.lanesDir(e, d2) - 1); for (let u = 14; u < p.len - 24; u += 1) { Net.sample(p, u, sq); const dx = x - sq.x, dz = z - sq.z; if (Math.abs(dx * sq.tx + dz * sq.tz) > 0.6) continue; const l = -dx * sq.tz + dz * sq.tx; if (l > 1.4 && l < 4.5 && Math.cos(h - Math.atan2(sq.tx, -sq.tz)) > 0.97) { ap = q; s = u; off = l; } break; } } });
        if (ap < 0) continue; const fx = Math.sin(h), fz = -Math.cos(h); let room = true; for (let j = 0; j < pt.n && room; j++) if (j !== k) { const dx = pt.rec[j * REC] - x, dz = pt.rec[j * REC + 1] - z, a = dx * fx + dz * fz, l = -dx * fz + dz * fx; if (Math.abs(l) < 1.6 && a > 0 && a < ty.L + 2.6) room = false; } if (!room) continue;
        for (const o2 of live) if (Math.hypot(o2.x - x, o2.z - z) < 7) room = false; if (!room) continue; bd = w; best = [key, k, ap, s, off]; } }
    if (!best) return false; const [key, k, ap, s, off] = best, pt = tiles.get(key)!, ty = types[pt.rec[k * REC + 3]], paint = pt.rec[k * REC + 4], e = n.edges[ap >> 1], lane = n.lanesDir(e, ap & 1) - 1, p = n.path(ap, lane), v = put(ty, [{ p, s0: 0, s1: p.len, stopT: 0, cleared: false }], s, lane); if (!v) return false;
    v.paint = paint; v.off = v.offT = off; v.mode = 4; v.rate = 0.42; v.hold = 3.5; v.h = v.hOld = pt.rec[k * REC + 2]; v.x = pt.rec[k * REC]; v.z = pt.rec[k * REC + 1]; const left = takeOut(ctx, key, pt, k, types); if (left) tiles.set(key, left); else tiles.delete(key); parkDirty = true; api.leaves++; return true;
  }
  const pickWeightedIdx = () => { let tot = 0; for (const w of paintW) tot += w; let r = rnd() * tot; for (let i = 0; i < paintW.length; i++) { r -= paintW[i]; if (r <= 0) return i; } return 0; };
  const kill = (v: Veh) => { v.live = false; };

  /** 0 green, 1 yellow, 2 red for the approach p of a signalised junction: the same clock props.ts draws (signalAhead), the local clock only if props has no signal there */
  const sq3 = { x: 0, z: 0, tx: 0, tz: 0 };
  const sigState = (node: number, ap: number, p: Path): 0 | 1 | 2 => {
    const sg = net.v!.signals.get(node); if (!sg) return 0; void ap;
    const hx = p.tan[p.n * 2 - 2], hz = p.tan[p.n * 2 - 1], ex = p.xz[p.n * 2 - 2], ez = p.xz[p.n * 2 - 1], nn = net.v!.nodes[node];
    const a = signalAhead(ex - hx * 12, ez - hz * 12, hx, hz, 45);
    if (a && Math.hypot(a.x - nn[0], a.z - nn[1]) < 30) return (2 - a.state) as 0 | 1 | 2;
    const h = Math.atan2(hx, -hz), g = Math.abs(Math.cos(wrapPi(h - sg.ref))) > 0.7 ? 0 : 1, t = (ctx.time + sg.off) % 64;
    if (g === 0) return t < 26 ? 0 : t < 29 ? 1 : 2; return t < 32 ? 2 : t < 58 ? 0 : t < 61 ? 1 : 2;
  };
  void sq3;
  // bus stops from props (kind bus_stop), per tile; a bus brakes to the one on its right side, waits, and goes on
  const busByTile = new Map<string, { x: number; z: number; key: number }[]>(); let busList: { x: number; z: number; key: number }[] = [];
  const busRefresh = () => { busList = []; for (const l of busByTile.values()) busList.push(...l); };
  /** the junction is shared by cars that cannot meet: same approach (a queue), or two cars going straight in opposite directions */
  const compat = (o: Veh, ap: number, turn: number, head: number) => o.commitAp === ap || (Math.abs(o.commitTurn) < 0.55 && Math.abs(turn) < 0.55 && Math.cos(wrapPi(o.commitHead - head)) < -0.8);
  // ---- who may enter a junction: every car that is let in keeps its way through it (the zone) until its tail is out. Nobody else is let in whose way touches a kept one. Two cars that cross can then never meet inside and hold each other
  const ZN = 40, MINE = MAXV + NC, zones = new Float32Array((MINE + 1) * ZN * 4), zoneN = new Int16Array(MINE + 1), zoneT = new Int32Array(MINE + 1).fill(-1), zp = { x: 0, z: 0, tx: 0, tz: 0 }, zbox = new Float32Array((MINE + 1) * 4);
  const lineOf = (g: Seg) => Math.min(g.s1, g.p.len - net.v!.setBack(g.p.ap)), big = (nd: number) => net.v!.dd[nd] >= 3 || net.v!.signals.has(nd), held = (g: Seg) => big(g.p.node) || net.v!.stops.has(g.p.ap);
  /** the last piece of the way that belongs to the junction after piece k: turns, links inside one junction, and links with no room for the car before the next line (it would stand in the junction it came from) */
  const reach = (v: Veh, k: number) => {
    const n = net.v!, at = (i: number) => { while (!v.seq[i] && v.seq.length < 14 && (v.pi >= MAXV ? cycExtend(v) : extend(v))); return v.seq[i]; }; let last = k + 1; for (;;) {
      if (!at(last)?.p.conn) return last - 1; let q = last + 1, room = 0; while (at(q) && (v.seq[q].p.conn || !held(v.seq[q]))) { room += v.seq[q].s1 - v.seq[q].s0; q++; }
      const g = v.seq[q]; if (!g || !at(q + 1) || !(n.cluster[n.start(g.p.ap)] === n.cluster[g.p.node] || room + lineOf(g) - g.s0 < v.t.L + 1)) return last; last = q + 1;
    }
  };
  /** writes the points of the way from d metres ahead of the centre until the tail is out of the junction that begins after segment k (k = -1: it is in it now, k = -2: only the body) */
  const zone = (v: Veh, slot: number, d: number, k: number) => {
    let e = v.t.L / 2; if (k > -2) { e = -v.s; for (let i = 0, m = reach(v, k); i <= m; i++) e += i ? v.seq[i].s1 - v.seq[i].s0 : v.seq[i].s1; e += v.t.L; if (slot < MINE && !(v.commit < 0 && v.wish > 30)) e = Math.min(e, v.toLine + v.t.L / 2); /* it goes no further than the next line where it has not been let in */ }
    if (net.v!.flat.size) { const g = k > -2 ? v.seq[reach(v, k) + 1] : v.seq[0], F = g && !g.p.conn ? net.v!.flat.get(g.p.ap) ?? 0 : 0; if (k > -2) e += F; else if (F > v.s) e = F - v.s + v.t.L; } // it leaves beside a street that comes in at a flat angle: they share the ground for some metres more
    let n = 0, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (; n < ZN; n++, d += 2) { const a = pointAt(v, Math.min(d, e), zp), o = (slot * ZN + n) * 4; if (a.x < x0) x0 = a.x; if (a.x > x1) x1 = a.x; if (a.z < z0) z0 = a.z; if (a.z > z1) z1 = a.z; zones[o] = a.x; zones[o + 1] = a.z; zones[o + 2] = a.tx; zones[o + 3] = a.tz; if (d >= e) { n++; break; } } zoneN[slot] = n; zbox[slot * 4] = x0; zbox[slot * 4 + 1] = z0; zbox[slot * 4 + 2] = x1; zbox[slot * 4 + 3] = z1;
  };
  /** the vehicle that is in (or let into) a junction and whose way touches the way of v through the junction after segment i; dl = metres to the line */
  const conflict = (v: Veh, i: number, ap: number, dl: number): Veh | null => {
    let own = false; const n = net.v!;
    for (const L of [live, cycs]) for (const o of L) {
      if (o === v || Math.abs(o.x - v.x) + Math.abs(o.z - v.z) > 90 || (o.pi >= MAXV && o.stuck > 8) /* a cyclist who stands gives up the turn; its body still counts */) continue; const inn = o.inside && n.dd[o.node] >= 3; const lk = !o.seq[0].p.conn && o.seq[0].cleared, turn = !v.paused && o.commit < 0 && o.waiting && o.asks && o.wish > 30 && o.wish > v.wish && (!o.full || v.seq[i + 2]?.p.ap === o.seq[o.wi + 2]?.p.ap /* its way out is full: only those hold back who would take the next free place there */); /* it has waited long enough: whoever has not been let in yet lets it go first */ if (o.commit < 0 && !inn && !lk && !turn) continue; const rg = v.ringT > ctx.time && o.ringT > ctx.time && o.ring === v.ring && ctx.time - o.commitT > 4; /* it waits for somebody who waits for me */ if (rg && turn && o.commit < 0 && !inn && !lk) continue; if ((o.commit >= 0 && o.commitAp === ap) || (o.seq[0].p.conn ? o.prev?.p.ap : o.seq[0].p.ap) === ap) continue; // same approach: a queue
      if (zoneT[o.pi] < 0 || frameN - zoneT[o.pi] > 2) { zoneT[o.pi] = frameN; /* good for three frames: a claim or a pause makes it new at once */ let k = o.commit >= 0 ? o.seq.findIndex((g) => !g.p.conn && n.cluster[g.p.node] === o.commit) : -1; if (k < 0) k = o.seq[0].p.conn ? -1 : lk ? 0 : -2; if (turn) k = o.wi; if (o.paused && !(o.asks && o.stuck > 15)) k = -2; /* after 15 s in the junction, and with its way free of people, it goes before all who have not been let in */ zone(o, o.pi, -o.t.L / 2, k); }
      if (!own) { own = true; zone(v, MINE, v.t.L / 2 + Math.max(0, dl), i); }
      const w = (v.t.W + o.t.W) / 2, r1 = w + 0.5 + (v.t.L > 8 || o.t.L > 8 ? 0.5 : 0), r2 = w - 0.05, a0 = MINE * ZN * 4, a1 = a0 + zoneN[MINE] * 4, b0 = o.pi * ZN * 4, b1 = b0 + zoneN[o.pi] * 4, B = o.pi * 4, M = MINE * 4; if (zbox[M] > zbox[B + 2] + r1 || zbox[B] > zbox[M + 2] + r1 || zbox[M + 1] > zbox[B + 3] + r1 || zbox[B + 1] > zbox[M + 3] + r1) continue;
      if ((rg || (v.paused && o.paused && v.stuck > o.stuck)) && o.v < 0.3) { const c = Math.sin(o.h), e = -Math.cos(o.h), L = o.t.L / 2 + 0.4, W = w + 0.3; let hit = false; for (let a = a0; a < a1 && !hit; a += 4) { const x = zones[a] - o.x, z = zones[a + 1] - o.z; hit = Math.abs(x * c + z * e) < L && Math.abs(-x * e + z * c) < W; } if (hit) return o; continue; } // it cannot go before me: only its body counts, its way does not
      if (v.v < 0.5 && dl < 2) { const c = Math.sin(v.h), e = -Math.cos(v.h); let me = false; for (let b = b0; b < b1 && !me; b += 4) { const x = zones[b] - v.x, z = zones[b + 1] - v.z; me = Math.abs(x * c + z * e) < v.t.L / 2 - 0.3 && Math.abs(-x * e + z * c) < w - 0.15 && (zones[b] - o.x) ** 2 + (zones[b + 1] - o.z) ** 2 > (o.t.L / 2) ** 2; } if (me) continue; } // I stand in its way: it cannot go before me, so to wait for it would be for ever
      for (let a = a0; a < a1; a += 4) { if (zones[a] < zbox[B] - r1 || zones[a] > zbox[B + 2] + r1 || zones[a + 1] < zbox[B + 1] - r1 || zones[a + 1] > zbox[B + 3] + r1) continue; for (let b = b0; b < b1; b += 4) { const x = zones[a] - zones[b], z = zones[a + 1] - zones[b + 1], d2 = x * x + z * z; if (d2 < r1 * r1 && (d2 < r2 * r2 || zones[a + 2] * zones[b + 2] + zones[a + 3] * zones[b + 3] > -0.94)) return o; } }
    }
    return null;
  };
  const byId = (id: number) => { for (const o of live) if (o.id === id) return o; for (const o of cycs) if (o.id === id) return o; return null; };
  /** follows who waits for whom from here. When that comes back, these vehicles would stand for good: they learn that they are one circle (conflict() then lets the first go that can), and a body in the way backs off */
  const findRing = (v: Veh) => {
    const m: Veh[] = [v]; for (let o = v; m.length < 14; ) { const n = o.on > 0 ? byId(o.on) : null; if (!n) return; if (n === v) break; if (n.still < 3 && n.pi < MAXV) return; if (m.includes(n)) return; /* a circle further on: its own cars see to it */ m.push(o = n); } if (byId(m[m.length - 1].on) !== v) return;
    let id = v.id; for (const o of m) id = Math.min(id, o.id); for (const o of m) { o.ring = id; o.ringT = ctx.time + 1.2; o.heldAp = -1; } api.rings++;
    for (let i = 0; i < m.length; i++) { const a = m[i], b = m[(i + 1) % m.length]; if (!a.touch || b.pi >= MAXV || b.yieldT > ctx.time - 4 || a.yieldT > ctx.time - 4 || b.back > 0 || Math.max(a.still, b.still) < 9) continue; let o = inJ(b) && !inJ(a) ? a : b, w = o === a ? b : a; if (o.yieldT > w.yieldT) [o, w] = [w, o]; /* that one has tried and could not: now the other one */ o.back = 3; o.backT = ctx.time; o.heldT = 0; o.yieldTo = w.id; o.yieldT = ctx.time + 11; if (o.commit >= 0 && !inJ(o)) giveBack(o); api.yields++; return; }
    // nobody touches, but a body stands in the way of one that waits at its line: out of the junction again, if nobody is behind it
    for (let i = 0; i < m.length; i++) { const a = m[i], b = m[(i + 1) % m.length]; const cyc = a.pi >= MAXV; /* a cyclist who cannot get by its corner */ if (!(cyc ? a.stuck > 9 : a.waiting && inJ(b) && a.still > 9) || b.pi >= MAXV || b.back > 0 || b.yieldT > ctx.time - 6 || b.still < 9) continue; b.back = 5; b.backT = ctx.time; b.heldT = 0; b.yieldTo = a.id; b.yieldT = ctx.time + 13; if (b.inside && b.commit >= 0) b.paused = true; zoneT[b.pi] = -1; api.yields++; return; }
  };
  /** gives the junction back while its line is still ahead */
  const giveBack = (v: Veh) => { const g = v.seq.find((q) => !q.p.conn && net.v!.cluster[q.p.node] === v.commit); v.commit = -1; zoneT[v.pi] = -1; if (g) { g.cleared = false; g.stopT = 0; } };
  const claim = (v: Veh, p: Path, turn: number, head: number) => { if (v.ringT > ctx.time) { for (const o of live) if (o !== v && o.ringT > ctx.time && o.ring === v.ring) { o.ringT = -99; if (o.commit >= 0 && o.v < 0.3) { if (o.inside) { o.paused = true; zoneT[o.pi] = -1; } else giveBack(o); } } v.ringT = -99; api.ringGo++; } if (DEBUG) (v as any).log = `claim ${net.v!.cluster[p.node]} from ${p.ap} t${ctx.time.toFixed(1)} v${v.v.toFixed(1)} was${v.commit}`; if (DEBUG) { const m = (v as any).saw = {} as Record<number, string>; for (const o of live) if (o !== v && Math.abs(o.x - v.x) + Math.abs(o.z - v.z) < 60) m[o.id] = `at ${o.x.toFixed(0)},${o.z.toFixed(0)} v${o.v.toFixed(1)} W${+o.waiting} asks${+o.asks} w${o.wish.toFixed(0)} wi${o.wi} zT${frameN - zoneT[o.pi]} zN${zoneN[o.pi]} box${[0, 1, 2, 3].map((q) => zbox[o.pi * 4 + q].toFixed(0)).join(',')} C${o.commit} cap${o.commitAp} tl${o.toLine.toFixed(0)} in${+o.inside} m${o.mode} off${o.off.toFixed(1)} zn${zoneT[o.pi] === frameN ? zoneN[o.pi] : -1} dl${(lineOf(v.seq[0]) - v.s - v.t.L / 2).toFixed(1)} ${o.seq.map((g) => (g.p.conn ? 'x' : '') + net.v!.cluster[g.p.node] + (g.cleared ? '!' : '') + ':' + (g.s1 - g.s0).toFixed(0)).join(' ')}`; } zoneT[v.pi] = -1; v.wish = 0; v.commitT = ctx.time; v.commit = net.v!.cluster[p.node]; v.commitAp = p.ap; v.commitTurn = turn; v.commitHead = head; };
  /** who made the last junction check say no (id of a vehicle, -1 the rider, -2 a person), for the log */ let by = -9;
  const claimable = (me: Veh, i: number, ap: number, dl: number) => { if (me.heldAp === ap && (frameN + me.id) % 3 && (dl > Math.max(16, me.v * me.v / 6 + 8) || (me.heldBy >= 0 && me.waiting && me.v < 0.05))) { if (me.heldBy >= 0) by = me.heldBy; return me.heldBy < 0; } /* far from the line, or while it waits, a car looks at the ways of the others every third time only */ const o = conflict(me, i, ap, dl); me.heldAp = ap; me.heldBy = o ? o.id : -1; if (o) by = o.id; return !o; };
  /** the rider goes first at a junction: when in it, or about to be in it in 2.5 s. Not when behind this car (it would wait for the rider and the rider for it), and not when standing there for more than 4 s out of its way (riderLimit still guards its path) */
  let idleT = 0; const riderHolds = (me: Veh, nn: number[], r: number, turn: number) => {
    const dx = P.pos.x - me.x, dz = P.pos.z - me.z, fx = Math.sin(me.h), fz = -Math.cos(me.h), al = dx * fx + dz * fz, la = -dx * fz + dz * fx, L2 = me.t.L / 2;
    if (al < L2 + 0.3) return al > -L2 - 1.5 - P.speed && Math.abs(turn) > 0.5 && la * turn > 0 && Math.abs(la) < 4 && idleT < 4; // beside it: only a turn across the rider waits
    if (idleT > 4) return false; const sp = Math.max(0, P.speed) * 2.5; for (const u of [0, 0.5, 1]) if (Math.hypot(P.pos.x + Math.sin(P.heading) * sp * u - nn[0], P.pos.z - Math.cos(P.heading) * sp * u - nn[1]) < r) return true; return false;
  };
  /** can this car enter the junction: nobody conflicting holds it, nobody crossing about to arrive, nobody waiting longer */
  const nodeClear = (me: Veh, i: number, node: number, ap: number, turn: number, head: number, dl: number) => {
    const nn = net.v!.nodes[node], c = net.v!.cluster[node];
    for (const o of live) {
      if (o === me) continue; by = o.id;
      if (o.jc === c && o.jap !== ap) { if (o.v > 1 && !(me.wish > 30 && (o.commit >= 0 || o.jd > o.v * o.v / 6 + 10)) /* it has been let in: claimable() looks at its real way; or it will not be let in before me */ && o.jd / o.v < (Net.rank(net.v!.edges[o.jap >> 1].h) > Net.rank(net.v!.edges[ap >> 1].h) ? 4.4 : 3.4) * (me.waitT > 25 ? 0.62 : 1) && !compat(o, ap, turn, head)) return false; if (o.waiting && !(me.ringT > ctx.time && o.ringT > ctx.time && o.ring === me.ring) && (o.waitT > me.waitT || (o.waitT === me.waitT && o.id < me.id)) && !(me.wish > 30 && me.wish >= o.wish) /* the same order as in conflict(), or two wait for each other */ && o.jd < 27 && !compat(o, ap, turn, head)) return false; }
    }
    by = -1; return !riderHolds(me, nn, 9, turn) && claimable(me, i, ap, dl);
  };

  /** right turn on red after the stop: nobody comes from the left or out of the junction into the same street */
  const rightOnRed = (me: Veh, i: number, node: number, ap: number, dl: number) => {
    const n = net.v!, c = n.cluster[node], nn = n.nodes[node], out = me.seq[i + 2]?.p.ap ?? -1; if (riderHolds(me, nn, 14, 1) || exitFull(me, i, dl)) return false;
    for (const o of live) { if (o === me) continue; if (o.inside && n.cluster[o.node] === c) { if (o.v > 0.3 && (o.seq[0].p.ap === out || Math.hypot(o.x - me.x, o.z - me.z) < 11)) { by = o.id; return false; } continue; } if (o.jc === c && o.jap !== ap && o.v > 1.5 && o.jd / o.v < 4.5) return false; }
    for (const b of cycs) if (Math.hypot(b.x - me.x, b.z - me.z) < 9 + b.v * 1.5 && (b.x - me.x) * Math.sin(me.h) - (b.z - me.z) * Math.cos(me.h) < me.t.L / 2 + 4) return false; return true;
  };
  const w2 = (id: number) => id;
  /** two cars that meet on a narrow street pass each other at walking to cycling pace when their sides clear; (tx,tz) = my direction there, (dx,dz) = from my path to the other body */
  const meets = (v: Veh, w: Veh, tx: number, tz: number, dx: number, dz: number) => Math.sin(w.h) * tx - Math.cos(w.h) * tz < -0.85 && Math.abs(dx * tz - dz * tx) > (v.t.W + w.t.W) / 2 - 0.12;
  /** a left turn waits for oncoming cars that go straight or right and are close; on yellow it only waits for those already in the junction */
  const oncoming = (me: Veh, node: number, head: number, yellow: boolean) => { const c = net.v!.cluster[node]; for (const o of live) { const inC = o.inside && net.v!.cluster[o.node] === c; if (o === me || (!inC && o.jc !== c) || Math.cos(wrapPi(o.h - head)) > -0.75) continue; const k = o.seq.find((g) => g.p.conn && net.v!.cluster[g.p.node] === c)?.p; if (k && k.turn < -0.5) continue; if (inC ? o.v > 0.3 : !yellow && o.jd < 50 && (o.v > 1 ? o.jd / o.v < 3.3 : o.jd < 18 && o.v > 0.2)) { by = o.id; return true; } } return false; };
  /** the light has just changed: cars that stood on the far side start now and go first */
  const facing = (me: Veh, node: number, head: number) => { const c = net.v!.cluster[node]; for (const o of live) if (o !== me && o.jc === c && o.jd < 24 && Math.cos(wrapPi(o.h - head)) < -0.75) { by = o.id; return true; } return false; };
  /** where a rider who stands for more than two seconds stands on this lane, metres along it; -1 when not on it. Kept until they move */
  const riderOn = new Map<Path, number>(); let onX = 0, onZ = 0; const standsOn = (p: Path) => {
    if (Math.abs(P.pos.x - onX) + Math.abs(P.pos.z - onZ) > 0.3) { riderOn.clear(); onX = P.pos.x; onZ = P.pos.z; } // walked the bike aside
    if (idleT < 2) { if (riderOn.size) riderOn.clear(); return -1; } let s = riderOn.get(p); if (s !== undefined) return s; s = -1; let bd = 1.7; for (let d = 0; d <= p.len; d += 1) { Net.sample(p, d, sq3); const q = Math.hypot(P.pos.x - sq3.x, P.pos.z - sq3.z); if (q < bd) { bd = q; s = d; } } riderOn.set(p, s); return s;
  };
  /** the next line comes soon after the junction and those who are on the way to it already fill the room before it: who enters now would stand in the junction until that light changes */
  const noRoom = (me: Veh, i: number) => {
    const n = net.v!, c = n.cluster[me.seq[i].p.node]; let R = 0, j = i + 2, slow = false, last = -1;
    let rider = false; for (; ; j++) { const g = me.seq[j]; if (!g) return false; const rs = standsOn(g.p); if (rs >= 0) { R += rs - g.s0 - 3.5; rider = true; break; } if (g.p.conn) { R += g.p.len; continue; } if (held(g) && n.cluster[n.start(g.p.ap)] !== n.cluster[g.p.node] && n.cluster[g.p.node] !== c) { R += lineOf(g) - g.s0; break; } R += g.s1 - g.s0; if (R > 60) return false; } if (R > 60 || (R < me.t.L + 1 && !rider)) return false; // shorter than the car: reach() has made it a part of the junction
    const end = me.seq[j], line = rider ? standsOn(end.p) - 1 : lineOf(end), ap = me.seq[i].p.ap, b = me.seq[i + 2].p; for (const o of live) { if (o === me || Math.abs(o.x - me.x) + Math.abs(o.z - me.z) > 110) continue; let on = false; for (let q = i + 2; q <= j && !on; q++) on = o.seq[0].p.key === me.seq[q].p.key /* not the object: the lane cache is emptied on long rides */ && (q < j || o.s < line + o.t.L / 2); if (!on) on = o.commit === c && (o.inside ? o.seq[1]?.p.key === b.key : (o.commitAp !== ap || (o.x - me.x) * Math.sin(me.h) - (o.z - me.z) * Math.cos(me.h) > 0) && o.seq[2]?.p.key === b.key); /* let in already, or on its turn into this street */ if (on) { R -= o.t.L + 1.7; if (o.v < 2) slow = true; last = o.id; } }
    if (R > me.t.L + 0.5 || last < 0) return false; if (!rider && !slow && n.signals.has(end.p.node) && sigState(end.p.node, end.p.ap, end.p) === 0) return false; by = last; return true;
  };
  /** the far side of the junction is full: a car that enters now would stop on the crossing and block the other street */
  const exitFull = (me: Veh, i: number, dl: number) => { const k = me.seq[i + 1]?.p, b = me.seq[i + 2]; if (!k?.conn || !b) return false; const L = me.t.L; if (noRoom(me, i)) return true; const way = me.seq[i].s1 - lineOf(me.seq[i]) + k.len + 2; // to where the street behind begins
    for (let d = 3; d < 25; d += 2.6) { let q = false; for (const o of live) { if (o === me || o.v > 0.9 || Math.abs(o.x - me.x) + Math.abs(o.z - me.z) > 60) continue; if (!q) { pointAt(me, L / 2 + Math.max(0, dl) + d, sq3); q = true; } const c = Math.sin(o.h), e = -Math.cos(o.h), dx = sq3.x - o.x, dz = sq3.z - o.z; if (c * sq3.tx + e * sq3.tz > 0.85 && d > Math.max(14, way)) continue; if (Math.abs(dx * c + dz * e) < o.t.L / 2 + 0.7 && Math.abs(-dx * e + dz * c) < o.t.W / 2 + me.t.W / 2 + 0.2) { by = o.id; return true; } } } for (let d = 5; d < 19; d += 2.5) { pointAt(me, L / 2 + dl + d, sq3); const near = me.waiting && me.waitT > 12 ? 1.1 : 2; for (let j = 0; j < nd; j++) if ((owner[j] === -2 || (owner[j] >= MAXV && (cycs[owner[j] - MAXV]?.v ?? 9) < 0.5) /* a bicycle that waits at the next light */) && Math.abs(disc[j * 3] - sq3.x) < near && Math.abs(disc[j * 3 + 1] - sq3.z) < near) { by = -2; return true; } } for (const d of [L * 0.5, L + 1.5]) { Net.sample(b.p, b.s0 + d, sq3); for (const o of live) if (o !== me && o.v < 0.8 && Math.abs(o.x - sq3.x) + Math.abs(o.z - sq3.z) < 12 && Math.sin(o.h) * sq3.tx - Math.cos(o.h) * sq3.tz > 0.7) { const dx = sq3.x - o.x, dz = sq3.z - o.z, al = dx * Math.sin(o.h) - dz * Math.cos(o.h), la = dx * Math.cos(o.h) + dz * Math.sin(o.h); if (Math.abs(la) < 1.6 && Math.abs(al) < o.t.L / 2 + 0.6) { by = o.id; return true; } } } return false; };
  /** Passing somebody on a bicycle: at least 1.1 m between the mirror line and their elbow, over the centre line only when nothing comes, otherwise wait behind them. */
  const CLEAR = 0.35 + 1.15;
  /** no car that drives the same way stands or drives beside this one at the sideways place off */
  const beside = (v: Veh, off: number) => { const hx = Math.sin(v.h), hz = -Math.cos(v.h); for (const o of live) { const dx = o.x - v.x, dz = o.z - v.z; if (o === v || Math.abs(dx) + Math.abs(dz) > 24 || Math.abs(dx * hx + dz * hz) > (v.t.L + o.t.L) / 2 + 0.6) continue; if (Math.abs(v.off - dx * hz + dz * hx - off) < (v.t.W + o.t.W) / 2 + 0.25) return false; } return true; };
  const passBike = (v: Veh) => {
    const seg = v.seq[0], t = v.t, hx = Math.sin(v.h), hz = -Math.cos(v.h), w2 = t.W / 2; let best: Bk | null = null, rel = 0, ba = 1e9; v.keep = 1e9;
    for (let i = 0; i < nBk; i++) {
      const b = bk[i], dx = b.x - v.x, dz = b.z - v.z, a = dx * hx + dz * hz; if (a < -t.L / 2 - 2.2 - b.v * 0.3 || a > 42 || a >= ba || b.v < 0.5) continue;
      const r = v.off - dx * hz + dz * hx; if (Math.cos(b.h - v.h) < 0.8 || r < -w2 - 0.2 || r > w2 + CLEAR) continue; best = b; rel = r; ba = a; // r = place of the bicycle beside my path, right is positive
    }
    if (!best) { if (v.mode === 2) { v.passT = 0; v.offT = stripFree(v, 0, 1.5, 1.5) ? 0 : v.off; /* looked at again in every step of the way back */
        if (v.off < -0.3) for (const o of live) { if (o === v || Math.cos(o.h - v.h) < 0.7) continue; const dx = o.x - v.x, dz = o.z - v.z, g = dx * hx + dz * hz - (t.L + o.t.L) / 2; if (g > 0 && g < 14 && Math.abs(v.off - dx * hz + dz * hx) < 1.5 && g - 1 < v.keep) { v.keep = g - 1; v.keepV = o.v; } } } // it slots in behind the car ahead in its lane
      return; }
    const want = rel - CLEAR - w2, behind = ba > t.L / 2 + 1.5, vb = best.v, vp = Math.max(vb + 2.5, Math.min(Math.max(vb + 4.5, v.v), seg.p.v)), own = w2 + 0.1 - (seg.p.off ?? 0);
    if (!behind) { if (seg.p.edge) { v.mode = 2; v.offT = Math.min(v.offT, Math.max(want, Math.min(own, 0))); if (v.offT < v.off && !beside(v, v.offT)) v.offT = v.off; v.passT = vp; } return; } // beside them: keep away and finish it
    let ok = !seg.p.conn && !!seg.p.edge && (v.mode === 2 || v.v > 2.5) && !(v.jc >= 0 && v.jd < (ba + t.L) * vp / (vp - vb) * 0.8 + 6);
    if (ok) {
      const e = seg.p.edge!, T = (ba + t.L / 2 + 5) / (vp - vb), edge = (e.one ? -e.w / 2 : e.ln && (e.ln[0] + e.ln[1] > 2 || e.ln[2]) ? -0.1 : -e.w / 2 + 0.3) + w2; ok = seg.p.off! + want > edge;
      if (ok) for (const o of live) { if (o === v) continue; const dx = o.x - v.x, dz = o.z - v.z, a = dx * hx + dz * hz, l = v.off - dx * hz + dz * hx, anti = Math.cos(o.h - v.h) < 0; if (!anti && a > 0 && a < 34 && o.v < 3 && Math.abs(l) < 1.5) { ok = false; break; } /* a queue ahead: stay behind the bicycle */ if (Math.abs(l - want) > (t.W + o.t.W) / 2 + (anti ? 0.45 : 0.3)) continue; if (anti ? a > -t.L && a < ((vp + o.v) * T + 12) * (t.L > 7 ? 1.5 : 1) : a > -(t.L + o.t.L) / 2 - 3 - Math.max(0, o.v - v.v) * 3 && a < (t.L + o.t.L) / 2 + ba + 8) { ok = false; break; } }
    }
    if (ok) { if (v.mode !== 2) { v.passKey = best.k; api.passes++; } v.mode = 2; v.offT = want; v.rate = 0.24; v.passT = vp; } else if (v.mode === 2) { v.offT = stripFree(v, 0, 1.5, 1.5) ? 0 : v.off; v.passT = 0; } // broken off: back into the lane only where no car stands beside it
    // no room, or not yet far enough over: stay behind at their pace
    if (!ok || v.off > want + 0.25) { v.keep = ba - t.L / 2 - 0.9; v.keepV = vb; }
  };
  /** last guard against bodies that touch: would the next step push this outline into another one that is not leaving */
  const BX = new Float64Array(16), outline = (x: number, z: number, h: number, L: number, W: number, o: number) => { const fx = Math.sin(h) * L / 2, fz = -Math.cos(h) * L / 2, rx = Math.cos(h) * W / 2, rz = Math.sin(h) * W / 2; BX[o] = x + fx + rx; BX[o + 1] = z + fz + rz; BX[o + 2] = x + fx - rx; BX[o + 3] = z + fz - rz; BX[o + 4] = x - fx - rx; BX[o + 5] = z - fz - rz; BX[o + 6] = x - fx + rx; BX[o + 7] = z - fz + rz; };
  /** depth of overlap of the outlines at BX[0..7] and BX[8..15], 0 or less when apart */
  const depth = (h1: number, h2: number) => { let d = 1e9; for (const h of [h1, h1 + Math.PI / 2, h2, h2 + Math.PI / 2]) { const ax = Math.sin(h), az = -Math.cos(h); let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (let i = 0; i < 8; i += 2) { const p = BX[i] * ax + BX[i + 1] * az, q = BX[i + 8] * ax + BX[i + 9] * az; if (p < a0) a0 = p; if (p > a1) a1 = p; if (q < b0) b0 = q; if (q > b1) b1 = q; } d = Math.min(d, Math.min(a1, b1) - Math.max(a0, b0)); if (d <= 0) return d; } return d; };
  // ---- the rider's bike as a body. Its outline is BL x BW metres; nothing that drives may step into it
  const BL = 1.85, BW = 0.66; let turnR = 0, headR = 0, lastRX = NaN, lastRZ = NaN;
  /** would this vehicle, d metres further on, reach (deeper) into the rider's bike */
  const intoRider = (v: Veh, d: number) => {
    const t = v.t, dx = P.pos.x - v.x, dz = P.pos.z - v.z, R = (t.L + BL) / 2 + 1.5 + d; if (dx * dx + dz * dz > R * R) return false;
    const a = pointAt(v, d - t.zf, sp), x1 = a.x, z1 = a.z, b = pointAt(v, d - t.zr, sq), wb = t.zr - t.zf, ah = wb > 0 ? Math.atan2(x1 - b.x, -(z1 - b.z)) : v.h;
    const bx = b.x + Math.sin(ah) * t.zr, bz = b.z - Math.cos(ah) * t.zr, la = Math.abs(dx * Math.cos(v.h) + dz * Math.sin(v.h)), al = Math.abs(dx * Math.sin(v.h) - dz * Math.cos(v.h)), beside = al < t.L / 2 + 0.3 && la > t.W / 2 - 0.05;
    // half an arm's length stays free on both sides of the car, so two cars never close on somebody between them
    outline(P.pos.x, P.pos.z, P.heading, BL, BW, 8); outline(bx, bz, ah, t.L + 0.12, t.W + 0.6, 0); const d1 = depth(ah, P.heading); if (d1 <= 0) return false;
    outline(v.x, v.z, v.h, t.L + 0.12, t.W + 0.6, 0); return d1 > Math.max(0, depth(v.h, P.heading)) + (beside && v.v < 2.5 && d1 < 0.26 /* 4 cm stay free */ ? 0.004 : 1e-5); // no step deeper; along the flank a hair, or a rider who leans on the car would hold it for good
  };
  /** the speed at which this vehicle still stops short of (or stays behind) the rider: both are moved along their ways for three seconds, with the rider's real speed and turn */
  const riderLimit = (v: Veh) => {
    const t = v.t, dx = P.pos.x - v.x, dz = P.pos.z - v.z; if (dx * dx + dz * dz > 3600) return 1e9;
    const fx = Math.sin(v.h), fz = -Math.cos(v.h), al = dx * fx + dz * fz, la = Math.abs(-dx * fz + dz * fx), vr = P.speed, along = Math.cos(wrapPi(P.heading - v.h)), rear = -t.L / 2 - BL / 2; if (al < rear && along * vr >= 0) return 1e9; // comes up from behind: the rider's own care
    if (vr < 1 && Math.abs(al) < t.L / 2 + 0.3 && la > t.W / 2 - 0.05) return 2.2; // the rider stands at its side, perhaps leaning on it: the car leaves slowly and so frees the way; to wait would be a standoff
    const go = Math.max(v.v, 0.8); let x = P.pos.x, z = P.pos.z, h = P.heading;
    for (let k = 0; k <= 20; k++) {
      const tm = k * 0.15, d = go * tm; if (k) { h += turnR * 0.15 * Math.max(0, 1 - tm / 1.5); x += Math.sin(h) * vr * 0.15; z -= Math.cos(h) * vr * 0.15; }
      const a = pointAt(v, d, sp), ex = x - a.x, ez = z - a.z; if (ex * ex + ez * ez > (t.L + BL) * (t.L + BL) * 0.3 + 4) continue;
      const ah = Math.atan2(a.tx, -a.tz); outline(x, z, h, BL, BW + 0.3, 8); outline(a.x, a.z, ah, t.L + 0.3, t.W + 0.3, 0); if (depth(ah, h) <= 0) continue;
      const al2 = ex * a.tx + ez * a.tz; if (al2 < -t.L * 0.2 && al < t.L * 0.2) return 1e9; // the rider turns into its flank or tail: to brake would not help
      if (along > 0.7 && al > 0) { const g = al - t.L / 2 - BL / 2 - 0.8, need = (v.v - vr) ** 2 / (2 * Math.max(0.4, g)); return v.mode === 2 && need < 2.5 ? 1e9 : Math.sqrt(vr * vr * along * along + 2 * 4 * Math.max(0, g)); }
      return Math.sqrt(2 * 5 * Math.max(0, d - 1.1));
    }
    return 1e9;
  };
  // the bike's collisions ask ctx.solids; vehicles move, so they are not in its grid. The box of every body near the rider is added to the answer here: the bike then bumps, slides along and wobbles as at a parked car
  { const S = ctx.solids as any, base = S.resolve.bind(S);
    S.resolve = (p: { x: number; z: number }, r: number) => {
      let hit = base(p, r); if ((p.x - P.pos.x) ** 2 + (p.z - P.pos.z) ** 2 > 25) return hit;
      const push = (o: Veh) => {
        const dx = p.x - o.x, dz = p.z - o.z, R = o.t.L / 2 + 1.5; if (dx * dx + dz * dz > R * R) return; const c = Math.sin(o.h), e = -Math.cos(o.h), a = dx * c + dz * e, l = -dx * e + dz * c, hl = o.t.L / 2, hw = o.t.W / 2;
        const qa = Math.max(-hl, Math.min(hl, a)), ql = Math.max(-hw, Math.min(hw, l)); let na = a - qa, nl = l - ql, q = Math.hypot(na, nl), dep = r - q; if (dep <= 0) return;
        if (q < 1e-5) { const da = hl - Math.abs(a), dl = hw - Math.abs(l); if (dl < da) { na = 0; nl = Math.sign(l) || 1; dep = dl + r; } else { na = Math.sign(a) || 1; nl = 0; dep = da + r; } } else { na /= q; nl /= q; }
        const nx = na * c - nl * e, nz = na * e + nl * c; p.x += nx * (dep + 1e-3); p.z += nz * (dep + 1e-3); if (!hit || dep > hit.depth) hit = { nx, nz, depth: dep };
      };
      for (const o of live) push(o); for (const o of cycs) push(o); return hit;
    };
    // a place to put the rider (key R, recovery): clear of every vehicle, and a wide place also clear of the queue it stands in
    const free0 = S.free.bind(S); fixed = free0; S.free = (x: number, z: number, r: number) => { if (!free0(x, z, r)) return false; if ((x - P.pos.x) ** 2 + (z - P.pos.z) ** 2 > 14400) return true; const m = r + (r >= 0.8 ? 1.6 : 0.3); for (const o of live) { const dx = x - o.x, dz = z - o.z; if (Math.abs(dx) + Math.abs(dz) > 16) continue; const c = Math.sin(o.h), e = -Math.cos(o.h); if (Math.hypot(Math.max(0, Math.abs(dx * c + dz * e) - o.t.L / 2), Math.max(0, Math.abs(-dx * e + dz * c) - o.t.W / 2)) < m) return false; } for (const o of cycs) if (Math.hypot(x - o.x, z - o.z) < m + 0.9) return false; return true; }; }
  /** would the body touch another car (deeper than now) after d metres backwards */
  const backInto = (v: Veh, d: number) => {
    const t = v.t, a = pointAt(v, -d - t.zf, sp), x1 = a.x, z1 = a.z, b = pointAt(v, -d - t.zr, sq), h = Math.atan2(x1 - b.x, -(z1 - b.z)), x = b.x + Math.sin(h) * t.zr, z = b.z - Math.cos(h) * t.zr;
    for (const o of live) { if (o === v || Math.hypot(o.x - v.x, o.z - v.z) > (t.L + o.t.L) / 2 + 1) continue; outline(o.x, o.z, o.h, o.t.L + 0.1, o.t.W + 0.1, 8); outline(x, z, h, t.L + 0.1, t.W + 0.1, 0); const d1 = depth(h, o.h); if (d1 <= 0) continue; outline(v.x, v.z, v.h, t.L + 0.1, t.W + 0.1, 0); if (d1 > Math.max(0.03, depth(v.h, o.h)) + 1e-4) return true; }
    return false;
  };
  const blocked = (v: Veh, ahead = 0) => {
    if (intoRider(v, ahead || Math.max(0.35, v.v * 0.12))) { if (!ahead) { v.on = -1; v.touch = false; } if (DEBUG && !ahead) v.why = 'bike'; return true; }
    const t = v.t; let F = false, ax = 0, az = 0, ah = 0; for (const o of live) {
      if (o === v) continue; const dx = o.x - v.x, dz = o.z - v.z, R = (t.L + o.t.L) / 2 + 1; if (dx * dx + dz * dz > R * R) continue; const al = dx * Math.sin(v.h) - dz * Math.cos(v.h); if (al < -t.L * 0.45 || (al < 0 && v.mode !== 1 && (v.v > 4 || v.stuck > 3 || (v.v < 2.5 && o.stuck > 3)) && Math.cos(o.h - v.h) > 0.7)) continue; // side by side where lanes join: the one behind gives way
      if (!F) { F = true; const d = ahead || Math.max(0.35, v.v * 0.12), a = pointAt(v, d - t.zf, sp), x1 = a.x, z1 = a.z, b = pointAt(v, d - t.zr, sq); ah = Math.atan2(x1 - b.x, -(z1 - b.z)); ax = b.x + Math.sin(ah) * t.zr; az = b.z - Math.cos(ah) * t.zr; }
      outline(o.x, o.z, o.h, o.t.L + 0.1, o.t.W + 0.1, 8); outline(ax, az, ah, t.L + 0.1, t.W + 0.1, 0); const d1 = depth(ah, o.h); if (d1 <= 0) continue; outline(v.x, v.z, v.h, t.L + 0.1, t.W + 0.1, 0); if (d1 > Math.max(Math.cos(o.h - v.h) < -0.96 ? 0.22 : 0.03 /* two that meet may brush mirrors, or they would hold each other for good */, depth(v.h, o.h)) + 1e-4) { /* never deeper into another car */ if (!ahead) api.holds++; if (!ahead) { v.on = o.id; v.touch = true; } if (DEBUG && !ahead) v.why = 'touch' + o.id; return true; }
    } return false;
  };
  /** steers a little to the side to get past a body that stands in the way: the smallest offset that keeps the outlines apart for the next metres */
  const dodge = (v: Veh) => {
    const was = v.offT, m = v.mode, rate = v.rate; v.mode = 6; v.rate = 0.5;
    let left = true; { const hx = Math.sin(v.h), hz = -Math.cos(v.h), far = v.t.L > 7 ? 40 : 22; for (const o of live) { if (o === v || Math.cos(o.h - v.h) > -0.7) continue; const dx = o.x - v.x, dz = o.z - v.z, a = dx * hx + dz * hz, l = v.off - dx * hz + dz * hx; if (a > 0 && a < far && Math.abs(l + 1) < (v.t.W + o.t.W) / 2 + 0.8) left = false; } } // never to the left in front of somebody who comes the other way: they would stand nose to nose
    for (const o of [0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7]) { if (o < 0 && !left) continue; v.offT = o; if (!blocked(v, 0.6) && !blocked(v, 1.6) && !blocked(v, 3)) { v.passT = 0; v.wait = 3.5; api.dodges++; return true; } }
    v.offT = was; v.mode = m; v.rate = rate; return false;
  };
  function step(v: Veh, dt: number) {
    v.offOk = v.off; // when the move is taken back (pose), the sideways place goes back too, or the plan and the body part company
    const t = v.t, seg = v.seq[0], L = t.L, front = L / 2;
    const before = (c: number) => v.seq.some((q) => !q.p.conn && net.v!.cluster[q.p.node] === c); // the junction is still ahead
    if (v.commit >= 0 && !v.seq[0].p.conn && v.s - v.seq[0].s0 > t.L + 1 + (net.v!.flat.get(v.seq[0].p.ap) ?? 0) && !before(v.commit)) v.commit = -1;
    const had = v.commit; // it took the junction but cannot go: give the junction back, so that the others can move
    if (v.commit >= 0 && v.stuck > 5 && ctx.time - v.commitT > (v.mode === 1 && v.off < -0.7 ? 25 : 5)) { const g = v.seq.findIndex((q) => !q.p.conn && net.v!.cluster[q.p.node] === v.commit); let to = -v.s - front; for (let i = 0; i <= g; i++) to += i < g ? v.seq[i].s1 - (i ? v.seq[i].s0 : 0) : v.seq[i].p.len - net.v!.setBack(v.seq[i].p.ap) - (i ? v.seq[i].s0 : 0); if (g >= 0 && to > -1) { /* only while its line is still ahead */ v.commit = -1; v.seq[g].cleared = false; v.seq[g].stopT = 0; v.waitT = 0; } }
    // ---- where am I relative to the next junction
    v.inside = seg.p.conn; v.node = seg.p.node; v.ap = seg.p.ap; v.dN = v.inside ? 0 : Math.max(0, seg.p.len - v.s);
    let red = 0, ctlBy = 0, paused = 0, fullN = false, vDes = Math.min(seg.p.v, 20) * v.k * t.vmax, ctl = 99, stopWant = false;
    // curve and speed-limit changes ahead: slow down in time
    let dist = seg.s1 - v.s - front;
    for (let i = 1; i < v.seq.length && i < 3; i++) { const sg = v.seq[i]; vDes = Math.min(vDes, Math.sqrt(sg.p.v * v.k * sg.p.v * v.k + 2 * 3 * Math.max(0, dist))); dist += sg.s1 - sg.s0; }
    const lg = LET.v && LET.v !== v ? letGap(v) : 1e9; v.lets = lg < 1e8;
    // ---- junction control: first stop sign or signal ahead on the next few segments
    if (v.mode === 1 || v.stuck > 2.5 || v.held > 2.5) goRound(v); else { v.way = false; if (v.mode === 0 && v.offT !== 0) v.offT = 0; } if (v.mode === 0 || v.mode === 2) passBike(v); else v.keep = 1e9; if (v.offT !== 0 || v.off !== 0) { if (v.mode === 1) vDes = Math.min(vDes, 4.5); const dif = v.offT - v.off, m = (v.mode === 1 || v.mode === 6 ? v.rate : Math.min(v.rate, 0.05 + 0.3 * Math.abs(dif))) * v.v * dt; v.off += Math.max(-m, Math.min(m, dif)); if (Math.abs(v.off) < 0.02 && v.offT === 0) { v.off = 0; v.mode = 0; } } else if (v.mode !== 2 || v.offT === 0) v.mode = 0;
    if (v.mode === 2 && v.passT > 0) vDes = Math.min(vDes, v.passT);
    v.asks = false; v.jc = -1; v.jd = 99; let toLine = 1e9, room = seg.p.conn && big(seg.p.node) ? 0 : 1e6, base = seg.s0 - v.s;
    for (let i = 0; i < v.seq.length && i < 5; i++) { // five: some streets are cut into pieces of a few metres before a light
      const sg = v.seq[i], p = sg.p;
      if (!p.conn) {
        const kind = net.v!.stops.get(p.ap), sig = net.v!.signals.has(p.node), jn = net.v!.dd[p.node] >= 3, internal = net.v!.cluster[net.v!.start(p.ap)] === net.v!.cluster[p.node]; // short links inside a junction are not controlled again
        if ((kind || sig || jn) && !internal) {
          if (v.jc < 0) { v.jc = net.v!.cluster[p.node]; v.jd = base + p.len - sg.s0; v.jap = p.ap; }
          const minor = !sig && Net.rank(net.v!.edges[p.ap >> 1].h) < net.v!.top[p.node], sb = net.v!.setBack(p.ap), line = i > 0 && net.v!.dd[net.v!.start(p.ap)] === 2 && p.len < 22 ? Math.min(sg.s1 - 0.4, p.len - sb) : Math.max(sg.s0 + 0.3, Math.min(sg.s1 - 0.4, p.len - sb)), dl = base + (line - sg.s0) - front - 0.4;
          if (i > 0 && !sg.cleared && room + lineOf(sg) - sg.s0 < L + 1) { sg.cleared = true; api.links++; } // a link shorter than the car inside one big junction: it drives on, standing there would block the street it came from
          const mine = v.commit === net.v!.cluster[p.node]; if (dl > -1.2 && !sg.cleared && (!mine || sig)) { if (!mine && toLine > 1e8) toLine = Math.max(0, dl);
            const nx = v.seq[i + 1], turn = nx?.p.conn ? nx.p.turn : 0, head = Math.atan2(p.tan[p.n * 2 - 2], -p.tan[p.n * 2 - 1]); let need = true, full = false; by = -9; red = 0;
            if (sig) { const st = sigState(p.node, p.ap, p); red = st; sg.green = st === 0 ? (sg.green ?? 9) + dt : 0; sg.yel = st === 1 ? (sg.yel ?? 0) + dt : 0; if (st === 0) sg.halt = false; need = st === 2 || (st === 1 && (sg.halt /* it has begun to stop: the lower speed must not make it think again */ || dl > v.v * v.v / 9 + 1 || dl > Math.max(v.v, 1) * (2.8 - sg.yel)) && !(dl < 1.5 && (v.wish > 25 ? sg.yel < 2.4 : turn < -0.5 && sg.yel < 1.4))); if (st === 1 && need) sg.halt = true; if (!need && dl > -0.5 && dl < Math.max(14, v.v * v.v / 5 + 6)) need = (turn < -0.5 && (oncoming(v, p.node, head, st === 1) || (st === 0 && sg.green! < 1.2 && facing(v, p.node, head)))) || (st === 0 && (full = exitFull(v, i, dl)));
              if (v.lets && !mine) { need = true; by = LET.id; }
              if (mine) { need = st !== 0 && dl > v.v * v.v / 9 + 0.3 && !(v.mode === 1 && v.off < -0.7) /* beside the rider on the wrong side of the street: it goes through, the junction is kept for it */; if (need) v.commit = -1; } // it was let in, but the light changed while it can still stop
              else if (!need && dl < v.v * v.v / 6 + 4 && !(v.stuck > 2 && dl > 2)) { if ((dl > 0.2 || v.v < 1.5) && !claimable(v, i, p.ap, dl)) need = true; else claim(v, p, turn, head); }
              if (dl <= 0 && !sg.crossed) { sg.crossed = true; api.sigPasses++; if (st === 2 && v.v > 1 && !sg.rtor) { api.redRuns++; if (DEBUG) console.log(`red ${v.id} v${v.v.toFixed(1)} turn${turn.toFixed(1)} i${i} dl${dl.toFixed(1)} yel${sg.yel} green${sg.green} ${v.x.toFixed(0)},${v.z.toFixed(0)} mine${+mine} ct${(ctx.time - v.commitT).toFixed(1)} len${p.len.toFixed(1)} back${sb.toFixed(1)} s0 ${sg.s0.toFixed(1)} mode${v.mode} off${v.off.toFixed(1)} way${+v.way} may${+v.may}`); } } }
            else if (!kind) { // no sign: take the junction if nobody conflicting holds it, else wait at the line
              if (!minor && !v.lets && (dl > 50 || claimable(v, i, p.ap, dl)) && !(turn < -0.5 && dl < 14 && oncoming(v, p.node, head, false)) && !(dl < 14 && dl > -0.5 && exitFull(v, i, dl))) { need = false; if (dl < Math.max(16, v.v * v.v / 6 + 8) && !(v.stuck > 2 && dl > 2)) claim(v, p, turn, head); } else need = dl < 50;
            }
            // the rider stands between this car and the line, or just behind it: may it drive round them and through in one go
            if (v.mode === 1 && v.may && dl > -0.5) { v.may = false; if (red < 2 && claimable(v, i, p.ap, dl)) { need = false; sg.cleared = true; claim(v, p, turn, head); } else { v.mode = 0; v.offT = 0; } }
            else if (idleT > 10 && v.held > 2 && (v.mode === 0 || v.mode === 2) && dl < 16 && (v.lookT -= dt) <= 0) { v.lookT = 0.4; if (i === 0 && turn < -0.5 && v.held > 14 && oncoming(v, p.node, head, false) && turnOff(v, true)) { api.turnoffs++; return void pose(v, dt); } v.may = (red === 0 || (red === 1 && turn < -0.5)) && !(turn < -0.5 && oncoming(v, p.node, head, red === 1)) && !exitFull(v, i, dl) && (kind || minor ? nodeClear(v, i, p.node, p.ap, turn, head, dl) : !riderHolds(v, net.v!.nodes[p.node], 9, turn) && claimable(v, i, p.ap, dl)); v.asksT = !v.may; if (!v.may) v.full = exitFull(v, i, dl); if (DEBUG) v.mw = ` [red${red} kind${kind} minor${+minor} onc${+(turn < -0.5 && oncoming(v, p.node, head, false))} full${+exitFull(v, i, dl)} by${by}]`; }
            if (v.way && v.held > 2 && dl < 16 && red === 0) { full ||= v.full;  v.waiting = true; v.waitT = v.held; if (v.asksT || v.wish > 30) { v.wish += 5 * dt; v.wi = i; v.asks = true; } } // it waits for its turn like a car at the line
            if (need) {
              if (sig && red === 0 && by >= 0 && !full) { v.wish += dt; v.wi = i; v.asks = true; }
              ctl = Math.min(ctl, Math.max(0, dl)); stopWant = true;
              if (dl < 1.2 && v.v < 0.4) { sg.stopT += dt; v.waiting = true; v.waitT = sg.stopT; if (sig && turn > 0.5 && !v.t.bus && sg.stopT > 1.2 && (sg.green ?? 0) === 0 && p.lane === net.v!.lanesDir(p.edge!, p.ap & 1) - 1 && rightOnRed(v, i, p.node, p.ap, dl) && claimable(v, i, p.ap, dl)) { sg.cleared = sg.rtor = true; claim(v, p, turn, head); api.rtor++; } if (!sig && (kind ? sg.stopT > (kind === 'yield' ? 0 : 1.3) : true) && !v.lets && (sg.stopT > 45 || !(full = exitFull(v, i, dl))) && nodeClear(v, i, p.node, p.ap, turn, head, dl)) { sg.cleared = true; claim(v, p, turn, head); } else if (!sig && (by >= 0 || sg.stopT > 15) && (!full || sg.stopT > 15) && sg.stopT > 2) { v.wish += sg.stopT > 15 ? dt * 2 : dt; /* also when the way out is full: or those who come straight take every place that gets free */ v.wi = i; v.asks = true; } }
              fullN = full;
            }
          }
        }
      }
      if (ctl < 99) break; base += sg.s1 - sg.s0; if (p.conn ? big(p.node) : held(sg)) room = p.conn ? 0 : -(v.seq[i + 1] ? v.seq[i + 1].s1 - v.seq[i + 1].s0 : 0); else if (i > 0) room += sg.s1 - sg.s0;
    }
    v.lamp = red; if (stopWant) v.full = fullN; ctlBy = stopWant && by !== -9 ? by : 0; v.toLine = v.commit >= 0 && v.commit !== had ? 1e9 : toLine; if (!stopWant) v.waiting = false;
    if (ctl < 99) vDes = Math.min(vDes, Math.sqrt(2 * 3.2 * Math.max(0, ctl - 0.15)));
    // ---- bus route: pull in to the mapped stop with the front door beside it, wait, indicate, move off when the way beside it is free
    if (v.route && v.sp * 2 < v.route.stops.length) {
      const k = v.route.stops[v.sp * 2], at = v.route.stops[v.sp * 2 + 1]; let b2 = seg.s0 - v.s, bd = 1e9;
      for (const sg of v.seq) { if (sg.ri === k) { bd = b2 + Math.max(sg.s0 + 1, Math.min(sg.s1 - 0.5, at * sg.p.len / Math.max(1, sg.p.edge!.len))) - sg.s0 - front + 1.4; break; } b2 += sg.s1 - sg.s0; }
      if (bd < 1e8) {
        if (bd < -6) { v.sp++; v.dwell = 0; }
        else if (bd < 60) { const p = seg.p, room = p.edge && !p.edge.bl?.includes(p.ap & 1 ? 'L' : 'R') ? Math.min(0.5, p.edge.w / 2 - p.off! - t.W / 2 - 0.35) : 0; if (bd < 24 && !v.mode && !v.inside && room > 0.3 && stripFree(v, room, 9, 14)) { v.offT = room; v.mode = 3; v.rate = 0.13; }
          ctl = Math.min(ctl, Math.max(0, bd)); stopWant = true; vDes = Math.min(vDes, Math.sqrt(2 * 1.1 * Math.max(0, bd - 0.25))); if (bd < 1.6 && v.v < 0.25) { v.dwell += dt; if (v.dwell > 9 + ((k * 7) % 8)) { v.sp++; v.dwell = 0; v.hold = 1.6; api.busStops++; } } }
        else if (v.sp * 2 < v.route.stops.length && v.rk > k + 2) v.sp++;
      } else if (seg.ri !== undefined && seg.ri > k) v.sp++;
    }
    if (v.mode === 3 && !v.dwell && v.offT !== 0 && !(v.sp * 2 < v.route!.stops.length && ctl < 24 && stopWant && v.hold <= 0)) { if (v.hold > 0) { v.hold -= dt; vDes = 0; } else if (stripFree(v, 0, 7, 3) || (v.wait += dt) > 7) { v.offT = 0; v.wait = 0; } else vDes = 0; }
    // ---- leaving a parking space: indicate, look back, pull out
    if (v.mode === 4 && v.offT !== 0) { v.hold -= dt; vDes = 0; if (v.hold <= 0 && stripFree(v, 0, 16, 5)) v.offT = 0; else if (v.hold < -40) v.hold = 2; }
    if (v.mode === 4) vDes = Math.min(vDes, 3.4);
    // ---- obstacles on the path ahead
    const look = Math.min(52, v.v * 3 + 10); let hx = 0, hz = 0; { const a = pointAt(v, 0.5, sq); hx = a.tx; hz = a.tz; } const rm = t.W * 0.5 + 0.08, fx = hx, fz = hz;
    const passed = P.speed > 0.8 && (P.pos.x - v.x) * Math.sin(v.h) - (P.pos.z - v.z) * Math.cos(v.h) < front * 0.6 && Math.cos(P.heading - v.h) > 0.85; // the rider is beside or behind: drive on, do not stop in front of them
    let gap = 1e9, vL = 0, hard = false, nn = 0, who = -9, gw = ''; { const R = look + t.L + 6, R2 = R * R; for (let j = 0; j < nd; j++) { const dx = disc[j * 3] - v.x, dz = disc[j * 3 + 1] - v.z; if (dx * dx + dz * dz < R2 && owner[j] !== v.pi && !(passed && owner[j] === -1)) nb[nn++] = j; } }
    for (let k = 0; nn && k < STEPS.length && STEPS[k] <= look; k++) {
      const d = STEPS[k], a = pointAt(v, front + d, sp);
      for (let q = 0; q < nn; q++) {
        const j = nb[q], dx = a.x - disc[j * 3], dz = a.z - disc[j * 3 + 1], rr = (owner[j] === -2 && Math.max(v.stuck, v.waiting ? v.waitT : 0) > 10 ? 0.35 : v.mode === 1 && owner[j] === -1 ? 0.65 /* the outlines keep it off, intoRider() */ : disc[j * 3 + 2]) + rm; if (dx * dx + dz * dz > rr * rr) continue; // after a long wait at a busy crossing it takes a smaller gap between people
        const o = owner[j]; if (o < 0) { hard = true; if (d - 1.8 < gap) { gap = d - 1.8; who = -1; gw = o === -1 ? 'rider' : 'person'; vL = o === -1 ? Math.max(0, P.speed * Math.cos(P.heading - v.h)) * (P.speed > 1 ? 0.92 : 0) : 0; } continue; }
        if (o >= MAXV) { if (d - 1 < gap) { gap = d - 1; const c = cycs[o - MAXV]; vL = c ? Math.max(0, c.v * Math.cos(c.h - v.h)) : 1.5; who = c?.id ?? -9; gw = 'cyc'; } continue; } const w = pool[o]; if (!w.live) continue;
        const cs = Math.sin(w.h) * fx - Math.cos(w.h) * fz, same = cs > 0.5;
        if (same) { if (w.stuck < 20 || v.stuck < 20 || cs > 0.87) { if (d - 0.8 < gap) { gap = d - 0.8; vL = w.v; who = w.id; gw = 'lead'; } } continue; }
        if (v.stuck > 20 || w.stuck > 20) continue; // gridlock breaker
        if (meets(v, w, a.tx, a.tz, disc[j * 3] - a.x, disc[j * 3 + 1] - a.z)) { vDes = Math.min(vDes, 5); continue; }
        if (w.v < 0.5) { if (d < gap) { gap = d; vL = 0; who = w.id; gw = 'wall'; } } // a stopped car across my path is a wall; moving ones are handled by the prediction below
      }
    }
    // ---- crossing conflicts: where will each body be in the next seconds. Whoever can still stop gives way; if both can, the one farther away does.
    if (v.stuck < 20) for (const w of live) {
      const ddx = w.x - v.x, ddz = w.z - v.z, reach = (v.v + w.v) * 3.2 + (t.L + w.t.L) / 2 + 3.5; if (w === v || ddx * ddx + ddz * ddz > reach * reach || (Math.cos(w.h - v.h) > 0.7 && ddx * Math.sin(v.h) - ddz * Math.cos(v.h) < -1)) continue; /* never give way to the car behind */ const anti = Math.cos(wrapPi(w.h - v.h)) < -0.9, rr = t.W / 2 + w.t.W / 2 + (anti ? -0.12 : 0.5), rr2 = rr * rr;
      for (let k = 0; k < TAUS.length; k++) {
        const o = (v.pi * TAUS.length + k) * 6, o2 = (w.pi * TAUS.length + k) * 6; let hit = false;
        for (let a = 0; a < 6 && !hit; a += 2) for (let b = 0; b < 6; b += 2) { const ex = pred[o + a] - pred[o2 + b], ez = pred[o + a + 1] - pred[o2 + b + 1]; if (ex * ex + ez * ez < rr2) { hit = true; break; } }
        if (!hit) continue;
        const dMe = Math.max(v.v, 0.5) * TAUS[k], dOt = Math.max(w.v, 0.5) * TAUS[k], stopMe = v.v * v.v / 11 < dMe - front - 1.2, stopOt = w.v * w.v / 11 < dOt - w.t.L / 2 - 1.2;
        const yieldMe = stopMe && stopOt ? dMe > dOt || (dMe === dOt && v.id > w.id) : stopMe ? true : stopOt ? false : dMe > dOt;
        if (w.stuck > 20 || !yieldMe) break; const g = dMe - front - 2.2; if (g < gap) { gap = g; vL = 0; who = w.id; gw = 'pred'; } break;
      }
    }
    // two ways that join: like a zipper, the one nearer to the joint goes first and the other follows it as if it were already in front
    { const at = v.seq[0].p.conn ? 1 : 2, J = v.seq[at], K = v.seq[at - 1]; if (J && K?.p.conn) { let dv = K.s1 - (at > 1 ? K.s0 : v.s) - J.s0; if (at > 1) dv += v.seq[0].s1 - v.s; if (dv < 40) for (const w of live) {
      if (w === v || w.stuck > 8 || (w.waiting && (w.seq[0].p.conn || w.seq[0].p.ap !== v.seq[0].p.ap)) || Math.abs(w.x - v.x) + Math.abs(w.z - v.z) > 40) continue; const a2 = w.seq[0].p.conn ? 1 : 2, J2 = w.seq[a2], K2 = w.seq[a2 - 1]; if (J2?.p !== J.p || !K2 || K2.p === K.p || (a2 > 1 && w.commit < 0 && w.seq[0].p.ap !== v.seq[0].p.ap)) continue;
      let dw = K2.s1 - (a2 > 1 ? K2.s0 : w.s) - J2.s0; if (a2 > 1) dw += w.seq[0].s1 - w.s; if (dw > dv || (dw === dv && w.id > v.id)) continue; const g = dv - dw - (L + w.t.L) / 2 + Math.max(0, dv - 9) * 0.6; if (g < gap) { gap = g; vL = w.v; who = w.id; gw = 'join'; }
    } } }
    if (v.keep < gap) { gap = v.keep; vL = v.keepV; hard = true; gw = 'rider'; who = -1; }
    // somebody on a bicycle cuts in: brake hard, flash the headlamps, and sound the horn once
    if (gw === 'rider' && v.v > 4 && P.speed > 0.8 && (v.v - vL) ** 2 / (2 * Math.max(0.6, gap - 1)) > 3.6) { v.hardT = 0.7; if (ctx.time - v.hornT > 8) { v.hornT = ctx.time; v.flash = 1.1; api.horns++; ctx.emit('horn', { x: v.x, z: v.z, heavy: heavy(t) }); } }
    const rl = riderLimit(v); if (rl < 1e8) { if (rl < v.v && v.v > 4 && P.speed > 0.8 && (v.v * v.v - rl * rl) > 30) { v.hardT = 0.7; if (ctx.time - v.hornT > 8) { v.hornT = ctx.time; v.flash = 1.1; api.horns++; ctx.emit('horn', { x: v.x, z: v.z, heavy: heavy(t) }); } } vDes = Math.min(vDes, rl); }
    // the rider stands in the way: after six seconds the first car sounds the horn, once for each place where they stand; when it cannot go round them it takes another way
    if (v.v < 0.3 && idleT > 0.5 && red === 0 && v.mode !== 1 && Math.hypot(P.pos.x - v.x, P.pos.z - v.z) < L / 2 + 10 && ((gw === 'rider' && gap < ctl + L) || rl < 0.3)) { v.held += dt; if (v.held > 6 && idleT > 6 && Math.hypot(P.pos.x - hornX, P.pos.z - hornZ) > 6) { hornX = P.pos.x; hornZ = P.pos.z; v.hornT = ctx.time; v.flash = 1.1; api.horns++; ctx.emit('horn', { x: v.x, z: v.z, heavy: heavy(t) }); } } else if (v.held && (idleT < 1 || Math.hypot(P.pos.x - v.x, P.pos.z - v.z) > L / 2 + 14 || (P.pos.x - v.x) * Math.sin(v.h) - (P.pos.z - v.z) * Math.cos(v.h) < -front)) v.held = v.tries = 0; /* to back off and come again is still the same wait */
    if (idleT > 18 && v.stuck > 4 && !v.inside && v.mode === 0 && (v.stuck + v.id * 0.13) % 1 < dt && turnOff(v)) api.turnoffs++;
    // beside or right behind them and it gets no further: back off and plan anew
    if (idleT > 6 && !v.waiting && v.back <= 0 && Math.hypot(P.pos.x - v.x, P.pos.z - v.z) < L / 2 + 2.6 && v.mode !== 3) { if (Math.hypot(v.x - v.jx, v.z - v.jz) > 0.5) { v.jx = v.x; v.jz = v.z; v.jamT = 0; v.jamN = 0; } else if ((v.jamT += dt) > 6 && intoRider(v, 0.6)) { v.jamT = 0; api.jams++; if (v.jamN++ % 2 === 0) { v.back = 3; v.backT = ctx.time; v.mode = 0; v.offT = v.off; v.held = Math.max(v.held, 3); } else v.slipT = 5; } }
    // no room to back off: it edges away from them sideways, a hand's breadth a second, until its way forward is free
    if (v.slipT > 0) { v.slipT -= dt; const c = Math.cos(v.h), s1 = Math.sin(v.h), dir = (P.pos.x - v.x) * c + (P.pos.z - v.z) * s1 > 0 ? -1 : 1, q = dir * (t.W / 2 + 0.1); if (idleT < 6 || (!intoRider(v, 0.7) && !intoRider(v, 1.6) && !intoRider(v, 2.6)) || Math.abs(v.off + dir * 0.1) > 3.6 || ctx.surfaceAt(v.x + c * q, v.z + s1 * q) !== 0 || !fixed(v.x + c * q, v.z + s1 * q, 0.1)) { v.slipT = 0; v.held = 0; }
      else { const o0 = v.off, x0 = v.x, z0 = v.z; v.mode = 1; v.rate = 0.55; v.v = 0; v.off += dir * 0.2 * dt; v.offT = v.off; pose(v, dt * 0.05); if (v.x === x0 && v.z === z0) v.off = v.offT = v.offOk = o0; return; } }
    if (v.flash > 0) v.flash -= dt; if (v.hardT > 0) v.hardT -= dt;
    if (gap < 1e8) { const s0 = hard ? (v.mode === 1 ? 1.2 : vL > 0.8 ? 2.2 : 3.4) : 1.6, g = Math.max(0, gap - s0), tau = 0.9, b = 4.5, vs = vL + (g - vL * tau) / ((v.v + vL) / (2 * b) + tau); vDes = Math.min(vDes, Math.max(0, vs)); }
    if (!v.inside || v.commit < 0) v.paused = false; else if (!v.paused) { if (v.stuck > 2.5 && gw === 'person') { v.paused = true; v.asks = false; zoneT[v.pi] = -1; } } else if (vDes > 0.3) { const o = conflict(v, -1, v.prev?.p.ap ?? -1, 0); if (o) { vDes = 0; paused = o.id; if (!v.asks) { v.asks = true; zoneT[v.pi] = -1; } } else { v.paused = false; zoneT[v.pi] = -1; } } // others may use the junction meanwhile; before it drives on it asks again
    if (!(v.held > 8 && who === -1 && gw === 'rider' && v.on > 0)) v.on = ctl < 99 && ctl < gap ? ctlBy : gap < 1e8 ? (gw === 'person' ? -2 : who === -9 ? 0 : who) : 0; v.touch = false; if (paused) v.on = paused;
    if (LET.v && LET.v !== v) { if (v.lets) { vDes = Math.min(vDes, Math.sqrt(2 * 2.4 * Math.max(0, lg - 0.3))); if (vDes < 0.3) v.on = LET.id; } else if (v.waiting) { const a = (v.x - LET.x) * LET.tx + (v.z - LET.z) * LET.tz; if (a < 12 && a > -30) v.wish += 4 * dt; } /* past the rider, but at a line beside the car that waits: it goes first */ }
    if (DEBUG) v.why = (ctl < 99 && ctl < gap ? (red ? 'red' : 'ctl') + by + ':' + ctl.toFixed(0) : gap < 1e8 ? gw + w2(who) + ':' + gap.toFixed(1) : '') + (vDes < 0.3 ? ' vdes0' : '') + (v.lets ? ' lets' : '') + (paused ? ' paused ctl' + paused : '');
    // ---- lanes: the middle turn lane shortly before a left turn, or out of a lane whose arrow does not suit
    if ((v.laneT -= dt) <= 0 && v.v > 2.5 && !v.inside && v.mode === 0 && seg.p.edge && v.s - seg.s0 > L * 0.75 + 1) { v.laneT = 0.5; const e = seg.p.edge; let left = seg.s1 - v.s, turn = 0; const room = left; for (let i = 1; i < v.seq.length && !turn; i++) { const p = v.seq[i].p; if (p.conn) { if (Math.abs(p.turn) > 0.6) turn = p.turn; } else left += v.seq[i].s1 - v.seq[i].s0; } const rev = seg.p.ap & 1, nl = net.v!.lanesDir(e, rev), arrows = net.v!.turnsOf(e, rev, Math.max(0, seg.p.lane)); let want = seg.p.lane;
      if (room > 14 && turn && left < 75) { if (turn < -0.6) want = e.ln?.[2] && !arrows.includes('l') ? -1 : e.turns ? seg.p.lane : 0; else if (turn > 0.6) want = nl - 1; }
      if (want === seg.p.lane && room > 60 && nl > 1 && seg.p.lane >= 0 && !v.t.bus && v.v < seg.p.v * 0.6 && gap < 25 && gw.startsWith('lead') && vL < 4 && Math.abs(turn) < 0.6) want = seg.p.lane > 0 ? seg.p.lane - 1 : 1; // round a bus or a slow truck
      if (want !== seg.p.lane && Math.abs(net.v!.path(seg.p.ap, want).off! - seg.p.off!) < 5) { const k = v.blink; v.blink = want < seg.p.lane ? -1 : 1; if (!changeLane(v, want)) v.blink = k; else { v.offOk = v.off; return void pose(v, dt); } } }
    if (v.mode === 6) { if (gw === 'wall' && vL < 0.3 && vDes < 1 && !blocked(v, 0.6)) vDes = 1.6; vDes = Math.min(vDes, 2.2); if (v.v > 0.4 && (v.wait -= dt) <= 0) v.offT = 0; }
    else if (v.mode === 0 && !v.waiting && v.stuck > 3 && (gw === 'wall' || v.heldT > 1) && (v.stuck + v.id * 0.13) % 1 < dt) dodge(v);
    if (vDes > 0 && (blocked(v) || (v.hitT > ctx.time - 0.15 && (v.on = v.hit, v.touch = true)))) { vDes = 0; if (v.v < 4) v.v = Math.min(v.v, 1.5); v.heldT += dt; if (v.heldT > 4 && v.back <= 0) { v.back = 2.5 + (v.id % 5) * 0.4; v.heldT = 0.5; { const o = v.touch && v.on > 0 ? byId(v.on) : null; if (o && o.pi < MAXV && !(o.yieldTo === v.id && o.yieldT > ctx.time)) { v.yieldTo = o.id; v.yieldT = ctx.time + 11; } } /* and the other one goes first, or they meet again at the same place */ if (v.mode === 6) { v.mode = 0; v.offT = 0; } } } else if (v.v > 0.5) v.heldT = 0;
    if (v.mode === 1 && (v.stuck > 7 || (v.waiting && v.waitT > 12)) && v.back <= 0) { v.back = 3; v.stuck = v.waitT = 0; if (v.seq[0].stopT) v.seq[0].stopT = 0; v.mode = 0; v.offT = v.off; v.backT = ctx.time; } /* from there it plans anew */ // did not get round a standing rider: back off and try again
    // it made room for somebody: it stays there until that one is past
    if (v.yieldT > ctx.time && v.back <= 0) { const o = byId(v.yieldTo); if (o && Math.hypot(o.x - v.x, o.z - v.z) < (L + o.t.L) / 2 + 7 && (o.x - v.x) * Math.sin(v.h) - (o.z - v.z) * Math.cos(v.h) > -2) { vDes = 0; v.v = Math.min(v.v, 0.5); } else v.yieldT = -99; }
    if (red === 2 || v.dwell > 0 || v.mode === 4 || Math.abs(v.x - v.sx) + Math.abs(v.z - v.sz) > 4) { v.still = 0; v.sx = v.x; v.sz = v.z; } else { v.still += dt; if (v.still > 6 && v.on > 0 && (v.still + v.id * 0.13) % 0.5 < dt) findRing(v); }
    // two bodies hold each other: one backs up a few metres when nothing stands behind it
    if (v.back > 0) { v.back -= dt; const hx1 = Math.sin(v.h), hz1 = -Math.cos(v.h), wide = L / 2 + 1.4, free = (x: number, z: number, rad: number) => { const dx = x - v.x, dz = z - v.z, a1 = dx * hx1 + dz * hz1; return a1 > -L * 0.3 || a1 < -wide - rad || Math.abs(-dx * hz1 + dz * hx1) > t.W / 2 + 0.3 + rad * 0.5; }; let ok = v.s - seg.s0 > -5 && (v.s > seg.s0 + 0.5 || !!v.prev); let q: Veh | null = null; for (const o of live) if (ok && o !== v && !free(o.x, o.z, o.t.L / 2)) { ok = false; q = o; } if (q && Math.cos(q.h - v.h) > 0.7 && q.v < 0.1 && q.back <= 0 && !q.dwell && q.stuck > 2) { q.back = 1.6; q.heldT = 0; } /* the queue behind makes room, one after the other */ for (let i = 0; i < nd && ok; i++) if (owner[i] < 0 || owner[i] >= MAXV) ok = free(disc[i * 3], disc[i * 3 + 1], 0.9); if (ok && backInto(v, 0.9 * dt + 0.05)) ok = false; if (ok) { v.v = 0; v.s -= 0.9 * dt; if (v.off !== v.offT && v.mode !== 1) { const m = 0.35 * dt, f = v.offT - v.off; v.off += Math.max(-m, Math.min(m, f)); } /* back into its own lane */ v.brake = 0; api.backs++; pose(v, dt, -0.9 * dt); return; } if (!q) v.back = 0; }
    if (v.seq.length === 1 && !seg.p.conn) vDes = Math.min(vDes, Math.sqrt(2 * 3 * Math.max(0, seg.s1 - v.s - front - 0.5))); // the way ends here
    // ---- integrate speed
    const v0 = v.v; if (v.v > vDes) v.v = Math.max(vDes, v.v - Math.min(9, Math.max(1.5 + (v.v - vDes) * 3, stopWant && ctl < 30 ? v.v * v.v / (2 * Math.max(0.12, ctl - 0.12)) : 0)) * dt); else v.v = Math.min(vDes, v.v + t.accel * Math.max(0.25, 1 - v.v / 22) * dt);
    if (v.v < 0.05 && vDes < 0.05) v.v = 0; v.ax += ((v.v - v0) / dt - v.ax) * Math.min(1, dt * 6);
    if (v.v < 0.2 && !v.waiting) v.stuck += dt; else v.stuck = Math.max(0, v.stuck - dt * 2);
    v.brake = v.hardT > 0 || v.ax < -0.9 || v.dwell > 0 || (v.v < 0.3 && (stopWant || gap < 6)) ? 1 : 0;
    if (v.v > 0 && intoRider(v, v.v * dt + 0.02)) { if (v.v > 0.8) { api.knocks++; ctx.emit('bump', Math.min(6, v.v)); } v.v = 0; v.hardT = 0.7; } // it could not stop in time: it stands, and the bike gets the bump
    v.s += v.v * dt; v.spin += v.v * dt / t.R;
    // ---- route bookkeeping
    while (v.s > v.seq[0].s1 && v.seq.length > 1) { const old = v.seq.shift()!; v.prev = old; if (!old.p.conn) { const k = net.v!.stops.get(old.p.ap); if (k === 'stop') { api.stopPasses++; if (!old.cleared) api.stopRuns++; api.stopSpeed = Math.max(api.stopSpeed, old.stopT > 0 ? 0 : v.v); } } v.s = v.seq[0].s0 + (v.s - old.s1); while (v.seq.length < 5 && extend(v)); }
    pose(v, dt, v.v * dt);
  }
  /** place, heading, pitch and lean from the two axles on the path */
  function pose(v: Veh, dt: number, ds = 0) {
    const px = v.x, pz = v.z, ph = v.h; place(v, dt);
    // plans can fail (a rear that cuts the corner, two claims that touch): no move brings a body deeper into another vehicle
    for (const o of live) { if (o === v) continue; const ex = o.x - v.x, ez = o.z - v.z, q = (v.t.L + o.t.L) / 2 + 0.5; if (ex * ex + ez * ez > q * q) continue; outline(o.x, o.z, o.h, o.t.L, o.t.W, 8); outline(v.x, v.z, v.h, v.t.L, v.t.W, 0); const d = depth(v.h, o.h), most = (Math.cos(o.h - v.h) < -0.96 ? 0.18 /* mirrors that brush */ : 0.1) + (v.still > 25 ? 0.3 : 0) /* nothing else has helped: better a brush than a street that stands for good */; if (d <= most) continue; outline(px, pz, ph, v.t.L, v.t.W, 0); if (d > Math.max(most, depth(ph, o.h)) + 1e-4) { v.hit = o.id; v.hitT = ctx.time; api.kept++; v.x = px; v.z = pz; v.h = v.hOld = ph; v.s -= ds; v.off = v.offOk; v.v = 0; return; } }
 const dx = P.pos.x - v.x, dz = P.pos.z - v.z, R = v.t.L / 2 + 1.6; if (dx * dx + dz * dz > R * R) return;
    // the last word: whatever the plans were, no move brings a body into (or deeper into) the rider's bike
    outline(P.pos.x, P.pos.z, P.heading, BL, BW, 8); outline(v.x, v.z, v.h, v.t.L + 0.08, v.t.W + 0.16, 0); const d1 = depth(v.h, P.heading); if (d1 <= 0) return;
    outline(px, pz, ph, v.t.L + 0.08, v.t.W + 0.16, 0); if (d1 > Math.max(0, depth(ph, P.heading)) + 1e-4) { v.x = px; v.z = pz; v.h = v.hOld = ph; v.s -= ds; v.off = v.offOk; v.v = 0; }
  }
  function place(v: Veh, dt: number) {
    const t = v.t;
    const fa = pointAt(v, -t.zf, sp), fxp = fa.x, fzp = fa.z, ra = pointAt(v, -t.zr, sq), rxp = ra.x, rzp = ra.z, wb = t.zr - t.zf; let hh = Math.atan2(fxp - rxp, -(fzp - rzp)); if (!(wb > 0)) hh = v.h;
    const dh = wrapPi(hh - v.h); v.h = v.h + dh * Math.min(1, dt * 14); const ox = rxp + Math.sin(v.h) * t.zr, oz = rzp - Math.cos(v.h) * t.zr; v.x = ox; v.z = oz;
    v.yawRate += (wrapPi(v.h - v.hOld) / Math.max(dt, 1e-3) - v.yawRate) * Math.min(1, dt * 8); v.hOld = v.h;
    const yF = ctx.groundAt(fxp, fzp), yR = ctx.groundAt(rxp, rzp); v.y = (yF + yR) / 2; v.pitch += ((Math.atan2(yF - yR, wb) + Math.max(-0.05, Math.min(0.05, v.ax * 0.009))) - v.pitch) * Math.min(1, dt * 9);
    // lean in the turn, plus the cross slope of the road: the elevation data tilts some streets sideways, and a car held level there has two wheels under the tarmac
    const crx = Math.cos(v.h) * 0.8, crz = Math.sin(v.h) * 0.8, bank = Math.max(-0.25, Math.min(0.25, Math.atan2(ctx.groundAt(v.x + crx, v.z + crz) - ctx.groundAt(v.x - crx, v.z - crz), 1.6)));
    v.roll += ((t.moto ? -Math.max(-0.6, Math.min(0.6, Math.atan(v.v * v.yawRate / 9.8))) : bank + Math.max(-0.045, Math.min(0.045, v.v * v.yawRate * 0.009)) + (v.dwell > 1 ? 0.035 : 0)) - v.roll) * Math.min(1, dt * (v.dwell > 0 ? 1.5 : 6)); // a bus kneels at its stop
    v.steer = Math.max(-0.5, Math.min(0.5, Math.atan(wb * v.yawRate / Math.max(1.5, v.v))));
    // turn signal: next connector bends more than about 30 degrees
    const c = v.seq[0].p.conn ? v.seq[0].p : v.seq[1]?.p; const upcoming = v.seq[0].p.conn ? 0 : v.seq[0].s1 - v.s; const side = v.offT - v.off; v.blink = v.mode === 4 ? -1 : v.mode === 3 ? (v.offT === 0 || (v.hold > 0 && !v.dwell) ? -1 : 1) : Math.abs(side) > 0.9 && (v.mode === 5 || v.mode === 2) ? Math.sign(side) : c && c.conn && Math.abs(c.turn) > 0.5 && upcoming < 38 ? Math.sign(c.turn) : 0;
  }


  // ---------------------------------------------------------------- cyclists on cycleways and marked bike lanes
  const cycs: Veh[] = []; let cycCool = 2; const cycType = { id: -1, name: 'cyclist', L: 1.8, W: 0.6, H: 1.8, zf: -0.52, zr: 0.52, R: 0.34, track: 0, hy: 0, ty: 0, hx: 0, lod: [], glass: null, lf: null, lr: null, weight: 0, accel: 1.2, vmax: 1 } as unknown as CarType;
  const bikeLat = (e: { bike: boolean; w: number }) => (e.bike ? (e.w >= 3 ? 0.9 : 0.55) : e.w / 2 - 0.85);
  const cycPath = (ap: number) => { const n = net.v!, e = n.edges[ap >> 1]; return n.path(ap, 0, e.bike || e.bl?.includes(ap & 1 ? 'L' : 'R') ? bikeLat(e) : n.path(ap, n.lanesDir(e, ap & 1) - 1).off! + 0.3); };
  const cycExtend = (v: Veh) => {
    const n = net.v!, a = v.seq[v.seq.length - 1].p; if (a.conn) return false; const outs = [...(n.outBike.get(a.node) ?? [])], nb = outs.length; for (const ap of n.out.get(a.node) ?? []) if (!outs.includes(ap)) outs.push(ap); /* where the bike way ends they go on along the street, in the lane */ const hA = Math.atan2(a.tan[a.n * 2 - 2], -a.tan[a.n * 2 - 1]); const c: [number, number][] = []; let tot = 0;
    for (const ap of outs) { if (ap === (a.ap ^ 1)) continue; const pb = cycPath(ap), turn = Math.abs(wrapPi(Math.atan2(pb.tan[0], -pb.tan[1]) - hA)); if (turn > 2.4) continue; const w = (turn < 0.5 ? 1 : 0.4) * (outs.indexOf(ap) < nb ? 1 : 0.06); c.push([ap, w]); tot += w; }
    if (!c.length) return false; let r = rnd() * tot, ap = c[0][0]; for (const [q, w] of c) { r -= w; if (r <= 0) { ap = q; break; } }
    const b = cycPath(ap), k = n.connector(a, b), last = v.seq[v.seq.length - 1]; last.s1 = Math.min(last.s1, a.len - k.ta); v.seq.push({ p: k, s0: 0, s1: k.len, stopT: 0, cleared: false }, { p: b, s0: k.tb, s1: b.len, stopT: 0, cleared: false }); return true;
  };
  function spawnCyc() {
    const n = net.v!, ang = rnd() * Math.PI * 2, r = 50 + rnd() * 150, px = P.pos.x + Math.sin(ang) * r, pz = P.pos.z - Math.cos(ang) * r, c: number[] = [], seen = new Set<number>();
    n.near(px, pz, 45, (e) => { if (seen.has(e.id)) return; seen.add(e.id); if (e.len < 20) return; if (e.bike) { c.push(e.id * 2, e.id * 2 + 1); return; } if (e.bl) { if (e.bl.includes('R') && e.one !== -1) c.push(e.id * 2); if (e.bl.includes('L') && e.one !== 1) c.push(e.id * 2 + 1); } });
    if (!c.length) return false; const ap = c[Math.floor(rnd() * c.length)], e = n.edges[ap >> 1], p = n.path(ap, 0, bikeLat(e)), s = 4 + rnd() * Math.max(1, p.len - 20); if (p.len < 22) return false;
    Net.sample(p, s, sp); if (workAt(sp.x,sp.z,1.1) || !tileLoaded(sp.x, sp.z) || inView(sp.x, sp.z, 150)) return false;
    const v = new Veh(); v.live = true; v.t = cycType; v.paint = 0; v.seq = [{ p, s0: 0, s1: p.len, stopT: 0, cleared: false }]; v.s = s; v.v = 4; v.k = 0.85 + rnd() * 0.3; v.x = sp.x; v.z = sp.z; v.h = Math.atan2(sp.tx, -sp.tz); v.hOld = v.h; v.id = nextId++; v.pi = MAXV + cycs.length;
    if (!cycExtend(v) || v.seq.length < 3) return false; cycs.push(v); const look = newLook(); makeLook(lookRng, 'ride', 0.8, look); const rec: Rider = { on: true, look, x: v.x, y: 0, z: v.z, h: v.h, roll: 0, spin: 0, crank: lookRng(), rnd: lookRng(), paint: Math.floor(lookRng() * 8) }; riderOf.set(v, rec); RIDERS.push(rec); return true;
  }
  function retireCyc(i: number) { const c = cycs[i]; cycs.splice(i, 1); const rec = riderOf.get(c); if (rec) { riderOf.delete(c); RIDERS.splice(RIDERS.indexOf(rec), 1); } cycs.forEach((q, k) => { q.pi = MAXV + k; zoneT[q.pi] = -1; }); }
  /** the way ends here: turn round on the spot and ride back on the other side. The place stays the same, the sideways difference is ridden off slowly */
  const cycTurn = (v: Veh) => {
    const n = net.v!, p = v.seq[0].p, back = p.ap ^ 1; if (p.conn || !(n.outBike.get(p.node)?.includes(back) || n.out.get(p.node)?.includes(back))) return false; const b = cycPath(back); let s = Math.max(0.3, Math.min(b.len - 0.3, b.len - v.s));
    for (let k = 0; k < 3; k++) { Net.sample(b, s, sq); s = Math.max(0.3, Math.min(b.len - 0.3, s + (v.x - sq.x) * sq.tx + (v.z - sq.z) * sq.tz)); } Net.sample(b, s, sq); // square beside me
    v.seq = [{ p: b, s0: 0, s1: b.len, stopT: 0, cleared: false }]; v.prev = null; v.s = s; v.off = v.offT = -(v.x - sq.x) * sq.tz + (v.z - sq.z) * sq.tx; v.rate = 0.25; v.wait = 0; v.v = 0; v.hn = Math.atan2(sq.tx, -sq.tz); return true;
  };
  function stepCyc(v: Veh, dt: number) {
    v.on = 0; if (DEBUG) v.why = '';
    let end = 1e9; while (v.seq.length < 5) if (!cycExtend(v)) { end = -v.s; let at = v.seq[0].s0; for (const g of v.seq) { end += at + g.s1 - g.s0; at = 0; } break; } // metres to where the mapped way ends, when no way goes on
    const seg = v.seq[0]; let vDes = Math.min(5.8, seg.p.v) * v.k, dist = seg.s1 - v.s; for (let i = 1; i < v.seq.length && i < 3; i++) { vDes = Math.min(vDes, Math.sqrt(v.seq[i].p.v * v.seq[i].p.v + 2 * 2.5 * Math.max(0, dist))); dist += v.seq[i].s1 - v.seq[i].s0; }
    vDes = Math.min(vDes, Math.sqrt(2 * 2 * Math.max(0, end - 0.5))); const face = Math.atan2(pointAt(v, 0, sp).tx, -sp.tz), turning = Math.abs(wrapPi(face - v.h)); if (turning > 0.9) vDes = Math.min(vDes, 0.35);
    if (end < 0.9 && v.v < 0.25) { v.v = vDes = 0; if ((v.wait += dt) > 4 && cycTurn(v)) return; } else v.wait = 0; if (v.offT !== 0 && turning < 0.6) v.offT = 0;
    let keepR = 0; for (const o of cycs) if (o !== v && Math.cos(o.h - v.h) < -0.6) { const dx = o.x - v.x, dz = o.z - v.z, a = dx * Math.sin(v.h) - dz * Math.cos(v.h); if (a > -1.5 && a < 11 && Math.abs(dx * Math.cos(v.h) + dz * Math.sin(v.h)) < 1.6) keepR = 0.6; } // somebody comes the other way: both keep right
    if (idleT > 3) { const dx = P.pos.x - v.x, dz = P.pos.z - v.z, a = dx * Math.sin(v.h) - dz * Math.cos(v.h), la = v.off + dx * Math.cos(v.h) + dz * Math.sin(v.h); if (a > -2 && a < 10) { const q = P.heading - v.h, need = 0.72 + BL / 2 * Math.abs(Math.sin(q)) + BW / 2 * Math.abs(Math.cos(q)); /* a bike that stands across the way takes more room than one along it */ if (Math.abs(la) < need) keepR = la + need < 1.45 ? la + need : la - need; } } // the rider stands in the way: past them, on the right when there is room
    if (v.offT === 0 && v.off !== keepR) { const m = (0.25 * v.v + (Math.abs(keepR) > 0.7 ? 0.3 : keepR ? 0.15 : 0)) * dt, q = keepR - v.off; v.off = Math.abs(q) <= m ? keepR : v.off + Math.sign(q) * m; }
    for (const d of [1.2, 2.5, 4, 6.5, 10]) { const a = pointAt(v, d, sp); for (let j = 0; j < nd; j++) { if (owner[j] === v.pi) continue; if (owner[j] >= MAXV) { const o = cycs[owner[j] - MAXV]; if (o && v.off > 0.3 && Math.cos(o.h - v.h) < -0.6) continue; } const dx = a.x - disc[j * 3], dz = a.z - disc[j * 3 + 1], rr = disc[j * 3 + 2] + (v.stuck > 3 && owner[j] >= 0 ? 0.12 : 0.4); if (dx * dx + dz * dz < rr * rr) { vDes = Math.min(vDes, Math.sqrt(2 * 3 * Math.max(0, d - 1.8))); const k = owner[j]; v.on = k < 0 ? k : k >= MAXV ? cycs[k - MAXV]?.id ?? 0 : pool[k].id; if (DEBUG) v.why += ` disc${v.on}:${d}`; break; } } }
    v.inside = seg.p.conn; v.node = seg.p.node; if (v.commit >= 0 && !seg.p.conn && v.s - seg.s0 > 3 && !v.seq.some((q) => !q.p.conn && net.v!.cluster[q.p.node] === v.commit)) v.commit = -1; v.toLine = 1e9;
    { let base = -v.s; for (let i = 0; i < v.seq.length - 1; i++) { const g = v.seq[i], c = net.v!.cluster[g.p.node], dl = base + lineOf(g) - (i ? g.s0 : 0) - 0.9; base += i ? g.s1 - g.s0 : g.s1; if (g.p.conn) { if (big(g.p.node)) break; continue; } if (!big(g.p.node)) continue; if (dl < -1.5 || dl > 12 || v.commit === c) break; const w = conflict(v, i, g.p.ap, dl); if (w && v.stuck < 25) { v.on = w.id; if (DEBUG) v.why += ' ctl' + w.id; v.toLine = Math.max(0, dl); vDes = Math.min(vDes, Math.sqrt(2 * 2.5 * Math.max(0, dl - 0.2))); } else if (dl < 4) { v.commit = c; v.commitAp = g.p.ap; zoneT[v.pi] = -1; } break; } }
    { const hx = Math.sin(v.h), hz = -Math.cos(v.h), sg = signalAhead(v.x, v.z, hx, hz, 30); if (sg && sg.state < 2 && sg.dist > 3.5) { vDes = Math.min(vDes, Math.sqrt(2 * 2.5 * Math.max(0, sg.dist - 7))); if (DEBUG) v.why += ` light${sg.state} ${sg.dist.toFixed(1)}`; } } // red or yellow ahead: stop short of the junction
    if (v.v > vDes) v.v = Math.max(vDes, v.v - 3.5 * dt); else v.v = Math.min(vDes, v.v + 1.1 * dt); if (v.v > 0 && intoRider(v, v.v * dt + 0.05)) v.v = 0; v.s += v.v * dt; v.spin += v.v * dt / 0.34; { const rec = riderOf.get(v); if (rec && vDes > v.v - 1.2) rec.crank = (rec.crank + (v.v * dt) / METRES_PER_TURN) % 1; } // coasts while braking
    while (v.s > v.seq[0].s1 && v.seq.length > 1) { const old = v.seq.shift()!; v.prev = old; if (!old.p.conn) { const k = net.v!.stops.get(old.p.ap); if (k === 'stop') { api.stopPasses++; if (!old.cleared) api.stopRuns++; api.stopSpeed = Math.max(api.stopSpeed, old.stopT > 0 ? 0 : v.v); } } v.s = v.seq[0].s0 + (v.s - old.s1); }
    v.stuck = v.v < 0.2 ? v.stuck + dt : Math.max(0, v.stuck - dt * 3);
    if (v.seq.length === 1 && v.s > v.seq[0].s1) { v.s = v.seq[0].s1; v.v = 0; } // never past the end of the mapped way
    const a = pathAt(v, 0, sp), hh = Math.atan2(a.tx, -a.tz); { const q = wrapPi(hh - v.hn); v.hn = q === q ? v.hn + Math.max(-2 * dt, Math.min(2 * dt, q)) : hh; } v.x = a.x + Math.cos(v.hn) * v.off; v.z = a.z + Math.sin(v.hn) * v.off; const dh = wrapPi(hh - v.h); v.yawRate += (dh / Math.max(dt, 1e-3) - v.yawRate) * Math.min(1, dt * 6); v.h += Math.max(-2.2 * dt, Math.min(2.2 * dt, dh * Math.min(1, dt * 8))); v.y = ctx.groundAt(v.x, v.z);
    v.roll += (Math.max(-0.35, Math.min(0.35, -v.v * v.yawRate * 0.1)) - v.roll) * Math.min(1, dt * 5);
  }

  // ---------------------------------------------------------------- instancing
  const dirtOf = (id: number) => 1 - 0.2 * (((id * 2654435761) >>> 0) % 1000) / 1000 * (((id * 40503) >>> 0) % 3 === 0 ? 1.4 : 0.6);
  let lampN = 0, poolN = 0, blobN = 0;
  const compose = (out: THREE.Matrix4, x: number, y: number, z: number, h: number, pitch: number, roll: number) => { eu.set(pitch, -h, roll, 'YXZ'); q.setFromEuler(eu); p3.set(x, y, z); out.compose(p3, q, one); };
  /** wheel matrix (spin about the axle, steer about the vertical) written into the wheel buffer at slot i */
  const wheelAt = (Mb: THREE.Matrix4, wx: number, wy: number, wz: number, R: number, steer: number, spin: number, i: number, st: number) => {
    eu.set(-spin, -steer, 0, 'YXZ'); q.setFromEuler(eu); p3.set(wx, wy, wz); sc.set(R, R, R); Lm.compose(p3, q, sc); W.multiplyMatrices(Mb, Lm); W.toArray(wheelsNear[st].instanceMatrix.array as Float32Array, i * 16);
  };
  const lamp = (Mb: THREE.Matrix4, x: number, y: number, z: number, w: number, h: number, r: number, g: number, b: number) => {
    p3.set(x, y, z); sc.set(w, h, 1); q.identity(); Lm.compose(p3, q, sc); W.multiplyMatrices(Mb, Lm); lamps.setMatrixAt(lampN, W); col.setRGB(r, g, b, THREE.LinearSRGBColorSpace); lamps.setColorAt(lampN, col); lampN++;
  };
  const night = () => THREE.MathUtils.smoothstep(ctx.env.night, 0.12, 0.5);
  const lodOf = (d2: number) => (d2 < NEAR_D * NEAR_D ? 0 : d2 < MID_D * MID_D ? 1 : 2);
  const send = (at: THREE.BufferAttribute, n: number) => { at.clearUpdateRanges(); at.addUpdateRange(0, n * at.itemSize); at.needsUpdate = true; };   // only the instances in use go to the graphics card
  function finish() {
    for (let k = 0; k < nT; k++) {
      for (let l = 0; l < LODN; l++) { const m = bodies[k][l], n = parkN[k][l] + cnt[k][l]; m.count = n; m.visible = n > 0; if (n) { send(m.instanceMatrix, n); send(m.instanceColor!, n); } }
      const g = glasses[k], n0 = bodies[k][0].count; if (g) { g.count = n0; g.visible = n0 > 0; } const lm = lampMs[k]; if (lm) { lm.count = n0; lm.visible = n0 > 0; if (n0) send(lm.geometry.getAttribute('iLamp') as THREE.InstancedBufferAttribute, n0); }
      const px = proxies[k], np = nProx[k] + pcnt[k]; px.count = np; px.visible = np > 0; if (np) send(px.instanceMatrix, np);
    }
    for (let k = 0; k < wheelsNear.length; k++) { const wn = parkWS[k] + wmS[k], m = wheelsNear[k]; m.count = wn; m.visible = wn > 0; if (wn) send(m.instanceMatrix, wn); }
    const bn = parkBlob + blobN; blobs.count = bn; blobs.visible = bn > 0; if (bn) send(blobs.instanceMatrix, bn);
  }
  const blobAt = (Mb: THREE.Matrix4, t: CarType, i: number) => { p3.set(0, 0.035, 0); q.identity(); sc.set(t.W * 1.22, 1, t.L * 1.12); Lm.compose(p3, q, sc); W.multiplyMatrices(Mb, Lm); W.toArray(blobs.instanceMatrix.array as Float32Array, i * 16); };
  const carEmit = new Float32Array(MAXV * 4);
  function render() {
    for (let k = 0; k < nT; k++) { cnt[k].fill(0); pcnt[k] = 0; }
    wmS.fill(0); drvN = topN = sigN = 0; lampN = 0; poolN = 0; blobN = 0; const nt = night(), tt = ctx.time;
    let ne = 0;
    for (const v of live) {
      const t = v.t, dx = v.x - cam.position.x, dz = v.z - cam.position.z, d2 = dx * dx + dz * dz; compose(M, v.x, v.y, v.z, v.h, v.pitch, v.roll);
      if (v.paint === -2) col.copy(TAXI); else if (v.paint < 0) col.setRGB(0.93, 0.94, 0.95); else { col.copy(paintCol[v.paint]); col.multiplyScalar(dirtOf(v.id)); }
      const l = lodOf(d2), mdl = bodies[t.id][l], i = parkN[t.id][l] + cnt[t.id][l];
      if (i < cap[l]) { cnt[t.id][l]++; M.toArray(mdl.instanceMatrix.array as Float32Array, i * 16); const ca = mdl.instanceColor!.array as Float32Array; ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; }
      const lmesh = l === 0 && i < cap[0] ? lampMs[t.id] : null;
      if (d2 < 90 * 90) { const j = nProx[t.id] + pcnt[t.id]; if (j < 900) { pcnt[t.id]++; M.toArray(proxies[t.id].instanceMatrix.array as Float32Array, j * 16); } }
      if (d2 < 70 * 70 && parkBlob + blobN < 1100) blobAt(M, t, parkBlob + blobN++);
      if (l === 0 && drivers && drvN < DRV && !t.moto) { const e = t.eye; compose(Lm, e ? e[0] : -0.37, e ? e[1] : t.H * 0.33, e ? e[2] : t.zf + 1.42, 0, 0, 0); W.multiplyMatrices(M, Lm); W.toArray(drivers.instanceMatrix.array as Float32Array, drvN * 16); const c = shirtCol[v.shirt], a = drivers.instanceColor!.array as Float32Array; a[drvN * 3] = c.r; a[drvN * 3 + 1] = c.g; a[drvN * 3 + 2] = c.b; drvN++; }
      if (v.taxi && toppers && topN < 12 && d2 < 8100) { p3.set(0, t.H - 0.01, 0.1); q.identity(); Lm.compose(p3, q, one); W.multiplyMatrices(M, Lm); W.toArray(toppers.instanceMatrix.array as Float32Array, topN++ * 16); }
      if (t.bus && signs && v.sign >= 0 && sigN < 10 && d2 < 14400) signs.set(sigN++, M, v.sign);
      if (l === 0 && t.moto) { const st = t.wheel, b = parkWS[st] + wmS[st]; if (b + 2 <= wheelsNear[st].instanceMatrix.count) { wheelAt(M, 0, t.R, t.zf, t.R, v.steer, v.spin, b, st); wheelAt(M, 0, t.R, t.zr, t.R, 0, v.spin, b + 1, st); wmS[st] += 2; } }
      else if (l === 0 && parkWS[t.wheel] + wmS[t.wheel] + 4 <= wheelsNear[t.wheel].instanceMatrix.count) { const wy = t.R - 0.01, st = t.wheel, b = parkWS[st] + wmS[st]; wheelAt(M, t.track, wy, t.zf, t.R, v.steer, v.spin, b, st); wheelAt(M, -t.track, wy, t.zf, t.R, v.steer, v.spin, b + 1, st); wheelAt(M, t.track, wy, t.zr, t.R, 0, v.spin, b + 2, st); wheelAt(M, -t.track, wy, t.zr, t.R, 0, v.spin, b + 3, st); wmS[st] += 4; if (t.dual && b + 6 <= wheelsNear[st].instanceMatrix.count) { wheelAt(M, t.track - 0.31, wy, t.zr, t.R, 0, v.spin, b + 4, st); wheelAt(M, 0.31 - t.track, wy, t.zr, t.R, 0, v.spin, b + 5, st); wmS[st] += 2; } }
      if (ne < MAXV) { const o = ne++ * 4, sn = Math.sin(v.h), cs = -Math.cos(v.h); carEmit[o] = v.x; carEmit[o + 1] = v.z; carEmit[o + 2] = sn * v.v; carEmit[o + 3] = cs * v.v; }
      if (d2 > 140 * 140 || lampN > MAXV * 8 - 8) continue;
      const lf = t.lf, lr = t.lr, on = Math.sin(tt * 10.5) > 0;
      if (lmesh) { const la = lmesh.geometry.getAttribute('iLamp').array as Float32Array; la[i * 4] = Math.max(nt > 0.02 ? 3.2 * nt : 0, v.drl ? 0.8 : 0) + (v.flash > 0 && Math.sin(tt * 26) > 0 ? 5 : 0); la[i * 4 + 1] = 0.1 + (nt > 0.02 ? 0.25 * nt : 0) + v.brake * 0.95; la[i * 4 + 2] = v.blink > 0 && on ? 3 : 0; la[i * 4 + 3] = v.blink < 0 && on ? 3 : 0; }
      else if (nt > 0.02) { const k = 3.2 * nt; for (const sg of [1, -1]) lamp(M, sg * lf.x, lf.y, lf.z, lf.w * 0.8, lf.h * 0.7, k, k * 0.93, k * 0.78); }
      const tl = 0.1 + (nt > 0.02 ? 0.25 * nt : 0) + v.brake * 0.95; if (!lmesh) for (const sg of [1, -1]) lamp(M, sg * lr.x, lr.y, lr.z, lr.w * 0.8, lr.h * 0.7, tl, tl * 0.04, tl * 0.03);
      if (v.blink && on && !(lmesh && t.own)) { const sgn = v.blink; lamp(M, sgn * (t.W / 2 - 0.2), lf.y - 0.05, lf.z - 0.004, 0.13, 0.05, 3, 1.4, 0.05); lamp(M, sgn * (t.W / 2 - 0.2), lr.y + 0.04, lr.z + 0.004, 0.13, 0.05, 3, 1.4, 0.05); }
      if (nt > 0.15 && poolN < POOL_N && d2 < 80 * 80) {
        const c = Math.sin(v.h), e = -Math.cos(v.h), nose = t.L / 2 - 0.4; compose(M, v.x, v.y, v.z, v.h, 0, 0); sc.set(PW, 1, PL); q.identity(); p3.set(0, 0, -nose); Lm.compose(p3, q, sc); W.multiplyMatrices(M, Lm); pools.setMatrixAt(poolN, W); poolK.setX(poolN, 1 - THREE.MathUtils.smoothstep(Math.sqrt(d2), 50, 80));
        for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) { const f = nose + b * PL / 3, l = (a - 1) * PW / 2; poolH[a].setComponent(poolN, b, ctx.groundAt(v.x + c * f - e * l, v.z + e * f + c * l)); }
        poolN++; }
    }
    ctx.emit('cars', { a: carEmit, n: ne });
    for (const c of cycs) { const r = riderOf.get(c)!; r.x = c.x; r.y = c.y; r.z = c.z; r.h = c.h; r.roll = c.roll; r.spin = c.spin; }
    if (drivers) { drivers.count = drvN; drivers.visible = drvN > 0; if (drvN) { send(drivers.instanceMatrix, drvN); send(drivers.instanceColor!, drvN); } } if (toppers) { toppers.count = topN; toppers.visible = topN > 0; if (topN) send(toppers.instanceMatrix, topN); (toppers.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.9 * nt; } if (signs) { signs.mesh.count = sigN; signs.mesh.visible = sigN > 0; (signs.mesh.material as THREE.MeshBasicMaterial).color.setScalar(1.25 - 0.7 * nt); }
    lamps.count = lampN; lamps.visible = lampN > 0; if (lampN) { lamps.instanceMatrix.needsUpdate = true; lamps.instanceColor!.needsUpdate = true; }
    pools.count = poolN; pools.visible = poolN > 0; if (poolN) { pools.instanceMatrix.needsUpdate = poolK.needsUpdate = true; for (const a of poolH) a.needsUpdate = true; } poolM.uniforms.uN.value = 1.2 * nt;
    finish();
  }
  // ---- parked cars: rebuild the visible set when the rider or camera has moved
  let lastX = 1e9, lastZ = 1e9, lastYaw = 9, parkDirty = true, parkAcc = 0;
  function rebuildParked() {
    for (let k = 0; k < nT; k++) { parkN[k].fill(0); nProx[k] = 0; } parkWS.fill(0); parkBlob = 0; const cx = cam.position.x, cz = cam.position.z, R2 = PARK_R * PARK_R, yaw = Math.atan2(camF.x, -camF.z), cntP = types.map(() => new Int32Array(LODN));
    for (const [tkey, tl] of tiles) {
      const tc = ctx.tiles.get(tkey); if (tc) { const mx = tc.ox + 128 - cx, mz = tc.oz + 128 - cz; if (mx * mx + mz * mz > (PARK_R + 190) ** 2) continue; }
      const r = tl.rec;
      for (let k = 0; k < tl.n; k++) {
        const o = k * REC, x = r[o], z = r[o + 1], dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz; if (d2 > R2) continue;
        if (d2 > 1600 && (dx * camF.x + dz * camF.z) / Math.sqrt(d2) < 0.28) continue;
        const ty = types[r[o + 3]], l = lodOf(d2), mdl = bodies[ty.id][l], idx = cntP[ty.id][l]; if (idx >= cap[l] - 40) continue; if (l === 0 && parkWS[ty.wheel] + 4 > cap[0] * 4 - 8) continue;
        cntP[ty.id][l]++; compose(M, x, r[o + 5], z, r[o + 2], r[o + 6], r[o + 7]); M.toArray(mdl.instanceMatrix.array as Float32Array, idx * 16);
        col.copy(paintCol[r[o + 4]]).multiplyScalar(dirtOf(k * 31 + r[o + 3] + (x * 7 | 0))); const ca = mdl.instanceColor!.array as Float32Array; ca[idx * 3] = col.r; ca[idx * 3 + 1] = col.g; ca[idx * 3 + 2] = col.b;
        if (d2 < 90 * 90 && nProx[ty.id] < 700) { M.toArray(proxies[ty.id].instanceMatrix.array as Float32Array, nProx[ty.id]++ * 16); }
        if (d2 < 70 * 70 && parkBlob < 800) blobAt(M, ty, parkBlob++);
        if (l === 0) { const lm = lampMs[ty.id]; if (lm) { const la = lm.geometry.getAttribute('iLamp').array as Float32Array; la.fill(0, idx * 4, idx * 4 + 4); } const wy = ty.R - 0.01, st = ty.wheel, pw = parkWS[st]; if (ty.moto) { wheelAt(M, 0, ty.R, ty.zf, ty.R, 0.3, 0, pw, st); wheelAt(M, 0, ty.R, ty.zr, ty.R, 0, 0, pw + 1, st); parkWS[st] += 2; continue; } wheelAt(M, ty.track, wy, ty.zf, ty.R, 0, 0, pw, st); wheelAt(M, -ty.track, wy, ty.zf, ty.R, 0, 0, pw + 1, st); wheelAt(M, ty.track, wy, ty.zr, ty.R, 0, 0.7, pw + 2, st); wheelAt(M, -ty.track, wy, ty.zr, ty.R, 0, 0.7, pw + 3, st); parkWS[st] += 4; }
      }
    }
    for (let k = 0; k < nT; k++) for (let l = 0; l < LODN; l++) parkN[k][l] = cntP[k][l];
    lastX = cx; lastZ = cz; lastYaw = yaw; parkDirty = false;
  }

  /** how much of the daytime traffic is out: quiet from late evening to early morning */
  const hourFactor = () => { const h = ctx.env.hour; return h < 5 ? 0.18 : h < 7.5 ? 0.18 + (h - 5) * 0.328 : h < 19 ? 1 : h < 23 ? 1 - (h - 19) * 0.19 : 0.22; };
  let fill = 0, atX = 1e9, atZ = 1e9, frameN = 0, ready = false; const netP = Net.load().then((n) => { net.v = n; });
  /** car bodies: the reduced scanned set, else the procedural one; meshes are made in separate tasks so no frame stalls */
  const modelsP = loadCarModels(new URL('models/cars/cars.bin', document.baseURI).href).then((m) => { if (m) setup(m.types, m.wheels, m.extra); else setup(buildTypes(), [buildWheel()]); });
  const prepared = Promise.all([netP, modelsP]).then(() => { const bt = types.find((t) => t.bus && t.own); if (bt && net.v!.routes.length) { signs = busSigns(net.v!.routes, bt.L, 10); group.add(signs.mesh); } ready = true; });
  // Loading starts before init. The init guard reports a failure when it awaits prepared.
  prepared.catch(() => {});
  const api = { /** parked cars of all loaded tiles, for tools/cars_ways.mjs */ parkedAll: () => { const o: number[][] = []; for (const pt of tiles.values()) for (let k = 0; k < pt.n; k++) { const ty = types[pt.rec[k * REC + 3]]; o.push([pt.rec[k * REC], pt.rec[k * REC + 1], pt.rec[k * REC + 2], ty.L, ty.W]); } return o; }, stopPasses: 0, stopRuns: 0, stopSpeed: 0, sigPasses: 0, redRuns: 0, /** counters for tools/cars_flow.mjs */ rtor: 0, passes: 0, rounds: 0, jams: 0, turnoffs: 0, laneChanges: 0, busStops: 0, leaves: 0, horns: 0, holds: 0, backs: 0, dodges: 0, knocks: 0, links: 0, /** circles found, broken by letting one go, by backing off; cars let past the rider */ get let() { return LET.v ? { id: LET.id, left: LET.until - ctx.time } : null; }, kept: 0, rings: 0, ringGo: 0, yields: 0, lets: 0, ghosts: 0, errors: 0, /** triangles and draw calls this system submits per pass (shadow pass again) */ drawStats() { let tr = 0, dc = 0, st = 0, sc2 = 0; group.traverse((o: any) => { if (o.isInstancedMesh && o.visible && o.count) { const g = o.geometry, per = (g.index ? g.index.count : g.attributes.position.count) / 3; tr += per * o.count; dc++; if (o.castShadow) { st += per * o.count; sc2++; } } }); return { tris: Math.round(tr), calls: dc, shadowTris: Math.round(st), shadowCalls: sc2, total: Math.round(tr + st) }; }, updMs: 0, tStep: 0, tRender: 0, tPark: 0, tPre: 0, tCyc: 0, ahead(v: Veh, d: number) { const a = pointAt(v, d, sq); return { x: a.x, z: a.z, h: Math.atan2(a.tx, -a.tz) }; }, get live() { return live.length; }, get cyclists() { return cycs; }, get target() { return targetN; }, get net() { return net.v; }, vehicles: () => live, stops: () => net.v ? [net.v.stops.size, net.v.signals.size] : [0, 0], parked: () => { const o: number[][] = []; for (const t of tiles.values()) for (let k = 0; k < t.n; k++) o.push([...t.rec.slice(k * REC, k * REC + REC)]); return o; }, parkedCount: () => [...tiles.values()].reduce((a, b) => a + b.n, 0), get types() { return types; } };
  (globalThis as any).__traffic = api;

  return {
    name: 'traffic',
    async init() { ctx.scene.add(group); await prepared; },
    async onTile(t: TileData) {
      await netP; await modelsP; const n = net.v!, T = ctx.index.tile; if (!t.live) return;
      // junction control from this tile's props: a stop sign belongs to the approach that ends at the nearest junction with the sign on its right
      const ctl = { stops: [] as number[], sigs: [] as number[] };
      for (const pr of t.meta.p) {
        const kind = pr[0]; if (kind !== 'stop' && kind !== 'yield' && kind !== 'signal') continue; const x = t.ox + pr[1], z = t.oz + pr[2];
        if (kind === 'signal') { let best = -1, bd = 38; n.nodeNear(x, z, 38, (nd) => { const d = Math.hypot(n.nodes[nd][0] - x, n.nodes[nd][1] - z); if (d < bd && (n.out.get(nd)?.length ?? 0) >= 3) { bd = d; best = nd; } }); if (best >= 0 && !n.signals.has(best)) { const o = n.path(n.out.get(best)![0], 0), sg = { ref: Math.atan2(o.tan[0], -o.tan[1]), off: (best * 2654435761 % 64) }, cl = n.cluster[best]; n.nodeNear(n.nodes[best][0], n.nodes[best][1], 45, (nd) => { if (n.cluster[nd] === cl && (n.dd[nd] >= 3 || nd === best) && !n.signals.has(nd)) { n.signals.set(nd, sg); ctl.sigs.push(nd); } }); } continue; }
        let bestQ = -1, bs = 1e9;
        n.nodeNear(x, z, 34, (nd) => {
          const N = n.nodes[nd]; for (const o of n.out.get(nd) ?? []) {
            const qd = o ^ 1, e = n.edges[qd >> 1]; if ((qd & 1) === 0 && e.one === -1) continue; if ((qd & 1) === 1 && e.one === 1) continue;
            const pp = n.path(qd, 0), te = Net.sample(pp, pp.len, sq), a = (x - N[0]) * -te.tx + (z - N[1]) * -te.tz, lat = (x - N[0]) * -te.tz + (z - N[1]) * te.tx;
            if (a < -3 || a > 26 || lat < -1.5 || lat > 14) continue; const s = a + Math.abs(lat - 4.5) * 1.5; if (s < bs) { bs = s; bestQ = qd; }
          }
        });
        if (bestQ >= 0) { n.stops.set(bestQ, kind); ctl.stops.push(bestQ); }
      }
      tileCtl.set(t.key, ctl);
      { const bl: { x: number; z: number; key: number }[] = []; for (const pr of t.meta.p) if (pr[0] === 'bus_stop') { const x = t.ox + pr[1], z = t.oz + pr[2]; bl.push({ x, z, key: Math.round(x) * 100003 + Math.round(z) }); } if (bl.length) { busByTile.set(t.key, bl); busRefresh(); } }
      const pk = await buildParked(ctx, n, t, types, paintW); void T;
      if (!t.live) return; // offTile already removed this visit. The key may now belong to another.
      if (pk) { tiles.set(t.key, pk); parkDirty = true; }
      // tiles beside this one may have been judged before this one loaded: check their cars again against the surfaces that exist now
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const k = (t.tx + dx) + '_' + (t.tz + dz), pt = tiles.get(k), tl = ctx.tiles.get(k); if (pt && tl) { const r = revalidate(ctx, tl, pt, types); if (r !== pt) { if (r) tiles.set(k, r); else tiles.delete(k); parkDirty = true; } } }
    },
    offTile(t: TileData) {
      if (busByTile.delete(t.key)) busRefresh(); tiles.delete(t.key); parkDirty = true; ctx.solids.remove(t.key, 'traffic'); const c = tileCtl.get(t.key); if (c) { for (const q of c.stops) net.v?.stops.delete(q); for (const s of c.sigs) net.v?.signals.delete(s); tileCtl.delete(t.key); }
    },
    update(dt) {
      if (!ready || !(dt > 1e-4)) return; const t0 = performance.now(); dt = Math.min(dt, 0.05); // a frame without time would divide 0 by 0: the car then stays invisible for good, but still blocks the street
      cam.getWorldDirection(camF); camF.y = 0; camF.normalize();
      if (Math.hypot(P.pos.x - atX, P.pos.z - atZ) > 60) { fill = 3; targetT = 0; } atX = P.pos.x; atZ = P.pos.z;
      if (Math.hypot(P.pos.x - lastRX, P.pos.z - lastRZ) > 3) { turnR = idleT = 0; for (let i = live.length - 1; i >= 0; i--) { const v = live[i]; if (Math.hypot(v.x - P.pos.x, v.z - P.pos.z) < v.t.L / 2 + 1.6) { kill(v); live.splice(i, 1); } } for (let i = cycs.length - 1; i >= 0; i--) if (Math.hypot(cycs[i].x - P.pos.x, cycs[i].z - P.pos.z) < 2.6) retireCyc(i); } else turnR += (Math.max(-1.5, Math.min(1.5, wrapPi(P.heading - headR) / dt)) - turnR) * Math.min(1, dt * 8); idleT = Math.abs(P.speed) < 0.4 ? idleT + dt : 0; lastRX = P.pos.x; lastRZ = P.pos.z; headR = P.heading; // a jump of the rider: the place where he lands is free
      // ---- how much traffic here: weighted road length within 230 m
      if ((targetT -= dt) <= 0) { targetT = 1.5; { queued.clear(); let st = 0; for (const v of live) if (v.v < 0.3 && !v.dwell) { st++; const e = v.seq[0].p.edge ?? v.seq[1]?.p.edge; if (e?.n) queued.set(e.n, (queued.get(e.n) ?? 0) + 1); } ease = Math.max(0.55, Math.min(1, ease + (st > live.length * 0.42 ? -0.03 : 0.02))); } { let bd = 18; street = ''; const [x, z] = [P.pos.x, P.pos.z]; net.v!.near(x, z, 18, (e) => { if (!e.n || e.bike) return; for (let k = 0; k + 3 < e.p.length; k += 2) { const dx = e.p[k + 2] - e.p[k], dz = e.p[k + 3] - e.p[k + 1], u = Math.max(0, Math.min(1, ((x - e.p[k]) * dx + (z - e.p[k + 1]) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(e.p[k] + dx * u - x, e.p[k + 1] + dz * u - z); if (d < bd) { bd = d; street = e.n; } } }); } let sum = 0; const seen = new Set<number>(); net.v!.near(P.pos.x, P.pos.z, 270, (e) => { if (seen.has(e.id)) return; seen.add(e.id); if (e.bike || e.h === 'busway') return; sum += Math.min(e.len, 200) * (ROAD_WEIGHT[e.h] ?? 0.5); }); targetN = Math.round(ease * Math.min(MAXN, sum / 60) * hourFactor()); }
      // ---- despawn: far away, or stuck out of sight
      for (let i = live.length - 1; i >= 0; i--) { const v = live[i], d = Math.hypot(v.x - P.pos.x, v.z - P.pos.z); if (d > 320 || (d > 285 && !inView(v.x, v.z, 400)) || ((v.stuck > 14 || v.still > 45) && d > 25 && !inView(v.x, v.z, 400)) || (d > 60 && !inView(v.x, v.z, 400) && !tileLoaded(v.x, v.z))) { kill(v); live.splice(i, 1); } }
      if (fill > 0 && tileLoaded(P.pos.x, P.pos.z)) { fill -= dt; for (let k = 0; k < 8 && live.length < targetN; k++) trySpawn(); }
      else if ((spawnCool -= dt) <= 0 && live.length < targetN) { spawnCool = 0.12; for (let k = 0; k < 4; k++) if (trySpawn()) break; }
      else if (spawnCool <= 0 && live.length > targetN + 3) { spawnCool = 0.5; const i = live.findIndex((v) => Math.hypot(v.x - P.pos.x, v.z - P.pos.z) > 60 && !inView(v.x, v.z, 300)); if (i >= 0) { kill(live[i]); live.splice(i, 1); } } // evening fell, or the rider turned into a quiet street
      if (net.v!.routes.length && (busCool -= dt) <= 0) { busCool = fill > 0 ? 0.3 : 1.1; spawnBuses(); }
      if ((leaveCool -= dt) <= 0) { leaveCool = leaveKerb() ? 22 + rnd() * 26 : 4; }
      // ---- obstacle discs: cars (3 each) and the rider now and in about 1.2 and 2.4 s
      nd = 0; for (const v of live) { const f = v.t.L / 2 - 1.1, fx = Math.sin(v.h), fz = -Math.cos(v.h), r = v.t.W / 2 + 0.12; for (let k = 0; k < 3; k++) { const o = k === 0 ? 0 : k === 1 ? f : -f; disc[nd * 3] = v.x + fx * o; disc[nd * 3 + 1] = v.z + fz * o; disc[nd * 3 + 2] = r; owner[nd++] = v.pi; } }
      for (const c of cycs) { disc[nd * 3] = c.x; disc[nd * 3 + 1] = c.z; disc[nd * 3 + 2] = 0.45; owner[nd++] = c.pi; }
      nBk = 0; if (P.speed > 0.5) { const b = bk[nBk++]; b.x = P.pos.x; b.z = P.pos.z; b.h = P.heading; b.v = P.speed; b.k = -1; } for (const c of cycs) if (nBk < bk.length) { const b = bk[nBk++]; b.x = c.x; b.z = c.z; b.h = c.h; b.v = c.v; b.k = c.id; }
      { const fx = Math.sin(P.heading), fz = -Math.cos(P.heading), sp = Math.max(0, P.speed); for (const tm of [0, 1.2, 2.4]) { disc[nd * 3] = P.pos.x + fx * sp * tm; disc[nd * 3 + 1] = P.pos.z + fz * sp * tm; disc[nd * 3 + 2] = tm === 0 ? 0.9 : 0.8; owner[nd++] = -1; } }
      { const pp = (globalThis as any).__people; if (pp?.ags) for (const a of pp.ags) { if (!a.on || a.waitE >= 0 || (a.lead >= 0 && pp.ags[a.lead].waitE >= 0) || nd > MAXV * 3 + 170) continue; const dx = a.x - P.pos.x, dz = a.z - P.pos.z; if (dx * dx + dz * dz > 6400) continue; const onX = a.e >= 0 && pp.net?.cross?.[a.e] && a.v > 0.2, go = onX || (a.nextE >= 0 && pp.net?.cross?.[a.nextE] && a.v > 0.4 && pp.crossOk?.(a.nextE)); if (!go && ctx.surfaceAt(a.x, a.z) !== 0) continue; disc[nd * 3] = a.x; disc[nd * 3 + 1] = a.z; disc[nd * 3 + 2] = 0.85; owner[nd++] = -2; if (go) { disc[nd * 3] = a.x + a.fx * a.v * 1.4; disc[nd * 3 + 1] = a.z + a.fz * a.v * 1.4; disc[nd * 3 + 2] = 0.85; owner[nd++] = -2; } } } // people standing or walking on the road (crossings) stop traffic
      frameN++;
      if (LET.v) { const v = LET.v; if (v.mode === 1 && v.live) LET.until = Math.max(LET.until, ctx.time + 0.5); if (!v.live || v.id !== LET.id || idleT < 1 || ctx.time > LET.until || (v.held === 0 && v.mode !== 1)) { LET.v = null; LET.cool = ctx.time + 4; } }
      for (const v of live) {
        const d2 = (v.x - P.pos.x) ** 2 + (v.z - P.pos.z) ** 2;
        const per = d2 > 130 * 130 ? (phone ? 6 : 4) : d2 > 60 * 60 ? (phone ? 3 : 2) : 1;
        // Seed a new car's prediction immediately and respect the 100 ms step limit.
        v.skip = per > 1 && (frameN + v.id) % per !== 0 && (!phone || (v.born !== ctx.time && v.acc + dt < .099));
      }
      for (const v of live) if (!v.skip) for (let k = 0; k < TAUS.length; k++) { const o = (v.pi * TAUS.length + k) * 6, d = v.v * TAUS[k], f = v.t.L / 2 - 1.1; const a = pointAt(v, d, sp); pred[o] = a.x; pred[o + 1] = a.z; pred[o + 2] = a.x + a.tx * f; pred[o + 3] = a.z + a.tz * f; pred[o + 4] = a.x - a.tx * f; pred[o + 5] = a.z - a.tz * f; } // centre from the path, front and rear discs along its tangent (one path lookup per look-ahead time, not three)
      const m1 = performance.now(); api.tPre += (m1 - t0 - api.tPre) * 0.05;
      const drawn = Math.abs(ctx.time - RIDERS_DRAWN.at) < 1; if (!drawn) for (let i = cycs.length - 1; i >= 0; i--) retireCyc(i); // no body on the screen, no body on the road
      if (drawn && (cycCool -= dt) <= 0 && cycs.length < Math.min(phone ? 3 : NC, 2 + hi * 3)) { cycCool = 1.5; spawnCyc(); }
      for (const c of cycs) if (tileLoaded(c.x,c.z)) stepCyc(c, dt);
      for (let i = cycs.length - 1; i >= 0; i--) { const c = cycs[i]; if (workAt(c.x,c.z,1.1) || Math.hypot(c.x - P.pos.x, c.z - P.pos.z) > 240 || !tileLoaded(c.x, c.z) || ((c.wait > 1.5 || c.stuck > 20) && !inView(c.x, c.z, 240))) retireCyc(i); }
      api.tCyc += (performance.now() - m1 - api.tCyc) * 0.05;
      parkAcc += dt; const yaw = Math.atan2(camF.x, -camF.z);
      if (parkDirty || (parkAcc > 0.25 && (Math.hypot(cam.position.x - lastX, cam.position.z - lastZ) > 3 || Math.abs(wrapPi(yaw - lastYaw)) > 0.1))) { parkAcc = 0; const tp = performance.now(); rebuildParked(); api.tPark += (performance.now() - tp - api.tPark) * 0.2; }
      const tA = performance.now(); for (const v of live) { if (v.skip) { v.acc += dt; continue; } try { step(v, Math.min(0.1, dt + v.acc)); } catch (e) { if (api.errors++ < 3) console.error('traffic: one car removed', e); v.born = -1e9; v.stuck = 1e9; } v.acc = 0; } for (let i = live.length - 1; api.errors && i >= 0; i--) if (live[i].stuck > 1e8) { kill(live[i]); live.splice(i, 1); } /* one bad car must not stop all the others */ const tB = performance.now();
      render(); api.tStep += (tB - tA - api.tStep) * 0.05; api.tRender += (performance.now() - tB - api.tRender) * 0.05;
      api.updMs += (performance.now() - t0 - api.updMs) * 0.05;
    },
    dispose() { ctx.scene.remove(group); group.traverse((o: any) => { o.geometry?.dispose?.(); }); for (const m of [mat.body, mat.glass, mat.proxy, lampM, poolM, blobs.material as THREE.Material]) m.dispose(); blobTex.dispose(); },
  };
}
