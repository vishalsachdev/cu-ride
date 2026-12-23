import * as THREE from 'three';
import { Geo, TAU, type V3 } from './venue_kit';
import type { Venue } from './venue_types';
/** State Farm Center (Assembly Hall, Harrison & Abramovitz, 1963): a 122 m concrete saucer on a ring of piers over a glazed concourse.
 *  Dome profile comes from the lidar (azimuth-averaged around the dome centre), the podium from the OSM/Overture footprint. */
export function buildSfc(v: Venue, lod: 0 | 1): THREE.Group {
  const g = new Geo(), [dx, dz] = v.mass(8), STEP = 2, RR = 61.5, PODIUM = 3.4;
  // measured crown-to-rim profile, lightly smoothed and kept falling outward so lidar noise does not make ripples
  const raw = v.radial(dx, dz, 64, STEP), [c0, c2, c4] = fit(raw.slice(0, 29).map((h, i) => [i * STEP, h]));
  const H = (r: number) => c0 + c2 * r * r + c4 * r ** 4, hRim = H(RR);
  const N = lod ? 48 : 144, rows = lod ? 10 : 34, FOLDS = 48;
  // roof top: smooth saucer with a shallow radial fold pattern (the underside of the real plates shows as ribs)
  const top: V3[][] = [], under: V3[][] = [];
  for (let i = 0; i <= rows; i++) { const t = i / rows, r = RR * (t < .5 ? t * 1.2 : .6 + (t - .5) * .8), toprow: V3[] = [], bot: V3[] = []; for (let j = 0; j <= N; j++) { const a = TAU * j / N, ph = (j * FOLDS / N) % 1, tri = Math.abs(ph - .5) * 2, fold = lod ? 0 : (tri - .5) * .06 * Math.min(1, r / 20), h = H(r) + fold; toprow.push([dx + Math.sin(a) * r, h, dz + Math.cos(a) * r]); bot.push([dx + Math.sin(a) * r, h - 1.1 - (r > 50 ? (r - 50) * .12 : 0), dz + Math.cos(a) * r]); } top.push(toprow); under.push(bot); }
  g.surf('saucer', top); g.surf('concreteDark', under, true);
  // fascia: the thick rim of the saucer
  g.lathe('concrete', dx, dz, [[RR, hRim - 2.3], [RR + .3, hRim - 1.7], [RR + .3, hRim - .1], [RR, hRim]], N, true);
  // podium (concourse roof level) following the real footprint
  g.prism('brick', v.ring, -5, PODIUM, 'concrete');
  // glazed drum between podium and dome underside, set back inside the piers
  g.lathe('glass', dx, dz, [[RR - 5.5, PODIUM], [RR - 5.5, hRim - 3.5]], lod ? 24 : 96, true);
  if (!lod) {
    for (let k = 0; k < 96; k++) { const a = TAU * k / 96; g.box('concreteDark', dx + Math.sin(a) * (RR - 5.6), PODIUM, dz + Math.cos(a) * (RR - 5.6), .5, hRim - 3.5 - PODIUM, .5, a); } // mullions
    // 48 tapered piers carry the rim: slim at the foot, broad where they meet the saucer
    for (let k = 0; k < 48; k++) { const a = TAU * (k + .5) / 48, r = RR - 2.2; g.loft('concrete', dx + Math.sin(a) * r, dz + Math.cos(a) * r, PODIUM, hRim - 2.2, [.9, 1.6], [1.9, 3.4], a); }
    // roof ring beam shadow line and a low parapet lantern at the crown
    g.cyl('concreteDark', dx, dz, H(0) - .05, H(0) + .5, 4.5, 24, 'concrete');
    // stairs towers at four compass points on the podium: short brick cores with canopies
    for (let k = 0; k < 4; k++) { const a = TAU * k / 4 + Math.PI / 4, r = RR + 4; g.box('brick', dx + Math.sin(a) * r, PODIUM, dz + Math.cos(a) * r, 7, 5, 5, a, 'concreteDark'); }
  } else g.cyl('concrete', dx, dz, H(0), H(0) + .4, 4.5, 8, 'concrete');
  return g.build(lod === 0);
}

/** least squares h = c0 + c2 r^2 + c4 r^4: a smooth saucer through the noisy lidar profile */
function fit(pts: number[][]): [number, number, number] {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0];
  for (const [r, h] of pts) { const f = [1, r * r, r ** 4]; for (let i = 0; i < 3; i++) { B[i] += f[i] * h; for (let j = 0; j < 3; j++) A[i][j] += f[i] * f[j]; } }
  for (let i = 0; i < 3; i++) { for (let k = i + 1; k < 3; k++) { const m = A[k][i] / A[i][i]; for (let j = i; j < 3; j++) A[k][j] -= m * A[i][j]; B[k] -= m * B[i]; } }
  const x = [0, 0, 0]; for (let i = 2; i >= 0; i--) { let t = B[i]; for (let j = i + 1; j < 3; j++) t -= A[i][j] * x[j]; x[i] = t / A[i][i]; } return x as [number, number, number];
}
