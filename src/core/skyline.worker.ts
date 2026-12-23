import { within } from './deadline';
import { spatialOrder } from './spatial';
import * as THREE from 'three';
import { readCut } from './cut';
import { footprint, sameFootprint, worldRing, type Footprint } from '../landmarks/footprints';
import type { VenueRec } from '../landmarks/venue_types';

export interface SkylineJob {
  base: string; tile: number; x: number; z: number;
  skip?: number;
  landmarks: { slug: string; ring: number[] }[];
}
export interface MassBatch {
  through: number;
  positions: Float32Array; normals: Float32Array; colors: Float32Array; seeds: Float32Array; indices: Uint32Array;
  rows: { start: number; end: number; min: number[]; max: number[]; tile: string; hero?: string; shape?: Footprint }[];
}
const BLOCK = 1024;
const hash = (a: number, b: number) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };

function contains(shape: Footprint, x: number, z: number) {
  const pts = shape.points;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = pts[i], [c, d] = pts[j];
    if ((b > z) !== (d > z) && x < (c - a) * (z - b) / (d - b) + a) inside = !inside;
  }
  return inside;
}

async function build({ base, tile: T, x, z, landmarks, skip = 0 }: SkylineJob) {
  const tileKey = (x: number, z: number) => Math.floor(x / T) + '_' + Math.floor(z / T);
  // Venue matching is optional. Use it only if ready alongside the city.
  let replacements: Awaited<ReturnType<typeof venueFootprints>> = [];
  void venueFootprints(base).then(v => { replacements = v; });
  const {meta} = await within(12000,signal => readCut(base + 'far.cut',signal));
  let cursor = 0;
  const heroes = landmarks.filter(d => d.ring.length >= 6).map(d => ({
    slug: d.slug, shape: footprint(worldRing(d.ring, 0, 0, 1)),
  }));
  const lin = (a: number[]) => a.map((v) => Math.pow(v, 2.2)), tall = [[0.55, 0.3, 0.22], [0.5, 0.47, 0.42], [0.72, 0.68, 0.6], [0.45, 0.42, 0.4]].map(lin), low = [[0.74, 0.68, 0.54], [0.82, 0.82, 0.8], [0.56, 0.6, 0.62], [0.46, 0.52, 0.43], [0.6, 0.34, 0.25], [0.72, 0.62, 0.44]].map(lin);

  // Bound both the upload and the number of spatial leaves handed to a frame.
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], seeds: number[] = [], massIndices: number[] = [];
  type Group = { bounds: THREE.Box3; tile: string; hero?: string; shape?: Footprint; ranges: number[] };
  const groups = new Map<string, Group>();
  function flush(through: number) {
    if (!groups.size) return;
    const rows: MassBatch['rows'] = [], indices = new Uint32Array(massIndices.length);
    let end = 0;
    for (const { bounds, tile, hero, shape, ranges } of spatialOrder([...groups.values()])) {
      const start = end;
      for (let j = 0; j < ranges.length; j += 2)
        for (let i = ranges[j]; i < ranges[j + 1]; i++) indices[end++] = massIndices[i];
      rows.push({ start, end, min: bounds.min.toArray(), max: bounds.max.toArray(), tile, hero, shape });
    }
    const batch: MassBatch = { through, positions: new Float32Array(positions), normals: new Float32Array(normals),
      colors: new Float32Array(colors), seeds: new Float32Array(seeds), indices, rows };
    postMessage(batch, [batch.positions.buffer, batch.normals.buffer, batch.colors.buffer, batch.seeds.buffer, indices.buffer]);
    positions.length = normals.length = colors.length = seeds.length = massIndices.length = 0;
    groups.clear();
  }
  const distance = (k: string) => {
    const [i, j] = k.split('_').map(Number);
    return Math.hypot((i + .5) * BLOCK - x, (j + .5) * BLOCK - z);
  };
  const blocks = Object.entries(meta) as [string, number[][]][];
  for (const [k, bs] of blocks.sort(([a], [b]) => distance(a) - distance(b))) {
    const [kx, kz] = k.split('_').map(Number);
    for (let row = 0; row < bs.length; row++) {
      if (++cursor <= skip) continue;
      const b = bs[row], [h, y, r, gg, bb] = b;
      const points = worldRing(b, kx * BLOCK, kz * BLOCK, .1, 5);
      if (points.length < 3) continue;
      const shape = footprint(points);
      if (shape.area < 1) continue;
      const venue = replacements.find(v => sameFootprint(shape, v.shape) ||
        (v.ids.has(k + ':' + row) && listedVenueFootprint(shape, v.shape)));
      const hero = heroes.find(v => sameFootprint(shape, v.shape) || contains(v.shape, shape.x, shape.z))?.slug ??
        (venue && landmarks.find(d => d.slug === venue.slug)?.slug);
      if (venue && !hero) continue;
      if (groups.size >= 100 || seeds.length + points.length * 5 > 32000) flush(cursor-1);
      const sd = hash(b[5], b[6]), pal = h > 9 ? tall : low, wall = pal[Math.floor(sd * pal.length) % pal.length];
      const roof = [r, gg, bb].map((v) => Math.pow(v / 255, 2.2));
      const ring = (shape.ccw ? points : points.slice().reverse()).map(([x, z]) => new THREE.Vector2(x, z));
      const bounds = new THREE.Box3(), start = massIndices.length, bottom = y - 2;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], l = a.distanceTo(b), o = positions.length / 3;
        if (!l) continue;
        const nx = (b.y - a.y) / l, nz = -(b.x - a.x) / l;
        bounds.expandByPoint(new THREE.Vector3(a.x, bottom, a.y));
        bounds.expandByPoint(new THREE.Vector3(a.x, y + h, a.y));
        positions.push(a.x, bottom, a.y, b.x, bottom, b.y, b.x, y + h, b.y, a.x, y + h, a.y);
        for (let j = 0; j < 4; j++) { normals.push(nx, 0, nz); colors.push(...wall); seeds.push(sd); }
        massIndices.push(o, o + 2, o + 1, o, o + 3, o + 2);
      }
      const o = positions.length / 3;
      for (const v of ring) { positions.push(v.x, y + h, v.y); normals.push(0, 1, 0); colors.push(...roof); seeds.push(sd); }
      for (const [ia, ib, ic] of THREE.ShapeUtils.triangulateShape(ring, [])) {
        const a = ring[ia], b = ring[ib], c = ring[ic];
        const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if (cross > 0) massIndices.push(o + ia, o + ic, o + ib);
        else if (cross < 0) massIndices.push(o + ia, o + ib, o + ic);
      }
      const tile = tileKey(shape.x, shape.z);
      const crossing = tileKey(bounds.min.x - 2, bounds.min.z - 2) !== tileKey(bounds.max.x + 2, bounds.max.z + 2);
      const key = crossing || hero ? k + ':' + row : Math.floor(shape.x * 2 / T) + '_' + Math.floor(shape.z * 2 / T);
      let group = groups.get(key);
      if (!group) {
        group = { tile, bounds, hero, ranges: [], shape: crossing ? { ...shape, points: [] } : undefined };
        groups.set(key, group);
      } else group.bounds.union(bounds);
      group.ranges.push(start, massIndices.length);
    }
  }
  flush(cursor);
}

