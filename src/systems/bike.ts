import { rescueWay } from './place_rescue';
import { cameraClearance } from './camera_clearance';
import * as THREE from 'three';
import type { Ctx, System, TileData } from '../core/types';
import type { Controls } from '../core/input';
import { loadGraph } from '../ui/geo';
import { fencePosts } from '../core/fence_posts';
import type { DeckRide } from './structures_data';
import type { SolidsEx } from '../core/solids';
import { buildRig, GEO, type Pose } from './bike_model';
import { createStreets } from './bike_street';
import { bikeSpot, recover, recovering, advanceRecovery, cancelRecovery, tilesDone, safePlaceAsync } from '../core/place';
import { landmarkFloor } from '../landmarks_hero/floors';
import { createSkidMarks } from './skidmark';

/** Every number that changes how the ride feels. Metres, seconds, radians. */
export const TUNE = {
  step: 1 / 120, // fixed physics step; rendering interpolates between steps so any frame rate is smooth
  mass: 88, // rider + bike, kg
  wheelbase: 1.04,
  power: 210, // sustained pedalling power, W
  powerSprint: 470, // W, drains stamina
  sprintSeconds: 7, // full stamina lasts this long at sprint
  staminaRecover: 12, // seconds to refill
  pedalForce: 132, // N at gear ratio 1; start-up push scales with 1/ratio
  motor: 150, motorFade: [6.2, 8.9], // W added while pedalling, like the hub motor of a class 1 pedal-assist city bike: nothing above 20 mph (8.9 m/s)
  launch: 212, launchSprint: 280, // N of push off the line (legs and motor): about 10 mph in 2.2 s, more at a sprint
  launchFade: [3.8, 6.4], launchFadeSprint: [5.6, 9], // m/s over which that push hands over to the power model above
  cda: 0.5, // drag area, m2
  lockAfter: 0.3, lockAfterLoose: 0.12, lockFrom: 3.6, lockFromLoose: 2.2, // s of full brake until the rear wheel locks, and the least speed (m/s) for it; loose = wet, leaves, gravel, grass
  cornerBrake: 9, cornerMin: 1.7, // m/s2 and m/s: steering hard at a wall the bend would run into, the rider slows until the bend fits
  brakeDecel: 5.4, // dry asphalt, m/s2
  aLat: 4.6, // comfortable cornering acceleration on good grip, m/s2
  maxLock: 0.58, // handlebar lock at walking pace, rad
  maxGrade: 0.05, // slope the legs feel at most (sine); a 5 % climb from a standstill in gear 1 is still possible
  pivot: 1.1, // rad/s turn-in-place with feet down
  leanLag: 0.09, yawLag: 0.2, // lean leads the heading change by about 0.1 s
  counterSteer: 0.3, // brief opposite handlebar flick that starts a turn
  assist: 1.25, // line-holding strength, rad/s of correction per rad of error; 0 turns it off
  assistRange: 3, // m beyond the street's half width where assist still works
  springHz: 26, springDamp: 0.85, // wheel/suspension spring (rad/s, damping ratio)
  kerbLoss: 0.14, // speed lost climbing a full-height kerb head-on
  hopSpeed: 2.3, // m/s take-off for the bunny hop
  riderR: 0.3, riderOff: 0.36, // two collision discs, this far in front of and behind the centre
  wedgeHeld: 2.7, wedgeSeconds: 1.5, bankSeconds: 1.05, // try a turn first, keep checked recovery for an enclosure
  wallPivot: 1.3, // extra rad/s turn-in-place while touching a wall, so steering away from it always wins
  wallBrake: 9, wallBrakeMax: 18, // m/s2: heading straight at a wall the rider brakes over the last metres, never harder than this
  crash: { from: 1.3, full: 8.3, /** impact speed, m/s: no reaction below, the strongest at */ touch: 0.22, touchMax: 1.7, /** part of the approach speed still there at the wall */ hold: 0.42, /** s at most without pedalling */ rebound: 0.95, lift: 1.55, kick: 0.2 /* m, camera */ },
  edgeMargin: 70, edgeInset: 4, // m from the map edge where the rider is turned back, and where the hard stop sits
  cam: { dist: 4.6, height: 1.55, elev: 0.1, headingRate: 4.5, /** how far the view turns into the bend: rad per rad/s, at most */ into: 0.42, intoMax: 0.42, inRate: 22, outRate: 2.2, fov: 62, fovSpeed: 0.9, fpFov: 80, fpPitch: -0.36, radius: 0.28, /** circles thinner than this (posts, trunks) do not pull the camera in */ pass: 0.45, /** the camera swings round the rider to keep at least this much room */ room: 3.4, swingRate: 2.6, maxMove: 7, /* m/s relative to the rider */ cutMove: 10.5 /* the same while a corner hides the rider */ },
};
// rolling resistance, grip, roughness (m of vertical jitter) per surface class (see index.json layers)
const SURF: Record<number, { crr: number; grip: number; rough: number }> = {
  0: { crr: 0.005, grip: 1, rough: 0.0007 }, 1: { crr: 0.006, grip: 0.95, rough: 0.0009 }, 2: { crr: 0.006, grip: 0.95, rough: 0.0008 }, 3: { crr: 0.007, grip: 0.95, rough: 0.001 },
  4: { crr: 0.0055, grip: 1, rough: 0.0006 }, 5: { crr: 0.007, grip: 0.95, rough: 0.0011 }, 6: { crr: 0.011, grip: 0.85, rough: 0.0028 }, 7: { crr: 0.045, grip: 0.62, rough: 0.0045 }, 8: { crr: 0.042, grip: 0.62, rough: 0.0042 },
  9: { crr: 0.05, grip: 0.58, rough: 0.0045 }, 10: { crr: 0.06, grip: 0.55, rough: 0.005 }, 11: { crr: 0.2, grip: 0.3, rough: 0 }, 12: { crr: 0.04, grip: 0.65, rough: 0.0035 }, 13: { crr: 0.006, grip: 1, rough: 0.0008 },
  14: { crr: 0.09, grip: 0.45, rough: 0.002 }, 15: { crr: 0.028, grip: 0.62, rough: 0.0048 }, 16: { crr: 0.05, grip: 0.58, rough: 0.0045 }, 17: { crr: 0.005, grip: 1, rough: 0.0008 }, 18: { crr: 0.02, grip: 0.7, rough: 0.004 },
};
const WHEEL_C = 2 * Math.PI * 0.348, CHAINRING = 38, COGS = [36, 32, 28, 24, 21, 18, 16, 14, 12], DEV = COGS.map((c) => WHEEL_C * (CHAINRING / c)); // metres per crank turn
const G = 9.81, TAU = Math.PI * 2, clamp = THREE.MathUtils.clamp, sstep = THREE.MathUtils.smoothstep, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const HALF = GEO.axleZ, NOSE_R = 0.1, NOSE = HALF + 0.348 - NOSE_R, /* a small disc in the front of the tyre: the tyre touches a wall and stays out of it */ SOFT = new Set([7, 8, 9, 10, 11, 12, 14, 16]);

type Keys = 'tail' | 'wheelR' | 'grab' | 'wa' | 'air' | 'walk' | 'surge' | 'bob' | 'lurch' | 'lurchS' | 'rock' | 'stand' | 'x' | 'z' | 'y' | 'h' | 'pitch' | 'lean' | 'steer' | 'crank' | 'wheel' | 'vib' | 'fd' | 'sprint' | 'effort' | 'brake' | 'look' | 'speed';
const KEYS: Keys[] = ['tail', 'wheelR', 'grab', 'wa', 'air', 'walk', 'surge', 'bob', 'lurch', 'lurchS', 'rock', 'stand', 'x', 'z', 'y', 'h', 'pitch', 'lean', 'steer', 'crank', 'wheel', 'vib', 'fd', 'sprint', 'effort', 'brake', 'look', 'speed'];
type Snap = Record<Keys, number>;
const snap = (): Snap => Object.fromEntries(KEYS.map((k) => [k, 0])) as Snap;

