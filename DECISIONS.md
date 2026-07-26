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
