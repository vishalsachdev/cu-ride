import type { Ctx } from './core/types';
import type { SolidsEx } from './core/solids';

/**
 * Measurements for "how riding feels at obstacles, and how alive the streets are" (tools/alive.mjs, through CU.robot({cmd:'alive:...'})).
 * wall: ride at real building walls at 20, 45 and 90 degrees and pivot beside them (synchronous 60 Hz stepping of bike.update).
 * people / traffic: watch the live world in real time.
 */
const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : -1);
const f2 = (v: number) => +v.toFixed(2);

async function settle(CU: any, x: number, z: number, h: number) {
  CU.bike.force(x, z, h); CU.input.drive({ throttle: 0, brake: 0, steer: 0 });
  for (let i = 0; i < 100; i++) { await wait(0.3); if (i > 3 && CU.world.pending === 0) break; }
  CU.bike.force(x, z, h);
}

/** long straight walls with 14 m of clear, dry approach in front of them */
function findWalls(ctx: Ctx, x: number, z: number, max: number) {
  const S = ctx.solids as SolidsEx, seen = new Set<string>(), out: { mx: number; mz: number; tx: number; tz: number; nx: number; nz: number; L: number; d: number }[] = [];
  S.near(x, z, 90, (k, d, i) => {
    if (!k) return; const ax = d[i], az = d[i + 1], bx = d[i + 2], bz = d[i + 3], L = Math.hypot(bx - ax, bz - az); if (L < 10) return; const key = ax + ',' + az + ',' + bx + ',' + bz; if (seen.has(key)) return; seen.add(key);
    const tx = (bx - ax) / L, tz = (bz - az) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    for (const s of [1, -1]) { const nx = -tz * s, nz = tx * s; let ok = true; for (let q = 1; q <= 14 && ok; q += 1) for (const o of [-4, -2, 0, 2, 4]) { const px = mx + nx * q + tx * o, pz = mz + nz * q + tz * o; if (!S.free(px, pz, 0.4) || ctx.surfaceAt(px, pz) === 11) { ok = false; break; } } if (ok && S.free(mx + nx * 0.6, mz + nz * 0.6, 0.4)) out.push({ mx, mz, tx, tz, nx, nz, L, d: Math.hypot(mx - x, mz - z) }); }
  });
  const pick: typeof out = []; for (const w of out.sort((a, b) => a.d - b.d)) if (pick.every((q) => Math.hypot(q.mx - w.mx, q.mz - w.mz) > 6)) { pick.push(w); if (pick.length >= max) break; }
  return pick;
}

