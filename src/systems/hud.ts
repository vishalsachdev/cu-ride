import { params as q } from '../core/params';
import type { Ctx, System, TileData } from '../core/types';
import credits from '../../CREDITS.md?raw';
import { h, icon, ICON, clamp, fmtDist, fmtDur, fmtClock, announce } from '../ui/dom';
import { settings, progress, touch, save, hadSaved, checkSavedPosition, storySky, chooseHour, type Settings } from '../ui/store';
import { createPanels, sheet } from '../ui/panels';
import { createBoot } from '../ui/boot';
import { createMinimap } from '../ui/minimap';
import { createMap, inCity } from '../ui/map';
import { createDiscover } from '../ui/discover';
import { createRoutes } from '../ui/routes';
import { createPhoto } from '../ui/photo';
import { settingsBody } from '../ui/settingsui';
import { loadGraph, getGraph, streetAt, crossAhead, osmHere } from '../ui/geo';
import { loadNames, placeLabel } from '../ui/names';
import { safePlaceAsync } from '../core/place';
import { latest } from '../core/latest';
import { activitiesPanel } from '../layers';

/**
 * Interface system: loading and title screen, ride display, minimap, full map, discoveries, guided routes, settings, photo mode, menus.
 * The pieces live in src/ui/. This file wires them to the world and decides when the world is paused.
 */
