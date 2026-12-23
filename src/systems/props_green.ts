import data from '../../pipeline/street_green.json';
import type { TileData } from '../core/types';

type Road = [startX: number, endX: number, startZ: number, slope: number, halfWidth: number];
export interface GreenTile {
  road: Road[];
  corners?: [x: number, z: number, radius: number][];
  pits?: [x: number, z: number][];
  green?: [startX: number, endX: number, minOffset: number, maxOffset: number][];
  dashes?: [number, number, number, number][];
  bars?: [number, number, number, number][];
  symbols?: [x: number, side: number, type: number][];
  wires?: [number, number, number, number, number][];
  beds?: [number, number][];
  furniture?: [kind: 'green_bollard' | 'green_planter' | 'green_bin' | 'green_recycle' | 'green_slim', x: number, z: number][];
  rails?: [x0: number, z0: number, x1: number, z1: number][];
}

const tiles = data.tiles as unknown as Record<string, GreenTile>;
const first = data.junctions.First[0], wright = data.junctions.Wright[0];
export const greenStreetBounds = [first, wright] as const;

/** The bundled copy keeps existing or unpatched tiles usable. */
export function greenTile(t: TileData): GreenTile | undefined {
  const patched = (t.meta as typeof t.meta & { gs?: GreenTile & { version: number } }).gs;
  return patched?.version === data.version ? patched : tiles[t.key];
}

export function greenRoadAt(x: number, z: number, verge = 0) {
  if (x < first || x > wright || z < -64 - verge || z > -27 + verge) return;
  const row = tiles[Math.floor(x / 256) + '_-1']?.road.find((r) => x >= r[0] && x <= r[1]);
  if (!row) return;
  const centre = row[2] + (x - row[0]) * row[3];
  return Math.abs(z - centre) <= row[4] + verge ? { centre, slope: row[3], halfWidth: row[4] } : undefined;
}

export const GREEN_LANTERN = { height: 7.32, reach: 2.64 };

/** Existing generic utility links are inferred from proximity. Require evidence where they cross this corridor. */
export function crossesGreenStreet(ax: number, az: number, bx: number, bz: number) {
  if (Math.max(ax, bx) < first || Math.min(ax, bx) > wright || Math.max(az, bz) < -64 || Math.min(az, bz) > -27) return false;
  if (ax > bx) { [ax, bx] = [bx, ax]; [az, bz] = [bz, az]; }
  if (ax === bx) {
    const road = greenRoadAt(ax, (az + bz) / 2, Math.abs(bz - az) / 2 + 2);
    return !!road;
  }
  const slope = (bz - az) / (bx - ax);
  return Object.values(tiles).some((tile) => tile.road.some(([start, end, z, rise, half]) => {
    const x0 = Math.max(ax, start), x1 = Math.min(bx, end);
    if (x0 > x1) return false;
    const d0 = az + (x0 - ax) * slope - z - (x0 - start) * rise;
    const d1 = d0 + (x1 - x0) * (slope - rise);
    return Math.min(d0, d1) <= half + 2 && Math.max(d0, d1) >= -half - 2;
  }));
}

export const greenJunctions = data.junctions;
export const GREEN_VERGE = 2.65, SHOP_VERGE = 4.25; // outer limit of the estimated furniture strip, including pits

/** Paved depth behind the kerb, every 2 m of the tile: [north, south] pairs, metres from the kerb line.
 * Normally the furniture strip. Where the map leaves a ribbon of lawn under 2.2 m wide between that strip
 * and the mapped walk, the paving runs through to the walk: such ribbons are drawing gaps, not lawns. */
const VERGE_STEP = 2;
export function greenVerge(t: TileData, street: GreenTile) {
  const n = 256 / VERGE_STEP, out = new Float32Array(n * 2);
  const cls = (x: number, z: number) => x < 0 || x >= 256 || z < 0 || z >= 256 ? 255 : t.sf[Math.floor(z) * 256 + Math.floor(x)];
  for (let i = 0; i < n; i++) {
    const x = (i + .5) * VERGE_STEP, wx = t.ox + x, base = wx >= greenJunctions.Fourth[0] ? SHOP_VERGE : GREEN_VERGE;
    out[i * 2] = out[i * 2 + 1] = base;
    const row = street.road.find((r) => wx >= r[0] && wx <= r[1]);
    if (!row) continue;
    const centre = row[2] + (wx - row[0]) * row[3] - t.oz;
    for (const side of [0, 1]) {
      let lawn = false;
      for (let d = base - .5; d < base + 2.2; d += .25) {
        const c = cls(x, centre + (side ? 1 : -1) * (row[4] + d));
        if (c === 7 || c === 8) lawn = true;
        else if (lawn && c >= 4 && c <= 6) { out[i * 2 + side] = d + .7; break; }
        else if (lawn) break;
      }
    }
  }
  // One answer per stretch: a station that differs from both neighbours follows them, so beds end square and not in teeth.
  for (let pass = 0; pass < 2; pass++) {
    const old = out.slice();
    for (let i = 4; i < out.length - 4; i++) out[i] = [old[i - 4], old[i - 2], old[i], old[i + 2], old[i + 4]].sort((a, b) => a - b)[2];
  }
  return out;
}

/** Keep the grass blades off the paved verge and out of the mulch. Both walk
 * and lawn are high classes. Never change a kerb, driveway, road or crossing. */
export function paveGreenVerge(t: TileData, street: GreenTile, verge = greenVerge(t, street)) {
  function pave(x: number, z: number) {
    if (x < 0 || x >= 256 || z < 0 || z >= 256) return;
    const i = z * 256 + x;
    if (t.sf[i] === 7 || t.sf[i] === 8) t.sf[i] = 5;
  }
  for (const [a, b, z, slope, half] of street.road) {
    for (let x = Math.ceil(a - .5); x + .5 < b; x++) {
      const mid = z + (x + .5 - a) * slope - t.oz, i = Math.min(127, Math.max(0, Math.floor((x - t.ox) / VERGE_STEP))) * 2;
      for (let j = Math.ceil(mid - half - verge[i] - .5); j + .5 <= mid + half + verge[i + 1]; j++) pave(x - t.ox, j);
    }
  }
  for (const [x, z] of street.pits ?? []) {
    for (let i = Math.floor(x - .78); i <= x + .78; i++)
      for (let j = Math.floor(z - .78); j <= z + .78; j++) pave(i - t.ox, j - t.oz);
  }
}
