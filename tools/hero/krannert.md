# Krannert Center for the Performing Arts: research and build notes

Created: 2026-12-22. Last Updated: 2026-12-22 (second version: rebuilt from lidar; the sections under "First version" are history).

## Second version (2026-12-22, job krannert2): what stands now
**Commands (M2).** `zsh tools/hero/krannert_fit.sh` fits the model to the ground that is live now: reads the live heights at 1 m, rebuilds stairs, landings, bank, beds and walls on them, bakes, packs, and prints how far the ground stands above each paved surface. `zsh tools/hero/krannert_go.sh PREFIX [hour]` builds and takes pictures; `krannert_all.sh PREFIX` takes day, 17.5 h and night in one page load.

**Sources.** USGS lidar and NAIP (public domain), OpenStreetMap (ODbL). Commons photographs, looked at only: IMG 1000, 1004, 1005 (CC BY 2.0), plaza northwest and southwest, west entrance, amphitheatre (CC BY-SA 4.0), UIUC Krannert Performing (public domain), Krannertcenter01 (CC BY-SA 3.0).

**Levels from lidar** (metres above 223.57): podium 0; terrace 2.0 (x 424 to 531, z 137 to 272) with two sunken gardens at 0; plaza deck 6.5; north theatre tower 23.5, fan 10.1 rising to 13.2; south theatre tower 25.2, fan 9.4 to 12.6; tower backs lean about 1 in 7; low back boxes 6.6 to 8.0 and 5.6 to 7.2; Great Hall 20.0 falling to 15.9; its stage house 18.7, parapet 19.2; east block 14.1; north box 10.1.

**Corrections to the first version**
- IMG 1000 shows the EAST side of the Great Hall, not the west tower. The fins now stand on the right building.
- The low box behind the north tower is a building (its roof is in the air photo), not tree canopy.
- The brief asked for dark hipped roofs and a light wood fascia. Photographs and lidar show flat or single-slope roofs, dark red-brown brick everywhere and pale concrete edges. The model follows the evidence.
- The stained OpenStreetMap walls are gone: `hide.ring` covers the whole site and the model brings its own street walls, which are solid (`collideLines`).

**Slots added to slots.json (approved):** `brick_krannert`, `bronze_dark`.

