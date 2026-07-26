import * as THREE from 'three';
import { config } from '../config';

/** The sea (specs/02): a flat plane at y = 0 covering the whole map. */
export function buildWater(scene: THREE.Scene): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(config.world.seaHalfW * 2, config.world.seaHalfD * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshLambertMaterial({
    color: 0x1e4d5c,
    transparent: true,
    opacity: 0.94,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}
