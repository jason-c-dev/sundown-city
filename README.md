<p align="center">
  <img src="docs/banner.svg" alt="Sundown City: low-poly sunset skyline over water" width="100%" />
</p>

<h1 align="center">Sundown City</h1>

<p align="center">
  A single-player, open-world driving sandbox for the browser.<br/>
  Three islands, living streets, five-star heat, and a taxi garage worth saving.
</p>

<p align="center">
  <a href="https://github.com/jason-c-dev/sundown-city/actions/workflows/ci.yml"><img src="https://github.com/jason-c-dev/sundown-city/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/status-playable-brightgreen" alt="Status: playable" />
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript strict" />
  <img src="https://img.shields.io/badge/Three.js-WebGL-000000?logo=threedotjs&logoColor=white" alt="Three.js" />
  <img src="https://img.shields.io/badge/physics-Rapier-6a4c93" alt="Rapier physics" />
  <img src="https://img.shields.io/badge/built%20with-Claude%20Code-d97757" alt="Built with Claude Code" />
</p>

---

## What this is

Sundown City is an open-world game in the spirit of the classic crime-sandbox genre, rebuilt at a scope one agent can actually ship: a seeded procedural city across three islands, arcade driving with ambient traffic, pedestrians that react, a five-star police heat system, and a data-driven six-mission campaign. Low-poly, flat-shaded, sunset-soaked. It runs in a desktop browser with no backend.

It is also an experiment in **spec-driven agentic development**. This repository begins life as an executable specification: [`GOAL.md`](GOAL.md) is the brief, [`CLAUDE.md`](CLAUDE.md) is the working agreement, [`specs/`](specs/) carries the detail, and [`specs/08-milestones.md`](specs/08-milestones.md) is the gate file with acceptance checkboxes. Claude Code builds the game milestone by milestone, verifying against typed events, deterministic world seeds, hard performance budgets, and a Playwright smoke loop before each gate closes.

You play **Rae Solano**, back home to save your uncle Tito's taxi garage from the Marlin Club, the outfit that runs the port.

## Screenshots

> The gallery fills in as milestones complete: one screenshot per milestone lands in [`docs/screenshots/`](docs/screenshots/) at each gate.

| | |
|---|---|
| ![M0 scaffold](docs/screenshots/m0-scaffold.png) | ![M1 on foot](docs/screenshots/m1-onfoot.png) |
| ![M2 first car](docs/screenshots/m2-first-car.png) | ![M3 world](docs/screenshots/m3-world.png) |
| ![M3 aerial](docs/screenshots/m3-aerial.png) | ![M3 night](docs/screenshots/m3-night.png) |
| ![M4 living streets](docs/screenshots/m4-living-streets.png) | ![M5 pursuit](docs/screenshots/m5-pursuit.png) |
| ![M6 campaign](docs/screenshots/m6-campaign.png) | |

## Features (planned)

- **World**: three islands (Isla Centro, Norte, Puerto) with districts, procedural buildings, bridges that unlock through the story, chunk streaming, day/night, minimap
- **Driving**: raycast-vehicle arcade physics, 8 car archetypes, handbrake drifts, enter/exit/steal, damage and explosions, chase and hood cams
- **Living streets**: 30 ambient traffic cars on a lane graph with working traffic lights, 40 pedestrians with wander/flee/dive reactions, parked cars, taxi fares
- **Heat**: witness-based crime scoring, five stars of escalating police response, lane-graph pursuit AI, busted/wasted flow, a repaint shop to shed heat
- **Missions**: JSON mission DSL (tail, chase, race, escape and more), a six-mission campaign, checkpoint races, collectibles
- **Shell**: HUD, menus, save/load, fully synthesized audio, and a radio that turns any MP3s you drop in [`public/radio/`](specs/07-ui-audio.md) into stations, with a generated SunFM fallback

## Quickstart

### 1. Build it (agentic)

