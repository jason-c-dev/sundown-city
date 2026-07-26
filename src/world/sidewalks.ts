import { config } from '../config';
import { lightStateFor } from './laneGraph';
import { getIslands } from './gen/islands';
import { diagonalDistance } from './gen/lots';
import type { RoadNetwork } from './gen/roads';

/**
 * Sidewalk graph (specs/02): corner nodes 1.5 m inside the curbs, edges
 * along blocks, and crossing edges at intersections tied to light phases.
 * Diagonal avenues carry no sidewalks (see DECISIONS.md). Pure logic.
 */
export interface SidewalkNode {
  id: number;
  x: number;
  z: number;
  roadNode: number;
  /** Corner quadrant relative to the intersection: [±1, ±1] = [x, z]. */
  corner: readonly [number, number];
}

export interface SidewalkEdge {
  id: number;
  a: number;
  b: number;
  /**
   * Phase group of the road this edge crosses (peds walk when that group's
   * traffic is red); -1 = plain sidewalk, always walkable.
   */
  crossesGroup: number;
}

const NS = 0;
const EW = 1;

export class SidewalkGraph {
  readonly nodes: SidewalkNode[] = [];
  readonly edges: SidewalkEdge[] = [];
  private readonly adjacency: number[][] = [];
  /** roadNode id -> 4 sidewalk node ids by quadrant key. */
  private readonly cornersByRoadNode = new Map<number, Map<string, number>>();

