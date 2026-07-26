# GOAL: Sundown City

Build a single-player, open-world driving and action sandbox that runs in a desktop browser. Three connected islands, a procedurally generated low-poly city, ambient traffic and pedestrians, a police heat system, and a data-driven 6-mission campaign. The systems of a classic open-world crime game, with an entirely original setting, story, and stylized flat-shaded art that a procedural pipeline can actually deliver.

This file is the master brief. The `specs/` folder is the authoritative detail. `CLAUDE.md` defines how to work in this repo.

## Ground rules (non-negotiable)

1. **Original content only.** Do not use names, characters, dialogue, logos, map layouts, music, or assets from Grand Theft Auto or any other franchise. The genre is the inspiration; the IP is not.
2. **The game boots at all times.** Every milestone ends with a playable build. Never leave `main` broken.
3. **Stylized over realistic.** Flat-shaded low poly, warm sunset palette, strong silhouettes. Zero attempts at photorealism. This is an art direction, not a compromise.
4. **Data-driven content.** Missions, car stats, districts, spawn tables live in `/content` as JSON. Content changes must not require code changes.
5. **Gates are gates.** Do not start milestone N+1 until every acceptance box for milestone N in `specs/08-milestones.md` is checked, tests are green, and the work is committed.
6. **Reality beats spec.** If a spec number proves wrong in practice (perf, feel), change it in `src/config.ts` or `/content`, and log the change with one line of reasoning in `DECISIONS.md` (create it at M0, append-only).

## What we are building

- **World:** 3 islands (Isla Centro, Isla Norte, Isla Puerto) on a 2.4km x 1.6km sea, seeded procedural roads, districts, buildings, props, bridges, day/night cycle, chunk streaming, minimap.
- **Driving:** arcade raycast-vehicle physics, 8 car archetypes, enter/exit, chase camera, handbrake drifts, damage, ambient traffic with lane-graph AI, parked cars you can steal.
- **People:** pooled pedestrians with a reaction state machine (wander, idle, flee, dive), district-based looks.
- **Heat:** 5-star wanted system with escalating police response, pursuit AI, busted/wasted flow, repaint shop to shed heat.
- **Missions:** JSON mission DSL (goto, drive_to, tail, chase_destroy, timer_race, escape_heat, dialog steps), 6-mission original campaign that unlocks the two bridges, plus taxi fares and checkpoint races.
- **Shell:** HUD, minimap, menus, save/load, synthesized audio (engine, sirens, ambience) and a drop-your-own-MP3s radio with a generated fallback station.

## Non-goals

Multiplayer. Mobile. Photorealism or heavy asset pipelines. Licensed or copied music. Building interiors beyond markers/kiosks. Gore (people fall and fade, nothing graphic). Anything requiring a backend server.

## Tech stack (details in specs/01)

TypeScript (strict), Vite, Three.js, Rapier 3D (WASM), Web Audio API, vitest, Playwright, pnpm. No other runtime dependencies without a written justification.

## Spec index

| File | Covers |
|---|---|
| `specs/01-architecture.md` | Project layout, game loop, events, physics, rendering, save, perf budgets |
| `specs/02-world.md` | Islands, roads, lane graph, districts, buildings, chunks, day/night, minimap |
| `specs/03-vehicles.md` | Car physics, archetypes, cameras, enter/exit, damage, traffic AI, parking |
| `specs/04-npcs-police.md` | Pedestrians, reactions, heat system, police response, pursuit, busted/wasted |
| `specs/05-player-combat.md` | On-foot controls, cameras, health, weapons, money, interactions |
| `specs/06-missions.md` | Mission DSL, manager, campaign script, side activities, testing |
| `specs/07-ui-audio.md` | HUD, menus, settings, audio synthesis, radio, screen effects |
| `specs/08-milestones.md` | M0-M8 acceptance checklists and verification steps (the gates) |

## Milestones (summary)

- **M0 Scaffold:** Vite + Three + Rapier boot, debug overlay, smoke test harness.
- **M1 On foot:** player capsule, third-person camera, collisions on a test slab.
- **M2 First car:** one drivable sedan, enter/exit, chase cam, handbrake.
- **M3 World:** full 3-island generation, chunk streaming, minimap, day/night, drive everywhere.
- **M4 Living streets:** 30 traffic cars + 40 peds with reactions, lights, parked cars.
- **M5 Heat:** crimes, stars, pursuits, busted/wasted, repaint shop.
- **M6 Missions:** framework + complete 6-mission campaign, bridge unlocks, save/load.
- **M7 Polish:** full audio, radio, menus, settings, quality modes, perf pass, zero console errors.
- **M8 Stretch (optional):** SMG, races, taxi job, collectibles, level 4-5 police, weather.

## How to work (the loop, every milestone)

1. Read `specs/01-architecture.md` plus the spec(s) for the current milestone.
2. Write a short plan: files touched, systems added, top 2 risks.
3. Build the vertical slice. Keep commits small.
4. Run `pnpm typecheck && pnpm test && pnpm e2e:smoke`. Fix until green.
5. Boot the game, open the debug overlay (F3), and verify each acceptance item in `specs/08-milestones.md` manually or via the smoke screenshots. Actually look at the screenshots.
6. Check the boxes in `specs/08-milestones.md`, append any spec deviations to `DECISIONS.md`, commit as `M<N>: <summary>`, then move to the next milestone.

## Definition of done

From a fresh `pnpm install && pnpm dev`: a player can start a new game, complete all 6 missions across the three islands, unlock both bridges, trigger and escape a 3-star pursuit, use the repaint shop, save and reload mid-campaign, and free-roam at 60 fps on a modern laptop with zero console errors.
