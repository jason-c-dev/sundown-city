import type * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CarPhysics } from './carPhysics';
import { buildCarVisual, type CarVisual } from './carFactory';
import type { CarSpec } from './carSpec';

/** Spawn one car: physics + visual, added to the scene. */
export function spawnCar(
  scene: THREE.Scene,
  world: RAPIER.World,
  spec: CarSpec,
  pos: { x: number; y: number; z: number },
  hoodYaw: number,
  color: string,
): { car: CarPhysics; visual: CarVisual } {
  const car = new CarPhysics(world, spec, pos, hoodYaw);
  const visual = buildCarVisual(spec, color);
  scene.add(visual.root);
  return { car, visual };
}
