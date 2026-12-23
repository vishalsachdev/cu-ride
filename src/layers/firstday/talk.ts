import { h, icon, ICON, fmtDist, announce } from '../../ui/dom';
import { nameOf, portrait, type Who } from './cast';

const css = `
.fd{position:relative;width:min(372px,100%);pointer-events:auto;padding:9px 11px 10px;font-size:calc(15px*var(--fs));line-height:1.38;border-left:3px solid var(--accent)}
.fd .hd{font-size:calc(12px*var(--fs));font-weight:650;color:var(--accent)}
.fd .ln{display:grid;overflow-wrap:anywhere;grid-template-columns:52px 1fr;gap:10px;margin:7px 0 2px;min-height:66px;align-content:start}
.fd .ln svg{border-radius:10px;display:block}
.fd .ln b{display:block;font-size:calc(12.5px*var(--fs));color:var(--muted);font-weight:600}
.fd .gl{display:flex;gap:9px;align-items:center;margin-top:7px}
.fd .gl>svg{width:24px;height:24px;flex:none;stroke:var(--accent);fill:none;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.fd .gl b{font-weight:650;display:block;line-height:1.25}
.fd .gl i{font-style:normal;color:var(--muted);font-size:calc(13px*var(--fs))}
.fd .bt{display:flex;flex-wrap:wrap;gap:8px;margin-top:9px;align-items:center}
.fd .btn{min-height:44px;padding:0 14px;font-size:calc(14px*var(--fs))}
.fd .bt .sk{margin-left:auto;color:var(--muted);font-weight:500}
@media(max-width:760px){.fd{font-size:calc(14.5px*var(--fs))}.fd .ln{min-height:60px}}
@media(max-width:300px){.fd .ln{grid-template-columns:minmax(0,1fr)}.fd .ln svg{display:none}}`;

/** The story's one panel: who speaks, what to do next, two buttons that never leave the page, so keyboard focus stays put. */
export function talkPanel(next: () => void, skip: () => void) {
  const head = h('div', { class: 'hd' }), who = h('b', {}), text = h('span', {}), face = h('div', {});
  const line = h('div', { class: 'ln', hidden: true }, face, h('div', {}, who, text));
  const arrow = icon(ICON.straight), goal = h('b', {}), far = h('i', {}), row = h('div', { class: 'gl', hidden: true }, arrow, h('div', {}, goal, far));
  const button = (cls: string, on: () => void) => h('button', { class: 'btn small ' + cls, type: 'button', onclick: (e: MouseEvent) => {
    on();
    if (e.detail) (e.currentTarget as HTMLElement).blur(); // after a click with the mouse the space bar is the brake again
  }, onkeydown: (e: KeyboardEvent) => { if (e.code === 'Space') e.stopPropagation(); } });
  const go = button('primary', next), sk = button('quiet sk', skip);
  const el = h('section', { class: 'fd chip', 'aria-label': 'Ten Boxes, the story' }, head, line, row, h('div', { class: 'bt' }, go, sk));
  const put = (e: HTMLElement, s: string) => { if (e.textContent !== s) e.textContent = s; };
  el.append(h('style', { text: css }));
  (document.querySelector('#ui .guidance') ?? document.getElementById('ui'))?.append(el);
  let shown: Who | null = null;
  return {
    el,
    head(s: string) { put(head, s); },
    line(w: Who | null, s = '') {
      line.hidden = !w;
      if (!w) return;
      if (shown !== w) { shown = w; face.replaceChildren(portrait(w)); }
      put(who, nameOf(w)); put(text, s);
      announce(nameOf(w) + '. ' + s);
    },
    goal(s: string, note = '', turn: number | null = null) {
      row.hidden = !s;
      if (goal.textContent !== s) { goal.textContent = s; if (s) announce(s); }
      put(far, note);
      arrow.style.visibility = turn === null ? 'hidden' : '';
      if (turn !== null) arrow.style.transform = `rotate(${Math.round(turn * 57.3 / 6) * 6}deg)`;
    },
    buttons(a: string, b: string) { put(go, a); go.hidden = !a; go.classList.toggle('primary', a !== 'Say again' && a !== 'Close'); put(sk, b); sk.hidden = !b; },
    dispose() { el.remove(); },
  };
}
export { fmtDist };
