# Altgeld Hall: references, confirmed facts, recognisable features

Created: 2026-12-22. Last Updated: 2026-12-22.

Model: `tools/hero/altgeld.py` (+ `altgeld_parts.py`, `altgeld_json.py`, `altgeld_shot.sh/.mjs`), output `public/landmarks/hero/altgeld.bin` / `.json`.
Pictures were only LOOKED at (never copied into the repo, nothing used as a texture). Fetched with a generic client name.

## Sources (nine independent, public)

| # | Source | What it gave |
|---|---|---|
| S1 | Wikimedia Commons, Category "Altgeld Hall" (46 files; licences CC BY-SA 3.0/4.0, CC BY 2.0, public domain) | The photographs below |
| S2 | S1 "2013 Altgeld Hall University of Illinois from north" | Front: tower left, gable, portal, conical turret right |
| S3 | S1 "2013 ... from east", "... bell tower", "... bell tower top" | Tower on all sides: three tall belfry bays per face, arcade of small arches, corner shafts, tile pyramid |
| S4 | S1 "2013 ... from west" and "... southwest tower" | West/north-west corner, polygonal turret, wing with arched windows, the octagonal stair turret with red tile cone in the court |
| S5 | S1 "Altgeld Hall - UIUC - DSC09094" (public domain), "Altgeld Hall and Alma Mater" | Relation to Alma Mater, portal and gable seen from the lawn, tower proportions |
| S6 | S1 "Altgeld Entry Way", "Altgeld Hall uiuc" | Portal arch, inscription band with chequer frieze, paired arched windows under relieving arches |
| S7 | S1 "Altgeld Hall, University of Illinois - Winter" and "- side view", "East side of Altgeld Hall" | Buff-brown rock-faced sandstone wings, belt courses, cornice, hipped red tile roofs, window rows |
| S8 | S1 "Night View of Altgeld Hall", "Gargoyle of Altgeld Hall" | Belfry lit at night; stone character and carving |
| S9 | Wikipedia "Altgeld Hall" (text) | Architects, dates, style, 132 ft tower, 15 bells (7.5 tons, McShane), chime dedicated 30 Oct 1920, additions 1914, 1919, 1926, 1956, one gargoyle |
| S10 | Wikipedia "Altgeld's castles" (text) | North entrance still shows the engraved words "Law Building" |
| S11 | LAS Illinois, "Building histories" (text) | Richardsonian Romanesque, Nathan Ricker with James M. White, 1896-97 |

Data (truth for position, footprint, heights): OSM/Overture outline in `core_outlines.json`, USGS lidar roof heights (`raw/lidar.npz` through `Site`).

## Confirmed facts and where they come from

- Style Richardsonian Romanesque, architects Ricker and White, built 1896-97 (S9, S11). Wings added 1914, 1919, 1926, 1956 (S9).
- Tower 132 ft = 40.2 m (S9); lidar peak 41.9 m with the finial (data). Model: finial tip 41.9 m.
- Tower: dark, coursed, rock-faced stone with pale mortar joints; four ROUND engaged corner shafts rising from a weathered (green) ledge to a corbel table, each capped by a ringed stone cone with a small cross; three tall slender belfry bays per face with clustered colonettes, round arches with radiating rock-faced voussoirs and an iron grating; a string course; an arcade of five small round arches per face; red-orange clay tile pyramid roof with a cross (S2, S3, S5).
- Tower base stage: paired arched window under a rock-faced relieving arch (north, west, east faces seen) (S2, S3, S6). South face assumed alike (not seen).
- North (Green Street) front, left to right as seen from the street: tower, gable, polygonal turret with a ringed stone-grey conical roof, then the long wing (S2, S5, S6, S9 photos).
- Gable: great round portal with radiating rock-faced voussoirs and engaged colonettes, a small arched light with relieving arch on each side of it, steps up to the door; a band with a chequer frieze carrying the carved words "LAW BUILDING" (S10 and photos); above it three paired-arch windows each under a relieving arch with a cream tympanum holding two small lights and an oculus; four tall slit lights high in the gable; stone raking coping and a boss at the apex (S6).
- Wings: warm buff-brown rock-faced sandstone, dark rough base courses, belt courses at each floor, heavy bracketed cornice, hipped red tile roofs; round-arched windows with cream surrounds on the first main floor, rectangular windows above; three to four storeys (S4, S7).
- Octagonal stair turret with red tile cone in the re-entrant corner on the west side, next to an arched passage (S4). Position from lidar (a 19 to 22 m peak at x -11..-9, z 70..75).
- Gargoyle exists, "the only one on campus" (S9, S8). Its position was not established.

## Confirmed by data (not by pictures)

- Outline of 17 edges; anchor (-0.8, 49.6); ground 221.94 m; north front at z = 31.4.
- Tower centre (12.0, 35.0), 7.4 m between shaft centres (lidar corner caps); roof peak 41 m.
- Gable ridge 20.9 m above ground at x 1.5; wing eaves about 14.6 m, south block about 12.8 m; east block flat deck about 17.5 m; west wing ridge 19 m.

## Could NOT confirm (left plain or left out)

- Position and design of the gargoyle (not modelled).
- A 1 m wide, 9 m high lidar strip north of the tower base (x 9..14, z 30..31): not identified, not modelled.
- The 5 m high low roofs in the inner court (x -1..9, z 72..76): not modelled; the main roofs cover it.
- Exact window count and spacing on the rear (south and east) elevations: a regular bay rhythm taken from the wings seen in S7.
- Door leaves of the portal, the lettering on the fanlight (modern signage), bells inside the tower (not modelled; the chime is audio).
- South face of the tower; chimneys (one stack placed where lidar shows a roof object is NOT confirmed, see script).

