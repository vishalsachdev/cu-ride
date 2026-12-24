import * as THREE from 'three';
import type { TileData } from '../core/types';
import { levels } from './structures_map';
import { MeshAcc } from './structures_geo';
import type { Heights } from './structures_data';

const grid = new Map<number, number>();
for (const [x, row] of Object.entries(levels)) for (let i = 0; i < row.length; i += 2) grid.set(+x * 4096 + row[i], row[i + 1]);

/** Absolute water surface. Do not apply the terrain kerb, baked shore slope or deck end fill to water. */
export function pool(x: number, z: number) {
  const i = Math.floor(x / 16), j = Math.floor(z / 16), k = i * 4096 + j, a = x / 16 - i, b = z / 16 - j;
  const A = grid.get(k), B = grid.get(k + 4096), C = grid.get(k + 1), D = grid.get(k + 4097);
  if (!A || !B || !C || !D) return null;
  return { y: 200 + ((Math.abs(A) * (1 - a) + Math.abs(B) * a) * (1 - b) + (Math.abs(C) * (1 - a) + Math.abs(D) * a) * b) / 100, creek: A < 0 || B < 0 || C < 0 || D < 0 };
}

/** Walk the actual triangulated shoreline. Paired internal edges cancel. No closing wall across tile borders. */
export function banks(t: TileData, land: THREE.BufferGeometry, water: THREE.BufferGeometry, H: Heights, raw: (x: number, z: number) => number) {
  const grass = new MeshAcc(), stone = new MeshAcc(), concrete = new MeshAcc();
  const edges = new Map<number, number>(), ids = new Map<number, number>(), shore = new Map<number, number>();
  const p = water.getAttribute('position'), ix = water.index!.array, code = (x: number, z: number) => x * 65536 + z;
  const id = (v: number) => {
    const k = code(p.getX(v), p.getZ(v)); let j = ids.get(k);
    if (j === undefined) { j = ids.size; ids.set(k, j); }
    return j;
  };
  for (let i = 0; i < ix.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = id(ix[i + j]), b = id(ix[i + (j + 1) % 3]), k = Math.min(a, b) * 4194304 + Math.max(a, b);
    if (!edges.delete(k)) edges.set(k, i + j);
  }
  const g = land.getAttribute('position');
  for (const v of land.index!.array) {
    const k = code(g.getX(v), g.getZ(v));
    if (ids.has(k)) shore.set(k, t.meta.base + g.getY(v) / 100);
  }
  const point = (v: number) => {
    const u = p.getX(v), w = p.getZ(v), x = t.ox + u / 100, z = t.oz + w / 100;
    const y = t.meta.base + p.getY(v) / 100, top = shore.get(code(u, w));
    return { u, w, x, z, y, top: top ?? Math.max(y+.04,H.fix(x, z, raw(x, z)) + .12), known: top !== undefined };
  };
  // refineLandings() divides a long shore side at a deck end and lifts the new corners: the bank has to follow them.
  const cls = land.getAttribute('aL'), added: number[] = [];
  for (let v = t.gl.length; v < g.count; v++) if (cls.getX(v) !== 11 && !ids.has(code(g.getX(v), g.getZ(v)))) added.push(v);
  type Point = ReturnType<typeof point>;
  const between = (a: Point, b: Point) => {
    const du = b.u - a.u, dw = b.w - a.w, d2 = du * du + dw * dw, on: [number, Point][] = [];
    if (d2 > 5000) for (const v of added) {
      const u = g.getX(v) - a.u, w = g.getZ(v) - a.w, s = (u * du + w * dw) / d2;
      if (s <= .01 || s >= .99 || (u * dw - w * du) ** 2 > 2.3 * d2 || on.some(o => Math.abs(o[0] - s) < 1e-3)) continue;
      on.push([s, { u: a.u + u, w: a.w + w, x: t.ox + (a.u + u) / 100, z: t.oz + (a.w + w) / 100, y: a.y + (b.y - a.y) * s, top: t.meta.base + g.getY(v) / 100, known: true }]);
    }
    return on.sort((p, q) => p[0] - q[0]).map(o => o[1]);
  };
  for (const k of edges.values()) {
    const from = point(ix[k]), to = point(ix[k % 3 === 2 ? k - 2 : k + 1]), line = [from, ...between(from, to), to];
    for (let n = 1; n < line.length; n++) {
      const a = line[n - 1], b = line[n];
      if ((a.u === b.u && !(a.u % 25600)) || (a.w === b.w && !(a.w % 25600)) || (!a.known && !b.known)) continue;
      const channel = pool(a.x, a.z)?.creek, len = Math.hypot(a.x - b.x, a.z - b.z);
      const strip = (m: MeshAcc, bottom: number, top: number, tint: number[]) => {
        const A = a.y + (a.top - a.y) * bottom, B = b.y + (b.top - b.y) * bottom;
        const C = b.y + (b.top - b.y) * top, D = a.y + (a.top - a.y) * top;
        const s = (Math.abs(a.x - b.x) > Math.abs(a.z - b.z) ? a.x : a.z) / 2, e = s + len / 2;
        m.quad([a.x,A,a.z],[b.x,B,b.z],[b.x,C,b.z],[a.x,D,a.z],[s,A/2,e,B/2,e,C/2,s,D/2],tint);
      };
      if (channel) {
        strip(stone, 0, .58, [.7,.72,.66]); strip(concrete, .58, .87, [.82,.82,.8]); strip(grass, .87, 1, [.8,.9,.65]);
      } else strip(grass, 0, 1, [.78,.84,.57]);
    }
  }
  return { grass, stone, concrete };
}

