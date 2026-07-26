import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { CAST_HIT_STATIC_ONLY } from '../core/physicsGroups';
import { castSphere } from '../core/physicsQueries';
import { MOUSE_AIM, MOUSE_ATTACK, type Input } from '../core/input';
import { HeatSystem, resolveHeatParam } from '../npc/heat';
import { PoliceSystem } from '../npc/police';
import { PlayerHealth, Wallet } from '../player/health';
import { WeaponSystem, type HitTarget } from '../player/weapons';
import { SirenVoice } from '../audio/siren';
import { hospitalPoints, respawnPoint, type Landmark } from '../world/gen/landmarks';
import { spawnCar } from '../vehicles/spawn';
import type { EventBus } from '../core/events';
import type { Rng } from '../core/rng';
import type { Mixer } from '../audio/mixer';
import type { CarCatalog } from '../vehicles/carSpec';
import type { CarPhysics } from '../vehicles/carPhysics';
import type { CarVisual } from '../vehicles/carFactory';
import type { DrivingSystem } from '../player/driving';
import type { PlayerController } from '../player/controller';
import type { OrbitShoulderCamera } from '../player/camera';
import type { PromptLike } from '../player/driving';
import type { PedSystem } from '../npc/peds';
import type { TrafficSystem } from '../vehicles/traffic';
import type { CarBatches } from '../vehicles/trafficRender';
import type { ScreenFx } from '../ui/screenFx';
import type { LaneGraph } from '../world/laneGraph';

/**
 * The M5 conductor: heat, police, weapons, health, money, busted/wasted
 * flows, carjacking, the spray shop, and the gun kiosk. Owns the whole
 * crime loop so game.ts stays an orchestrator.
 */
export interface HeatDeps {
  scene: THREE.Scene;
  world: RAPIER.World;
  bus: EventBus;
  lanes: LaneGraph;
  catalog: CarCatalog;
  rng: Rng;
  mixer: Mixer;
  landmarks: readonly Landmark[];
  screenFx: ScreenFx;
  prompt: PromptLike;
  player: PlayerController;
  driving: DrivingSystem;
  camRig: OrbitShoulderCamera;
  camera: THREE.PerspectiveCamera;
  peds: PedSystem;
  traffic: TrafficSystem;
  batches: CarBatches;
  cars: CarPhysics[];
  carVisuals: CarVisual[];
}

export class HeatDirector {
  readonly heat: HeatSystem;
  readonly police: PoliceSystem;
  readonly health: PlayerHealth;
  readonly wallet: Wallet;
  readonly weapons: WeaponSystem;
  private readonly siren: SirenVoice;
  private playerFired = false;
  private copHitCooldown = 0;
  private readonly targets: HitTarget[] = [];
  private readonly losBall: RAPIER.Ball;
  private readonly sprayShop: Landmark | null;
  private readonly gunKiosk: Landmark | null;
  /** Death/arrest during another effect queues instead of dropping. */
  private pendingRespawn: { label: string; at: { x: number; z: number } } | null = null;
  /** The click that grabs pointer lock must not also punch. */
  consumeAttackSuppression: (() => boolean) | null = null;
  /** Fired when the player takes damage (screen vignette pulse). */
  onPlayerDamaged: (() => void) | null = null;
  private readonly policeCtx = {
    stars: 0,
    playerX: 0,
    playerZ: 0,
    playerVx: 0,
    playerVz: 0,
    playerInCar: false,
    playerCarSpeed: 0,
    playerFired: false,
  };

  constructor(private readonly deps: HeatDeps) {
    this.heat = new HeatSystem(deps.bus);
    const policeSpec = deps.catalog['police'];
    if (!policeSpec) throw new Error('content/cars.json: missing required "police" archetype');
    this.police = new PoliceSystem(deps.scene, deps.world, deps.lanes, policeSpec, deps.rng.derive('police'), deps.bus);
    this.health = new PlayerHealth(deps.bus);
    this.wallet = new Wallet(deps.bus);
    this.weapons = new WeaponSystem(deps.scene);
    this.siren = new SirenVoice(deps.mixer);
    this.losBall = new RAPIER.Ball(0.2);
    this.sprayShop = deps.landmarks.find((l) => l.kind === 'spray_shop') ?? null;
    this.gunKiosk = deps.landmarks.find((l) => l.kind === 'gun_kiosk') ?? null;

    this.police.onDamagePlayer = (amount) => {
      this.health.damage(amount);
      this.onPlayerDamaged?.();
    };
    this.weapons.canHit = (from, target) =>
      this.losClear(from.x, from.z, target.x, target.z);
    deps.peds.onPlayerBump = (x, z) => {
      this.heat.report('bump_ped', { x, y: config.world.plateY, z }, this.witnessedAt(x, z));
    };
    deps.bus.on('PLAYER_BUSTED', () => this.bustedFlow());
    deps.bus.on('PLAYER_WASTED', () => this.wastedFlow());
    deps.bus.on('HEAT_CHANGED', (e) => {
      if (e.stars === 0) {
        this.police.despawnAll();
        this.playerFired = false;
      }
    });

    const heatParam = resolveHeatParam(window.location.search);
    if (heatParam !== null && heatParam > 0) this.heat.setStars(heatParam);
  }

