import { phone } from './device';
import { setUrlRewrite } from './deadline';
/** Files with a smaller copy for phones. tools/phone_assets.py makes the copies from the originals in public/; each sits in a folder `p/` beside its original. `phone` false: every URL stays as it is.
 *  tex/<slot>_c|n|a.webp: colour 512 px, normal and AO/roughness 256 px (originals 1024, 512, 512).
 *  models/trees: leaf atlases one mip level lower, bark colour 512, bark normal 256; trees.bin.pk with height and crown radius to 10 cm (tools/pack_bins.mjs; there is no plain copy).
 *  models/rider: rider5.{json,bin} with a third of the triangles (the vertices, bones and folds are the same ones); rider5.ts takes both from one folder.
 *  models/people: people.{json,bin,bin.pk} with the lower level of detail only, atlases 512.
 *  landmarks/alma_nrm.jpg 1024, alma_cav.jpg 512. models/bike/*.webp 256. data/aerial.jpg 2048 (asked for in a worker: systems/ground.ts has to pass phoneUrl(...) to it). */
const RULES: [RegExp, string][] = [
  [/(\/tex\/)([^/?#]+_[cna]\.webp)(?=$|[?#])/, '$1p/$2'],
  [/(\/models\/trees\/)((?:(?:leaves_\w+|bark_\d_[cn])\.webp|trees\.bin))(?=$|[?#])/, '$1p/$2'],
  [/(\/models\/people\/)(p\d+_[cn]\.webp)(?=$|[?#])/, '$1p/$2'], // people.json and people.bin belong together: people_skin.ts takes both from one folder
  [/(\/landmarks\/)(alma_(?:nrm|cav)\.jpg)(?=$|[?#])/, '$1p/$2'],
  [/(\/data\/)(aerial\.jpg)(?=$|[?#])/, '$1p/$2'],
  [/(\/models\/bike\/)([^/?#]+\.webp)(?=$|[?#])/, '$1p/$2'],
];
export function phoneUrl(u: string): string {
  if (!phone) return u;
  for (const [re, to] of RULES) if (re.test(u)) return u.replace(re, to);
  return u;
}
/** Side length of one texture layer on a phone, by kind: colour, normal, AO/roughness. Undefined on other devices. */
export const PHONE_TEX: Record<string, number> | undefined = phone ? { c: 512, n: 256, a: 256 } : undefined;
// On a phone every fetch and every picture load asks for the smaller copy (src/core/deadline.ts). This module is part of the first script's imports (textures.ts), so the hook is set before the first request.
if (phone) setUrlRewrite(phoneUrl);
