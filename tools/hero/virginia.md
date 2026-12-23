Created: 2026-12-22. Last Updated: 2026-12-22 (new model, job civic2).

# Virginia Theatre (slug virginia)

203 W Park Ave, Champaign, 1921, C. Howard Crane with George Ramey. Script `tools/hero/virginia.py` with `civic_lib.py`. Build on the M2: `.venv/bin/python tools/hero/virginia.py` (`CH_FAST=1` only for a quick look, never ship it). The older model and its notes are replaced.

**Fit to the ground again:** `bash tools/hero/civic2_build.sh virginia`. Heights come from `public/data/heights.cut`; no ground height is typed in.

## From data
Outline: OSM. The front looks north. Lidar, above ground: front block 7 m to the cornice, pavilion eave 12 m, auditorium 11.2 m at the sides to 15 m at the centre, stage house 17.2 to 18.2 m, chimney 18 m, marquee front 4.5 m out, raised stage roofs 16 and 20 m, low rear corners 3.4 and 6.2 m. The outline runs 2.9 m past the west end of the theatre into the neighbour: a plain low front closes that gap.

## From photographs (Wikimedia Commons, looked at only, none stored)
"The Virginia Theatre in Champaign IL", "Virginia Theatre 01", "02", "03", "Virginia Theatre - during sunset1", "- sunset", "Virginia Theatre.jpg", "Virginia Theater Champaign Illinois 4142" (2008, the older marquee, not used).
- Smooth tan glazed blocks with thin joints and trim in the same tan; three arched blue, white and red figured lunettes (figures simplified by hand), carved arches, spiral colonnettes, four coloured shields, bracketed eave with green gutter and red tile, balustrade with solid piers and urns, rosettes, green shop fronts with scalloped cresting, brown doors.
- 2011 marquee: green frame with cresting, cream panels with two lines of black letters, rows of bulbs, an arched lit VIRGINIA sign on each end. The panel text changes with the show, so it carries only the name, town and year.
- **There is no vertical sign on the building in any of the photographs**, so none is modelled; the two arched end signs are the lit name signs.
- Raked brick auditorium front with sunk panels and coping, square chimney with caged ladder, east return with one shop bay, iron landing and lamps on the Randolph St side (north-east photograph), basement stair railing, bollards, planters, bench (the bronze figure on it is left out).

## Not confirmed
No photograph of the rear, and only the first metres of the Randolph St side, was found. Brick piers, panels, coping, exit doors, loading door, small windows, roof ladder and pipes there are plausible work for a brick theatre of this age, not records of the real wall.

## Colours
Ships with `terra_glaze` and `slate_blue`. When `slots.json` holds `terra_virginia` and `tile_blue` (values in `civic_slots.json`) the next build takes them by itself; they are closer to the photographs.

## Known limits
`check()`: 14 degenerate triangles, about 416 open edges (letters, cresting, bulbs). Street trees stand in front of the marquee in the app's tree data.
