import type { ResolvedTarget, StepCtx, StepRuntime, StepStatus } from '../stepCtx';
import type { DialogLine } from '../types';

/** Race, dialog, and pacing steps. */

export class TimerRaceStep implements StepRuntime {
  private remaining: number;
  private index = 0;

  constructor(
    readonly objective: string,
    private readonly checkpoints: ResolvedTarget[],
    seconds: number,
  ) {
    this.remaining = seconds;
  }

  marker(): ResolvedTarget | null {
    return this.checkpoints[this.index] ?? null;
  }

  timer(): number {
    return Math.max(0, this.remaining);
  }

  update(ctx: StepCtx): StepStatus {
    this.remaining -= ctx.dt;
    if (this.remaining <= 0) return { failed: 'Out of time' };
    const cp = this.checkpoints[this.index];
    if (!cp) return 'done';
    if (Math.hypot(ctx.playerX - cp.x, ctx.playerZ - cp.z) <= cp.radius) {
      this.index++;
      if (this.index >= this.checkpoints.length) return 'done';
    }
    return 'running';
  }

  get checkpointIndex(): number {
    return this.index;
  }
}

/** Subtitle sequence; the game paces lines, E skips (specs/06). */
export class DialogStep implements StepRuntime {
  readonly objective = '';
  private elapsed = 0;
  private readonly total: number;

  constructor(
    readonly lines: DialogLine[],
    secondsPerLine = 2.8,
  ) {
    this.total = lines.length * secondsPerLine;
  }

  marker(): ResolvedTarget | null {
    return null;
  }

  timer(): null {
    return null;
  }

  /** Which line is on screen right now. */
  lineIndex(): number {
    return Math.min(this.lines.length - 1, Math.floor((this.elapsed / this.total) * this.lines.length));
  }

  update(ctx: StepCtx): StepStatus {
    if (ctx.dialogSkip) return 'done';
    this.elapsed += ctx.dt;
    return this.elapsed >= this.total ? 'done' : 'running';
  }
}

export class WaitStep implements StepRuntime {
  private remaining: number;

  constructor(
    readonly objective: string,
    seconds: number,
  ) {
    this.remaining = seconds;
  }

  marker(): ResolvedTarget | null {
    return null;
  }

  timer(): null {
    return null;
  }

  update(ctx: StepCtx): StepStatus {
    this.remaining -= ctx.dt;
    return this.remaining <= 0 ? 'done' : 'running';
  }
}
