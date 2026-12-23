# Downtown icons: facts, sources, status

Created: 2026-12-22. Last Updated: 2026-12-22.

Status: only the City Building (slug `citybldg`) is built. The Virginia Theatre and the Champaign County Courthouse are NOT built (no `downtown_virginia.py`, no `downtown_courthouse.py`). The facts below are the research for them.

No photo is copied into the repo or used as a texture. Photos were looked at only.

## Data truth (OSM, Overture, USGS lidar)

City Building (anchor -1252.3, -737.8; ground y 224.24)
- Tower SW corner, about 13.6 x 13.1 m, parapet 21 m, crown inset to 25 m, pyramid flat top about 30 m, lantern top about 34 m.
- East wing 13 to 14 m. North and west low wing about 10 m. South frontage on University Avenue about 53 m.

Virginia Theatre (anchor -1467.5, -795.7; ground y 226.2)
- Front faces NORTH (Park Avenue). Facade axis at local x about +9.5.
- Side wings 7 to 8 m, central pavilion 12 to 13 m, auditorium roof 11 to 15 m, stage house 17 to 18 m with a 19 to 20 m bump. 3.3 m notch at the NW corner.

Courthouse, Urbana (anchor 1876.3, -243.8; ground y 220.92)
- Faces NORTH. 1901 block x 1809 to 1844, roofs 16 to 22 m. Clock tower peak 35 to 40 m. 2002 east addition flat 15 to 19 m roof.

## City Building: confirmed (source)

- Art Deco, 1935 to 1937, architect George Ramey, WPA-era (Wikipedia; livingnewdeal.org; champaignhistory.com; raddoc1947.com).
- Blond brick, limestone trim, tall grouped windows with teal-green frames and recessed spandrel panels, limestone balconies on the west and south faces, corner pylons with stepped caps and dentils, set-back crown, copper terraced pyramid, lantern with finial (photos: Beyond My Ken CC BY-SA 4.0; Dori CC BY-SA 3.0; a Flickr night view CC BY 2.0; plus 3 more).
- Carved "CITY BUILDING" above the west door (photos).
- Floodlit crown at night (night photos).

Not confirmed, left plain: north and east faces of the tower, back of the wings, interior, exact window counts on the wings, the rounded east-end corner (noted in one photo, not modelled).

## City Building: the 10 recognisable features

1. Square tower at the SW corner, much taller than the wings.
2. Blond brick walls.
3. Tall paired and tripled windows with teal frames.
4. Recessed, stacked spandrel panels between floors.
5. Corner pylons with stepped limestone caps.
6. Limestone balcony over the west door.
7. Set-back crown with small windows.
8. Terraced copper-green pyramid roof.
9. Lantern and finial on top.
10. Long low east wing with triple windows and a dentil cornice.

## Virginia Theatre: confirmed (source)

- Italian Renaissance Revival, glazed buff and tan terra cotta, rosette roundels (Wikipedia; thevirginia.org history; photos v1 to v8).
- Central pavilion with bracketed overhanging cornice, three arched windows with colonnettes and lunettes, four medallion roundels.
- Flanking wings with baluster parapet, dentil cornice, urns.
- Storefronts with green frames; bank of six doors under the marquee.
- Current replica marquee (2011): rectangular, green copper trim, plain black lettering, arched "VIRGINIA" signs at each end perpendicular to the facade. The 1930s neon marquee with vertical signs was removed in 2010.
- Tall buff-brick stage house, curved top, brick chimney behind the west side.

Not confirmed: a vertical blade sign on the present building (none seen; do not add one).

Recognisable features (10): pavilion with bracketed cornice; three arched windows; roundels; buff terra cotta; wings with baluster parapet and urns; green storefronts; marquee with plain lettering; end signs; tall stage house; chimney.

## Courthouse: confirmed (source)

- Richardsonian Romanesque, Joseph W. Royer, 1901 (Wikipedia; tedshideler.com; photos c1 to c4).
- Three storeys on a raised red-sandstone basement; mottled red brick; sandstone round arches in arcaded groups; stepped gables with finials; dark slate hipped roofs.
- Recessed arched sandstone portal at the foot of the clock tower; tower about 135 ft, clock faces, arched windows, open belfry, balcony, corner turrets, tall spire with cross (rebuilt 2009).
- 2002 east addition in brick, linked by a wing.

Recognisable features (10): clock tower with spire; arched portal; red brick; sandstone arches; stepped gables; turrets; slate roofs; raised basement; arcaded window groups; flat-roofed addition to the east.

## Viewpoints compared (City Building)

Render rounds r1 to r7 on a local bench (see status). Views: SW corner at 15 m (like Beyond My Ken), from Neil St at the corner (3 m, door and balcony), from University Ave looking west toward the tower, from the north side at 12 m, a skyline-height view. Night floodlit view was not compared. Rounds fewer than the 10 asked.

## Known problems

- Second-Mac rendering was blocked by a Tailscale SSH check; a local vite on port 5327 from a scratch bench was used instead.
- `brick_blond` and `paint_teal` are not in the shared `slots.json`. The final export uses the fallbacks (`brick_buff`, `copper`), so brick renders orange until the slots are added and the model is rebuilt with `DT_EXTRA=1`.
- `check()` still reports a few open edges and floating tower-trim parts.
