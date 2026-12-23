# Alma Mater model sources

Round alma3 (2026-12-22, evening) replaces the bronze, its base and its inscriptions. The bodies come from the same CC0 MakeHuman base mesh, targets and skeleton as round 5 (table below). The MakeHuman hair proxies and the Blender cloth of round 5 are no longer in the files: hair, robes, apron, aegis, coat, throne and base are own work, computed in `tools/hero/alma3/`. No scan or model of the statue was used.

More photographs for this round (Commons, viewed only, nothing stored in the project or used as texture; licence as given by Commons on 2026-12-22):

| Title | Licence | Read for |
|---|---|---|
| Illinois Alma Mater granite base with statue removed Aug 2012.jpg | CC BY-SA 3.0 | plan of the base, mouldings, step, both inscriptions |
| Alma Mater & Altgeld Hall Champaign-Urbana area IMG 1148.jpg | CC BY 2.0 | direction she faces (with the bearings of the tower and turret), ground lights at the bed |
| UIUC Alma Mater Commencement Week 2012.jpg | CC BY-SA 3.0 | base, proportions |
| "Learning" (Detail of Alma Mater) (14251633907).jpg | CC BY 2.0 | headband, aegis, overfold |
| Detail of Alma Mater (14251634067).jpg, (14434725451).jpg | CC BY 2.0 | Labor's coat and apron; throne back |
| Alma Mater (14251634297).jpg | CC BY 2.0 | front after the restoration, colour |
| UIUC Alma Mater.jpg | public domain | general view |
| U of I Alma Mater.jpg | CC BY-SA 2.5 | general view |
| U of I Alma Mater detail.JPG | CC0 | faces |
| UIUCAlma Mater2015.JPG | CC BY-SA 4.0 | colour in 2015, planters |

Height: 13 ft on the University's restoration page (fs.illinois.edu, Alma Mater restoration); 3.66 m in the abstract of a 2015 conservation paper (doi 10.1179/0039363015Z.000000000210); about 3.45 to 3.6 m for the tall figure from photographs. The model has 3.49 m plus a bronze plinth of 0.18 m. No source found gives the size of the granite base: it is estimated from photographs, plus or minus 10 %.
Position: OSM node 634161668. Direction: OSM way 561583006 (ODbL), confirmed by IMG 1148.

Round 5 (2026-12-22) replaces the round 3 and 4 scan pieces. The model is now built from CC0 MakeHuman bodies, hair and skeleton, plus cloth simulated here (own work). The three CC BY Sketchfab scans of earlier rounds are no longer used in the files; they stay listed below only so that the history is complete (remove them from CREDITS.md if the owner agrees).

## Used (round 5)

All read from the local clone raw/people_src/mhrepo (another agent cloned https://github.com/makehumancommunity/makehuman.git at commit a8bc2d54, 2024-06-26) and raw/people_src/mh/ex; read on 2026-12-22.

| Title | Author | URL | Licence (statement read) | Used for |
|---|---|---|---|---|
| MakeHuman base mesh `3dobjs/base.obj` | MakeHuman community (Data Collection AB, J. Palmius, J. Hauquier) | https://github.com/makehumancommunity/makehuman | CC0 1.0; `LICENSE.ASSETS.md` states the assets are CC0; the file header says "explicitly released as CC0 in september 2020" | the three bodies (head, torso, arms, five-finger hands, legs, feet) |
| MakeHuman macro targets `targets/macrodetails/*` | same | same | CC0 1.0 (same file) | female and male body shape, muscle |
| MakeHuman default skeleton and skin weights `rigs/default.mhskel`, `default_weights.mhw` | same | same | CC0 (the files say `"license": "CC0"`) | posing the bodies |
| MakeHuman hair proxies `short01`, `short02`, `short03` | same | https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip (System asset pack `makehuman_system_assets_cc0.zip`, row in public/models/people/SOURCES.md; pack json: license CC0; read 2026-12-22) | CC0 (each .mhclo header also says "explicitly released as CC0 in september 2020") | hair of Labor, Alma, Learning |

Own work, no outside licence: garment meshes grown from the posed bodies and draped by Blender cloth simulation, bun, headband, plinth and throne (tools/hero/tmp_alma5/, tools/hero/alma_throne.py).

## Photo references (viewed only, none stored in the project or used as texture)

| Title | Author | URL (https://commons.wikimedia.org/wiki/File:...) | Licence | Date read |
|---|---|---|---|---|
| Alma Mater (14251425529).jpg | University of Illinois Library | `Alma_Mater_(14251425529).jpg` | CC BY 2.0 | 2026-12-22 |
| Detail of Alma Mater (14251470928).jpg | University of Illinois Library | `Detail_of_Alma_Mater_(14251470928).jpg` | CC BY 2.0 | 2026-12-22 |
| Alma Mater - UIUC - DSC09095.JPG | Daderot | `Alma_Mater_-_UIUC_-_DSC09095.JPG` | Public domain | 2026-12-22 |
| Alma Mater Restored 2014.jpg | IllinoisLibrary | `Alma_Mater_Restored_2014.jpg` | CC BY 2.0 | 2026-12-22 |
| Alma Mater, Lorado Taft.jpg | Daniel Schwen | `Alma_Mater,_Lorado_Taft.jpg` | Public domain | 2026-12-22 |
| Alma Mater-full on-HDR.jpg | Herbert J. Brant | `Alma_Mater-full_on-HDR.jpg` | CC BY 3.0 | 2026-12-22 |
| Alma-front.jpg | HalloweenHJB | `Alma-front.jpg` | CC BY 3.0 | 2026-12-22 |
| Champaign-Urbana area IMG 1149.jpg | (no author given) | `Champaign-Urbana_area_IMG_1149.jpg` | CC BY 2.0 | 2026-12-22 |
| Learning of Alma Mater.jpeg | Blueil77 | `Learning_of_Alma_Mater.jpeg` | CC BY 3.0 | 2026-12-22 |

Licence strings come from the Commons API (`extmetadata.LicenseShortName`) on 2026-12-22. Downloaded for four more files (Learning detail 14251633907, Detail 14251634067 and 14434725451, Commencement Week 2012) that were not opened.

## Earlier rounds (no longer in the model files)

Sketchfab CC BY (licence read from the Objaverse annotation `license` = `by`, 2026-12-22, not checked on the live Sketchfab page): "Queen Caroline Amalie", "Athena Hope-Farnese", "Herakles", author geoffreymarchal. threedscans.com pieces were retired and never read. No university seal or logo is used; the throne back carries a plain ring.
