/**
 * People an activity asks to stand somewhere. An activity adds and removes records; src/systems/people.ts draws them with the
 * bodies it already has. Nothing here needs the scene, so an activity still works when nobody draws the list.
 */
export interface GuestLook {
  /** body, an index of ARCH in people_look.ts */ body: number;
  /** clothes as 0xrrggbb */ top: number; coat: number; legs: number; bag?: number;
  /** 0 black 1 dark brown 2 brown 3 auburn 4 blond 5 grey 6 white */ hair: number;
  glasses?: boolean; pack?: boolean; scarf?: boolean; beanie?: boolean; cup?: boolean;
}
export interface Guest { readonly x: number; readonly z: number; /** where they face before the rider is near, clockwise from north in degrees */ readonly face: number; readonly look: GuestLook }
export const GUESTS = new Set<Guest>();

/** The fields of a pedestrian record in people.ts that a guest uses. */
interface Body {
  on: boolean; x: number; z: number; fixYaw: number; lead: number; frozen: boolean; st: number; rnd: number; hold: number;
  look: { arch: number; scale: number; gx: number; gz: number; head: number; flags: number; c: Uint8Array; fem: boolean; age: number };
}
const IN = 120, NEAR = 18, TALK = 12, LISTEN = 13, held = new Map<Guest, Body>();
/** Seats every guest near the rider in a free record and turns them towards the rider. Call once a frame before the crowd is counted. */
export function seatGuests(rider: { x: number; z: number }, time: number, take: (x: number, z: number, yaw: number) => Body | null, traits: readonly { fem: boolean; age: number }[]) {
  for (const [g, b] of held) {
    const lost = !b.on || b.lead !== -2;
    if (!lost && GUESTS.has(g)) continue;
    held.delete(g);
    if (!lost) { b.on = false; b.lead = -1; b.hold = 0; } // return only our own body to the free pool
  }
  for (const g of GUESTS) {
    const dx = rider.x - g.x, dz = rider.z - g.z, d = Math.hypot(dx, dz), rest = Math.PI - g.face * Math.PI / 180;
    let b = held.get(g);
    if (!b) {
      if (d > IN || !(b = take(g.x, g.z, rest) ?? undefined)) continue;
      const { look: l } = g, k = b.look, t = traits[l.body], put = (i: number, c: number) => { k.c[i] = c >> 16; k.c[i + 1] = c >> 8 & 255; k.c[i + 2] = c & 255; };
      k.arch = l.body; k.fem = t.fem; k.age = t.age; k.scale = k.gx = k.gz = k.head = 1;
      put(0, l.top); put(4, l.legs); put(8, l.coat); put(12, l.bag ?? 0x2a2a2c); k.c[3] = l.hair; k.c[7] = k.c[11] = k.c[15] = 0;
      k.flags = (l.glasses ? 4 : 0) | (l.pack ? 8 : 0) | (l.cup ? 16 : 0) | (l.beanie ? 32 : 0) | (l.scarf ? 64 : 0);
      b.lead = -2; b.frozen = true; b.hold = 0; held.set(g, b);
    }
    b.fixYaw = d < NEAR && d > .5 ? Math.atan2(dx, dz) : rest;
    b.st = d < NEAR && (time * .11 + b.rnd) % 1 < .7 ? TALK : LISTEN;
  }
}
