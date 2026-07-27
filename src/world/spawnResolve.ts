import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_STATIC, GROUP_VEHICLE, interactionGroups } from '../core/physicsGroups';

/** Static world + vehicles — what a spawn must not share space with. */
const SPAWN_BLOCKERS = interactionGroups(GROUP_ALL, GROUP_STATIC | GROUP_VEHICLE);
const IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Belt-and-braces behind the generator's spawn clearance reserve: if a seed
 * still bakes a collider into the spawn volume, find the nearest free spot —
 * outward ground rings first, straight up as a last resort (a roof beats the
 * inside of a wall). Returns null when the given position is already free.
 * Runs once, after the initial chunk radius has baked its colliders.
 */
export function resolveSpawnPosition(
  world: RAPIER.World,
  pos: { x: number; y: number; z: number },
  exclude: RAPIER.RigidBody,
): { x: number; y: number; z: number } | null {
  const p = config.player;
  const r = config.world.spawnResolve;
  // Slightly inflated capsule: controller offset plus a settling margin.
  const shape = new RAPIER.Capsule(
    p.capsuleHalfHeight,
    p.capsuleRadius + p.controllerOffset + 0.05,
  );
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  const free = (x: number, y: number, z: number): boolean => {
    const overlap = world.intersectionWithShape(
      { x, y, z },
      IDENTITY_ROT,
      shape,
      undefined,
      SPAWN_BLOCKERS,
      undefined,
      exclude,
    );
    if (overlap !== null) return false;
    // Deep containment inside a large collider evades the shape test (parry
    // quirk); a solid zero-length ray from the center reports toi 0 instead.
    ray.origin.x = x;
    ray.origin.y = y;
    ray.origin.z = z;
    return (
      world.castRay(ray, 0.01, true, undefined, SPAWN_BLOCKERS, undefined, exclude) === null
    );
  };

  if (free(pos.x, pos.y, pos.z)) return null;
  for (let ring = r.ringStep; ring <= r.ringMax; ring += r.ringStep) {
    for (let i = 0; i < r.ringPoints; i++) {
      const a = (i / r.ringPoints) * Math.PI * 2;
      const x = pos.x + Math.cos(a) * ring;
      const z = pos.z + Math.sin(a) * ring;
      if (free(x, pos.y, z)) return { x, y: pos.y, z };
    }
  }
  for (let dy = r.liftStep; dy <= r.liftMax; dy += r.liftStep) {
    if (free(pos.x, pos.y + dy, pos.z)) return { x: pos.x, y: pos.y + dy, z: pos.z };
  }
  // Never leave the player embedded: top of the search beats stuck-in-a-wall.
  return { x: pos.x, y: pos.y + r.liftMax, z: pos.z };
}
