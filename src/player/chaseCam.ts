import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { castSphereStatic } from '../core/physicsQueries';
import type { CarPhysics } from '../vehicles/carPhysics';

/**
 * In-car cameras (specs/03): spring-arm chase cam with speed look-ahead and
 * FOV widening, plus a rigid hood cam on C. Fixed-step logic, interpolated
 * apply, sphere-cast so the arm never enters geometry.
 */
export class ChaseCamera {
  mode: 'chase' | 'hood' = 'chase';

  private readonly smoothed = new THREE.Vector3();
  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();
  private readonly prevTarget = new THREE.Vector3();
  private readonly currTarget = new THREE.Vector3();
  private prevFov: number = config.chaseCam.fovDeg;
  private currFov: number = config.chaseCam.fovDeg;

  private readonly _lerp = new THREE.Vector3();
  private readonly _dir = { x: 0, y: 0, z: 0 };
  private readonly ball: RAPIER.Ball;
  private initialized = false;

  constructor(private readonly world: RAPIER.World) {
    this.ball = new RAPIER.Ball(config.chaseCam.collisionRadius);
  }

  toggle(): void {
    this.mode = this.mode === 'chase' ? 'hood' : 'chase';
    // Camera toggles are cuts: re-seed so the spring arm never swoops in
    // from wherever the other mode left it.
    this.initialized = false;
  }

  update(car: CarPhysics, dt: number): void {
    const c = config.chaseCam;
    const yaw = car.headingYaw;
    const hoodX = Math.sin(yaw);
    const hoodZ = Math.cos(yaw);
    const pos = car.currPos;
    const speed = Math.abs(car.speed);

    this.prevPos.copy(this.currPos);
    this.prevTarget.copy(this.currTarget);
    this.prevFov = this.currFov;

    if (this.mode === 'hood') {
      this.currPos.set(
        pos.x + hoodX * c.hoodForward,
        pos.y + c.hoodUp,
        pos.z + hoodZ * c.hoodForward,
      );
      this.currTarget.set(pos.x + hoodX * 30, pos.y + c.hoodUp, pos.z + hoodZ * 30);
    } else {
      const desiredX = pos.x - hoodX * c.back;
      const desiredY = pos.y + c.up;
      const desiredZ = pos.z - hoodZ * c.back;
      if (!this.initialized) this.smoothed.set(desiredX, desiredY, desiredZ);
      const blend = Math.min(1, c.smoothingHz * dt);
      this.smoothed.x += (desiredX - this.smoothed.x) * blend;
      this.smoothed.y += (desiredY - this.smoothed.y) * blend;
      this.smoothed.z += (desiredZ - this.smoothed.z) * blend;

      // Boom cast from the car body toward the smoothed position.
      const dx = this.smoothed.x - pos.x;
      const dy = this.smoothed.y - pos.y;
      const dz = this.smoothed.z - pos.z;
      const len = Math.hypot(dx, dy, dz);
      let dist = len;
      if (len > 1e-4) {
        this._dir.x = dx / len;
        this._dir.y = dy / len;
        this._dir.z = dz / len;
        const toi = castSphereStatic(this.world, this.ball, pos, this._dir, len, car.body);
        if (toi !== null) dist = Math.max(c.minBoom, toi - c.collisionPad);
      }
      const s = len > 1e-4 ? dist / len : 1;
      this.currPos.set(pos.x + dx * s, pos.y + dy * s, pos.z + dz * s);

      const ahead = c.lookAheadSeconds * speed;
      this.currTarget.set(pos.x + hoodX * ahead, pos.y + 0.6, pos.z + hoodZ * ahead);
    }

    const t = Math.min(1, speed / car.spec.topSpeed);
    this.currFov = c.fovDeg + (c.fovAtTopSpeedDeg - c.fovDeg) * t;

    if (!this.initialized) {
      this.prevPos.copy(this.currPos);
      this.prevTarget.copy(this.currTarget);
      this.prevFov = this.currFov;
      this.initialized = true;
    }
  }

  /** Re-seed on entering a car so the arm does not swing across the map. */
  reset(): void {
    this.initialized = false;
  }

  apply(camera: THREE.PerspectiveCamera, alpha: number): void {
    this._lerp.lerpVectors(this.prevPos, this.currPos, alpha);
    camera.position.copy(this._lerp);
    this._lerp.lerpVectors(this.prevTarget, this.currTarget, alpha);
    camera.lookAt(this._lerp);
    const fov = this.prevFov + (this.currFov - this.prevFov) * alpha;
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}
