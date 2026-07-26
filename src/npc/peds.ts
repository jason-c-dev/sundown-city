import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_PED, interactionGroups } from '../core/physicsGroups';
import { districtAt, getIslands, islandAt } from '../world/gen/islands';
import { hourMultiplier, type SpawnTables } from '../world/gen/spawnTables';
import { PedBrain, type PedPose } from './pedBrain';
import type { EventBus } from '../core/events';
import type { Rng } from '../core/rng';
import type { SidewalkGraph } from '../world/sidewalks';
import type { CarPhysics } from '../vehicles/carPhysics';

/**
 * Pedestrian pool (specs/04): 40 kinematic capsules wandering the sidewalk
 * graph, rendered as six InstancedMeshes (one per body part, per-instance
 * clothing colors by district). Reacts to crimes, gunshots, and fast cars.
 */
interface Ped {
  brain: PedBrain;
  body: RAPIER.RigidBody;
  top: number;
  bottom: number;
  skin: number;
  walkPhase: number;
  pose: PedPose;
  hp: number;
}

const SPAWN_INTERVAL = 0.35;
const SPAWN_MIN = 60;
const SPAWN_MAX = 150;
const DESPAWN = 200;
const FLEE_RADIUS = 25;
const DIVE_AHEAD = 7;
const DIVE_LATERAL = 3;
const DIVE_MIN_SPEED = 8;
const BUMP_SPEED = 3;

const PART_DIMS: [number, number, number, number, number][] = [
  // [w, h, d, pivotY, meshOffsetY] — torso, head, armL, armR, legL, legR
  [0.5, 0.62, 0.26, 1.11, 0],
  [0.26, 0.26, 0.24, 1.58, 0],
  [0.12, 0.55, 0.12, 1.38, -0.27],
  [0.12, 0.55, 0.12, 1.38, -0.27],
  [0.16, 0.78, 0.16, 0.8, -0.39],
  [0.16, 0.78, 0.16, 0.8, -0.39],
];
const PART_X = [0, 0, -0.37, 0.37, -0.13, 0.13];

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const _c = new THREE.Color();

export class PedSystem {
  readonly peds: Ped[] = [];
  /** Heat hook: the player's car bumped a ped (specs/04 crime table). */
  onPlayerBump: ((x: number, z: number) => void) | null = null;
  /** Live cap (quality modes lower it without a reload). */
  cap: number = config.peds.cap;
  private readonly parts: THREE.InstancedMesh[] = [];
  private spawnTimer = 0;
  /** Sidewalk nodes inside the spawn ring (refreshed ~1 Hz). */
  private nearbyNodes: number[] = [];
  private nearbyTimer = 0;
  private burstDone = false;

