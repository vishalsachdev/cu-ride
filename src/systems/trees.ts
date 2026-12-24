import * as THREE from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { phone } from '../core/device';
import type { Ctx, System, TileData } from '../core/types';
import { HABITS, growTree, CARD_TURN, GUST, LEAF_SAMPLE, trunkRadius, type Built } from './trees_model';
import { createLitter, type Dropper } from './trees_litter';
import { LAMP_GLSL, lampUniforms, NLAMP } from './props_mat';
import { createPace, type Pace } from './trees_slices';
import { scheduleCascades, type CascadeSchedule } from './shadow_sched';
import { makeShadowTable, SHADOW_TRIS, treeShadowDepth } from './trees_shadows';
/**
 * Trees: every tree in the data (public/models/trees/trees.bin, made by pipeline/extract_trees.py from the tile files).
 *  L0  full branching mesh with photographed bark and leaf-cluster cards
 *  L1  reduced mesh with the same skeleton
 * Sun shadows use separate leaf-cutout proxies selected against each light frustum.
 *  L2  8-view impostors baked at start-up from the L0 meshes (albedo + object-space normals), lit live, to 2.6 km
 * Coverage, not blending: leaf edges, the change between levels and the opening near the lens all write partial MSAA coverage (alpha to coverage) with a fine per-pixel noise between the
 * four steps; without MSAA the same noise decides per pixel. The next level is fully in before the last one leaves, so a crown never thins out half way.
 * Leaf clusters keep their real size whatever the size of the crown: small crowns keep fewer of them (aOff.w is the rank of a cluster).
 */
const NV = HABITS.length * 2, FR = phone ? 96 : 128 /* side of one impostor picture; a phone: 96 (two atlases of 13.6 MB become 7.7 MB each; the crowns they show are under 100 px on its screen) */, VIEWS = 8, TEX = new URL('models/trees/', document.baseURI).href;
// ---- species: [name pattern, habit, early-October fall amount, fall tint, green tint] ---------------------------------
type Sp = [RegExp, number, number, [number, number, number]?, [number, number, number]?, (0 | 1)?]; // last: which of the two growth forms of a conifer habit
/** linear reflectance of turned leaves */
type C3 = [number, number, number];
const RED: C3 = [.34, .05, .025], ORG: C3 = [.4, .15, .028], YEL: C3 = [.42, .28, .035], GOLD: C3 = [.42, .25, .028], PUR: C3 = [.16, .045, .045], RUS: C3 = [.2, .095, .035];
/** green of each habit in early October, late-summer dull; the third number of a species row multiplies it */
const GREEN: C3[] = [[.07, .094, .046], [.082, .11, .051], [.08, .102, .049], [.084, .108, .05], [.108, .128, .05], [.078, .106, .05], [.092, .114, .055], [.07, .087, .046], [.066, .091, .05], [.061, .08, .041], [.066, .085, .04], [.1, .132, .05], [.084, .108, .052]];
const SPECIES: Sp[] = [
  [/^(stump|retired|vacant)/i, -1, 0], [/^Acer (rubrum|x freemanii|palmatum|tataricum|ginnala|griseum)/i, 1, .34, RED], [/^Acer saccharum/i, 1, .24, ORG], [/^Acer saccharinum|^Acer negundo/i, 1, .13, YEL, [1.12, 1.02, 1.3]], [/^Acer platanoides/i, 1, .06, YEL, [.85, .9, .95]], [/^Acer/i, 1, .13, YEL],
  [/^Quercus (rubra|coccinea|palustris|velutina|shumardii|pagoda)/i, 0, .1, RED], [/^Quercus/i, 0, .06, RUS], [/^Fraxinus (americana|nigra)/i, 3, .5, PUR], [/^Fraxinus/i, 3, .36, YEL], [/^Celtis/i, 2, .2, YEL, [1.15, 1.08, 1.05]], [/^Ulmus|^Zelkova/i, 2, .1, YEL],
  [/^Tilia/i, 5, .14, YEL], [/^Gleditsia|^Robinia|^Albizia|^Cladrastis/i, 4, .34, GOLD], [/^Gymnocladus/i, 4, .45, YEL], [/^Platanus/i, 6, .14, RUS], [/^Liquidambar/i, 1, .3, PUR, [.9, 1, .95]], [/^Liriodendron/i, 5, .28, YEL, [1.05, 1.08, 1]],
  [/^(Malus|Pyrus|Prunus|Crataegus|Cercis|Cornus|Amelanchier|Magnolia|Syringa|Rhus|Cotinus|Koelreuteria|Sorbus|Asimina|Diospyros|Maclura|Sassafras)/i, 7, .18, ORG], [/^Ginkgo/i, 11, .14, GOLD], [/^Nyssa/i, 12, .5, RED],
  [/^Picea pungens/i, 8, 0, undefined, [1, .95, 1.42], 1], [/^(Picea|Tsuga|Larix)/i, 8, 0, undefined, undefined, 0], [/^(Abies|Pseudotsuga)/i, 8, 0, undefined, [.95, 1, 1.15], 1], [/^Pinus (strobus|sylvestris)/i, 9, 0, undefined, [1.06, 1.02, 1.02], 0], [/^Pinus/i, 9, 0, undefined, [.8, .86, .86], 1],
  [/^(Taxodium|Metasequoia)/i, 8, 0, undefined, [1.4, 1.2, .8], 1], [/^(Thuja|Chamaecyparis)/i, 10, 0, undefined, undefined, 0], [/^Juniperus/i, 10, 0, undefined, [.9, .97, 1.12], 1],
  [/^(Juglans|Carya|Ailanthus|Phellodendron)/i, 3, .42, YEL], [/^(Catalpa|Paulownia|Aesculus|Morus|Fagus|Eucommia)/i, 5, .2, ORG], [/^(Betula|Populus|Salix|Alnus|Ostrya|Carpinus|Corylus)/i, 12, .24, YEL],
];
const classify = (name: string): { h: number; amt: number; ft: [number, number, number]; gt: [number, number, number]; form?: 0 | 1 } => {
  for (const [re, h, a, ft, gt, form] of SPECIES) if (re.test(name)) return { h, amt: a ?? 0, ft: ft ?? YEL, gt: gt ?? [1, 1, 1], form };
  return { h: 12, amt: .15, ft: YEL, gt: [1, 1, 1] };
};
const U_AMT = [.06, .16, .1, .24, .3, .11, .09, .14, 0, 0, 0, .14, .14], U_FT: [number, number, number][] = [RUS, ORG, YEL, YEL, GOLD, YEL, RUS, ORG, YEL, YEL, YEL, GOLD, YEL];
/** what falls from each habit: cell of litter.webp (-1 needles, nothing), leaf length m */
const DROP: [number, number][] = [[1, .15], [0, .12], [2, .09], [2, .09], [3, .045], [4, .1], [5, .17], [7, .07], [-1, 0], [-1, 0], [-1, 0], [6, .075], [7, .08]];
/** weights of unknown-species habits, from the species mix of the 16k trees that are named; crown shape and height shift them */
const U_W = [.17, .28, .09, .1, .07, .08, .03, .06, .035, .02, .015, .01, .1];
const hash32 = (a: number) => { a = Math.imul(a ^ (a >>> 16), 0x85ebca6b); a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35); return ((a ^ (a >>> 16)) >>> 0) / 4294967296; };

