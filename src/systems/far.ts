import { within } from '../core/deadline';
import { spatialOrder } from '../core/spatial';
import * as THREE from 'three';
import { phone } from '../core/device';
import type { Ctx, System, TileData } from '../core/types';
import type { MassBatch, SkylineJob } from '../core/skyline.worker';
import { DATA } from '../core/world';
import { staticGeometry } from '../core/world_static';
import { footprint, sameFootprint, worldRing, type Footprint } from '../landmarks/footprints';
import { SPECS } from '../landmarks/core_buildings';
import { landmarkShown, skylineLandmarks } from './landmarks_hero';

/**
 * The city beyond the streamed ring.
 *  - ground: NAIP aerial photo over the whole data extent on a terrain grid that keeps going, coarser and coarser, out to the
 *    horizon. Past the data edge it turns into generic farmland laid on the one-mile section grid (the Public Land Survey
 *    grid Illinois farmland follows); crop colours and farmsteads there are seeded, not surveyed.
 *  - measured building masses (far.cut) with brick/siding palettes, window bands and lit windows at night.
 * Ground and buildings use separate tile-sized batches. Each batch gives way to the finished tile that owns it.
 */
const MILE = 1609.344;
interface Slice {
  start: number; end: number; bounds: THREE.Box3; tile?: string; hidden?: () => boolean;
}
type RefreshRanges = (changedTiles?: ReadonlySet<string>, moved?: readonly Slice[]) => void;
interface FarMass {
  slice: Slice; shape: Footprint;
}

/** Keep the index in spatial order once. A wholly visible branch is one draw
 * range, and adjacent visible ranges can be submitted together. */
function indexBatch(g: THREE.BufferGeometry, indices: number[] | Uint32Array | Uint16Array, slices: Slice[], frustum: THREE.Frustum,
  done: (tile?: string) => boolean, /** a phone leaves out what lies further than this from the eye (m); the ground never takes it */ reach?: { eye: THREE.Vector3; metres: number }, /** draw ranges closer than this many indices become one draw call (the little between them is drawn too and clipped away): fewer calls */ gap = 0, /** false: never across ranges that must stay away (a finished tile, a landmark that is shown, what is out of reach) */ across = true): RefreshRanges {
  interface Node {
    bounds: THREE.Box3; start: number; end: number; blocked: number; leaves: number; parent?: Node; tile?: string; hidden?: () => boolean; left?: Node; right?: Node;
  }
  const packed = !Array.isArray(indices);
  const ordered = packed ? slices : spatialOrder(slices);
  const source = packed ? indices : new Uint32Array(indices.length), nodesByTile = new Map<string, Set<Node>>();
  const leaves = new Map<Slice, Node>();
  function own(node: Node, key: string | undefined) {
    if (node.tile) nodesByTile.get(node.tile)?.delete(node);
    node.tile = key;
    if (key === undefined) return;
    let nodes = nodesByTile.get(key);
    if (!nodes) nodesByTile.set(key, nodes = new Set());
    nodes.add(node);
  }
  let cursor = 0;
  function build(lo: number, hi: number): Node {
    const start = cursor;
    if (hi - lo === 1) {
      const slice = ordered[lo];
      if (packed) cursor = slice.end;
      else for (let i = slice.start; i < slice.end; i++) source[cursor++] = indices[i];
      const node = { bounds: slice.bounds, start, end: cursor, blocked: 0, leaves: 1, hidden: slice.hidden };
      leaves.set(slice, node); own(node, slice.tile);
      return node;
    }
    if (lo === hi) return { bounds: new THREE.Box3(), start, end: start, blocked: 0, leaves: 0 };
    const mid = (lo + hi) >>> 1, left = build(lo, mid), right = build(mid, hi);
    const node = { bounds: left.bounds.clone().union(right.bounds), start, end: cursor, left, right, blocked: 0, leaves: left.leaves + right.leaves };
    left.parent = right.parent = node;
    return node;
  }
  const root = build(0, ordered.length);
  function sync(n: Node, blocked: boolean) {
    const difference = +blocked - n.blocked;
    if (!difference) return;
    for (let node: Node | undefined = n; node; node = node.parent) node.blocked += difference;
  }
  g.setIndex(new THREE.BufferAttribute(source, 1));
  const groups = g.groups;
  let count = 0, barrier = false;
  function select(n: Node, planes: number) {
    if (n.blocked === n.leaves) { barrier = true; return; }
    const { min, max } = n.bounds;
    if (reach) { const e = reach.eye, dx = Math.max(min.x - e.x, 0, e.x - max.x), dy = Math.max(min.y - e.y, 0, e.y - max.y), dz = Math.max(min.z - e.z, 0, e.z - max.z); if (dx * dx + dy * dy + dz * dz > reach.metres ** 2) { barrier = true; return; } }
    for (let mask = planes; mask; mask &= mask - 1) {
      const bit = mask & -mask;
      const { normal: { x, y, z }, constant } = frustum.planes[31 - Math.clz32(bit)];
      const farX = x >= 0 ? max.x : min.x, farY = y >= 0 ? max.y : min.y, farZ = z >= 0 ? max.z : min.z;
      if (x * farX + y * farY + z * farZ + constant < 0) { barrier ||= n.blocked > 0; return; }
      const nearX = x >= 0 ? min.x : max.x, nearY = y >= 0 ? min.y : max.y, nearZ = z >= 0 ? min.z : max.z;
      if (x * nearX + y * nearY + z * nearZ + constant >= 0) planes &= ~bit;
    }
    if (!n.left || (!planes && !n.blocked)) {
      const length = n.end - n.start;
      if (!length) return;
      const previous = groups[count - 1];
      if (previous && (across || !barrier) && n.start >= previous.start + previous.count && n.start - previous.start - previous.count <= gap) {
        previous.count = n.start + length - previous.start;
      } else {
        const group = groups[count++];
        if (group) { group.start = n.start; group.count = length; }
        else g.addGroup(n.start, length, 0);
      }
      barrier = false;
    } else {
      select(n.left, planes);
      select(n.right!, planes);
    }
  }

  return (changedTiles, moved) => {
    if (moved) for (const slice of moved) {
      const node = leaves.get(slice);
      if (node) { own(node, slice.tile); sync(node, done(slice.tile) || !!node.hidden?.()); }
    }
    if (changedTiles) for (const key of changedTiles) {
      const nodes = nodesByTile.get(key);
      if (nodes) {
        const blocked = done(key);
        for (const node of nodes) sync(node, blocked || !!node.hidden?.());
      }
    }
    count = 0; barrier = false;
    select(root, 63);
    groups.length = count;
  };
}

