import { config } from '../config';
import { hashString, Rng } from '../core/rng';
import { buildBuildings, type Building } from './gen/buildings';
import { loadDistricts, type DistrictCatalog } from './gen/districts';
import { getIslands, type Island } from './gen/islands';
import {
  bridgeBarriers,
  buildLandmarks,
  landmarkCarves,
  spawnClearances,
  type Landmark,
} from './gen/landmarks';
import { buildLots, insideAnyRect, type Lot } from './gen/lots';
import { buildProps, type ParkedSlot, type PropInstance } from './gen/props';
import { buildRoadNetwork, type RoadNetwork } from './gen/roads';
import { LaneGraph } from './laneGraph';
import { SidewalkGraph } from './sidewalks';

/**
 * Everything the city IS, generated once from the seed at load (specs/02).
 * Geometry baking and streaming consume this; only meshes stream, data does
 * not. genHash proves same-seed determinism (the M3 gate check).
 */
export interface WorldData {
  seed: number;
  islands: Island[];
  network: RoadNetwork;
  lanes: LaneGraph;
  sidewalks: SidewalkGraph;
  districts: DistrictCatalog;
  lots: Lot[];
  buildings: Building[];
  landmarks: Landmark[];
  props: PropInstance[];
  parkedSlots: ParkedSlot[];
  barriers: ReturnType<typeof bridgeBarriers>;
  genHash: number;
}

export function generateWorld(seed: number): WorldData {
  const rng = new Rng(seed);
  const islands = getIslands();
  const districts = loadDistricts();
  // Two-phase roads: landmarks place against the arterial skeleton, then
  // local streets fill in around the landmark reserves.
  const skeleton = buildRoadNetwork(rng, { includeLocals: false });
  const landmarks = buildLandmarks(skeleton);
  const network = buildRoadNetwork(rng, { reserves: landmarkCarves(landmarks) });
  const lanes = new LaneGraph(network);
  const sidewalks = new SidewalkGraph(network);
  // Spawn/marker clearances join the landmark carves: nothing that bakes a
  // static collider may generate inside them (v1.0.2 — a building could sit
  // on the fixed player spawn on roughly a third of seeds, 1977 included).
  const clearances = spawnClearances(landmarks);
  const lots = buildLots(network, districts, rng, [...landmarkCarves(landmarks), ...clearances]);
  const buildings = buildBuildings(lots, districts, rng);
  const raw = buildProps(
    network,
    rng,
    lots.filter((l) => l.fill === 'park'),
  );
  const cw = config.world;
  const props = raw.props.filter((p) => !insideAnyRect(clearances, p.x, p.z, cw.clearPropPad));
  const parkedSlots = raw.parkedSlots.filter(
    (s) => !insideAnyRect(clearances, s.x, s.z, cw.clearParkedPad),
  );
  const barriers = bridgeBarriers();

  // Deterministic content hash: roads + buildings + props pin the city.
  const genHash = hashString(
    JSON.stringify([
      seed,
      network.nodes.map((n) => [n.x, n.z, n.lit]),
      network.edges.map((e) => [e.a, e.b, e.kind, e.width]),
      buildings.map((b) => [b.id, b.x, b.z, b.floors, b.color, b.windowSeed]),
      props.map((p) => [p.kind, Math.round(p.x * 10), Math.round(p.z * 10)]),
    ]),
  );

  return {
    seed,
    islands,
    network,
    lanes,
    sidewalks,
    districts,
    lots,
    buildings,
    landmarks,
    props,
    parkedSlots,
    barriers,
    genHash,
  };
}
