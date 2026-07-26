import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { MissionManager } from '../missions/manager';
import { MarkerRenderer } from '../missions/markers';
import { RouteCarSystem } from '../missions/routeCars';
import { validateMission, type MissionDoc, type TargetRef } from '../missions/types';
import { DialogStep } from '../missions/steps/misc';
import { spawnCar } from '../vehicles/spawn';
import { disposeCarVisual } from '../vehicles/carFactory';
import { readSave, writeSave, type SaveData } from '../core/save';
import type { ResolvedTarget, StepCtx } from '../missions/stepCtx';
import type { EventBus } from '../core/events';
import type { Input } from '../core/input';
import type { Rng } from '../core/rng';
import type { Hud } from '../ui/hud';
import type { Landmark } from '../world/gen/landmarks';
import type { CarCatalog } from '../vehicles/carSpec';
import type { CarPhysics } from '../vehicles/carPhysics';
import type { CarVisual } from '../vehicles/carFactory';
import type { CarBatches } from '../vehicles/trafficRender';
import type { LaneGraph } from '../world/laneGraph';
import type { DrivingSystem } from '../player/driving';
import type { PlayerController } from '../player/controller';
import type { HeatDirector } from './heatDirector';
import type { CityScene } from '../world/cityScene';
import type { PromptLike } from '../player/driving';

import m01 from '../../content/missions/m01.json';
import m02 from '../../content/missions/m02.json';
import m03 from '../../content/missions/m03.json';
import m04 from '../../content/missions/m04.json';
import m05 from '../../content/missions/m05.json';
import m06 from '../../content/missions/m06.json';

/**
 * Campaign director (specs/06): resolves mission targets against real
 * landmarks, drives the manager from live game state, spawns mission
 * vehicles and scripted route cars, renders markers/HUD/dialog, fires
 * bridge unlocks, and owns save/load.
 */
const GIVER_RADIUS = 5;

export interface CampaignDeps {
  scene: THREE.Scene;
  world: RAPIER.World;
  bus: EventBus;
  city: CityScene;
  lanes: LaneGraph;
  catalog: CarCatalog;
  rng: Rng;
  hud: Hud;
  prompt: PromptLike;
  player: PlayerController;
  driving: DrivingSystem;
  heat: HeatDirector;
  cars: CarPhysics[];
  carVisuals: CarVisual[];
  batches: CarBatches;
  landmarks: readonly Landmark[];
  minimap: { blips: { x: number; z: number; color: string }[] } | null;
}

export class CampaignDirector {
  readonly manager: MissionManager;
  private readonly markers: MarkerRenderer;
  private readonly routeCars: RouteCarSystem;
  /** Mission vehicle id -> live car (m01 taxi etc). */
  private readonly missionCars = new Map<string, CarPhysics>();
  private readonly ctx: StepCtx & { routeCars: Map<string, never> };
  private wastedFlag = false;
  private bustedFlag = false;
  private introDolly = 0;
  private readonly unlockedBridges = new Set<string>();

  constructor(private readonly deps: CampaignDeps) {
    const docs: MissionDoc[] = [m01, m02, m03, m04, m05, m06].map((raw, i) =>
      validateMission(raw, `m0${i + 1}.json`),
    );
    this.routeCars = new RouteCarSystem(deps.world, deps.lanes, deps.catalog, deps.rng.derive('routecars'));
    this.markers = new MarkerRenderer(deps.scene);
    this.manager = new MissionManager(deps.bus, docs, (t, r) => this.resolveTarget(t, r), {
      onMissionStart: (doc) => this.onStart(doc),
      onMissionEnd: (doc) => this.onEnd(doc),
      onReward: (cash) => {
        deps.heat.wallet.add(cash);
        deps.hud.showToast(`+$${cash}`);
      },
      onUnlock: (which) => this.unlockBridge(which),
    });

    this.ctx = {
      dt: 0,
      playerX: 0,
      playerZ: 0,
      drivingVehicle: null,
      stars: 0,
      routeCars: this.routeCars.states as never,
      wasted: false,
      busted: false,
      destroyedVehicles: [],
      dialogSkip: false,
    };

    deps.bus.on('PLAYER_WASTED', () => (this.wastedFlag = true));
    deps.bus.on('PLAYER_BUSTED', () => (this.bustedFlag = true));
    deps.bus.on('MISSION_FAILED', (e) => deps.hud.showToast(`Mission failed: ${e.reason}`, 4));
    deps.bus.on('MISSION_COMPLETED', (e) => {
      const doc = docs.find((d) => d.id === e.id);
      deps.hud.showToast(`${doc?.title ?? e.id} complete`);
    });
  }

