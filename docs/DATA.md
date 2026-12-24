# Data format

`public/data/index.json` tile grid, class numbers, species list. `heights.cut` 8 m terrain grid. `graph.cut` meta `{nodes:[[x,z]],edges:[{a,b,p:[x,z,...],h:highway,w:width,n?:name,o?:oneway 1|-1,l?:lanes,bl?:"L"|"R"|"LR" bike lanes,x?:crossing,sw?:sidewalk,sv?:service kind,ms?:mph}]}`. `structures.json` bridges, rails, building parts. `places.json` `[name,category,x,z]`. `uses.json` `[name,class,x,z]` ground-floor uses (class 1 retail, 2 food and drink, 3 bank, 4 bar, 5 personal service; OSM shop/amenity plus Overture places with confidence over .6 and status open; `pipeline/uses.py`); the buildings system draws a shopfront only for a building that holds one of these points or is tagged retail/commercial. `far.cut` massing by 1024 m block `[height,ground,r,g,b,x,z,...dm]`. `aerial.jpg` NAIP over the tile extent.

`t/<tx>_<tz>.cut` fields are documented on `TileData` in `src/core/types.ts`. `.cut` = gzip(u32 header length, JSON `{a:{name:[dtype,offset,count]},m:meta}`, payload), read by `src/core/cut.ts`.

Tile meta: `b` buildings (`BuildingRec`), `p` props `[kind,x,z,tags]` (lamp stop signal bus_stop yield bench bike_rack bin post_box fountain bike_repair water_tap shelter vending hydrant blue_phone bollard gate planter picnic flag cabinet manhole pole pylon art info memorial), `f` fences `[kind,height,x,z,...]`, `sy` bike stencils `[x,z,angle,0 lane|1 sharrow]`.

Graph metadata can include `exits`, a list of node indices on the tile extent boundary. The edges and their polylines are clipped to that extent.

Buildings can include `sid`, the OSM source record or Overture building ID. Roof sections share their parent source ID, name and class, carry `pt: 1`, and have their own numeric `i`. Standalone OSM buildings added with lidar confirmation also carry `sid`.

| Source | Used for | Licence |
|---|---|---|
| OpenStreetMap | streets, paths, crossings, land cover, trees and species, props | ODbL 1.0 |
| Overture Maps 2026-12-16.0 | building footprints, classes, places | ODbL 1.0, CDLA Permissive 2.0 |
| USGS 3DEP lidar IL_8County_PlusChampaign_B3_QL1_2019 | building heights, roof forms, tree heights, unmapped trees | public domain |
| USGS 3DEP DEM | terrain | public domain |
| USDA NAIP | roof colours, far ground | public domain |

Optional fields added 2026-12-21: tile array `wg` (u8, 256 x 256, same grid and order as `sf`; non-zero = mapped grassland, scrub, heath, meadow or prairie; absent = none in the tile). Class 7 alone means "unmapped", so treat it as mown. Bollard props may carry the tag `passage: "1.5"`: they stand in a travel corridor, so leave that many metres rideable.

Building records may carry `hs`, where the stored height came from when the 2019 lidar saw no building (`height`, `levels`, `named`, `default`); rule and cited table in `pipeline/heights_rule.py`, patch of finished tiles `pipeline/fix_heights.py`. Wall style by source building id with its source: `src/workers/building_looks.ts`.

Buildings that changed after the 2019 lidar are in `pipeline/changes_2025.json`: one row per building that was added, removed or corrected, with outline, height, source, error, year and reason. Their records carry `hs` `photo` (shadow length or wall width in the USDA picture of 2025-09-14), `levels` or `lidar`. Added buildings have numbers from 40001. A row of `far.cut` is never taken out, a building that is gone leaves `[0,0,0,0,0]`, because `venues.json` names rows by number.

Trunks in paths (`pipeline/tree_road_fix.py`, called by `extract_trees.py`; only `trees.bin` moves, the tiles keep the source spot): tree survey and path map each carry an error of about 1.5 m, so a surveyed trunk inside a mapped path's width goes straight out to the nearest planted ground, at most 1.5 m. Species and size stay. Never into a road, drive, parking, water, building or prop, never within 0.8 m of another trunk, and never a tree within 5 m of a memorial or one the map names.
2026-12-23: 996 surveyed trunks in a path before, 59 after; 937 moved (median 0.61 m, most 1.45 m); the 59 need more, `python pipeline/tree_road_fix.py` lists them. Check with separate geometry: `pipeline/tree_path_verify.py old.bin new.bin`.

`fronts.json` (from `pipeline/green_street.py`, never edit by hand): `units` `[{b building, r:[xa,za,xb,zb] left and right end as seen from the street, k kind 1 retail 2 restaurant 3 office 4 bar 5 salon 6 cafe 7 convenience 8 clothes 9 empty, n? name on the sign, T? height, f? look}]` and `buildings` `[{b, gf height of the ground floor, up:[bands of storeys], g? wall between units}]`. Fields of a look and of a band: `src/workers/shop_fronts.ts`. A unit without `n` has no proven tenant. A building in this file draws no other shops. `?nofronts` in the address switches the file off for a comparison.

