import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_STATIC, interactionGroups } from '../core/physicsGroups';

/**
 * M1 dev scene (config.scenes.testSlab): a lit slab with collision boxes, a
 * walkable ramp, and a too-steep ramp for slope-limit verification. Every
 * mesh gets a matching fixed cuboid collider. Replaced by real chunks at M3.
 */
export function buildTestSlab(scene: THREE.Scene, world: RAPIER.World): void {
  const s = config.scaffold;

  addBox(scene, world, 0, -0.5, 0, s.slabSize, 1, s.slabSize, s.slabColor);

  for (const [x, y, z, sx, sy, sz] of s.boxes) {
    addBox(scene, world, x, y, z, sx, sy, sz, s.boxColor);
  }

  addRamp(scene, world, s.ramp, s.rampColor);
  addRamp(scene, world, s.steepRamp, s.rampColor);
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
