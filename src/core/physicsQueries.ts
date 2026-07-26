import type RAPIER from '@dimforge/rapier3d-compat';
import { CAST_HIT_STATIC_ONLY } from './physicsGroups';

const IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };

/** Sphere-cast with an explicit interaction mask. Returns hit toi or null. */
export function castSphere(
  world: RAPIER.World,
  ball: RAPIER.Ball,
  origin: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  maxToi: number,
  mask: number,
  excludeBody?: RAPIER.RigidBody,
): number | null {
  const hit = world.castShape(
    origin,
    IDENTITY_ROT,
    dir,
    ball,
    0,
    maxToi,
    true,
    undefined,
    mask,
    undefined,
    excludeBody,
  );
  return hit ? hit.time_of_impact : null;
}

/**
 * Camera variant: static world only — peds/vehicles must never pop a camera
 * boom. Physical clearance checks want CAST_HIT_SOLID via castSphere instead.
 */
export function castSphereStatic(
  world: RAPIER.World,
  ball: RAPIER.Ball,
  origin: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  maxToi: number,
  excludeBody?: RAPIER.RigidBody,
): number | null {
  return castSphere(world, ball, origin, dir, maxToi, CAST_HIT_STATIC_ONLY, excludeBody);
}
