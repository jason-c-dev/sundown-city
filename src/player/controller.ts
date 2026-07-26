import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { rotateTowards } from '../core/mathUtils';
import { GROUP_ALL, GROUP_PLAYER, interactionGroups } from '../core/physicsGroups';
import type { Input } from '../core/input';

const DEG = Math.PI / 180;

/**
 * On-foot character controller (specs/05): Rapier kinematic capsule with
 * autostep, slope limit, and snap-to-ground. Runs in the fixed update BEFORE
 * the physics step (movement is computed against current geometry, applied
 * by the step). Positions are double-buffered for render interpolation.
 */
export class PlayerController {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;

  readonly prevPos = new THREE.Vector3();
  readonly currPos = new THREE.Vector3();
  prevYaw = 0;
  currYaw = 0;
  grounded = false;
  /** Advances with distance walked; drives the rig's walk cycle. */
  walkPhase = 0;
  /** 0..1 anim intensity (0 standing, 1 sprinting). */
  moveIntensity = 0;
  /** Aim mode slows movement (specs/05); the game sets this per step. */
  aiming = false;
  /** Landing speed of the last touchdown; consumer reads and clears. */
  landingImpact = 0;

  private velY = 0;
  private readonly horizVel = new THREE.Vector3();
  private readonly _desired = new THREE.Vector3();
  private readonly _move = new THREE.Vector3();
  /** While > 0, movement input is ignored (moving-exit tumble). */
  private controlLock = 0;

  /** Feet sit this far below the capsule center. */
  static readonly centerToFeet = config.player.capsuleHalfHeight + config.player.capsuleRadius;

