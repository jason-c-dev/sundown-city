import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_VEHICLE, interactionGroups } from '../core/physicsGroups';
import { districtAt, getIslands, islandAt } from '../world/gen/islands';
import type { Rng } from '../core/rng';
import type { ParkedSlot } from '../world/gen/props';
import type { SpawnTables } from '../world/gen/spawnTables';
import type { CarBatches } from './trafficRender';
import type { CarCatalog, CarSpec } from './carSpec';

/**
 * Parked cars (specs/03): baked curb slots at ~12% occupancy, archetype
 * weighted by district, instanced meshes + one shared static body of
 * colliders. Stealing promotes a slot to a real vehicle (the game swaps in
 * a CarPhysics and hides the instance).
 */
export interface ParkedCar {
  slot: ParkedSlot;
  archetype: string;
  spec: CarSpec;
  color: string;
  batchSlot: number;
  collider: RAPIER.Collider;
  stolen: boolean;
}

export class ParkingSystem {
  readonly cars: ParkedCar[] = [];
  private readonly body: RAPIER.RigidBody;

  constructor(
    world: RAPIER.World,
    slots: readonly ParkedSlot[],
    tables: SpawnTables,
    catalog: CarCatalog,
    rng: Rng,
    batches: CarBatches,
    /** Batch slots start above the traffic range to avoid collisions. */
    batchSlotBase: number,
  ) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const parkRng = rng.derive('parking');
    const islands = getIslands();
    const perArchetype = new Map<string, number>();

    for (const slot of slots) {
      if (!parkRng.chance(config.parking.occupancy)) continue;
      const island = islandAt(islands, slot.x, slot.z);
      if (!island) continue;
      const district = districtAt(island, slot.x, slot.z);
      const weights = tables.archetypeWeights[district];
      const archetype = pickWeighted(parkRng, weights);
      const spec = catalog[archetype];
      if (!spec || spec.body.length > 6) continue; // no parked buses

      const used = perArchetype.get(archetype) ?? 0;
      const batchSlot = batchSlotBase + used;
      // Slots 70+ belong to mission route cars — never overlap them.
      if (batchSlot >= config.traffic.parkingSlotLimit) continue;
      perArchetype.set(archetype, used + 1);

      const y = config.world.plateY + spec.body.height / 2 + 0.35;
      const half = slot.rotY + Math.PI;
      const collider = world.createCollider(
        RAPIER.ColliderDesc.cuboid(spec.body.width / 2, spec.body.height / 2 + 0.2, spec.body.length / 2)
          .setTranslation(slot.x, y, slot.z)
          .setRotation({ x: 0, y: Math.sin(half / 2), z: 0, w: Math.cos(half / 2) })
          .setCollisionGroups(interactionGroups(GROUP_VEHICLE, GROUP_ALL)),
        this.body,
      );

      const color = parkRng.pick(spec.palette);
      batches.set(archetype, batchSlot, slot.x, y, slot.z, slot.rotY, color);
      this.cars.push({ slot, archetype, spec, color, batchSlot, collider, stolen: false });
    }
    batches.commit();
  }

  /** Nearest un-stolen parked car within reach, or null. */
  nearestAvailable(x: number, z: number, radius: number): ParkedCar | null {
    let best: ParkedCar | null = null;
    let bestD = Infinity;
    for (const car of this.cars) {
      if (car.stolen) continue;
      const d = Math.hypot(car.slot.x - x, car.slot.z - z);
      if (d < bestD && d <= radius + car.spec.body.width / 2) {
        bestD = d;
        best = car;
      }
    }
    return best;
  }

  /** Steal: hide the instance, drop the static collider. */
  promote(car: ParkedCar, world: RAPIER.World, batches: CarBatches): void {
    car.stolen = true;
    world.removeCollider(car.collider, false);
    batches.hide(car.archetype, car.batchSlot);
    batches.commit();
  }
}

function pickWeighted(rng: Rng, weights: Record<string, number>): string {
  let total = 0;
  for (const w of Object.values(weights)) total += w;
  let roll = rng.range(0, total);
  for (const [name, w] of Object.entries(weights)) {
    roll -= w;
    if (roll <= 0) return name;
  }
  return Object.keys(weights)[0]!;
}
