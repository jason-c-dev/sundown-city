# DECISIONS.md

Append-only log of deviations from spec and notable calls. One line each:
`date | milestone | what changed | why`

- 2026-07-25 | pre-M0 | Repo scaffolded (README, MIT license, CI, banner, gitignore) before first build session | GitHub-ready from day one; CI passes green in spec phase and enforces typecheck/test/smoke from M0 on
- 2026-07-25 | M0 | CI: pnpm version now read from package.json packageManager field (was pinned 9); node 20 -> 22 | local toolchain is pnpm 11 whose lockfile pnpm 9 cannot read; Vite 8 wants newer node
- 2026-07-25 | M0 | Added src/game.ts (root Game class) alongside the spec's main.ts | keeps main.ts to boot/fatal-error duty and the loop owner under 300 lines as systems accrue
- 2026-07-25 | M0 | Accepted one upstream console.warn at boot from rapier3d-compat 0.19 init | warn originates inside the package's own wrapper; warn-level only, smoke gate fails on errors and stays green
- 2026-07-25 | M0 | tsconfig runs strict plus noUncheckedIndexedAccess | array-index bugs in worldgen/pool code are the likeliest silent-corruption class; will log here if the friction cost exceeds the safety
- 2026-07-25 | M0 | EventBus stays fail-fast (a throwing listener aborts that emit); Game.frame adds a last-resort catch -> fatal screen + clean halt | surfaces bugs loudly in dev and smoke instead of half-delivered events silently corrupting mission/heat state at M5/M6
- 2026-07-25 | M0 | Post-review hardening: fixed-step input edges, non-commutative rng.derive, golden-value RNG tests, negative-delta clock clamp, anchored /screenshots gitignore, CI build step | adversarial review of the gate found all of these; each is cheaper now than after M1-M3 build on top
- 2026-07-25 | M1 | jumpSpeed 6.6 m/s instead of specs/05's 3.2 | with the spec'd 19.6 gravity, 3.2 is a 26 cm hop and the M1 gate requires jumping onto boxes; 6.6 gives a ~1.1 m arcade jump
- 2026-07-25 | M1 | Camera sensitivity/invert sourced from config until the M7 settings menu exists | settings UI is M7 scope; config is the single value source it will override
- 2026-07-25 | M1 | Post-review hardening: two-stage camera cast (shoulder clamp then boom, static-only filter), collision groups introduced, redirect-only air control, achieved-displacement walk phase, ceiling velY zero, frame-level UI input path, shared rig geometry/materials | adversarial review confirmed 10 findings; camera clip and pause-input trap were gate/M7 blockers
- 2026-07-25 | M1 | Ped rendering at M4 must convert the humanoid rig to InstancedMesh per body part (per-instance color + matrix); pivot-Group animation does not scale to 40 peds | noted now so the M4 design starts from the right representation
- 2026-07-25 | M2 | Rapier vehicle conventions locked empirically: hood = local -Z, speed = -currentVehicleSpeed(), positive steer = left; forward-axis setter is the misnamed `setIndexForwardAxis` property | rapier 0.19 compat quirks; a tuning harness proved every sign before code was written on top
- 2026-07-25 | M2 | maxSuspensionForce raised to 4x static per-wheel load | Rapier's 6000 N default equals a 1200 kg car's static load under 19.6 gravity — zero headroom, so any landing bottomed out and wedged the chassis (found via headless repro)
- 2026-07-25 | M2 | Handbrake implemented via rear side-friction-stiffness cut (0.25x), not frictionSlip | frictionSlip has no measurable lateral effect in rapier's raycast vehicle; side friction stiffness is the actual grip knob (parameter sweep evidence)
- 2026-07-25 | M2 | Player capsule goes collision-group ghost while driving; setEnabled(false) alone insufficient | rapier 0.19 kept feeding existing contact pairs from the disabled collider — the car climbed its own driver
- 2026-07-25 | M2 | Idle cars are stepped every fixed update with IDLE_CONTROLS | an unstepped vehicle controller has no wheels; the chassis sinks and entering it detonates the suspension
- 2026-07-25 | M2 | brakeForce 32 (was 18) after the brake-to-reverse test showed 4 m/s^2 decel felt sluggish; hood cam moved above the cabin roof (was inside the cabin geometry) | arcade braking + usable hood view
- 2026-07-25 | M2 | Post-review hardening (17 confirmed findings): exactly-once car stepping across enter/exit, reverse top speed gate, solid-mask exit clearance, mouse-delta discard while driving, audio suspend on hidden/fatal, chase/hood toggle reseed, positive-value content validation, timed blocked-exit feedback, DrivingSystem test suite | second adversarial pass; the stepping seam and clearance mask would have been M4 landmines
