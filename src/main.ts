import { params as q, checkPosition, isQuality, resumeURL } from './core/params';
import { separateLandmarks } from './landmarks_hero/fallback';
import { settings, touch } from './ui/store';
import { ridePlacement } from './core/ride_place';
import { assetFetch, retryImages } from './core/deadline';
import { latest } from './core/latest';
import { placementLandmarks } from './systems/landmarks_hero';
import { safePlaceAsync } from './core/place';
import { loadGraph } from './ui/geo';
import * as THREE from 'three';
import { createWarm } from './core/warm';
import { phone } from './core/device';
import { createIdleCap } from './core/idle_cap';
import { OPENING } from './core/opening_files';
import { createFirstHint } from './ui/first_hint'; import { createInput } from './core/input'; import { createSolids } from './core/solids'; import { World, loadHeights, loadIndex, startPlace } from './core/world';
import type { Ctx, Quality, System } from './core/types';
import { createGround, rampLevel } from './systems/ground'; import { createBuildings } from './systems/buildings'; import { createTrees } from './systems/trees'; import { createSky } from './systems/sky'; import { createFar } from './systems/far'; import { createBike } from './systems/bike'; import { createHud } from './systems/hud'; import { createLayers } from './layers'; import { createPost } from './systems/post';
import { createLandmarksCore } from './systems/landmarks_core'; import { createLandmarksVenues } from './systems/landmarks_venues'; import { createProps } from './systems/props'; import { createBikeInfra } from './systems/bikeinfra'; import { createStructures } from './systems/structures'; import { createTraffic } from './systems/traffic'; import { createPeople } from './systems/people'; import { createFlora } from './systems/flora'; import { createAudio } from './systems/audio';
// Several systems ask for the same static file at the same moment (graph.cut five times, each texture three times): share one request.
// Keep the graph through sequential system initialisation even on slow links.
let starting = true; const early = new Set<string>();
const releaseOpening: (() => void)[] = [], ahead = new WeakSet<Promise<Response>>(); let asking = false;
const endOpening = () => { starting = false; releaseOpening.splice(0).forEach(clear=>clear()); };
retryImages(THREE.ImageLoader);
{ const f0 = assetFetch(window.fetch.bind(window)), memo = new Map<string, Promise<Response>>(), same = /\/(data|tex|models|landmarks)\/(?!t\/)[^?#]+\.(cut|json|webp|jpg|png|bin)$/;
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => { const u = typeof input === 'string' ? input : input instanceof URL ? input.href : '';
    if (!u || init || !same.test(u.split('?')[0])) return f0(input, init);
    const key = new URL(u, document.baseURI).href; let p = memo.get(key); const joined = !!p && ahead.has(p) && !asking; if (!p) { p = f0(u); memo.set(key, p); if (asking) ahead.add(p);
      const clear = () => { if (memo.get(key) === p) memo.delete(key); };
      if (starting && (early.has(key) || /\/(graph\.cut|venues\.json|core_outlines\.json)$/.test(u))) releaseOpening.push(clear);
      else setTimeout(clear, 3000);
      p.then(r => { if (!r.ok) clear(); }, clear); } 
    if (joined) return p.then((r) => (r.ok ? r.clone() : (window as any).__boot?.error ? r : window.fetch(u)), (e) => { if ((window as any).__boot?.error) throw e; return window.fetch(u); }); // it joined a request made ahead, which has used up its tries: this system gets its own
    return p.then((r) => (r.ok ? r.clone() : r)); }) as typeof fetch; }