Downtown Champaign, downtown Urbana and the Campustown side streets are the last part of the same two lists: `dt:[units, buildings]` counts them from the end. They come from `pipeline/downtown_units.json` (sources, dates and confidence per unit) through `pipeline/downtown_fronts.py`. A downtown building may also carry `fs` (sides that face a street, letters N E S W), `sd` (side walls: style, colour, window spacing), `cr` (cornice: colour, height, depth, brackets, frieze, height on the wall), `pd` (gables), `tx` (lettering on the upper wall) and `bw` (bay windows). A band may carry `pl` (pilasters) and `hd` (window heads and sills); a look may carry `mq` (box canopy with letters on its faces). All of it goes into the tile mesh, so it adds no draw call.

## Packed copies
`node tools/pack_bins.mjs` (first step of `npm run build`) writes `<file>.pk` beside the big files that the host sends uncompressed: `graph.cut`, `heights.cut`, `far.cut`, the trees, people, rider and Alma Mater models. The app asks for the `.pk` and ends at the original when that one is missing or damaged; tools and pipeline read the originals. A `.pk` is gzip; inside, values stand by column as differences to their neighbours (`src/core/columns.ts`), the graph and the far buildings as whole numbers (`src/core/records.ts`). Nothing is rounded: `node tools/pack_check.mjs` compares every value and plants damage.

## A deck added later
`build_tiles.py` gives a way in `structures_ride.json` no ground of its own. A deck that is added after the tiles were built still has its way painted on what lies below (issue #5: a road up to the wall of the Logan Street underpass). `pipeline/under_decks.py --check` names such decks and their tiles; exit 1 when there are any. Build only those tiles into a scratch folder (`TILES="..." OUT=raw/x/fresh`), then `under_decks.py --apply raw/x/fresh/t` exchanges the painted way for the ground of the fresh tiles and leaves everything outside the deck as it is. Then `seams.py --apply` for the tiles it names, and `end_paving.py --write`. Not needed after a rebuild of the whole city.

## After a rebuild
`build_tiles.py` does not run these. Run them in this order, then `node tools/pack_bins.mjs`:
1. `pipeline/road_flat.py --apply --only "East Green Street" -150 -47` (the terrain grid dips 1.2 m where the raw lidar points are flat)
   then `pipeline/road_proven.py --apply` (ten more stretches, each checked against the raw points)
   then `pipeline/pit_fill.py --apply` (fills the construction pit the 2019 survey caught at the Siebel Center for Design; a building must not stand in its own pit)
   then `pipeline/changes_2025.py --apply` (buildings of September 2025; `build_tiles.py` applies the same table, this adds shops, far trees and what stands inside a new outline) and `pipeline/use_owners.py`
   then `pipeline/green_street.py` (shop fronts and storeys of Green Street from the cited table `pipeline/green_street.json`; writes `fronts.json` and takes the shops of those buildings out of `uses.json`; `--check` tests side, order, house numbers, walls and sources)
   then `pipeline/downtown_fronts.py` (the same for the two downtowns and the side streets; run it after every run of `green_street.py`; `--check` tests the table). Then `node tools/downtown_signs.mjs`: it fails when a sign has no place on the sign sheet or the app warns
2. `pipeline/pave_shops.py` (concrete from curb to shop front where shops line the street)
   (its reach once went in 2 m steps and left combs of lawn in the paving. `--combs` repaired the finished tiles on 2026-12-23 and again on 2026-12-24 (153 m2 in 46 tiles to 2 m2 in 1 tile, 8_-2; after it `seams.py --apply` for those tiles and `end_paving.py --write`; `seams.py --apply` still adds a few triangles on each rerun, 656030, 656040, 656044): inside such a comb the photo draws the line between paving and lawn. Not needed after a rebuild)
   then `pipeline/site_ground.py` (Altgeld Hall's building site drawn as the lawn and walks under it; the Illini Hall pit stays)
3. `pipeline/fix_heights.py --apply`
4. `pipeline/removed_trees.py` (after any other change to the trees run `pave_shops.py` again: it leaves soil around each trunk)
5. `pipeline/cut_gates.py` (openings in underpass walls where a mapped way joins the street; writes `structures_ride.json`)
6. `pipeline/flat_ends.py` (dead-end streets and drives end square, not in a round cap)
7. `pipeline/repaint.py` (road paint drawn again on the final ground; also the wild-ground mask `wg`)
8. `pipeline/paths.py` (writes `paths.json`: paving of walks and plazas, lowered kerbs)
9. `pipeline/statue_tree.py --apply` (takes the trees listed in `removed_trees.py` out of the finished tiles and `trees.bin`)
10. `pipeline/seams.py --apply`, always last (every ground joint closed, upright curb faces, slivers of lawn in a road become road unless a tree stands on them), then `pipeline/seams.py --check`

Controls: a second run of `changes_2025.py`, `green_street.py`, of 2 to 7, 9 and 10 reports no change; `node tools/cut_wall_check.mjs` finds 0 ground triangles through underpass walls; `pipeline/paint_flat.py check`; `pipeline/check_data.py` 21 of 21.

## Ground detail

The seven work limits come from the September 2025 USDA aerial traces in
`pipeline/landdata.py`. Equipment, materials, barriers and their placement are
seeded illustrations. They do not document what was on site or public access.
Solar runs follow the installed `lk` 7 footprints and photo spacing. Fence details,
rack dimensions and south tilt are illustrative. Regenerate `src/systems/land_map.ts`
with `tools/land3_map.py` after changing the tiles. Field codes describe visible
cover, without identifying crop species.
