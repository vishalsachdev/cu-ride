import * as THREE from 'three';
import { canvasTex, Geo, putMat, TAU } from './venue_kit';
import { institution } from './venue_mass';
import type { Venue } from './venue_types';
/** local position and height of the highest lidar cell: the tower of a courthouse */
function peak(v: Venue) { let b = { x: 0, z: 0, h: 0 }; for (let x = -v.rad; x <= v.rad; x += 1) for (let z = -v.rad; z <= v.rad; z += 1) { const h = v.top(x, z); if (h > b.h) b = { x, z, h }; } return b; }
const clockFace = () => canvasTex('clock', 256, 256, (c) => { c.fillStyle = '#f1ead8'; c.beginPath(); c.arc(128, 128, 124, 0, TAU); c.fill(); c.strokeStyle = '#2a2a2a'; c.lineWidth = 6; c.stroke(); for (let k = 0; k < 12; k++) { const a = k * TAU / 12; c.lineWidth = k % 3 ? 3 : 8; c.beginPath(); c.moveTo(128 + Math.sin(a) * 104, 128 - Math.cos(a) * 104); c.lineTo(128 + Math.sin(a) * 118, 128 - Math.cos(a) * 118); c.stroke(); } c.lineWidth = 9; c.lineCap = 'round'; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 + Math.sin(2.1) * 64, 128 - Math.cos(2.1) * 64); c.stroke(); c.lineWidth = 6; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 + Math.sin(.3) * 96, 128 - Math.cos(.3) * 96); c.stroke(); });
function clocks(g: Geo, x: number, z: number, y: number, r: number, half: number) {
  const t = clockFace(); putMat('clockMat', new THREE.MeshStandardMaterial({ map: t, roughness: .5 }));
  for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const px = -dz * r, pz = dx * r, cx = x + dx * (half + .08), cz = z + dz * (half + .08); g.faceUV('clockMat', [[cx - px, y - r, cz - pz], [cx + px, y - r, cz + pz], [cx + px, y + r, cz + pz], [cx - px, y + r, cz - pz]], [[0, 0], [1, 0], [1, 1], [0, 1]], [dx, 0, dz]); }
}
/** Champaign County Courthouse, Urbana (1901): stone block with a hip roof and a clock tower. Mass and roof heights from the lidar, clock faces on the tower's four sides. */
export function buildCourthouse(v: Venue, lod: 0 | 1): THREE.Group {
  const g = new Geo(); institution(g, v, lod, { wall: 'sandstone', bay: 3.3, floor: 4.8, win: [.42, .62, .45], arch: true, frame: 0xe8e0cc, roofPitch: 'slate', y0: 1.4 });
  const p = peak(v); if (!lod && p.h > 25) { const half = 3.2; clocks(g, p.x, p.z, p.h - 9, 1.5, half); g.cyl('copper', p.x, p.z, p.h - .3, p.h + 2.6, .25, 6, 'copper', .05); g.lathe('copper', p.x, p.z, [[2.4, p.h - 1.8], [2.0, p.h - .3]], 8, true); }
  return g.build(lod === 0);
}
/** Champaign City Building (1939 art deco): limestone setback tower with narrow vertical window strips */
export function buildCityBuilding(v: Venue, lod: 0 | 1): THREE.Group {
  const g = new Geo(); institution(g, v, lod, { wall: 'limestone', bay: 2.7, floor: 3.9, win: [.38, .72, .5], frame: 0xd8d0bc, S: 1.2, y0: 1.6 });
  return g.build(lod === 0);
}
/** Virginia Theatre (1921): brick auditorium block, limestone front with a projecting marquee and tall blade sign over Park Avenue */
export function buildVirginia(v: Venue, lod: 0 | 1): THREE.Group {
  const g = new Geo(); institution(g, v, lod, { wall: 'brick', bay: 4.2, floor: 5, win: [.2, .35, .7], frame: 0xd8cdb8, S: 1.5 });
  if (!lod) { // front faces south, the +z side of the footprint
    let zf = -1e9, xc = 0; for (const p of v.ring) if (p[1] > zf) { zf = p[1]; xc = p[0]; } const h = Math.min(v.rec.h ?? 12, 13);
    g.box('whitePaint', xc, 4.3, zf + 1.3, 11, 1.1, 2.6, 0, 'whitePaint'); g.box('orange', xc, 5.4, zf + 1.3, 11.2, .25, 2.7, 0, 'orange');
    g.box('orange', xc, 5.4, zf + .3, 1.3, h + 2.5 - 5.4, .55, 0, 'orange'); g.box('whitePaint', xc, 5.4, zf + .55, .5, h + 2.2 - 5.4, .3);
  }
  return g.build(lod === 0);
}