// A phone asks for the files of the whole start ahead, in the order of need (src/core/opening_files.ts). Few at a time: on a slow line all at once would hold back the first ones. A system that needs a file now does not wait for this queue.
if (phone && !new URLSearchParams(location.search).has('noearly')) {
  const names = OPENING.map((n) => new URL(n, document.baseURI).href); for (const u of names) early.add(u);
  const next = (): void => { const u = names.shift(); if (!u || !starting) return; asking = true; const p = fetch(u); asking = false; void p.catch(() => {}).then(next); };
  for (let i = 0; i < 10; i++) next();
}
const canvas = document.getElementById('view') as HTMLCanvasElement;
const boot = (window as any).__boot as {
  initializing: boolean; loaded?: boolean; error: string | null;
  fail(message: string, resume?: URL): void; ready(): void;
};
boot.initializing = true;
let resume: () => URL | undefined;
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  // Geometry and textures intentionally release their CPU copies. Never draw with a restored, empty context.
  boot.fail('The graphics stopped working. Reload to continue your ride.', resume?.());
});
// A phone carries no 'ultra': its 3072 px shadow map and full-size ambient occlusion alone are over what its memory holds. A saved or linked 'ultra' becomes 'high'.
const onPhone = (v: Quality): Quality => (phone && v === 'ultra' ? 'high' : v);
const savedQ = isQuality(settings.quality) ? onPhone(settings.quality) : 'auto';
const sessLevel = (() => {
  try { const v = sessionStorage.getItem('cuRide.auto'); return v && /^([MB]|[0-3])$/.test(v) ? v : null; }
  catch { return null; }
})();
const auto = !q.has('q') && savedQ === 'auto';
// Automatic quality starts at 'high' on a computer. A phone starts at 'medium' (own phone steps in post.ts) and its last step down is 'low', which starts with the next page load.
const quality = onPhone((q.get('q') ?? (auto ? (phone ? (sessLevel === 'M' ? 'low' : 'medium') : sessLevel === 'M' ? 'medium' : 'high') : savedQ)) as Quality);
// No WebGL 2 (an old browser, hardware acceleration switched off, a blocked driver): say so in words, not 'something went wrong'. three throws when the context cannot be made.
let renderer!: THREE.WebGLRenderer;
try { renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false, stencil: false, depth: false }); }
catch (e) { boot.fail('This browser cannot draw the ride: it needs WebGL 2. Try a current Chrome, Edge, Firefox or Safari, and switch hardware acceleration on in its settings.'); throw e; }
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .25, 14000); const [index, heights] = await Promise.all([loadIndex(), loadHeights()]).catch(error => {
  endOpening(); boot.fail('The map could not load. Check your connection and try again.');
  throw error;
});
// Apply the actual half-open map bounds before any placement or tile loop.
checkPosition(q, index);
const cost: Record<string, number> = {}, evs = new Map<string, ((d: any) => void)[]>(), solids = createSolids(), low = new Set(index.low);
const ctx: Ctx = { scene, camera, renderer, index, heights, quality, radius: +(q.get('r') ?? (phone ? { low: 1, medium: 1, high: 2, ultra: 2 } : { low: 1, medium: 2, high: 2, ultra: 3 })[quality]), time: 0, tiles: new Map(), solids, env: { hour: +(q.get('h') ?? 16.2), sunDir: new THREE.Vector3(0, 1, 0), night: 0, sunColor: new THREE.Color(1, 1, 1), wet: 0 },
  player: { pos: new THREE.Vector3(), heading: 0, speed: 0, steer: 0, lean: 0, pitch: 0, cadence: 0, surface: 0 }, uniforms: { uTime: { value: 0 }, uNight: { value: 0 }, uWind: { value: .5 } },
  surfaceAt(x, z) { const T = index.tile, a = Math.floor(x / T), b = Math.floor(z / T), t = ctx.tiles.get(a + '_' + b); return t ? t.sf[Math.floor(z - b * T) * T + Math.floor(x - a * T)] : 7; },
  groundAt(x, z) { const s = ctx.surfaceAt(x, z), r = s === 11 ? NaN : rampLevel(x, z); /* on a lowered kerb: the drawn ramp */ return heights.at(x, z) + (r === r ? r : low.has(s) ? 0 : index.kerb) - (s === 11 ? .6 : 0); }, hidden: new Set(), paused: false, render() { renderer.render(scene, camera); }, resize(w, h) { renderer.setSize(w, h, false); },
  emit(e, d) { evs.get(e)?.forEach((f) => f(d)); }, on(e, f) { evs.set(e, [...(evs.get(e) ?? []), f]); } };
