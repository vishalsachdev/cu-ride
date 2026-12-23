import { Builder, M, ptIn, ringOut, type Mat } from './core_kit';
/** The measured shell of a building: walls follow the OSM/Overture footprint exactly, and wall tops plus the roof surface
 *  follow lidar (USGS 3DEP class 6, 1 m grid, extracted by tools/core_roofs.py). Gables, hips, flat roofs and cross-gables
 *  therefore come from data. Hand-modelled features (towers, domes, porticos) replace the lidar surface where a Mask caps it. */
export interface Rec { n: string; ring: number[]; holes: number[][]; y: number; i: number }
/** d cell-centre heights, n node heights at cell corners ((w+1) x (h+1), planar roofs), it extras [kind 0 chimney|1 dormer|2 box, x, z, w, d, angle, hFront, hEave, hTop] (tools/core_planes.py) */
export interface Grid { x0: number; z0: number; w: number; h: number; d: Uint16Array; n?: Uint16Array; it?: number[][] }
/** within the rect the lidar surface is clamped to `cap` metres above ground, so a hand-built tower or dome can stand on it */
export interface Mask { x0: number; x1: number; z0: number; z1: number; cap: number }
export interface Style {
  wall: Mat; base: Mat; trim: Mat; roof: Mat; flat: Mat; /** storey height, plinth height, bay spacing, window width/height, sill above floor */ sh: number; plinth: number; bay: number; ww: number; wh: number; sill: number;
  arch?: (floor: number, nFloors: number) => 'round' | 'seg' | 'none'; /** skip a window: world point, floor index */ skip?: (x: number, z: number, k: number) => boolean; topMargin?: number; cornice?: number; stringCourse?: number[]; noWindows?: boolean;
  /** ribbon glazing instead of punched windows (modern buildings): fraction of each bay that is glass */ ribbon?: number; glass?: Mat;
}
const b64 = (t: string) => { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Uint16Array(u.buffer); };
export const decodeGrid = (o: { x0: number; z0: number; w: number; h: number; d: string; n?: string; it?: number[][] }): Grid => ({ x0: o.x0, z0: o.z0, w: o.w, h: o.h, d: b64(o.d), n: o.n ? b64(o.n) : undefined, it: o.it });

