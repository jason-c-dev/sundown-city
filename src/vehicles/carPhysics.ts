import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_VEHICLE, CAST_HIT_STATIC_ONLY, interactionGroups } from '../core/physicsGroups';
import { engineForceAt, wheelLayout, type CarSpec } from './carSpec';

const DEG = Math.PI / 180;

export interface CarControls {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  handbrake: boolean;
}

/**
 * Shared no-input controls. Every car must be stepped EVERY fixed update
 * (driven or not) — an unstepped vehicle controller has no wheels, so the
 * chassis box sinks into the ground and entering it detonates the suspension.
 */
export const IDLE_CONTROLS: Readonly<CarControls> = {
  throttle: false,
  brake: false,
  steerLeft: false,
  steerRight: false,
  handbrake: false,
};

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

/**
 * Raycast-vehicle wrapper (specs/03). Render-free on purpose: headless tests
 * drive it against a real Rapier world to lock the feel targets.
 *
 * Conventions (validated empirically against rapier 0.19):
 * - Hood points along local -Z (three.js style). With indexForwardAxis = 2,
 *   positive engine force pushes -Z and currentVehicleSpeed() reads negative
 *   going forward, so `speed` negates it.
 * - Positive steering turns LEFT. Handbrake cuts REAR side-friction stiffness
 *   (Rapier's lateral-grip knob; frictionSlip alone does not slide).
 * Wheels: 0 FL, 1 FR, 2 RL, 3 RR (front = -Z).
 */
let nextCarId = 1;

export class CarPhysics {
  readonly id = nextCarId++;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly spec: CarSpec;
  private readonly vehicle: RAPIER.DynamicRayCastVehicleController;

  readonly prevPos: Vec3 = { x: 0, y: 0, z: 0 };
  readonly currPos: Vec3 = { x: 0, y: 0, z: 0 };
  readonly prevRot: Quat = { x: 0, y: 0, z: 0, w: 1 };
  readonly currRot: Quat = { x: 0, y: 0, z: 0, w: 1 };

  /** Per-wheel visual state, refreshed each update. */
  readonly wheelSpin: number[] = [0, 0, 0, 0];
  readonly wheelTravel: number[] = [0, 0, 0, 0];
  readonly wheelSteerAngle: number[] = [0, 0, 0, 0];

  private steer = 0;

