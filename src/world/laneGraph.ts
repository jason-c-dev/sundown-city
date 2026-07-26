import { config } from '../config';
import type { RoadEdge, RoadNetwork, RoadNode } from './gen/roads';

/**
 * Directed drive-lane graph (specs/02) — the spine traffic, police, races,
 * and mission routes run on. Right-hand traffic: lanes offset to the right
 * of the travel direction. Pure logic, deterministic, built once at load.
 */
export interface LaneEdge {
  id: number;
  /** Travel direction: road node ids. */
  from: number;
  to: number;
  roadEdge: number;
  speedLimit: number;
  /** Perpendicular offset to the right of travel (m). */
  laneOffset: number;
  /**
   * Traffic-light phase group governing this edge's approach into `to`:
   * 0 = north-south travel, 1 = east-west, -1 = unsignalled,
   * PHASE_YIELD = stop-then-claim (diagonal approaches).
   */
  phaseAtEnd: number;
  length: number;
  /**
   * Stop-line setback from the end node: half the widest crossing arm plus
   * margin, so queue heads never stand inside the intersection box.
   */
  stopSetback: number;
}

export type LightState = 'green' | 'amber' | 'red';

const NS = 0;
const EW = 1;
/**
 * Diagonal approaches into lit nodes: a 4-phase timer cannot protect a road
 * that crosses both axes, so these lanes stop-and-yield (traffic at M4 uses
 * gap acceptance; the light reads red).
 */
export const PHASE_YIELD = 2;

export class LaneGraph {
  readonly edges: LaneEdge[] = [];
  /** Outgoing lane edges per road node. */
  private readonly outgoing: number[][] = [];
  readonly nodes: readonly RoadNode[];
  private readonly roadEdges: readonly RoadEdge[];

  constructor(network: RoadNetwork) {
    this.nodes = network.nodes;
    this.roadEdges = network.edges;
    for (let i = 0; i < network.nodes.length; i++) this.outgoing.push([]);

    // Widest arm per node per axis, for stop-line setbacks.
    this.armHalfV = new Map();
    this.armHalfH = new Map();
    for (const edge of network.edges) {
      const a = network.nodes[edge.a]!;
      const b = network.nodes[edge.b]!;
      const vertical = Math.abs(b.z - a.z) >= Math.abs(b.x - a.x);
      for (const n of [edge.a, edge.b]) {
        const map = vertical ? this.armHalfV : this.armHalfH;
        map.set(n, Math.max(map.get(n) ?? 0, edge.width / 2));
      }
    }

    const r = config.roads;
    for (const edge of network.edges) {
      const offsets =
        edge.kind === 'local' ? [r.laneOffsetLocal] : [...r.laneOffsetArterial];
      const speed =
        edge.kind === 'bridge' ? r.speedBridge : edge.kind === 'local' ? r.speedLocal : r.speedArterial;
      for (const dir of [0, 1] as const) {
        const from = dir === 0 ? edge.a : edge.b;
        const to = dir === 0 ? edge.b : edge.a;
        for (const laneOffset of offsets) {
          this.addLane(from, to, edge, speed, laneOffset);
        }
      }
    }
  }

  private readonly armHalfV: Map<number, number>;
  private readonly armHalfH: Map<number, number>;

  private addLane(
    from: number,
    to: number,
    roadEdge: RoadEdge,
    speedLimit: number,
    laneOffset: number,
  ): void {
    const a = this.nodes[from]!;
    const b = this.nodes[to]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    const toNode = this.nodes[to]!;
    let phase = -1;
    if (toNode.lit) {
      // Dominant travel axis decides the phase group; diagonal roads cross
      // both axes and must yield instead (see PHASE_YIELD).
      phase =
        roadEdge.kind === 'diagonal' ? PHASE_YIELD : Math.abs(dz) >= Math.abs(dx) ? NS : EW;
    }
    // Stop line before the crossing arm's roadway, never inside the box.
    const vertical = Math.abs(dz) >= Math.abs(dx);
    const crossHalf = (vertical ? this.armHalfH : this.armHalfV).get(to) ?? 0;
    const stopSetback = crossHalf + 1.5;
    const id = this.edges.length;
    this.edges.push({
      id,
      from,
      to,
      roadEdge: roadEdge.id,
      speedLimit,
      laneOffset,
      phaseAtEnd: phase,
      length,
      stopSetback,
    });
    this.outgoing[from]!.push(id);
  }

  /** Position along a lane: node lerp plus the rightward lane offset. */
  laneCenterAt(edge: LaneEdge, t: number, out: { x: number; z: number }): void {
    const a = this.nodes[edge.from]!;
    const b = this.nodes[edge.to]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = edge.length || 1;
    // Right of travel (y-up): (-dz, dx) / len.
    const rx = -dz / len;
    const rz = dx / len;
    out.x = a.x + dx * t + rx * edge.laneOffset;
    out.z = a.z + dz * t + rz * edge.laneOffset;
  }

  /** Set by the campaign/dev params; routing avoids closed bridges. */
  readonly bridgeOpen = { norte: false, puerto: false };

  private laneCrossesClosedBridge(lane: LaneEdge): boolean {
    const road = this.roadEdges[lane.roadEdge]!;
    if (road.kind !== 'bridge' || !road.bridge) return false;
    return !this.bridgeOpen[road.bridge];
  }

