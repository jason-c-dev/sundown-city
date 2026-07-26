import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_PED, interactionGroups, CAST_HIT_STATIC_ONLY } from '../core/physicsGroups';
import { castSphere } from '../core/physicsQueries';
import { buildHumanoidRig, animateWalk, type HumanoidRig } from './rig';
import { PursuitDriver } from './policeCarAI';
import { spawnCar } from '../vehicles/spawn';
import { disposeCarVisual } from '../vehicles/carFactory';
import { IDLE_CONTROLS, type CarPhysics } from '../vehicles/carPhysics';
import type { CarVisual } from '../vehicles/carFactory';
import type { CarSpec } from '../vehicles/carSpec';
import type { EventBus } from '../core/events';
import type { LaneGraph } from '../world/laneGraph';
import type { Rng } from '../core/rng';

/**
 * Police response (specs/04): cruisers + foot officers scale with stars,
 * pursue, arrest, and ram at three stars. Cruisers are real vehicles with
 * strobing light bars; foot cops are rigged like peds in navy. The system
 * also answers "does any cop see the player?" for heat decay.
 */
interface Cruiser {
  car: CarPhysics;
  visual: CarVisual;
  barRed: THREE.Mesh;
  barBlue: THREE.Mesh;
  driver: PursuitDriver;
}

interface FootCop {
  body: RAPIER.RigidBody;
  rig: HumanoidRig;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  arrestTimer: number;
  shootTimer: number;
  walkPhase: number;
}

export interface PoliceContext {
  stars: number;
  playerX: number;
  playerZ: number;
  playerVx: number;
  playerVz: number;
  playerInCar: boolean;
  playerCarSpeed: number;
  /** Player has fired a gun during this heat episode. */
  playerFired: boolean;
}

const COP_COLORS = { skin: 0xc98f68, top: 0x27324a, bottom: 0x1d2333 };

export class PoliceSystem {
  readonly cruisers: Cruiser[] = [];
  readonly footCops: FootCop[] = [];
  private strobeTime = 0;
  private carBustTimer = 0;
  private bustedFired = false;
  /** Pursuit targets the last SEEN position — losing them must be possible. */
  private readonly lastKnown = { x: 0, z: 0, vx: 0, vz: 0 };
  private unseenFor = Infinity;

