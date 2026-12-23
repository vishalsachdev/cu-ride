import * as THREE from 'three';
/**
 * Boughs of the conifers. A bough is one thing: a stem with sprays of needles that start on it (or on the spray before them), so nothing hangs loose, and the shader can draw a whole bough back at once.
 * Six growth forms, two per habit: Norway and blue spruce, white and Austrian pine, arborvitae and juniper. General botany only: boughs in whorls round one leader; spruce to the ground with hanging twigs; pine in open tiers
 * with brushes at the shoot ends; arborvitae in upright flat fans.
 */
type V = THREE.Vector3;
export interface Spray { /** foot, on the bough */ at: V; /** long axis */ ax: V; /** flat side */ face: V; /** for the light */ n: V; size: number; /** share of the sky it sees */ ao: number; /** place along the bough, 0 to 1 */ t: number; /** a comb of hanging twigs: ax runs along the bough, the twigs hang below it */ comb?: number }
export interface Bough { pts: V[]; rad: number[]; sprays: Spray[] }
interface Form {
  /** boughs, boughs per whorl, lowest one (share of the height) */ n: number; whorl: number; low: number;
  /** start angle from vertical at the foot and at the top of the crown, sag and lift of the tip (shares of the length) */ a: [number, number]; sag: number; lift: number;
  /** crown radius at t = 0..1 of the crown's height, share of R */ env(t: number): number;
  /** metres between side sprays, first one at this share of the bough, half width of a bough as a share of its length */ step: number; from: number; wide: number;
  /** side sprays: angle to the bough, how far they droop (+) or rise (-) */ out: number; droop: number;
  /** hanging (or, for pine, upright) twigs per metre and their size */ hang: number; hs: number; up?: boolean; /** all sprays stand upright in fans */ fan?: boolean; rough: number;
}
const FORMS: Record<string, Form> = {
  norway: { n: 92, whorl: 5, low: .03, a: [1.62, .75], sag: .2, lift: .2, env: (t) => Math.pow(1 - t, .85) * Math.min(1, .86 + t * 2), step: .3, from: .08, wide: .3, out: .82, droop: .22, hang: 1.9, hs: 1.25, rough: .16 },
  blue: { n: 102, whorl: 6, low: .025, a: [1.48, .7], sag: .05, lift: .08, env: (t) => Math.pow(1 - t, .92) * Math.min(1, .9 + t * 2), step: .28, from: .08, wide: .3, out: .8, droop: .04, hang: 1.7, hs: .85, rough: .08 },
  white: { n: 64, whorl: 5, low: .12, a: [1.5, .7], sag: .06, lift: .12, env: (t) => Math.min(1, Math.pow((1 - t) / .7, .8)) * Math.min(1, .78 + t * 1.6), step: .42, from: .12, wide: .3, out: .85, droop: -.06, hang: 1.1, hs: .85, up: true, rough: .26 },
  austrian: { n: 47, whorl: 4, low: .15, a: [1.42, .55], sag: .02, lift: .2, env: (t) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t - .38) / .64, 2.3)), .55), step: .46, from: .12, wide: .28, out: .8, droop: -.3, hang: 1.1, hs: .9, up: true, rough: .15 },
  arborvitae: { n: 110, whorl: 7, low: .012, a: [1.5, .3], sag: -.1, lift: .1, env: (t) => Math.pow(1 - t, .62) * Math.min(1, .8 + t * 2.4), step: .165, from: .02, wide: 0, out: .5, droop: -.8, hang: 0, hs: 0, fan: true, rough: .07 },
  juniper: { n: 108, whorl: 4, low: .015, a: [1.4, .35], sag: -.1, lift: .25, env: (t) => Math.pow(1 - t, .5) * Math.min(1, .7 + t * 2), step: .175, from: .02, wide: 0, out: .5, droop: -.6, hang: 0, hs: 0, fan: true, rough: .3 },
};
export type FormName = keyof typeof FORMS;
const UP = new THREE.Vector3(0, 1, 0);
/** all boughs of one tree, from the ground up. axis: the trunk's axis at a height; card: size of a spray, m; tr: trunk radius */
export function* boughs(form: string, H: number, R: number, tr: number, card: number, axis: (y: number) => V, r: () => number): Generator<Bough> {
  const F = FORMS[form], gold = 2.399963, whorls = Math.ceil(F.n / F.whorl), ph = [r() * 6.28, r() * 6.28];
  const lobe = (y: number, az: number) => 1 + F.rough * (.6 * Math.sin(2 * az + ph[0] + y * .9) + .5 * Math.sin(3 * az + ph[1] - y * 1.7));
  for (let i = 0; i < F.n; i++) {
    const w = Math.floor(i / F.whorl), k = i % F.whorl, tt = (w + (k / F.whorl) * .55 + r() * .2) / whorls, y = H * (F.low + (.985 - F.low) * Math.pow(tt, .94)), t = Math.min(.99, (y / H - F.low) / (1 - F.low));
    const az = w * gold * 1.3 + (k / F.whorl) * 6.2832 + (r() - .5) * .5, a = F.a[0] + (F.a[1] - F.a[0]) * Math.pow(t, F.fan ? 1 : 1.6) + (r() - .5) * .12;
    const reach = Math.max(.22, Math.min(R * 1.04, R * F.env(t) * lobe(y, az) * (1 - F.rough * .7 + F.rough * 1.3 * r())) - card * .45), L = Math.max(.25, Math.min(reach / Math.max(.5, Math.sin(a)), (H * 1.005 - y) / Math.max(.05, Math.cos(a) + F.lift - F.sag) - card * .3)), rise = Math.cos(a), run = Math.sin(a), turn = (r() - .5) * .25;
    const base = axis(y), pts: V[] = [], dirs: V[] = [], m = L > 3 ? 3 : L > 1.3 ? 2 : 1;
    const place = (s: number) => { const q = az + turn * s; return new THREE.Vector3(base.x + Math.cos(q) * run * L * s, Math.max(.12, base.y + L * (rise * s - F.sag * s * s + F.lift * s * s * s)), base.z + Math.sin(q) * run * L * s); };
    const dirAt = (s: number) => place(Math.min(1, s + .05)).sub(place(Math.max(0, s - .05))).normalize();
    for (let j = 0; j <= m; j++) { pts.push(place(j / m)); dirs.push(dirAt(j / m)); }
    const r0 = Math.max(.014, Math.min(tr * .3, .011 * L + .008)), rad = pts.map((_, j) => Math.max(.007, r0 * (1 - .8 * j / m))), sprays: Spray[] = [];
    const crown = R * F.env(t) + .3, sky = (p: V, k2 = 1) => { const f = Math.min(1, Math.hypot(p.x, p.z) / crown); return Math.min(1, (.4 + .6 * Math.pow(f, .9)) * (.85 + .15 * Math.min(1, p.y / (H * .35))) * k2); };
    const add = (at: V, ax: V, face: V, size: number, s: number, light: V, k2 = 1) => { ax.normalize(); face.addScaledVector(ax, -face.dot(ax)); if (face.lengthSq() < 1e-3) face.set(ax.z, 0, -ax.x); const end = at.clone().addScaledVector(ax, size * .7); sprays.push({ at, ax, face: face.normalize(), n: light.normalize(), size, ao: sky(end, k2), t: s }); };
    const J = (v: number) => (r() - .5) * v, out = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    let e = r() < .5 ? -1 : 1; const cnt = Math.max(2, Math.round(L * (1 - F.from) / F.step));
    for (let c = 0; c < cnt; c++, e = -e) {
      const s = F.from + (1 - F.from) * (c + .3 + .4 * r()) / cnt, p = place(s), d = dirAt(s), side = new THREE.Vector3().crossVectors(d, UP).normalize().multiplyScalar(e);
      if (F.fan) { // upright fans, their flat sides turned every way
        const ax = d.clone().multiplyScalar(.55).addScaledVector(UP, -F.droop * (.7 + .5 * r()) * Math.min(1, .15 + t * 5)).addScaledVector(side, F.out * r()).addScaledVector(out, .25), q = r() * 3.1416;
        add(p, ax, new THREE.Vector3(Math.cos(q), J(.5), Math.sin(q)).addScaledVector(out, .5), card * (.85 + .3 * r()), s, out.clone().multiplyScalar(.85).addScaledVector(UP, .45).addScaledVector(side, .25)); continue;
      }
      const ang = F.out * (1.12 - .45 * s) + J(.3), half = F.wide * L * Math.pow(Math.max(0, 1 - s), .6) + .25, sz = card * (.84 + .3 * r()) * (s > .8 ? .92 : 1);
      const ax = d.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang)); ax.y -= F.droop * (.6 + .8 * r()); ax.normalize();
      const flat = new THREE.Vector3(J(.5), 1, J(.5)).addScaledVector(side, F.up ? J(2.6) : .3 + J(.5)).addScaledVector(d, F.up ? J(1) : 0), light = UP.clone().multiplyScalar(.72).addScaledVector(out, .5).addScaledVector(side, .25);
      add(p, ax, flat, sz, s, light);
      if (half > sz * .95) { const q = p.clone().addScaledVector(ax, sz * .5), a2 = ax.clone().addScaledVector(d, .35); a2.y -= F.droop * .3; add(q, a2, new THREE.Vector3(J(.5), 1, J(.5)), sz * (.9 + .15 * r()), s, light.clone(), 1.05); } // a long side branch goes on
    }
    if (!F.fan) {
      const hang = Math.round(F.hang * L * (1 - F.from * .5) + r() * .8);
      for (let c = 0; c < hang; c++) { const s = F.from * .7 + (1 - F.from * .7) * (c + r()) / hang, p = place(s), d = dirAt(s), side = new THREE.Vector3().crossVectors(d, UP).normalize(), g = J(1.1);
        if (!F.up) { // combs of twigs under the bough and, on the wide ones, under its side branches
          const e2 = c % 3 === 0 ? 0 : c % 3 === 1 ? 1 : -1, ax2 = d.clone().multiplyScalar(e2 ? .55 : 1).addScaledVector(side, e2 * (.75 + .5 * r())).normalize(), at = p.clone(); if (e2) ax2.y -= F.droop * .7; else at.addScaledVector(d, -.35 * card); at.y -= .03; // seen from its end a bough is as broad as from the side
          add(at, ax2, side.clone().addScaledVector(UP, J(.6)), card * (.85 + .3 * r()), s, out.clone().multiplyScalar(.8).addScaledVector(UP, .4).addScaledVector(side, e2 * .4), .88); sprays[sprays.length - 1].comb = F.hs * (.85 + .3 * r()); continue; }
        const ax = d.clone().multiplyScalar(.75).addScaledVector(UP, .75 + J(.3)).addScaledVector(side, g);
        const light = out.clone().multiplyScalar(F.up ? .5 : .8).addScaledVector(UP, F.up ? .7 : .35).addScaledVector(side, g * .5);
        add(p, ax, side.clone().addScaledVector(d, J(.9)), card * F.hs * (.8 + .35 * r()), s, light, F.up ? 1 : .86); }
    }
    { const d = dirAt(1), p = place(1 - Math.min(.3, .22 / L)); add(p, d.clone(), F.fan ? new THREE.Vector3(-out.z, 0, out.x) : new THREE.Vector3(J(.3), 1, J(.3)), card * (.8 + .25 * r()), 1, UP.clone().multiplyScalar(.6).add(out), 1.1); }
    yield { pts, rad, sprays };
  }
  // the leader: a slim upright tip
  { const p = axis(H * .93), sprays: Spray[] = []; for (let c = 0; c < 5; c++) { const q = c * 1.2566 + r() * .4, o = new THREE.Vector3(Math.cos(q), 0, Math.sin(q)); sprays.push({ at: axis(H * (.9 + .02 * c)), ax: new THREE.Vector3(o.x * (.34 - .05 * c), 1, o.z * (.34 - .05 * c)).normalize(), face: o.clone(), n: o.clone().multiplyScalar(.7).add(UP).normalize(), size: card * (.95 - .06 * c), ao: 1, t: 1 }); } for (const s of sprays) s.face.addScaledVector(s.ax, -s.face.dot(s.ax)).normalize(); yield { pts: [p, axis(H * .985)], rad: [.02, .01], sprays }; }
}
