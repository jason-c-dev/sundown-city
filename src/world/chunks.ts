import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { GROUP_ALL, GROUP_STATIC, interactionGroups } from '../core/physicsGroups';
import { bakeBuilding } from './bake/bakeBuildings';
import { bakeRoadSurface, bakeRoadSides, splitRoadPieces, type RoadPiece } from './bake/bakeRoads';
import { GeometryWriter } from './bake/geometryWriter';
import type { WindowAtlas } from './bake/atlas';
import type { Building } from './gen/buildings';
import type { Lot } from './gen/lots';
import type { WorldData } from './worldData';

/**
 * Chunk streaming (specs/02): 80 m chunks bake merged meshes (buildings,
 * roads, sidewalks, lot surfaces) plus building colliders, through a queue
 * with a frame budget. Nearest-first priority; unload past the radius.
 */
interface ChunkContent {
  buildings: Building[];
  pieces: RoadPiece[];
  lots: Lot[];
}

interface LoadedChunk {
  group: THREE.Group;
  /** One fixed body per chunk carries every building collider (body budget). */
  body: RAPIER.RigidBody | null;
}

const STATIC_GROUPS = interactionGroups(GROUP_STATIC, GROUP_ALL);
const grassColor = new THREE.Color(0x6fa06a);
const lotColor = new THREE.Color(0x565660);
const UP = new THREE.Vector3(0, 1, 0);
const FULL: readonly [number, number, number, number] = [0, 0, 1, 1];
const _c = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const WHITE = new THREE.Color(1, 1, 1);

