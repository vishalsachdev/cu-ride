// Shared by robot.mjs and perf.mjs: regions, start picking from the street graph, coverage map in shots/coverage.json, hard-timeout helpers.
import { gunzipSync } from 'node:zlib'; import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
export const CELL = 64;
/** Regions chosen so the runs together cover campus, both downtowns, neighbourhoods, parks and the map edges. Coordinates from docs/landmarks.json and public/data/places.json. */
export const REGIONS = [
  { id: 'campus-quad', kind: 'campus', x: 101, z: 256, r: 350, modes: ['campus', 'street', 'lanes', 'wild'] },
  { id: 'campus-engineering', kind: 'campus', x: 131, z: -230, r: 350, modes: ['campus', 'street', 'wild'] },
  { id: 'campus-south', kind: 'campus', x: 150, z: 700, r: 400, modes: ['campus', 'street', 'lanes'] },
  { id: 'campus-krannert', kind: 'campus', x: 520, z: 250, r: 350, modes: ['campus', 'street', 'wild'] },
  { id: 'arboretum-farms', kind: 'park', x: 700, z: 1900, r: 600, modes: ['street', 'wild'] },
  { id: 'downtown-champaign', kind: 'downtown', x: -1092, z: -500, r: 400, modes: ['street', 'lanes', 'wild', 'alley'] },
  { id: 'downtown-urbana', kind: 'downtown', x: 1850, z: -150, r: 400, modes: ['street', 'lanes', 'wild', 'alley'] },
  { id: 'west-champaign-neighbourhood', kind: 'neighbourhood', x: -1900, z: 1000, r: 500, modes: ['street', 'wild', 'alley'] },
  { id: 'near-campus-neighbourhood', kind: 'neighbourhood', x: -600, z: 300, r: 450, modes: ['street', 'lanes', 'wild', 'alley'] },
  { id: 'east-urbana-neighbourhood', kind: 'neighbourhood', x: 2400, z: 700, r: 500, modes: ['street', 'wild', 'alley'] },
  { id: 'north-champaign-neighbourhood', kind: 'neighbourhood', x: -800, z: -1500, r: 500, modes: ['street', 'lanes', 'wild'] },
  { id: 'park-crystal-lake', kind: 'park', x: 1500, z: -1300, r: 450, modes: ['street', 'wild', 'campus'] },
  { id: 'park-hessel', kind: 'park', x: -1885, z: 1128, r: 300, modes: ['street', 'wild'] },
  { id: 'park-meadowbrook', kind: 'park', x: 2033, z: 3303, r: 500, modes: ['street', 'wild', 'campus'] },
  { id: 'park-westside', kind: 'park', x: -1712, z: -822, r: 300, modes: ['street', 'wild'] },
  { id: 'edge-parkland-west', kind: 'edge', x: -5198, z: -1974, r: 500, modes: ['street', 'wild'] },
  { id: 'edge-northwest', kind: 'edge', x: -5000, z: -3300, r: 500, modes: ['street', 'wild'] },
  { id: 'edge-east', kind: 'edge', x: 3700, z: -300, r: 500, modes: ['street', 'wild'] },
  { id: 'edge-southeast', kind: 'edge', x: 3600, z: 3300, r: 500, modes: ['street', 'wild'] },
  { id: 'edge-southwest', kind: 'edge', x: -5000, z: 3300, r: 500, modes: ['street', 'wild'] },
];
export function loadGraph() { const b = gunzipSync(readFileSync('public/data/graph.cut')), n = b.readUInt32LE(0); return JSON.parse(b.subarray(4, 4 + n).toString()).m; }
export const COV = 'shots/coverage.json';
export function loadCov() { try { return JSON.parse(readFileSync(COV, 'utf8')); } catch { return { cell: CELL, runs: 0, cells: {} }; } }
export function mergeCov(cov, cells, label) { cov.runs++; for (const [k, v] of Object.entries(cells)) { const c = (cov.cells[k] ??= { s: 0, by: [] }); c.s += v; if (label && !c.by.includes(label)) c.by.push(label); } return cov; }
/** Per-region share of the graph cells that some run has visited. */
export function coverageReport(g, cov) {
  const gc = new Set(); for (const e of g.edges) if (/^(residential|tertiary|secondary|unclassified|cycleway|path|pedestrian|footway|service)$/.test(e.h)) for (let i = 0; i < e.p.length; i += 2) gc.add(Math.floor(e.p[i] / CELL) + '_' + Math.floor(e.p[i + 1] / CELL));
  const out = {}; for (const r of REGIONS) { let tot = 0, hit = 0; for (const k of gc) { const [a, b] = k.split('_').map(Number), x = (a + 0.5) * CELL, z = (b + 0.5) * CELL; if (Math.hypot(x - r.x, z - r.z) <= r.r) { tot++; if (cov.cells[k]) hit++; } } out[r.id] = { cells: tot, visited: hit, pct: tot ? Math.round((100 * hit) / tot) : 0 }; }
  let all = 0, hit = 0; for (const k of gc) { all++; if (cov.cells[k]) hit++; } out.ALL = { cells: all, visited: hit, pct: Math.round((100 * hit) / all) }; return out;
}
/** Least-covered region first (ties by order), rotated by `skip`. */
export function pickRegions(g, cov, n, skip = 0) { const rep = coverageReport(g, cov); return REGIONS.map((r, i) => ({ r, s: rep[r.id].pct + i * 0.01 })).sort((a, b) => a.s - b.s).map((q) => q.r).slice(skip, skip + n); }
/** A start node: inside the region, least visited cell, deterministic by seed; falls back to the region centre. */
export function pickStart(g, cov, reg, seed = 1) {
  const c = []; for (let i = 0; i < g.nodes.length; i++) { const [x, z] = g.nodes[i]; if (Math.hypot(x - reg.x, z - reg.z) <= reg.r) c.push([x, z]); }
  if (!c.length) return [reg.x, reg.z]; let best = null, bs = 1e9; for (let k = 0; k < 60; k++) { const q = c[(Math.abs(Math.sin(seed * 977 + k * 131)) * 1e6 | 0) % c.length], s = cov.cells[Math.floor(q[0] / CELL) + '_' + Math.floor(q[1] / CELL)]?.s ?? 0; if (s < bs) { bs = s; best = q; } } return best;
}
export const timeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + label)), ms))]);
export const safe = (p, ms, label, dflt) => timeout(p, ms, label).catch((e) => (dflt === undefined ? { error: String(e.message) } : dflt));
/** SVG map of coverage: visited cells green, graph cells grey. */
export function writeSvg(g, cov, file) {
  const x0 = -5400, z0 = -3600, W = 9500, H = 8500, s = 0.12, R = (v) => Math.round(v);
  let o = `<svg xmlns="http://www.w3.org/2000/svg" width="${R(W * s)}" height="${R(H * s)}" viewBox="${x0} ${z0} ${W} ${H}"><rect x="${x0}" y="${z0}" width="${W}" height="${H}" fill="#111"/>`;
  const gc = new Set(); for (const e of g.edges) if (/^(residential|tertiary|secondary|unclassified|cycleway|path|pedestrian|footway|service)$/.test(e.h)) for (let i = 0; i < e.p.length; i += 2) gc.add(Math.floor(e.p[i] / CELL) + '_' + Math.floor(e.p[i + 1] / CELL));
  for (const k of gc) { const [a, b] = k.split('_').map(Number); o += `<rect x="${a * CELL}" y="${b * CELL}" width="${CELL}" height="${CELL}" fill="${cov.cells[k] ? '#3fbf5f' : '#444'}"/>`; }
  for (const r of REGIONS) o += `<circle cx="${r.x}" cy="${r.z}" r="${r.r}" fill="none" stroke="#fc0" stroke-width="12"/><text x="${r.x - r.r}" y="${r.z - r.r - 20}" font-size="110" fill="#fc0">${r.id}</text>`;
  writeFileSync(file, o + '</svg>');
}
export { mkdirSync, existsSync };