**Not confirmed:** door bays, loading doors, exact lamp places, foyer interiors, vehicle ramps, steps on Gregory Street (lengthened to 9.6 m to meet the game's ground), garden planting. Rooms behind the glass are the night shader's generic rooms.

**Known limits:** people of the crowd system can stand sunk in the amphitheatre stage and the raised plaza, because they walk on the terrain and do not know the hero's floors. The bank is geometry in one flat colour over a dark ground, no leaf texture; a bare dark strip shows at its foot from 2 m.

**Checks (2026-12-22, `node tools/hero/krannert_walls.mjs`):** all 1,097 wall points stop a rider; with the model taken out 611 of them do not (control). Fitted to the corrected ground of 20:27. Near 115,654, mid 19,417, far 2,647, shadow 1,087 triangles.

---
# First version (history)

## Sources (looked at only; nothing copied into the repo)
1. Wikipedia, "Krannert Center for the Performing Arts" (architect, opening year, theatres, seat counts).
2. University of Illinois distributed museum exhibit on the building (three theatre buildings, materials).
3. localwiki.org/cu Krannert page (heights: Great Hall 76 ft, Festival 97 ft, Colwell Playhouse 92 ft).
4. R-BARC master plan page (terraces, amphitheatre).
5. Wikimedia Commons category "Krannert Center for the Performing Arts", ten photographs, all looked at in round two (generic client, one request every few seconds): IMG 1000 (p3), IMG 1004 (p4), IMG 1005 (p5), amphitheatre (p2), plaza northwest (p6), plaza southwest (p7), plaza west entrance (p9), "UIUC Krannert Performing" (p10), Great Hall interior (p1), Krannertcenter01 (p8). Licences not checked because none is used.
6. Geometry: USGS lidar (raw/lidar.npz), OSM and Overture footprints, public/data/venues.json.

## Measured from the photographs (round two)
- **Tower brick.** Mean sRGB of the west face of the west tower in p3: (102, 70, 70), standard deviation 9 to 10 per channel, so the field is one even colour. Row profile over 25 m of height: only a 2 to 4 pixel fine-course alternation (amplitude 3 to 5 grey levels), no coarse bands, no random dark lines. The coursing is thin and regular (a Roman-brick look). The old model's black random bands were wrong and are gone.
- **Brick colours, three families.** Field of towers, Great Hall, pylons: dark red-brown (102, 70, 70) shade / (116, 70, 59) sun. Fins and wedges: lighter, redder, about (176, 80, 60) in sun. Slot choice by albedo, not by name: `brick_maroon` has a mean albedo of (59, 42, 36) which renders near black (the photographs are 1.6 times lighter), `brick_dark` (74, 55, 46) is the closest slot for the field, `brick_red` (151, 95, 68) is right for the fins. So the field uses `brick_dark`; `brick_maroon` was tried and rejected (shots/krannert/r1_tower.jpg against r2_tower.jpg).
- **Concrete:** canopy (172, 158, 143), forecourt wall (187, 172, 155): warm light grey, smooth. Deck paving (120, 97, 70) in sun: warm tan-brown, the paver slot is a darker grey-brown (nearest available).
- **West tower west face (p3, 27 px per metre at 2 times):** outer fins 2.4 m wide, 0.75 m dark slot, upper field, inner fins 1.4 m wide ending at the ledge about 19.6 m up, 0.6 m slot, lower central panel with a thin concrete ledge on top. The old model had pilasters in the wrong places.
- **Great Hall wall (p2):** nine bays, each two panes (heavy and thin mullions), four rows, dark bronze frame, brick end piers a little taller than the roof, a brown brick head band, two downlights visible in the top row.
- **Canopy (p7):** fascia about 1.35 m deep, square pale piers about 0.9 m, spacing about 4 m, glazing set back, brick parapet and a pipe rail on top.
- **Stair (p5):** two flights with a landing, brick treads with pale nosings, two side rails and two centre rails, concrete cheek walls, juniper bank on both sides.

## Build, what is modelled
Cross-shaped massing of separate volumes on a raised deck (lidar 6.5 m): west tower 24.0 m, south tower 25.2 m, north and south sloped brick wedges (lidar slopes) with a thin concrete coping, Great Hall 20.4 m to 16 m with a recessed bronze wall, lettered forecourt wall, two stair flights with landing and rails, marble amphitheatre between two chamfered brick pylons, two lobbies under deep canopies, parapets with rail, six multi-globe lamp standards, two flagpoles (no flags), juniper mounds on the bank.
Slots (11): brick_dark brick_red concrete marble paver glass bronze steel lamp interior paint_green (juniper; turf was too light and cartoon-green). Counts after round three: near 104,601 / mid 18,275 / far 2,791 triangles.

## Night
The near glass is an opaque dark pane, so depth cannot come from the glass. Instead: the Great Hall wall is left unglazed so the foyer behind it is a real space (back wall, a balcony slab, ceiling downlights in three rows, warm wall panels), the lobbies have open doorway bays with ceiling lights and warm wall strips, and four `flood` lights in krannert.json (two in the foyer, one in each lobby, model space) wash the concrete and brick behind the mullions with a warm gradient. Glazed lobby bays stay dark. Pane values for the near shader are chosen so a lit pane is dim warm, never white (`LIT_*` in the script), though in the final design only the head strip of a few panes glows.

## Far level
`levels()` builds mid and far from the near model. Since slots.json carries one colour per slot (rgb rules near, middle, far), the old far-only slot remap (brick_dark to wood_dark, paver to stone_dark, marble to limestone) is removed. `far_slots.py`: krannert.bin 0 wrong.

## Not confirmed (left plain or marked as inference)
Curved drum behind the wedges (visible in p9 and p10 but its place cannot be fixed from lidar, not modelled); any north, south or east elevation detail; exact lamp, flagpole and bench positions (flagpoles placed from p5 and p10 to about 3 m); the foyer behind the Great Hall glass and the lobbies (layout is generic, only the downlights are visible in p2); the balcony level 12.1 m (inferred from the transoms); entrance widths and which bays are doors; which tower is Colwell and which is Festival (inferred from heights only); juniper mound size and spacing (cosmetic, heights follow the game terrain).
**Removed in round two:** the "west terrace", a 7 m high concrete block in front of the west tower. The lidar building class there is an irregular 6 to 8 m surface (2 to 8 returns a cell, vegetation returns beside it) and p3 shows only the low wall and an evergreen, so it is most likely tree canopy, not a building.

## Render rounds (largest differences against the photographs, fixed in this order)
1. Tower field black with random dark bands versus an even maroon with fine coursing; outer fins in the wrong places; the grey terrace block. Fixed: even brick, measured fins, ledge and slots; terrace removed.
2. Stair a thin dark ramp with knee-high rails versus a wide brick stair with centre rails; stained concrete. Fixed: brick treads with concrete nosings, four 1 m rails, wall raised and widened.
3. Canopy slab thin with a dark soffit and thin piers versus a 1.35 m fascia on square piers. Fixed, plus soffit downlights.
4. Great Hall glass a flat black plane versus a deep bronze grid. Fixed: heavy and thin mullions, transoms, head band, brick ears, then unglazed with a real foyer behind it.
5. Night windows blown-out white rectangles. Fixed: flood-lit foyer and lobbies, thin lamp strips, dim pane heads.
6. Deck paving black-brown; juniper bank missing; far level redder than near. Fixed: paver slot, mounds, far slot remap.

## Request left for another owner
`src/systems/structures.ts` draws the OSM retaining wall along x 424 (the lettered wall) as a blotchy stained slab that shows through and above the new smooth wall. Skip `retaining_wall` segments that fall inside a hero landmark's `hide.ring`.

## Round three (2026-12-22)
Photos opened this round (Wikimedia Commons, looked at only, none stored): "Krannert Center Champaign-Urbana area IMG 1000" (from Goodwin side, tower, lettered wall, stairs, juniper bank), "UIUC Krannert Performing" (amphitheatre tiers, Great Hall glass, canopy, stair, flagpoles), "plaza southwest" (canopy, glass lobby, deck). Mean tower brick in the render (108,76,63) against the photograph (100,70,70) and (117,70,59): the brick matches now that brick_dark is lighter. Changes: far remap removed; juniper moved from turf to paint_green, rounder and denser (still faceted close up). Looked at: day and night from Goodwin at 15 m, 60 m, stair, landing and top of the south stair, plaza deck, north side, 120 m. Not checked: the far level (the camera at 580 m did not show the building at all, unexplained), a second night view from the north, the cross-fade between levels. The check() step reports 178 flipped-winding edges and about 1,900 open edges (forecourt, entrances, great hall, amphitheatre); they existed before this round and were not investigated.
Remaining differences: juniper bank is lumpy close up; the stained OSM retaining wall still shows (see request); a thin diagonal rod hangs in the sky over the plaza and the north side (not from krannert.bin: it stays with krannert off and with structures off); amphitheatre tiers read as steps only from the stair landing, from Goodwin at eye height the forecourt wall hides them (the same in the photograph from the street).

## Round four (2026-12-22): juniper mass, stair colour, flipped edges
Photos looked at (Commons, none stored): IMG 1000 (from Goodwin), IMG 1004 and IMG 1005 (south stair, bank, flagpoles), plaza southwest (canopy, pale steps).
- Judge: juniper reads as umbrellas. TRUE. The photos show one smooth, dark, flat-topped bank that follows the slope, no domes. Replaced the 150-odd lathe mounds by one welded mesh (slot `juniper`, #2b4430, flat colour at every level), 0.45 m above the game terrain with a small uneven top, 0.8 m cell. It covers only x 407..423, z 191.3..218.3, the bank between the two stairs. The two extra patches (north z 139..180 and south z 230..262) are removed: IMG 1004 shows plain lawn beside the south stair and no photo shows juniper at either place. Near level went from 104.6k to 67.8k triangles. Steps and the lobby glass behind the bank stay visible (k9/k10 shots).
- Judge: steps are red stripes, photo shows pale concrete. PARTLY TRUE. IMG 1004/1005 show brown-grey treads with paler nosing lines, IMG 1000 and plaza southwest show pale grey steps; none shows bright brick red. Treads and landing now use `concrete` (they were `brick_red`); nosings, cheeks and rails unchanged. The exact tread tint (a little browner in the photos) is not matched: needs a tint, see requests.
- Judge: flipped edges and open edges. Flipped edges were TRUE: 112 from the juniper skirt winding (gone with the old mounds, new mesh checked) and 8 from three overlapping coincident-wall boxes in each amphitheatre pylon (now one shaft plus the chamfered head). check() reports 0 flipped. Open edges (about 650) are still reported: 573 are single-face lamp panels (ceiling downlights, balcony fascia, wall strips; y 17.6, 11.9, 5.1), the rest are bottoms of boxes sunk inside the stage, the steps and under the ground. I looked at the picture for each place the judge named; none shows through. Not fixed, by choice.
- Not confirmed and left as is: tower and wedge colours, foyer layout, lamp and flagpole positions (see above). Not checked this round: middle level from 110 to 360 m (my camera at 77 m west was blocked by another building), far level, the stained OSM wall that still shows beside the stairs (request in the round-three note stands).
