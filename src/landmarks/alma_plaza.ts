import * as THREE from 'three';
import type { TileData } from '../core/types';
import { NOISE } from '../core/textures';
import { LAMP_GLSL, lampUniforms } from '../systems/props_mat';

/** pipeline/plaza_alma.py clips these faces to the original terrain. Offset
 * depth only, never the riding height. Share one joint grid across tile edges. */
export function plazaMaterial(wet: THREE.IUniform<number>, night: THREE.IUniform<number>) {
  const m = new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  m.customProgramCacheKey = () => 'alma-plaza-v3b';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, lampUniforms, { uAlmaWet: wet, uAlmaNight: night });
    const fields = 'varying vec3 vPaving; varying float vBand;';
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float band; ' + fields)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaving=(modelMatrix*vec4(position,1.)).xyz; vBand=band;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
${fields} uniform float uAlmaWet, uAlmaNight;
${NOISE}
${LAMP_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
bool planting=vBand<-.5;
bool edge=vBand>.5;
bool walk=false;
if(planting){
  // bands: -1 leaf, -1.1 young leaf, -1.2 twigs inside a hedge, -2 yellow, -3 purple
  vec3 blossom=vBand< -2.5?vec3(.34,.055,.52):vec3(.94,.61,.036);
  float leaf=vn(vPaving.xz*28.+vPaving.y*17.);
  vec3 green=vBand< -1.15?vec3(.016,.030,.010):vBand< -1.05?vec3(.115,.190,.040):vec3(.050,.112,.026);
  diffuseColor.rgb=(vBand< -1.5?blossom:green)*(.61+.74*leaf);
}else{
  vec2 axis=normalize(vec2(17.97,18.56)); // first reach of OSM 561583006
  vec2 p=vec2(dot(vPaving.xz,axis),dot(vPaving.xz,vec2(-axis.y,axis.x)));
  float px=max(max(fwidth(p.x),fwidth(p.y)),.001);
  // Outside the 2.1 m cross path (OSM 561583007), both branches
  // heading northwest and the curve between them are brick.
  vec2 across=normalize(vec2(5.641,6.352));
  walk=dot(vPaving.xz-vec2(-5.337,-8.494),across)<-1.05;
  bool brick=walk && !edge;
  vec2 q, sizeM;
  if(brick){
    sizeM=vec2(.20,.10);
    q=p/sizeM;
    q.x+=mod(floor(q.y),2.)*.5;
  }else if(edge){
    sizeM=vec2(1.2);
    q=p/sizeM;
  }else{
    // Courses of different depth repeat every 1.5 m. Pick one length
    // and a stagger for the entire row so end joints always meet.
    float course=mod(p.y,1.5);
    float row=floor(p.y/1.5)*3.+step(.60,course)+step(1.05,course);
    float depth=course<.60?.60:.45;
    float start=course<.60?0.:(course<1.05?.60:1.05);
    float len=.60+.15*floor(4.*h21(vec2(row,3.)));
    sizeM=vec2(len,depth);
    q=vec2(p.x/len+h21(vec2(row,8.)),row+(course-start)/depth);
  }
  vec2 d=(.5-abs(fract(q)-.5))*sizeM;
  float joint=(1.-smoothstep(.003,.003+px,min(d.x,d.y)))*min(1.,.011/px);
  float stoneNoise=vn(p*24.)*(1.-smoothstep(.015,.06,px));
  // #C9C2BC in linear light, with headroom for the scene grade.
  vec3 tint=edge?vec3(.29,.256,.21):brick?vec3(.225,.061,.032):vec3(.5841,.5395,.5029)*.80;
  diffuseColor.rgb=tint*(.86+.17*h21(floor(q))+.095*stoneNoise+.06*vn(p*2.))
                    *(1.-.53*joint)*(1.-.42*uAlmaWet);
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=.86-.40*uAlmaWet;')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
// At twilight exposure reaches 9x, and props adds a second soft pool.
// Compress the lamp peaks without changing the hue or dimming weak lamps.
vec3 pool=lampLight(vPaving,normalize((vec4(normal,0.)*viewMatrix).xyz));
// The knee belongs to that short time only: with it at night the stones
// were darker and bluer than the lawn beside them under the same lamp.
float deep=smoothstep(.4,1.,uAlmaNight), twilight=smoothstep(.04,.32,uAlmaNight)*(1.-deep);
float knee=mix(planting?2.:(walk || edge)?8.:12.,.45,deep);
reflectedLight.indirectDiffuse*=1.-.60*twilight;
reflectedLight.indirectSpecular*=mix(.40,1.,uAlmaWet);
reflectedLight.directDiffuse+=pool*diffuseColor.rgb*RECIPROCAL_PI*.6/(1.+knee*pool.r);`);
  };
  return m;
}

export function plazaMesh(material: THREE.Material, tile?: TileData & { alma?: Float32Array }) {
  // One hidden triangle warms the program for riders who start outside campus.
  const data = tile ? tile.alma : new Float32Array(12);
  if (!data) return;
  const g = new THREE.BufferGeometry(), a = new THREE.InterleavedBuffer(data, 4);
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(a, 3, 0));
  g.setAttribute('band', new THREE.InterleavedBufferAttribute(a, 1, 3));
  const normals = new Float32Array(a.count * 3);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  const mesh = new THREE.Mesh(g, material);
  if (tile) mesh.position.set(tile.ox, tile.meta.base, tile.oz);
  mesh.visible = !!tile;
  mesh.name = tile ? 'Alma Mater Plaza' : 'Alma plaza stand-in';
  mesh.receiveShadow = true;
  return mesh;
}

/** May 2024 walk, part E. The yellow and purple planting fits inside OSM
 * flowerbed 1207000656. Hedge runs are estimates inside the corner end of
 * garden 1206979623. Use the same tile origin and already warmed material. */
export function almaGarden(tile: TileData, material: THREE.Material, ground: (x: number, z: number) => number) {
  const xyz: number[] = [], band: number[] = [], indices: number[] = [];
  let state = 1207000656;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const vertex = (x: number, y: number, z: number, kind: number) => {
    xyz.push(x - tile.ox, y - tile.meta.base, z - tile.oz);
    return band.push(kind) - 1;
  };
  // Fibonacci spiral avoids regular rows. A low skirt of foliage supports
  // each cupped blossom. Negative bands are leaves, yellow and purple.
  const count = 480;
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt((i + .5) / count), a = i * 2.399963;
    const x = -23.94 + 2.71*r*Math.cos(a), z = -32.77 + 2.36*r*Math.sin(a);
    const soil = ground(x,z), y = soil + .18 + .08*rand() + .06*(1-r);
    const kind = r < .42 || r > .78 ? -2 : -3;
    for (const leaves of [true, false]) {
      const k = leaves ? -1 : kind, n = leaves ? 6 : 10;
      const centre = vertex(x, y + (leaves ? 0 : .012), z, k);
      const radius = leaves ? .19 : .056 + .033*rand();
      for (let j = 0; j < n; j++) {
        const angle = a + j*2*Math.PI/n, rad = radius * (leaves || j%2 ? 1 : .62);
        vertex(x+rad*Math.cos(angle), leaves ? soil-.035*rand() : y+.035+.025*rand(), z+rad*Math.sin(angle), k);
        indices.push(centre, centre+1+(j+1)%n, centre+1+j);
      }
    }
  }
  // Clipped hedges: a dark twig core, and over it small leaves that stand off
  // the cut face at their own angles, thinner toward the ground.
  const leafAt = (x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, kind: number) => {
    // leaf frame: normal tipped away from the face by a random amount
    let ax = nx + 1.5*(rand()-.5), ay = ny + 1.1*(rand()-.2), az = nz + 1.5*(rand()-.5);
    const l = Math.hypot(ax,ay,az) || 1; ax /= l; ay /= l; az /= l;
    const turn = rand()*6.283, h = Math.hypot(ax,az) || 1;
    const ux = az/h, uz = -ax/h, vx = ay*uz, vy = az*ux-ax*uz, vz = -ay*ux;
    const c = Math.cos(turn)*size, d = Math.sin(turn)*size;
    const px = ux*c+vx*d, py = vy*d, pz = uz*c+vz*d, qx = (vx*c-ux*d)*.55, qy = vy*c*.55, qz = (vz*c-uz*d)*.55;
    const v = [[-px,-py,-pz],[qx,qy,qz],[px,py,pz],[-qx,-qy,-qz]].map(o => vertex(x+o[0],y+o[1],z+o[2],kind));
    const flip = (py*qz-pz*qy)*ax + (pz*qx-px*qz)*ay + (px*qy-py*qx)*az < 0;
    if (flip) indices.push(v[0],v[1],v[2], v[0],v[2],v[3]); else indices.push(v[0],v[2],v[1], v[0],v[3],v[2]);
  };
  for (const side of [-1, 1]) {
    // rounded plan and top; `a` runs round the section, `along` down the row
    const length = 3.5, half = .30, top = .62;
    const place = (along: number, a: number, r: number) => {
      const end = Math.min(along, length-along), taper = Math.sqrt(Math.min(1, Math.max(.02, end/.26)));
      const wave = 1 + .05*Math.sin(along*4.1+side) + .035*Math.sin(along*9.7+a*3);
      const w = half*taper*wave*r*Math.sign(Math.cos(a))*Math.abs(Math.cos(a))**.45;
      const up = .05 + (top-.05)*Math.abs(Math.sin(a))**.42*(.80+.20*taper)*(.97+.03*wave)*r;
      const off = side + w, s0 = .47+along;
      const x = -18.025+.694*s0, z = -26.95+.72*s0;
      return { x: x+.72*off, z: z-.694*off, up, base: ground(x+.72*side,z-.694*side), w: Math.cos(a), h: Math.sin(a), e: end < .2 ? (along < length/2 ? -1 : 1) : 0 };
    };
    const rows = 14, cols = 9;
    for (let i = 0; i <= rows; i++) for (let j = 0; j < cols; j++) {
      const q = place(i/rows*length, Math.PI*j/(cols-1), .90), b = vertex(q.x, q.base+(j===0||j===cols-1?-.05:q.up), q.z, -1.2);
      if (i && j) indices.push(b-cols-1,b,b-1, b-cols-1,b-cols,b);
    }
    for (let i = 0; i < 4200; i++) {
      const a = Math.PI*(.02+.96*rand()), q = place(length*rand(), a, .95+.10*rand());
      const nx = .72*q.w + .694*q.e, nz = -.694*q.w + .72*q.e;
      leafAt(q.x, q.base+q.up, q.z, nx, .25+q.h, nz, .026+.018*rand(), rand() < .22 ? -1.1 : -1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('band', new THREE.Float32BufferAttribute(band,1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'Alma corner garden';
  return mesh;
}
