/**
 * Rapier collision groups (specs/01): STATIC world, PLAYER, VEHICLE, PED,
 * TRIGGER sensors. A collider's 32-bit groups word packs membership (high 16)
 * and filter (low 16); two colliders interact when each one's filter includes
 * the other's membership.
 */
export const GROUP_STATIC = 0x0001;
export const GROUP_PLAYER = 0x0002;
export const GROUP_VEHICLE = 0x0004;
export const GROUP_PED = 0x0008;
export const GROUP_TRIGGER = 0x0010;
export const GROUP_ALL = 0xffff;

export function interactionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

/** Query mask for casts that must only see the static world (e.g. cameras). */
export const CAST_HIT_STATIC_ONLY = interactionGroups(GROUP_ALL, GROUP_STATIC);

/** Query mask for physical-clearance casts (door exits): anything solid. */
export const CAST_HIT_SOLID = interactionGroups(
  GROUP_ALL,
  GROUP_STATIC | GROUP_VEHICLE | GROUP_PED,
);
