# 02: World generation

All generation is deterministic from `WORLD_SEED` (default 1977) via `core/rng.ts`. No `Math.random()` anywhere in `world/`.

## Geography

- Sea: flat water plane at y = 0 covering 2400 x 1600 m. Islands are plates at y = 1.5 with beveled shore ramps into the water and a sand band on beach edges.
- **Isla Centro** (~700 x 500 m, center): districts `downtown` + `oldtown`. Home of the plaza, city hall (respawn point), and Tito's Taxi garage (campaign home base).
- **Isla Norte** (~600 x 500 m, north): `suburbs` + `beach`. Lighthouse landmark, beach strip with neon hotels.
- **Isla Puerto** (~500 x 400 m, southwest): `industrial` + `port`. Container yards, crane row, warehouses.
- **Bridges:** Centro-Norte and Centro-Puerto, 4-lane, gentle arc, with gate barriers that despawn on unlock (campaign: Norte after m03, Puerto after m05; dev override `?bridges=open`). A decorative ferry dock on each island (non-functional flavor).

## Road network

- Per island: arterial grid at ~160 m spacing (4 lanes, 14 m wide) and local streets at 40-56 m jittered spacing (2 lanes, 8 m wide). One waterfront boulevard tracing each island's coast. One diagonal avenue on Centro for variety.
- Intersections are square patches; arterial intersections get traffic-light props with a shared 4-phase timer (green 8 s, amber 2 s) that traffic AI obeys. Local streets are yield-based.
- Roads render as flat quads with lane-line textures from a tiny generated atlas; curbs are 0.15 m extrusions.

## Lane graph (the spine of the game)

`world/laneGraph.ts` builds, from the road layout:
- Directed **drive lanes**: nodes at intersection centers, one edge per lane per direction, with per-edge speed limit (streets 12 m/s, arterials 18, bridges 22) and the light-phase group it belongs to.
- **Sidewalk graph**: offset 1.5 m inside curbs, with crossing edges at intersections tied to light phases.
- Query API used by traffic, peds, police, and races: `nearestLane(pos)`, `nextEdges(edge)`, `randomRoute(from, length)`, `pathTo(from, to)` (A*), `laneCenterAt(edge, t)`.
- Unit-tested: graph connectivity per island, A* returns a path between any two lanes on the same island, crossings map to the correct light phase.

## Blocks, lots, buildings

- Blocks (space between streets) subdivide into lots of 16-28 m frontage. District config decides lot fill: building, parking lot, or pocket park (grass + benches + trees).
- Building massing: inset footprint, extrude to floor count, 25% chance of one setback tier, flat roof with 1-3 roof props (AC unit, water tank, vents). Ground floor gets a door quad and, in `beach`/`oldtown`, a colored awning.
- Windows via the shared 512 px atlas: unlit half by day, per-window 60% chance of lit variant at night (seeded, so the skyline is stable).
- `content/districts.json` drives everything, e.g.:

```json
{
  "downtown":  { "floors": [8, 24], "footprint": 0.8, "palette": ["#5c6b7a", "#7d8fa3", "#3e4a57"], "parkChance": 0.05 },
  "oldtown":   { "floors": [2, 4],  "footprint": 0.9, "palette": ["#d9a066", "#c86b4a", "#e8c07a"], "awnings": true },
  "suburbs":   { "floors": [1, 2],  "footprint": 0.5, "palette": ["#e5d3b3", "#b9c4a3"], "yards": true },
  "beach":     { "floors": [2, 5],  "footprint": 0.7, "palette": ["#f2e2c9", "#7fd6d0", "#ff8c69"], "neon": true },
  "industrial":{ "floors": [1, 3],  "footprint": 0.95,"palette": ["#8a8f94", "#6f767d"] }
}
```
(Values illustrative; Claude Code finalizes real hex values. `industrial` also spawns tanks and container stacks; `port` is industrial + crane rows along the water.)

## Props and landmarks

- Instanced props: streetlights every 24 m on arterials, palms every 12 m on waterfront, hydrants, benches, dumpsters (industrial), traffic lights.
- Rule-placed landmarks (still seeded): Centro plaza + city hall + Tito's garage + repaint shop "Sunset Sprays" + gun kiosk; Norte lighthouse + motel; Puerto crane row + impound lot (fenced, one gate) + radio tower.

## Chunking and streaming

- Chunk size 80 m. Each chunk bakes deterministically: merged static meshes (<= 5 draw calls), instanced prop transforms, building cuboid colliders, parked-car slots.
- Load radius: 3 chunks when driving, 2 on foot; unload beyond 5. Generation runs through a queue with a 4 ms/frame budget; nearest-first priority. `WORLD_READY` (and `window.__WORLD_READY`) fires when the initial radius completes.
- Lane graph and minimap data are built once for the whole map at load (they are tiny); only geometry streams.

## Day/night and sky

- Full cycle length 10 min (config), starting 17:30 for the sunset look. Sun direction/color/intensity lerp through keyframes (dawn, noon, sunset, night). Sky is an inverted sphere with a gradient shader + sun disc.
- Between 19:00 and 06:00: lit window atlas half, streetlight sprites on, neon signs in `beach` glow. `TIME_OF_DAY` events on the hour.

## Minimap

- At load, render each island's roads + coastline into an offscreen canvas from the lane graph. HUD minimap crops around the player, rotates with heading, draws player arrow, mission blips, and objective arrow along road path (from `pathTo`). Full-map view on M key with mission markers.
