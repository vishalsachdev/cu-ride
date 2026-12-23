# McFarland Memorial Bell Tower (carillon): photo notes

Created: 2026-12-22. Last Updated: 2026-12-22.

Model: `tools/hero/union_mcfarland.py` (slug `mcfarland`). Facts for the Illini Union are in `union.md`.
Photos looked at (Wikimedia Commons "McFarland Carillon" category, not stored): closeup from northwest, closeup (black and white, along the slot), "Bell Tower - UIUC - DSC09141" (whole tower along the slot).

## Read from the photos
- Belfry: six trays, five tiers of bells (5 large with the middle one largest, 7 small, 5 large, 7 small, 5 large), the great bell hanging below the lowest tray; bells are dark bronze, about as tall as wide. Corner posts with gusset plates, cross bracing on the sides.
- Roof: dark standing-seam metal, truncated hip, flat top, wide deep fascia. Flat top is about half to 60 percent of the eave width; the flat top is plain (no cap, no vent).
- Piers: brick, pale limestone lining the U slot with a scooped curve at the top of each pier; tall arched recesses at the foot of the faces.
- Slot walkways: one railed walkway just below the pier tops (curved flight below it seen from the north-west), two plain dark cross-beams lower in the slot (heights scaled from DSC09141: about 32.8, 27.4 and 23.3 m).

## Changed in round 3
- Bells are separate bronze shapes (`bell_bronze`): lip, waist, shoulder, crown, headstock, height about 1.7 times the radius; large radii 0.36 to 0.62 m, small 0.19 m. They read as bells at 30 m and 15 m from the slot side.
- Walkways: three kept, moved to the photographed heights; only the top has rails. The old extra rails are gone.
- Roof: flat top widened (inset 1.5 m), eave 48.4 m, the extra cap box removed. Lidar apex 53.6 m unchanged.
- Posts no longer hang down into the slot below the lowest tray.

## Changed in round 4 (judge 3 review)
- Judge claim "solid black box, stack of shelves": true for the old model (double posts, 0.56 m deep tray fascia, side bracing on all faces, five tiers of bells in a continuous row on every face). Now: one slim post per corner with gusset blocks at each tray, thin deck plus 0.3 m edge beams, one diagonal brace per tier on two faces only, bells in 3 big or 5 small per face with gaps (big 0.46/0.62/0.46 m radius, small 0.2 m). Seen from 37 m east at 25 m height and from 160 m the sky shows through between trays and the bells are separate shapes. Bells no longer float (headstock now touches the tray).
- Judge claim "roof is a pyramid": false. The roof was already a truncated hip with a flat top (photo "closeup from northwest": flat top, deep fascia); unchanged.
- Judge claim "brick pale pinkish tan, photos russet": true in render (salmon in sun, photo deeper red-brown). The slot brick_red tint is the cause; I tried brick_red_deep, which renders flat pale grey-pink (flat colour, no texture) and is worse, so it stays brick_red. Colour request is in the answer, slots.json not edited.
- Judge claim "slot with three walkways not visible": false from the slot side; the three walkways show in a 60 m south view and in the 160 m view (`shots/e_mc.jpg`, `shots/d_mc_1.jpg`).
- Near 23k tris, mid 18k, far 0.6k.

## Not confirmed (plain or approximate)
- Bell count per tier on the side faces, the curved flight under the top walkway (not modelled), the seam stair, interior core, whether the base recesses are open passages.
- The roof rise is between my two estimates from the photographs (0.4 to 0.6 of the eave width).

## Round 5 (2026-12-22, job campus2): the belfry is a hexagon

One command, also after a change of the terrain: `.venv/bin/python tools/hero/union_mcfarland.py && node tools/hero_pack.mjs`.

Photographs: "McFarland Carillon ... closeup", "UIUC Bell Tower", and the three of the earlier rounds (Commons, none stored).

- Correction: seen along the slot the belfry shows one wide front and two slanting sides with ladders, and the roof one trapezoid with a triangle left and right. So the plan is a hexagon whose six posts all stand on the two piers, and the roof is a ridge roof, not a truncated pyramid. The earlier square frame had two posts hanging over the slot.
- 48 bells (Wikipedia): three tiers of five, two tiers of seven small ones front and back, four on the slanting sides, the great bell lowest. Tiers read off the photographs, the split of the small ones is ours.
- Pier tops scooped out toward the slot. The arches at the foot are open: one can see through (photograph "UIUC Bell Tower").
- Foot, paving and arches start at the live ground (it is 0.74 m above the record height).
