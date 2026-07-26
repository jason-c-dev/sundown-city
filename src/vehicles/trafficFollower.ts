import { config } from '../config';
import { lightStateFor, PHASE_YIELD, type LaneEdge, type LaneGraph } from '../world/laneGraph';

/**
 * Kinematic lane-following brain for one ambient car (specs/03). Pure logic:
 * the TrafficSystem owns bodies, meshes, and spawn/despawn; this owns speed,
 * lane position, lights, yields, car-following, honk and go-around timers.
 * All tuning lives in config.traffic (rule 4).
 */
export interface FollowerContext {
  lanes: LaneGraph;
  /** Shared light-phase clock (seconds). */
  lightTime: number;
  /** Distance to the rear of whatever is ahead in-lane (Infinity if clear). */
  aheadDistance: number;
  /** Distance to a non-traffic obstacle ahead (player car); Infinity clear. */
  obstacleDistance: number;
  /** True when the opposing lane is clear enough to go around. */
  oncomingClear: boolean;
  /** Node reservations for yield intersections: nodeId -> follower id. */
  reservations: Map<number, number>;
  /** Deterministic choice among next edges. */
  pickNext: (options: LaneEdge[]) => LaneEdge;
}

export interface FollowerPose {
  x: number;
  z: number;
  yaw: number;
  honking: boolean;
}

export class TrafficFollower {
  edge: LaneEdge;
  s = 0;
  speed = 0;
  /** Lateral go-around offset (m, + = left of travel). */
  lateral = 0;
  private blockedFor = 0;
  private goAround = false;
  /** Distance still to cover before merging back after a go-around. */
  private goAroundRemaining = 0;
  /** Full-stop dwell served at the current yield line. */
  private yieldWaited = 0;
  private yaw = 0;
  private yawInitialized = false;
  readonly halfLength: number;

  constructor(
    readonly id: number,
    startEdge: LaneEdge,
    startS: number,
    halfLength: number,
  ) {
    this.edge = startEdge;
    this.s = startS;
    this.halfLength = halfLength;
  }

  /** Stop distance for lights/yields/traffic ahead; Infinity when clear. */
  private stopDistanceFor(ctx: FollowerContext, dt: number): number {
    const t = config.traffic;
    let stopAt = Infinity;
    const remaining = this.edge.length - this.s;
    const line = remaining - this.edge.stopSetback;
    const phase = this.edge.phaseAtEnd;

    if (phase === 0 || phase === 1) {
      const state = lightStateFor(phase, ctx.lightTime);
      if (state !== 'green') stopAt = Math.min(stopAt, line);
    } else if (phase === PHASE_YIELD) {
      // Stop at the line, dwell, claim the node, then proceed (specs/02:
      // a 4-phase timer cannot protect a road crossing both axes).
      if (line <= t.claimDistance) {
        const holder = this.claimOrHolder(ctx);
        const dwelled = this.yieldWaited >= t.yieldPauseSeconds;
        if (holder !== this.id || !dwelled) {
          stopAt = Math.min(stopAt, line);
          if (this.speed < 0.3 && holder === this.id) this.yieldWaited += dt;
        }
      }
    } else if (this.needsYieldClaim(ctx)) {
      stopAt = Math.min(stopAt, line);
    }

    stopAt = Math.min(stopAt, ctx.aheadDistance - t.followGap);
    if (!this.goAround) stopAt = Math.min(stopAt, ctx.obstacleDistance - t.followGap * 0.75);
    return stopAt;
  }

  private claimOrHolder(ctx: FollowerContext): number {
    const holder = ctx.reservations.get(this.edge.to);
    if (holder === undefined) {
      ctx.reservations.set(this.edge.to, this.id);
      return this.id;
    }
    return holder;
  }

  /** Unsignalled intersections are claim-based, first come first served. */
  private needsYieldClaim(ctx: FollowerContext): boolean {
    const remaining = this.edge.length - this.s;
    if (remaining - this.edge.stopSetback > config.traffic.claimDistance) return false;
    return this.claimOrHolder(ctx) !== this.id;
  }

