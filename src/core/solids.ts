import type { Solids } from './types';
interface Ent { owner: string; circles: number[]; segs: number[] }
/** 2D collision store on a spatial hash (8 m by default). Segments are one-sided in neither direction; the disc is pushed to its own side. */
export type SolidsEx = Solids & {
  near(x: number, z: number, r: number, f: (kind: 0 | 1, d: number[], i: number, owner:string) => void): void;
  /** true when a disc of radius r at (x,z) touches nothing */ free(x: number, z: number, r: number): boolean;
  /** walks a disc from a to b; returns the fraction 0..1 reached before the first contact (1 = clear); posts and trunks thinner than minR are ignored (the camera passes them) */ sweep(x0: number, z0: number, x1: number, z1: number, r: number, minR?: number): number;
};
export function createSolids(C=8): SolidsEx {
  const own = new Map<string, Ent>(), grid = new Map<number, { e: Ent; k: 0 | 1; i: number }[]>(), keyOf = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
  const put = (e: Ent, k: 0 | 1, i: number, x0: number, z0: number, x1: number, z1: number) => { for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++) for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++) { const q = keyOf(a, b); let l = grid.get(q); if (!l) grid.set(q, (l = [])); l.push({ e, k, i }); } };
  const ent = (t: string, o: string) => { const q = t + '|' + o; let e = own.get(q); if (!e) own.set(q, (e = { owner: o, circles: [], segs: [] })); return e; };
  const near = (x: number, z: number, r: number, f: (k: 0 | 1, d: number[], i: number, owner:string) => void) => { for (let a = Math.floor((x - r) / C); a <= Math.floor((x + r) / C); a++) for (let b = Math.floor((z - r) / C); b <= Math.floor((z + r) / C); b++) { const l = grid.get(keyOf(a, b)); if (l) for (const s of l) f(s.k, s.k ? s.e.segs : s.e.circles, s.i, s.e.owner); } };
  /** deepest overlap of a disc with any solid, 0 when clear */
  const depthAt = (x: number, z: number, r: number, minR = 0) => {
    let bd = 0;
    near(x, z, r, (k, d, i) => {
      let cx: number, cz: number, R = r;
      if (k) { const ax = d[i], az = d[i + 1], ex = d[i + 2] - ax, ez = d[i + 3] - az, l = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l)); cx = ax + ex * t; cz = az + ez * t; } else { cx = d[i]; cz = d[i + 1]; R += d[i + 2]; }
      const o = R - Math.hypot(x - cx, z - cz); if (o > bd && (k || d[i + 2] >= minR)) bd = o;
    });
    return bd;
  };
  return {
    near,
    free: (x, z, r) => depthAt(x, z, r) <= 0,
    sweep(x0, z0, x1, z1, r, minR = 0) {
      // First intersection with a capsule: two end discs and the strip
      // between them. One grid visit even for a long camera arm. A thin
      // post grazing the rider cannot fall between consecutive samples.
      const dx=x1-x0, dz=z1-z0, speed2=dx*dx+dz*dz;
      let first=1;
      function end(x:number,z:number,R:number) {
        const outside=x*x+z*z-R*R;
        if (outside<0) { first=0; return; }
        const along=x*dx+z*dz;
        if (along>=0) return;
        const disc=along*along-speed2*outside;
        if (disc>0) first=Math.min(first,outside/(-along+Math.sqrt(disc)));
      }
      const hiX=Math.floor((Math.max(x0,x1)+r)/C), hiZ=Math.floor((Math.max(z0,z1)+r)/C);
      for(let a=Math.floor((Math.min(x0,x1)-r)/C);a<=hiX;a++)
        for(let b=Math.floor((Math.min(z0,z1)-r)/C);b<=hiZ;b++) {
          const cell=grid.get(keyOf(a,b)); if (!cell) continue;
          for (const {e,k,i} of cell) {
            if (!first) return 0;
            if (!k) {
              const d=e.circles, R=d[i+2];
              if (R>=minR || e.owner==='hero' || e.owner==='landmarks_core') end(x0-d[i],z0-d[i+1],r+R);
              continue;
            }
            const d=e.segs,x=x0-d[i],z=z0-d[i+1],ex=d[i+2]-d[i],ez=d[i+3]-d[i+1];
            end(x,z,r); end(x-ex,z-ez,r);
            const len2=ex*ex+ez*ez, cross=x*ez-z*ex, delta=dx*ez-dz*ex;
            const limit=r*Math.sqrt(len2);
            if (Math.abs(cross)>=limit && cross*delta>=0) continue;
            const t=Math.abs(cross)<limit ? 0 : (Math.sign(cross)*limit-cross)/delta;
            if (t>=first) continue;
            const u=(x+dx*t)*ex+(z+dz*t)*ez;
            if (u>=0 && u<=len2) first=t;
          }
        }
      return first;
    },
    addCircles(t, o, a) { const e = ent(t, o); for (let i = 0; i < a.length; i += 3) { const n = e.circles.length; e.circles.push(a[i], a[i + 1], a[i + 2]); put(e, 0, n, a[i] - a[i + 2], a[i + 1] - a[i + 2], a[i] + a[i + 2], a[i + 1] + a[i + 2]); } },
    addSegments(t, o, a) { const e = ent(t, o); for (let i = 0; i < a.length; i += 4) { const n = e.segs.length; e.segs.push(a[i], a[i + 1], a[i + 2], a[i + 3]); put(e, 1, n, Math.min(a[i], a[i + 2]), Math.min(a[i + 1], a[i + 3]), Math.max(a[i], a[i + 2]), Math.max(a[i + 1], a[i + 3])); } },
    remove(t, o) { const dead = new Set<Ent>(); for (const [k, e] of own) if (o ? k === t + '|' + o : k.startsWith(t + '|')) { dead.add(e); own.delete(k); } if (dead.size) for (const [k, l] of grid) { const m = l.filter((s) => !dead.has(s.e)); if (m.length) { if (m.length !== l.length) grid.set(k, m); } else grid.delete(k); } },
    resolve(p, r) {
      let nx = 0, nz = 0, deep = 0;
      for (let it = 0; it < 3; it++) {
        let bd = 0, bx = 0, bz = 0;
        near(p.x, p.z, r, (k, d, i) => {
          let cx: number, cz: number, R = r;
          if (k) { const ax = d[i], az = d[i + 1], ex = d[i + 2] - ax, ez = d[i + 3] - az, l = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p.x - ax) * ex + (p.z - az) * ez) / l)); cx = ax + ex * t; cz = az + ez * t; } else { cx = d[i]; cz = d[i + 1]; R += d[i + 2]; }
          const dx = p.x - cx, dz = p.z - cz, q = Math.hypot(dx, dz), o = R - q; if (o > bd) { bd = o; if (q > 1e-5) { bx = dx / q; bz = dz / q; } else { bx = 1; bz = 0; } }
        });
        if (bd <= 0) break; p.x += bx * (bd + 1e-3); p.z += bz * (bd + 1e-3); if (bd > deep) { deep = bd; nx = bx; nz = bz; }
      }
      return deep > 0 ? { nx, nz, depth: deep } : null;
    },
  };
}
