import { config } from '../config';

/**
 * Fixed-timestep accumulator (specs/01): logic + physics at fixedHz, render
 * at display rate with interpolation. Substeps clamp to avoid the spiral of
 * death; `paused` covers tab-hidden, `timescale` covers menus/slow-mo.
 */
export class GameClock {
  readonly stepSeconds: number;
  private readonly stepMs: number;
  private accumulatorMs = 0;

  /** Render interpolation factor in [0, 1): fraction of a step since the last tick. */
  alpha = 0;
  timescale = 1;
  paused = false;

  /** Raw ms between the last two animation frames (F3 overlay). */
  frameMs = 0;
  /** Exponentially smoothed frames per second. */
  fps = 0;

  constructor(fixedHz: number = config.time.fixedHz) {
    this.stepSeconds = 1 / fixedHz;
    this.stepMs = 1000 / fixedHz;
  }

  /**
   * Advance by one rendered frame's delta, invoking `step(dtSeconds)` for each
   * fixed step that elapsed. Returns the number of steps taken.
   */
  tick(rawDeltaMs: number, step: (dtSeconds: number) => void): number {
    // Guard against clock weirdness (tab restore, timer adjustment): time
    // never flows backwards through the accumulator.
    if (rawDeltaMs < 0) rawDeltaMs = 0;
    this.frameMs = rawDeltaMs;
    if (rawDeltaMs > 0) {
      const instFps = 1000 / rawDeltaMs;
      this.fps = this.fps === 0 ? instFps : this.fps * 0.95 + instFps * 0.05;
    }
    if (this.paused || this.timescale === 0) return 0;

    this.accumulatorMs += Math.min(rawDeltaMs, config.time.maxFrameDeltaMs) * this.timescale;
    let steps = 0;
    while (this.accumulatorMs >= this.stepMs && steps < config.time.maxSubsteps) {
      step(this.stepSeconds);
      this.accumulatorMs -= this.stepMs;
      steps++;
    }
    if (steps === config.time.maxSubsteps && this.accumulatorMs >= this.stepMs) {
      // Can't catch up this frame — drop the backlog rather than spiral.
      this.accumulatorMs = 0;
    }
    this.alpha = this.accumulatorMs / this.stepMs;
    return steps;
  }
}
