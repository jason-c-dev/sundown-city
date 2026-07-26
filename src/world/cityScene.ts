import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_STATIC, interactionGroups } from '../core/physicsGroups';
import { buildRoadTexture, buildWindowAtlas } from './bake/atlas';
import { bakeBridges, bakeIslands } from './bake/bakeTerrain';
import { bakeLandmarks } from './bake/bakeLandmarks';
import { bakePropBatches, updateTrafficLamps, type PropBatches } from './bake/bakeProps';
import { buildWater } from './water';
import { ChunkManager } from './chunks';
import { generateWorld, type WorldData } from './worldData';

/**
 * Assembles the city (specs/02): globals built once (terrain, water,
 * bridges, props, landmarks, barriers), fabric streamed via ChunkManager.
 * Bridge barriers stand until the campaign (or ?bridges=open) removes them.
 */
export class CityScene {
  readonly data: WorldData;
  readonly chunks: ChunkManager;
  private readonly props: PropBatches;
  private readonly barrierEntries = new Map<
    'norte' | 'puerto',
    { meshes: THREE.Mesh[]; body: RAPIER.RigidBody }[]
  >();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
    seed: number,
  ) {
    this.data = generateWorld(seed);
    const atlas = buildWindowAtlas();
    const roadTex = buildRoadTexture();

    bakeIslands(scene, world);
    bakeBridges(scene, world);
    bakeLandmarks(scene, world, this.data.landmarks);
    buildWater(scene);
    this.props = bakePropBatches(scene, this.data.props);
    this.chunks = new ChunkManager(scene, world, this.data, atlas, roadTex);
    this.buildBarriers();
  }

  private buildBarriers(): void {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xd9a13b });
    const stripe = new THREE.MeshLambertMaterial({ color: 0x2a2a32 });
    const w = config.roads.bridgeWidth;

    for (const barrier of this.data.barriers) {
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const q = { x: 0, y: Math.sin(barrier.rotY / 2), z: 0, w: Math.cos(barrier.rotY / 2) };
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(w / 2, 1.2, 0.5)
          .setTranslation(barrier.x, config.world.plateY + 1.2, barrier.z)
          .setRotation(q)
          .setCollisionGroups(interactionGroups(GROUP_STATIC, GROUP_ALL)),
        body,
      );
      const meshes: THREE.Mesh[] = [];
      for (const [h, m, yOff] of [
        [1.0, mat, 0.5],
        [0.35, stripe, 1.35],
      ] as [number, THREE.MeshLambertMaterial, number][]) {
        const mesh = new THREE.Mesh(geo, m);
        mesh.position.set(barrier.x, config.world.plateY + yOff + h / 2, barrier.z);
        mesh.scale.set(w, h, 0.9);
        mesh.rotation.y = barrier.rotY;
        mesh.castShadow = true;
        this.scene.add(mesh);
        meshes.push(mesh);
      }
      const list = this.barrierEntries.get(barrier.bridge) ?? [];
      list.push({ meshes, body });
      this.barrierEntries.set(barrier.bridge, list);
    }
  }

  /** Campaign unlock (and ?bridges=open): barriers despawn (specs/02). */
  openBridge(which: 'norte' | 'puerto'): void {
    this.data.lanes.bridgeOpen[which] = true; // routing may cross now
    const entries = this.barrierEntries.get(which);
    if (!entries) return;
    for (const entry of entries) {
      for (const mesh of entry.meshes) this.scene.remove(mesh);
      this.world.removeRigidBody(entry.body);
    }
    this.barrierEntries.delete(which);
  }

  /** Drive glow intensities from the day/night cycle. */
  setNightGlow(intensity: number): void {
    this.chunks.setWindowGlow(intensity);
    this.props.glowMaterial.emissiveIntensity = intensity;
  }

  /** Cycle the traffic-light lamp colors with the shared phase clock. */
  updateTrafficLamps(ns: 'green' | 'amber' | 'red', ew: 'green' | 'amber' | 'red'): void {
    updateTrafficLamps(this.props, ns, ew);
  }
}

/** `?bridges=open` dev override (specs/02). */
export function bridgesForcedOpen(search: string): boolean {
  return new URLSearchParams(search).get('bridges') === 'open';
}