Prerequisites: [Claude Code](https://docs.claude.com/en/docs/claude-code/overview), Node 20+, [pnpm](https://pnpm.io).

```bash
git clone https://github.com/jason-c-dev/sundown-city.git
cd sundown-city
claude
```

Then hand it the brief, with your goal workflow or directly:

```text
/goal Build the game defined in GOAL.md. Read CLAUDE.md and specs/01 first.
Work strictly milestone by milestone per specs/08-milestones.md and do not
pass a gate until every box is checked and all checks are green.
```

No `/goal` command? Pasting the contents of `GOAL.md` as the first prompt works the same. Expect a multi-session build, roughly one to two sessions per milestone.

### 2. Play it (once M0+ exists)

```bash
pnpm install
pnpm dev        # open http://localhost:5173
```

Checks: `pnpm typecheck`, `pnpm test`, `pnpm e2e:smoke`.

## Controls

| Input | On foot | In car |
|---|---|---|
| **WASD** | Move | Throttle / brake / steer |
| **Mouse** | Look | Look |
| **LMB / RMB** | Attack / aim | |
| **Space** | Jump | Handbrake |
| **Shift** | Sprint | |
| **E** | Interact / enter | Exit |
| **F** | | Horn |
| **C** | | Camera toggle |
| **R** | | Radio |
| **M** | Full map | Full map |
| **Esc / F3** | Pause / debug overlay | Pause / debug overlay |

## Dev cheats (URL params, dev builds only)

`?seed=1977` deterministic city, `?bridges=open` unlock everything, `?heat=3` instant stars, `?mission=m04` jump the campaign, `?time=21` set the clock, `?quality=low` potato mode. **F3** shows fps, draw calls, entity counts, chunk queue, heat, and mission state.

## Adding content (no code required)

- **Missions**: drop a JSON file in `content/missions/` following the DSL in [`specs/06-missions.md`](specs/06-missions.md)
- **Cars**: add an archetype to `content/cars.json` per [`specs/03-vehicles.md`](specs/03-vehicles.md)
- **Radio**: create `public/radio/<Station Name>/` and drop MP3s in it; the station appears on R

## Roadmap

| Milestone | Scope | Status |
|---|---|---|
| M0 | Scaffold, loop, debug overlay, smoke harness | ✅ |
| M1 | On-foot player, camera, collisions | ✅ |
| M2 | First drivable car, enter/exit, chase cam | ✅ |
| M3 | Three-island world gen, streaming, minimap, day/night | ✅ |
| M4 | Traffic, pedestrians, lights, parked cars | ✅ |
| M5 | Heat, pursuits, busted/wasted, repaint shop | ✅ |
| M6 | Mission framework + six-mission campaign, save/load | ✅ |
| M7 | Audio, radio, menus, polish, perf pass | ⬜ |
| M8 | Stretch: SMG, races, taxi job, collectibles, SWAT, weather | ⬜ |

Full acceptance criteria live in [`specs/08-milestones.md`](specs/08-milestones.md).

## Repository layout

```
GOAL.md           the master brief handed to Claude Code
CLAUDE.md         repo working agreement (rules, commands, verification loop)
DECISIONS.md      append-only log of deviations from spec
specs/            01 architecture, 02 world, 03 vehicles, 04 npcs/police,
                  05 player/combat, 06 missions, 07 ui/audio, 08 milestone gates
docs/             banner, milestone screenshots
content/          (created at build) missions, cars, districts, spawn tables
src/              (created at build) the game
```

## Tech

TypeScript (strict) · Vite · Three.js · Rapier 3D (WASM) · Web Audio (all sound synthesized) · vitest · Playwright · pnpm. No runtime asset files, no backend.

## Contributing

This is a personal build-in-public project. Issues and PRs are welcome, with two rules: content changes must stay data-only (JSON in `content/`), and nothing merges with `typecheck`, `test`, or `e2e:smoke` red. Read `CLAUDE.md` before touching `src/`.

## License and disclaimer

MIT. See [`LICENSE`](LICENSE).

Sundown City is an original work. All names, characters, places, story, code, and assets in this repository are original. It is not affiliated with, endorsed by, or connected to Rockstar Games or Take-Two Interactive; the open-world genre is the inspiration, not the IP.
