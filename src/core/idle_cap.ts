import { phone } from './device';
import type { Ctx } from './types';
/**
 * Frame cap for phones. The main loop asks `skip(now)` before it draws and leaves the picture as it is when it says true: the systems still run every pass, so dt, the riding and the automatic quality (which reads dt) do not notice.
 * Without it a phone draws as often as the screen asks: 60 a second also on the title screen and while the rider stands still, 120 on a 120 Hz screen (measured 12-23: 600 frames in 10 s in all three cases, tools/phone_idle.mjs).
 *   riding or touched in the last 2.5 s: at most about 60 a second (a gap of 10 ms or more: a 60 or 90 Hz screen loses nothing, a 120 Hz screen draws every second pass)
 *   title screen once the first tiles and shaders are done, or standing still for 2.5 s with no touch: about 30 a second (a gap of 30 ms or more)
 *   page hidden: nothing is drawn
 * The title is not slowed while the automatic quality level is still being chosen behind it (post.ts, ctx.levelOpen): that measurement needs the real rate.
 * Not a phone, or `?cap=0` in the address: never skips. The loading phase is never slowed: the title builds tiles in the time of its frames.
 */
export function createIdleCap(ctx: Ctx, world: { ready: number; pending: number }): { skip(now: number): boolean } {
  const off = typeof location !== 'undefined' && new URLSearchParams(location.search).get('cap') === '0';
  if (!phone || off) return { skip: () => false };
  let touched = performance.now(), drawn = 0, still = 0, from = 0;
  const poke = () => { touched = performance.now(); };
  for (const e of ['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'keydown', 'wheel', 'orientationchange']) addEventListener(e, poke, { passive: true, capture: true });
  return {
    skip(now: number) {
      if (document.hidden) return true;
      const dt = now - drawn, moving = Math.abs(ctx.player.speed) > 0.05; // backwards too
      still = moving ? 0 : still + (from ? now - from : 0); from = now;
      const loaded = world.ready >= 9 && world.pending === 0 && !(ctx as any).levelOpen; // levelOpen: post.ts is still measuring frames to choose the level, at the real rate. Tiles are built in the time of the frames, so nothing is slowed while they load (also not without a title, as in a direct link)
      const calm = loaded && (ctx.awaitingStart || (still > 2500 && now - touched > 2500));
      if (dt < (calm ? 30 : 10)) return true;
      drawn = now; return false;
    },
  };
}
