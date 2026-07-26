import { config } from '../config';
import type { CrimeKind, EventBus, Vec3Like } from '../core/events';

/**
 * Heat system (specs/04): crimes score only when witnessed, stars derive
 * from thresholds, and points drain after a spell without cop line of
 * sight. Pure logic — the game supplies witness/LOS queries per crime and
 * a cop-sees-player flag per tick.
 */
export interface WitnessQuery {
  /** Any ped or cop within `range` of pos with line of sight? */
  (pos: Vec3Like, range: number): boolean;
}

export class HeatSystem {
  points = 0;
  stars = 0;
  /** Seconds since a cop last had line of sight to the player. */
  private sinceCopSight = Infinity;
  decaying = false;

  constructor(private readonly bus: EventBus) {}

  /** Report a crime; scores only when the witness query says someone saw. */
  report(kind: CrimeKind, pos: Vec3Like, witnessed: boolean): void {
    const value = config.heat.points[kind];
    if (!witnessed || value === undefined) return;
    // Cap the invisible bank: stars max out, escape times must not explode
    // (M6 escape_heat waits on stars reaching 0).
    const ceiling = config.heat.starThresholds[config.heat.maxStars - 1]! * 1.5;
    this.points = Math.min(ceiling, this.points + value);
    // The crime restarts the decay clock even with no cop in sight yet.
    this.sinceCopSight = 0;
    this.bus.emit('CRIME_COMMITTED', { kind, pos, points: value });
    this.refreshStars();
  }

  /** Dev override (?heat=N) and spray-shop clearing. */
  setStars(stars: number): void {
    const clamped = Math.max(0, Math.min(config.heat.starThresholds.length, Math.floor(stars)));
    this.points = clamped === 0 ? 0 : config.heat.starThresholds[clamped - 1]!;
    if (clamped > 0) this.sinceCopSight = 0; // fresh heat, fresh decay clock
    this.refreshStars();
  }

  clear(): void {
    this.points = 0;
    this.refreshStars();
  }

  update(dt: number, copHasSight: boolean): void {
    if (copHasSight) this.sinceCopSight = 0;
    else this.sinceCopSight += dt;

    this.decaying = this.points > 0 && this.sinceCopSight >= config.heat.decayDelaySeconds;
    if (this.decaying) {
      this.points = Math.max(0, this.points - config.heat.decayPerSecond * dt);
      this.refreshStars();
    }
  }

  private refreshStars(): void {
    const thresholds = config.heat.starThresholds;
    let stars = 0;
    for (let i = 0; i < thresholds.length; i++) {
      if (this.points >= thresholds[i]!) stars = i + 1;
    }
    stars = Math.min(stars, config.heat.maxStars);
    if (stars !== this.stars) {
      this.stars = stars;
      this.bus.emit('HEAT_CHANGED', { stars, points: this.points });
    }
  }
}

/** `?heat=N` dev param (specs/04). */
export function resolveHeatParam(search: string): number | null {
  const raw = new URLSearchParams(search).get('heat');
  if (raw !== null && raw !== '' && Number.isFinite(Number(raw))) {
    return Math.max(0, Math.min(5, Number(raw)));
  }
  return null;
}