async function wall(ctx: Ctx, CU: any, o: any) {
  await settle(CU, o.x, o.z, 0);
  const S = ctx.solids as SolidsEx, P = ctx.player, cam = CU.camera.position, walls = findWalls(ctx, o.x, o.z, o.walls ?? 8), DT = 1 / 60;
  const stopS: number[] = [], kept20: number[] = [], kept45: number[] = [], decel: number[] = [];
  let camStep = 0, camMin = 99, camIn = 0, hidden = 0, crossed = 0, pivotCrossed = 0, away = 0, awayN = 0, trapped = 0, bumps = 0, contacts = 0, frames = 0;
  ctx.on('bump', () => bumps++);
  let prev: number[] | null = null, phase = '', lx = 0, lz = 0, recovers = 0; const worst: any = {};
  ctx.on('recover', () => { recovers++; prev = null; });
  const tick = (c: any) => {
    CU.input.drive({ throttle: 0, brake: 0, steer: 0, sprint: false, ...c }); CU.bike.update(DT);
    const rel = [cam.x - P.pos.x, cam.y - P.pos.y, cam.z - P.pos.z]; if (prev) { const st = Math.hypot(rel[0] - prev[0], rel[1] - prev[1], rel[2] - prev[2]); if (st > camStep) { camStep = st; worst.step = [phase, f2(P.pos.x), f2(P.pos.z), f2(P.heading), prev.map(f2), rel.map(f2)]; } } prev = rel; if (Math.hypot(rel[0], cam.y - P.pos.y - 1.3, rel[2]) < camMin) worst.min = [phase, f2(P.pos.x), f2(P.pos.z), f2(P.heading), rel.map(f2), CU.bike.debug().near.slice(0, 5)];
    const d3 = Math.hypot(rel[0], cam.y - P.pos.y - 1.3, rel[2]); camMin = Math.min(camMin, d3); if (!S.free(cam.x, cam.z, 0.12) && rel[1] < 5) camIn++; if (d3 < 1.5) hidden++; frames++;
  };
  const camStep0 = () => {};
  for (const w of walls) {
    const side = (x: number, z: number) => (x - w.mx) * w.nx + (z - w.mz) * w.nz, along = (x: number, z: number) => Math.abs((x - w.mx) * w.tx + (z - w.mz) * w.tz);
    for (const ang of [20, 45, 90]) {
      const a = (ang * Math.PI) / 180, dx = w.tx * Math.cos(a) - w.nx * Math.sin(a), dz = w.tz * Math.cos(a) - w.nz * Math.sin(a), run = ang === 90 ? 12 : Math.min(12 / Math.sin(a), 16);
      const sx = w.mx - dx * run, sz = w.mz - dz * run; if (!S.free(sx, sz, 0.6) || S.sweep(sx, sz, w.mx + w.nx * 0.8, w.mz + w.nz * 0.8, 0.35) < 1) continue;
      phase = 'ride ' + ang; CU.bike.force(sx, sz, Math.atan2(dx, -dz)); prev = null; for (let i = 0; i < 20; i++) tick({}); prev = null; camStep0();
      const sp: number[] = [], sd: number[] = []; let hit = -1;
      for (let i = 0; i < 420; i++) { tick({ throttle: 1 }); sp.push(Math.abs(P.speed)); sd.push(side(P.pos.x, P.pos.z)); if (hit < 0 && sd[i] < (ang === 90 ? 0.95 : 0.75) && along(P.pos.x, P.pos.z) < w.L / 2 + 1) hit = i; if (sd[i] < -0.1 && along(P.pos.x, P.pos.z) < w.L / 2 - 0.5) { crossed++; break; } if (hit >= 0 && i > hit + 150) break; }
      if (hit < 0) continue; contacts++;
      // speed on arrival = the best speed in the second before touching
      const v0 = Math.max(...sp.slice(Math.max(0, hit - 60), hit + 1)); if (v0 < 2) continue;
      for (let i = 1; i < sp.length; i++) if (i > hit - 60) decel.push((sp[i - 1] - sp[i]) / DT);
      if (ang === 90) { let i1 = -1; for (let i = Math.max(1, hit - 60); i < sp.length; i++) if (sp[i] < v0 * 0.2) { i1 = i; break; } if (i1 >= 0) { let i0 = i1; while (i0 > 0 && sp[i0] < v0 * 0.9) i0--; stopS.push((i1 - i0) * DT); } }
      else (ang === 20 ? kept20 : kept45).push(Math.min(1, sp[Math.min(sp.length - 1, hit + 45)] / v0));
      // back away: hold the brake (reverse) then steer off and pedal
      phase = 'away ' + ang; let far = 0; const at = [P.pos.x, P.pos.z]; for (let i = 0; i < 240; i++) { tick(i < 100 ? { brake: 1, steer: 0.8 } : { throttle: i < 190 ? 1 : 0, steer: i < 190 ? -0.8 : 0 }); far = Math.max(far, Math.hypot(P.pos.x - at[0], P.pos.z - at[1])); } awayN++; if (far > 2) away++; else {
        // the other way round, from the same spot: only a rider whom neither turn frees is trapped
        CU.bike.force(at[0], at[1], Math.atan2(dx, -dz)); prev = null; let far2 = 0; for (let i = 0; i < 240; i++) { tick(i < 100 ? { brake: 1, steer: -0.8 } : { throttle: i < 190 ? 1 : 0, steer: i < 190 ? 0.8 : 0 }); far2 = Math.max(far2, Math.hypot(P.pos.x - at[0], P.pos.z - at[1])); } prev = null;
        if (far2 <= 2) { trapped++; worst.stuck = [ang, f2(at[0]), f2(at[1]), f2(far), f2(far2)]; } }
    }
    // pivot on the spot with the handlebars turned into the wall, both ways: the rider must stay on this side of it
    for (const s of [1, -1]) {
      const px = w.mx + w.nx * 0.32, pz = w.mz + w.nz * 0.32; phase = 'pivot'; CU.bike.force(px, pz, Math.atan2(w.tx, -w.tz)); prev = null;
      let bad = false; for (let i = 0; i < 240; i++) { tick({ steer: s }); if (side(P.pos.x, P.pos.z) < 0 && along(P.pos.x, P.pos.z) < w.L / 2 - 0.5) bad = true; } if (bad) pivotCrossed++; prev = null;
    }
  }
  CU.input.drive(null);
  return { walls: walls.length, contacts, headOnStopS: f2(med(stopS)), kept20: f2(med(kept20)), kept45: f2(med(kept45)), peakDecel: f2(Math.max(0, ...decel)), bumps, camMaxStepM: f2(camStep), camMinM: f2(camMin), camInWallFrames: camIn, camTooCloseFrames: hidden, frames, rodeThroughWall: crossed, pivotThroughWall: pivotCrossed, trapped, gotAway: `${away}/${awayN}`, recovers, worst: o.debug ? worst : undefined };
}

