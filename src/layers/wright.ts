// Northbound vertices of South Wright Street from graph.cut (OpenStreetMap).
// Interpolate on the road at the landmark's latitude, never through its building.
export const street = [
  [-34.69,383.3], [-35.41,340.44], [-35.89,324.26], [-36.26,309.79],
  [-36.18,283.53], [-36.41,255.05], [-37.21,226.87], [-37.39,220.71],
  [-37.59,213.76], [-37.68,210.54], [-37.75,206.39], [-37.8,203.35],
  [-38.41,161.96], [-39.19,122.71], [-39.66,101.59], [-39.75,93.29],
  [-39.83,85.01], [-39.96,73.87], [-40.51,17.9], [-41.08,-39.73],
].map(([x,z]) => ({ x, z }));

export function onWright(z: number) {
  const i = street.findIndex(p => p.z <= z);
  if (i < 1) throw Error('Outside the course');
  const a = street[i - 1], b = street[i];
  return { x: a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z), z };
}
export const starts = [street[16], street[9], street[1]];
export const path = (from: number, to: number) =>
  [onWright(from), ...street.filter(p => p.z < from && p.z > to), onWright(to)];

export function direction(from: { x: number; z: number }, to: { x: number; z: number }) {
  const dx = to.x - from.x, dz = to.z - from.z;
  const compass = ['N','NE','E','SE','S','SW','W','NW'];
  return Math.round(Math.hypot(dx, dz) * 3.28084 / 10) * 10 + ' ft ' + compass[(Math.round(Math.atan2(dx, -dz) * 4 / Math.PI) + 8) % 8];
}
