import * as THREE from 'three';
import { Geo, TAU } from './venue_kit';
import { massing } from './venue_mass';
import type { ExtraRec, Venue } from './venue_types';
import type { Ctx } from '../core/types';
/** Dairy Experimental round barns: red plank walls, white eave band, conical roof with a ventilator cupola. Eave and rise come from the building record. */
export function buildRoundBarn(v: Venue, lod: 0 | 1): THREE.Group {
  const g = new Geo(), rh = v.rec.rh ?? 4.5, eave = Math.max(3, (v.rec.h ?? 10) - rh), n = lod ? 12 : v.ring.length, r = v.rad;
  const ring = Array.from({ length: n }, (_, k) => [Math.sin(TAU * k / n) * r, Math.cos(TAU * k / n) * r] as [number, number]);
  g.prism('woodRed', ring, -1.5, eave, null); g.pyramid('slate', 0, eave, 0, r + .5, rh, n, 0, .6);
  if (!lod) { g.prism('whitePaint', ring.map((p) => [p[0] * 1.015, p[1] * 1.015] as [number, number]), eave - .6, eave, null); g.cyl('woodRed', 0, 0, eave + rh - .5, eave + rh + 2.2, 1.5, 10, null); g.pyramid('slate', 0, eave + rh + 2.2, 0, 1.9, 1.5, 10, 0, 0); g.box('door', 0, 0, r - .1, 2.6, 3, .3); }
  return g.build(lod === 0);
}
/** the long dairy barn next to them: gambrel mass from lidar in barn red with a metal roof */
export function buildLongBarn(v: Venue, lod: 0 | 1): THREE.Group { const g = new Geo(); massing(g, v, { S: lod ? 4 : 1.2, T: 1.8, wall: () => 'woodRed', flat: 'metal', pitch: 'metal', min: 2 }); return g.build(lod === 0); }
/** grain silos, storage tanks and water towers mapped in OSM: plain cylinders at their footprints, heights from lidar where it saw them */
export function buildExtras(list: ExtraRec[], ctx: Ctx): THREE.Group {
  const g = new Geo(); const out = new THREE.Group();
  for (const e of list) {
    const y = ctx.heights.at(e.x, e.z), rr = Math.max(1.2, e.r), h = e.top && e.top > 4 ? e.top : e.t === 'silo' ? 26 : e.t === 'water_tower' ? 36 : 10, gg = new Geo();
    if (e.t === 'water_tower') { const leg = h * .6, tr = Math.max(rr, 5); for (let k = 0; k < 6; k++) { const a = TAU * k / 6; gg.cyl('steel', Math.sin(a) * tr * .8, Math.cos(a) * tr * .8, 0, leg, .35, 6, null); } gg.lathe('whitePaint', 0, 0, [[tr * .6, leg], [tr, leg + 1], [tr, h - 3], [tr * .5, h - .8], [.3, h + 1.2]], 20, true); }
    else if (e.t === 'silo') { gg.cyl('concrete', 0, 0, -1, h, rr, 16, null); gg.lathe('concreteDark', 0, 0, [[rr, h], [rr * .8, h + rr * .35], [rr * .3, h + rr * .6], [0, h + rr * .65]], 16, true); }
    else { gg.cyl('steel', 0, 0, -1, h, rr, 20, 'steel'); }
    const grp = gg.build(false); grp.position.set(e.x, y, e.z); out.add(grp);
  }
  void g; return out;
}
