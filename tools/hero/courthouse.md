Created: 2026-12-22. Last Updated: 2026-12-22 (new model, job civic2).

# Champaign County Courthouse (slug courthouse)

101 E Main St, Urbana. 1901, Joseph W. Royer; addition 2002. Script `tools/hero/courthouse.py` with `civic_lib.py`. Build on the M2: `.venv/bin/python tools/hero/courthouse.py` (`CH_FAST=1` only for a quick look, never ship it). The older model and its notes are replaced.

**Fit to the ground again:** `bash tools/hero/civic2_build.sh courthouse`. Heights come from `public/data/heights.cut`; no ground height is typed in.

## From data
Outline: OSM way 236498117. Lidar, above ground: eave 16 m, roof deck 21 to 22 m, tower tip 40 m; addition 15 m deck, ridges 18.6 to 19 m, curved entrance 10 m, covered walk 4 m.

## From photographs (Wikimedia Commons, looked at only, none stored)
"Champaign County Courthouse from north", "... from northwest", "Downtown Urbana Historic District (Champaign County Courthouse)" (south-west view) (all CC BY-SA 4.0), "Champaign County Courthouse.jpg" (CC BY 2.0, addition from the north-east), "Urbana Illinois Downtown skyline".
Red-brown brick over rock-faced red sandstone, gabled pavilions with round corner shafts, round arches, stone portal, tower with balcony, louvred belfry, dormers, seamed spire and cross, four white clock faces; south wall with tall arches, some bricked up, and a white door; addition with gables, curved entrance with lettering, colonnade and canopy walk.

## Clock
`courthouse.json` carries `clocks` (place, direction, radius of each face). `src/landmarks_hero/clock.ts` turns the hands to the hour of the app and lights the faces at night: one draw call. It needs the lines for `src/systems/landmarks_hero.ts` given in the civic2 report; without them the hands stand still at 10:09.

## Not confirmed
East and south sides of the addition, the back of the link, lamp and flagpole positions to the metre, memorial details.

## Colours
Ships with `brick_red`. When `slots.json` holds `brick_courthouse` (value in `civic_slots.json`) the next build takes it by itself.
