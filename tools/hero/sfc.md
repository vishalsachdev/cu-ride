# State Farm Center (Assembly Hall): facts, sources, what we could not confirm

Created: 2026-12-21. Last Updated: 2026-12-22. Script: `tools/hero/sfc.py`. Output: `public/landmarks/hero/sfc.bin`, `sfc.json`.

Photos were LOOKED AT only (downloaded to a scratch folder, never copied into the repo, never used as textures). Commons files viewed:
StateFarmCenter.jpg (CC BY-SA 4.0), AssemblyHallAtUIUC.jpg (CC BY-SA 4.0), Assembly Hall.jpg (CC BY 2.0), Assembly Hall (5152120759) (CC BY 2.0),
Assembly Hall (5152730068) (CC BY 2.0), Assembly Hall 1.jpg and 2.jpg (CC BY-SA 3.0, night views), UIUC Assembly Hall.JPG (CC BY-SA 3.0), Memorial Stadium, Smith Football
Performance Center and State Farm Center.jpg (CC BY-SA 4.0, aerial). All at https://commons.wikimedia.org (category "Assembly Hall (Champaign)").

## Truth from data (not from references)

| Fact | Value | Source |
|---|---|---|
| Dome axis | world (-639.76, 1509.62) m | USGS lidar `raw/lidar.npz`: the centre that minimises the radial height variance of the roof returns (0.36 m^2) |
| Dome rim radius | about 61 m (122 m across; the references say 400 ft = 121.9 m, agrees) | lidar: roof returns drop from 14.6 m to 3.2 m between r = 62 and 64 |
| Crown height | 34.2 m above `Site.y` (227.06 m) | lidar median 33.9 m at r < 3 m. Wikipedia: 125 ft (38 m) above the arena floor, which is 24 ft (7.3 m) below ground, so 31.7 m above ground: agrees within the lidar ground offset |
| Dome profile | fold-averaged profile by radius, 33.9 m at the crown falling to 16.9 m at r = 58.5 m | lidar, 3 m annuli, `PROF_H` in `sfc.py` |
| Fold count | 48 periods of 7.5 degrees, ridge crests at azimuth 3.3 + 7.5 k degrees (clockwise from north); the 2nd harmonic is strong, so ridges are sharp | FFT of the lidar heights on circles r = 30 to 58 m |
| Fold depth | about 2 m peak to valley at the rim (lidar), growing from 0 at the crown. References: 24 wedge sections each 7 ft 6 in deep | lidar and Wikipedia "Construction of Assembly Hall (Champaign)" |
| Edge ring top | 14.3 to 14.6 m | lidar flat return all round at r = 62 |
| Plaza / concourse deck | 3.2 m above `Site.y`, flat, out to the footprint; surrounding terrain is 0.1 to 2.4 m | lidar |
| Edge parapet | 1.0 m high at the deck edge (lidar 4.2 to 4.4 against 3.2) | lidar |
| North and south ramps | 3.2 m at r = 64 falling to 1.6 to 2.1 m at r = 70 to 72, 28 m wide | lidar profile at azimuth 0 and 180 |
| West lobby | footprint x -76..-64, z -14..14 (dome frame), roof 5.0 m at the ring rising to 8.0 m at the outer wall | lidar |
| East block | x 63..79, z -6.5..5, flat top 4.0 to 4.3 m | lidar (use unknown, left plain) |
| Footprint | 91-vertex outline, 161 x 139 m | OSM / Overture via `venues.json` key `sfc` |

## Architecture facts we confirmed, each with its source

1. Architects Harrison & Abramovitz (Max Abramovitz, University of Illinois alumnus); structural engineers Ammann & Whitney; contractor Felmley-Dickerson; ground broken 25 May 1959; opened 2 March 1963 (dedicated 3 May 1963); cost $8.35 million. Source: Wikipedia "State Farm Center"; MIT Dome records.
2. A 400 ft (122 m) diameter concrete dome, 125 ft (38 m) above the arena floor centre (Wikipedia, "Construction of Assembly Hall") or 128 ft (Docomomo US article by L. Napoles, 14 July 2014; UIUC Histories virtual tour). Called a "folded-plate dome" (Architectural Forum, Sept 1963, as quoted by Docomomo). Cast in place.
3. The roof was cast in 24 wedge segments of 15 degrees, each 52 ft wide at the rim and 6.5 ft at the centre, 7 ft 6 in deep (Wikipedia "Construction of Assembly Hall (Champaign)"; a SAH Archipedia summary agrees). A 4 ft thick central ring slab (170 cu yd). Lightweight concrete, 2,880 cu yd; the top has three coats of waterproofing plastic, and the dome is lined with 2 in of acoustical material (Docomomo). The lidar shows 48 fold periods, not 24: each 15 degree wedge carries a ridge and a valley.
4. The rim is a post-tensioned compression ring that takes the thrust; steel wire (about 600 miles) is wrapped round it, 130,000 psi (Docomomo; UIUC Histories; Wikipedia).
5. The ring is carried by 48 massive reinforced-concrete radial buttresses (Docomomo; Wikipedia) down to a ring footing 16 ft wide, 3.5 ft thick, radius 109 ft (33 m).
6. The seating bowl is sunk into the ground so that the glazed concourse is entered at the middle of the slope. A quarter-mile concourse circles the building, entered over 24 bridges and lit by 24 skylights (UIUC Histories). The building was lit from interior sources so the dome seemed to hover over the ground (Progressive Architecture, April 1964, via Docomomo): glass walls glow at night.
7. 2013 to 2016 renovation by AECOM (six phases, Turner Construction, about $127 to 169 million): a 360 degree glass curtain wall around the base, laid back at a shallower angle and moved out 12 ft to widen the upper concourse; new entry lobbies on the west (grand) and east (premium) sides; designed with the Illinois Historic Preservation Agency to celebrate the original sculptural structure. Source: AECOM project page; SEAT magazine Fall 2016 summary; Docomomo US ("new entrances and expansion of the exterior walls").
8. From the photos (look only): white dome with crisp ridge fins and broad flat valleys; the ridges end over a flat ledge as small triangular teeth; a thick plain weathered concrete band (about a quarter of the visible dome height) with a flat underside overhanging the glass; the buttresses are tapered fins, wide where they meet the band and narrowing to a point as they step in toward the glass; glass bays rise between them; white curved ramps with rails and low white walls at the base; light poles round the plaza.

