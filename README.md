# CU Ride

Ride a bicycle through Champaign and Urbana, Illinois, in a browser.
Start by Alma Mater. Head west on Green Street or turn south for the Quad.
Press **H** for help and **F** for the map.

**[Ride now](https://cu-ride.illinihunt.org/)** or see **[how it was built](https://cu-ride.illinihunt.org/build/)**.

![A cyclist on the Main Quad with Foellinger Auditorium ahead](https://cu-ride.illinihunt.org/build/share.jpg)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## Start a ride

Use Node.js 22.15 or newer and a browser with WebGL 2.
Run these three commands.

```sh
git clone https://github.com/vishalsachdev/cu-ride.git && cd cu-ride
npm ci
npm run dev
```

Open http://127.0.0.1:5199/ and start riding. The city is already here.
You do not need a map key or a data download.
Run `npm run build` to check the app and make a local copy in `dist/`.

## Find your way around

| Where | What to look for |
| --- | --- |
| [src/main.ts](src/main.ts) | How the ride starts and how the parts fit together |
| [src/core](src/core) | Map tiles, controls and collisions |
| [src/systems](src/systems) | Bike, people, traffic, trees, light and sound |
| [src/layers](docs/LAYERS.md) | Optional rides, stories and timed challenges |
| [src/ui](src/ui) | Map, routes, settings and discoveries |
| [public](public) | City data, textures and models |
| [pipeline](pipeline) | How the maps and survey data became a city |
| [tools](tools) | Checks, test rides and pictures |

## Where the city came from

Streets come from OpenStreetMap. Overture supplies buildings and places, some of them from Foursquare
under the [Apache License 2.0](LICENSE-APACHE-2.0.txt).
USGS laser surveys give height to roofs and trees. USDA photos help show what changed.
See [the data guide](docs/DATA.md) and [credits](CREDITS.md).
The derived city database uses ODbL 1.0.
Original code uses the [MIT licence](LICENSE). Data, models and textures keep
the licences listed in [Credits](CREDITS.md).

AI agents built the app in parts. Other agents reviewed pictures and ran test rides.
[How it was made](docs/HOW-IT-WAS-MADE.md) describes a street that dipped,
trees that were really poles and the checks that caught them.
[Places to check](docs/OPEN-FINDINGS.md) lists the faults we know about.

This is an unofficial project. It has no endorsement from the university or either city.

## Help build the town

You do not need to code. [Report a wrong place or shop](../../issues/new/choose), confirm what others report, or vote for an idea.
To code, take a report with the label [approved](../../issues?q=is%3Aissue+is%3Aopen+label%3Aapproved) and send a pull request.
[How it works](CONTRIBUTING.md) explains the rules in one page.