  /** Lane edges continuing from this edge's end (U-turns only at dead ends). */
  nextEdges(edge: LaneEdge): LaneEdge[] {
    const options = this.outgoing[edge.to]!;
    const result: LaneEdge[] = [];
    for (const id of options) {
      const cand = this.edges[id]!;
      if (cand.roadEdge === edge.roadEdge && cand.to === edge.from) continue; // U-turn
      if (this.laneCrossesClosedBridge(cand)) continue; // barrier ahead
      result.push(cand);
    }
    if (result.length === 0) {
      for (const id of options) {
        const cand = this.edges[id]!;
        if (!this.laneCrossesClosedBridge(cand)) result.push(cand); // dead end: allow U-turn
      }
    }
    return result;
  }

  /** Public check for spawners: is this lane usable right now? */
  isLaneOpen(edge: LaneEdge): boolean {
    return !this.laneCrossesClosedBridge(edge);
  }

  /** Lane elevation: bridge decks arc above the plate (specs/02). */
  laneYAt(edge: LaneEdge, t: number): number {
    const road = this.roadEdges[edge.roadEdge]!;
    if (road.kind !== 'bridge') return config.world.plateY;
    return config.world.plateY + Math.sin(Math.PI * t) * config.roads.bridgeArcHeight;
  }

  /** Nearest lane edge to a world position (linear scan — called rarely). */
  nearestLane(x: number, z: number): { edge: LaneEdge; t: number; distance: number } | null {
    let best: { edge: LaneEdge; t: number; distance: number } | null = null;
    const p = { x: 0, z: 0 };
    for (const edge of this.edges) {
      const a = this.nodes[edge.from]!;
      const b = this.nodes[edge.to]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
      this.laneCenterAt(edge, t, p);
      const d = Math.hypot(x - p.x, z - p.z);
      if (!best || d < best.distance) best = { edge, t, distance: d };
    }
    return best;
  }

  /**
   * A* over road nodes, returned as a lane-edge chain (first lane offset of
   * each traversed road edge in the travel direction).
   */
  pathTo(fromNode: number, toNode: number): LaneEdge[] | null {
    const goal = this.nodes[toNode]!;
    const open = new Map<number, number>(); // node -> f
    const gScore = new Map<number, number>();
    const cameFrom = new Map<number, LaneEdge>();
    const h = (n: number): number => {
      const node = this.nodes[n]!;
      return Math.hypot(goal.x - node.x, goal.z - node.z);
    };
    gScore.set(fromNode, 0);
    open.set(fromNode, h(fromNode));

    while (open.size > 0) {
      let current = -1;
      let bestF = Infinity;
      for (const [n, f] of open) {
        if (f < bestF) {
          bestF = f;
          current = n;
        }
      }
      if (current === toNode) {
        const path: LaneEdge[] = [];
        let n = toNode;
        while (n !== fromNode) {
          const via = cameFrom.get(n);
          if (!via) return null;
          path.push(via);
          n = via.from;
        }
        path.reverse();
        return path;
      }
      open.delete(current);
      const g = gScore.get(current)!;
      for (const id of this.outgoing[current]!) {
        const lane = this.edges[id]!;
        if (lane.laneOffset !== this.firstOffsetFor(lane)) continue; // one lane per direction for routing
        if (this.laneCrossesClosedBridge(lane)) continue;
        const tentative = g + lane.length;
        if (tentative < (gScore.get(lane.to) ?? Infinity)) {
          gScore.set(lane.to, tentative);
          cameFrom.set(lane.to, lane);
          open.set(lane.to, tentative + h(lane.to));
        }
      }
    }
    return null;
  }

  private firstOffsetFor(lane: LaneEdge): number {
    const road = this.roadEdges[lane.roadEdge]!;
    return road.kind === 'local' ? config.roads.laneOffsetLocal : config.roads.laneOffsetArterial[0];
  }

  /** Random drive of roughly `length` meters starting from a lane edge. */
  randomRoute(start: LaneEdge, length: number, pick: (options: LaneEdge[]) => LaneEdge): LaneEdge[] {
    const route: LaneEdge[] = [start];
    let acc = start.length;
    let cursor = start;
    while (acc < length) {
      const options = this.nextEdges(cursor);
      if (options.length === 0) break;
      cursor = pick(options);
      route.push(cursor);
      acc += cursor.length;
    }
    return route;
  }
}

/**
 * Shared 4-phase light timer (specs/02): NS green -> amber -> EW green ->
 * amber, all intersections in sync.
 */
export function lightStateFor(phaseGroup: number, timeSeconds: number): LightState {
  if (phaseGroup < 0) return 'green';
  if (phaseGroup === PHASE_YIELD) return 'red'; // stop-and-yield approaches
  const r = config.roads;
  const half = r.lightGreenSeconds + r.lightAmberSeconds;
  const t = ((timeSeconds % (2 * half)) + 2 * half) % (2 * half);
  const inFirstHalf = t < half;
  const activeGroup = inFirstHalf ? NS : EW;
  const local = inFirstHalf ? t : t - half;
  if (phaseGroup !== activeGroup) return 'red';
  return local < r.lightGreenSeconds ? 'green' : 'amber';
}