// ---- shader pieces -----------------------------------------------------------------------------------------------------
const DITHER = /* glsl */ `float ditherN(){return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));}
uniform float uMs;
/** share of the pixel to keep -> alpha for alpha-to-coverage (0 = discard). hard: leaf edge, rounded; soft: a fade, spread by the noise. slack keeps the lit pass at or above the depth pass: a sample that has depth but no colour is a black hole */
float cover(float hard, float soft, float slack){
  float c = hard * soft, n = soft < .999 ? ditherN() : .5;
  return uMs > 0. ? min(1., floor(c * uMs + n + slack) / uMs) : step(.5 + (soft < .999 ? ditherN() - .5 : 0.), c + slack * .1);
}`;
/** What stands between the lens and the rider opens up. uRide: the rider's chest in view space and the radius of the free tube to him (0 = off), uNear: gone at x metres from the lens, solid at y */
const OPENING = /* glsl */ `
uniform vec4 uRide; uniform vec2 uNear;
const float WOOD = .35; // trunk and limbs open by one rule, and always later than leaves: else a trunk stands there as a stake, or leaves hang in the air without their branch
float openAt(vec3 p, float k){ // k: a trunk stays solid closer to the lens than a branch
  float o = smoothstep(uNear.x * k, uNear.y * k, length(p));
  if (uRide.w > 0. && o > 0.) { float t0 = dot(p, uRide.xyz) / dot(uRide.xyz, uRide.xyz), t = clamp(t0, 0., 1.); float w = k < 1. ? uRide.w * .45 : uRide.w; /* a trunk opens only when it really stands in front of him */ o = min(o, smoothstep(w * .4, w, length(p - uRide.xyz * t0 + uRide.xyz * (t0 - t) * .28))); /* ahead of him the way opens over five metres of riding, not over the last one */ }
  return o;
}`;
/** A conifer gives way by whole boughs, stem and needles together: a bough draws back towards its foot on the trunk. Two reasons: the mapped ways round the tree (iB.yzw, see waysOf: no bough lower than 2.7 m reaches over one), and the lens. */
const BOUGH = (lod: 0 | 1) => /* glsl */ `
attribute vec4 aBough0; attribute vec4 aBough1;
float wayAt(float k) { k = mod(k, 12.); float f = k < 3.5 ? iB.y : k < 7.5 ? abs(iB.z) : abs(iB.w), j = mod(k, 4.); float q = j < .5 ? 1. : j < 1.5 ? 64. : j < 2.5 ? 4096. : 262144.; return mod(floor(f / q), 64.) * .15; }
float boughLeft(mat4 im) {
  vec3 a = (im * vec4(aBough0.xyz, 1.)).xyz, b = (im * vec4(aBough1.xyz, 1.)).xyz; float s = 1.;
  if (iB.y > 0. && aBough0.w * length(im[1].xyz) < 2.8 + (iB.z < 0. ? .5 : 0.) + (iB.w < 0. ? 1. : 0.)) { // the signs carry how far the way lies above the foot of the tree
    vec2 d = b.xz - a.xz; float L = length(d), k = atan(d.y, d.x) * 1.9098593 + 12., k0 = floor(k), way = min(wayAt(k0), wayAt(k0 + 1.)), beside = wayAt(k - k0 < .5 ? k0 - 1. : k0 + 2.);
    if (beside * .55 < .3 * L + .5) way = min(way, beside); // a long bough is wide
    if (way < 9.4 && way - .7 < L) { s = min(1., (way - 1.) / max(.1, L - .55)); if (s < .3) s = 0.; } } // the needles at its end shrink less than the bough
  ${lod ? '' : `float least = 1., sum = 0.; for (int i = 0; i < 6; i++) { least = min(least, openAt((viewMatrix * vec4(mix(a, mix(a, b, s), (float(i) + 1.) / 6.), 1.)).xyz, 1.)); sum += least; }
  s = max(0., s * sum / 6. - .1 * (1. - least));`} // it ends where the free space begins, a little earlier for the length of the needles
  return s;
}`;
const woodLeafVs = (lod: 0 | 1) => /* glsl */ `
attribute vec4 aInfo; attribute vec4 aOff; attribute vec4 aFace; attribute vec4 iA; attribute vec4 iB; varying vec4 vTInfo; varying vec2 vTUv; varying vec4 vIA; varying vec4 vIB; varying float vDist; uniform float uPixel; uniform float uTime; uniform float uWindT; uniform vec4 uL;
${CARD_TURN} ${GUST} ${OPENING} ${BOUGH(lod)}
/** size of one cluster in the change between levels: they come and go one after the other, each growing or folding away, so no crown is drawn through a dot screen */
float cardShow(float d, float h) { h *= .65; return ${lod === 0 ? '1. - smoothstep(h, h + .35, (d - uL.x) / (uL.y - uL.x))' : 'smoothstep(h, h + .35, (d - uL.x) / (uL.y - uL.x)) * (1. - smoothstep(h, h + .35, 2. * (d - mix(uL.z, uL.w, .5)) / (uL.w - uL.z)))'}; }`;
const WOOD_LEAF_BEGIN = /* glsl */ `
vec3 transformed = vec3(position); vTInfo = aInfo; vTUv = uv; vIA = iA; vIB = iB;
vec3 ip = instanceMatrix[3].xyz; vDist = distance(cameraPosition, ip); float flat_ = 1.;
{ float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz), bs = 1.; bool bough = aFace.w > .5; if (bough) bs = boughLeft(instanceMatrix);
if (aInfo.x > 5.) { // a cluster is nearly as large on a young tree as on an old one (a third smaller at most, or a street tree is made of balls): undo the crown's scale round its centre, and drop the clusters a smaller crown has no room for
  float area = sx * (sx + 2. * sy) / 3., k = clamp(sqrt(area) * 1.3, .56, 1.) * clamp(sqrt(area), 1., 1.4), h = fract(aInfo.w * 53.7 + aOff.w * 7.1), size; vec3 c = position - aOff.xyz, wc = (instanceMatrix * vec4(c, 1.)).xyz;
  mat3 rot = mat3(instanceMatrix[0].xyz / sx, instanceMatrix[1].xyz / sy, instanceMatrix[2].xyz / sx);
  vec3 o = aOff.xyz; if (bough) { k = min(k, 1.2); size = smoothstep(.12, .3, bs) * mix(.55, 1., bs); c = mix(aBough0.xyz, c, bs); } // sprays of needles keep their place on the bough and do not turn to the eye
  else { o = cardTurn(aOff.xyz, aFace.xyz, normalize(cameraPosition - wc) * rot, .16, size); float op = openAt((viewMatrix * vec4(wc, 1.)).xyz, 1.); size *= smoothstep(h * .2, h * .2 + .75, op); }
  size *= cardShow(vDist, h); // near the lens too one cluster leaves after the other
  transformed = c + o * (step(aOff.w, bough ? sqrt(area) / min(1., k) : max(.2, area / min(1., k * k))) * k * size) / vec3(sx, sy, sx);
}
else { float girth = clamp(aOff.w * pow(sx * sy, .809) / sx, .35, 1.3); vec3 axis = (viewMatrix * instanceMatrix * vec4(position - aOff.xyz, 1.)).xyz;
  girth = max(girth, uPixel * length(axis) / (sx * length(aOff.xyz) + 1e-5)); // never thinner than a pixel: twigs were dashed lines
  if (bough) { girth *= smoothstep(.12, .3, bs); transformed = mix(aBough0.xyz, position - aOff.xyz, bs) + aOff.xyz; }
  else if (aInfo.z >= .3) girth *= smoothstep(.1, .5, openAt(axis, WOOD)); // wood and leaves go at the same place: no bare bars, no clumps without a branch // a branch close to the lens grows thin and is gone; a trunk opens in the fragment shader
  transformed += aOff.xyz * (girth - 1.); } } // wood: the girth that goes with this tree's height and crown, not the crown's scale
transformed += windSway(aInfo.z, transformed.y, ip.xz, uTime, uWindT);
if (aInfo.x > 5.) transformed += normal * .03 * sin(uTime * (4. + uWindT * 3.) + aInfo.w * 240. + ip.x) * (.2 + 1.3 * uWindT * gust(ip.xz, uTime));`;
/** Light on and through leaves: a soft terminator on the crown side, and sun from behind that takes the leaf's own colour (yellower, never white). No mirror term: it greyed the crowns. */
const LEAF_LIGHT = /* glsl */ `
float gLeaf = 1., gThin = 1., gFlat = 0.; // gFlat: a flat picture of a tree gets no shadow map; its value is the height in the crown
void RE_Direct_Tree(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  if (gLeaf < .5) { RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight); return; }
  float nl = dot(geometryNormal, directLight.direction), front = clamp(nl * .72 + .28, 0., 1.), toSun = clamp(-dot(geometryViewDir, directLight.direction), 0., 1.);
  if (gFlat > 0.) { float el = dot(viewMatrix[1].xyz, directLight.direction), lit = smoothstep(-.1, .75, nl) * mix(.3, 1., smoothstep(.05, .7, gFlat)); // its own crown and the neighbours keep the sun off, more so when it stands low (measured against the meshes, tools/trees7_levels.mjs)
    front *= mix(.07, .72, lit) * mix(.45, 1., smoothstep(.05, .55, el)); toSun *= .5; reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * material.diffuseContribution * front; return; }
  float through = clamp(.45 - nl * .55, 0., 1.) * (.3 + .75 * toSun * toSun * toSun) * gThin;
  reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * material.diffuseContribution * (vec3(front) + vec3(1.08, 1., .5) * through);
  float sheen = max(0., dot(geometryNormal, normalize(directLight.direction + geometryViewDir))); sheen *= sheen; sheen *= sheen * sheen; reflectedLight.directDiffuse += directLight.color * (.008 * sheen * gThin); // wax on the upper side: a little plain sunlight, which takes the paint-box green out of the lit side
}
#undef RE_Direct
#define RE_Direct RE_Direct_Tree`;
/** Lamp light on leaves and bark, per vertex. A lamp under or beside the crown lights the undersides; a shielded head above it gives little. Only trees near a lamp run the sum, nothing runs by day (uLampOn). */
const LAMP_VS = /* glsl */ `
vLamp = vec3(0.);
if (uLampOn > 0.) {
  vec3 lw = (instanceMatrix * vec4(transformed, 1.)).xyz, ln = normalize(mat3(instanceMatrix) * normal); float leaf = step(5., aInfo.x), sum = 0.;
  for (int i = 0; i < ${NLAMP}; i++) { vec4 L = uLamps[i]; if (L.w <= 0. || distance(L.xz, ip.xz) > 26.) continue;
    vec3 d = L.xyz - lw; float r2 = dot(d, d); d *= inversesqrt(r2 + .01); float nl = dot(ln, d);
    sum += lampAtt(L, r2) * (1. - .8 * smoothstep(.25, .9, d.y)) * .62 * exp(-.115 * sqrt(r2)) * mix(max(nl, 0.) * .9 + .06, .4 + .6 * abs(nl), leaf); }
  vLamp = uLampCol * sum * mix(1., .4 + .6 * aInfo.y, leaf); }
#ifdef FARLAMP
if (uLampFar > 0. && iA.y > 0.) vLamp = mix(vLamp, uLampCol * iA.y * uLampFar * lampHeight(transformed.y * length(instanceMatrix[1].xyz)) * (.4 + .6 * aInfo.y), smoothstep(42., 60., vDist)); // the 16 lamps of the buffer reach 60 m; farther trees carry their own sum
#endif`;
/** where on a tree the light of a street lamp falls: strongest at the height of the heads */
const LAMP_HEIGHT = 'uniform float uLampFar; float lampHeight(float y) { float k = (y - 5.5) / 6.; return exp(-k * k); }\n';
/** Shade under a dense crown is green, not black: sunlight that came through the leaves above, taken from the sun before its shadow. It follows the sun's own colour and strength, so it is weak in the evening and gone at night. */
const SUN_THROUGH = /* glsl */ `
#if NUM_SUN_LIGHTS > 0 // the sun is a SunLight: NUM_DIR_LIGHTS is 0 here. A low sun has more crowns to pass, and no neon at 17.8 h
  reflectedLight.indirectDiffuse += sunLights[0].color * RECIPROCAL_PI * material.diffuseContribution * vec3(.95, 1., .55) * (.05 + .1 * tAo) * mix(.3, 1.15, smoothstep(.04, .5, dot(viewMatrix[1].xyz, sunLights[0].direction)));
#endif`;
const SKY = 'vec3(1., 1.02, .92) * 1.75 * mix(.5, 1.2, smoothstep(-.6, .9, dot(viewMatrix[1].xyz, normal)))';
const SHADE_FS = /* glsl */ `
if (gLeaf > .5) { float tAo = vTInfo.y; reflectedLight.indirectDiffuse *= ${SKY}; // sky light: from above, and some through the leaves
${SUN_THROUGH}
}
reflectedLight.indirectDiffuse += vLamp * RECIPROCAL_PI * material.diffuseContribution;`;
const LEAF_MATTE = /* glsl */ `if (gLeaf > .5) { material.specularColor = vec3(0.); material.specularColorBlended = vec3(0.); material.specularF90 = 0.; }`;
/** Colour of a leaf. phase: when in the season it turns (0 first), leaf: its number in the spray, near: 1 where single leaves are larger than pixels. Green goes through a pale olive before it is yellow or red. */
const LEAF_SEASON = /* glsl */ `
float seasonPhase(float card, float leaf) { return card * .82 + leaf * .18; }
vec3 leafTint(float phase, float leaf, vec4 A, vec4 B, float near) {
  vec3 green = vec3(A.z, A.w, B.x), fall = B.yzw; float t = smoothstep(phase - .17, phase + .17, A.x * 1.3 - .16) * step(.001, A.x), a = fract(leaf * 17.3), b = fract(leaf * 7.7);
  t = clamp(t + near * (a - .5) * .5 * t, 0., 1.);
  vec3 mid = mix(green * vec3(1.35, 1.12, .9), fall, .28), c = t < .5 ? mix(green, mid, t * 2.) : mix(mid, fall, t * 2. - 1.);
  return c * (1. + near * (.44 * a - .22)) * mix(vec3(1.), mix(vec3(1.1, 1., .86), vec3(.9, 1., 1.14), b), near);
}`;
const LEAF_EDGE = /* glsl */ `
/** From some way off a cluster is no longer single leaves but one patch, and all patches had the same round outline. This takes bays out of its rim, others for every cluster (w). Not near the lens, where it would cut through leaves. */
float leafBays(float a, vec2 uv, vec2 du, vec2 dv, float w) {
  vec2 q = floor(uv * 4.); if (q.y == 1. && q.x < 2. || q.y == 0. && q.x == 3.) return a; // sprays of needles have their own ragged outline (cells 8, 9, 15)
  float far = smoothstep(.0012, .004, sqrt(max(dot(du, du), dot(dv, dv)))); vec2 c = fract(uv * 4.) - .5;
  float n = sin(c.x * 23. + w * 91.) * sin(c.y * 19. + w * 57.) + .5 * sin(c.x * 41. - c.y * 37. + w * 33.);
  return a - .8 * far * smoothstep(.14, .44, length(c)) * clamp(.35 + .65 * n, 0., 1.);
}
float leafEdge(float a){ return clamp((a - .5) / max(fwidth(a), .06) + .5, 0., 1.); }`;
const albedoFs = (lod: 0 | 1) => /* glsl */ `
float leafId = 0., edge = 1., nearLeaf = 0.; float leafK = step(5., vTInfo.x); vec3 uvw = vec3(vTUv, floor(vTInfo.x + .5)); gLeaf = leafK; gThin = vTInfo.y;
if (leafK > .5) {
  vec2 du = dFdx(vTUv), dv = dFdy(vTUv);
  ${lod === 0 ? 'if (uMs < 1.) { du *= 1.4; dv *= 1.4; }' : ''} // no samples to soften an edge with: a calmer outline from the next smaller picture
  vec4 g = leafSample(uLeafG, vTUv, du, dv);
#ifndef TPRE
  edge = leafEdge(leafBays(g.a, vTUv, du, dv, vTInfo.w));
#endif
  leafId = leafSample(uLeafF, vTUv, du, dv).r; ${lod === 0 ? 'nearLeaf = 1. - smoothstep(.004, .012, sqrt(max(dot(du, du), dot(dv, dv))) * 1.6);' : ''}
  float twig = 1. - smoothstep(.03, .08, leafId);
  vec3 c = mix(leafTint(seasonPhase(vTInfo.w, leafId), leafId, vIA, vIB, nearLeaf), vec3(.07, .055, .04), twig) * pow(g.r * 2.38, 1.5);
  diffuseColor.rgb *= c * (.3 + .85 * vTInfo.y);
} else { diffuseColor.rgb *= texture(uBarkC, uvw).rgb * (.55 + .45 * vTInfo.y); }`;
/** Both levels have the same skeleton, so the wood changes at one distance and not through a dot screen. The same words in the lit pass and in the depth pass; leaves came and went in the vertex shader already */
const COVER_FS = (lod: 0 | 1, p: string, slack: string) => /* glsl */ `{ float fade = 1.;
  if (leafK < .5) { ${lod === 0 ? `fade = step(vDist, mix(uL.x, uL.y, .5)); if (vTInfo.z < .3) fade *= openAt(${p}, WOOD);`
    : 'fade = (1. - step(vDist, mix(uL.x, uL.y, .5))) * (1. - smoothstep(mix(uL.z, uL.w, .5), uL.w, vDist));'} }
  covA = cover(edge, fade, ${slack}); if (covA <= 0.) discard; }`;
