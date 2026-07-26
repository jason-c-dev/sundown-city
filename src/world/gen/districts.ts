import districtsJson from '../../../content/districts.json';
import type { DistrictId } from './islands';

/**
 * District content schema + validation (specs/02). Lives in
 * content/districts.json — tuning a district must never touch src/.
 */
export interface DistrictSpec {
  floors: [number, number];
  /** Lot footprint fill fraction. */
  footprint: number;
  palette: string[];
  parkChance: number;
  parkingChance: number;
  awnings: boolean;
  neon: boolean;
  yards: boolean;
}

class ContentError extends Error {}

function validateDistrict(v: unknown, name: string): DistrictSpec {
  if (typeof v !== 'object' || v === null) {
    throw new ContentError(`content/districts.json: "${name}" must be an object`);
  }
  const o = v as Record<string, unknown>;
  const floors = o['floors'];
  if (
    !Array.isArray(floors) ||
    floors.length !== 2 ||
    typeof floors[0] !== 'number' ||
    typeof floors[1] !== 'number' ||
    floors[0] < 1 ||
    floors[1] < floors[0]
  ) {
    throw new ContentError(`content/districts.json: ${name}.floors must be [min>=1, max>=min]`);
  }
  const numIn01 = (field: string): number => {
    const n = o[field];
    if (typeof n !== 'number' || n < 0 || n > 1) {
      throw new ContentError(`content/districts.json: ${name}.${field} must be in [0,1]`);
    }
    return n;
  };
  const bool = (field: string): boolean => {
    const b = o[field];
    if (typeof b !== 'boolean') {
      throw new ContentError(`content/districts.json: ${name}.${field} must be boolean`);
    }
    return b;
  };
  const palette = o['palette'];
  if (!Array.isArray(palette) || palette.length === 0 || !palette.every((c) => typeof c === 'string')) {
    throw new ContentError(`content/districts.json: ${name}.palette must be a non-empty string array`);
  }
  return {
    floors: [floors[0], floors[1]],
    footprint: numIn01('footprint'),
    palette: palette as string[],
    parkChance: numIn01('parkChance'),
    parkingChance: numIn01('parkingChance'),
    awnings: bool('awnings'),
    neon: bool('neon'),
    yards: bool('yards'),
  };
}

export type DistrictCatalog = Record<DistrictId, DistrictSpec>;

export function loadDistricts(): DistrictCatalog {
  const raw = districtsJson as unknown;
  if (typeof raw !== 'object' || raw === null) {
    throw new ContentError('content/districts.json: root must be an object');
  }
  const out = {} as DistrictCatalog;
  const required: DistrictId[] = ['downtown', 'oldtown', 'suburbs', 'beach', 'industrial', 'port'];
  for (const id of required) {
    const spec = (raw as Record<string, unknown>)[id];
    if (spec === undefined) {
      throw new ContentError(`content/districts.json: missing required district "${id}"`);
    }
    out[id] = validateDistrict(spec, id);
  }
  return out;
}
