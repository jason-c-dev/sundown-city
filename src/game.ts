import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import carsJson from '../content/cars.json';
import { EngineVoice } from './audio/engine';
import { Mixer } from './audio/mixer';
import { Sfx } from './audio/sfx';
import { config } from './config';
import { EventBus } from './core/events';
import { Input } from './core/input';
import { lerpAngle } from './core/mathUtils';
import { Rng, resolveSeed } from './core/rng';
import { GameClock } from './core/time';
import { animateWalk, buildHumanoidRig, type HumanoidRig } from './npc/rig';
import { OrbitShoulderCamera } from './player/camera';
import { ChaseCamera } from './player/chaseCam';
import { PlayerController } from './player/controller';
import { DrivingSystem } from './player/driving';
import { DebugOverlay, makeEmptyStats } from './ui/debugOverlay';
import { showFatal } from './ui/fatal';
import { Minimap } from './ui/minimap';
import { Prompt } from './ui/prompt';
import { PedSystem } from './npc/peds';
import { HeatDirector } from './systems/heatDirector';
import { CampaignDirector } from './systems/campaign';
import { Hud } from './ui/hud';
import { ScreenFx } from './ui/screenFx';
import { disposeCarVisual, poseWheels, type CarVisual } from './vehicles/carFactory';
import { validateCarCatalog } from './vehicles/carSpec';
import { IDLE_CONTROLS, type CarPhysics } from './vehicles/carPhysics';
import { ParkingSystem } from './vehicles/parking';
import { spawnCar } from './vehicles/spawn';
import { TrafficSystem } from './vehicles/traffic';
import { CarBatches } from './vehicles/trafficRender';
import { loadSpawnTables } from './world/gen/spawnTables';
import { lightStateFor } from './world/laneGraph';
import { bridgesForcedOpen, CityScene } from './world/cityScene';
import { spawnPoint } from './world/gen/landmarks';
import { DayNight, resolveStartHour } from './world/sky';
import { buildTestSlab } from './world/testSlab';

/**
 * Root game object: owns the loop, renderer, physics world, and systems.
 * Fixed update order (specs/01): input -> player -> vehicles(player car) ->
 * traffic -> peds -> police/heat -> missions -> physics step -> cameras ->
 * audio -> HUD state. Render happens after, interpolated by clock.alpha.
 * RAPIER.init() must have resolved before constructing (main.ts does this).
 */
export class Game {
  readonly bus = new EventBus();
  readonly clock = new GameClock();
  readonly input = new Input();
  readonly seed: number;
  readonly rng: Rng;

  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly physics: RAPIER.World;

  readonly city: CityScene | null = null;
  readonly dayNight: DayNight | null = null;
  private readonly minimap: Minimap | null = null;
  readonly traffic: TrafficSystem | null = null;
  readonly pedsSys: PedSystem | null = null;
  private readonly parkingSys: ParkingSystem | null = null;
  private readonly batches: CarBatches | null = null;
  readonly heatDirector: HeatDirector | null = null;
  readonly campaign: CampaignDirector | null = null;
  private readonly screenFx: ScreenFx;
  private readonly hud: Hud;
  /** Shared simulation clock (traffic light phases). */
  private simTime = 0;

  readonly player: PlayerController;
  readonly driving: DrivingSystem;
  readonly cars: CarPhysics[] = [];
  private readonly carVisuals: CarVisual[] = [];
  private readonly playerRig: HumanoidRig;
  private readonly camRig: OrbitShoulderCamera;
  private readonly chaseCam: ChaseCamera;
  private readonly prompt: Prompt;

  private readonly mixer = new Mixer();
  private readonly engineVoice: EngineVoice;
  private readonly sfxBank: Sfx;

  readonly stats = makeEmptyStats();
  private readonly overlay: DebugOverlay;

  private readonly _feet = new THREE.Vector3();
  private readonly _qa = new THREE.Quaternion();
  private readonly _qb = new THREE.Quaternion();
  private readonly _mouseScratch = { x: 0, y: 0 };
  private pointerLockGrab = false;
  private rafId = 0;
  private lastFrameTime = 0;
  private readyFired = false;