export class Shell {
  rings: { r: number[]; hole: boolean; o: number }[]; groundMin: number;
  constructor(public rec: Rec, public grid: Grid, public masks: Mask[] = [], groundMin?: number) { this.rings = [{ r: rec.ring, hole: false, o: ringOut(rec.ring) }, ...rec.holes.map((r) => ({ r, hole: true, o: ringOut(r) }))]; this.groundMin = groundMin ?? rec.y - 1; }
  /** lidar roof height above ground (m) at a world point, bilinear between cell centres, with masks applied */
  field(x: number, z: number): number {
    const g = this.grid, u = Math.max(0, Math.min(g.w - 1.001, x - g.x0 - .5)), v = Math.max(0, Math.min(g.h - 1.001, z - g.z0 - .5)), i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * g.w + i, d = g.d;
    let h = ((d[k] * (1 - p) + d[k + 1] * p) * (1 - q) + (d[k + g.w] * (1 - p) + d[k + g.w + 1] * p) * q) / 100;
    for (const m of this.masks) if (x >= m.x0 && x <= m.x1 && z >= m.z0 && z <= m.z1 && h > m.cap) h = m.cap; return h;
  }
  /** planar roof height at a cell corner (tools/core_planes.py), masks applied */
  nodeH(x: number, z: number): number {
    const g = this.grid, i = Math.max(0, Math.min(g.w, Math.round(x - g.x0))), j = Math.max(0, Math.min(g.h, Math.round(z - g.z0))); let h = g.n![j * (g.w + 1) + i] / 100;
    for (const m of this.masks) if (x >= m.x0 && x <= m.x1 && z >= m.z0 && z <= m.z1 && h > m.cap) h = m.cap; return h;
  }
  inside(x: number, z: number) { if (!ptIn(this.rec.ring, x, z)) return false; for (const h of this.rec.holes) if (ptIn(h, x, z)) return false; return true; }
  /** outward unit normal of edge a->b of ring k (pointing to where there is no building) */
  outward(k: number, ax: number, az: number, bx: number, bz: number): [number, number] {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1; let nx = dz / L, nz = -dx / L; const mx = (ax + bx) / 2, mz = (az + bz) / 2, ins = this.inside(mx + nx * .25, mz + nz * .25); if (ins) { nx = -nx; nz = -nz; } return [nx, nz];
  }
  /** wall top at a ring point: lidar a little inside the footprint so overhanging trees or eaves do not push it */
  topAt(x: number, z: number, nx: number, nz: number) { const a = this.field(x - nx * .5, z - nz * .5), b = this.field(x - nx * 1.2, z - nz * 1.2); return Math.min(a, Math.max(b, a * .8)) || a; }
  /** nearest point on any ring and its inward normal */
  nearest(x: number, z: number): { x: number; z: number; d: number; nx: number; nz: number; k: number; i: number; s: number } {
    let best = { x, z, d: 1e9, nx: 0, nz: 0, k: 0, i: 0, s: 0 };
    this.rings.forEach(({ r }, k) => { for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, ax = r[i], az = r[i + 1], ex = r[j] - ax, ez = r[j + 1] - az, l = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l)), cx = ax + ex * t, cz = az + ez * t, d = Math.hypot(x - cx, z - cz); if (d < best.d) { const [nx, nz] = this.outward(k, ax, az, r[j], r[j + 1]); best = { x: cx, z: cz, d, nx, nz, k, i, s: t * Math.sqrt(l) }; } } });
    return best;
  }
  /** simplified wall-top profile along one edge: [metres along, y] pairs from lidar, Douglas-Peucker at 0.3 m so eaves are
   *  straight lines and gable ends are real triangles instead of lidar noise */
  profile(k: number, i: number): { L: number; p: [number, number][] } {
    const key = k * 1000 + i, c = this.prof.get(key); if (c) return c; const r = this.rings[k].r, j = (i + 2) % r.length, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1], L = Math.hypot(bx - ax, bz - az), [nx, nz] = this.outward(k, ax, az, bx, bz), n = Math.max(1, Math.ceil(L / .7)), pts: [number, number][] = [];
    const raw: number[] = []; for (let s = 0; s <= n; s++) { const t = s / n; raw.push(this.rec.y + this.topAt(ax + (bx - ax) * t, az + (bz - az) * t, nx, nz)); }
    // morphological opening (erode then dilate, +-2 m): drops dormers and chimneys that stand on the eave, keeps gable slopes
    const w = Math.max(1, Math.round(2 / (L / n))), ero = raw.map((_, q) => { let m = 1e9; for (let u = Math.max(0, q - w); u <= Math.min(n, q + w); u++) m = Math.min(m, raw[u]); return m; }), op0 = ero.map((_, q) => { let m = -1e9; for (let u = Math.max(0, q - w); u <= Math.min(n, q + w); u++) m = Math.max(m, ero[u]); return m; }), dil = op0.map((_, q) => { let m = -1e9; for (let u = Math.max(0, q - w); u <= Math.min(n, q + w); u++) m = Math.max(m, op0[u]); return m; }), op = dil.map((_, q) => { let m = 1e9; for (let u = Math.max(0, q - w); u <= Math.min(n, q + w); u++) m = Math.min(m, dil[u]); return m; }); // closing fills narrow notches
    for (let s = 0; s <= n; s++) pts.push([L * (s / n), op[s]]);
    const keep = new Set<number>([0, pts.length - 1]), rec = (lo: number, hi: number) => { let m = -1, md = .4; for (let q = lo + 1; q < hi; q++) { const t = (pts[q][0] - pts[lo][0]) / (pts[hi][0] - pts[lo][0]), d = Math.abs(pts[q][1] - (pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t)); if (d > md) { md = d; m = q; } } if (m > 0) { keep.add(m); rec(lo, m); rec(m, hi); } };
    rec(0, pts.length - 1); const out = { L, p: [...keep].sort((a, b) => a - b).map((q) => pts[q]) }; this.prof.set(key, out); return out;
  }
  private prof = new Map<number, { L: number; p: [number, number][] }>();
  yAt(pr: { p: [number, number][] }, s: number) { const p = pr.p; for (let q = 1; q < p.length; q++) if (s <= p[q][0] + 1e-6) { const t = (s - p[q - 1][0]) / ((p[q][0] - p[q - 1][0]) || 1); return p[q - 1][1] + (p[q][1] - p[q - 1][1]) * Math.max(0, Math.min(1, t)); } return p[p.length - 1][1]; }
  /** build walls (with real window openings), roof surface, cornice and windows. LOD builders skip openings and use a coarse roof grid. */
  *build(B: Builder, st: Style): Generator<void> {
    const y0 = this.groundMin, fl = this.rec.y, lo = fl + st.plinth;
    for (const [k, { r }] of this.rings.entries()) {
      for (let i = 0; i < r.length; i += 2) {
        const j = (i + 2) % r.length, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1], pr = this.profile(k, i), L = pr.L; if (L < .05) continue;
        const [nx, nz] = this.outward(k, ax, az, bx, bz), dx = (bx - ax) / L, dz = (bz - az) / L, o = Math.sign(nz * (bx - ax) - nx * (bz - az)) || 1, P = (s: number): [number, number] => [ax + dx * s, az + dz * s];
        // windows planned for this edge
        const wins: { s: number; holes: [number, number][] }[] = [], margin = Math.max(.5, Math.min(1.1 + st.ww / 2, (L - st.ww) / 2)), usable = L - margin * 2;
        if (!st.noWindows && usable >= st.ww - .01 && L >= st.ww + .9) { const nb = Math.max(1, Math.round(usable / st.bay) + 1), sp = nb > 1 ? usable / (nb - 1) : 0;
          for (let b = 0; b < nb; b++) { const s = nb > 1 ? margin + sp * b : L / 2, [x, z] = P(s), top = this.yAt(pr, s), holes: [number, number][] = [], nF = Math.floor((top - lo - st.sill - st.wh - (st.topMargin ?? .9)) / st.sh) + 1;
            for (let q = 0; q < nF; q++) { if (st.skip?.(x, z, q)) continue; const yb = lo + st.sill + q * st.sh; if (yb + st.wh > top - (st.topMargin ?? .9) + .01) continue; holes.push([yb, yb + st.wh]); }
            if (holes.length) wins.push({ s, holes }); } }
        const cuts = new Set<number>(pr.p.map((q) => q[0])); for (const w of B.lod ? [] : wins) { cuts.add(w.s - st.ww / 2); cuts.add(w.s + st.ww / 2); } const ss = [...cuts].sort((a, b) => a - b);
        for (let q = 0; q + 1 < ss.length; q++) { const s0 = ss[q], s1 = ss[q + 1]; if (s1 - s0 < .01) continue; const [px, pz] = P(s0), [qx, qz] = P(s1), ta = Math.max(lo, this.yAt(pr, s0)), tb = Math.max(lo, this.yAt(pr, s1)), mid = (s0 + s1) / 2, w = B.lod ? undefined : wins.find((v) => Math.abs(v.s - mid) < st.ww / 2);
          this.quadOut(B, px, pz, qx, qz, y0, y0, lo, lo, st.base, o); // plinth
          let ya = lo, yb = lo; // solid pieces between openings; the last piece follows the wall top
          for (const [h0, h1] of w?.holes ?? []) { this.quadOut(B, px, pz, qx, qz, ya, yb, h0, h0, st.wall, o); ya = yb = h1; }
          this.quadOut(B, px, pz, qx, qz, ya, yb, ta, tb, st.wall, o); }
        for (const w of wins) { const [x, z] = P(w.s), ang = Math.atan2(nx, nz); w.holes.forEach(([yb], q) => { const idx = Math.round((yb - lo - st.sill) / st.sh); void q; if (B.lod) {
          B.push(x, yb, z, ang);
          const r = st.ww * .5, h = st.wh, glass = st.glass ?? M.glass();
          B.quad([-r - .1, -.1, .03], [r + .1, -.1, .03], [r + .1, h + .1, .03], [-r - .1, h + .1, .03], st.trim); // frame, so the far version keeps the dark-in-light window pattern
          B.quad([-r, 0, .04], [r, 0, .04], [r, h, .04], [-r, h, .04], glass);
          B.pop();
        } else B.window(x, yb, z, ang, st.ww, st.wh, st.wall, { arch: st.arch ? st.arch(idx, 1) : 'none', trim: st.trim, bars: true }); }); }
        yield;
      }
    }
    yield* this.roof(B, st); this.extras(B, st);
    if (st.cornice) this.cornice(B, st, fl);
  }
  /** chimneys, dormers and roof boxes found above the planar roof fit (near detail only) */
  private extras(B: Builder, st: Style) {
    const items = this.grid.it; if (B.lod || !items) return; const fl = this.rec.y, brick = M.brick(0x7f3c2e), cap = M.stone(0xb8b0a0), paint = M.paint(0xe9e4d6);
    for (const [k, x, z, w, d, ang, hf, he, ht] of items) {
      if (!this.inside(x, z) || this.masks.some((m) => x >= m.x0 - 1 && x <= m.x1 + 1 && z >= m.z0 - 1 && z <= m.z1 + 1)) continue;
      if (k === 0) { const y0 = fl + hf - 1.1; B.box(x, y0, z, w, ht - hf + .6, d, brick); B.box(x, ht + fl - .3, z, w + .3, .22, d + .3, cap); B.box(x, ht + fl - .08, z, w * .5, .08, d * .5, M.paint(0x2a2623)); }
      else if (k === 2) { B.box(x, fl + hf - .15, z, w, ht - hf + .15, d, st.trim, st.flat); }
      else {
        const rise = Math.min(w * .45, 1.1), yb = fl + hf - .1, ye = fl + he;
        B.push(x, 0, z, ang);
        B.box(0, yb, 0, w, ye - yb, d, paint);
        B.gable(0, ye, 0, d, w, rise, st.roof, paint, Math.PI / 2, .12);
        B.window(0, yb + .45, d / 2, 0, Math.min(.9, w - .8), Math.max(.8, ye - yb - 1.0), paint, { arch: 'none', trim: paint, bars: true });
        B.pop();
      }
    }
  }
  private quadOut(B: Builder, ax: number, az: number, bx: number, bz: number, a0: number, b0: number, a1: number, b1: number, mat: Mat, o: number) {
    if (o > 0) B.quad([ax, a0, az], [bx, b0, bz], [bx, b1, bz], [ax, a1, az], mat); else B.quad([bx, b0, bz], [ax, a0, az], [ax, a1, az], [bx, b1, bz], mat);
  }
  private *roof(B: Builder, st: Style): Generator<void> {
    const g = this.grid, step = B.lod ? 4 : 1, fl = this.rec.y, nodes = new Map<number, { x: number; z: number; y: number } | null>();
    const node = (i: number, j: number) => { const key = j * 4096 + i; let n = nodes.get(key); if (n !== undefined) return n; let x = g.x0 + i * step, z = g.z0 + j * step; n = null;
      if (this.inside(x, z)) { const e = B.lod ? 0 : .8; n = { x, z, y: fl + (g.n ? this.nodeH(x, z) : e ? (this.field(x, z) * 2 + this.field(x + e, z) + this.field(x - e, z) + this.field(x, z + e) + this.field(x, z - e)) / 6 : this.field(x, z)) }; } else { const q = this.nearest(x, z); if (q.d < step * 1.25 + .3) n = { x: q.x, z: q.z, y: this.yAt(this.profile(q.k, q.i), q.s) }; }
      nodes.set(key, n); return n; };
    const ni = Math.floor(g.w / step), nj = Math.floor(g.h / step);
    for (let j = 0; j < nj; j++) { yield; for (let i = 0; i < ni; i++) {
      const a = node(i, j), b = node(i + 1, j), c = node(i + 1, j + 1), d = node(i, j + 1); if (!a || !b || !c || !d) continue;
      // pick the diagonal that follows the roof best, so ridges stay straight
      const diag = Math.abs(a.y - c.y) < Math.abs(b.y - d.y);
      const tri = (p: typeof a, q: typeof a, r: typeof a) => { const ux = q.x - p.x, uy = q.y - p.y, uz = q.z - p.z, vx = r.x - p.x, vy = r.y - p.y, vz = r.z - p.z, ny = uz * vx - ux * vz; if (Math.abs(ny) < 1e-4) return; const nxl = uy * vz - uz * vy, nzl = ux * vy - uy * vx, l = Math.hypot(nxl, ny, nzl), flat = Math.abs(ny) / l > .985; const m = flat ? st.flat : st.roof; if (ny > 0) B.face([[p.x, p.y, p.z], [q.x, q.y, q.z], [r.x, r.y, r.z]], m); else B.face([[p.x, p.y, p.z], [r.x, r.y, r.z], [q.x, q.y, q.z]], m); };
      if (diag) { tri(a, d, c); tri(a, c, b); } else { tri(a, d, b); tri(b, d, c); }
    } }
  }
  private cornice(B: Builder, st: Style, fl: number) {
    const h = st.cornice!, out = B.lod ? 0 : .35; if (B.lod) return;
    this.rings.forEach(({ r }, k) => { for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1], L = Math.hypot(bx - ax, bz - az); if (L < .05) continue; const [nx, nz] = this.outward(k, ax, az, bx, bz), n = Math.max(1, Math.ceil(L / 1.6)), o = Math.sign(nz * (bx - ax) - nx * (bz - az)) || 1; let px = ax, pz = az, pt = fl + this.topAt(ax, az, nx, nz);
      for (let s = 1; s <= n; s++) { const t = s / n, qx = ax + (bx - ax) * t, qz = az + (bz - az) * t, qt = fl + this.topAt(qx, qz, nx, nz), ex = nx * out, ez = nz * out;
        // front face and underside of a projecting band that sits just under the wall top
        this.quadOut(B, px + ex, pz + ez, qx + ex, qz + ez, pt - h, qt - h, pt, qt, st.trim, o);
        if (o > 0) B.quad([px, pt - h, pz], [qx, qt - h, qz], [qx + ex, qt - h, qz + ez], [px + ex, pt - h, pz + ez], st.trim, .55); else B.quad([qx, qt - h, qz], [px, pt - h, pz], [px + ex, pt - h, pz + ez], [qx + ex, qt - h, qz + ez], st.trim, .55);
        if (o > 0) B.quad([px + ex, pt, pz + ez], [qx + ex, qt, qz + ez], [qx, qt, qz], [px, pt, pz], st.trim); else B.quad([qx + ex, qt, qz + ez], [px + ex, pt, pz + ez], [px, pt, pz], [qx, qt, qz], st.trim);
        px = qx; pz = qz; pt = qt; } } });
    if (st.stringCourse) for (const sy of st.stringCourse) this.course(B, st, fl + sy);
  }
  /** horizontal stone course at height y (relative to floor) around the walls where the wall reaches that high */
  private course(B: Builder, st: Style, y: number) {
    this.rings.forEach(({ r }, k) => { for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1], L = Math.hypot(bx - ax, bz - az); if (L < .5) continue; const [nx, nz] = this.outward(k, ax, az, bx, bz), n = Math.max(1, Math.ceil(L / 3)), o = Math.sign(nz * (bx - ax) - nx * (bz - az)) || 1, e = .12; for (let s = 0; s < n; s++) { const t0 = s / n, t1 = (s + 1) / n, px = ax + (bx - ax) * t0, pz = az + (bz - az) * t0, qx = ax + (bx - ax) * t1, qz = az + (bz - az) * t1, m = this.rec.y + this.topAt((px + qx) / 2, (pz + qz) / 2, nx, nz); if (m < y + .6) continue; this.quadOut(B, px + nx * e, pz + nz * e, qx + nx * e, qz + nz * e, y - .15, y - .15, y + .15, y + .15, st.trim, o); } } });
  }
}
