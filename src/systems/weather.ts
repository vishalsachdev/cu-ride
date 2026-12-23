import type { Ctx } from '../core/types';

/**
 * Weather with a course of its own. The interface writes env.cloud and env.wet towards its setting within a few seconds; this turns that into
 * clouds that close first, rain that starts as drizzle and builds, rain that stops before the sky opens, and streets that dry slowly.
 *   env.cloud 0..1 cover, env.wet 0..1 water on the ground, env.rain 0..1 water in the air (new), env.clearing 1 = the back edge of the rain is passing.
 * The slow drying needs post.ts to take its streaks and its grey cast from env.rain; it says so with env.rainSplit = true. Without that, wet follows the interface as before.
 */
export interface Weather { rain: number; cloud: number; wet: number; clearing: number; flash: number; flashAz: number }
declare module '../core/types' { interface Env { rain?: number; clearing?: number; rainSplit?: boolean } }
const CLOSE = 12, OPEN = 38, BUILD = 26, STOP = 9, SOAK = 20, DRY = 260; // seconds
const go = (v: number, aim: number, up: number, down: number, dt: number) => (aim > v ? Math.min(aim, v + dt / up) : Math.max(aim, v - dt / down));

export function createWeather(ctx: Ctx) {
  const e = ctx.env, w: Weather = { rain: 0, cloud: 0, wet: 0, clearing: 0, flash: 0, flashAz: 0 };
  let aimC = 0, aimW = 0, seenC = NaN, seenW = NaN, lastC = 0, lastW = 0, first = true, next = 30, t = 0, amp = 0, seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return {
    state: w,
    update(dt: number) {
      const inC = e.cloud ?? 0, inW = e.wet, newC = inC !== seenC, newW = inW !== seenW;
      // a jump (first frame, test link, photo tool) is taken as it is; the interface eases, so its steps are small
      const snap = first || (newC && Math.abs(inC - lastC) > 0.2) || (newW && Math.abs(inW - lastW) > 0.2);
      // while the interface eases it writes a value on the way to its goal: the direction tells the goal
      if (newC) aimC = snap ? inC : inC > lastC ? 1 : inC < lastC ? 0 : aimC;
      if (newW) aimW = snap ? inW : inW > lastW ? 1 : inW < lastW ? 0 : aimW;
      if (newC || first) lastC = inC; if (newW || first) lastW = inW;
      if (snap) { w.cloud = Math.max(inC, inW > 0.6 ? 1 : 0); w.wet = inW; w.rain = inW > 0.6 && w.cloud > 0.6 ? inW : 0; w.clearing = inW > 0.05 && w.rain === 0 ? 1 : 0; first = false; }
      else {
        const goalC = Math.max(aimC, aimW), raining = aimW > 0.5;
        w.cloud = go(w.cloud, w.rain > 0.25 ? 1 : goalC, CLOSE, OPEN, dt);
        w.rain = go(w.rain, raining && w.cloud > 0.75 ? 1 : 0, BUILD, STOP, dt);
        if (raining || goalC > 0.5) w.clearing = Math.max(0, w.clearing - dt / 6); else if (w.wet > 0.05 && w.cloud > 0.2) w.clearing = Math.min(1, w.clearing + dt / 6); else if (w.wet < 0.05) w.clearing = Math.max(0, w.clearing - dt / 60);
        w.wet = e.rainSplit ? go(w.wet, raining ? Math.min(1, w.rain * 1.6) : aimW > 0 ? aimW : 0, SOAK, DRY, dt) : go(w.wet, raining ? Math.min(1, w.rain * 1.6) : aimW, SOAK, 6, dt);
      }
      e.cloud = seenC = w.cloud; e.wet = seenW = w.wet; e.rain = w.rain; e.clearing = w.clearing;
      // distant lightning: every half minute or more in full rain, one soft pulse low in the cloud, never faster than two in a second
      t += dt; if (w.rain > 0.8 && t > next) { amp = 0.5 + 0.5 * rnd(); w.flashAz = rnd() * Math.PI * 2; t = 0; next = 28 + rnd() * 55; }
      w.flash = !(globalThis as any).CUSettings?.reduceMotion && w.rain > 0.5 && t < 0.9 ? amp * (Math.exp(-t * 7) * Math.min(1, t * 25) + 0.5 * (t > 0.45 ? Math.exp(-(t - 0.45) * 6) * Math.min(1, (t - 0.45) * 20) : 0)) : 0;
    },
  };
}
