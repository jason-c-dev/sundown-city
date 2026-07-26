import * as THREE from 'three';
import { config } from '../config';
import type { ResolvedTarget } from './stepCtx';

/**
 * World markers (specs/06): a glowing cylinder for givers and the active
 * objective. Two pooled meshes, no per-frame allocation.
 */
export class MarkerRenderer {
  private readonly giver: THREE.Mesh;
  private readonly objective: THREE.Mesh;
  private spin = 0;

  constructor(scene: THREE.Scene) {
    this.giver = makeMarker(0xffd23e);
    this.objective = makeMarker(0xff8c42);
    this.giver.visible = false;
    this.objective.visible = false;
    scene.add(this.giver, this.objective);
  }

  update(dt: number, giverAt: ResolvedTarget | null, objectiveAt: ResolvedTarget | null): void {
    this.spin += dt * 1.2;
    place(this.giver, giverAt, this.spin);
    place(this.objective, objectiveAt, -this.spin);
  }
}

function makeMarker(color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 6, 14, 1, true),
    new THREE.MeshLambertMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.7,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

function place(mesh: THREE.Mesh, at: ResolvedTarget | null, spin: number): void {
  if (!at) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  mesh.position.set(at.x, config.world.plateY + 3, at.z);
  mesh.scale.set(Math.max(1, at.radius * 0.5), 1, Math.max(1, at.radius * 0.5));
  mesh.rotation.y = spin;
}
