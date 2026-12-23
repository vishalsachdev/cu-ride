// node people5_simplify.mjs in.json in.bin out.bin   mesh reduction with meshoptimizer (MIT): keeps UV and normal seams, returns index lists into the original vertices
import { readFileSync, writeFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const [mod, js, bin, out] = process.argv.slice(2), { MeshoptSimplifier: S } = await import(pathToFileURL(mod).href); await S.ready;
const jobs = JSON.parse(readFileSync(js)), buf = readFileSync(bin), ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), res = [], o = [];
for (const j of jobs) {
  const pos = new Float32Array(ab, j.p, j.nv * 3), att = new Float32Array(ab, j.a, j.nv * 5), idx = new Uint32Array(ab, j.i, j.ni);
  let r = idx, err = 0; if (j.t * 3 < j.ni) { [r, err] = S.simplifyWithAttributes(idx, pos, 3, att, 5, [0.35, 0.35, 0.35, j.uvw, j.uvw], null, Math.floor(j.t) * 3, 0.2, j.lock ? ['LockBorder'] : []); if (r.length > j.t * 3 * 1.35 && !j.lock) [r, err] = S.simplifySloppy(idx, pos, 3, null, Math.floor(j.t) * 3, 0.4); }
  res.push(r.length); o.push(Buffer.from(new Uint32Array(r).buffer));
}
writeFileSync(out, Buffer.concat(o)); console.log(JSON.stringify(res));
