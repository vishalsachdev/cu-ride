# Testing rigs

Created: 2026-12-21. Last Updated: 2026-12-21.

All rigs drive the real app in headless Chrome through `window.CU` (see `src/main.ts`). The robot lives in `src/robot.ts` and loads only when a tool calls `CU.robot(...)`. Browsers are limited to 3 at once across all agents (`tools/lib.mjs`), so a run may queue; deadlines count from the start of riding, not from the queue.

| Tool | What it does | Typical use |
|---|---|---|
| `tools/errs.mjs "params" [s]` | Boots the page, waits, prints JSON: load time, state, console errors, picture check (black, white, flat). Exit 1 on errors or a bad frame. | After any change to shared code |
| `tools/robot.mjs` | Robot cyclists find traps. Rendered mode (real frames, hitches, black frames) or `--fast` (no rendering, about 150 to 500 times real time) | Before merging collision, streaming or data changes |
| `tools/perf.mjs` | Fixed scenic loop on campus, one JSON with frame times, draw calls, triangles, GPU memory estimate, CPU per system | Before and after any visual change |

## robot.mjs

```
node tools/robot.mjs --riders 3 --seconds 40                 rendered, picks the least covered regions
node tools/robot.mjs --fast --riders 3 --seconds 6000        no rendering, 6000 simulated seconds each (about 40 km)
node tools/robot.mjs --fast --mode wild --skip 3             wild mode, next three regions
node tools/robot.mjs --start -1092,-500 --mode lanes         one place
```
Options: `--mode street|lanes|campus|alley|wild`, `--q`, `--view first|chase`, `--deadline S` (wall seconds of riding), `--seed`, `--tag`.

Modes: `street` follows roads at the right lane position, `lanes` prefers edges with bike lanes and cycleways, `campus` rides footways and paths, `alley` rides service lanes, `wild` aims at building corners, alley nodes and lawn points in straight lines, backs off like a player when stopped by a wall and reports only the places it cannot leave (`trap-unrecoverable`).

Run a command in the background and read `shots/robot.json` while it runs; it is rewritten every 2 s, so a timeout loses nothing. Every wait has a hard limit.

Findings (`shots/robot_findings.json`, one record each: type, severity 1 to 3, x, z, heading, repeats, detail, owner file, screenshot):

| Type | Meaning | Usual owner |
|---|---|---|
| `stuck`, `trap-unrecoverable`, `cannot-reach-waypoint` | No progress for 3 s with the throttle on, or a waypoint not reached | the file named in `detail` (nearest solid) |
| `bike-recover-wedged` / `-embedded` | `bike.ts` had to move the rider out | same |
| `street-obstacle` | Bump at speed while riding a street centreline: something solid sits on a street | trees.ts, props.ts, bikeinfra.ts, buildings.ts |
| `spawn-in-solid`, `spawn-no-tile` | A graph node is inside a solid or has no tile | buildings.ts, trees.ts, graph |
| `inside-solid` | Rider centre inside a solid for over 1.2 s | as above |
| `below-ground`, `floating`, `terrain-cliff` | Rider height against `groundAt`; groundAt jumping over 0.7 m in 1.5 m | pipeline heights, ground.ts, bike.ts |
| `camera-in-wall`, `camera-underground`, `camera-detached` | Chase camera inside a solid, below ground, or far from the rider | bike.ts |
| `tile-hole`, `tile-incomplete`, `tile-never-loaded` | Rider on a tile that is missing or unfinished | world.ts |
| `road-surface-mismatch`, `lane-offset-on-grass` | Grass under a road centreline; or only the lane offset is on grass | pipeline surface raster, ground.ts |
| `black-frame`, `white-frame`, `flat-frame` | 40 pixels read back right after render | post.ts, sky.ts |
| `nan`, `left-map` | NaN in player or camera; rider outside the tile grid | bike.ts, world.ts |

`hitches` (rendered mode only): frame intervals over 33 ms, grouped by the system whose `CU.cost` average rose most in the frame before, with draw calls, triangles, pending tile jobs and render() CPU time. `sys: render` with a large `renderMs` means the GL queue blocked (GPU bound, or other browsers sharing the GPU); `sys: other` means no system explains it (GC, upload, worker). Read `chromeProcesses` in perf.json before trusting a p95: other agents' browsers share the GPU.

Coverage: every run adds 64 m cells to `shots/coverage.json`; `shots/coverage.svg` shows visited cells green over the street graph, with the 20 regions (campus, both downtowns, neighbourhoods, parks, map edges) outlined. The next run picks the region with the lowest coverage first. The per-region percentage is printed in `shots/robot.json` under `coverage`.

