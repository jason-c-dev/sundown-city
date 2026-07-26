import type { Rng } from '../../core/rng';
import type { DistrictCatalog } from './districts';
import type { Lot } from './lots';

/**
 * Building massing (specs/02): inset footprint, extrude to floor count, 25%
 * chance of one setback tier, flat roof with 1-3 props. Windows are baked at
 * chunk time from the same building seed, so the skyline is stable.
 */
export const FLOOR_HEIGHT = 3;

export type RoofPropKind = 'ac' | 'tank' | 'vent';

export interface BuildingTier {
  w: number;
  d: number;
  /** Tier base and top heights above the plate. */
  y0: number;
  y1: number;
}

export interface Building {
  id: string;
  x: number;
  z: number;
  tiers: BuildingTier[];
  floors: number;
  color: string;
  hasAwning: boolean;
  neon: boolean;
  roofProps: { kind: RoofPropKind; x: number; z: number }[];
  /** Seed for per-window lit/unlit choices at bake time. */
  windowSeed: number;
}

export function buildBuildings(
  lots: readonly Lot[],
  districts: DistrictCatalog,
  rng: Rng,
): Building[] {
  const buildings: Building[] = [];
  const buildRng = rng.derive('buildings');

  for (const lot of lots) {
    if (lot.fill !== 'building') continue;
    const spec = districts[lot.district];
    const lotRng = buildRng.derive(lot.id);

    const inset = spec.yards ? 0.55 : spec.footprint;
    const w = Math.min(lot.w * inset, 30);
    const d = Math.min(lot.d * inset, 30);
    if (w < 6 || d < 6) continue;

    const floors = lotRng.int(spec.floors[0], spec.floors[1]);
    const h = floors * FLOOR_HEIGHT;
    const tiers: BuildingTier[] = [];
    if (floors >= 4 && lotRng.chance(0.25)) {
      const splitFloor = Math.max(2, Math.floor(floors * lotRng.range(0.45, 0.7)));
      tiers.push({ w, d, y0: 0, y1: splitFloor * FLOOR_HEIGHT });
      tiers.push({
        w: w * lotRng.range(0.55, 0.75),
        d: d * lotRng.range(0.55, 0.75),
        y0: splitFloor * FLOOR_HEIGHT,
        y1: h,
      });
    } else {
      tiers.push({ w, d, y0: 0, y1: h });
    }

    const roofProps: Building['roofProps'] = [];
    const top = tiers[tiers.length - 1]!;
    const propCount = lotRng.int(1, 3);
    const kinds: RoofPropKind[] = ['ac', 'tank', 'vent'];
    for (let i = 0; i < propCount; i++) {
      roofProps.push({
        kind: lotRng.pick(kinds),
        x: lotRng.range(-top.w * 0.3, top.w * 0.3),
        z: lotRng.range(-top.d * 0.3, top.d * 0.3),
      });
    }

    buildings.push({
      id: lot.id,
      x: lot.x,
      z: lot.z,
      tiers,
      floors,
      color: lotRng.pick(spec.palette),
      hasAwning: spec.awnings,
      neon: spec.neon && lotRng.chance(0.5),
      roofProps,
      windowSeed: lotRng.int(0, 0x7fffffff),
    });
  }
  return buildings;
}
