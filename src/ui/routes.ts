import { latest } from '../core/latest';
import type { Ctx } from '../core/types';
import { DATA } from '../core/world';
import { h, fmtDist } from './dom';
import { loadGraph, planRoute, positionAt, rideTime, type Route } from './geo';
import { progress, touch } from './store';

type Point = [number, number];
export interface RouteDef { id: string; name: string; blurb: string; stops: string[]; night?: boolean }
export const ROUTES: RouteDef[] = [
  { id: 'quad', name: 'Quad loop', blurb: 'Cross the Main Quad, pass the Morrow Plots and circle back to Alma Mater by Lincoln Hall.', stops: ['Alma Mater', 'Main Quad', 'Morrow Plots', 'South Quad', 'East Gregory Drive', 'Lincoln Hall', 'Alma Mater'] },
  { id: 'engineering', name: 'Engineering campus at night', blurb: 'Ride north from the bike path by the Illini Union to the Beckman Institute at 10 pm.', stops: ['Illini Union', 'Beckman Institute'], night: true },
  { id: 'green', name: 'Green Street to downtown Champaign', blurb: 'Follow East Green Street west and turn north on South First Street for Illinois Terminal.', stops: ['Alma Mater', 'East Green Street', 'Illinois Terminal'] },
  { id: 'urbana', name: 'Main Street to Lincoln Square', blurb: 'Head east past Siebel Center for Computer Science and take West Main Street into downtown Urbana.', stops: ['Alma Mater', 'Siebel Center for Computer Science', 'West Main Street', 'Lincoln Square'] },
  { id: 'parks', name: 'Parks and Boneyard Creek', blurb: 'Leave Scott Park along the creek and ride past the Second Street basin to West Side Park.', stops: ['Scott Park', 'Boneyard Creek Second Street Basin', 'West Side Park'] },
  { id: 'architecture', name: 'Campus architecture', blurb: 'Compare the two libraries at either end of a ride past the Krannert Center for the Performing Arts.', stops: ['Grainger Engineering Library', 'Siebel Center for Computer Science', 'Krannert Center for the Performing Arts', 'University of Illinois Observatory', 'Main Library'] },
  { id: 'fitness', name: 'Twin cities fitness loop', blurb: 'Ride out through Hessel Park and around south campus before returning by way of downtown Urbana.', stops: ['Alma Mater', 'Hessel Park', 'State Farm Center', 'West Windsor Road', 'Lincoln Square', 'West Main Street', 'Alma Mater'] },
  { id: 'family', name: 'Meadowbrook family ride', blurb: 'Stay on park paths from the Sculpture Garden Loop to the Wandell Sculpture Garden.', stops: ['Sculpture Garden Loop', 'Meadowbrook Park', 'Wandell Sculpture Garden'] },
];

// Vertices of the named ways in graph.cut. A street name alone has no unique point.
const via: Record<string, Point> = {
  // Use the bike lane outside the Union instead of the north service court.
  'Illini Union': [96.97, -46.5],
  'East Gregory Drive': [-429.93, 635.24], 'East Green Street': [-878.49, -40.89],
  'West Main Street': [935.34, -496.49], 'West Windsor Road': [1601.52, 2900.64],
  'Sculpture Garden Loop': [2240.23, 2927.32],
};

export function ascent(r: Route, heights: Ctx['heights']) {
  let last = heights.at(r.pts[0], r.pts[1]), up = 0;
  // Sample at the resolution of the city height grid, including the finish.
  for (let s = 0; s < r.length; s += 8) {
    const [x, z] = positionAt(r, s + 8), y = heights.at(x, z);
    up += Math.max(0, y - last); last = y;
  }
  return Math.round(up * 3.28084);
}

export type Hint = { icon: 'left' | 'right' | 'straight' | 'flag'; text: string; dist: number; off: boolean };
interface Ride { approach: boolean; def: RouteDef; wps: Point[]; route: Route; s: number; idx: number; step: number; offT: number; ridden: number }

// Progress stays local even when two sections overlap or the finish is the start.
function locate(a: Ride, x: number, z: number, heading: number) {
  const { cum, pts } = a.route;
  let best = Infinity, idx = a.idx, s = a.s, alignment = -Infinity;
  for (let i = Math.max(0, a.idx - 3); i + 1 < cum.length && cum[i] <= a.s + 35; i++) {
    const dx = pts[2*i+2] - pts[2*i], dz = pts[2*i+3] - pts[2*i+1];
    const px = x - pts[2*i], pz = z - pts[2*i+1], len = cum[i+1] - cum[i];
    const t = Math.max(0, Math.min(1, (px*dx + pz*dz) / (len*len)));
    const d = Math.hypot(px - t*dx, pz - t*dz);
    const at = cum[i] + len*t;
    // At a turnaround both directions share the same pavement.
    const dot = (Math.sin(heading)*dx - Math.cos(heading)*dz) / len;
    if (d < best - 1e-7 || (Math.abs(d-best) <= 1e-7 && at >= a.s && at-a.s < 8 && dot > alignment)) {
      best = d; idx = i; s = at; alignment = dot;
    }
  }
  if (best <= 18 && s >= a.s && s <= a.s + 40) { a.idx = idx; a.s = s; }
  return Math.max(best, a.s - s, s - a.s);
}

