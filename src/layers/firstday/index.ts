import type { Point, Stop, Toolkit } from '../types';
import { read, save } from '../runtime';
import { GUESTS, type Guest } from '../guests';
import { isRoad, loadGraph, planRoute, type Graph, type Route, type Step as Turn } from '../../ui/geo';
import { cast } from './cast';
import { chapters, farewell, type Line, type Ride } from './story';
import { fmtDist, talkPanel } from './talk';

export const url = import.meta.url;
/** Toolkit calls the story uses when they exist. Without them the rider sets off from where they are, under the sky they have. */
interface Extra {
  sky?(sky: { hour?: number; weather?: 'clear' | 'overcast' | 'rain' }): void;
}
const KEY = 'firstday.progress', HOLD = 1.6, PER_WORD = .36;
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export default function firstday(kit: Toolkit & Extra) {
  // ---------- progress
  const old = read(KEY) as { chapter?: unknown; done?: unknown; step?: unknown } | null;
  const valid = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < chapters.length;
  const done = new Set<number>(Array.isArray(old?.done) ? old.done.filter(valid) : []);
  let chapter = valid(old?.chapter) ? old.chapter : 0, step = -1, wish = -1, raced = false;
  let resume = valid(old?.chapter) && Number.isInteger(old?.step) && (old!.step as number) > 0 && (old!.step as number) < chapters[old!.chapter as number].steps.length ? old!.step as number : 0;
  const keep = (next = chapter, from = 0) => save(KEY, { chapter: next, step: from, done: [...done] });

  // ---------- words for keys or touch
  const touch = matchMedia('(pointer: coarse)').matches;
  const words: Record<string, string> = touch
    ? { go: 'Hold the right side of the screen', stop: 'Hold Brake', bell: 'Press Bell', map: 'Tap Map' }
    : { go: 'Hold W', stop: 'Hold S', bell: 'Press B', map: 'Press F' };
  const say = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => words[k] ?? k);

  // ---------- what is going on
  type Mode = 'offer' | 'travel' | 'talk' | 'ride' | 'box' | 'end';
  let mode: Mode = 'offer', queue: Line[] = [], heard: Line[] = [], shown = 0, need = 0, after: (() => void) | null = null;
  let ride: Ride | null = null, clock = -1, arrived: (() => void) | null = null, way: NonNullable<Ride['way']>[number][] = [];
  let track: { p: Point[]; cum: number[]; turns: Turn[] } | null = null, at = 0, strips = new Map<number, Stop>(), planning = 0, lost = 0, planned = -99, whole = 0, ringed: Stop[] = [], boxAt: Point = kit.ride, asked = false, sky = -1;
  let lastRace: Toolkit['ride'] | null = null, interrupted = false;
  const ui = talkPanel(next, skip), seats = new Set<Guest>();

  // ---------- people
  function seat(list: typeof chapters[number]['people']) {
    // someone who already stands there stays: a new record would put a second body in the same spot
    const stays = (g: Guest) => list.some(p => p.x === g.x && p.z === g.z && cast[p.who].look === g.look);
    seats.forEach(g => { if (!stays(g)) { GUESTS.delete(g); seats.delete(g); } });
    for (const { who, x, z, face } of list) { if ([...seats].some(g => g.x === x && g.z === z)) continue; const g = { x, z, face, look: cast[who].look }; seats.add(g); GUESTS.add(g); }
  }

  // ---------- talk
  function speak(lines: readonly Line[], then: (() => void) | null) {
    queue = [...lines]; after = then; heard = [];
    nextLine();
  }
  function nextLine() {
    const l = queue.shift();
    if (l) {
      heard.push(l);
      const s = say(l[1]);
      ui.line(l[0], s);
      shown = 0; need = HOLD + s.split(' ').length * PER_WORD;
    } else {
      need = 0;
      const f = after; after = null;
      if (f) f(); else if (mode !== 'box' && mode !== 'end') ui.line(null);
    }
    labels();
  }
  function labels() {
    const skipText = mode === 'offer' || mode === 'end' || mode === 'box' ? '' : 'Skip chapter';
    ui.buttons(mode === 'offer' ? (done.size || resume ? 'Go on' : 'Begin') : mode === 'end' ? 'Start again'
      : need > 0 && (queue.length || after) ? 'Next' : mode === 'box' ? (chapter + 1 < chapters.length ? 'Next chapter' : 'The end') : need > 0 ? 'Close'
      : ride?.map && !asked ? 'Show the way' : heard.length ? 'Say again' : '', skipText);
  }
  /** The first button: always the most useful thing right now. */
  function next() {
    if (mode === 'offer') { const from = resume; resume = 0; return begin(chapter, from); }
    if (mode === 'end') { chapter = 0; return begin(0); }
    if (need > 0 && (queue.length || after)) return nextLine();
    if (mode === 'box') return finish();
    if (need > 0) return nextLine();
    if (ride?.map && !asked) { asked = true; planned = -99; void plan(); return labels(); }
    if (heard.length) { const l = heard; speak(l, null); }
  }
  function skip() {
    if (mode === 'offer' || mode === 'end') return;
    if (chapter + 1 < chapters.length) begin(chapter + 1); else end();
  }

  // ---------- chapters
  /** from: a step to go on from, where the rider now stands */
  function begin(i: number, from = 0) {
    clear();
    lastRace = null; interrupted = false;
    chapter = i; step = from - 1; raced = false; clock = -1; mode = 'talk'; keep(i, from); menu();
    const c = chapters[i];
    ui.head(`${i + 1} of ${chapters.length} · ${c.title}`);
    ui.line(null); ui.goal('');
    heard = []; queue = []; need = 0; after = null;
    seat(c.people);
    light(c.hour, c.weather);
    if (!from && gap(kit.ride, c.start) > 60) {
      const approach = () => walk({ to: c.start, r: 18, goal: 'First, ride to ' + c.place }, forward);
      if (!kit.travel) return approach();
      mode = 'travel'; ui.goal('On the way to ' + c.place); labels();
      const id = planning, current = () => id === planning && mode === 'travel' && wish < 0;
      void kit.travel(c.start, c.place, c.heading * Math.PI / 180, current).then(ok => {
        if (!current()) return;
        if (!ok && gap(kit.ride, c.start) >= 60) approach();
        else forward();
      });
      return;
    }
    forward();
  }
  function forward() {
    clear();
    const s = chapters[chapter].steps[++step];
    if (!s) return;
    // A map jump during the race instructions also skips part of the course.
    if (step === 0 && chapters[chapter].steps.some(t => 'race' in t)) lastRace = kit.ride;
    if ('race' in s) raced = true;
    if (!('box' in s)) keep(chapter, raced ? 0 : step); // a race is run again from its start
    if ('say' in s) { mode = 'talk'; ui.goal(''); speak(s.say, forward); }
    else if ('ride' in s) walk(s.ride, forward);
    else if ('race' in s) {
      lastRace ??= kit.ride;
      if (clock < 0) clock = 0;
      walk(s.race, () => {
        const t = clock, won = t <= s.race.seconds; clock = -1; lastRace = null;
        if (interrupted || t <= 0) {
          mode = 'talk'; clear(); ui.goal('No race time', 'Ride from the Observatory to set a time.');
          speak([['kit', 'You found the tower! Try the chapter again without a shortcut to race the bells.']], forward);
          return;
        }
        kit.sound('chime', 'carillon');
        kit.best('chimes', t, 'Chimes ' + t.toFixed(1) + ' s', 'min');
        mode = 'talk'; clear(); ui.goal(won ? 'Before the last note' : 'Just after the last note', t.toFixed(1) + ' seconds');
        speak(won ? s.won : s.late, forward);
      });
    } else {
      mode = 'box'; boxAt = kit.ride;
      done.add(chapter);
      keep((chapter + 1) % chapters.length); menu();
      kit.best('boxes', done.size, `${done.size} of ${chapters.length} boxes`);
      kit.sound('chime', raced ? 'carillon' : 'altgeld');
      ui.goal(`Box ${chapter + 1} of ${chapters.length}`, s.box);
      speak([['dot', s.note]], null);
    }
  }
  function finish() { if (chapter + 1 < chapters.length) begin(chapter + 1); else end(); }
  function end() {
    clear(); mode = 'end'; chapter = 0; keep(); menu();
    ui.head('Ten Boxes'); ui.goal('The town is yours', 'Every chapter is in Menu, Activities');
    speak([farewell], null);
  }

  // ---------- riding
  function clear() {
    ringed.forEach(f => f()); ringed = [];
    strips.forEach(f => f()); strips = new Map();
    track = null; ride = null; arrived = null; way = []; planning++; lost = 0; at = 0; whole = 0;
  }
  function walk(r: Ride, then: () => void) {
    clear();
    mode = 'ride'; ride = r; arrived = then; asked = false; planned = -99; sky = -1;
    ringed = [kit.ring(r.to, r.r), kit.marker(r.to)];
    way = [...(r.way ?? [])];
    heard = [];
    if (way[0]?.[0] === 0) { const [, ...l] = way.shift()!; speak([l], null); } else if (need <= 0) ui.line(null);
    ui.goal(r.goal);
    whole = gap(kit.ride, r.to);
    labels();
    if (!r.map) void plan();
  }
  async function plan() {
    const r = ride, id = ++planning;
    if (!r) return;
    planned = kit.ride.time;
    const graph = await loadGraph().catch(() => null);
    if (!graph || id !== planning || ride !== r) return;
    const me = kit.ride;
    // Join a mapped track only beside a segment. Otherwise plan to its entrance,
    // even when the pond is closer than that entrance as the crow flies.
    const near = r.tail?.some((q, i, t) => i > 0 && gap(me, foot(t[i - 1], q, me)) < r.r);
    let p: Point[] = [], turns: Turn[] = [];
    if (!near) {
      const via = r.via ?? [];
      const stops = r.tail ? [me, ...(via.length ? via : [r.tail[0]])] : [me, ...via.filter(v => gap(me, r.to) > gap(v, r.to)), r.to];
      const route = planRoute(stops.map(q => [q.x, q.z] as [number, number]), 'the ring');
      if (route) { p = keepRight(graph, route); turns = route.steps; }
    }
    if (r.tail) p.push(...r.tail); // locate(true) projects onto the segment, including mid-track resumes
    else p = trim(p, r.to);
    if (!p.length || gap(p.at(-1)!, r.to) < 40) p.push(r.to); // the last steps from the way to the ring
    if (p.length < 2) p.unshift(me);
    const cum = [0];
    for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + gap(p[i - 1], p[i]));
    strips.forEach(f => f()); strips = new Map();
    track = { p, cum, turns }; at = 0; lost = 0;
    locate(true);
    whole = Math.max(whole, cum.at(-1)! - at);
    paint();
  }
  /** The planner follows the middle of the street. A bicycle rides on the right: in the lane if there is one, else far enough from the kerb to pass parked cars and their doors. */
  function keepRight(graph: Graph, route: Route) {
    const { pts, segments } = route, n = pts.length / 2, out: Point[] = [];
    const side = (i: number) => { const e = graph.edges[Math.abs(segments[i]) - 1]; return !e || !isRoad(e) ? .5 : e.bl ? Math.max(.5, Math.min(e.o ? 4 : 3.6, (e.w ?? 6) / 2 - 1.2)) : Math.max(.7, Math.min(2.6, (e.w ?? 6) / 2 - 3.4)); };
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = pts[b * 2] - pts[a * 2], dz = pts[b * 2 + 1] - pts[a * 2 + 1], l = Math.hypot(dx, dz) || 1;
      const w = (side(Math.min(a, n - 2)) + side(Math.min(i, n - 2))) / 2;
      out.push({ x: pts[i * 2] - dz / l * w, z: pts[i * 2 + 1] + dx / l * w });
    }
    return out;
  }
  /** Drop what lies behind the point of the line closest to the ring. */
  function trim(p: Point[], to: Point) {
    const from = Math.max(1, p.length - 12); let best = p.length, d = p.length ? gap(p.at(-1)!, to) : 0, cut: Point | null = null;
    for (let i = from; i < p.length; i++) { const c = foot(p[i - 1], p[i], to), g = gap(c, to); if (g < d - 1) { d = g; best = i; cut = c; } }
    return cut ? [...p.slice(0, best), cut] : p;
  }
  function foot(a: Point, b: Point, q: Point) {
    const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    return { x: a.x + dx * t, z: a.z + dz * t };
  }
  /** Distance ridden along the line and distance from it, looking a little way ahead only: lines may cross themselves. */
  function locate(all: boolean) {
    if (!track) return 0;
    const { p, cum } = track, me = kit.ride; let best = 1e9, where = at;
    for (let i = 1; i < p.length; i++) {
      if (!all && cum[i] < at - 15) continue;
      if (cum[i - 1] > at + 90 && !all) break;
      const c = foot(p[i - 1], p[i], me), d = gap(c, me);
      if (d < best - .01) { best = d; where = cum[i - 1] + gap(p[i - 1], c); }
    }
    if (best < 30) at = where;
    return best;
  }
  function point(s: number) {
    const { p, cum } = track!; let i = 1;
    while (i < p.length - 1 && cum[i] < s) i++;
    const t = Math.max(0, Math.min(1, (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)));
    return { x: p[i - 1].x + (p[i].x - p[i - 1].x) * t, z: p[i - 1].z + (p[i].z - p[i - 1].z) * t };
  }
  /** Only the next stretch is drawn: 90 m pieces, four at most. */
  function paint() {
    if (!track) return;
    const { p, cum } = track, L = 90, first = Math.floor(at / L), total = cum.at(-1)!;
    for (const [k, f] of strips) if (k < first || k > first + 3) { f(); strips.delete(k); }
    for (let k = first; k <= first + 3 && k * L < total; k++) {
      if (strips.has(k)) continue;
      const a = k * L, b = Math.min(total, a + L), q = [point(a), ...p.filter((_, i) => cum[i] > a + .05 && cum[i] < b - .05), point(b)];
      strips.set(k, kit.route(q));
      break; // one piece a tick keeps the frame light
    }
  }
  function light(hour: number, weather?: 'clear' | 'overcast' | 'rain') { kit.sky?.(weather ? { hour, weather } : { hour }); }

  // ---------- five times a second
  let tick = 0;
  function look() {
    const me = kit.ride, r = ride;
    if (mode === 'box' && need <= 0 && gap(me, boxAt) > 45) return finish(); // riding on is an answer too
    if (mode !== 'ride' || !r) return;
    const d = gap(me, r.to);
    if (d < r.r && (!r.stop || Math.abs(me.speed) < .7)) {
      const f = arrived; arrived = null;
      if (clock < 0) kit.sound();
      queue = []; need = 0; f?.();
      return;
    }
    if (track) {
      const off = locate(false);
      lost = off > 32 ? lost + .2 : 0;
      if (lost > 3 && me.time - planned > 9) void plan();
      paint();
    } else if (!r.map && me.time - planned > 12) void plan();
    const left = track ? track.cum.at(-1)! - at : d, share = whole > 1 ? 1 - left / whole : 0;
    if (way.length && need <= 0 && share >= way[0][0] && d > r.r + 12) { const [, ...l] = way.shift()!; speak([l], null); }
    if (r.hours) { // by the way still to go, so that it is right after a pause too
      const h = Math.round((r.hours[0] + (r.hours[1] - r.hours[0]) * Math.max(0, Math.min(1, 1 - d / gap(chapters[chapter].start, r.to)))) * 20) / 20;
      if (h > sky) { sky = h; light(h); } // three minutes of evening at a time
    }
    // the words under the goal
    let note = fmtDist(Math.max(left, d < r.r ? 0 : 3)), turn: number | null = null;
    if (track) {
      const q = point(at + 14 + Math.abs(me.speed) * 1.2);
      turn = wrap(Math.atan2(q.x - me.x, me.z - q.z) - me.heading);
      const t = track.turns.find(t => t.at > at + 4 && t.icon !== 'flag');
      if (t && t.at - at < 110) note += ` · ${t.text}, ${fmtDist(t.at - at)}`;
    }
    if (r.map && !track) note = asked ? note : 'No line this time. ' + (touch ? 'Map shows where you are.' : 'F opens Map.');
    if (r.easy && Math.abs(me.speed) > r.easy) note = 'Easy here. People are walking.';
    if (r.stop && d < r.r) { note = say('{stop} until you stand still.'); turn = null; }
    else if (r.stop && d < r.r + 28 && Math.abs(me.speed) > 4) note = say('Stop in the ring. {stop} now.');
    if (clock >= 0 && interrupted) note = 'No time after travel · ' + fmtDist(left);
    else if (clock >= 0) note = `${clock.toFixed(0)} of ${(r as Ride & { seconds?: number }).seconds} s · ${fmtDist(left)}`;
    ui.goal(r.goal, note, turn);
  }
  kit.frame(dt => {
    if (wish >= 0) { const w = wish; wish = -1; begin(w); return; }
    if (lastRace) {
      const me = kit.ride;
      const moved = gap(me, lastRace);
      if (me.trips !== lastRace.trips || moved > 5) interrupted = true;
      // The rider can leave while Kit is still talking. Count stops after departure too.
      if (!interrupted && (clock > 0 || moved > 0)) {
        if (clock <= 0) { clock = 0; kit.sound('chime', 'carillon'); }
        clock += dt;
      }
      lastRace = me;
    }
    if (need > 0 && (shown += dt) > need) nextLine();
    if ((tick += dt) >= .2) { tick = 0; look(); }
  });

  // ---------- the list of chapters in Menu, Activities. The choice is taken when the menu closes, so arrow keys can pass over the others.
  function menu() {
    const go = mode === 'offer' || mode === 'end' ? 'Where you left off' : 'Stay in this chapter';
    kit.choice('Chapter', [go, ...chapters.map((c, i) => `${i + 1} ${c.title}${done.has(i) ? ' ✓' : ''}`)], i => { wish = i - 1; });
  }
  menu();
  ui.head(done.size ? `Ten Boxes · ${done.size} of ${chapters.length} opened` : 'Ten Boxes');
  ui.goal(done.size || resume ? `Next: ${chapters[chapter].title}` : 'Your first day in town, by bicycle', done.size || resume ? (resume ? 'Goes on where you left off' : `Starts at ${chapters[chapter].place}`) : 'Ten short chapters. Stop whenever you like.');
  labels();
  // test handle for tools/story_ride.mjs
  const handle = { get state() {
    const s = Math.abs(kit.ride.speed), left = track ? track.cum.at(-1)! - at : ride ? gap(kit.ride, ride.to) : 0;
    return { mode, chapter, step, talking: need > 0, ride, left, clock, line: !!track, at, strips: [...strips.keys()], aim: track ? point(at + 4 + s * .8) : ride?.to ?? null };
  } };
  (window as { __story?: unknown }).__story = handle;
  return () => { clear(); seat([]); ui.dispose(); delete (window as { __story?: unknown }).__story; };
}
