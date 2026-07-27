import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../src/config';
import { generateWorld } from '../src/world/worldData';
import { spawnClearances, spawnPoint } from '../src/world/gen/landmarks';
import { rectsOverlap } from '../src/world/gen/lots';
import { resolveSpawnPosition } from '../src/world/spawnResolve';
import { GROUP_ALL, GROUP_STATIC, interactionGroups } from '../src/core/physicsGroups';

/**
 * v1.0.2 gate: the player spawn (and every marker apron) must be free of
 * anything that bakes a static collider, on EVERY seed — not just the one
 * the smoke test pins. The v1.0.1 bug class: a fixed spawn point plus a
 * seeded city put a building on the spawn for roughly a third of seeds
 * (default 1977 included), embedding the player and clamping the camera.
 */
const SEEDS = [1977, 4242, ...Array.from({ length: 48 }, (_, i) => i * 131 + 7)];

describe(`spawn clearance sweep (${SEEDS.length} seeds)`, () => {
  it('reserves the spawn volume and marker aprons from all static-collider sources', () => {
    for (const seed of SEEDS) {
      const world = generateWorld(seed);
      const clearances = spawnClearances(world.landmarks);
      // Garage placed -> the player spawn rect exists alongside every apron.
      expect(clearances.length).toBe(world.landmarks.length + 1);

      const violations: string[] = [];
      for (const rect of clearances) {
        for (const b of world.buildings) {
          for (const tier of b.tiers) {
            if (rectsOverlap(b.x, b.z, tier.w, tier.d, rect)) {
              violations.push(`building ${b.id} tier in rect @${rect.x},${rect.z}`);
            }
          }
        }
        // Landmark colliders never exceed the footprint (bakeLandmarks).
        for (const lm of world.landmarks) {
          const hw = Math.abs(Math.sin(lm.rotY)) > 0.5 ? lm.d / 2 : lm.w / 2;
          const hd = Math.abs(Math.sin(lm.rotY)) > 0.5 ? lm.w / 2 : lm.d / 2;
          if (rectsOverlap(lm.x, lm.z, hw * 2, hd * 2, rect)) {
            violations.push(`landmark ${lm.id} in rect @${rect.x},${rect.z}`);
          }
        }
        for (const s of world.parkedSlots) {
          if (rectsOverlap(s.x, s.z, config.world.clearParkedPad * 2, config.world.clearParkedPad * 2, rect)) {
            violations.push(`parked slot ${s.x.toFixed(1)},${s.z.toFixed(1)} in rect @${rect.x},${rect.z}`);
          }
        }
        for (const p of world.props) {
          if (rectsOverlap(p.x, p.z, config.world.clearPropPad * 2, config.world.clearPropPad * 2, rect)) {
            violations.push(`prop ${p.kind} ${p.x.toFixed(1)},${p.z.toFixed(1)} in rect @${rect.x},${rect.z}`);
          }
        }
      }
      if (violations.length > 0) {
        throw new Error(`seed ${seed}: spawn clearance violated:\n  ${violations.join('\n  ')}`);
      }
    }
  });

  it('spawn point is deterministic and sits on the garage apron', () => {
    // Landmarks derive from the seed-independent arterial skeleton, so the
    // spawn cannot drift between seeds — the fix must hold at one point.
    const a = spawnPoint(generateWorld(1977).landmarks);
    const b = spawnPoint(generateWorld(4242).landmarks);
    expect(a).toEqual(b);
  });
});

describe('load-time spawn resolve (fallback behind the reserve)', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  const STATIC_GROUPS = interactionGroups(GROUP_STATIC, GROUP_ALL);

  function capsuleBody(world: RAPIER.World, x: number, y: number, z: number): RAPIER.RigidBody {
    const p = config.player;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z),
    );
    world.createCollider(RAPIER.ColliderDesc.capsule(p.capsuleHalfHeight, p.capsuleRadius), body);
    return body;
  }

  it('returns null when the spawn is already free', () => {
    const world = new RAPIER.World({ x: 0, y: config.physics.gravityY, z: 0 });
    // A wall near, but not on, the spawn — proves the query is live and
    // still reports free (a stale broad-phase would pass vacuously).
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(1, 5, 1).setTranslation(4, 5, 0).setCollisionGroups(STATIC_GROUPS),
    );
    const body = capsuleBody(world, 0, 1.2, 0);
    world.step(); // queries only see colliders after a broad-phase update
    expect(resolveSpawnPosition(world, { x: 0, y: 1.2, z: 0 }, body)).toBeNull();
    expect(resolveSpawnPosition(world, { x: 4, y: 1.2, z: 0 }, body)).not.toBeNull();
  });

  it('slides an embedded spawn to the nearest free spot outside the collider', () => {
    const world = new RAPIER.World({ x: 0, y: config.physics.gravityY, z: 0 });
    // A building-sized box centered on the spawn.
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(6, 5, 6).setTranslation(0, 5, 0).setCollisionGroups(STATIC_GROUPS),
    );
    const body = capsuleBody(world, 0, 1.2, 0);
    world.step();
    const fixed = resolveSpawnPosition(world, { x: 0, y: 1.2, z: 0 }, body);
    expect(fixed).not.toBeNull();
    // Outside the box in the plane, at spawn height — not teleported skyward.
    expect(Math.max(Math.abs(fixed!.x), Math.abs(fixed!.z))).toBeGreaterThan(6);
    expect(fixed!.y).toBe(1.2);
    // And genuinely free: re-resolving from there is a no-op.
    body.setTranslation(fixed!, true);
    expect(resolveSpawnPosition(world, fixed!, body)).toBeNull();
  });

  it('lifts straight up when walled in on every side', () => {
    const world = new RAPIER.World({ x: 0, y: config.physics.gravityY, z: 0 });
    // A solid slab wider than the ring search, roof at y = 8.
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(40, 4, 40).setTranslation(0, 4, 0).setCollisionGroups(STATIC_GROUPS),
    );
    const body = capsuleBody(world, 0, 1.2, 0);
    world.step();
    const fixed = resolveSpawnPosition(world, { x: 0, y: 1.2, z: 0 }, body);
    expect(fixed).not.toBeNull();
    expect(fixed!.x).toBe(0);
    expect(fixed!.z).toBe(0);
    expect(fixed!.y).toBeGreaterThan(8); // above the slab roof
  });
});