  update(dt: number, ctx: FollowerContext, out: FollowerPose): void {
    const t = config.traffic;
    const limit = this.edge.speedLimit;
    const stopAt = this.stopDistanceFor(ctx, dt);

    // Blocked bookkeeping: an external obstacle pinning us near rest.
    const obstacleBlocking = ctx.obstacleDistance - t.followGap * 0.75 <= 1 && this.speed < 0.5;
    if (obstacleBlocking && !this.goAround) {
      this.blockedFor += dt;
      if (this.blockedFor >= t.goAroundAfterSeconds && ctx.oncomingClear) {
        this.goAround = true;
        this.goAroundRemaining = Math.min(ctx.obstacleDistance, 20) + this.halfLength * 2 + 8;
      }
    } else if (!obstacleBlocking && !this.goAround) {
      this.blockedFor = 0;
    }
    out.honking = this.blockedFor >= t.honkAfterSeconds && !this.goAround;

    // Go-around: swing left, hold while passing, swing back after. Abort if
    // oncoming traffic appears before we are committed (still near our lane).
    if (this.goAround && !ctx.oncomingClear && this.lateral < t.goAroundOffset * 0.5) {
      this.goAround = false;
      this.blockedFor = t.honkAfterSeconds; // keep honking, retry later
    }
    const targetLateral = this.goAround ? t.goAroundOffset : 0;
    const dl = targetLateral - this.lateral;
    const maxDl = t.offsetRatePerSec * dt;
    this.lateral += Math.abs(dl) <= maxDl ? dl : Math.sign(dl) * maxDl;
    if (this.goAround) {
      this.goAroundRemaining -= this.speed * dt;
      if (this.goAroundRemaining <= 0) {
        this.goAround = false;
        this.blockedFor = 0;
      }
    }

    // Speed control: stop for stopAt, else run the limit.
    let target = limit;
    if (stopAt < Infinity) {
      if (stopAt <= 0.5) target = 0;
      else target = Math.min(target, Math.sqrt(2 * t.brake * stopAt) * 0.85);
    }
    if (this.speed < target) this.speed = Math.min(target, this.speed + t.accel * dt);
    else this.speed = Math.max(target, this.speed - t.brake * dt);

    this.s += this.speed * dt;

    // Edge hop.
    if (this.s >= this.edge.length) {
      const options = ctx.lanes.nextEdges(this.edge);
      const passedNode = this.edge.to;
      if (options.length > 0) {
        const next = ctx.pickNext(options);
        this.s -= this.edge.length;
        this.edge = next;
      } else {
        this.s = this.edge.length;
        this.speed = 0;
      }
      if (ctx.reservations.get(passedNode) === this.id) {
        ctx.reservations.delete(passedNode);
      }
      this.yieldWaited = 0;
    }

    // Pose: lane center plus the go-around lateral offset (left of travel).
    const tt = this.edge.length > 0 ? this.s / this.edge.length : 0;
    ctx.lanes.laneCenterAt(this.edge, tt, _p);
    const a = ctx.lanes.nodes[this.edge.from]!;
    const b = ctx.lanes.nodes[this.edge.to]!;
    const len = this.edge.length || 1;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    out.x = _p.x + uz * this.lateral;
    out.z = _p.z - ux * this.lateral;

    // Yaw slews toward the lane heading — no 90-degree snaps at nodes.
    const targetYaw = Math.atan2(ux, uz);
    if (!this.yawInitialized) {
      this.yaw = targetYaw;
      this.yawInitialized = true;
    } else {
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const maxTurn = t.yawSlewRadPerSec * dt;
      this.yaw += Math.abs(diff) <= maxTurn ? diff : Math.sign(diff) * maxTurn;
    }
    out.yaw = this.yaw;
  }

  /** Release any reservation this follower still holds (despawn path). */
  releaseReservations(ctx: FollowerContext): void {
    for (const [node, holder] of ctx.reservations) {
      if (holder === this.id) ctx.reservations.delete(node);
    }
  }
}

const _p = { x: 0, z: 0 };

/** Convenience for tests and the system: gap from follower to a leader. */
export function gapBetween(back: TrafficFollower, front: TrafficFollower): number {
  return front.s - front.halfLength - (back.s + back.halfLength);
}

/** Test-visible tuning mirror (values live in config.traffic, rule 4). */
export const TRAFFIC_TUNING = {
  get ACCEL() {
    return config.traffic.accel;
  },
  get BRAKE() {
    return config.traffic.brake;
  },
  get FOLLOW_GAP() {
    return config.traffic.followGap;
  },
  get HONK_AFTER() {
    return config.traffic.honkAfterSeconds;
  },
  get GO_AROUND_AFTER() {
    return config.traffic.goAroundAfterSeconds;
  },
  get STOP_MARGIN() {
    return 0.5;
  },
};