Fast mode steps `bike.update(0.05)` by hand with rendering switched off and only the systems that add solids (`buildings trees bikeinfra landmarks_core landmarks_venues props structures`), tile radius 1. It waits for the 3x3 tiles around the rider before stepping on, so the clock outruns frames but never streaming. It has no frame, hitch or pixel results.

## perf.mjs

```
node tools/perf.mjs 40            40 s loop at quality high, 1600x900
node tools/perf.mjs 40 --q medium --tag after-trees
```
Output `shots/perf.json` plus a line in `shots/perf_history.jsonl`. `verdict` compares against the budget: p50 under 12 ms, under 700 calls, under 4M triangles, no frame over 33 ms, no system over 0.5 ms of CPU. The pixel read-back is off in perf runs.

## Limits to know

- Frame times on a shared GPU include other agents' work. Compare runs with the same `chromeProcesses`.
- The robot cannot see people or cars (not in `solids`), shadows, or texture quality. Use `tools/shot.mjs` and look.
- Fast mode uses simulation steps of 50 ms; the rendered run uses real frame time. Collisions agree in both, but timing-dependent hops can differ.

## Riding and sound

- `node tools/feel_ride.mjs measure`: speeds, stopping distances, turning circles, camera limits. `robot`: rides and counts stops and bumps (wide limits, catches gross faults only). `film`: pictures of sprint, bend, skid, crash.
- `node tools/audio_skid.mjs`: a locked rear wheel on four grounds. `node tools/audio_check.mjs`: start rule and all sources. `node tools/audio_live.mjs`: the same in a browser.
- `node tools/audio_files_check.mjs`, `node tools/audio_gen_live.mjs decode` and `node tools/audio_gen_live.mjs ride dist`: the eight generated sounds. The first two need `CU_PY=<python with scipy>` in a worktree. `?gensound=0` leaves only the sound made in code.
- `node tools/layers_check.mjs`: activities. The medal times in `src/layers/checkpoint/index.ts` come from its nine replays: measure them again whenever the bike's speed changes.
- `node tools/start_time.mjs`: time until Start can be pressed. `node tools/hero_wait.mjs "x=..&z=.."`: how long nearby landmarks take.

## Checks added on 12-23 (evening)

- Needs a server (`CU_URL`): `signal_check` (which lamp is lit), `statue_check`, `flora_calm` and `cam_calm` (Reduce motion), `deckend_sky "x=..&z=.."` (sky at bridge ends), `people5_pops`, `people_space` (companions, walls), `people_dog`, `people_row` (the same faces in two versions), `cars_watch`, `cars_lines`.
- Needs no server: `landmark_holes` (walls one can ride into), `end_gaps`, `deadline_check`, `pack_check`, `phone_fallback <dist> ride,ride` (all 16 rides at once pass the 150 s limit only on a free Mac: name three or four).
- `cam_behind`, `cam_banks` and other checks that read `world.json.gz` stop with two different fingerprints after any change of the tiles. That is an old test world, not a fault: build it again with `tools/ways_world.mjs`, started in a folder that links `src`, `tools`, `public`, `node_modules` and `raw/osm.json`.
- Vite allows one `vite preview` per folder. To compare two builds, serve the old one from another worktree.
- Night of 2026-12-24, new: `browsers.mjs <address>` (Chromium, Safari's engine and Firefox: start, ride, panels, night and rain), `first_minute.mjs` (hint, title and touch help at 375, 768 and 1440 px), `survive_check.mjs` (no WebGL 2, lost graphics, hidden tab, offline, resize, rotate), `start_cost.mjs` (what a start asks of the graphics driver), `hunt_check.mjs` and `ride4_check.mjs` (no browser needed), `phone_tris.mjs`, `phone_bufs.mjs`, `phone_idle.mjs`, `people_start.mjs`, `people_jump.mjs`, `people_cross.mjs`, `people_feet.mjs`, `landmark_floating.mjs` (parts that touch nothing), `hero_phone_look.mjs`.
- `flora_calm` fails about one time in four on every version, the live one too: its limit for the moment of switching is tight. What counts is `on: 0` (grass stands still).
- The public check rides without a graphics card, where one picture takes 2 to 7 s. Nothing that completes a street may wait for a drawn frame alone: give the wait a time limit (`tick` in `src/systems/props.ts`).