  constructor(network: RoadNetwork) {
    const inset = config.roads.sidewalkInset;

    // Per road node: half-width of the widest arm on each axis.
    const vHalf = new Map<number, number>();
    const hHalf = new Map<number, number>();
    for (const edge of network.edges) {
      const a = network.nodes[edge.a]!;
      const b = network.nodes[edge.b]!;
      const vertical = Math.abs(b.z - a.z) >= Math.abs(b.x - a.x);
      const half = edge.width / 2;
      for (const n of [edge.a, edge.b]) {
        const map = vertical ? vHalf : hHalf;
        map.set(n, Math.max(map.get(n) ?? 0, half));
      }
    }
    const fallback = config.roads.localWidth / 2;

    const cornerId = (roadNode: number, cx: number, cz: number): number => {
      let corners = this.cornersByRoadNode.get(roadNode);
      if (!corners) {
        corners = new Map();
        this.cornersByRoadNode.set(roadNode, corners);
      }
      const key = `${cx}|${cz}`;
      const existing = corners.get(key);
      if (existing !== undefined) return existing;
      const rn = network.nodes[roadNode]!;
      const offX = (vHalf.get(roadNode) ?? fallback) + inset;
      const offZ = (hHalf.get(roadNode) ?? fallback) + inset;
      const id = this.nodes.length;
      this.nodes.push({ id, x: rn.x + cx * offX, z: rn.z + cz * offZ, roadNode, corner: [cx, cz] });
      this.adjacency.push([]);
      corners.set(key, id);
      return id;
    };

    const link = (a: number, b: number, crossesGroup: number): void => {
      if (a === b) return;
      const id = this.edges.length;
      this.edges.push({ id, a, b, crossesGroup });
      this.adjacency[a]!.push(id);
      this.adjacency[b]!.push(id);
    };

    // Sidewalk pairs along each road edge (both sides). Diagonals carry no
    // sidewalks (DECISIONS) and bridge decks are too narrow for offset paths.
    for (const edge of network.edges) {
      if (edge.kind === 'diagonal' || edge.kind === 'bridge') continue;
      let a = network.nodes[edge.a]!;
      let b = network.nodes[edge.b]!;
      let aId = edge.a;
      let bId = edge.b;
      const vertical = Math.abs(b.z - a.z) >= Math.abs(b.x - a.x);
      if (vertical ? a.z > b.z : a.x > b.x) {
        [a, b] = [b, a];
        [aId, bId] = [bId, aId];
      }
      if (vertical) {
        link(cornerId(aId, 1, 1), cornerId(bId, 1, -1), -1); // east side
        link(cornerId(aId, -1, 1), cornerId(bId, -1, -1), -1); // west side
      } else {
        link(cornerId(aId, 1, -1), cornerId(bId, -1, -1), -1); // north side
        link(cornerId(aId, 1, 1), cornerId(bId, -1, 1), -1); // south side
      }
    }

    // Crossings at each intersection: across the V arm (north+south sides)
    // and across the H arm (west+east sides). Phase-gated only where lit.
    const hasArm = new Map<number, { v: boolean; h: boolean }>();
    for (const edge of network.edges) {
      const a = network.nodes[edge.a]!;
      const b = network.nodes[edge.b]!;
      const vertical = Math.abs(b.z - a.z) >= Math.abs(b.x - a.x);
      for (const n of [edge.a, edge.b]) {
        let arms = hasArm.get(n);
        if (!arms) {
          arms = { v: false, h: false };
          hasArm.set(n, arms);
        }
        if (vertical) arms.v = true;
        else arms.h = true;
      }
    }

    for (const rn of network.nodes) {
      const corners = this.cornersByRoadNode.get(rn.id);
      if (!corners || corners.size < 2) continue;
      const arms = hasArm.get(rn.id) ?? { v: false, h: false };
      const get = (cx: number, cz: number): number | undefined => corners.get(`${cx}|${cz}`);
      const vGroup = rn.lit && arms.v ? NS : -1;
      const hGroup = rn.lit && arms.h ? EW : -1;
      const nw = get(-1, -1);
      const ne = get(1, -1);
      const sw = get(-1, 1);
      const se = get(1, 1);
      if (nw !== undefined && ne !== undefined) link(nw, ne, vGroup); // north crossing over V road
      if (sw !== undefined && se !== undefined) link(sw, se, vGroup); // south crossing
      if (nw !== undefined && sw !== undefined) link(nw, sw, hGroup); // west crossing over H road
      if (ne !== undefined && se !== undefined) link(ne, se, hGroup); // east crossing
    }

    // Corners that land inside the diagonal avenue's roadway are unusable:
    // sever their edges so peds route around (nodes stay, disconnected).
    const centro = getIslands().find((i) => i.id === 'centro')!;
    const corridor = config.roads.arterialWidth / 2 + 1;
    const dead = new Set<number>();
    for (const node of this.nodes) {
      if (diagonalDistance(centro, node.x, node.z) < corridor) dead.add(node.id);
    }
    if (dead.size > 0) {
      const keep: SidewalkEdge[] = [];
      for (const edge of this.edges) {
        if (!dead.has(edge.a) && !dead.has(edge.b)) keep.push(edge);
      }
      this.edges.length = 0;
      for (const adj of this.adjacency) adj.length = 0;
      for (const [i, edge] of keep.entries()) {
        edge.id = i;
        this.edges.push(edge);
        this.adjacency[edge.a]!.push(i);
        this.adjacency[edge.b]!.push(i);
      }
    }
  }

  neighbors(nodeId: number): readonly number[] {
    return this.adjacency[nodeId] ?? [];
  }

  edge(id: number): SidewalkEdge {
    return this.edges[id]!;
  }

  otherEnd(edge: SidewalkEdge, nodeId: number): number {
    return edge.a === nodeId ? edge.b : edge.a;
  }

  nearestNode(x: number, z: number): SidewalkNode | null {
    let best: SidewalkNode | null = null;
    let bestD = Infinity;
    for (const node of this.nodes) {
      const d = Math.hypot(x - node.x, z - node.z);
      if (d < bestD) {
        bestD = d;
        best = node;
      }
    }
    return best;
  }

  /** Peds may enter a crossing only while the crossed traffic sits at red. */
  isWalkable(edge: SidewalkEdge, timeSeconds: number): boolean {
    if (edge.crossesGroup < 0) return true;
    return lightStateFor(edge.crossesGroup, timeSeconds) === 'red';
  }
}