/** Where does the bike put you when asked for a point beside a wall (a reset, a recovery, a place picked on the map)? Indoors or through the wall are traps. */
async function spots(ctx: Ctx, CU: any, o: any) {
  await settle(CU, o.x, o.z, 0);
  const S = ctx.solids as SolidsEx, T = ctx.index.tile, P = ctx.player;
  const rings: number[][] = []; for (const t of ctx.tiles.values()) for (const b of t.meta.b) if (!ctx.hidden.has(b.i)) rings.push(b.p.map((v: number, k: number) => v / 100 + (k % 2 ? t.oz : t.ox)));
  const inside = (x: number, z: number) => rings.some((p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; });
  let n = 0, indoors = 0, across = 0;
  for (const p of rings) for (let i = 0; i < p.length && n < 500; i += 2) {
    const j = (i + 2) % p.length, ex = p[j] - p[i], ez = p[j + 1] - p[i + 1], L = Math.hypot(ex, ez); if (L < 2) continue;
    for (const s of [0.5, -0.5]) { const x = (p[i] + p[j]) / 2 - (ez / L) * s, z = (p[i + 1] + p[j + 1]) / 2 + (ex / L) * s; if (inside(x, z) || Math.hypot(x - o.x, z - o.z) > 120 || !S.free(x, z, 0.15)) continue;
      CU.bike.reset(x, z, 0, true); n++; const rx = P.pos.x, rz = P.pos.z; if (inside(rx, rz)) indoors++; else if (S.sweep(x, z, rx, rz, 0.15, 0.45) < 1) across++; }
  }
  return { asked: n, putIndoors: indoors, putThroughAWall: across };
}

/** Outfit as an observer reads it: body, outer layer (or top), trousers. */
const outfit = (l: any) => `${l.arch}:${[...l.c.slice(8, 11)].join()}:${[...l.c.slice(4, 7)].join()}`;
const PLAYER_BAG = [216, 160, 28];

async function people(ctx: Ctx, CU: any, o: any) {
  if (o.hour !== undefined) ctx.env.hour = o.hour;
  await settle(CU, o.x, o.z, o.h ?? 0); await wait(o.warm ?? 8);
  const P = ctx.player, cam = CU.camera, W = window as any;
  let samples = 0, nearCam = 0, fills = 0, nearRider = 99, dupWorst = 0, yellow = 0, within60 = 0, inViewN = 0, k = 0;
  const t0 = performance.now(), secs = o.seconds ?? 20;
  await new Promise<void>((done) => {
    const f = () => {
      const t = (performance.now() - t0) / 1000;
      CU.input.drive({ throttle: o.ride && t % 8 < 4 && Math.abs(P.speed) < 2.5 ? 0.6 : 0, brake: o.ride && t % 8 >= 5 ? 0.6 : 0, steer: 0 });
      const ags = W.__people.ags.filter((a: any) => a.on), fwd = { x: -cam.matrixWorld.elements[8], z: -cam.matrixWorld.elements[10] }; samples++;
      let nc = false, fl = false; for (const a of ags) { const dx = a.x - cam.position.x, dz = a.z - cam.position.z, d = Math.hypot(dx, dz), front = (dx * fwd.x + dz * fwd.z) / (d * Math.hypot(fwd.x, fwd.z) || 1); if (a.drawn === 0) continue; if (d < 1.2) nc = true; if (d < 2 && front > 0.6) fl = true; nearRider = Math.min(nearRider, Math.hypot(a.x - P.pos.x, a.z - P.pos.z)); }
      if (nc) nearCam++; if (fl) fills++;
      if (++k % 30 === 1) {
        const view = ags.map((a: any) => { const dx = a.x - cam.position.x, dz = a.z - cam.position.z, d = Math.hypot(dx, dz); return { a, d, front: (dx * fwd.x + dz * fwd.z) / (d || 1) }; }).filter((q: any) => q.front > 0.5 && q.d < 80).sort((p: any, q: any) => p.d - q.d).slice(0, 20);
        const n = new Map<string, number>(); for (const q of view) n.set(outfit(q.a.look), (n.get(outfit(q.a.look)) ?? 0) + 1);
        dupWorst = Math.max(dupWorst, ...n.values(), 0); inViewN = Math.max(inViewN, view.length);
        for (const a of ags) if (a.look.flags & 8 /* ACC.pack */ && Math.hypot(a.look.c[12] - PLAYER_BAG[0], a.look.c[13] - PLAYER_BAG[1], a.look.c[14] - PLAYER_BAG[2]) < 75) yellow++;
        within60 += ags.filter((a: any) => Math.hypot(a.x - P.pos.x, a.z - P.pos.z) < 60).length;
      }
      if (t < secs) requestAnimationFrame(f); else done();
    };
    requestAnimationFrame(f);
  });
  CU.input.drive(null);
  // planted cases (the natural run rarely produces them in 20 s): a person put right in front of the camera, and walkers heading straight at a stopped rider
  let inFace = 0, plants = 0, walkedInto = 0, walkers = 0;
  for (let i = 0; i < 6; i++) {
    const a = W.__people.ags.filter((q: any) => q.on && q.e >= 0 && q.pose <= 1)[i * 3]; if (!a) continue;
    const fx = -cam.matrixWorld.elements[8], fz = -cam.matrixWorld.elements[10], l = Math.hypot(fx, fz) || 1;
    a.frozen = true; a.e = -1; a.lead = -1; a.x = cam.position.x + (fx / l) * 0.7 + 0.1; a.z = cam.position.z + (fz / l) * 0.7; await wait(1.3); plants++;
    if (a.on && a.drawn !== 0 && Math.hypot(a.x - cam.position.x, a.z - cam.position.z) < 1.2) inFace++; a.on = false;
  }
  for (let i = 0; i < 40 && walkers < 5; i++) {
    const a = W.__people.ags.filter((q: any) => q.on && q.e >= 0 && q.pose === 0 && q.lead < 0 && q.v > 0.8)[i]; if (!a) break;
    const sx = a.x + a.fx * 3.5, sz = a.z + a.fz * 3.5; if (!(ctx.solids as SolidsEx).free(sx, sz, 0.8) || W.__people.blocked(sx, sz) !== 0) continue;
    CU.bike.force(sx, sz, Math.atan2(-a.fx, a.fz)); walkers++; let min = 99; for (let k = 0; k < 40; k++) { await wait(0.1); if (!a.on) break; min = Math.min(min, Math.hypot(a.x - P.pos.x, a.z - P.pos.z)); } if (min < 0.75) walkedInto++;
  }
  return { plantedStillInFace: `${inFace}/${plants}`, walkedIntoRider: `${walkedInto}/${walkers}`, samples, personNearCamPct: f2((100 * nearCam) / samples), personFillsViewPct: f2((100 * fills) / samples), nearestToRiderM: f2(nearRider), maxSameOutfitIn20: dupWorst, inView: inViewN, playerColourBagSamples: yellow, peopleWithin60: Math.round(within60 / Math.ceil(samples / 30)) };
}

