# How CU Ride was made

Created: 2026-12-22 | Last Updated: 2026-12-23. Numbers up to about 3 AM CST on December 23, 2026. The critics section is from 5:45 AM. The page [How this town was built](https://cu-ride.illinihunt.org/build/) shows it in pictures.

One person asked for a 3D bike ride through Champaign and Urbana, built from open data.
One Claude Code session planned the work and gave it to specialist agents: trees, ground,
buildings, rider, people, traffic, light, sound, speed. It looked at their pictures and
accepted the result or sent it back. The first rough city was saved 41 minutes after the
request. Most of the time after that went into looking, finding faults and fixing them.

## Time and AI work

| | |
|---|---|
| Request | December 21, 2026, 7:35 PM CST |
| First rough city | 8:15 PM CST the same evening |
| Clock time so far | 31.3 hours |
| Agent work added up | about 169 active hours, many at the same time |
| Saved versions | 120 |
| Messages from the owner about the app | about 52, most of them one line |

| Model | Used for | New input | Cached input | Output |
|---|---|---|---|---|
| Claude Sonnet 5.5 | most of the first versions | 27.1 M | 1,546 M | 8.7 M |
| Claude Opus 5.6 | hard faults, strict critic, second round | 62.2 M | 734 M | 5.3 M |
| Claude Sonnet 5.6 | clear jobs with a test | 5.9 M | 128 M | 0.6 M |
| Claude Opus 5.6, main session | planning, checking, accepting | 5.9 M | 294 M | 1.1 M |
| GPT-6.2 Sol in Codex | data fixes, triangle counts, audits, code review | 1.7 M | 75 M | 0.4 M |
| GPT-6.3 Astra in Codex | review fixes, activities, map corrections | 5.3 M | 235 M | 0.8 M |
| **Total** | | **108.1 M tokens** | **3,011 M tokens** | **16.9 M tokens** |

Cached input is the same context read again at each step, so read the three numbers apart.
The main session also did a little other work, so its row is an upper limit. The work ran
on subscriptions. No cost was metered.

## How much ran at once

At the peak, 23 agents worked at one moment. On average it was 6. The main session started
61 agents one by one and 6 group runs, wrote 32 briefs for Codex, sent 109 messages to agents
already at work and looked at 296 pictures itself. No agent started agents of its own.
Two Macs did all the building and testing: a MacBook Air with M4 and a Mac Studio with M2 Max.
There were no rented servers.

## Data

Streets, paths and places come from OpenStreetMap. Overture Maps adds buildings and shop names.
USGS laser scans of 2019 give heights and trees. USDA aerial photos of 2019, 2023 and 2025 show
what changed. Poly Haven and ambientCG give materials, MakeHuman gives the bodies of people.
Two public street videos were watched to learn which shops stand where. No frame was kept or traced.
See [Credits](../CREDITS.md) for authors and terms and [the data guide](DATA.md) for the steps.

| Size of the result | |
|---|---|
| Map | 1,221 tiles of 256 m |
| Buildings | 33,427 |
| Trees | 302,020 |
| Paths and streets for riding | 72,100 segments |
| Shops and other places | about 2,230 |

## What made it work

- One agent per area, each with its own files.
- A robot cyclist rides the map and looks for places to get stuck.
- A fresh, strict critic reviewed the whole app four times. The third gave 4.3 out of 10, the
  fourth 7.0. Each found faults the builders had missed. The critics differ, so the scores do not compare exactly.
- Every check needs a control: it must fail on the old, broken version before a pass counts.

## The critics

| Kind | How many | What they did |
|---|---|---|
| Strict reviewers | 4 reviews, each by a new agent | rode the city, compared it with references; 26, 25, 20 and 25 faults; averages 5.0, 5.6, 4.3 and 6.9 of 10 (the first used another list of areas) |
| Code reviewers (Codex) | 4 rounds | every verdict "do not ship"; after the fourth round we fixed and stopped there (a limit set before) |
| Robot cyclists | 12,600 km in the last round | no falls through the ground; 7 versions of the fault list |
| Map checkers | 2 | positions against OpenStreetMap; found that the aerial strips overlapped |
| Icon judges | 4 reviews | under 8 of 10 goes back |
| Rights checker | 1 | sources and licences of every file |
| Accessibility checker | 1, with 24 offline checks | keyboard, screen reader, contrast |
| The owner | about 60 messages | shops, the tree at Alma Mater, the sunken design center |

## What went wrong

- A faster way to draw trees passed its tests and left black holes in them. A reviewer saw it in a picture.
- Green Street had no shops until the owner, who knows the street, said so.
- The laser scan turned about 31,600 poles, wires, wall edges and stray points into trees. One was 38 m tall.
- The city had moved on since 2019. Aerial photos of 2025 showed 65 new buildings, 5 replaced ones and 63 that
  are gone. The evidence for each is in [the building table](../pipeline/changes_2025.json).
- The ground was wrong for a day and a half. The server sent each strip of height data about 30 % taller than
  asked, and the script squeezed it to fit. A dip of 1.2 m on Green Street was an early warning that was fixed as a single case.
- An agent that cannot see pictures got the bronze of the statue wrong twice while its own numbers said it was right.
- Still pictures passed while the ride was broken: the camera got caught behind a railing and stayed 56 m behind the rider.
- Robot riders found a street with no bridge over its creek, buildings standing across streets and parked cars that closed a road.
- In a night test, a pickup drove straight through the rider.
- Three downloaded car models had lost their source pages, so nobody could check their licence. Own models replaced all of them.
- One error in one picture frame switched all traffic off. Now a part that fails rests for two seconds and tries again.
- The automatic picture quality looked at the median time per frame. On a laptop up to 48 % of the frames came late
  and the median still said that all was well. It now counts the late frames.

See [open questions](OPEN-FINDINGS.md) for ways to test the ride.
