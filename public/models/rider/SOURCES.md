# Rider model: sources

Date read: 2026-12-22. The rider is built by `pipeline/rider_cut.py`, `pipeline/rider_drape.py` (Blender cloth simulation, trousers then jacket) and `pipeline/rider_make.py`, in that order, from the same CC0 MakeHuman material as the pedestrians (`public/models/people/SOURCES.md`). No logos or brand marks. Nothing is a scan of a real person.

| Item | Author | Where | Licence |
|---|---|---|---|
| Base body mesh `base.obj`, macro targets, default rig `default.mhskel`, `default_weights.mhw` (body shape, skeleton, skin weights, finger bones for the hand curl) | MakeHuman community | https://github.com/makehumancommunity/makehuman (`makehuman/data`), assets CC0 per `LICENSE.ASSETS.md` | CC0 |
| Skin diffuse texture `young_asian_male` (reduced, in `skin.webp`), brown eye texture (in `skin.webp`) and low-poly eyes, eyebrow001, hair `short02` | makehuman_system | `makehuman_system_assets_cc0.zip` (pack json: license CC0) | CC0 |

| Cloth weave: normal and roughness of Fabric026 (`public/models/bike/jacket_*.webp`) | ambientCG | https://ambientcg.com/view?id=Fabric026 | CC0 |

Original work in this repo (no outside source): the cut and the simulated drape of jacket and trousers, seams, zip and stitches, socks, trainers, the vented helmet with chin straps, the daypack with straps, pockets, zips and reflective tab, the 19-bone skeleton and its skinning, the hand curl and grip fit, and all colours.

Output: `rider5.bin` (vertex arrays, indices, four fold shapes), `rider5.json` (bones, bind pose, blocks, foot and hand constants) and `skin.webp`. Runtime: `src/systems/rider5.ts`.
