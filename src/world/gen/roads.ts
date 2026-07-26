import { config } from '../../config';
import type { Rng } from '../../core/rng';
import { getIslands, type Island, type IslandId } from './islands';

/**
 * Road network (specs/02): per island, an arterial grid (~160 m), jittered
 * local streets, a waterfront ring at the coast margin, one diagonal on
 * Centro, and two bridges on forced alignments. Output is a planar graph of
 * nodes (intersections) and edges (road pieces) — the lane graph, lots,
 * chunks, and minimap all derive from this. Pure logic, fully seeded.
 */
export type RoadKind = 'arterial' | 'local' | 'waterfront' | 'diagonal' | 'bridge';

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  island: IslandId | 'bridge';
  /** Arterial-class crossing: gets a traffic light (specs/02). */
  lit: boolean;
}

export interface RoadEdge {
  id: number;
  a: number;
  b: number;
  kind: RoadKind;
  width: number;
  island: IslandId | 'bridge';
  bridge?: 'norte' | 'puerto';
}

export interface RoadNetwork {
  nodes: RoadNode[];
  edges: RoadEdge[];
}

/**
 * Bridge alignments. The Norte bridge runs on a forced vertical arterial
 * interior to both islands; the Puerto bridge aligns exactly with Centro's
 * south waterfront ring (no interior z exists inside both islands' margins),
 * and becomes a forced horizontal arterial on Puerto only.
 */
export const BRIDGE_NORTE_X = -40;

export function bridgePuertoZ(): number {
  const centro = getIslands().find((i) => i.id === 'centro')!;
  return centro.cz + (centro.halfD - innerMargin(centro));
}

interface Line {
  axis: 'v' | 'h';
  at: number;
  min: number;
  max: number;
  kind: RoadKind;
  island: IslandId;
}

interface Diagonal {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  island: IslandId;
}

export function innerMargin(island: Island): number {
  return Math.max(config.roads.edgeMargin, island.corner + 8);
}

function buildIslandLines(island: Island, rng: Rng): Line[] {
  const r = config.roads;
  const m = innerMargin(island);
  const xMin = island.cx - (island.halfW - m);
  const xMax = island.cx + (island.halfW - m);
  const zMin = island.cz - (island.halfD - m);
  const zMax = island.cz + (island.halfD - m);
  const lines: Line[] = [];

  const addAxis = (axis: 'v' | 'h', lo: number, hi: number, span: [number, number]): void => {
    // Ring lines at the margins are the waterfront boulevard.
    lines.push({ axis, at: lo, min: span[0], max: span[1], kind: 'waterfront', island: island.id });
    lines.push({ axis, at: hi, min: span[0], max: span[1], kind: 'waterfront', island: island.id });

    // Interior arterials, evenly spread at ~arterialSpacing.
    const innerSpan = hi - lo;
    const arterialCount = Math.max(0, Math.round(innerSpan / r.arterialSpacing) - 1);
    const arterials: number[] = [];
    for (let i = 1; i <= arterialCount; i++) {
      arterials.push(lo + (innerSpan * i) / (arterialCount + 1));
    }
    // Bridge alignments become forced arterials on their islands. Centro's
    // Puerto-bridge landing IS its south ring, so no forced line there.
    if (axis === 'v' && (island.id === 'centro' || island.id === 'norte')) {
      arterials.push(BRIDGE_NORTE_X);
    }
    if (axis === 'h' && island.id === 'puerto') {
      arterials.push(bridgePuertoZ());
    }
    arterials.sort((p, q) => p - q);
    for (const at of arterials) {
      if (at <= lo + 20 || at >= hi - 20) continue;
      lines.push({ axis, at, min: span[0], max: span[1], kind: 'arterial', island: island.id });
    }

    // Local streets: jittered spacing between consecutive arterial-class lines.
    const anchors = [lo, ...arterials.filter((a) => a > lo + 20 && a < hi - 20), hi];
    for (let i = 0; i < anchors.length - 1; i++) {
      const from = anchors[i] as number;
      const to = anchors[i + 1] as number;
      let cursor = from + rng.range(r.localSpacingMin, r.localSpacingMax);
      while (cursor < to - r.localSpacingMin * 0.7) {
        lines.push({ axis, at: cursor, min: span[0], max: span[1], kind: 'local', island: island.id });
        cursor += rng.range(r.localSpacingMin, r.localSpacingMax);
      }
    }
  };

  addAxis('v', xMin, xMax, [zMin, zMax]);
  addAxis('h', zMin, zMax, [xMin, xMax]);
  return lines;
}

