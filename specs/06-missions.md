# 06: Missions and progression

Missions are pure data. Adding one must never require touching `src/`.

## Mission file schema (`content/missions/mXX.json`)

```json
{
  "id": "m03",
  "title": "The Impound",
  "giver": { "island": "centro", "landmark": "garage" },
  "prereq": ["m02"],
  "rewardCash": 400,
  "unlock": "bridge_norte",
  "intro": [
    { "speaker": "Tito", "line": "They towed the good cab, Rae. Impound lot, Puerto side of the docks." },
    { "speaker": "Rae", "line": "Then I'll go get what's ours." }
  ],
  "steps": [
    { "type": "goto", "target": { "landmark": "impound_gate" }, "objective": "Get to the impound lot" },
    { "type": "pickup_vehicle", "vehicle": "taxi_tito", "objective": "Steal back the taxi" },
    { "type": "escape_heat", "maxStars": 0, "objective": "Lose the police" },
    { "type": "drive_to", "target": { "landmark": "garage" }, "vehicleRequired": "taxi_tito", "objective": "Bring the taxi home" }
  ],
  "failConditions": [ { "type": "carDestroyed", "vehicle": "taxi_tito" } ]
}
```

## Step types (one class each in `missions/steps/`, all unit-tested)

`goto` (on foot or any vehicle, radius trigger), `drive_to` (optionally a required vehicle), `pickup_vehicle` (spawns/flags a mission car), `pickup_item`, `deliver` (drop ped/item at target), `tail` (stay 20-80 m behind a scripted route car; spotted if < 20 m for 3 s; lost if > 120 m for 10 s), `chase_destroy` (destroy a fleeing scripted car), `escape_heat` (reach <= maxStars), `timer_race` (ordered checkpoints against the clock), `dialog` (subtitle sequence, skippable), `wait` (n seconds, for pacing).

Scripted mission cars drive the lane graph via the same traffic follower with a speed multiplier; they are dynamic-on-impact like traffic.

## Mission manager

- One active mission. Giver markers appear when prereqs are met (glow cylinder + blip). Walk in + E to start: letterboxed intro (camera dolly on a simple spline over the giver, subtitles), then steps run in order.
- HUD: objective text (top left) + blip + road-path arrow on the minimap. `MISSION_STEP_DONE` per step; reward + `MISSION_COMPLETED` + unlock at the end (bridge barriers despawn with a toast: "Norte Bridge open").
- Fail (fail condition, wasted, busted, or Esc-abandon): sting + "Mission failed: reason", world state resets mission entities, retry available at the giver immediately. Progress persists via save flags.

## Campaign (6 missions, all original)

Premise: **Rae Solano** returns to Sundown City to save uncle **Tito's** taxi garage from debt to the **Marlin Club**, the outfit that runs the port.

1. **m01 "Homecoming"** (tutorial): dialog, `goto` the parked cab at the ferry dock, `drive_to` the garage with Tito narrating controls. Reward $100.
2. **m02 "Fares and Favors"**: three timed `deliver` fares around Centro (teaches minimap + timer pressure). Reward $200.
3. **m03 "The Impound"**: as scripted above. Teaches witnesses/heat and escapes. Unlocks **Norte bridge**. Reward $400.
4. **m04 "Beach Run"** (Norte): `tail` the Marlin Club courier along the beach strip without being spotted, then `goto` to eavesdrop (dialog). Reward $400.
5. **m05 "Cranes and Containers"**: `timer_race` against the smugglers' driver through 10 checkpoints around Centro's waterfront. Winning earns the port gate codes: unlocks **Puerto bridge**. Reward $600.
6. **m06 "The Marlin's Debt"** (Puerto): `chase_destroy` the enforcer's armored sedan through the container yards, then `escape_heat` from 3 stars, then `drive_to` the garage. Finale dialog: the debt is torn up. Reward $1500 + credits toast.

Tone: PG-13 heist-adjacent. No drugs on screen, no executions, no torture; the violence ceiling is car chases, fistfights, and shootouts with fade-out downs.

## Side activities

- **Checkpoint races** (M8): 3 per island in `content/races.json`, reusing `timer_race`; medals by time, cash payouts.
- **Taxi fares** (M8): endless procedural `deliver` loop per specs/03.
- **Collectibles**: 20 "sundials" seeded on rooftops and back alleys; $50 each, counter in pause menu, all-found bonus $1000.

## Testing

Mission manager and every step type get vitest coverage by faking EventBus events and clock ticks (no renderer): prereq gating, step advance, each fail condition, persistence round-trip through `save.ts`, and the full m01-m06 chain completing headlessly.
