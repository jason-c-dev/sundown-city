# CLAUDE.md: Sundown City

Read `GOAL.md` first, then the spec for the current milestone. `specs/08-milestones.md` is the source of truth for what "done" means.

## Commands

- `pnpm dev` : Vite dev server
- `pnpm build` : production build (must stay green)
- `pnpm typecheck` : tsc --noEmit, strict
- `pnpm test` : vitest unit tests
- `pnpm e2e:smoke` : Playwright smoke test (boots game, waits for `window.__WORLD_READY === true`, screenshots to `/screenshots`, fails on any console error)
- CI: `.github/workflows/ci.yml` runs the same three checks on every push (it auto-skips until `package.json` exists). Keep it green.

## Hard rules

1. **Never finish a task with typecheck, tests, or smoke red.** If blocked, say so and stop rather than committing broken work.
2. **Determinism.** All world-generation randomness flows from one seed through `core/rng.ts` (mulberry32). `?seed=123` URL param overrides. Same seed, same city, always.
3. **No per-frame allocations in hot loops.** Use the pools in `core/pool.ts` for peds, traffic, bullets, particles, audio nodes. Reuse vectors (`_tmpVec`) rather than `new Vector3()` in update paths.
4. **Tunables live in `src/config.ts` or `/content/*.json`, never inline.** If you type a magic number in a system file, move it.
5. **Systems communicate through the typed `EventBus`** (`core/events.ts`), not by importing each other's live instances. See specs/01 for the event catalog.
6. **Files under ~300 lines.** Split systems before they sprawl.
7. **No new dependencies** without a one-line justification in the commit message. Prefer writing 50 lines over adding a package.
8. **Content is data.** Adding a mission, car, or district must be a JSON edit only.
9. **Keep it bootable.** Risky refactors go behind a flag in `config.ts`; flip when green, delete the old path after one milestone.
10. **Original IP only.** No names, dialogue, layouts, or assets from GTA or any franchise, in code, content, or comments.

## Debug and verification

- **F3 overlay** must always work: fps, frame ms, draw calls, tris, active peds/traffic/police, physics bodies, current chunk, chunk queue, heat, mission id + step, time of day.
- Dev builds expose `window.__game` (root Game instance) and set `window.__WORLD_READY` when the initial chunk radius has loaded. The smoke test depends on both.
- Useful URL params (dev only): `?seed=N`, `?bridges=open`, `?heat=N`, `?mission=m03`, `?time=21`, `?quality=low`.
- After any visually significant change: run `pnpm e2e:smoke` and open the screenshot. Do not assume it rendered.
- At each milestone gate: save one representative screenshot to `docs/screenshots/mN-<slug>.png`, uncomment/add it in the README gallery, and flip that milestone's status in the README roadmap (⬜ to ✅) before committing. Flip the README status badge from `spec phase` to `playable` at M3 and to `v1` at M7.

## Style

- TypeScript strict. `any` requires a `// why:` comment.
- Update order and units are documented in `specs/01-architecture.md`. Distances in meters, speeds in m/s, angles in radians internally (degrees only in config/content with a `Deg` suffix).
- Commit per milestone at minimum (`M3: world generation + streaming`); smaller commits welcome.
- Log every deviation from spec in `DECISIONS.md` (append-only, one line each: what changed, why).
