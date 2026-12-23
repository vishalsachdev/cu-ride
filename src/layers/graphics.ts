import * as T from 'three';
import type { Ctx, TileData } from '../core/types';
import type { Point, Stop } from './types';

// Local transverse Mercator about the city origin, WGS84. Midpoint meridian
// radius and second-order northing correction suffice across this 10 km map.
export function project({ lon0, lat0 }: Ctx['index'], lon: number, lat: number): Point {
  const rad = Math.PI / 180, e2 = 0.00669437999014, a = 6378137;
  const phi = lat * rad, mid = (lat + lat0) * rad / 2;
  const m = a * (1 - e2) / (1 - e2 * Math.sin(mid) ** 2) ** 1.5;
  const n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const x = (lon - lon0) * rad * n * Math.cos(phi);
  return { x, z: -((lat - lat0) * rad * m + x * x * Math.tan(phi) / (2 * n)) };
}

// A strip with vertices at most a metre apart. Resample heights when
// the surface tiles arrive, including routes started far from the rider.
function strip(points: readonly Point[], half: number) {
  const pos: number[] = [], indices: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i-1], b = points[i], dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (!len) continue;
    const steps = Math.ceil(len);
    if (!Number.isFinite(steps) || pos.length / 6 + steps > 25000) throw Error('Route too long');
    for (let j = 0; j <= steps; j++) {
      const x = a.x + dx*j/steps, z = a.z + dz*j/steps, k = pos.length / 3;
      for (const side of [-half, half]) pos.push(x - side*dz/len, 0, z + side*dx/len);
      if (j) indices.push(k-2,k-1,k, k,k-1,k+1);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(indices);
  return geo;
}

export function graphics(ctx: Ctx, own: (f: Stop) => Stop, count: Stop) {
  const refresh = new Map<Stop, T.Box3>();
  const pending = new Set<Stop>();
  function draw(geo: T.BufferGeometry, color = 0xff9a62, pin?: Point) {
    const mat = new T.MeshBasicMaterial({ color, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    const mesh = new T.Mesh(geo, mat);
    mesh.onBeforeRender = count;
    function align() {
      if (pin) mesh.position.set(pin.x, ctx.groundAt(pin.x, pin.z) + 2.4, pin.z);
      else {
        const v = geo.getAttribute('position');
        // On a bridge the deck counts. Walk the line from both ends, starting on the ground: it climbs only decks a street leads onto,
        // and passes under the others.
        const high = new Float32Array(v.count).fill(-Infinity);
        for (const back of [false, true]) for (let k = 0, y = 0; k < v.count; k++) {
          const i = back ? v.count - 1 - k : k, x = v.getX(i), z = v.getZ(i), g = ctx.groundAt(x, z);
          y = ctx.placementDeck?.(x, z, k ? y : g) || g; high[i] = Math.max(high[i], y);
        }
        for (let i = 0; i < v.count; i++) v.setY(i, high[i] + 0.06);
        v.needsUpdate = true;
        geo.computeBoundingSphere();
      }
    }
    // Only resample objects overlapping a changed tile, once per frame.
    if (!pin) geo.computeBoundingBox();
    const point = pin && new T.Vector3(pin.x,0,pin.z);
    refresh.set(align, point ? new T.Box3(point,point) : geo.boundingBox!);
    ctx.scene.add(mesh);
    const remove = own(() => {
      refresh.delete(align);
      pending.delete(align);
      mesh.removeFromParent();
      mesh.onBeforeRender = () => {};
      geo.dispose();
      mat.dispose();
    });
    align();
    return remove;
  }
  return {
    changed(t: TileData) {
      const size=ctx.index.tile;
      for (const [f,box] of refresh) {
        if (box.max.x>=t.ox && box.min.x<t.ox+size && box.max.z>=t.oz && box.min.z<t.oz+size) pending.add(f);
      }
    },
    align() {
      pending.forEach(f=>f());
      pending.clear();
    },
    marker: (p: Point, color?: number) => draw(new T.OctahedronGeometry(.48).scale(1,1.6,1), color, p),
    route: (points: readonly Point[], color?: number) => draw(strip(points, .16), color),
    ring(p: Point, r: number, color?: number) {
      if (!(r > 0 && r <= 500)) throw Error('Invalid radius');
      const n = Math.max(48, Math.ceil(2*Math.PI*r));
      const band = new T.RingGeometry(Math.max(0,r-.19),r+.19,n);
      return draw(band.rotateX(-Math.PI/2).translate(p.x,0,p.z),color);
    },
  };
}