export function createFar(ctx: Ctx, raw: { meta: any; data: Uint16Array }): System {
  const box = { value: new THREE.Vector4() }, aerialMix = { value: 0 };
  let aerialReady = false;
  const own: { dispose(): void }[] = [], updates: RefreshRanges[] = [], viewUpdates: (() => void)[] = [];
  const frustum = new THREE.Frustum(), projection = new THREE.Matrix4(), pv = new THREE.Matrix4();
  const lastView = new THREE.Matrix4(), lastProjection = new THREE.Matrix4(), at = new THREE.Vector3();
  const corners = [-1, 1].flatMap((z) => [-1, 1].flatMap((y) => [-1, 1].map((x) => new THREE.Vector3(x, y, z))));
  const lastEye = new THREE.Vector3();
  let install: (batch: MassBatch) => Generator, installing: Generator | undefined;
  let valid = false, disposed = false, openGate: () => void = () => {};
  const gate = new Promise<void>((r) => { openGate = r; }); let gateOpen = false;
  let worker: Worker | undefined, farms: Generator | undefined;
  const pending: MassBatch[] = [];
  let skylineTimer: ReturnType<typeof setTimeout> | undefined, photoTimer: ReturnType<typeof setTimeout> | undefined;
  const landmarks = new Map<string, { lastShown: boolean; slices: Slice[] }>();
  const changedTiles = new Set<string>(), moved: Slice[] = [];
  const T = ctx.index.tile;
  const tileKey = (x: number, z: number) => Math.floor(x / T) + '_' + Math.floor(z / T);
  const nearBoundary = new Map<string, FarMass[]>(), byOwner = new Map<string, FarMass[]>();
  const finished = new Map<string, TileData>();
  const done = (key: string | undefined) => key !== undefined && finished.has(key);
  let seams: ReturnType<typeof groundSeams> | undefined;
  function scanFinished() {
    let changed = false;
    for (const t of ctx.tiles.values()) if (t.done && finished.get(t.key) !== t) {
      if (!finished.has(t.key)) changedTiles.add(t.key);
      finished.set(t.key, t); changed = true;
    }
    for (const key of finished.keys()) if (!ctx.tiles.get(key)?.done) {
      finished.delete(key); changedTiles.add(key); changed = true;
    }
    return changed;
  }
  function refreshView(camera: THREE.PerspectiveCamera, changed?: ReadonlySet<string>, reassigned?: readonly Slice[]) {
    const force = !!(changed?.size || reassigned?.length);
    const same = valid && lastView.equals(camera.matrixWorld) && lastProjection.equals(camera.projectionMatrix);
    if (!force && same) return;
    let inside = valid;
    if (inside && !same) for (const corner of corners) {
      at.copy(corner).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld);
      if (!frustum.containsPoint(at)) { inside = false; break; }
    }
    lastView.copy(camera.matrixWorld); lastProjection.copy(camera.projectionMatrix);
    if (inside && !force) return;
    if (!inside) {
      // Accept any later camera whose complete frustum fits inside these padded planes.
      // A large turn can bypass the cache immediately, before Three.js submits geometry.
      projection.copy(camera.projectionMatrix);
      projection.elements[0] *= .975; projection.elements[5] *= .975;
      frustum.setFromProjectionMatrix(pv.multiplyMatrices(projection, camera.matrixWorldInverse));
      for (const plane of frustum.planes) plane.constant += 2;
      // Distant corners sweep along the far plane even on a small pan.
      frustum.planes[4].constant += camera.far * .035;
      lastEye.setFromMatrixPosition(camera.matrixWorld);
      valid = true;
      for (const update of viewUpdates) update();
    }
    for (const update of updates) update(changed, reassigned);
  }
  let previousRender = ctx.scene.onBeforeRender;
  const beforeRender: typeof previousRender = (renderer, scene, camera, target) => {
    if (previousRender !== THREE.Object3D.prototype.onBeforeRender) {
      Reflect.apply(previousRender, ctx.scene, [renderer, scene, camera, target]);
    }
    if (camera === ctx.camera) {
      // The bike sets the final camera after the update hooks run. Select ranges
      // once, using this pose even if a tile finished and the camera turned together.
      // Even a stationary camera needs a new selection on a landmark swap.
      for (const [slug, row] of landmarks) {
        const active = landmarkShown(ctx, slug);
        if (active !== row.lastShown) { row.lastShown = active; moved.push(...row.slices); }
      }
      refreshView(ctx.camera, changedTiles, moved);
      changedTiles.clear(); moved.length = 0;
    }
  };
  const register = (mesh: THREE.Object3D) => {
    mesh.frustumCulled = false; // individual ranges are culled on the CPU
    ctx.scene.add(mesh);
    own.push({ dispose: () => ctx.scene.remove(mesh) });
  };
  /** Terrain height with the data edge blending to the mean height, so the outer ground never stretches clamped ridges. */
  const mean = 218, X0 = ctx.index.x0 * ctx.index.tile, X1 = ctx.index.x1 * ctx.index.tile, Z0 = ctx.index.z0 * ctx.index.tile, Z1 = ctx.index.z1 * ctx.index.tile;
  const hAt = (x: number, z: number) => { const d = Math.max(X0 - x, x - X1, Z0 - z, z - Z1, 0), w = THREE.MathUtils.smoothstep(d, 0, 2500); return ctx.heights.at(x, z) * (1 - w) + mean * w; };
  function match(t: TileData) {
      const boundary = nearBoundary.get(t.key) ?? [];
      let nearbyCore: FarMass[] | undefined;
      for (const b of t.meta.b) {
        let candidates = boundary;
        if (b.n && Object.hasOwn(SPECS, b.n)) {
          // A simplified core outline can land in a neighboring tile. Match it
          // against the surveyed footprint rather than a per-build building ID.
          if (!nearbyCore) {
            nearbyCore = [];
            for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
              const masses = byOwner.get((t.tx + dx) + '_' + (t.tz + dz));
              if (masses) nearbyCore.push(...masses);
            }
          }
          candidates = nearbyCore;
        }
        if (!candidates.length) continue;
        const ring = worldRing(b.p, t.ox, t.oz, .01);
        if (ring.length < 3) continue;
        const shape = footprint(ring);
        for (const r of candidates) if (r.slice.tile !== t.key && sameFootprint(r.shape, shape)) {
          r.slice.tile = t.key; moved.push(r.slice);
        }
      }
  }
  return {
    name: 'far',
    async init() {
      // Keep the skyline for the opening view. Blend the aerial into the
      // distant terrain after Start, without replacing the near streets.
      const ph = new THREE.DataTexture(new Uint8Array([86, 98, 58, 255]), 1, 1, THREE.RGBAFormat); ph.colorSpace = THREE.SRGBColorSpace; ph.needsUpdate = true; own.push(ph);
      const aerial = { value: ph as THREE.Texture };
      const loadAerial = async () => {
        const tx = await within(15000, async signal => {
          const image = await new THREE.TextureLoader().loadAsync(DATA + 'aerial.jpg');
          if (signal.aborted || disposed) { image.dispose(); return; }
          return image;
        });
        if (!tx) return;
        tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; tx.generateMipmaps = true; tx.minFilter = THREE.LinearMipmapLinearFilter; own.push(tx);
        ctx.renderer.initTexture(tx); aerial.value = tx; aerialReady = true;
      };
      box.value.set(X0, Z0, X1 - X0, Z1 - Z0);

      // Shared vertices keep patch edges watertight. The outside strips coarsen toward the horizon.
      const step = T / 4;
      const axis = (a: number, b: number) => {
        const v: number[] = [];
        for (let x = a; x <= b; x += step) v.push(x);
        let s = step, lo = a, hi = b;
        while (a - lo < 19000) { s *= 1.65; lo -= s; hi += s; v.unshift(lo); v.push(hi); }
        return v;
      };
      const xs = axis(X0, X1), zs = axis(Z0, Z1), nx = xs.length, nz = zs.length;
      const pos = new Float32Array(nx * nz * 3), margin = new Float32Array(nx * nz);
      const ds = raw.meta.step as number, dx = raw.meta.x0 as number, dz = raw.meta.z0 as number;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, x = xs[i], z = zs[j];
        pos.set([x, hAt(x, z), z], k * 3);
        margin[k] = .7; // water's 0.6 m drop plus quantization clearance
      }
      // Detailed ground is partitioned into 16 m cells. Bound both surfaces in each of those
      // cells, even while a tile's ground has been added and its other systems are still loading.
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const x0 = xs[i], z0 = zs[j], x1 = xs[i + 1], z1 = zs[j + 1];
        if (x0 < X0 || x1 > X1 || z0 < Z0 || z1 > Z1) continue;
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        const sample = (x: number, z: number) => {
          const u = (x - x0) / step, v = (z - z0) / step, at = (k: number) => pos[k * 3 + 1];
          return u + v <= 1 ? at(a) * (1 - u - v) + at(b) * u + at(c) * v :
            at(d) * (u + v - 1) + at(b) * (1 - v) + at(c) * (1 - u);
        };
        let drop = .7;
        for (let z = z0; z < z1; z += 16) for (let x = x0; x < x1; x += 16) {
          const probes = (p: number, origin: number) => {
            const a = [p, p + 16];
            for (let q = origin + Math.ceil((p - origin) / ds) * ds; q < p + 16; q += ds) a.push(q);
            return a;
          };
          let min = Infinity;
          for (const zz of probes(z, dz)) for (const xx of probes(x, dx)) min = Math.min(min, ctx.heights.at(xx, zz));
          const max = Math.max(sample(x, z), sample(x + 16, z), sample(x, z + 16), sample(x + 16, z + 16));
          drop = Math.max(drop, max - min + .7);
        }
        for (const k of [a, b, c, d]) margin[k] = Math.max(margin[k], drop);
      }
      for (let i = 0; i < margin.length; i++) pos[i * 3 + 1] -= margin[i];
      const patches = new Map<string, { slice: Slice; indices: number[] }>();
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const x = xs[i], z = zs[j], inside = x >= X0 && x < X1 && z >= Z0 && z < Z1;
        const tile = inside ? tileKey(x, z) : undefined;
        const key = tile ?? ('outer:' + Math.floor(i / 8) + '_' + Math.floor(j / 8));
        let patch = patches.get(key);
        if (!patch) patches.set(key, patch = { slice: { start: 0, end: 0, tile, bounds: new THREE.Box3() }, indices: [] });
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        patch.indices.push(a, c, b, b, c, d);
        for (const k of [a, b, c, d]) patch.slice.bounds.expandByPoint(new THREE.Vector3().fromArray(pos, k * 3));
      }
      const indices: number[] = [], slices: Slice[] = [];
      for (const { slice, indices: patch } of patches.values()) {
        slice.start = indices.length; indices.push(...patch); slice.end = indices.length; slices.push(slice);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(indices); g.computeVertexNormals(); own.push(g);
      updates.push(indexBatch(g, indices, slices, frustum, done, undefined, phone && ctx.quality !== 'high' && ctx.quality !== 'ultra' ? 3000 : 0)); // a phone below 'high': ground ranges less than 1000 triangles apart share a draw call (the ground sits under the near tiles, so the extra is never seen)
      const gm = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 6 }); own.push(gm);
      gm.onBeforeCompile = (s) => {
        s.uniforms.uAerial = aerial; s.uniforms.uAerialMix = aerialMix; s.uniforms.uBox = box; s.uniforms.uNightF = ctx.uniforms.uNight;
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWx;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWx=position.xz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vWx; uniform sampler2D uAerial; uniform float uAerialMix; uniform vec4 uBox; uniform float uNightF;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
vec3 srgb(vec3 c){ return pow(c,vec3(2.2)); }
// farmland on one-mile sections: roads on the section lines, fields as seeded rectangles with early-October crop colours
vec3 farm(vec2 p, float dist){
  vec2 sec=floor(p/${MILE.toFixed(3)}), q=p-sec*${MILE.toFixed(3)}; float sh=h21(sec+7.);
  // each section splits one way into 2 or 4 strips, the split lines jitter per section
  bool nsStrips=sh>.5; float along=nsStrips?q.x:q.y, across=nsStrips?q.y:q.x; float parts=sh<.25||sh>.75?4.:2.; float cell=floor(along/(${MILE.toFixed(3)}/parts));
  float cut=floor(across/(${MILE.toFixed(3)}*(.35+.3*h21(sec+vec2(cell,3.))))); float id=h21(sec*13.+vec2(cell,cut)+1.7);
  vec3 c;
  if(id<.34) c=srgb(vec3(.66,.58,.30));        // standing corn, drying
  else if(id<.5) c=srgb(vec3(.74,.64,.30));    // soybeans, gold
  else if(id<.64) c=srgb(vec3(.52,.43,.27));   // harvested stubble
  else if(id<.74) c=srgb(vec3(.40,.31,.22));   // tilled
  else if(id<.88) c=srgb(vec3(.50,.58,.25));   // late green corn and soy
  else c=srgb(vec3(.38,.52,.22));              // cover crop, pasture
  c*=.82+.36*h21(sec*5.+vec2(cell,cut)+9.);
  // field texture: rows fade to flat colour with distance, patchy soil moisture always
  float rows=.5+.5*sin(dot(p,nsStrips?vec2(0.,1.):vec2(1.,0.))*2.4); float rf=1.-smoothstep(120.,900.,dist);
  // combine/tractor passes every 9 m on open fields, row lines close up, soil and moisture patches at three scales
  float pass=.5+.5*sin(dot(p,nsStrips?vec2(0.,1.):vec2(1.,0.))/9.*6.2832*.5+id*40.); c*=1.-.07*pass*(1.-smoothstep(300.,1800.,dist))*step(.5,id);
  c*=1.-.16*rows*rf; c*=.8+.4*vn(p/38.+id*9.)*.6+.12*vn(p/6.)*rf+.0; c*=.88+.24*vn(p/210.+id*3.); c*=.93+.14*vn(p/950.);
  // headland and fence-row: a thin dark edge where fields meet
  float fe=min(min(along-floor(along/(${MILE.toFixed(3)}/parts))*(${MILE.toFixed(3)}/parts),(${MILE.toFixed(3)}/parts)-(along-floor(along/(${MILE.toFixed(3)}/parts))*(${MILE.toFixed(3)}/parts))),1e3); c*=1.-.25*(1.-smoothstep(1.,3.5,fe))*(1.-smoothstep(500.,2500.,dist));
  // section-line roads: gravel, pale, a few metres wide, and a ditch line either side
  vec2 dq=min(q,${MILE.toFixed(3)}-q); float rd=min(dq.x,dq.y); float road=1.-smoothstep(3.,5.5,rd); c=mix(c,srgb(vec3(.62,.58,.52)),road*mix(.9,.5,smoothstep(2500.,9000.,dist)));
  c=mix(c,c*.8,(1.-smoothstep(5.5,9.,rd))*(1.-road)*.5);
  return c;
}`);
        s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `
        { float dist=length(vViewPosition);
          vec2 uvA=vec2((vWx.x-uBox.x)/uBox.z,1.-(vWx.y-uBox.y)/uBox.w); float edge=min(min(vWx.x-uBox.x,uBox.x+uBox.z-vWx.x),min(vWx.y-uBox.y,uBox.y+uBox.w-vWx.y));
          float wA=smoothstep(0.,450.,edge);
          vec3 a=mix(vec3(.09306,.12214,.04231),texture2D(uAerial,clamp(uvA,.0005,.9995)).rgb,uAerialMix);
          // NAIP is summer, bright and flat: warm it towards October, deepen the dark canopy, break the blur with fine noise near the camera
          float la=dot(a,vec3(.2126,.7152,.0722)); a*=vec3(1.05,1.0,.84)*.94; a=mix(vec3(la),a,1.12); a=pow(a,vec3(1.16))*1.08;
          float fn=vn(vWx/1.7)*.5+vn(vWx/9.)*.5; a*=1.+(fn-.5)*.34*smoothstep(1400.,150.,dist)+(vn(vWx/70.)-.5)*.1;
          vec3 f=wA<1.?farm(vWx,dist):vec3(0.);
          vec3 col=mix(f,a,wA); diffuseColor.rgb=col;
          // lights of the city on the aerial's pale paving and roofs at night
          float lum=dot(col,vec3(.2126,.7152,.0722)); totalEmissiveRadiance+=vec3(1.,.62,.28)*smoothstep(.12,.4,lum)*(1.-smoothstep(.0,.5,la-.1))*uNightF*.02*wA; }`);
      };
      register(new THREE.Mesh(g, [gm])); // Three draws geometry groups for material arrays.
      const ix0 = xs.indexOf(X0), jz0 = zs.indexOf(Z0);
      const edgeHeight = (x: number, z: number) => {
        // The interior coordinates begin after the geometric outer strips.
        const i = ix0 + (x - X0) / step, j = jz0 + (z - Z0) / step;
        const ix = Math.floor(i), jz = Math.floor(j), p = i - ix, q = j - jz, a = jz * nx + ix;
        const h = (k: number) => pos[k * 3 + 1];
        return p + q <= 1 ? h(a) * (1 - p - q) + h(a + 1) * p + h(a + nx) * q :
          h(a + nx + 1) * (p + q - 1) + h(a + 1) * (1 - q) + h(a + nx) * (1 - p);
      };
      const seamMaterial = gm.clone();
      seamMaterial.onBeforeCompile = gm.onBeforeCompile;
      seamMaterial.side = THREE.DoubleSide;
      const seam = new THREE.Mesh(new THREE.BufferGeometry(), seamMaterial); seam.visible = false;
      own.push(seamMaterial, { dispose: () => seam.geometry.dispose() });
      register(seam);
      seams = groundSeams(ctx, finished, step, edgeHeight, seam);


      // Let warm.ts draw the late building program into a corner pixel behind the title.
      const massMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
      const massMaterials = [massMaterial];
      massMaterial.onBeforeCompile = (s) => { s.uniforms.uNightF = ctx.uniforms.uNight;
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWx3; varying float vWall; varying float vSeed; attribute float aSeed;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWx3=(modelMatrix*vec4(position,1.)).xyz; vWall=1.-abs(normal.y); vSeed=aSeed;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWx3; varying float vWall; varying float vSeed; uniform float uNightF;
float hh(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }`)
          .replace('#include <color_fragment>', `#include <color_fragment>
          float lit=0.; if(vWall>.5){ float fl=floor(vWx3.y/3.3), cx=floor((vWx3.x+vWx3.z)/3.1); float wn=hh(vec2(fl,cx)+vSeed*17.); float inW=step(.16,fract(vWx3.y/3.3))*step(fract(vWx3.y/3.3),.7)*step(.18,fract((vWx3.x+vWx3.z)/3.1))*step(fract((vWx3.x+vWx3.z)/3.1),.82);
            vec3 glass=vec3(.05,.07,.1)*(.6+.8*wn); diffuseColor.rgb=mix(diffuseColor.rgb*(.92+.12*wn),glass,inW*.85*step(.2,fl*0.+.5)); lit=inW*step(.62,wn)*step(.4,hh(vec2(vSeed,fl))); // lit windows at night
            diffuseColor.rgb*=.75+.25*smoothstep(0.,14.,vWx3.y-${(mean - 14).toFixed(1)}); }`)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.72,.38)*lit*uNightF*.55;'); };
      const sample = new THREE.BufferGeometry();
      sample.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
      sample.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
      sample.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(9).fill(1), 3));
      sample.setAttribute('aSeed', new THREE.Float32BufferAttribute([0, 0, 0], 1));
      sample.setIndex(new THREE.Uint32BufferAttribute([0, 1, 2], 1));
      sample.addGroup(0, 3, 0);
      const standIn = new THREE.Mesh(sample, massMaterials);
      standIn.name = 'far buildings stand-in'; standIn.visible = false;
      own.push(sample, massMaterial);
      register(standIn);

      const gb = new THREE.IcosahedronGeometry(1, 0), mb = new THREE.MeshStandardMaterial({ roughness: 0.95, color: 0xffffff });
      const distantCanopy = new THREE.OctahedronGeometry();
      const gbx = new THREE.BoxGeometry(1, 1, 1), mbx = new THREE.MeshStandardMaterial({ roughness: 0.8 });
      own.push(gb, distantCanopy, gbx, mb, mbx);
      for (const [geometry, material] of [[gb, mb], [gbx, mbx]] as const) {
        const instance = new THREE.InstancedMesh(geometry, material, 1);
        instance.setColorAt(0, new THREE.Color(0xffffff));
        instance.name = 'far farmsteads stand-in'; instance.visible = false;
        own.push(instance);
        register(instance);
      }

      previousRender = ctx.scene.onBeforeRender; // whatever is installed by now (trees), not what was there at creation
      ctx.scene.onBeforeRender = beforeRender;
      void gate.then(() => {
        if (disposed) return;
        const attempt = () => {
          if (!disposed) void loadAerial().catch(() => {
            if (!disposed) photoTimer = setTimeout(attempt,15000);
          });
        };
        attempt();
        farms = prepareFarms();
      });

      // Decode, triangulate and group on a worker. The main thread accepts
      // one bounded upload at a time and indexes it against *current* tiles.
      // Keep the ordering origin fixed. Resume at the source row after the
      // last accepted batch, even if optional venue filtering changes on retry.
      const job: SkylineJob = {base:DATA,tile:T,x:ctx.player.pos.x,z:ctx.player.pos.z,landmarks:skylineLandmarks(ctx),compact:phone};
      let retry=1000;
      function launch() {
        if (disposed) return;
        function finish(error?: unknown) {
          clearTimeout(skylineTimer);
          worker?.terminate(); worker=undefined;
          if (error !== undefined && !disposed) {
            console.warn('[far] retrying skyline',error);
            skylineTimer=setTimeout(launch,retry);
            retry=Math.min(30000,retry*2);
            job.plain=!job.plain; // the next attempt reads the other copy of far.cut
          }
        }
        try {
          const current=worker=new Worker(new URL('../core/skyline.worker.ts', import.meta.url), { type: 'module' });
          skylineTimer=setTimeout(()=>finish('worker timed out'),20000);
          current.onerror=e=>{ e.preventDefault(); if (worker===current) finish(e.message || 'worker error'); };
          current.onmessageerror=()=>{ if (worker===current) finish('invalid message'); };
          current.onmessage=({data}: MessageEvent<MassBatch|string|null>)=>{
            if (disposed || worker!==current) return;
            if (data===null) finish();
            else if (typeof data==='string') finish(data);
            else if (data.through > (job.skip ?? 0)) {
              pending.push(data); job.skip=data.through;
            }
          };
          current.postMessage(job);
        } catch (error) { finish(error); }
      }
      launch();

      install = function* (batch) {
        const geometry = new THREE.BufferGeometry(), bounds = new THREE.Box3();
        geometry.setAttribute('position', new THREE.BufferAttribute(batch.positions, 3));
        if (batch.colors instanceof Uint16Array) {
          const normal = new THREE.InterleavedBuffer(batch.normals, 4), color = new THREE.InterleavedBuffer(batch.colors, 4);
          for (const b of [normal, color]) b.onUpload(function (this: any) { this.array = null; });
          geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(normal, 3, 0, true));
          geometry.setAttribute('color', new THREE.InterleavedBufferAttribute(color, 3, 0, true));
          geometry.setAttribute('aSeed', new THREE.InterleavedBufferAttribute(color, 1, 3, true));
        } else {
          geometry.setAttribute('normal', new THREE.BufferAttribute(batch.normals, 3));
          geometry.setAttribute('color', new THREE.BufferAttribute(batch.colors, 3));
          geometry.setAttribute('aSeed', new THREE.BufferAttribute(batch.seeds, 1));
        }
        own.push(geometry);
        const slices: Slice[] = [], nearby = new Set<string>();
        for (const { start, end, min, max, tile, hero, shape } of batch.rows) {
          const slice: Slice = { start, end, tile, bounds: new THREE.Box3(new THREE.Vector3().fromArray(min), new THREE.Vector3().fromArray(max)) };
          slices.push(slice); bounds.union(slice.bounds);
          if (slices.length % 12 === 0) yield;
          if (hero) {
            let row = landmarks.get(hero);
            if (!row) landmarks.set(hero, row = { lastShown: landmarkShown(ctx, hero), slices: [] });
            row.slices.push(slice);
            slice.hidden = () => landmarkShown(ctx, hero);
          }
          if (!shape) continue;
          const mass = { slice, shape };
          let owned = byOwner.get(tile);
          if (!owned) byOwner.set(tile, owned = []);
          owned.push(mass);
          const keys = new Set<string>();
          for (const x of [shape.x - 2, shape.x + 2]) for (const z of [shape.z - 2, shape.z + 2]) keys.add(tileKey(x, z));
          if (keys.size > 1) for (const key of keys) {
            let rows = nearBoundary.get(key);
            if (!rows) nearBoundary.set(key, rows = []);
            rows.push(mass);
          }
          for (const key of keys) nearby.add(key);
        }
        for (const key of nearby) {
          const t = ctx.tiles.get(key);
          if (t?.live) { match(t); yield; }
        }
        // Both tile ownership and visibility may change during a yield.
        // Reconcile once more at publication, before the first draw.
        for (const slice of slices) {
          if (slice.tile && finished.has(slice.tile)) changedTiles.add(slice.tile);
          if (slice.hidden?.()) moved.push(slice);
        }
        geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
        updates.push(indexBatch(geometry, batch.indices, slices, frustum, done, phone && ctx.quality !== 'high' && ctx.quality !== 'ultra' ? { eye: lastEye, metres: 3200 } : undefined, phone ? 1500 : 0, false)); staticGeometry(geometry); // a phone below 'high': building masses to 3.2 km (4.5 km before; haze takes over from there)
        const mesh = new THREE.Mesh(geometry, massMaterials);
        mesh.name = 'far buildings';
        register(mesh);
        valid = false;
      };
      function* prepareFarms() {
        // ---- farmsteads on the section grid, beyond the data edge only
        const hash = (a: number, b: number) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
        const blobs: THREE.Matrix4[] = [], barns: THREE.Matrix4[] = [], bc: number[] = []; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
        const R = 12000, s0x = Math.floor((X0 - R) / MILE), s1x = Math.ceil((X1 + R) / MILE), s0z = Math.floor((Z0 - R) / MILE), s1z = Math.ceil((Z1 + R) / MILE);
        for (let sx = s0x; sx < s1x; sx++) for (let sz = s0z; sz < s1z; sz++) {
          yield;
          // roughly one farmstead in two sections, near a section road, plus windbreak rows
          if (hash(sx * 3 + 1, sz * 7 + 2) > 0.55) continue; const fx = (sx + 0.1 + 0.8 * hash(sx, sz * 5 + 3)) * MILE, fz = (sz + 0.04 + 0.12 * hash(sx * 5 + 3, sz)) * MILE;
          if (fx > X0 - 200 && fx < X1 + 200 && fz > Z0 - 200 && fz < Z1 + 200) continue; const gy = hAt(fx, fz);
          const n = 10 + Math.floor(hash(sx, sz) * 9); for (let k = 0; k < n; k++) { const a = hash(sx * 31 + k, sz) * 6.283, r = 14 + 38 * Math.sqrt(hash(sx, sz * 31 + k)), s = 7 + 6 * hash(sx + k, sz + 9); p.set(fx + Math.cos(a) * r, gy + s * 0.55, fz + Math.sin(a) * r * 0.7); sc.set(s, s * 0.9, s); m.compose(p, q, sc); blobs.push(m.clone()); }
          // windbreak: a short row of trees on the north and west side
          for (let k = 0; k < 9; k++) { const s = 6 + 3 * hash(sx + k, sz + 77); p.set(fx - 60 + k * 14, gy + s * 0.55, fz - 52); sc.set(s, s * 1.1, s); m.compose(p, q, sc); blobs.push(m.clone()); }
          // some section roads carry a line of trees and field hedges
          if (hash(sx * 11 + 5, sz * 13 + 1) < 0.3) { const horiz = hash(sx, sz) > 0.5, off = 11 + 3 * hash(sx + 2, sz), len = 300 + 700 * hash(sx + 5, sz + 5), st = (0.1 + 0.4 * hash(sx + 9, sz)) * MILE; for (let d = 0; d < len; d += 9 + 6 * hash(sx + d, sz)) { const wx = horiz ? (sx * MILE + st + d) : (sx * MILE + off), wz = horiz ? (sz * MILE + off) : (sz * MILE + st + d), s2 = 5 + 4 * hash(wx | 0, wz | 0); if (wx > X0 - 100 && wx < X1 + 100 && wz > Z0 - 100 && wz < Z1 + 100) continue; p.set(wx, hAt(wx, wz) + s2 * 0.55, wz); sc.set(s2, s2 * 1.1, s2); m.compose(p, q, sc); blobs.push(m.clone()); } }
          const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (hash(sx + 4, sz + 4) > 0.5 ? 0 : Math.PI / 2));
          for (let k = 0; k < 3; k++) { const w = k === 0 ? 14 : 8 + 8 * hash(sx + k, sz), hgt = k === 0 ? 11 : 7 + 3 * hash(sx, sz + k); p.set(fx + 22 * (k - 1) + 8, gy + hgt / 2, fz + 4 + 16 * (k === 2 ? 1 : 0)); sc.set(w, hgt, k === 0 ? 30 : 12); m.compose(p, rot, sc); barns.push(m.clone()); const c = k === 0 ? [0.55, 0.14, 0.1] : k === 1 ? [0.75, 0.75, 0.72] : [0.62, 0.62, 0.6]; bc.push(...c); }
        }
        const im = new THREE.InstancedMesh(gb, mb, blobs.length);
        own.push(im);
        const col = new THREE.Color();
        for (let i = 0; i < blobs.length; i++) {
          if (!(i % 128)) yield;
          const h = hash(i, 5);
          col.setRGB(0.05 + 0.05 * h, 0.1 + 0.07 * h, 0.04 + 0.02 * h);
          if (h > 0.9) col.setRGB(0.3, 0.2, 0.04);
          im.setColorAt(i, col);
        }
        const distantTrees = new THREE.InstancedMesh(distantCanopy, mb, blobs.length);
        own.push(distantTrees);
        yield;
        const bm = new THREE.InstancedMesh(gbx, mbx, barns.length);
        barns.forEach((_, i) => bm.setColorAt(i, col.setRGB(bc[i * 3], bc[i * 3 + 1], bc[i * 3 + 2])));
        own.push(bm);
        const trees = yield* compactInstances(im, blobs, frustum, { mesh: distantTrees, eye: lastEye });
        const buildings = yield* compactInstances(bm, barns, frustum);
        viewUpdates.push(trees, buildings);
        im.name = 'farm trees'; distantTrees.name = 'farm distant trees'; bm.name = 'farm barns';
        register(im); register(distantTrees); register(bm);
        valid = false;
      }
    },
    onTile(t: TileData) {
      const ready = seams?.enqueue(t);
      if (byOwner.size) match(t);
      return ready;
    },
    offTile(t: TileData) { seams?.cancel(t); },
    update(dt) {
      if (aerialReady) aerialMix.value = Math.min(1, aerialMix.value + dt);
      if (!gateOpen && !ctx.awaitingStart) { let n = 0; for (const t of ctx.tiles.values()) if (t.done) n++; if (n >= 9 || ctx.time > 12) { gateOpen = true; openGate(); } }
      const start = performance.now();
      if (!installing && pending.length) installing = install(pending.shift()!);
      while (installing && performance.now() - start < 1) {
        if (installing.next().done) installing = undefined;
      }
      while (farms && performance.now() - start < 1) {
        if (farms.next().done) farms = undefined;
      }
      seams?.work();
      const changed = scanFinished();
      if (changed) seams?.refresh();
    },
    dispose() {
      disposed = true; clearTimeout(photoTimer); clearTimeout(skylineTimer); openGate(); worker?.terminate(); pending.length = 0; installing = farms = undefined;
      if (ctx.scene.onBeforeRender === beforeRender) ctx.scene.onBeforeRender = previousRender;
      seams?.dispose();
      for (const o of own) o.dispose();
    },
  };
}

