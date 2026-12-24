import * as THREE from 'three';
import type { Ctx } from './types';
import { phone } from './device';
/**
 * No first sight of anything may cost a frame. Two steps for every object that enters the scene, behind the title and later while riding:
 *  1. compile: its shader program (and the one of its shadow) is requested in the background, with the scene's own render target set. The target decides the output colour space, which is part of
 *     the program key: without it three builds a second set for the canvas that is never used. Until the program is ready the object is not drawn (layer mask 0), so no frame waits for the compiler.
 *  2. touch: it is drawn once in the real pass and the real shadow map, a few per frame, wherever the camera looks. That uploads its buffers and textures and makes the graphics driver build the
 *     pipeline, which compileAsync does not do. Objects outside the view stay outside it; hidden ones and empty instance lists are drawn into one corner pixel.
 * On a phone a first visitor waits for the shader compiler more than for the network (110 programs, tools/shader_cost.mjs). There the start needs only the kinds that are in view or beside the rider;
 * the others wait in `later`, hidden, and follow one kind at a time once nothing urgent is left, or at once when one of them comes into view.
 * Programs are never released: one set for the whole ride.
 */
type Obj = THREE.Mesh & { count?: number; isInstancedMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
interface Held { o: Obj; mask: number }
export interface Warm {
  /** before the draw: find new objects, compile, choose what to touch */ before(title: boolean): void;
  /** after the draw: put everything back */ after(): void;
  /** nothing left to compile or touch */ readonly idle: boolean; readonly stats: { compiled: number; touched: number; held: number; left: number; /** phone: objects of kinds that are not needed yet */ later: number; ms: number };
  /** the state of the target changed (sample count): draw one object of every kind once more */ again(): void;
  /** kinds first met while riding: each one costs a frame; give it a hidden stand-in at the start [seconds, x, z, kind] */ readonly late: [number, number, number, string][];
}
export function createWarm(ctx: Ctx, target: () => THREE.WebGLRenderTarget | null): Warm {
  const { scene, camera, renderer } = ctx, CORNER = new THREE.Vector4(0, 0, 1, 1), /** the shadow map draws with the scene's lights but without its fog and environment */ bare = { isScene: true, fog: null, environment: null, background: null, overrideMaterial: null, traverseVisible: (f: (o: THREE.Object3D) => void) => scene.traverseVisible(f) } as any, last = new WeakMap<object, THREE.Material | THREE.Material[]>(), kept = new WeakSet<object>(), sent = new WeakSet<object>(), drawn = new WeakSet<object>(), kinds = new Set<string>();
  const depthOf = new Map<string, THREE.MeshDepthMaterial>(), batches: { held: Held[]; programs: any[]; t: number }[] = [], undo: (() => void)[] = []; let queue: Obj[] = [], fresh: Obj[] = [], quiet = 0;
  // A tile's last mesh is discovered on the next scan. Track the oldest
  // unfinished scan so continuous streaming cannot starve earlier tiles.
  let frame = 0, through = 0;
  const discovered = new WeakMap<Obj, number>();
  ctx.uploads = { ready: o => drawn.has(o), get frame() { return frame; }, get through() { return through; } };
  const list = (m: THREE.Material | THREE.Material[]) => (Array.isArray(m) ? m : [m]);
  const stats = { compiled: 0, touched: 0, held: 0, left: 0, later: 0, ms: 0 };
  /** casts a shadow now, or may start to when the rider comes near (several systems switch castShadow by distance) */
  const caster = (o: Obj) => !!o.isMesh && (o.castShadow || (o.receiveShadow && !list(o.material).some((m) => m.transparent)));
  const blank = (t: THREE.Texture | null | undefined) => { if (!t) return null; const b = new THREE.Texture(); b.channel = t.channel; return b; };
  /** the depth material three's shadow map would use for this material (same fields, so the same program) */
  const depthFor = (m: any): THREE.MeshDepthMaterial => {
    const side = m.shadowSide ?? [THREE.BackSide, THREE.FrontSide, THREE.DoubleSide][m.side as 0 | 1 | 2], cut = m.alphaToCoverage ? .5 : m.alphaTest, k = [side, cut > 0, m.map ? m.map.channel + 1 : 0, m.alphaMap ? m.alphaMap.channel + 1 : 0, m.wireframe].join();
    let d = depthOf.get(k); if (!d) { d = new THREE.MeshDepthMaterial(); d.side = side; d.alphaTest = cut; d.map = blank(m.map); d.alphaMap = blank(m.alphaMap); d.wireframe = m.wireframe; depthOf.set(k, d); } return d;
  };
  /** what the driver builds a pipeline for: the program inputs that come from the object, and the vertex layout */
  const kindOf = (o: Obj) => { const g = o.geometry; let s = `${o.isInstancedMesh ? 'i' : ''}${(o as any).instanceColor ? 'c' : ''}${caster(o) ? 's' : ''}`; for (const m of list(o.material)) s += '|' + m.customProgramCacheKey() + m.type + m.side + m.blending + +m.transparent + +m.alphaToCoverage + +m.vertexColors + (m as any).alphaTest + +!!(m as any).map + +!!(m as any).normalMap + +!!(m as any).roughnessMap; for (const n in g?.attributes ?? {}) { const a: any = g.attributes[n]; s += ',' + n + a.itemSize + (a.array ?? a.data?.array)?.constructor?.name + +!!a.normalized; } return s; };
  const shown = (o: Obj) => { if (o.isInstancedMesh && !o.count) return false; for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const release = (h: Held) => { if (h.o.layers.mask === 0) h.o.layers.mask = h.mask; stats.held--; };
  // ---- phone: what the opening view needs, and what can wait
  const known = new WeakSet<object>(), later = new Map<Obj, { kind: string; mask: number }>(), asked = new Set<string>(), frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), ball = new THREE.Sphere();
  const hero = (o: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === 'landmarks_hero') return true; return false; };
  const urgent = (o: Obj) => {
    if (hero(o)) return true; // landmarks_hero.ts swaps a level in only when it is on the graphics card
    if (o.name === 'alma stand-in') return Math.hypot(camera.position.x, camera.position.z) < 150; // the statue changes its material when its maps arrive: it must not vanish for a second in front of the rider
    const seen = shown(o); if (seen && !o.frustumCulled) return true;
    if (!seen && (o.isInstancedMesh || o.name.endsWith('stand-in'))) return false;
    const own = (o as any).boundingSphere as THREE.Sphere | null | undefined; if (o.isInstancedMesh && !own) return true; /* the sphere of the geometry is that of one copy at the origin */ const bs = own ?? o.geometry?.boundingSphere; if (!bs || !(bs.radius >= 0)) return seen;
    ball.copy(bs).applyMatrix4(o.matrixWorld); const d = ball.distanceToPoint(camera.position), inView = frustum.intersectsSphere(ball);
    return seen ? d < 40 || inView : d < 70 && inView; // hidden but close: the detailed body of a landmark shows as soon as its tile is done, and must not leave a gap then
  };
  /** splits the new objects: returns those to prepare now, the rest goes to `later`; brings back what has become urgent, or one more kind when there is nothing else to do */
  function choose(found: Obj[]): Obj[] {
    camera.updateMatrixWorld(); frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const o of found) { const l = later.get(o); if (l) { later.delete(o); if (o.layers.mask === 0) o.layers.mask = l.mask; } } // a new material while it waited: judge it again, with its own mask
    for (const [o, l] of later) { let root: THREE.Object3D = o; while (root.parent) root = root.parent; if (root !== scene) { later.delete(o); last.delete(o); if (o.layers.mask === 0) o.layers.mask = l.mask; } } // its tile has gone: do not keep it; found again if it comes back
    const now: Obj[] = [], wait: [Obj, string][] = []; for (const o of found) { const k = kindOf(o); if (asked.has(k) || urgent(o)) { asked.add(k); now.push(o); } else wait.push([o, k]); }
    for (const [o, kind] of wait) if (asked.has(kind)) now.push(o); else { later.set(o, { kind, mask: o.layers.mask }); o.layers.mask = 0; }
    if (!later.size) return now;
    for (const [o, l] of later) if (!asked.has(l.kind) && urgent(o)) asked.add(l.kind);
    if (!now.length && !queue.length && !batches.length && quiet > 3 && !(ctx as any).levelOpen /* post.ts is timing frames */ && (ctx.awaitingStart || Math.abs(ctx.player.speed) < .3) /* each new kind costs a hitch: not while riding */) { const next = later.values().next().value!; asked.add(next.kind); }
    for (const [o, l] of later) if (asked.has(l.kind)) { later.delete(o); if (o.layers.mask === 0) o.layers.mask = l.mask; let root: THREE.Object3D = o; while (root.parent) root = root.parent; if (root === scene) now.push(o); }
    return now;
  }
  function gather() {
    fresh = []; scene.traverse((q) => { const o = q as Obj; if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material || last.get(o) === o.material) return; last.set(o, o.material); if (!drawn.has(o) && !discovered.has(o)) discovered.set(o, frame); fresh.push(o); });
    if (phone) { fresh = choose(fresh); for (const o of fresh) if (!drawn.has(o)) discovered.set(o, frame); stats.later = later.size; }
    if (!fresh.length) return;
    // one compile call for all of them: it sets the lights up once
    const shadows: any[] = [], group = (l: any[]) => ({ traverse: (f: (o: any) => void) => l.forEach(f), traverseVisible() { /* no lights in here */ } }) as any;
    for (const o of fresh) if (caster(o)) for (const m of list(o.material)) { const d = Object.create(o), std = depthFor(m), own = o.customDepthMaterial as any; if (own) Object.assign(own, { side: std.side, alphaTest: std.alphaTest, map: (m as any).map ?? null, alphaMap: (m as any).alphaMap ?? null }); /* the shadow map sets the same fields at every draw */ Object.defineProperty(d, 'material', { value: own ?? std }); shadows.push(d); }
    const prev = renderer.getRenderTarget(), programs = renderer.info.programs as any[], n0 = programs.length;
    renderer.setRenderTarget(target()); try { renderer.compile(group(fresh), camera, scene); if (shadows.length) renderer.compile(group(shadows), camera, bare); } finally { renderer.setRenderTarget(prev); }
    const made = programs.slice(n0); for (const p of programs) if (!kept.has(p)) { kept.add(p); p.usedTimes++; } stats.compiled += made.length;
    // an object may bring no new program but share one that an earlier batch still compiles: its first draw would wait for the compiler just the same
    const open = new Set(batches.flatMap((b) => b.programs)), waits = new Set<Obj>(), busy = (m: any) => { const ps = (renderer as any).properties.get(m).programs as Map<string, any> | undefined; if (ps) for (const p of ps.values()) if (open.has(p)) return true; return false; };
    if (!made.length && open.size) { for (const o of fresh) if (list(o.material).some(busy)) waits.add(o); for (const d of shadows) if (busy(d.material)) waits.add(Object.getPrototypeOf(d)); }
    if (made.length || waits.size) { const held = fresh.filter(o => !drawn.has(o) && (made.length || waits.has(o))).map((o) => ({ o, mask: o.layers.mask })); for (const h of held) h.o.layers.mask = 0; stats.held += held.length; batches.push({ held, programs: made, t: performance.now() }); }
    const queued = new Set(queue);
    for (const o of fresh) if (!queued.has(o)) queue.push(o);
  }
  const bytes = (o: Obj) => { let n = 0; const g = o.geometry; for (const k in g?.attributes ?? {}) { const a: any = g.attributes[k]; n += (a.array ?? a.data?.array)?.byteLength ?? 0; } return n + ((g?.index as any)?.array?.byteLength ?? 0); };
  /** uploads one texture of o that is not on the GPU yet; false when there is none left */
  const upload = (o: Obj) => { for (const m of list(o.material)) for (const k in m) { const t = (m as any)[k]; if (!t?.isTexture || t.isRenderTargetTexture || sent.has(t) || !t.version || !t.image) continue; sent.add(t); if ((t.image.width ?? 0) * (t.image.height ?? 0) < 65536) continue; renderer.initTexture(t); return true; } return false; };
  /** keep o out of the picture for this frame only */
  const hold = (o: Obj) => { const m = o.layers.mask; if (!m) return; o.layers.mask = 0; undo.push(() => { o.layers.mask = m; }); };
  /** limit drawing to one corner pixel, or go back to what the current target asks for */
  const corner = (on: boolean) => { const st = renderer.state as any, t = renderer.getRenderTarget(); if (on) { st.scissor(CORNER); st.setScissorTest(true); } else if (t) { st.scissor(t.scissor); st.setScissorTest(t.scissorTest); } else st.setScissorTest(false); };
  /** draw o in this frame whatever the camera sees */
  function touch(o: Obj, light: any) {
    const c = o.frustumCulled; o.frustumCulled = false; undo.push(() => { o.frustumCulled = c; }); const cast = o.castShadow, solid = caster(o); if (light && solid) light.shadow.needsUpdate = true;
    if (shown(o)) { if (solid && !cast) { const bs = o.onBeforeShadow, as = o.onAfterShadow; o.castShadow = true; o.onBeforeShadow = function (...a) { bs.apply(this, a); corner(true); }; o.onAfterShadow = function (...a) { corner(false); as.apply(this, a); }; undo.push(() => { o.castShadow = cast; o.onBeforeShadow = bs; o.onAfterShadow = as; }); } return; }
    const v = o.visible, top = scene.children, kids = o.children, br = o.onBeforeRender, ar = o.onAfterRender, bs = o.onBeforeShadow, as = o.onAfterShadow;
    // Scene callbacks may have selected real instances since touch(). Borrow
    // one only for a still-empty draw, including cleanup after a thrown draw.
    let borrowed = false;
    const restore = () => { if (borrowed && o.count === 1) o.count = 0; borrowed = false; };
    const on = () => { corner(true); if (o.count === 0) { borrowed = true; o.count = 1; } };
    const off = () => { corner(false); restore(); };
    o.visible = true; o.children = []; if (solid) o.castShadow = true; top.push(o); // drawn from the top of the scene, so hidden parents and siblings stay hidden; the parent link and the matrices do not change
    o.onBeforeRender = function (...a) { br.apply(this, a); on(); }; o.onAfterRender = function (...a) { off(); ar.apply(this, a); }; o.onBeforeShadow = function (...a) { bs.apply(this, a); on(); }; o.onAfterShadow = function (...a) { off(); as.apply(this, a); };
    undo.push(() => { const i = top.lastIndexOf(o); if (i >= 0) top.splice(i, 1); o.visible = v; o.children = kids; o.castShadow = cast; restore(); o.onBeforeRender = br; o.onAfterRender = ar; o.onBeforeShadow = bs; o.onAfterShadow = as; });
  }
  const late: [number, number, number, string][] = [];
  return {
    stats, late, get idle() { return !queue.length && !batches.length && quiet > 3; },
    before(title) {
      frame++; if (!scene.environment) { through = frame; return; } const t0 = performance.now(); gather();
      // the first use of a program asks the driver a question, and the answer waits behind every compile still in the queue: release nothing until all are ready
      for (const b of batches) if (b.programs.length) b.programs = b.programs.filter((p) => !p.isReady()); const quietNow = batches.every((b) => !b.programs.length);
      // Phone: ask for the inputs of all new programs now, in one go. Asked at the first draw, each answer waits until the driver has built the pipelines of the draws before it (60 ms each in Safari), and the main thread with it.
      if (phone && quietNow && batches.length) for (const p of renderer.info.programs as any[]) if (!known.has(p) && p.isReady()) { known.add(p); p.getUniforms(); p.getAttributes(); }
      for (let i = batches.length - 1; i >= 0; i--) if (quietNow || performance.now() - batches[i].t > 4000) { batches[i].held.forEach(release); batches.splice(i, 1); }
      const waiting = new Set<Obj>(); for (const b of batches) for (const h of b.held) waiting.add(h.o);
      const light = scene.children.find((c: any) => c.isLight && c.castShadow); let mb = 0, n = 0, newKinds = 0; const rest: Obj[] = [];
      for (const o of queue) {
        if (waiting.has(o)) { rest.push(o); continue; } let root: THREE.Object3D = o; while (root.parent) root = root.parent; if (root !== scene) continue; // gone again
        const k = kindOf(o), isNew = !kinds.has(k);
        const b = bytes(o) / 1e6; if (n && (n >= (title ? 24 : 6) || mb + b > (title ? 12 : 2) || (isNew && newKinds >= (title ? 4 : 1)))) { rest.push(o); continue; }
        if (!title && upload(o)) { rest.push(o); mb = 9; n++; continue; } // one texture in this frame, the object in a later one
        n++; mb += b; if (isNew) { newKinds++; kinds.add(k); if (!title && late.length < 200) late.push([+ctx.time.toFixed(1), Math.round(camera.position.x), Math.round(camera.position.z), `${o.name || o.parent?.name || o.type} ${k.length > 300 ? '...' + k.slice(-300) : k}`]); } touch(o, light); drawn.add(o); stats.touched++;
      }
      // Hide only first uploads, including known programs and texture-only
      // frames. A material change or MSAA re-warm must never blank a drawn mesh.
      through = frame;
      for (const o of rest) if (!drawn.has(o)) {
        hold(o);
        through = Math.min(through, (discovered.get(o) ?? frame) - 1);
      }
      queue = rest; stats.left = queue.length; const news = phone ? fresh.some((o) => o.name !== 'far buildings') /* the skyline comes piece by piece, one a frame for some seconds: the start does not wait for it */ : fresh.length > 0;
      quiet = queue.length || batches.length || news ? 0 : quiet + 1; stats.ms = performance.now() - t0;
    },
    after() { while (undo.length) undo.pop()!(); },
    again() { kinds.clear(); const have = new Set(queue); scene.traverse((q) => { const o = q as Obj; if (last.has(o) && !have.has(o)) { const k = kindOf(o); if (!kinds.has(k)) { kinds.add(k); queue.push(o); } } }); kinds.clear(); quiet = 0; },
  };
}
