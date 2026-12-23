import type { CityIndex, Quality } from './types';

const qualities = ['low', 'medium', 'high', 'ultra'];
export const isQuality = (v: unknown): v is Quality => typeof v === 'string' && qualities.includes(v);
const systems = 'post sky landmarks_core landmarks_venues landmarks_hero ground buildings structures bikeinfra props trees flora far traffic people bike audio hud layers'.split(' ');
const effects = 'msaa2 msaa4 nomsaa outns oldmsaa noclean inject bad nowet noao aofull di1 dm1 nobloom nosmaa raw'.split(' ');
type Check = (value: string) => boolean;
const range = (min: number, max: number, integer = false): Check => s =>
  !!s.trim() && Number.isFinite(+s) && +s >= min && +s <= max && (!integer || Number.isInteger(+s));
const list = (choices: string[]): Check => s => s.length <= 256 && s.split(',').every(x => choices.includes(x));
const flag: Check = s => s === '' || s === '1', toggle: Check = s => s === '0' || s === '1';
const checks = new Map<string, Check>(Object.entries({
  y: range(-500, 10000), q: isQuality, r: range(1, 3, true), h: range(0, 24), a: range(-360, 360), wet: range(0, 1),
  v: s => ['first', 'chase'].includes(s), wx: s => ['clear', 'overcast', 'rain'].includes(s),
  dpr: range(.25, 3), shc: range(1, 6, true), shr: range(1, 1000), chime: range(1, 12, true),
  fdbg: range(0, 2, true), gdbg: range(0, 3),
  cam: s => s.split(',').length === 6 && s.split(',').every(range(-14000, 14000)),
  layers: s => s.length <= 256 && (s === '' || s.split(',').every(id => /^[a-z][a-z0-9_-]*$/.test(id.trim()))),
  only: list(systems), off: list(systems), pp: list(effects),
  hud: toggle, phone: toggle, title: toggle, dyn: toggle, audio: toggle, tpre: toggle, shs: toggle,
  raw: flag, trafficdebug: flag, nofix: flag, dbg: flag,
} satisfies Record<string, Check>));

export function parseRide(search: string, index?: CityIndex) {
  const p = new URLSearchParams(search);
  for (const [key, valid] of checks) if (p.has(key) && !valid(p.get(key)!)) p.delete(key);
  if (index) checkPosition(p, index);
  return p;
}

export function checkPosition(p: URLSearchParams, index: CityIndex) {
  for (const key of ['x', 'z'] as const) {
    const value = p.get(key), lo = index[`${key}0`] * index.tile, hi = index[`${key}1`] * index.tile;
    if (value !== null && (!range(lo, hi)(value) || +value >= hi)) p.delete(key);
  }
}

// This is the first import in main. Legacy systems also read debug switches
// directly from the address, so remove invalid ones before they initialise.
export const params = parseRide(location.search);
const url = new URL(location.href);
if (params.toString() !== url.searchParams.toString()) {
  url.search = params.toString();
  history.replaceState(history.state, '', url);
}

export function resumeURL(player: { pos: { x: number; z: number; y?: number }; heading: number }, hour: number) {
  const next = new URL(location.href);
  if (player.pos.y !== undefined) next.searchParams.set('y',String(player.pos.y));
  const angle = player.heading * 180 / Math.PI % 360;
  for (const [k, v] of Object.entries({ x: player.pos.x, z: player.pos.z, a: angle, h: hour, raw: 1 }))
    next.searchParams.set(k, String(v));
  return next;
}
