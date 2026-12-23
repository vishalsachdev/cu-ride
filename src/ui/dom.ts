/** Tiny DOM helpers so the UI files stay readable without a framework. */
type Kid = Node | string | null | false | undefined;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list' && k !== 'role') (e as any)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c) e.append(c);
  return e;
}
const NS = 'http://www.w3.org/2000/svg';
/** Inline icon from a path list. Strokes use currentColor so they follow the theme. */
export function icon(paths: string[], cls = ''): SVGSVGElement {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls);
  for (const d of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
}
export const ICON = {
  map: ['M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z', 'M9 4v14', 'M15 6v14'],
  pin: ['M12 21s-6-5.4-6-10a6 6 0 0 1 12 0c0 4.6-6 10-6 10z', 'M12 8.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  route: ['M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M8 17h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6'],
  camera: ['M4 8h3l2-3h6l2 3h3v11H4z', 'M12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z'],
  gear: ['M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 8.5 4 8l-1 3 2 1v2l-2 1 1 3 2-.5L7.5 19l-.5 2 3 1 1-2h2l1 2 3-1-.5-2 1.5-1.5 2 .5 1-3-2-1z'],
  help: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7', 'M12 17h.01'],
  heart: ['M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z'],
  play: ['M8 5v14l11-7z'],
  straight: ['M12 20V5', 'M6 10l6-6 6 6'],
  left: ['M18 20v-6a4 4 0 0 0-4-4H5', 'M9 5 4 10l5 5'],
  right: ['M6 20v-6a4 4 0 0 1 4-4h9', 'M15 5l5 5-5 5'],
  flag: ['M6 21V4', 'M6 5h12l-2 4 2 4H6'],
};
/** Add separate messages so simultaneous events cannot overwrite one another.
 * The front dialog needs its own outlet while the rest of the page is modal. */
export function liveRegion() {
  return h('div', { class: 'sr dialog-live', 'aria-live': 'polite', 'aria-relevant': 'additions' });
}
export function announce(msg: string) {
  const live = document.querySelector?.<HTMLElement>('#boot:not(.hidden,.gone) #boot-live, .scrim:not([hidden]) .dialog-live, .map:not([hidden]) .dialog-live')
    ?? document.getElementById('ride-live');
  if (!live || !msg) return;
  live.append(h('div', { text: msg }));
  if (live.childElementCount > 8) live.firstElementChild?.remove();
}

/** Keep the displayed value and accessible description identical, including programmatic changes. */
export function rangeValue(input: HTMLInputElement, out: HTMLElement, text: string) {
  out.textContent = text;
  input.setAttribute('aria-valuetext', text);
}
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const fmtDist = (m: number) => { const ft = m * 3.281; return ft < 900 ? `${Math.max(10, Math.round(ft / 10) * 10)} ft` : `${(m / 1609.34).toFixed(m < 8000 ? 2 : 1)} mi`; };
export const fmtClock = (hour: number) => { const t = ((hour % 24) + 24) % 24, hh = Math.floor(t), mm = Math.floor((t - hh) * 60), h12 = hh % 12 || 12; return `${h12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`; };
export const fmtDur = (s: number) => { const m = Math.floor(s / 60), ss = Math.floor(s % 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`; };
