# Add a layer in 15 minutes

A layer is an optional activity that travels with the rider. You can add one in two files. This example rings the bike bell on the first visit to Alma Mater and counts return visits.

## Minutes 0–3 · Start a ride

From the project folder, use a current Node 22 release (22.15 or later) or Node 24. Run `npm ci` if you just got the project, then `npm run dev`. Open the address it prints. The usual address is `http://127.0.0.1:5199/`.

Start riding, open **Menu → Activities** and try **In passing**. Tab moves between controls, Space changes a switch, arrow keys select a course and Escape goes back. You can also tap the labels. The first visit starts with the built-in activities off.

- Open `/?layers=stories,delivery` to ride with two activities.
- Open `/?layers=` for a free ride.
- Omit the parameter to use the last selection saved in this browser. A link with the parameter replaces that selection. Remove it before reloading if you want your latest switches to win.

## Minutes 3–6 · Introduce your layer

Make the folder `src/layers/hello/`. Save this as `layer.json` inside it. Replace the author with your name and use the actual licence for your work. Only choose MIT if you can and want to offer your own code under it.

```json
{
  "id": "hello",
  "title": "Hello, Alma",
  "description": "Circle back to Alma Mater to count another visit.",
  "author": "Your name",
  "licence": "MIT",
  "sources": ["public/data/discover.json, Alma Mater"],
  "default": false
}
```

Use a lowercase letter first, then lowercase letters, numbers, hyphens or underscores. The folder and id must agree. Keep the description on one line. Put source names or links in an array. Use an empty array for entirely original work. Start new activities switched off.

## Minutes 6–11 · Make the bell ring

Save this as `src/layers/hello/index.ts`.

```ts
import type { Toolkit, Point } from '../types';

export const url = import.meta.url;

export default async function hello(kit: Toolkit) {
  const places = await kit.data<(Point & { name: string; r: number })[]>('discover.json');
  const alma = places.find(place => place.name === 'Alma Mater');
  if (!alma) throw Error('Missing Alma Mater');

  let visits = 0;
  kit.marker(alma);
  kit.prompt('Ride near Alma Mater.');
  kit.near(alma, alma.r, () => {
    visits++;
    if (visits === 1) kit.sound();
    kit.prompt('Visits to Alma Mater · ' + visits);
    kit.best('visits', visits, visits + ' visits');
  }, () => {
    kit.prompt('Come back to count another visit.');
  });
}
```

The build finds the folder. It reads the description immediately and only imports the activity when a rider switches it on. Keep all work inside the default function. Each activation gets fresh local variables. The exported URL lets the browser report the size of your script.

## Minutes 11–15 · Check your work

1. Open `/?layers=hello`. Ride near Alma Mater at Green and Wright. If you start inside the area, the first visit counts immediately. Sound needs a rider gesture and unmuted audio.
2. Ride more than 34 metres away, then return. Watch the count increase once. Turn the layer off and check that its marker and prompt disappear. Reload without a query and check the best result in Activities.
3. Run `npx tsc --noEmit -p .` and `node tools/layers_check.mjs`. The second command checks discovery, failure handling, resource limits and the built-in rides offline. Add a check for the behavior unique to your layer.
4. If the name is missing, check the folder, both filenames and the JSON. If it switches itself off, look for its id in the browser console. Fix the first error and try again.

## Toolkit reference

The types are in `src/layers/types.ts`. A returned stop function removes just that item. Switching the layer off removes everything registered through the toolkit. A layer can also return one cleanup function. Return or await promises so the ride can catch failures.

| Call | What it does |
| --- | --- |
| `kit.ride` | Reads a frozen snapshot. Read it again for current x, z, speed in metres per second, heading clockwise from north in radians and active seconds since switch-on. |
| `kit.world(longitude, latitude)` | Converts WGS84 coordinates to local metres. East increases x and south increases z. City JSON points already use x and z. |
| `kit.marker(point)`, `kit.ring(point, metres)`, `kit.route(points)` | Put a floating marker, a ground ring or a line through mapped points in the city. Each accepts an optional final colour such as `0x8fe0ac` and returns a stop function. A line joins the supplied points directly. Use real road bends. |
| `kit.near(point, metres, enter, leave)` | Calls enter once on crossing into range and the optional leave once on leaving. Returns a stop function. |
| `kit.prompt(text)`, `kit.card(title, text, link)` | Update your instruction or show one dismissible card. Use plain text and an optional HTTP or HTTPS source link. A new card replaces your previous card and returns a stop function. Use `kit.prompt(text, false)` for frequent clock ticks so screen readers hear milestones. |
| `kit.sound()`, `kit.sound('chime')` | Use the ride's existing bell or chime and volume controls. |
| `kit.frame(fn)`, `kit.timer(seconds, fn)`, `kit.bump(fn)` | Receive elapsed seconds each frame, run once after a delay, or react to a bike bump. Each returns a stop function. Menus and photo mode pause ride time. |
| `kit.best(key, value, display, 'min')` | Save a lower score such as a time. Omit the final argument for higher scores. Returns true for a new best. Give different courses different keys. Include the course name in the display. |
| `kit.choice(label, items, select)` | Add one group of options to your panel row. Set up the first option yourself. When the rider changes it, select receives the new zero-based index. |
| `await kit.data<T>('discover.json')` | Read city JSON and count its bytes. Requests are cancelled on switch-off. Check the shape of unfamiliar files before using them. |

## Keep the ride responsive

Each activation warns once per limit in the developer console. Stay within **0.5 ms** of synchronous update work per frame, **30** toolkit mesh draws per frame and **2,000,000 bytes** of data and entry code. Byte counts use decoded response sizes and available resource timing for the script. Shared dependencies, direct browser requests and work after an await can escape measurement. Keep data small and use the toolkit for requests and callbacks. Create visuals once, reuse them, and update distance text a few times a second.

Layers run as ordinary site code. Only reviewable, trusted code belongs here. Avoid global listeners, independent timers, tracking and remote scripts. Use real mapped places and credit the source of each fact and asset. Check `CREDITS.md` before reusing material. Keep original work and third-party data licences clear.

For more examples see `stories/` for source cards, `delivery/` for penalties and `checkpoint/` for a course selector. The timed courses run north on Wright from John, Daniel or Chalmers through the gate beside Altgeld Hall to the one beside Alma Mater. The test rides the actual bike from rest along the mapped street at three pedal settings and replays all nine runs. If the road or bike changes, inspect the new frame counts before updating `medalFrames`.