  /** Landmark or literal coordinates -> world point. */
  private resolveTarget(t: TargetRef, defaultRadius: number): ResolvedTarget {
    const radius = t.radius ?? defaultRadius;
    if (t.landmark) {
      const player = this.deps.player.currPos;
      let best: Landmark | null = null;
      let bestD = Infinity;
      for (const lm of this.deps.landmarks) {
        if (lm.kind !== t.landmark) continue;
        const d = Math.hypot(lm.x - player.x, lm.z - player.z);
        if (d < bestD) {
          bestD = d;
          best = lm;
        }
      }
      if (best) {
        // Stand clear of the footprint: rotated landmarks (the garage) put
        // their width along Z.
        const halfDepthZ = Math.abs(Math.sin(best.rotY)) > 0.5 ? best.w / 2 : best.d / 2;
        return { x: best.x, z: best.z + halfDepthZ + 4, radius };
      }
    }
    return { x: t.x ?? 0, z: t.z ?? 0, radius };
  }

  /**
   * escape_heat with grantStars arms the pursuit when the step begins —
   * otherwise "lose the police" completes instantly with no police.
   */
  private onStepArmed(): void {
    const doc = this.manager.activeDoc;
    if (!doc) return;
    const step = doc.steps[this.manager.stepIndex];
    if (step?.type === 'escape_heat' && step.grantStars && this.deps.heat.heat.stars < step.grantStars) {
      this.deps.heat.heat.setStars(step.grantStars);
    }
  }

  private onStart(doc: MissionDoc): void {
    this.deps.hud.setLetterbox(true);
    this.introDolly = 0;
    for (const rc of doc.routeCars ?? []) {
      const at = this.resolveTarget(rc.start, 6);
      this.routeCars.spawn(rc, at);
    }
    // Mission vehicles referenced by pickup_vehicle spawn at their target.
    for (const step of doc.steps) {
      if (step.type !== 'pickup_vehicle') continue;
      const spec = this.deps.catalog[step.archetype ?? 'taxi'];
      if (!spec || this.missionCars.has(step.vehicle)) continue;
      const at = this.resolveTarget(step.target, 6);
      const { car, visual } = spawnCar(
        this.deps.scene,
        this.deps.world,
        spec,
        { x: at.x, y: config.world.plateY + spec.body.height / 2 + 0.5, z: at.z + 3 },
        0,
        spec.palette[0]!,
      );
      this.deps.cars.push(car);
      this.deps.carVisuals.push(visual);
      this.missionCars.set(step.vehicle, car);
    }
  }

  private onEnd(_doc: MissionDoc): void {
    const d = this.deps;
    d.hud.setLetterbox(false);
    d.hud.setObjective('');
    d.hud.setTimer(null);
    d.hud.clearSubtitle();
    this.routeCars.clear(d.batches);
    // Despawn mission vehicles the player is not currently driving, so a
    // retry re-spawns one car rather than stacking duplicates.
    for (const car of this.missionCars.values()) {
      if (car === d.driving.drivingCar) continue;
      const idx = d.cars.indexOf(car);
      if (idx < 0) continue;
      d.cars.splice(idx, 1);
      const [visual] = d.carVisuals.splice(idx, 1);
      d.world.removeRigidBody(car.body);
      if (visual) {
        d.scene.remove(visual.root);
        disposeCarVisual(visual);
      }
    }
    this.missionCars.clear();
  }

  /** Live scripted-car states (debug overlay, dev probes). */
  get routeCarStates(): ReadonlyMap<string, { x: number; z: number; alive: boolean; distance: number }> {
    return this.routeCars.states;
  }

  /** Cars the abandoned-car pruner must never touch. */
  isMissionCar(car: CarPhysics): boolean {
    for (const mc of this.missionCars.values()) {
      if (mc === car) return true;
    }
    return false;
  }

  /** Esc during a mission abandons it (specs/06 fail route). */
  abandon(): void {
    if (this.manager.active) this.manager.fail('Abandoned');
  }

  private unlockBridge(which: 'bridge_norte' | 'bridge_puerto'): void {
    const key = which === 'bridge_norte' ? 'norte' : 'puerto';
    this.unlockedBridges.add(which);
    this.deps.city.openBridge(key);
    this.deps.hud.showToast(`${key === 'norte' ? 'Norte' : 'Puerto'} Bridge open`, 4);
  }

