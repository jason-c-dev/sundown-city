import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events';
import { MissionManager } from '../src/missions/manager';
import { validateMission, type MissionDoc, type TargetRef } from '../src/missions/types';
import type { RouteCarState, StepCtx } from '../src/missions/stepCtx';

import m01 from '../content/missions/m01.json';
import m02 from '../content/missions/m02.json';
import m03 from '../content/missions/m03.json';
import m04 from '../content/missions/m04.json';
import m05 from '../content/missions/m05.json';
import m06 from '../content/missions/m06.json';

/**
 * specs/06 gate: DSL validation, every step type, fail conditions, and the
 * full m01-m06 chain completing headlessly via faked events.
 */
const RAW = [m01, m02, m03, m04, m05, m06];
const DOCS = RAW.map((raw, i) => validateMission(raw, `m0${i + 1}.json`));

/** Fake landmark table (positions only matter relative to the fake player). */
const LANDMARKS: Record<string, { x: number; z: number }> = {
  garage: { x: 0, z: 0 },
  ferry_dock: { x: 100, z: 0 },
  plaza: { x: 50, z: 50 },
  hospital: { x: -50, z: 50 },
  city_hall: { x: 40, z: -40 },
  impound: { x: -600, z: 500 },
  motel: { x: -50, z: -400 },
  lighthouse: { x: -300, z: -650 },
  crane: { x: -700, z: 600 },
};

function resolver(t: TargetRef, defaultRadius: number): { x: number; z: number; radius: number } {
  if (t.landmark) {
    const lm = LANDMARKS[t.landmark];
    if (!lm) throw new Error(`fake resolver missing landmark ${t.landmark}`);
    return { x: lm.x, z: lm.z, radius: t.radius ?? defaultRadius };
  }
  return { x: t.x!, z: t.z!, radius: t.radius ?? defaultRadius };
}

class Sim {
  readonly bus = new EventBus();
  readonly manager: MissionManager;
  readonly events: string[] = [];
  readonly unlocks: string[] = [];
  cash = 0;
  ctx: StepCtx & { routeCars: Map<string, RouteCarState> } = {
    dt: 1 / 30,
    playerX: 0,
    playerZ: 0,
    drivingVehicle: null,
    stars: 0,
    routeCars: new Map(),
    wasted: false,
    busted: false,
    destroyedVehicles: [],
    dialogSkip: false,
  };

  constructor(docs: readonly MissionDoc[] = DOCS) {
    this.manager = new MissionManager(this.bus, docs, resolver, {
      onMissionStart: (d) => this.events.push(`start:${d.id}`),
      onMissionEnd: (d) => this.events.push(`end:${d.id}`),
      onReward: (cash) => (this.cash += cash),
      onUnlock: (which) => this.unlocks.push(which),
    });
    this.bus.on('MISSION_COMPLETED', (e) => this.events.push(`done:${e.id}`));
    this.bus.on('MISSION_FAILED', (e) => this.events.push(`failed:${e.id}:${e.reason}`));
  }

  /** Tick until the runtime objective or state changes (bounded). */
  run(seconds: number): void {
    const ticks = Math.ceil(seconds * 30);
    for (let i = 0; i < ticks; i++) {
      this.manager.tick(this.ctx);
      this.ctx.destroyedVehicles = [];
      this.ctx.wasted = false;
      this.ctx.busted = false;
    }
  }

  at(landmark: string): void {
    const lm = LANDMARKS[landmark]!;
    this.ctx.playerX = lm.x;
    this.ctx.playerZ = lm.z;
  }

  skipDialog(): void {
    this.ctx.dialogSkip = true;
    this.run(0.1);
    this.ctx.dialogSkip = false;
  }
}

describe('mission DSL validation', () => {
  it('accepts the whole campaign', () => {
    expect(DOCS.length).toBe(6);
    expect(DOCS.map((d) => d.id)).toEqual(['m01', 'm02', 'm03', 'm04', 'm05', 'm06']);
  });

  it('names the file and field on errors', () => {
    expect(() => validateMission({ id: 'nope' }, 'mXX.json')).toThrow(/mXX\.json.*id/);
    const bad = JSON.parse(JSON.stringify(m01)) as Record<string, unknown>;
    (bad['steps'] as { type: string }[])[0]!.type = 'teleport';
    expect(() => validateMission(bad, 'm01.json')).toThrow(/m01\.json.*steps\[0\]/);
  });

  it('rejects tail steps referencing undefined route cars', () => {
    const bad = JSON.parse(JSON.stringify(m04)) as Record<string, unknown>;
    (bad['routeCars'] as unknown[]).length = 0;
    expect(() => validateMission(bad, 'm04.json')).toThrow(/routeCar/);
  });
});

