import type { Ctx } from '../core/types';
import type { Controls } from '../core/input';
import { h, announce } from './dom';
/**
 * The first seconds of a stranger: after Start the rider stands still and nothing says what to press. One short line appears if nobody has pedalled after 2 s, and goes away
 * when they do. A second line (keyboard only: a phone has no R key) appears when the pedal has been held for 5 s and the bike does not move.
 * Not shown in test browsers (navigator.webdriver) unless the link has ?hint=1, so the pictures and checks of other tools stay as they were.
 */
export function createFirstHint(ctx: Ctx, input: { state: Controls }, params: URLSearchParams) {
  if ((navigator.webdriver && !params.has('hint')) || params.get('hud') === '0') return;
  const touch = matchMedia('(pointer: coarse)').matches, box = h('div', { class: 'first-hint chip', 'aria-hidden': 'true', hidden: true });
  document.getElementById('ui')?.append(box);
  let since = 0, pedalled = false, held = 0, shownAt = 0, stuckShown = -Infinity, last = performance.now();
  const show = (text: string) => { if (box.textContent !== text) { box.textContent = text; announce(text); } box.hidden = false; shownAt = performance.now(); };
  const PEDAL = touch ? 'Hold the right side to pedal. Drag the left side to steer.' : 'Press W to pedal. A and D steer. Space stops.', STUCK = 'Stuck? Press R to put the bike back on the street.';
  ctx.on('start', () => { since = performance.now(); });
  setInterval(() => {
    const now = performance.now(), dt = (now - last) / 1000; last = now; if (!since || document.hidden) return;
    const v = Math.abs(ctx.player.speed), idle = ctx.paused || ctx.awaitingStart || !!document.querySelector('.scrim,.map,.photo,.veil'); if (idle) { box.hidden = true; return; }
    if (v > 1.5) pedalled = true;
    held = input.state.throttle > 0.5 && v < 0.3 ? held + dt : 0;
    const stuck = !touch && held > 5 && now - stuckShown > 60000; if (stuck) { stuckShown = now; show(STUCK); return; }
    if (!pedalled && box.textContent !== STUCK) { if (now - since > 2000 && !held) show(PEDAL); return; } // who holds the pedal has read it
    if (box.textContent === PEDAL && now - shownAt > 1500) box.hidden = true; // pedalling: it has done its work
    if (!box.hidden && box.textContent === STUCK && (v > 1 || now - shownAt > 8000)) box.hidden = true;
  }, 250);
}
