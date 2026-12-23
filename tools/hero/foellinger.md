# Foellinger Auditorium, hero model notes

Created: 2026-12-22. Script: `tools/hero/foellinger.py` (helpers in `foellinger_parts.py`). Output: `public/landmarks/hero/foellinger.bin` and `.json`.

## Truth sources for position and size (data, not photos)
- Anchor (101.9, 425.5) in the world frame. Dome and drum centre (103.65, 434.4) from the lidar dome top (103.67, 434.77) and an OSM circle fit.
- Drum radius 18.45 m. OSM circle fit gives 18.6 m; Wikipedia gives a 120 ft diameter (18.3 m). Agreement within 0.3 m.
- Pavilion block x 88.75 to 118.75 (30 m), copper cornice front edge z about 407.7, top 16.3 to 16.9 m (lidar). Low wings about 13.9 to 14.0 m, x about 83 to 125 (lidar). South stage block x 88.8 to 118.3, z 444 to 459.4, roof 16.4 m (lidar).
- Dome lidar profile (radius from centre: height above site y): 8.6 m: 24.2, 10: 23.3, 11: 22.4, 12.5: 21.6, 14: 20, 16.5: 18.5, 17.5: 18.2, 18.5: 16.9. Lantern top about 27.3, finial tip 28.7.
- The OSM wing and pavilion outline is lopsided, so lidar was used for those edges.

## Confirmed facts and sources
| Fact | Source |
| --- | --- |
| Architect Clarence H. Blackall, Beaux-Arts, opened 1907, 120 ft diameter circular plan | Wikipedia, "Foellinger Auditorium" |
| Granite foundation, brick and Indiana limestone, copper dome, 4.5 ft pineapple finial, 396 lights | Wikipedia (same page) |
| Pineapple about 4 ft; 396 25-watt bulbs: ring of 72 at the top, ring of 144 at the base, 12 spokes of 15 | University of Illinois histories virtual tour page (uihistories.library.illinois.edu) |
| 1983 to 85 renovation by Walker Johnson added wings and backstage (the south block) | Wikipedia; registrar.illinois.edu/foellinger-history |
| Balustrades restored 2004; compared with the Jefferson Rotunda | Daily Illini, "Foellinger gets a facelift" (2004) |
| Low dome, coupled columns, elaborate acroteria | 1967 centennial history, quoted in search results (not opened) |
| Six unfluted Ionic columns arranged 1-2-2-1 (about 1.4 m diameter), three arched entrances with round fanlights, brick end piers with windows and tile panels, stone panels with roundels, limestone entablature with wreath roundels and dentils, brick attic with inlaid tile strips, green copper cornice with lyre acroteria, long balustraded terrace, wide stairs between cheek blocks with four-globe lamp standards and steel handrails | Photographs only (see credits). Distances measured from photographs, scaled from the known 30 m pavilion width |

## Not confirmed (left plain or approximate)
- Exact column spacing, entrance widths and panel sizes: measured from photos, good to about 0.2 m.
- Forecourt and terrace plan: a semicircular forecourt from 1985 is described but not dimensioned. The model has a straight balustraded terrace with piers.
- Side door with pediment on a wing (seen once): not modelled.
- Basement louvres, drum attic strip pattern, coffered portico soffit: left plain.
- Gate and stair down at the west end of the terrace; Fountain of Creation fragments to the south: not modelled.
- South block detail comes from one photo whose face is assumed to be the rear.
- Dome colour: round 2 replaced the minty copper dome with slate panels and pale concrete seams (photographs show a dark blue-grey dome; only the cornice, lyres, lantern rim and finial are green copper, slot verdigris_dark).

## Ten recognisable features (all modelled)
1. Low ribbed copper dome with a lantern ring and pineapple finial.
2. Six unfluted Ionic columns in a 1-2-2-1 rhythm.
3. Three arched entrances with fanlights behind the portico.
4. Limestone entablature with wreath roundels and dentils.
5. Brick attic with inlaid tile strips.
6. Green copper cornice with lyre acroteria.
7. Stone panels with roundels over each bay.
8. Wide steps between cheek blocks with four-globe lamp standards.
9. Long balustrade terrace in front.
10. Curved low wings and the circular drum behind the pavilion.

