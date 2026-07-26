# 05: Player and combat

## On-foot movement

- Rapier character controller on a capsule (r 0.4, h 1.8): walk 2.2 m/s, sprint 6.0 (Shift, no stamina meter in v1), jump 3.2 m/s takeoff, step height 0.4, max slope 45 degrees, small air control.
- Camera-relative WASD; player mesh turns toward move direction at ~10 rad/s. Light fall damage above 6 m/s impact.
- Player visual: same low-poly rig as peds, fixed distinctive outfit (Rae: teal jacket, dark jeans; readable at distance).

## Camera (on foot)

- Orbit shoulder cam: mouse look, distance 3.2 m, shoulder offset 0.5 m right, pitch clamp [-35, 60] degrees, sphere-cast collision so it never enters geometry. Sensitivity + invert-Y in settings.
- Aim mode (hold RMB): FOV narrows 62 -> 50, shoulder tightens, reticle appears, movement slows to 3 m/s.

## Health, armor, money

- HP 100, armor 0-100 (absorbs 50% of damage until depleted). No regen. Medkit pickups (+50) at hospitals and some rooftops; hospital marker heals fully for $50.
- Money: HUD counter with tick animation. Sources: mission rewards, taxi fares, collectibles, pickups. Sinks: hospital, busted/wasted penalty (10%), Sunset Sprays ($200), ammo.

## Weapons

| Weapon | Damage | Notes |
|---|---|---|
| Fists | 10 | 1.2 m range, 2-hit combo, KOs peds (no kill framing needed) |
| Pistol | 12 | Hitscan, 1.2 degree spread, 12-round mag, 0.35 s between shots |
| SMG (M8) | 7 | 700 rpm, 3 degree spread, 30-round mag |

- Hitscan = raycast from camera through reticle; tracer line + muzzle flash for feedback; hitmarker tick on connect.
- Soft aim assist: when aiming, snap to nearest target center-mass within a 6 degree cone (toggle in settings, on by default).
- Ammo from the gun kiosk marker on Centro (no interior; a walk-up stand, "Puerta's Surplus") and pickups. Firing in public emits `SHOT_FIRED` (heat + ped panic per specs/04).
- Ped HP 30, cop HP 60, cars per specs/03. **Content rating guardrail: no blood, no gore, no harm to anything but low-poly adults and vehicles.** Downed characters fade.

## Interactions

- Single context key E with an on-screen prompt: enter/exit car, mission giver markers (glowing cylinder + minimap blip), pickups, repaint shop, gun kiosk, hospital, flip car.
- Save/load lives in the pause menu (anywhere, except mid-mission-step: offer "abandon mission and save").

## Input map (default, rebindable later if trivial)

WASD move/steer, Mouse look, LMB attack/fire, RMB aim, Shift sprint, Space jump/handbrake, E interact/enter/exit, F horn, C camera, R radio, M full map, Esc pause, F3 debug overlay.
