import { phone } from '../core/device';
import { staticGeometry, staticTexture } from '../core/world_static';
import * as THREE from 'three';
import type { Ctx, System, TileData } from '../core/types';
import { materialArrays } from '../core/textures';
import { readCut, waysByTile, type Way } from '../core/cut';
import { DATA } from '../core/world';
import { FRAG_COLOR, FRAG_DECL, FRAG_LAMP, FRAG_NORMAL, VERT_AFTER, VERT_BODY, VERT_DECL } from './buildings_shader';
import { LAMP_GLSL, lampUniforms } from './props';
import { tileWorkers } from '../core/tile_workers';
import W from '../workers/buildings.worker?worker';
import { frontSigns, frontTexts, groundGrid, SignAtlas } from './buildings_ground';
import type { FrontBuilding, FrontUnit, SignRect } from '../workers/shop_fronts';
// wall materials: 0 red brick, 1 buff brick, 2 limestone, 3 lap siding, 4 concrete panel / stone, 5 stucco, 6 shingle, 7 flat roof
const SLOTS = ['brick', 'brick2', 'limestone', 'siding', 'concrete_wall', 'stucco', 'shingle', 'flatroof'];
const DRIVE = new Set(['residential', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street']);
/** 1 = Green Street (campus shopfronts), 2 = the other brick-commercial streets of Champaign and Urbana. */
const streetKind = (n = '') => (/Green Street/.test(n) ? 1 : /(University Avenue|Neil Street|Main Street|Walnut Street|Race Street|Broadway Avenue|Springfield Avenue|Sixth Street|Wright Street)/.test(n) ? 2 : 0);

/** Small whole number from a business name: the same name gets the same shop colour everywhere. */
export const nameHash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 65536; };
export function createBuildings(ctx: Ctx): System {
  const workers = tileWorkers(() => new W()), by = new Map<string, THREE.Mesh | null>();
  let n = 0, mat: THREE.MeshStandardMaterial, roads = new Map<string, Way[]>(), uses = new Map<string, [string, number, number, number, number, number][]>();
  const atlas = new SignAtlas(), signTex = new THREE.CanvasTexture(atlas.canvas); signTex.colorSpace = THREE.NoColorSpace; signTex.generateMipmaps = true; signTex.minFilter = THREE.LinearMipmapLinearFilter; signTex.anisotropy = 4; signTex.flipY = true; signTex.format = THREE.RedFormat; signTex.premultiplyAlpha = true; // only the coverage: white letters multiplied by it, one byte a pixel (22 to 5.5 MB)
  // fronts of streets with a cited table (pipeline/green_street.py): units and storeys per building number, and one small sheet with all their lettering
  let fronts = new Map<number, { b?: FrontBuilding; u: FrontUnit[] }>(), rects: Record<string, SignRect> = {}; const frontTex = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat); frontTex.needsUpdate = true;
  async function loadFronts() {
    if (new URLSearchParams(location.search).has('nofronts')) return;
    try {
      const j: { units: FrontUnit[]; buildings: FrontBuilding[] } = await (await fetch(DATA + 'fronts.json')).json(), at = (i: number) => { let e = fronts.get(i); if (!e) fronts.set(i, (e = { u: [] })); return e; };
      for (const b of j.buildings) at(b.b).b = b; for (const u of j.units) at(u.b).u.push(u);
      const s = frontSigns(frontTexts(j)); rects = s.rect;
      Object.assign(frontTex, { image: { data: s.data, width: s.size[0], height: s.size[1] }, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, unpackAlignment: 1 }); frontTex.dispose(); frontTex.needsUpdate = true;
    } catch (err) { console.warn('[buildings] no fronts.json, shops by seed', err); fronts = new Map(); }
  }
  const noFix = new URLSearchParams(location.search).has('nofix'), noDress = new URLSearchParams(location.search).has('nodress'), dm = +(new URLSearchParams(location.search).get('dm') ?? 255);
  async function loadStreets() {
    try { roads = waysByTile((await readCut(DATA + 'graph.cut')).meta.edges); }
    catch (err) { console.warn('[buildings] no street graph, front walls guessed', err); }
  }
  // Only expand segments as a tile is built. Keep the exact two margins,
  // boundary convention and order the worker used with whole-city bins.
  function segments(t: TileData) {
    const streets: number[] = [], paths: number[] = [], T = ctx.index.tile;
    for (const e of roads.get(t.key) ?? []) {
      const drive = DRIVE.has(e.h), margin = drive ? 100 : 12, p = e.p;
      if (!drive && noDress) continue;
      const tag = drive ? streetKind(e.n) : Math.max(.9, (e.w ?? (e.h === 'service' || e.h === 'track' ? 3.5 : 2.4)) / 2);
      for (let k = 0; k + 3 < p.length; k += 2) {
        const x = p[k], z = p[k+1], u = p[k+2], v = p[k+3];
        if (Math.max(x,u)+margin < t.ox || Math.min(x,u)-margin >= t.ox+T ||
            Math.max(z,v)+margin < t.oz || Math.min(z,v)-margin >= t.oz+T) continue;
        (drive ? streets : paths).push(x-t.ox, z-t.oz, u-t.ox, v-t.oz, tag);
      }
    }
    return { st: new Float32Array(streets), wy: new Float32Array(paths) };
  }
  /** Ground-floor uses (pipeline/uses.py: OSM + Overture) binned per tile, with an 80 m margin so a building across a tile edge still finds its shop. */
  async function loadUses() {
    try {
      const list: [string, number, number, number, number, number][] = await (await fetch(DATA + 'uses.json')).json(), T = ctx.index.tile, M = 80;
      for (const u of list) for (let a = Math.floor((u[2] - M) / T); a <= Math.floor((u[2] + M) / T); a++) for (let c = Math.floor((u[3] - M) / T); c <= Math.floor((u[3] + M) / T); c++) { const k = a + '_' + c; let l = uses.get(k); if (!l) uses.set(k, (l = [])); l.push(u); }
    } catch (err) { console.warn('[buildings] no uses.json, no shopfronts from data', err); }
  }
  return {
    name: 'buildings',
    async init() {
      const [t] = await Promise.all([materialArrays(SLOTS, phone ? 256 : ctx.quality === 'low' ? 512 : 1024, 8), loadStreets(), loadUses(), loadFronts()]);
      for (const texture of [t.c, t.n, t.a, frontTex]) staticTexture(texture);
      mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true });
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, lampUniforms, { tC: { value: t.c }, tN: { value: t.n }, tA: { value: t.a }, tS: { value: signTex }, tF: { value: frontTex }, uNight: ctx.uniforms.uNight, uWetB: (ctx.uniforms as any).uWet ?? { value: 0 } });
        s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_DECL}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BODY}`).replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_AFTER}`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_DECL}\n${LAMP_GLSL}`).replace('#include <color_fragment>', FRAG_COLOR)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=bR;').replace('#include <normal_fragment_maps>', FRAG_NORMAL)
          .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=mix(.6,1.,bAO);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=bE;').replace('#include <opaque_fragment>', FRAG_LAMP);
      };
    },
    async onTile(t: TileData) {
      by.set(t.key, null); const list = t.meta.b.filter((b) => !ctx.hidden.has(b.i)), seg: number[] = [];
      for (const b of list) { if (b.c === 'roof' || b.c === 'carport') continue; for (const r of [b.p, ...(b.o ?? [])]) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; seg.push(t.ox + r[i] / 100, t.oz + r[i + 1] / 100, t.ox + r[j] / 100, t.oz + r[j + 1] / 100); } }
      ctx.solids.addSegments(t.key, 'buildings', seg);
      if (!list.length) return;
      const us: number[] = []; for (const u of uses.get(t.key) ?? []) us.push(u[2] - t.ox, u[3] - t.oz, u[1], u[0] ? atlas.get(u[0], t.key) : -1, u[4] ?? -1, u[5] ?? -1, nameHash(u[0] || `${u[2]},${u[3]}`));
      if (atlas.dirty) { atlas.dirty = false; signTex.needsUpdate = true; }
      const gs = groundGrid((x, z) => ctx.heights.at(x, z), t.ox, t.oz, t.meta.base);
      const fr = list.filter((b) => fronts.has(b.i)).map((b) => ({ i: b.i, ...fronts.get(b.i)! })), id = ++n, t1 = performance.now(), { st, wy } = segments(t);
      const shops = new Float32Array(us);
      const d = await workers.run({ id, b: list, base: t.meta.base, st, wy, gs, uses: shops, noFix, noDress, dm, ox: t.ox, oz: t.oz, fr, rects: fr.length ? rects : undefined },
        [st.buffer, wy.buffer, gs.buffer, shops.buffer]);
      if (!d || !t.live || !by.has(t.key)) return;
      { const g = ((window as any).CU_PORCH ??= { tiles: 0, porch: 0, porchOnWay: 0, moved: 0, dropped: 0, stoop: 0, stoopOnWay: 0, afterOnWay: 0 }); g.tiles++; if (d.pc) { g.porch += d.pc[0]; g.porchOnWay += d.pc[1]; g.moved += d.pc[2]; g.dropped += d.pc[3]; g.stoop += d.pc[4]; g.stoopOnWay += d.pc[5]; g.afterOnWay += d.pc[6]; } }
      if (d.bad?.length) console.warn('[buildings] dropped faces', t.key, d.bad.join(' | '));
      if (new URLSearchParams(location.search).has('dbg')) console.warn('[buildings] tile', t.key, Math.round(performance.now() - t1), 'ms worker,', d.x.length / 3, 'tris');
      const g = new THREE.BufferGeometry(), A = THREE.BufferAttribute;
      g.setAttribute('position', new A(d.p, 3)); g.setAttribute('normal', new A(d.n, 3)); g.setAttribute('uv', new A(d.u, 2)); g.setAttribute('aI', new A(d.i, 4)); g.setAttribute('aW', new A(d.w, 4)); g.setAttribute('color', new A(d.c, 3)); g.setIndex(new A(d.x, 1)); g.computeBoundingSphere();
      staticGeometry(g);
      const o = new THREE.Mesh(g, mat); o.position.set(t.ox, t.meta.base, t.oz); o.castShadow = o.receiveShadow = true; o.updateMatrixWorld(); o.matrixAutoUpdate = false; ctx.scene.add(o); by.set(t.key, o);
    },
    dispose() { workers.dispose(); },
    offTile(t) { atlas.free(t.key); const o = by.get(t.key); if (o) { ctx.scene.remove(o); o.geometry.dispose(); } by.delete(t.key); },
  };
}
