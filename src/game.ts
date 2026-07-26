import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from './config';
import { EventBus } from './core/events';
import { Input } from './core/input';
import { lerpAngle } from './core/mathUtils';
import { Rng, resolveSeed } from './core/rng';
import { GameClock } from './core/time';
import { animateWalk, buildHumanoidRig, type HumanoidRig } from './npc/rig';
import { OrbitShoulderCamera } from './player/camera';
import { PlayerController } from './player/controller';
import { DebugOverlay, makeEmptyStats } from './ui/debugOverlay';
import { showFatal } from './ui/fatal';
import { buildTestSlab } from './world/testSlab';

/**
 * Root game object: owns the loop, renderer, physics world, and core services.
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

  readonly player: PlayerController;
  private readonly playerRig: HumanoidRig;
  private readonly camRig: OrbitShoulderCamera;

  readonly stats = makeEmptyStats();
  private readonly overlay: DebugOverlay;

  private readonly _feet = new THREE.Vector3();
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

    this.physics = new RAPIER.World({ x: 0, y: config.physics.gravityY, z: 0 });
    this.physics.timestep = this.clock.stepSeconds;

    if (config.scenes.testSlab) buildTestSlab(this.scene, this.physics);

    const [sx, sy, sz] = config.scaffold.playerSpawn;
    this.player = new PlayerController(this.physics, { x: sx, y: sy, z: sz });
    this.playerRig = buildHumanoidRig(config.player.colors);
    this.scene.add(this.playerRig.root);
    this.camRig = new OrbitShoulderCamera(this.physics, this.player.body);
    // Seed the camera buffers now: the first rendered frame may precede the
    // first fixed step, and it must not render from an uninitialized origin.
    this.feetOf(this.player.currPos, this._feet);
    this.camRig.update(this.input, this._feet);

    this.overlay = new DebugOverlay(document.body);
    this.input.attach(window);

    canvas.addEventListener('click', () => {
      try {
        // Chrome returns a promise here despite the void typing; a rejection
        // (esc'd lock, sandboxed frame) must not surface as a console error.
        const p = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        p?.catch?.(() => {});
      } catch {
        // Pointer lock unavailable — mouse look still works unlocked.
      }
    });

    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  start(): void {
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.rafId);
    this.input.detach(window);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private readonly frame = (now: number): void => {
    try {
      const deltaMs = now - this.lastFrameTime;
      this.lastFrameTime = now;

      this.clock.tick(deltaMs, this.fixedUpdate);

      // UI edges live at frame rate so they work while paused (F3 must
      // always work; the M7 pause menu reads Escape the same way).
      if (this.input.framePressed('debugOverlay')) this.overlay.toggle();
      // While paused no fixed step consumes edges — drop them so a stray
      // keypress during a pause does not replay as an action on resume.
      if (this.clock.paused || this.clock.timescale === 0) this.input.endStep();

      this.render(this.clock.alpha);
      this.input.endFrame();

      this.rafId = requestAnimationFrame(this.frame);
    } catch (err) {
      // Last resort (specs/01 error policy): never a silently frozen page.
      console.error(err);
      this.stop();
      showFatal(
        'Sundown City hit an unexpected error and stopped. Reload the page to continue; details are in the browser console.',
      );
    }
  };

  private readonly fixedUpdate = (dt: number): void => {
    // Spec update order: input -> player -> (vehicles/traffic/peds/police/
    // missions as milestones land) -> physics -> cameras.
    this.player.update(dt, this.input, this.camRig.yaw);
    this.physics.step();

    this.feetOf(this.player.currPos, this._feet);
    this.camRig.update(this.input, this._feet);

    // Edge state is consumed at fixed-step granularity — see core/input.ts.
    this.input.endStep();
  };

  private render(alpha: number): void {
    // Player rig follows the interpolated capsule, origin at the feet.
    this._feet.lerpVectors(this.player.prevPos, this.player.currPos, alpha);
    this._feet.y -= PlayerController.centerToFeet;
    this.playerRig.root.position.copy(this._feet);
    this.playerRig.root.rotation.y = lerpAngle(this.player.prevYaw, this.player.currYaw, alpha);
    animateWalk(this.playerRig, this.player.walkPhase, this.player.moveIntensity);

    this.camRig.apply(this.camera, alpha);

    this.renderer.render(this.scene, this.camera);

    this.stats.fps = this.clock.fps;
    this.stats.frameMs = this.clock.frameMs;
    this.stats.drawCalls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
    this.stats.bodies = this.physics.bodies.len();
    this.overlay.update(this.stats, this.clock.frameMs);

    if (!this.readyFired) {
      // Pre-M3: ready after the first rendered frame. From M3 this waits for
      // the initial chunk radius instead.
      this.readyFired = true;
      window.__WORLD_READY = true;
      this.bus.emit('WORLD_READY');
    }
  }

  /** Capsule center -> feet position, allocation-free. */
  private feetOf(center: THREE.Vector3, out: THREE.Vector3): void {
    out.copy(center);
    out.y -= PlayerController.centerToFeet;
  }

  private readonly onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  };

  private readonly onVisibility = (): void => {
    this.clock.paused = document.hidden;
    if (!document.hidden) this.lastFrameTime = performance.now();
  };
}
