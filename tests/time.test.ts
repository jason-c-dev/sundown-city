import { describe, expect, it } from 'vitest';
import { GameClock } from '../src/core/time';

const STEP_MS = 1000 / 60;

describe('GameClock', () => {
  it('takes fixed steps at the configured rate', () => {
    const clock = new GameClock();
    const dts: number[] = [];
    const steps = clock.tick(40, (dt) => dts.push(dt));
    expect(steps).toBe(2);
    expect(dts).toEqual([1 / 60, 1 / 60]);
    expect(clock.alpha).toBeCloseTo((40 - 2 * STEP_MS) / STEP_MS, 5);
  });

  it('accumulates fractional time across frames', () => {
    const clock = new GameClock();
    expect(clock.tick(10, () => {})).toBe(0);
    expect(clock.tick(10, () => {})).toBe(1);
  });

  it('clamps substeps and drops backlog on huge frames', () => {
    const clock = new GameClock();
    // maxFrameDeltaMs caps the injected time; a 1s hitch must not spiral.
    const steps = clock.tick(1000, () => {});
    expect(steps).toBeLessThanOrEqual(5);
    expect(clock.alpha).toBeGreaterThanOrEqual(0);
    expect(clock.alpha).toBeLessThan(1);
    // Next normal frame behaves normally.
    expect(clock.tick(STEP_MS, () => {})).toBe(1);
  });

  it('takes no steps while paused but keeps frame stats', () => {
    const clock = new GameClock();
    clock.paused = true;
    expect(clock.tick(100, () => {})).toBe(0);
    expect(clock.frameMs).toBe(100);
    clock.paused = false;
    expect(clock.tick(STEP_MS, () => {})).toBe(1);
  });

  it('timescale 0 freezes and 0.5 halves accumulation', () => {
    const clock = new GameClock();
    clock.timescale = 0;
    expect(clock.tick(100, () => {})).toBe(0);

    const half = new GameClock();
    half.timescale = 0.5;
    expect(half.tick(STEP_MS, () => {})).toBe(0);
    expect(half.tick(STEP_MS, () => {})).toBe(1);
  });

  it('alpha stays in [0, 1)', () => {
    const clock = new GameClock();
    for (const delta of [5, 12, 33, 7, 100, 16.7, 16.7, 50]) {
      clock.tick(delta, () => {});
      expect(clock.alpha).toBeGreaterThanOrEqual(0);
      expect(clock.alpha).toBeLessThan(1);
    }
  });

  it('clamps negative deltas to zero (tab restore, clock adjustment)', () => {
    const clock = new GameClock();
    clock.tick(10, () => {});
    const alphaBefore = clock.alpha;
    expect(clock.tick(-50, () => {})).toBe(0);
    expect(clock.frameMs).toBe(0);
    expect(clock.alpha).toBe(alphaBefore);
    expect(clock.alpha).toBeGreaterThanOrEqual(0);
  });

  it('supports a custom fixed rate', () => {
    const clock = new GameClock(30);
    expect(clock.stepSeconds).toBeCloseTo(1 / 30, 10);
    expect(clock.tick(1000 / 30 + 1, () => {})).toBe(1);
  });
});