  update(dt: number, input: Input, simTime: number): void {
    const d = this.deps;
    const p = d.player.currPos;

    // Which mission vehicle (if any) is the player driving?
    const car = d.driving.drivingCar;
    let drivingVehicle: string | null | 'other' = null;
    if (car) {
      drivingVehicle = 'other';
      for (const [id, mc] of this.missionCars) {
        if (mc === car) {
          drivingVehicle = id;
          break;
        }
      }
    }

    this.ctx.dt = dt;
    this.ctx.playerX = p.x;
    this.ctx.playerZ = p.z;
    this.ctx.drivingVehicle = drivingVehicle;
    this.ctx.stars = d.heat.heat.stars;
    this.ctx.wasted = this.wastedFlag;
    this.ctx.busted = this.bustedFlag;
    // Route-car kills plus any mission vehicle that has been wrecked.
    const destroyed = this.routeCars.drainDestroyed();
    for (const [id, mc] of this.missionCars) {
      if (mc.destroyed && !destroyed.includes(id)) destroyed.push(id);
    }
    this.ctx.destroyedVehicles = destroyed;
    // E skips dialog ONLY while dialog is on screen — otherwise it must
    // stay available for entering cars and other interactions.
    const dialogOnScreen =
      this.manager.introPlaying || this.manager.runtime instanceof DialogStep;
    this.ctx.dialogSkip = dialogOnScreen && input.consumePressed('interact');
    this.wastedFlag = false;
    this.bustedFlag = false;

    // Scripted cars run at their doc's speed multiplier.
    const speedMul = this.manager.activeDoc?.routeCars?.[0]?.speedMul ?? 1;
    this.routeCars.update(dt, simTime, p.x, p.z, car, speedMul, d.batches);

    const stepBefore = this.manager.stepIndex;
    const activeBefore = this.manager.active;
    this.manager.tick(this.ctx);
    if (this.manager.active && (this.manager.stepIndex !== stepBefore || !activeBefore)) {
      this.onStepArmed();
    }

    // Giver interaction when idle. Standing at a car door means you want
    // the car — the giver only claims E when no vehicle is in reach.
    let giverMarker: ResolvedTarget | null = null;
    if (!this.manager.active && !car) {
      const next = this.manager.available()[0];
      if (next) {
        const at = this.resolveTarget({ landmark: next.giver.landmark }, GIVER_RADIUS);
        giverMarker = at;
        // Standing inside the marker means you want the mission — missions
        // routinely end with a car parked on the next giver's doorstep, and
        // car-priority there would lock the campaign out. Step outside the
        // marker to take that car instead.
        const giverDist = Math.hypot(p.x - at.x, p.z - at.z);
        if (giverDist <= at.radius + 2) {
          d.prompt.show(`E — start "${next.title}"`);
          if (input.consumePressed('interact')) this.manager.start(next);
        }
      }
    }

    // HUD: objective, timer, dialog subtitles, intro letterbox.
    if (this.manager.active) {
      const intro = this.manager.introDialog;
      if (this.manager.introPlaying && intro) {
        this.introDolly += dt;
        const line = intro.lines[intro.lineIndex()];
        if (line) d.hud.setSubtitle(line.speaker, line.line);
        d.hud.setObjective('');
      } else {
        d.hud.setLetterbox(false);
        const runtime = this.manager.runtime;
        if (runtime instanceof DialogStep) {
          const line = runtime.lines[runtime.lineIndex()];
          if (line) d.hud.setSubtitle(line.speaker, line.line);
          d.hud.setObjective('');
        } else if (runtime) {
          d.hud.clearSubtitle();
          d.hud.setObjective(runtime.objective);
          d.hud.setTimer(runtime.timer());
        }
      }
    }

    const objectiveMarker = this.manager.runtime?.marker() ?? null;
    this.markers.update(dt, giverMarker, objectiveMarker);

    // Minimap blips: objective, giver, and any scripted car being tailed.
    const blips = d.minimap?.blips;
    if (blips) {
      blips.length = 0;
      if (objectiveMarker) blips.push({ x: objectiveMarker.x, z: objectiveMarker.z, color: '#ff8c42' });
      if (giverMarker) blips.push({ x: giverMarker.x, z: giverMarker.z, color: '#ffd23e' });
      for (const state of this.routeCars.states.values()) {
        if (state.alive) blips.push({ x: state.x, z: state.z, color: '#7fd6d0' });
      }
    }
  }

  /** Pause-menu save (specs/01 shape). */
  save(): boolean {
    const d = this.deps;
    const p = d.player.currPos;
    const data: SaveData = {
      version: 1,
      seed: d.city.data.seed,
      money: d.heat.wallet.money,
      missionFlags: { ...this.manager.flags },
      activeMission: null, // saves happen outside active missions
      unlockedBridges: [...this.unlockedBridges],
      ownedCars: [],
      playerPos: [p.x, p.y, p.z],
      hour: 0,
      collectibles: [],
      hp: d.heat.health.hp,
      armor: d.heat.health.armor,
      pistolOwned: d.heat.weapons.pistolOwned,
      ammo: d.heat.weapons.ammo + d.heat.weapons.magazine,
    };
    return writeSave(data);
  }

  load(): boolean {
    const data = readSave();
    if (!data) return false;
    const d = this.deps;
    // A different city cannot host these coordinates or landmarks.
    if (data.seed !== d.city.data.seed) return false;
    // Loading tears down any mission in flight before restoring state.
    if (this.manager.active) this.manager.fail('Loaded a save');
    for (const which of this.unlockedBridges) void which;
    for (const key of Object.keys(this.manager.flags)) delete this.manager.flags[key];
    Object.assign(this.manager.flags, data.missionFlags);
    d.heat.wallet.money = data.money;
    d.heat.health.hp = data.hp;
    d.heat.health.armor = data.armor;
    d.heat.weapons.pistolOwned = data.pistolOwned;
    d.heat.weapons.ammo = data.ammo;
    for (const bridge of data.unlockedBridges) {
      if (this.unlockedBridges.has(bridge)) continue; // already open
      if (bridge === 'bridge_norte' || bridge === 'bridge_puerto') this.unlockBridge(bridge);
    }
    d.player.teleport(data.playerPos[0], data.playerPos[1], data.playerPos[2]);
    return true;
  }

  get bridges(): string[] {
    return [...this.unlockedBridges];
  }
}