/** Index only on first use beside a rider. Ground and water share a tile but can have different vertex buffers after a cut. */
export class Floor {
  private bins?: number[][];
  constructor(private t: TileData, private meshes: THREE.Mesh[]) {}
  at(x: number, z: number): number {
    const X = (x - this.t.ox) * 100, Z = (z - this.t.oz) * 100;
    if (!this.bins) {
      const bins: number[][] = Array.from({ length: 1024 }, () => []);
      for (let j = 0; j < this.meshes.length; j++) {
        const g = this.meshes[j].geometry, p = g.getAttribute('position'), ix = g.index!.array;
        for (let i = 0; i < ix.length; i += 3) {
          const a = ix[i], b = ix[i+1], c = ix[i+2];
          const x0 = Math.min(p.getX(a),p.getX(b),p.getX(c)), x1 = Math.max(p.getX(a),p.getX(b),p.getX(c));
          const z0 = Math.min(p.getZ(a),p.getZ(b),p.getZ(c)), z1 = Math.max(p.getZ(a),p.getZ(b),p.getZ(c));
          for (let u = Math.floor(x0/800); u <= x1/800 && u < 32; u++) for (let v = Math.floor(z0/800); v <= z1/800 && v < 32; v++) bins[u+32*v].push(j,i);
        }
      }
      this.bins = bins;
    }
    const bin = this.bins[Math.floor(X/800)+32*Math.floor(Z/800)];
    for (let q = 0; q < bin.length; q += 2) {
      const g = this.meshes[bin[q]].geometry, p = g.getAttribute('position'), ix = g.index!.array, i = bin[q+1];
      const a = ix[i], b = ix[i+1], c = ix[i+2], dx = X-p.getX(a), dz = Z-p.getZ(a);
      const ux = p.getX(b)-p.getX(a), uz = p.getZ(b)-p.getZ(a), vx = p.getX(c)-p.getX(a), vz = p.getZ(c)-p.getZ(a);
      const det = ux*vz-uz*vx; if (!det) continue;
      const u = (dx*vz-dz*vx)/det, v = (ux*dz-uz*dx)/det;
      if (u >= -1e-7 && v >= -1e-7 && u+v <= 1.0000001) return this.t.meta.base + (p.getY(a)*(1-u-v)+p.getY(b)*u+p.getY(c)*v)/100;
    }
    return NaN;
  }
}

/** The coarse 8 m lattice occasionally reaches a landing. Bisect long edges
 * near the joint. The decision depends only on the edge, including across tiles. */
export function refineLandings(t: Pick<TileData,'ox'|'oz'>, src: {pos:Uint16Array;lay:Uint8Array;idx:Uint16Array|Uint32Array}, H: Heights) {
  const ends = H.data.decks.filter(d=>d.ext).flatMap(d=>[0,d.x.length-1].map(i=>[d.x[i]-t.ox,d.z[i]-t.oz,d.w/2+2]))
    .filter(([x,z,r])=>x>=-r && z>=-r && x<=256+r && z<=256+r);
  if (!ends.length) return src;
  const pos = Array.from(src.pos), lay = Array.from(src.lay), idx:number[]=[], cache=new Map<number,number>();
  function split(a:number,b:number,c:number) {
    const v=[a,b,c];
    for (let i=0;i<3;i++) {
      const p=v[i], q=v[(i+1)%3], u=p*3, w=q*3;
      const dx=pos[u]-pos[w], dz=pos[u+2]-pos[w+2], d2=dx*dx+dz*dz;
      if (d2<=22500) continue;
      const x=(pos[u]+pos[w])/200, z=(pos[u+2]+pos[w+2])/200;
      if (!ends.some(([ex,ez,r])=>(x-ex)**2+(z-ez)**2<(r+Math.sqrt(d2)/200)**2)) continue;
      const key=Math.min(p,q)*4194304+Math.max(p,q);
      let m=cache.get(key);
      if (m===undefined) {
        m=lay.length; cache.set(key,m); lay.push(lay[p]);
        pos.push(Math.round(x*100),Math.round((pos[u+1]+pos[w+1])/2),Math.round(z*100));
      }
      split(p,m,v[(i+2)%3]); split(m,q,v[(i+2)%3]); return;
    }
    idx.push(a,b,c);
  }
  for (let i=0;i<src.idx.length;i+=3) split(src.idx[i],src.idx[i+1],src.idx[i+2]);
  if (lay.length===src.lay.length) return src;
  return {pos:Uint16Array.from(pos),lay:Uint8Array.from(lay),idx:lay.length>=65535?Uint32Array.from(idx):Uint16Array.from(idx)};
}
