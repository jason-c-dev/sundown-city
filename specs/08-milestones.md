# 08: Milestones and acceptance gates

Work top to bottom. **Gate rule: do not begin the next milestone until every box below is checked, `pnpm typecheck && pnpm test && pnpm e2e:smoke` are green, and the milestone is committed.** Check boxes by editing this file. Log spec deviations in `DECISIONS.md`.

## M0: Scaffold
- [x] Vite + TypeScript strict + Three.js + Rapier boot; a lit ground plane and one spinning cube render
- [x] Fixed-timestep loop with render interpolation; pause on tab hidden
- [x] `core/`: EventBus, rng (seeded, `?seed=` works), pool, input map, save stub
- [x] F3 debug overlay shows fps, frame ms, draw calls, entity counts (zeros ok)
- [x] `pnpm typecheck`, `pnpm test` (rng + events tests), `pnpm e2e:smoke` all green; smoke screenshot shows the cube
- [x] `DECISIONS.md` created

**Verify:** open dev server, see cube at 60 fps, F3 toggles, no console errors.

## M1: On foot
- [x] Test slab scene (flag in config): flat island chunk + a few collision boxes and a ramp
- [x] Character controller per specs/05: walk, sprint, jump, step-up, slope limit
- [x] Orbit shoulder camera with collision; sensitivity from settings values
- [x] Player low-poly rig with walk cycle; turns toward movement
- [x] 60 fps; smoke screenshot shows player on slab

**Verify:** run around the slab, jump onto a box, camera never clips through geometry.

## M2: First car
- [x] Sedan archetype loaded from `content/cars.json`; procedural mesh from `carFactory`
- [x] Raycast vehicle drives on the slab; meets the M2 feel targets in specs/03
- [x] Enter/exit with E including clearance check and moving-exit tumble
- [x] Chase cam + hood cam toggle; horn; flip recovery
- [x] Engine audio pitch tracks speed (first audio milestone)

**Verify:** drive figure-eights, handbrake a 90 degree slide at ~15 m/s, exit at speed, flip and recover.

## M3: World
- [x] Full 3-island generation from seed per specs/02: roads, districts, buildings, props, landmarks, bridges (barriers up, `?bridges=open` works)
- [x] Lane graph + sidewalk graph built and unit-tested (connectivity, A*, light phases)
- [x] Chunk streaming with 4 ms/frame budget; `WORLD_READY` fires; drive the whole map with no hitches or pop-in inside fog
- [x] Day/night cycle with lit windows and streetlights; `?time=` works
- [x] Minimap renders roads/coast, rotates, shows player arrow
- [x] Same seed twice produces identical city (screenshot diff or hash of gen output)
- [x] Budgets on F3 within specs/01 table while driving downtown

**Verify:** `?bridges=open`, drive a lap of all three islands at sunset and at night; watch draw calls and chunk queue on F3.

## M4: Living streets
- [x] Traffic system per specs/03: caps, spawning off-screen, lane following, lights obeyed, car-following gaps
- [x] Block a lane: brake -> honk at 2 s -> go-around at 6 s
- [x] Hard impact converts traffic car to dynamic for 8 s; driver exits and flees
- [x] Ped pool per specs/04 with Wander/Idle/Flee/Dive/Hurt; crossings respect light phases
- [x] Parked cars in baked slots; stealing one promotes it to a real vehicle
- [x] Budgets still green with 30 traffic + 40 peds downtown

**Verify:** sit at a downtown arterial for 2 minutes: lights cycle, traffic queues and turns, peds cross legally, nothing jams permanently.

## M5: Heat
- [ ] Crime scoring with witness rule; stars from thresholds; decay with cop line-of-sight rule
- [ ] Responses at 1-3 stars per specs/04 (tail, arrest attempts, ram + pistols)
- [ ] Vehicle pursuit AI: lane-graph A* + pure pursuit close range; sirens with doppler; light bars strobe
- [ ] Busted (both variants) and Wasted flows with respawn points and 10% cash penalty
- [ ] Sunset Sprays clears heat <= 2 for $200 and recolors the car
- [ ] `?heat=N` dev param works

**Verify:** punch a witness (1 star, evade by hiding), carjack + gunshot to 3 stars, survive a 90 s pursuit, then lose them via the spray shop.

## M6: Missions
- [ ] Mission DSL types + schema validation with readable content errors
- [ ] All step types implemented and unit-tested; scripted route cars work
- [ ] Manager: givers, intro letterbox dialog, objectives, blips + road-path arrow, fail/retry, rewards
- [ ] Campaign m01-m06 authored per specs/06 and completable start to finish
- [ ] Bridge unlocks fire from m03/m05 with toast; barriers gone
- [ ] Save/load: mid-campaign save reloads with correct flags, money, position, bridges
- [ ] Headless test completes the m01-m06 chain via faked events

**Verify:** fresh save, play the entire campaign; force one failure per mission type and retry.

## M7: Polish
- [ ] Full audio pass per specs/07: district ambience, all SFX, stingers, radio with SunFM fallback and MP3 folder scan
- [ ] Title, pause, settings menus complete; settings persist; quality low mode honors its cuts
- [ ] Screen effects: vignettes, wasted/busted wipes, letterbox, respawn fades; boot/loading screen
- [ ] Perf pass: budgets table green downtown at night in a 3-star chase (worst case)
- [ ] Zero console errors across a 10 minute play session; smoke stays green
- [ ] README.md: controls, URL params, how to add missions/cars/radio stations

**Verify:** definition-of-done run from GOAL.md, fresh profile, start to credits.

## M8: Stretch (optional, in order of value)
- [ ] SMG + ammo economy
- [ ] 4-5 star responses: roadblocks, SWAT vans
- [ ] 9 checkpoint races with medals (`content/races.json`)
- [ ] Taxi fare job loop
- [ ] 20 sundial collectibles + completion bonus
- [ ] Weather pass (rain state: wet material tint, reduced friction, rain streak particles)