ctx.on('missingStreet', () => { if (!boot.loaded) boot.fail('Some nearby streets could not load. Check your connection and try again.'); });
const input = createInput(canvas, (c) => { if (c === 'KeyC') { settings.camera = bike.view = bike.view === 'chase' ? 'first' : 'chase'; touch(); } if (c === 'KeyT') ctx.env.hour = (ctx.env.hour + 1) % 24; ctx.emit('key', c); }, () => ctx.inputScreen?.() ?? 'ride');
const bike = createBike(ctx, input), sky = createSky(ctx); createFirstHint(ctx, input, q);
// start: Green St at Wright, looking south to Alma Mater and Altgeld; override with ?x=&z=&a=(deg)
ctx.player.pos.set(+(q.get('x') ?? -17.1), 0, +(q.get('z') ?? -31.9)); ctx.player.heading = (+(q.get('a') ?? 134) * Math.PI) / 180; bike.view = q.has('v') ? (q.get('v') === 'first' ? 'first' : 'chase') : settings.camera;
// ?off=trees,people or ?only=ground,sky isolates systems for profiling
const off = new Set((q.get('off') ?? '').split(',')), only = q.get('only')?.split(',');
/** Optional systems can drop out. Missing streets, buildings or controls require a retry. */
function make(n: string, f: () => System): System { try { return f(); } catch (e: any) { if (['createGround', 'createBuildings', 'createHud'].includes(n)) throw e; console.error(`[${n}]`, e?.stack ?? e); return { name: n }; } }
const systems: System[] = [make('createPost', () => createPost(ctx)), sky, make('createLandmarksCore', () => createLandmarksCore(ctx)), make('createLandmarksVenues', () => createLandmarksVenues(ctx)), make('createGround', () => createGround(ctx)), make('createBuildings', () => separateLandmarks(createBuildings(ctx))), make('createStructures', () => createStructures(ctx)), make('createBikeInfra', () => createBikeInfra(ctx)), make('createProps', () => createProps(ctx)), make('createTrees', () => createTrees(ctx)), make('createFlora', () => createFlora(ctx)), make('createFar', () => createFar(ctx, heights)), make('createTraffic', () => createTraffic(ctx)), make('createPeople', () => createPeople(ctx)), bike, make('createAudio', () => createAudio(ctx)), make('createHud', () => createHud(ctx)), make('createLayers', () => createLayers(ctx))]
  .filter((s) => ['post', 'bike'].includes(s.name) || (!off.has(s.name) && (!only || only.includes(s.name)))).map(guard);
// Optional failures disable their hook. A city without streets or controls needs a retry.
function guard(s: System): System {
  const o: any = { name: s.name };
  // One bad frame must not freeze the traffic for the whole ride: update rests 2 s and tries again, and stays off after the fifth error.
  let faults = 0, restUntil = 0;
  const required = ['ground', 'buildings', 'hud', 'bike'].includes(s.name);
  for (const k of ['init', 'onTile', 'offTile', 'update', 'dispose'] as const) {
    const f = s[k] as any;
    if (!f) continue;
    const cleanup = k === 'offTile' || k === 'dispose';
    const fail = (e: unknown) => {
      if (required && !cleanup) boot.fail('Part of the city could not load. Please try again.', boot.loaded ? resume?.() : undefined);
      if (!o.bad) console.error(`[${s.name}.${k}]`, e);
      if (k === 'init') o.bad = true;
      else if (k === 'update') { restUntil = performance.now() + 2000; if (++faults >= 5 || required) o.bad = true; }
    };
    o[k] = (a: unknown) => {
      if (o.bad && !cleanup) return;
      const t = performance.now();
      if (k === 'update' && t < restUntil) return;
      try {
        const r = f.call(s, a);
        cost[s.name] = (cost[s.name] ?? 0) * .97 + (performance.now() - t) * .03;
        return r?.catch ? r.catch(fail) : r;
      } catch (e) { fail(e); }
    };
  }
  return o;
}
if (!off.has('landmarks_hero') && (!only || only.includes('landmarks_hero'))) { const { createLandmarksHero } = await import('./systems/landmarks_hero'); systems.splice(2, 0, guard(make('createLandmarksHero', () => createLandmarksHero(ctx, systems.find(s => s.name === 'buildings'))))); } // hero landmarks: before the old landmark systems so isHero() is ready for them
const world = new World(ctx, systems);
const openingData = async (path: string) => fetch(new URL(path,document.baseURI))
  .then(r => r.ok ? r.json() : undefined).catch(() => ({}));