## The ten features that make it recognisable

1. Dark rock-faced stone tower, square, with four round corner shafts.
2. Red-orange clay tile pyramid roof with a cross.
3. Three tall slender belfry bays per face with colonettes, arched heads, iron grating.
4. Arcade of five small arches and a corbel table under the roof.
5. Ringed conical stone caps on the corner shafts.
6. The great round portal at the foot of the gable with radiating voussoirs and steps.
7. Gable with three paired-arch windows under relieving arches and four slit lights.
8. The inscribed band with a chequer frieze ("LAW BUILDING").
9. The polygonal turret with a conical roof at the north-west corner.
10. Long buff-brown sandstone wings with belt courses, arched first-floor windows and red tile hip roofs; green copper ledge at the tower base.

## Viewpoints compared (render against photograph, same side)

See the rounds list at the end of the report in the agent's final message; each is compared against S2 (north-west low), S3 (tower), S4 (west), S5 (lawn), S6 (portal), S7 (east wings), S8 (night).

## Round 2 (2026-12-22): stone colour
- Tower, front and wings used `granite` (tint 0.55, near black in shade) and orange `sandstone`. Now one stone slot for all: `stone_ashlar` when slots.json has it, else `limestone_rock` (rubble texture, tan). Arch rings, quoin-like blocks and trim use `limestone`. Tower cone caps are stone, as in photos (not slate).
- Requested slot (slots.json is read-only for this job):
  "stone_ashlar": {"tex":"h_sandstone","tile":3.0,"tint":[0.9,1.0,2.4],"rgb":"#8a7466","rough":[1,0.0],"metal":0,"ns":1.3}
  Same coursed-ashlar texture as sandstone, blue lifted so it reads pinkish brown-grey. Rebuild with `.venv/bin/python tools/hero/altgeld.py` then `altgeld_json.py`.

## Round 3 (2026-12-22): two-photo check, stone, courses, lettering
Photos looked at (Wikimedia Commons, not stored): "2013 ... from north", "2013 ... bell tower top", "2013 ... from east", "Altgeld Hall - UIUC - DSC09094"; "Altgeld Entry Way" is only a floor mosaic (a lyre in the lobby), not the entrance.
- **Lettering kept.** In the enlarged "from north" photo the recessed plaque in the pale band reads LAW BUILDING (the word BUILDING clearly, LAW faintly), with a chequer frieze on both sides. The fanlight carries a modern sign "MATHEMATICS" (not modelled). The plaque in the photo is shorter than the band; the model's plaque is about as wide as the door.
- **Stone.** Tower, shafts and turret now use `stone_dark` (photos: charcoal grey-brown, near black in shade, pale mortar). Front gable and wings stay `stone_ashlar` (warmer brown-grey). Light accent stones are now ashlar too (they were bright limestone and read as white dashes).
- **Courses** about 0.22 to 0.4 m high on the wall, 0.26 to 0.38 m on the round shafts (photos: about 0.25 to 0.35 m).
- **Roof tile** clay_tile reads red-orange near and far, as in the photos (sunlit orange, dull-light brick red). Tower top, three belfry bays, five-arch arcade, corbel table and ringed stone cone caps with crosses were compared with "bell tower top" and match in count and order.
- Not checked: the tower south face, the rear wings from a second photo, the gargoyle, chimneys.
- Colour I would like in slots.json: `stone_dark` is fine for the tower; `stone_ashlar` rgb #85756a looks slightly light and purple against the photos (wings read about #6e6258 in shade); a variant `#76695d` would be closer.

## Round 4 (2026-12-22, job campus2): stone as geometry

One command, also after a change of the terrain: `.venv/bin/python tools/hero/altgeld.py && node tools/hero_pack.mjs`.

Photographs looked at (Wikimedia Commons, none stored, none traced): the 2013 set "from north", "bell tower top", "from west", "southwest tower", "from east"; "DSC09097"; "Altgeld Hall, University of Illinois"; "Winter - side view"; "East side"; "Gargoyle"; "Night View"; "Bells in Altgeld Hall Tower"; "Altgeld Hall uiuc".

- Stone: dark grey-brown rock-faced broken ashlar with pale pinkish pointing on the 1897 part, warmer brown on the later wings. Texture `h_altstone_{c,n,a}.webp` is our own work (`altstone_tex.py`: 63 stones in a 3.2 m tile, seeded noise, no photograph), released CC0. The same layout places the stones as geometry (`altgeld_stone.py`), 3 to 9 cm proud, so drawn and modelled stones coincide. Near level only.
- Arch stones are long wedges of the wall stone, 13 to 21 to an arch.
- The strip seen by the lidar at 8.6 m height, z = 30, is the weathered top of the projecting tower base; it is now modelled.
- Heights from the lidar: tower cornice 31.2, corner caps to 34.5, tip 41.9, turret eave 15, stair turret centre (-8.4, 72.7) with eave 17.0 and tip 22.5, porch 6.6; east eaves 12.8 south of z 77 and 14.6 north of it.
- The belfry is open right through, with the chime on two frames; at night lamps inside make it glow (night photograph).
- Steps: `steps()` counts risers from the live ground (`live_ground.py`).
- Far level and shadow built by hand (`altgeld_far.py`): the simplified copy fell into shards, and it is the first thing seen at the start point.

Not confirmed or left out: the exact place of the gargoyle, the carving of the portal capitals (plain mouldings), the number and size of the bells (15 in the sources, sizes estimated), stone sizes wing by wing.
