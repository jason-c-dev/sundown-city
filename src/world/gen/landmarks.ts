
import { config } from '../../config';
import { getIslands, islandSd, type Island, type IslandId } from './islands';
import { innerMargin, type RoadNetwork } from './roads';
import { rectsOverlap, type CarveRect } from './lots';

/**
 * Rule-placed landmarks (specs/02). Nominal anchors derive from island
 * geometry; each placement then nudges through a deterministic spiral until
 * its ground rect clears every road corridor, stays on the island, and
 * avoids other landmarks — roads are the circulation spine and never move.
 */
export type LandmarkKind =
  | 'plaza'
  | 'city_hall'
  | 'garage'
  | 'spray_shop'
  | 'gun_kiosk'
  | 'lighthouse'
  | 'motel'
  | 'crane'
  | 'impound'
  | 'radio_tower'
  | 'ferry_dock'
  | 'hospital';

export interface Landmark {
  id: string;
  kind: LandmarkKind;
  island: IslandId;
  x: number;
  z: number;
  rotY: number;
  w: number;
  d: number;
}

const ROAD_MARGIN = 3;
const COAST_MARGIN = 6;
/** Kinds allowed to hang over the shore (docks, the lighthouse point). */
const COAST_EXEMPT: ReadonlySet<LandmarkKind> = new Set(['ferry_dock', 'lighthouse', 'crane']);
/** Marker apron center offset past the footprint (campaign resolveTarget). */
const MARKER_APRON = 4;
/** Player spawn offset past the garage footprint (spawnPoint below). */
const SPAWN_APRON = 9;

/** Footprint half-depth along world Z, honoring quarter-turn rotations. */
function halfDepthZ(rotY: number, w: number, d: number): number {
  return Math.abs(Math.sin(rotY)) > 0.5 ? w / 2 : d / 2;
}

/** The giver/objective marker apron on a landmark's +Z face (see campaign). */
function markerApronRect(x: number, z: number, rotY: number, w: number, d: number): CarveRect {
  const half = config.world.markerClearHalf;
  return { x, z: z + halfDepthZ(rotY, w, d) + MARKER_APRON, w: half * 2, d: half * 2 };
}

function spawnRect(garage: Landmark): CarveRect {
  const half = config.world.spawnClearHalf;
  return {
    x: garage.x,
    z: garage.z + halfDepthZ(garage.rotY, garage.w, garage.d) + SPAWN_APRON,
    w: half * 2,
    d: half * 2,
  };
}

/**
 * Rects that must stay free of anything that bakes a static collider —
 * the player spawn volume and every landmark's marker apron. Lots, props,
 * and parked slots all yield to these (the v1.0.2 reserve).
 */
export function spawnClearances(landmarks: readonly Landmark[]): CarveRect[] {
  const out: CarveRect[] = [];
  const garage = find(landmarks, 'garage', 'centro');
  if (garage) out.push(spawnRect(garage));
  for (const lm of landmarks) out.push(markerApronRect(lm.x, lm.z, lm.rotY, lm.w, lm.d));
  return out;
}

/** Segment vs axis-aligned rect (slab method); segment carries road width. */
function segmentHitsRect(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  pad: number,
  cx: number,
  cz: number,
  hw: number,
  hd: number,
): boolean {
  const minX = cx - hw - pad;
  const maxX = cx + hw + pad;
  const minZ = cz - hd - pad;
  const maxZ = cz + hd + pad;
  const dx = bx - ax;
  const dz = bz - az;
  let t0 = 0;
  let t1 = 1;
  for (const [d, lo, hi, p] of [
    [dx, minX, maxX, ax],
    [dz, minZ, maxZ, az],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return false;
    } else {
      let near = (lo - p) / d;
      let far = (hi - p) / d;
      if (near > far) [near, far] = [far, near];
      t0 = Math.max(t0, near);
      t1 = Math.min(t1, far);
      if (t0 > t1) return false;
    }
  }
  return true;
}

