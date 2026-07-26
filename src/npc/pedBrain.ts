import type { Rng } from '../core/rng';
import type { SidewalkGraph } from '../world/sidewalks';

/**
 * Pedestrian state machine (specs/04), pure logic over the sidewalk graph.
 * The PedSystem owns bodies, rendering, spawn/despawn, and event fan-out;
 * this owns states, timers, and steering. No gore: Hurt crumples and fades.
 */
export type PedState = 'wander' | 'idle' | 'flee' | 'dive' | 'hurt';

export interface PedPose {
  x: number;
  z: number;
  yaw: number;
  /** Walk-cycle drive: meters covered this update. */
  moved: number;
  state: PedState;
  /** 0..1 opacity for the hurt fade-out; 1 otherwise. */
  fade: number;
}

const WALK_MIN = 1.2;
const WALK_MAX = 1.6;
const FLEE_SPEED = 4.5;
const DIVE_TIME = 0.45;
const GETUP_TIME = 0.8;
const LIE_TIME = 10;
const FADE_TIME = 1.2;
const FLEE_DISTANCE = 55;
const WAYPOINT_NOISE = 0.6;

export class PedBrain {
  state: PedState = 'wander';
  x: number;
  z: number;
  private yaw = 0;
  private speed: number;

  /** Sidewalk navigation. */
  private nodeFrom: number;
  private nodeTo: number;
  private progress = 0;

  private idleTimer = 0;
  private stateTimer = 0;
  private fleeDirX = 0;
  private fleeDirZ = 0;
  private fleeNoiseTimer = 0;
  private diveDirX = 0;
  private diveDirZ = 0;
  /** After a flee, walk back to the graph instead of teleporting. */
  private returning = false;

  constructor(
    private readonly sidewalks: SidewalkGraph,
    private readonly rng: Rng,
    startNode: number,
  ) {
    this.nodeFrom = startNode;
    this.nodeTo = startNode;
    const n = sidewalks.nodes[startNode]!;
    this.x = n.x;
    this.z = n.z;
    this.speed = rng.range(WALK_MIN, WALK_MAX);
    this.pickNextNode(0);
  }

  /** Threat reaction (crime/gunshot/car): run away from the threat point. */
  flee(fromX: number, fromZ: number): void {
    if (this.state === 'hurt') return;
    const dx = this.x - fromX;
    const dz = this.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    this.fleeDirX = dx / len;
    this.fleeDirZ = dz / len;
    this.state = 'flee';
    this.stateTimer = 0;
  }

  /** Fast car incoming: lateral dive, then get up and flee. */
  dive(carDirX: number, carDirZ: number, threatX: number, threatZ: number): void {
    if (this.state === 'hurt' || this.state === 'dive') return;
    // Dive perpendicular to the car's travel, away from its line.
    const side = (this.x - threatX) * carDirZ - (this.z - threatZ) * carDirX;
    const sign = side >= 0 ? 1 : -1;
    this.diveDirX = carDirZ * sign;
    this.diveDirZ = -carDirX * sign;
    this.fleeDirX = this.diveDirX;
    this.fleeDirZ = this.diveDirZ;
    this.state = 'dive';
    this.stateTimer = 0;
  }

  /** Hit hard: crumple, lie, fade (the system despawns at fade 0). */
  hurt(): void {
    this.state = 'hurt';
    this.stateTimer = 0;
  }

  get gone(): boolean {
    return this.state === 'hurt' && this.stateTimer >= LIE_TIME + FADE_TIME;
  }

  private pickNextNode(currentEdgeId: number): void {
    const options = this.sidewalks.neighbors(this.nodeTo);
    if (options.length === 0) {
      this.nodeFrom = this.nodeTo;
      return;
    }
    // Prefer not walking straight back.
    let chosen = options[0]!;
    const forward = options.filter((eId) => {
      const e = this.sidewalks.edge(eId);
      return this.sidewalks.otherEnd(e, this.nodeTo) !== this.nodeFrom || options.length === 1;
    });
    chosen = this.rng.pick(forward.length > 0 ? forward : options);
    const edge = this.sidewalks.edge(chosen);
    this.nodeFrom = this.nodeTo;
    this.nodeTo = this.sidewalks.otherEnd(edge, this.nodeFrom);
    this.progress = 0;
    void currentEdgeId;
  }