  /**
   * Any conscious ped (excluding the victim) or any sighted cop within
   * range with clear line of sight. Brain state is authoritative — the
   * pose lags a step and would let victims witness their own KO.
   */
  private witnessedAt(x: number, z: number, excludeRef?: unknown): boolean {
    const range = config.heat.witnessRange;
    for (const ped of this.deps.peds.peds) {
      if (ped === excludeRef) continue;
      if (ped.brain.state === 'hurt') continue;
      if (Math.hypot(ped.brain.x - x, ped.brain.z - z) <= range && this.losClear(x, z, ped.brain.x, ped.brain.z)) {
        return true;
      }
    }
    return this.copSeesPoint(x, z);
  }

  private losClear(x0: number, z0: number, x1: number, z1: number): boolean {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const toi = castSphere(
      this.deps.world,
      this.losBall,
      { x: x0, y: config.world.plateY + 1.4, z: z0 },
      { x: dx / len, y: 0, z: dz / len },
      len,
      CAST_HIT_STATIC_ONLY,
    );
    return toi === null || toi >= len - 0.5;
  }

  /** Interactions that outrank car enter/exit on the E key. Runs first. */
  handlePriorityInteractions(input: Input): void {
    const d = this.deps;
    const p = d.player.currPos;

    // Spray shop (driving, slow, close): specs/04.
    const car = d.driving.drivingCar;
    if (car && this.sprayShop) {
      const dist = Math.hypot(car.currPos.x - this.sprayShop.x, car.currPos.z - this.sprayShop.z);
      if (dist < config.sprayShop.triggerRadius && Math.abs(car.speed) < 2) {
        if (this.heat.stars > config.sprayShop.maxStars) {
          d.prompt.show('Too hot — they will not touch this car');
        } else {
          d.prompt.show(`E — repaint ($${config.sprayShop.cost})`);
          // Never charge if the curtain cannot run (screenFx busy).
          if (
            !d.screenFx.active &&
            input.consumePressed('interact') &&
            this.wallet.spend(config.sprayShop.cost)
          ) {
            const idx = d.cars.indexOf(car);
            const visual = idx >= 0 ? d.carVisuals[idx] : undefined;
            d.screenFx.curtain(config.sprayShop.curtainSeconds, () => {
              if (visual) {
                visual.bodyMaterial.color.set(
                  this.deps.rng.pick(car.spec.palette.length > 1 ? car.spec.palette : ['#7a3b8f']),
                );
              }
              this.heat.clear();
            });
          }
        }
        return;
      }
    }

    // Gun kiosk (on foot): pistol + ammo (specs/05).
    if (!car && this.gunKiosk) {
      const dist = Math.hypot(p.x - this.gunKiosk.x, p.z - this.gunKiosk.z);
      if (dist < 5) {
        const price = this.weapons.pistolOwned ? 60 : 150;
        d.prompt.show(
          this.weapons.pistolOwned ? `E — ammo x${config.playerCombat.startingAmmo} ($${price})` : `E — pistol + ammo ($${price})`,
        );
        if (input.consumePressed('interact') && this.wallet.spend(price)) {
          this.weapons.buyPistolAndAmmo();
        }
      }
    }
  }

