import type { Ctx, TileData } from '../core/types';
import { getGraph } from './geo';
import { h } from './dom';
/**
 * Rotating minimap, forward is up. Each loaded tile is painted once into its own small canvas from real data: the 1 m surface-class
 * raster (roads, paths, grass, water), building footprints, and bike routes from the street graph. Per frame we only blit those canvases.
 */
const PX = 1.5; // canvas pixels per metre in a tile canvas
// surface class -> RGB, tuned for a dark map: land low contrast, streets light, bike paths in the accent family, water blue
const COL: Record<number, [number, number, number]> = {
  0: [152, 158, 166], 1: [124, 130, 138], 2: [96, 102, 110], 3: [112, 118, 126], 4: [255, 154, 98], 5: [88, 94, 100], 6: [104, 108, 112], 7: [48, 70, 56], 8: [56, 82, 62], 9: [34, 58, 44], 10: [66, 80, 56], 11: [48, 100, 150], 12: [60, 92, 70], 13: [96, 70, 62], 14: [96, 90, 70], 15: [84, 82, 76], 16: [52, 80, 58], 17: [70, 84, 74], 18: [70, 60, 56],
};
export function createMinimap(ctx: Ctx, wrap: HTMLElement) {
  const canvas = h('canvas', { 'aria-hidden': 'true' }); wrap.append(canvas); const g = canvas.getContext('2d')!;
  const tiles = new Map<string, HTMLCanvasElement>(), bikeDone = new Set<string>();
  let size = 0, dpr = 1, frame = 0, route: number[] | null = null, pins: { x: number; z: number; found: boolean }[] = [], radius = 150;
  const resize = () => { const r = wrap.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); size = Math.round(r.width * dpr); if (size && (canvas.width !== size)) { canvas.width = canvas.height = size; } };
  new ResizeObserver(resize).observe(wrap); resize();

  function paintTile(t: TileData) {
    const T = ctx.index.tile, c = document.createElement('canvas'); c.width = c.height = Math.round(T * PX); const k = c.getContext('2d')!;
    // 1. surface raster at 1 px per metre, then scaled up with smoothing so edges stay soft
    const base = document.createElement('canvas'); base.width = base.height = T; const bk = base.getContext('2d')!, img = bk.createImageData(T, T), d = img.data, sf = t.sf;
    for (let i = 0; i < T * T; i++) { const col = COL[sf[i]] ?? COL[7], j = i * 4; d[j] = col[0]; d[j + 1] = col[1]; d[j + 2] = col[2]; d[j + 3] = 255; }
    bk.putImageData(img, 0, 0); k.imageSmoothingEnabled = true; k.drawImage(base, 0, 0, c.width, c.height);
    // 2. buildings: footprints in cm, tile-local, with holes
    k.scale(PX, PX); k.fillStyle = '#3b434c'; k.strokeStyle = '#8c96a1'; k.lineWidth = 0.5;
    k.beginPath();
    for (const b of t.meta.b) { for (const ring of [b.p, ...(b.o ?? [])]) { for (let i = 0; i + 1 < ring.length; i += 2) { const x = ring[i] / 100, z = ring[i + 1] / 100; i ? k.lineTo(x, z) : k.moveTo(x, z); } k.closePath(); } }
    k.fill('evenodd'); k.stroke();
    tiles.set(t.key, c); bikeDone.delete(t.key);
  }
  /** Bike lanes and cycleways from the street graph, drawn once it is loaded. */
  function paintBike(key: string, t: TileData) {
    const gr = getGraph(), c = tiles.get(key); if (!gr || !c || bikeDone.has(key)) return; bikeDone.add(key); const k = c.getContext('2d')!, x0 = t.ox, z0 = t.oz, T = ctx.index.tile;
    k.save(); k.scale(PX, PX); k.translate(-x0, -z0); k.lineWidth = 2.2; k.lineCap = 'round'; k.lineJoin = 'round'; k.strokeStyle = '#ff9a62'; k.globalAlpha = 0.95; k.beginPath();
    for (const cell of [0]) void cell;
    const seen = new Set<number>();
    for (let cx = Math.floor(x0 / 100); cx <= Math.floor((x0 + T) / 100); cx++) for (let cz = Math.floor(z0 / 100); cz <= Math.floor((z0 + T) / 100); cz++) {
      const l = gr.grid.get((cx + 128) * 512 + (cz + 128)); if (!l) continue;
      for (const i of l) { if (seen.has(i)) continue; seen.add(i); const e = gr.edges[i]; if (e.h !== 'cycleway' && !e.bl) continue; const p = e.p; for (let q = 0; q + 1 < p.length; q += 2) q ? k.lineTo(p[q], p[q + 1]) : k.moveTo(p[q], p[q + 1]); }
    }
    k.stroke(); k.restore();
  }
  return {
    onTile: (t: TileData) => { paintTile(t); paintBike(t.key, t); },
    offTile: (t: TileData) => { tiles.delete(t.key); bikeDone.delete(t.key); },
    /** called when the graph has loaded: add bike routes to every tile already painted */
    graphReady() { for (const [k, t] of ctx.tiles) paintBike(k, t); },
    setRoute(pts: number[] | null) { route = pts; }, setPins(p: typeof pins) { pins = p; },
    draw(calm: boolean) {
      if (!size || (frame++ & 1)) return; const P = ctx.player, T = ctx.index.tile;
      radius = calm ? 150 : 135 + Math.min(1, Math.abs(P.speed) / 12) * 55; const k = (size / 2) / radius; // px per metre
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#1a2129'; g.fillRect(0, 0, size, size);
      g.translate(size / 2, size / 2); const rotation = calm ? 0 : -P.heading; g.rotate(rotation); g.scale(k, k); g.translate(-P.pos.x, -P.pos.z);
      const cx0 = Math.floor((P.pos.x - radius) / T), cx1 = Math.floor((P.pos.x + radius) / T), cz0 = Math.floor((P.pos.z - radius) / T), cz1 = Math.floor((P.pos.z + radius) / T);
      for (let a = cx0; a <= cx1; a++) for (let b = cz0; b <= cz1; b++) { const c = tiles.get(a + '_' + b); if (c) g.drawImage(c, a * T, b * T, T, T); }
      if (route) { g.strokeStyle = '#7fd4ff'; g.lineWidth = 5 / k; g.lineJoin = 'round'; g.lineCap = 'round'; g.globalAlpha = 0.95; g.beginPath(); for (let i = 0; i + 1 < route.length; i += 2) { if (Math.abs(route[i] - P.pos.x) > radius * 3 && Math.abs(route[i + 1] - P.pos.z) > radius * 3) { g.moveTo(route[i], route[i + 1]); continue; } i ? g.lineTo(route[i], route[i + 1]) : g.moveTo(route[i], route[i + 1]); } g.stroke(); g.globalAlpha = 1; }
      for (const p of pins) { const dx = p.x - P.pos.x, dz = p.z - P.pos.z; if (dx * dx + dz * dz > radius * radius * 1.2) continue; g.beginPath(); g.arc(p.x, p.z, 5 / k, 0, 7); g.fillStyle = p.found ? '#8fe0ac' : '#f2efe8'; g.fill(); g.lineWidth = 1.5 / k; g.strokeStyle = '#10151c'; g.stroke();
        if (p.found) { g.beginPath(); g.arc(p.x, p.z, 2.5 / k, 0, 7); g.fillStyle = '#10151c'; g.fill(); }
      }
      // In reduced motion the map stays north up. Only the rider turns.
      g.setTransform(1, 0, 0, 1, size / 2, size / 2); if (calm) g.rotate(P.heading); const s = size / 172 * 9; g.beginPath(); g.moveTo(0, -s * 1.3); g.lineTo(s, s); g.lineTo(0, s * .45); g.lineTo(-s, s); g.closePath(); g.fillStyle = '#ffd166'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#10151c'; g.stroke();
      // north marker on the rim
      g.setTransform(1, 0, 0, 1, size / 2, size / 2);
      const a = rotation - Math.PI / 2, r = size / 2 - s * 1.1; g.font = `700 ${Math.round(size / 172 * 13)}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = '#10151c'; g.fillStyle = '#ff9a62'; g.strokeText('N', Math.cos(a) * r, Math.sin(a) * r); g.fillText('N', Math.cos(a) * r, Math.sin(a) * r);
    },
    dispose() { tiles.clear(); },
  };
}
