import spawnJson from '../../../content/spawn.json';
import { config } from '../../config';
import type { DistrictId } from './islands';

/**
 * Spawn density tables (specs/03, specs/04): per-district traffic/ped
 * density, night multipliers, and district-weighted car archetypes. Content
 * — tuning densities must never touch src/.
 */
export interface SpawnTables {
  districts: Record<DistrictId, { traffic: number; peds: number }>;
  nightMultiplier: { traffic: number; peds: number };
  beachNightPedsMultiplier: number;
  archetypeWeights: Record<DistrictId, Record<string, number>>;
}

class ContentError extends Error {}

const DISTRICTS: DistrictId[] = ['downtown', 'oldtown', 'suburbs', 'beach', 'industrial', 'port'];

export function loadSpawnTables(): SpawnTables {
  const raw = spawnJson as unknown;
  if (typeof raw !== 'object' || raw === null) {
    throw new ContentError('content/spawn.json: root must be an object');
  }
  const o = raw as Record<string, unknown>;
  const districts = o['districts'] as Record<string, { traffic?: unknown; peds?: unknown }>;
  const weights = o['archetypeWeights'] as Record<string, Record<string, unknown>>;
  if (typeof districts !== 'object' || districts === null) {
    throw new ContentError('content/spawn.json: districts must be an object');
  }
  for (const d of DISTRICTS) {
    const entry = districts[d];
    if (!entry || typeof entry['traffic'] !== 'number' || typeof entry['peds'] !== 'number') {
      throw new ContentError(`content/spawn.json: districts.${d} needs numeric traffic and peds`);
    }
    const w = weights?.[d];
    if (!w || Object.keys(w).length === 0 || !Object.values(w).every((v) => typeof v === 'number' && v > 0)) {
      throw new ContentError(`content/spawn.json: archetypeWeights.${d} needs positive numeric weights`);
    }
  }
  const night = o['nightMultiplier'] as { traffic?: unknown; peds?: unknown };
  if (!night || typeof night['traffic'] !== 'number' || typeof night['peds'] !== 'number') {
    throw new ContentError('content/spawn.json: nightMultiplier needs traffic and peds');
  }
  if (typeof o['beachNightPedsMultiplier'] !== 'number') {
    throw new ContentError('content/spawn.json: beachNightPedsMultiplier must be a number');
  }
  return raw as SpawnTables;
}

/** Density multiplier for the hour (night thins the streets, specs/03). */
export function hourMultiplier(tables: SpawnTables, kind: 'traffic' | 'peds', hour: number): number {
  const night = hour >= config.dayNight.lightsOnHour + 1 || hour < config.dayNight.lightsOffHour;
  return night ? tables.nightMultiplier[kind] : 1;
}