async function traffic(ctx: Ctx, CU: any, o: any) {
  ctx.env.hour = o.hour ?? 12; await settle(CU, o.x, o.z, o.h ?? Math.PI / 2); await wait(o.warm ?? 20);
  const T = (window as any).__traffic, P = ctx.player, seen: number[] = [], n: number[] = [], cyc: number[] = [], stuck: number[] = [], sp: number[] = []; let bus = 0, gapMin = 99;
  for (let i = 0; i < (o.seconds ?? 15); i++) {
    const vs = T.vehicles(), near = vs.filter((v: any) => Math.hypot(v.x - P.pos.x, v.z - P.pos.z) < 150), mv = near.filter((v: any) => v.v > 0.5);
    n.push(mv.length); { const c = CU.camera, fx = -c.matrixWorld.elements[8], fz = -c.matrixWorld.elements[10], l = Math.hypot(fx, fz) || 1; seen.push(mv.filter((v: any) => { const dx = v.x - c.position.x, dz = v.z - c.position.z; return (dx * fx + dz * fz) / (l * (Math.hypot(dx, dz) || 1)) > 0.75; }).length); }
    stuck.push(near.filter((v: any) => v.stuck > 8).length); mv.forEach((v: any) => sp.push(v.v)); bus = Math.max(bus, near.filter((v: any) => v.t.bus).length); cyc.push(T.cyclists.filter((c: any) => Math.hypot(c.x - P.pos.x, c.z - P.pos.z) < 150).length);
    for (let a = 0; a < near.length; a++) for (let b = a + 1; b < near.length; b++) gapMin = Math.min(gapMin, Math.hypot(near[a].x - near[b].x, near[a].z - near[b].z));
    await wait(1);
  }
  const mean = (a: number[]) => f2(a.reduce((s, v) => s + v, 0) / (a.length || 1));
  return { movingWithin150: mean(n), min: Math.min(...n), movingInView: mean(seen), stuckWithin150: mean(stuck), medianSpeed: f2(med(sp)), busesSeen: bus, cyclists: mean(cyc), closestPairM: f2(gapMin), live: T.live, target: T.target };
}

export function alive(ctx: Ctx, CU: any, what: string, o: any) { return what === 'wall' ? wall(ctx, CU, o) : what === 'spots' ? spots(ctx, CU, o) : what === 'people' ? people(ctx, CU, o) : traffic(ctx, CU, o); }
