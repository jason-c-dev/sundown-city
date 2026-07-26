import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { CAST_HIT_SOLID } from '../core/physicsGroups';
import { castSphere } from '../core/physicsQueries';
import type { EventBus } from '../core/events';
import type { Input } from '../core/input';
import type { CarPhysics, CarControls } from '../vehicles/carPhysics';
import type { PlayerController } from './controller';

/** Structural prompt interface so headless tests can stub the DOM one. */
export interface PromptLike {
  show(text: string): void;
  hide(): void;
}

/**
 * Player <-> car handoff (specs/03): proximity enter with E, exit with side
 * clearance check (against anything solid, not just the static world),
 * moving-exit tumble, flip recovery. Owns the interaction prompt while cars
 * are the only interactable (M2).
 */
export class DrivingSystem {
  drivingCar: CarPhysics | null = null;

  private flipArm = 0;
  private flipHold = 0;
  private blockedTimer = 0;
  private readonly controls: CarControls = {
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
    handbrake: false,
  };
  private readonly clearanceBall: RAPIER.Ball;

  constructor(
    private readonly world: RAPIER.World,
    private readonly bus: EventBus,
  ) {
    this.clearanceBall = new RAPIER.Ball(config.player.capsuleRadius);
  }

  get isDriving(): boolean {
    return this.drivingCar !== null;
  }

  update(
    dt: number,
    input: Input,
    player: PlayerController,
    cars: readonly CarPhysics[],
    prompt: PromptLike,
  ): void {
    if (this.blockedTimer > 0) this.blockedTimer -= dt;

    if (this.drivingCar === null) {
      this.updateOnFoot(input, player, cars, prompt);
      return;
    }

    const car = this.drivingCar;
    this.controls.throttle = input.down('moveForward');
    this.controls.brake = input.down('moveBack');
    this.controls.steerLeft = input.down('moveLeft');
    this.controls.steerRight = input.down('moveRight');
    this.controls.handbrake = input.down('jump');
    car.update(dt, this.controls);
    player.syncTo(car.currPos);

    // Flip recovery (specs/03): upside-down and near-stationary for 2 s.
    if (car.uprightness < -0.5 && Math.abs(car.speed) < 1) {
      this.flipArm += dt;
      if (this.flipArm >= config.vehicle.flipArmSeconds) {
        prompt.show('Hold E — flip the car');
        if (input.down('interact')) {
          this.flipHold += dt;
          if (this.flipHold >= config.vehicle.flipHoldSeconds) {
            car.flipUpright();
            this.flipArm = 0;
            this.flipHold = 0;
            prompt.hide();
          }
        } else {
          this.flipHold = 0;
        }
        return; // exit is not offered while the flip prompt is live
      }
    } else {
      this.flipArm = 0;
      this.flipHold = 0;
    }

    if (this.blockedTimer > 0) prompt.show('No room to exit');
    else prompt.hide();

    if (input.pressed('interact')) this.tryExit(player, car, prompt);
  }

  private updateOnFoot(
    input: Input,
    player: PlayerController,
    cars: readonly CarPhysics[],
    prompt: PromptLike,
  ): void {
    let best: CarPhysics | null = null;
    let bestD = Infinity;
    for (const car of cars) {
      const dx = car.currPos.x - player.currPos.x;
      const dz = car.currPos.z - player.currPos.z;
      const d = Math.hypot(dx, dz);
      if (d < bestD) {
        bestD = d;
        best = car;
      }
    }
    if (best && bestD <= config.vehicle.enterRadius + best.spec.body.width / 2) {
      prompt.show('E — enter the car');
      if (input.pressed('interact')) this.enter(player, best);
    } else {
      prompt.hide();
    }
  }

  /** Busted/wasted while driving: drop the car without an exit check. */
  abandonCar(player: PlayerController): void {
    if (!this.drivingCar) return;
    const id = this.drivingCar.id;
    this.drivingCar = null;
    this.flipArm = 0;
    this.flipHold = 0;
    player.setGhost(false);
    this.bus.emit('PLAYER_EXITED_CAR', { carId: id });
  }

  /** External systems (carjack) hand a car straight to the player. */
  enterCar(player: PlayerController, car: CarPhysics): void {
    this.enter(player, car);
  }

  private enter(player: PlayerController, car: CarPhysics): void {
    this.drivingCar = car;
    this.flipArm = 0;
    this.flipHold = 0;
    this.blockedTimer = 0;
    player.setGhost(true);
    player.syncTo(car.currPos);
    this.bus.emit('PLAYER_ENTERED_CAR', { carId: car.id });
  }

  private tryExit(player: PlayerController, car: CarPhysics, prompt: PromptLike): void {
    const yaw = car.headingYaw;
    const hoodX = Math.sin(yaw);
    const hoodZ = Math.cos(yaw);
    // Right of the hood (y-up, facing hood): (-hoodZ, 0, hoodX).
    const rightX = -hoodZ;
    const rightZ = hoodX;
    const exitDist = car.spec.doorOffsetRight + config.vehicle.exitClearance;

    // Doors first, then squeeze out front or back — being sealed inside a
    // parked car with a wall on one side and traffic on the other is not a
    // fail state the player can solve.
    const exits: [number, number][] = [
      [rightX, rightZ],
      [-rightX, -rightZ],
      [hoodX, hoodZ],
      [-hoodX, -hoodZ],
    ];
    for (const [dirX, dirZ] of exits) {
      // Anything solid blocks a door: walls, other cars, peds.
      // Front/back exits clear the bumper, not just the door.
      const alongHood = Math.abs(dirX * hoodX + dirZ * hoodZ) > 0.5;
      const dist = alongHood ? car.spec.body.length / 2 + config.vehicle.exitClearance : exitDist;
      const toi = castSphere(
        this.world,
        this.clearanceBall,
        car.currPos,
        { x: dirX, y: 0, z: dirZ },
        dist,
        CAST_HIT_SOLID,
        car.body,
      );
      if (toi !== null && toi < dist) continue; // this side is blocked

      const speed = Math.abs(car.speed);
      player.teleport(
        car.currPos.x + dirX * dist,
        car.currPos.y + config.vehicle.exitDropHeight,
        car.currPos.z + dirZ * dist,
      );
      player.setGhost(false);
      // Face the way the car points, like you stepped out of it.
      player.currYaw = yaw;
      player.prevYaw = yaw;

      if (speed > config.vehicle.tumbleExitSpeed) {
        const vel = car.body.linvel();
        const inherit = config.vehicle.tumbleVelInherit;
        player.launchTumble(
          { x: vel.x * inherit, y: 0, z: vel.z * inherit },
          config.vehicle.tumbleLockout,
        );
      }

      this.drivingCar = null;
      this.flipArm = 0;
      this.flipHold = 0;
      this.bus.emit('PLAYER_EXITED_CAR', { carId: car.id });
      prompt.hide();
      return;
    }

    // Every side blocked (boxed in by traffic, walls, or a pile-up): show
    // the feedback, but never trap the player — after a moment, climb out
    // over the roof rather than soft-locking the run.
    if (this.blockedTimer <= 0) {
      this.blockedTimer = config.vehicle.blockedPromptSeconds;
      return;
    }
    player.teleport(car.currPos.x, car.currPos.y + config.vehicle.roofExitHeight, car.currPos.z);
    player.setGhost(false);
    player.currYaw = yaw;
    player.prevYaw = yaw;
    this.drivingCar = null;
    this.flipArm = 0;
    this.flipHold = 0;
    this.blockedTimer = 0;
    this.bus.emit('PLAYER_EXITED_CAR', { carId: car.id });
    prompt.hide();
  }
}