function* compactInstances(mesh: THREE.InstancedMesh, source: THREE.Matrix4[], frustum: THREE.Frustum,
  distant?: { mesh: THREE.InstancedMesh; eye: THREE.Vector3 }) {
  const colors = mesh.instanceColor!.array.slice();
  const center = new THREE.Vector3(), sphere = new THREE.Sphere();
  const bounds = new Map<string, { box: THREE.Box3; indices: number[]; level?: number }>();
  for (let i = 0; i < source.length; i++) {
    if (!(i % 128)) yield;
    const m = source[i];
    center.setFromMatrixPosition(m);
    const key = Math.floor(center.x / 512) + '_' + Math.floor(center.z / 512);
    let cell = bounds.get(key);
    if (!cell) bounds.set(key, cell = { box: new THREE.Box3(), indices: [] });
    sphere.set(center, m.getMaxScaleOnAxis()); // bounds both the unit canopy and the unit box
    cell.box.union(sphere.getBoundingBox(new THREE.Box3()));
    cell.indices.push(i);
  }
  const cells: { box: THREE.Box3; matrix: Float32Array; color: Float32Array; level: number; count: number }[] = [];
  for (const { box, indices } of bounds.values()) {
    yield;
    const matrix = new Float32Array(indices.length * 16), color = new Float32Array(indices.length * 3);
    for (let n = 0; n < indices.length; n++) {
      const i = indices[n];
      matrix.set(source[i].elements, n * 16);
      color.set(colors.subarray(i * 3, i * 3 + 3), n * 3);
    }
    cells.push({ box, matrix, color, level: 0, count: indices.length });
  }
  const lod = distant?.mesh;
  if (lod?.instanceColor === null) lod.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(colors.length), 3);
  for (const target of lod ? [mesh, lod] : [mesh]) {
    target.count = 0;
    target.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    target.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  }
  return () => {
    let changed = false;
    for (const cell of cells) {
      const level = !frustum.intersectsBox(cell.box) ? 0 :
        distant && cell.box.distanceToPoint(distant.eye) > 4400 ? 2 : 1;
      changed ||= level !== cell.level;
      cell.level = level;
    }
    if (!changed) return;
    let near = 0, far = 0;
    for (const cell of cells) if (cell.level) {
      const target = cell.level === 2 ? lod! : mesh, offset = cell.level === 2 ? far : near;
      target.instanceMatrix.array.set(cell.matrix, offset * 16);
      target.instanceColor!.array.set(cell.color, offset * 3);
      if (cell.level === 2) far += cell.count; else near += cell.count;
    }
    mesh.count = near;
    uploadInstances(mesh);
    if (lod) { lod.count = far; uploadInstances(lod); }
  };
}

