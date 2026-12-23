// Class check for every deck (bridge, viaduct, footbridge, creek crossing, rail bridge) in structures_ride.json, on the REAL drawn meshes and tile data.
//   A  joint: the drawn top surface along the axis (and a third of the width to both sides (inside the carriageway)) from 6 m before to 6 m after each deck end, vertical rays at 0.1 m on the triangles of the
//      ground meshes (no water, no kerb) and the structure meshes. Fault = a hole (no triangle within 3 m below the deck end) or a height break over 5 cm (second difference of the height over three samples 0.1 m apart: a step or a kink, but not a plain slope).
//   B  draped: road, path, kerb, paint or bike-stencil items of the baked ground that lie under a deck (plan: inside its width, 0.5 m in from both ends) and are not the road of an
//      underpass cut that belongs to this deck. Those belong to the way above, which is on the deck.
//   node tools/bridge_check.mjs [--ids=74,75 (indices in decks[])] [--near=x,z,r] [--control] [--json=file]
//   --control: the same test with an injected defect (structure triangles within 1.2 m of the deck end removed for A; the cut exemption removed for B). It must FAIL: exit 2 if it does not.
//   Exit 0 = no fault, 1 = faults found, 2 = a control did not fail.
import { open } from './lib.mjs'; import { writeFileSync, readFileSync } from 'node:fs'; import { gunzipSync } from 'node:zlib';
const arg = (k) => process.argv.find((a) => a.startsWith('--' + k + '='))?.slice(k.length + 3), flag = (k) => process.argv.includes('--' + k);
const opt = { prof: arg('profile')?.split(',').map(Number), ids: arg('ids')?.split(',').map(Number), pts: flag('pts'), near: arg('near')?.split(',').map(Number), control: flag('control'), json: arg('json') };
// ways that run UNDER a deck without being an underpass cut (a path under a motorway deck, a lane beside a creek): at-grade edges of the graph that pass through a deck footprint without being its approach (an edge that starts or ends within 1.5 m of a deck end continues the way above)
const sr = JSON.parse(readFileSync('public/data/structures_ride.json', 'utf8')), gb = (() => { let b = readFileSync('public/data/graph.cut'); if (b[0] === 0x1f) b = gunzipSync(b); return JSON.parse(b.subarray(4, 4 + b.readUInt32LE(0)).toString()).m; })();
const lower = sr.decks.map((d) => { const P = d.p, n = P.length / 3, S = [0]; for (let i = 1; i < n; i++) S.push(S[i - 1] + Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 1] - P[i * 3 - 2])); const L = S[n - 1], out = [];
  const inside = (x, z) => { for (let i = 0; i < n - 1; i++) { const ax = P[i * 3], az = P[i * 3 + 1], ex = P[i * 3 + 3] - ax, ez = P[i * 3 + 4] - az, l2 = ex * ex + ez * ez || 1e-9, u = ((x - ax) * ex + (z - az) * ez) / l2; if (u < 0 || u > 1) continue; const l = Math.sqrt(l2), s = S[i] + u * l, dd = ((x - ax - ex * u) * -ez + (z - az - ez * u) * ex) / l; if (Math.abs(dd) <= d.w / 2 && s >= .5 && s <= L - .5) return true; } return false; };
  for (const e of gb.edges) { if (['steps', 'track'].includes(e.h)) continue; const ends = [[e.p[0], e.p[1]], [e.p[e.p.length - 2], e.p[e.p.length - 1]]]; if (ends.some(([x, z]) => [[P[0], P[1]], [P[n * 3 - 3], P[n * 3 - 2]]].some(([a, b]) => Math.hypot(x - a, z - b) < 1.5))) continue;   /* the approach: continues the deck's own way */ const mx = e.p[e.p.length >> 1 & ~1], mz = e.p[(e.p.length >> 1 & ~1) + 1]; if (e.grade && (() => { for (let i = 0; i < n - 1; i++) { const ax = P[i * 3], az = P[i * 3 + 1], ex = P[i * 3 + 3] - ax, ez = P[i * 3 + 4] - az, u = Math.max(0, Math.min(1, ((mx - ax) * ex + (mz - az) * ez) / (ex * ex + ez * ez || 1e-9))); if (Math.hypot(mx - ax - ex * u, mz - az - ez * u) < 1.5) return true; } return false; })()) continue;   /* the deck's own way (a bridge edge of the graph) */ let hit = false; for (let k = 0; k + 3 < e.p.length && !hit; k += 2) { const l = Math.hypot(e.p[k + 2] - e.p[k], e.p[k + 3] - e.p[k + 1]), m = Math.max(1, Math.ceil(l)); for (let j = 0; j <= m && !hit; j++) hit = inside(e.p[k] + (e.p[k + 2] - e.p[k]) * j / m, e.p[k + 1] + (e.p[k + 3] - e.p[k + 1]) * j / m); } if (hit) out.push({ p: e.p, w: e.w }); } return out; });