const outlines = Promise.all([openingData('landmarks/core_outlines.json'), openingData('data/venues.json')]);
(ctx as any).auto = auto ? { level: sessLevel === null ? -1 : sessLevel === 'M' ? 99 : sessLevel === 'B' || (!phone && sessLevel === '2') ? 98 /* Balanced, whatever its number is on this display; '2' is how a computer kept it before 'B' */ : +sessLevel, label: '' } : null;
let screenRatio = 0;
const size = () => { if (boot.error) return; screenRatio = devicePixelRatio; const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight); renderer.setPixelRatio(Math.min(3, Math.max(0, +(q.get('dpr') ?? 0) || 0)) || Math.min(devicePixelRatio, quality === 'ultra' ? 2 : quality === 'high' || (phone && quality === 'medium') ? 1.5 : 1)); ctx.resize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }; addEventListener('resize', size);
performance.mark('cu init'); for (const s of systems) { if (boot.error) break; await s.init?.(); performance.mark('cu ' + s.name); } // marks: tools/start_probe.mjs
if (!systems.some(s => s.name === 'hud')) { document.getElementById('boot')!.classList.add('hidden'); boot.ready(); }
const [core, venueData] = await outlines;
const checkLate = ridePlacement(ctx,bike.reset,placementLandmarks(ctx),core ?? {},venueData?.venues ?? {});
const jumps = latest();
// Explicit raw test positions bypass snapping. Graphics recovery also carries y
// and must validate the saved point before the first simulated step.
if (!boot.error && (!q.has('raw') || q.has('y'))) {
  await loadGraph().catch(e => console.warn('[start] no street graph',e));
  const p = ctx.player.pos;
  const s = await startPlace(p.x,p.z,q.has('x') && !q.has('a') ? undefined : ctx.player.heading,
    q.has('y') ? {y:Number(q.get('y'))} : undefined).catch(() => null);
  if (!s || !ctx.placeBike!(s)) boot.fail('No clear starting point could be checked. Please try again.');
}
// ?wet=0..1 sets the wetness for a test link after the HUD has read the saved weather (the HUD only writes env.wet while it eases towards its setting)
if (q.has('wet')) ctx.env.wet = Math.max(0, Math.min(1, +(q.get('wet') ?? 0) || 0));
endOpening();
resume = () => resumeURL({ pos: ctx.confirmed ?? ctx.player.pos, heading: ctx.player.heading }, ctx.env.hour);
size();
const warm = createWarm(ctx, () => (ctx as any).sceneTarget?.() ?? null);
// Direct links, graphics recovery and HUD-free rides skip the button. All listeners are now installed.
if (!boot.error && !ctx.awaitingStart) ctx.emit('start', {});
/* the start button waits for the first tiles and the landmarks beside the rider to be on the GPU (at most 4 s) and for the automatic level (at most 2.5 s; on a phone it goes on behind the title) */ { let t0 = 0; world.hold = () => { if (!ctx.awaitingStart) return false; const now = performance.now(), dt = now - (t0 ||= now); return ((!warm.idle || !!ctx.heroPending) && dt < 4000) || (!phone && !!(ctx as any).levelOpen && dt < 2500); }; }
let last = performance.now(); const stats = { ms: 0, frames: 0, calls: 0, tris: 0 };
const idle = createIdleCap(ctx, world);
const frame = (now: number) => {
  if (screenRatio !== devicePixelRatio) size();
  const dt = Math.min(.05, (now - last) / 1000); stats.ms = stats.ms * .95 + (now - last) * .05; last = now; ctx.time += dt; ctx.uniforms.uTime.value = ctx.time; world.update(ctx.awaitingStart && world.ready < 9 ? 30 : 4);
  checkLate();
  for (const s of systems) s.update?.(dt); if (boot.error) return;
  if (idle.skip(now)) return; // phone only: the systems ran, the picture is not redrawn (src/core/idle_cap.ts)
  renderer.info.reset(); warm.before(!!ctx.awaitingStart); try { ctx.render(dt); } finally { warm.after(); } stats.calls = renderer.info.render.calls; stats.tris = renderer.info.render.triangles; stats.frames++;
};
const draw = (now: number) => {
  if (boot.error) return;
  try { frame(now); requestAnimationFrame(draw); }
  catch (e) { console.error(e); boot.fail('The ride stopped. Reload to continue.', resume?.()); }
};
requestAnimationFrame(draw);
/** Test and tooling handle. */
Object.assign(window, { CU: { ctx, world, warm, bike, input, stats, camera, systems, cost, goto: async (x: number, z: number, deg?: number) => { const current = jumps.begin(), h = deg == null ? undefined : (deg * Math.PI) / 180, s = await safePlaceAsync(x, z, h).catch(() => null); if (current() && s) ctx.placeBike!(s); }, robot: async (o: any) => (await import('./robot')).robot(ctx, input.drive, bike.reset, o), get ready() { return world.pending === 0 && world.ready > 0 && stats.frames > 3 && (!ctx.heroPending || ctx.time > 15); } } });
