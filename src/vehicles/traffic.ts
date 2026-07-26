import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_VEHICLE, interactionGroups } from '../core/physicsGroups';
import { districtAt, getIslands, islandAt } from '../world/gen/islands';
import { hourMultiplier, type SpawnTables } from '../world/gen/spawnTables';
import type { EventBus } from '../core/events';
import type { Rng } from '../core/rng';
import type { LaneEdge, LaneGraph } from '../world/laneGraph';
import { TrafficFollower, type FollowerContext, type FollowerPose } from './trafficFollower';
import type { CarBatches } from './trafficRender';
import type { CarCatalog, CarSpec } from './carSpec';
import type { CarPhysics } from './carPhysics';

/**
 * Ambient traffic (specs/03): capped kinematic lane-followers, spawned
 * off-screen by district density, obeying lights/yields/gaps; a real player
 * IMPACT (hull overlap + closing speed) converts a car to dynamic for 8 s
 * and its driver flees. Traffic never collides with itself — following
 * rules keep it apart, including across edge boundaries and around wrecks.
 */
interface TrafficCar {
  follower: TrafficFollower;
  archetype: string;
  spec: CarSpec;
  color: string;
  slot: number;
  body: RAPIER.RigidBody;
  /** Dynamic-tumble countdown; kinematic while <= 0. */
  dynamicFor: number;
  honkCooldown: number;
  pose: FollowerPose;
}

export class TrafficSystem {
  readonly cars: TrafficCar[] = [];
  private spawnTimer = 0;
  private nextId = 1;
  /** Lane edges whose midpoints sit in the spawn ring (refreshed ~1 Hz). */
  private nearbyEdges: LaneEdge[] = [];
  private nearbyTimer = 0;
  private burstDone = false;

  onHonk: ((pitch: number) => void) | null = null;
  onDriverFlee: ((x: number, z: number, threatX: number, threatZ: number) => void) | null = null;

  private readonly sharedCtx: FollowerContext;

  constructor(
    private readonly world: RAPIER.World,
    private readonly lanes: LaneGraph,
    private readonly tables: SpawnTables,
    private readonly catalog: CarCatalog,
    private readonly rng: Rng,
    bus: EventBus,
    private readonly capacityPer: number,
  ) {
    void bus;
    this.sharedCtx = {
      lanes,
      lightTime: 0,
      aheadDistance: Infinity,
      obstacleDistance: Infinity,
      oncomingClear: false,
      reservations: new Map(),
      pickNext: (options) => options[this.rng.int(0, options.length - 1)]!,
    };
  }

  get activeCount(): number {
    return this.cars.length;
  }

  private readonly freeSlots = new Map<string, number[]>();
  private readonly usedSlots = new Map<string, number>();

  private allocSlot(archetype: string): number | null {
    const free = this.freeSlots.get(archetype);
    if (free && free.length > 0) return free.pop()!;
    const used = this.usedSlots.get(archetype) ?? 0;
    if (used >= this.capacityPer) return null;
    this.usedSlots.set(archetype, used + 1);
    return used;
  }

