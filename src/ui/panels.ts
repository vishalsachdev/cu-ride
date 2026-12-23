import { h, liveRegion } from './dom';
import { keyOwner } from '../core/input';

/** Tab stays in the front dialog, including the title before a ride. */
export function trapTab(el: HTMLElement, e: KeyboardEvent) {
  if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const stops = [...el.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select,a[href],[tabindex="0"]')]
    .filter(n => n.offsetParent !== null && !n.closest('[inert],[hidden]'));
  const first = stops[0], last = stops.at(-1);
  if (first && last && (document.activeElement === (e.shiftKey ? first : last) || !el.contains(document.activeElement))) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

/** One modal at a time on top, a stack beneath it (for example Settings opened from the Menu). Handles focus trap and focus return. */
export interface PanelEntry { id: string; el: HTMLElement; opener: HTMLElement | null; onClose?: () => void }
export function createPanels(root: HTMLElement) {
  const stack: PanelEntry[] = [];
  root.addEventListener('keydown', (e) => {
    const top = stack[stack.length - 1]; if (!top || e.key !== 'Tab') return;
    trapTab(top.el, e);
  });
  const api = {
    get top() { return stack[stack.length - 1]; }, get count() { return stack.length; }, has: (id: string) => stack.some((s) => s.id === id),
    open(id: string, el: HTMLElement, onClose?: () => void, focus?: HTMLElement | null) {
      if (api.has(id)) return; const prev = stack[stack.length - 1];
      const opener = document.activeElement as HTMLElement | null; if (prev) prev.el.hidden = true; stack.push({ id, el, opener, onClose }); root.append(el);
      queueMicrotask(() => api.top?.el === el && (focus ?? el.querySelector<HTMLElement>('[autofocus],button,input'))?.focus({ preventScroll: true }));
    },
    close(id?: string) {
      const i = id ? stack.findIndex((s) => s.id === id) : stack.length - 1; if (i < 0) return; const [p] = stack.splice(i, 1); p.el.remove(); p.onClose?.();
      const now = stack[stack.length - 1]; if (now) { now.el.hidden = false; (p.opener && now.el.contains(p.opener) ? p.opener : now.el.querySelector<HTMLElement>('button,input'))?.focus({ preventScroll: true }); } else if (p.opener?.isConnected) p.opener.focus({ preventScroll: true });
    },
    closeAll() { while (stack.length) api.close(); },
  };
  return api;
}
/** Standard sheet: scrim, titled dialog, close button. */
export function sheet(title: string, body: HTMLElement, close: () => void, wide = false): HTMLElement {
  const id = 'sheet-' + title.replace(/\W+/g, '-').toLowerCase();
  const region = h('div', { class: 'body', tabindex: 0, role: 'region', 'aria-labelledby': id }, body);
  // Close is the initial focus. Let readers scroll immediately, even in a text-only sheet.
  const x = h('button', { class: 'x', type: 'button', onclick: close, text: 'Close', onkeydown(e: KeyboardEvent) {
    if (keyOwner('panel', e) !== 'native' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const page = Math.max(40, region.clientHeight - 32);
    const steps: Record<string, number> = { ArrowDown: 40, ArrowUp: -40, PageDown: page, PageUp: -page, Home: -region.scrollHeight, End: region.scrollHeight };
    if (Object.hasOwn(steps, e.key)) { e.preventDefault(); region.scrollTop += steps[e.key]; }
  } });
  const dlg = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id, style: wide ? 'width:min(860px,100%)' : '' }, h('header', {}, h('h2', { id, text: title }), x), region, liveRegion());
  return h('div', { class: 'scrim', onpointerdown: (e: Event) => { if (e.target === e.currentTarget) close(); } }, dlg);
}