function uploadInstances(mesh: THREE.InstancedMesh) {
  for (const attr of [mesh.instanceMatrix, mesh.instanceColor!]) {
    attr.clearUpdateRanges();
    if (mesh.count) { attr.addUpdateRange(0, mesh.count * attr.itemSize); attr.needsUpdate = true; }
  }
}

/** The thin vertical strip closes the height difference along exposed detailed tile
 * edges. Decode the actual boundary triangle edges, including low roads and water. */
function groundSeams(ctx: Ctx, finished: Map<string, TileData>, step: number, edgeHeight: (x: number, z: number) => number, mesh: THREE.Mesh) {
  const cached = new WeakMap<TileData, Float32Array[]>();
  const T = ctx.index.tile, centimetres = T * 100;
  const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  const active: Float32Array[] = [], directions: number[] = [];
  const g = mesh.geometry;
  const buffer = (length: number) => new THREE.BufferAttribute(new Float32Array(length), 3).setUsage(THREE.DynamicDrawUsage);
  let position = buffer(16383), normal = buffer(16383);
  g.setAttribute('position', position); g.setAttribute('normal', normal);
  function* prepare(t: TileData) {
    const pos: number[][] = [[], [], [], []];
    const { gp, gi } = t;
    if (!gp || !gi) return;
    const side = new Uint8Array(gp.length / 3);
    for (let i = 0, j = 0; i < gp.length; i += 3, j++) {
      const x = gp[i], z = gp[i + 2];
      side[j] = (x === 0 ? 1 : x === centimetres ? 2 : 0) | (z === 0 ? 4 : z === centimetres ? 8 : 0);
      if ((j & 1023) === 1023) yield;
    }
    function edge(a: number, b: number, bits: number) {
      if (!bits) return;
      const s = 31 - Math.clz32(bits);
      const along = s < 2 ? 2 : 0;
      const av = gp[a * 3 + along] / 100, bv = gp[b * 3 + along] / 100;
      if (av === bv) return;
      const ay = t.meta.base + gp[a * 3 + 1] / 100, by = t.meta.base + gp[b * 3 + 1] / 100;
      const x = t.ox + (s === 1 ? T : 0), z = t.oz + (s === 3 ? T : 0);
      const hi = Math.max(av, bv), inv = (by - ay) / (bv - av);
      for (let u = Math.min(av, bv); u < hi;) {
        const v = Math.min(hi, (Math.floor(u / step) + 1) * step);
        const px = s < 2 ? x : x + u, pz = s < 2 ? z + u : z;
        const qx = s < 2 ? x : x + v, qz = s < 2 ? z + v : z;
        const py = ay + (u - av) * inv, qy = ay + (v - av) * inv;
        const p0 = edgeHeight(px, pz), q0 = edgeHeight(qx, qz);
        pos[s].push(px, py, pz, qx, qy, qz, qx, q0, qz, px, py, pz, qx, q0, qz, px, p0, pz);
        u = v;
      }
    }
    for (let i = 0, j = 0; i < gi.length; i += 3, j++) {
      const a = gi[i], b = gi[i + 1], c = gi[i + 2], A = side[a], B = side[b], C = side[c];
      if ((A | B | C) !== 0) {
        edge(a, b, A & B); edge(b, c, B & C); edge(c, a, C & A);
      }
      if ((j & 1023) === 1023) yield;
    }
    cached.set(t, pos.map((p) => Float32Array.from(p)));
  }
  // The world waits for this hook before setting done. Prepare in short slices so
  // several arriving tiles cannot spend the whole frame decoding terrain edges.
  const pending = new Map<TileData, { job: Generator; finish: () => void }>();
  function cancel(t: TileData) {
    const entry = pending.get(t);
    if (entry) { pending.delete(t); entry.finish(); }
  }
  return {
    enqueue(t: TileData) {
      if (!t.gp || !t.gi || cached.has(t)) return;
      return new Promise<void>((finish) => pending.set(t, { job: prepare(t), finish }));
    },
    cancel,
    dispose() { for (const t of pending.keys()) cancel(t); },
    work() {
      if (!pending.size) return;
      const deadline = performance.now() + .12;
      for (const [tile, { job }] of pending) {
        do {
          if (!tile.live || job.next().done) { cancel(tile); break; }
        } while (performance.now() < deadline);
        if (performance.now() >= deadline) break;
      }
    },
    refresh() {
      active.length = 0; directions.length = 0;
      let length = 0;
      for (const t of finished.values()) {
        const strip = cached.get(t);
        if (!strip) continue;
        for (let side = 0; side < sides.length; side++) {
          const [dx, dz] = sides[side], row = strip[side];
          if (!row.length || finished.has((t.tx + dx) + '_' + (t.tz + dz))) continue;
          active.push(row); directions.push(side); length += row.length;
        }
      }
      if (length > position.array.length) {
        g.dispose();
        const capacity = Math.max(length, position.array.length * 2);
        position = buffer(capacity); normal = buffer(capacity);
        g.setAttribute('position', position); g.setAttribute('normal', normal);
      }
      let offset = 0;
      for (let i = 0; i < active.length; i++) {
        const row = active[i], x = directions[i] < 2 ? 1 : 0, z = x - 1;
        position.array.set(row, offset);
        const end = offset + row.length;
        for (; offset < end; offset += 3) {
          normal.array[offset] = x; normal.array[offset + 1] = 0; normal.array[offset + 2] = z;
        }
      }
      for (const attr of [position, normal]) {
        attr.clearUpdateRanges();
        if (length) { attr.addUpdateRange(0, length); attr.needsUpdate = true; }
      }
      g.setDrawRange(0, length / 3); mesh.visible = length > 0;
    },
  };
}
