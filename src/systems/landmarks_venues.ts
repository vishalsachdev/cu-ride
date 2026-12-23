import { heroReady, isHero } from './landmarks_hero';
import * as THREE from 'three';
import type { Ctx, System, TileData } from '../core/types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { detailFade, detailScale, fadeMaterial, SHADOW_RANGE } from '../landmarks/detail';
import { footprint, sameFootprint, worldRing, type Footprint } from '../landmarks/footprints';
import { DATA } from '../core/world';
import { disposeGroup, preloadKit, setNightUniform } from '../landmarks/venue_kit';
import type { Builder, ExtraRec, Venue, VenueRec } from '../landmarks/venue_types';
import { buildSfc } from '../landmarks/venue_sfc';
import { buildMemorial } from '../landmarks/venue_memorial';
import { buildKrannert } from '../landmarks/venue_krannert';
import { buildCourthouse, buildCityBuilding, buildVirginia } from '../landmarks/venue_civic';
import { buildRoundBarn, buildLongBarn, buildExtras } from '../landmarks/venue_rural';
/** Landmark venues: modelled from OSM footprints and lidar roof heights (public/data/venues.json), shown by distance with two levels of detail. */
const BUILDERS: Record<string, Builder> = {
  sfc: buildSfc, memorial: buildMemorial, krannert: buildKrannert, courthouse: buildCourthouse, citybldg: buildCityBuilding, virginia: buildVirginia,
  // Siebel Center, the Business Instructional Facility, both public libraries and Japan House were built cell by cell from the lidar grid, which cut windows and notched roofs: they are plain
  // generated buildings now. Huff Hall, the Armory and Illinois Terminal are hero models (tools/hero/brick3.py).
  barn1: buildRoundBarn, barn2: buildRoundBarn, barn3: buildRoundBarn, longbarn: buildLongBarn,
};
interface Live {
  v: Venue; shape: Footprint; hi?: THREE.Group; lo: THREE.Group; skyline: THREE.Mesh;
  detailFade: THREE.IUniform<number>; skylineFade: THREE.IUniform<number>; fail?: boolean;
}
export function createLandmarksVenues(ctx: Ctx): System {
  const live: Live[] = [], root = new THREE.Group();
  const skylineMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 });
  let extras: ExtraRec[] = [], extraMesh: THREE.Mesh | undefined;
  const T = ctx.index.tile;
  root.name = 'venues';
  function prepare(key: string, rec: VenueRec): Venue {
    let sx = 0, sz = 0; for (const p of rec.ring) { sx += p[0]; sz += p[1]; } const cx = sx / rec.ring.length, cz = sz / rec.ring.length, ring = rec.ring.map((p) => [p[0] - cx, p[1] - cz] as [number, number]), L = rec.lidar;
    let rad = 0; for (const p of ring) rad = Math.max(rad, Math.hypot(p[0], p[1]));
    const g = (i: number, j: number) => (L && i >= 0 && j >= 0 && i < L.w && j < L.h ? L.d[j * L.w + i] * L.u : 0);
    const top = (x: number, z: number) => { if (!L) return 0; const u = (x + cx - L.x0) / L.step - .5, v = (z + cz - L.z0) / L.step - .5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; };
    return {
      key, rec, cx, cz, y: rec.y, ring, rad, top, ground: (x, z) => ctx.heights.at(x + cx, z + cz) - rec.y,
      mass(min) { let a = 0, b = 0, n = 0; if (L) for (let j = 0; j < L.h; j++) for (let i = 0; i < L.w; i++) if (g(i, j) > min) { a += L.x0 + (i + .5) * L.step; b += L.z0 + (j + .5) * L.step; n++; } return n ? [a / n - cx, b / n - cz] : [0, 0]; },
      radial(px, pz, rmax, step) { const n = Math.ceil(rmax / step), s = new Array(n).fill(0), c = new Array(n).fill(0); if (L) for (let j = 0; j < L.h; j++) for (let i = 0; i < L.w; i++) { const x = L.x0 + (i + .5) * L.step - cx - px, z = L.z0 + (j + .5) * L.step - cz - pz, k = Math.floor(Math.hypot(x, z) / step); if (k < n) { s[k] += g(i, j); c[k]++; } } return s.map((v, k) => (c[k] ? v / c[k] : 0)); },
    };
  }
  function place(v: Venue, group: THREE.Object3D) {
    group.position.set(v.cx, v.y, v.cz);
    group.updateMatrixWorld(true);
    group.traverse((o) => { o.matrixAutoUpdate = false; });
    group.visible = false;
    root.add(group);
  }
  function dress(group: THREE.Group, fade: THREE.IUniform<number>, hi: boolean, skylineFade?: THREE.IUniform<number>) {
    for (const child of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      child.material = fadeMaterial(child.material, hi, fade, skylineFade);
      child.castShadow = false;
    }
  }
  function drop(group: THREE.Group) {
    disposeGroup(group);
    for (const child of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) child.material.dispose();
    root.remove(group);
  }
  return {
    name: 'landmarks_venues',
    async init() {
      setNightUniform(ctx.uniforms.uNight); await Promise.all([preloadKit(), heroReady]);
      const response = await fetch(DATA + 'venues.json');
      if (!response.ok) throw new Error(`venues.json: ${response.status}`);
      const d = await response.json() as { venues: Record<string, VenueRec>; extra: ExtraRec[] };
      for (const [key, rec] of Object.entries(d.venues)) {
        const builder = BUILDERS[key];
        if (!builder || isHero(key)) continue; // a hero model stands here: it draws, hides and collides itself
        const v = prepare(key, rec), shape = footprint(rec.ring);
        const detailFade = { value: 0 }, skylineFade = { value: 0 };
        try {
          const lo = builder(v, 1);
          const skyline = new THREE.Mesh(silhouette(lo), fadeMaterial(skylineMaterial, false, skylineFade));
          dress(lo, detailFade, false, skylineFade);
          place(v, lo); place(v, skyline);
          live.push({ v, shape, lo, skyline, detailFade, skylineFade });
        } catch (err) {
          console.error('[venue ' + key + ']', err);
        }
      }
      extras = d.extra;
      if (extras.length) {
        const groups = buildExtras(extras, ctx);
        extraMesh = new THREE.Mesh(silhouette(groups), skylineMaterial);
        disposeGroup(groups);
        root.add(extraMesh);
      }
      ctx.scene.add(root);
    },
    onTile(t: TileData) {
      const seg: number[] = [], nearby = live.filter(({ shape: s }) =>
        Math.abs(s.x - t.ox - T / 2) <= T / 2 + s.w / 2 + 16 &&
        Math.abs(s.z - t.oz - T / 2) <= T / 2 + s.d / 2 + 16);
      for (const b of t.meta.b) {
        const ring = worldRing(b.p, t.ox, t.oz, .01);
        if (ring.length < 3) continue;
        const shape = footprint(ring);
        if (nearby.some((l) => replaces(l, b.i, shape)) || extras.some((e) =>
          Math.hypot(shape.x - e.x, shape.z - e.z) < Math.max(2, e.r * .5) &&
          (e.hide?.includes(b.i) || Math.abs(Math.max(shape.w, shape.d) - 2 * e.r) < Math.max(2, e.r * .3)))) {
          ctx.hidden.add(b.i);
        }
      }
      for (const { v } of nearby) {
        const r = v.rec.ring;
        for (let i = 0; i < r.length; i++) {
          const a = r[i], b = r[(i + 1) % r.length], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
          if (Math.floor(mx / T) === t.tx && Math.floor(mz / T) === t.tz) seg.push(a[0], a[1], b[0], b[1]);
        }
      }
      if (seg.length) ctx.solids.addSegments(t.key, 'venues', seg);
    },
    update() {
      const p = ctx.camera.position, scale = detailScale(ctx);
      let next: Live | undefined, nearest = Infinity;
      for (const l of live) {
        const dx = Math.max(0, Math.abs(p.x - l.shape.x) - l.shape.w / 2);
        const dz = Math.max(0, Math.abs(p.z - l.shape.z) - l.shape.d / 2);
        const d = Math.hypot(dx, dz);
        if (!l.hi && !l.fail && d < 110 * scale && d < nearest) { next = l; nearest = d; }
        if (l.hi && d > 170 * scale) { drop(l.hi); l.hi = undefined; }
        l.detailFade.value = l.hi ? detailFade(d, scale) : 0;
        // Keep facade patterns and finer roof geometry until they occupy only a small area on screen.
        l.skylineFade.value = 1 - THREE.MathUtils.smoothstep(d / scale, 220, 320);
        if (l.hi) l.hi.visible = l.detailFade.value > 0;
        l.lo.visible = l.detailFade.value < 1 && l.skylineFade.value > 0;
        l.skyline.castShadow = d < SHADOW_RANGE;
        l.skyline.visible = l.skylineFade.value < 1 || l.skyline.castShadow;
      }
      if (next) {
        try {
          const g = BUILDERS[next.v.key](next.v, 0);
          dress(g, next.detailFade, true);
          place(next.v, g); next.hi = g;
        } catch (err) {
          next.fail = true;
          console.error('[venue ' + next.v.key + ']', err);
        }
      }
    },
    dispose() {
      for (const l of live) {
        if (l.hi) drop(l.hi);
        drop(l.lo);
        l.skyline.geometry.dispose(); (l.skyline.material as THREE.Material).dispose();
      }
      extraMesh?.geometry.dispose();
      skylineMaterial.dispose();
      ctx.scene.remove(root);
    },
  };
}

