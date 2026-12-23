import { DATA } from '../core/world';
import { edgesNear, getGraph, nearOnEdge, rank, isRoad, type Edge, type Here } from './geo';
/**
 * The label for the place under the rider, from data the game already has: street names in graph.cut, park, campus and landmark names in
 * landmarks.json, discover.json and places.json. Never a bare "Footpath": an unnamed way takes the street it follows, or the named park,
 * quad or building around it, or the nearest named street. Plain words, no invented names.
 */
interface Area { n: string; x: number; z: number; r: number; park: boolean }
const CELL = 200, key = (cx: number, cz: number) => (cx + 64) * 256 + (cz + 64); let grid: Map<number, Area[]> | null = null, loading: Promise<void> | null = null;
const KIND: Record<string, string> = { footway: 'Path', path: 'Path', pedestrian: 'Walkway', cycleway: 'Bike path', service: 'Alley', track: 'Track', steps: 'Steps' };
export function loadNames(): Promise<void> {
  return (loading ??= Promise.all([DATA + 'landmarks.json', DATA + 'discover.json', DATA + 'places.json'].map((u) => fetch(u).then((r) => r.json()).catch(() => []))).then(([lm, dc, pl]) => {
    const seen = new Set<string>(), all: Area[] = [], add = (n: string, x: number, z: number, r: number, park: boolean) => { if (!n || !isFinite(x) || seen.has(n + Math.round(x / 40) + Math.round(z / 40))) return; seen.add(n + Math.round(x / 40) + Math.round(z / 40)); all.push({ n, x, z, r, park }); };
    const isPark = (n: string, t: string) => (t === 'park' || /\b(park|arboretum|plots?|woodlands|playground)\b/i.test(n)) && !/parking|family dentistry|church|volleyball|splash|pavilion|aquatic|manor|residences|on the park/i.test(n);
    for (const l of lm) add(l.n, l.x, l.z, /quad/i.test(l.n) ? 150 : isPark(l.n, l.t) ? 120 : 45, isPark(l.n, l.t) || /quad/i.test(l.n));
    for (const d of dc) add(d.name, d.x, d.z, Math.max(35, Math.min(d.r ?? 40, 120)), /park|quad|arboretum/i.test(d.name));
    for (const p of pl) { const [n, c, x, z] = p; if (c === 'park' && isPark(n, 'park')) add(n, x, z, 110, true); else if (c === 'campus_building' || c === 'historic_site' && /hall|building|laborator|center|centre|library|union|stadium|museum/i.test(n)) add(n, x, z, 40, false); }
    const g = new Map<number, Area[]>(); for (const a of all) { const R = Math.ceil(a.r / CELL); for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) { const k = key(Math.floor(a.x / CELL) + i, Math.floor(a.z / CELL) + j); (g.get(k) ?? (g.set(k, []), g.get(k)!)).push(a); } }
    grid = g;
  }));
}
/** The most specific named area covering (x,z): the closest by fraction of its radius, parks and quads before single buildings only when both cover the point. */
export function areaAt(x: number, z: number): Area | null {
  let best: Area | null = null, bs = 2; for (const a of grid?.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) { const f = Math.hypot(a.x - x, a.z - z) / a.r; if (f < 1 && f - (a.park ? 0.25 : 0) < bs) { bs = f - (a.park ? 0.25 : 0); best = a; } }
  return best;
}
const sc: number[] = [];
/** Nearest named road (not a path) within r metres: name and distance. */
export function streetNear(x: number, z: number, r: number): { name: string; d: number; e: Edge } | null {
  if (!getGraph()) return null; let best: { name: string; d: number; e: Edge } | null = null, bs = 1e9;
  for (const i of edgesNear(x, z, r, sc)) { const e = getGraph()!.edges[i]; if (!e.n || (!isRoad(e) && e.h !== 'service')) continue; const d = nearOnEdge(e, x, z).d, s = d + rank(e) * 1.5; if (d <= r && s < bs) { bs = s; best = { name: e.n, d, e }; } }
  return best;
}
/** Short name of the street an unnamed edge follows: the shared name of the named streets at its end nodes, when both agree. */
function viaNodes(e: Edge): string | null {
  const g = getGraph()!; let a: string | null = null;
  for (const n of [e.a, e.b]) { let nm: string | null = null; for (const j of g.adj[n]) { const o = g.edges[j]; if (o !== e && o.n && isRoad(o)) { nm = o.n; break; } } if (!nm) continue; if (a && a !== nm) return null; a = nm; }
  return a;
}
export function placeLabel(x: number, z: number, here: Here | null): string {
  const e = here?.edge; if (e?.n) return e.n;
  // 1. a named street running beside it (sidewalk, path along a road)
  const s1 = streetNear(x, z, 20); if (s1 && (e?.h === 'footway' || e?.h === 'path' || e?.h === 'pedestrian' || e?.h === 'cycleway' || !e)) return s1.name;
  const a = areaAt(x, z), word = e ? (e.h === 'service' && a ? 'Drive' : KIND[e.h] ?? 'Street') : 'Open ground';
  // 2. the named park, quad or building around it
  if (a) return a.park ? (e ? `${word} in ${a.n}` : a.n) : (e ? `${word} by ${a.n}` : `Near ${a.n}`);
  // 3. an alley or drive: the street it leaves
  if (e && (e.h === 'service')) { const v = viaNodes(e) ?? s1?.name ?? streetNear(x, z, 60)?.name; if (v) return `Alley off ${v}`; }
  // 4. the neighbourhood street
  const s2 = streetNear(x, z, 90); if (s2) return e ? `${e.h === 'service' ? 'Drive' : word} near ${s2.name}` : `Near ${s2.name}`;
  const s3 = streetNear(x, z, 220); return s3 ? `Near ${s3.name}` : e ? word : 'Open ground';
}