export function createRoutes(ctx: Ctx, toast: (k: string, t: string, b: string) => void, travel: (x: number, z: number, name: string, heading?: number, current?: () => boolean) => Promise<void | boolean>, onLine: (pts: number[] | null) => void) {
  const places = new Map<string, Point>(Object.entries(via));
  let loaded: Promise<void> | null = null;
  async function json(name: string) {
    const r = await fetch(DATA + name + '.json', { signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error('Route stops unavailable');
    return r.json();
  }
  const ensure = () => (loaded ??= Promise.all([json('landmarks'), json('places'), loadGraph()]).then(([lm, other]) => {
    for (const p of lm) if (!places.has(p.n)) places.set(p.n, [p.x, p.z]);
    for (const [name,,x,z] of other) if (!places.has(name)) places.set(name, [x,z]);
  }).catch(error => { loaded = null; throw error; }));
  const requests = latest(), panels = latest();
  let line: number[] | null = null;
  function publish(pts: number[] | null) { line = pts; onLine(pts); }
  let active: Ride | null = null, hint: Hint | null = null, acc = 0;
  let previousHour: number | undefined;
  function restoreClock() {
    if (previousHour !== undefined && ctx.env.hour === 22) ctx.env.hour = previousHour;
    previousHour = undefined;
  }
  const pointsOf = (def: RouteDef) => def.stops.map(n => places.get(n)!).filter(Boolean);
  function begin(def: RouteDef, wps: Point[], route: Route, ridden = 0) {
    const {x,z} = ctx.player.pos;
    const dist = Math.hypot(route.pts[0]-x,route.pts[1]-z);
    const approach = dist > 6;
    active = { approach, def, wps, route, ridden, s: 0, idx: 0, step: 0, offT: 0 };
    acc = 0;
    hint = approach ? approachHint(dist) : null;
    publish(approach ? [x,z,...route.pts] : route.pts);
  }
  function approachHint(dist: number): Hint {
    return {icon:'straight',text:'Reach the route start by a clear path',dist,off:false};
  }
  async function start(def: RouteDef, fromHere: boolean) {
    const current = requests.begin();
    try { await ensure(); }
    catch { if (current()) toast('Guided routes', 'The route could not load', 'Check your connection and try again.'); return false; }
    if (!current()) return false;
    const pts = pointsOf(def), p = ctx.player.pos;
    const wps: Point[] = fromHere ? [[p.x, p.z], ...pts] : pts;
    const route = pts.length === def.stops.length && planRoute(wps, def.stops.at(-1)!);
    if (!route || !route.length) { toast('Route', 'No bike route found', 'Try starting at the first stop.'); return false; }
    const [x, z] = route.pts, [u, v] = positionAt(route, 10);
    const heading = Math.atan2(u - x, z - v);
    if (!fromHere && await travel(x,z,def.stops[0],heading,current) === false) return false;
    if (!current()) return false;
    restoreClock();
    if (def.night && ctx.env) { previousHour = ctx.env.hour; ctx.env.hour = 22; }
    begin(def, wps, route);
    const reverse = Math.cos(ctx.player.heading - heading) < -.6;
    const cue = active?.approach ? 'The first line points straight to the start. Use a clear path.' : reverse ? 'Turn around when clear to follow the blue line.' : 'Follow the blue line on the minimap.';
    toast('Route started', def.name, fmtDist(route.length) + ' to ride. ' + cue);
    return true;
  }
  function cancel() { requests.cancel(); panels.cancel(); }
  function stop() { cancel(); restoreClock(); active = null; hint = null; publish(null); }
  return {
    ROUTES, ensure, start, stop, cancel, get line() { return line; }, get approaching() { return !!active?.approach; }, get active() { return active?.def ?? null; }, get hint() { return hint; }, get step() { return active?.step; }, get route() { return active?.route ?? null; },
    update(dt: number) {
      if (ctx.paused || !active || (acc += dt) < .1) return;
      const a = active, r = a.route, p = ctx.player.pos, elapsed = acc;
      acc = 0;
      if (a.approach) {
        const dist = Math.hypot(r.pts[0]-p.x,r.pts[1]-p.z);
        if (dist > 6) {
          hint = approachHint(dist);
          if (line) { line[0]=p.x; line[1]=p.z; }
          return;
        }
        a.approach=false; publish(r.pts);
      }
      const gap = locate(a, p.x, p.z, ctx.player.heading);
      if (gap > 18) {
        hint = { icon: 'straight', text: 'Rejoin the blue line when ready', dist: gap, off: true };
        a.offT += elapsed;
        if (a.offT >= 5) {
          a.offT = -10;
          const next = r.stops.findIndex(s => s > a.s + 5);
          const wps: Point[] = [[p.x, p.z], ...a.wps.slice(next)];
          const nr = planRoute(wps, a.def.stops.at(-1)!);
          if (nr && nr.length) {
            begin(a.def, wps, nr, a.ridden + a.s);
            toast('Route', 'Route updated', 'Follow the new line to your next stop.');
          }
        }
        return;
      }
      a.offT = 0;
      while (a.step < r.steps.length - 1 && r.steps[a.step].at <= a.s + 1) a.step++;
      const st = r.steps[a.step], dist = st.at - a.s;
      if (st.icon === 'flag' && dist < 6 && gap < 6) {
        if (!progress.routes.includes(a.def.id)) { progress.routes.push(a.def.id); touch(); }
        toast('Route complete', a.def.name, 'You rode ' + fmtDist(a.ridden + r.length) + '.'); stop(); return;
      }
      // At 18 mph a 48 m preview gives six seconds for a close pair.
      let text = st.text;
      for (let i = a.step + 1; i < r.steps.length && r.steps[i].at - st.at < 48; i++) {
        const turn = r.steps[i];
        if (turn.icon !== 'flag') text += ', then ' + (turn.text === 'Make a U-turn' ? 'U-turn' : turn.icon);
      }
      hint = { icon: st.icon, text, dist, off: false };
    },
    panel(close: () => void, current: () => string): HTMLElement {
      const describe = (r: Route, def: RouteDef) =>
        fmtDist(r.length) + ' · ' + ascent(r, ctx.heights) + ' ft climbing · ' + rideTime(r.length, def.id);
      const wrap = h('div', {}), draw = () => {
        const open = panels.begin();
        const busyBtn = async (button: HTMLButtonElement, run: () => Promise<boolean>) => {
          if (!open() || button.disabled) return;
          const buttons = wrap.querySelectorAll<HTMLButtonElement>('.actions button');
          buttons.forEach(b=>b.disabled=true);
          const text = button.textContent;
          const name = button.getAttribute('aria-label')!;
          button.textContent = 'Planning…';
          button.setAttribute('aria-label', 'Planning… ' + name);
          const ok = await run().catch(()=>false);
          if (!open()) return;
          if (ok) close();
          else { buttons.forEach(b=>b.disabled=false); button.textContent=text; button.setAttribute('aria-label', name); }
        };
        wrap.textContent = ''; wrap.append(h('p', { class: 'sub', text: 'Times start at the first stop and assume steady pedaling on dry streets. Start from here adds the ride to that stop.' }));
        if (active) wrap.append(h('div', { class: 'route-card' }, h('h3', { text: 'Now riding: ' + active.def.name }), h('div', { class: 'meta', text: describe(active.route, active.def) }), h('div', { class: 'actions' }, h('button', { class: 'btn small', type: 'button', onclick: () => { stop(); draw(); }, text: 'Stop guidance' }))));
        for (const d of ROUTES) {
          const done = progress.routes.includes(d.id);
          const here = h('button', { class: 'btn small', type: 'button', text: 'Start from here', 'aria-label': `Start from here, ${d.name}`, onclick: (e: Event) => busyBtn(e.currentTarget as HTMLButtonElement, () => start(d, true)) });
          const go = h('button', { class: 'btn small primary', type: 'button', text: 'Ride to start and begin', 'aria-label': `Ride to start and begin, ${d.name}`, onclick: (e: Event) => busyBtn(e.currentTarget as HTMLButtonElement, () => start(d, false)) });
          const stats = h('div', { class: 'meta', text: 'Measuring ride…' });
          void ensure().then(() => {
            if (!open()) return;
            const pts = pointsOf(d);
            const r = pts.length === d.stops.length && planRoute(pts, d.stops.at(-1)!);
            stats.textContent = r ? describe(r, d) : 'No route available';
          }).catch(() => { if (open()) stats.textContent = 'Could not load the route. Choose a start to retry.'; });
          wrap.append(h('div', { class: 'route-card' }, h('h3', { text: d.name + (done ? '  \u2713' : '') }), stats, h('ol', { class: 'stops' }, ...d.stops.map(text => h('li', { text }))), h('div', { text: d.blurb }), h('div', { class: 'actions' }, go, here)));
        }
      }; draw(); void current; return wrap;
    },
  };
}