opt.lower = lower;
const { browser, page, errors } = await open('x=0&z=0&raw=1&hud=0&r=1', { w: 640, h: 360, timeout: 90000 }); await page.waitForTimeout(1500);
const res = await page.evaluate(async (opt) => {
  const C = window.CU, ctx = C.ctx, H = ctx.structuresDbg2.H, D = H.data, RAW = await (await fetch(new URL('data/structures_ride.json', document.baseURI).href)).json(), cutBridge = RAW.cuts.map((c) => c.bridge), T = 256, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const layers = ctx.index.layers, low = new Set(ctx.index.low), NAMES = ['road', 'service', 'parking', 'driveway', 'cycleway', 'sidewalk', 'gravel', 'plaza', 'steps', 'track'];
  const above = new Set(NAMES.map((n) => layers[n]).filter((v) => v !== undefined)), water = layers.water;
  // ---- triangle grid (2 m cells) of the drawn top surface, per tile, cached
  const CEL = 2, grids = new Map();
  const addTri = (G, a, b, c, kind) => { const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), z0 = Math.min(a[2], b[2], c[2]), z1 = Math.max(a[2], b[2], c[2]); const t = { a, b, c, kind };
    for (let i = Math.floor(x0 / CEL); i <= Math.floor(x1 / CEL); i++) for (let j = Math.floor(z0 / CEL); j <= Math.floor(z1 / CEL); j++) { const k = i * 100000 + j; let l = G.get(k); if (!l) G.set(k, (l = [])); l.push(t); } };
  const tileGrid = (key) => { const t = ctx.tiles.get(key); if (!t) return new Map(); const ent = ctx.groundDbg?.get(key), so = ctx.structuresDbg?.get(key), sig = (ent?.objs.length ?? 0) + ':' + (so?.length ?? 0);
    let g = grids.get(key); if (g && g.t === t && g.sig === sig) return g.G; const G = new Map(); grids.set(key, { t, sig, G });
    for (const o of ent?.objs ?? []) { const geo = o.geometry; if (geo.getAttribute('aK') || !geo.index) continue; const pos = geo.getAttribute('position'), L = geo.getAttribute('aL'), ix = geo.index.array, s = o.scale.x;
      for (let i = 0; i < ix.length; i += 3) { if (L && L.getX(ix[i]) === water) continue; const q = [0, 1, 2].map((k) => [o.position.x + pos.getX(ix[i + k]) * s, o.position.y + pos.getY(ix[i + k]) * s, o.position.z + pos.getZ(ix[i + k]) * s]); addTri(G, q[0], q[1], q[2], 'g'); } }
    for (const o of so ?? []) { const geo = o.geometry; if (!geo?.index || o.isInstancedMesh) continue; const pos = geo.getAttribute('position'), ix = geo.index.array;
      for (let i = 0; i < ix.length; i += 3) { const q = [0, 1, 2].map((k) => [pos.getX(ix[i + k]), pos.getY(ix[i + k]), pos.getZ(ix[i + k])]); addTri(G, q[0], q[1], q[2], 's'); } }
    return G; };
  const near = (x, z) => { const out = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(tileGrid((Math.floor(x / T) + a) + '_' + (Math.floor(z / T) + b))); return out; };
  /** y of every triangle over (x,z) in the grids of tile (x,z) and neighbours; yMax cap */
  const rays = (x, z, yMax, skip) => { const out = []; const key = Math.floor(x / CEL) * 100000 + Math.floor(z / CEL);
    for (const G of near(x, z)) for (const t of G.get(key) ?? []) { if (skip && skip(t, x, z)) continue; const A = t.a, B = t.b, Cc = t.c, d = (B[2] - Cc[2]) * (A[0] - Cc[0]) + (Cc[0] - B[0]) * (A[2] - Cc[2]); if (Math.abs(d) < 1e-9) continue;
      const l1 = ((B[2] - Cc[2]) * (x - Cc[0]) + (Cc[0] - B[0]) * (z - Cc[2])) / d, l2 = ((Cc[2] - A[2]) * (x - Cc[0]) + (A[0] - Cc[0]) * (z - Cc[2])) / d, l3 = 1 - l1 - l2; if (l1 < -1e-3 || l2 < -1e-3 || l3 < -1e-3) continue; const y = A[1] * l1 + B[1] * l2 + Cc[1] * l3; if (y <= yMax) out.push(y); }
    return out; };
  const settle = async (x, z) => { await C.goto(x, z, 0); for (let k = 0; k < 40; k++) { let miss = false; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const t = ctx.tiles.get((Math.floor(x / T) + a) + '_' + (Math.floor(z / T) + b)); if (!t || !t.done) miss = true; } if (!miss) break; await wait(150); } await wait(700); };
  // ---- A
  const checkA = (d, e, ctl) => {
    const n = d.x.length, o0 = d.ext ? 1 : 0, i = e ? n - 1 - o0 : o0, q = e ? i - 1 : i + 1, ix = d.x[q] - d.x[i], iz = d.z[q] - d.z[i], il = Math.hypot(ix, iz) || 1, ux = ix / il, uz = iz / il;   // unit vector from the end into the deck
    const h = d.rail ? 1.3 : Math.max(.3, d.w / 3), yEnd = d.y[i], lat = d.rail ? [-1.3, 0, 1.3] : [-h, 0, h], top = yEnd + (d.rail ? .45 : .5);
    const yAt = (sIn) => { if (sIn <= 0) return yEnd; const so = e ? d.s[i] - sIn : d.s[i] + sIn; let k = 0; while (k < d.s.length - 2 && d.s[k + 1] < so) k++; const u = Math.max(0, Math.min(1, (so - d.s[k]) / ((d.s[k + 1] - d.s[k]) || 1))); return d.y[k] + (d.y[k + 1] - d.y[k]) * u; };
    const skip = ctl ? (t, x, z) => t.kind === 's' && Math.hypot(x - d.x[i], z - d.z[i]) < 1.2 : null;
    let holes = 0, breaks = 0, breaks1 = 0, worst = 0, at = 0, nHoleAt = null; const info = [];
    for (const o of lat) { let prev = NaN, prev2 = NaN;
      for (let s = -6; s <= 6.001; s += .1) { const x = d.x[i] + ux * s - uz * o, z = d.z[i] + uz * s + ux * o; const yd = yAt(s), ys = rays(x, z, yd + (top - yEnd), skip), y = ys.length ? Math.max(...ys) : NaN;
        if (!(ys.length && y > yd - 3)) { holes++; if (nHoleAt === null) nHoleAt = +s.toFixed(1); prev = prev2 = NaN; continue; }
        if (prev === prev && Math.abs(y - prev) > .05) breaks1++; if (prev2 === prev2 && Math.abs(y - 2 * prev + prev2) > .05) { const b = Math.abs(y - 2 * prev + prev2); breaks++; if (b > worst) { worst = b; at = +s.toFixed(1); } } prev2 = prev; prev = y; } }
    return { end: e ? 'end' : 'start', holes, breaks, breaks1, worst: +worst.toFixed(2), at, holeAt: nHoleAt, yEnd: +yEnd.toFixed(2), x: +d.x[i].toFixed(1), z: +d.z[i].toFixed(1) };
  };
  // ---- B
  const footprint = (d) => { const off = d.ext ? 2.3 : 0, segs = []; for (let i = 0; i < d.x.length - 1; i++) segs.push(i); return (x, z) => { for (const i of segs) { const ax = d.x[i], az = d.z[i], ex = d.x[i + 1] - ax, ez = d.z[i + 1] - az, l2 = ex * ex + ez * ez || 1e-9, u = ((x - ax) * ex + (z - az) * ez) / l2; if (u < 0 || u > 1) continue; const l = Math.sqrt(l2), s = d.s[i] + u * l, dd = ((x - (ax + ex * u)) * -ez + (z - (az + ez * u)) * ex) / l; if (Math.abs(dd) <= d.w / 2 && s >= .5 + off && s <= d.len - .5 - off) return true; } return false; }; };
  const cutOf = (d, ctl) => { const cs = ctl ? [] : D.cuts.filter((c, ci) => cutBridge[ci] === d.id), lw = ctl ? [] : opt.lower[d.idx]; return (x, z) => { for (const e of lw) for (let k = 0; k + 3 < e.p.length; k += 2) { const ax = e.p[k], az = e.p[k + 1], ex = e.p[k + 2] - ax, ez = e.p[k + 3] - az, l2 = ex * ex + ez * ez || 1e-9, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)); if (Math.hypot(x - ax - ex * u, z - az - ez * u) <= e.w / 2 + 1.2) return true; } for (const c of cs) { const m = Math.max(c.l, c.r) + (c.sl ? 10 : 1); for (let i = 0; i < c.x.length - 1; i++) { const ax = c.x[i], az = c.z[i], ex = c.x[i + 1] - ax, ez = c.z[i + 1] - az, l2 = ex * ex + ez * ez || 1e-9, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)); if (Math.hypot(x - ax - ex * u, z - az - ez * u) <= m) return true; } } return false; }; };
  const checkB = (d, ctl) => {
    const inF = footprint(d), inCut = cutOf(d, ctl), bb = [Math.min(...d.x) - d.w - 2, Math.min(...d.z) - d.w - 2, Math.max(...d.x) + d.w + 2, Math.max(...d.z) + d.w + 2], bad = (x, z) => inF(x, z) && !inCut(x, z);
    const r = { ground: 0, kerb: 0, paint: 0, stencil: 0, at: null, cls: {}, pts: [] }; const note = (x, z) => { if (!r.at) r.at = [+x.toFixed(1), +z.toFixed(1)]; if (opt.pts && r.pts.length < 400) r.pts.push([Math.round(x), Math.round(z)]); };
    for (let a = Math.floor(bb[0] / T); a <= Math.floor(bb[2] / T); a++) for (let b = Math.floor(bb[1] / T); b <= Math.floor(bb[3] / T); b++) { const t = ctx.tiles.get(a + '_' + b); if (!t) continue;
      const gp = t.gp, gi = t.gi, gl = t.gl, X = (i) => t.ox + gp[i * 3] / 100, Z = (i) => t.oz + gp[i * 3 + 2] / 100;
      for (let i = 0; i < gi.length; i += 3) { const c = gl[gi[i]]; if (!above.has(c)) continue; const x = (X(gi[i]) + X(gi[i + 1]) + X(gi[i + 2])) / 3, z = (Z(gi[i]) + Z(gi[i + 1]) + Z(gi[i + 2])) / 3; if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue; if (bad(x, z)) { r.ground++; r.cls[c] = (r.cls[c] ?? 0) + 1; note(x, z); } }
      if (t.kb) for (let i = 0; i < t.kb.length; i += 4) { const x = t.ox + (t.kb[i] + t.kb[i + 2]) / 200, z = t.oz + (t.kb[i + 1] + t.kb[i + 3]) / 200; if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue; if (bad(x, z)) { r.kerb++; note(x, z); } }
      if (t.bp && t.bi) for (let i = 0; i < t.bi.length; i += 3) { const x = t.ox + (t.bp[t.bi[i] * 3] + t.bp[t.bi[i + 1] * 3] + t.bp[t.bi[i + 2] * 3]) / 300, z = t.oz + (t.bp[t.bi[i] * 3 + 2] + t.bp[t.bi[i + 1] * 3 + 2] + t.bp[t.bi[i + 2] * 3 + 2]) / 300; if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue; if (bad(x, z)) { r.paint++; note(x, z); } }
      for (const s of t.meta.sy ?? []) { const x = t.ox + s[0], z = t.oz + s[1]; if (bad(x, z)) { r.stencil++; note(x, z); } } }
    return r; };
  if (opt.prof) { const d = D.decks[opt.prof[0]], e = opt.prof[1], o0 = d.ext ? 1 : 0, i = e ? d.x.length - 1 - o0 : o0, q = e ? i - 1 : i + 1, ix = d.x[q] - d.x[i], iz = d.z[q] - d.z[i], il = Math.hypot(ix, iz), ux = ix / il, uz = iz / il, rows = [];
    await settle(d.x[i], d.z[i]); for (let s = -8; s <= 8.001; s += +(opt.prof[2] ?? 1)) { const lo = opt.prof[3] ?? 0, x = d.x[i] + ux * s - uz * lo, z = d.z[i] + uz * s + ux * lo, k = Math.floor(x / CEL) * 100000 + Math.floor(z / CEL), hs = [];
      for (const G of near(x, z)) for (const t of G.get(k) ?? []) { const A = t.a, B = t.b, Cc = t.c, dd = (B[2] - Cc[2]) * (A[0] - Cc[0]) + (Cc[0] - B[0]) * (A[2] - Cc[2]); if (Math.abs(dd) < 1e-9) continue; const l1 = ((B[2] - Cc[2]) * (x - Cc[0]) + (Cc[0] - B[0]) * (z - Cc[2])) / dd, l2 = ((Cc[2] - A[2]) * (x - Cc[0]) + (A[0] - Cc[0]) * (z - Cc[2])) / dd, l3 = 1 - l1 - l2; if (l1 < -1e-3 || l2 < -1e-3 || l3 < -1e-3) continue; hs.push(t.kind + (A[1] * l1 + B[1] * l2 + Cc[1] * l3).toFixed(2)); }
      rows.push(`s${s.toFixed(1)} grd${ctx.groundAt(x, z).toFixed(2)} ${hs.sort().join(' ')}`); }
    return { deck: { hw: d.hw, w: d.w, y: d.y[i], x: d.x[i], z: d.z[i] }, rows }; }
  const out = { decks: [], total: D.decks.length, cuts: D.cuts.length }, sel = D.decks.filter((d, di) => (d.idx = di, !opt.ids || opt.ids.includes(di)) && (!opt.near || Math.hypot((d.x[0] + d.x[d.x.length - 1]) / 2 - opt.near[0], (d.z[0] + d.z[d.z.length - 1]) / 2 - opt.near[1]) < opt.near[2]));
  for (const d of sel) { const cx = (d.x[0] + d.x[d.x.length - 1]) / 2, cz = (d.z[0] + d.z[d.z.length - 1]) / 2; await settle(cx, cz);
    const row = { idx: d.idx, id: d.id, hw: d.hw, over: d.over, n: d.n, w: d.w, len: +d.len.toFixed(1), x: +cx.toFixed(0), z: +cz.toFixed(0), cuts: D.cuts.filter((c, ci) => cutBridge[ci] === d.id).length };
    // the far end can be outside the 3x3 of the middle on a long deck: settle there too
    const ends = []; for (const e of [0, 1]) { const i = e ? d.x.length - 1 - (d.ext ? 1 : 0) : (d.ext ? 1 : 0); if (Math.abs(d.x[i] - cx) > T / 2 || Math.abs(d.z[i] - cz) > T / 2) await settle(d.x[i], d.z[i]); ends.push(checkA(d, e, opt.control)); }
    row.A = ends; row.B = checkB(d, opt.control); row.faultA = ends.some((e) => e.holes || e.breaks); row.faultB = row.B.ground + row.B.kerb + row.B.paint + row.B.stencil > 0; out.decks.push(row); }
  return out;
}, opt);
if (opt.prof) { console.log(JSON.stringify(res.deck)); console.log(res.rows.join('\n')); await browser.close(); process.exit(0); }
const f = res.decks, fa = f.filter((d) => d.faultA), fb = f.filter((d) => d.faultB), sum = (k) => f.reduce((s, d) => s + d.A.reduce((t, e) => t + e[k], 0), 0), sb = f.reduce((s, d) => s + d.B.ground + d.B.kerb + d.B.paint + d.B.stencil, 0);
if (opt.json) writeFileSync(opt.json, JSON.stringify(res));
for (const d of fa) console.log('A', '#' + d.idx, d.id, d.hw, d.over, d.n ?? '', JSON.stringify(d.A.filter((e) => e.holes || e.breaks)));
for (const d of fb) console.log('B', '#' + d.idx, d.id, d.hw, d.over, d.n ?? '', JSON.stringify(d.B), 'cuts', d.cuts);
console.log(JSON.stringify({ control: opt.control, decks_tested: f.length, of: res.total, cuts: res.cuts, A_decks_with_fault: fa.length, A_hole_samples: sum('holes'), A_break_samples: sum('breaks'), A_first_diff_break_samples: sum('breaks1'), A_decks_first_diff: f.filter((d) => d.A.some((e) => e.holes || e.breaks1)).length, B_decks_with_fault: fb.length, B_items: sb }));
if (errors.length) console.log('errors', [...new Set(errors)].slice(0, 2)); await browser.close();
process.exit(opt.control ? (fa.length && fb.length ? 0 : 2) : (fa.length || fb.length ? 1 : 0));
