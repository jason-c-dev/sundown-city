import { config } from '../../config';
import type { Rng } from '../../core/rng';
import type { RoadNetwork } from './roads';
import { districtAt, getIslands, islandAt } from './islands';

/**
 * Instanced street props (specs/02): streetlights every 24 m on arterials,
 * palms every 12 m on waterfronts, hydrants/benches on locals, dumpsters in
 * industrial, traffic lights at lit intersections, parked-car slots on
 * locals. Pure transform lists — instancing happens at bake time.
 */
export type PropKind =
  | 'streetlight'
  | 'palm'
  | 'hydrant'
  | 'bench'
  | 'dumpster'
  | 'traffic_light';

export interface PropInstance {
  kind: PropKind;
  x: number;
  z: number;
  rotY: number;
  /** Traffic lights: 0 = governs NS approaches, 1 = EW (lamp color cycling). */
  group?: number;
}

export interface ParkedSlot {
  x: number;
  z: number;
  rotY: number;
}

const LIGHT_SPACING = 24;
const PALM_SPACING = 12;

export function buildProps(
  network: RoadNetwork,
  rng: Rng,
  parkLots: readonly { id: string; x: number; z: number; w: number; d: number }[] = [],
): { props: PropInstance[]; parkedSlots: ParkedSlot[] } {
  const props: PropInstance[] = [];
  const parkedSlots: ParkedSlot[] = [];
  const propRng = rng.derive('props');
  const islands = getIslands();
  const r = config.roads;

  // Pocket parks: a few palms and a bench each (specs/02).
  for (const lot of parkLots) {
    const lotRng = propRng.derive(lot.id);
    const trees = lotRng.int(2, 4);
    for (let i = 0; i < trees; i++) {
      props.push({
        kind: 'palm',
        x: lot.x + lotRng.range(-lot.w * 0.35, lot.w * 0.35),
        z: lot.z + lotRng.range(-lot.d * 0.35, lot.d * 0.35),
        rotY: lotRng.range(0, Math.PI * 2),
      });
    }
    props.push({ kind: 'bench', x: lot.x, z: lot.z, rotY: lotRng.range(0, Math.PI * 2) });
  }

  for (const edge of network.edges) {
    if (edge.kind === 'bridge' || edge.kind === 'diagonal') continue;
    const a = network.nodes[edge.a]!;
    const b = network.nodes[edge.b]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 10) continue;
    const ux = dx / len;
    const uz = dz / len;
    // Perpendicular (right of a->b).
    const px = -uz;
    const pz = ux;
    const curb = edge.width / 2 + 0.8;
    const heading = Math.atan2(ux, uz);

    if (edge.kind === 'waterfront') {
      // Palms on the seaward side: probe which side leaves the island sooner.
      const midX = (a.x + b.x) / 2;
      const midZ = (a.z + b.z) / 2;
      const seawardSign = islandAt(islands, midX + px * 30, midZ + pz * 30) === null ? 1 : -1;
      for (let t = PALM_SPACING; t < len - 4; t += PALM_SPACING) {
        props.push({
          kind: 'palm',
          x: a.x + ux * t + px * seawardSign * (curb + 1.5),
          z: a.z + uz * t + pz * seawardSign * (curb + 1.5),
          rotY: propRng.range(0, Math.PI * 2),
        });
      }
    }
    if (edge.kind === 'arterial' || edge.kind === 'waterfront') {
      for (let t = LIGHT_SPACING / 2; t < len - 4; t += LIGHT_SPACING) {
        const side = Math.floor(t / LIGHT_SPACING) % 2 === 0 ? 1 : -1;
        props.push({
          kind: 'streetlight',
          x: a.x + ux * t + px * side * curb,
          z: a.z + uz * t + pz * side * curb,
          rotY: heading + (side > 0 ? Math.PI : 0),
        });
      }
    }
    if (edge.kind === 'local') {
      const midX = (a.x + b.x) / 2;
      const midZ = (a.z + b.z) / 2;
      const island = islandAt(islands, midX, midZ);
      const district = island ? districtAt(island, midX, midZ) : null;

      // Sparse flavor props on the sidewalk.
      if (propRng.chance(0.5)) {
        const t = propRng.range(6, Math.max(7, len - 6));
        const side = propRng.chance(0.5) ? 1 : -1;
        const kind = district === 'industrial' || district === 'port'
          ? 'dumpster'
          : propRng.chance(0.5)
            ? 'hydrant'
            : 'bench';
        props.push({
          kind,
          x: a.x + ux * t + px * side * (curb + 0.6),
          z: a.z + uz * t + pz * side * (curb + 0.6),
          rotY: heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2),
        });
      }

      // Curb parking slots every ~9 m, both sides (occupancy decided at M4).
      // Offset keeps a parked 1.85 m car clear of the 2 m lane line.
      for (let t = 7; t < len - 7; t += 9) {
        for (const side of [1, -1]) {
          parkedSlots.push({
            x: a.x + ux * t + px * side * (edge.width / 2 - 1.0),
            z: a.z + uz * t + pz * side * (edge.width / 2 - 1.0),
            rotY: heading + (side > 0 ? 0 : Math.PI),
          });
        }
      }
    }
  }

  // Traffic lights: one per corner of a lit intersection. Opposite corner
  // pairs govern one axis each, so their lamps can cycle with the phases.
  for (const node of network.nodes) {
    if (!node.lit) continue;
    const off = r.arterialWidth / 2 + 1.2;
    for (const [sx, sz] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      props.push({
        kind: 'traffic_light',
        x: node.x + sx * off,
        z: node.z + sz * off,
        rotY: Math.atan2(-sx, -sz),
        group: sx * sz > 0 ? 0 : 1,
      });
    }
  }

  return { props, parkedSlots };
}
