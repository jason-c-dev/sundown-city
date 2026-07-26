import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { castSphereStatic } from '../core/physicsQueries';
import type { Input } from '../core/input';

const DEG = Math.PI / 180;

/**
 * Orbit shoulder camera (specs/05): mouse look, pitch clamp, sphere-cast
 * toward the desired position so the lens never enters geometry. Logic runs
 * in the fixed step; position/target are double-buffered and interpolated
 * at render time.
 */
export class OrbitShoulderCamera {
  yaw = 0;
  private pitch = config.cameraOnFoot.initialPitchDeg * DEG;

  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();
  private readonly prevTarget = new THREE.Vector3();
  private readonly currTarget = new THREE.Vector3();

  private readonly _mouse = { x: 0, y: 0 };
  private readonly _lerpPos = new THREE.Vector3();
  private readonly _lerpTarget = new THREE.Vector3();
  private readonly ball: RAPIER.Ball;
  private readonly _dir = { x: 0, y: 0, z: 0 };
  private readonly _anchor = { x: 0, y: 0, z: 0 };
  private initialized = false;

  constructor(
    private readonly world: RAPIER.World,
    private readonly excludeBody: RAPIER.RigidBody,
  ) {
    this.ball = new RAPIER.Ball(config.cameraOnFoot.collisionRadius);
  }

  update(input: Input, playerFeet: THREE.Vector3): void {
    const c = config.cameraOnFoot;

    input.consumeMouseDelta(this._mouse);
    const sens = c.sensitivityRadPerPx * this.sensitivityScale;
    this.yaw -= this._mouse.x * sens;
    this.pitch += this._mouse.y * sens * (this.invertY ? -1 : 1);
    const minPitch = c.pitchMinDeg * DEG;
    const maxPitch = c.pitchMaxDeg * DEG;
    if (this.pitch < minPitch) this.pitch = minPitch;
    if (this.pitch > maxPitch) this.pitch = maxPitch;

    this.prevTarget.copy(this.currTarget);
    this.prevPos.copy(this.currPos);

    // Two-stage cast so no cast ever starts inside geometry. Stage 1: from
    // the player centerline (free space by construction — it is inside the
    // capsule's zone) toward the shoulder, clamping the shoulder offset when
    // a wall is close on the camera-right.
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    this._anchor.x = playerFeet.x;
    this._anchor.y = playerFeet.y + c.targetHeight;
    this._anchor.z = playerFeet.z;

    let shoulder: number = c.shoulderRight;
    this._dir.x = rightX;
    this._dir.y = 0;
    this._dir.z = rightZ;
    const shoulderHit = this.castStatic(this._anchor, this._dir, c.shoulderRight);
    if (shoulderHit !== null) shoulder = Math.max(0, shoulderHit - c.collisionPad);

    this.currTarget.set(
      this._anchor.x + rightX * shoulder,
      this._anchor.y,
      this._anchor.z + rightZ * shoulder,
    );

    // Stage 2: boom cast from the (now guaranteed-free) target to the
    // desired camera offset (pitch = elevation).
    const cosP = Math.cos(this.pitch);
    this._dir.x = Math.sin(this.yaw) * cosP;
    this._dir.y = Math.sin(this.pitch);
    this._dir.z = Math.cos(this.yaw) * cosP;

    let dist: number = c.distance;
    const boomHit = this.castStatic(this.currTarget, this._dir, c.distance);
    if (boomHit !== null) dist = Math.max(c.minBoom, boomHit - c.collisionPad);

    this.currPos.set(
      this.currTarget.x + this._dir.x * dist,
      this.currTarget.y + this._dir.y * dist,
      this.currTarget.z + this._dir.z * dist,
    );

    if (!this.initialized) {
      this.prevPos.copy(this.currPos);
      this.prevTarget.copy(this.currTarget);
      this.initialized = true;
    }
  }

  private castStatic(
    origin: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
    maxToi: number,
  ): number | null {
    return castSphereStatic(this.world, this.ball, origin, dir, maxToi, this.excludeBody);
  }

  /** Snap buffers on the next update (exiting a car, respawns). */
  reset(): void {
    this.initialized = false;
  }

  /** Aim mode (specs/05): FOV narrows 62 -> 50. */
  aiming = false;
  /** Settings (specs/07): mouse sensitivity multiplier and invert-Y. */
  sensitivityScale = 1;
  invertY = false;

  /** Apply the interpolated transform to the render camera. */
  apply(camera: THREE.PerspectiveCamera, alpha: number): void {
    this._lerpPos.lerpVectors(this.prevPos, this.currPos, alpha);
    this._lerpTarget.lerpVectors(this.prevTarget, this.currTarget, alpha);
    camera.position.copy(this._lerpPos);
    camera.lookAt(this._lerpTarget);
    // FOV: aim narrows to 50 (specs/05); otherwise the on-foot base.
    const targetFov = this.aiming ? 50 : config.render.fovDeg;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * 0.25;
      camera.updateProjectionMatrix();
    }
  }
}
