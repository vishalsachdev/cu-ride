// node tools/core_rings.mjs raw/core_rings.json : footprint rings (world metres) and ground y of the campus core landmarks, read from public/data/t
import fs from 'node:fs'; import zlib from 'node:zlib';
const W = /^(Altgeld Hall|Illini Union|Foellinger Auditorium|Main Library|Lincoln Hall|English Building|Davenport Hall|Noyes Laboratory|Henry Administration Building|Harker Hall|Natural History Building|Engineering Hall|Grainger Engineering Library|McFarland Memorial Bell Tower|Beckman Institute|University of Illinois Observatory)$/;
const D = process.env.DATA || 'public/data', out = [];
for (const f of fs.readdirSync(D + '/t').filter((f) => /^-?\d+_-?\d+\.cut$/.test(f))) {
  const [tx, tz] = f.replace('.cut', '').split('_').map(Number); let b = fs.readFileSync(D + '/t/' + f); if (b[0] == 0x1f) b = zlib.gunzipSync(b);
  const n = b.readUInt32LE(0), j = JSON.parse(b.slice(4, 4 + n).toString());
  for (const r of j.m.b) if (r.n && W.test(r.n)) out.push({ i: r.i, n: r.n, h: r.h, y: r.y, ring: r.p.map((v, k) => +(v / 100 + (k % 2 ? tz : tx) * 256).toFixed(2)) });
}
fs.writeFileSync(process.argv[2], JSON.stringify(out)); console.log(out.length, out.map((o) => o.n).join(' | '));
