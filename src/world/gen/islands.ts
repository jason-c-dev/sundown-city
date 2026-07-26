import { config } from '../../config';

/**
 * Island plates (specs/02): rounded-rect signed-distance shapes on the sea.
 * Pure logic — geometry baking lives in chunks.ts. North = -Z.
 */
export type IslandId = 'centro' | 'norte' | 'puerto';
export type DistrictId = 'downtown' | 'oldtown' | 'suburbs' | 'beach' | 'industrial' | 'port';

export interface Island {
  id: IslandId;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  corner: number;
}

export function getIslands(): Island[] {
  const defs = config.world.islands;
  return [
    { id: 'centro', ...defs.centro },
    { id: 'norte', ...defs.norte },
    { id: 'puerto', ...defs.puerto },
  ];
}

/**
 * Signed distance to the island's rounded rectangle (negative inside).
 * The plate surface covers sd <= 0; the shore bevel spans 0..shoreWidth.
 */
export function islandSd(island: Island, x: number, z: number): number {
  const dx = Math.abs(x - island.cx) - (island.halfW - island.corner);
  const dz = Math.abs(z - island.cz) - (island.halfD - island.corner);
  const ax = Math.max(dx, 0);
  const az = Math.max(dz, 0);
  return Math.hypot(ax, az) + Math.min(Math.max(dx, dz), 0) - island.corner;
}

export function insideIsland(island: Island, x: number, z: number): boolean {
  return islandSd(island, x, z) <= 0;
}

export function islandAt(islands: Island[], x: number, z: number): Island | null {
  for (const island of islands) {
    if (insideIsland(island, x, z)) return island;
  }
  return null;
}

/**
 * District assignment (specs/02):
 * - centro: downtown west half, oldtown east half
 * - norte: beach along the north strip (open sea), suburbs elsewhere
 * - puerto: port along the south/west waterfront, industrial elsewhere
 */
export function districtAt(island: Island, x: number, z: number): DistrictId {
  const lx = x - island.cx;
  const lz = z - island.cz;
  switch (island.id) {
    case 'centro':
      return lx < 0 ? 'downtown' : 'oldtown';
    case 'norte':
      return lz < -island.halfD * 0.35 ? 'beach' : 'suburbs';
    case 'puerto':
      return lz > island.halfD * 0.3 || lx < -island.halfW * 0.4 ? 'port' : 'industrial';
  }
}

/**
 * Sample the island outline as a closed polygon (clockwise), for coast
 * geometry and the minimap. Deterministic — pure function of the shape.
 */
export function islandOutline(island: Island, samplesPerCorner = 6): { x: number; z: number }[] {
  const pts: { x: number; z: number }[] = [];
  const w = island.halfW - island.corner;
  const d = island.halfD - island.corner;
  const r = island.corner;
  const corners: [number, number, number][] = [
    [island.cx + w, island.cz - d, -Math.PI / 2], // NE, arcs from -90 to 0
    [island.cx + w, island.cz + d, 0], // SE
    [island.cx - w, island.cz + d, Math.PI / 2], // SW
    [island.cx - w, island.cz - d, Math.PI], // NW
  ];
  for (const [ccx, ccz, start] of corners) {
    for (let i = 0; i <= samplesPerCorner; i++) {
      const a = start + (i / samplesPerCorner) * (Math.PI / 2);
      pts.push({ x: ccx + Math.cos(a) * r, z: ccz + Math.sin(a) * r });
    }
  }
  return pts;
}