  constructor(canvas: HTMLCanvasElement) {
    this.seed = resolveSeed(window.location.search, config.world.seedDefault);
    this.rng = new Rng(this.seed);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, config.render.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.screenFx = new ScreenFx(document.body, canvas);
    this.hud = new Hud(document.body);

    this.scene.background = new THREE.Color(config.render.clearColor);

    this.camera = new THREE.PerspectiveCamera(
      config.render.fovDeg,
      window.innerWidth / window.innerHeight,
      config.render.nearPlane,
      config.render.farPlane,
    );

    const hemi = new THREE.HemisphereLight(
      config.render.hemiSkyColor,
      config.render.hemiGroundColor,
      config.render.hemiIntensity,
    );
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(config.render.sunColor, config.render.sunIntensity);
    sun.position.set(...config.render.sunPosition);
    sun.castShadow = true;
    sun.shadow.mapSize.set(config.render.shadowMapSize, config.render.shadowMapSize);
    const frustum = config.render.shadowFrustum;
    sun.shadow.camera.left = -frustum;
    sun.shadow.camera.right = frustum;
    sun.shadow.camera.top = frustum;
    sun.shadow.camera.bottom = -frustum;
    sun.shadow.camera.far = config.render.shadowFar;
    this.scene.add(sun);
    this.scene.add(sun.target);

    this.physics = new RAPIER.World({ x: 0, y: config.physics.gravityY, z: 0 });
    this.physics.timestep = this.clock.stepSeconds;

    const catalog = validateCarCatalog(carsJson as unknown);
    const sedan = catalog['sedan'];
    if (!sedan) throw new Error('content/cars.json: missing required "sedan" archetype');

    let spawn: { x: number; y: number; z: number };
    if (config.scenes.city) {
      this.city = new CityScene(this.scene, this.physics, this.seed);
      const sp = spawnPoint(this.city.data.landmarks);
      spawn = { x: sp.x, y: config.world.plateY + 1.2, z: sp.z };
      this.dayNight = new DayNight(
        this.scene,
        sun,
        hemi,
        this.bus,
        resolveStartHour(window.location.search),
      );
      this.minimap = new Minimap(document.body, this.city.data.network);
      if (bridgesForcedOpen(window.location.search)) {
        this.city.openBridge('norte');
        this.city.openBridge('puerto');
      }
      const carRng = this.rng.derive('starter-car');
      // Park on the nearest lane, far enough from the garage giver marker
      // that E is never ambiguous between "start mission" and "enter car".
      const lane = this.city.data.lanes.nearestLane(spawn.x, spawn.z);
      const carSpot = { x: spawn.x + 2.5, z: spawn.z + 9 };
      let carYaw = 0.35;
      if (lane) {
        const p = { x: 0, z: 0 };
        const t = Math.min(1, Math.max(0, lane.t + 14 / Math.max(1, lane.edge.length)));
        this.city.data.lanes.laneCenterAt(lane.edge, t, p);
        carSpot.x = p.x;
        carSpot.z = p.z;
        const a = this.city.data.lanes.nodes[lane.edge.from]!;
        const b = this.city.data.lanes.nodes[lane.edge.to]!;
        carYaw = Math.atan2(b.x - a.x, b.z - a.z);
      }
      const { car, visual } = spawnCar(
        this.scene,
        this.physics,
        sedan,
        { x: carSpot.x, y: config.world.plateY + 1.0, z: carSpot.z },
        carYaw,
        carRng.pick(sedan.palette),
      );
      this.cars.push(car);
      this.carVisuals.push(visual);

      // M4: living streets.
      const tables = loadSpawnTables();
      this.batches = new CarBatches(this.scene, catalog, config.traffic.batchCapacityPer);
      this.traffic = new TrafficSystem(
        this.physics,
        this.city.data.lanes,
        tables,
        catalog,
        this.rng.derive('traffic'),
        this.bus,
        35,
      );
      this.pedsSys = new PedSystem(
        this.scene,
        this.physics,
        this.city.data.sidewalks,
        tables,
        this.rng.derive('peds'),
        this.bus,
      );
      this.parkingSys = new ParkingSystem(
        this.physics,
        this.city.data.parkedSlots,
        tables,
        catalog,
        this.rng,
        this.batches,
        35,
      );
      this.traffic.onHonk = (pitch) => this.sfxBank.playHornBurst(pitch);
      this.traffic.onDriverFlee = (x, z, tx, tz) => this.pedsSys?.spawnFleeing(x, z, tx, tz);
    } else {
      const slab = buildTestSlab(this.scene, this.physics, catalog, this.rng);
      this.cars.push(...slab.cars);
      this.carVisuals.push(...slab.carVisuals);
      const [sx, sy, sz] = config.scaffold.playerSpawn;
      spawn = { x: sx, y: sy, z: sz };
    }

    this.player = new PlayerController(this.physics, spawn);
    this.playerRig = buildHumanoidRig(config.player.colors);
    this.scene.add(this.playerRig.root);

    this.camRig = new OrbitShoulderCamera(this.physics, this.player.body);
    this.chaseCam = new ChaseCamera(this.physics);
    this.feetOf(this.player.currPos, this._feet);
    this.camRig.update(this.input, this._feet);

    this.driving = new DrivingSystem(this.physics, this.bus);
    this.prompt = new Prompt(document.body);

    // M5: the crime loop (needs player/driving/camera systems above).
    if (this.city && this.traffic && this.pedsSys && this.batches) {
      this.heatDirector = new HeatDirector({
        scene: this.scene,
        world: this.physics,
        bus: this.bus,
        lanes: this.city.data.lanes,
        catalog,
        rng: this.rng.derive('heat'),
        mixer: this.mixer,
        landmarks: this.city.data.landmarks,
        screenFx: this.screenFx,
        prompt: this.prompt,
        player: this.player,
        driving: this.driving,
        camRig: this.camRig,
        camera: this.camera,
        peds: this.pedsSys,
        traffic: this.traffic,
        batches: this.batches,
        cars: this.cars,
        carVisuals: this.carVisuals,
      });

      // M6: the campaign.
      this.campaign = new CampaignDirector({
        scene: this.scene,
        world: this.physics,
        bus: this.bus,
        city: this.city,
        lanes: this.city.data.lanes,
        catalog,
        rng: this.rng.derive('campaign'),
        hud: this.hud,
        prompt: this.prompt,
        player: this.player,
        driving: this.driving,
        heat: this.heatDirector,
        cars: this.cars,
        carVisuals: this.carVisuals,
        batches: this.batches,
        landmarks: this.city.data.landmarks,
        minimap: this.minimap,
      });
      const missionParam = new URLSearchParams(window.location.search).get('mission');
      if (missionParam) {
        // ?mission=mNN: flag every earlier mission done so the giver is live.
        const n = Number(missionParam.replace(/^m/, ''));
        for (let i = 1; i < n; i++) this.campaign.manager.flags[`m0${i}`] = 'done';
      }
    }

    this.engineVoice = new EngineVoice(this.mixer);
    this.sfxBank = new Sfx(this.mixer);
    this.mixer.attachAutoUnlock(window);

    this.bus.on('PLAYER_ENTERED_CAR', () => this.chaseCam.reset());
    this.bus.on('PLAYER_EXITED_CAR', () => {
      this.camRig.reset();
      this.camRig.yaw = this.player.currYaw + Math.PI;
    });

    this.overlay = new DebugOverlay(document.body);
    this.input.attach(window);

    canvas.addEventListener('click', () => {
      try {
        if (document.pointerLockElement !== canvas) this.pointerLockGrab = true;
        const p = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        p?.catch?.(() => {});
      } catch {
        // Pointer lock unavailable — mouse look still works unlocked.
      }
    });
    if (this.heatDirector) {
      this.heatDirector.consumeAttackSuppression = () => {
        const grabbed = this.pointerLockGrab;
        this.pointerLockGrab = false;
        return grabbed;
      };
    }

    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);