export function createBike(ctx: Ctx & {deckRide?:DeckRide}, input: { poll(speed?:number): Controls }): System & { view: 'chase' | 'first'; reset(x: number, z: number, heading: number): void; readonly gear: number; readonly rig: ReturnType<typeof buildRig> } {
  const P = ctx.player, solids = ctx.solids as SolidsEx, rig = buildRig(), streets = createStreets(), T = TUNE;
  // ---- simulation state (fixed step); `prev` is the state one step earlier, for interpolation
  let wetT = 0, wallT = 0, edgeAt = -99, tuck = 0, lagT = 0, hidden = false, x = 0, z = 0, h = 0, v = 0, wa = 0, lean = 0, leanF = 0, steer = 0, yF = 0, yR = 0, vF = 0, vR = 0, ha = 0, vh = 0, crank = 0, crankW = 0, wheel = 0, gear = 1, auto = true, shiftT = 0, stamina = 1, fd = 0, sprint = 0, look = 0, still = 0, ph = 0, jointD = 0, vib = 0, rough = 0;
  let contact = 0, hitAt = -9, stuckT = 0, deepT = 0, lastBump = 0, lastRecover = -99, assistT = 0, assistErr = 0, assistOn = 0, hopQ = false, braking = false, coasting = false, wasPedal = false, gF0 = 0, gR0 = 0, revT = 0, alpha = 0, acc = 0, pit = 0, yaw = 0, idle = 0, camH = 0, camD = T.cam.dist, camY = 0, camReady = false, view: 'chase' | 'first' = 'chase', lastView: 'chase' | 'first' | '' = '', shake = 0, simT = 0, bellCool = 0;
  const cur = snap(), prv = snap(), out = snap(), look3 = new THREE.Vector3(), eye = new THREE.Vector3(), ride = { speed: 0, rpm: 0, surface: 0, rough: 0, braking: false, coasting: false, gear: 1, lean: 0, footDown: 0, wet: 0, steer: 0 };
  let wob = 0, wobA = 0, wallV = 0, hardBrake = false, swing = 0, swingTo = 0, camRX = 0, camRY = 0, camRZ = 0, lookK = 1, rideCamY = 0;
  // the rider's body: what it feels (surge = smoothed acceleration), the knees and arms as springs (bob), the crash reaction (lurch forward, lurchS sideways) and the camera kick
  let surge = 0, vWas = 0, push = 0, stand = 0, bob = 0, bobV = 0, svWas = 0, lurch = 0, lurchV = 0, lurchS = 0, lurchSV = 0, lift = 0, liftV = 0, crashAt = -9, crashK = 0, holdT = 0, reb = 0, footOut = false, kick = 0, kickV = 0, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // grip events: the rear wheel locked by a full brake (lock 0..1), the tail stepping out (tail, rad, about the front wheel), wet leaves, wobble at walking pace, the outside pedal down in a bend
  const marks = createSkidMarks(); let locked = false, lock = 0, brakeT = 0, lockSide = 1, tail = 0, tailV = 0, wheelR = 0, leaf = false, leafD = 9, slipAt = -9, wobPh = 0, corner = false, grab = 0, crouch = 0, arcT = 0, arcV = 99, coastT = 0, walkPh = 0, camInto = 0;
  /** under the crown of a leaf tree: that is where the fallen leaves lie */
  function leavesAt(px: number, pz: number) { const Tn = ctx.index.tile, i = Math.floor(px / Tn), j = Math.floor(pz / Tn), tr = ctx.tiles.get(i + '_' + j)?.tr; if (!tr) return false; const lx = (px - i * Tn) * 100, lz = (pz - j * Tn) * 100;
    for (let k = 0; k + 5 < tr.length; k += 6) { const dx = tr[k] - lx, dz = tr[k + 1] - lz, R = tr[k + 3]; if (dx * dx + dz * dz < R * R && !(tr[k + 5] & 1)) return true; } return false; }
  /** does the bend the rider is steering run into something at speed sp? 0.2 s straight on, then the arc, up to a little over a right angle */
  function bendClear(sp: number, dir: number, k: number, grip: number) {
    const w = Math.min((T.aLat * grip) / sp, (sp * Math.tan(T.maxLock)) / T.wheelbase) * k * dir, ds = 0.7; let a = h, px = x, pz = z, s = -sp * T.yawLag;
    for (let i = 0; i < 14 && Math.abs(a - h) < 1.9; i++) { const nx = px + Math.sin(a) * ds, nz = pz - Math.cos(a) * ds; if (solids.sweep(px, pz, nx, nz, 0.36) < 1) return false; px = nx; pz = nz; if ((s += ds) > 0) a += (w * ds) / sp; } return true;
  }
  /** the rider meets something at vi m/s (measured square to it); head = 1 straight on, 0 along it; side = which way the body is thrown */
  function impact(vi: number, head: number, side: number) {
    const C = T.crash; if (vi < C.from) return; const k = clamp((vi - C.from) / (C.full - C.from), 0, 1), kk = 0.1 + 0.9 * k; if (simT - crashAt < 0.6 && kk <= crashK * 1.3) return;
    crashAt = simT; crashK = kk; lurchV += 30 * kk * (0.35 + 0.65 * head); lurchSV += 16 * kk * side * (1 - head * 0.8); bobV -= 0.5 * kk;
    if (head > 0.92) {
      // Absorb even a last-instant impact. Otherwise the approach speed
      // can consume the whole rebound while the front tyre is pinned.
      if (vi>5) { v=0; diveV+=5*kk; }
      liftV = Math.max(liftV, C.lift * Math.sqrt(kk)); holdT = 0.1 + (C.hold - 0.1) * k; reb = 0.2 + (C.rebound - 0.2) * k; footOut = true; }
    if (!calm) kickV += 34 * C.kick * kk * (0.4 + 0.6 * head); ctx.emit('crash', { speed: vi, k, head });
  }
  const DISCS = [[NOSE, NOSE_R], [T.riderOff, T.riderR], [-T.riderOff, T.riderR], [0, T.riderR]];
  let ctl: Controls = { throttle: 0, brake: 0, steer: 0, sprint: false, lookX: 0, lookY: 0, zoom: 0 };
  const fx = () => Math.sin(h), fz = () => -Math.cos(h);

  let guide=0, goal=0, backing=false, hintAt=-10;
  // Overlapping time windows avoid missing a stop that straddles a
  // distance checkpoint. One sample per tenth of a second, no allocation.
  const history=new Float64Array(64);
  let samples=0, sampleTime=0;
  const atBank=()=>ctx.deckRide?.near(x,z) || wetCount(x,z)>=2;
  function noProgress(dt:number, trying:boolean) {
    if (!trying) { samples=0; sampleTime=stuckT=0; return false; }
    sampleTime+=dt;
    if (sampleTime<.1) return false;
    sampleTime-=.1;
    let n=0;
    if (simT-hitAt<1.5) {
      // On a steep bank rolling a wheel length out of trouble is progress.
      const limit=simT-lastRecover<20 || atBank() ? .6 : 1;
      while (n<Math.min(samples,32)) {
        const i=((samples-1-n)&31)*2;
        if ((x-history[i])**2+(z-history[i+1])**2>limit*limit) break;
        n++;
      }
    }
    const j=(samples++&31)*2;
    history[j]=x; history[j+1]=z;
    stuckT=n/10;
    return true;
  }
  function hint() {
    if (simT-hintAt>4) { ctx.emit('placementStatus','Press R to return to a clear spot.'); hintAt=simT; }
  }
  // Choose once, not on every contact. At an inside corner the deepest
  // normal alternates between the two faces. Chasing it pins the bike.
  function guideOut() {
    // A flat sweep misses shorelines and the vertical sides of a deck.
    // Check the exit on the current level, without advancing DeckRide.
    const decks=ctx.deckRide, bridge=decks?.near(x,z), wet=wetCount(x,z), bank=bridge || wet>=2;
    const shore=bank && wet>0 ? wetNormal(x,z,fx(),fz()) : null;
    let best=-Infinity;
    for (let i=0;i<24;i++) {
      const a=h+i*TAU/24, ux=Math.sin(a), uz=-Math.cos(a);
      let room=3*solids.sweep(x,z,x+3*ux,z+3*uz,T.riderR-.005);
      if (room<1.05 || waterNear(x+ux,z+uz,.4)) continue;
      if (bank) {
        let y=ground(x,z);
        for (let s=.025;s<room;s+=.18) {
          const a=x+ux*s,b=z+uz*s,next=ground(a,b);
          if (wetCount(a,b)>Math.max(2,wet) || Math.abs(next-y)>.3 ||
              (bridge && decks && !decks.clear(a,b,0,decks.height(a,b)))) { room=s-.18; break; }
          y=next;
        }
        if (room<1.05) continue;
      }
      const score=room+(shore ? 3*(ux*shore[0]+uz*shore[1]) : 0)+.8*Math.cos(a-h)+(solids.free(x+ux,z+uz,.55) ? .45 : 0);
      if (score>best) { best=score; goal=a; }
    }
    if (best===-Infinity) { hint(); return; }
    guide=bank ? 1.65 : 1.12;
    backing=!shore && Math.abs(wrap(goal-h))>2.42 && !solids.free(x,z,.7);
  }

  // Make room for the handlebars before the tyre reaches a narrow
  // upright. Choose the nearer side and never step through a wall.
  function passPost(ux:number,uz:number,ds:number) {
    let next=3.4,shift=0;
    solids.near(x+ux*1.7,z+uz*1.7,1.8,(k,d,i,owner)=>{
      if (k || d[i+2]>.24 || (owner!=='props' && owner!=='fencePosts' && owner!=='bikeinfra')) return;
      const dx=d[i]-x,dz=d[i+1]-z,ahead=dx*ux+dz*uz;
      if (ahead<.15 || ahead>=next) return;
      const side=dz*ux-dx*uz, need=d[i+2]+T.riderR+.055-Math.abs(side);
      if (need<=0) return;
      next=ahead;
      shift=(side>0?-1:1)*Math.min(.27,need/Math.max(.12,ahead-.85))*ds;
    });
    return shift;
  }

  // ---------------------------------------------------------------- spawn / recovery
  const dryAt = (a: number, b: number) => ctx.surfaceAt(a, b) !== 11;
  const RING = 8, ringC = Array.from({ length: RING }, (_, k) => Math.cos((k / RING) * TAU) * 0.65), ringS = Array.from({ length: RING }, (_, k) => Math.sin((k / RING) * TAU) * 0.65);
  /** how much water touches a 0.65 m disc around the point (centre counts 4, each of 8 ring probes 1) */
  const wetCount = (a: number, b: number) => { let c = dryAt(a, b) ? 0 : 4; for (let k = 0; k < RING; k++) if (!dryAt(a + ringC[k], b + ringS[k])) c++; return c; };
  /** unit vector pointing away from the water around the point; falls back to straight back along the travel direction */
  const wetNormal = (a: number, b: number, mx: number, mz: number): [number, number] => { let wx = 0, wz = 0; for (let k = 0; k < RING; k++) if (!dryAt(a + ringC[k], b + ringS[k])) { wx -= ringC[k]; wz -= ringS[k]; } const l = Math.hypot(wx, wz); return l < 1e-3 ? [-mx, -mz] : [wx / l, wz / l]; };
  const ground = (a:number,b:number) => Math.max(ctx.groundAt(a,b),landmarkFloor(a,b));
  /** ground under a wheel: a wheel hanging over water (the bank is a drop of 0.6 m in the data) rides at bank height, so it never tilts or pulls the bike down */
  const wheelG = (a: number, b: number, bank: number) => {
    const y=dryAt(a,b)?ground(a,b):bank;
    // A wheel over a railing or beyond a retaining wall has no support there.
    return Math.abs(y-bank)>.36 && ctx.deckRide?.near(a,b) ? bank : y;
  };
  /** water within m of the point (4 probes) */
  const waterNear = (a: number, b: number, m: number) => !dryAt(a, b) || !dryAt(a + m, b) || !dryAt(a - m, b) || !dryAt(a, b + m) || !dryAt(a, b - m);
  let settle:{x:number;z:number}|undefined, resetId=0, waitingForTravel=false;
  function place(px: number, pz: number, heading: number) {
    if (locked) ctx.emit('skid', { on: false, speed: 0, surface: 0, wet: ctx.env.wet });   // before the state is cleared, or the skid would sound on
    lastRecover=-99; guide=0; backing=false; hitAt=-9; dive=diveV=0; samples=sampleTime=0;
    x = px; z = pz; h = heading; v = 0; wa = 0; wallT = 0; wobA = wallV = 0; swing = swingTo = 0; stuckT = 0; lean = leanF = 0; steer = 0; ha = vh = 0; vF = vR = 0; wheel = wheel % TAU; fd = 0; still = 0; contact = 0; deepT = 0; surge = vWas = push = stand = bob = bobV = svWas = lurch = lurchV = lurchS = lurchSV = lift = liftV = holdT = reb = kick = kickV = 0; crashAt = -9; footOut = false; locked = corner = false; lock = brakeT = tail = tailV = grab = crouch = coastT = 0; arcV = 99; leafD = 9; marks.end();
    const decks=ctx.deckRide;
    if(decks) {
      const same=P.pos.x===px && P.pos.z===pz;
      const level=ctx.placementDeck?.(px,pz,same && P.pos.y>0 ? P.pos.y : undefined);
      decks.reset(px,pz,Number.isFinite(level)?level:undefined);
    }
    const gc = ground(px, pz), gx = wheelG(px + fx() * HALF, pz + fz() * HALF, gc), gy = wheelG(px - fx() * HALF, pz - fz() * HALF, gc); yF = gF0 = gx; yR = gR0 = gy;
    cur.x = prv.x = px; cur.z = prv.z = pz; camReady = false; sync(); Object.assign(prv, cur);
  }
  function toStreet(why:string,px=x,pz=z,heading=h) {
    settle=undefined;
    ++resetId; waitingForTravel=false;
    recover(ctx,px,pz,heading,why==='settle',p=>{
      // Keep a checked nearby bank for an isolated pond with no local street.
      if (why!=='settle' && (why!=='water' || p.kind)) p=rescueWay(ctx,p);
      P.pos.set(p.x,p.y ?? ctx.heights.at(p.x,p.z),p.z);
      place(p.x,p.z,p.heading);
      P.pos.y=cur.y; P.heading=p.heading; P.speed=0;
      // A new launch must not inherit the last turn, gear shift or wobble
      // phase from the approach that got stuck.
      assistT=assistOn=assistErr=shiftT=revT=wobPh=arcT=0;
      if (auto) gear=2;
      lastRecover=simT;
      ctx.emit('recover',{why,x:p.x,z:p.z});
    });
  }

  // Stop before the front tyre reaches an unfinished tile. Check both
  // crossings when the braking path clips the corner of a second tile.
  let waitingForStreet=false;
  function streetLimit(ux:number,uz:number) {
    const {tile:T,x0,x1,z0,z1}=ctx.index;
    const i=Math.floor(x/T),j=Math.floor(z/T),sx=Math.sign(ux),sz=Math.sign(uz);
    const dx=ux ? ((i+(ux>0?1:0))*T-x)/ux : Infinity;
    const dz=uz ? ((j+(uz>0?1:0))*T-z)/uz : Infinity;
    const reach=1.1+v*v/8;
    const missing=(a:number,b:number)=>a>=x0 && a<x1 && b>=z0 && b<z1 && !ctx.tiles.get(a+'_'+b)?.done;
    // The street under the rider can be gone too, after a cancelled trip: its walls went with it.
    if (missing(i,j)) return 0;
    if (dx>reach && dz>reach) return Infinity;
    if (dx<=dz && missing(i+sx,j)) return dx;
    if (dz<=dx && missing(i,j+sz)) return dz;
    if (Math.max(dx,dz)<=reach && missing(i+sx,j+sz)) return Math.max(dx,dz);
    return Infinity;
  }

  // ---------------------------------------------------------------- one fixed step
  function step(dt: number, c: Controls) {
    simT += dt; holdT = Math.max(0, holdT - dt); Object.assign(prv, cur);
    if ((leafD += Math.abs(v) * dt) > 0.8) { leafD = 0; leaf = leavesAt(x, z); }
    const s = ctx.surfaceAt(x, z), sf = SURF[s] ?? SURF[7], wet = ctx.env.wet, slick = leaf && wet > 0.35, grip = sf.grip * (1 - 0.25 * wet) * (slick ? 0.8 : 1), av = Math.abs(v), f = [fx(), fz()];
    const effort = holdT > 0 ? 0 : clamp(c.throttle, 0, 1), slope = Math.atan2(yF - yR, 2 * HALF);
    // gears: auto keeps the cadence near 80 rpm; Q/E take over until G
    const ratio = CHAINRING / COGS[gear - 1], rpm = (av / DEV[gear - 1]) * 60;
    if (auto && (shiftT -= dt) < 0) { if (av < 0.4 && effort > 0.3 && slope > 0.05 && gear > 1) { gear = 1; shiftT = 0.45; ctx.emit('gear', gear); } else if ((rpm > 92 && gear < 9) || (av < 1.2 && gear > 2 && effort > 0.1 && v >= 0)) { gear += rpm > 92 ? 1 : -1; shiftT = 0.45; ctx.emit('gear', gear); } else if (rpm < 52 && gear > 1 && av > 0.5) { gear--; shiftT = 0.45; ctx.emit('gear', gear); } }
    // pedalling force: limited by leg force at this ratio and by power at this cadence
    const sprintOn = c.sprint && stamina > 0.04 && effort > 0.1; stamina = clamp(stamina + (sprintOn ? -dt / T.sprintSeconds : dt / T.staminaRecover), 0, 1); sprint += ((sprintOn ? 1 : 0) - sprint) * Math.min(1, dt * 3);
    const cadEff = av < 1 ? 1 : Math.max(0.25, 1 - Math.pow((Math.max(rpm, 40) - 85) / 105, 2)), P_ = ((sprintOn ? T.powerSprint : T.power) * cadEff + T.motor * (1 - sstep(av, T.motorFade[0], T.motorFade[1]))) * effort;
    let Fp = Math.min((T.pedalForce / ratio) * (sprintOn ? 1.6 : 1) * effort, P_ / Math.max(av, 1)); 
    push = effort > 0.1 && v > -0.1 ? Math.min(1, push + dt / 0.12) : 0; { const [a, b] = sprintOn ? T.launchFadeSprint : T.launchFade; Fp = Math.max(Fp, (sprintOn ? T.launchSprint : T.launch) * effort * push * clamp(1.5 / ratio, 0.4, 1) * (1 - sstep(av, a, b))); }
    // in a real bend the outside pedal goes down and the legs rest; they push again as the bike comes up
    corner = av > 2.8 && Math.abs(leanF) > (corner ? 0.2 : 0.3); if (corner) Fp *= 0.6;
    if (v < -0.1) Fp = 0; { const up = ha > 0 || crouch > 0 ? 1 : corner ? 0 : sprintOn ? 1 : effort > 0.8 && av > 0.1 && av < 3.6 && slope > -0.03 ? 0.7 : 0; stand += (up - stand) * Math.min(1, dt * (ha > 0 || crouch > 0 ? 14 : 5)); }
    const Faero = 0.5 * 1.2 * T.cda * (sprintOn ? 0.9 : 1) * v * av, Froll = sf.crr * T.mass * G * clamp(v / 0.05, -1, 1), Fgrade = T.mass * G * clamp(Math.sin(slope), -0.2, T.maxGrade); // steep bits of the elevation data (banks, cuttings) slow the rider but never stall the start-up push
    v += ((Fp - Faero - Froll - Fgrade) / T.mass) * dt;
    if (effort < 0.02 && c.brake < 0.02 && Math.abs(v) < 0.5) v = 0; // stopped with a foot on the ground: a slope does not roll the bike away
    // brakes
    const bk = clamp(c.brake, 0, 1); let decel = 0;
    if (bk > 0.02 && v > 0.02) { decel = bk * T.brakeDecel * grip; v = Math.max(0, v - decel * dt); }
    // a full brake held for a moment locks the rear wheel: it slides, steps out a little and leaves a mark until the hand opens or the bike stands
    const loose = grip < 0.8; brakeT = bk > 0.85 && v > 0.3 && ha <= 0 ? brakeT + dt : 0;
    if (!locked && brakeT > (loose ? T.lockAfterLoose : T.lockAfter) && v > (loose ? T.lockFromLoose : T.lockFrom)) { locked = true; lockSide = Math.abs(lean) > 0.03 ? Math.sign(lean) : Math.abs(c.steer) > 0.05 ? Math.sign(c.steer) : -lockSide; ctx.emit('skid', { on: true, speed: v, surface: s, wet }); }
    else if (locked && (bk < 0.6 || v < 0.15 || ha > 0)) { locked = false; marks.end(); ctx.emit('skid', { on: false, speed: v, surface: s, wet }); }
    lock += ((locked ? 1 : 0) - lock) * Math.min(1, dt * 16);
    // wet leaves: leaning or braking on them, the rear wheel lets go for a moment and catches again
    if (slick && av > 2.5 && ha <= 0 && simT - slipAt > 1.8 && (Math.abs(leanF) > 0.13 || bk > 0.5)) { slipAt = simT; const sd = Math.abs(leanF) > 0.05 ? Math.sign(leanF) : lockSide; tailV += sd * (1.5 + 0.9 * clamp((av - 2.5) / 5, 0, 1)); lurchSV -= sd * 2.6; ctx.emit('slip', { speed: av, surface: s }); }
    { const goal = locked ? lockSide * 0.13 * clamp(v / 5, 0.15, 1) + leanF * 0.35 : 0; tailV += (-(locked ? 34 : 70) * (tail - goal) - (locked ? 7 : 11) * tailV) * dt; tail = clamp(tail + tailV * dt, -0.36, 0.36); }
    // A single accessible activation stops in either direction. Only
    // a held physical brake requests walking backwards after the stop.
    if (c.stopOnly) { revT=0; if (v<0) v=Math.min(0,v+3.5*dt); if (Math.abs(v)<.025) v=0; }
    else if (bk > 0.3 && v <= 0.05 && effort < 0.05) { revT += dt; if (revT > 0.2) v = Math.max(-1.6, v - 3.4 * dt); } else { revT = 0; if (v < 0) v = Math.min(0, v + 3.5 * dt); }
    if (bk > 0.02 && !braking && av > 1.5) { braking = true; ctx.emit('brake', { on: true, speed: av, force: bk }); } else if (braking && (bk < 0.02 || av < 0.3)) { braking = false; ctx.emit('brake', { on: false, speed: av, force: 0 }); }
    const pedalling = effort > 0.04 && v >= 0 && !footOut && !corner && ha <= 0; if (wasPedal && !pedalling && av > 2.5) ctx.emit('freewheel', { on: true, speed: av }); else if (!wasPedal && pedalling && av > 2.5) ctx.emit('freewheel', { on: false, speed: av }); wasPedal = pedalling; coasting = !pedalling && av > 1;

    // a wall (or a trunk, a parked car) dead ahead: brake over the last metres, a few tenths of a second, instead of stopping dead on it.
    // Only when it is met nearly head-on (a glancing line slides) and the rider is not already steering round it.
    hardBrake = false;
    if (v > 1.1 && Math.abs(c.steer) < 0.6 && ha < 0.05) {
      const reach = (v * v) / (2 * T.wallBrake) + 0.2, off = NOSE + NOSE_R - 0.22, len = reach + off, t = solids.sweep(x, z, x + f[0] * len, z + f[1] * len, 0.22, .245);
      if (t < 1 && (t > 0 || wallV > 0)) {
        const probe = { x: x + f[0] * (len * t + 0.06), z: z + f[1] * (len * t + 0.06) }, hit = solids.resolve(probe, 0.22), into = hit ? -(hit.nx * f[0] + hit.nz * f[1]) : 1;
        if (into > 0.72) {
          const free = Math.max(0, len * t - off - 0.02), vmax = Math.sqrt(Math.max(0.6, Math.min(T.crash.touchMax, T.crash.touch * Math.max(v, wallV)) ** 2) + 2 * T.wallBrake * free);
          if (v > vmax) { wallV = Math.max(wallV, v); v = Math.max(vmax, v - T.wallBrakeMax * dt); hardBrake = true; }
        }
      }
    }
    // steering hard into a bend that a wall or a parked car closes at this speed: slow down until the bend fits, as anyone does
    if (v > T.cornerMin && Math.abs(c.steer) > 0.45) {
      if ((arcT -= dt) < 0) { arcT = 0.03; arcV = 99; const k = Math.pow(Math.abs(c.steer), 1.15), d = Math.sign(c.steer); if (!bendClear(v, d, k, grip)) { arcV = bendClear(T.cornerMin, d, k, grip) ? T.cornerMin : 1; for (const q of [0.85, 0.7, 0.55, 0.42]) if (v * q > T.cornerMin && bendClear(v * q, d, k, grip)) { arcV = v * q; break; } } }
      if (v > arcV) { v = Math.max(arcV, v - T.cornerBrake * (arcV > T.cornerMin ? 1 : 1.6) * grip * dt); hardBrake = true; }
    } else arcT = 0;
    // the stop (or a glancing touch) is heard and felt once
    if (wallV > 0 && (v < 1.3 || !hardBrake)) { if (v < 2 && wallV > 2 && Math.abs(c.steer) < 0.6) { /* steering out of it is a save, not a crash */ ctx.emit('bump', wallV * 0.8); lastBump = simT; wobA = Math.min(1, wallV / 7); wob = 0; shake = Math.max(shake, 0.5 * wobA); impact(wallV, 1, Math.sin(simT * 7) > 0 ? 0.3 : -0.3); } wallV = 0; }
    if (reb > 0) { v = Math.max(-reb, v - 40 * dt); if (v <= -reb) reb = 0; } // thrown back a hand's width: room to steer away
    wob += dt;

    // steering: yaw rate wanted by the rider, limited by grip and by handlebar lock; lean leads the turn
    const sin = Math.sign(c.steer) * Math.pow(Math.abs(c.steer), 1.15), lim = Math.min((T.aLat * grip) / Math.max(av, 0.1), (av * Math.tan(T.maxLock)) / T.wheelbase), dirV = v < 0 ? -1 : 1;
    let wd = sin * lim * dirV + sin * T.pivot * (1 - sstep(av, 0.15, 0.9)) + sin * T.wallPivot * wallT * (1 - sstep(av, 0.5, 2.5));
    // walking pace: the bike only stays up by small swings of the bars, less the faster it rolls
    { const k = sstep(av, 0.3, 0.8) * (1 - sstep(av, 1.7, 3.2)) * (1 - fd) * (v > 0 ? 1 : 0) * (1 - wallT); wobPh += dt; wobW = k * (0.085 * Math.sin(wobPh * 5.3) + 0.045 * Math.sin(wobPh * 8.7 + 1)); wobL = k * 0.03 * Math.sin(wobPh * 5.3 + 1.1); }
    // map edge: inside the margin a rider heading outward is eased round and slowed; the hard stop sits a little inside the edge
    const I = ctx.index, Tn = I.tile, bx0 = I.x0 * Tn, bz0 = I.z0 * Tn, bx1 = I.x1 * Tn, bz1 = I.z1 * Tn, M = T.edgeMargin;
    const inx = (x < bx0 + M ? 1 : 0) - (x > bx1 - M ? 1 : 0), inz = (z < bz0 + M ? 1 : 0) - (z > bz1 - M ? 1 : 0);
    if (inx || inz) {
      const dEdge = Math.min(x - bx0, bx1 - x, z - bz0, bz1 - z), depth = clamp(1 - dEdge / M, 0, 1), il = Math.hypot(inx, inz), face = (f[0] * inx + f[1] * inz) / il * dirV;
      if (face < 0.35) {
        const want = wrap(Math.atan2(inx, -inz) - h), pinned = av < 0.9 && effort > 0.2 && dEdge < 25 ? 2.3 : 1; // pushing on at a crawl near the edge: swing the bike round faster, so the rider is never pinned there
        wd += clamp(want * 1.6 * pinned, -1.1 * pinned, 1.1 * pinned) * sstep(depth, 0, 0.5) * (pinned > 1 ? 1 : 1 - Math.abs(c.steer) * 0.5) * dirV; v -= v * dt * 0.9 * depth * Math.max(0, -face + 0.2);
        // D4: heading outward inside the last 30 m the edge turn wins over the steering (a path or a rider that keeps aiming at the edge no longer cancels it) and the speed is capped so the bike stops with room to turn, never against the hard stop
        const own = sstep(depth, 0.55, 0.8) * sstep(-face, -0.35, 0.2); wd = wd * (1 - own * 0.85) + clamp(want * 1.8, -1.3, 1.3) * own * 0.85 * dirV;
        const vcap = Math.max(0.9, Math.sqrt(2 * 2.2 * Math.max(0, dEdge - T.edgeInset - 4))); if (av > vcap && v * dirV > 0) v -= (av - vcap) * Math.sign(v) * Math.min(1, dt * 3);
        if (dEdge < M * 0.9 && simT - edgeAt > 12) { edgeAt = simT; ctx.emit('edge', { message: 'You have reached the edge of the modelled area. Turn back toward the city.', x, z }); }
      }
    }
    // gentle line assist: nudge the heading toward the street direction when the rider is not steering
    const hands = 1 - clamp(Math.abs(c.steer) / 0.12, 0, 1);
    if (T.assist > 0 && streets.ready && av > 2 && hands > 0) { if ((assistT -= dt) < 0) { assistT = 0.05; const hit = streets.nearest(x, z, 10, h); if (hit && hit.d < hit.w * 0.5 + T.assistRange) { assistErr = wrap(Math.atan2(hit.tx, -hit.tz) - h); assistOn = Math.abs(assistErr) < 0.65 ? 1 - Math.abs(assistErr) / 0.65 : 0; } else assistOn = 0; } wd += assistErr * assistOn * hands * T.assist * sstep(av, 2, 4); } else assistOn *= 0.9;
    if (c.throttle<.2 || c.brake>.1) { guide=0; backing=false; }
    // As the foot lands after a square hit, prepare to roll along
    // the wall instead of immediately pedalling straight back into it.
    if (footOut && simT-crashAt>=.27 && simT-crashAt-dt<.27 &&
        c.throttle>.2 && c.brake<.1 && !guide && Math.abs(c.steer)<.2) guideOut();
    if (guide>0) {
      const error=wrap(goal-h);
      if (backing) {
        // Walk straight back until the wheelbase can rotate clear of
        // both walls. Test the way out again if the passage bends.
        v=Math.max(-1.55,v-8*dt);
        wd=clamp(wrap(goal+Math.PI-h)*5,-1,1); wa=wd;
        if (solids.free(x,z,.89)) { backing=false; guide=1.35; v=0; }
      } else {
        wd=clamp(error*8,-3.8,3.8); wa=wd;
        if (Math.abs(error)>.65) v=Math.min(v,.45);
        guide-=dt;
      }
    }
    leanF += (clamp(Math.atan((v * wd) / G), -0.5, 0.5) - leanF) * (1 - Math.exp(-dt / T.leanLag)); wa += (wd - wa) * (1 - Math.exp(-dt / (T.yawLag * (1 - 0.7 * wallT)))); h += (wa + (v * wobW) / T.wheelbase) * dt;
    const stopLean = -0.1 * fd; lean = leanF + stopLean + wobL + wobA * 0.09 * Math.exp(-wob * 4.5) * Math.sin(wob * 21);
    const dTgt = clamp(Math.atan((T.wheelbase * wa) / Math.max(av, 0.7)) * dirV - T.counterSteer * (wd - wa) * sstep(av, 1.5, 4), -0.62, 0.62); steer += (dTgt + wobW + wobA * 0.35 * Math.exp(-wob * 4) * Math.sin(wob * 24) - steer) * (1 - Math.exp(-dt / 0.05));
    look += (clamp(wd * 0.75, -0.6, 0.6) - look) * (1 - Math.exp(-dt / 0.18));
    // feet down when stopped, off the saddle sprint pose handled by `sprint`
    if (footOut && simT-crashAt>.5 && (v>.9 || effort>.3)) footOut = false; // after a crash one foot stays down until the bike rolls again
    still = (av < 0.75 || v < 0) && effort < 0.05 ? still + dt : 0; { const dn = still > 0.03 || footOut; fd += ((dn ? 1 : 0) - fd) * Math.min(1, dt * (footOut ? 9 : dn ? 7 : 7)); } if (v < -0.05) walkPh += (av / 0.55) * TAU * dt; if (!footOut && (v > 1.2 || effort > 0.3)) fd = Math.max(0, fd - dt * 6);

    // move, then slide along water, the map edge and solids (two discs: front and rear wheel). A step is at most about 0.17 m, under half the disc radius, so nothing is crossed.
    // Offline scene probes can run without a streamer. In the app radius
    // is always set, including when the player chooses a small neighbourhood.
    const streaming=ctx.radius!==undefined;
    const sign=v<0?-1:1;
    const room=streaming ? streetLimit(f[0]*sign,f[1]*sign) : Infinity;
    if (room<Infinity) {
      v=sign*Math.min(Math.abs(v),Math.sqrt(8*Math.max(0,room-1)));
      if (!waitingForStreet) ctx.emit('placementStatus','Waiting for the street to load…');
      waitingForStreet=true;
    } else if (waitingForStreet) {
      waitingForStreet=false;ctx.emit('placementStatus','');
    }
    const lateral=v>.5 && ha<.05 ? passPost(f[0],f[1],v*dt) : 0;
    let nx = x + f[0] * v * dt - f[1]*lateral, nz = z + f[1] * v * dt + f[0]*lateral, wallN: { nx: number; nz: number; depth: number } | null = null;
    if (av > 0.001) {
      // water: a move may not put more water inside the 0.65 m footprint ring than there is now (so a rider already at the shore can still slide along it or leave it).
      // The wall normal points away from the wet probes; the move loses the part that points into it.
      const w0 = wetCount(x, z), w1 = wetCount(nx, nz);
      const lim = Math.max(w0, 2); // two wet probes = water 0.5 m away: still fine
      if (w1 > lim) {
        const [wx, wz] = wetNormal(nx, nz, f[0] * dirV, f[1] * dirV);
        let dx = nx - x, dz = nz - z; const dn = dx * wx + dz * wz; if (dn < 0) { dx -= wx * dn; dz -= wz * dn; }
        nx = x + dx; nz = z + dz;
        let refused = false; if (wetCount(nx, nz) > lim) { nx = x; nz = z; refused = true; }
        wallN = { nx: wx, nz: wz, depth: refused ? 0.03 : 0.02 };
        if (av > 1.2 && simT - lastBump > 0.5) { lastBump = simT; ctx.emit('bump', av * 0.3); }
      }
    }
    // hard stop a little inside the map edge
    { const I = ctx.index, Tn = I.tile, lo0 = I.x0 * Tn + T.edgeInset, lo1 = I.z0 * Tn + T.edgeInset, hi0 = I.x1 * Tn - T.edgeInset, hi1 = I.z1 * Tn - T.edgeInset;
      if (nx < lo0 || nx > hi0 || nz < lo1 || nz > hi1) { const ex = nx < lo0 ? 1 : nx > hi0 ? -1 : 0, ez = nz < lo1 ? 1 : nz > hi1 ? -1 : 0; nx = clamp(nx, lo0, hi0); nz = clamp(nz, lo1, hi1); wallN = { nx: ex, nz: ez, depth: 0.02 }; const l = Math.hypot(ex, ez) || 1; wallN.nx /= l; wallN.nz /= l; if (simT - edgeAt > 12) { edgeAt = simT; ctx.emit('edge', { message: 'You have reached the edge of the modelled area. Turn back toward the city.', x, z }); } } }
    const px0 = nx, pz0 = nz; let hitN: { nx: number; nz: number; depth: number } | null = null;
    for (const [fw, rr] of DISCS) { const q = { x: nx + f[0] * fw, z: nz + f[1] * fw }, qx = q.x, qz = q.z, r = solids.resolve(q, rr); if (r) { nx += q.x - qx; nz += q.z - qz; if (!hitN || r.depth > hitN.depth) hitN = r; } }
    // A sideways collision correction can also cross a seam.
    if (streaming) {
      const T=ctx.index.tile,i=Math.floor(nx/T),j=Math.floor(nz/T);
      if ((i!==Math.floor(x/T)||j!==Math.floor(z/T)) && !ctx.tiles.get(i+'_'+j)?.done) {
        nx=x; nz=z; v=0; hitN=null;
      }
    }
    // Commit the level only after water, steering and both wheel contacts.
    // A side or a vertical bank can still be solid while tiles stream in.
    if (ctx.deckRide && !ctx.deckRide.move(x,z,nx,nz)) {
      const l=Math.hypot(nx-x,nz-z)||1;
      wallN={nx:(x-nx)/l,nz:(z-nz)/l,depth:.03};
      nx=x; nz=z;
    }
    const pushed = Math.hypot(nx - px0, nz - pz0);
    if (!hitN && wallN) hitN = wallN;
    if (hitN) {
      let into = -(hitN.nx * f[0] + hitN.nz * f[1]) * dirV; if (hitN === wallN && wallN.depth === 0.03) into = Math.max(into, 0.7); contact += dt; wallT = Math.min(1, wallT + dt * 14);
      // is the rider turning away from the wall? (rate at which the travel direction swings along the wall normal)
      const away = clamp((dirV * wa * (hitN.nx * Math.cos(h) + hitN.nz * Math.sin(h))) / 0.4, 0, 1) * clamp(Math.abs(c.steer) * 3, 0, 1);
      if (into > 0.03 && (av > 0.05 || effort > 0.1 || c.brake > 0.3)) {
        // project the motion onto the wall: speed falls with the angle, the bike swings along the wall unless the rider steers away from it
        const tx = f[0] * dirV + hitN.nx * into, tz = f[1] * dirV + hitN.nz * into, tl = Math.hypot(tx, tz);
        v *= Math.exp(-dt * (1.2 * into + 12 * into ** 3) * (1 - 0.5 * away)); // speed lost grows with the angle: little along the wall, nearly all of it square on
        const hands = 1 - clamp((Math.abs(c.steer) - 0.15) * 2.5, 0, 1) * (away > 0.05 ? 1 : 0); // steering away switches the wall's pull off; steering into it (or not at all) slides along the wall
        if (guide<=0 && tl > 0.2) { if (hands > 0) { h += wrap(Math.atan2(tx * dirV, -tz * dirV) - h) * Math.min(1, dt * 7) * hands; wa *= 1 - 0.1 * hands; } }
        else if (guide<=0 && Math.abs(c.steer) < 0.1) h += (hitN.nx * f[1] - hitN.nz * f[0] > 0 ? 1 : -1) * dt * 1.5; // head-on and hands off: slide off to one side
        if (into * av > 1.2 || (into > 0.8 && wallV > 2)) { impact(Math.max(av * into, into > 0.8 ? wallV : 0), clamp((into - 0.25) / 0.6, 0, 1), hitN.nx * Math.cos(h) + hitN.nz * Math.sin(h) > 0 ? 1 : -1); if (into > 0.8) wallV = 0; }
        if (into * av > 1.2 && simT - lastBump > 0.6) { lastBump = simT; ctx.emit('bump', av * into); shake = Math.max(shake, Math.min(0.6, av * into * 0.1)); if (wobA * Math.exp(-wob * 4) < 0.1) { wobA = Math.min(1, av * into / 6); wob = 0; } }
      }
      hitAt = simT;
    } else { contact = Math.max(0, contact - dt * 2); wallT = Math.max(0, wallT - dt * 6); }
    deepT = pushed > 0.1 ? deepT + dt : Math.max(0, deepT - dt);
    x = nx; z = nz;
    const sampled=noProgress(dt,!waitingForStreet && ((c.throttle>.2 && c.brake<.1) || v<-.05));
    if (sampled && stuckT>=T.bankSeconds && (stuckT>=T.wedgeSeconds || simT-lastRecover<20 || atBank()) && guide<=0 && c.throttle>.2 && c.brake<.1)
      guideOut();
    if (sampled && stuckT>=T.wedgeHeld) {
      hint();
      samples=stuckT=0;
      toStreet('wedged'); return;
    }
    if (deepT > 0.4) { deepT = 0; toStreet('embedded'); return; }
    // standing in water (a teleport, a data edge): walk out of it by the nearest dry spot
    if (!dryAt(x, z)) { if ((wetT += dt) > 1.2) { wetT = 0; toStreet('water'); return; } } else wetT = 0;

    // vertical: each wheel rides a spring toward the ground under it; kerbs arrive as steps
    const gC = ground(x, z), gF = wheelG(x + f[0] * HALF, z + f[1] * HALF, gC), gR = wheelG(x - f[0] * HALF, z - f[1] * HALF, gC), w2 = T.springHz * T.springHz, cz = 2 * T.springDamp * T.springHz;
    const jump = gF - gF0; gF0 = gF;
    if (Math.abs(jump) > 0.05 && av > 0.8) {
      if (jump > 0 && ha < 0.06) { v *= 1 - T.kerbLoss * Math.min(1, jump / 0.12) * clamp(av / 4, 0.4, 1); ctx.emit('kerb', { up: true, height: jump, speed: av }); vF += 0.6; shake = Math.max(shake, 0.5 * Math.min(1, av / 6)); }
      else if (jump < 0) { ctx.emit('kerb', { up: false, height: -jump, speed: av }); vF -= 0.4; shake = Math.max(shake, 0.25 * Math.min(1, av / 6)); }
    }
    if (Math.abs(gR - gR0) > 0.05 && av > 0.8) { vR += gR - gR0 > 0 ? 0.5 : -0.3; } gR0 = gR;
    ph += av * dt; const n1 = Math.sin(ph * 31) + 0.6 * Math.sin(ph * 83 + 1.3) + 0.4 * Math.sin(ph * 167 + 0.4), n2 = Math.sin(ph * 29 + 2) + 0.6 * Math.sin(ph * 71 + 0.2) + 0.4 * Math.sin(ph * 151 + 3);
    const amp = sf.rough * Math.min(1, av / 3); rough = amp; if ((s === 5 || s === 6) && (jointD += av * dt) > 1.6) { jointD -= 1.6; vF += 0.18 * Math.min(1, av / 7); vR += 0.14 * Math.min(1, av / 7); }
    vF += (w2 * (gF + n1 * amp - yF) - cz * vF) * dt; yF += vF * dt; vR += (w2 * (gR + n2 * amp - yR) - cz * vR) * dt; yR += vR * dt; yF = Math.max(yF, gF - 0.06); yR = Math.max(yR, gR - 0.06); vib = (n1 + n2) * 0.5 * amp;
    // the body on its springs: knees and elbows take the bumps, the trunk answers the pedals, the brakes and a hit
    surge += (clamp((v - vWas) / dt, -7, 7) - surge) * Math.min(1, dt * 7); vWas = v; { const sv = (vF + vR) * 0.5; bobV -= clamp(sv - svWas, -0.5, 0.5) * 0.55; svWas = sv; bobV += (-150 * bob - 9 * bobV) * dt; bob = clamp(bob + bobV * dt, -0.05, 0.035); }
    lurchV += (-144 * lurch - 11 * lurchV) * dt; lurch += lurchV * dt; lurchSV += (-120 * lurchS - 10 * lurchSV) * dt; lurchS += lurchSV * dt; kickV += (-210 * kick - 15 * kickV) * dt; kick += kickV * dt;
    if (lift > 0 || liftV > 0) { liftV -= G * dt; lift += liftV * dt; if (lift <= 0) { if (liftV < -0.7) ctx.emit('land', { impact: -liftV * 0.8, speed: av }); lift = liftV = 0; bobV -= 0.15; } }
    // hop
    if (hopQ) { hopQ = false; if (ha < 0.01 && fd < 0.5 && crouch <= 0) { crouch = 0.09; bobV -= 1.1; } } // a short dip of the knees, then up
    if (crouch > 0 && (crouch -= dt) <= 0) { crouch = 0; vh = T.hopSpeed; bobV += 1.6; ctx.emit('hop', { speed: av }); }
    if (ha > 0 || vh > 0) { vh -= G * dt; ha += vh * dt; if (ha <= 0) { if (vh < -1) { ctx.emit('land', { impact: -vh, speed: av }); vF -= vh * 0.15; vR -= vh * 0.15; shake = Math.max(shake, Math.min(0.7, -vh * 0.15)); } ha = 0; vh = 0; } }
    // crank: free-wheels when not pedalling and settles to a rest position with the foot down
    if (pedalling) crankW = Math.max((av / DEV[gear - 1]) * TAU, contact > 0.3 && av < 0.3 ? 0 : effort * 4); else crankW *= Math.exp(-dt * 9);
    crank += crankW * dt; coastT = pedalling || fd > 0.2 ? 0 : coastT + dt;
    if (corner) crank += wrap((leanF > 0 ? Math.PI : 0) - (crank % TAU)) * (1 - Math.exp(-dt * 9)); else if (coastT > 0.15 && av > 0.6) crank += (wrap(2 * (crank % TAU) - Math.PI) / -2) * (1 - Math.exp(-dt * 6)); // outside pedal down in a bend, pedals level while rolling
    if (fd > 0.5 && crankW < 0.4) { crank += wrap(-2.0 - (crank % TAU)) * (1 - Math.exp(-dt * 4)); }
    wheel += (v / 0.348) * dt; wheelR += ((v * (1 - lock)) / 0.348) * dt;
    if (lock > 0.4 && ha <= 0 && v > 0.1) { const hr = h + tail, dx = Math.sin(hr), dz = -Math.cos(hr), rx = x + f[0] * HALF - dx * 2 * HALF, rz = z + f[1] * HALF - dz * 2 * HALF, tn = 1 + Math.abs(tail) * 2; marks.add(rx, ground(rx, rz) + 0.012, rz, f[0], f[1], lock * (SOFT.has(s) ? 1 : 1 - 0.7 * wet), 0.016 * tn, SOFT.has(s) || s === 15); }
    { const want = Math.max(bk, hardBrake ? 1 : 0); grab += (want - grab) * Math.min(1, dt * (want > grab ? 11 : 5)); }
    sync(); void sstep;
    // outputs for this step
    ride.rpm = pedalling ? (crankW / TAU) * 60 : 0; ride.braking = braking || hardBrake; ride.coasting = coasting; decelNow = hardBrake ? T.brakeDecel : decel; diveV += (190 * (clamp(decelNow / T.brakeDecel, 0, 1) * (av > 0.1 ? 1 : 0) - dive) - 17 * diveV) * dt; dive += diveV * dt; // the front goes down under braking and springs back when the bike stands
  }
  let decelNow = 0, dive = 0, diveV = 0, wobW = 0, wobL = 0;
  function sync() {
    cur.x = x; cur.z = z; cur.y = Math.max((yF + yR + lift) / 2 + ha, ground(x, z) - 0.02); cur.h = h; cur.pitch = Math.atan2(yF - yR - lift, 2 * HALF) - 0.05 * dive + (ha > 0 ? 0.1 * clamp(vh / T.hopSpeed, -0.5, 1) : 0); cur.lean = lean; cur.steer = steer; cur.crank = crank; cur.wheel = wheel; cur.vib = vib; cur.fd = fd; cur.sprint = sprint; cur.effort = clamp(ctl.throttle, 0, 1); cur.brake = clamp(ctl.brake, 0, 1); cur.look = look; cur.speed = v;
    cur.tail = tail; cur.wheelR = wheelR; cur.grab = grab; cur.wa = wa; cur.air = ha > 0 ? clamp(vh / T.hopSpeed, -1, 1) : 0; cur.walk = walkPh; cur.surge = surge; cur.bob = bob; cur.lurch = lurch; cur.lurchS = lurchS; cur.stand = stand; cur.rock = -Math.sin(crank) * (0.085 + 0.04 * sprint) * stand * clamp(Math.abs(v) / 1.5, 0, 1); // out of the saddle the bike rocks away from the pushing leg
  }

  const pose: Pose = { steer: 0, lean: 0, crank: 0, wheel: 0, effort: 0, brake: 0, sprint: 0, footDown: 0, look: 0, t: 0, vib: 0, speed: 0, surge: 0, bob: 0, lurch: 0, lurchS: 0, rock: 0 };
  const previousEye=new THREE.Vector3(), fwdV = new THREE.Vector3(), space=cameraClearance(ctx);

  // ---------------------------------------------------------------- camera
  function camera(dt: number, o: Snap, c: Controls) {
    const cam = ctx.camera, sp = Math.abs(o.speed);
    if (c.lookX || c.lookY) { yaw += c.lookX; pit = clamp(pit + c.lookY, -0.5, 0.9); c.lookX = c.lookY = 0; idle = 0; } else if ((idle += dt) > 1.5 && sp > 1) { yaw *= Math.exp(-dt * 1.8); pit *= Math.exp(-dt * 1.8); }
    if (c.zoom) { camD = clamp(camD + c.zoom * 0.5, 2.4, 12); c.zoom = 0; }
    shake *= Math.exp(-dt * 7); const roll = -o.lean * (calm ? 0.3 : 1); camInto = camReady ? camInto + (clamp(o.wa * T.cam.into, -T.cam.intoMax, T.cam.intoMax) * (calm ? 0.5 : 1) - camInto) * (1 - Math.exp(-dt * 4)) : 0;
    if (view === 'first') {
      if (lastView !== 'first') { cam.near = 0.08; cam.updateProjectionMatrix(); tuck = 0; hidden = false; }
      previousEye.copy(cam.position);
      rig.root.updateMatrixWorld(true); eye.copy(rig.eyeFP); rig.body.localToWorld(eye); cam.position.copy(eye); if (!calm) cam.position.y += (Math.random() - 0.5) * shake * 0.004;
      const hh = o.h + yaw + camInto * 0.8, cp = Math.cos(T.cam.fpPitch - pit * 0.6); fwdV.set(Math.sin(hh) * cp, Math.sin(T.cam.fpPitch - pit * 0.6), -Math.cos(hh) * cp); look3.copy(cam.position).addScaledVector(fwdV, 10); cam.up.set(0, 1, 0); cam.lookAt(look3); cam.rotateZ(roll * 0.4);
      const fov = T.cam.fpFov + (calm ? 0 : sp * 0.4); if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 3); cam.updateProjectionMatrix(); }
    } else {
      if (lastView === 'first') { camReady=false; cam.near = 0.25; cam.updateProjectionMatrix(); hidden = false; rig.hideRider(false); rig.setFirstPerson(false); }
      camH = camReady ? camH + wrap(o.h - camH) * (1 - Math.exp(-dt * T.cam.headingRate)) : o.h; camY = camReady ? camY + (o.y - camY) * (1 - Math.exp(-dt * 9)) : o.y;
      const base=camH+yaw+o.look*.12, ax_=o.x, az_=o.z, C=T.cam;
      const cover=space.covered(ax_,az_,o.y);
      tuck=camReady ? tuck+(Number(cover)-tuck)*(1-Math.exp(-dt*(cover?7:2))) : Number(cover);
      const e=C.elev+pit*.9, D=camD+Math.min(sp,10)*.04;
      const reach=THREE.MathUtils.lerp(D*Math.cos(e),Math.min(D,2.6),tuck);
      const room=(a:number)=>space.sweep(ax_,az_,ax_-Math.sin(a)*reach,az_+Math.cos(a)*reach,C.radius,C.pass)*reach;
      // Ground above the line from the rider to the lens hides him like a
      // wall, a creek bank he just rode down for one. Stop short of it.
      // Not under a bridge: there the ground beside him is the road above.
      const hill=(a:number,d:number)=>{
        const rise=(C.height+Math.tan(e)*d-1.15)/d;
        const over=(s:number)=>ground(ax_-Math.sin(a)*s,az_+Math.cos(a)*s)+.2>o.y+1.15+rise*s;
        for (let k=1;k<5;k++) if (over(d*k/4)) {
          let lo=d*(k-1)/4,hi=d*k/4;
          for (let n=0;n<3;n++) { const m=(lo+hi)/2; if (over(m)) hi=m; else lo=m; }
          return Math.max(lo,1.4);
        }
        return d;
      };
      const straight=room(base);
      // Keep the chosen shoulder until the whole arm clears the corner.
      // A short obstruction shouldn't make the view hunt between sides.
      if (straight>Math.min(C.room,reach*.98)) swingTo=0;
      else if (straight<2.05 && (!swingTo || room(base+swingTo)<1.8)) {
        let best=straight;
        for (const a of [.32,-.32,.65,-.65,1,-1,1.35,-1.35]) {
          const d=room(base+a);
          if (d>best+.25) { swingTo=a; best=d; }
          if (best>=2.5) break;
        }
      }
      swing=camReady?swing+clamp((swingTo-swing)*dt*5,-C.swingRate*dt,C.swingRate*dt):swingTo;
      const a=base+swing, allowed=a===base ? straight : room(a);
      const next=o.wa===0 ? allowed : room(a+clamp(o.wa*.2,-.3,.3));
      const free=Math.max(.1,Math.min(allowed,(allowed+next)*.5)), target=cover ? free : hill(a,free);
      camD_=camReady?camD_+(target-camD_)*(1-Math.exp(-dt*(target<camD_?C.inRate:C.outRate))):target;
      const shoulder=1-sstep(camD_,.45,1.85);
      let rx=-Math.sin(a)*camD_+.22*Math.cos(a)*shoulder, rz=Math.cos(a)*camD_+.22*Math.sin(a)*shoulder;
      let ry=THREE.MathUtils.lerp(C.height+Math.tan(e)*camD_,1.42,tuck);
      ry=THREE.MathUtils.lerp(ry,1.55,shoulder);
      const idealX=rx, idealZ=rz;
      if (camReady) {
        const dx=rx-camRX, dz=rz-camRZ, dy=ry-camRY;
        const k=Math.min(1,C.maxMove*dt/(Math.hypot(dx,dy,dz)||1));
        rx=camRX+dx*k; rz=camRZ+dz*k; ry=camRY+dy*k;
      }
      // Thin props only deflect the lens locally. They must never pull
      // the whole camera in as they cross the line of sight.
      // Apply the kick before clipping. Never kick the lens through a wall.
      const q={x:ax_+rx+Math.sin(o.h)*kick,z:az_+rz-Math.cos(o.h)*kick};
      const clear=(u:number,v:number)=>space.sweep(ax_,az_,ax_+u,az_+v,.26,C.pass);
      const goX=q.x-lastX, goZ=q.z-lastZ, met=solids.resolve(q,.265);
      if (met && camReady) {
        // A thin post met head on pushes the lens straight back in every
        // picture. Lead it round the post, on the side it already leans to.
        const go=Math.hypot(goX,goZ);
        if (go>.002 && (q.x-lastX)*goX+(q.z-lastZ)*goZ<.5*go*go && clear(rx,rz)===1) {
          const side=goZ*met.nx-goX*met.nz<0 ? -go : go;
          for (const s of [side,-side]) {
            const p={x:lastX-met.nz*s,z:lastZ+met.nx*s};
            solids.resolve(p,.265);
            if (solids.sweep(lastX,lastZ,p.x,p.z,.251)===1) { q.x=p.x; q.z=p.z; break; }
          }
        }
      }
      rx=q.x-ax_; rz=q.z-az_;
      const hit=clear(rx,rz);
      if (hit<1) {
        // Slide around a corner instead of cutting through a wall during
        // interpolation. Try small sideways steps before shortening.
        const len=Math.hypot(rx,rz)||1, sx=-rz/len, sz=rx/len;
        let best=hit,shift=0;
        for (const sign of [1,-1]) {
          const offset=sign*C.maxMove*dt;
          const d=clear(rx+sx*offset,rz+sz*offset);
          if (d>best) { best=d; shift=offset; }
          if (best===1) break;
        }
        rx=(rx+sx*shift)*best; rz=(rz+sz*shift)*best;
      }
      q.x=ax_+rx; q.z=az_+rz;
      if (camReady) {
        // The sweep above found a clear place beside the rider. A railing or
        // post between the old lens and that place must not hold the lens
        // back while the rider rides away: after a moment it moves there.
        const wx=q.x, wz=q.z;
        space.slide(lastX,lastZ,q,(C.cutMove+sp)*dt);
        const far=Math.hypot(q.x-ax_,q.z-az_);
        lagT=Math.hypot(q.x-wx,q.z-wz)>.5 || far>D*Math.cos(e)+1.2 ? lagT+dt : 0;
        if (lagT>.3 || far>6.5) {
          // The wanted place itself starts from the old lens, so a thin post
          // straight behind it can hold both. Start afresh from the rider.
          q.x=ax_+idealX; q.z=az_+idealZ; solids.resolve(q,.265);
          const u=q.x-ax_, w=q.z-az_, free=clear(u,w);
          q.x=ax_+u*free; q.z=az_+w*free; space.resolve(q); lagT=0;
        }
      } else { space.resolve(q); lagT=0; }
      lastX=q.x; lastZ=q.z;
      rx=lastX-ax_; rz=lastZ-az_;
      camRX=rx; camRY=ry; camRZ=rz;
      const flat=Math.hypot(rx,rz), close=flat<(cam.near<.2?1.95:1.7), inside=flat<(hidden?.95:.8);
      if (close!==cam.near<.2) { cam.near=close ? .08 : .25; cam.updateProjectionMatrix(); }
      if (hidden!==inside) { hidden=inside; rig.hideRider(inside); }
      const cx=ax_+rx,cz=az_+rz;
      // The floor can fall away in one sample at the lip of a bank.
      // Keep immediate upward clearance and ease back down to the arm.
      const floor=ground(cx,cz)+.4, wanted=Math.max(floor,camY+ry);
      const down=camReady ? Math.max(0,rideCamY-wanted) : 0;
      const lag=Math.max(0,down-5*dt); rideCamY=wanted+lag; // not cam.position: photo mode moves that
      cam.position.set(cx,wanted+lag+(calm?0:(Math.random()-.5)*shake*.03),cz);
      const aim=(1-Math.min(1,Math.abs(swing)/1.5))*clamp((flat-1)/3,0,1);
      lookK+=(Math.max(shoulder,aim)-lookK)*(camReady?1-Math.exp(-dt*6):1);
      const la=o.h+yaw+camInto, lead=2.6*Math.max(lookK,shoulder*.5);
      look3.set(ax_+Math.sin(la)*lead,camY+1.05+shoulder*.33-pit*.8+(calm?0:o.bob*.4),az_-Math.cos(la)*lead);
      cam.up.set(0,1,0); cam.lookAt(look3); cam.rotateZ(roll*.13);
      const fov = T.cam.fov + (calm ? 0 : Math.min(sp, 12) * T.cam.fovSpeed + o.sprint * 3); if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 3); cam.updateProjectionMatrix(); }
    }
    // a hit throws the view forward for a moment (never in the calm setting)
    if (Math.abs(kick)>1e-4) {
      const q=view==='first'?kick*.35:0;
      cam.position.x+=Math.sin(o.h)*q; cam.position.z-=Math.cos(o.h)*q; cam.rotateX(-kick*.13);
    }
    // Eye offset, lean and crash kick are applied after camera placement.
    if (view==='first') {
      const p=cam.position,t=space.sweep(o.x,o.z,p.x,p.z,.26,T.cam.pass);
      p.x=o.x+(p.x-o.x)*t; p.z=o.z+(p.z-o.z)*t;
      space.resolve(p);
      // Padding can push the eye through a second, close wall. Prefer
      // the rider's clear anchor over crossing the wall to get more room.
      if ((!space.clearEye(p.x,p.z) || space.sweep(o.x,o.z,p.x,p.z,.08,0)<1)
          && space.clearEye(o.x,o.z)) { p.x=o.x; p.z=o.z; }
      if (camReady && lastView==='first') {
        const distance=p.distanceTo(previousEye), limit=(Math.max(10,sp+4))*dt;
        if (distance>limit && distance<2) {
          eye.copy(previousEye).lerp(p,limit/distance);
          if (space.clearEye(eye.x,eye.z) && space.sweep(o.x,o.z,eye.x,eye.z,.08,0)===1)
            p.copy(eye);
        }
      }
    }
    lastView=view; camReady=true;
  }
  let camD_=T.cam.dist, lastX=0, lastZ=0;

  // ---------------------------------------------------------------- the system
  const self = {
    name: 'bike', rig,
    offTile:space.offTile,
    onTile(t:TileData) {
      space.onTile(t);
      const posts=fencePosts(t);
      if (posts.length) solids.addCircles(t.key,'fencePosts',posts);
    },
    get view() { return view; }, set view(v2: 'chase' | 'first') { view = v2; hidden = false; rig.hideRider(false); rig.setFirstPerson(v2 === 'first'); },
    get gear() { return gear },
    init() {
      // The rider's shaders are built before it first shows. The scene renders into the post-processing buffer (linear, half float), so the programs are requested with a target of that kind set (it decides the output colour space in the program key); the target is released before the build is awaited.
      rig.warm = (o) => { const r = ctx.renderer, prev = r.getRenderTarget(), rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }); (o as any).environment = ctx.scene.environment; (o as any).fog = ctx.scene.fog; r.setRenderTarget(rt); let pr: Promise<void>; try { pr = (r as any).compileAsync(o, ctx.camera, ctx.scene); } finally { r.setRenderTarget(prev); } return pr.finally(() => rt.dispose()); };
      ctx.scene.add(rig.root, marks.mesh); rig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).frustumCulled = false; });
      self.reset(P.pos.x, P.pos.z, P.heading, false); // the exact point; main.ts then moves it to a street unless ?raw=1
      ctx.on('settings', (q: any) => { calm = !!q?.reduceMotion; if (calm) kick = kickV = 0; });
      ctx.on('key', (code: string) => {
        if (ctx.paused) return;
        if (code === 'KeyB' && simT - bellCool > 0.35) { bellCool = simT; rig.bell(); ctx.emit('bell', { speed: Math.abs(v) }); }
        else if (code === 'KeyR') toStreet('reset');
        else if (code === 'KeyX') hopQ = true;
        else if (code === 'KeyE' || code === 'KeyQ') { auto = false; gear = clamp(gear + (code === 'KeyE' ? 1 : -1), 1, 9); ctx.emit('gear', gear); }
        else if (code === 'KeyG') auto = !auto;
      });
      rig.setFirstPerson(view === 'first');
      // Raw starts can skip ride placement. The fence cuts still need the graph.
      return loadGraph().then(()=>{},()=>{});
    },
    reset(px:number,pz:number,heading:number,street=true,checked=false) {
      const id=++resetId; waitingForTravel=false;
      cancelRecovery(ctx);
      if (street && !checked && ctx.placeBike) {
        // A distant tool reset must fetch its destination without first
        // teleporting the rider into an unknown building or pond.
        if (!tilesDone(ctx,px,pz) && Math.hypot(px-x,pz-z)>40) {
          ctx.emit('placementStatus','Checking nearby streets…');
          waitingForTravel=true; v=cur.speed=prv.speed=P.speed=0;
          void safePlaceAsync(px,pz,heading,{}).then(p=>{
            if (id!==resetId) return;
            waitingForTravel=false;
            ctx.emit('placementStatus',ctx.placeBike!(p)?'':'No clear spot found. Try again shortly.');
          });
          return;
        }
        if (!tilesDone(ctx,px,pz) || !bikeSpot(px,pz,P.pos.y)) {
          toStreet('settle',px,pz,heading);
          return;
        }
      }
      settle=street && !tilesDone(ctx,px,pz) ? {x:px,z:pz} : undefined;
      place(px,pz,heading); yaw=pit=0; gear=2; camD_=camD;
      P.pos.set(px,cur.y,pz); P.heading=heading; P.speed=0;
    },
    /** test hook: internal state */
    debug() { return { x, z, h, v, wa, assistOn, assistErr, stuckT, wallT, yF, yR, gC: ground(x, z), gF: ground(x + fx() * HALF, z + fz() * HALF), gR: ground(x - fx() * HALF, z - fz() * HALF), hitAgo: simT - hitAt, wet: wetCount(x, z), near: (() => { const o: number[][] = []; solids.near(x, z, 1.5, (k, d, i) => o.push(k ? d.slice(i, i + 4) : d.slice(i, i + 3))); return o; })(), free: solids.free(x, z, T.riderR) }; },
    /** test hook: put the rider exactly here, no search for a better spot */
    force(px: number, pz: number, heading: number, speed = 0) { resetId++; waitingForTravel=false; cancelRecovery(ctx); settle=undefined; place(px, pz, heading); v = vWas = speed; gear = 2; if (speed > 1.2) for (gear = 2; gear < 9 && (speed / DEV[gear - 1]) * 60 > 85;) gear++; yaw = pit = 0; P.pos.set(px, cur.y, pz); P.heading = heading; },
    update(dt: number) {
      streets.build();
      ctl = input.poll(v); if (ctx.paused || waitingForTravel) return;
      if (recovering(ctx)) {
        v=cur.speed=prv.speed=0;
        advanceRecovery(ctx);
        // Do not apply a whole frame of held controls to the instant of
        // arrival just because the street search took more than one frame.
        return;
      }
      if (settle && Math.hypot(x-settle.x,z-settle.z)>4) settle=undefined;
      if (settle && tilesDone(ctx,x,z)) {
        settle=undefined;
        if (!bikeSpot(x,z,P.pos.y)) toStreet('settle');
      }
      acc += dt; let n = 0; while (acc >= T.step && n < 8) { if (recovering(ctx)) { acc=0; return; } step(T.step, ctl); acc -= T.step; n++; } if (n === 8) acc = 0;
      alpha = acc / T.step; for (const k of KEYS) out[k] = prv[k] + (cur[k] - prv[k]) * alpha;
      // publish the interpolated state
      P.pos.set(out.x, out.y, out.z); P.heading = out.h; P.speed = out.speed; P.steer = out.steer; P.lean = out.lean; P.pitch = out.pitch; P.cadence = ride.rpm; P.surface = ctx.surfaceAt(x, z);
      // the tail steps out about the front wheel, which stays on its line
      { const a = out.h + out.tail; rig.root.position.set(out.x + (Math.sin(out.h) - Math.sin(a)) * HALF, out.y, out.z - (Math.cos(out.h) - Math.cos(a)) * HALF); rig.root.rotation.set(0, -a, 0); } rig.body.rotation.set(out.pitch, 0, -out.lean + out.rock);
      pose.steer = out.steer - out.tail * 1.1; pose.wheelR = out.wheelR; pose.air = out.air; pose.walk = v < -0.05 ? out.walk : 0; pose.corner = corner ? Math.sign(out.lean) : 0; pose.first = view === 'first'; pose.lean = out.lean; pose.crank = -out.crank; /* the pedal at the top moves forward */ pose.wheel = out.wheel; pose.effort = out.effort * (v > -0.1 ? 1 : 0); pose.brake = out.grab; pose.sprint = out.stand; pose.surge = out.surge; pose.bob = out.bob; pose.lurch = out.lurch; pose.lurchS = out.lurchS; pose.rock = out.rock; pose.footDown = out.fd; pose.look = out.look; pose.t = ctx.time; pose.vib = out.vib; pose.speed = out.speed; pose.wet = ctx.env.wet;
      rig.pose(pose, ctx.env.night);
      camera(dt, out, ctl);
      ride.speed = Math.abs(v); ride.surface = P.surface; ride.rough = rough; ride.gear = gear; ride.lean = out.lean; ride.footDown = fd; ride.wet = ctx.env.wet; ride.steer = out.steer; ctx.emit('ride', ride);
    },
    dispose() { space.dispose(); resetId++; cancelRecovery(ctx); rig.dispose(); marks.dispose(); ctx.scene.remove(rig.root); },
  };
  return self as unknown as System & { view: 'chase' | 'first'; reset(x: number, z: number, heading: number): void; readonly gear: number; readonly rig: ReturnType<typeof buildRig> };
}
