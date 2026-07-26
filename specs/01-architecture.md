# 01: Architecture

## Targets

- Desktop Chrome, Edge, Safari (latest). Keyboard + mouse only.
- 60 fps at 1080p on an M-class laptop; hard floor 30 fps with `quality=low`.
- Single-page app, no backend. Everything ships from Vite static output.

## Project layout

```
src/
  main.ts            boot, canvas, resize, loop wiring
  config.ts          all tunables (grouped, commented, typed)
  core/
    events.ts        typed EventBus
    rng.ts           mulberry32 + seeded helpers (range, pick, chance)
    pool.ts          generic object pool
    input.ts         action-mapped keyboard/mouse state
    time.ts          fixed-timestep accumulator, timescale, pause
    save.ts          versioned localStorage save/load
  world/
    gen/             islands.ts roads.ts lots.ts buildings.ts props.ts landmarks.ts
    laneGraph.ts     directed lane + sidewalk graphs, queries
    chunks.ts        chunk baking, streaming queue, colliders
    sky.ts           day/night, sun, sky dome
    water.ts
  vehicles/
    carPhysics.ts    raycast vehicle wrapper
    carFactory.ts    procedural car meshes from archetype
    traffic.ts       ambient traffic system
    parking.ts
  npc/
    peds.ts          pool + rendering + walk cycle
    pedBrain.ts      state machine
    heat.ts          crime scoring, star levels, decay
    police.ts        spawning, pursuit AI, busted logic
  player/
    controller.ts    on-foot character controller
    camera.ts        orbit/shoulder + chase cams
    health.ts        hp, armor, wasted flow
    weapons.ts
  missions/
    manager.ts       load, activate, step advance, fail/retry, persistence
    steps/           one class per step type
    markers.ts       world markers + minimap blips
    types.ts         DSL types matching /content/missions schema
  ui/
    hud.ts minimap.ts menus.ts subtitles.ts debugOverlay.ts screenFx.ts
  audio/
    mixer.ts engine.ts sfx.ts radio.ts ambience.ts
content/
  cars.json districts.json spawn.json missions/m01.json ... races.json
tests/               vitest (pure logic: rng, laneGraph, heat, mission manager, steps)
e2e/smoke.spec.ts    Playwright smoke
```

## Game loop

- Fixed timestep 60 Hz for logic + physics; render at display rate with interpolation of dynamic transforms; accumulator clamps at 5 substeps to avoid spiral of death.
- Pause when tab hidden (`visibilitychange`) and in menus (timescale 0; UI still renders).
- **Fixed update order (document in `main.ts`):** input -> player -> vehicles(player car) -> traffic -> peds -> police/heat -> missions -> physics step -> cameras -> audio -> HUD state. Render after.

## EventBus (typed, exhaustive union)

Minimum catalog; extend as needed, keep the union exhaustive:

`WORLD_READY`, `CHUNK_LOADED{cx,cz}`, `PLAYER_ENTERED_CAR{carId}`, `PLAYER_EXITED_CAR{carId}`, `CRIME_COMMITTED{kind,pos,points}`, `HEAT_CHANGED{stars,points}`, `PLAYER_BUSTED`, `PLAYER_WASTED`, `SHOT_FIRED{pos}`, `PED_HURT{id,pos}`, `CAR_DESTROYED{id,pos}`, `MISSION_STARTED{id}`, `MISSION_STEP_DONE{id,step}`, `MISSION_COMPLETED{id}`, `MISSION_FAILED{id,reason}`, `MONEY_CHANGED{delta,total}`, `TIME_OF_DAY{hour}`, `RADIO_STATION{name}`.

Rule: emitters do not know listeners. Missions listen to gameplay events; gameplay never imports missions.

## Physics (Rapier)

- One `World`, gravity -19.6 (feels arcade-right; tune in config).
- Collision groups: `STATIC` (world), `PLAYER`, `VEHICLE`, `PED`, `TRIGGER` (sensors for markers/pickups). Bullets are raycasts, not bodies.
- Static colliders: per-building cuboids + one ground cuboid per island + bridge boxes. Never trimesh the merged render geometry.
- Traffic cars are kinematic (lane-following) until a hard impact converts them to dynamic for 8 s (see specs/03). Peds are kinematic capsules.
- Body budget: see table below. Despawn/park far entities rather than simulating them.

## Rendering

- One `Scene`, `WebGLRenderer` with `powerPreference: high-performance`. Flat-shaded Lambert materials, vertex colors where cheaper than textures.
- **Static world geometry is merged per chunk per material**: target <= 5 draw calls per chunk. Buildings share one 512x512 generated window atlas (lit/unlit halves for night).
- `InstancedMesh` for props (lights, palms, hydrants), parked cars, peds (body parts instanced with per-instance color), wheels.
- Lighting: one directional sun (single 2048 shadow cascade, off at `quality=low`) + hemisphere ambient. Night adds emissive windows + streetlight sprites, not real lights.
- Fog matched to sky color hides the streaming edge; far plane ~600 m.

## Save system

`localStorage["sundown.save.v1"]`, JSON: `{version, seed, money, missionFlags: Record<string,"done"|"failed">, activeMission, unlockedBridges: string[], ownedCars, playerPos, hour, collectibles: number[]}`. Save from pause menu anywhere (disabled during active mission step; prompt to abandon). Migrate or reject on version mismatch, never crash.

## Performance budgets (enforced via F3 overlay; smoke test logs them)

| Metric | Budget |
|---|---|
| Draw calls in view | < 300 |
| Triangles in view | < 1.5 M |
| Active pedestrians | <= 40 |
| Active traffic cars | <= 30 |
| Active police entities | <= 8 cars + 8 on foot |
| Rapier bodies (total) | <= 150 |
| Chunk generation | amortized <= 4 ms/frame (async queue) |
| Steady-state GC | zero allocations/frame in update paths (dev counter) |

## Quality settings

`high` (default) and `low`: low disables shadows, halves ped/traffic caps, view radius 2 chunks, no water bob. Selectable in settings + `?quality=low`.

## Error policy

No unhandled exceptions or console errors, ever. The smoke test fails the build on any console error. Wrap content JSON loading with schema validation (hand-rolled guards, no dependency) and a readable error naming the file and field.
