import * as THREE from 'three';
import { loadBitmap } from './deadline';
import { PHONE_TEX } from './phone_assets';
const base = new URL('tex/', document.baseURI).href;
const bmp = async (u: string, s: number) => loadBitmap(base + u, { resizeWidth: s, resizeHeight: s, colorSpaceConversion: 'none' });
/** Builds colour / normal / AO-rough-metal texture arrays from public/tex/<slot>_{c,n,a}.webp, one layer per slot. */
export async function materialArrays(slots: string[], size: number, aniso: number) {
  // Normal sources are 512 px. Avoid expanding them to four times
  // their pixels in the ground and building arrays on High and Ultra.
  const mk = async (sfx: string, srgb: boolean, size: number) => {
    size = Math.min(size, PHONE_TEX?.[sfx] ?? size); // phone: 512 colour, 256 normal and AO/roughness (the smaller files are tex/p/)
    const c = new OffscreenCanvas(size, size), g = c.getContext('2d', { willReadFrequently: true })!, d = new Uint8Array(size * size * 4 * slots.length), im = await Promise.all(slots.map((s) => bmp(`${s}_${sfx}.webp`, size)));
    im.forEach((b, i) => { g.drawImage(b, 0, 0); d.set(g.getImageData(0, 0, size, size).data, i * size * size * 4); b.close(); });
    const t = new THREE.DataArrayTexture(d, size, size, slots.length); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  const [c, n, a] = await Promise.all([mk('c', true, size), mk('n', false, Math.min(size, 512)), mk('a', false, size)]); return { c, n, a };
}
/** Cheap tileable value-noise GLSL shared by the shaders. */
export const NOISE = /* glsl */ `
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return vn(p)*.5+vn(p*2.03+7.1)*.27+vn(p*4.1+3.7)*.15+vn(p*8.3+1.3)*.08;}`;
/**
 * Baked noise for the ground and grass shaders: one 512 px RGBA texture of four independent tileable fbm fields (cells of 1, 2 and 4 per unit),
 * mipmapped so fine detail fades by itself at distance. One fetch replaces about four hash-noise octaves. 64 units across.
 * GLSL: nz(p) with p in "units": nz(w*.05) is a field with 20 m features; r,g,b,a are different fields at the same scale.
 */
const NZ = 512, NZU = 64;
let nzTex: THREE.DataTexture | null = null;
export function noiseTexture(): THREE.DataTexture {
  if (nzTex) return nzTex;
  const d = new Uint8Array(NZ * NZ * 4), per = [NZU, NZU * 2, NZU * 4], wt = [.57, .29, .14];
  const hs = (x: number, y: number, k: number) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(k, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (let ch = 0; ch < 4; ch++) for (let y = 0; y < NZ; y++) for (let x = 0; x < NZ; x++) {
    let v = 0;
    for (let o = 0; o < 3; o++) {
      const n = per[o], u = x / NZ * n, w = y / NZ * n, i = Math.floor(u), j = Math.floor(w); let fx = u - i, fy = w - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const i1 = (i + 1) % n, j1 = (j + 1) % n, k = ch * 7 + o, a = hs(i, j, k), b = hs(i1, j, k), c = hs(i, j1, k), e = hs(i1, j1, k);
      v += wt[o] * (a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy);
    }
    d[(y * NZ + x) * 4 + ch] = Math.max(0, Math.min(255, ((v - .5) * 1.5 + .5) * 255 + .5)) | 0; // stretch the contrast: a sum of octaves hugs .5
  }
  const t = new THREE.DataTexture(d, NZ, NZ, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return (nzTex = t);
}
/** Uniform to put into a material's shader uniforms next to NOISE_TEX. */
export const noiseUniform = () => ({ tNz: { value: noiseTexture() } });
export const NOISE_TEX = /* glsl */ `uniform sampler2D tNz;vec4 nz(vec2 p){return texture(tNz,p*${(1 / NZU).toFixed(6)});}`;
/**
 * Lawn detail, 512 px repeating every 2 m: thousands of short blade strokes seen from above. Drawn once at start with Canvas 2D.
 * r blade brightness (.5 average), g yellowness, b depth (dark between blades), a clover leaf clusters.
 */
let lwTex: THREE.DataTexture | null = null;
export function lawnTexture(): THREE.DataTexture {
  if (lwTex) return lwTex;
  const S = 512, rnd = (() => { let a = 12345; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const a = new OffscreenCanvas(S, S), g = a.getContext('2d')!, b = new OffscreenCanvas(S, S), h = b.getContext('2d')!;
  g.fillStyle = 'rgb(118,110,40)'; g.fillRect(0, 0, S, S); h.fillStyle = '#000'; h.fillRect(0, 0, S, S); g.lineCap = 'round';
  // blade strokes: 2 to 5 mm wide, 2 to 6 cm long, any direction; wrapped so the texture tiles
  for (let i = 0; i < 16000; i++) {
    const x = rnd() * S, y = rnd() * S, an = rnd() * 6.2832, l = 5 + rnd() * 16, w = .9 + rnd() * 1.1, br = 70 + rnd() * 120, yl = rnd() * 255, dp = 40 + rnd() * 140, dx = Math.cos(an) * l, dy = Math.sin(an) * l;
    g.strokeStyle = `rgb(${br | 0},${yl | 0},${dp | 0})`; g.lineWidth = w;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { if (x + ox + dx < -30 || x + ox > S + 30 || y + oy + dy < -30 || y + oy > S + 30) continue; g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + dx * .5 + dy * .2, y + oy + dy * .5 - dx * .2, x + ox + dx, y + oy + dy); g.stroke(); }
  }
  // clover: clusters of three round leaves, 1.5 to 2.5 cm
  h.fillStyle = '#fff';
  for (let i = 0; i < 1100; i++) {
    const x = rnd() * S, y = rnd() * S, r = 2.2 + rnd() * 2, an = rnd() * 6.2832;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { if (x + ox < -10 || x + ox > S + 10 || y + oy < -10 || y + oy > S + 10) continue; for (let k = 0; k < 3; k++) { const aa = an + k * 2.094; h.beginPath(); h.arc(x + ox + Math.cos(aa) * r * .9, y + oy + Math.sin(aa) * r * .9, r * .75, 0, 6.2832); h.fill(); } }
  }
  const da = g.getImageData(0, 0, S, S).data, db = h.getImageData(0, 0, S, S).data, d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { d[i * 4] = da[i * 4]; d[i * 4 + 1] = da[i * 4 + 1]; d[i * 4 + 2] = da[i * 4 + 2]; d[i * 4 + 3] = db[i * 4]; }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return (lwTex = t);
}
export const lawnUniform = () => ({ tLw: { value: lawnTexture() } });

/** Grass tuft card for the 3D lawn: a few curved blades with a pointed tip. r = blade shade, a = blade shape. 128 x 64. */
let tfTex: THREE.DataTexture | null = null;
export function tuftTexture(): THREE.DataTexture {
  if (tfTex) return tfTex;
  const W = 128, H = 64, c = new OffscreenCanvas(W, H), g = c.getContext('2d')!;
  let a = 777; const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  g.clearRect(0, 0, W, H);
  const NB = 11;
  for (let i = 0; i < NB; i++) {
    const bx = (i + .15 + rnd() * .7) / NB * W, len = H * (.62 + rnd() * .38), lean = (rnd() - .5) * W * .34, wd = 3.4 + rnd() * 2.2, sh = 150 + rnd() * 105;
    g.fillStyle = `rgb(${sh | 0},${sh | 0},${sh | 0})`; g.beginPath(); g.moveTo(bx - wd / 2, H);
    g.quadraticCurveTo(bx - wd * .35 + lean * .15, H - len * .55, bx + lean, H - len); g.quadraticCurveTo(bx + wd * .35 + lean * .15, H - len * .55, bx + wd / 2, H); g.closePath(); g.fill();
  }
  // fill the clear texels with the blade colour (not black) so filtering and mipmaps do not darken the edges; rows flipped so v = 0 is the root
  const im = g.getImageData(0, 0, W, H).data, d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((H - 1 - y) * W + x) * 4, o = (y * W + x) * 4, al = im[i + 3]; d[o] = d[o + 1] = d[o + 2] = al > 0 ? im[i] : 215; d[o + 3] = al; }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.generateMipmaps = true; t.needsUpdate = true;
  return (tfTex = t);
}

/**
 * Early-October lawn colour (linear), shared by the ground shader and the 3D tufts so they blend. Needs NOISE and NOISE_TEX.
 *  cloverMask / dryMask: patches of 8 to 40 m. grassTone: deep green to olive to straw, changing slowly over 20 to 50 m.
 *  lawn(w): the colour a mown lawn has at w, mowing bands included (roughly 8 m wide bands, direction per 160 m block).
 */
export const GRASS_TONE = /* glsl */ `
float cloverMask(vec2 w){return smoothstep(.6,.8,nz(w*.07+4.1).g);}
float dryMask(vec2 w){return clamp(smoothstep(.56,.84,nz(w*.016+9.).b)*.75+smoothstep(.74,.92,nz(w*.043+2.).a)*.45,0.,1.);}
vec3 grassTone(vec2 w){
  vec4 a=nz(w*.021),b=nz(w*.19+.37),c0=nz(w*.011+2.);
  vec3 c1=vec3(.048,.074,.02),c2=vec3(.085,.112,.026),ol=vec3(.125,.12,.034),st=vec3(.2,.165,.062);
  vec3 g=mix(c1,c2,smoothstep(.28,.72,a.r));
  g=mix(g,ol,smoothstep(.45,.8,c0.g)*.6);
  g=mix(g,st,dryMask(w)*.62);
  return g*(.9+.2*b.b);
}
vec3 lawn(vec2 w){
  float ang=h21(floor(w/160.))*3.14159;vec2 sd=vec2(cos(ang),sin(ang));float st=smoothstep(.35,.65,abs(fract(dot(w,sd)/3.4)-.5)*2.);
  return grassTone(w)*vec3(1.18,1.2,1.05)*(.95+.1*st);
}`;
