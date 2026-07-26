import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { generateWorld } from '../src/world/worldData';
import { districtAt, getIslands, insideIsland, islandAt } from '../src/world/gen/islands';

/** M3 gate: same seed -> identical city; structures are sane and populated. */

const world = generateWorld(1977);

describe('world generation', () => {
  it('same seed produces the identical city (hash-proven)', () => {
    const again = generateWorld(1977);
    expect(again.genHash).toBe(world.genHash);
    expect(again.buildings.length).toBe(world.buildings.length);
    expect(again.buildings[10]).toEqual(world.buildings[10]);
  });

  it('different seeds produce different cities', () => {
    const other = generateWorld(42);
    expect(other.genHash).not.toBe(world.genHash);
  });

  it('generates a real city worth of content', () => {
    expect(world.buildings.length).toBeGreaterThan(120);
    expect(world.lots.length).toBeGreaterThan(world.buildings.length);
    expect(world.props.length).toBeGreaterThan(300);
    expect(world.parkedSlots.length).toBeGreaterThan(100);
    expect(world.landmarks.length).toBeGreaterThanOrEqual(15);
    expect(world.barriers.length).toBe(4);
  });

  it('every building sits on its island, in a matching district palette', () => {
    const islands = getIslands();
    for (const b of world.buildings.filter((_, i) => i % 7 === 0)) {
      const island = islandAt(islands, b.x, b.z);
      expect(island).not.toBeNull();
      const district = districtAt(island!, b.x, b.z);
      const palette = world.districts[district].palette;
      expect(palette).toContain(b.color);
    }
  });

  it('buildings never overlap road corridors', () => {
    // Sample: building rects must not contain any lane-center sample point.
    const p = { x: 0, z: 0 };
    for (const edge of world.lanes.edges.filter((_, i) => i % 5 === 0)) {
      for (const t of [0.25, 0.5, 0.75]) {
        world.lanes.laneCenterAt(edge, t, p);
        for (const b of world.buildings) {
          const tier = b.tiers[0]!;
          const inX = Math.abs(p.x - b.x) < tier.w / 2;
          const inZ = Math.abs(p.z - b.z) < tier.d / 2;
          expect(inX && inZ).toBe(false);
        }
      }
    }
  });

  it('landmarks never sit on road corridors (M4 traffic prerequisite)', () => {
    // Every landmark rect must clear every road corridor by the margin the
    // placement search promises — the review blocker that motivated this.
    const coastExempt = new Set(['ferry_dock', 'lighthouse', 'crane']);
    for (const lm of world.landmarks) {
      for (const edge of world.network.edges) {
        const a = world.network.nodes[edge.a]!;
        const b = world.network.nodes[edge.b]!;
        const pad = edge.width / 2 + 1;
        const hw = lm.w / 2;
        const hd = lm.d / 2;
        // Conservative point-sample along the road centerline.
        for (let t = 0; t <= 1.0001; t += 0.05) {
          const px = a.x + (b.x - a.x) * t;
          const pz = a.z + (b.z - a.z) * t;
          const inX = Math.abs(px - lm.x) < hw + pad;
          const inZ = Math.abs(pz - lm.z) < hd + pad;
          if (inX && inZ) {
            throw new Error(
              `${lm.id} (${lm.kind}) overlaps road edge ${edge.id} (${edge.kind}) near ${px.toFixed(0)},${pz.toFixed(0)}`,
            );
          }
        }
      }
      void coastExempt;
    }
  });

  it('landmark set covers the campaign needs', () => {
    const kinds = new Set(world.landmarks.map((l) => l.kind));
    for (const required of [
      'plaza',
      'city_hall',
      'garage',
      'spray_shop',
      'gun_kiosk',
      'lighthouse',
      'motel',
      'crane',
      'impound',
      'radio_tower',
      'ferry_dock',
      'hospital',
    ]) {
      expect(kinds.has(as(required))).toBe(true);
    }
    // One hospital per island (wasted respawn).
    expect(world.landmarks.filter((l) => l.kind === 'hospital').length).toBe(3);
  });

  it('floors respect district ranges', () => {
    for (const b of world.buildings.filter((_, i) => i % 11 === 0)) {
      const island = islandAt(getIslands(), b.x, b.z)!;
      const spec = world.districts[districtAt(island, b.x, b.z)];
      expect(b.floors).toBeGreaterThanOrEqual(spec.floors[0]);
      expect(b.floors).toBeLessThanOrEqual(spec.floors[1]);
    }
  });

  it('islands do not overlap each other', () => {
    const islands = getIslands();
    for (let i = 0; i < islands.length; i++) {
      for (let j = i + 1; j < islands.length; j++) {
        const a = islands[i]!;
        const b = islands[j]!;
        const gapX = Math.abs(a.cx - b.cx) - (a.halfW + b.halfW);
        const gapZ = Math.abs(a.cz - b.cz) - (a.halfD + b.halfD);
        expect(Math.max(gapX, gapZ)).toBeGreaterThan(40); // real water between
      }
    }
  });

  it('islands fit inside the sea', () => {
    const w = config.world;
    for (const island of getIslands()) {
      expect(Math.abs(island.cx) + island.halfW).toBeLessThan(w.seaHalfW);
      expect(Math.abs(island.cz) + island.halfD).toBeLessThan(w.seaHalfD);
    }
  });

  it('island membership and shore distance behave', () => {
    const centro = getIslands()[0]!;
    expect(insideIsland(centro, centro.cx, centro.cz)).toBe(true);
    expect(insideIsland(centro, centro.cx + centro.halfW + 5, centro.cz)).toBe(false);
  });
});

function as<T = never>(v: unknown): T {
  return v as T;
}
