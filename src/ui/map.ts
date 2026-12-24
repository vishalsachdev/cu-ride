import { keyOwner } from '../core/input';
import { latest } from '../core/latest';
import type { CityIndex, Ctx } from '../core/types';
import { DATA } from '../core/world';
import { h, clamp, announce, fmtDist, liveRegion } from './dom';
import { loadGraph, getGraph, kindLabel, streetAt, planRoute, rideTime, type Edge } from './geo';
import { mapLabels, type Box, type Pin } from './map_labels';
import type { Landmark } from './discover';
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// A single insertion, deletion, substitution or adjacent transposition per word.
// Keep literal matches ahead of fuzzy ones and don't guess at very short words.
function closeWord(a: string, b: string) {
  if (b.startsWith(a)) return true;
  if (a.length < 4 || a.length > b.length + 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const tail = a.slice(i + 1);
  return b.startsWith(tail, i) || b.startsWith(tail, i + 1) || b.startsWith(a.slice(i), i + 1)
    || (a[i] === b[i+1] && a[i+1] === b[i] && b.startsWith(a.slice(i+2), i+2));
}
export function searchRank(name: string, q: string) {
  const n = normalize(name), i = n.indexOf(q);
  if (i >= 0) return i === 0 ? 0 : n[i - 1] === ' ' ? 1 : 2;
  const words = n.split(' ');
  return q.split(' ').every(a => words.some(b => closeWord(a, b))) ? 3 : 99;
}

const styles = {
  path: { color: '#62ffbd', dash: [], name: 'Bike path' },
  lane: { color: '#ffd166', dash: [10, 6], name: 'Bike lane' },
  shared: { color: '#ff9de1', dash: [1, 6], name: 'Shared street' },
};
type Facility = keyof typeof styles;

export function inCity({tile, x0, x1, z0, z1}: CityIndex, x: number, z: number) {
  return Number.isFinite(x) && Number.isFinite(z) &&
    x >= x0 * tile && x < x1 * tile && z >= z0 * tile && z < z1 * tile;
}
interface Hit { name: string; cat: string; x: number; z: number; rank: number }
/**
 * Full-screen map: aerial photo (USDA NAIP, downsized) dimmed under the real street graph, landmark pins, search, and click to travel.
 * Drawn on demand into one 2D canvas; no per-frame work while the map is closed.
 */
export function createMap(ctx: Ctx, discover: { list: Landmark[]; isFound(id: string): boolean }, travel: (x: number, z: number, name: string) => void, getRoute: () => number[] | null, close: () => void, approaching = () => false) {
  const I = ctx.index, T = I.tile, X0 = I.x0 * T, X1 = I.x1 * T, Z0 = I.z0 * T, Z1 = I.z1 * T;
  const canvas = h('canvas', { role: 'img', 'aria-label': 'Map of Champaign-Urbana. Use the search box to find a place, or drag to pan and use plus and minus to zoom.' }), g = canvas.getContext('2d')!;
  const stage = h('div', { class: 'stage', tabindex: 0, role: 'application', 'aria-label': 'Map. Use arrow keys to pan. Use plus and minus to zoom.' }, canvas);
  let base: HTMLImageElement | null = null, cx = 0, cz = 0, sc = 0.25, W = 0, H = 0, dpr = 1, raf = 0, target: Hit | null = null, names = new Map<string,Box>(), places: Hit[] | null = null, lm: Hit[] = [];
  let bikes = false, preview: number[] | null = null;
  const parking: Box[] = [];
  const minSc = () => Math.max(W / (X1 - X0), H / (Z1 - Z0)) * 0.9, maxSc = 4;
  const toS = (x: number, z: number) => [(x - cx) * sc + W / 2, (z - cz) * sc + H / 2] as const, toW = (px: number, py: number) => [(px - W / 2) / sc + cx, (py - H / 2) / sc + cz] as const;
  const dirty = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  const resize = () => { const r = stage.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); W = Math.round(r.width); H = Math.round(r.height); canvas.width = W * dpr; canvas.height = H * dpr; dirty(); };
  const ro = new ResizeObserver(resize);

  // ---- search
  const input = h('input', { type: 'search', placeholder: 'Search places', 'aria-label': 'Search places', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'map-results', 'aria-autocomplete': 'list' }) as HTMLInputElement;
  const results = h('ul', { class: 'results', id: 'map-results', role: 'listbox', hidden: true }) as HTMLUListElement; let shown: Hit[] = [], sel = -1;
  let countTimer: ReturnType<typeof setTimeout>;
  function search() {
    clearTimeout(countTimer);
    input.removeAttribute?.('aria-activedescendant');
    const q = normalize(input.value); if (q.length < 2) { dismissSearch(); return; }
    const out: [number, Hit][] = [], pool = [...lm, ...(places ?? [])];
    for (const p of pool) { const r = searchRank(p.name, q); if (r < 99) out.push([r * 10 + p.rank + p.name.length * 0.01, p]); }
    out.sort((a, b) => a[0] - b[0]); const seen = new Set<string>(); shown = []; for (const [, p] of out) { const k = p.name + Math.round(p.x / 50) + Math.round(p.z / 50); if (seen.has(k)) continue; seen.add(k); shown.push(p); if (shown.length >= 8) break; }
    results.textContent = ''; sel = shown.length ? 0 : -1;
    shown.forEach((p, i) => results.append(h('li', { role: 'option', id: 'mr' + i, 'aria-selected': String(i === sel), onmousedown: (e: Event) => e.preventDefault(), onclick: () => pick(p) }, h('span', { text: p.name }), h('small', { text: p.cat }))));
    if (!shown.length) results.append(h('li', { role: 'option', 'aria-disabled': 'true', 'aria-selected': 'false', text: places ? 'No match' : 'Loading places\u2026' }));
    countTimer = setTimeout(() => {
      if (!results.hidden) announce(!shown.length && !places ? 'Loading places…' :
        shown.length + (shown.length === 1 ? ' result' : ' results') + ' for ' + input.value);
    }, 180);
    results.hidden = false; input.setAttribute('aria-expanded', 'true'); if (shown.length) input.setAttribute('aria-activedescendant', 'mr0');
  }
  function pick(p: Hit) { dismissSearch(); input.value = p.name; setTarget(p);
    const pos = ctx.player.pos;
    let left = Math.min(pos.x, p.x), right = Math.max(pos.x, p.x), top = Math.min(pos.z, p.z), bottom = Math.max(pos.z, p.z);
    if (preview) for (let i = 0; i < preview.length; i += 2) {
      left = Math.min(left, preview[i]); right = Math.max(right, preview[i]);
      top = Math.min(top, preview[i+1]); bottom = Math.max(bottom, preview[i+1]);
    }
    sc = clamp(Math.min((W - 110) / Math.max(1, right - left), (H - 240) / Math.max(1, bottom - top)), minSc(), 1.2);
    cx = (left + right) / 2 + 25 / sc; cz = (top + bottom) / 2 + Math.min(80, H * .17) / sc; dirty(); (rideBtn.hidden ? stage : rideBtn).focus?.(); }
  input.addEventListener('input', search);
  function dismissSearch() {
    clearTimeout(countTimer);
    input.removeAttribute?.('aria-activedescendant');
    results.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  }
  input.addEventListener('keydown', (e) => {
    if (results.hidden || keyOwner('search',e)!=='search') return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!shown.length) return; sel = (sel + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length; [...results.children].forEach((c, i) => c.setAttribute('aria-selected', String(i === sel))); input.setAttribute('aria-activedescendant', 'mr' + sel); results.children[sel].scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && sel >= 0 && shown[sel] && !results.hidden) { e.preventDefault(); pick(shown[sel]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismissSearch(); }
  });
  input.addEventListener('blur', dismissSearch);

  // ---- target card
  const tName = h('div', { class: 'nm' }), tCat = h('div', { class: 'ct' }), card = h('div', { class: 'target chip', role: 'region', 'aria-label': 'Selected place' });
  const rideBtn = h('button', { class: 'btn primary', type: 'button', text: 'Ride here', onclick: () => { if (target) { const t = target; close(); travel(t.x, t.z, t.name); } } });
  const estimate = h('div', { class: 'ct' });
  card.append(tName, tCat, estimate, h('div', { class: 'actions' }, rideBtn, h('button', { class: 'btn', type: 'button', text: 'Clear', onclick: () => { setTarget(null); stage.focus?.(); } })));
  function setTarget(p: Hit | null) {
    const changed = p !== target;
    target = p; preview = null;
    card.classList.toggle('on', !!p);
    rideBtn.hidden = !!p && !inCity(I, p.x, p.z);
    if (rideBtn.hidden) {
      tName.textContent = 'Outside the map';
      tCat.textContent = 'Choose a spot inside the city.';
      estimate.textContent = '';
      if (changed) announce(tName.textContent + '. ' + tCat.textContent);
      target = null;
    } else if (p) {
      tName.textContent = p.name; tCat.textContent = p.cat;
      const { x, z } = ctx.player.pos;
      const route = planRoute([[x, z], [p.x, p.z]], p.name);
      estimate.textContent = !getGraph() ? 'Waiting for streets…' : !route ? 'No nearby bike route'
        : route.length < 3 ? 'Same bike access point'
        : 'By bike · ' + fmtDist(route.length) + ' · ' + rideTime(route.length);
      if (route && route.length >= 3) {
        preview = route.pts;
        estimate.textContent += ' · white dashes';
        const gap = Math.hypot(route.pts.at(-2)! - p.x, route.pts.at(-1)! - p.z);
        if (gap > 25) estimate.textContent += ' · ends ' + fmtDist(gap) + ' from pin';
      }
      if (changed) announce(`${p.name} selected. Choose Ride here. ${estimate.textContent}`);
    }
    dirty();
  }
  const zoomBy = (f: number, px = W / 2, py = H / 2) => { const [wx, wz] = toW(px, py); sc = clamp(sc * f, minSc(), maxSc); cx = wx - (px - W / 2) / sc; cz = wz - (py - H / 2) / sc; dirty(); };
  const zoomBox = h('div', { class: 'zoom' }, h('button', { class: 'btn', type: 'button', 'aria-label': 'Zoom in', text: '+', onclick: () => zoomBy(1.6) }), h('button', { class: 'btn', type: 'button', 'aria-label': 'Zoom out', text: '\u2212', onclick: () => zoomBy(1 / 1.6) }), h('button', { class: 'btn', type: 'button', 'aria-label': 'Centre on the rider', text: '\u25ce', onclick: () => { cx = ctx.player.pos.x; cz = ctx.player.pos.z; dirty(); } }));
  const legend = h('div', { class: 'legend chip' }, h('span', {}, h('i', { class: 'found-pin', 'aria-hidden': 'true' }), 'Found '), h('span', {}, h('i', { style: 'background:#f2efe8' }), 'Not found '), h('span', {}, h('i', { style: 'background:#7fd4ff' }), 'Route'));
  const startDistance = h('span', {hidden:true});
  legend.append(startDistance);
  const key = h('div', { class: 'bike-key', style: 'display:flex;gap:6px 16px;flex-wrap:wrap;justify-content:center;padding:6px;background:var(--panel-solid);font-size:13px' });
  for (const [kind, style] of Object.entries(styles)) {
    const stroke = kind === 'path' ? 'solid' : kind === 'lane' ? 'dashed' : 'dotted';
    key.append(h('span', {}, h('i', { style: 'display:inline-block;width:28px;vertical-align:middle;margin-right:5px;border-top:3px ' + stroke + ' ' + style.color }), style.name));
  }
  key.append(h('span', {}, h('b', { style: 'background:#102053;border:1px solid white;padding:0 3px;color:white', text: 'P' }), ' Bike parking'));
  key.style.display = 'none';
  const toggle = h('button', { class: 'btn', type: 'button', text: 'Bike map', 'aria-pressed': 'false', onclick: () => {
    bikes = !bikes; toggle.setAttribute('aria-pressed', String(bikes));
    key.style.display = bikes ? 'flex' : 'none'; dirty();
  } });
  const speech = liveRegion();
  // Even at city scale with every pin found, all names remain available
  // as ordinary keyboard-accessible buttons without stacking text on pins.
  const foundBar=h('div',{role:'region','aria-label':'Found places on the map',
    style:'display:flex;align-items:flex-start;overflow:auto;flex:none;gap:8px;padding:6px 10px;background:var(--panel-solid);max-height:24dvh'});
  const root = h('div', { class: 'map', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Map' }, h('div', { class: 'bar' }, h('div', { class: 'search' }, input, results), toggle, h('button', { class: 'btn', type: 'button', onclick: close, text: 'Close' })), speech, key, h('div', { class: 'stage-wrap' }, stage, zoomBox, card, legend), foundBar);

  // ---- pointer: drag pans, wheel zooms, two fingers pinch, a still tap selects
  const ptr = new Map<number, [number, number]>(); let moved = 0, pinch = 0, downAt = [0, 0];
  stage.addEventListener('pointerdown', (e) => { stage.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.offsetX, e.offsetY]); moved = 0; downAt = [e.offsetX, e.offsetY]; if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
  stage.addEventListener('pointermove', (e) => {
    const p = ptr.get(e.pointerId); if (!p) return; const dx = e.offsetX - p[0], dy = e.offsetY - p[1]; ptr.set(e.pointerId, [e.offsetX, e.offsetY]); moved += Math.abs(dx) + Math.abs(dy);
    if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomBy(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; } else { cx -= dx / sc; cz -= dy / sc; dirty(); }
  });
  const up = (e: PointerEvent) => { if (ptr.delete(e.pointerId) && ptr.size === 0 && moved < 8 && e.type === 'pointerup') clickAt(downAt[0], downAt[1]); pinch = 0; };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  stage.addEventListener('keydown', (e) => { if (keyOwner('map',e)!=='map') return; const s = 60 / sc; if (e.key === 'ArrowLeft') cx -= s; else if (e.key === 'ArrowRight') cx += s; else if (e.key === 'ArrowUp') cz -= s; else if (e.key === 'ArrowDown') cz += s; else if (e.key === '+' || e.key === '=') zoomBy(1.4); else if (e.key === '-') zoomBy(1 / 1.4); else return; e.preventDefault(); e.stopPropagation(); dirty(); });
  function clickAt(px: number, py: number) {
    for(const [name,b] of names) if(Math.abs(px-b.x)<=b.w && Math.abs(py-b.y)<=b.h) {
      const l=discover.list.find(d=>d.name===name);
      if(l) {setTarget({...l,rank:0}); return;}
    }
    const [wx, wz] = toW(px, py); let best: Hit | null = null, bd = (22 / sc) ** 2; // nearest landmark within 22 px wins
    if (bikes) for (const b of parking) {
      if (Math.abs(px-b.x)>b.w || Math.abs(py-b.y)>b.h) continue;
      const [x,z]=toW(b.x,b.y);
      setTarget({name:'Bike parking',cat:'Bicycle racks',x,z,rank:0}); return;
    }
    for (const p of lm) { const d = (p.x - wx) ** 2 + (p.z - wz) ** 2; if (d < bd) { bd = d; best = p; } }
    if (best) { setTarget(best); return; }
    const st = getGraph() ? streetAt(wx, wz, Math.max(10, 14 / sc)) : null; setTarget({ name: st ? kindLabel(st.edge) : 'Selected spot', cat: `${Math.round(wx)} m E, ${Math.round(-wz)} m N of Alma Mater`, x: wx, z: wz, rank: 0 });
  }

  // ---- drawing
  const CLASS: Record<string, { c: string; w: number; min: number; lvl: number }> = {
    primary: { c: '#fff1c9', w: 5, min: 0, lvl: 0 }, secondary: { c: '#f4e3c4', w: 4.4, min: 0, lvl: 0 }, tertiary: { c: '#e8e2d4', w: 3.6, min: 0.1, lvl: 1 }, unclassified: { c: '#d9d6cc', w: 3, min: 0.2, lvl: 2 }, residential: { c: '#cfd3d6', w: 3, min: 0.22, lvl: 2 },
    living_street: { c: '#cfd3d6', w: 3, min: 0.3, lvl: 2 }, cycleway: { c: '#ff9a62', w: 2.6, min: 0.2, lvl: 2 }, service: { c: '#9aa3ab', w: 1.6, min: 0.7, lvl: 3 }, pedestrian: { c: '#b8c0c7', w: 2, min: 0.7, lvl: 3 }, footway: { c: '#93a0ab', w: 1.3, min: 1, lvl: 3 }, path: { c: '#93a0ab', w: 1.3, min: 1, lvl: 3 },
  };
  function draw() {
    if (!W) return; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#0d1217'; g.fillRect(0, 0, W, H);
    if (base) { const [x, y] = toS(X0, Z0); g.drawImage(base, x, y, (X1 - X0) * sc, (Z1 - Z0) * sc); g.fillStyle = 'rgba(10,14,19,.5)'; g.fillRect(x, y, (X1 - X0) * sc, (Z1 - Z0) * sc); }
    const gr = getGraph(), buckets = new Map<string, Edge[]>();
    if (gr) {
      const [wx0, wz0] = toW(0, 0), [wx1, wz1] = toW(W, H), seen = new Set<number>();
      const facilities: Record<Facility, Edge[]> = { lane: [], shared: [], path: [] };
      for (let a = Math.floor(wx0 / 100); a <= Math.floor(wx1 / 100); a++) for (let b = Math.floor(wz0 / 100); b <= Math.floor(wz1 / 100); b++) { const l = gr.grid.get((a + 128) * 512 + (b + 128)); if (!l) continue; for (const i of l) { if (seen.has(i)) continue; seen.add(i); const e = gr.edges[i], c = CLASS[e.h]; if (bikes && e.facility) facilities[e.facility].push(e); if (!c || sc < c.min) continue; (buckets.get(e.h) ?? (buckets.set(e.h, []), buckets.get(e.h)!)).push(e); } }
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.globalAlpha = bikes ? .36 : 1;
      for (const kind of ['footway', 'path', 'pedestrian', 'service', 'living_street', 'residential', 'unclassified', 'cycleway', 'tertiary', 'secondary', 'primary']) {
        const es = buckets.get(kind); if (!es) continue; const c = CLASS[kind]; g.beginPath(); g.strokeStyle = c.c; g.lineWidth = Math.min(c.w * Math.max(1, sc * 3), c.w * 3.2);
        for (const e of es) { const p = e.p; for (let q = 0; q + 1 < p.length; q += 2) { const x = (p[q] - cx) * sc + W / 2, y = (p[q + 1] - cz) * sc + H / 2; q ? g.lineTo(x, y) : g.moveTo(x, y); } }
        g.stroke();
      }
      g.globalAlpha = 1;
      if (bikes) for (const kind of Object.keys(styles) as Facility[]) {
        const style = styles[kind];
        g.beginPath();
        for (const { p } of facilities[kind]) {
          g.moveTo(...toS(p[0], p[1]));
          for (let j = 2; j < p.length; j += 2) g.lineTo(...toS(p[j], p[j+1]));
        }
        g.lineWidth = 6; g.strokeStyle = '#091421'; g.stroke();
        g.lineWidth = 3; g.setLineDash(style.dash); g.strokeStyle = style.color; g.stroke(); g.setLineDash([]);
      }
    } else { g.fillStyle = '#10151c'; g.fillRect(W / 2 - 68, 24, 136, 28); g.fillStyle = '#c4cad1'; g.font = '14px system-ui'; g.textAlign = 'center'; g.fillText('Loading streets\u2026', W / 2, 40); }
    if (preview) {
      g.beginPath(); g.lineWidth = 4; g.strokeStyle = '#fff'; g.setLineDash([8, 4]);
      for (let i = 0; i < preview.length; i += 2) {
        const xy = toS(preview[i], preview[i+1]);
        if (i) g.lineTo(...xy); else g.moveTo(...xy);
      }
      g.stroke(); g.setLineDash([]);
    }
    const rt = getRoute(), approach = approaching();
    startDistance.hidden = !rt || !approach;
    if (rt) {
      g.strokeStyle = '#7fd4ff'; g.lineWidth = 5;
      if (approach) {
        g.beginPath(); g.setLineDash([4,4]);
        g.moveTo(...toS(rt[0],rt[1])); g.lineTo(...toS(rt[2],rt[3]));
        g.stroke(); g.setLineDash([]);
        startDistance.textContent = fmtDist(Math.hypot(rt[0]-rt[2],rt[1]-rt[3]))+' to start';
      }
      g.beginPath();
      const first = approach ? 2 : 0;
      for (let i=first;i+1<rt.length;i+=2) {
        const point=toS(rt[i],rt[i+1]);
        if (i===first) g.moveTo(...point); else g.lineTo(...point);
      }
      g.stroke();
    }
    const size=Math.max(14,Math.round((typeof getComputedStyle==='function'?parseFloat(getComputedStyle(stage).fontSize):15)*14/15));
    const pins:Pin[]=[], blocked:Box[]=[];
    const bounds=stage.getBoundingClientRect();
    for(const el of [zoomBox,legend,card]) {
      const r=el.getBoundingClientRect();
      if(r.width && r.height) blocked.push({x:r.left-bounds.left+r.width/2,y:r.top-bounds.top+r.height/2,w:r.width/2+4,h:r.height/2+4});
    }
    if(!gr) blocked.push({x:W/2,y:38,w:72,h:18});
    g.textBaseline='middle';
    for (const l of discover.list) { const [x, y] = toS(l.x, l.z); if (x < -10 || y < -10 || x > W + 10 || y > H + 10) continue; const f = discover.isFound(l.id); g.beginPath(); g.arc(x, y, 6, 0, 7); g.fillStyle = f ? '#146342' : '#f2efe8'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#10151c'; g.stroke();
      if (f) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(x-3, y); g.lineTo(x-1, y+2); g.lineTo(x+3, y-3); g.stroke(); }
      blocked.push({x,y,w:8,h:8});
      if(f) pins.push({x,y,name:l.name});
    }
    const [px,py]=toS(ctx.player.pos.x,ctx.player.pos.z);
    blocked.push({x:px,y:py,w:15,h:15});
    if(target) {
      const [x,y]=toS(target.x,target.z);
      blocked.push({x,y,w:14,h:14});
      pins.sort((a,b)=>Number(b.name===target?.name)-Number(a.name===target?.name));
    }
    const labels=mapLabels(g,W,H,sc,size,pins,blocked,buckets,toS);
    names=labels.names;
    parking.length=0;
    if (bikes && gr) {
      const r=Math.ceil(size*.57); g.font = 'bold '+(2*r-3)+'px system-ui'; g.textAlign = 'center';
      for (const [wx, wz] of gr.parking) {
        const [x, y] = toS(wx, wz);
        if (x < r+2 || y < r+2 || x > W-r-2 || y > H-r-2) continue;
        if(labels.taken.some(b=>Math.abs(x-b.x)<r+b.w+2 && Math.abs(y-b.y)<r+b.h+2)) continue;
        const box={x,y,w:r+2,h:r+2};
        labels.taken.push(box); parking.push(box);
        g.fillStyle = '#102053'; g.fillRect(x-r, y-r, 2*r, 2*r); g.lineWidth = 1.5;
        g.strokeStyle = '#fff'; g.strokeRect(x-r, y-r, 2*r, 2*r); g.fillStyle = '#fff'; g.fillText('P', x, y);
      }
    }
    if (target) { const [x, y] = toS(target.x, target.z); g.beginPath(); g.arc(x, y, 11, 0, 7); g.lineWidth = 3; g.strokeStyle = '#ffd166'; g.stroke(); g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fillStyle = '#ffd166'; g.fill(); }
    g.save(); g.translate(px, py); g.rotate(ctx.player.heading); g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.fillStyle = '#ffd166'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#10151c'; g.stroke(); g.restore();
  }
  const abbr = (c: string) => c.replace(/_/g, ' ');
  const retry = h('button', { class: 'btn small', type: 'button', hidden: true, text: 'Streets could not load. Retry', onclick: streets });
  root.prepend(retry);
  const openings=latest(), streetLoads=latest();
  function streets() {
    const current=streetLoads.begin();
    retry.hidden = true;
    loadGraph().then(() => { if (current()) { if (target) setTarget(target); else dirty(); } }).catch(() => { if (current()) retry.hidden = false; });
  }
  let labelsReady = false, placesReady = false;
  return {
    el: root, stage, redraw: () => { if (root.isConnected) dirty(); },
    /** called every time the map opens */
    show() {
      const found=discover.list.filter(l=>discover.isFound(l.id));
      foundBar.style.display=found.length?'flex':'none';
      foundBar.textContent='';
      if(found.length) foundBar.append(h('strong',{text:'Found',style:'align-self:center;color:var(--good)'}));
      for(const l of found) foundBar.append(h('button',{type:'button',class:'btn',text:l.name,
        style:'flex:none;max-width:80vw;white-space:normal;overflow-wrap:anywhere;font-size:1em;line-height:1.25',
        onclick:()=>{cx=l.x;cz=l.z;sc=Math.max(sc,1.5);setTarget({...l,rank:0});stage.focus();}}));
      ro.observe(stage); resize(); cx = ctx.player.pos.x; cz = ctx.player.pos.z; sc = Math.max(sc, 0.35); setTarget(null); input.value = ''; results.hidden = true;
      const current = openings.begin();
      if (!labelsReady) lm = discover.list.map((l) => ({ name: l.name, cat: l.cat, x: l.x, z: l.z, rank: 0 }));
      if (!base) {
        const img = new Image(); img.onload = () => { if (!current()) return; base = img; dirty(); }; img.onerror = () => { img.onerror = null; img.src = DATA + 'map_base.webp?again'; }; img.src = DATA + 'map_base.webp';
      }
      if (!labelsReady) fetch(DATA + 'landmarks.json').then((r) => r.json()).then((j: { n: string; x: number; z: number; t: string }[]) => { if (!current()) return; labelsReady=true; const have = new Set(lm.map((p) => p.name)); lm.push(...j.filter((p) => !have.has(p.n)).map((p) => ({ name: p.n, cat: abbr(p.t || 'place'), x: p.x, z: p.z, rank: 3 }))); if (input.value && !results.hidden) search(); }).catch(() => {});
      if (!placesReady) fetch(DATA + 'places.json').then((r) => r.json()).then((j: [string, string, number, number][]) => { if (!current()) return; placesReady=true; places = j.map((p) => ({ name: p[0], cat: abbr(p[1]), x: p[2], z: p[3], rank: 6 })); if (input.value && !results.hidden) search(); }).catch(() => {});
      dirty();
      if (getGraph()) { retry.hidden = true; } else streets();
    },
    hide() { speech.textContent = ''; openings.cancel(); streetLoads.cancel(); dismissSearch(); ro.disconnect(); },
    setTargetAt(x: number, z: number, name: string, cat: string) { setTarget({ name, cat, x, z, rank: 0 }); },
    focusInput: () => input.focus(), stageEl: stage,
  };
}
