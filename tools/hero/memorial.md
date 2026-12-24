# Memorial Stadium (Champaign): what is confirmed, from what

Created: 2026-12-22. Last Updated: 2026-12-22 (round 4). Script: `tools/hero/memorial.py` (with `memorial_common.py`, `memorial_stands.py`, `memorial_towers.py`).

Frame used by the script: metres, `a` east, `b` south, `y` up, `y = 0` the field (site.y 223.12 m). The whole stadium is yawed 1.0 degree: the east and west walls are 1.0 degree off north-south in the OSM/Overture outline (east wall x -548.29 at z 1117.7 to -546.5 at z 1223.9, west wall -742.95 at 1121 to -741.04 at 1227). Origin of the frame: world (-644.5, 1172.0).

## References looked at (none copied into the repo, no photo used as texture)

1. Wikipedia, "Memorial Stadium (Champaign)": architect Holabird & Roche, opened 1923, English Brothers contractors; U-shaped, double-decked east and west stands; single-deck horseshoe at the south; about 200 pillars on the east and west facades; 183 to 189 carry names; press box on the west balcony 1967, three-level press box and suites on the west 2008; 36 x 96 ft video board 2013 and two 420 ft ribbon boards between decks.
2. Illinois Alumni Association, "100 Years of Memorial Stadium": 200 Doric columns on the east and west sides, built of steel, cement, brick and limestone, 1.2 million bricks from Danville; 546 ft long, 112 ft high; limestone tablets in the vestibules to the colonnades (2002); 12 ft Grange statue on the west side (2009).
3. Waymarking, "Memorial Stadium Colonnade": limestone colonnade, outer walls brick with limestone relief panels, each corner tower carries three medallions (Athena's helmeted head, discus thrower, owl) and six rectangular reliefs ("Education", "War", "Athletes" high above the large windows; three over the corner doorways); dedication plaque on the south-west exterior.
4. Illinois News Bureau on the Hinders and Bross book: "a hybrid, with a hemispherical shape and tiered seating", horseshoe enclosed 1929, press box 1960s, Colonnades Club 2000s.
5. STORIED (Illinois Advancement): 200 columns support the east and west sides, 189 carry names "etched in limestone".
6. Wikimedia Commons photographs, looked at only: aerial panorama of the bowl from the west stand (colours, towers, bowl proportions, lower brick wall), "August 2004" west facade (columns, entablature, attic, arched gates), a gate-side view with the ramps and gate numbers (arch with scroll brackets, steel windows, railings), a 1923 newspaper panorama (original form: no horseshoe, two decks, corner towers), a night photograph of a corner tower with medallions and urns, a field-level view of the west stand with the 1967 press box and a lattice light tower, a bronze dedication plaque (Holabird & Roche, English Brothers, 24 October 1924).
7. Library of Congress, Holabird & Roche presentation sketches (1921): they show a colonnade that wraps the horseshoe and pools. NOT as built; used only to see the intended proportions of tower and colonnade. Nothing from them is modelled.

Data, not references: footprint and ring (OSM/Overture via `public/data/venues.json`), roof and ground heights (USGS 3DEP lidar `raw/lidar.npz`), measured with `Site('Memorial Stadium')` and sampled on the rotated stadium grid.

## Measured from lidar (heights above the field, m)

| Feature | Value | How |
|---|---|---|
| Field pit | a -38.5 .. 38.5, b -67 .. 85, floor 0.0 | roof grid has no return there; ground 0.08 |
| Ground at the walls | east and west 5.3, south 3.3, north 0.4 | `grnd` samples a few metres outside |
| East and west outer wall | a = +-97.5 (colonnade block), corner towers 2 m behind at +-95.4 | ring jogs at b +-63 |
| Colonnade | b -63 .. +63, top (entablature and roof) 29.0 to 30.0 | roof rows |
| Attic behind the colonnade (east) | 34.6 to 35.0 at a = 92, whole length | roof rows |
| Corner towers | a +-66 .. +-97, b +-63 .. +-85, flat roofs 27 to 28 | roof rows |
| Lower tier | rises 0.2 -> 9.2 over a 38.4 -> 64.3 (slope 0.35), ends at a cross wall | profile at several b |
| Upper tier | front at 18.0 (a 65), rises to 33.5 at a 90, then the attic | profile at several b |
| Fascia between the decks | the roof return jumps from 9.2 to 18.0 over 1 m: the overhang | profile |
| West suites block | face a = -91.7, roof 42.3, press box 47.2 (b -22 .. 20), crown 49.0 (b -10 .. 5), b -58 .. 58 | roof rows |
| West pale block in front | a -97.4 .. -93.4, b -16 .. +12, top 38.5 | roof rows |
| South horseshoe | outer ellipse rx 66.5, rz 25, centre b 82 (apex b 107), top 13.0, front rises 3.4 -> 11.6 | ring and profile |
| North bleachers | b -67.5 (front, 3.8) to -98 (19.3), a -39.5 .. 39.5; roof returns 17.8 at z 1076, 19.1 at z 1074 | profile |
| Light towers | NE and SE roofs only, crown 44.2 | spikes in the roof grid |
| North fascia | one thin edge 24.4 (28.4 spike at a +0..) at b -100.5 .. -98.5, a -39 .. +39 | roof grid north edge (round 2 read this as the scoreboard: wrong) |
| Video board | crown 31.6 .. 32.4 at the SOUTH end, world z 1282.5 .. 1287, x -661 .. -623 (OSM: two buildings named "Scoreboard", ids 20753 and 33973) | roof grid and tile records (round 3) |
| North and south annexes | flat roofs 5.8 to 9 | roof grid |

## From the photographs (the facts the script uses)

- Lower wall: red-brown brick with some darker bricks, light mortar, limestone water table; round-headed gates with a limestone surround and a small projecting hood on scrolled brackets, double green doors, fanlight; between the gates narrow tall steel windows; gates are numbered (even numbers on the west). Concrete steps and ramps with black railings at the foot of the wall.
- A limestone string course closes the brick wall and is the floor of the gallery; the gallery is open behind the columns and dark; a black railing at floor level between columns; a second, inner row of slender columns is visible through the gaps.
- Columns: plain smooth limestone shafts with a very simple Doric-like capital (round echinus, square abacus), slightly tapered, evenly spaced, no flutes. Above them a plain architrave, plain frieze, projecting cornice with a green copper gutter; behind and above, a brick attic with a limestone cornice and coping.
- Corner towers: brick, limestone cornice, small urn finials at the roof corners, round medallions in the upper brick, large tall windows with limestone frames, relief panels.
- Inside: the lower bowl rises as a plain concrete rake with orange chair backs in blocks and aluminium benches elsewhere; a low brick front wall at the field; the upper deck sits on steel columns above the lower tier, its fascia carries the black ribbon board.
- Seat colours, orange end zones, yellow goalposts, white lines: standard field marking and photographs. No university logo or lettering is modelled.

## Could not confirm, so left plain or approximated (stated in the script)

- Exact number of gates (counted from the 2004 photograph, ten per side modelled at 12.5 m), their exact position, the number and pattern of the narrow windows.
- Whether the inner colonnade row has the same pitch as the front row: modelled as the same pitch, aligned behind each front column, with 100 columns per side in the front row (the sources say 200 in total east and west).
- The faces of the corner towers other than the end and field faces: left plain brick with cornice and medallions. The exact count and placement of the doorways and reliefs on each tower (Waymarking gives counts only): two doorways on the end face, three relief panels above the windows, two above the doorways, three medallions.
- The back of the north bleachers (steel frame), the south horseshoe wall (plain brick, no gates or windows modelled, none seen in the references), the flank blocks and annexes: plain, at the lidar heights.
- Interior of the concourses: only dark openings behind the colonnade and under the upper decks.
- The west pale block in front of the suites: plain, only its box (lidar) is known.
- Brick bond pattern and the dedication plaques: not modelled.

## The ten things that make it recognisable

1. The long limestone colonnade on the east and west faces, 100 columns a side, with its plain entablature and green copper gutter.
2. The tall plain red-brick wall under it, with the string course and the row of round-headed limestone gates with green doors.
3. The brick attic above the colonnade.
4. The four brick corner towers, with their cornice, medallions, big windows and urns.
5. The U plan: two tall straight stands and the lower horseshoe to the south, open north bleachers.
6. The huge brick scale: 195 m wide, 30 m high at the colonnade.
7. The 2008 white and glass suite block and press box on the west, in contrast to the 1923 brick.
8. The two decks with the black ribbon board along the fascia, and the seating rake with aisles and orange chair backs.
9. The sunken field with its end zones, lines and goalposts, and the lattice floodlight masts on the east towers.
10. The steps, ramps and railings along the foot of the walls and the large video board at the north end.

## Views compared (render vs reference)

Viewpoints rendered in the real renderer (shots/m2/): east wall from the lawn at 3 m camera height (r2, r3, nh = generic building for contrast), north-east and south-east corners (r1, r4), north end and south end (r4), west facade (r4_W, compared with the 2004 west exterior photo and the gate-side photo), close ride-by at 1.7 m beside the east wall (r5_Rid, compared with the gate-side photo), distant skyline from the lawn (r5_In), night at 21:00 from the east lawn (r6_Night). Rounds: the first export was invisible until the hero levels loaded (kit loads late); r1 to r3 fixed the sill and notch bug and the lod ranges (the model had lod 0 only, showing low-level spikes at range); r4 showed the north and south ends (flat brick north bleachers, annexes in place); later rounds cut the mid level to 13k and the far level to 2.7k triangles.

Differences left after the last round: limestone reads a little yellow next to the photographs (shared slot colour); interior of the bowl was not compared from the saddle (the bowl lies behind the walls); the south horseshoe and the north end were only checked as silhouettes.

## Round 2 (2026-12-22): north frame, colonnade at every level, limestone

References looked at (Wikimedia Commons, not stored): "Memorial Stadium Champaign East Exterior 2013" (colonnade, brick back wall of the gallery, arched gates), "West Exterior 2013" (gate, ashlar limestone corner, string course), "Jumbotron 2013" (the video board from the north: dark slab on heavy concrete piers and a deep beam, the concrete frame of the north bleachers behind it with raking beams and a dark underside), "Panorama" (seat colour, brick towers, north end).

Changed:
- North bleachers: the thin black steel rods and the open underside are gone. A concrete frame now: closed sloping soffit, a raking beam under every bay line (11 lines, 7.2 m), square columns on four rows, cross girders and ties, a back fascia. Far level: soffit, back face, a few piers. Positions of the columns are NOT confirmed (the photo shows the pattern, not the count).
- Video board: dark slab (paint_black), deep concrete cross beam, three piers to the ground (it floated on short legs before), the name in orange capitals on the back (the real board carries it; the logo is not modelled).
- Colonnade: column shafts slimmer so the gaps read; the inner row is half a pitch offset and in concrete (dim); the gallery back is brick with tall dark recesses (every fifth column, pitch not confirmed); the gallery roof has a dark underside. Mid level: shaft plus capital per column. Far level: a concrete-grey band with a dark stripe every second column, so it reads as a pale band with a rhythm and is not simplified away (far level is 2.9k triangles).
- Footings of walls and towers go down to -3 m: no open undersides when the ground is lower (north side).
- Seats and end zones use paint_orange (the photographs show orange end zones); paint_red is not used. Slot count stays 11 in the near level.
- Limestone: `marble` stands in for `limestone` (the shared slot is yellow). Constant LIME in `memorial_common.py`.

Tried and dropped: `brick_maroon` for all brick (right in sun, nearly black on the shaded east face).

Not done / weak: stone is a little whiter and colder than the photographs (needs a slot, see requests in the report); brick looks orange in direct sun (shared slot); upper-deck back rail raised to touch the attic; the other faces of the towers, the south horseshoe and the gate windows are unchanged and plain.

## Round 3 (2026-12-22): the board moved, a closed north end, gates, railing, slots

Photographs looked at (Commons, looked at only, none stored): "Memorial Stadium Champaign Jumbotron 2013" (the board from outside), "... East Exterior 2013" (full west front with the 12 ft statue, glass suite block and ILLINI sign: the file name says East, the statue and even gate numbers say west), "... West Exterior 2013" (gates 19 to 23, oblique along the wall, brick, ashlar corner), the DJI aerial "DJI_0192" over the field from the north (both ends, both stands), and a high aerial of campus (orientation only).

Found and fixed:
- **The video board was on the wrong end.** Round 2 put it at the north edge because the roof grid shows a 24 to 28 m edge there. The tile data has two OSM buildings named "Scoreboard" at the SOUTH end (world z 1282.5 to 1287, x -661 to -623) and the lidar crown there is 32.4 m. The aerial shows the board behind the horseshoe with the State Farm Center beyond. It now stands there on a deep cross beam and four piers (width 38 m from OSM, screen 29.3 x 11 m from Wikipedia; the split of height between screen, light strip and beam is estimated). Name in orange capitals front and back, no logo. The two OSM "Scoreboard" buildings drew as floating windowed slabs: they are now hidden through `hide.ids` [20753, 33973] in memorial.json.
- **North end is closed.** The aerial shows the north back as: a brick lower storey with two dark openings (at a = +-7.8), pale pylons, an open level behind slender white columns paired round the openings (a = +-5.5, +-10.4, +-21.5, +-26.3, +-38.5, read off the photo, about 1 m), and a deep pale fascia slab on top (lidar 24.4 m). Modelled: brick storey, openings with dark recess and threshold, concourse floor, dark back wall, columns, end walls, fascia with coping, a concrete floor slab under the whole rake (the black void floor is gone), a front wall under the first row, and the sloping soffit kept. The old interior frame (rows of columns, girders, knee braces) was hidden behind walls and is removed. Not modelled: the stairs at the openings, the grilles in the brick, the lights and poles on the roof, the 28 m spike near the centre (unknown).
- **Gates** (three photographs): square double door with limestone surround, cornice hood on two scroll consoles, a round-headed window above in its own arch. Before: one round-headed door. Four narrow windows between gates (was 3), as in the front photograph. Heights scaled from the photographs, about 0.5 m.
- **Gallery railing**: black rail and balusters between the columns (all photographs show it), near level only.
- **Slots**: LIME is now `limestone_pale`, BRICK `brick_red_deep` (11 slots near).

Colonnade check against the photographs: from the front photograph about 10 columns per gate bay of 12.5 m, 100 per side matches the sources (200 total). Shaft thickness against pitch about 0.5, as modelled. Entablature about 3 m, as modelled. The columns in the photographs read about 15 to 20 percent shorter against the wall than modelled (6.2 m against 7.45 m by pixel ratios, perspective unknown): NOT changed because the lidar roof (29 to 30 m) and the string course height do not decide it. West attic: the front photograph shows only about 1.5 m of brick above the cornice before the glass block; the model has 5.5 m (lidar on the east side only). Not changed, not measured on the west. Both walls were compared with the same photographs; no separate east photograph with a clear colonnade was found.

Judge items traced (not mine, with evidence):
- Dark curved object near (-770, 1186): a ring-shaped prop inside a small fenced enclosure on the lawn, drawn by the `props` system (it vanishes with off=props, stays with the hero off). It stands on the ground; seen from the saddle against the wall it reads as floating.
- Long thin grey rods and floating windowed slabs: vanish with off=buildings and stay with the hero off (shots r3: mq, mp). They are generic tile buildings. Candidate pieces: "Henry Dale & Betty Smith Football Center" parts (ids 20757, 34328, with `pt`/`sid`) and "Activities and Recreation Center" (id 20758); not narrowed further.
- Camera standing inside outlines: the earlier north shots at z 1010 to 1050 were inside the ARC outline (x -753..-551, z 952..1062).

Not checked: the south horseshoe wall detail, the corner towers (unchanged), the west block against a photograph from the field, night, rain, the mid level of the new facade (only checked at 300 and 520 m in the far/mid levels), the 1 degree yaw effect on the board position (about 0.4 m).


## Round 4 (2026-12-22): judge report 3 checked against photographs; twin columns, dark doors, measured heights

Photographs opened (Commons, looked at only, none stored; the file names are partly swapped, see below): "Memorial Stadium Champaign East Exterior 2013" (shows the WEST front: Grange statue, glass suite block; no gate numbers legible), "... West Exterior 2013" (shows the EAST wall: gate signs 23, 21, 19, 17 and "Main Stands 108 109"; odd numbers are east, so the label is swapped), "... Premium Suites 2013" (the suite block from the field side), "Memorial Stadium August 2004" (west front before the 2008 work, green doors, white press box). Counted lengths from two of them: the arch spacing is 209 px, the glass block top (lidar 42.3 m, 37 m above the ground) stands 522 px above the door sills, which gives 14.0 px/m on the wall plane; that scale is used below (check: lidar colonnade roof 29.0 against the cornice in the photo, 28.6).

Judge findings, one by one:
1. **"The colonnade reads as thin slats": true, and the cause was wrong geometry, not only the look.** The photographs show TWIN round columns: about 1.1 m thick shafts, 1.3 m between the two of a twin, 4.4 m from twin to twin (62 px in the 2013 front photograph, 3.4 twins per gate bay), a slimmer inner column behind the middle of each gap, columns 6.9 m high with capital. The model had 100 single shafts 0.6 m thick at 1.2 m (more than twice too thin, no twins). Now: 28 twins a side (56 front columns, 27 inner), shaft 1.12 to 0.94 m, base block, echinus, abacus. The "100 columns a side" of the sources is front plus inner row plus the end piers; it was matched to one row before.
2. **"A press and suite box with glass is missing on one side": false for the east, already present on the west.** Lidar a (east +), steps of 2 m: east roof 34.9 m at most (attic behind the colonnade) and nothing above; west 42.3 m over b -58..58, 47 m over b -20..+12 and at the ends, 38.5 m banner block in front. The photographs with the Grange statue (file name "East Exterior") and the suite photo are the west front: statue and the suite block with the big banner are on the west, and the east oblique photo (gate signs 23 and 21) shows only the cornice and sky above the colonnade. The judge compared the west photograph with the east side of the model. The model already had the block at a = -91.7. What changed on the west: the brick above the cornice was 5.5 m (east value copied), the photo and lidar (28.8 m behind the cornice) say 1.1 m, so the glass block now starts at 29.9 m. The big wording on the block and the banner lettering are NOT modelled (wordmark): the banner is a plain white panel with a dark glass field.
3. **"Doors are bright green": true for the model, wrong for the building today.** The 2004 photograph has green doors; the 2013 photographs (both walls) show near-black double leaves with a dark glazed transom. All gate and tower doors are now `paint_black` with `glass` transoms (far level: `interior`). The pale chain-link fence is not in the hero model: it vanishes with `off=props` (shots/m_h_sheet.jpg), so it is the props system. The photographs show a black iron picket fence; see requests.

Own open points, measured (scale 14 px/m, ground 5.3 m above the field):
- Column height: from the photographs the column base is at 19.5 m and the capital top at 26.4 m, 6.9 m; the model had base 18.1 and top 25.9, 7.8 m: 12 percent too tall (not 15 to 20). The gap came from a missing brick band: string course top 18.3 m, brick band, a thin gallery floor slab at 19.1 to 19.5 m. Now `Y_FLOOR` = 19.5, `Y_COL1` = 26.4, band added. The entablature is 2.2 m (was 2.4), cornice top 28.6 m (photo 28.6, lidar 29.0).
- Brick above the cornice: west 1.1 m (done). East: the model keeps the lidar attic (34.6 m, 5.5 m above the roof slab). The east photograph does not show it from its angle; not changed, because the lidar return could be the upper-deck back wall.
- Gates: pitch from the photographs is 14.9 m, not 12.5 m, so 8 gates a side (was 10) with the statue between the middle two; four narrow steel windows between gates at 2.8 m spacing, the first 3.25 m from the gate (was 4 per bay at a different pitch). Door 2.4 x 4.5 m with a limestone surround 0.6 m wide, frieze panel, hood at 5.4 m, half-round window (2.7 m wide) above it, glazed (louvred on the west in the photograph: glazed here). I could not confirm 8 gates against the gate numbers (odd 1 to 23 would be 12 per side): the numbering may include the towers; the pitch measurement stands, the count may be off by two.
- "West wall is one flat brick plane" (shots/r3a_3.jpg): mostly true to the photographs. Both 2013 photographs show a flat brick wall without pilasters; what exists is a limestone base about 1.1 m high (model 0.9 m with a 0.14 m projection, kept), a string course, the door surrounds and hoods. What was missing was the brick band under the gallery and the right gate scale (the doors were 1 m too short against the wall). Not modelled: the ashlar limestone corner block with 0.9 m courses at the colonnade ends (the pier is a plain limestone box), brick courses (the texture does that), the gate numbers.

Other: the near level is 106.4k triangles after export (the kit's subdivision for ambient shade stops at 110k and overshoots by one chunk; `memorial.py --export` now calls `subdivide(m, 3.0, max_tris=106000)` itself, so the real count is under 110k; the old 90 over came from the overshoot). Middle 18.6k, far 2.9k, `far_slots.py` 0 wrong. The far level had dark stripes hidden inside the pale band (never visible): now proud of the band, one dark patch per gap between twins.

Looked at in the renderer: west front from 40 m (shots/m_h_sheet.jpg), west and east oblique from the lawn at 2.5 m, east wall at 25 and 15 m (shots/m_g_sheet.jpg), middle level at 347 m (shots/m_e_sheet.jpg, view 0), far level at 437 and 757 m, east from 393 m with the far level. Cameras were outside the outline (two early cameras at x -565 and x -720 were inside and are not used).

Not checked: night, rain, the north and south ends after the change, the corner tower doors (made dark with the gates, not confirmed on towers), the press box and suite glazing pattern (the model keeps its lidar boxes and three glass bands, which only roughly match the dark grid in the photograph), the number of gates (see above), the inner column row from the field side, and whether the middle level is shown to a rider at all (lod 300 to 420 m: within 300 m the near level always wins).

Requests for other files: (1) props: the chain-link fence at the foot of the west wall; the photographs show a black iron picket fence about 1.8 m high with square posts. (2) slots.json: a warm pale limestone slot (the shared one reads white next to the photographs, which show a grey-beige stone), and a dark brick with a little purple (the photographs show brown-purple brick, the shared one reads pink in sun). (3) loader: the east view at 47 m showed the far level for several seconds (shots/m_f_sheet.jpg view 1) while near loaded.

## Round 5 (2026-12-22, job campus2): what one sees at 5 to 40 m, and the west side of today

One command, also after a change of the terrain: `.venv/bin/python tools/hero/memorial.py --export && node tools/hero_pack.mjs`.

Photographs looked at (Commons, none stored): "West Exterior 2013", "East Exterior 2013", "Premium Suites 2013", "East Stands 2013", "Memorial Stadium 2013", "Memorial Stadium August 2004", "Memorial Stadium, University of Illinois, Champaign, Illinois (7392065302)", "Memorial Stadium, Smith Football Performance Center and State Farm Center".

- New `memorial_facade.py`: coursed limestone base and ashlar pylons at the wall ends (blocks 0.61 m high), stepped door hoods on scroll consoles, movement joints, wall lights, gate landings and as many steps as the live ground asks for, with black pipe rails.
- Gate numbers on the east side: odd, 23 at the south end (photograph). The eight modelled gates carry 9 to 23; the real wall has more gates than the measured pitch allows, so the low numbers are missing. The west side carries none (not readable).
- West suites: dark glass in a pale metal grid of 3.9 m bays, recessed links, two glass towers and a higher one between them, white portal of five round columns. Boxes and heights from the lidar, division read off the photograph. The word on the portal is a wordmark: left out.
- Grange statue: place from OSM node 1579076639, height 12 ft (source 2). Figure of our own in `grange_figure.py` (a distance field turned into a mesh; generic face, no number, no mark). Pose confirmed on two Commons photographs, looked at only ("Red Grange Statue.jpg", "Red-grange-statue.jpg"): faces west, ball in the right arm, left arm out, stands on the left foot, right knee raised. 5716 / 416 / 94 triangles near / middle / shadow.
- Outer walls: a brick sheet 0.66 m behind the face (`wall_backing`). The gate and window openings leave T joints in the wall mesh, and the sky showed through them as white dots.
- North-west corner: no 9 m block. The outline steps back there and the lidar has only a low wall round a yard whose ground rises to 5 m.
- Collision: the "collide" ring is the outline; walls beyond it are in `wall_lines.json` (`wall_lines.py`, run after a rebuild).
- Brick is slot `brick_stadium`, stone `limestone_beige`; both colours sampled as averages from sunlit and shaded walls in the photographs.

Not modelled: the black picket fence (props), club level behind the lower stand on the west, bowl details.
