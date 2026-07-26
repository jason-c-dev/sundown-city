/**
 * Plain-data tick context for mission steps (specs/06). The game fills one
 * of these per fixed step; headless tests fake it — steps never touch the
 * renderer or physics directly.
 */
export interface RouteCarState {
  x: number;
  z: number;
  alive: boolean;
  /** Distance from the player. */
  distance: number;
}

export interface StepCtx {
  dt: number;
  playerX: number;
  playerZ: number;
  /** Mission-vehicle id the player currently drives, 'other' for any other
   * vehicle, null on foot. */
  drivingVehicle: string | null | 'other';
  stars: number;
  routeCars: ReadonlyMap<string, RouteCarState>;
  /** Edge events observed since the last tick. */
  wasted: boolean;
  busted: boolean;
  destroyedVehicles: readonly string[];
  dialogSkip: boolean;
}

export interface ResolvedTarget {
  x: number;
  z: number;
  radius: number;
}

export type StepStatus = 'running' | 'done' | { failed: string };

export interface StepRuntime {
  /** Objective line for the HUD ('' for dialog). */
  readonly objective: string;
  /** Current marker to show, if any. */
  marker(): ResolvedTarget | null;
  /** Remaining timer seconds to display, if any. */
  timer(): number | null;
  update(ctx: StepCtx): StepStatus;
}
