import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import carsJson from '../content/cars.json';
import { config } from '../src/config';
import { EventBus } from '../src/core/events';
import { Input } from '../src/core/input';
import { GROUP_ALL, GROUP_STATIC, interactionGroups } from '../src/core/physicsGroups';
import { PlayerController } from '../src/player/controller';
import { DrivingSystem, type PromptLike } from '../src/player/driving';
import { CarPhysics, IDLE_CONTROLS } from '../src/vehicles/carPhysics';
import { validateCarCatalog, type CarSpec } from '../src/vehicles/carSpec';

/** DrivingSystem state machine against a real world, prompt stubbed. */
const DT = 1 / 60;
const sedan = validateCarCatalog(carsJson as unknown)['sedan'] as CarSpec;

const key = (code: string): { code: string; repeat: boolean; preventDefault(): void } => ({
  code,
  repeat: false,
  preventDefault() {},
});

class FakePrompt implements PromptLike {
  current = '';
  show(text: string): void {
    this.current = text;
  }
  hide(): void {
    this.current = '';
  }
}

let world: RAPIER.World;
let bus: EventBus;
let input: Input;
let prompt: FakePrompt;
let driving: DrivingSystem;
let player: PlayerController;
let car: CarPhysics;

function addStaticBox(x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
  const b = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setCollisionGroups(
      interactionGroups(GROUP_STATIC, GROUP_ALL),
    ),
    b,
  );
}

/** Mirrors Game.fixedUpdate's ownership-snapshot orchestration. */
function step(frames: number): void {
  for (let i = 0; i < frames; i++) {
    if (!driving.isDriving) player.update(DT, input, 0);
    const stepped = driving.drivingCar;
    driving.update(DT, input, player, [car], prompt);
    if (car !== stepped) car.update(DT, IDLE_CONTROLS);
    world.step();
    input.endStep();
  }
}

beforeAll(async () => {
  await RAPIER.init();
});

beforeEach(() => {
  world = new RAPIER.World({ x: 0, y: config.physics.gravityY, z: 0 });
  world.timestep = DT;
  addStaticBox(0, -0.5, 0, 200, 1, 200);
  bus = new EventBus();
  input = new Input();
  prompt = new FakePrompt();
  driving = new DrivingSystem(world, bus);
  player = new PlayerController(world, { x: 0, y: 1, z: 0 });
  car = new CarPhysics(world, sedan, { x: 2.5, y: 1, z: 0 }, 0);
  step(120); // settle both
});

describe('DrivingSystem', () => {
  it('prompts and enters within range, emits the event', () => {
    let enteredId = -1;
    bus.on('PLAYER_ENTERED_CAR', (p) => (enteredId = p.carId));
    expect(prompt.current).toContain('enter');
    input.handleKeyDown(key('KeyE'));
    step(1);
    expect(driving.isDriving).toBe(true);
    expect(enteredId).toBe(car.id);
  });

  it('does not prompt or enter when out of range', () => {
    player.teleport(-20, 1, 0);
    step(5);
    expect(prompt.current).toBe('');
    input.handleKeyDown(key('KeyE'));
    step(1);
    expect(driving.isDriving).toBe(false);
  });

  it('drives with held keys and exits cleanly at rest', () => {
    input.handleKeyDown(key('KeyE'));
    step(1);
    input.handleKeyUp(key('KeyE'));
    input.handleKeyDown(key('KeyW'));
    step(90);
    expect(car.speed).toBeGreaterThan(3);
    input.handleKeyUp(key('KeyW'));
    input.handleKeyDown(key('KeyS'));
    step(150);
    input.handleKeyUp(key('KeyS'));

    let exitedId = -1;
    bus.on('PLAYER_EXITED_CAR', (p) => (exitedId = p.carId));
    input.handleKeyDown(key('KeyE'));
    step(2);
    expect(driving.isDriving).toBe(false);
    expect(exitedId).toBe(car.id);
    // Player stands beside the car, not inside it.
    const d = Math.hypot(player.currPos.x - car.currPos.x, player.currPos.z - car.currPos.z);
    expect(d).toBeGreaterThan(sedan.body.width / 2);
  });

  it('fast exit tumbles: control locked, momentum inherited', () => {
    input.handleKeyDown(key('KeyE'));
    step(1);
    input.handleKeyUp(key('KeyE'));
    input.handleKeyDown(key('KeyW'));
    step(240); // well past tumbleExitSpeed
    expect(Math.abs(car.speed)).toBeGreaterThan(config.vehicle.tumbleExitSpeed);
    input.handleKeyUp(key('KeyW'));
    input.handleKeyDown(key('KeyE'));
    step(2);
    expect(driving.isDriving).toBe(false);
    //

    const z0 = player.currPos.z;
    step(20);
    // Still sliding from inherited momentum despite no input.
    expect(Math.abs(player.currPos.z - z0)).toBeGreaterThan(1);
  });

  it('exit blocked on every side shows timed feedback and stays in the car', () => {
    // Boxed in completely: both doors AND both bumpers (a player can now
    // squeeze out front or back, so only a full box blocks the exit).
    addStaticBox(2.5 - 1.6, 1, 0, 0.5, 2, 8);
    addStaticBox(2.5 + 1.6, 1, 0, 0.5, 2, 8);
    addStaticBox(2.5, 1, -3.2, 4, 2, 0.5);
    addStaticBox(2.5, 1, 3.2, 4, 2, 0.5);
    input.handleKeyDown(key('KeyE'));
    step(1);
    input.handleKeyUp(key('KeyE'));
    input.handleKeyDown(key('KeyE'));
    step(2);
    expect(driving.isDriving).toBe(true);
    expect(prompt.current).toContain('No room');
    // Feedback persists for a while (not one fixed step).
    step(30);
    expect(prompt.current).toContain('No room');
    // And eventually clears.
    step(60);
    expect(prompt.current).toBe('');
  });

  it('re-entering after a tumble exit leaves no stale control lock', () => {
    input.handleKeyDown(key('KeyE'));
    step(1);
    input.handleKeyUp(key('KeyE'));
    input.handleKeyDown(key('KeyW'));
    step(240);
    input.handleKeyUp(key('KeyW'));
    input.handleKeyDown(key('KeyE'));
    step(2); // tumble exit
    input.handleKeyUp(key('KeyE'));
    step(3);
    // Re-enter immediately, mid-tumble (walk back into range first).
    player.teleport(car.currPos.x + 2, 1, car.currPos.z);
    step(1);
    input.handleKeyDown(key('KeyE'));
    step(1);
    input.handleKeyUp(key('KeyE'));
    expect(driving.isDriving).toBe(true);
    input.handleKeyDown(key('KeyE'));
    step(2); // clean exit at rest
    input.handleKeyUp(key('KeyE'));
    expect(driving.isDriving).toBe(false);
    // Controls respond immediately — no leaked lockout.
    input.handleKeyDown(key('KeyW'));
    const z0 = player.currPos.z;
    const x0 = player.currPos.x;
    step(30);
    expect(Math.hypot(player.currPos.x - x0, player.currPos.z - z0)).toBeGreaterThan(0.5);
  });
});
