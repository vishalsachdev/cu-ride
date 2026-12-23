import type { Box3 } from 'three';

// Alternate axes at each split. The leaves and the packed index buffer
// must follow the same order so a visible subtree is one draw range.
export function spatialOrder<T extends { bounds: Box3 }>(rows: T[], depth = 0): T[] {
  if (rows.length < 2) return rows;
  const axis = depth % 2 ? 'z' : 'x';
  rows.sort((a, b) => a.bounds.min[axis] + a.bounds.max[axis] - b.bounds.min[axis] - b.bounds.max[axis]);
  const mid = rows.length >>> 1;
  return spatialOrder(rows.slice(0, mid), depth + 1).concat(spatialOrder(rows.slice(mid), depth + 1));
}