  /** Refresh the candidate-edge cache so spawn attempts rarely whiff. */
  private refreshNearby(px: number, pz: number): void {
    this.nearbyEdges.length = 0;
    const p = { x: 0, z: 0 };
    for (const edge of this.lanes.edges) {
      if (edge.length < 15) continue;
      if (!this.lanes.isLaneOpen(edge)) continue; // no ghosts through barriers
      this.lanes.laneCenterAt(edge, 0.5, p);
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d >= config.traffic.spawnMin && d <= config.traffic.spawnMax) this.nearbyEdges.push(edge);
    }
  }

  /** Live cap (quality modes lower it without a reload). */
  cap: number = config.traffic.cap;

  private trySpawn(px: number, pz: number, camYaw: number, hour: number): void {
    if (this.cars.length >= this.cap) return;
    if (this.nearbyEdges.length === 0) return;
    const edge = this.nearbyEdges[this.rng.int(0, this.nearbyEdges.length - 1)]!;
    const p = { x: 0, z: 0 };
    this.lanes.laneCenterAt(edge, 0.5, p);
    const dx = p.x - px;
    const dz = p.z - pz;
    const d = Math.hypot(dx, dz) || 1;
    const fx = Math.sin(camYaw);
    const fz = Math.cos(camYaw);
    if ((dx * fx + dz * fz) / d > 0.25) return;

    const island = islandAt(getIslands(), p.x, p.z);
    if (!island) return;
    const district = districtAt(island, p.x, p.z);
    const density = this.tables.districts[district].traffic * hourMultiplier(this.tables, 'traffic', hour);
    if (!this.rng.chance(density)) return;

    // Spawn near the checked midpoint, clear of existing traffic.
    const s = edge.length * this.rng.range(0.35, 0.65);
    for (const other of this.cars) {
      if (other.follower.edge.id === edge.id && Math.abs(other.follower.s - s) < 12) return;
    }

    const weights = this.tables.archetypeWeights[district];
    const archetype = this.pickWeighted(weights);
    const spec = this.catalog[archetype];
    if (!spec) return;
    const slot = this.allocSlot(archetype);
    if (slot === null) return;

    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
        p.x,
        config.world.plateY + spec.body.height / 2 + 0.4,
        p.z,
      ),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(spec.body.width / 2, spec.body.height / 2 + 0.2, spec.body.length / 2)
        .setCollisionGroups(interactionGroups(GROUP_VEHICLE, GROUP_ALL)),
      body,
    );

    this.cars.push({
      follower: new TrafficFollower(this.nextId++, edge, s, spec.body.length / 2),
      archetype,
      spec,
      color: this.rng.pick(spec.palette),
      slot,
      body,
      dynamicFor: 0,
      honkCooldown: 0,
      pose: { x: 0, z: 0, yaw: 0, honking: false },
    });
  }

  private pickWeighted(weights: Record<string, number>): string {
    let total = 0;
    for (const w of Object.values(weights)) total += w;
    let roll = this.rng.range(0, total);
    for (const [name, w] of Object.entries(weights)) {
      roll -= w;
      if (roll <= 0) return name;
    }
    return Object.keys(weights)[0]!;
  }

  /**
   * Real impact only (specs/03 "hit with impulse above threshold"): hulls
   * must overlap in the traffic car's frame AND the player must be closing
   * at speed. Near misses stay misses.
   */
  private maybeConvert(car: TrafficCar, playerCar: CarPhysics | null): void {
    if (!playerCar || car.dynamicFor > 0) return;
    const pv = playerCar.body.linvel();
    const t = car.body.translation();
    const dx = playerCar.currPos.x - t.x;
    const dz = playerCar.currPos.z - t.z;

    // Overlap test in the traffic car's local frame (width AND length).
    const yaw = car.pose.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const along = Math.abs(dx * fx + dz * fz);
    const lateral = Math.abs(dx * -fz + dz * fx);
    const halfLen = (car.spec.body.length + playerCar.spec.body.length) / 2;
    const halfWid = (car.spec.body.width + playerCar.spec.body.width) / 2;
    if (along > halfLen + 0.15 || lateral > halfWid + 0.15) return;

    // Closing speed toward the traffic car.
    const d = Math.hypot(dx, dz) || 1;
    const closing = -(pv.x * dx + pv.z * dz) / d; // + when moving toward it
    if (closing < config.traffic.impactClosingSpeed) return;

    car.dynamicFor = config.traffic.dynamicSeconds;
    car.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    const impulse = car.spec.mass * closing * 0.55;
    car.body.applyImpulse({ x: (-dx / d) * impulse, y: car.spec.mass * 1.4, z: (-dz / d) * impulse }, true);
    this.onDriverFlee?.(t.x + 1.5, t.z, playerCar.currPos.x, playerCar.currPos.z);
    car.follower.releaseReservations(this.sharedCtx);
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    camYaw: number,
    hour: number,
    lightTime: number,
    playerCar: CarPhysics | null,
    batches: CarBatches,
  ): void {
    this.nearbyTimer -= dt;
    if (this.nearbyTimer <= 0) {
      this.nearbyTimer = 1;
      this.refreshNearby(playerX, playerZ);
    }
    if (!this.burstDone && this.nearbyEdges.length > 0) {
      this.burstDone = true;
      for (let i = 0; i < this.cap; i++) this.trySpawn(playerX, playerZ, camYaw, hour);
    }
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = config.traffic.spawnIntervalSeconds;
      this.trySpawn(playerX, playerZ, camYaw, hour);
    }

    this.sharedCtx.lightTime = lightTime;

    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i]!;
      const t = car.body.translation();
      const dist = Math.hypot(t.x - playerX, t.z - playerZ);
      if (dist > config.traffic.despawnDistance || (car.dynamicFor > 0 && (car.dynamicFor -= dt) <= 0)) {
        this.despawn(i, batches);
        continue;
      }

      this.maybeConvert(car, playerCar);

      if (car.dynamicFor > 0) {
        batches.setWithQuaternion(car.archetype, car.slot, car.body.translation(), car.body.rotation(), car.color);
        continue;
      }

      this.sharedCtx.aheadDistance = this.aheadDistanceFor(car);
      this.sharedCtx.obstacleDistance = this.obstacleDistanceFor(car, playerCar);
      this.sharedCtx.oncomingClear = this.oncomingClear(car);

      car.follower.update(dt, this.sharedCtx, car.pose);
      car.honkCooldown -= dt;
      if (car.pose.honking && car.honkCooldown <= 0) {
        car.honkCooldown = 2.5;
        this.onHonk?.(car.spec.hornPitch);
      }

      const y = this.lanes.laneYAt(car.follower.edge, car.follower.edge.length > 0 ? car.follower.s / car.follower.edge.length : 0);
      car.body.setNextKinematicTranslation({ x: car.pose.x, y: y + car.spec.body.height / 2 + 0.4, z: car.pose.z });
      const half = car.pose.yaw + Math.PI;
      car.body.setNextKinematicRotation({ x: 0, y: Math.sin(half / 2), z: 0, w: Math.cos(half / 2) });
      batches.set(car.archetype, car.slot, car.pose.x, y + car.spec.body.height / 2 + 0.4, car.pose.z, car.pose.yaw, car.color);
    }
    batches.commit();
  }

  /**
   * Distance to the closest thing ahead in-lane: same-edge leaders, leaders
   * on any next edge within the lookahead horizon, and dynamic wrecks near
   * the lane line. Allocation-free O(n^2) over <= 30 cars.
   */
  private aheadDistanceFor(car: TrafficCar): number {
    const f = car.follower;
    let ahead = Infinity;
    const remaining = f.edge.length - f.s;
    for (const other of this.cars) {
      if (other === car) continue;
      const of = other.follower;
      if (other.dynamicFor > 0) {
        // Wreck: project onto our edge corridor.
        const wt = other.body.translation();
        const d = this.projectOntoLane(f, wt.x, wt.z, 3.0);
        if (d < ahead) ahead = d;
        continue;
      }
      if (of.edge.id === f.edge.id && of.s > f.s) {
        ahead = Math.min(ahead, of.s - of.halfLength - (f.s + f.halfLength));
      } else if (remaining < config.traffic.lookaheadDistance && of.edge.from === f.edge.to) {
        // Leader just past the node on a continuing edge.
        ahead = Math.min(ahead, remaining + of.s - of.halfLength - f.halfLength);
      }
    }
    return Math.max(0, ahead);
  }

  private obstacleDistanceFor(car: TrafficCar, playerCar: CarPhysics | null): number {
    if (!playerCar) return Infinity;
    return this.projectOntoLane(car.follower, playerCar.currPos.x, playerCar.currPos.z, 2.4);
  }

  /** Distance ahead along the lane to a world point, if within the corridor. */
  private projectOntoLane(f: TrafficFollower, ox: number, oz: number, corridor: number): number {
    const a = this.lanes.nodes[f.edge.from]!;
    const b = this.lanes.nodes[f.edge.to]!;
    const len = f.edge.length || 1;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    const relX = ox - a.x;
    const relZ = oz - a.z;
    const along = relX * ux + relZ * uz;
    const lateral = Math.abs(relX * -uz + relZ * ux - f.edge.laneOffset);
    if (lateral > corridor) return Infinity;
    const gap = along - f.s - f.halfLength - 2.2;
    if (gap < -2 || gap > 40) return Infinity;
    return Math.max(0, gap);
  }

  private oncomingClear(car: TrafficCar): boolean {
    for (const other of this.cars) {
      if (other === car || other.dynamicFor > 0) continue;
      if (other.follower.edge.roadEdge !== car.follower.edge.roadEdge) continue;
      if (other.follower.edge.from === car.follower.edge.from) continue; // same direction
      const oppS = other.follower.edge.length - other.follower.s;
      if (Math.abs(oppS - car.follower.s) < 30) return false;
    }
    return true;
  }

  /**
   * Carjack (specs/03): hand the nearest ambient car to the game as a real
   * vehicle spec; the ambient entry despawns and its driver flees.
   */
  cullToCap(batches: CarBatches | null): void {
    if (!batches) return;
    while (this.cars.length > this.cap) this.despawn(this.cars.length - 1, batches);
    batches.commit();
  }

  takeCarNear(
    x: number,
    z: number,
    radius: number,
    batches: CarBatches,
  ): { spec: CarSpec; color: string; x: number; z: number; yaw: number } | null {
    let bestIdx = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i]!;
      if (car.dynamicFor > 0) continue;
      const t = car.body.translation();
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < bestD && d <= radius + car.spec.body.width / 2 + 1) {
        bestD = d;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    const car = this.cars[bestIdx]!;
    const t = car.body.translation();
    const result = { spec: car.spec, color: car.color, x: t.x, z: t.z, yaw: car.pose.yaw };
    this.onDriverFlee?.(t.x + 1.5, t.z, x, z);
    this.despawn(bestIdx, batches);
    return result;
  }

  private despawn(index: number, batches: CarBatches): void {
    const car = this.cars[index]!;
    car.follower.releaseReservations(this.sharedCtx);
    this.world.removeRigidBody(car.body);
    batches.hide(car.archetype, car.slot);
    let free = this.freeSlots.get(car.archetype);
    if (!free) {
      free = [];
      this.freeSlots.set(car.archetype, free);
    }
    free.push(car.slot);
    this.cars.splice(index, 1);
  }
}
