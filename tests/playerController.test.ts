import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { Input } from '../src/core/input';
import { PlayerController } from '../src/player/controller';
import { config } from '../src/config';

/**
 * Controller behavior against a real (headless) Rapier world: the physics
 * WASM is deterministic in node, so these lock in movement semantics.
 */
const DT = 1 / 60;

const key = (code: string, repeat = false): { code: string; repeat: boolean; preventDefault(): void } => ({
  code,
  repeat,
  preventDefault() {},
});

let world: RAPIER.World;

function makeWorld(): RAPIER.World {
  const w = new RAPIER.World({ x: 0, y: config.physics.gravityY, z: 0 });
  w.timestep = DT;
  const ground = w.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  w.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0), ground);
  return w;
}

function step(player: PlayerController, input: Input, frames: number, cameraYaw = 0): void {
  for (let i = 0; i < frames; i++) {
    player.update(DT, input, cameraYaw);
    world.step();
    input.endStep();
  }
}

beforeAll(async () => {
  await RAPIER.init();
});

beforeEach(() => {
  world = makeWorld();
});

describe('PlayerController', () => {
  it('falls from spawn and lands grounded', () => {
    const player = new PlayerController(world, { x: 0, y: 3, z: 0 });
    const input = new Input();
    step(player, input, 120);
    expect(player.grounded).toBe(true);
    // Capsule center rests at centerToFeet (+ controller offset skin).
    expect(player.currPos.y).toBeGreaterThan(PlayerController.centerToFeet - 0.01);
    expect(player.currPos.y).toBeLessThan(PlayerController.centerToFeet + 0.1);
  });

  it('walks forward at walkSpeed, camera-relative', () => {
    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60); // settle
    input.handleKeyDown(key('KeyW'));
    const z0 = player.currPos.z;
    step(player, input, 60);
    const walked = z0 - player.currPos.z; // W = -Z at cameraYaw 0
    expect(walked).toBeGreaterThan(config.player.walkSpeed * 0.85);
    expect(walked).toBeLessThan(config.player.walkSpeed * 1.15);
  });

  it('sprints at sprintSpeed', () => {
    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    input.handleKeyDown(key('KeyW'));
    input.handleKeyDown(key('ShiftLeft'));
    const z0 = player.currPos.z;
    step(player, input, 60);
    const ran = z0 - player.currPos.z;
    expect(ran).toBeGreaterThan(config.player.sprintSpeed * 0.85);
  });

  it('camera yaw rotates the movement frame', () => {
    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    input.handleKeyDown(key('KeyW'));
    const x0 = player.currPos.x;
    // Camera turned 90 deg: forward becomes -X.
    step(player, input, 60, Math.PI / 2);
    expect(x0 - player.currPos.x).toBeGreaterThan(config.player.walkSpeed * 0.8);
  });

  it('jumps to roughly the design apex and lands again', () => {
    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    const restY = player.currPos.y;

    input.handleKeyDown(key('Space'));
    let apex = restY;
    for (let i = 0; i < 90; i++) {
      player.update(DT, input, 0);
      world.step();
      input.endStep();
      if (player.currPos.y > apex) apex = player.currPos.y;
    }
    const expectedApex = (config.player.jumpSpeed * config.player.jumpSpeed) / (2 * -config.physics.gravityY);
    expect(apex - restY).toBeGreaterThan(expectedApex * 0.75);
    expect(apex - restY).toBeLessThan(expectedApex * 1.15);
    expect(player.grounded).toBe(true); // back on the ground
  });

  it('steps up onto a low box while walking', () => {
    const boxTop = 0.35;
    const box = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, boxTop / 2, -3));
    world.createCollider(RAPIER.ColliderDesc.cuboid(1.5, boxTop / 2, 1.5), box);

    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    input.handleKeyDown(key('KeyW'));
    // 75 frames ≈ 2.75 m: mid-box (face at z=-1.5, far edge at -4.5), so we
    // sample while standing ON it — walking further would drop off the far side.
    step(player, input, 75);
    expect(player.currPos.z).toBeLessThan(-1.5);
    expect(player.currPos.z).toBeGreaterThan(-4.5);
    expect(player.currPos.y).toBeGreaterThan(boxTop + PlayerController.centerToFeet - 0.05);
  });

  it('cannot climb a slope past the limit', () => {
    // 55 deg ramp directly ahead (limit is 45).
    const tilt = (55 * Math.PI) / 180;
    const q = { x: Math.sin(tilt / 2), y: 0, z: 0, w: Math.cos(tilt / 2) };
    const ramp = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0, -4));
    world.createCollider(RAPIER.ColliderDesc.cuboid(3, 0.25, 5).setRotation(q), ramp);

    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    input.handleKeyDown(key('KeyW'));
    step(player, input, 240);
    // Blocked at the ramp foot: no meaningful altitude gained.
    expect(player.currPos.y).toBeLessThan(PlayerController.centerToFeet + 1.0);
  });

  it('air control never adds energy: standing jump with held sprint barely drifts', () => {
    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    const z0 = player.currPos.z;
    input.handleKeyDown(key('Space'));
    input.handleKeyDown(key('KeyW'));
    input.handleKeyDown(key('ShiftLeft'));
    // Measure drift only while airborne — once grounded again, sprinting is
    // legitimate ground movement.
    step(player, input, 2);
    let airFrames = 0;
    while (!player.grounded && airFrames < 90) {
      player.update(DT, input, 0);
      world.step();
      input.endStep();
      airFrames++;
    }
    expect(airFrames).toBeLessThan(60);
    // Airtime ≈ 0.67 s at the 0.8 m/s floor ≈ 0.54 m; sprint would cover ~4 m.
    expect(z0 - player.currPos.z).toBeLessThan(config.player.airSpeedFloor + 0.2);
  });

  it('momentum is preserved when keys release mid-jump', () => {
    const run = (releaseMidAir: boolean): number => {
      world = makeWorld();
      const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
      const input = new Input();
      step(player, input, 60);
      input.handleKeyDown(key('KeyW'));
      input.handleKeyDown(key('ShiftLeft'));
      step(player, input, 30); // reach sprint speed
      input.handleKeyDown(key('Space'));
      step(player, input, 2);
      if (releaseMidAir) {
        input.handleKeyUp(key('KeyW'));
        input.handleKeyUp(key('ShiftLeft'));
      }
      step(player, input, 40); // ride out the arc
      return -player.currPos.z;
    };
    const held = run(false);
    const released = run(true);
    expect(released).toBeGreaterThan(held * 0.8);
  });

  it('sprinting into a wall does not pump the walk cycle', () => {
    const wall = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 2, -2));
    world.createCollider(RAPIER.ColliderDesc.cuboid(4, 2, 0.5), wall);

    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    input.handleKeyDown(key('KeyW'));
    input.handleKeyDown(key('ShiftLeft'));
    step(player, input, 60); // pinned against the wall for most of this
    const phaseAtWall = player.walkPhase;
    step(player, input, 60); // fully pinned now
    expect(player.walkPhase - phaseAtWall).toBeLessThan(1);
    expect(player.moveIntensity).toBeLessThan(0.15);
  });

  it('hitting a ceiling kills upward velocity instead of pinning', () => {
    // Overhang 1.2 m of clearance above the 1.8 m player: blocks the jump.
    const ceiling = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 3.25, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(3, 0.25, 3), ceiling);

    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    input.handleKeyDown(key('Space'));
    // Full arc would be ~40 frames; with the ceiling cutting it short the
    // player must be back on the ground well before double that.
    let framesToLand = -1;
    for (let i = 0; i < 70; i++) {
      player.update(DT, input, 0);
      world.step();
      input.endStep();
      if (i > 5 && player.grounded) {
        framesToLand = i;
        break;
      }
    }
    expect(framesToLand).toBeGreaterThan(0);
    expect(framesToLand).toBeLessThan(60);
  });

  it('launchTumble locks control until the timer expires', () => {
    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    player.launchTumble({ x: 0, y: 0, z: -10 }, 0.5);
    input.handleKeyDown(key('KeyD')); // try to steer during the tumble
    step(player, input, 20); // 0.33 s — still locked
    const xDuringLock = player.currPos.x;
    expect(Math.abs(xDuringLock)).toBeLessThan(0.2); // input had no effect
    expect(player.currPos.z).toBeLessThan(-2); // momentum carried us
    step(player, input, 60); // lockout over, D now steers
    expect(player.currPos.x).toBeGreaterThan(xDuringLock + 0.5);
  });

  it('turns toward movement at a capped rate', () => {
    const player = new PlayerController(world, { x: 0, y: 1, z: 0 });
    const input = new Input();
    step(player, input, 60);
    expect(player.currYaw).toBe(0);
    input.handleKeyDown(key('KeyD')); // +X => yaw target PI/2
    step(player, input, 3);
    const partial = player.currYaw;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(Math.PI / 2); // capped, not instant
    step(player, input, 60);
    expect(player.currYaw).toBeCloseTo(Math.PI / 2, 1);
  });
});
