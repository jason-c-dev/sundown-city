import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_STATIC, interactionGroups } from '../core/physicsGroups';
import { CarPhysics } from '../vehicles/carPhysics';
import { buildCarVisual, type CarVisual } from '../vehicles/carFactory';
import type { CarCatalog } from '../vehicles/carSpec';
import type { Rng } from '../core/rng';

export interface TestSlabScene {
  cars: CarPhysics[];
  carVisuals: CarVisual[];
}

/**
 * Dev scene (config.scenes.testSlab): a lit slab with collision boxes, a
 * walkable ramp, a too-steep ramp for slope-limit verification, and (M2) a
 * parked sedan. Every mesh gets a matching fixed cuboid collider. Replaced
 * by real chunks at M3.
 */
export function buildTestSlab(
  scene: THREE.Scene,
  world: RAPIER.World,
  catalog: CarCatalog,
  rng: Rng,
): TestSlabScene {
  const s = config.scaffold;

  addBox(scene, world, 0, -0.5, 0, s.slabSize, 1, s.slabSize, s.slabColor);

  for (const [x, y, z, sx, sy, sz] of s.boxes) {
    addBox(scene, world, x, y, z, sx, sy, sz, s.boxColor);
  }

  addRamp(scene, world, s.ramp, s.rampColor);
  addRamp(scene, world, s.steepRamp, s.rampColor);

  const sedan = catalog['sedan'];
  if (!sedan) throw new Error('content/cars.json: missing required "sedan" archetype');
  const carRng = rng.derive('cars');
  const [cx, cy, cz] = s.carSpawn;
  const car = new CarPhysics(world, sedan, { x: cx, y: cy, z: cz }, s.carSpawnYawRad);
  const visual = buildCarVisual(sedan, carRng.pick(sedan.palette));
  scene.add(visual.root);

  return { cars: [car], carVisuals: [visual] };
}

function addBox(
  scene: THREE.Scene,
  world: RAPIER.World,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  color: number,
  quat?: THREE.Quaternion,
): void {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(sx, sy, sz),
    new THREE.MeshLambertMaterial({ color }),
  );
  mesh.position.set(x, y, z);
  if (quat) mesh.quaternion.copy(quat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);

  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
  const desc = RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setCollisionGroups(
    interactionGroups(GROUP_STATIC, GROUP_ALL),
  );
  if (quat) desc.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
  world.createCollider(desc, body);
}

function addRamp(
  scene: THREE.Scene,
  world: RAPIER.World,
  ramp: { pos: readonly [number, number, number]; size: readonly [number, number, number]; tiltDeg: number },
  color: number,
): void {
  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler((ramp.tiltDeg * Math.PI) / 180, 0, 0),
  );
  addBox(scene, world, ramp.pos[0], ramp.pos[1], ramp.pos[2], ramp.size[0], ramp.size[1], ramp.size[2], color, quat);
}
