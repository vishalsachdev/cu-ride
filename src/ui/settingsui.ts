import { phone } from '../core/device';
import { h, fmtClock, rangeValue } from './dom';
import { settings, touch, save, DEFAULTS, type Settings } from './store';
import type { Quality } from '../core/types';
/** Settings panel body. `apply` is called with the key that changed; a quality change needs a reload, so it offers a button. */
const SUN: [string, number][] = [['Sunrise', 7.2], ['Morning', 9.5], ['Noon', 13], ['Afternoon', 16.2], ['Golden hour', 17.8], ['Dusk', 18.8], ['Night', 22]];
// A link can override the saved choice until the rider selects another quality.
let pending: Quality | 'auto' | undefined;
export function settingsBody(apply: (k: keyof Settings) => void, running: Quality | 'auto', rebuild: () => void): HTMLElement {
  const seg = <K extends keyof Settings>(key: K, label: string, opts: [Settings[K], string][], note?: string) => {
    const name = 'set-' + key, box = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
    for (const [v, t] of opts) { const i = h('input', { type: 'radio', name, value: String(v), checked: (key === 'quality' ? pending ?? running : settings[key]) === v, onchange: () => { settings[key] = v; if (key === 'quality') pending = settings.quality; touch(); apply(key); } }); box.append(h('label', {}, i, h('span', { text: t }))); }
    return h('div', {}, h('div', { class: 'field' }, h('span', { class: 'lab', text: label }), box), note ? h('p', { class: 'note', text: note }) : null);
  };
  const slider = (key: 'volume', label: string, fmt: (v: number) => string, min: number, max: number, step: number) => {
    const out = h('span', { class: 'val' }), id = 'set-' + key;
    const r = h('input', { type: 'range', id, min, max, step, value: settings[key], oninput: () => { settings[key] = +r.value; rangeValue(r, out, fmt(+r.value)); touch(); apply(key); } });
    rangeValue(r, out, fmt(settings[key]));
    return h('div', { class: 'field' }, h('label', { for: id, text: label }), r, out);
  };
  const check = (key: 'muted' | 'minimap' | 'hud' | 'bigText', label: string) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: settings[key], onchange: (e: Event) => { settings[key] = (e.target as HTMLInputElement).checked; touch(); apply(key); } }), h('span', { text: label }));
  // time of day
  const clock = h('span', { class: 'val', id: 'set-hour-val' });
  const hour = h('input', { type: 'range', id: 'set-hour', min: 0, max: 24, step: 0.1, value: settings.hour, oninput: () => { settings.hour = +hour.value % 24; rangeValue(hour, clock, fmtClock(settings.hour)); touch(); apply('hour'); } });
  rangeValue(hour, clock, fmtClock(settings.hour));
  const presets = h('div', { class: 'presets' }, ...SUN.map(([n, v]) => h('button', { class: 'btn small', type: 'button', onclick: () => { hour.value = String(v); hour.dispatchEvent(new Event('input')); }, text: n })));
  const q = seg('quality', 'Graphics quality', [['auto', ((window as any).CU?.ctx?.auto?.label ? 'Auto (' + (window as any).CU.ctx.auto.label + ')' : 'Auto')], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ...(phone ? [] : [['ultra', 'Ultra']])] as [Quality | 'auto', string][], 'Quality changes need a reload. Your position and progress are kept.');
  const reload = h('button', { class: 'btn small primary', type: 'button', hidden: (pending ?? running) === running, text: 'Reload to apply quality', onclick: () => {
    if (!save(true)) {
      warning.textContent = 'Couldn’t save your ride. Check browser storage and try again.';
      return;
    }
    const url = new URL(location.href);
    url.searchParams.delete('q');
    history.replaceState(history.state, '', url);
    location.reload();
  } });
  const warning = h('div', { class: 'note', role: 'alert' });
  q.addEventListener('change', () => { reload.hidden = settings.quality === running; warning.textContent = ''; }); q.append(reload, warning);
  return h('div', {},
    h('fieldset', { class: 'group' }, h('legend', { text: 'World' }),
      h('div', { class: 'field' }, h('label', { for: 'set-hour', text: 'Time of day' }), hour, clock), presets,
      seg('weather', 'Weather', [['clear', 'Clear'], ['overcast', 'Overcast'], ['rain', 'Rain']])),
    h('fieldset', { class: 'group' }, h('legend', { text: 'Ride' }),
      seg('camera', 'Camera', [['chase', 'Behind the bike'], ['first', 'Handlebar view']]),
      seg('units', 'Speed units', [['mph', 'mph'], ['kmh', 'km/h']])),
    h('fieldset', { class: 'group' }, h('legend', { text: 'Sound' }), slider('volume', 'Volume', (v) => Math.round(v * 100) + '%', 0, 1, 0.05), check('muted', 'Mute all sound')),
    h('fieldset', { class: 'group' }, h('legend', { text: 'Display' }), q,
      check('hud', 'Show the ride display'), check('minimap', 'Show the minimap'), check('bigText', 'Larger interface text'),
      seg('calm', 'Motion', [['system', 'Follow my device'], ['on', 'Reduce motion']], 'Keep north at the top of the minimap. Stop menu motion. Make the camera move less.')),
    h('button', { class: 'btn quiet small', type: 'button', text: 'Restore defaults', onclick: () => { Object.assign(settings, DEFAULTS, { quality: settings.quality }); touch(); apply('hour'); apply('weather'); apply('camera'); apply('units'); apply('minimap'); apply('volume'); settings.muted = DEFAULTS.muted; apply('muted'); apply('hud'); apply('bigText'); apply('calm'); rebuild(); } }));
}