self.onmessage = (e: MessageEvent<SkylineJob>) => {
  void build(e.data).then(() => postMessage(null), err => postMessage(String(err)));
};

async function venueFootprints(base: string, retry = true): Promise<{slug:string;shape:Footprint;ids:Set<string>}[]> {
  try {
    const response = await fetch(base + 'venues.json',{signal:AbortSignal.timeout(2500)});
    if (!response.ok) throw new Error(String(response.status));
    const d = await response.json() as { venues: Record<string, VenueRec>; far?: string[] };
    const ids = new Set(d.far ?? []);
    return Object.entries(d.venues).map(([slug, v]) => ({ slug, shape: footprint(v.ring), ids: v.far ? new Set(v.far) : ids }));
  } catch (err) {
    if (retry) {
      await new Promise(resolve => setTimeout(resolve,300));
      return venueFootprints(base,false);
    }
    console.warn('[far] venue footprints unavailable', err);
    return [];
  }
}

/** An indexed record may use a simplified or alternate source outline. A spatial check
 * still prevents an old index from hiding an unrelated building after a rebuild. */
function listedVenueFootprint(a: Footprint, b: Footprint) {
  return Math.abs(a.x - b.x) < Math.max(3, b.w * .15) &&
    Math.abs(a.z - b.z) < Math.max(3, b.d * .15) &&
    a.area > b.area * .55 && a.area < b.area * 1.6;
}
