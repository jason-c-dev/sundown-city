import type { EventBus } from '../core/events';
import type { MissionDoc, StepDoc, TargetRef } from './types';
import type { ResolvedTarget, StepCtx, StepRuntime, StepStatus } from './stepCtx';
import { DeliverStep, DriveToStep, GotoStep, PickupItemStep, PickupVehicleStep } from './steps/motion';
import { ChaseDestroyStep, EscapeHeatStep, TailStep } from './steps/pursuit';
import { DialogStep, TimerRaceStep, WaitStep } from './steps/misc';

/**
 * Mission manager (specs/06): one active mission, prereq-gated givers,
 * ordered steps, fail/retry, rewards and unlocks via events. Pure logic —
 * presentation (markers, dialog boxes, route cars) hangs off the callbacks
 * and the exposed runtime.
 */
export type TargetResolver = (t: TargetRef, defaultRadius: number) => ResolvedTarget;

export interface ManagerHooks {
  /** Spawn/teardown of per-mission scripted entities. */
  onMissionStart: (doc: MissionDoc) => void;
  onMissionEnd: (doc: MissionDoc) => void;
  onReward: (cash: number) => void;
  onUnlock: (which: 'bridge_norte' | 'bridge_puerto') => void;
}

const DEFAULT_RADIUS = 6;

export class MissionManager {
  readonly flags: Record<string, 'done' | 'failed'> = {};
  activeDoc: MissionDoc | null = null;
  stepIndex = 0;
  runtime: StepRuntime | null = null;
  /** Set while the intro dialog plays (game letterboxes + dollies). */
  introPlaying = false;
  private introStep: DialogStep | null = null;
  failReason: string | null = null;

  constructor(
    private readonly bus: EventBus,
    readonly missions: readonly MissionDoc[],
    private readonly resolve: TargetResolver,
    private readonly hooks: ManagerHooks,
  ) {}

  /** Missions whose givers should glow right now. */
  available(): MissionDoc[] {
    return this.missions.filter(
      (m) => this.flags[m.id] !== 'done' && m.prereq.every((p) => this.flags[p] === 'done'),
    );
  }

  get active(): boolean {
    return this.activeDoc !== null;
  }

  get introDialog(): DialogStep | null {
    return this.introStep;
  }

  start(doc: MissionDoc): void {
    if (this.activeDoc) return;
    this.activeDoc = doc;
    this.stepIndex = -1;
    this.failReason = null;
    this.introPlaying = true;
    this.introStep = new DialogStep(doc.intro);
    this.hooks.onMissionStart(doc);
    this.bus.emit('MISSION_STARTED', { id: doc.id });
  }

  /** Abandon (Esc) or death-driven fail. */
  fail(reason: string): void {
    const doc = this.activeDoc;
    if (!doc) return;
    this.failReason = reason;
    this.flags[doc.id] = 'failed';
    this.teardown();
    this.bus.emit('MISSION_FAILED', { id: doc.id, reason });
  }

  private teardown(): void {
    const doc = this.activeDoc;
    this.activeDoc = null;
    this.runtime = null;
    this.introStep = null;
    this.introPlaying = false;
    if (doc) this.hooks.onMissionEnd(doc);
  }

  private buildRuntime(step: StepDoc): StepRuntime {
    switch (step.type) {
      case 'goto':
        return new GotoStep(step.objective, this.resolve(step.target, DEFAULT_RADIUS));
      case 'drive_to':
        return new DriveToStep(step.objective, this.resolve(step.target, DEFAULT_RADIUS), step.vehicleRequired ?? null);
      case 'pickup_vehicle':
        return new PickupVehicleStep(step.objective, this.resolve(step.target, DEFAULT_RADIUS), step.vehicle);
      case 'pickup_item':
        return new PickupItemStep(step.objective, this.resolve(step.target, 3));
      case 'deliver':
        return new DeliverStep(step.objective, this.resolve(step.target, DEFAULT_RADIUS), step.timerSeconds ?? null);
      case 'tail':
        return new TailStep(step.objective, step.routeCar);
      case 'chase_destroy':
        return new ChaseDestroyStep(step.objective, step.routeCar);
      case 'escape_heat':
        return new EscapeHeatStep(step.objective, step.maxStars);
      case 'timer_race':
        return new TimerRaceStep(
          step.objective,
          step.checkpoints.map((c) => this.resolve(c, 9)),
          step.seconds,
        );
      case 'dialog':
        return new DialogStep(step.lines);
      case 'wait':
        return new WaitStep(step.objective ?? '', step.seconds);
    }
  }

  private advance(): void {
    const doc = this.activeDoc!;
    this.stepIndex++;
    if (this.stepIndex >= doc.steps.length) {
      this.flags[doc.id] = 'done';
      this.hooks.onReward(doc.rewardCash);
      if (doc.unlock) this.hooks.onUnlock(doc.unlock);
      const id = doc.id;
      this.teardown();
      this.bus.emit('MISSION_COMPLETED', { id });
      return;
    }
    this.runtime = this.buildRuntime(doc.steps[this.stepIndex]!);
  }

  tick(ctx: StepCtx): void {
    const doc = this.activeDoc;
    if (!doc) return;

    // Death fails the active mission (specs/04 re-arms retry at the giver).
    if (ctx.wasted) return this.fail('Wasted');
    if (ctx.busted) return this.fail('Busted');
    for (const fc of doc.failConditions ?? []) {
      if (ctx.destroyedVehicles.includes(fc.vehicle)) {
        return this.fail(`The ${fc.vehicle.replace(/_/g, ' ')} was destroyed`);
      }
    }

    if (this.introPlaying && this.introStep) {
      if (this.introStep.update(ctx) !== 'running') {
        this.introPlaying = false;
        this.introStep = null;
        this.advance();
      }
      return;
    }

    if (!this.runtime) return;
    const status: StepStatus = this.runtime.update(ctx);
    if (status === 'done') {
      this.bus.emit('MISSION_STEP_DONE', { id: doc.id, step: this.stepIndex });
      this.advance();
    } else if (status !== 'running') {
      this.fail(status.failed);
    }
  }
}
