import * as THREE from 'three';
import { phone } from '../core/device';

/**
 * One 2048 px atlas holds every painted sign face: fixed generic traffic signs (plain shapes and words, no marks), a flag, and a pool of
 * street-name blades whose text is drawn on demand from the real street names in graph.cut. Rects are [u0, vBottom, u1, vTop].
 */
const S = 2048, NW = 400, NH = 80, NCOL = 5, NY0 = 768, NROWS = Math.floor((S - NY0) / NH);
export type Rect = number[];
const rect = (x: number, y: number, w: number, h: number): Rect => [x / S, 1 - (y + h) / S, (x + w) / S, 1 - y / S];
export const SPEEDS = [15, 20, 25, 30, 35, 40, 45, 50, 55, 60];
export const FIXED: Record<string, Rect> = { bedGrid: rect(400, 530, 392, 112), anniversary: rect(262, 518, 122, 238), stop: rect(0, 0, 256, 256), yield: rect(256, 0, 256, 256), grey: rect(512, 0, 64, 64), bus: rect(576, 0, 256, 256), flag: rect(832, 0, 400, 256), orange: rect(1232, 0, 64, 64), info: rect(1296, 0, 256, 256), sos: rect(1552, 0, 256, 128), bike: rect(1552, 128, 256, 128), vend: rect(1808, 0, 192, 256), chain: rect(0, 512, 256, 256) };
SPEEDS.forEach((v, i) => { FIXED['sp' + v] = rect(i * 200, 256 + 0, 192, 256); });
/** Edge colour sample for signs: a small corner of the grey cell */
export const EDGE = FIXED.grey;

