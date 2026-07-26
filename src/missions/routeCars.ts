import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_VEHICLE, interactionGroups } from '../core/physicsGroups';
import { TrafficFollower, type FollowerContext, type FollowerPose } from '../vehicles/trafficFollower';
import type { CarBatches } from '../vehicles/trafficRender';
import type { CarCatalog, CarSpec } from '../vehicles/carSpec';
import type { LaneEdge, LaneGraph } from '../world/laneGraph';
import type { Rng } from '../core/rng';
import type { RouteCarState } from './stepCtx';
import type { RouteCarDoc } from './types';
import type { CarPhysics } from '../vehicles/carPhysics';

/**
 * Scripted mission cars (specs/06): they drive the lane graph with the same
 * follower as traffic at a speed multiplier, take rams from the player, and
 * report state into the mission StepCtx.
 */
interface RouteCar {
  id: string;
  spec: CarSpec;
  color: string;
  slot: number;
  body: RAPIER.RigidBody;
  follower: TrafficFollower;
  pose: FollowerPose;
  hp: number;
  travelled: number;
  routeLength: number;
  alive: boolean;
  deadFor: number;
}

const RAM_SPEED = 7;
/** Above traffic (0-34) and parking (35-69) — see config.traffic.batchCapacityPer. */
const BATCH_SLOT_BASE = 70;

export class RouteCarSystem {
  private readonly cars: RouteCar[] = [];
  readonly states = new Map<string, RouteCarState>();
  /** Ids destroyed since the last drain (mission ctx edge events). */
  private readonly destroyed: string[] = [];
  private nextSlot = BATCH_SLOT_BASE;
  private readonly ctx: FollowerContext;
  private ramCooldown = 0;

  constructor(
    private readonly world: RAPIER.World,
    private readonly lanes: LaneGraph,
    private readonly catalog: CarCatalog,
    private readonly rng: Rng,
  ) {
    this.ctx = {
      lanes,
      lightTime: 0,
      aheadDistance: Infinity,
      obstacleDistance: Infinity,
      oncomingClear: true,
      reservations: new Map(),
      pickNext: (options: LaneEdge[]) => options[this.rng.int(0, options.length - 1)]!,
    };
  }

  spawn(doc: RouteCarDoc, at: { x: number; z: number }): void {
    const spec = this.catalog[doc.archetype];
    if (!spec) return;
    const hit = this.lanes.nearestLane(at.x, at.z);
    if (!hit) return;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, config.world.plateY + 1, at.z),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(spec.body.width / 2, spec.body.height / 2 + 0.2, spec.body.length / 2)
        .setCollisionGroups(interactionGroups(GROUP_VEHICLE, GROUP_ALL)),
      body,
    );
    this.cars.push({
      id: doc.id,
      spec,
      color: doc.color ?? spec.palette[0]!,
      slot: this.nextSlot++,
      body,
      follower: new TrafficFollower(9000 + this.cars.length, hit.edge, hit.t * hit.edge.length, spec.body.length / 2),
      pose: { x: at.x, z: at.z, yaw: 0, honking: false },
      hp: doc.hp ?? 1,
      travelled: 0,
      routeLength: doc.routeLength,
      alive: true,
      deadFor: 0,
    });
  }

  /** Mission end: clear every scripted car. */
  clear(batches: CarBatches): void {
    for (const car of this.cars) {
      this.world.removeRigidBody(car.body);
      batches.hide(this.specName(car), car.slot);
    }
    this.cars.length = 0;
    this.states.clear();
    this.destroyed.length = 0;
    this.nextSlot = BATCH_SLOT_BASE;
    batches.commit();
  }

  private specName(car: RouteCar): string {
    for (const [name, spec] of Object.entries(this.catalog)) {
      if (spec === car.spec) return name;
    }
    return 'sedan';
  }

  drainDestroyed(): string[] {
    const out = this.destroyed.slice();
    this.destroyed.length = 0;
    return out;
  }

  update(
    dt: number,
    lightTime: number,
    playerX: number,
    playerZ: number,
    playerCar: CarPhysics | null,
    speedMul: number,
    batches: CarBatches,
  ): void {
    this.ctx.lightTime = lightTime;
    this.ramCooldown -= dt;

    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i]!;
      if (!car.alive) {
        car.deadFor += dt;
        if (car.deadFor > 6) {
          this.world.removeRigidBody(car.body);
          batches.hide(this.specName(car), car.slot);
          this.cars.splice(i, 1);
          this.states.delete(car.id);
        }
        continue;
      }

      // Player rams damage scripted cars (chase_destroy).
      if (playerCar && this.ramCooldown <= 0) {
        const dx = car.pose.x - playerCar.currPos.x;
        const dz = car.pose.z - playerCar.currPos.z;
        const range = (car.spec.body.length + playerCar.spec.body.length) / 2 + 0.4;
        const pv = playerCar.body.linvel();
        const dist = Math.hypot(dx, dz) || 1;
        const closing = (pv.x * dx + pv.z * dz) / dist;
        if (dist < range && closing > RAM_SPEED) {
          this.ramCooldown = 1.2;
          car.hp--;
          if (car.hp <= 0) {
            car.alive = false;
            this.destroyed.push(car.id);
          }
        }
      }

      // Distance accounting must survive stops (delta 0) and edge hops
      // (s resets): credit only metres actually covered.
      const beforeS = car.follower.s;
      const beforeEdgeId = car.follower.edge.id;
      const beforeEdgeLen = car.follower.edge.length;
      car.follower.update(dt * speedMul, this.ctx, car.pose);
      car.travelled +=
        car.follower.edge.id === beforeEdgeId
          ? Math.max(0, car.follower.s - beforeS)
          : Math.max(0, beforeEdgeLen - beforeS) + car.follower.s;
      if (car.travelled >= car.routeLength) {
        // Route complete: despawn peacefully (a healthy tail succeeds).
        this.world.removeRigidBody(car.body);
        batches.hide(this.specName(car), car.slot);
        this.cars.splice(i, 1);
        this.states.delete(car.id);
        continue;
      }

      const y = config.world.plateY + car.spec.body.height / 2 + 0.4;
      car.body.setNextKinematicTranslation({ x: car.pose.x, y, z: car.pose.z });
      const half = car.pose.yaw + Math.PI;
      car.body.setNextKinematicRotation({ x: 0, y: Math.sin(half / 2), z: 0, w: Math.cos(half / 2) });
      batches.set(this.specName(car), car.slot, car.pose.x, y, car.pose.z, car.pose.yaw, car.color);

      let state = this.states.get(car.id);
      if (!state) {
        state = { x: 0, z: 0, alive: true, distance: 0 };
        this.states.set(car.id, state);
      }
      state.x = car.pose.x;
      state.z = car.pose.z;
      state.alive = car.alive;
      state.distance = Math.hypot(car.pose.x - playerX, car.pose.z - playerZ);
    }
    batches.commit();
  }
}
