import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from './config';
import { EventBus } from './core/events';
import { Input } from './core/input';
import { Rng, resolveSeed } from './core/rng';
import { GameClock } from './core/time';
import { DebugOverlay, makeEmptyStats } from './ui/debugOverlay';
import { showFatal } from './ui/fatal';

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

  readonly stats = makeEmptyStats();
  private readonly overlay: DebugOverlay;

  // M0 scaffold scene: a logic-animated spinning cube (proves interpolation)
  // and a falling cube (proves the physics pipeline). Both replaced at M1.
  private readonly spinCube: THREE.Mesh;
  private spinPrev = 0;
  private spinCurr = 0;
  private readonly dropCube: THREE.Mesh;
  private readonly dropBody: RAPIER.RigidBody;
  private readonly dropPrevPos = new THREE.Vector3();
  private readonly dropCurrPos = new THREE.Vector3();
  private readonly dropPrevQuat = new THREE.Quaternion();
  private readonly dropCurrQuat = new THREE.Quaternion();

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
    this.camera.position.set(...config.scaffold.cameraPos);
    this.camera.lookAt(...config.scaffold.cameraLookAt);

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

    const { slabSize } = config.scaffold;
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(slabSize, 1, slabSize),
      new THREE.MeshLambertMaterial({ color: config.scaffold.slabColor }),
    );
    slab.position.y = -0.5;
    slab.receiveShadow = true;
    this.scene.add(slab);

    const spinSize = config.scaffold.spinCubeSize;
    this.spinCube = new THREE.Mesh(
      new THREE.BoxGeometry(spinSize, spinSize, spinSize),
      new THREE.MeshLambertMaterial({ color: config.scaffold.spinCubeColor }),
    );
    this.spinCube.position.set(0, config.scaffold.spinCubeY, 0);
    this.spinCube.castShadow = true;
    this.scene.add(this.spinCube);

    this.physics = new RAPIER.World({ x: 0, y: config.physics.gravityY, z: 0 });
    this.physics.timestep = this.clock.stepSeconds;

    const groundBody = this.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(slabSize / 2, 0.5, slabSize / 2).setTranslation(0, -0.5, 0),
      groundBody,
    );

    this.dropCube = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: config.scaffold.dropCubeColor }),
    );
    this.dropCube.castShadow = true;
    this.scene.add(this.dropCube);

    this.dropBody = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(...config.scaffold.dropCubeSpawn),
    );
    this.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setRestitution(config.scaffold.dropCubeRestitution),
      this.dropBody,
    );
    this.dropBody.setAngvel(config.scaffold.dropCubeAngvel, true);
    const t = this.dropBody.translation();
    this.dropCurrPos.set(t.x, t.y, t.z);
    this.dropPrevPos.copy(this.dropCurrPos);
    this.dropCube.position.copy(this.dropCurrPos);

    this.overlay = new DebugOverlay(document.body);
    this.input.attach(window);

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
      this.render(this.clock.alpha);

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
    // Spec update order: input first; systems slot in as milestones land.
    if (this.input.pressed('debugOverlay')) this.overlay.toggle();

    this.spinPrev = this.spinCurr;
    this.spinCurr += config.scaffold.cubeSpinRadPerSec * dt;

    this.dropPrevPos.copy(this.dropCurrPos);
    this.dropPrevQuat.copy(this.dropCurrQuat);
    this.physics.step();
    const t = this.dropBody.translation();
    const r = this.dropBody.rotation();
    this.dropCurrPos.set(t.x, t.y, t.z);
    this.dropCurrQuat.set(r.x, r.y, r.z, r.w);

    // Edge state is consumed at fixed-step granularity — see core/input.ts.
    this.input.endStep();
  };

  private render(alpha: number): void {
    this.spinCube.rotation.y = this.spinPrev + (this.spinCurr - this.spinPrev) * alpha;
    this.dropCube.position.lerpVectors(this.dropPrevPos, this.dropCurrPos, alpha);
    this.dropCube.quaternion.slerpQuaternions(this.dropPrevQuat, this.dropCurrQuat, alpha);

    this.renderer.render(this.scene, this.camera);

    this.stats.fps = this.clock.fps;
    this.stats.frameMs = this.clock.frameMs;
    this.stats.drawCalls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
    this.stats.bodies = this.physics.bodies.len();
    this.overlay.update(this.stats, this.clock.frameMs);

    if (!this.readyFired) {
      // M0: ready after the first rendered frame. From M3 this waits for the
      // initial chunk radius instead.
      this.readyFired = true;
      window.__WORLD_READY = true;
      this.bus.emit('WORLD_READY');
    }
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
