# 03: Vehicles and driving

Driving is the heart of the game. It must feel arcade-good by M2, before any city exists. Tune on the test slab.

## Player car physics

- Rapier `DynamicRayCastVehicleController`, 4 wheel rays. All parameters per archetype in `content/cars.json`:
  `mass`, `engineForce` (3-point curve over speed), `brakeForce`, `reverseForce`, `maxSteerDeg` (speed-attenuated: lerp from value at 0 m/s down to ~8 deg at 30 m/s), suspension `rest/stiffness/damping`, `frictionSlip`, `handbrakeRearFrictionMul` (~0.35 for drifts), `topSpeed`.
- Controls (in car): W/S throttle and brake/reverse, A/D steer, Space handbrake, E exit, F horn, C camera toggle, R radio.
- Flip recovery: if upside-down and near-stationary for 2 s, show "hold E to flip" and right the car with a small impulse.
- Feel targets for the sedan at M2: 0 to 20 m/s in ~4 s, top ~30 m/s, handbrake at 15 m/s yields a controllable ~90 degree slide, no suspension jitter at rest.

## Archetypes (content/cars.json)

`compact, sedan, sports, pickup, van, taxi, bus, police` (+ `swat` at M8). Each defines physics params, body dimensions, seat/door offsets, palette list, horn pitch. Taxi is sedan-based with roof sign; police is sedan-based with light bar (strobing emissive during pursuit) and siren.

## Procedural car meshes

`carFactory.ts` builds bodies from the archetype: chamfered box hull + cabin box + cylinder wheels + emissive head/taillight quads, flat-shaded, per-instance body color. One shared geometry per archetype; wheels instanced. No model files.

## Cameras

- Chase cam (default): spring-arm 5.5 m back, 2.0 m up, position smoothing ~8 Hz, look-ahead scales with speed, FOV 62 widening to 68 at top speed, sphere-cast toward the car to shorten the arm through geometry (never clip inside buildings).
- Hood cam on C. Reuse the on-foot orbit rig class where sensible.

## Enter, exit, stealing

- E near a car (<= 2.5 m from a door): player capsule disables, player mesh hides, control transfers. Occupied ambient cars: driver is pulled and flees; this emits `CRIME_COMMITTED{kind:"carjack"}`. Parked/empty cars are free unless a cop sees you (specs/04).
- Exit checks side clearance (raycast); exiting above 8 m/s tumbles the player with speed-scaled damage and leaves the car rolling.

## Damage and destruction

- Car HP 100. Collision damage from impact impulse (thresholded so curb taps are free). Bullets: 1x body, 2x hood. Visual: albedo darkens with damage; smoke particles < 30 HP.
- At 0 HP: engine dies, 3 s fire, then explosion: 6 m radius damage + physics impulse + `CAR_DESTROYED`. Player inside a burning car takes damage (get out). Wrecks despawn after 20 s unseen.

## Ambient traffic

- Cap 30 active. Spawn on lane edges 120-220 m from the player, outside the view frustum; despawn > 300 m or 60 s unseen. Density scales by district (downtown 1.0, suburbs 0.5, port 0.3) and time (night 0.5) via `content/spawn.json`.
- Movement: kinematic lane-following on bezier-smoothed lane paths at the edge speed limit. Car-following: keep >= 8 m gap to the vehicle ahead, brake smoothly. Obey arterial lights for their phase group; yield at local intersections (first-come tiebreak by id).
- Player interaction: if blocked, brake; honk after 2 s; after 6 s attempt a go-around (temporary lane offset) if oncoming is clear. If hit with impulse above threshold: convert to a dynamic body for 8 s (tumbles convincingly), then freeze or despawn; from M4+, the driver ped exits and flees.
- Traffic never collides with itself dynamically (kinematic + following rules keep them apart); only reacts physically to the player.

## Parked cars and taxi work

- Curb parking slots baked per chunk, ~12% occupancy, archetype weighted by district. Instanced meshes until stolen, then promoted to a real vehicle.
- Taxi fares (M8, requires missions framework): enter any taxi, T to start a fare: pick up a ped, deliver to a random plaza/hotel/port destination within a timer; payout + tip by remaining time; chainable.
