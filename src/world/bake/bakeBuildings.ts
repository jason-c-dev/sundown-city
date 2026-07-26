import * as THREE from 'three';

import { Rng } from '../../core/rng';
import { FLOOR_HEIGHT, type Building } from '../gen/buildings';
import { GeometryWriter } from './geometryWriter';
import type { WindowAtlas } from './atlas';

/**
 * Building chunk baker (specs/02): tier boxes with a window-quad grid on all
 * four faces. Per-window lit-at-night choice comes from the building's
 * windowSeed, so the skyline is identical for a given world seed.
 */
const _center = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _wallColor = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);

const WINDOW_W = 1.4;
const WINDOW_H = 1.6;
const WINDOW_SPACING = 2.8;

export function bakeBuilding(
  writer: GeometryWriter,
  building: Building,
  plateY: number,
  atlas: WindowAtlas,
): void {
  const rng = new Rng(building.windowSeed);
  _wallColor.set(building.color);

  for (const tier of building.tiers) {
    const h = tier.y1 - tier.y0;
    const cy = plateY + tier.y0 + h / 2;
    writer.box(building.x, cy, building.z, tier.w, h, tier.d, _wallColor, atlas.wallCell);

    // Window grids on the four faces.
    const floors = Math.max(1, Math.round(h / FLOOR_HEIGHT));
    for (const face of [0, 1, 2, 3] as const) {
      const alongX = face < 2; // faces 0/1 span the X axis (normal ±z)
      const sign = face % 2 === 0 ? -1 : 1;
      const faceLen = alongX ? tier.w : tier.d;
      const cols = Math.floor((faceLen - 1.2) / WINDOW_SPACING);
      if (cols <= 0) continue;
      const colStart = -((cols - 1) / 2) * WINDOW_SPACING;
      for (let floor = 0; floor < floors; floor++) {
        const wy = plateY + tier.y0 + floor * FLOOR_HEIGHT + FLOOR_HEIGHT * 0.55;
        if (wy > plateY + tier.y1 - 0.6) continue;
        for (let c = 0; c < cols; c++) {
          const along = colStart + c * WINDOW_SPACING;
          const lit = rng.chance(0.6);
          const off = sign * (0.02 + (alongX ? tier.d : tier.w) / 2);
          if (alongX) {
            _center.set(building.x + along, wy, building.z + off);
            _u.set(WINDOW_W, 0, 0);
            _n.set(0, 0, sign);
          } else {
            _center.set(building.x + off, wy, building.z + along);
            _u.set(0, 0, WINDOW_W * -sign);
            _n.set(sign, 0, 0);
          }
          _v.set(0, WINDOW_H, 0);
          writer.quad(_center, _u, _v, _n, WHITE, lit ? atlas.litCell : atlas.unlitCell);
        }
      }
    }
  }

  // Ground-floor door: a dark quad on the -Z face.
  const ground = building.tiers[0]!;
  _center.set(building.x, plateY + 1.1, building.z - ground.d / 2 - 0.03);
  _u.set(1.4, 0, 0);
  _v.set(0, 2.2, 0);
  _n.set(0, 0, -1);
  writer.quad(_center, _u, _v, _n, doorColor, atlas.wallCell);

  // Awning strip (oldtown/beach): a colored slab over the door.
  if (building.hasAwning) {
    writer.box(
      building.x,
      plateY + 2.6,
      building.z - ground.d / 2 - 0.5,
      3.4,
      0.18,
      1.2,
      awningColor,
      atlas.wallCell,
    );
  }

  // Roof props.
  const top = building.tiers[building.tiers.length - 1]!;
  for (const prop of building.roofProps) {
    const py = plateY + top.y1;
    if (prop.kind === 'ac') {
      writer.box(building.x + prop.x, py + 0.45, building.z + prop.z, 1.4, 0.9, 1.1, acColor, atlas.wallCell);
    } else if (prop.kind === 'tank') {
      writer.box(building.x + prop.x, py + 1.1, building.z + prop.z, 1.6, 2.2, 1.6, tankColor, atlas.wallCell);
    } else {
      writer.box(building.x + prop.x, py + 0.3, building.z + prop.z, 0.7, 0.6, 0.7, ventColor, atlas.wallCell);
    }
  }

  // Neon sign (beach): emissive-lit colored slab high on the front face.
  if (building.neon) {
    writer.quad(
      _center.set(building.x, plateY + top.y1 - 1.2, building.z - ground.d / 2 - 0.06),
      _u.set(Math.min(6, ground.w * 0.6), 0, 0),
      _v.set(0, 1.1, 0),
      _n.set(0, 0, -1),
      neonColor,
      atlas.litCell,
    );
  }
}

/** Fixed accent colors (config-adjacent constants used only by the baker). */
const doorColor = new THREE.Color(0x2a2430);
const awningColor = new THREE.Color(0xc86b4a);
const acColor = new THREE.Color(0x9aa0a6);
const tankColor = new THREE.Color(0x8a6f5d);
const ventColor = new THREE.Color(0x777d84);
const neonColor = new THREE.Color(0xff8c69);

