// node --experimental-strip-types tools/place_test.mjs   (tests src/core/place.ts against public/data)
import fs from 'node:fs'; import zlib from 'node:zlib';
import { bindPlace, safePlace, whyNot } from '../src/core/place.ts';
const cut = (f) => { let b = fs.readFileSync(f); if (b[0] === 0x1f && b[1] === 0x8b) b = zlib.gunzipSync(b); const n = b.readUInt32LE(0); return JSON.parse(b.subarray(4, 4 + n).toString()).m; };
const g = cut('public/data/graph.cut'), cache = new Map(), T = 256;
const meta = (tx, tz) => { const k = tx + '_' + tz; if (!cache.has(k)) { const f = `public/data/t/${k}.cut`; cache.set(k, fs.existsSync(f) ? cut(f) : null); } return cache.get(k); };
bindPlace({ graph: () => g, tile: T, tileMeta: meta });
const deg = (h) => ((h * 180 / Math.PI) % 360 + 360) % 360;
const pts = [[-1225, -1040], [-420, -66], [-300, -66], [-1060, -66], [-14, -42], [100, 130]];
let bad = 0;
for (const [x, z] of pts) { const p = safePlace(x, z); const w = whyNot(p.x, p.z); if (!p.ok || w) bad++; console.log(`(${x},${z}) -> (${p.x.toFixed(1)},${p.z.toFixed(1)}) moved ${p.moved.toFixed(1)} m, ${p.kind} ${p.name ?? '-'} heading ${deg(p.heading).toFixed(0)} ok=${p.ok} unchecked=${p.unchecked} why=${w || '-'}`); }
// every discovery
const dc = JSON.parse(fs.readFileSync('public/data/discover.json')); let dbad = 0; for (const d of dc) { const p = safePlace(d.x, d.z), w = whyNot(p.x, p.z); if (!p.ok || w || p.unchecked) { dbad++; console.log('discover FAIL', d.name, p, w); } else if (p.moved > 60) console.log('discover far', d.name, p.moved.toFixed(0), 'm'); }
console.log(`discoveries ${dc.length}, failed ${dbad}`);
// 500 random points inside the index extent
const idx = JSON.parse(fs.readFileSync('public/data/index.json')); let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
let n = 0, inside = 0, notok = 0, unchecked = 0, far = 0, maxMoved = 0; const fails = [];
while (n < 500) { const x = (idx.x0 + rnd() * (idx.x1 - idx.x0)) * T, z = (idx.z0 + rnd() * (idx.z1 - idx.z0)) * T; if (!meta(Math.floor(x / T), Math.floor(z / T))) continue; n++;
  const p = safePlace(x, z, rnd() * 6.28), w = whyNot(p.x, p.z); if (!p.ok) notok++; if (p.unchecked) unchecked++; if (w === 'building') { inside++; fails.push([x, z, p]); } if (w) fails.push([x, z, w]); if (p.moved > 100) far++; maxMoved = Math.max(maxMoved, p.moved); }
console.log(JSON.stringify({ random: n, insideFootprint: inside, anyReject: fails.length, notOk: notok, unchecked, movedOver100m: far, maxMoved: +maxMoved.toFixed(0) }));
if (fails.length) console.log(fails.slice(0, 5).map((f) => JSON.stringify(f)).join('\n'));
// ---- safe start (point 6): a chosen place puts the rider on a paved street or path, facing along it, with paved ground ahead, and towards a named place when it had to move
const PAVED = new Set([0, 1, 2, 3, 4, 5, 6, 13, 17, 18]), raw = new Map();
function sfAt(x, z) { const tx = Math.floor(x / T), tz = Math.floor(z / T), k = tx + '_' + tz; if (!raw.has(k)) { const f = `public/data/t/${k}.cut`; if (!fs.existsSync(f)) raw.set(k, null); else { let b = fs.readFileSync(f); if (b[0] === 0x1f && b[1] === 0x8b) b = zlib.gunzipSync(b); const n = b.readUInt32LE(0), h = JSON.parse(b.subarray(4, 4 + n).toString()), [, off, cnt] = h.a.sf, base = 4 + n; raw.set(k, b.subarray(base + off, base + off + cnt)); } } const s = raw.get(k); return s ? s[Math.floor(z - tz * T) * T + Math.floor(x - tx * T)] : 7; }
bindPlace({ graph: () => g, tile: T, tileMeta: meta, surface: sfAt });
const paved = (x, z) => PAVED.has(sfAt(x, z));
const judge = (rx, rz, p, named) => { const fx = Math.sin(p.heading), fz = -Math.cos(p.heading), out = []; if (!paved(p.x, p.z)) out.push('not paved'); if (![3, 6].every((d) => [0, 1.2, -1.2].some((o) => paved(p.x + fx * d - fz * o, p.z + fz * d + fx * o)))) out.push('no paved way ahead'); if (p.kind === 'service') out.push('service lane or lot'); if (named && p.moved > 8 && (fx * (rx - p.x) + fz * (rz - p.z)) / p.moved < -0.2) out.push('faces away'); return out; };
const chosen = [[-1090, -600], [1840, -150], [-1225, -1040], [-420, -66], [-1060, -66], [100, 130], [58, 104], [-5188, -2518], [700, 900], [-2000, 400]];
let cBad = 0; for (const [x, z] of chosen) { const p = safePlace(x, z), w = judge(x, z, p, true); if (w.length) { cBad++; console.log(`start (${x},${z}) -> (${p.x.toFixed(1)},${p.z.toFixed(1)}) ${p.kind} ${p.name ?? '-'}: ${w.join(', ')}`); } }
let dB = 0; const tally = {}; for (const d of dc) { const w = judge(d.x, d.z, safePlace(d.x, d.z), true); if (w.length) dB++; w.forEach((k) => (tally[k] = (tally[k] ?? 0) + 1)); } console.log("discovery reasons", JSON.stringify(tally));
let rB = 0, rN = 0; seed = 999; while (rN < 500) { const x = (idx.x0 + rnd() * (idx.x1 - idx.x0)) * T, z = (idx.z0 + rnd() * (idx.z1 - idx.z0)) * T; if (!meta(Math.floor(x / T), Math.floor(z / T))) continue; rN++; if (judge(x, z, safePlace(x, z), false).length) rB++; }
console.log(JSON.stringify({ badStartChosen: `${cBad}/${chosen.length}`, badStartDiscoveries: `${dB}/${dc.length}`, badStartRandom: `${rB}/${rN}` }));
process.exit(bad || fails.length || cBad ? 1 : 0);
