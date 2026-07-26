# 04: Pedestrians, heat, and police

## Pedestrians

- Pool of 40 active. Kinematic capsule (r 0.4, h 1.7). Visuals: instanced low-poly body (torso, head, two legs, two arms) with a sine walk cycle (leg/arm swing driven by speed), per-instance clothing colors weighted by district (suits downtown, swimwear brights on the beach, hi-vis in port).
- Spawn on sidewalk edges 60-150 m from the player outside the frustum; despawn > 200 m. Density by district and hour via `content/spawn.json` (beach empties at night, downtown thins).

## Ped brain (state machine, unit-tested)

- `Wander`: follow sidewalk graph at 1.2-1.6 m/s, cross at intersections only on walk phase.
- `Idle`: pause 3-10 s; pairs face each other (chat), singles look at phone.
- `Flee`: triggered by `CRIME_COMMITTED`/`SHOT_FIRED` within 25 m or a car on the sidewalk: run 4.5 m/s away from threat with waypoint noise, scream SFX, despawn when far.
- `Dive`: car approaching fast within 3 m: lateral dive, get up, then Flee.
- `Hurt`: on damage/hard impact: fall (simple rotate-to-ground, no ragdoll physics), lie 10 s, fade out. **No gore, no blood: people crumple and fade.**
- `Driver`: occupies traffic cars; on carjack or crash, exits and Flees.

## Heat system (`npc/heat.ts`)

- Score accumulates from crime events; stars derive from thresholds. All values in config:

| Crime | Points |  | Stars | Threshold |
|---|---|---|---|---|
| Bump ped (car) | +5 |  | 1 | 20 |
| KO ped | +15 |  | 2 | 60 |
| Carjack | +20 |  | 3 | 120 |
| Gunshot in public | +10 |  | 4 | 250 |
| Hit cop / cop car | +30 |  | 5 | 450 |
| Cop down | +60 |  |  |  |

- Crimes only score if a witness exists: any ped or cop within 30 m line of sight (raycast). No witnesses, no heat: this makes the impound mission and general sneakiness possible.
- Decay: after 6 s with no cop line-of-sight (40 m), -8 points/s. Reaching 0 clears everything. HUD stars flash while decaying.
- **Sunset Sprays** (repaint shop, Centro): drive in, $200, 2 s curtain, new body color, heat cleared if <= 2 stars (refused above).

## Police response by stars

- **1:** one cruiser tails with sirens; on-foot officer approaches if player is on foot.
- **2:** two cruisers; foot cops attempt arrest; occasional siren blips from off-screen.
- **3:** three cruisers, aggressive (ram/PIT-lite: steer into player's rear quarter); cops use pistols if the player has fired.
- **4 (M8):** roadblocks (2 cruisers + cones) spawn at lane-graph chokepoints ~200 m ahead on the predicted route.
- **5 (M8):** SWAT vans (tanky, faster cruisers), more aggressive spawn cadence.
- Caps: 8 police vehicles + 8 foot officers active. Spawn like traffic (off-screen lane edges) plus one station point per island.

## Pursuit AI

- Vehicles: A* on the lane graph toward the player's predicted position (pos + vel * 1.5 s), re-planned every 2 s; within 60 m switch to direct pure-pursuit steering off-graph. Sirens on, light bars strobing, doppler on the siren.
- On foot: straight-line chase with obstacle sidestep; arrest attempt when within 1.5 m.

## Busted and wasted

- **Busted:** on foot, cop within 1.5 m for 2 s (any stars), or in a car that is boxed/stationary for 4 s at 3+ stars with a cop adjacent. Grayscale wipe, "BUSTED", respawn at Centro plaza (city hall), lose 10% cash, heat cleared, weapons kept (arcade-friendly).
- **Wasted:** HP 0 from any source. Same flow, respawn at the nearest island's hospital marker, lose 10% cash.
- Both re-arm mission fail/retry per specs/06 if a mission was active.