const MS_TO_MPH = 2.23694, MS_TO_KMH = 3.6, WET = { clear: 0, overcast: 0, rain: 1 }, CLOUD = { clear: 0, overcast: 1, rain: 1 }, WIND = { clear: 0.5, overcast: 0.8, rain: 1.2 };
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function createHud(ctx: Ctx): System {
  const CU = () => (window as any).CU, noHud = q.get('hud') === '0';
  // tools and other agents open the page with position or debug parameters; they should see the city, not the title screen
  // a visitor's link to a place (x, z, h ...) goes through the title card like any start: it waits for the finished picture, and sound needs the click
  const testMode = (navigator.webdriver || noHud || ['only', 'off', 'cam', 'raw'].some((k) => q.has(k))) && q.get('title') !== '1';
  let ui: HTMLElement, hud: HTMLElement, layer: HTMLElement, toasts: HTMLElement, veil: HTMLElement | null = null;
  let shiftDown = false, toastShowing = false; const toastQ: { k: string; t: string; b: string; ms: number; at: number }[] = [];
  let boot: ReturnType<typeof createBoot>, panels: ReturnType<typeof createPanels>, mini: ReturnType<typeof createMinimap>, map: ReturnType<typeof createMap>, discover: ReturnType<typeof createDiscover>, routes: ReturnType<typeof createRoutes>, photo: ReturnType<typeof createPhoto>;
  let bootT = 0, traveling = false, sessionDist = 0, sessionTime = 0, acc = 0, accSlow = 0, calmNow = false, readyShown = false, graphKick = false, wetNow = ctx.env.wet, cloudNow = ctx.env.cloud ?? 0, windNow = ctx.uniforms.uWind.value, lastNameT = 0, shownName = '', pendingName = '', announced = '';
  const startPos = { x: ctx.player.pos.x, z: ctx.player.pos.z };

  // ---------- ride display elements
  // Everything needed while riding fits in small corners: street name top left, instrument and minimap bottom left, three quiet buttons top right.
  const nowEl = h('span', { class: 'now', text: 'Starting\u2026' }), nextEl = h('span', { class: 'next' });
  const street = h('div', { class: 'street chip', 'aria-hidden': 'true' }, nowEl, nextEl);
  const speedEl = h('b', { text: '0' }), unitEl = h('span', { class: 'u', text: 'mph' }), dirEl = h('em', { class: 'dir', text: 'N' }), gaugeEl = h('i', {}), distEl = h('b', { text: '0.00' }), distUnit = h('i', { text: 'mi' }), timeEl = h('b', { text: '0:00' }), clockEl = h('b', { text: '' }), gearEl = h('b', { text: '' });
  const pod = h('div', { class: 'pod chip', 'aria-hidden': 'true' }, h('div', { class: 'speed' }, speedEl, unitEl, dirEl), h('div', { class: 'gauge' }, gaugeEl), h('div', { class: 'row' }, h('span', {}, distEl, distUnit), h('span', {}, timeEl)), h('div', { class: 'row more' }, h('span', {}, clockEl), h('span', {}, 'gear ', gearEl)));
  const hintIcon = h('span', {}), hintTx = h('div', { class: 'tx' }), hintDs = h('div', { class: 'ds' }), hint = h('div', { class: 'hint chip', hidden: true }, hintIcon, h('div', {}, hintTx, hintDs));
  const mmWrap = h('div', { class: 'mm', 'aria-hidden': 'true' });
  const badge = h('span', { class: 'badge', text: '0' });
  const tool = (label: string, key: string, ic: string[], on: () => void, extra?: HTMLElement) => h('button', { class: 'tool chip', type: 'button', 'aria-label': `${label} (${key})`, title: `${label} (${key})`, onclick: on }, icon(ic), extra);
  const tools = h('div', { class: 'tools' }, tool('Map', 'F', ICON.map, () => toggle('map')), tool('Discoveries', 'L', ICON.pin, () => toggle('discover'), badge), tool('Menu', 'Esc', ICON.menu, () => toggle('menu')));
  const credit = h('div', { class: 'credit' }, h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '\u00a9 OpenStreetMap', h('span', { class: 'long', text: ' contributors' })), h('span', { class: 'long', text: ' \u00b7 unofficial fan project' }));

  // ---------- cards: one at a time, small, at the right edge, 3.5 s, never while sprinting. The full text lives in the Discoveries list.
  function toast(kicker: string, title: string, body = '', ms = 3500, spoken?: string) {
    if (noHud) return;
    // Speak each event once, even when sprinting delays the visual queue. A route start
    // closes its dialog in the same task, so choose the live region after it closes.
    const message = spoken ?? [kicker, title, body].filter(Boolean).join('. ');
    setTimeout(() => announce(message), 0);
    if (toastQ.some(x => x.t === title && x.k === kicker)) return;
    toastQ.push({ k: kicker, t: title, b: body, ms, at: performance.now() });
    while (toastQ.length > 3) toastQ.shift();
    pumpToasts();
  }
  const sprinting = () => shiftDown || Math.abs(ctx.player.speed) > 9.5;
  function pumpToasts() {
    if (toastShowing || !toastQ.length || sprinting()) return; const it = toastQ.shift()!; if (performance.now() - it.at > 30000) { pumpToasts(); return; }
    toastShowing = true; const t = h('div', { class: 'toast chip', 'aria-hidden': 'true' }, h('div', { class: 'k', text: it.k }), h('div', { class: 't', text: it.t }), it.b ? h('div', { class: 'd', text: it.b }) : null); toasts.append(t);
    setTimeout(() => { t.remove(); toastShowing = false; pumpToasts(); }, it.ms);
  }

  // ---------- travel (map click, discovery list, route start)
  const trips = latest(), starts = latest(), creditsView = latest();
  let interrupt: (() => void) | undefined;
  function cancelTravel() { interrupt?.(); interrupt=undefined; trips.cancel(); traveling=false; hideVeil(); }
  async function travel(x: number, z: number, name: string, heading?: number, wanted = () => true) {
    const I = ctx.index, T = I.tile;
    if (!wanted() || !inCity(I,x,z)) return false;
    interrupt?.();
    // The world streams around the player. Lend it the destination while paused,
    // without resetting the bike, saving the move or notifying activities yet.
    const player = ctx.player, origin = player.pos.clone();
    let preview = false;
    function restore() {
      if (preview) { player.pos.copy(origin); ctx.confirmed = undefined; }
      preview = false;
    }
    const cancelled = new Promise<null>(resolve => { interrupt = () => { restore(); resolve(null); }; });
    const mine=trips.begin(), current=()=>mine() && wanted();
    traveling=true; ctx.paused=true; showVeil('Riding to '+name+'…',.05);
    try {
      await Promise.race([loadGraph().catch(()=>null), cancelled]);
      if (!current()) return false;
      const pl = await Promise.race([safePlaceAsync(x,z,heading).catch(()=>null), cancelled]);
      if (!current()) return false;
      if (!pl?.ok || !ctx.placeBike) {
        toast('Travel','Could not check a clear starting point','Try again when the streets have loaded.');
        return false;
      }
      rememberPosition();
      preview = true; ctx.confirmed = origin;
      player.pos.set(pl.x, pl.y ?? origin.y, pl.z);
      const t0=performance.now(), cx=Math.floor(pl.x/T), cz=Math.floor(pl.z/T);
      while (current() && performance.now()-t0<9000) {
        let n=0, done=0;
        for (let i=cx-1;i<=cx+1;i++) for (let j=cz-1;j<=cz+1;j++) {
          if (i<I.x0 || i>=I.x1 || j<I.z0 || j>=I.z1) continue;
          n++; if (ctx.tiles.get(i+'_'+j)?.done) done++;
        }
        const near=ctx.heroPending ?? 0; // landmarks beside the arrival point, so none changes in front of the rider
        updateVeil(.1+.9*done/n*(near ? .9 : 1));
        if (done===n && !near && performance.now()-t0>400) break;
        await Promise.race([new Promise(resolve=>setTimeout(resolve,120)), cancelled]);
      }
      if (!current()) return false;
      // The first search ran before the trees and poles of this place were there. Search again while the place is loaded.
      const spot = await Promise.race([safePlaceAsync(x,z,heading).catch(()=>null), cancelled]);
      if (!current()) return false;
      restore();
      if (!ctx.placeBike(spot?.ok ? spot : pl)) {
        toast('Travel','Could not check a clear starting point','Try again when the streets have loaded.');
        return false;
      }
      rememberPosition();
      ctx.emit('traveled');
      toast('Arrived', name, '', 3500, 'Arrived at ' + name);
      return true;
    } finally {
      restore();
      if (mine()) { interrupt=undefined; hideVeil(); traveling=false; ctx.paused=!!panels.count || photo.active || boot.active; }
    }
  }
  function rememberPosition() {
    const { pos, heading } = ctx.player;
    progress.pos = { x: pos.x, y: pos.y, z: pos.z, a: heading };
    touch();
  }
  let veilFill: HTMLElement, veilText: HTMLElement;
  function showVeil(text: string, f: number) { hideVeil(); veilText = h('div', { text }); veilFill = h('span', {}); veil = h('div', { class: 'veil' }, h('div', { class: 'chip' }, veilText, h('div', { class: 'bar' }, veilFill))); ui.append(veil); announce(text); updateVeil(f); }
  const updateVeil = (f: number) => { if (veilFill) veilFill.style.width = Math.round(f * 100) + '%'; };
  const hideVeil = () => { veil?.remove(); veil = null; };

  // ---------- panels
  const closeTop = () => panels.close();
  function menuPanel() {
    const item = (label: string, key: string, ic: string[], on: () => void) => h('button', { class: 'btn', type: 'button', onclick: on }, icon(ic), h('span', { text: label }), key ? h('kbd', { text: key }) : null);
    const body = h('div', { class: 'menu-list' },
      item('Continue ride', 'Esc', ICON.play, () => panels.closeAll()), item('Map', 'F', ICON.map, () => open('map')), item('Discoveries', 'L', ICON.pin, () => open('discover')), item('Activities', '', ICON.route, () => open('activities')), item('Guided routes', 'N', ICON.route, () => open('routes')),
      item('Photo mode', 'P', ICON.camera, () => { panels.closeAll(); enterPhoto(); }), item('Settings', 'O', ICON.gear, () => open('settings')), item('Controls and help', 'H', ICON.help, () => open('help')), item('Credits and data', '', ICON.heart, () => open('credits')),
      h('a', { class: 'btn', href: reportURL(), target: '_blank', rel: 'noopener' }, icon(ICON.flag), h('span', { text: 'Report something wrong here' })), copyLink(), h('a', { class: 'btn', href: osmHere(ctx.index, ctx.player.pos), target: '_blank', rel: 'noopener' }, icon(ICON.map), h('span', { text: 'See this place on OpenStreetMap' })), h('a', { class: 'btn', href: 'build/', target: '_blank', rel: 'noopener' }, icon(ICON.help), h('span', { text: 'How it was built, and how to help' })));
    const found = discover.list.length ? ` Found ${discover.count} of ${discover.list.length} places.` : '';
    body.append(h('p', { class: 'sub', style: 'margin-top:14px', text: `Ridden this session: ${(sessionDist / 1609.34).toFixed(2)} mi in ${fmtDur(sessionTime)}.${found}` }));
    return sheet('Menu', body, closeTop);
  }
  /** A link that brings anyone to this spot. Reports about a wrong place need it, so x and z come first (tools/triage.mjs in the public project reads them). */
  function placeLink() {
    const p = ctx.player, a = Math.round(((p.heading * 180 / Math.PI) % 360 + 360) % 360);
    return `${location.origin}${location.pathname}?x=${p.pos.x.toFixed(1)}&z=${p.pos.z.toFixed(1)}&a=${a}&h=${ctx.env.hour.toFixed(1)}`;
  }
  const reportURL = () => 'https://github.com/vishalsachdev/cu-ride/issues/new?template=place.yml&where=' + encodeURIComponent(placeLink());
  function copyLink() {
    const label = h('span', { text: 'Copy link to this place' });
    return h('button', { class: 'btn', type: 'button', onclick: async () => {
      const link = placeLink();
      try { await navigator.clipboard.writeText(link); label.textContent = 'Link copied'; announce('Link copied'); } catch { label.textContent = link; }
    } }, icon(ICON.pin), label);
  }
  function helpPanel() {
    const row = (k: string, d: string) => [h('dt', {}, ...k.split('|').map((x) => [h('kbd', { text: x }), ' '] as any).flat()), h('dd', { text: d })];
    const body = h('div', { class: 'keys' },
      h('section', {}, h('h3', { text: 'Keyboard' }), h('dl', {}, ...row('W|↑', 'Pedal'), ...row('A|D|←|→', 'Steer'), ...row('S|↓|Space', 'Brake'), ...row('Shift', 'Sprint'), ...row('Q|E', 'Lower or higher gear'), ...row('G', 'Automatic gears'), ...row('B', 'Bell'), ...row('X', 'Hop'), ...row('C', 'Camera'), ...row('R', 'Put the bike back on the street'), ...row('T', 'Skip ahead one hour'), ...row('Mouse drag', 'Look around'))),
      h('section', {}, h('h3', { text: 'Interface' }), h('dl', {}, ...row('Esc', 'Menu'), ...row('F', 'Map'), ...row('M', 'Mute sound'), ...row('-|=', 'Volume'), ...row('L', 'Discoveries'), ...row('N', 'Guided routes'), ...row('O', 'Settings'), ...row('P', 'Photo mode'), ...row('H', 'Controls and help'))),
      h('section', {}, h('h3', { text: 'Map' }), h('p', { class: 'sub', text: 'Pan with the arrow keys. Use + and - to zoom. Search for a place. Press Enter to select it, then choose Ride here.' })),
      h('section', {}, h('h3', { text: 'Gamepad' }), h('p', { class: 'sub', text: 'Steer with the left stick. Pedal with the right trigger. Brake with the left trigger. A sprints. X rings the bell. Y changes the camera. Start opens the menu.' })),
      h('section', {}, h('h3', { text: 'Touch' }), h('p', { class: 'sub', text: 'Drag on the left half to steer. Hold the right half to pedal. Use Brake, Bell and Camera. The icons at the top open Map, Discoveries and Menu.' })),
      h('section', {}, h('h3', { text: 'About' }), h('p', { class: 'sub', text: 'CU Ride is an independent fan project built from open data. It is not affiliated with or endorsed by the University of Illinois, the City of Champaign or the City of Urbana. The scene is early October, so mostly green lawns with the first autumn colour.' })));
    return sheet('Controls and help', body, closeTop);
  }
  function creditsPanel() {
    const current = creditsView.begin();
    const ul = h('ul', { class: 'cards' });
    for (const line of credits.split('\n')) {
      const text = line.replace(/^[-*]\s+/, '').replace(/`/g, '').trim();
      if (!text || line.startsWith('#')) continue;
      // Preserve names, links and licences from the source. Separate the lists of assets and artists.
      const parts = text.split(/(?<=[;:!?])\s+|(?<=[a-z0-9)]\.)\s+(?=[A-Z])/);
      // Set long material and creator lists on their own lines. Keep every name in order.
      const rows = parts.flatMap(part => {
        if (part.split(/\s+/).length < 14) return [part];
        return part.split(/(?<=,)\s+(?=\w+_|the Experience|shop and|Wikimedia|hair and eyes|Copyright|release of|wheelchair)|\s+(?=from the MakeHuman|\(CC BY|\(makehuman_|\(offered under|\(looked at)/);
      });
      ul.append(h('li', { class: 'card attribution' }, ...rows.map(part => h('div', {}, linkify(part)))));
    }
    const tex = h('li', { class: 'card attribution' }, 'Loading the Poly Haven list…'); ul.append(tex);
    fetch(new URL('tex/sources.json', document.baseURI)).then(r => r.json()).then((j: Record<string, string>) => {
      if (!current()) return;
      tex.replaceChildren(h('a', { href: 'https://polyhaven.com', target: '_blank', rel: 'noopener', text: 'Poly Haven' }),
        ' textures (CC0)', h('ul', {}, ...[...new Set(Object.values(j))].map(text => h('li', { text }))));
    }).catch(() => current() && (tex.textContent = 'Poly Haven textures, CC0 (polyhaven.com).'));
    const body = h('div', {}, h('p', { class: 'sub', text: 'Everything in this world comes from open data and openly licensed assets. Map data is always credited in the corner of the screen.' }), ul, h('p', { class: 'sub', style: 'margin-top:12px', text: 'Place facts in Discoveries cite their source on each card.' }));
    return sheet('Credits and data', body, closeTop);
  }
  function linkify(t: string) { const f = document.createDocumentFragment(); let last = 0; for (const m of t.matchAll(/(THIRD-PARTY-NOTICES\.txt|https?:\/\/[^\s,)]+|\b(?:openstreetmap\.org|ambientcg\.com|polyhaven\.com)[^\s,)]*)/g)) { f.append(t.slice(last, m.index)); const href = m[0] === 'THIRD-PARTY-NOTICES.txt' || m[0].startsWith('http') ? m[0] : 'https://' + m[0]; f.append(h('a', { href, target: '_blank', rel: 'noopener', text: m[0] })); last = m.index! + m[0].length; } f.append(t.slice(last)); return f; }
  type Id = 'activities' | 'menu' | 'map' | 'discover' | 'routes' | 'settings' | 'help' | 'credits';
  function open(id: Id) {
    if (boot.active || traveling || photo.active) return; if (panels.has(id)) return;
    if (id === 'map') { map.show(); panels.open('map', map.el, () => map.hide(), map.stageEl); return; }
    const mk = { menu: menuPanel, help: helpPanel, credits: creditsPanel,
      discover: () => sheet('Discoveries', discover.panel(() => panels.closeAll()), closeTop, true),
      activities: () => sheet('Activities', activitiesPanel(ctx), closeTop),
      routes: () => sheet('Guided routes', routes.panel(() => panels.closeAll(), () => ''), closeTop, true),
      settings: () => sheet('Settings', settingsBody(apply, (ctx as any).auto ? 'auto' : ctx.quality, () => { panels.close('settings'); open('settings'); }), closeTop) }[id]();
    panels.open(id, mk, () => {
      if (id === 'routes') { routes.cancel(); cancelTravel(); }
      if (id === 'credits') creditsView.cancel();
      if (id === 'discover') discover.closePanel();
    });
  }
  function toggle(id: Id) { if (boot.active || traveling) return; if (panels.has(id) && panels.top.id === id) panels.close(id); else { if (panels.count && id !== 'menu') panels.closeAll(); open(id); } }
  let beforePhoto: HTMLElement | null = null;
  function enterPhoto(shortcut = false) {
    beforePhoto = !shortcut && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    hud.classList.add('off'); tools.hidden = true;
    photo.enter();
  }
  function exitPhoto() {
    photo.leave(); photo.restoreFov();
    hud.classList.toggle('off', !settings.hud); tools.hidden = noHud;
    const previous = beforePhoto?.isConnected && beforePhoto.tabIndex >= 0 ? beforePhoto : null;
    (previous ?? ui.querySelector('h1'))?.focus();
    beforePhoto = null;
  }

  // ---------- settings
  function apply(k: keyof Settings) {
    if (k === 'hour') ctx.env.hour = chooseHour(settings.hour);
    if (k === 'camera') { const b = CU()?.bike; if (b) b.view = settings.camera; }
    if (k === 'hud') hud.classList.toggle('off', !settings.hud);
    if (k === 'minimap') mmWrap.hidden = !settings.minimap;
    if (k === 'bigText') document.documentElement.style.setProperty('--fs', settings.bigText ? '1.2' : '1');
    if (k === 'calm' || k === 'quality' || k === 'volume' || k === 'muted' || k === 'units' || k === 'weather') { calmNow = settings.calm === 'on' || matchMedia('(prefers-reduced-motion: reduce)').matches; document.documentElement.classList.toggle('calm', calmNow); }
    if (k === 'volume' || k === 'muted') { const a = (window as any).CUAudio; if (a) { if (k === 'volume') a.setVolume('master', settings.volume); else a.setMuted(settings.muted); } }
    if (k === 'units') unitEl.textContent = settings.units === 'mph' ? 'mph' : 'km/h';
    if (k === 'units') distUnit.textContent = settings.units === 'mph' ? 'mi' : 'km';
    ctx.emit('settings', { ...settings, reduceMotion: calmNow, key: k }); (window as any).CUSettings = { ...settings, reduceMotion: calmNow };
  }

  let readoutSize: ResizeObserver, sizeFrame = 0;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const motionChange = () => apply('calm');

  const keyHandler = (code: string) => {
    if (traveling && code === 'Escape') {
      cancelTravel();
      if (panels.top?.id === 'routes') panels.close();
      return;
    }
    if (boot.active || traveling || noHud) return; const ph = photo.active;
    if (code === 'Escape') { if (ph) exitPhoto(); else if (panels.count) panels.close(); else open('menu'); return; }
    if (ph) return;
    if (code === 'KeyF') toggle('map'); else if (code === 'KeyL') toggle('discover'); else if (code === 'KeyN') toggle('routes'); else if (code === 'KeyO') toggle('settings'); else if (code === 'KeyH') toggle('help'); else if (code === 'KeyP' && !panels.count) enterPhoto(true);
  };

  return {
    name: 'hud',
    init() {
      checkSavedPosition(ctx.index);
      ui = document.getElementById('ui')!; boot = createBoot(); boot.markRunning(); if (!q.has('q')) settings.quality = (ctx as any).auto ? 'auto' : ctx.quality; calmNow = settings.calm === 'on' || matchMedia('(prefers-reduced-motion: reduce)').matches;
      hud = h('div', { class: 'hud' }); toasts = h('div', { class: 'toasts' }); layer = h('div', { class: 'hud', style: 'pointer-events:none' });
      const guidance = h('div', { class: 'guidance' }, street, hint);
      const readouts = h('div', { class: 'readouts', role: 'region', 'aria-label': 'Ride updates' }, guidance, toasts);
      mmWrap.hidden = !settings.minimap;
      hud.append(readouts, mmWrap, pod);
      ui.append(hud, tools, credit, layer);
      // Only intercept touch and Tab when there is more content than fits.
      readoutSize = new ResizeObserver(() => {
        cancelAnimationFrame(sizeFrame);
        sizeFrame = requestAnimationFrame(() => {
          if (readouts.scrollHeight > readouts.clientHeight) readouts.tabIndex = 0;
          else readouts.removeAttribute('tabindex');
        });
      });
      for (const box of [readouts, guidance, toasts]) readoutSize.observe(box);
      if (noHud) { hud.classList.add('off'); tools.hidden = true; document.documentElement.classList.add('nohud'); } // hud=0 shows the map credit and nothing else
      addEventListener('keydown', (e: KeyboardEvent) => { if (e.key === 'Shift') shiftDown = true; }); addEventListener('keyup', (e: KeyboardEvent) => { if (e.key === 'Shift') shiftDown = false; }); addEventListener('blur', () => (shiftDown = false)); motion.addEventListener('change', motionChange);
      ctx.travel = travel;
      ctx.inputScreen = () => boot.active ? 'title' : traveling ? 'travel' : photo.active ? 'photo' : panels.top?.id === 'map' ? 'map' : panels.count ? 'panel' : 'ride';
      panels = createPanels(layer); mini = createMinimap(ctx, mmWrap);
      discover = createDiscover(ctx, toast, (x, z, n) => void travel(x, z, n));
      routes = createRoutes(ctx, toast, travel, (pts) => { mini.setRoute(pts); map?.redraw(); });
      map = createMap(ctx, { get list() { return discover.list; }, isFound: discover.isFound }, (x, z, n) => void travel(x, z, n), () => routes.line, () => panels.closeAll(), () => routes.approaching);
      const canvas = document.getElementById('view') as HTMLCanvasElement;
      photo = createPhoto(ctx, canvas, () => CU()?.bike, exitPhoto, apply);
      // photo capture must run right after the frame is drawn, while the canvas still holds it
      const baseRender = ctx.render.bind(ctx); ctx.render = (dt: number) => { baseRender(dt); photo.capture(); };
      ctx.on('key', keyHandler);
      // activities may lend the ride a sky (src/layers/types.ts); null gives the rider's own sky back
      ctx.on('sky', (d: { hour?: number; weather?: Settings['weather'] } | null) => {
        const to = storySky(d, ctx.env.hour);
        if (to?.hour !== undefined) ctx.env.hour = settings.hour = to.hour;
        if (to?.weather && to.weather !== settings.weather) { settings.weather = to.weather; apply('weather'); }
      });
      // sound belongs to the audio system; mirror its state so the settings panel and the M key agree
      const au = (window as any).CUAudio?.state; if (au) { settings.volume = au.master ?? settings.volume; settings.muted = !!au.muted; }
      ctx.on('caption', (text: string) => toast('Sound', text, '', 2600, text));
      ctx.on('edge', (d: any) => toast('Map', 'Edge of the map', d.message));
      ctx.on('audio', (d: any) => { settings.volume = d.master ?? settings.volume; settings.muted = !!d.muted; });
      // weather, time, view from saved settings; URL parameters win
      if (hadSaved && !q.has('h')) ctx.env.hour = settings.hour; else settings.hour = ctx.env.hour;
      if (q.has('v')) settings.camera = q.get('v') === 'first' ? 'first' : 'chase';
      { const wx = q.get('wx'); if (wx === 'clear' || wx === 'overcast' || wx === 'rain') settings.weather = wx; } // ?wx=clear|overcast|rain wins over the saved setting
      wetNow = ctx.env.wet = WET[settings.weather]; cloudNow = ctx.env.cloud = CLOUD[settings.weather]; ctx.uniforms.uWind.value = windNow = WIND[settings.weather];
      for (const k of ['units', 'hud', 'bigText', 'calm', 'volume'] as const) apply(k);
      discover.onChange(() => { badge.textContent = String(discover.count); badge.hidden = false; }); discover.ready.then(() => { badge.textContent = String(discover.count); });
      ctx.awaitingStart = !testMode;
      if (testMode) { boot.skip(); } else { ui.classList.add('titling'); boot.progress(0.2, 'Preparing the city\u2026'); }
      boot.start(async resume => {
        const current=starts.begin(), saved=progress.pos as (typeof progress.pos & {y?:number}) | null;
        if (resume && saved) {
          boot.progress(1,'Checking your saved position…');
          await loadGraph().catch(()=>null);
          if (!current()) return;
          const pl=await safePlaceAsync(saved.x,saved.z,saved.a,saved).catch(()=>null);
          if (!current()) return;
          if (!pl || !ctx.placeBike?.(pl)) {
            const message = 'Could not check this position. Try Continue ride again or start a new ride.';
            boot.progress(1, message); announce(message);
            return;
          }
        }
        boot.hide(); ui.classList.remove('titling'); ctx.paused = false; ctx.awaitingStart = false; ctx.emit('start', {}); ui.querySelector('h1')?.focus();
        announce(matchMedia('(pointer: coarse)').matches ? 'Riding. Controls and help are in the menu.' : 'Riding. Press H for controls and help.');
      });
      // the street graph is large; fetch it once the first frames are on screen
      setTimeout(() => loadGraph().catch((e) => console.warn('[hud] graph', e)), testMode ? 2500 : 600);
    },
    onTile(t: TileData) { mini.onTile(t); },
    offTile(t: TileData) { mini.offTile(t); },
    update(dt: number) {
      // ----- pause: any panel, photo mode or the title screen holds the world still
      bootT += dt; /* let the bike place the camera before the title freezes the world */ const wantPause = (boot.active && bootT > 1.5) || (!boot.active && (panels.count > 0 || photo.active)); if (ctx.paused !== wantPause && !traveling) ctx.paused = wantPause;
      const P = ctx.player;
      // ----- title screen progress: true tile counts, not a timer
      if (boot.active || !readyShown) {
        if (!readyShown) {
          const T = ctx.index.tile, R = ctx.radius, cx = Math.floor(P.pos.x / T), cz = Math.floor(P.pos.z / T); let want = 0, have = 0, near = 0, nearDone = 0;
          for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) { const x = cx + i, z = cz + j; if (x < ctx.index.x0 || z < ctx.index.z0 || x >= ctx.index.x1 || z >= ctx.index.z1) continue; want++; const t = ctx.tiles.get(x + '_' + z); if (t?.done) have++; if (Math.abs(i) <= 1 && Math.abs(j) <= 1) { near++; if (t?.done) nearDone++; } }
          if (near && nearDone >= near) { readyShown = true; (window as any).__boot.ready(); if (boot.active) boot.ready(!!progress.pos && Math.hypot(progress.pos.x - startPos.x, progress.pos.z - startPos.z) > 30); } else if (boot.active) boot.progress(0.2 + 0.8 * (have / Math.max(1, want)), `Loading the city. ${have} of ${want} areas ready.`);
        }
        if (boot.active) return;
      }
      // ----- ride clock and distance
      if (!ctx.paused) { sessionTime += dt; sessionDist += Math.abs(P.speed) * dt; progress.dist += Math.abs(P.speed) * dt; progress.time += dt; }
      // ----- smooth weather
      const wt = WET[settings.weather], k = 1 - Math.exp(-dt * 0.8); if (Math.abs(wetNow - wt) > 0.001) { wetNow += (wt - wetNow) * k; ctx.env.wet = wetNow; } { const ct = CLOUD[settings.weather]; if (Math.abs(cloudNow - ct) > 0.001) { cloudNow += (ct - cloudNow) * k; ctx.env.cloud = cloudNow; } } const wd = WIND[settings.weather]; if (Math.abs(windNow - wd) > 0.001) { windNow += (wd - windNow) * k; ctx.uniforms.uWind.value = windNow; }
      photo.update(dt);
      if (!ctx.paused && !traveling) { discover.update(dt); routes.update(dt); }
      // ----- ride display at about 10 Hz for text, minimap every other frame
      acc += dt;
      if (acc > 0.1) {
        acc = 0; const v = Math.abs(P.speed), sp = settings.units === 'mph' ? v * MS_TO_MPH : v * MS_TO_KMH, s = String(Math.round(sp)); if (speedEl.textContent !== s) speedEl.textContent = s;
        const dm = (settings.units === 'mph' ? sessionDist / 1609.34 : sessionDist / 1000).toFixed(2); if (distEl.textContent !== dm) distEl.textContent = dm;
        const tt = fmtDur(sessionTime); if (timeEl.textContent !== tt) timeEl.textContent = tt; const ck = fmtClock(ctx.env.hour); if (clockEl.textContent !== ck) clockEl.textContent = ck; const gr = String(CU()?.bike?.gear ?? ''); if (gearEl.textContent !== gr) gearEl.textContent = gr;
        if (Math.abs(ctx.env.hour - settings.hour) > 0.005 && !panels.has('settings')) { chooseHour(ctx.env.hour); touch(); }
        updateHint(); dirEl.textContent = DIRS[Math.round((((P.heading * 180) / Math.PI) % 360 + 360) % 360 / 45) % 8]; gaugeEl.style.transform = `scaleX(${clamp(v / 12, 0, 1).toFixed(2)})`;
        ui.classList.toggle('riding', v > 1.2 && !panels.count && !boot.active);
        ui.classList.toggle('still', v < 0.5);
        pumpToasts();
      }
      accSlow += dt;
      if (accSlow > 0.35) { accSlow = 0; if (!traveling) { updateStreet(); rememberPosition(); } save(); }
      if (settings.minimap) { mini.setPins(discover.list.map((l) => ({ x: l.x, z: l.z, found: discover.isFound(l.id) }))); mini.draw(calmNow); }
    },
    dispose() { readoutSize.disconnect(); cancelAnimationFrame(sizeFrame); motion.removeEventListener('change', motionChange); starts.cancel(); cancelTravel(); routes.cancel(); creditsView.cancel(); map.hide(); mini.dispose(); },
  };

  function updateStreet() {
    if (!getGraph()) return; if (!graphKick) { graphKick = true; mini.graphReady(); void loadNames(); } const P = ctx.player, hx = Math.sin(P.heading), hz = -Math.cos(P.heading), here = streetAt(P.pos.x, P.pos.z);
    const name = placeLabel(P.pos.x, P.pos.z, here);
    if (name !== shownName) { shownName = name; nowEl.textContent = name; if (name !== pendingName) { pendingName = name; lastNameT = performance.now(); } }
    if (!ctx.paused && !traveling && pendingName === shownName && performance.now() - lastNameT > 2500 && announced !== shownName) { announced = shownName; announce(`On ${shownName}`); }
    const cr = here ? crossAhead(here, P.pos.x, P.pos.z, hx, hz) : null; nextEl.textContent = ''; if (cr) nextEl.append('then ', h('b', { text: cr.name }), ' \u00b7 ' + fmtDist(cr.dist));
  }
  function updateHint() {
    const hnt = routes.hint;
    if (!hnt) {
      if (!hint.hidden) { hint.hidden = true; delete hintTx.dataset.k; }
      return;
    }
    hint.hidden = false;
    const key = routes.active?.id + ':' + routes.step + ':' + hnt.icon + hnt.text;
    if (hintTx.dataset.k !== key) {
      hintTx.dataset.k = key;
      hintTx.textContent = hnt.text;
      hintIcon.replaceChildren(icon(ICON[hnt.icon] ?? ICON.straight));
      announce(hnt.text);
    }
    const ds = routes.approaching ? fmtDist(hnt.dist)+' to start' : hnt.off ? `${fmtDist(hnt.dist)} from the route` : `in ${fmtDist(hnt.dist)}`; if (hintDs.textContent !== ds) hintDs.textContent = ds;
  }
}
