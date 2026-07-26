import { config } from '../../config';
import type { ResolvedTarget, StepCtx, StepRuntime, StepStatus } from '../stepCtx';

/** Pursuit steps: tail, chase_destroy, escape_heat (specs/06 windows). */

const TAIL_SPOT_RANGE = 20;
const TAIL_SPOT_SECONDS = 3;
const TAIL_LOSE_RANGE = 120;
const TAIL_LOSE_SECONDS = 10;
/** The tail completes when the route car finishes its route (despawns alive). */

export class TailStep implements StepRuntime {
  private spotTimer = 0;
  private loseTimer = 0;
  /** Route cars spawn asynchronously; absence before that is not success. */
  private seen = false;

  constructor(
    readonly objective: string,
    private readonly routeCarId: string,
  ) {}

  marker(): ResolvedTarget | null {
    return null; // the blip follows the car via manager wiring
  }

  timer(): number | null {
    return null;
  }

  update(ctx: StepCtx): StepStatus {
    const car = ctx.routeCars.get(this.routeCarId);
    if (!car) return this.seen ? 'done' : 'running'; // finished its route
    this.seen = true;
    if (!car.alive) return { failed: 'The courier was destroyed' };

    if (car.distance < TAIL_SPOT_RANGE) {
      this.spotTimer += ctx.dt;
      if (this.spotTimer >= TAIL_SPOT_SECONDS) return { failed: 'They spotted you' };
    } else {
      this.spotTimer = 0;
    }
    if (car.distance > TAIL_LOSE_RANGE) {
      this.loseTimer += ctx.dt;
      if (this.loseTimer >= TAIL_LOSE_SECONDS) return { failed: 'You lost them' };
    } else {
      this.loseTimer = 0;
    }
    return 'running';
  }
}

export class ChaseDestroyStep implements StepRuntime {
  /** Wait for the spawn before "gone" can mean "escaped". */
  private seen = false;

  constructor(
    readonly objective: string,
    private readonly routeCarId: string,
  ) {}

  marker(): ResolvedTarget | null {
    return null;
  }

  timer(): number | null {
    return null;
  }

  update(ctx: StepCtx): StepStatus {
    if (ctx.destroyedVehicles.includes(this.routeCarId)) return 'done';
    const car = ctx.routeCars.get(this.routeCarId);
    if (!car) return this.seen ? { failed: 'They got away' } : 'running';
    this.seen = true;
    if (!car.alive) return 'done';
    return 'running';
  }
}

export class EscapeHeatStep implements StepRuntime {
  constructor(
    readonly objective: string,
    private readonly maxStars: number,
  ) {}

  marker(): ResolvedTarget | null {
    return null;
  }

  timer(): number | null {
    return null;
  }

  update(ctx: StepCtx): StepStatus {
    return ctx.stars <= this.maxStars ? 'done' : 'running';
  }
}

void config;