  /** Carjack an ambient car when E finds no real car (called by the game). */
  tryCarjack(input: Input): boolean {
    const d = this.deps;
    if (d.driving.isDriving || !input.pressed('interact')) return false;
    const p = d.player.currPos;
    for (const real of d.cars) {
      if (Math.hypot(real.currPos.x - p.x, real.currPos.z - p.z) <= config.vehicle.enterRadius + real.spec.body.width / 2) {
        return false; // DrivingSystem takes it
      }
    }
    const taken = d.traffic.takeCarNear(p.x, p.z, config.vehicle.enterRadius, d.batches);
    if (!taken) return false;
    const { car, visual } = spawnCar(
      d.scene,
      d.world,
      taken.spec,
      { x: taken.x, y: config.world.plateY + taken.spec.body.height / 2 + 0.4, z: taken.z },
      taken.yaw,
      taken.color,
    );
    d.cars.push(car);
    d.carVisuals.push(visual);
    // The pulled driver IS the witness (specs/03: occupied carjack always
    // emits the crime).
    this.heat.report('carjack', { x: taken.x, y: config.world.plateY, z: taken.z }, true);
    input.consumePressed('interact');
    d.driving.enterCar(d.player, car);
    return true;
  }

  /** Parked theft (specs/03): free UNLESS a cop sees you. */
  reportParkedTheft(x: number, z: number): void {
    const seen = this.copSeesPoint(x, z);
    this.heat.report('carjack', { x, y: config.world.plateY, z }, seen);
  }

  private copSeesPoint(x: number, z: number): boolean {
    const range = config.heat.witnessRange;
    for (const c of this.police.cruisers) {
      if (
        Math.hypot(c.car.currPos.x - x, c.car.currPos.z - z) <= range &&
        this.losClear(c.car.currPos.x, c.car.currPos.z, x, z)
      ) {
        return true;
      }
    }
    for (const c of this.police.footCops) {
      if (Math.hypot(c.x - x, c.z - z) <= range && this.losClear(c.x, c.z, x, z)) return true;
    }
    return false;
  }

  private drownTimer = 0;

  update(dt: number, input: Input, onFoot: boolean): void {
    const d = this.deps;
    const p = d.player.currPos;
    this.copHitCooldown -= dt;
    this.weapons.update(dt);

    // Into the sea (on foot or in a sinking car): the sea floor is not a
    // place to be stranded — drown out to the nearest hospital.
    if (p.y < config.playerCombat.drownY) {
      this.drownTimer += dt;
      if (this.drownTimer >= config.playerCombat.drownSeconds && !d.screenFx.active) {
        this.drownTimer = 0;
        this.health.damage(config.playerCombat.hp * 2);
      }
    } else {
      this.drownTimer = 0;
    }

    // Run a queued busted/wasted flow once the screen frees up.
    if (this.pendingRespawn && !d.screenFx.active) {
      const pending = this.pendingRespawn;
      this.pendingRespawn = null;
      this.respawnFlow(pending.label, pending.at);
    }

    // A gunshot latch with no heat episode attached must not linger.
    if (this.heat.stars === 0) this.playerFired = false;

    // Aim + attack (on foot).
    this.weapons.aiming = onFoot && input.mouseButton(MOUSE_AIM);
    d.camRig.aiming = this.weapons.aiming;
    d.player.aiming = this.weapons.aiming;
    if (onFoot && input.mouseButtonPressed(MOUSE_ATTACK) && !d.screenFx.active) {
      // The click that grabbed pointer lock is not an attack.
      if (!this.consumeAttackSuppression?.()) this.resolveAttack();
    }

    // Fall damage.
    if (d.player.landingImpact > 0) {
      this.health.fallImpact(d.player.landingImpact);
      d.player.landingImpact = 0;
    }

    // Car-on-cruiser contact scores hit_cop ONLY when the player is the
    // aggressor (closing on the cruiser) — being rammed is not a crime.
    const car = d.driving.drivingCar;
    if (car && this.copHitCooldown <= 0) {
      const pv = car.body.linvel();
      for (const cruiser of this.police.cruisers) {
        const dx = cruiser.car.currPos.x - car.currPos.x;
        const dz = cruiser.car.currPos.z - car.currPos.z;
        const dist = Math.hypot(dx, dz) || 1;
        const range = (cruiser.car.spec.body.length + car.spec.body.length) / 2 + 0.3;
        const closing = (pv.x * dx + pv.z * dz) / dist; // + when driving at it
        if (dist < range && closing > 5) {
          this.copHitCooldown = 2;
          this.heat.report('hit_cop', { x: car.currPos.x, y: car.currPos.y, z: car.currPos.z }, true);
          break;
        }
      }
    }

    // Police + heat decay (reused context object — no per-step allocation).
    const vel = car ? car.body.linvel() : ZERO_VEL;
    this.policeCtx.stars = this.heat.stars;
    this.policeCtx.playerX = p.x;
    this.policeCtx.playerZ = p.z;
    this.policeCtx.playerVx = vel.x;
    this.policeCtx.playerVz = vel.z;
    this.policeCtx.playerInCar = car !== null;
    this.policeCtx.playerCarSpeed = car?.speed ?? 0;
    this.policeCtx.playerFired = this.playerFired;
    this.police.update(dt, this.policeCtx, car);
    this.heat.update(dt, this.police.seesPlayer(p.x, p.z));

    // Siren follows the nearest cruiser.
    let nearest = Infinity;
    let radial = 0;
    for (const cruiser of this.police.cruisers) {
      const dx = p.x - cruiser.car.currPos.x;
      const dz = p.z - cruiser.car.currPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (dist < nearest) {
        nearest = dist;
        const v = cruiser.car.body.linvel();
        radial = (v.x * dx + v.z * dz) / dist;
      }
    }
    this.siren.update(dt, this.heat.stars > 0 && this.police.cruisers.length > 0, nearest, radial);
  }

