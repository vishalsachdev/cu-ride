import * as THREE from 'three';
import { phone } from '../core/device';
import type { Ctx, TileData } from '../core/types';
import { LAMP_GLSL, lampUniforms } from './props_mat';
/**
 * Leaves on the ground and in the air near the rider, one instanced draw. Lying leaves sit in 1 m cells on a ring buffer that follows the rider: a cell is worked out once, when it comes into range, and always gives
 * the same leaves. They lie under the crowns that drop them, in that tree's shape and autumn colour, and gather in drifts on the street side of the kerbs. FALL more leave the crowns and come down.
 */
export interface Dropper { x: number; z: number; /** crown radius, height, m */ r: number; h: number; /** leaf cell in litter.webp, leaf length m */ kind: number; size: number; /** share turned */ amt: number; rgb: [number, number, number] }
const STRIDE = 12; // place xyz + yaw, colour rgb + size (0 = unused), start time, seconds in the air (0 = lies), height of fall, atlas cell + seed
const hash = (a: number, b: number, c: number) => { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x: number, z: number) => { const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), a = hash(i, j, 77), b = hash(i + 1, j, 77), c = hash(i, j + 1, 77), d = hash(i + 1, j + 1, 77); return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v; };

export function createLitter(ctx: Ctx, url: string, around: (x: number, z: number, r: number, out: Dropper[]) => void) {
  const Q = phone && ctx.quality === 'medium' ? 'low' : ctx.quality /* a phone's medium carries the leaf budget of low: 2400 lying leaves in place of 8000 */, SIDE = Q === 'low' ? 20 : Q === 'medium' ? 26 : 30, K = Q === 'low' ? 6 : 12, LIE = SIDE * SIDE * K, FALL = Q === 'low' ? 40 : 130, reach = SIDE / 2 - 1.5;
  const data = new Float32Array((LIE + FALL) * STRIDE), buf = new THREE.InstancedInterleavedBuffer(data, STRIDE); buf.setUsage(THREE.DynamicDrawUsage);
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, -.5, .5, 0, -.5, -.5, 0, .5, .5, 0, .5], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2)); g.setIndex([0, 2, 1, 1, 2, 3]);
  g.setAttribute('lP', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('lC', new THREE.InterleavedBufferAttribute(buf, 4, 4)); g.setAttribute('lF', new THREE.InterleavedBufferAttribute(buf, 4, 8)); g.instanceCount = LIE + FALL;
  const map = new THREE.TextureLoader().load(url); map.colorSpace = THREE.NoColorSpace; map.anisotropy = 4;
  const uAt = { value: new THREE.Vector3() }, m = new THREE.MeshStandardMaterial({ map, alphaTest: .45, side: THREE.DoubleSide, roughness: .9, metalness: 0, depthWrite: false /* as the grass: the occlusion pass must not see single leaves */ });
  m.customProgramCacheKey = () => 'tree_litter';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, lampUniforms, { uT: ctx.uniforms.uTime, uWind: ctx.uniforms.uWind, uAt, uReach: { value: reach } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 lP, lC, lF; uniform float uT, uWind, uReach; uniform vec3 uAt; varying vec3 vCol, vWp;
mat3 turn(vec3 a, float t){ float s=sin(t), c=cos(t), o=1.-c; return mat3(o*a.x*a.x+c,o*a.x*a.y+a.z*s,o*a.z*a.x-a.y*s, o*a.x*a.y-a.z*s,o*a.y*a.y+c,o*a.y*a.z+a.x*s, o*a.z*a.x+a.y*s,o*a.y*a.z-a.x*s,o*a.z*a.z+c); }`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
float kind = floor(lF.w), seed = fract(lF.w), air = lF.y > 0. ? clamp((uT - lF.x) / lF.y, 0., 1.) : 1., up = 1. - air;
vMapUv = (vec2(mod(kind, 4.), 1. - floor(kind / 4.)) + mix(vec2(.02), vec2(.98), uv)) / vec2(4., 2.);
float lie = smoothstep(0., .03, up); // 1 in the air
vec3 ax = normalize(vec3(cos(seed * 43.), .15, sin(seed * 43.)));
mat3 rot = turn(ax, lie * (uT * (2.2 + 3. * seed) + seed * 9.) + (.12 + .5 * fract(seed * 7.)) * (1. - lie)) * turn(vec3(0., 1., 0.), lP.w);
float show = lF.y > 0. ? smoothstep(0., .04, air) * (1. - smoothstep(lF.y + 5., lF.y + 6.5, uT - lF.x)) * step(0., uT - lF.x) : 1.;
show *= 1. - smoothstep(uReach - 5., uReach, distance(lP.xz, uAt.xz) + (lF.y > 0. ? -8. : 0.) + 2.5 * seed);
vec3 off = vec3(-.32, 0., -.16) * lF.z * up * (.4 + uWind) + vec3(sin(uT * 1.9 + seed * 50.), 0., cos(uT * 1.4 + seed * 80.)) * .35 * min(1., up * lF.z * .5);
vec3 lp = lP.xyz + off + vec3(0., up * lF.z, 0.) + rot * (position * lC.w * show);
vCol = lC.rgb; vWp = lp;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(vec3(0., 1., 0.), abs(rot[1]) * vec3(sign(rot[1].x), 1., sign(rot[1].z)), .4));').replace('#include <begin_vertex>', 'vec3 transformed = lp;');
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0')).replace('#include <common>', `#include <common>\nvarying vec3 vCol, vWp; ${LAMP_GLSL}`).replace('#include <color_fragment>', 'diffuseColor.rgb = vCol * diffuseColor.rgb * 2.38;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directDiffuse += lampLight(vWp, vec3(0., 1., 0.)) * diffuseColor.rgb * .3183 * .6;');
  };
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; mesh.renderOrder = 51; mesh.name = 'tree litter'; ctx.scene.add(mesh);
  const own = new Float64Array(SIDE * SIDE).fill(NaN), low = new Set(ctx.index.low), near: Dropper[] = [], kerbs = new WeakMap<TileData, Map<number, number[]>>(); let cx = NaN, cz = NaN, open = true, next = 0, seen = -1;
  const kerbOf = (t: TileData) => { let k = kerbs.get(t); if (!k) { kerbs.set(t, (k = new Map())); const b = t.kb; if (b) for (let i = 0; i < b.length; i += 4) { const x0 = b[i] / 100, z0 = b[i + 1] / 100, x1 = b[i + 2] / 100, z1 = b[i + 3] / 100, l = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(l)); if (l < .05) continue; for (let j = 0; j < n; j++) { const a = j / n, c = (j + 1) / n, key = Math.floor(z0 + (z1 - z0) * (a + c) / 2) * 256 + Math.floor(x0 + (x1 - x0) * (a + c) / 2); let v = k.get(key); if (!v) k.set(key, (v = [])); v.push(x0 + (x1 - x0) * a, z0 + (z1 - z0) * a, x0 + (x1 - x0) * c, z0 + (z1 - z0) * c); } } } return k; };
  /** strength of the drop at a point, and one tree chosen by its share */
  let who: Dropper | null = null;
  const drop = (x: number, z: number, u: number) => { let sum = 0; for (const t of near) { const d = Math.hypot(t.x - x, t.z - z), e = Math.max(0, 1 - d / (t.r * 1.35 + .8)); sum += e * (.3 + 1.3 * t.amt); } who = null; let v = u * sum; for (const t of near) { const d = Math.hypot(t.x - x, t.z - z), e = Math.max(0, 1 - d / (t.r * 1.35 + .8)) * (.3 + 1.3 * t.amt); v -= e; if (e > 0 && v <= 0) { who = t; break; } } return sum; };
  const tone = (o: number, t: Dropper, r: number, r2: number) => { const dry = r < .42, k = (dry ? .5 : .72) * (.75 + .5 * r2), c = dry ? [.24, .145, .07] : t.rgb; data[o + 4] = c[0] * k; data[o + 5] = c[1] * k; data[o + 6] = c[2] * k; };
  function cell(i: number, j: number) {
    const s = ((j % SIDE + SIDE) % SIDE) * SIDE + (i % SIDE + SIDE) % SIDE, key = i * 1e5 + j; if (own[s] === key) return false;
    const T = ctx.index.tile, tile = ctx.tiles.get(Math.floor(i / T) + '_' + Math.floor(j / T)), o0 = s * K * STRIDE; let n = 0; if (!tile?.live) { if (own[s] !== own[s]) return false; own[s] = NaN; open = true; } else own[s] = key;
    if (tile?.live) {
      const put = (x: number, z: number, k: number, lift: number) => { if (n >= K || !drop(x, z, hash(i, j, k + 5)) || !who) return; const o = o0 + n * STRIDE, t = who as Dropper; data[o] = x; data[o + 1] = ctx.groundAt(x, z) + .012 + lift; data[o + 2] = z; data[o + 3] = hash(i, j, k + 1) * 6.28; tone(o, t, hash(i, j, k + 2), hash(i, j, k + 3)); data[o + 7] = t.size * (.62 + .5 * hash(i, j, k + 4)); data[o + 8] = 0; data[o + 9] = 0; data[o + 10] = 0; data[o + 11] = t.kind + .02 + .95 * hash(i, j, k + 6); n++; };
      const here = drop(i + .5, j + .5, .5);
      if (here > .02) {
        const segs = kerbOf(tile).get((j - tile.oz) * 256 + (i - tile.ox)); // the drift: thick in some places, bare a few metres on
        if (segs) for (let q = 0; q < segs.length; q += 4) { const [ax, az, bx, bz] = segs.slice(q, q + 4), l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l, nz = (bx - ax) / l, mx = tile.ox + (ax + bx) / 2, mz = tile.oz + (az + bz) / 2, side = low.has(ctx.surfaceAt(mx + nx * 1.1, mz + nz * 1.1)) ? 1 : low.has(ctx.surfaceAt(mx - nx * 1.1, mz - nz * 1.1)) ? -1 : 0; if (!side) continue;
          const c = Math.min(K - 1, Math.round(l * 22 * Math.min(1, here * 1.6) * Math.max(.12, noise(mx * .32, mz * .32) * 2.2 - .4))); for (let k = 0; k < c; k++) { const u = hash(i, j, k * 9 + q + 100), d = .16 + .34 * hash(i, j, k * 9 + q + 101) ** 2; put(tile.ox + ax + (bx - ax) * u + nx * d * side, tile.oz + az + (bz - az) * u + nz * d * side, k * 9 + 102 + q, .03 * hash(i, j, k + 300)); } }
        const c = ctx.surfaceAt(i + .5, j + .5), hard = low.has(c) ? .22 : c === 11 || c === 18 ? 0 : c === 5 || c === 6 || c === 4 ? .45 : 1, clump = .25 + 1.5 * noise(i * .45 + 9, j * .45), w = Math.min(K, here * hard * clump * 22), c1 = Math.floor(w + hash(i, j, 1));
        for (let k = 0; k < c1; k++) put(i + hash(i, j, k * 9 + 20), j + hash(i, j, k * 9 + 21), k * 9 + 22, 0);
      }
    }
    for (; n < K; n++) data[o0 + n * STRIDE + 7] = 0;
    buf.addUpdateRange(o0, K * STRIDE); buf.needsUpdate = true; return true;
  }
  return {
    mesh,
    update() {
      const p = ctx.player.pos, now = ctx.uniforms.uTime.value; uAt.value.copy(p);
      const nx = Math.floor(p.x), nz = Math.floor(p.z); if (nx !== cx || nz !== cz || seen !== ctx.tiles.size) { if (!(Math.hypot(nx - cx, nz - cz) < 4) || !near.length || (nx & 3) === 0 || (nz & 3) === 0) { near.length = 0; around(p.x, p.z, SIDE * .75 + 14, near); } cx = nx; cz = nz; open = true; seen = ctx.tiles.size; }
      if (open) { open = false; let left = 44; const h = SIDE / 2; for (let j = cz - h; j < cz + h && left; j++) for (let i = cx - h; i < cx + h; i++) if (cell(i, j) && --left <= 0) { open = true; break; } }
      // leaves in the air: a few are looked at per frame; one that has lain for a while starts again from a crown near the rider
      const calm = (globalThis as any).CUSettings?.reduceMotion;
      g.instanceCount = calm ? LIE : LIE + FALL;
      if (!calm && near.length) for (let k = 0; k < 6; k++) {
        next = (next + 1) % FALL; const o = (LIE + next) * STRIDE; if (data[o + 9] && now >= data[o + 8] - 60 && now < data[o + 8] + data[o + 9] + 7 && Math.hypot(data[o] - p.x, data[o + 2] - p.z) < 34) continue;
        const r = Math.random, t = near[Math.floor(r() * near.length)]; if (r() > .25 + t.amt) continue; const a = r() * 6.283, d = t.r * Math.sqrt(r()) * .95, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d; if (Math.hypot(x - p.x, z - p.z) > 26) continue;
        const h = t.h * (.35 + .45 * r()); data[o] = x; data[o + 1] = ctx.groundAt(x, z) + .015; data[o + 2] = z; data[o + 3] = r() * 6.283; tone(o, t, .4 + .6 * r(), r()); data[o + 7] = t.size * (.8 + .4 * r()); data[o + 8] = now + r() * 9; data[o + 9] = h / (.9 + .7 * r()); data[o + 10] = h; data[o + 11] = t.kind + .02 + .95 * r(); buf.addUpdateRange(o, STRIDE); buf.needsUpdate = true;
      }
    },
    dispose() { ctx.scene.remove(mesh); g.dispose(); m.dispose(); map.dispose(); },
  };
}