/** Replacements use the measured outline. The old index is a fallback for alternate
 * source outlines and for the adjoining section of Memorial Stadium. */
function replaces(l: Live, id: number, s: Footprint) {
  const a = l.shape;
  if (sameFootprint(a, s)) return true;
  if (!l.v.rec.hide.includes(id)) return false;
  const x = Math.abs(a.x - s.x), z = Math.abs(a.z - s.z);
  return x < Math.max(3, a.w * .15) && z < Math.max(3, a.d * .15) && s.area > a.area * .55 && s.area < a.area * 1.6 ||
    l.v.key === 'memorial' && x < a.w / 2 + s.w / 2 + 4 && z < a.d / 2 + s.d / 2 + 4;
}

function silhouette(root: THREE.Group) {
  const parts: THREE.BufferGeometry[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const src = o.geometry as THREE.BufferGeometry, mat = o.material as THREE.MeshStandardMaterial;
    const g = new THREE.BufferGeometry();
    const positions = src.getAttribute('position').clone(), normals = src.getAttribute('normal').clone();
    const colors = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) mat.color.toArray(colors, i * 3);
    g.setAttribute('position', positions); g.setAttribute('normal', normals);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3)); g.setIndex(src.index!.clone());
    g.applyMatrix4(o.matrixWorld);
    parts.push(g);
  });
  return parts.length ? mergeGeometries(parts)! : new THREE.BufferGeometry();
}
