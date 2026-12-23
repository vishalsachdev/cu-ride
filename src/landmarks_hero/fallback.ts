import type { Ctx, System, TileData } from '../core/types';

// Buildings are normally merged into one mesh per tile. Build each pending
// landmark's ordinary records separately so one can be retired without
// rebuilding (or briefly hiding) any of its neighbours.
export interface LandmarkState { shown: boolean }
export interface Replacement {
  ids: Set<number>; key: string; part?: TileData; state: LandmarkState;
  segments: number[]; circles: number[];
}
const byTile = new WeakMap<TileData, Replacement[]>();

export function reserve(t: TileData, slug: string, ids: Set<number>, state: LandmarkState, segments: number[], circles: number[]) {
  const entry: Replacement = { ids, key: t.key + ':hero:' + slug, state, segments, circles };
  if (!ids.size) return entry;
  const list = byTile.get(t) ?? [];
  list.push(entry);
  byTile.set(t, list);
  return entry;
}

export function showReplacement(ctx: Ctx, buildings: System | undefined, entry: Replacement) {
  for (const id of entry.ids) ctx.hidden.add(id);
  release(ctx, buildings, entry);
  if (entry.segments.length) ctx.solids.addSegments(entry.key, 'hero', entry.segments);
  if (entry.circles.length) ctx.solids.addCircles(entry.key, 'hero', entry.circles);
}

export function release(ctx: Ctx, buildings: System | undefined, entry: Replacement) {
  if (!entry.part) {
    if (entry.state.shown) ctx.solids.remove(entry.key, 'hero');
    return;
  }
  entry.part.live = false; // also cancels an outstanding building worker result
  buildings?.offTile?.(entry.part);
  ctx.solids.remove(entry.key);
  entry.part = undefined;
}

export function separateLandmarks(buildings: System): System {
  return {
    ...buildings,
    async onTile(t) {
      const entries = byTile.get(t);
      if (!entries) return buildings.onTile?.(t);
      let rest = t.meta.b;
      const work = [];
      for (const entry of entries) {
        if (entry.state.shown) continue; // already handled by ctx.hidden
        const b = rest.filter(r => entry.ids.has(r.i));
        rest = rest.filter(r => !entry.ids.has(r.i));
        entry.part = { ...t, key: entry.key, meta: { ...t.meta, b } };
        work.push(buildings.onTile?.(entry.part));
      }
      // Inherit the real tile's live flag across the worker await.
      const main = Object.create(t) as TileData;
      main.meta = { ...t.meta, b: rest };
      work.push(buildings.onTile?.(main));
      await Promise.all(work);
    },
  };
}