function centroDiagonal(island: Island): Diagonal {
  const m = innerMargin(island);
  return {
    x0: island.cx - (island.halfW - m),
    z0: island.cz + (island.halfD - m),
    x1: island.cx + (island.halfW - m),
    z1: island.cz - (island.halfD - m),
    island: island.id,
  };
}

const KIND_WIDTH: Record<RoadKind, () => number> = {
  arterial: () => config.roads.arterialWidth,
  waterfront: () => config.roads.arterialWidth,
  diagonal: () => config.roads.arterialWidth,
  bridge: () => config.roads.bridgeWidth,
  local: () => config.roads.localWidth,
};

const ARTERIAL_CLASS: ReadonlySet<RoadKind> = new Set(['arterial', 'waterfront', 'diagonal', 'bridge']);

/** Deterministic node key for merging coincident intersection points. */
const nodeKey = (x: number, z: number): string => `${Math.round(x * 100)}|${Math.round(z * 100)}`;

export interface ReserveRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

/** Segment (with corridor pad) vs axis-aligned rect, slab method. */
export function segmentHitsRect(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  pad: number,
  rect: ReserveRect,
): boolean {
  const minX = rect.x - rect.w / 2 - pad;
  const maxX = rect.x + rect.w / 2 + pad;
  const minZ = rect.z - rect.d / 2 - pad;
  const maxZ = rect.z + rect.d / 2 + pad;
  const dx = bx - ax;
  const dz = bz - az;
  let t0 = 0;
  let t1 = 1;
  for (const [d, lo, hi, p] of [
    [dx, minX, maxX, ax],
    [dz, minZ, maxZ, az],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return false;
    } else {
      let near = (lo - p) / d;
      let far = (hi - p) / d;
      if (near > far) [near, far] = [far, near];
      t0 = Math.max(t0, near);
      t1 = Math.min(t1, far);
      if (t0 > t1) return false;
    }
  }
  return true;
}

export interface BuildRoadsOptions {
  /** Phase A (landmark placement) builds the arterial skeleton only. */
  includeLocals?: boolean;
  /** Local street segments through these rects are dropped (plazas etc). */
  reserves?: readonly ReserveRect[];
}

