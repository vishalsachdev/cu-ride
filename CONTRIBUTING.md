# Help improve CU Ride

## How it works

1. **Report.** Choose a form under Issues. In the ride, stop at the place, open the menu and choose "Copy link to this place".
2. **Check.** A program reads the report within a minute and explains its decision in a comment.
3. **Vote.** Give a thumbs-up on the first message of a report or an idea. Votes are counted once a day.
4. **Build.** Take a report with the label `approved`. Say there that you are on it. Send a pull request with "Fixes #" and its number.
5. **Test.** Programs check the change, and a robot rides the Quad.
6. **Merge.** The maintainer decides.

| A correction of a place or a shop | Label |
|---|---|
| Has a ride link inside the map, says what should be there, and names a source we may use | `approved` |
| Has no source we can check | `needs witness`: approved when three other people give a thumbs-up |
| Is a fact for the map (a street, path, building, bench or tree) and has no OpenStreetMap link | `needs mapping`: correct the map, then post the link in a comment. It is approved after that |
| Misses the link or the correction | `needs detail`: edit the report and it is checked again |
| May be a copy, holds private details, uses a commercial map, or is about a statue, a logo or a person | `needs decision` |

Sources we may use: OpenStreetMap, a public office (.gov, .edu, .us), Wikimedia Commons, or your own photo.
Google Maps, Street View and other commercial maps are not allowed as a source.
Ideas with ten votes in 60 days go to the maintainer. Votes set the order. They do not decide.
Only accounts older than 30 days count. The rules are in [tools/triage.mjs](tools/triage.mjs). You can suggest a change to them too.

Your name belongs here too: add a line to [CONTRIBUTORS.md](CONTRIBUTORS.md) if you like.

AI tools are welcome. A person must have read and tested the result, and says so in the pull request.

## Fix the city

Check [OpenStreetMap](https://www.openstreetmap.org/) first.
If the map is wrong, fix it there first, by hand: from your own visit or an open source.
Never copy from Google Maps or another map. Do not send automatic or AI edits: OpenStreetMap has
[its own rules](https://wiki.openstreetmap.org/wiki/How_We_Map) and its own community.
Map what is there, not what looks good in the ride. New here? Start with [LearnOSM](https://learnosm.org/).
Post the link to your change in the report. If you are unsure, leave a map note.
The ride does not follow the map by itself. A pull request brings the change into our tiles.
If the map is right, check [how we read it](docs/DATA.md).
Send the smallest change that fixes the cause. A maintainer rebuilds the tiles.
Do not guess a building shape or copy a commercial map.

## Add a layer

Start with one small feature. Try a bell near Alma Mater.

1. Make a folder named `src/layers/bell`. In it, save this as `layer.json`.
   Use your own name or handle as the author.

```json
{
  "id": "bell",
  "title": "Campus bell",
  "description": "Ring once when you reach Alma Mater.",
  "author": "Your handle",
  "licence": "MIT",
  "sources": ["Map origin in src/core/types.ts"],
  "default": false
}
```

2. Save the next file as `index.ts` in the same folder.

```ts
import type { Toolkit } from '../types'

export const url = import.meta.url
export default function bell(kit: Toolkit) {
  return kit.near({ x: 0, z: 0 }, 20, () => kit.sound('bell'))
}
```

3. Run `node tools/layers_check.mjs`. The registry finds the folder by name.
   Open `?layers=bell`. Turn sound on.
   Ride into the circle twice. Expect one bell on each entry.

See [the full guide](docs/LAYERS.md), [the toolkit](src/layers/types.ts) and [a route](src/layers/checkpoint/index.ts).
Keep each layer below 0.5 ms per frame, 30 draw calls and 2 MB.

## Before you send a change

Run `node tools/licence_check.mjs`, `node tools/triage_check.mjs`, `npm run typecheck` and `npm run build`.
Describe a check that fails before the fix. Include the result after it.
Use your own work or open sources. Give the author, link, licence and changes in
`CREDITS.md`. Ask for an asset review before adding files to the asset list.
No logos, private material or copied game art. Contribute original code under MIT. Data and art keep their own terms.
See the [conduct rules](CODE_OF_CONDUCT.md) and [security guide](SECURITY.md).