  onDamagePlayer: ((amount: number) => void) | null = null;
  private readonly losBall: RAPIER.Ball;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
    private readonly lanes: LaneGraph,
    private readonly spec: CarSpec,
    private readonly rng: Rng,
    private readonly bus: EventBus,
  ) {
    // Constructed post-RAPIER.init (module scope would race the WASM load).
    this.losBall = new RAPIER.Ball(0.2);
  }

  get activeCount(): number {
    return this.cruisers.length + this.footCops.length;
  }

  /** Cop line-of-sight to the player (heat decay input, specs/04). */
  hasSightOf(px: number, pz: number): boolean {
    const range = config.heat.copSightRange;
    for (const cruiser of this.cruisers) {
      if (Math.hypot(cruiser.car.currPos.x - px, cruiser.car.currPos.z - pz) <= range) return true;
    }
    for (const cop of this.footCops) {
      if (Math.hypot(cop.x - px, cop.z - pz) <= range) return true;
    }
    return false;
  }

  /** Weapons hit a cop: hurt, and down them at zero (cop_down heat). */
  damageFootCop(cop: FootCop, amount: number): 'hit' | 'down' {
    cop.hp -= amount;
    if (cop.hp <= 0) {
      const idx = this.footCops.indexOf(cop);
      if (idx >= 0) this.removeFootCop(idx);
      return 'down';
    }
    return 'hit';
  }

  /** True while any cop actually sees the player (range + line of sight). */
  seesPlayer(px: number, pz: number): boolean {
    const range = config.heat.copSightRange;
    for (const c of this.cruisers) {
      if (
        Math.hypot(c.car.currPos.x - px, c.car.currPos.z - pz) <= range &&
        this.losClear(c.car.currPos.x, c.car.currPos.z, px, pz)
      ) {
        return true;
      }
    }
    for (const c of this.footCops) {
      if (Math.hypot(c.x - px, c.z - pz) <= range && this.losClear(c.x, c.z, px, pz)) return true;
    }
    return false;
  }

  update(dt: number, ctx: PoliceContext, playerCar: CarPhysics | null): void {
    const p = config.police;
    this.strobeTime += dt;

    // Sighting bookkeeping: pursuit uses the last seen position so the
    // player can actually break away (specs/04 decay rule assumes this).
    const seen = this.seesPlayer(ctx.playerX, ctx.playerZ);
    if (seen || this.unseenFor === Infinity) {
      this.lastKnown.x = ctx.playerX;
      this.lastKnown.z = ctx.playerZ;
      this.lastKnown.vx = ctx.playerVx;
      this.lastKnown.vz = ctx.playerVz;
      this.unseenFor = seen ? 0 : this.unseenFor;
    }
    if (!seen) this.unseenFor = this.unseenFor === Infinity ? 0 : this.unseenFor + dt;

    const wantCars = ctx.stars <= 0 ? 0 : p.carsPerStar[Math.min(ctx.stars, p.carsPerStar.length - 1)]!;
    const wantFoot = ctx.stars <= 0 ? 0 : ctx.playerInCar ? 0 : p.footPerStar[Math.min(ctx.stars, p.footPerStar.length - 1)]!;

    // At most one spawn ATTEMPT per kind per step — spawns can fail (no
    // valid ring point) and a while-loop would spin the frame forever.
    // Reinforcements stop arriving once the player has been unseen a while.
    const reinforce = this.unseenFor < p.searchSeconds;
    if (reinforce && this.cruisers.length < Math.min(wantCars, p.maxCars)) this.spawnCruiser(ctx);
    while (this.cruisers.length > wantCars) this.removeCruiser(this.cruisers.length - 1);
    if (reinforce && this.footCops.length < Math.min(wantFoot, p.maxFoot)) this.spawnFootCop(ctx);
    while (this.footCops.length > wantFoot) this.removeFootCop(this.footCops.length - 1);

    // Cruisers drive.
    const ramming = ctx.stars >= 3;
    const strobe = Math.floor(this.strobeTime * 8) % 2 === 0;
    for (let i = this.cruisers.length - 1; i >= 0; i--) {
      const cruiser = this.cruisers[i]!;
      const d = Math.hypot(cruiser.car.currPos.x - ctx.playerX, cruiser.car.currPos.z - ctx.playerZ);
      if (d > p.despawnDistance) {
        this.removeCruiser(i);
        continue;
      }
      const controls =
        ctx.stars > 0
          ? cruiser.driver.update(
              dt,
              cruiser.car,
              this.lanes,
              this.lastKnown.x,
              this.lastKnown.z,
              this.lastKnown.vx,
              this.lastKnown.vz,
              ramming,
            )
          : IDLE_CONTROLS;
      cruiser.car.update(dt, controls);
      (cruiser.barRed.material as THREE.MeshLambertMaterial).emissiveIntensity = strobe ? 1.6 : 0.1;
      (cruiser.barBlue.material as THREE.MeshLambertMaterial).emissiveIntensity = strobe ? 0.1 : 1.6;
    }

    // Foot cops chase and arrest.
    for (let i = this.footCops.length - 1; i >= 0; i--) {
      const cop = this.footCops[i]!;
      const dx = ctx.playerX - cop.x;
      const dz = ctx.playerZ - cop.z;
      const d = Math.hypot(dx, dz);
      if (d > p.despawnDistance) {
        this.removeFootCop(i);
        continue;
      }
      if (d > p.arrestRange) {
        // Straight-line chase with obstacle sidestep (specs/04): a blocked
        // bearing slides perpendicular instead of hugging the wall.
        let mx = dx / d;
        let mz = dz / d;
        if (!this.losClear(cop.x, cop.z, cop.x + mx * 3, cop.z + mz * 3)) {
          const side = i % 2 === 0 ? 1 : -1;
          mx = (dz / d) * side;
          mz = (-dx / d) * side;
        }
        cop.x += mx * p.footSpeed * dt;
        cop.z += mz * p.footSpeed * dt;
        cop.yaw = Math.atan2(mx, mz);
        cop.walkPhase += p.footSpeed * dt * config.player.strideRadPerMeter;
        cop.arrestTimer = 0;
      } else if (!ctx.playerInCar && this.losClear(cop.x, cop.z, ctx.playerX, ctx.playerZ)) {
        cop.arrestTimer += dt;
        if (cop.arrestTimer >= p.arrestSeconds && !this.bustedFired) {
          this.bustedFired = true;
          this.bus.emit('PLAYER_BUSTED');
        }
      }
      // Pistols at 3 stars once the player has fired (specs/04).
      if (ctx.stars >= 3 && ctx.playerFired) {
        cop.shootTimer -= dt;
        if (
          cop.shootTimer <= 0 &&
          d < p.footShootRange &&
          this.losClear(cop.x, cop.z, ctx.playerX, ctx.playerZ)
        ) {
          cop.shootTimer = p.footShootCooldown;
          this.onDamagePlayer?.(p.footShootDamage);
        }
      }
      cop.body.setNextKinematicTranslation({ x: cop.x, y: config.world.plateY + 0.9, z: cop.z });
      cop.rig.root.position.set(cop.x, config.world.plateY, cop.z);
      cop.rig.root.rotation.y = cop.yaw;
      animateWalk(cop.rig, cop.walkPhase, d > p.arrestRange ? 0.9 : 0);
    }

    // In-car busted: boxed and near-stationary with a cruiser adjacent.
    if (ctx.playerInCar && ctx.stars >= 3 && playerCar) {
      const cruiserAdjacent = this.cruisers.some(
        (c) => Math.hypot(c.car.currPos.x - ctx.playerX, c.car.currPos.z - ctx.playerZ) < p.carBustRange,
      );
      if (cruiserAdjacent && Math.abs(ctx.playerCarSpeed) < p.carBustSpeed) {
        this.carBustTimer += dt;
        if (this.carBustTimer >= p.carBustSeconds && !this.bustedFired) {
          this.bustedFired = true;
          this.bus.emit('PLAYER_BUSTED');
        }
      } else {
        // Soft decay: ram nudges must not hard-reset the boxed-in clock.
        this.carBustTimer = Math.max(0, this.carBustTimer - dt * 2);
      }
    } else {
      this.carBustTimer = 0;
    }
  }

  private losClear(x0: number, z0: number, x1: number, z1: number): boolean {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const toi = castSphere(
      this.world,
      this.losBall,
      { x: x0, y: config.world.plateY + 1.4, z: z0 },
      { x: dx / len, y: 0, z: dz / len },
      len,
      CAST_HIT_STATIC_ONLY,
    );
    return toi === null || toi >= len - 0.5;
  }

  private spawnCruiser(ctx: PoliceContext): void {
    // Ring spawn on a lane, out of the immediate view.
    for (let attempt = 0; attempt < 24; attempt++) {
      const edge = this.lanes.edges[this.rng.int(0, this.lanes.edges.length - 1)]!;
      if (!this.lanes.isLaneOpen(edge)) continue;
      const point = { x: 0, z: 0 };
      this.lanes.laneCenterAt(edge, 0.5, point);
      const d = Math.hypot(point.x - ctx.playerX, point.z - ctx.playerZ);
      if (d < config.police.spawnMin || d > config.police.spawnMax) continue;
      const yaw = Math.atan2(ctx.playerX - point.x, ctx.playerZ - point.z);
      const { car, visual } = spawnCar(
        this.scene,
        this.world,
        this.spec,
        { x: point.x, y: this.lanes.laneYAt(edge, 0.5) + 1.0, z: point.z },
        yaw,
        this.spec.palette[0]!,
      );
      // Light bar: red/blue emissive halves on the roof.
      const barGeo = new THREE.BoxGeometry(0.42, 0.14, 0.3);
      const red = new THREE.Mesh(
        barGeo,
        new THREE.MeshLambertMaterial({ color: 0x551111, emissive: 0xff2222, emissiveIntensity: 0.1 }),
      );
      const blue = new THREE.Mesh(
        barGeo,
        new THREE.MeshLambertMaterial({ color: 0x111155, emissive: 0x2244ff, emissiveIntensity: 0.1 }),
      );
      const barY = this.spec.body.height / 2 + this.spec.body.cabinHeight + 0.1;
      red.position.set(-0.24, barY, this.spec.body.length * 0.06);
      blue.position.set(0.24, barY, this.spec.body.length * 0.06);
      visual.root.add(red, blue);
      this.cruisers.push({ car, visual, barRed: red, barBlue: blue, driver: new PursuitDriver() });
      return;
    }
  }

  private spawnFootCop(ctx: PoliceContext): void {
    const angle = this.rng.range(0, Math.PI * 2);
    const dist = this.rng.range(config.police.footSpawnMin, config.police.footSpawnMax);
    const x = ctx.playerX + Math.sin(angle) * dist;
    const z = ctx.playerZ + Math.cos(angle) * dist;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.world.createCollider(
      RAPIER.ColliderDesc.capsule(0.45, 0.4).setCollisionGroups(interactionGroups(GROUP_PED, GROUP_ALL)),
      body,
    );
    const rig = buildHumanoidRig(COP_COLORS);
    this.scene.add(rig.root);
    this.footCops.push({
      body,
      rig,
      x,
      z,
      yaw: 0,
      hp: config.playerCombat.copHp,
      arrestTimer: 0,
      shootTimer: 1,
      walkPhase: 0,
    });
  }

  private removeCruiser(index: number): void {
    const cruiser = this.cruisers[index]!;
    this.world.removeRigidBody(cruiser.car.body);
    this.scene.remove(cruiser.visual.root);
    disposeCarVisual(cruiser.visual);
    (cruiser.barRed.material as THREE.Material).dispose();
    (cruiser.barBlue.material as THREE.Material).dispose();
    cruiser.barRed.geometry.dispose();
    this.cruisers.splice(index, 1);
  }

  private removeFootCop(index: number): void {
    const cop = this.footCops[index]!;
    this.world.removeRigidBody(cop.body);
    this.scene.remove(cop.rig.root);
    this.footCops.splice(index, 1);
  }

  /** Heat cleared / respawn: everyone goes home. */
  despawnAll(): void {
    while (this.cruisers.length > 0) this.removeCruiser(this.cruisers.length - 1);
    while (this.footCops.length > 0) this.removeFootCop(this.footCops.length - 1);
    this.bustedFired = false;
    this.carBustTimer = 0;
  }

  /** Re-arm the busted latch after a respawn flow completes. */
  rearm(): void {
    this.bustedFired = false;
  }
}