export function buildRoadNetwork(rng: Rng, options: BuildRoadsOptions = {}): RoadNetwork {
  const islands = getIslands();
  const nodes: RoadNode[] = [];
  const edges: RoadEdge[] = [];
  const nodeIndex = new Map<string, number>();

  const getNode = (x: number, z: number, island: IslandId | 'bridge'): number => {
    const key = nodeKey(x, z);
    const existing = nodeIndex.get(key);
    if (existing !== undefined) return existing;
    const id = nodes.length;
    nodes.push({ id, x, z, island, lit: false });
    nodeIndex.set(key, id);
    return id;
  };

  const includeLocals = options.includeLocals !== false;
  const reserves = options.reserves ?? [];

  for (const island of islands) {
    const islandRng = rng.derive(`roads:${island.id}`);
    let lines = buildIslandLines(island, islandRng);
    if (!includeLocals) lines = lines.filter((l) => l.kind !== 'local');
    const diag = island.id === 'centro' ? centroDiagonal(island) : null;

    // Every line collects its intersection points (t = coordinate along it).
    const hits: Map<Line, { t: number; node: number; litHere: boolean }[]> = new Map();
    for (const line of lines) hits.set(line, []);

    const verticals = lines.filter((l) => l.axis === 'v');
    const horizontals = lines.filter((l) => l.axis === 'h');

    for (const v of verticals) {
      for (const h of horizontals) {
        if (h.at < v.min - 1e-6 || h.at > v.max + 1e-6) continue;
        if (v.at < h.min - 1e-6 || v.at > h.max + 1e-6) continue;
        const node = getNode(v.at, h.at, island.id);
        const lit = ARTERIAL_CLASS.has(v.kind) && ARTERIAL_CLASS.has(h.kind);
        hits.get(v)!.push({ t: h.at, node, litHere: lit });
        hits.get(h)!.push({ t: v.at, node, litHere: lit });
        if (lit) (nodes[node] as RoadNode).lit = true;
      }
    }

    if (diag) {
      const diagHits: { t: number; node: number }[] = [];
      const dz = (diag.z1 - diag.z0) / (diag.x1 - diag.x0);
      for (const line of lines) {
        if (line.axis === 'v') {
          const z = diag.z0 + (line.at - diag.x0) * dz;
          if (z < line.min - 1e-6 || z > line.max + 1e-6) continue;
          const node = getNode(line.at, z, island.id);
          diagHits.push({ t: line.at, node });
          hits.get(line)!.push({ t: z, node, litHere: ARTERIAL_CLASS.has(line.kind) });
          if (ARTERIAL_CLASS.has(line.kind)) (nodes[node] as RoadNode).lit = true;
        } else {
          const x = diag.x0 + (line.at - diag.z0) / dz;
          if (x < line.min - 1e-6 || x > line.max + 1e-6) continue;
          const node = getNode(x, line.at, island.id);
          diagHits.push({ t: x, node });
          hits.get(line)!.push({ t: x, node, litHere: ARTERIAL_CLASS.has(line.kind) });
          if (ARTERIAL_CLASS.has(line.kind)) (nodes[node] as RoadNode).lit = true;
        }
      }
      diagHits.sort((p, q) => p.t - q.t);
      for (let i = 0; i < diagHits.length - 1; i++) {
        const a = diagHits[i]!;
        const b = diagHits[i + 1]!;
        if (a.node === b.node) continue;
        edges.push({
          id: edges.length,
          a: a.node,
          b: b.node,
          kind: 'diagonal',
          width: KIND_WIDTH.diagonal(),
          island: island.id,
        });
      }
    }

    for (const line of lines) {
      const pts = hits.get(line)!;
      pts.sort((p, q) => p.t - q.t);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        if (a.node === b.node) continue;
        // Local streets yield to landmark grounds (plazas, the impound);
        // arterial-class roads never do.
        if (line.kind === 'local' && reserves.length > 0) {
          const na = nodes[a.node]!;
          const nb = nodes[b.node]!;
          const pad = KIND_WIDTH.local() / 2;
          if (reserves.some((r) => segmentHitsRect(na.x, na.z, nb.x, nb.z, pad, r))) continue;
        }
        edges.push({
          id: edges.length,
          a: a.node,
          b: b.node,
          kind: line.kind,
          width: KIND_WIDTH[line.kind](),
          island: island.id,
        });
      }
    }
  }

  // Bridges: connect the ring nodes on the forced alignments across water.
  const centro = islands.find((i) => i.id === 'centro')!;
  const norte = islands.find((i) => i.id === 'norte')!;
  const puerto = islands.find((i) => i.id === 'puerto')!;
  const mC = innerMargin(centro);
  const mN = innerMargin(norte);
  const mP = innerMargin(puerto);

  const cnA = getNode(BRIDGE_NORTE_X, centro.cz - (centro.halfD - mC), 'centro');
  const cnB = getNode(BRIDGE_NORTE_X, norte.cz + (norte.halfD - mN), 'norte');
  edges.push({
    id: edges.length,
    a: cnA,
    b: cnB,
    kind: 'bridge',
    width: KIND_WIDTH.bridge(),
    island: 'bridge',
    bridge: 'norte',
  });

  const puertoZ = bridgePuertoZ();
  const cpA = getNode(centro.cx - (centro.halfW - mC), puertoZ, 'centro');
  const cpB = getNode(puerto.cx + (puerto.halfW - mP), puertoZ, 'puerto');
  edges.push({
    id: edges.length,
    a: cpA,
    b: cpB,
    kind: 'bridge',
    width: KIND_WIDTH.bridge(),
    island: 'bridge',
    bridge: 'puerto',
  });

  return { nodes, edges };
}