  private resolveAttack(): void {
    const d = this.deps;
    const p = d.player.currPos;
    this.targets.length = 0;
    for (const ped of d.peds.peds) {
      if (ped.pose.state === 'hurt') continue;
      this.targets.push({ x: ped.brain.x, y: config.world.plateY + 1.1, z: ped.brain.z, radius: 0.5, kind: 'ped', ref: ped });
    }
    for (const cop of this.police.footCops) {
      this.targets.push({ x: cop.x, y: config.world.plateY + 1.1, z: cop.z, radius: 0.5, kind: 'cop', ref: cop });
    }

    // Punch facing follows the CAMERA view, not the last walk direction.
    const viewYaw = d.camRig.yaw + Math.PI;
    const result = this.weapons.attack(d.camera, p, viewYaw, this.targets);
    if (result.type === 'none') return;

    if (result.type === 'shot') {
      this.playerFired = true;
      d.bus.emit('SHOT_FIRED', { pos: { x: p.x, y: p.y, z: p.z } });
      this.heat.report('gunshot', { x: p.x, y: p.y, z: p.z }, this.witnessedAt(p.x, p.z));
    }
    const target = result.target;
    if (!target) return;
    if (target.kind === 'ped') {
      const outcome = d.peds.damagePed(target.ref as never, result.damage, p.x, p.z);
      const witnessed = this.witnessedAt(target.x, target.z, target.ref);
      if (outcome === 'ko') {
        d.bus.emit('PED_HURT', { id: 0, pos: { x: target.x, y: target.y, z: target.z } });
        this.heat.report('ko_ped', { x: target.x, y: target.y, z: target.z }, witnessed);
      } else if (result.type === 'punch') {
        // Assault short of a KO still draws heat (see DECISIONS: the spec's
        // own numbers make a lone KO unable to reach the 1-star verify).
        this.heat.report('bump_ped', { x: target.x, y: target.y, z: target.z }, witnessed);
      }
    } else if (target.kind === 'cop') {
      const outcome = this.police.damageFootCop(target.ref as never, result.damage);
      this.heat.report(outcome === 'down' ? 'cop_down' : 'hit_cop', { x: target.x, y: target.y, z: target.z }, true);
    }
  }

  private bustedFlow(): void {
    this.respawnFlow('BUSTED', respawnPoint(this.deps.landmarks));
  }

  private wastedFlow(): void {
    this.respawnFlow('WASTED', this.nearestHospital());
  }

  /** Nearest hospital, or the plaza if the landmark set is odd. */
  private nearestHospital(): { x: number; z: number } {
    const p = this.deps.player.currPos;
    const hospitals = hospitalPoints(this.deps.landmarks);
    let best = hospitals[0] ?? respawnPoint(this.deps.landmarks);
    let bestD = Infinity;
    for (const h of hospitals) {
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    }
    return best;
  }

  private respawnFlow(label: string, at: { x: number; z: number }): void {
    const d = this.deps;
    if (d.screenFx.active) {
      // Queue rather than drop: a wasted during the spray curtain must
      // still respawn (the dead latch never re-fires).
      this.pendingRespawn = { label, at };
      return;
    }
    d.screenFx.wipe(
      label,
      () => {
        d.driving.abandonCar(d.player);
        d.player.teleport(at.x, config.world.plateY + 1.2, at.z);
        this.wallet.applyPenalty();
        this.heat.clear();
        this.police.despawnAll();
        this.health.revive();
        d.camRig.reset();
      },
      () => this.police.rearm(),
    );
  }
}

const ZERO_VEL = { x: 0, y: 0, z: 0 };
