import type { ResolvedTarget, StepCtx, StepRuntime, StepStatus } from '../stepCtx';

/** Movement steps: goto, drive_to, pickup_vehicle, pickup_item, deliver. */

function within(ctx: StepCtx, t: ResolvedTarget): boolean {
  return Math.hypot(ctx.playerX - t.x, ctx.playerZ - t.z) <= t.radius;
}

/** On foot or in any vehicle: reach the target (radius trigger). */
export class GotoStep implements StepRuntime {
  constructor(
    readonly objective: string,
    private readonly target: ResolvedTarget,
  ) {}

  marker(): ResolvedTarget {
    return this.target;
  }

  timer(): null {
    return null;
  }

  update(ctx: StepCtx): StepStatus {
    return within(ctx, this.target) ? 'done' : 'running';
  }
}

/** Reach the target driving (optionally a specific mission vehicle). */
export class DriveToStep implements StepRuntime {
  constructor(
    readonly objective: string,
    private readonly target: ResolvedTarget,
    private readonly vehicleRequired: string | null,
  ) {}

  marker(): ResolvedTarget {
    return this.target;
  }

  timer(): null {
    return null;
  }

  update(ctx: StepCtx): StepStatus {
    if (!within(ctx, this.target)) return 'running';
    if (this.vehicleRequired) {
      return ctx.drivingVehicle === this.vehicleRequired ? 'done' : 'running';
    }
    return ctx.drivingVehicle !== null ? 'done' : 'running';
  }
}

/** Enter the flagged mission vehicle (spawned at the target). */
export class PickupVehicleStep implements StepRuntime {
  constructor(
    readonly objective: string,
    private readonly target: ResolvedTarget,
    private readonly vehicleId: string,
  ) {}

  marker(): ResolvedTarget {
    return this.target;
  }

  timer(): null {
    return null;
  }

  update(ctx: StepCtx): StepStatus {
    return ctx.drivingVehicle === this.vehicleId ? 'done' : 'running';
  }
}

/** Walk-up pickup (medkits, packages): reach the point on foot. */
export class PickupItemStep implements StepRuntime {
  constructor(
    readonly objective: string,
    private readonly target: ResolvedTarget,
  ) {}

  marker(): ResolvedTarget {
    return this.target;
  }

  timer(): null {
    return null;
  }

  update(ctx: StepCtx): StepStatus {
    return within(ctx, this.target) && ctx.drivingVehicle === null ? 'done' : 'running';
  }
}

/** Deliver: reach the target, optionally against a countdown. */
export class DeliverStep implements StepRuntime {
  private remaining: number;

  constructor(
    readonly objective: string,
    private readonly target: ResolvedTarget,
    timerSeconds: number | null,
  ) {
    this.remaining = timerSeconds ?? Infinity;
  }

  marker(): ResolvedTarget {
    return this.target;
  }

  timer(): number | null {
    return Number.isFinite(this.remaining) ? Math.max(0, this.remaining) : null;
  }

  update(ctx: StepCtx): StepStatus {
    this.remaining -= ctx.dt;
    if (within(ctx, this.target)) return 'done';
    if (this.remaining <= 0) return { failed: 'Time ran out' };
    return 'running';
  }
}
