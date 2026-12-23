import type { GuestLook } from '../guests';
/** Invented people. The drawing in the talk panel and the body on the street share these colours. */
export interface Person { name: string; look: GuestLook; skin: string; hair: string; cut: 'short' | 'long' | 'bun' | 'bob' | 'tail' | 'cap'; brows?: number; beard?: boolean; lines?: boolean }
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export const cast = {
  wendell: { name: 'Wendell', skin: '#e9bd9c', hair: '#b9bbbd', cut: 'short', beard: true, lines: true, look: { body: 3, top: 0xe8dfc8, coat: 0x8a5a34, legs: 0x3a4152, hair: 5 } },
  abara: { name: 'Mr. Abara', skin: '#6d4430', hair: '#c3c3c0', cut: 'short', lines: true, look: { body: 1, top: 0x2f7a6d, coat: 0x2f7a6d, legs: 0x5b4a3c, hair: 5, glasses: true } },
  marisol: { name: 'Marisol', skin: '#d9a37c', hair: '#2b2220', cut: 'tail', look: { body: 4, top: 0xc8443a, coat: 0xc8443a, legs: 0x2a2e44, bag: 0x2e6a78, hair: 0, pack: true } },
  priya: { name: 'Priya', skin: '#8a5538', hair: '#1f1a1b', cut: 'long', look: { body: 14, top: 0xe2c06a, coat: 0x4a5f86, legs: 0x4c4238, hair: 0 } },
  june: { name: 'June', skin: '#e6b79a', hair: '#9d9a98', cut: 'bob', lines: true, look: { body: 9, top: 0x7fb0c4, coat: 0x3d5a45, legs: 0x3b3b40, hair: 5 } },
  lou: { name: 'Lou', skin: '#dba684', hair: '#4a3022', cut: 'cap', look: { body: 2, top: 0x6f93ad, coat: 0xeee9dd, legs: 0x35353a, hair: 1 } },
  teo: { name: 'Teo', skin: '#d8a67f', hair: '#3a2a22', cut: 'cap', look: { body: 13, top: 0xd9cfb4, coat: 0x4f6b3c, legs: 0x5a4d3b, hair: 1, beanie: true } },
  kit: { name: 'Kit', skin: '#efc3a5', hair: '#a2512c', cut: 'bun', look: { body: 11, top: 0xf0a23c, coat: 0xf0a23c, legs: 0x2b2f4a, hair: 3 } },
  sam: { name: 'Sam', skin: '#7a4a33', hair: '#2a2120', cut: 'bun', look: { body: 6, top: 0xd8b45a, coat: 0x2c3f73, legs: 0x26262c, hair: 0 } },
} satisfies Record<string, Person>;
export type Who = keyof typeof cast | 'dot';
export const nameOf = (w: Who) => w === 'dot' ? 'Aunt Dot, by letter' : cast[w].name;

const NS = 'http://www.w3.org/2000/svg';
function shape(tag: string, at: Record<string, string | number>) {
  const e = document.createElementNS(NS, tag);
  for (const k in at) e.setAttribute(k, String(at[k]));
  return e;
}
/** A small flat portrait. Aunt Dot is only ever a letter with a dotted seal. */
export function portrait(who: Who): SVGSVGElement {
  const svg = shape('svg', { viewBox: '0 0 64 64', width: 52, height: 52, 'aria-hidden': 'true' }) as SVGSVGElement;
  const add = (tag: string, at: Record<string, string | number>) => svg.append(shape(tag, at));
  if (who === 'dot') {
    add('rect', { width: 64, height: 64, rx: 12, fill: '#6b4a5a' });
    add('path', { d: 'M9 17h46v32H9z', fill: '#f3e7cf' });
    add('path', { d: 'M9 17l23 19 23-19', fill: '#fff8e6', stroke: '#c9b48c', 'stroke-width': 1.5 });
    add('circle', { cx: 32, cy: 35, r: 6.5, fill: '#d2553d' });
    add('circle', { cx: 32, cy: 35, r: 1.8, fill: '#f3e7cf' });
    return svg;
  }
  const p: Person = cast[who], coat = hex(p.look.coat), top = hex(p.look.top), { hair, skin, cut } = p;
  add('rect', { width: 64, height: 64, rx: 12, fill: '#d8c9a8' });
  add('circle', { cx: 49, cy: 14, r: 7, fill: '#f2b45f' });
  if (cut === 'long') add('path', { d: 'M17 28q0-17 15-17t15 17v21H17z', fill: hair });
  if (cut === 'tail') add('path', { d: 'M44 17q11 5 7 24-3 3-6-1z', fill: hair });
  if (cut === 'bun') add('circle', { cx: 32, cy: 10, r: 6.5, fill: hair });
  add('path', { d: 'M6 64q1-17 18-19h16q17 2 18 19z', fill: coat });
  add('path', { d: 'M25 44h14l-7 11z', fill: top });
  add('path', { d: 'M27 37h10v8q-5 5-10 0z', fill: skin });
  add('path', { d: 'M27 40q5 5 10 0v3q-5 4-10 0z', fill: '#0002' });
  add('path', { d: 'M20 26q0-13 12-13t12 13q0 15-12 16-12-1-12-16z', fill: skin });
  if (p.beard) add('path', { d: 'M20 29q2 6 6 5 6-3 12 0 4 1 6-5-1 14-12 15-11-1-12-15z', fill: hair });
  // the hair line
  if (cut === 'short') add('path', { d: 'M19 27q-2-16 13-17 15 1 13 17-2-8-6-9-8 2-14 0-4 2-6 9z', fill: hair });
  if (cut === 'long' || cut === 'tail' || cut === 'bun') add('path', { d: 'M19 27q-1-16 13-16t13 16q-3-9-12-10-9 1-14 10z', fill: hair });
  if (cut === 'bob') add('path', { d: 'M16 38q-1-28 16-28t16 28q-5 2-6-2 1-11-3-15-9 3-15-1-3 7-2 16-2 4-6 2z', fill: hair });
  if (cut === 'cap') {
    add('path', { d: 'M19 29q-1-6 0-8h26q1 3 0 8l-2-5H21z', fill: hair });
    add('path', { d: 'M18 22q0-13 14-13t14 13q-14-4-28 0z', fill: who === 'lou' ? '#f7f3e9' : '#a9482f' });
  }
  for (const x of [27, 37]) {
    add('circle', { cx: x, cy: 28, r: 1.7, fill: '#221a18' });
    add('path', { d: `M${x - 3} 23.6q3-2 6 0`, fill: 'none', stroke: hair, 'stroke-width': 1.5, 'stroke-linecap': 'round' });
  }
  if (p.look.glasses) for (const x of [27, 37]) add('circle', { cx: x, cy: 28, r: 4.4, fill: '#fff2', stroke: '#26211f', 'stroke-width': 1.3 });
  if (p.lines) for (const s of [-1, 1]) add('path', { d: `M${32 + s * 9} 30q${s * 2} 1 ${s * 1.6} 3`, fill: 'none', stroke: '#0003', 'stroke-width': 1 });
  add('path', { d: 'M31 32.5q1.4 1.2 2.4 0', fill: 'none', stroke: '#0004', 'stroke-width': 1.2, 'stroke-linecap': 'round' });
  add('path', { d: 'M28 36.5q4 3 8 0', fill: 'none', stroke: '#6b2a22', 'stroke-width': 1.5, 'stroke-linecap': 'round' });
  return svg;
}
