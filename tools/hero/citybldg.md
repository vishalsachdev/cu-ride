Created: 2026-12-22. Last Updated: 2026-12-22 (new model, job civic2).

# Champaign City Building (slug citybldg)

102 N Neil St, 1937, architect George Ramey, art deco. Script `tools/hero/citybldg.py` with `civic_lib.py`. Build on the M2: `.venv/bin/python tools/hero/citybldg.py` (`CH_FAST=1` only for a quick look: it writes the near model into every level, never ship it). The older model and its notes are replaced.

**Fit to the ground again:** `bash tools/hero/civic2_build.sh citybldg`. Heights come from `public/data/heights.cut`; no ground height is typed in.

## From data
Outline: OSM. Heights above ground, lidar: low west and north wing 10 m, main wing 13.6 m, tower corner caps 21 to 21.4 m, central bays 22.4 m, crown wall 25 m, pyramid 30 m, lantern 34 m; three roof boxes 15 to 16 m.

## From photographs (Wikimedia Commons, looked at only, none stored)
"City Building Champaign Illinois from west" (CC BY-SA 4.0), "Champaign, Illinois Municipal Building" (CC BY-SA 3.0), "City Hall (19656630)" and "City Hall Spire (19656631)" (CC BY 2.0, night, north side), "University Avenue Champaign Illinois 20080301 4107" (CC BY-SA 3.0).
- Warm buff brick, limestone barely lighter. Lower corner bays with stepped caps over a slot frieze, higher central bays with fluted and leaf relief, crown with three small windows per face, terraced copper pyramid, stepped lantern, mast.
- Teal two-part windows in columns with low-relief panels; roundels over the first-floor corner windows; louvres at the east bay of the south face.
- West door in a limestone surround with balcony and the words CITY BUILDING. South: triple window with balcony, two-bay fluted portal, closed garage bays with slots, pier block near the east end.
- North (Chester St): framed bays with triple windows, brown panels, scalloped band, narrow stone panel, lit entrance, bowed bay, three flagpoles, globe lamps.

## Not confirmed
East end (window count, door), bay count at the east half of the north side, garage door on the north side, exact globe lamp positions, roof boxes. The first portal bay is an open passage in the photographs; here it is a deep recess. The crown was seen lit in several colours; the app has one flood colour per landmark, so it is bluish white. Flags are plain cloth.

## Colours
Ships with `brick_blond` and `limestone_beige`. When `slots.json` holds `brick_city` and `stone_city` (values in `civic_slots.json`) the next build takes them by itself; they are closer to the photographs.

## Known limits
`check()`: 7 degenerate triangles, 1 flipped edge pair, about 84 open edges (74 in the lamps and flagpoles).
