import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildRoadNetwork } from '../src/world/gen/roads';
import { LaneGraph, lightStateFor } from '../src/world/laneGraph';
import { SidewalkGraph } from '../src/world/sidewalks';
import { config } from '../src/config';

/** specs/02 gate: connectivity, A*, light phases, crossings — unit-tested. */

const network = buildRoadNetwork(new Rng(1977));
const lanes = new LaneGraph(network);
lanes.bridgeOpen.norte = true;
lanes.bridgeOpen.puerto = true;
const sidewalks = new SidewalkGraph(network);

describe('road network', () => {
  it('generates a substantial, deterministic network', () => {
    expect(network.nodes.length).toBeGreaterThan(100);
    expect(network.edges.length).toBeGreaterThan(150);
    const again = buildRoadNetwork(new Rng(1977));
    expect(again.nodes).toEqual(network.nodes);
    expect(again.edges).toEqual(network.edges);
    const different = buildRoadNetwork(new Rng(42));
    expect(JSON.stringify(different.edges)).not.toEqual(JSON.stringify(network.edges));
  });

  it('has exactly two bridges on the forced alignments', () => {
    const bridges = network.edges.filter((e) => e.kind === 'bridge');
    expect(bridges.length).toBe(2);
    expect(bridges.some((b) => b.bridge === 'norte')).toBe(true);
    expect(bridges.some((b) => b.bridge === 'puerto')).toBe(true);
  });

  it('lights exist only at arterial-class crossings', () => {
    const lit = network.nodes.filter((n) => n.lit);
    expect(lit.length).toBeGreaterThan(10);
    expect(lit.length).toBeLessThan(network.nodes.length / 2);
  });
});

describe('lane graph', () => {
  it('whole map is strongly reachable through directed lanes (bridges included)', () => {
    const start = lanes.edges[0]!;
    const seenNodes = new Set<number>([start.from]);
    const stack = [start];
    const seenEdges = new Set<number>([start.id]);
    while (stack.length > 0) {
      const edge = stack.pop()!;
      seenNodes.add(edge.to);
      for (const next of lanes.nextEdges(edge)) {
        if (!seenEdges.has(next.id)) {
          seenEdges.add(next.id);
          stack.push(next);
        }
      }
    }
    expect(seenNodes.size).toBe(network.nodes.length);
  });

  it('A* finds same-island and cross-bridge paths with edge continuity', () => {
    const centroNodes = network.nodes.filter((n) => n.island === 'centro');
    const norteNodes = network.nodes.filter((n) => n.island === 'norte');
    const puertoNodes = network.nodes.filter((n) => n.island === 'puerto');

    for (const [from, to] of [
      [centroNodes[0]!.id, centroNodes[centroNodes.length - 1]!.id],
      [centroNodes[2]!.id, norteNodes[Math.floor(norteNodes.length / 2)]!.id],
      [norteNodes[0]!.id, puertoNodes[puertoNodes.length - 1]!.id],
    ]) {
      const path = lanes.pathTo(from!, to!);
      expect(path).not.toBeNull();
      expect(path!.length).toBeGreaterThan(0);
      expect(path![0]!.from).toBe(from);
      expect(path![path!.length - 1]!.to).toBe(to);
      for (let i = 1; i < path!.length; i++) {
        expect(path![i]!.from).toBe(path![i - 1]!.to);
      }
    }
  });

  it('lanes offset to the right of travel', () => {
    // Find a vertical edge and check both directions mirror correctly.
    const vertical = lanes.edges.find((e) => {
      const a = network.nodes[e.from]!;
      const b = network.nodes[e.to]!;
      return Math.abs(b.x - a.x) < 0.01 && b.z < a.z; // northbound (-z)
    })!;
    const p = { x: 0, z: 0 };
    lanes.laneCenterAt(vertical, 0.5, p);
    const road = network.nodes[vertical.from]!;
    expect(p.x).toBeGreaterThan(road.x); // northbound offsets east (+x)
  });

  it('nextEdges refuses U-turns except at dead ends', () => {
    for (const edge of lanes.edges.slice(0, 200)) {
      const nexts = lanes.nextEdges(edge);
      expect(nexts.length).toBeGreaterThan(0);
      const outDegree = lanes.edges.filter((e) => e.from === edge.to).length;
      const hasNonUTurn = lanes.edges.some(
        (e) => e.from === edge.to && !(e.roadEdge === edge.roadEdge && e.to === edge.from),
      );
      if (hasNonUTurn) {
        for (const n of nexts) {
          expect(n.roadEdge === edge.roadEdge && n.to === edge.from).toBe(false);
        }
      } else {
        expect(outDegree).toBeGreaterThan(0);
      }
    }
  });

  it('nearestLane snaps onto the network', () => {
    const node = network.nodes.find((n) => n.island === 'centro')!;
    const hit = lanes.nearestLane(node.x + 3, node.z + 1);
    expect(hit).not.toBeNull();
    expect(hit!.distance).toBeLessThan(15);
  });

  it('assigns phase groups by travel axis; diagonal approaches yield', () => {
    const lit = lanes.edges.filter((e) => e.phaseAtEnd >= 0);
    expect(lit.length).toBeGreaterThan(0);
    let sawYield = false;
    for (const edge of lit) {
      const road = network.edges[edge.roadEdge]!;
      if (road.kind === 'diagonal') {
        // A 4-phase timer cannot protect a road crossing both axes.
        expect(edge.phaseAtEnd).toBe(2);
        sawYield = true;
        continue;
      }
      const a = network.nodes[edge.from]!;
      const b = network.nodes[edge.to]!;
      const expected = Math.abs(b.z - a.z) >= Math.abs(b.x - a.x) ? 0 : 1;
      expect(edge.phaseAtEnd).toBe(expected);
    }
    expect(sawYield).toBe(true);
    expect(lightStateFor(2, 0.1)).toBe('red'); // yield lanes read red
  });

  it('closed bridges block routing until opened', () => {
    const closed = new LaneGraph(network); // bridgeOpen defaults false
    const centroNode = network.nodes.find((n) => n.island === 'centro')!;
    const norteNode = network.nodes.find((n) => n.island === 'norte')!;
    expect(closed.pathTo(centroNode.id, norteNode.id)).toBeNull();
    closed.bridgeOpen.norte = true;
    expect(closed.pathTo(centroNode.id, norteNode.id)).not.toBeNull();
  });
});

