import { heroReady, isHero } from './landmarks_hero';
import * as THREE from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Ctx, System, TileData } from '../core/types';
import { Builder, makeMaterial } from '../landmarks/core_kit';
import { decodeGrid, Shell, type Grid, type Rec } from '../landmarks/core_shell';
import { SPECS } from '../landmarks/core_buildings';
import { detailFade, detailScale, fadeMaterial, SHADOW_RANGE } from '../landmarks/detail';
import { almaGarden, plazaMaterial, plazaMesh } from '../landmarks/alma_plaza';
import { almaFarMaterial, almaMater, almaExtras, almaUpdate, almaMeshes, almaStandIns, ALMA, ALMA_FILES, type AlmaExtra } from '../landmarks/core_alma';
/** Campus core landmarks. Each hides its generic building (ctx.hidden, synchronously in onTile, which runs before the
 *  buildings system for the same tile), then builds a detailed mesh and a cheap LOD mesh in time slices from update(). */
interface Built { detail?: THREE.Mesh<THREE.BufferGeometry, THREE.Material>; lod?: THREE.Mesh<THREE.BufferGeometry, THREE.Material>; cx: number; cz: number; r: number; fade: THREE.IUniform<number>; extra?: AlmaExtra }
interface Job { tile: TileData; it: Generator; landmark: Built; ready(): void }
const SHADOW_LAYER = 1;
export function createLandmarksCore(ctx: Ctx): System {
  let mat: THREE.Material, roofs: Record<string, any> = {};
  const shadowMaterial = new THREE.MeshBasicMaterial();
  const shadow = new THREE.Mesh(new THREE.BufferGeometry(), shadowMaterial);
  shadow.layers.set(SHADOW_LAYER); shadow.castShadow = true; shadow.visible = false;
  let shadowSources: THREE.Mesh[] = [];
  const lowJobs: Job[] = [], detailJobs: Job[] = [], built = new Map<TileData, Built[]>();
  const finish = (b: Builder, rec: Built, lod: boolean) => {
    const m = new THREE.Mesh(b.geometry(), fadeMaterial(mat, !lod, rec.fade));
    m.position.set(b.ox, b.oy, b.oz); m.receiveShadow = true; m.matrixAutoUpdate = false;
    m.updateMatrix(); m.updateMatrixWorld(); m.visible = false; ctx.scene.add(m);
    if (lod) rec.lod = m; else rec.detail = m;
  };
  function* build(rec: Rec, grid: Grid, rb: Built, lod: boolean) {
    const spec = SPECS[rec.n];
    let gmin = Infinity;
    for (let i = 0; i < rec.ring.length; i += 2) gmin = Math.min(gmin, ctx.heights.at(rec.ring[i], rec.ring[i + 1]));
    const B = new Builder(lod, rb.cx, rec.y, rb.cz), sh = new Shell(rec, grid, spec.masks ?? [], gmin - .8);
    yield;
    if (spec.custom) spec.custom(B, rec, lod); else yield* sh.build(B, spec.style);
    yield;
    spec.extras?.(B, sh, lod);
    yield;
    finish(B, rb, lod);
  }
  const queue = (tile: TileData, landmark: Built, low: Generator, high: Generator, pending: Promise<void>[]) => {
    pending.push(new Promise<void>((ready) => lowJobs.push({ tile, it: low, landmark, ready })));
    detailJobs.push({ tile, it: high, landmark, ready() {} });
  };
  const almaWet = { value: ctx.env.wet };
  const paving = plazaMaterial(almaWet, ctx.uniforms.uNight), aprons = new Map<TileData, THREE.Mesh>();
  const pavingSample = plazaMesh(paving)!;
  let alma: ArrayBuffer[] | undefined;
  let outlines: Record<string, { tile: string; y: number; ring: number[]; holes: number[][] }> = {};
  return {
    name: 'landmarks_core',
    async init() {
      await heroReady; mat = await makeMaterial(ctx);
      const response = await fetch(new URL('landmarks/core_roofs.json', document.baseURI));
      if (!response.ok) throw new Error(`core_roofs.json: ${response.status}`);
      roofs = await response.json();
      // Whole outlines, frozen: tile records are split into roof sections and renumbered by every data build.
      const o = await fetch(new URL('landmarks/core_outlines.json', document.baseURI));
      if (!o.ok) throw new Error(`core_outlines.json: ${o.status}`);
      outlines = await o.json();
      try {
        alma = await Promise.all(ALMA_FILES.map(async (f) => { const r = await fetch(new URL(f, document.baseURI)); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.arrayBuffer(); }));
      } catch (err) { console.error('[landmark] alma', err); }
      ctx.scene.add(shadow, pavingSample);
      { // hidden stand-ins: src/core/warm.ts draws each once behind the title, so the first landmark and the Alma Mater met on a ride do not hold a frame for about 100 ms
        const tri = (aL = false) => { const g = new THREE.BufferGeometry(); for (const [n, k] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3], ...(aL ? [['aL', 2]] : [])] as [string, number][]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(3 * k), k)); g.setIndex([0, 1, 2]); return g; };
        const m = new THREE.Mesh(tri(true), fadeMaterial(mat, true, { value: 0 })); m.receiveShadow = true; m.visible = false; m.name = 'landmark stand-in'; ctx.scene.add(m, ...almaStandIns(ctx.uniforms.uNight, tri)); }
    },
    onTile(t: TileData) {
      const apron = plazaMesh(paving, t);
      if (apron) {
        if (t.key === '-1_-1') apron.add(almaGarden(t, paving, ctx.groundAt));
        aprons.set(t, apron); ctx.scene.add(apron);
      }
      const list: Built[] = [], pending: Promise<void>[] = []; built.set(t, list); const seg: number[] = [];
      for (const b of t.meta.b) {
        if (b.n && !isHero(b.n) && SPECS[b.n] && roofs[b.n] && outlines[b.n]) ctx.hidden.add(b.i);
      }
      for (const [n, o] of Object.entries(outlines)) {
        if (o.tile !== t.key || isHero(n) || !SPECS[n] || !roofs[n]) continue;
        const rec: Rec = { n, i: 0, y: o.y, ring: o.ring, holes: o.holes };
        for (const r of [rec.ring, ...rec.holes]) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; seg.push(r[i], r[i + 1], r[j], r[j + 1]); }
        const xs = rec.ring.filter((_, i) => i % 2 === 0), zs = rec.ring.filter((_, i) => i % 2), rb: Built = { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cz: (Math.min(...zs) + Math.max(...zs)) / 2, fade: { value: 0 }, r: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 };
        list.push(rb); const grid = decodeGrid(roofs[n]);
        queue(t, rb, build(rec, grid, rb, true), build(rec, grid, rb, false), pending);
      }
      if (seg.length) ctx.solids.addSegments(t.key, 'landmarks_core', seg);
      const [ax, az] = ALMA.pos, T = ctx.index.tile;
      if (Math.floor(ax / T) === t.tx && Math.floor(az / T) === t.tz) {
        const rb: Built = { cx: ax, cz: az, r: 4, fade: { value: 0 } }; list.push(rb);
        queue(t, rb, almaJob(t, rb, true), almaJob(t, rb, false), pending);
      }
      if (pending.length) return Promise.all(pending).then(() => {});
    },
    offTile(t: TileData) {
      for (const b of built.get(t) ?? []) for (const m of [b.detail, b.lod, ...(b.extra ? almaMeshes(b.extra) : [])]) if (m) {
        ctx.scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose();
      }
      const apron = aprons.get(t);
      if (apron) { ctx.scene.remove(apron); apron.traverse(m => { if (m instanceof THREE.Mesh) m.geometry.dispose(); }); aprons.delete(t); }
      built.delete(t);
      for (const jobs of [lowJobs, detailJobs]) for (let i = jobs.length - 1; i >= 0; i--) {
        if (jobs[i].tile === t) jobs.splice(i, 1)[0].ready();
      }
    },
    update() {
      almaWet.value = ctx.env.wet;
      const p = ctx.camera.position, scale = detailScale(ctx), t0 = performance.now();
      for (const apron of aprons.values()) {
        const garden = apron.children[0];
        if (garden) garden.visible = Math.hypot(p.x+24,p.z+33) < 110;
      }
      const distance = (b: Built) => Math.max(0, Math.hypot(p.x - b.cx, p.z - b.cz) - b.r);
      while (performance.now() - t0 < (lowJobs.length ? 2 : .4)) { // coarse versions gate tile readiness; detail builds trickle in
        const jobs = lowJobs.length ? lowJobs : detailJobs;
        let index = 0;
        if (jobs === detailJobs) {
          let nearest = 110 * scale; index = -1;
          for (let i = 0; i < jobs.length; i++) {
            const d = distance(jobs[i].landmark);
            if (d < nearest) { nearest = d; index = i; }
          }
        }
        const job = jobs[index];
        if (!job) break;
        try {
          if (!job.tile.live || job.it.next().done) jobs.splice(index, 1)[0].ready();
        } catch (err) {
          jobs.splice(index, 1)[0].ready();
          console.error('[landmark]', job.tile.key, err);
        }
      }
      const cast: THREE.Mesh[] = [];
      for (const [tile, list] of built) for (const b of list) {
        const d = distance(b);
        const fade = b.fade.value = b.detail || b.extra ? b.lod ? detailFade(d, scale) : 1 : 0;
        if (b.detail) b.detail.visible = tile.done && fade > 0;
        if (b.extra) almaUpdate(b.extra, Math.hypot(p.x - b.cx, p.y - ctx.heights.at(b.cx, b.cz) - 2.5, p.z - b.cz), tile.done && fade > 0);
        if (b.lod) {
          b.lod.visible = tile.done && fade < 1;
          if (tile.done && d < SHADOW_RANGE) cast.push(b.lod);
        }
      }
      // The sun can draw all nearby simplified casters in a single submission per cascade.
      for (const light of ctx.scene.children) if (light instanceof SunLight) light.shadow.camera.layers.enable(SHADOW_LAYER);
      if (cast.length !== shadowSources.length || cast.some((m, i) => m !== shadowSources[i])) {
        shadowSources = cast;
        const parts = cast.map((m) => {
          const g = new THREE.BufferGeometry();
          const position = m.geometry.getAttribute('position').clone();
          position.applyMatrix4(m.matrixWorld);
          g.setAttribute('position', position); g.setIndex(m.geometry.index!);
          return g;
        });
        shadow.geometry.dispose();
        shadow.geometry = parts.length ? mergeGeometries(parts)! : new THREE.BufferGeometry();
        shadow.visible = parts.length > 0;
      }
    },
    dispose() {
      for (const tile of built.keys()) this.offTile?.(tile);
      ctx.scene.remove(shadow); shadow.geometry.dispose(); shadowMaterial.dispose();
      ctx.scene.remove(pavingSample); pavingSample.geometry.dispose(); paving.dispose();
      mat?.dispose();
    },
  };
  function* almaJob(t: TileData, rb: Built, lod: boolean) {
    const [ax, az] = ALMA.pos, y = ctx.heights.at(ax, az) + ctx.index.kerb;
    if (lod) {
      const B = new Builder(true, ax, y, az);
      yield* almaMater(B, ax, y, az, true, ctx.solids, t.key, alma?.[2]);
      yield;
      const m = new THREE.Mesh(B.geometry(), almaFarMaterial(rb.fade, ctx.uniforms.uNight, almaWet, y));
      m.position.set(ax, y, az); m.updateMatrixWorld(); m.receiveShadow = true; m.visible = false;
      m.geometry.deleteAttribute('aL'); rb.lod = m; ctx.scene.add(m);
    } else if (alma) {
      rb.extra = yield* almaExtras(ax, y, az, rb.fade, ctx.uniforms.uNight, alma[0], alma[1], almaWet);
      ctx.scene.add(...almaMeshes(rb.extra));
    }
  }
}
