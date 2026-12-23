import * as THREE from 'three';
import { Geo } from './venue_kit';
import { massing } from './venue_mass';
import type { Venue } from './venue_types';
/** Krannert Center for the Performing Arts (Abramovitz, 1969): four auditoria as heavy banded-concrete volumes. Volumes and roof heights are the lidar surface. */
export function buildKrannert(v: Venue, lod: 0 | 1): THREE.Group {
  const g = new Geo(), m = massing(g, v, { S: lod ? 4 : 1.5, T: .9, wall: () => 'board', flat: 'roofGravel', pitch: 'roofGravel', min: 2.5, q: .5 });
  if (!lod) {
    // concrete string courses at each floor line: thin projecting bands on the outermost walls read as the formwork joints
    for (let j = 0; j < m.nw; j++) for (let i = 0; i < m.nu; i++) {
      if (m.gone(i, j)) continue; const h = m.hAt(i, j); if (h < 8) continue;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (m.gone(i + di, j + dj)) {
        const [cx, cz] = m.toW(m.u0 + (i + .5 + di * .5) * m.S, m.w0 + (j + .5 + dj * .5) * m.S), rot = m.a + (dj ? 0 : Math.PI / 2);
        for (const y of [4.5, 9]) if (y < h - .5) g.box('concrete', cx + di * .1, y, cz + dj * .1, dj ? m.S : .5, .35, di ? m.S : .5, dj ? m.a : m.a);
        void rot;
      }
    }
  }
  return g.build(lod === 0);
}