type Batch = { mesh: THREE.InstancedMesh; slots: Int32Array; list: number[]; triangles: number; pre?: THREE.InstancedMesh };
const gridKey = (x: number, z: number) => (x + 4096) * 8192 + z + 4096;
const tileKey = (x: number, z: number) => (x + 512) * 1024 + z + 512;

/** g tone and alpha, f leaf numbers; m for the middle distance */
type Tex = { g: THREE.Texture; f: THREE.Texture; mg: THREE.Texture; mf: THREE.Texture; bc: THREE.Texture; bn: THREE.Texture };

export function createTrees(ctx: Ctx): System {
  const sc = ctx.scene, T = ctx.index.tile, Q = ctx.quality, lean = phone && Q !== 'high' && Q !== 'ultra', RS = lean ? .5 : Q === 'low' ? .6 : Q === 'medium' ? .8 : 1; // a phone below 'high': full trees to 15 m, mid trees to 60 m, cards beyond; shadows keep to 98 m
  const NEAR = lean ? .72 : 1; // a phone: the full trees end at 11 m in place of 15.5 m (a full tree is 9,000 to 15,000 triangles, twice with its depth pass; the next level has 1,600 to 4,000)
  let L0END = 31 * RS * NEAR, L1START = 24.5 * RS * NEAR, L1END = 120 * RS, L2START = 95 * RS; const FARMAX = lean ? 1300 : 2600, FARFADE = lean ? 1000 : 2150; // a phone: cards to 1.3 km (1.8 km before; 24,700 cards in sight at the Main Quad, 2 triangles each)
  const shadowEnd = 158 * (lean ? .62 : RS), shadowFade = 145 * (lean ? .62 : RS);
  const treeTime = { value: 0 };
  const uL = { value: new THREE.Vector4(L1START, L0END, L2START, L1END) }, uWindT = { value: .5 }, uRide = { value: new THREE.Vector4(0, 0, -5, 0) }, uNear = { value: new THREE.Vector2(.5, 1.5) }, uMs = { value: 4 }, uLampOn = { value: 0 }, uLampFar = { value: 0 }, uPixel = { value: .0008 };
  let tex: Tex, N = 0; const built: Built[] = [], lo: Built[] = [], l0: Batch[] = [], l1: Batch[] = [], shadows: Batch[] = [];
  const cells = new Map<number, Int32Array>(), grid = new Map<number, Int32Array>();
  const far: { mesh: THREE.Mesh<THREE.InstancedBufferGeometry>; box: THREE.Box3 }[] = [];
  const colourMaterials: THREE.Material[] = [];
  const viewFrustum = new THREE.Frustum(), projectionView = new THREE.Matrix4(), bounds = new THREE.Sphere();
  const lastView = new THREE.Matrix4(), lastProjection = new THREE.Matrix4();
  let haveView = false, shadowTable: { texture: THREE.DataTexture; bounds: THREE.Sphere[] }, shadowDepth: THREE.MeshDepthMaterial;
  let shadowMat: THREE.MeshBasicMaterial, sun: SunLight | undefined, sched: CascadeSchedule | undefined;
  let prepare: typeof sc.onBeforeRender | undefined;
  const previousPrepare = sc.onBeforeRender;
  // per-tree data (struct of arrays)
  let X!: Float32Array, Z!: Float32Array, Hh!: Float32Array, Rr!: Float32Array, Y!: Float32Array, VAR!: Int8Array, YAW!: Float32Array, SX!: Float32Array, SY!: Float32Array, IA!: Float32Array, IB!: Float32Array, TRK!: Float32Array;
  let prepassOn = new URLSearchParams(location.search).get('tpre') !== '0', prepassMats: THREE.Material[] = [];
  let impostorMat: THREE.MeshStandardMaterial, atlasC: THREE.WebGLRenderTarget, atlasN: THREE.WebGLRenderTarget;

  // ---- materials ---------------------------------------------------------------------------------------------------
  const shared = (s: any, lod: 0 | 1) => { s.uniforms.uTime = treeTime; s.uniforms.uWindT = uWindT; s.uniforms.uPixel = uPixel; s.uniforms.uLeafG = { value: lod ? tex.mg : tex.g }; s.uniforms.uLeafF = { value: lod ? tex.mf : tex.f }; s.uniforms.uBarkC = { value: tex.bc }; s.uniforms.uBarkN = { value: tex.bn }; s.uniforms.uL = uL; s.uniforms.uRide = uRide; s.uniforms.uNear = uNear; s.uniforms.uMs = uMs; };
  const FSU = 'uniform sampler2D uLeafG; uniform sampler2D uLeafF; uniform sampler2DArray uBarkC; uniform sampler2DArray uBarkN; uniform vec4 uL; varying vec4 vTInfo; varying vec2 vTUv; varying vec4 vIA; varying vec4 vIB; varying float vDist;';
  /** partial coverage goes to the MSAA samples only; the alpha already in the buffer stays */
  const COVERAGE = { alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
  function treeMaterial(lod: 0 | 1) {
    const m = new THREE.MeshStandardMaterial({ roughness: .92, metalness: 0, side: THREE.DoubleSide, vertexColors: true, ...COVERAGE });
    m.customProgramCacheKey = () => 'tree_c' + lod;
    m.onBeforeCompile = (s) => {
      shared(s, lod); s.uniforms.uLamps = lampUniforms.uLamps; s.uniforms.uLampCol = lampUniforms.uLampCol; s.uniforms.uBeam = lampUniforms.uBeam; s.uniforms.uBeamD = lampUniforms.uBeamD; s.uniforms.uLampOn = uLampOn; s.uniforms.uLampFar = uLampFar;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\ninvariant gl_Position;\n' + (lod ? '#define FARLAMP\n' : '') + woodLeafVs(lod) + LAMP_GLSL + LAMP_HEIGHT + '\nuniform float uLampOn; varying vec3 vLamp;').replace('#include <begin_vertex>', WOOD_LEAF_BEGIN + LAMP_VS);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLamp;\n' + FSU + DITHER + OPENING + LEAF_SEASON + LEAF_SAMPLE + LEAF_EDGE)
        .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + LEAF_LIGHT).replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + LEAF_MATTE)
        .replace('#include <map_fragment>', `float covA = 1.; ${albedoFs(lod)}
#ifndef TPRE
${COVER_FS(lod, '-vViewPosition', '.04')}
#endif
`)
        .replace('#include <opaque_fragment>', 'diffuseColor.a = covA;\n#include <opaque_fragment>')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (leafK > .5) { normal *= faceDirection;${lod === 0 ? ' normal = normalize(normal + nearLeaf * .55 * (vec3(fract(leafId * 31.7), fract(leafId * 57.1), .5) * 2. - 1.));' : ''} } else {
          vec3 mp = texture(uBarkN, uvw).xyz * 2. - 1.; mp.xy *= 1.25; vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 st0 = dFdx(vTUv), st1 = dFdy(vTUv);
          vec3 q1p = cross(q1, normal), q0p = cross(normal, q0), Tg = q1p * st0.x + q0p * st1.x, Bt = q1p * st0.y + q0p * st1.y; float det = max(dot(Tg, Tg), dot(Bt, Bt)), scl = det == 0. ? 0. : inversesqrt(det);
          normal = normalize(mat3(Tg * scl, Bt * scl, normal) * mp); }`)
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + SHADE_FS);
    };
    return m;
  }
  /** Depth-only first pass for the leaf and bark meshes. The lit pass of an alpha-tested mesh is shaded for every card that covers a pixel (about 8 per covered pixel, measured),
   *  because discard keeps the GPU from knowing the winner before the shader ran. This pass runs the same vertex code and the same cut-out and dither tests, writes depth only,
   *  and the lit pass then keeps only the samples with exactly that depth. */
  function prepassMaterial(lod: 0 | 1) {
    const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, ...COVERAGE });
    m.customProgramCacheKey = () => 'tree_pre' + lod;
    m.onBeforeCompile = (s) => {
      shared(s, lod);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\ninvariant gl_Position;\n' + woodLeafVs(lod) + 'varying vec3 vVP;').replace('#include <begin_vertex>', WOOD_LEAF_BEGIN).replace('#include <project_vertex>', '#include <project_vertex>\nvVP = -mvPosition.xyz;');
      s.fragmentShader = `uniform sampler2D uLeafG; uniform sampler2D uLeafF; uniform vec4 uL; varying vec4 vTInfo; varying vec2 vTUv; varying float vDist; varying vec3 vVP;
        ${DITHER} ${OPENING} ${LEAF_SAMPLE} ${LEAF_EDGE}
        void main() {
          float edge = 1., covA = 1.; float leafK = step(5., vTInfo.x);
          if (leafK > .5) {
            vec2 du = dFdx(vTUv), dv = dFdy(vTUv);
            ${lod === 0 ? 'if (uMs < 1.) { du *= 1.4; dv *= 1.4; }' : ''}
            edge = leafEdge(leafBays(leafSample(uLeafG, vTUv, du, dv).a, vTUv, du, dv, vTInfo.w));
          }
          ${COVER_FS(lod, '-vVP', '0.')}
          gl_FragColor = vec4(0., 0., 0., covA);
        }`;
    };
    return m;
  }
  // ---- textures ----------------------------------------------------------------------------------------------------
  const bmp = async (u: string, o: ImageBitmapOptions = {}) => createImageBitmap(await (await fetch(TEX + u)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...o });
  const barkBitmaps = (sfx: string, size: number) => Promise.all([0, 1, 2, 3, 4].map((i) => bmp(`bark_${i}_${sfx}.webp`, { resizeWidth: size, resizeHeight: size })));
  /** The five barks as layers of one texture, drawn into it one at a time: handing all 28 MB over at once, or even making room for them, held the page for 25 to 35 ms. */
  async function barkLayers(pictures: ImageBitmap[], srgb: boolean, pace: Pace): Promise<THREE.Texture> {
    const r = ctx.renderer, size = pictures[0].width, rt = new THREE.WebGLArrayRenderTarget(size, size, 5, { depthBuffer: false, generateMipmaps: false, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace }), t = rt.texture;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8;
    const m = new THREE.ShaderMaterial({ uniforms: { p: { value: null } }, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform sampler2D p; varying vec2 u; void main(){ gl_FragColor = texture2D(p, u); }' });
    const scene = new THREE.Scene(), cam = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); quad.frustumCulled = false; scene.add(quad);
    { const back = r.getRenderTarget(); r.setRenderTarget(rt, 0); const ready = r.compileAsync(scene, cam); r.setRenderTarget(back); await ready; pace.start(); } // linked beside the main thread
    for (const [i, picture] of pictures.entries()) {
      const one = new THREE.Texture(picture); one.colorSpace = t.colorSpace; one.generateMipmaps = false; one.minFilter = one.magFilter = THREE.NearestFilter; one.needsUpdate = true; r.initTexture(one); await pace.rest('upload');
      m.uniforms.p.value = one; t.generateMipmaps = i === 4; const back = r.getRenderTarget(); r.setRenderTarget(rt, i); r.render(scene, cam); r.setRenderTarget(back); one.dispose(); picture.close(); await pace.rest('upload');
    }
    m.dispose(); quad.geometry.dispose(); return t;
  }
  async function leafAtlas(file: string) {
    const packed = await bmp(file);
    const mips: ImageBitmap[] = [];
    try {
      for (let size = packed.width, y = 0; size >= 1; y += size, size >>= 1) {
        mips.push(await createImageBitmap(packed, 0, y, size, size, {
          imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
        }));
      }
    } catch (error) {
      for (const mip of mips) mip.close();
      throw error;
    } finally {
      packed.close();
    }
    const texture = new THREE.Texture(mips[0]);
    // The WebGL uploader accepts ImageBitmap levels like other TexImageSource
    // values, though the Three.js declaration narrows this to canvas elements.
    texture.mipmaps = mips as unknown as THREE.Texture['mipmaps'];
    texture.colorSpace = THREE.NoColorSpace; // reflectance and numbers, not colours
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  }
  async function loadTextures() {
    const [g, f, mg, mf, bc, bn] = await Promise.all([
      leafAtlas('leaves_n.webp'), leafAtlas('leaves_ns.webp'), leafAtlas('leaves_m.webp'), leafAtlas('leaves_ms.webp'),
      barkBitmaps('c', phone ? 512 : 1024), barkBitmaps('n', phone ? 256 : 512),
    ]);
    return { g, f, mg, mf, bc, bn };
  }

  // ---- impostor bake -----------------------------------------------------------------------------------------------
  async function bake(pace: Pace): Promise<void> {
    const r = ctx.renderer, mk = (mode: number) => new THREE.ShaderMaterial({
      side: THREE.DoubleSide, vertexColors: true,
      uniforms: { uLeafG: { value: tex.mg }, uLeafF: { value: tex.mf }, uBarkC: { value: tex.bc }, uDir: { value: new THREE.Vector3() } },
      vertexShader: `attribute vec4 aInfo; attribute vec4 aOff; attribute vec4 aFace; uniform vec3 uDir; ${CARD_TURN} varying vec4 vTInfo; varying vec2 vTUv; varying vec3 vC; varying vec3 vN; void main(){ vTInfo=aInfo; vTUv=uv; vC=color; vN=normal; vec3 p=position; float size;
        if(aInfo.x<5.) p+=aOff.xyz*(min(1.,aOff.w)-1.); else if(aFace.w<.5) { vec3 o=cardTurn(aOff.xyz,aFace.xyz,uDir,.16,size); p+=o*size-aOff.xyz; }
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
      fragmentShader: `uniform sampler2D uLeafG, uLeafF; uniform sampler2DArray uBarkC;
        varying vec4 vTInfo; varying vec2 vTUv; varying vec3 vC; varying vec3 vN;
        ${LEAF_SEASON} ${LEAF_EDGE} ${LEAF_SAMPLE}
        void main(){
          float leaf = step(5., vTInfo.x);
          float phase = 1.;
          vec3 c;
          if (leaf > .5) {
            vec2 dx = dFdx(vTUv), dy = dFdy(vTUv);
            vec4 g = leafSample(uLeafG, vTUv, dx, dy); float id = leafSample(uLeafF, vTUv, dx, dy).r;
            if (leafBays(g.a, vTUv, dx, dy, vTInfo.w) < .5) discard;
            float twig = step(id, .05); phase = mix(.96 * seasonPhase(vTInfo.w, id), 1., twig);
            c = mix(vec3(1.), vec3(.07, .055, .04) * 2.4, twig) * min(1., pow(g.r * 2.38, 1.5) * (.3 + .85 * vTInfo.y) / 2.4);
          } else {
            c = texture(uBarkC, vec3(vTUv, floor(vTInfo.x + .5))).rgb * (.55 + .45 * vTInfo.y);
          }
          ${mode === 1 ? 'gl_FragColor = vec4(normalize(vN)*.5+.5, phase);' : 'gl_FragColor = vec4(pow(c*vC,vec3(1./2.2)),1.);'}
        }` });
    const mats = [mk(0), mk(1)], cam = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 400);
    const scene = new THREE.Scene(), mesh = new THREE.Mesh(undefined, mats[0]);
    scene.add(mesh);
    const rts = mats.map(() => new THREE.WebGLRenderTarget(FR * VIEWS, FR * NV, {
      samples: 4, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    }));
    // the renderer belongs to everybody: its state is lent for one piece of work at a time
    const oc = new THREE.Color(); let oa = 1, oac = true, prev: THREE.WebGLRenderTarget | null = null;
    const enter = (rt: THREE.WebGLRenderTarget) => { oa = r.getClearAlpha(); oac = r.autoClear; prev = r.getRenderTarget(); r.getClearColor(oc); r.autoClear = false; r.setClearColor(0x000000, 0); r.setRenderTarget(rt); };
    const leave = () => { r.setRenderTarget(prev); r.setClearColor(oc, oa); r.autoClear = oac; };
    for (let m = 0; m < mats.length; m++) {
      const rt = rts[m];
      rt.viewport.set(0, 0, rt.width, rt.height);
      rt.scissorTest = false;
      mesh.material = mats[m]; mesh.geometry = lo[0].geo;
      enter(rt); r.clear(); const ready = r.compileAsync(scene, cam); leave(); // the program is linked beside the main thread
      await ready; pace.start();
      rt.texture.generateMipmaps = false; // smaller sizes once at the end, not after each of 208 pictures
      for (let v = 0; v < NV; v++) {
        const b = lo[v];
        mesh.geometry = b.geo; cam.left = -b.w / 2; cam.right = b.w / 2; cam.top = b.h / 2; cam.bottom = -b.h / 2;
        cam.updateProjectionMatrix(); enter(rt);
        for (let k = 0; k < VIEWS; k++) {
          if (v === NV - 1 && k === VIEWS - 1) rt.texture.generateMipmaps = true;
          const psi = (k / VIEWS) * Math.PI * 2;
          cam.position.set(Math.sin(psi) * 100, b.h / 2, Math.cos(psi) * 100);
          cam.lookAt(0, b.h / 2, 0); cam.updateMatrixWorld(); mats[m].uniforms.uDir.value.set(Math.sin(psi), 0, Math.cos(psi));
          rt.viewport.set(k * FR, v * FR, FR, FR);
          rt.scissor.set(k * FR, v * FR, FR, FR); rt.scissorTest = true;
          r.setRenderTarget(rt); r.render(scene, cam);
        }
        leave(); await pace.rest('bake');
      }
      rt.scissorTest = false;
    }
    for (const m of mats) m.dispose();
    // The atlas is only read from here on. Its 4-sample colour and depth buffers (about 270 MB of graphics memory) were only for drawing into it: free them and keep the picture.
    for (const rt of rts) { const pr = ctx.renderer.properties.get(rt) as Record<string, any>, gl = ctx.renderer.getContext();
      if (pr.__webglMultisampledFramebuffer) { gl.deleteFramebuffer(pr.__webglMultisampledFramebuffer); pr.__webglMultisampledFramebuffer = undefined; }
      for (const r of pr.__webglColorRenderbuffer ?? []) if (r) gl.deleteRenderbuffer(r);
      pr.__webglColorRenderbuffer = undefined; if (pr.__webglDepthRenderbuffer) { gl.deleteRenderbuffer(pr.__webglDepthRenderbuffer); pr.__webglDepthRenderbuffer = undefined; }
      for (const r of [pr.__webglDepthbuffer].flat()) if (r) gl.deleteRenderbuffer(r);
      pr.__webglDepthbuffer = undefined;
      rt.samples = 0; rt.depthBuffer = false; }
    [atlasC, atlasN] = rts;
    for (const t of rts) t.texture.colorSpace = THREE.NoColorSpace;
  }
  function makeImpostorMaterial() {
    const frame = lo.map((b) => new THREE.Vector2(b.w, b.h));
    const m = new THREE.MeshStandardMaterial({ roughness: .95, metalness: 0, side: THREE.DoubleSide, ...COVERAGE }); m.customProgramCacheKey = () => 'treeimp';
    m.onBeforeCompile = (s) => {
      s.uniforms.uAlb = { value: atlasC.texture }; s.uniforms.uNrm = { value: atlasN.texture }; s.uniforms.uFrame = { value: frame }; s.uniforms.uL = uL; s.uniforms.uMs = uMs; s.uniforms.uNightI = ctx.uniforms.uNight; s.uniforms.uLampFar = uLampFar; s.uniforms.uLampCol = lampUniforms.uLampCol; s.uniforms.uFar = { value: new THREE.Vector2(FARFADE, FARMAX) };
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 iPos; attribute vec4 iScl; attribute vec4 iA; attribute vec4 iB; uniform vec2 uFrame[${NV}]; uniform vec2 uFar; uniform vec4 uL;
        varying vec2 vQ; varying vec4 vFr; varying vec4 vIA; varying vec4 vIB; varying float vDist; varying float vYaw; varying float vHt;`)
        .replace('#include <begin_vertex>', 'vec3 transformed = position;')
        .replace('#include <project_vertex>', `
        vec3 dv = cameraPosition - iPos.xyz; vDist = length(dv); vec2 tc = dv.xz / max(1e-4, length(dv.xz)); int vi = int(iScl.z + .5);
        float psi = atan(dv.x, dv.z) - iPos.w, f = psi / 6.2831853 * ${VIEWS}.; f = f - ${VIEWS}. * floor(f / ${VIEWS}.); float i0 = floor(f);
        vFr = vec4(i0, mod(i0 + 1., ${VIEWS}.), f - i0, iScl.z); vQ = uv; vIA = iA; vIB = iB; vYaw = iPos.w; vHt = position.y * uFrame[int(iScl.z + .5)].y * iScl.y;
        // From steep angles the card leans back toward the camera, so a crown seen from above is a crown and not an edge-on sliver.
        float tilt = min(atan(dv.y, max(1e-3, length(dv.xz))), 1.22) * .9; vec3 cu = vec3(-tc.x * sin(tilt), cos(tilt), -tc.y * sin(tilt));
        vec3 wp = iPos.xyz + vec3(tc.y, 0., -tc.x) * (position.x * uFrame[vi].x * iScl.x) + cu * (position.y * uFrame[vi].y * iScl.y);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.); gl_Position = projectionMatrix * mvPosition;
        if (vDist < uL.z || vDist > uFar.y) gl_Position = vec4(2., 2., 2., 1.);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D uAlb, uNrm; uniform vec4 uL; uniform vec2 uFar; uniform float uNightI;
        varying vec2 vQ; varying vec4 vFr; varying vec4 vIA; varying vec4 vIB; varying float vDist; varying float vYaw; varying float vHt; uniform vec3 uLampCol; ${LAMP_HEIGHT} ${DITHER} ${LEAF_SEASON}`)
        .replace('#include <map_fragment>', `
        float row = vFr.w, W = vFr.z; vec2 q0 = vec2((vFr.x + vQ.x) / ${VIEWS}., (row + vQ.y) / ${NV}.), q1 = vec2((vFr.y + vQ.x) / ${VIEWS}., (row + vQ.y) / ${NV}.);
        vec2 dx = dFdx(q0), dy = dFdy(q0);
        vec4 a0 = texture2D(uAlb, q0), a1 = texture2D(uAlb, q1);
        float alpha = mix(a0.a, a1.a, W); alpha *= 1. + smoothstep(300., 1500., vDist) * .7;
        float covA = cover(clamp((alpha - .5) / max(fwidth(alpha), .1) + .5, 0., 1.), smoothstep(uL.z, mix(uL.z, uL.w, .5), vDist) * (1. - smoothstep(uFar.x, uFar.y, vDist)), 0.); if (covA <= 0.) discard;
        vec4 n0 = textureGrad(uNrm,q0,dx,dy), n1 = textureGrad(uNrm,q1,dx,dy);
        float cover0 = max(.0001, a0.a), cover1 = max(.0001, a1.a);
        float weight = a1.a * W / max(.0001, mix(a0.a, a1.a, W));
        vec3 tn = normalize(mix(n0.rgb/cover0, n1.rgb/cover1, weight) * 2. - 1.);
        vec3 nw = vec3(cos(vYaw) * tn.x + sin(vYaw) * tn.z, tn.y, -sin(vYaw) * tn.x + cos(vYaw) * tn.z);
        float leafy0 = step(n0.a / cover0, .975), leafy1 = step(n1.a / cover1, .975);
        vec3 c0 = pow(clamp(a0.rgb/cover0, 0., 1.), vec3(2.2)), c1 = pow(clamp(a1.rgb/cover1, 0., 1.), vec3(2.2));
        if (leafy0 > .5) c0 *= leafTint(n0.a/(cover0*.96), .5, vIA, vIB, 0.) * 2.4;
        if (leafy1 > .5) c1 *= leafTint(n1.a/(cover1*.96), .5, vIA, vIB, 0.) * 2.4;
        vec3 c = mix(c0,c1,weight); diffuseColor = vec4(c, covA); gThin = .8; gFlat = max(.01, vQ.y); `)
        .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + LEAF_LIGHT).replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + LEAF_MATTE)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(nw, 0.)).xyz);')
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= 1. - .3 * uNightI;   // N3: far crowns were lighter than near ones at night
        float tAo = .6; reflectedLight.indirectDiffuse *= .84 * ${SKY};
        ${SUN_THROUGH}
        if (uLampFar > 0. && vIA.y > 0.) reflectedLight.indirectDiffuse += uLampCol * vIA.y * uLampFar * lampHeight(vHt) * .8 * RECIPROCAL_PI * material.diffuseContribution;`);
    };
    return m;
  }

  // ---- per-tree derivation ----------------------------------------------------------------------------------------------
  async function loadTrees(pace: Pace): Promise<void> {
    const buf = await (await fetch(TEX + 'trees.bin')).arrayBuffer(), n = new Uint32Array(buf, 0, 1)[0]; pace.start(); N = n; let o = 4;
    X = new Float32Array(buf.slice(o, o + 4 * n)); o += 4 * n; Z = new Float32Array(buf.slice(o, o + 4 * n)); o += 4 * n; const h16 = new Uint16Array(buf.slice(o, o + 2 * n)); o += 2 * n; const r16 = new Uint16Array(buf.slice(o, o + 2 * n)); o += 2 * n; const sp = new Uint8Array(buf, o, n), fl = new Uint8Array(buf, o + n, n);
    Hh = new Float32Array(n); Rr = new Float32Array(n); Y = new Float32Array(n).fill(NaN); VAR = new Int8Array(n); YAW = new Float32Array(n); SX = new Float32Array(n); SY = new Float32Array(n); IA = new Float32Array(n * 4); IB = new Float32Array(n * 4); TRK = new Float32Array(n);
    const named = ctx.index.species.map(classify), sw = U_W.reduce((a, b) => a + b, 0);
    for (let i = 0; i < n; i++) {
      if ((i & 2047) === 0) await pace.rest('list');
      const pq = (Math.imul(Math.round(X[i] * 100), 73856093) ^ Math.imul(Math.round(Z[i] * 100), 19349663)) >>> 8; // look drawn from the place, not the row: a tree keeps its look when others leave the list
      const h = h16[i] / 100, r = r16[i] / 100, rn = hash32(pq * 7 + 1), rn2 = hash32(pq * 13 + 5), rn3 = hash32(pq * 29 + 11), x = X[i], z = Z[i]; Hh[i] = h; Rr[i] = r; YAW[i] = rn * 6.2832;
      let hab: number, amt: number, form: 0 | 1 | undefined, ft: [number, number, number], gt: [number, number, number] = [1, 1, 1];
      if (sp[i] && named[sp[i] - 1]) { const c = named[sp[i] - 1]; hab = c.h; amt = c.amt * (.45 + 1.7 * rn3 * rn3 + .4 * rn3); ft = c.ft; gt = c.gt; form = c.form; }
      else if (fl[i] & 1) { hab = r / h < .22 ? 8 : 9; amt = 0; ft = YEL; }
      else if (x > 65 && x < 137 && z > 110 && z < 400) { hab = rn2 < .6 ? 2 : 0; amt = hab === 2 ? .06 : .08; ft = hab === 2 ? YEL : RUS; } // Main Quad: its famous elm and oak rows (assumption, data has no species here)
      else { // unknown species: weighted draw, shifted by height and crown slenderness
        const q = r / Math.max(1, h), w = U_W.map((v, k) => v * (h < 8 ? (k === 7 || k === 12 ? 6 : .25) : 1) * (q < .2 && h > 8 ? (k === 3 || k === 5 || k === 8 || k === 10 ? 3 : .7) : 1) * (q > .49 && k >= 8 && k <= 10 ? 0 : 1) /* 95 % of the surveyed conifers are slimmer than that */ * (q > .45 ? (k === 0 || k === 6 || k === 4 || k === 2 ? 2.2 : .6) : 1)), tw = w.reduce((a, b) => a + b, 0); let u = rn2 * tw; hab = 0; for (let k = 0; k < w.length; k++) { u -= w[k]; if (u <= 0) { hab = k; break; } } if (hab === 6) hab = 0; // pale plane trees only where the survey names one
        amt = U_AMT[hab] * (.4 + 2 * rn3 * rn3 + .4 * rn3); ft = U_FT[hab]; void sw;
      }
      if (hab < 0 || h < 2.5) { VAR[i] = -1; continue; }
      const H = HABITS[hab], v = hab * 2 + (form ?? (hash32(pq * 3 + 9) < .5 ? 0 : 1)); VAR[i] = v;
      // measured height / crown radius scale the habit's reference tree; clamped so a lidar outlier cannot make a ribbon or a pancake
      SY[i] = Math.min(2.6, Math.max(.3, h / H.H)); SX[i] = Math.min(3.6, Math.max(.35, (r || H.R * .6) / H.R * (.97 + .12 * rn3))); TRK[i] = trunkRadius(h, SX[i] * H.R);
      const a = Math.min(.9, amt), j = .84 + .32 * hash32(pq * 17 + 3), w = (hash32(pq * 41 + 7) - .5) * .24, k4 = i * 4, g = GREEN[hab]; // lighter and darker, yellower and bluer neighbours
      IA[k4] = a; IA[k4 + 1] = 0 /* light of street lamps, see lampsOf */; IA[k4 + 2] = g[0] * gt[0] * j * (1 + w); IA[k4 + 3] = g[1] * gt[1] * j; IB[k4] = g[2] * gt[2] * j * (1 - w); if (H.forms) IB[k4 + 1] = IB[k4 + 2] = IB[k4 + 3] = 0; /* see waysOf */ else { IB[k4 + 1] = ft[0] * (.9 + .2 * rn); IB[k4 + 2] = ft[1] * (.75 + .5 * rn2); IB[k4 + 3] = ft[2]; }
    }
    // Only collision data belongs to streamed tiles. Rendering also covers the trees beyond them.
    const gl = new Map<number, number[]>(), cl = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      if ((i & 4095) === 0) await pace.rest('grid');
      if (VAR[i] < 0) continue;
      const gk = gridKey(Math.floor(X[i] / 64), Math.floor(Z[i] / 64));
      const ck = tileKey(Math.floor(X[i] / T), Math.floor(Z[i] / T));
      for (const [map, key] of [[gl, gk], [cl, ck]] as const) {
        let indices = map.get(key);
        if (!indices) map.set(key, indices = []);
        indices.push(i);
      }
    }
    for (const [k, a] of gl) grid.set(k, Int32Array.from(a));
    for (const [k, a] of cl) cells.set(k, Int32Array.from(a));
  }
  const groundY = (i: number) => { let y = Y[i]; if (y !== y) Y[i] = y = ctx.heights.at(X[i], Z[i]) + .1; return y; };

  /** Conifers beside a way: how far from the trunk the nearest road, drive or path begins, in twelve directions, 6 bits each in steps of 15 cm (63: none near). Written when the map piece under the tree is there; evergreens have no autumn colour, so its place (IB.yzw) is free. */
  let waysOk = new Uint8Array(0); const isWay = (c: number) => c <= 6;
  function waysOf(t: TileData) {
    if (!waysOk.length) waysOk = new Uint8Array(N); let changed = false;
    const near = (x: number, z: number) => ctx.tiles.has(Math.floor(x / T) + '_' + Math.floor(z / T));
    for (let tx = t.tx - 1; tx <= t.tx + 1; tx++) for (let tz = t.tz - 1; tz <= t.tz + 1; tz++) for (const i of cells.get(tileKey(tx, tz)) ?? []) {
      if (waysOk[i] === 2 || !HABITS[VAR[i] >> 1].forms) continue; const x = X[i], z = Z[i], R = Math.min(9.4, SX[i] * HABITS[VAR[i] >> 1].R + 1.2); if (!near(x, z)) continue;
      const full = near(x - R, z - R) && near(x + R, z + R) && near(x - R, z + R) && near(x + R, z - R); if (waysOk[i] && !full) continue;
      const d = new Float64Array(12).fill(63);
      for (let a = 0; a < 48; a++) { const c = Math.cos(a / 48 * 6.283185), s = Math.sin(a / 48 * 6.283185), k = Math.round(a / 4) % 12; for (let q = 1; q * .15 <= R && q < d[k]; q++) if (isWay(ctx.surfaceAt(x + c * q * .15, z + s * q * .15))) d[k] = q; }
      let up = 0; const y = groundY(i), e = d.slice(); // a way beside the bough counts too, as far along the bough as it lies (a bough with its needles is a metre wide)
      for (let k = 0; k < 12; k++) if (e[k] < 63) { const c = Math.cos(k / 6 * Math.PI), s = Math.sin(k / 6 * Math.PI); for (let q = e[k]; q * .15 <= R; q += 5) up = Math.max(up, ctx.groundAt(x + c * q * .15, z + s * q * .15) - y);
        for (const o of [-3, -2, -1, 1, 2, 3]) if (e[k] * .15 * Math.sin(Math.abs(o) / 6 * Math.PI) < .55) { const n = (k + o + 12) % 12; d[n] = Math.min(d[n], Math.max(1, Math.floor(e[k] * Math.cos(o / 6 * Math.PI)))); } }
      for (let j = 0; j < 3; j++) IB[i * 4 + 1 + j] = (d[j * 4] + 64 * d[j * 4 + 1] + 4096 * d[j * 4 + 2] + 262144 * d[j * 4 + 3]) * (j && (up > (j > 1 ? .55 : .05) && (j > 1 || up <= .55 || up > 1.05)) ? -1 : 1);
      waysOk[i] = full ? 2 : 1; changed = true;
    }
    if (changed) { for (const v of [16, 17, 18, 19, 20, 21]) for (const b of [l0[v], l1[v]]) b?.slots.fill(-1); haveView = false; }
  }
  // ---- visible and shadow instance lists ----------------------------------------------------------------------------
  function makeBatch(g: THREE.BufferGeometry, cap: number, mat: THREE.Material, triangles: number, shadow = false): Batch {
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
    if (!shadow) g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const mesh = new THREE.InstancedMesh(g, mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = shadow;
    mesh.castShadow = shadow;
    mesh.receiveShadow = !shadow;
    sc.add(mesh);
    return { mesh, slots: new Int32Array(cap).fill(-1), list: [], triangles };
  }
  /** depth-only twin of a colour batch: same geometry, same instance buffers, drawn first */
  function addPrepass(batch: Batch, mat: THREE.Material) {
    const twin = new THREE.InstancedMesh(batch.mesh.geometry, mat, batch.mesh.instanceMatrix.count);
    twin.instanceMatrix = batch.mesh.instanceMatrix; twin.count = 0; twin.visible = false; twin.frustumCulled = false; twin.castShadow = false; twin.receiveShadow = false; twin.renderOrder = 5; batch.mesh.renderOrder = 6; batch.pre = twin; sc.add(twin);
  }
  const matrix = new THREE.Matrix4();
  function syncBatch(batch: Batch, shadow = false) {
    const { mesh, slots, list } = batch, count = Math.min(list.length, slots.length);
    const a = mesh.geometry.getAttribute('iA') as THREE.InstancedBufferAttribute;
    const b = mesh.geometry.getAttribute('iB') as THREE.InstancedBufferAttribute | undefined;
    let first = count, last = -1, firstMatrix = count, lastMatrix = -1;
    for (let slot = 0; slot < count; slot++) {
      const i = list[slot], offset = slot * 4, src = i * 4;
      const fade = shadow ? shadowOpacity[i] : 0;
      const changed = slots[slot] !== i;
      if (changed) {
        slots[slot] = i;
        const c = Math.cos(YAW[i]) * SX[i], s = Math.sin(YAW[i]) * SX[i];
        matrix.set(c, 0, s, X[i], 0, SY[i], 0, groundY(i), -s, 0, c, Z[i], 0, 0, 0, 1);
        mesh.setMatrixAt(slot, matrix);
        firstMatrix = Math.min(firstMatrix, slot);
        lastMatrix = slot;
      }
      if (!changed && (!shadow || (a.array as Float32Array)[offset + 3] === fade)) continue;
      if (b) {
        a.setXYZW(slot, IA[src], IA[src + 1], IA[src + 2], IA[src + 3]);
        b.setXYZW(slot, IB[src], IB[src + 1], IB[src + 2], IB[src + 3]);
      } else {
        a.setXYZW(slot, IA[src], IA[src + 1], VAR[i], fade);
      }
      first = Math.min(first, slot);
      last = slot;
    }
    mesh.count = count;
    mesh.visible = count > 0;
    if (batch.pre) { batch.pre.count = count; batch.pre.visible = count > 0 && prepassOn; }
    if (lastMatrix >= firstMatrix) {
      mesh.instanceMatrix.addUpdateRange(firstMatrix * 16, (lastMatrix - firstMatrix + 1) * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (last >= first) {
      for (const attr of b ? [a, b] : [a]) {
        attr.addUpdateRange(first * 4, (last - first + 1) * 4);
        attr.needsUpdate = true;
      }
    }
    list.length = 0;
  }

  let shadowOpacity: Float32Array;
  function setBounds(i: number, local: THREE.Sphere, y: number) {
    const sx = SX[i], yaw = YAW[i], c = Math.cos(yaw), s = Math.sin(yaw), center = local.center;
    bounds.center.set(X[i] + (c * center.x + s * center.z) * sx, y + center.y * SY[i], Z[i] + (c * center.z - s * center.x) * sx);
    // Wind displaces the reference model in local space before scaling.
    bounds.radius = (local.radius + 1.15) * Math.max(sx, SY[i]);
  }
  function rebuildNear(camera: THREE.PerspectiveCamera, colourDirty: boolean, shadowDirty: boolean) {
    const p = camera.position, radius = shadowDirty ? shadowEnd : L1END;
    const x0 = Math.floor((p.x - radius) / 64), x1 = Math.floor((p.x + radius) / 64);
    const z0 = Math.floor((p.z - radius) / 64), z1 = Math.floor((p.z + radius) / 64);
    const cascade = shadowDirty && sun ? (sched && !sched.far ? [sun.shadow.getFrustum(0)] : [sun.shadow.getFrustum(0), sun.shadow.getFrustum(1)]) : [];
    const lod0End2 = L0END ** 2, lod1Start2 = L1START ** 2, lod1End2 = L1END ** 2, radius2 = radius ** 2;
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const indices = grid.get(gridKey(x, z));
      if (!indices) continue;
      for (const i of indices) {
        const flat2 = (X[i] - p.x) ** 2 + (Z[i] - p.z) ** 2;
        if (flat2 >= radius2) continue;
        const v = VAR[i], y = groundY(i);
        if (colourDirty) {
          // Use the same distance to the trunk origin as the colour shader's cross-fade.
          const dist2 = flat2 + (y - p.y) ** 2;
          if (dist2 < lod0End2) {
            setBounds(i, built[v].geo.boundingSphere!, y);
            if (viewFrustum.intersectsSphere(bounds)) l0[v].list.push(i);
          }
          if (dist2 > lod1Start2 && dist2 < lod1End2) {
            setBounds(i, lo[v].geo.boundingSphere!, y);
            if (viewFrustum.intersectsSphere(bounds)) l1[v].list.push(i);
          }
        }
        if (shadowDirty && flat2 < shadowEnd ** 2) {
          // Casters outside the rider's view can still throw long shadows across the road.
          setBounds(i, shadowTable.bounds[v], y);
          shadowOpacity[i] = 1 - .51 * THREE.MathUtils.smoothstep(Math.sqrt(flat2), shadowFade, shadowEnd);
          for (let c = 0; c < cascade.length; c++) if (cascade[c].intersectsSphere(bounds)) shadows[c].list.push(i);
        }
      }
    }
    if (colourDirty) {
      for (const batch of l0) syncBatch(batch);
      for (const batch of l1) syncBatch(batch);
    }
    if (shadowDirty) for (let c = 0; c < shadows.length; c++) if (c < cascade.length) syncBatch(shadows[c], true); // a skipped far cascade keeps its last list
  }

  // ---- street lamps on trees beyond the light buffer -------------------------------------------------------------------------
  const lampDone = new Set<string>(), farAt = new Map<number, { a: THREE.InstancedBufferAttribute; start: number }>();
  /** The lamps of one tile, once: every tree within 24 m gets their light as one number (same fall-off as LAMP_VS, taken half way into the crown). Only at night, one tile per call. */
  function lampsOf(recs: Map<string, { lamps: Float32Array }>) {
    for (const [key, { lamps }] of recs) {
      if (lampDone.has(key)) continue; lampDone.add(key); if (!lamps.length) continue;
      const cellsLit = new Set<number>(), p = ctx.camera.position; let near = false;
      for (let k = 0; k < lamps.length; k += 4) {
        const lx = lamps[k], ly = lamps[k + 1], lz = lamps[k + 2], w = lamps[k + 3];
        for (let x = Math.floor((lx - 24) / 64); x <= Math.floor((lx + 24) / 64); x++) for (let z = Math.floor((lz - 24) / 64); z <= Math.floor((lz + 24) / 64); z++) for (const i of grid.get(gridKey(x, z)) ?? []) {
          const flat = Math.hypot(X[i] - lx, Z[i] - lz); if (flat > 24) continue;
          const d = Math.max(1, flat - .5 * SX[i] * HABITS[VAR[i] >> 1].R), up = ly - (groundY(i) + Math.min(6, .55 * Hh[i])), r2 = d * d + up * up;
          IA[i * 4 + 1] += 2.5 * w / (2 + .1 * r2) * .62 * Math.exp(-.115 * Math.sqrt(r2)) * .7;
          cellsLit.add(tileKey(Math.floor(X[i] / T), Math.floor(Z[i] / T))); near ||= Math.abs(X[i] - p.x) < L1END && Math.abs(Z[i] - p.z) < L1END;
        }
      }
      for (const c of cellsLit) { const at = farAt.get(c), list = cells.get(c); if (!at || !list) continue; list.forEach((i, j) => at.a.setY(at.start + j, IA[i * 4 + 1])); at.a.addUpdateRange(at.start * 4, list.length * 4); at.a.needsUpdate = true; }
      if (near) { for (const b of l1) b.slots.fill(-1); haveView = false; }
      return;
    }
  }

  // ---- far impostor batches ------------------------------------------------------------------------------------------------
  const quad = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, -.5, 1, 0, .5, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); g.setIndex([0, 1, 2, 1, 3, 2]); return g; })();
  async function buildFar(pace: Pace) {
    // Group nearby tiles into 1 km blocks. Each block is still culled and far cards still fade by tree.
    const blocks = new Map<string, [number, Int32Array][]>();
    for (const [key, indices] of cells) {
      const x = Math.floor(key / 1024) - 512, z = key % 1024 - 512;
      const k = `${Math.floor(x / 4)}_${Math.floor(z / 4)}`;
      let block = blocks.get(k);
      if (!block) blocks.set(k, block = []);
      block.push([key, indices]);
    }
    const edge = new THREE.Vector3();
    for (const block of blocks.values()) {
      await pace.rest('far');
      const n = block.reduce((sum, [, indices]) => sum + indices.length, 0), starts: [number, number][] = [];
      const g = new THREE.InstancedBufferGeometry(), box = new THREE.Box3();
      const pos = new Float32Array(n * 4), scl = new Float32Array(n * 4), ia = new Float32Array(n * 4), ib = new Float32Array(n * 4);
      g.index = quad.index;
      for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, quad.getAttribute(name));
      let offset = 0;
      for (const [key, indices] of block) { starts.push([key, offset / 4]); for (const i of indices) {
        const x = X[i], y = groundY(i), z = Z[i], model = lo[VAR[i]], r = SX[i] * model.w / 2;
        pos.set([x, y, z, YAW[i]], offset);
        scl.set([SX[i], SY[i], VAR[i], 0], offset);
        for (let j = 0; j < 4; j++) { ia[offset + j] = IA[i * 4 + j]; ib[offset + j] = IB[i * 4 + j]; }
        const lean = SY[i] * model.h * .9;
        box.expandByPoint(edge.set(x - r - lean, y, z - r - lean));
        box.expandByPoint(edge.set(x + r + lean, y + SY[i] * model.h, z + r + lean));
        offset += 4;
      } }
      for (const [name, data] of [['iPos', pos], ['iScl', scl], ['iA', ia], ['iB', ib]] as const) {
        g.setAttribute(name, new THREE.InstancedBufferAttribute(data, 4));
      }
      for (const [key, start] of starts) farAt.set(key, { a: g.getAttribute('iA') as THREE.InstancedBufferAttribute, start });
      g.instanceCount = n;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(g, impostorMat);
      mesh.intersectsFrustum = (frustum) => frustum.intersectsBox(box);
      sc.add(mesh);
      far.push({ mesh, box });
    }
  }

  /** trees that drop leaves within r of a point */
  function droppers(x: number, z: number, r: number, out: Dropper[]) {
    for (let gx = Math.floor((x - r) / 64); gx <= Math.floor((x + r) / 64); gx++) for (let gz = Math.floor((z - r) / 64); gz <= Math.floor((z + r) / 64); gz++) for (const i of grid.get(gridKey(gx, gz)) ?? []) {
      const d = DROP[VAR[i] >> 1]; if (d[0] < 0 || (X[i] - x) ** 2 + (Z[i] - z) ** 2 > r * r) continue;
      out.push({ x: X[i], z: Z[i], r: SX[i] * HABITS[VAR[i] >> 1].R, h: Hh[i], kind: d[0], size: d[1], amt: IA[i * 4], rgb: [IB[i * 4 + 1], IB[i * 4 + 2], IB[i * 4 + 3]] });
    }
  }
  let litter: ReturnType<typeof createLitter> | undefined;
  const farDistance = new THREE.Vector3();
  function prepareFrame(camera: THREE.PerspectiveCamera) {
    const colourDirty = !haveView || !lastView.equals(camera.matrixWorld) || !lastProjection.equals(camera.projectionMatrix);
    if (colourDirty) {
      haveView = true;
      lastView.copy(camera.matrixWorld);
      lastProjection.copy(camera.projectionMatrix);
      projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      viewFrustum.setFromProjectionMatrix(projectionView, camera.coordinateSystem, camera.reversedDepth);
      for (const { mesh, box } of far) {
        farDistance.copy(camera.position).clamp(box.min, box.max);
        mesh.visible = farDistance.distanceToSquared(camera.position) <= FARMAX ** 2;
      }
    }
    const maps = ctx.renderer.shadowMap;
    const shadowDirty = !!sun?.castShadow && maps.enabled && (maps.autoUpdate || maps.needsUpdate) && (sun.shadow.autoUpdate || sun.shadow.needsUpdate);
    if (shadowDirty && sun) {
      // Use the same cascade frusta as Three's shadow traversal.
      sun.shadow.updateMatrices(sun, camera);
    }
    if (colourDirty || shadowDirty) rebuildNear(camera, colourDirty, shadowDirty);
    // the free tube to the rider: chase view only (first person sits in his head, a free camera is far away)
    const chest = farDistance.copy(ctx.player.pos); chest.y += 1; chest.applyMatrix4(camera.matrixWorldInverse); const away = chest.length(), chase = away > 1.6 && away < 14;
    uRide.value.set(chest.x, chest.y, chest.z, chase ? 1.5 : 0); uNear.value.set(chase ? 1.3 : .5, chase ? 3.8 : 1.8);
  }

  /** Chain onto whatever scene hook is installed now. Once per rendered frame, even if another system chained us twice. */
  let preparedFrame = -1;
  function hookRender() {
    const next = sc.onBeforeRender;
    prepare = (...args) => {
      next.apply(sc, args);
      if (args[2] !== ctx.camera) return;
      const frame = args[0].info.render.frame;
      if (frame === preparedFrame) return;
      preparedFrame = frame;
      { const rt = args[3] as unknown as THREE.WebGLRenderTarget | null; uPixel.value = .5 * 2 * Math.tan(ctx.camera.fov * Math.PI / 360) / (rt?.height ?? ctx.renderer.domElement.height); }
      uMs.value = (args[3] as unknown as THREE.WebGLRenderTarget | null)?.samples ?? 0;
      uLampOn.value = lampUniforms.uLamps.value.some((l) => l.w > 0) ? 1 : 0;
      prepareFrame(ctx.camera);
    };
    sc.onBeforeRender = prepare;
  }
  const count = (batches: Batch[]) => batches.reduce((sum, b) => sum + b.mesh.count, 0);
  const triangles = (batches: Batch[]) => batches.reduce((sum, b) => sum + b.mesh.count * b.triangles, 0);
  return {
    name: 'trees',
    async init() {
      const t0 = performance.now();
      // The models are built while the pictures come over the network. Everything is there before init ends, so no tree appears after Start.
      const pace = createPace(), files = Promise.all([loadTextures(), loadTrees(createPace(5, pace.longest))]); files.catch(() => {}); // reported by the await below
      for (let v = 0; v < NV; v++) {
        built.push(await pace.run('model', growTree(HABITS[v >> 1], 1000 + v * 7919, 0)));
        lo.push(await pace.run('model', growTree(HABITS[v >> 1], 1000 + v * 7919, 1, built[v])));
      }
      shadowTable = await pace.run('shadow', makeShadowTable(built));
      const [pictures] = await files; pace.start();
      tex = { ...pictures, bc: await barkLayers(pictures.bc, true, pace), bn: await barkLayers(pictures.bn, false, pace) };
      for (const t of [tex.g, tex.f, tex.mg, tex.mf]) { ctx.renderer.initTexture(t); await pace.rest('upload'); }
      await bake(pace);
      impostorMat = makeImpostorMaterial();
      colourMaterials.push(treeMaterial(0), treeMaterial(1), impostorMat);
      prepassMats = [prepassMaterial(0), prepassMaterial(1)]; colourMaterials.push(...prepassMats);
      /** auto-quality "balanced" level: full-detail trees only to 24 m (mid cards from 19 m), far shadows every 8th pass */
      (ctx as any).treeBalance = (on: boolean) => { L0END = (on ? 24 : 31) * RS * NEAR; L1START = (on ? 18 : 24.5) * RS * NEAR; uL.value.set(L1START, L0END, uL.value.z, uL.value.w); if (sched) sched.every = on ? 8 : 4; haveView = false; };
      (ctx as any).treePrepass = (on: boolean) => { prepassOn = on; for (const b of [...l0, ...l1]) { b.pre!.visible = on && b.mesh.count > 0; } for (const m of colourMaterials.slice(0, 2)) {
        // the depth pass has written exactly the covered samples, and both passes compute the same position (invariant): the lit pass needs no cut-out of its own, only EQUAL depth, and hidden leaves are never shaded
        m.depthWrite = !on; m.depthFunc = on ? THREE.EqualDepth : THREE.LessEqualDepth; m.alphaToCoverage = !on; m.defines = { ...m.defines, STANDARD: '' }; if (on) m.defines.TPRE = ''; else delete m.defines.TPRE; m.needsUpdate = true; } };
      for (let v = 0; v < NV; v++) {
        l0.push(makeBatch(built[v].geo, 700, colourMaterials[0], built[v].tris));
        l1.push(makeBatch(lo[v].geo, 1800, colourMaterials[1], lo[v].tris));
        addPrepass(l0[v], prepassMats[0]); addPrepass(l1[v], prepassMats[1]); await pace.rest('batch');
      }
      (ctx as any).treePrepass(prepassOn);
      await buildFar(pace); await pace.rest('far');
      litter = createLitter(ctx, TEX + 'litter.webp', droppers);
      sun = sc.children.find((o): o is SunLight => o instanceof SunLight);
      if (sun) {
        const shadow = sun.shadow;
        if (new URLSearchParams(location.search).get('shs') !== '0') { sched = scheduleCascades(ctx.renderer, sun, 4); (ctx as any).shadowSched = (on: boolean) => { sched!.enabled = on; }; }
        shadowDepth = treeShadowDepth(shadowTable.texture, tex.g, treeTime, uWindT);
        shadowMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, alphaTest: .5 });
        shadowOpacity = new Float32Array(N);
        // A radius of 172 m can span at most seven 64 m grid cells on either axis.
        const cap = Array.from(grid.values(), (indices) => indices.length).sort((a, b) => b - a).slice(0, 49).reduce((a, b) => a + b, 0);
        for (let c = 0; c < shadow.getViewportCount(); c++) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SHADOW_TRIS * 9), 3));
          const batch = makeBatch(g, cap, shadowMat, SHADOW_TRIS, true);
          batch.mesh.customDepthMaterial = shadowDepth;
          // These meshes are traversed only by their own shadow cascade.
          batch.mesh.intersectsFrustum = (frustum) => frustum === shadow.getFrustum(c);
          shadows.push(batch); await pace.rest('batch');
        }
      }
      hookRender(); await pace.rest('batch');
      (window as any).__treeAtlas = [atlasC, atlasN];
      (window as any).__trees = {
        /** longest piece of work without a pause while the trees were prepared, ms */ pace: pace.longest,
        pick(hab: number, near: number[], minH = 9) {
          let b = -1, bd = 1e12;
          for (let i = 0; i < N; i++) if (VAR[i] >> 1 === hab && VAR[i] >= 0 && Hh[i] > minH) {
            const d = (X[i] - near[0]) ** 2 + (Z[i] - near[1]) ** 2;
            if (d < bd) { bd = d; b = i; }
          }
          return b < 0 ? null : [X[b], Z[b], Hh[b], Rr[b]];
        },
        /** for tests: all conifers, [x, z, height, crown radius, model, yaw] */ conifers: () => { const o: number[][] = []; for (let i = 0; i < N; i++) if (VAR[i] >= 0 && HABITS[VAR[i] >> 1].forms) o.push([X[i], Z[i], Hh[i], SX[i] * HABITS[VAR[i] >> 1].R, VAR[i], YAW[i], IB[i * 4 + 1], IB[i * 4 + 2], IB[i * 4 + 3]]); return o; },
        /** for tests: the near models */ models: built,
        /** for tests: where the levels change, m */ levels(a: number, b: number, c: number, d: number) { L1START = a; L0END = b; L2START = c; L1END = d; uL.value.set(a, b, c, d); haveView = false; },
        stats() {
          const visibleFar = far.filter(({ mesh }) => mesh.visible && mesh.intersectsFrustum(viewFrustum));
          return {
            n0: count(l0), n1: count(l1), tris0: triangles(l0), tris1: triangles(l1),
            impostorInstances: visibleFar.reduce((sum, { mesh }) => sum + mesh.geometry.instanceCount, 0),
            calls0: l0.filter((b) => b.mesh.visible).length, calls1: l1.filter((b) => b.mesh.visible).length,
            impostorCalls: visibleFar.length, shadowInstances: shadows.map((b) => b.mesh.count),
            shadowTriangles: shadows.map((b) => b.mesh.count * b.triangles),
            l0tri: built.map((x) => x.tris + '/' + x.wood), l0w: built.map((x) => +(x.w / 2 / 1.04).toFixed(1)), l0hr: built.map((x, v) => +HABITS[v >> 1].R.toFixed(1)), l1tri: lo.map((x) => x.tris + '/' + x.wood),
          };
        },
      };
      console.info(`[trees] init ${(performance.now() - t0) | 0} ms, ${N} trees, variants ${NV}`);
    },
    onTile(t: TileData) {
      waysOf(t);
      const indices = cells.get(tileKey(t.tx, t.tz));
      if (!indices) return;
      const circles: number[] = [];
      for (const i of indices) if (Hh[i] > 3.5 && TRK[i] > .04) circles.push(X[i], Z[i], TRK[i]);
      ctx.solids.addCircles(t.key, 'trees', circles);
    },
    offTile(t: TileData) { ctx.solids.remove(t.key, 'trees'); },
    update() {
      // far.ts installs its own scene hook when its init finishes, which can drop ours; take the chain back whenever that happens.
      if (prepare && sc.onBeforeRender !== prepare) hookRender();
      if (!(globalThis as any).CUSettings?.reduceMotion) {
        treeTime.value = ctx.uniforms.uTime.value;
        uWindT.value = ctx.uniforms.uWind.value;
      }
      litter?.update();
      const dark = ctx.uniforms.uNight.value; uLampFar.value = THREE.MathUtils.smoothstep(dark, .08, .4); // as the lamps themselves (props.ts)
      if (dark > .08) lampsOf((window as any).PROPS?.recs ?? new Map());
    },
    dispose() {
      if (sc.onBeforeRender === prepare) sc.onBeforeRender = previousPrepare;
      for (const t of ctx.tiles.values()) ctx.solids.remove(t.key, 'trees');
      for (const { mesh, pre } of [...l0, ...l1, ...shadows]) { sc.remove(mesh); if (pre) { sc.remove(pre); pre.dispose(); } mesh.geometry.dispose(); mesh.dispose(); }
      for (const { mesh } of far) { sc.remove(mesh); mesh.geometry.dispose(); }
      quad.dispose(); litter?.dispose();
      for (const m of colourMaterials) m.dispose();
      shadowMat?.dispose();
      shadowDepth?.dispose();
      shadowTable?.texture.dispose();
      atlasC?.dispose();
      atlasN?.dispose();
      if (tex) for (const t of Object.values(tex)) {
        t.dispose();
        for (const mip of t.mipmaps) if (mip instanceof ImageBitmap) mip.close();
      }
      if (typeof window !== 'undefined') {
        delete (window as any).__trees;
        delete (window as any).__treeAtlas;
      }
    },
  };
}
