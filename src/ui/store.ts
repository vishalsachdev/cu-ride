import type { CityIndex, Quality } from '../core/types';
/** Settings and progress, kept in localStorage under one key. Every access is guarded: private mode and quota errors must not break the ride. */
export interface Settings {
  hour: number; weather: 'clear' | 'overcast' | 'rain'; quality: Quality | 'auto'; volume: number; muted: boolean; camera: 'chase' | 'first';
  units: 'mph' | 'kmh'; minimap: boolean; hud: boolean; bigText: boolean; calm: 'system' | 'on';
}
export interface Progress { found: string[]; dist: number; time: number; pos: { x: number; z: number; a: number; y?: number } | null; routes: string[] }
export const DEFAULTS: Settings = { hour: 16.2, weather: 'clear', quality: 'auto', volume: 0.7, muted: false, camera: 'chase', units: 'mph', minimap: true, hud: true, bigText: false, calm: 'system' };
const KEY = 'cuRide.v1';
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const numberIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
// Both lists contain short identifiers, currently 36 places and 8 routes.
function ids(v: unknown): string[] {
  return Array.isArray(v) && v.length <= 1024 && v.every(id => typeof id === 'string' && id.length > 0 && id.length <= 128)
    ? [...new Set<string>(v)] : [];
}
function load() {
  let raw: unknown;
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* private mode or damaged JSON */ }
  const root = record(raw), s = record(root.settings), p = record(root.progress), pos = record(p.pos);
  const saved: Partial<Settings> = {};
  if (numberIn(s.hour, 0, 24)) saved.hour = s.hour;
  if (numberIn(s.volume, 0, 1)) saved.volume = s.volume;
  if (s.weather === 'clear' || s.weather === 'overcast' || s.weather === 'rain') saved.weather = s.weather;
  if (s.quality === 'auto' || s.quality === 'low' || s.quality === 'medium' || s.quality === 'high' || s.quality === 'ultra') saved.quality = s.quality;
  if (s.camera === 'chase' || s.camera === 'first') saved.camera = s.camera;
  if (s.units === 'mph' || s.units === 'kmh') saved.units = s.units;
  if (s.calm === 'on' || s.calm === 'system') saved.calm = s.calm;
  for (const k of ['muted', 'minimap', 'hud', 'bigText'] as const) if (typeof s[k] === 'boolean') saved[k] = s[k];
  const progress: Progress = {
    found: ids(p.found), routes: ids(p.routes), pos: null,
    dist: numberIn(p.dist, 0, Number.MAX_SAFE_INTEGER) ? p.dist : 0,
    time: numberIn(p.time, 0, Number.MAX_SAFE_INTEGER) ? p.time : 0,
  };
  if (numberIn(pos.x, -14000, 14000) && numberIn(pos.z, -14000, 14000) && numberIn(pos.a, -1e6, 1e6)) {
    progress.pos = { x: pos.x, z: pos.z, a: pos.a };
    if (numberIn(pos.y, -500, 10000)) progress.pos.y = pos.y;
  }
  return { settings: { ...DEFAULTS, ...saved }, hadSaved: Object.keys(saved).length > 0, progress };
}
export const { settings, hadSaved, progress } = load();
// The map index is loaded after the graphics preference is read.
export function checkSavedPosition({ tile, x0, x1, z0, z1 }: CityIndex) {
  const p = progress.pos;
  if (p && (p.x < x0 * tile || p.x >= x1 * tile || p.z < z0 * tile || p.z >= z1 * tile)) progress.pos = null;
}

type Sky = Pick<Settings, 'hour' | 'weather'>;
let ownSky: Sky | null = null;
// Night guidance and the story can overlap. Keep the rider's sky under both.
let beforeNight: number | undefined;
export function routeNight(on: boolean, hour: number) {
  if (on) {
    beforeNight = hour;
    return settings.hour = 22;
  }
  const previous = beforeNight;
  beforeNight = undefined;
  if (previous !== undefined && hour === 22) return settings.hour = previous;
  return hour;
}
export function chooseHour(hour: number) {
  if (!ownSky) beforeNight = undefined;
  settings.hour = hour;
  return hour;
}
export function storySky(to: Partial<Sky> | null, hour: number) {
  if (to) {
    ownSky ??= { hour: beforeNight ?? hour, weather: settings.weather };
    return to;
  }
  const restore = ownSky;
  ownSky = null;
  if (restore && beforeNight !== undefined) {
    beforeNight = restore.hour;
    restore.hour = 22;
  }
  return restore;
}
let dirty = false, lastSave = 0;
export const touch = () => { dirty = true; };
export function save(force = false): boolean {
  if (!dirty) return true;
  const now = performance.now();
  if (!force && now - lastSave < 4000) return false;
  lastSave = now;
  try { localStorage.setItem(KEY, JSON.stringify({ settings: { ...settings, hour: beforeNight ?? settings.hour, ...ownSky }, progress })); }
  catch { return false; } // Keep the pending changes, but still throttle automatic retries.
  dirty = false;
  return true;
}
addEventListener('pagehide', () => save(true)); document.addEventListener('visibilitychange', () => { if (document.hidden) save(true); });