## Viewpoints compared (game render beside a public photo, then fixed)
Compared to photos: the long Quad view from the north (Dori CC BY 2.0), a mid-Quad view (Beyond My Ken CC BY-SA 4.0), a close front view of the portico (panoramio CC BY 3.0), the curved wing bay (Daderot, public domain), and the rear block (Architectural Detail 04, CC BY-SA 2.0). Game cameras: 120 m north on the axis (`cam=103,1.8,300`), 55 m, 33 m and 17 m on the axis, 20 m oblique from the south-west, an inside-the-wall check at the east side, and a skyline view. The Mac Studio second machine was blocked by a Tailscale check that needs a human, so every render was local (`tools/shot.mjs` plus the helper `tools/_fo_probe.mjs` that moves the camera).

Differences found and fixed over the rounds: column proportions and entasis, lopsided OSM outline replaced with lidar edges, dome ribs rendered dashed (rebuilt as outward ribbons), black lantern cap (now copper), terracotta frames on rear panels, dentil boxes leaving open edges, the mid level distorting columns (rebuilt with an unlocked border).

## Round 2 (2026-12-22, icons judge 6.5)
Found by laying a photo beside the render: (1) every opening was 2.6 m too high, because `Op.sill` is an absolute height in the wall frame but the script subtracted the foundation depth; the doors floated above brick and the recess read black. Fixed: three arched doors now stand on the portico floor, pier windows sit where the photographs put them (about 0.7 m and 6.4 m above the floor). (2) Dome and ribs recoloured (above). (3) Lantern rebuilt: copper base ring, steel band, projecting copper crown, low domed cap, finial; no flat black disc. (4) Door sets: tan frames, tracery bars, all panes lit warm at night (they were random, so only some fanlights glowed). (5) Portico recess brightness lifted after the occlusion bake. (6) Stone uses the marble slot (cooler, lighter) because the shared limestone slot reads olive in shade. (7) Slots: 11 (brick_red, concrete, glass, lamp, marble, paint_green, sandstone, slate, steel, terracotta, verdigris_dark).
Still unconfirmed: the semicircular forecourt plan, coffered portico soffit, basement louvres.

## Credits
- Beyond My Ken, CC BY-SA 4.0 (Commons). Daderot, public domain. Dori, CC BY 2.0. Panoramio photo, CC BY 3.0. "Architectural Detail 04", CC BY-SA 2.0. 1980 aerial, CC BY 2.0.
- Photos were looked at for proportions only. None is copied into the repo or used as a texture.

## Round 3 (2026-12-22)

Photos looked at (Commons, none stored): Foellinger Auditorium (the portico photo with the east end), Foellinger Auditorium closer, Foellinger Auditorium 2007 (mid-quad view), and the earlier close and mid-quad views.
- Wing ends: the lidar roof grid shows straight end edges at world x 83.0 and 125.0, full width at z 409 and z 419, and the registry hide ring in `foellinger.json` (from the OSM-based core outline) has the same square corners. The half-round arcs (radius 5.75 m) were wrong and are replaced by square blocks: x -20.7 and +21.3 m from the axis, z 409.0 to 420.5, with the same entablature, dentils and hip roof. The round-bay windows, slab panels and arc bands are removed (no photo confirms a wing window).
- Not confirmed: whether the wing fronts step back from the pier fronts. The photographs suggest a small step; lidar and the outline put the front at z 409, flush, so it is flush.
- Colours: columns and stone `stone_cream`; dome and roofs `slate_blue` (dome and wing roofs now one slot, `slate` dropped to stay at 11 slots). The brick stays `brick_red`.
- Middle level: it was cut from the full model and the small ornaments ate the budget, so meshoptimizer fell back to sloppy mode: twisted columns and the brick attic missing at 30 to 100 m. The middle level is now cut from a copy without small ornaments (acroterions, lyres, dentils, small panels) with locked borders; the attic and straight columns come back (checked at 40 m).
- Near 102.9k triangles (ambient bake at 4 m, dome 80 segments, 12 rib steps), middle 18.4k, far 2.6k.

## Round 3 (2026-12-22, job campus2)

One command, also after a change of the terrain: `.venv/bin/python tools/hero/foellinger.py && node tools/hero_pack.mjs`.

- The panels over the entrances are solid stone with a raised border and a plain disc in a ring (both front photographs). Before: a brick field with a crossed ring, which read as a window.
- Wing fronts: stone panel with a lozenge, belts and a tile strip (right edge of the front photograph; the left wing is taken as its mirror image).
- Basement in coursed blocks with open joints; brick `brick_mcf` (brown, sampled from the front photograph), dome `copper_dome` (greyer); lyres larger (about 1.3 m); eave in pale verdigris; lamp posts dark.
