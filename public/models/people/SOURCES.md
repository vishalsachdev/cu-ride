# People models: sources

Date read: 2026-12-22. Every input is CC0 or CC BY, checked in the header of each item (`.mhclo`) and not only by pack: four hair styles in the CC BY packs carry an AGPL tag and are not used. Nothing is a scan or a likeness of a real person. No logos or brand marks.

## CC0

| Item | Author | Where |
|---|---|---|
| Base body mesh, targets, rig and weights | MakeHuman community | https://github.com/makehumancommunity/makehuman (`makehuman/data`, CC0 per `LICENSE.ASSETS.md`) |
| Skins, eyes, eyebrows, lashes; hair short01, short02, long01, ponytail01, afro01; male_casualsuit01, 03, 05; shoes03 | makehuman_system | https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip |
| Male suit with tie, female suit 2, long full skirt, ankle boots, wool pants, tucked T-shirt, fisherman sweater, light male skin (bronze) | MRT (toigo) | asset packs suits01, skirts01, shoes01, pants01, shirts01, skins02 |
| Young Eurasian female skin | OnlyTheGhosts | asset pack skins01 |
| Indian female skin | CutOff3D | asset pack skins01 |
| Male polo shirt | Namuhekam | asset pack shirts01 |
| Crude T-shirt (female) | Joel Palmius | asset pack shirts01 |
| Crude T-shirt (male) | MakeHuman, edited by Elvaerwyn | asset pack shirts01 |
| Glasses | spamrakuen | asset pack glasses01 |

## CC BY

| Item | Author | Licence | Where |
|---|---|---|---|
| Hooded sweat jacket, untucked shirt, disco pants, hazel hair, short side do, wavy bob | Elvaerwyn | CC BY, version not stated by the author | asset packs shirts02, pants02, hair02 |
| Knitted sweater 02, long open cardigan, male trousers 2, oxford shoes, monk strap shoes | Mindfront (Sweden) | CC BY 4.0 | asset packs shirts02, pants02, shoes02 |
| Comfortable sneakers, tennis shoes, female tight jeans | punkduck | CC BY 3.0 | asset packs shoes02, pants02 |
| Male classic jeans | punkduck | CC BY 4.0 | asset pack pants02 |
| Old female sweater | janexx | CC BY, version not stated (pack page and pack data; the item header says CC0, author unknown) | asset pack shirts02 |
| Hair 18, after "Female hairs" by miccall (CC BY 4.0, https://sketchfab.com/3d-models/female-hairs-0a391b6508a241f4b0b399f403ee4602) | culturalibre | CC BY, version not stated | asset pack hair03 |

Not used any more: the sneakers by culturalibre (after yanix), shoes05, cargo pants, and hair 14 by culturalibre, a remix of "Playmobil Superman Hair" by madsoul666 (CC BY 3.0) after a johnmcwGeo design with no licence found. `m_coat` now wears short02 (CC0).

Asset packs: https://static.makehumancommunity.org/assets/assetpacks.html (files at https://files2.makehumancommunity.org/asset_packs/). Changes made to all of them: fitted to our bodies, cut, thickened, simplified, recoloured, textures repacked into one atlas per body.

## Original work in this repo

Cloth folds (simulated in Blender, baked into the normal atlas), ambient shade, puffer quilting, coat length, hijab, turban, beards, beanie, scarf, helmet, backpack, cloth bag, headphones, phone, cup, the 23-bone rig, all 25 motion clips (`src/systems/people_pose.ts`), cloth patterns, wheelchair, stroller and scooter (`people_aid.ts`), the bicycles (`people_ride.ts`), and the three dogs with their motion and fur (`pipeline/people5_dogs.py`, `people_dog.ts`).

Built by `pipeline/people6_make.py` (with `people6_build.py`, `people6_cloth.py` and parts of round five) and `pipeline/people5_dogs.py` (inputs in `raw/people_src` and `raw/people5_src`, not committed) into `people.bin(.pk)`, `people.json`, `p<k>_c.webp`, `p<k>_n.webp`, `dogs.bin(.pk)`, `dogs.json`.
