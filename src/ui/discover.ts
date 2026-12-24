import type { Ctx } from '../core/types';
import { DATA } from '../core/world';
import { h, fmtDist } from './dom';
import { hints } from './discovery_hints';
import { progress, touch } from './store';
export interface Landmark { id: string; name: string; cat: string; x: number; z: number; r: number; fact: string; src: string }
/** About 40 real places. Each has a position from OpenStreetMap or Overture data and one sentence checked against the public source in `src`. */
export function createDiscover(ctx: Ctx, toast: (kicker: string, title: string, body: string, ms?: number, spoken?: string) => void, travel: (x: number, z: number, name: string) => void) {
  let list: Landmark[] = [], acc = 0; const found = new Set(progress.found), listeners = new Set<() => void>();
  let redraw: (() => void) | undefined;
  let loading = false;
  async function load(retry = false) {
    if (loading || list.length) return;
    loading = true;
    redraw?.();
    try {
      const r = await fetch(DATA + 'discover.json', retry ? { cache: 'reload' } : undefined);
      if (!r.ok) return;
      const data = await r.json();
      if (Array.isArray(data) && data.length && data.every(l => typeof l?.name === 'string' &&
        typeof l.id === 'string' && Number.isFinite(l.x) && Number.isFinite(l.z) && l.r > 0)) list = data;
    } catch { /* Offer another attempt in the panel. */ }
    finally {
      loading = false;
      if (list.length) listeners.forEach(f => f());
      else redraw?.();
    }
  }
  const ready = load();
  const api = {
    ready, get list() { return list; }, get count() { return found.size; }, isFound: (id: string) => found.has(id), onChange: (f: () => void) => listeners.add(f),
    closePanel() { if (redraw) listeners.delete(redraw); redraw = undefined; },
    update(dt: number) {
      acc += dt; if (acc < 0.3 || !list.length) return; acc = 0; const p = ctx.player.pos;
      for (const l of list) { if (found.has(l.id)) continue; const dx = l.x - p.x, dz = l.z - p.z; if (dx * dx + dz * dz < l.r * l.r) { found.add(l.id); progress.found = [...found]; touch(); toast(`Discoveries · ${found.size} of ${list.length}`, l.name, globalThis.matchMedia?.('(pointer: coarse)').matches ? 'Tap the pin for details.' : 'Press L for details.', 3500, `Discovered ${l.name}. ${l.fact}`); ctx.emit('discover', l); listeners.forEach((f) => f()); } }
    },
    panel(close: () => void): HTMLElement {
      const wrap = h('div', {}), draw = () => {
        wrap.textContent = '';
        if (!list.length) {
          wrap.append(h('p', { role: 'status', text: loading ? 'Loading places…' : 'Couldn’t load places.' }));
          if (!loading) wrap.append(h('button', { class: 'btn', type: 'button', text: 'Retry', onclick: () => load(true) }));
          return;
        }
        const pct = found.size / list.length * 100;
        wrap.append(h('div', { class: 'progress-line' }, h('strong', { text: `${found.size} of ${list.length} found` }), h('div', { class: 'bar', role: 'presentation' }, h('span', { style: `width:${pct}%` }))),
          h('p', { class: 'sub', text: 'Ride within a few dozen metres of a place to discover it. Names and locations come from OpenStreetMap. Each card links to its source.' }));
        const ul = h('ul', { class: 'cards' });
        let position = 0;
        for (const l of [...list].sort((a, b) => Number(found.has(b.id)) - Number(found.has(a.id)) || a.name.localeCompare(b.name))) {
          position++;
          const f = found.has(l.id), title = f ? l.name : hints[l.id] ?? l.cat;
          ul.append(h('li', { class: 'card ' + (f ? 'found' : 'lock') },
            h('span', { class: 'dot', 'aria-hidden': 'true', text: f ? '\u2713' : '' }), h('div', {}, h('div', { class: 'nm', text: title }), h('div', { class: 'ct', text: f ? l.cat : 'Not found yet \u00b7 ' + fmtDist(Math.hypot(l.x - ctx.player.pos.x, l.z - ctx.player.pos.z)) + ' away' })),
            h('button', { class: 'btn small go', type: 'button', 'aria-label': `Ride here, ${f ? l.name : title + ', place ' + position + ' of ' + list.length}`, onclick: () => { close(); travel(l.x, l.z, l.name); }, text: 'Ride here' }),
            f && h('div', { class: 'fact' }, l.fact + ' ', h('a', { href: l.src, target: '_blank', rel: 'noopener', text: 'Source', 'aria-label': 'Source for ' + l.name }))));
        }
        wrap.append(ul);
      };
      api.closePanel(); void load(true); redraw = draw; listeners.add(draw); draw(); return wrap;
    },
  };
  return api;
}
