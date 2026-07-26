import * as THREE from 'three';
import { config } from '../../config';
import type { RoadNetwork } from '../gen/roads';
import { GeometryWriter } from './geometryWriter';

/**
 * Road surface + sidewalk + curb baking, pre-split into <= 40 m pieces and
 * indexed by chunk so streaming never pops a whole arterial at once.
 */
export interface RoadPiece {
  x: number;
  z: number;
  /** Unit direction along the road. */
  ux: number;
  uz: number;
  length: number;
  width: number;
  sidewalks: boolean;
  elevated: boolean;
  /** Sidewalk/curb setback at each end (clears the intersection patch). */
  sideTrimStart: number;
  sideTrimEnd: number;
}

const MAX_PIECE = 40;

/** Split network edges into chunk-attributable pieces. */
export function splitRoadPieces(network: RoadNetwork): RoadPiece[] {
  // Widest crossing arm per node per axis: sidewalks start past the patch.
  const vHalf = new Map<number, number>();
  const hHalf = new Map<number, number>();
  for (const edge of network.edges) {
    const a = network.nodes[edge.a]!;
    const b = network.nodes[edge.b]!;
    const vertical = Math.abs(b.z - a.z) >= Math.abs(b.x - a.x);
    for (const n of [edge.a, edge.b]) {
      const map = vertical ? vHalf : hHalf;
      map.set(n, Math.max(map.get(n) ?? 0, edge.width / 2));
    }
  }

  const pieces: RoadPiece[] = [];
  for (const edge of network.edges) {
    const a = network.nodes[edge.a]!;
    const b = network.nodes[edge.b]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const ux = dx / len;
    const uz = dz / len;
    const vertical = Math.abs(dz) >= Math.abs(dx);
    // A vertical road's sidewalk must clear the HORIZONTAL arms at its ends.
    const crossMap = vertical ? hHalf : vHalf;
    const trimA = (crossMap.get(edge.a) ?? 0) + 1;
    const trimB = (crossMap.get(edge.b) ?? 0) + 1;
    const count = Math.max(1, Math.ceil(len / MAX_PIECE));
    for (let i = 0; i < count; i++) {
      const t0 = (i / count) * len;
      const t1 = ((i + 1) / count) * len;
      const mid = (t0 + t1) / 2;
      pieces.push({
        x: a.x + ux * mid,
        z: a.z + uz * mid,
        ux,
        uz,
        length: t1 - t0,
        width: edge.width,
        sidewalks: edge.kind !== 'diagonal' && edge.kind !== 'bridge',
        elevated: edge.kind === 'bridge',
        sideTrimStart: i === 0 ? trimA : 0,
        sideTrimEnd: i === count - 1 ? trimB : 0,
      });
    }
  }
  return pieces;
}

const _center = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const sidewalkColor = new THREE.Color(0x7a7580);
const curbColor = new THREE.Color(0x8d8894);
const WHITE = new THREE.Color(1, 1, 1);
const FULL: [number, number, number, number] = [0, 0, 1, 1];

/** Bake one piece's road quad into the textured-road writer. */
export function bakeRoadSurface(writer: GeometryWriter, piece: RoadPiece, y: number): void {
  if (piece.elevated) return; // bridge decks bake globally with the arc
  _center.set(piece.x, y + 0.02, piece.z);
  _u.set(piece.ux * piece.length, 0, piece.uz * piece.length);
  // Perpendicular (width direction).
  _v.set(-piece.uz * piece.width, 0, piece.ux * piece.width);
  writer.quad(_center, _v, _u, UP, WHITE, FULL, [1, piece.length / 16]);
}

/** Bake the flanking sidewalks and curbs into the vertex-color writer. */
export function bakeRoadSides(writer: GeometryWriter, piece: RoadPiece, y: number): void {
  if (!piece.sidewalks) return;
  const r = config.roads;
  // Trim the slab back from intersection patches so raised curb strips never
  // cross the intersecting roadway.
  const runLen = piece.length - piece.sideTrimStart - piece.sideTrimEnd;
  if (runLen < 1) return;
  const shift = (piece.sideTrimStart - piece.sideTrimEnd) / 2;
  const cx = piece.x + piece.ux * shift;
  const cz = piece.z + piece.uz * shift;
  const px = -piece.uz;
  const pz = piece.ux;
  for (const side of [1, -1]) {
    const off = piece.width / 2 + r.sidewalkWidth / 2;
    // Sidewalk slab (slightly raised).
    writer.box(
      cx + px * side * off,
      y + r.curbHeight / 2,
      cz + pz * side * off,
      Math.abs(px * r.sidewalkWidth) + Math.abs(piece.ux * runLen),
      r.curbHeight,
      Math.abs(pz * r.sidewalkWidth) + Math.abs(piece.uz * runLen),
      sidewalkColor,
      FULL,
    );
    // Curb face strip.
    const curbOff = piece.width / 2 + 0.075;
    writer.box(
      cx + px * side * curbOff,
      y + r.curbHeight / 2,
      cz + pz * side * curbOff,
      Math.abs(px * 0.15) + Math.abs(piece.ux * runLen),
      r.curbHeight,
      Math.abs(pz * 0.15) + Math.abs(piece.uz * runLen),
      curbColor,
      FULL,
    );
  }
}
