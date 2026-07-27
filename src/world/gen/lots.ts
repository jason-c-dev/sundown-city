import { config } from '../../config';
import type { Rng } from '../../core/rng';
import { districtAt, getIslands, type DistrictId, type Island, type IslandId } from './islands';
import { innerMargin, type RoadNetwork } from './roads';
import type { DistrictCatalog } from './districts';

/**
 * Blocks and lots (specs/02): the space between streets subdivides into lots
 * of 16-28 m frontage; district config decides fill (building, parking lot,
 * pocket park). Pure logic, seeded, deterministic.
 */
export type LotFill = 'building' | 'parking' | 'park';

export interface Lot {
  id: string;
  island: IslandId;
  district: DistrictId;
  fill: LotFill;
  /** Lot rect (world space, y = plate top). */
  x: number;
  z: number;
  w: number;
  d: number;
}

/** Rects that lots must not intersect (plazas, landmark grounds). */
export interface CarveRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

const MIN_LOT = 14;

export function rectsOverlap(ax: number, az: number, aw: number, ad: number, b: CarveRect): boolean {
  return (
    Math.abs(ax - b.x) < (aw + b.w) / 2 && Math.abs(az - b.z) < (ad + b.d) / 2
  );
}

/** True when (x, z), padded, falls inside any of the rects. */
export function insideAnyRect(rects: readonly CarveRect[], x: number, z: number, pad: number): boolean {
  return rects.some((r) => rectsOverlap(x, z, pad * 2, pad * 2, r));
}

/** Distance from a point to Centro's diagonal avenue centerline. */
export function diagonalDistance(island: Island, x: number, z: number): number {
  const m = innerMargin(island);
  const x0 = island.cx - (island.halfW - m);
  const z0 = island.cz + (island.halfD - m);
  const x1 = island.cx + (island.halfW - m);
  const z1 = island.cz - (island.halfD - m);
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / lenSq));
  return Math.hypot(x - (x0 + dx * t), z - (z0 + dz * t));
}

export function buildLots(
  network: RoadNetwork,
  districts: DistrictCatalog,
  rng: Rng,
  carves: readonly CarveRect[],
): Lot[] {
  const lots: Lot[] = [];
  const r = config.roads;

  for (const island of getIslands()) {
    const islandRng = rng.derive(`lots:${island.id}`);

    // Recover the grid lines from the network's axis-aligned edges.
    const xs = new Set<number>();
    const zs = new Set<number>();
    const widthAtX = new Map<number, number>();
    const widthAtZ = new Map<number, number>();
    for (const edge of network.edges) {
      if (edge.island !== island.id || edge.kind === 'diagonal') continue;
      const a = network.nodes[edge.a]!;
      const b = network.nodes[edge.b]!;
      if (Math.abs(a.x - b.x) < 0.01) {
        const x = Math.round(a.x * 100) / 100;
        xs.add(x);
        widthAtX.set(x, Math.max(widthAtX.get(x) ?? 0, edge.width));
      } else if (Math.abs(a.z - b.z) < 0.01) {
        const z = Math.round(a.z * 100) / 100;
        zs.add(z);
        widthAtZ.set(z, Math.max(widthAtZ.get(z) ?? 0, edge.width));
      }
    }
    const xsSorted = [...xs].sort((p, q) => p - q);
    const zsSorted = [...zs].sort((p, q) => p - q);

    for (let i = 0; i < xsSorted.length - 1; i++) {
      for (let j = 0; j < zsSorted.length - 1; j++) {
        const x0 = xsSorted[i]!;
        const x1 = xsSorted[i + 1]!;
        const z0 = zsSorted[j]!;
        const z1 = zsSorted[j + 1]!;
        const left = x0 + (widthAtX.get(x0) ?? 0) / 2 + r.sidewalkWidth;
        const right = x1 - (widthAtX.get(x1) ?? 0) / 2 - r.sidewalkWidth;
        const top = z0 + (widthAtZ.get(z0) ?? 0) / 2 + r.sidewalkWidth;
        const bottom = z1 - (widthAtZ.get(z1) ?? 0) / 2 - r.sidewalkWidth;
        const w = right - left;
        const d = bottom - top;
        if (w < MIN_LOT || d < MIN_LOT) continue;

        const cx = (left + right) / 2;
        const cz = (top + bottom) / 2;
        const district = districtAt(island, cx, cz);
        const spec = districts[district];

        // Subdivide the block into a lot grid at 16-28 m frontage.
        const cols = Math.max(1, Math.floor(w / islandRng.range(16, 28)));
        const rows = Math.max(1, Math.floor(d / islandRng.range(16, 28)));
        const lw = w / cols;
        const ld = d / rows;
        for (let ci = 0; ci < cols; ci++) {
          for (let ri = 0; ri < rows; ri++) {
            const lx = left + lw * (ci + 0.5);
            const lz = top + ld * (ri + 0.5);
            if (
              island.id === 'centro' &&
              diagonalDistance(island, lx, lz) <
                r.arterialWidth / 2 + Math.hypot(lw, ld) / 2 + r.sidewalkWidth
            ) {
              continue; // the diagonal avenue cuts through here (corner-safe)
            }
            if (carves.some((c) => rectsOverlap(lx, lz, lw, ld, c))) continue;

            const roll = islandRng.next();
            let fill: LotFill = 'building';
            if (roll < spec.parkChance) fill = 'park';
            else if (roll < spec.parkChance + spec.parkingChance) fill = 'parking';

            lots.push({
              id: `${island.id}:${i}:${j}:${ci}:${ri}`,
              island: island.id,
              district,
              fill,
              x: lx,
              z: lz,
              w: lw,
              d: ld,
            });
          }
        }
      }
    }
  }
  return lots;
}