  update(dt: number, lightTime: number, out: PedPose): void {
    this.stateTimer += dt;
    out.fade = 1;
    let moved = 0;

    switch (this.state) {
      case 'idle': {
        this.idleTimer -= dt;
        if (this.idleTimer <= 0) this.state = 'wander';
        break;
      }
      case 'wander': {
        // Off-graph after a flee: walk back to the target node, no teleport.
        if (this.returning) {
          const target = this.sidewalks.nodes[this.nodeTo]!;
          const rdx = target.x - this.x;
          const rdz = target.z - this.z;
          const rlen = Math.hypot(rdx, rdz);
          moved = this.speed * dt;
          if (rlen <= moved + 0.1) {
            this.x = target.x;
            this.z = target.z;
            this.returning = false;
            this.nodeFrom = this.nodeTo;
            this.progress = 0;
            this.pickNextNode(0);
          } else {
            this.x += (rdx / rlen) * moved;
            this.z += (rdz / rlen) * moved;
            this.yaw = Math.atan2(rdx, rdz);
          }
          break;
        }

        const from = this.sidewalks.nodes[this.nodeFrom]!;
        const to = this.sidewalks.nodes[this.nodeTo]!;
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        const len = Math.hypot(dx, dz) || 1;

        // Crossings only on the walk phase (specs/04).
        const edgeId = this.currentEdgeId();
        if (edgeId !== null && this.progress < 0.05) {
          const edge = this.sidewalks.edge(edgeId);
          if (!this.sidewalks.isWalkable(edge, lightTime)) break; // wait at the curb
        }

        moved = this.speed * dt;
        this.progress += moved / len;
        this.x = from.x + dx * Math.min(this.progress, 1);
        this.z = from.z + dz * Math.min(this.progress, 1);
        this.yaw = Math.atan2(dx, dz);

        if (this.progress >= 1) {
          if (this.rng.chance(0.18)) {
            this.state = 'idle';
            this.idleTimer = this.rng.range(3, 10);
          }
          this.pickNextNode(edgeId ?? 0);
        }
        break;
      }
      case 'flee': {
        this.fleeNoiseTimer -= dt;
        if (this.fleeNoiseTimer <= 0) {
          this.fleeNoiseTimer = 0.6;
          const wob = this.rng.range(-WAYPOINT_NOISE, WAYPOINT_NOISE);
          const nx = this.fleeDirX + wob * this.fleeDirZ;
          const nz = this.fleeDirZ - wob * this.fleeDirX;
          const len = Math.hypot(nx, nz) || 1;
          this.fleeDirX = nx / len;
          this.fleeDirZ = nz / len;
        }
        moved = FLEE_SPEED * dt;
        this.x += this.fleeDirX * moved;
        this.z += this.fleeDirZ * moved;
        this.yaw = Math.atan2(this.fleeDirX, this.fleeDirZ);
        if (this.stateTimer * FLEE_SPEED > FLEE_DISTANCE) {
          // Calm down where we stand, then WALK back to the nearest corner.
          this.state = 'wander';
          const nearest = this.sidewalks.nearestNode(this.x, this.z);
          if (nearest) {
            this.nodeTo = nearest.id;
            this.returning = true;
          }
        }
        break;
      }
      case 'dive': {
        if (this.stateTimer < DIVE_TIME) {
          moved = 5.5 * dt;
          this.x += this.diveDirX * moved;
          this.z += this.diveDirZ * moved;
        } else if (this.stateTimer >= DIVE_TIME + GETUP_TIME) {
          this.state = 'flee';
          this.stateTimer = 0;
        }
        break;
      }
      case 'hurt': {
        if (this.stateTimer > LIE_TIME) {
          out.fade = Math.max(0, 1 - (this.stateTimer - LIE_TIME) / FADE_TIME);
        }
        break;
      }
    }

    out.x = this.x;
    out.z = this.z;
    out.yaw = this.yaw;
    out.moved = moved;
    out.state = this.state;
  }

  private currentEdgeId(): number | null {
    for (const eId of this.sidewalks.neighbors(this.nodeFrom)) {
      const e = this.sidewalks.edge(eId);
      if (this.sidewalks.otherEnd(e, this.nodeFrom) === this.nodeTo) return eId;
    }
    return null;
  }
}
