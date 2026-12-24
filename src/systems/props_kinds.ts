import { Geo, L, EM, type Tpl } from './props_geo';
import { FIXED, EDGE, SPEEDS } from './props_signs';
import { GREEN_LANTERN } from './props_green';

/**
 * Templates for every street-furniture kind, built once. Dimensions follow common US practice (cobra-head arm about 2.4 m, STOP sign 30 in,
 * bench seat 17 in, hydrant 0.6 m...). +z is the front. Colours are sRGB hex.
 */
export interface Kind { main: Tpl; /** coarse stand-in for tall things, drawn when the tile is not near the rider */ lo?: Tpl; /** atlas-textured parts: sign faces, flag cloth */ sign?: Tpl; /** glass panes, drawn blended */ clear?: Tpl; /** half width and half depth of what stands on the ground, metres: kept off every path and lane */ foot?: [number, number]; tall?: boolean; /** collision circles [dx, dz, r] in template space */ hit?: number[][]; /** wire attachment points [x, y] in template space */ wire?: number[][] }
const G = (f: (g: Geo) => void) => { const g = new Geo(); f(g); return g.build(); };
const GALV = 0xa9adb0, BLACK = 0x1b1c1e, WOOD = 0xcdb79a;

function octagon(R: number) { return Array.from({ length: 8 }, (_, i) => [Math.cos(Math.PI / 8 + (i / 8) * Math.PI * 2) * R, Math.sin(Math.PI / 8 + (i / 8) * Math.PI * 2) * R]); }

