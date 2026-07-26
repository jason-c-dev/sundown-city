import { describe, expect, it } from 'vitest';
import { Rng, hashString, mulberry32, resolveSeed } from '../src/core/rng';

describe('mulberry32', () => {
  it('is deterministic for the same seed', () => {
    const a = mulberry32(1977);
    const b = mulberry32(1977);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });

  it('produces different streams for different seeds', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    expect(seqA).not.toEqual(seqB);
  });

  it('stays in [0, 1) with a sane mean', () => {
    const next = mulberry32(42);
    let sum = 0;
    const n = 10_000;
    for (let i = 0; i < n; i++) {
      const v = next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / n).toBeGreaterThan(0.48);
    expect(sum / n).toBeLessThan(0.52);
  });
});

describe('Rng', () => {
  it('range stays within [min, max)', () => {
    const rng = new Rng(7);
    for (let i = 0; i < 1000; i++) {
      const v = rng.range(-5, 5);
      expect(v).toBeGreaterThanOrEqual(-5);
      expect(v).toBeLessThan(5);
    }
  });

  it('int is inclusive on both ends', () => {
    const rng = new Rng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(rng.int(0, 2));
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });

  it('chance handles the extremes', () => {
    const rng = new Rng(7);
    for (let i = 0; i < 100; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });

  it('pick returns members and throws on empty', () => {
    const rng = new Rng(7);
    const arr = ['a', 'b', 'c'];
    for (let i = 0; i < 100; i++) expect(arr).toContain(rng.pick(arr));
    expect(() => rng.pick([])).toThrow('empty');
  });

  it('derive gives stable, independent streams', () => {
    const a = new Rng(1977).derive('roads');
    const b = new Rng(1977).derive('roads');
    const c = new Rng(1977).derive('buildings');
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    const seqC = Array.from({ length: 20 }, () => c.next());
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
  });

  it('consuming the parent does not perturb derived streams', () => {
    const parent1 = new Rng(1977);
    const child1 = parent1.derive('props');
    const first1 = child1.next();

    const parent2 = new Rng(1977);
    for (let i = 0; i < 50; i++) parent2.next();
    const child2 = parent2.derive('props');
    expect(child2.next()).toBe(first1);
  });
});

describe('resolveSeed', () => {
  it('parses ?seed=N', () => {
    expect(resolveSeed('?seed=123', 1977)).toBe(123);
  });

  it('falls back on missing or garbage values', () => {
    expect(resolveSeed('', 1977)).toBe(1977);
    expect(resolveSeed('?seed=', 1977)).toBe(1977);
    expect(resolveSeed('?seed=abc', 1977)).toBe(1977);
    expect(resolveSeed('?other=1', 1977)).toBe(1977);
  });
});

describe('hashString', () => {
  it('is stable and discriminates', () => {
    expect(hashString('roads')).toBe(hashString('roads'));
    expect(hashString('roads')).not.toBe(hashString('buildings'));
  });
});

describe('golden values (known answers pin streams across refactors)', () => {
  // If any of these fail, the world layout for every seed has silently
  // changed. That is only acceptable behind a deliberate DECISIONS.md entry.
  it('mulberry32 sequences match recorded values', () => {
    const g = mulberry32(1977);
    expect(g()).toBeCloseTo(0.99595979321748018, 15);
    expect(g()).toBeCloseTo(0.69133043102920055, 15);
    expect(g()).toBeCloseTo(0.14817434060387313, 15);
    expect(mulberry32(1)()).toBeCloseTo(0.62707394058816135, 15);
  });

  it('hashString matches recorded values', () => {
    expect(hashString('roads')).toBe(554668344);
  });

  it('derive produces the recorded child seed and stream', () => {
    const child = new Rng(1977).derive('roads');
    expect(child.seed).toBe(154779647);
    expect(child.next()).toBeCloseTo(0.00447863433510065, 15);
  });
});

describe('derive stream separation', () => {
  it('chained derives are order-sensitive (non-commutative)', () => {
    const ab = new Rng(1977).derive('a').derive('b');
    const ba = new Rng(1977).derive('b').derive('a');
    expect(ab.seed).not.toBe(ba.seed);
  });

  it('deriving the same label twice does not return to the parent seed', () => {
    const parent = new Rng(1977);
    const aa = parent.derive('a').derive('a');
    expect(aa.seed).not.toBe(parent.seed);
  });
});