function placementClear(
  network: RoadNetwork,
  island: Island,
  kind: LandmarkKind,
  x: number,
  z: number,
  rotY: number,
  hw: number,
  hd: number,
  placed: readonly Landmark[],
  reserved: readonly CarveRect[],
): boolean {
  // Clear of every road corridor (bridges included).
  for (const edge of network.edges) {
    const a = network.nodes[edge.a]!;
    const b = network.nodes[edge.b]!;
    if (segmentHitsRect(a.x, a.z, b.x, b.z, edge.width / 2 + ROAD_MARGIN, x, z, hw, hd)) {
      return false;
    }
  }
  // On the island (unless coast-exempt).
  if (!COAST_EXEMPT.has(kind)) {
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      if (islandSd(island, x + sx * hw, z + sz * hd) > -COAST_MARGIN) return false;
    }
  }
  // Clear of already-placed landmarks.
  for (const other of placed) {
    if (Math.abs(other.x - x) < other.w / 2 + hw + 6 && Math.abs(other.z - z) < other.d / 2 + hd + 6) {
      return false;
    }
  }
  // Clear of reserved volumes (player spawn, earlier marker aprons) — and
  // this landmark's own apron must not end up inside an earlier footprint.
  for (const r of reserved) {
    if (rectsOverlap(x, z, hw * 2, hd * 2, r)) return false;
  }
  const apron = markerApronRect(x, z, rotY, hw * 2, hd * 2);
  for (const other of placed) {
    if (rectsOverlap(other.x, other.z, other.w, other.d, apron)) return false;
  }
  return true;
}

/** Deterministic ring-spiral offsets out to ~radius 120. */
function* spiral(): Generator<[number, number]> {
  yield [0, 0];
  for (let r = 12; r <= 120; r += 12) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      yield [Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)];
    }
  }
}

export function buildLandmarks(network: RoadNetwork): Landmark[] {
  const islands = getIslands();
  const centro = islands.find((i) => i.id === 'centro')!;
  const norte = islands.find((i) => i.id === 'norte')!;
  const puerto = islands.find((i) => i.id === 'puerto')!;
  const byId = { centro, norte, puerto };
  const mC = innerMargin(centro);
  const mN = innerMargin(norte);
  const mP = innerMargin(puerto);
  const out: Landmark[] = [];
  const reserved: CarveRect[] = [];

  const place = (
    kind: LandmarkKind,
    islandId: IslandId,
    nx: number,
    nz: number,
    w: number,
    d: number,
    rotY = 0,
  ): Landmark | null => {
    const island = byId[islandId];
    for (const [ox, oz] of spiral()) {
      const x = nx + ox;
      const z = nz + oz;
      if (placementClear(network, island, kind, x, z, rotY, w / 2, d / 2, out, reserved)) {
        const lm: Landmark = { id: `${islandId}:${kind}:${out.length}`, kind, island: islandId, x, z, rotY, w, d };
        out.push(lm);
        reserved.push(markerApronRect(x, z, rotY, w, d));
        // The player spawns on the garage apron; nothing may place over it.
        if (kind === 'garage' && islandId === 'centro') reserved.push(spawnRect(lm));
        return lm;
      }
    }
    return null; // pathological seed: skip rather than block a road
  };

  // Centro: plaza near the center, city hall north of the placed plaza,
  // garage in oldtown, Sunset Sprays downtown, gun kiosk near the plaza.
  const plaza = place('plaza', 'centro', centro.cx + 60, centro.cz, 52, 52);
  if (plaza) {
    place('city_hall', 'centro', plaza.x, plaza.z - plaza.d / 2 - 22, 40, 24);
    place('gun_kiosk', 'centro', plaza.x + 42, plaza.z + 38, 8, 6);
  }
  place('garage', 'centro', centro.cx + centro.halfW - mC - 60, centro.cz + 90, 26, 20, -Math.PI / 2);
  place('spray_shop', 'centro', centro.cx - centro.halfW + mC + 60, centro.cz - 60, 22, 16);
  place('hospital', 'centro', centro.cx - 100, centro.cz + 120, 30, 22);
  // City impound on Centro's Puerto-facing west waterfront: m03 must be
  // reachable before any bridge opens (see DECISIONS.md).
  place('impound', 'centro', centro.cx - centro.halfW + mC + 40, centro.cz + 150, 46, 36);

  // Norte: lighthouse on the NW point, beach motel, hospital.
  place('lighthouse', 'norte', norte.cx - norte.halfW + 26, norte.cz - norte.halfD + 26, 14, 14);
  place('motel', 'norte', norte.cx + 40, norte.cz - norte.halfD + mN + 40, 36, 18);
  place('hospital', 'norte', norte.cx - 80, norte.cz + 60, 26, 20);

  // Puerto: crane row on the south waterfront, fenced impound, radio tower.
  const craneZ = puerto.cz + puerto.halfD - mP + 14;
  for (let i = 0; i < 4; i++) {
    place('crane', 'puerto', puerto.cx - 90 + i * 60, craneZ, 10, 10);
  }
  place('radio_tower', 'puerto', puerto.cx - 60, puerto.cz - puerto.halfD + mP + 40, 12, 12);
  place('hospital', 'puerto', puerto.cx + 20, puerto.cz - 40, 24, 18);

  // Decorative ferry docks over the shore.
  place('ferry_dock', 'centro', centro.cx + centro.halfW - 8, centro.cz + 40, 20, 14, Math.PI / 2);
  place('ferry_dock', 'norte', norte.cx + norte.halfW - 8, norte.cz - 20, 20, 14, Math.PI / 2);
  place('ferry_dock', 'puerto', puerto.cx - puerto.halfW + 8, puerto.cz + 20, 20, 14, -Math.PI / 2);

  return out;
}