    if (this.city) {
      this.city.chunks.trackInitialLoad(spawn.x, spawn.z, () => {
        this.readyFired = true;
        window.__WORLD_READY = true;
        this.bus.emit('WORLD_READY');
      });
    }
  }

  start(): void {
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.rafId);
    this.mixer.suspend();
    this.input.detach(window);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private readonly frame = (now: number): void => {
    try {
      const deltaMs = now - this.lastFrameTime;
      this.lastFrameTime = now;

      this.clock.tick(deltaMs, this.fixedUpdate);

      if (this.input.framePressed('debugOverlay')) this.overlay.toggle();
      if (this.clock.paused || this.clock.timescale === 0) this.input.endStep();

      // Chunk baking runs at render cadence inside its ms budget.
      this.city?.chunks.process(config.chunks.frameBudgetMs);

      this.render(this.clock.alpha);
      this.input.endFrame();

      this.rafId = requestAnimationFrame(this.frame);
    } catch (err) {
      console.error(err);
      this.stop();
      showFatal(
        'Sundown City hit an unexpected error and stopped. Reload the page to continue; details are in the browser console.',
      );
    }
  };

  private carPruneTimer = 0;

  /** Live vehicles are precious: keep at most 3, pruning far abandoned ones. */
  private pruneAbandonedCars(dt: number): void {
    this.carPruneTimer -= dt;
    if (this.carPruneTimer > 0 || this.cars.length <= 3) return;
    this.carPruneTimer = 2;
    let farIdx = -1;
    let farD = 200; // only prune beyond 200 m
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i]!;
      if (car === this.driving.drivingCar) continue;
      // Mission vehicles are never pruned — deleting one soft-locks the run.
      if (this.campaign?.isMissionCar(car)) continue;
      const d = Math.hypot(car.currPos.x - this.player.currPos.x, car.currPos.z - this.player.currPos.z);
      if (d > farD) {
        farD = d;
        farIdx = i;
      }
    }
    if (farIdx < 0) return;
    const [car] = this.cars.splice(farIdx, 1);
    const [visual] = this.carVisuals.splice(farIdx, 1);
    if (car) this.physics.removeRigidBody(car.body);
    if (visual) {
      this.scene.remove(visual.root);
      disposeCarVisual(visual);
    }
  }

  private readonly fixedUpdate = (dt: number): void => {
    this.simTime += dt;
    this.prompt.beginStep();
    this.pruneAbandonedCars(dt);

    // Priority E-key interactions: mission givers/dialog, then shops.
    this.campaign?.update(dt, this.input, this.simTime);
    this.heatDirector?.handlePriorityInteractions(this.input);

    if (!this.driving.isDriving) {
      this.player.update(dt, this.input, this.camRig.yaw);
      if (!this.heatDirector?.tryCarjack(this.input)) this.maybeStealParked();
    }
    const steppedByDriving = this.driving.drivingCar;
    this.driving.update(dt, this.input, this.player, this.cars, this.prompt);
    if (this.driving.isDriving && this.input.pressed('cameraToggle')) this.chaseCam.toggle();

    for (const car of this.cars) {
      if (car !== steppedByDriving) car.update(dt, IDLE_CONTROLS);
    }

    // Living streets (spec order: traffic then peds, before physics).
    const viewYaw = this.driving.drivingCar
      ? this.driving.drivingCar.headingYaw
      : this.camRig.yaw + Math.PI;
    const hour = this.dayNight?.hour ?? 12;
    if (this.traffic && this.batches) {
      this.traffic.update(
        dt,
        this.player.currPos.x,
        this.player.currPos.z,
        viewYaw,
        hour,
        this.simTime,
        this.driving.drivingCar,
        this.batches,
      );
    }
    this.pedsSys?.update(
      dt,
      this.player.currPos.x,
      this.player.currPos.z,
      viewYaw,
      hour,
      this.simTime,
      this.driving.drivingCar,
    );
    this.city?.updateTrafficLamps(lightStateFor(0, this.simTime), lightStateFor(1, this.simTime));

    // The crime loop: police are real cars and must step before physics.
    this.heatDirector?.update(dt, this.input, !this.driving.isDriving);

    this.physics.step();

    const car = this.driving.drivingCar;
    if (car) {
      this.chaseCam.update(car, dt);
      this.input.consumeMouseDelta(this._mouseScratch);
    } else {
      this.feetOf(this.player.currPos, this._feet);
      this.camRig.update(this.input, this._feet);
    }

    if (this.city && this.dayNight) {
      this.city.chunks.update(this.player.currPos.x, this.player.currPos.z, car !== null);
      this.dayNight.update(dt, this.player.currPos);
      this.city.setNightGlow(this.dayNight.lightsOn);
    }

    this.engineVoice.update(
      dt,
      car?.speed ?? 0,
      car?.spec.topSpeed ?? 30,
      car !== null && this.input.down('moveForward'),
      car !== null,
    );
    this.sfxBank.setHorn(car !== null && this.input.down('horn'), car?.spec.hornPitch ?? 1);

    this.input.endStep();
  };

  private render(alpha: number): void {
    const drivingNow = this.driving.isDriving;
    this.playerRig.root.visible = !drivingNow;
    if (!drivingNow) {
      this._feet.lerpVectors(this.player.prevPos, this.player.currPos, alpha);
      this._feet.y -= PlayerController.centerToFeet;
      this.playerRig.root.position.copy(this._feet);
      this.playerRig.root.rotation.y = lerpAngle(this.player.prevYaw, this.player.currYaw, alpha);
      animateWalk(this.playerRig, this.player.walkPhase, this.player.moveIntensity);
    }

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const visual = this.carVisuals[i];
      if (!car || !visual) continue;
      visual.root.position.set(
        car.prevPos.x + (car.currPos.x - car.prevPos.x) * alpha,
        car.prevPos.y + (car.currPos.y - car.prevPos.y) * alpha,
        car.prevPos.z + (car.currPos.z - car.prevPos.z) * alpha,
      );
      this._qa.set(car.prevRot.x, car.prevRot.y, car.prevRot.z, car.prevRot.w);
      this._qb.set(car.currRot.x, car.currRot.y, car.currRot.z, car.currRot.w);
      visual.root.quaternion.slerpQuaternions(this._qa, this._qb, alpha);
      poseWheels(visual, car);
    }

    if (drivingNow) this.chaseCam.apply(this.camera, alpha);
    else this.camRig.apply(this.camera, alpha);

    const drivenCar = this.driving.drivingCar;
    this.minimap?.update(
      this.player.currPos.x,
      this.player.currPos.z,
      drivenCar ? drivenCar.headingYaw : this.camRig.yaw + Math.PI,
    );

    this.renderer.render(this.scene, this.camera);

    this.stats.fps = this.clock.fps;
    this.stats.frameMs = this.clock.frameMs;
    this.stats.drawCalls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
    this.stats.bodies = this.physics.bodies.len();
    if (this.city) {
      this.stats.chunk = this.city.chunks.currentChunk(this.player.currPos.x, this.player.currPos.z);
      this.stats.chunkQueue = this.city.chunks.queueLength;
    }
    this.stats.traffic = this.traffic?.activeCount ?? 0;
    this.stats.peds = this.pedsSys?.activeCount ?? 0;
    this.stats.police = this.heatDirector?.police.activeCount ?? 0;
    this.stats.heat = this.heatDirector?.heat.stars ?? 0;
    this.stats.mission = this.campaign?.manager.activeDoc
      ? `${this.campaign.manager.activeDoc.id}:${this.campaign.manager.stepIndex}`
      : '-';
    if (this.heatDirector) {
      this.hud.setStats(
        this.heatDirector.heat.stars,
        this.heatDirector.wallet.money,
        this.heatDirector.health.hp,
        this.heatDirector.weapons.pistolOwned
          ? this.heatDirector.weapons.magazine + this.heatDirector.weapons.ammo
          : null,
      );
    }
    this.hud.update(this.clock.frameMs / 1000);
    if (this.dayNight) this.stats.hour = this.dayNight.hour;
    this.overlay.update(this.stats, this.clock.frameMs);

    if (!this.readyFired && !this.city) {
      this.readyFired = true;
      window.__WORLD_READY = true;
      this.bus.emit('WORLD_READY');
    }
  }

  private feetOf(center: THREE.Vector3, out: THREE.Vector3): void {
    out.copy(center);
    out.y -= PlayerController.centerToFeet;
  }

  /**
   * E near a parked car with no live car in range: promote the instance to
   * a real vehicle so this same frame's pressed edge enters it (specs/03).
   */
  private maybeStealParked(): void {
    if (!this.parkingSys || !this.batches || !this.input.pressed('interact')) return;
    const px = this.player.currPos.x;
    const pz = this.player.currPos.z;
    const radius = config.vehicle.enterRadius;
    for (const car of this.cars) {
      if (Math.hypot(car.currPos.x - px, car.currPos.z - pz) <= radius + car.spec.body.width / 2) {
        return; // a real car is closer; DrivingSystem handles it
      }
    }
    const parked = this.parkingSys.nearestAvailable(px, pz, radius);
    if (!parked) return;
    this.parkingSys.promote(parked, this.physics, this.batches);
    // Free unless a cop sees you (specs/03).
    this.heatDirector?.reportParkedTheft(parked.slot.x, parked.slot.z);
    const { car, visual } = spawnCar(
      this.scene,
      this.physics,
      parked.spec,
      {
        x: parked.slot.x,
        y: config.world.plateY + parked.spec.body.height / 2 + 0.4,
        z: parked.slot.z,
      },
      parked.slot.rotY,
      parked.color,
    );
    this.cars.push(car);
    this.carVisuals.push(visual);
  }

  private readonly onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  };

  private readonly onVisibility = (): void => {
    this.clock.paused = document.hidden;
    if (document.hidden) {
      this.mixer.suspend();
    } else {
      this.lastFrameTime = performance.now();
      this.mixer.unlock();
    }
  };
}
