/**
 * Versioned localStorage save (specs/01). M0 ships the shape and guards;
 * the pause menu wires it up at M6. Corrupt or mismatched saves are rejected
 * (return null), never thrown — the game must boot regardless.
 */
export const SAVE_KEY = 'sundown.save.v1';
export const SAVE_VERSION = 1;

export interface SaveData {
  version: typeof SAVE_VERSION;
  seed: number;
  money: number;
  missionFlags: Record<string, 'done' | 'failed'>;
  activeMission: string | null;
  unlockedBridges: string[];
  ownedCars: string[];
  playerPos: [number, number, number];
  hour: number;
  collectibles: number[];
  /** M5 state: vitals and armament persist across saves. */
  hp: number;
  armor: number;
  pistolOwned: boolean;
  ammo: number;
}

export function writeSave(data: SaveData): boolean {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function readSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isSaveData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function hasSave(): boolean {
  return readSave() !== null;
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // Storage unavailable (private mode etc.) — nothing to clear.
  }
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function isNumberArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'number');
}

function isSaveData(v: unknown): v is SaveData {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  if (o['version'] !== SAVE_VERSION) return false;
  if (typeof o['seed'] !== 'number' || typeof o['money'] !== 'number') return false;
  if (typeof o['hour'] !== 'number') return false;
  if (o['activeMission'] !== null && typeof o['activeMission'] !== 'string') return false;
  if (!isStringArray(o['unlockedBridges']) || !isStringArray(o['ownedCars'])) return false;
  if (!isNumberArray(o['collectibles'])) return false;
  const pos = o['playerPos'];
  if (!isNumberArray(pos) || pos.length !== 3) return false;
  const flags = o['missionFlags'];
  if (typeof flags !== 'object' || flags === null) return false;
  for (const val of Object.values(flags)) {
    if (val !== 'done' && val !== 'failed') return false;
  }
  if (typeof o['hp'] !== 'number' || typeof o['armor'] !== 'number') return false;
  if (typeof o['pistolOwned'] !== 'boolean' || typeof o['ammo'] !== 'number') return false;
  return true;
}
