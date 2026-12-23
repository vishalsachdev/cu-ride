/** The data pipeline emits the same footprints at centimetre and decimetre precision. */
export interface Footprint {
  points: readonly (readonly [number, number])[];
  x: number; z: number; w: number; d: number; area: number; ccw: boolean;
}

export function footprint(points: Footprint['points']): Footprint {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, a = 0, x = 0, z = 0;
  const [ox, oz] = points[0];
  for (let i = 0; i < points.length; i++) {
    const [px, pz] = points[i], [qx, qz] = points[(i + 1) % points.length];
    const cross = (px - ox) * (qz - oz) - (qx - ox) * (pz - oz);
    a += cross; x += (px + qx - 2 * ox) * cross; z += (pz + qz - 2 * oz) * cross;
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz);
  }
  return { points, x: a ? ox + x / (3 * a) : (x0 + x1) / 2, z: a ? oz + z / (3 * a) : (z0 + z1) / 2,
    w: x1 - x0, d: z1 - z0, area: Math.abs(a) / 2, ccw: a > 0 };
}

export function worldRing(p: readonly number[], ox: number, oz: number, scale: number, start = 0) {
  const points: [number, number][] = [];
  for (let i = start; i + 1 < p.length; i += 2) {
    const x = ox + p[i] * scale, z = oz + p[i + 1] * scale, prev = points.at(-1);
    if (!prev || prev[0] !== x || prev[1] !== z) points.push([x, z]);
  }
  if (points.length > 1 && points[0][0] === points.at(-1)![0] && points[0][1] === points.at(-1)![1]) points.pop();
  return points;
}

export function sameFootprint(a: Footprint, b: Footprint) {
  return Math.abs(a.x - b.x) < 2 && Math.abs(a.z - b.z) < 2 &&
    Math.abs(a.w - b.w) < 4 && Math.abs(a.d - b.d) < 4 &&
    Math.abs(a.area - b.area) < Math.max(9, Math.min(a.area, b.area) * .15);
}
