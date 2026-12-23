import type { FrontBuilding, FrontStyle } from '../workers/shop_fronts';
/** Ground heights for the buildings worker: a grid over one tile plus a margin, sampled from the same height source the app draws (ctx.heights.at, bridge patches included). */
export const GRID = { o: -8, step: 2, n: 133 };
/** Heights relative to `base`, row-major z then x, covering tile-local x,z from -8 to 256 + 8 m in 2 m steps. */
export function groundGrid(at: (x: number, z: number) => number, ox: number, oz: number, base: number): Float32Array {
  const g = new Float32Array(GRID.n * GRID.n);
  for (let j = 0; j < GRID.n; j++) for (let i = 0; i < GRID.n; i++) g[j * GRID.n + i] = at(ox + GRID.o + i * GRID.step, oz + GRID.o + j * GRID.step) - base;
  return g;
}
/** Ground sign atlas: business names as plain lettering in one neutral typeface, white on transparent. One canvas, slots handed out per name, freed when no loaded tile uses them. */
export const SIGN = { cols: 4, rows: 42, w: 512, h: 48 };
export class SignAtlas {
  readonly canvas = new OffscreenCanvas(SIGN.cols * SIGN.w, SIGN.rows * SIGN.h);
  private g = this.canvas.getContext('2d')!;
  private slot = new Map<string, number>(); private use: (Set<string> | null)[] = Array(SIGN.cols * SIGN.rows).fill(null);
  dirty = false; private frac: number[] = [];
  /** Slot of `name` for tile `tile`, plus the share of the strip width the lettering fills as a fraction (slot = floor, share = rest), or -1 when the atlas is full. */
  get(name: string, tile: string): number {
    let s = this.slot.get(name);
    if (s === undefined) {
      s = this.use.findIndex((u) => !u || u.size === 0); if (s < 0) return -1;
      this.slot.set(name, s); this.use[s] = new Set(); this.draw(s, name);
    }
    this.use[s]!.add(tile); return s + Math.min(.99, this.frac[s] ?? .5);
  }
  free(tile: string) { for (const [n, s] of this.slot) { const u = this.use[s]!; u.delete(tile); if (!u.size) { this.slot.delete(n); this.use[s] = null; } } }
  private draw(s: number, name: string) {
    const g = this.g, x = (s % SIGN.cols) * SIGN.w, y = Math.floor(s / SIGN.cols) * SIGN.h, t = name.toUpperCase().replace(/\s+/g, ' ').trim().slice(0, 40);
    g.save(); g.beginPath(); g.rect(x, y, SIGN.w, SIGN.h); g.clip(); g.clearRect(x, y, SIGN.w, SIGN.h);
    let px = 40; const face = (p: number) => `600 ${p}px "Source Sans 3","Source Sans Pro","Helvetica Neue",Arial,sans-serif`;
    g.font = face(px); (g as any).letterSpacing = '2px'; let w = g.measureText(t).width; if (w > SIGN.w - 24) { px = Math.max(16, Math.floor((px * (SIGN.w - 24)) / w)); g.font = face(px); w = g.measureText(t).width; }
    this.frac[s] = w / SIGN.w; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(t, x + (SIGN.w - w) / 2, y + SIGN.h / 2 + 1); g.restore(); this.dirty = true;
  }
}

/** Every text the fronts really write: the name itself only where no shorter form replaces it. */
export const frontTexts = (j: { units: { n?: string; f?: FrontStyle }[]; buildings: FrontBuilding[] }) => [...new Set([...j.units.flatMap(({ n, f }) => [f?.sg?.t === 'none' ? undefined : f?.sg?.T ?? n, f?.vi ? n : undefined, f?.bl ? f.bl.T ?? n : undefined, f?.mq ? f.mq.T ?? n : undefined]), ...j.buildings.flatMap((b) => (b.tx ?? []).map((t) => t.T))].filter((t): t is string => !!t?.trim()))];
/** Second sign atlas for the fronts of the cited streets (public/data/fronts.json): every text of the table, drawn once at the start, one channel. Plain system letters, no brand typefaces.
 * A text may start with "c|" condensed, "s|" serif, "h|" heavy; "/" starts a new line. */
export const FRONT_ATLAS = 2048;
export function frontSigns(texts: string[], maxH = FRONT_ATLAS * 2, scale = 1): { data: Uint8Array; size: [number, number]; rect: Record<string, [number, number, number, number, number, number]> } {
  const W = FRONT_ATLAS, HM = maxH, cv = new OffscreenCanvas(W, HM), g = cv.getContext('2d', { willReadFrequently: true })!, put: Record<string, [number, number, number, number, number]> = {}, rect: Record<string, [number, number, number, number, number, number]> = {}; let x = 2, y = 2, row = 0;
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  const face = (t: string, px: number) => (t === 'c' ? `700 ${px}px "Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif` : t === 's' ? `700 ${px}px Georgia,"Times New Roman",serif` : t === 'h' ? `800 ${px}px "Helvetica Neue",Arial,sans-serif` : `600 ${px}px "Source Sans 3","Source Sans Pro","Helvetica Neue",Arial,sans-serif`);
  for (const t of [...new Set(texts)].map((t) => ({ t, n: t.split('/').length })).sort((a, b) => b.n - a.n || b.t.length - a.t.length)) {
    const m = /^([csh])\|/.exec(t.t), lines = (m ? t.t.slice(2) : t.t).split('/'), k = m?.[1] ?? ''; let px = Math.round((t.n > 1 ? 42 : 48) * scale); g.font = face(k, px); let w = Math.max(...lines.map((q) => g.measureText(q).width)); if (w > 900) { px = Math.floor(px * 900 / w); g.font = face(k, px); w = Math.max(...lines.map((q) => g.measureText(q).width)); }
    const cap = g.measureText('H').actualBoundingBoxAscent, lh = cap * 1.42, pad = Math.ceil(cap * .34), h = Math.ceil(cap + lh * (lines.length - 1) + pad * 2), ww = Math.ceil(w + pad * 2); if (x + ww + 2 > W) { x = 2; y += row + 4; row = 0; } if (y + h > HM) { if (scale > .55) return frontSigns(texts, maxH, scale - .08); console.warn('[buildings] front sign atlas is full at', t.t); continue; } // too many names: all of them a little smaller, never one left out
    lines.forEach((q, i) => g.fillText(q, x + (ww - g.measureText(q).width) / 2, y + pad + cap + i * lh)); put[t.t] = [x, y, ww, h, cap / h]; x += ww + 4; row = Math.max(row, h);
  }
  const H = Math.min(HM, Math.ceil((y + row + 4) / 256) * 256); for (const k in put) { const [px, py, ww, h, c] = put[k]; rect[k] = [px / W, 1 - (py + h) / H, (px + ww) / W, 1 - py / H, ww / h, c]; } // only the height in use goes to the graphics card
  const im = g.getImageData(0, 0, W, H).data, data = new Uint8Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) data[(H - 1 - j) * W + i] = im[(j * W + i) * 4 + 3]; return { data, size: [W, H], rect };
}