  constructor(world: RAPIER.World, spawn: { x: number; y: number; z: number }) {
    const p = config.player;
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y, spawn.z),
    );
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(p.capsuleHalfHeight, p.capsuleRadius).setCollisionGroups(
        interactionGroups(GROUP_PLAYER, GROUP_ALL),
      ),
      this.body,
    );
    this.controller = world.createCharacterController(p.controllerOffset);
    this.controller.enableAutostep(p.stepHeight, p.stepMinWidth, true);
    this.controller.setMaxSlopeClimbAngle(p.maxSlopeClimbDeg * DEG);
    this.controller.setMinSlopeSlideAngle(p.minSlopeSlideDeg * DEG);
    this.controller.enableSnapToGround(p.snapToGroundDistance);
    this.controller.setApplyImpulsesToDynamicBodies(true);

    this.currPos.set(spawn.x, spawn.y, spawn.z);
    this.prevPos.copy(this.currPos);
  }

  /** cameraYaw makes WASD camera-relative (specs/05). */
  update(dt: number, input: Input, cameraYaw: number): void {
    const p = config.player;

    const locked = this.controlLock > 0;
    if (locked) this.controlLock -= dt;
    const ix = locked ? 0 : (input.down('moveRight') ? 1 : 0) - (input.down('moveLeft') ? 1 : 0);
    const iz = locked ? 0 : (input.down('moveBack') ? 1 : 0) - (input.down('moveForward') ? 1 : 0);
    const hasInput = ix !== 0 || iz !== 0;

    // Rotate stick space by camera yaw; camera forward is -Z at yaw 0.
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    this._desired.set(ix * cos + iz * sin, 0, iz * cos - ix * sin);
    if (hasInput) this._desired.normalize();

    const speed = this.aiming ? 3.0 : input.down('sprint') ? p.sprintSpeed : p.walkSpeed;
    // Jump BEFORE ground movement is applied: takeoff velocity is what you
    // actually had, not what this frame's keys command (a standing W+Space
    // must not launch at sprint speed).
    if (this.grounded && !locked && input.pressed('jump')) {
      this.velY = p.jumpSpeed;
      this.grounded = false;
    }
    if (this.grounded && locked) {
      // Tumbling along the ground: skid out with friction, don't stop dead.
      const friction = Math.min(1, p.tumbleGroundFriction * dt);
      this.horizVel.x -= this.horizVel.x * friction;
      this.horizVel.z -= this.horizVel.z * friction;
    } else if (this.grounded) {
      this.horizVel.set(this._desired.x * speed, 0, this._desired.z * speed);
    } else if (hasInput) {
      // Air control redirects momentum but never adds energy: post-blend speed
      // is capped at max(pre-blend speed, a small floor for standing jumps).
      // No input keeps momentum untouched — jump arcs never collapse.
      const preSpeed = Math.hypot(this.horizVel.x, this.horizVel.z);
      const blend = Math.min(1, p.airControl * dt);
      this.horizVel.x += (this._desired.x * speed - this.horizVel.x) * blend;
      this.horizVel.z += (this._desired.z * speed - this.horizVel.z) * blend;
      const postSpeed = Math.hypot(this.horizVel.x, this.horizVel.z);
      const cap = Math.max(preSpeed, p.airSpeedFloor);
      if (postSpeed > cap) {
        const scale = cap / postSpeed;
        this.horizVel.x *= scale;
        this.horizVel.z *= scale;
      }
    }

    this.velY += config.physics.gravityY * dt;
    if (this.velY < -p.terminalFallSpeed) this.velY = -p.terminalFallSpeed;

    // Snap-to-ground must not eat the ascent of a jump.
    if (this.velY > 0) this.controller.disableSnapToGround();
    else this.controller.enableSnapToGround(p.snapToGroundDistance);

    this._move.set(this.horizVel.x * dt, this.velY * dt, this.horizVel.z * dt);
    this.controller.computeColliderMovement(this.collider, this._move);
    const corrected = this.controller.computedMovement();

    this.prevPos.copy(this.currPos);
    this.currPos.x += corrected.x;
    this.currPos.y += corrected.y;
    this.currPos.z += corrected.z;
    this.body.setNextKinematicTranslation(this.currPos);

    const wasGrounded = this.grounded;
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && !wasGrounded && this.velY < 0) this.landingImpact = -this.velY;
    if (this.grounded && this.velY < 0) this.velY = 0;
    // Head impact: requested ascent got mostly corrected away — stop pushing
    // up or the player hovers pinned under overhangs.
    if (this.velY > 0 && this._move.y > 0 && corrected.y < this._move.y * 0.5) this.velY = 0;

    // Face movement direction at a capped turn rate.
    this.prevYaw = this.currYaw;
    if (hasInput) {
      const target = Math.atan2(this._desired.x, this._desired.z);
      this.currYaw = rotateTowards(this.currYaw, target, p.turnRateRadPerSec * dt);
    }

    // Walk cycle tracks ACHIEVED displacement, not commanded speed — sprinting
    // into a wall must not pump legs in place (peds inherit this at M4).
    const achievedSpeed = Math.hypot(corrected.x, corrected.z) / dt;
    this.walkPhase += achievedSpeed * dt * p.strideRadPerMeter;
    const targetIntensity =
      achievedSpeed > p.intensityThreshold ? Math.min(1, achievedSpeed / p.sprintSpeed) : 0;
    this.moveIntensity +=
      (targetIntensity - this.moveIntensity) * Math.min(1, p.intensitySmoothRate * dt);
  }

  /** Hard reposition (exiting a car, respawns). Clears ALL motion state. */
  teleport(x: number, y: number, z: number): void {
    this.currPos.set(x, y, z);
    this.prevPos.copy(this.currPos);
    this.body.setTranslation(this.currPos, true);
    this.velY = 0;
    this.horizVel.set(0, 0, 0);
    this.grounded = false;
    this.controlLock = 0;
  }

  /** Follow the car while driving (collider disabled, cameras/systems query us). */
  syncTo(pos: { x: number; y: number; z: number }): void {
    this.prevPos.copy(this.currPos);
    this.currPos.set(pos.x, pos.y, pos.z);
    this.body.setTranslation(this.currPos, false);
  }

  /** Moving exit (specs/03): inherit velocity, lose control briefly. */
  launchTumble(vel: { x: number; y: number; z: number }, lockoutSeconds: number): void {
    this.horizVel.set(vel.x, 0, vel.z);
    this.velY = Math.max(0, vel.y) + 1.5;
    this.grounded = false;
    this.controlLock = lockoutSeconds;
  }

  /**
   * Ghost mode while driving: the capsule must not collide with anything
   * (the car would climb its own driver). Group filtering is used because
   * rapier 0.19 keeps feeding existing contact pairs from a merely
   * setEnabled(false) collider on a kinematic body.
   */
  setGhost(ghost: boolean): void {
    this.collider.setEnabled(!ghost);
    this.collider.setCollisionGroups(
      ghost ? interactionGroups(GROUP_PLAYER, 0) : interactionGroups(GROUP_PLAYER, GROUP_ALL),
    );
  }
}