  constructor(world: RAPIER.World, spec: CarSpec, spawn: Vec3, hoodYaw: number) {
    this.spec = spec;

    // Hood is local -Z, so pointing it at `hoodYaw` needs body yaw + PI.
    const bodyYaw = hoodYaw + Math.PI;
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setRotation({ x: 0, y: Math.sin(bodyYaw / 2), z: 0, w: Math.cos(bodyYaw / 2) })
        .setCanSleep(false),
    );
    const b = spec.body;
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(b.width / 2, b.height / 2, b.length / 2)
        .setMass(spec.mass)
        .setCollisionGroups(interactionGroups(GROUP_VEHICLE, GROUP_ALL)),
      this.body,
    );

    this.vehicle = world.createVehicleController(this.body);
    this.vehicle.indexUpAxis = 1;
    // Upstream naming wart: the forward-axis setter is a property called
    // `setIndexForwardAxis` (rapier3d-compat 0.19).
    this.vehicle.setIndexForwardAxis = 2;

    const { wheelX, axleZ, attachY } = wheelLayout(spec);
    const positions: Vec3[] = [
      { x: -wheelX, y: attachY, z: -axleZ }, // FL (front = -Z)
      { x: wheelX, y: attachY, z: -axleZ }, // FR
      { x: -wheelX, y: attachY, z: axleZ }, // RL
      { x: wheelX, y: attachY, z: axleZ }, // RR
    ];
    for (const pos of positions) {
      this.vehicle.addWheel(
        pos,
        { x: 0, y: -1, z: 0 },
        { x: 1, y: 0, z: 0 },
        spec.suspensionRestLength,
        spec.wheel.radius,
      );
    }
    const perWheelStatic = (spec.mass * Math.abs(config.physics.gravityY)) / 4;
    for (let i = 0; i < 4; i++) {
      this.vehicle.setWheelSuspensionStiffness(i, spec.suspensionStiffness);
      this.vehicle.setWheelSuspensionCompression(i, spec.suspensionCompression);
      this.vehicle.setWheelSuspensionRelaxation(i, spec.suspensionRelaxation);
      this.vehicle.setWheelFrictionSlip(i, spec.frictionSlip);
      this.vehicle.setWheelMaxSuspensionForce(
        i,
        perWheelStatic * config.vehicle.suspensionForceHeadroom,
      );
    }

    this.currPos.x = spawn.x;
    this.currPos.y = spawn.y;
    this.currPos.z = spawn.z;
    Object.assign(this.prevPos, this.currPos);
    const rot = this.body.rotation();
    Object.assign(this.currRot, rot);
    Object.assign(this.prevRot, rot);
  }

  /** Car HP (specs/03); mission fail conditions read `destroyed`. */
  hp = 100;

  get destroyed(): boolean {
    return this.hp <= 0;
  }

  /** Signed forward speed in m/s (+ = the way the hood points). */
  get speed(): number {
    return -this.vehicle.currentVehicleSpeed();
  }

  /** Chassis up-vector Y: below ~-0.5 the car is on its roof. */
  get uprightness(): number {
    const r = this.body.rotation();
    // Rotate (0,1,0) by the quaternion; y component only.
    return 1 - 2 * (r.x * r.x + r.z * r.z);
  }

  update(dt: number, c: CarControls): void {
    const v = config.vehicle;
    const spec = this.spec;
    const speed = this.speed;

    // Speed-attenuated steering lock, slewed toward the input.
    const speedT = Math.min(1, Math.abs(speed) / spec.topSpeed);
    const lock = (spec.maxSteerDeg + (spec.steerAtTopSpeedDeg - spec.maxSteerDeg) * speedT) * DEG;
    const steerTarget = ((c.steerLeft ? 1 : 0) - (c.steerRight ? 1 : 0)) * lock;
    const maxDelta = v.steerRateRadPerSec * dt;
    const diff = steerTarget - this.steer;
    this.steer += Math.abs(diff) <= maxDelta ? diff : Math.sign(diff) * maxDelta;
    this.vehicle.setWheelSteering(0, this.steer);
    this.vehicle.setWheelSteering(1, this.steer);

    // Drive (RWD), brake, reverse. Positive engine force = forward (-Z).
    let engine = 0;
    let brake = 0;
    if (c.throttle) {
      engine = engineForceAt(spec.engineForceCurve, Math.max(0, speed));
    } else if (c.brake) {
      if (speed > v.reverseBelowSpeed) brake = spec.brakeForce;
      else if (speed > -v.reverseTopSpeed) engine = -spec.reverseForce;
    }
    const rearBrake = c.handbrake ? brake + v.handbrakeBrakeForce : brake;
    // Handbrake slides the rear via side-friction stiffness (lateral grip).
    const rearSide = c.handbrake ? spec.handbrakeRearFrictionMul : 1;
    this.vehicle.setWheelSideFrictionStiffness(2, rearSide);
    this.vehicle.setWheelSideFrictionStiffness(3, rearSide);
    this.vehicle.setWheelEngineForce(2, engine / 2);
    this.vehicle.setWheelEngineForce(3, engine / 2);
    this.vehicle.setWheelBrake(0, brake);
    this.vehicle.setWheelBrake(1, brake);
    this.vehicle.setWheelBrake(2, rearBrake);
    this.vehicle.setWheelBrake(3, rearBrake);

    // Wheel raycasts only ride the static world.
    this.vehicle.updateVehicle(dt, undefined, CAST_HIT_STATIC_ONLY);

    Object.assign(this.prevPos, this.currPos);
    Object.assign(this.prevRot, this.currRot);
    const t = this.body.translation();
    const r = this.body.rotation();
    this.currPos.x = t.x;
    this.currPos.y = t.y;
    this.currPos.z = t.z;
    Object.assign(this.currRot, r);

    for (let i = 0; i < 4; i++) {
      this.wheelSpin[i] = this.vehicle.wheelRotation(i) ?? 0;
      this.wheelTravel[i] = this.vehicle.wheelSuspensionLength(i) ?? spec.suspensionRestLength;
      this.wheelSteerAngle[i] = this.vehicle.wheelSteering(i) ?? 0;
    }
  }

  /** Instantly right the car (flip recovery), keeping yaw heading. */
  flipUpright(): void {
    const r = this.body.rotation();
    // Extract yaw from the quaternion (heading of the local +Z axis).
    const fwdX = 2 * (r.x * r.z + r.w * r.y);
    const fwdZ = 1 - 2 * (r.x * r.x + r.y * r.y);
    const yaw = Math.atan2(fwdX, fwdZ);
    const t = this.body.translation();
    this.body.setTranslation({ x: t.x, y: t.y + config.vehicle.flipLift, z: t.z }, true);
    this.body.setRotation(
      { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
      true,
    );
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Heading yaw of the hood (-Z local) in atan2(x, z) space. */
  get headingYaw(): number {
    const r = this.body.rotation();
    return Math.atan2(-2 * (r.x * r.z + r.w * r.y), -(1 - 2 * (r.x * r.x + r.y * r.y)));
  }
}