  constructor(
    scene: THREE.Scene,
    private readonly world: RAPIER.World,
    private readonly sidewalks: SidewalkGraph,
    private readonly tables: SpawnTables,
    private readonly rng: Rng,
    bus: EventBus,
  ) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: false });
    for (const [w, h, d, , offY] of PART_DIMS) {
      const geo = new THREE.BoxGeometry(w, h, d);
      if (offY !== 0) geo.translate(0, offY, 0);
      const mesh = new THREE.InstancedMesh(geo, mat, config.peds.cap);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      for (let i = 0; i < config.peds.cap; i++) mesh.setMatrixAt(i, HIDDEN);
      scene.add(mesh);
      this.parts.push(mesh);
    }

    bus.on('CRIME_COMMITTED', (e) => this.panic(e.pos.x, e.pos.z));
    bus.on('SHOT_FIRED', (e) => this.panic(e.pos.x, e.pos.z));
  }

  get activeCount(): number {
    return this.peds.length;
  }

  /** Quality change: despawn down to the new cap immediately. */
  cullToCap(): void {
    while (this.peds.length > this.cap) {
      const ped = this.peds.pop()!;
      this.world.removeRigidBody(ped.body);
    }
  }

  /** Everyone near a threat runs (specs/04 Flee trigger). */
  panic(x: number, z: number): void {
    for (const ped of this.peds) {
      if (Math.hypot(ped.brain.x - x, ped.brain.z - z) <= FLEE_RADIUS) {
        ped.brain.flee(x, z);
      }
    }
  }

  /** A traffic driver bailing out (TrafficSystem hook). */
  spawnFleeing(x: number, z: number, threatX: number, threatZ: number): void {
    const node = this.sidewalks.nearestNode(x, z);
    if (!node) return;
    if (this.peds.length >= config.peds.cap) {
      // The visible event wins: evict the farthest background ped.
      let farIdx = -1;
      let farD = -1;
      for (let i = 0; i < this.peds.length; i++) {
        const p = this.peds[i]!;
        if (p.pose.state !== 'wander' && p.pose.state !== 'idle') continue;
        const d = Math.hypot(p.brain.x - x, p.brain.z - z);
        if (d > farD) {
          farD = d;
          farIdx = i;
        }
      }
      if (farIdx < 0) return;
      this.world.removeRigidBody(this.peds[farIdx]!.body);
      this.peds.splice(farIdx, 1);
    }
    const ped = this.makePed(node.id, 'downtown');
    ped.brain.x = x;
    ped.brain.z = z;
    ped.brain.flee(threatX, threatZ);
    this.peds.push(ped);
  }

  private makePed(nodeId: number, districtKey: keyof typeof config.peds.palettes): Ped {
    const palette = config.peds.palettes[districtKey];
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.world.createCollider(
      RAPIER.ColliderDesc.capsule(0.45, 0.4).setCollisionGroups(interactionGroups(GROUP_PED, GROUP_ALL)),
      body,
    );
    return {
      brain: new PedBrain(this.sidewalks, this.rng.derive(`ped:${this.rng.int(0, 1 << 30)}`), nodeId),
      body,
      top: this.rng.pick(palette.tops),
      bottom: this.rng.pick(palette.bottoms),
      skin: this.rng.pick(config.peds.skinTones),
      walkPhase: 0,
      pose: { x: 0, z: 0, yaw: 0, moved: 0, state: 'wander', fade: 1 },
      hp: config.playerCombat.pedHp,
    };
  }

  /**
   * Weapons damage (specs/05): non-lethal framing — peds crumple at zero.
   * Returns 'ko' when the hit downs them.
   */
  damagePed(ped: { hp: number; brain: PedBrain; pose: PedPose }, amount: number, fromX: number, fromZ: number): 'hit' | 'ko' {
    if (ped.pose.state === 'hurt') return 'hit';
    ped.hp -= amount;
    if (ped.hp <= 0) {
      ped.brain.hurt();
      return 'ko';
    }
    ped.brain.flee(fromX, fromZ);
    return 'hit';
  }

  private refreshNearby(px: number, pz: number): void {
    this.nearbyNodes.length = 0;
    for (const node of this.sidewalks.nodes) {
      if (this.sidewalks.neighbors(node.id).length === 0) continue;
      const d = Math.hypot(node.x - px, node.z - pz);
      if (d >= SPAWN_MIN && d <= SPAWN_MAX) this.nearbyNodes.push(node.id);
    }
  }

  private trySpawn(px: number, pz: number, camYaw: number, hour: number): void {
    if (this.peds.length >= this.cap) return;
    if (this.nearbyNodes.length === 0) return;
    const node = this.sidewalks.nodes[this.nearbyNodes[this.rng.int(0, this.nearbyNodes.length - 1)]!]!;
    const dx = node.x - px;
    const dz = node.z - pz;
    const d = Math.hypot(dx, dz) || 1;
    const fx = Math.sin(camYaw);
    const fz = Math.cos(camYaw);
    if ((dx * fx + dz * fz) / d > 0.25) return;

    const island = islandAt(getIslands(), node.x, node.z);
    if (!island) return;
    const district = districtAt(island, node.x, node.z);
    let density = this.tables.districts[district].peds * hourMultiplier(this.tables, 'peds', hour);
    const night = hour >= config.dayNight.lightsOnHour + 1 || hour < config.dayNight.lightsOffHour;
    if (district === 'beach' && night) density *= this.tables.beachNightPedsMultiplier;
    if (!this.rng.chance(density)) return;

    this.peds.push(this.makePed(node.id, district));
  }

  update(
    dt: number,
    px: number,
    pz: number,
    camYaw: number,
    hour: number,
    lightTime: number,
    playerCar: CarPhysics | null,
  ): void {
    this.nearbyTimer -= dt;
    if (this.nearbyTimer <= 0) {
      this.nearbyTimer = 1;
      this.refreshNearby(px, pz);
    }
    if (!this.burstDone && this.nearbyNodes.length > 0) {
      this.burstDone = true;
      for (let i = 0; i < config.peds.cap; i++) this.trySpawn(px, pz, camYaw, hour);
    }
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = SPAWN_INTERVAL;
      this.trySpawn(px, pz, camYaw, hour);
    }

    // Fast car incoming: peds in its path dive (specs/04).
    let carDirX = 0;
    let carDirZ = 0;
    let carFast = false;
    if (playerCar && Math.abs(playerCar.speed) > DIVE_MIN_SPEED) {
      const yaw = playerCar.headingYaw;
      const sign = playerCar.speed >= 0 ? 1 : -1;
      carDirX = Math.sin(yaw) * sign;
      carDirZ = Math.cos(yaw) * sign;
      carFast = true;
    }

    for (let i = this.peds.length - 1; i >= 0; i--) {
      const ped = this.peds[i]!;
      const dist = Math.hypot(ped.brain.x - px, ped.brain.z - pz);
      if (dist > DESPAWN || ped.brain.gone) {
        this.world.removeRigidBody(ped.body);
        for (const part of this.parts) part.setMatrixAt(i, HIDDEN);
        this.peds.splice(i, 1);
        continue;
      }

      if (playerCar && carFast) {
        const rx = ped.brain.x - playerCar.currPos.x;
        const rz = ped.brain.z - playerCar.currPos.z;
        const along = rx * carDirX + rz * carDirZ;
        const lateral = Math.abs(rx * -carDirZ + rz * carDirX);
        if (along > 0 && along < DIVE_AHEAD && lateral < DIVE_LATERAL) {
          ped.brain.dive(carDirX, carDirZ, playerCar.currPos.x, playerCar.currPos.z);
        }
      }
      // Bumped at speed: hull-frame overlap, not a radial blur (specs/04).
      if (playerCar && Math.abs(playerCar.speed) > BUMP_SPEED && ped.pose.state !== 'hurt') {
        const yaw = playerCar.headingYaw;
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const rx = ped.brain.x - playerCar.currPos.x;
        const rz = ped.brain.z - playerCar.currPos.z;
        const along = Math.abs(rx * fx + rz * fz);
        const lateral = Math.abs(rx * -fz + rz * fx);
        if (along < playerCar.spec.body.length / 2 + 0.5 && lateral < playerCar.spec.body.width / 2 + 0.5) {
          ped.brain.hurt();
          this.onPlayerBump?.(ped.brain.x, ped.brain.z);
        }
      }

      ped.brain.update(dt, lightTime, ped.pose);
      ped.walkPhase += ped.pose.moved * config.player.strideRadPerMeter;
      ped.body.setNextKinematicTranslation({ x: ped.pose.x, y: config.world.plateY + 0.9, z: ped.pose.z });

      this.pose(i, ped);
    }

    // Hide slots past the live count — splice compaction otherwise leaves a
    // frozen ghost render at the old tail index.
    if (this.peds.length < this.prevRendered) {
      for (let i = this.peds.length; i < this.prevRendered; i++) {
        for (const part of this.parts) part.setMatrixAt(i, HIDDEN);
      }
    }
    this.prevRendered = this.peds.length;

    for (const part of this.parts) {
      part.instanceMatrix.needsUpdate = true;
      if (part.instanceColor) part.instanceColor.needsUpdate = true;
    }
  }

  private prevRendered = 0;

  /** Compose the six part matrices for ped i. */
  private pose(i: number, ped: Ped): void {
    const hurt = ped.pose.state === 'hurt';
    const diving = ped.pose.state === 'dive';
    const baseY = config.world.plateY + (hurt ? 0.25 : 0);
    const swing = Math.sin(ped.walkPhase) * (ped.pose.state === 'flee' ? 0.9 : 0.6);
    const scale = ped.pose.fade;

    for (let part = 0; part < 6; part++) {
      const dims = PART_DIMS[part]!;
      _q.setFromAxisAngle(UP, ped.pose.yaw);
      if (hurt || diving) {
        // Crumpled/diving: whole body pitched to the ground.
        _e.set(hurt ? -Math.PI / 2 : -0.9, ped.pose.yaw, 0, 'YXZ');
        _q.setFromEuler(_e);
      }
      _p.set(ped.pose.x, baseY, ped.pose.z);
      _s.set(scale, scale, scale);
      _m.compose(_p, _q, _s);

      // Part-local: pivot translate, limb swing.
      const isArm = part === 2 || part === 3;
      const isLeg = part === 4 || part === 5;
      const sign = part === 2 || part === 4 ? 1 : -1;
      const swingHere = hurt || diving ? 0 : isArm ? -swing * 0.6 * sign : isLeg ? swing * sign : 0;
      _e.set(swingHere, 0, 0, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(PART_X[part]!, dims[3], 0);
      _s.set(1, 1, 1);
      _m2.compose(_p, _q, _s);
      _m.multiply(_m2);

      const mesh = this.parts[part]!;
      mesh.setMatrixAt(i, _m);
      const color = part === 1 ? ped.skin : part >= 4 ? ped.bottom : ped.top;
      mesh.setColorAt(i, _c.set(color));
    }
  }
}