/** Ground rects lots must keep clear (with a small apron). */
export function landmarkCarves(landmarks: readonly Landmark[]): CarveRect[] {
  return landmarks.map((l) => ({ x: l.x, z: l.z, w: l.w + 10, d: l.d + 10 }));
}

function find(landmarks: readonly Landmark[], kind: LandmarkKind, island?: IslandId): Landmark | null {
  return landmarks.find((l) => l.kind === kind && (island === undefined || l.island === island)) ?? null;
}

/** The city-hall respawn point (specs/04 busted flow): plaza south apron. */
export function respawnPoint(landmarks: readonly Landmark[]): { x: number; z: number } {
  const plaza = find(landmarks, 'plaza');
  if (plaza) return { x: plaza.x, z: plaza.z + plaza.d / 2 + 6 };
  const centro = getIslands().find((i) => i.id === 'centro')!;
  return { x: centro.cx, z: centro.cz };
}

export function hospitalPoints(landmarks: readonly Landmark[]): { x: number; z: number }[] {
  return landmarks.filter((l) => l.kind === 'hospital').map((l) => ({ x: l.x, z: l.z + l.d / 2 + 5 }));
}

/** Player + taxi start: outside Tito's garage (specs/06 m01). */
export function spawnPoint(landmarks: readonly Landmark[]): { x: number; z: number; yawRad: number } {
  const garage = find(landmarks, 'garage', 'centro');
  if (garage) {
    const rect = spawnRect(garage);
    return { x: rect.x, z: rect.z, yawRad: Math.PI };
  }
  const centro = getIslands().find((i) => i.id === 'centro')!;
  return { x: centro.cx + 100, z: centro.cz + 70, yawRad: Math.PI };
}

/** Bridge barrier boxes (locked until the campaign opens them). */
export function bridgeBarriers(): { bridge: 'norte' | 'puerto'; x: number; z: number; rotY: number }[] {
  const islands = getIslands();
  const centro = islands.find((i) => i.id === 'centro')!;
  const norte = islands.find((i) => i.id === 'norte')!;
  const puerto = islands.find((i) => i.id === 'puerto')!;
  const mCn = innerMargin(centro);
  const mNn = innerMargin(norte);
  const mPn = innerMargin(puerto);
  const puertoZ = centro.cz + (centro.halfD - mCn);
  return [
    { bridge: 'norte', x: -40, z: centro.cz - (centro.halfD - mCn) - 6, rotY: 0 },
    { bridge: 'norte', x: -40, z: norte.cz + (norte.halfD - mNn) + 6, rotY: 0 },
    { bridge: 'puerto', x: centro.cx - (centro.halfW - mCn) - 6, z: puertoZ, rotY: Math.PI / 2 },
    { bridge: 'puerto', x: puerto.cx + (puerto.halfW - mPn) + 6, z: puertoZ, rotY: Math.PI / 2 },
  ];
}