## Ten features that make it recognisable (what the model must get right)

1. A wide shallow white saucer, crown about 34 m, 122 m across.
2. 48 radiating folds, crisp ridges, broad valleys, converging on a small ring at the crown.
3. The folds running out over a ledge as a row of small teeth.
4. The thick horizontal concrete edge ring with the dome sitting back from its outer face.
5. The deep, dark overhang under the ring: a flat soffit with the shadow line.
6. 48 tapered radial buttress fins hanging from the ring, wide at the top and pointed at the bottom.
7. Sloped glass curtain wall set back under the overhang, white framed bays, dark glazing.
8. Low plaza deck with a parapet, white ramps with cheek walls north and south.
9. The west lobby (lean-to roof rising outward, glazed) and the east block.
10. Night: glass glowing warm, floodlit dome and ring.

## Could NOT confirm (left plain, or left out)

- The exact buttress profile (we used a tapered frustum that steps in and ends in a narrow leg behind the glass line; the photos show the taper, no section drawing was found).
- Whether the buttresses stand under the ridges or the valleys (ridges chosen, no source).
- The glazing pattern of the sloped wall (3 columns by 4 rows per bay is a guess; the photos show white frames and dark glass, not the grid).
- The 24 bridges and 24 skylights of the concourse: positions not found, left out.
- The small rectangular hatches visible on the dome near the rim in several photos: positions not found, left out.
- Bleachers, ticket kiosks, rails and lamp posts round the plaza, signage, interior: left out (the game adds props from OSM).
- Whether the north and south slopes are ramps or stairs: modelled as plain ramps (lidar shows a smooth fall).
- What the 4 m high block on the east side is.
- Fascia thickness and ledge width: estimated from photo proportions (3.4 m band, 0.45 m chamfered top).
- Colours: concrete in the references is warm grey and weathered; the slot `concrete_board` is used for the ring.
- No logos or names are modelled (the real building has lettering; not reproduced).

## Render rounds and viewpoints

See the report at the end of the work; shots are in `shots/` (`r3*`, `r4*`, ...). The second Mac was not reachable (Tailscale SSH needs a human check), so all renders ran on this Mac through `tools/hero/sfc_sh.sh`.

Rounds (all local renders): r3A S ramp approach; r4F SE low across lot; r4G SW low; r4H N far; r5A/r5F S lawn and SE low vs the UIUC Assembly Hall photo; r5N night SE; r6D SE low vs photo; r7a SE plaza 30 m; r7b W lobby under the roof; r8a SE elevated; r8b SE night close; r9a SE low close. Differences found and fixed: dome slot cream to cool white, soffit height and buttress size, fold depth against lidar (mean abs error 0.5 m), crown cap step, plaza deck material, night glow rings. Lidar check of the dome: mean abs height error 0.53 m, p95 1.18 m (blur of 1 m in the lidar).

## Round 3 (2026-12-22, job campus2): the underside

One command, also after a change of the terrain: `.venv/bin/python tools/hero/sfc.py && node tools/hero_pack.mjs`.

Photographs (Commons, none stored): "StateFarmCenter", "Assembly Hall", "Assembly Hall at the University of Illinois - panoramio", "Assembly Hall Illuminated (20868020)", "Concrete meets Glass (20866679)", "Assembly Hall (5152120759)".

- Correction: there is no flat soffit. Under a thin edge band (1.55 m) the concrete falls inward as a cone, split into 48 broad ribs that narrow downward; dark recesses between them widen downward and end at the glass. Rib widths (3.35 to 0.62 m half width) and the cone line are read off the photographs, not surveyed.
- Board-marked concrete on band, ribs and lower wall: `h_boardfine_{c,n,a}.webp`, own work (`boardfine_tex.py`, seeded noise, no photograph), released CC0. Boards 0.16 m wide are our reading of the close photographs.
- The deck edge has a shadow gap, a pale low band and a rail; the wall under it stands back. Ramp feet and skirts follow the live ground.

Still open: glazing pattern and entrances after the 2016 rebuild, hatches on the dome, the grass banks.
- Plaza: its edge, the west lobby and the east block are collision lines (`wall_lines.py`); before, a rider passed through the plaza wall and rode under the deck. The deck floor is in `floors.dat` all round.
