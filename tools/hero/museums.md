# Spurlock Museum and Krannert Art Museum: sources and build notes

Created: 2026-12-22. Last Updated: 2026-12-22

Build: `tools/hero/museums.py spurlock|kam` (geometry check only: `--quick`). Build, pack and pictures on the M2: `zsh tools/hero/museums_go.sh PREFIX [hour]`.

## Sources (looked at only; no picture, texture or logo is in the repo)
- Outlines and parts: OpenStreetMap (ODbL). Roof heights: USGS lidar (public domain). Air photo: USGS NAIP (public domain; the first local copy was stretched north-south, corrected 2026-12-22 as raw/terrain/naip.jpg; lidar and OSM decide position).
- Spurlock: Wikipedia file "Spurlock 6.jpg" (public domain; the whole west side); three pictures on spurlock.illinois.edu (glass hall and north gable by day, glass hall at night, hall from inside).
- Krannert Art Museum: Commons "UIUC Krannert Art.JPG" (public domain; gold screen and stone front); four pictures on localwiki.org/cu (south front, sign wall, Kinkead Pavilion from outside). Text: kam.illinois.edu and Wikipedia (1961 building by Ambrose Richardson, Kinkead Pavilion 1988 by Larry Booth, Egyptian motifs, renovated 2024 to 2025).

## Measured (lidar, metres above the ground at the building)
- Spurlock (y 222.36): north wing ridge 15.5, eaves 8.5; southwest wing ridge 15.6, gable to the west, hip to the east; east wing ridge 14.2, gable to the south, hip to the north; hall roof 8.7; south block 5.3.
- Krannert Art Museum (y 227.43): 1961 block 7.2; Kinkead Pavilion 10.65 with a bowed north wall (OSM arc); link 5.7; Art and Design wing 13.4.

## From the photographs
- Spurlock: red-brown brick, thin horizontal joints, pale stone copings and kneelers, a stepped pattern of small pale blocks under each gable top, a frieze of dark brick squares, a stone band, grey-green metal roofs with standing seams, a glass hall eight bays wide under a copper-coloured fascia.
- Art museum: cream stone slabs, a recessed front with gold lattice screens between fins, a thin white roof edge, hanging banners; pavilion of dark brick with pale stone corner pavilions, and small and tall openings in turn with flared caps.

## Estimated, not confirmed
Spurlock: door bays, windows of the east wing and south block, loading doors, the exact place of the name along the stone band. The words are cut in the stone, WILLIAM R. AND CLARICE V. over SPURLOCK MUSEUM (Commons "Spurlock Museum ... DSC05658", CC0, looked at only); A. R. KNIGHT AUDITORIUM beside the auditorium door is in the same picture and not modelled. Art museum: width and place of the gold screen (24.4 m, centred), door bay, place of the sign wall, door on the Sixth Street side, glass inside the corner pavilions, any outside change from the 2024 to 2025 work; brick colour of the pavilion (the only picture is against the light). The Art and Design wing and the link have generated windows: no picture was found. Left out on purpose: the bronze sculpture on the sign wall (a protected artwork) and the words on the banners.
