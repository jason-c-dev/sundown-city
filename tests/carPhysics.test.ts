import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import carsJson from '../content/cars.json';
import { CarPhysics, type CarControls } from '../src/vehicles/carPhysics';
import { validateCarCatalog, type CarSpec } from '../src/vehicles/carSpec';
import { GROUP_ALL, GROUP_STATIC, interactionGroups } from '../src/core/physicsGroups';
import { config } from '../src/config';

/**
 * M2 feel targets (specs/03), locked against a real headless Rapier world:
 * sedan 0->20 in ~4 s, top ~30 m/s, handbrake at 15 m/s slides ~90 deg,
 * no suspension jitter at rest.
 */
const DT = 1 / 60;
const catalog = validateCarCatalog(carsJson as unknown);
const sedan = catalog['sedan'] as CarSpec;

let world: RAPIER.World;

const idle = (): CarControls => ({
  throttle: false,
  brake: false,
  steerLeft: false,
  steerRight: false,
  handbrake: false,
});

function makeWorld(): RAPIER.World {
  const w = new RAPIER.World({ x: 0, y: config.physics.gravityY, z: 0 });
  w.timestep = DT;
  const g = w.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  w.createCollider(
    RAPIER.ColliderDesc.cuboid(500, 0.5, 500)
      .setTranslation(0, -0.5, 0)
      .setCollisionGroups(interactionGroups(GROUP_STATIC, GROUP_ALL)),
    g,
  );
  return w;
}

function settle(car: CarPhysics, frames = 240): void {
  const c = idle();
  for (let i = 0; i < frames; i++) {
    car.update(DT, c);
    world.step();
  }
}

function drive(car: CarPhysics, controls: Partial<CarControls>, frames: number): void {
  const c = { ...idle(), ...controls };
  for (let i = 0; i < frames; i++) {
    car.update(DT, c);
    world.step();
  }
}

beforeAll(async () => {
  await RAPIER.init();
});

beforeEach(() => {
  world = makeWorld();
});

describe('sedan feel targets', () => {
  it('sits still with no suspension jitter at rest', () => {
    const car = new CarPhysics(world, sedan, { x: 0, y: 1, z: 0 }, 0);
    settle(car);
    let minY = Infinity;
    let maxY = -Infinity;
    const c = idle();
    for (let i = 0; i < 120; i++) {
      car.update(DT, c);
      world.step();
      minY = Math.min(minY, car.currPos.y);
      maxY = Math.max(maxY, car.currPos.y);
    }
    expect(maxY - minY).toBeLessThan(0.005);
  });

  it('accelerates 0->20 m/s in roughly 4 seconds', () => {
    const car = new CarPhysics(world, sedan, { x: 0, y: 1, z: 0 }, 0);
    settle(car);
    let t20: number | null = null;
    const c = { ...idle(), throttle: true };
    for (let i = 0; i < 60 * 10; i++) {
      car.update(DT, c);
      world.step();
      if (t20 === null && car.speed >= 20) {
        t20 = i / 60;
        break;
      }
    }
    expect(t20).not.toBeNull();
    expect(t20!).toBeGreaterThan(2.5);
    expect(t20!).toBeLessThan(5.5);
  });

  it('tops out around 30 m/s', () => {
    const car = new CarPhysics(world, sedan, { x: 0, y: 1, z: 0 }, 0);
    settle(car);
    let top = 0;
    const c = { ...idle(), throttle: true };
    for (let i = 0; i < 60 * 20; i++) {
      car.update(DT, c);
      world.step();
      top = Math.max(top, car.speed);
    }
    expect(top).toBeGreaterThan(26);
    expect(top).toBeLessThan(33);
  });

  it('drives forward along its heading (hood = -Z at yaw 0... heading convention)', () => {
    const car = new CarPhysics(world, sedan, { x: 0, y: 1, z: 0 }, 0);
    settle(car);
    const z0 = car.currPos.z;
    drive(car, { throttle: true }, 120);
    // Heading yaw 0 spawn: hood points... verify it moved AWAY along one axis
    // consistently and speed is positive (forward).
    expect(car.speed).toBeGreaterThan(5);
    expect(Math.abs(car.currPos.z - z0)).toBeGreaterThan(10);
  });

  it('handbrake at ~15 m/s yields a controllable ~90 degree slide', () => {
    const run = (handbrake: boolean): { yawDeg: number; upright: number; endSpeed: number } => {
      world = makeWorld();
      const car = new CarPhysics(world, sedan, { x: 0, y: 1, z: 0 }, 0);
      settle(car);
      while (car.speed < 15) drive(car, { throttle: true }, 1);
      const yaw0 = car.headingYaw;
      drive(car, { steerLeft: true, handbrake }, 72);
      let d = ((car.headingYaw - yaw0) * 180) / Math.PI;
      while (d > 180) d -= 360;
      while (d < -180) d += 360;
      return { yawDeg: d, upright: car.uprightness, endSpeed: car.speed };
    };
    const withHb = run(true);
    const without = run(false);
    // The slide rotates further than grip steering, sheds speed, stays upright.
    expect(Math.abs(withHb.yawDeg)).toBeGreaterThan(60);
    expect(Math.abs(withHb.yawDeg)).toBeGreaterThan(Math.abs(without.yawDeg) + 5);
    expect(withHb.endSpeed).toBeLessThan(without.endSpeed);
    expect(withHb.upright).toBeGreaterThan(0.85);
  });

  it('steering left turns left (+yaw) and recovers straight', () => {
    const car = new CarPhysics(world, sedan, { x: 0, y: 1, z: 0 }, 0);
    settle(car);
    while (car.speed < 8) drive(car, { throttle: true }, 1);
    const yaw0 = car.headingYaw;
    drive(car, { throttle: true, steerLeft: true }, 45);
    let d = car.headingYaw - yaw0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    expect(d).toBeGreaterThan(0.15);
  });

  it('brakes to a stop, then reverses', () => {
    const car = new CarPhysics(world, sedan, { x: 0, y: 1, z: 0 }, 0);
    settle(car);
    while (car.speed < 15) drive(car, { throttle: true }, 1);
    drive(car, { brake: true }, 240);
    expect(car.speed).toBeLessThan(-1); // rolled to a stop and backed up
  });

  it('flipUpright restores an upside-down car', () => {
    const car = new CarPhysics(world, sedan, { x: 0, y: 3, z: 0 }, 0.7);
    // Flip it onto its roof.
    car.body.setRotation({ x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2, w: 0 }, true);
    settle(car, 120);
    expect(car.uprightness).toBeLessThan(-0.5);
    const yawBefore = car.headingYaw;
    car.flipUpright();
    settle(car, 120);
    expect(car.uprightness).toBeGreaterThan(0.9);
    let d = car.headingYaw - yawBefore;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    expect(Math.abs(d)).toBeLessThan(0.6);
  });
});
