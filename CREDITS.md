# Credits

CU Ride is an unofficial project. It is not affiliated with or endorsed by the University of Illinois, the City of Champaign or the City of Urbana.

## City

- Map data © OpenStreetMap contributors. https://www.openstreetmap.org/copyright
- Derived city tables in public/data use ODbL 1.0. https://opendatacommons.org/licenses/odbl/1-0/
- Overture Maps Foundation, release 2026-12-16.0. Buildings use ODbL 1.0. Places use CDLA Permissive 2.0. https://cdla.dev/permissive-2-0/ Some places come from Foursquare, Copyright 2024 Foursquare Labs, Inc., Apache License 2.0 (full text in LICENSE-APACHE-2.0.txt), and some from AllThePlaces, CC0. Places were filtered, merged with OpenStreetMap and simplified.
- USGS 3D Elevation Program. Lidar and elevation are public domain.
- USDA Farm Service Agency. National Agriculture Imagery Program photos are public domain.
- The 2025 building changes include outlines traced from USDA photos and clipped and simplified USA Structures data by FEMA and Oak Ridge National Laboratory, CC BY 4.0. https://gis-fema.hub.arcgis.com/pages/usa-structures
- Microsoft Global ML Building Footprints, 2026-02-03, ODbL 1.0. https://github.com/microsoft/GlobalMLBuildingFootprints
- Lanes, turn arrows, bus routes and stops in public/models/cars/lanes.json come from OpenStreetMap contributors, ODbL 1.0.

## Shop names and discovery texts

- Shop fronts: geometry, interiors and plain lettering were made in code for this project. Names, order and looks are facts from OpenStreetMap, Overture places, the Experience CU visitor map of July 2026, shop and agency pages, Wikimedia Commons photographs and two public street videos. The videos and photographs were looked at only and nothing was copied. The rows in pipeline/green_street.json and pipeline/downtown_units.json name their sources.
- Business names appear only as plain lettering to say what stands where. There are no logos. The names belong to their owners and mean no endorsement. Is a business name wrong, or should it go? Open an issue on the project page with the name and street address, and we will correct or remove it.
- Discovery texts were written for this project in our own words. Facts were checked against the page linked on each card and, for the places with a Wikipedia link, one more source.

## Surfaces

- Poly Haven, CC0. Material names are in public/tex/sources.json, ground_sources.json, hero_sources.json and st_sources.json. Street furniture uses public/models/props/sources.json. https://polyhaven.com/license
- Altgeld stone and fine board concrete (h_altstone, h_boardfine) are own work from seeded noise, CC0. See tools/hero/altstone_tex.py and boardfine_tex.py.
- ambientCG, CC0. Clothing and grips use Fabric026, Fabric030 and Rubber004. Trees use LeafSet and Bark photos listed in pipeline/build_tree_textures.py and pipeline/build_tree_sprays.py. https://ambientcg.com/
- CC0 terms at https://creativecommons.org/publicdomain/zero/1.0/

## Models

- The project made the buildings, vehicles, bikes, dogs, motion and signs. Buildings use map outlines, measured heights and visual references. No reference photo is used as a building texture.
- Generated sounds: eight sounds in public/audio (bicycle bell, birds, tower bell stroke, crash, gravel, people talking, rain on the helmet and crickets) were generated for this project with the Codex Sound tool (OpenAI), then cut and levelled. All other sounds, and a stand-in for each of the eight, are made in code. See src/systems/audio_synth.ts.
- Vehicles are own work, made by pipeline/cars_make.py and tools/cars_wheels.py. See public/models/cars/SOURCES.md.
- Alma Mater by Lorado Taft, 1929. The bodies come from MakeHuman under CC0. Hair, garments, throne and base are own work, made with photos as reference only. See public/landmarks/ALMA_SOURCES.md.
- The rider uses MakeHuman community assets under CC0. Clothes, shoes, helmet and backpack are own work. See public/models/rider/SOURCES.md.
- Pedestrians use MakeHuman community assets under CC0 and CC BY. The project fitted, cut, simplified and recoloured clothes, shoes and hair. See public/models/people/SOURCES.md for each item.
  - CC0: makehuman_system, MRT (toigo), Joel Palmius, Elvaerwyn, Namuhekam, OnlyTheGhosts, CutOff3D, spamrakuen.
  - Elvaerwyn: hooded jacket, untucked shirt, disco pants and three hair styles, CC BY, version not stated by the author.
  - Mindfront (Sweden): knitted sweater, long cardigan, trousers, oxford and monk strap shoes, CC BY 4.0.
  - punkduck: sneakers, tennis shoes and tight jeans, CC BY 3.0; classic jeans, CC BY 4.0.
  - culturalibre: one hair style, CC BY, version not stated, after "Female hairs" by miccall, CC BY 4.0.
  - janexx: old female sweater, CC BY, version not stated.
- CC BY terms at https://creativecommons.org/licenses/by/3.0/ and https://creativecommons.org/licenses/by/4.0/

## Libraries

- three.js by the three.js authors, MIT. Postprocessing by Raoul van Rüschen, Zlib. N8AO from N8python/n8ao, CC0. Vite browser helpers by VoidZero Inc. and Vite contributors, MIT. See THIRD-PARTY.md and the built THIRD-PARTY-NOTICES.txt.