export function buildKinds() {
  const K: Record<string, Kind> = {};
  // ---------- street lamps
  K.lamp_city = { tall: true, hit: [[0, 0, .22]], main: G((g) => {
    g.colour(0x2c2e30, L.metal).cyl(.2, .2, .22, 8, 0, 0, 0, true);                       // anchor base
    g.colour(GALV, L.metal).cyl(.115, .068, 8.9, 10, 0, .2, 0, false);                     // tapered pole
    g.colour(GALV, L.metal).tube([[0, 8.6, 0], [0, 9.0, .35], [0, 9.2, 1.1], [0, 9.15, 2.0]], .042, 6); // curved arm
    g.colour(0x74787b, L.metal).box(.5, .13, .95, 0, 9.12, 2.35); g.colour(0x74787b, L.metal).box(.34, .09, .7, 0, 9.24, 2.3);
    g.colour(0xffd9a0, L.glow).emit(EM.lamp).box(.42, .02, .78, 0, 9.04, 2.36);          // lens
  }), wire: [] };
  K.lamp_campus = { tall: true, hit: [[0, 0, .2]], main: G((g) => {
    g.colour(0x151618, L.metal).cyl(.26, .2, .45, 8, 0, 0, 0, true).cyl(.17, .15, .35, 8, 0, .4, 0, true);       // fluted base
    g.colour(0x151618, L.metal).cyl(.095, .075, 3.2, 8, 0, .7, 0, false).cyl(.13, .13, .08, 8, 0, 3.0, 0, true); // shaft and collar
    g.colour(0x151618, L.metal).cyl(.2, .26, .1, 8, 0, 3.85, 0, true);
    g.colour(0xffdfb0, L.glow).emit(EM.lamp).dome(.27, 8, 0, 4.1, 0, 1.15, true);                                  // frosted globe
    g.colour(0x151618, L.metal).emit(0).cyl(.3, .06, .2, 8, 0, 4.4, 0, true).dome(.07, 4, 0, 4.58, 0);            // cap and finial
  }) };
  const greenLamp = (detail: boolean) => G((g) => {
    const { height, reach } = GREEN_LANTERN, sides = detail ? 10 : 6;
    g.colour(0x24262a, L.metal).cyl(.205, .195, .09, sides).cyl(.165, .096, .62, sides, 0, .09, 0, false);
    if (detail) for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, x = Math.cos(a), z = Math.sin(a);
      g.tube([[x * .16, .1, z * .16], [x * .094, .7, z * .094]], .012, 4);
    }
    g.cyl(.122, .112, .075, sides, 0, .705, 0).cyl(.086, .058, 6.79, sides, 0, .765, 0, false);
    const arm = [[0, 7.04, 0], [0, 7.56, .15], [0, 7.92, .48], [0, 8.07, .97], [0, 8.09, 1.57], [0, 8.02, 2.15], [0, 7.84, 2.49], [0, 7.61, reach]];
    g.tube(detail ? arm : arm.filter((_, i) => i % 2 === 0 || i === arm.length - 1), .047, detail ? 6 : 4);
    g.tube([[0,3.89,0],[0,4.35,-.29],[0,4.55,-.85],[0,4.46,-1.38],[0,4.22,-1.55]], .042, 5);
    g.cyl(.18,.065,.14,sides,0,4.10,-1.55);
    g.colour(0xffdda2,L.glow).emit(EM.lamp).cyl(.07,.16,.26,sides,0,3.84,-1.55);
    g.colour(0x24262a,L.metal);
    g.cyl(.218, .076, .17, sides, 0, height + .16, reach);
    g.colour(0xffe0aa, L.glow).emit(EM.lamp)
      .cyl(.036, .154, .115, sides, 0, height - .23, reach, false)
      .cyl(.154, .205, .16, sides, 0, height - .115, reach, false)
      .cyl(.205, .156, .115, sides, 0, height + .045, reach, false);
  });
  K.lamp_green = { tall: true, hit: [[0, 0, .235]], main: greenLamp(true), lo: greenLamp(false) };
  K.green_banner_blue = { tall: true, main: G(g => {
    for (const y of [5.85,7.12]) g.colour(BLACK,L.metal).box(.8,.03,.03,0,y,.42);
  }), sign: G(g => {
    const [u,v,r,t] = FIXED.anniversary;
    for (const side of [-1,1]) {
      g.push(0,6.485,.45,side*Math.PI/2);
      g.quad([[-.32,-.63,.006],[.32,-.63,.006],[.32,.63,.006],[-.32,.63,.006]],[[u,v],[r,v],[r,t],[u,t]]);
      g.pop();
    }
  }) };
  // ---------- signal mast arms, arm along -x, heads face +z; bulb ids 0 red 1 yellow 2 green (+ per-node base); round 12 in lenses
  const head = (g: Geo, x: number, y: number) => {
    g.colour(BLACK, L.metal).box(.34, 1.05, .3, x, y, 0).box(.62, 1.35, .03, x, y, -.18);
    for (let i = 0; i < 3; i++) { const cy = y + .33 - i * .33; g.colour(BLACK, L.metal).emit(0).box(.3, .03, .16, x, cy + .17, .19);
      g.colour([0xff2a1d, 0xffa51a, 0x12ff78][i], L.glow).emit(EM.signal, i).disc(.14, 12, x, cy, .165); }
  };
  for (const A of [5, 6.5, 8, 10]) for (const green of [false, true]) {
    const metal = green ? 0x222428 : GALV, key = (green ? 'signal_green' : 'signal') + A;
    K[key] = {
      tall: true, hit: [[0, 0, .24]],
      main: G((g) => {
        g.colour(0x2c2e30, L.metal).cyl(.28, .28, .25, 8, 0, 0, 0, true);
        g.colour(metal, L.metal).cyl(.2, .12, 6.4, 10, 0, .2, 0, false);
        g.tube([[0, 5.9, 0], [-A * .5, 6.15, 0], [-A, 6.4, 0]], .08, 6);
        head(g, -A * .42, 5.35); head(g, -A * .82, 5.35);
        g.colour(BLACK, L.metal).box(.55, .1, .5, 0, 6.5, 0).box(.45, .05, .4, -A, 6.45, 0);
      }),
      lo: G((g) => {
        g.colour(metal, L.metal).cyl(.2, .12, 6.4, 6, 0, 0, 0, false).box(A, .16, .16, -A / 2, 6.2, 0);
        for (const x of [-A * .42, -A * .82]) g.colour(BLACK, L.metal).box(.4, 1.05, .3, x, 5.35, 0);
      }),
    };
  }
  // ---------- regulatory signs
  const post = (g: Geo, h: number) => { g.colour(GALV, L.metal).cyl(.03, .03, h, 6, 0, 0, 0, true).box(.08, .08, .01, 0, 0, 0); };
  K.stop = { hit: [[0, 0, .1]], main: G((g) => post(g, 2.35)), sign: G((g) => { g.push(0, 1.98, .045); g.sign(octagon(.405), .012, FIXED.stop, FIXED.grey, .81, .81, EDGE); g.pop(); }) };
  K.yield = { hit: [[0, 0, .1]], main: G((g) => post(g, 2.3)), sign: G((g) => { g.push(0, 1.85, .045); g.sign([[-.45, .26], [.45, .26], [0, -.52]].map(([x, y]) => [x, y]), .012, FIXED.yield, FIXED.grey, .9, .9, EDGE); g.pop(); }) };
  for (const v of SPEEDS) K['speed' + v] = { hit: [[0, 0, .1]], main: G((g) => post(g, 2.3)), sign: G((g) => { g.push(0, 1.8, .045); g.sign([[-.3, .38], [.3, .38], [.3, -.38], [-.3, -.38]], .012, FIXED['sp' + v], FIXED.grey, .6, .76, EDGE); g.pop(); }) };
  K.bus_stop = { hit: [[0, 0, .1]], main: G((g) => post(g, 2.6)), sign: G((g) => { g.push(0, 2.05, .045); g.sign([[-.23, .23], [.23, .23], [.23, -.23], [-.23, -.23]], .012, FIXED.bus, FIXED.grey, .46, .46, EDGE); g.pop(); }) };
  // ---------- street name blade: both faces carry the text; uv 0..1 remapped to the atlas rect at stamp time
  K.blade = { main: G(() => undefined), sign: G((g) => {
    const w = .46, h = .1; g.colour(0xffffff, L.metal);
    g.quad([[-w, -h, .008], [w, -h, .008], [w, h, .008], [-w, h, .008]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 0, 1]);
    g.quad([[w, -h, -.008], [-w, -h, -.008], [-w, h, -.008], [w, h, -.008]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 0, -1]);
    g.quad([[-w, h, .008], [w, h, .008], [w, h, -.008], [-w, h, -.008]], [[0, .98], [1, .98], [1, .99], [0, .99]], [0, 1, 0]);
    g.quad([[-w, -h, -.008], [w, -h, -.008], [w, -h, .008], [-w, -h, .008]], [[0, .01], [1, .01], [1, .02], [0, .02]], [0, -1, 0]);
  }) };
  K.namepost = { hit: [[0, 0, .1]], main: G((g) => { g.colour(GALV, L.metal).cyl(.035, .035, 3.2, 6, 0, 0, 0, true); g.colour(GALV, L.metal).box(.1, .02, .06, 0, 3.15, 0); }) };
  // ---------- seating and litter
  K.bench = { hit: [[-.62, 0, .32], [0, 0, .32], [.62, 0, .32]], main: G((g) => {
    for (let i = 0; i < 5; i++) g.colour(WOOD, L.wood).box(1.8, .038, .072, 0, .46, .22 - i * .105 + .08);
    for (let i = 0; i < 3; i++) g.colour(WOOD, L.wood).push(0, .66 + i * .1, -.27, 0, -.18).box(1.8, .08, .03).pop();
    for (const x of [-.82, .82]) { g.colour(0x23272a, L.metal).box(.05, .45, .5, x, .225, 0).box(.05, .05, .55, x, .6, -.05).box(.05, .46, .05, x, .83, -.27); }
    g.colour(0x23272a, L.metal).box(1.7, .035, .035, 0, .2, .05);
  }) };
  K.bench_nb = { hit: K.bench.hit, main: G((g) => { for (let i = 0; i < 5; i++) g.colour(WOOD, L.wood).box(1.8, .038, .072, 0, .46, .22 - i * .105 + .08); for (const x of [-.82, .82]) g.colour(0x23272a, L.metal).box(.05, .45, .45, x, .225, 0); }) };
  K.bin = { hit: [[0, 0, .3]], main: G((g) => {
    g.colour(0x2f4538, L.metal).cyl(.29, .27, .88, 12, 0, 0, 0, false).dome(.3, 12, 0, .88, 0, .32);
    g.colour(0x1a1c1d, L.metal).box(.34, .16, .02, 0, .66, .29).cyl(.3, .3, .05, 12, 0, .1, 0, true);
    g.colour(0x2a2d2f, L.metal).cyl(.285, .285, .035, 12, 0, .5, 0, true);
  }) };
  K.green_bin = { hit: [[0, 0, .33]], main: G((g) => {
    g.colour(0x161719, L.metal).cyl(.225, .245, .8, 10, 0, 0, 0, false);
    g.colour(0x25262a, L.metal).cyl(.316, .316, .065, 12, 0, .12, 0, false);
    g.cyl(.318, .318, .06, 12, 0, .78, 0).cyl(.165, .165, .004, 10, 0, .841, 0);
    g.colour(0x292b2e, L.metal);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      g.push(Math.sin(a) * .286, .48, Math.cos(a) * .286, a).box(.058, .642, .034).pop();
    }
    g.colour(0x101113, L.rubber).cyl(.149, .149, .004, 10, 0, .846, 0);
  }) };
  K.green_recycle = { hit: [[0,0,.33]], main: G(g => {
    g.colour(0x205ca2,L.metal).cyl(.27,.30,.91,12).cyl(.33,.30,.11,12,0,.92);
    g.colour(BLACK,L.rubber).cyl(.135,.135,.01,10,0,1.03);
    g.colour(0xdde8df,L.cloth).cyl(.301,.302,.04,12,0,.74,0,false);
  }) };
  K.green_slim = { hit: [[0,0,.10]], main: G(g => {
    g.colour(BLACK,L.metal).cyl(.09,.09,.12,8).cyl(.065,.065,.85,8,0,.12).dome(.066,6,0,.97,0);
  }) };
  K.green_bollard = { hit: [[0,0,.24]], main: G(g => {
    g.colour(0xd8d6e0,L.stone).box(.36,.65,.36,0,.325,0,true).box(.39,.065,.39,0,.683,0,true);
  }) };
  for (const rock of [true,false]) {
    K[rock ? 'green_limestone' : 'green_bed'] = { hit: [[0,0,.79]], main: G(g => {
      for (let i=0; i<4; i++) {
        g.push(0,0,0,i*Math.PI/2);
        if (rock) {
          for (let b=0; b<3; b++) {
            const h=.19+.036*((b+i)%3);
            g.colour([0xe8d6bb,0xe3d2b6,0xf1dfc2][b],L.stone).box(.48,h,.17,-.41+b*.49,h/2,.664,true);
          }
        } else g.colour(0xf3eee5,L.concrete).box(1.48,.21,.14,.07,.105,.67,true);
        g.colour(BLACK,L.metal);
        g.box(.035,.48,.035,-.66,.416,.66).box(1.32,.025,.025,0,.65,.66);
        g.pop();
      }
    }), sign: G(g => {
      const [u,v,r,t] = FIXED.bedGrid;
      for (let i=0; i<4; i++) {
        g.push(0,0,0,i*Math.PI/2);
        for (const side of [-1,1]) {
          const x = side*.66, z = .66+side*.004;
          g.quad([[-x,.266,z],[x,.266,z],[x,.642,z],[-x,.642,z]],[[u,v],[r,v],[r,t],[u,t]]);
        }
        g.pop();
      }
    }) };
  }
  // concrete urn with a rolled rim, planted full: silver trailing plants over the edge, flowers above (Green Street photographs, 2007 and 2015)
  K.green_planter = { hit: [[0, 0, .56]], main: G((g) => {
    g.colour(0xbcae98, L.cloth).cyl(.40, .43, .10, 14, 0, 0, 0, false).cyl(.39, .47, .46, 14, 0, .10, 0, false).cyl(.50, .50, .045, 14, 0, .53, 0).cyl(.46, .54, .07, 14, 0, .575, 0, false).cyl(.555, .54, .075, 14, 0, .645, 0);
    g.colour(0x2c1c13, L.cloth).cyl(.47, .47, .008, 12, 0, .716, 0);
    const h = (n: number) => { const v = Math.sin(n * 91.7 + 4.1) * 43758.5; return v - Math.floor(v); };
    for (let i = 0; i < 13; i++) {   // mound
      const a = i * 2.39996, r = Math.sqrt((i + .5) / 13) * .40, x = Math.sin(a) * r, z = Math.cos(a) * r;
      g.colour([0x5d6b3a, 0x6f7a4a, 0x4c5a2e][i % 3], L.cloth).dome(.125 + .045 * h(i), 5, x, .70, z, 1.15 - r);
    }
    for (let i = 0; i < 26; i++) {   // trailers over the rim, thick here and thin there
      const a = i * .2417 + h(i + 30) * .3, w = .5 + .5 * Math.sin(a * 2 + 1), r = .53 + .03 * h(i + 11), x = Math.sin(a) * r, z = Math.cos(a) * r, d = .05 + .16 * w * h(i + 50);
      g.colour([0x76826a, 0x6a785a, 0x86907a][i % 3], L.cloth).dome(.055 + .02 * h(i + 7), 5, x * .97, .70, z * .97, .8).dome(.042 + .014 * h(i + 17), 4, x * 1.05, .69 - d, z * 1.05, 1.5);
    }
    for (let i = 0; i < 16; i++) {   // blooms
      const a = i * 2.39996 + .7, r = Math.sqrt((i + .5) / 16) * .43, x = Math.sin(a) * r, z = Math.cos(a) * r;
      g.colour([0xd9b23a, 0xe8e2d2, 0xb4413f, 0xd9b23a, 0x7d5a8c][i % 5], L.cloth).dome(.034 + .014 * h(i + 90), 5, x, .865 - r * .30 + .03 * h(i + 60), z, .8);
    }
    g.colour(0x5f7a3c, L.cloth);
    for (let i = 0; i < 7; i++) { const a = i * .9, s = .12 + .1 * h(i + 70); g.tube([[0, .8, 0], [Math.sin(a) * s * .5, 1.02, Math.cos(a) * s * .5], [Math.sin(a) * s * 1.7, 1.13 + .06 * h(i), Math.cos(a) * s * 1.7]], .007, 3); }
  }) };
  K.post_box = { hit: [[0, 0, .35]], main: G((g) => {
    g.colour(0x1f4d95, L.metal).box(.66, 1.05, .56, 0, .62, 0).cyl(.28, .28, .01, 12, 0, 1.15, 0, true).dome(.33, 10, 0, 1.14, 0, .38).box(.66, .1, .56, 0, .1, 0);
    g.colour(0x111214, L.metal).box(.36, .03, .02, 0, .95, .285).box(.28, .22, .02, 0, .58, .285);
    g.colour(0xe6e6e0, L.metal).box(.4, .02, .015, 0, .75, .287);
  }) };
  K.post_box_brown = { hit: [[0, 0, .35]], main: G((g) => { g.colour(0x4a3524, L.metal).box(.66, 1.05, .56, 0, .62, 0).dome(.33, 10, 0, 1.14, 0, .38).box(.66, .1, .56, 0, .1, 0); g.colour(0x111214, L.metal).box(.36, .03, .02, 0, .95, .285); }) };
  K.hydrant = { hit: [[0, 0, .2]], main: G((g) => {
    g.colour(0xb52018, L.metal).cyl(.17, .15, .14, 10, 0, 0, 0, true).cyl(.12, .115, .56, 10, 0, .12, 0, false).dome(.13, 10, 0, .68, 0, .75);
    g.colour(0xb52018, L.metal).push(0, .46, 0, 0, 0, Math.PI / 2).cyl(.07, .07, .4, 8, 0, -.2, 0, true, true).pop().cyl(.065, .065, .1, 8, 0, .74, 0, true);
    g.colour(0xd8d2c0, L.metal).push(0, .46, 0, 0, 0, Math.PI / 2).cyl(.055, .055, .02, 8, 0, .2, 0, true).cyl(.055, .055, .02, 8, 0, -.2, 0, true).pop();
    g.colour(0xcbc7b8, L.metal).cyl(.125, .125, .04, 10, 0, .6, 0, true).push(0, .46, .13, Math.PI / 2, 0, 0).cyl(.07, .07, .09, 8, 0, 0, 0, true).pop();
  }) };
  K.blue_phone = { hit: [[0, 0, .2]], main: G((g) => {
    g.colour(0x2a2e33, L.metal).cyl(.14, .12, .25, 8, 0, 0, 0, true);
    g.colour(0xe9ecee, L.metal).cyl(.085, .075, 3.2, 10, 0, .2, 0, false).box(.34, .62, .14, 0, 1.45, 0);
    g.colour(0x0b4fb3, L.metal).box(.3, .1, .16, 0, 1.84, 0).box(.12, .1, .02, 0, 1.28, .075);
    g.colour(0x2d7bff, L.glow).emit(EM.always).dome(.17, 10, 0, 3.4, 0, 1.2, true);
    g.colour(0xe9ecee, L.metal).emit(0).cyl(.1, .1, .05, 8, 0, 3.32, 0, true);
  }), sign: G((g) => { g.push(0, 1.58, .076); g.sign([[-.14, .07], [.14, .07], [.14, -.07], [-.14, -.07]], .004, FIXED.sos, FIXED.grey, .28, .14, EDGE); g.pop(); }) };
  K.bollard = { hit: [[0, 0, .1]], main: G((g) => { g.colour(0x5c6064, L.concrete).cyl(.075, .075, .9, 8, 0, 0, 0, true); g.colour(0xe8e8e0, L.smooth).cyl(.077, .077, .08, 8, 0, .7, 0, false); }) };
  K.gate = { hit: [[-1.6, 0, .09], [1.6, 0, .09]], main: G((g) => {
    for (const x of [-1.6, 1.6]) g.colour(0x8c9094, L.metal).cyl(.06, .06, 1.3, 8, x, 0, 0, true);
    for (const y of [.35, .72, 1.05]) g.colour(0xd7a615, L.metal).box(3.2, .06, .05, 0, y, 0);
    g.colour(0xd7a615, L.metal).box(.05, .72, .05, -.8, .7, 0).box(.05, .72, .05, .8, .7, 0);
  }) };
  K.planter = { hit: [[0, 0, .55]], main: G((g) => {
    g.colour(0xb8b4aa, L.concrete).cyl(.55, .5, .62, 12, 0, 0, 0, true).cyl(.6, .6, .08, 12, 0, .58, 0, true);
    g.colour(0x2a1d14, L.rubber).cyl(.5, .5, .01, 12, 0, .64, 0, true);
    g.colour(0x4d6a2b, L.cloth).dome(.5, 8, 0, .62, 0, 1.05).dome(.35, 8, .1, .9, .05, 1);
    g.colour(0xcf7a1f, L.cloth).dome(.18, 6, -.15, 1.15, 0, 1);
  }) };
  K.picnic = { hit: [[-.7, 0, .55], [0, 0, .55], [.7, 0, .55]], main: G((g) => {
    for (let i = 0; i < 3; i++) g.colour(0xbfa88a, L.wood).box(1.9, .045, .22, 0, .76, -.27 + i * .27);
    for (const s of [-1, 1]) { for (let i = 0; i < 2; i++) g.colour(0xbfa88a, L.wood).box(1.9, .045, .2, 0, .45, s * .72 + (i - .5) * .0); g.colour(0xbfa88a, L.wood).box(1.9, .045, .26, 0, .45, s * .78); }
    for (const x of [-.7, .7]) { g.colour(0xa89073, L.wood).push(x, .4, .38, 0, .37).box(.07, .9, .05).pop().push(x, .4, -.38, 0, -.37).box(.07, .9, .05).pop(); g.colour(0xa89073, L.wood).box(.07, .05, 1.6, x, .45, 0); }
  }) };
  K.cabinet = { hit: [[0, 0, .6]], main: G((g) => { g.colour(0x44604d, L.metal).box(1.1, 1.35, .6, 0, .75, 0).box(1.2, .1, .7, 0, 1.45, 0).box(1.1, .12, .6, 0, .06, 0); g.colour(0x1a1c1d, L.metal).box(.04, .3, .02, .3, .8, .31); }) };
  K.manhole = { main: G((g) => { g.colour(0x4a4440, L.rust).cyl(.4, .4, .012, 14, 0, .01, 0, true); g.colour(0x2b2927, L.rust).cyl(.43, .43, .006, 14, 0, .004, 0, true); g.colour(0x3a3532, L.rust).cyl(.3, .3, .005, 10, 0, .024, 0, true); }) };
  K.fountain_drink = { hit: [[0, 0, .3]], main: G((g) => { g.colour(0xb4b2aa, L.concrete).box(.4, .9, .35, 0, .45, 0).box(.5, .1, .45, 0, .93, 0); g.colour(0xa7aaad, L.metal).box(.28, .02, .22, 0, .99, 0).cyl(.02, .02, .1, 6, .0, .99, .08, true); }) };
  K.water_tap = { hit: [[0, 0, .15]], main: G((g) => { g.colour(0x88898b, L.metal).cyl(.07, .06, .62, 8, 0, 0, 0, true).box(.05, .06, .15, 0, .58, .07); }) };
  K.bike_repair = { hit: [[0, 0, .14]], main: G((g) => {
    g.colour(0x1d5f9c, L.metal).cyl(.06, .06, 1.4, 8, 0, 0, 0, true).box(.5, .05, .05, 0, 1.38, 0).box(.12, .16, .1, 0, 1.0, .08);
    g.colour(0xaeb2b5, L.metal).cyl(.025, .025, .5, 6, .12, .6, .1, true).box(.12, .03, .03, -.15, 1.25, .05);
  }) };
  K.vending = { hit: [[0, 0, .6]], main: G((g) => { g.colour(0x3b5c74, L.smooth).box(.95, 1.85, .78, 0, .95, 0); g.colour(0x16181a, L.metal).box(.98, .06, .8, 0, .03, 0); }), sign: G((g) => { g.push(0, 1.1, .395); g.sign([[-.38, .65], [.38, .65], [.38, -.65], [-.38, -.65]], .004, FIXED.vend, FIXED.grey, .76, 1.3, EDGE); g.pop(); }) };
  K.info = { hit: [[0, 0, .5]], main: G((g) => {
    for (const x of [-.4, .4]) g.colour(0x6a4f33, L.wood).box(.09, 1.5, .09, x, .75, 0);
    g.colour(0x6a4f33, L.wood).box(1.0, .08, .14, 0, 1.5, 0);
  }), sign: G((g) => { g.push(0, 1.12, .06); g.sign([[-.42, .32], [.42, .32], [.42, -.32], [-.42, -.32]], .03, FIXED.info, FIXED.grey, .84, .64, EDGE); g.pop(); }) };
  K.bike_route = { hit: [[0, 0, .1]], main: G((g) => post(g, 2.4)), sign: G((g) => { g.push(0, 2.0, .045); g.sign([[-.23, .115], [.23, .115], [.23, -.115], [-.23, -.115]], .012, FIXED.bike, FIXED.grey, .46, .23, EDGE); g.pop(); }) };
  // ---------- flag: pole plus rippled cloth in the atlas mesh
  K.flag = { tall: true, hit: [[0, 0, .15]], main: G((g) => {
    g.colour(0x2c2e30, L.metal).cyl(.18, .18, .15, 8, 0, 0, 0, true);
    g.colour(0xe3e5e6, L.metal).cyl(.09, .045, 9.0, 8, 0, .1, 0, false); g.colour(0xc9a227, L.metal).dome(.08, 6, 0, 9.1, 0, 1);
  }), sign: G((g) => {
    const n = 7, w = 1.7, h = 1.0, y0 = 7.9; g.colour(0xffffff, L.cloth);
    for (const side of [1, -1]) for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n, z = (t: number) => Math.sin(t * 6.2) * .09 * t;
      const P = (t: number, y: number) => [.1 + t * w, y, z(t) + (side < 0 ? -.01 : .01)];
      if (side > 0) g.quad([P(a, y0), P(b, y0), P(b, y0 + h), P(a, y0 + h)], [[a, 0], [b, 0], [b, 1], [a, 1]]);
      else g.quad([P(b, y0), P(a, y0), P(a, y0 + h), P(b, y0 + h)], [[b, 0], [a, 0], [a, 1], [b, 1]]);
    }
  }) };
  // ---------- utility pole: wooden pole, two cross arms, insulators, sometimes a transformer can
  const pole = (can: boolean) => G((g) => {
    g.colour(0x75624c, L.wood).cyl(.19, .12, 10.8, 10, 0, 0, 0, true);
    g.colour(0x75624c, L.wood).box(2.3, .12, .14, 0, 9.9, 0).box(1.7, .11, .13, 0, 8.9, 0);
    for (const x of [-.95, 0, .95]) g.colour(0x8a8d8f, L.smooth).cyl(.05, .035, .2, 6, x, 9.96, 0, true);
    g.colour(0x8a8d8f, L.smooth).cyl(.05, .035, .2, 6, 0, 10.7, 0, true);
    if (can) g.colour(0x70767a, L.metal).cyl(.28, .28, .7, 10, .55, 8.1, .0, true).box(.2, .08, .1, .3, 8.4, 0);
    g.colour(0x1b1b1b, L.rubber).tube([[.15, 8.9, .1], [.15, 2.2, .12]], .012, 4);
  });
  K.pole = { tall: true, hit: [[0, 0, .2]], main: pole(false), wire: [[-.95, 10.1], [0, 10.1], [.95, 10.1]] };
  K.pole_can = { tall: true, hit: [[0, 0, .2]], main: pole(true), wire: K.pole.wire };
  // ---------- transmission pylon: lattice steel, 3 cross arms
  K.pylon = { tall: true, hit: [[0, 0, 2.6]], wire: [[-6.5, 31], [6.5, 31], [-5.5, 36.5], [5.5, 36.5], [-4.2, 41.5], [4.2, 41.5]], main: G((g) => {
    const H = 42, hw = (y: number) => 3.4 - (y / H) * 2.5, steel = 0x9aa1a5; g.colour(steel, L.metal);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.tube([[sx * 3.4, 0, sz * 3.4], [sx * .9, H, sz * .9]], .13, 4);
    const lv = [0, 8, 16, 24, 31, 36.5, 41.5];
    lv.forEach((y, i) => { const a = hw(y); g.box(a * 2, .12, .12, 0, y, a).box(a * 2, .12, .12, 0, y, -a).box(.12, .12, a * 2, a, y, 0).box(.12, .12, a * 2, -a, y, 0);
      if (i < lv.length - 1) { const y2 = lv[i + 1], b = hw(y2); for (const [s, t] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ax = s ? s * a : a, az = s ? a : t * a, bx = s ? s * b : b, bz = s ? b : t * b; g.tube(s ? [[ax, y, -a], [bx, y2, b]] : [[-a, y, az], [b, y2, bz]], .06, 4); g.tube(s ? [[ax, y, a], [bx, y2, -b]] : [[a, y, az], [-b, y2, bz]], .06, 4); } } });
    for (const y of [31, 36.5, 41.5]) { const w = y === 41.5 ? 4.2 : y === 36.5 ? 5.5 : 6.5; g.colour(steel, L.metal).box(w * 2, .16, .2, 0, y + .1, 0); for (const s of [-1, 1]) g.colour(0xd8d4c4, L.smooth).cyl(.08, .08, 1.5, 6, s * (w - .2), y - 1.5, 0, true); }
  }) };
  // ---------- larger objects
  const shelterGlass = () => G((g) => { const X = 1.7, Z = .8, pane = (x0: number, z0: number, x1: number, z1: number) => { const w = Math.hypot(x1 - x0, z1 - z0), a = .475, b = 2.175; g.colour(0xffffff, L.glass).emit(Math.round(w * 100), Math.round((b - a) * 100)).quad([[x0, a, z0], [x1, a, z1], [x1, b, z1], [x0, b, z0]], [[0, 0], [w, 0], [w, b - a], [0, b - a]]); };
    pane(-X + .045, -Z, -.025, -Z); pane(.025, -Z, X - .045, -Z); pane(-X, Z - .045, -X, .025); pane(-X, -.025, -X, -Z + .045); });
  for (const glass of [true,false]) K[glass ? 'green_shelter' : 'bus_shelter'] = { foot: [1.8, .95], clear: shelterGlass(), hit: glass ? [[1.7,.8,.1],[-1.7,.8,.1],[0,-.52,.28]] : [[-1.2, -.6, .18], [0, -.6, .18], [1.2, -.6, .18]], main: G((g) => {
    // transit shelter 3.6 x 1.7 m: four steel posts, a roof that falls to the back, glass behind and at one end, a perch bench. Open side faces +z.
    const FR = 0x2b3034, X = 1.7, Z = .8;
    for (const x of [-X, X]) { g.colour(FR, L.metal).box(.09, 2.52, .09, x, 1.26, -Z).box(.09, 2.66, .09, x, 1.33, Z); g.colour(0x1b1d1f, L.metal).box(.16, .04, .16, x, .02, -Z).box(.16, .04, .16, x, .02, Z); }
    // roof frame: rails under the edges joining all four posts, then the panel resting on them
    g.colour(FR, L.metal).box(2 * X + .09, .07, .07, 0, 2.52, -Z).box(2 * X + .09, .07, .07, 0, 2.66, Z).box(.07, .07, 2 * Z, -X, 2.59, 0).box(.07, .07, 2 * Z, X, 2.59, 0);
    g.colour(0x34393d, L.smooth).push(0, 2.665, 0, 0, -Math.atan2(.14, 2 * Z)).box(2 * X + .5, .06, 2 * Z + .55).pop();
    g.colour(0x2b3034, L.metal).push(0, 2.665, 0, 0, -Math.atan2(.14, 2 * Z)).box(2 * X + .5, .03, .05, 0, .045, Z + .27).pop();
    // glass: back panel and the end at -x, in frames
    g.colour(FR, L.metal).box(2 * X - .05, .05, .05, 0, .45, -Z).box(2 * X - .05, .05, .05, 0, 2.2, -Z).box(.05, .05, 2 * Z - .05, -X, .45, 0).box(.05, .05, 2 * Z - .05, -X, 2.2, 0).box(.05, 1.75, .05, 0, 1.32, -Z).box(.05, 1.75, .05, -X, 1.32, 0);
    // perch bench and a clear strip along the glass so the panel does not read as a wall
    g.colour(0x23272a, L.metal).box(2.5, .05, .42, .1, .52, -Z + .3).box(.05, .52, .38, -1.05, .26, -Z + .3).box(.05, .52, .38, 1.25, .26, -Z + .3);
  }) };
  K.shelter = { hit: [[-2.7, -1.7, .22], [2.7, -1.7, .22], [-2.7, 1.7, .22], [2.7, 1.7, .22]], main: G((g) => {
    // open park shelter, gable roof: beams on the posts, king posts to a ridge beam, two panels whose undersides rest on beams and ridge
    const W = 0x6f5a43, A = .32, RIDGE = 3.46, tn = Math.tan(A);
    for (const x of [-2.7, 2.7]) for (const z of [-1.7, 1.7]) g.colour(W, L.wood).box(.22, 2.86, .22, x, 1.43, z);
    g.colour(W, L.wood).box(5.9, .22, .2, 0, 2.75, -1.7).box(5.9, .22, .2, 0, 2.75, 1.7);
    for (const x of [-2.7, 2.7]) g.colour(W, L.wood).box(.2, .2, 3.6, x, 2.9, 0).box(.16, .5, .16, x, 3.2, 0);
    g.colour(W, L.wood).box(5.9, .18, .16, 0, 3.4, 0);
    for (const s of [-1, 1]) { const zc = s * 1.15, yc = RIDGE - tn * 1.15 + .05; g.colour(0x3c4f3f, L.rust).push(0, yc, zc, 0, s * A).box(6.5, .07, 2.55).pop(); }
    g.colour(0x3c4f3f, L.rust).box(6.5, .07, .35, 0, RIDGE + .05, 0);
    g.colour(W, L.wood).box(3.8, .05, .45, 0, .5, -1.4).box(3.8, .05, .45, 0, .5, 1.4);
  }) };
  K.fountain = { hit: [[0, 0, 2.2]], main: G((g) => {
    g.colour(0xb9b6ac, L.stone).cyl(2.3, 2.3, .12, 20, 0, 0, 0, true).cyl(2.1, 2.1, .62, 20, 0, 0, 0, false);
    const ring = Array.from({ length: 21 }, (_, i) => [Math.cos((i / 20) * 6.2832) * 2.05, .66, Math.sin((i / 20) * 6.2832) * 2.05]); g.colour(0xb9b6ac, L.stone).tube(ring, .15, 6);
    g.colour(0x1b3a45, L.smooth).cyl(1.95, 1.95, .005, 20, 0, .6, 0, true);
    g.colour(0xb9b6ac, L.stone).cyl(.32, .22, 1.15, 12, 0, .1, 0, true).dome(.75, 14, 0, 1.2, 0, .3);
    g.colour(0xb9b6ac, L.stone).cyl(.12, .1, .55, 8, 0, 1.4, 0, true);
    g.colour(0xd7e8ee, L.smooth).cyl(.03, .09, 1.2, 8, 0, 1.55, 0, true);
  }) };
  /** abstract public art: a bronze stack, a steel ring or a twisted stele, on a plinth; 3 m tall at scale 1 */
  const art = (v: number) => G((g) => {
    g.colour(0xb2afa6, L.concrete).box(1.1, .45, 1.1, 0, .225, 0);
    if (v === 0) { g.colour(0x6b4f2d, L.metal).push(0, .45, 0, .3, .1).box(.8, .9, .6, 0, .45, 0).pop().push(.1, 1.3, 0, -.5, -.15).box(.55, .8, .5, 0, .4, 0).pop().dome(.42, 10, -.1, 2.1, .1, 1.2); }
    else if (v === 1) { const r = Array.from({ length: 25 }, (_, i) => [Math.cos((i / 24) * 6.2832) * .95, 1.5 + Math.sin((i / 24) * 6.2832) * .95, 0]); g.colour(0x8d9396, L.metal).tube(r, .09, 6).box(.16, 1.05, .16, .0, 1.0, 0); }
    else { for (let i = 0; i < 6; i++) g.colour(0x7c5a35, L.metal).push(0, .45 + i * .42, 0, i * .25).box(.55 - i * .05, .44, .22).pop(); }
  });
  K.art0 = { hit: [[0, 0, .7]], main: art(0) }; K.art1 = { hit: [[0, 0, .7]], main: art(1) }; K.art2 = { hit: [[0, 0, .7]], main: art(2) };
  K.memorial = { hit: [[0, 0, .8]], main: G((g) => { g.colour(0xaeaaa0, L.stone).box(1.8, .25, 1.0, 0, .125, 0).box(.95, 1.5, .28, 0, 1.0, -.1).box(1.05, .1, .34, 0, 1.78, -.1); g.colour(0x4d3a20, L.metal).box(.5, .32, .02, 0, .7, .055); }) };
  // ---------- distance stand-ins for tall things: same height and silhouette, a tenth of the triangles
  K.lamp_city.lo = G((g) => { g.colour(GALV, L.metal).cyl(.11, .07, 8.9, 5, 0, 0, 0, false); g.colour(GALV, L.metal).box(.08, .08, 2.1, 0, 9.15, 1.05); g.colour(0x74787b, L.metal).box(.45, .14, .95, 0, 9.12, 2.35); g.colour(0xffd9a0, L.glow).emit(EM.lamp).box(.42, .02, .78, 0, 9.04, 2.36); });
  K.lamp_campus.lo = G((g) => { g.colour(0x151618, L.metal).cyl(.15, .08, 3.9, 5, 0, 0, 0, true); g.colour(0xffdfb0, L.glow).emit(EM.lamp).dome(.27, 6, 0, 4.1, 0, 1.15, true); g.colour(0x151618, L.metal).emit(0).cyl(.3, .06, .2, 6, 0, 4.4, 0, true); });
  K.pole.lo = G((g) => { g.colour(0x75624c, L.wood).cyl(.17, .12, 10.8, 5, 0, 0, 0, false).box(2.3, .12, .14, 0, 9.9, 0).box(1.7, .11, .13, 0, 8.9, 0); }); K.pole_can.lo = K.pole.lo;
  K.pylon.lo = G((g) => { g.colour(0x9aa1a5, L.metal); for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.tube([[sx * 3.4, 0, sz * 3.4], [sx * .9, 42, sz * .9]], .16, 3); for (const y of [31, 36.5, 41.5]) { const w = y === 41.5 ? 4.2 : y === 36.5 ? 5.5 : 6.5; g.box(w * 2, .3, .3, 0, y + .1, 0); } });
  K.flag.lo = K.flag.main;
  for (const [k, w, d] of [['shelter', 3.2, 2.1], ['bench', .9, .35], ['bench_nb', .9, .3], ['picnic', 1, .85], ['fountain', 1.6, 1.6], ['fountain_drink', .3, .3], ['planter', .6, .6], ['art0', .8, .8], ['art1', .8, .8], ['art2', .8, .8]] as [string, number, number][]) if (K[k]) K[k].foot = [w, d];
  return K;
}
