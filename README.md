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
  <img src="https://img.shields.io/badge/status-v1-brightgreen" alt="Status: v1" />
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript strict" />
  <img src="https://img.shields.io/badge/Three.js-WebGL-000000?logo=threedotjs&logoColor=white" alt="Three.js" />
  <img src="https://img.shields.io/badge/physics-Rapier-6a4c93" alt="Rapier physics" />
  <img src="https://img.shields.io/badge/built%20with-Claude%20Code-d97757" alt="Built with Claude Code" />
</p>

<p align="center">
  <strong>▶ <a href="https://jason-c-dev.github.io/sundown-city/">Play it in your browser</a></strong> — no install, desktop + keyboard/mouse required.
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
| ![M6 campaign](docs/screenshots/m6-campaign.png) | ![M7 title screen](docs/screenshots/m7-title.png) |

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

Then hand it the brief with Claude Code's built-in `/goal` command:

```text
/goal Build the game defined in GOAL.md. Read CLAUDE.md and specs/01 first.
Work strictly milestone by milestone per specs/08-milestones.md and do not
pass a gate until every box is checked and all checks are green.
```

`/goal` matters here: it keeps evaluating progress against the goal every time the session tries to stop, which is what carries the build through the milestones unattended. Pasting `GOAL.md` as a plain first prompt hands over the same brief but not that loop — expect to re-prompt between milestones if you go that route. Either way this is a multi-session build, roughly one to two sessions per milestone.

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
| **LMB / RMB** | Punch or shoot / aim | |
| **Space** | Jump | Handbrake |
| **Shift** | Sprint | |
| **E** | Interact, start mission, enter car | Exit (or repaint at Sunset Sprays) |
| **F** | | Horn |
| **C** | | Chase / hood camera |
| **R** | | Radio station |
| **Esc** | Pause menu | Pause menu |
| **F3** | Debug overlay | Debug overlay |

Menus are keyboard-driven: **arrows** move and adjust, **Enter** selects or
toggles, **Esc** goes back. When several things are in reach, standing inside
a glowing mission marker gives **E** to the mission — step outside it to take
a car parked on the same spot.

## Dev cheats (URL params)

| Param | Effect |
|---|---|
| `?seed=1977` | pick the city; the same seed always generates the same city |
| `?bridges=open` | both bridges unlocked from the start |
| `?heat=3` | start with three wanted stars |
| `?mission=m04` | flag earlier missions done so a later giver is live |
| `?time=21` | set the clock (0-24); the full day/night cycle runs in 10 minutes |
| `?quality=low` | no shadows, halved traffic/ped caps, tighter streaming |

**F3** shows fps, frame ms, draw calls, triangles, active peds/traffic/police,
physics bodies, current chunk, chunk queue, heat, mission id + step, and time
of day. `window.__game` is the live root object in dev builds.

## Adding content (no code required)

Everything below is data. Nothing in `src/` needs to change, and bad content
fails loudly with the file and field named rather than silently misbehaving.

### Missions

Drop a JSON file in `content/missions/` and import it in
`src/systems/campaign.ts` alongside the others. The DSL (validated by
`src/missions/types.ts`) supports eleven step types:

```json
{
  "id": "m07",
  "title": "Night Shift",
  "giver": { "landmark": "garage" },
  "prereq": ["m06"],
  "rewardCash": 500,
  "intro": [{ "speaker": "Tito", "line": "One more run, Rae." }],
  "steps": [
    { "type": "goto", "target": { "landmark": "plaza" }, "objective": "Meet the contact" },
    { "type": "deliver", "target": { "x": 120, "z": 40 }, "objective": "Make the drop", "timerSeconds": 90 },
    { "type": "escape_heat", "maxStars": 0, "grantStars": 2, "objective": "Lose them" }
  ]
}
```

| Step | What it wants |
|---|---|
| `goto` / `drive_to` | reach `target` (on foot or in a car; `vehicleRequired` pins a mission car) |
| `pickup_vehicle` | spawns `vehicle` at `target`; completes when the player drives it |
| `pickup_item` / `deliver` | reach `target` on foot / by any means, `timerSeconds` optional |
| `tail` / `chase_destroy` | follow or wreck a car declared in `routeCars` |
| `escape_heat` | drop to `maxStars`; `grantStars` arms the pursuit when the step begins |
| `timer_race` | ordered `checkpoints` against `seconds` |
| `dialog` / `wait` | subtitles (E skips) / pacing |

Targets are `{ "landmark": "garage" }` (resolved to the nearest matching
landmark) or literal `{ "x": 0, "z": 0 }`, with an optional `radius`.

### Cars

Add an archetype to `content/cars.json`. Every field is validated as a
positive number, so a typo names itself:

```json
"coupe": {
  "mass": 1150, "topSpeed": 33, "brakeForce": 34, "reverseForce": 4200,
  "engineForceCurve": [[0, 8600], [18, 7400], [33, 0]],
  "maxSteerDeg": 33, "steerAtTopSpeedDeg": 8,
  "suspensionRestLength": 0.35, "suspensionStiffness": 26,
  "suspensionCompression": 2.4, "suspensionRelaxation": 3.6,
  "frictionSlip": 10.5, "handbrakeRearFrictionMul": 0.25,
  "body": { "length": 4.2, "width": 1.8, "height": 0.7, "cabinLength": 1.9, "cabinHeight": 0.45, "groundClearance": 0.35 },
  "wheel": { "radius": 0.34, "width": 0.24 },
  "doorOffsetRight": 1.15, "palette": ["#c23b2e"], "hornPitch": 1.1
}
```

Where it shows up is `content/spawn.json`: add the name to any district's
`archetypeWeights` and it joins that district's traffic and parked cars.

### Districts and density

`content/districts.json` drives building heights, palettes, awnings, neon,
parks, and parking. `content/spawn.json` sets traffic/ped density per
district plus the night multipliers.

### Radio

Create `public/radio/<Station Name>/` and drop MP3s in it. Folders become
stations automatically (scanned with `import.meta.glob`), shuffled per
station with resume-where-you-left-off, cycled with **R** while driving.
The repo ships no music: the built-in **SunFM** is a Web Audio synthwave
sequencer, and every other sound in the game — engines, sirens, gunfire,
gulls, the lot — is synthesized at runtime.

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
| M7 | Audio, radio, menus, polish, perf pass | ✅ |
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
