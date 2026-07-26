import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVE_KEY, type SaveData, clearSave, hasSave, readSave, writeSave } from '../src/core/save';

function makeStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
}

const validSave: SaveData = {
  version: 1,
  seed: 1977,
  money: 350,
  missionFlags: { m01: 'done', m02: 'failed' },
  activeMission: null,
  unlockedBridges: ['bridge_norte'],
  ownedCars: [],
  playerPos: [10, 1.5, -20],
  hour: 21.25,
  collectibles: [3, 7],
  hp: 80,
  armor: 25,
  pistolOwned: true,
  ammo: 24,
};

describe('save', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips valid data', () => {
    expect(writeSave(validSave)).toBe(true);
    expect(readSave()).toEqual(validSave);
    expect(hasSave()).toBe(true);
  });

  it('returns null when no save exists', () => {
    expect(readSave()).toBeNull();
    expect(hasSave()).toBe(false);
  });

  it('rejects corrupt JSON without throwing', () => {
    localStorage.setItem(SAVE_KEY, '{not json');
    expect(readSave()).toBeNull();
  });

  it('rejects a version mismatch', () => {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...validSave, version: 2 }));
    expect(readSave()).toBeNull();
  });

  it('rejects structurally invalid saves', () => {
    const broken: unknown[] = [
      { ...validSave, seed: 'abc' },
      { ...validSave, playerPos: [1, 2] },
      { ...validSave, missionFlags: { m01: 'maybe' } },
      { ...validSave, unlockedBridges: [1, 2] },
      { ...validSave, activeMission: 42 },
      'a string',
      null,
    ];
    for (const bad of broken) {
      localStorage.setItem(SAVE_KEY, JSON.stringify(bad));
      expect(readSave()).toBeNull();
    }
  });

  it('clearSave removes the entry', () => {
    writeSave(validSave);
    clearSave();
    expect(readSave()).toBeNull();
  });

  it('write failure reports false instead of throwing', () => {
    vi.stubGlobal('localStorage', {
      ...makeStorage(),
      setItem: () => {
        throw new Error('quota');
      },
    });
    expect(writeSave(validSave)).toBe(false);
  });
});
