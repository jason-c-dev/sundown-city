import { config } from '../config';
import type { CarControls, CarPhysics } from '../vehicles/carPhysics';
import type { LaneEdge, LaneGraph } from '../world/laneGraph';

/**
 * Cruiser pursuit driver (specs/04): A* on the lane graph toward the
 * player's predicted position, replanned every 2 s; inside 60 m it switches
 * to direct pure pursuit; at 3 stars it aims at the predicted point to ram.
 * Outputs CarControls for a real CarPhysics — cruisers drive, not glide.
 */
export class PursuitDriver {
  private path: LaneEdge[] | null = null;
  private pathIdx = 0;
  private replanTimer = 0;
  private stuckTimer = 0;
  private reverseTimer = 0;
  readonly controls: CarControls = {
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
    handbrake: false,
  };
  private readonly _target = { x: 0, z: 0 };

  update(
    dt: number,
    car: CarPhysics,
    lanes: LaneGraph,
    playerX: number,
    playerZ: number,
    playerVx: number,
    playerVz: number,
    ramming: boolean,
  ): CarControls {
    const p = config.police;
    const predX = playerX + playerVx * p.predictSeconds;
    const predZ = playerZ + playerVz * p.predictSeconds;
    const dist = Math.hypot(playerX - car.currPos.x, playerZ - car.currPos.z);

    // Target selection (specs/04): lane-graph A* at range — ALWAYS, ram is
    // not a pathfinding bypass — with pure pursuit only inside 60 m. At ram
    // stars the close-range aim uses a shorter lead (into the rear quarter).
    if (dist <= p.purePursuitRange) {
      const lead = ramming ? p.ramLeadSeconds : p.predictSeconds;
      this._target.x = playerX + playerVx * lead;
      this._target.z = playerZ + playerVz * lead;
    } else {
      this.replanTimer -= dt;
      if (this.replanTimer <= 0 || !this.path || this.pathIdx >= this.path.length) {
        this.replanTimer = p.replanSeconds;
        const from = lanes.nearestLane(car.currPos.x, car.currPos.z);
        const to = lanes.nearestLane(predX, predZ);
        this.path = from && to ? lanes.pathTo(from.edge.to, to.edge.from) : null;
        this.pathIdx = 0;
      }
      if (this.path && this.pathIdx < this.path.length) {
        const edge = this.path[this.pathIdx]!;
        lanes.laneCenterAt(edge, 1, this._target);
        if (Math.hypot(this._target.x - car.currPos.x, this._target.z - car.currPos.z) < 14) {
          this.pathIdx++;
        }
      } else {
        // No route (closed bridge, off-graph): hold near the road network
        // instead of beelining into facades or the sea.
        const near = lanes.nearestLane(car.currPos.x, car.currPos.z);
        if (near) {
          lanes.laneCenterAt(near.edge, 1, this._target);
        } else {
          this.controls.throttle = false;
          this.controls.brake = true;
          this.controls.steerLeft = false;
          this.controls.steerRight = false;
          this.controls.handbrake = false;
          return this.controls;
        }
      }
    }

    // Steering: signed angle from hood heading to the target direction.
    const desiredYaw = Math.atan2(this._target.x - car.currPos.x, this._target.z - car.currPos.z);
    let diff = desiredYaw - car.headingYaw;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;

    // Unstick: if pinned against something, back out briefly.
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      this.controls.throttle = false;
      this.controls.brake = true; // reverse below threshold speed
      this.controls.steerLeft = diff < 0; // steer opposite while backing
      this.controls.steerRight = diff > 0;
      this.controls.handbrake = false;
      return this.controls;
    }
    if (Math.abs(car.speed) < 0.5 && dist > 6) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 1.2) {
        this.stuckTimer = 0;
        this.reverseTimer = 0.9;
      }
    } else {
      this.stuckTimer = 0;
    }

    const facing = Math.abs(diff);
    this.controls.steerLeft = diff > 0.06;
    this.controls.steerRight = diff < -0.06;
    this.controls.throttle = facing < 1.15;
    this.controls.brake = facing >= 1.15 && car.speed > 6;
    // Handbrake flick for hard corrections at speed.
    this.controls.handbrake = facing > 0.85 && car.speed > 12;
    return this.controls;
  }
}