export class ChunkManager {
  private readonly index = new Map<string, ChunkContent>();
  private readonly loaded = new Map<string, LoadedChunk>();
  private readonly queue: string[] = [];
  private readonly queued = new Set<string>();
  private readonly buildingMat: THREE.MeshLambertMaterial;
  private readonly roadMat: THREE.MeshLambertMaterial;
  private readonly concreteMat: THREE.MeshLambertMaterial;
  private centerCx = Number.NaN;
  private centerCz = Number.NaN;
  private lastRadius = -1;
  /** Live driving radius (quality modes tighten it). */
  drivingRadius: number = config.chunks.radiusDriving;
  private initialSet: Set<string> | null = null;
  private onReady: (() => void) | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
    data: WorldData,
    atlas: WindowAtlas,
    roadTexture: THREE.Texture,
  ) {
    this.buildingMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: atlas.diffuse,
      emissiveMap: atlas.emissive,
      emissive: 0xffffff,
      emissiveIntensity: 0,
    });
    this.roadMat = new THREE.MeshLambertMaterial({ map: roadTexture });
    this.concreteMat = new THREE.MeshLambertMaterial({ vertexColors: true });

    const add = (x: number, z: number): ChunkContent => {
      const key = this.keyFor(x, z);
      let content = this.index.get(key);
      if (!content) {
        content = { buildings: [], pieces: [], lots: [] };
        this.index.set(key, content);
      }
      return content;
    };
    for (const b of data.buildings) add(b.x, b.z).buildings.push(b);
    for (const p of splitRoadPieces(data.network)) add(p.x, p.z).pieces.push(p);
    for (const lot of data.lots) {
      if (lot.fill !== 'building') add(lot.x, lot.z).lots.push(lot);
    }

    this.atlas = atlas;
  }

  private readonly atlas: WindowAtlas;

  /** Windows/neon share the building material; day/night drives this. */
  setWindowGlow(intensity: number): void {
    this.buildingMat.emissiveIntensity = intensity;
  }

  private keyFor(x: number, z: number): string {
    const s = config.chunks.size;
    return `${Math.floor(x / s)},${Math.floor(z / s)}`;
  }

  /** Recompute the wanted set when the center chunk or radius changes. */
  update(x: number, z: number, driving: boolean): void {
    const s = config.chunks.size;
    const cx = Math.floor(x / s);
    const cz = Math.floor(z / s);
    const radius = driving ? this.drivingRadius : config.chunks.radiusOnFoot;
    if (cx === this.centerCx && cz === this.centerCz && radius === this.lastRadius) return;
    this.centerCx = cx;
    this.centerCz = cz;
    this.lastRadius = radius;

    // Rebuild the queue from scratch: stale entries (out of range or ordered
    // by an old center) would otherwise starve the chunks actually nearby.
    // Anything mid-initial-load tracking stays wanted via initialSet.
    this.queue.length = 0;
    this.queued.clear();
    const wanted: { key: string; d2: number }[] = [];
    for (let ix = cx - radius; ix <= cx + radius; ix++) {
      for (let iz = cz - radius; iz <= cz + radius; iz++) {
        const key = `${ix},${iz}`;
        if (!this.index.has(key)) continue;
        if (this.loaded.has(key)) continue;
        wanted.push({ key, d2: (ix - cx) * (ix - cx) + (iz - cz) * (iz - cz) });
      }
    }
    if (this.initialSet) {
      for (const key of this.initialSet) {
        if (!this.loaded.has(key) && !wanted.some((w) => w.key === key)) {
          wanted.push({ key, d2: 1e9 });
        }
      }
    }
    wanted.sort((a, b) => a.d2 - b.d2);
    for (const w of wanted) {
      this.queue.push(w.key);
      this.queued.add(w.key);
    }

    // Unload far chunks.
    const unload = config.chunks.unloadRadius;
    for (const [key, chunk] of [...this.loaded]) {
      const [ix, iz] = key.split(',').map(Number) as [number, number];
      if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) > unload) {
        this.dispose(key, chunk);
      }
    }
  }

  /** Called once with the boot center; fires the callback when done. */
  trackInitialLoad(x: number, z: number, onReady: () => void): void {
    this.update(x, z, true);
    this.initialSet = new Set(this.queue);
    this.onReady = onReady;
    if (this.initialSet.size === 0) {
      onReady();
      this.onReady = null;
      this.initialSet = null;
    }
  }

  /** Bake queued chunks within the frame budget (specs/02: 4 ms amortized). */
  process(budgetMs: number): void {
    const start = performance.now();
    while (this.queue.length > 0 && performance.now() - start < budgetMs) {
      const key = this.queue.shift()!;
      this.queued.delete(key);
      if (!this.loaded.has(key)) this.bake(key);
      if (this.initialSet) {
        this.initialSet.delete(key);
        if (this.initialSet.size === 0 && this.onReady) {
          this.onReady();
          this.onReady = null;
          this.initialSet = null;
        }
      }
    }
  }

  get queueLength(): number {
    return this.queue.length;
  }

  get loadedCount(): number {
    return this.loaded.size;
  }

  currentChunk(x: number, z: number): string {
    return this.keyFor(x, z);
  }

  private bake(key: string): void {
    const content = this.index.get(key);
    if (!content) return;
    const y = config.world.plateY;
    const group = new THREE.Group();
    let body: RAPIER.RigidBody | null = null;

    const buildingWriter = new GeometryWriter();
    for (const b of content.buildings) {
      bakeBuilding(buildingWriter, b, y, this.atlas);
      body ??= this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      // One cuboid per tier — setback towers must not carry an invisible
      // full-footprint box around the upper floors (bullets are raycasts).
      for (const tier of b.tiers) {
        const h = tier.y1 - tier.y0;
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(tier.w / 2, h / 2, tier.d / 2)
            .setTranslation(b.x, y + tier.y0 + h / 2, b.z)
            .setCollisionGroups(STATIC_GROUPS),
          body,
        );
      }
    }
    if (!buildingWriter.empty) {
      const mesh = new THREE.Mesh(buildingWriter.build(), this.buildingMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    const roadWriter = new GeometryWriter();
    const concreteWriter = new GeometryWriter();
    for (const piece of content.pieces) {
      bakeRoadSurface(roadWriter, piece, y);
      bakeRoadSides(concreteWriter, piece, y);
    }
    for (const lot of content.lots) {
      _c.set(lot.x, y + 0.015, lot.z);
      _u.set(lot.w, 0, 0);
      _v.set(0, 0, lot.d);
      concreteWriter.quad(_c, _u, _v, UP, lot.fill === 'park' ? grassColor : lotColor, FULL);
    }
    if (!roadWriter.empty) group.add(new THREE.Mesh(roadWriter.build(), this.roadMat));
    if (!concreteWriter.empty) {
      const mesh = new THREE.Mesh(concreteWriter.build(), this.concreteMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    this.scene.add(group);
    this.loaded.set(key, { group, body });
  }

  private dispose(key: string, chunk: LoadedChunk): void {
    this.scene.remove(chunk.group);
    for (const child of chunk.group.children) {
      if (child instanceof THREE.Mesh) (child.geometry as THREE.BufferGeometry).dispose();
    }
    if (chunk.body) this.world.removeRigidBody(chunk.body);
    this.loaded.delete(key);
  }
}

export { WHITE };
