/**
 * Deterministic seeded RNG. All world-generation randomness flows from one
 * seed through this module — no `Math.random()` in gameplay or gen code.
 * Same seed, same city, always.
 */

/** Canonical mulberry32: fast 32-bit PRNG, plenty for procedural gen. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit string hash — stable across sessions, used for derived streams. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export class Rng {
  readonly seed: number;
  private readonly next01: () => number;

  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.next01 = mulberry32(this.seed);
  }

  /** Uniform float in [0, 1). */
  next(): number {
    return this.next01();
  }

  /** Uniform float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next01();
  }

  /** Uniform integer in [min, max], both inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next01() * (max - min + 1));
  }

  /** True with probability p. */
  chance(p: number): boolean {
    return this.next01() < p;
  }

  /** Random element. Throws on an empty array rather than returning undefined. */
  pick<T>(arr: readonly T[]): T {
    if (arr.length === 0) throw new Error('Rng.pick: empty array');
    return arr[this.int(0, arr.length - 1)] as T;
  }

  /**
   * Independent child stream for a named subsystem. Same parent seed + label
   * always yields the same stream, and consuming one stream never perturbs
   * another — this keeps the city stable as systems evolve.
   * Murmur3-style finalizer: non-commutative and non-self-inverse, so chained
   * derives never alias (derive('a').derive('b') !== derive('b').derive('a')).
   */
  derive(label: string): Rng {
    let h = this.seed >>> 0;
    h = Math.imul(h ^ hashString(label), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h = (h ^ (h >>> 16)) >>> 0;
    return new Rng(h);
  }
}

/** Seed from `?seed=N` when present and numeric, else the fallback. */
export function resolveSeed(search: string, fallback: number): number {
  const raw = new URLSearchParams(search).get('seed');
  if (raw !== null && raw !== '' && Number.isFinite(Number(raw))) {
    return Number(raw) >>> 0;
  }
  return fallback >>> 0;
}
