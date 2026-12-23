// Preserve a reviewed pack if it already inflates to the right model.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
for (const f of ['public/models/trees/trees.bin', 'public/models/people/people.bin', 'public/models/people/p/people.bin', 'public/models/rider/rider5.bin', 'public/models/cars/bus.bin', 'public/landmarks/alma_near.bin', 'public/landmarks/alma_mid.bin', 'public/landmarks/alma_far.bin']) {
  const data = readFileSync(f), path = f + '.pk';
  if (existsSync(path) && gunzipSync(readFileSync(path)).equals(data)) continue;
  const packed = gzipSync(data, {level: 9});
  if (!gunzipSync(packed).equals(data)) throw Error('Bad pack for ' + f);
  writeFileSync(path, packed);
}