describe('mission manager', () => {
  it('gates givers by prereqs', () => {
    const sim = new Sim();
    expect(sim.manager.available().map((m) => m.id)).toEqual(['m01']);
    sim.manager.flags['m01'] = 'done';
    expect(sim.manager.available().map((m) => m.id)).toEqual(['m02']);
  });

  it('fails on wasted/busted and allows retry', () => {
    const sim = new Sim();
    sim.manager.start(DOCS[0]!);
    sim.skipDialog();
    sim.ctx.wasted = true;
    sim.run(0.05);
    expect(sim.events).toContain('failed:m01:Wasted');
    expect(sim.manager.active).toBe(false);
    // Retry available at the giver.
    expect(sim.manager.available().map((m) => m.id)).toContain('m01');
    sim.manager.start(DOCS[0]!);
    expect(sim.manager.active).toBe(true);
  });

  it('fail conditions: destroying the taxi fails m01', () => {
    const sim = new Sim();
    sim.manager.start(DOCS[0]!);
    sim.skipDialog();
    sim.ctx.destroyedVehicles = ['taxi_tito'];
    sim.run(0.05);
    expect(sim.events.some((e) => e.startsWith('failed:m01'))).toBe(true);
  });

  it('completes the full m01-m06 chain headlessly', () => {
    const sim = new Sim();

    // m01 Homecoming.
    sim.manager.start(DOCS[0]!);
    sim.skipDialog(); // intro
    sim.at('ferry_dock');
    sim.run(0.2); // goto done
    sim.ctx.drivingVehicle = 'taxi_tito';
    sim.run(0.2); // pickup done
    sim.at('garage');
    sim.run(0.2); // drive_to done
    sim.skipDialog(); // outro dialog step
    expect(sim.events).toContain('done:m01');

    // m02 Fares: three timed delivers.
    sim.manager.start(DOCS[1]!);
    sim.skipDialog();
    for (const stop of ['plaza', 'hospital', 'city_hall']) {
      sim.at(stop);
      sim.run(0.2);
    }
    sim.skipDialog();
    expect(sim.events).toContain('done:m02');
    expect(sim.unlocks).not.toContain('bridge_norte');

    // m03 Impound: goto, steal, escape heat, home. Unlocks Norte.
    sim.manager.start(DOCS[2]!);
    sim.skipDialog();
    sim.at('impound');
    sim.run(0.2);
    sim.ctx.drivingVehicle = 'taxi_tito';
    sim.run(0.2);
    sim.ctx.stars = 2; // police noticed after all
    sim.run(0.2); // escape_heat holds
    expect(sim.manager.active).toBe(true);
    sim.ctx.stars = 0;
    sim.run(0.2);
    sim.at('garage');
    sim.run(0.2);
    expect(sim.events).toContain('done:m03');
    expect(sim.unlocks).toContain('bridge_norte');

    // m04 Beach Run: tail at healthy distance until the route ends, then goto.
    sim.manager.start(DOCS[3]!);
    sim.skipDialog();
    sim.ctx.drivingVehicle = 'other';
    sim.ctx.routeCars.set('courier', { x: 0, z: 0, alive: true, distance: 50 });
    sim.run(3);
    expect(sim.manager.active).toBe(true); // healthy tail keeps running
    sim.ctx.routeCars.delete('courier'); // route completed peacefully
    sim.run(0.2);
    sim.at('lighthouse');
    sim.ctx.drivingVehicle = null;
    sim.run(0.2);
    sim.skipDialog();
    expect(sim.events).toContain('done:m04');

    // m05 Race: hit all ten checkpoints inside the timer. Unlocks Puerto.
    sim.manager.start(DOCS[4]!);
    sim.skipDialog();
    const race = DOCS[4]!.steps[0]!;
    if (race.type === 'timer_race') {
      for (const cp of race.checkpoints) {
        sim.ctx.playerX = cp.x!;
        sim.ctx.playerZ = cp.z!;
        sim.run(0.1);
      }
    }
    sim.skipDialog();
    expect(sim.events).toContain('done:m05');
    expect(sim.unlocks).toContain('bridge_puerto');

    // m06 Finale: destroy the enforcer, escape, come home.
    sim.manager.start(DOCS[5]!);
    sim.skipDialog();
    sim.ctx.routeCars.set('enforcer', { x: 0, z: 0, alive: true, distance: 30 });
    sim.run(0.5);
    expect(sim.manager.active).toBe(true);
    sim.ctx.destroyedVehicles = ['enforcer'];
    sim.manager.tick(sim.ctx);
    sim.ctx.destroyedVehicles = [];
    sim.ctx.stars = 3;
    sim.run(0.2);
    sim.ctx.stars = 0;
    sim.run(0.2);
    sim.ctx.drivingVehicle = 'other';
    sim.at('garage');
    sim.run(0.2);
    sim.skipDialog();
    expect(sim.events).toContain('done:m06');

    // The whole campaign paid out and every mission is flagged done.
    expect(sim.cash).toBe(100 + 200 + 400 + 400 + 600 + 1500);
    for (const id of ['m01', 'm02', 'm03', 'm04', 'm05', 'm06']) {
      expect(sim.manager.flags[id]).toBe('done');
    }
  });

  it('tail fails when too close for too long', () => {
    const sim = new Sim();
    sim.manager.start(DOCS[3]!);
    sim.skipDialog();
    sim.ctx.routeCars.set('courier', { x: 0, z: 0, alive: true, distance: 10 });
    sim.run(4);
    expect(sim.events.some((e) => e.startsWith('failed:m04:They spotted you'))).toBe(true);
  });

  it('race fails when the timer expires', () => {
    const sim = new Sim();
    sim.manager.start(DOCS[4]!);
    sim.skipDialog();
    sim.ctx.playerX = 9999; // never reach a checkpoint
    sim.run(120);
    expect(sim.events.some((e) => e.startsWith('failed:m05:Out of time'))).toBe(true);
  });
});