const g = config.roads.lightGreenSeconds;
const a = config.roads.lightAmberSeconds;

describe('light phases', () => {

  it('cycles NS green/amber then EW green/amber', () => {
    expect(lightStateFor(0, 0.1)).toBe('green');
    expect(lightStateFor(1, 0.1)).toBe('red');
    expect(lightStateFor(0, g + a / 2)).toBe('amber');
    expect(lightStateFor(0, g + a + 0.1)).toBe('red');
    expect(lightStateFor(1, g + a + 0.1)).toBe('green');
    expect(lightStateFor(1, 2 * g + a + a / 2)).toBe('amber');
    expect(lightStateFor(0, 2 * (g + a) + 0.1)).toBe('green'); // wrapped
  });

  it('unsignalled approaches read green', () => {
    expect(lightStateFor(-1, 5)).toBe('green');
  });
});

describe('sidewalk graph', () => {
  it('builds corners and block edges', () => {
    expect(sidewalks.nodes.length).toBeGreaterThan(200);
    expect(sidewalks.edges.length).toBeGreaterThan(200);
  });

  it('phase-gated crossings exist and map to the crossed axis', () => {
    const gated = sidewalks.edges.filter((e) => e.crossesGroup >= 0);
    expect(gated.length).toBeGreaterThan(20);
    for (const edge of gated.slice(0, 60)) {
      const a = sidewalks.nodes[edge.a]!;
      const b = sidewalks.nodes[edge.b]!;
      const eastWest = Math.abs(b.x - a.x) > Math.abs(b.z - a.z);
      // Walking east-west crosses the vertical (NS) road and vice versa.
      expect(edge.crossesGroup).toBe(eastWest ? 0 : 1);
    }
  });

  it('crossings are walkable exactly while the crossed traffic is red', () => {
    const gated = sidewalks.edges.find((e) => e.crossesGroup === 0)!;
    expect(sidewalks.isWalkable(gated, 0.1)).toBe(false); // NS green -> unsafe
    expect(sidewalks.isWalkable(gated, g + a + 0.1)).toBe(true); // NS red
    const plain = sidewalks.edges.find((e) => e.crossesGroup === -1)!;
    expect(sidewalks.isWalkable(plain, 0.1)).toBe(true);
  });

  it('sidewalk graph forms a few large components (islands, diagonal halves)', () => {
    // Bridges carry no sidewalks and the diagonal severs Centro's corners,
    // so the graph is deliberately multi-component: assert big healthy
    // components rather than global connectivity.
    const visited = new Set<number>();
    const sizes: number[] = [];
    for (const start of sidewalks.nodes) {
      if (visited.has(start.id) || sidewalks.neighbors(start.id).length === 0) continue;
      let size = 0;
      const queue = [start.id];
      visited.add(start.id);
      while (queue.length > 0) {
        const n = queue.pop()!;
        size++;
        for (const eId of sidewalks.neighbors(n)) {
          const other = sidewalks.otherEnd(sidewalks.edge(eId), n);
          if (!visited.has(other)) {
            visited.add(other);
            queue.push(other);
          }
        }
      }
      sizes.push(size);
    }
    sizes.sort((a, b) => b - a);
    const withEdges = sidewalks.nodes.filter((n) => sidewalks.neighbors(n.id).length > 0).length;
    const top4 = (sizes[0] ?? 0) + (sizes[1] ?? 0) + (sizes[2] ?? 0) + (sizes[3] ?? 0);
    expect(sizes[0]!).toBeGreaterThan(80); // no shattered fabric
    expect(top4).toBeGreaterThan(withEdges * 0.7);
  });
});
