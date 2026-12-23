import * as THREE from 'three';
import type { P2 } from './venue_kit';
/** One entry of public/data/venues.json (written by tools/venue_data.py) */
export interface VenueRec { name: string; hide: number[]; ring: P2[]; y: number; h?: number; rh?: number | null; far?: string[]; lidar?: { x0: number; z0: number; step: number; w: number; h: number; u: number; d: number[] } }
export interface ExtraRec { k: string; t: string; x: number; z: number; r: number; top: number | null; y: number | null; n: string; hide?: number[] }
/** A venue prepared for builders: all coordinates local to the footprint centre, y = 0 at ground. */
export interface Venue {
  key: string; rec: VenueRec; cx: number; cz: number; y: number; ring: P2[]; /** footprint radius from centre */ rad: number;
  /** lidar surface height above ground at a local point, bilinear; 0 outside the grid */ top(x: number, z: number): number;
  /** terrain height at a local point relative to venue ground, for foundations */ ground(x: number, z: number): number;
  /** centroid of lidar cells above `min` metres, local */ mass(min: number): P2;
  /** azimuth-averaged lidar height by radius around a local point: index i = radius i*step */ radial(cx: number, cz: number, rmax: number, step: number): number[];
}
/** lod 0 = full detail near the player, 1 = a few hundred triangles for the skyline */
export type Builder = (v: Venue, lod: 0 | 1) => THREE.Group;