export function createAtlas(aniso: number) {
  const cv = document.createElement('canvas'); const k = phone ? .5 : 1; cv.width = cv.height = S * k; const g = cv.getContext('2d')!; g.scale(k, k); // a phone: 5.6 MB of graphics memory instead of 22
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = aniso; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const FONT = "'Helvetica Neue', 'Arial Narrow', Arial, sans-serif";
  g.fillStyle = '#7d8083'; g.fillRect(512, 0, 64, 64); g.fillStyle = '#d96a0c'; g.fillRect(1232, 0, 64, 64);
  const poly = (cx: number, cy: number, r: number, n: number, rot: number) => { g.beginPath(); for (let i = 0; i < n; i++) { const a = rot + (i / n) * Math.PI * 2; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } g.closePath(); };
  // STOP: red octagon, white border and letters
  poly(128, 128, 126, 8, Math.PI / 8); g.fillStyle = '#f2f2ee'; g.fill(); poly(128, 128, 116, 8, Math.PI / 8); g.fillStyle = '#b5121b'; g.fill();
  g.fillStyle = '#f4f4f0'; g.font = `bold 78px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('STOP', 128, 132);
  // YIELD: downward triangle, white with red border
  g.beginPath(); g.moveTo(262, 24); g.lineTo(506, 24); g.lineTo(384, 238); g.closePath(); g.fillStyle = '#f2f2ee'; g.fill();
  g.beginPath(); g.moveTo(284, 38); g.lineTo(484, 38); g.lineTo(384, 212); g.closePath(); g.fillStyle = '#b5121b'; g.fill();
  g.beginPath(); g.moveTo(308, 52); g.lineTo(460, 52); g.lineTo(384, 184); g.closePath(); g.fillStyle = '#f2f2ee'; g.fill();
  g.fillStyle = '#b5121b'; g.font = `bold 30px ${FONT}`; g.fillText('YIELD', 384, 82);
  // speed limit: white plate, black border and numerals
  SPEEDS.forEach((v, i) => { const x = i * 200, y = 256; g.fillStyle = '#f3f3ef'; g.beginPath(); g.roundRect(x, y, 192, 256, 14); g.fill(); g.strokeStyle = '#101010'; g.lineWidth = 7; g.beginPath(); g.roundRect(x + 8, y + 8, 176, 240, 9); g.stroke(); g.fillStyle = '#101010'; g.font = `bold 40px ${FONT}`; g.fillText('SPEED', x + 96, y + 52); g.fillText('LIMIT', x + 96, y + 92); g.font = `bold 128px ${FONT}`; g.fillText(String(v), x + 96, y + 175); });
  // bus stop: dark blue plate with a pictogram-free label
  g.fillStyle = '#12457a'; g.fillRect(576, 0, 256, 256); g.fillStyle = '#f2f2ee'; g.fillRect(592, 16, 224, 224); g.fillStyle = '#12457a'; g.fillRect(600, 24, 208, 208); g.fillStyle = '#f2f2ee'; g.font = `bold 52px ${FONT}`; g.fillText('BUS', 704, 92); g.fillText('STOP', 704, 156); g.fillRect(630, 190, 148, 8);
  // US flag: 13 stripes, blue canton with a grid of small stars
  for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#f1f1ec' : '#b3202e'; g.fillRect(832, (i * 256) / 13, 400, 256 / 13 + 1); }
  g.fillStyle = '#1f2f6b'; g.fillRect(832, 0, 160, 138); g.fillStyle = '#f1f1ec'; for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) { g.beginPath(); g.arc(832 + (r % 2 ? 26 : 13) + c * 26, 11 + r * 15, 3, 0, 7); g.fill(); }
  // info board: brown with white word
  g.fillStyle = '#5a3a22'; g.fillRect(1296, 0, 256, 256); g.strokeStyle = '#efe6d2'; g.lineWidth = 6; g.strokeRect(1306, 10, 236, 236); g.fillStyle = '#efe6d2'; g.font = `bold 58px ${FONT}`; g.fillText('INFO', 1424, 130);
  // blue emergency phone plate
  g.fillStyle = '#0b4fb3'; g.fillRect(1552, 0, 256, 128); g.fillStyle = '#f4f4f0'; g.font = `bold 38px ${FONT}`; g.fillText('EMERGENCY', 1680, 50); g.font = `bold 26px ${FONT}`; g.fillText('PRESS TO CALL', 1680, 92);
  // bike route: green with white lettering
  g.fillStyle = '#0f6a3b'; g.fillRect(1552, 128, 256, 128); g.fillStyle = '#f4f4f0'; g.font = `bold 44px ${FONT}`; g.fillText('BIKE', 1680, 170); g.fillText('ROUTE', 1680, 220);
  // vending front: pale lit panel with stripes, no product marks
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#cfe6f2'); gr.addColorStop(1, '#8fb8cf'); g.fillStyle = gr; g.fillRect(1808, 0, 192, 256); g.fillStyle = '#2d4b5e'; for (let r = 0; r < 4; r++) g.fillRect(1820, 22 + r * 44, 168, 30); g.fillStyle = '#17242c'; g.fillRect(1950, 200, 40, 50);
  // 2026 Green Street banners, plain numerals and stripes.
  g.fillStyle = '#182e59'; g.fillRect(258, 514, 130, 252);
  g.fillStyle = '#fff4de'; g.font = 'bold 60px ' + FONT; g.fillText('250', 323, 604);
  for (let i = 0; i < 5; i++) {
    g.fillStyle = i % 2 ? '#eee9dc' : '#bc3b40'; g.fillRect(259, 678 + i * 14, 128, 14);
  }
  // Seven by two open squares in the iron surrounds. Leave the gaps transparent.
  g.fillStyle = '#1a1d20';
  for (let i=0;i<=7;i++) g.fillRect(397+i*56,530,6,112);
  for (let i=0;i<=2;i++) g.fillRect(400,527+i*56,392,6);
  // chain-link: transparent cell with diamond wire, drawn thick enough to survive mipmapping
  g.save(); g.beginPath(); g.rect(0, 512, 256, 256); g.clip(); g.strokeStyle = '#8d9396'; g.lineWidth = 3.2; g.beginPath(); for (let i = -20; i <= 20; i++) { g.moveTo(0, 512 + i * 12.8); g.lineTo(256, 512 + i * 12.8 + 256); g.moveTo(0, 512 + i * 12.8 + 256); g.lineTo(256, 512 + i * 12.8); } g.stroke(); g.restore();
  tex.needsUpdate = true;
  // ---- street-name blades
  const cells = new Map<string, { i: number; n: number }>(), free: number[] = []; for (let i = NCOL * NROWS - 1; i >= 0; i--) free.push(i);
  let dirty = false, lastUp = 0;
  const ABBR: [RegExp, string][] = [[/^(North|South|East|West) /, ''], [/ Street$/, ' St'], [/ Avenue$/, ' Ave'], [/ Road$/, ' Rd'], [/ Drive$/, ' Dr'], [/ Boulevard$/, ' Blvd'], [/ Court$/, ' Ct'], [/ Lane$/, ' Ln'], [/ Place$/, ' Pl'], [/ Parkway$/, ' Pkwy'], [/ Circle$/, ' Cir'], [/ Terrace$/, ' Ter']];
  const draw = (i: number, name: string) => {
    const x = (i % NCOL) * NW, y = NY0 + Math.floor(i / NCOL) * NH, pre = /^(North|South|East|West) /.exec(name)?.[1]?.[0] ?? '';
    let t = name; for (const [a, b] of ABBR) t = t.replace(a, b); t = ((pre ? pre + ' ' : '') + t).toUpperCase();
    g.fillStyle = '#0d6b3c'; g.fillRect(x, y, NW, NH); g.strokeStyle = '#f2f2ec'; g.lineWidth = 3; g.strokeRect(x + 3, y + 3, NW - 6, NH - 6);
    g.save(); g.beginPath(); g.rect(x, y, NW, NH); g.clip(); g.translate(x + NW / 2, y + NH / 2 + 2); g.font = `bold 52px ${FONT}`; const w = g.measureText(t).width, k = Math.min(1, (NW - 26) / w); g.scale(k, 1); g.fillStyle = '#f6f6f0'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 0, 0); g.restore();
  };
  return {
    tex,
    /** atlas rect for a street name; reference counted so tiles can release it. null when the pool is full */
    name(n: string): Rect | null {
      let c = cells.get(n); if (!c) { const i = free.pop(); if (i === undefined) return null; c = { i, n: 0 }; cells.set(n, c); draw(i, n); dirty = true; }
      c.n++; const x = (c.i % NCOL) * NW, y = NY0 + Math.floor(c.i / NCOL) * NH; return rect(x + 4, y + 4, NW - 8, NH - 8);
    },
    release(n: string) { const c = cells.get(n); if (c && --c.n <= 0) { cells.delete(n); free.push(c.i); } },
    /** upload new text at most 3 times a second */
    flush(now: number) { if (dirty && now - lastUp > .33) { tex.needsUpdate = true; dirty = false; lastUp = now; } },
    get used() { return cells.size; },
  };
}
export type Atlas = ReturnType<typeof createAtlas>;
