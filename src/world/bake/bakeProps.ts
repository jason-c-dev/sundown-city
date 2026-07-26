import * as THREE from 'three';
import { GeometryWriter } from './geometryWriter';
import type { PropInstance, PropKind } from '../gen/props';
import { config } from '../../config';

/**
 * Street props as InstancedMesh — one draw call per kind for the whole city
 * (specs/01 instancing rule). Geometries are vertex-colored merged boxes;
 * emissive parts (streetlight heads, traffic lamps) are separate instanced
 * meshes whose material intensity the day/night cycle drives.
 */
const FULL: readonly [number, number, number, number] = [0, 0, 1, 1];

function writerFor(build: (w: GeometryWriter, c: (hex: number) => THREE.Color) => void): THREE.BufferGeometry {
  const writer = new GeometryWriter();
  const color = new THREE.Color();
  build(writer, (hex) => color.set(hex));
  return writer.build();
}

/** Body geometry per kind (origin at ground). */
function bodyGeometry(kind: PropKind): THREE.BufferGeometry {
  switch (kind) {
    case 'streetlight':
      return writerFor((w, c) => {
        w.box(0, 2.5, 0, 0.16, 5, 0.16, c(0x4a4a55), FULL);
        w.box(0, 4.9, 0.55, 0.12, 0.12, 1.3, c(0x4a4a55), FULL);
      });
    case 'palm':
      return writerFor((w, c) => {
        w.box(0, 1.6, 0, 0.28, 3.2, 0.28, c(0x8a6844), FULL);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          w.box(Math.cos(a) * 0.8, 3.3, Math.sin(a) * 0.8, 1.8, 0.1, 0.5, c(0x4e8f5a), FULL, -a);
        }
      });
    case 'hydrant':
      return writerFor((w, c) => {
        w.box(0, 0.35, 0, 0.32, 0.7, 0.32, c(0xc23b2e), FULL);
        w.box(0, 0.75, 0, 0.2, 0.12, 0.2, c(0xc23b2e), FULL);
      });
    case 'bench':
      return writerFor((w, c) => {
        w.box(0, 0.42, 0, 1.6, 0.08, 0.5, c(0x9a7250), FULL);
        w.box(0, 0.7, -0.22, 1.6, 0.5, 0.08, c(0x9a7250), FULL);
        w.box(-0.7, 0.2, 0, 0.1, 0.4, 0.45, c(0x4a4a55), FULL);
        w.box(0.7, 0.2, 0, 0.1, 0.4, 0.45, c(0x4a4a55), FULL);
      });
    case 'dumpster':
      return writerFor((w, c) => {
        w.box(0, 0.65, 0, 1.8, 1.3, 1.1, c(0x3f6d52), FULL);
        w.box(0, 1.36, 0, 1.85, 0.12, 1.15, c(0x35593f), FULL);
      });
    case 'traffic_light':
      return writerFor((w, c) => {
        w.box(0, 2.6, 0, 0.14, 5.2, 0.14, c(0x3d3d46), FULL);
        w.box(0, 4.6, 0.5, 0.12, 0.12, 1.2, c(0x3d3d46), FULL);
        w.box(0, 4.35, 1.05, 0.4, 1.0, 0.3, c(0x2a2a32), FULL);
      });
  }
}

/** Emissive add-on geometry (heads/lamps); null when a kind has none. */
function glowGeometry(kind: PropKind): THREE.BufferGeometry | null {
  switch (kind) {
    case 'streetlight':
      return writerFor((w, c) => w.box(0, 4.82, 1.1, 0.3, 0.14, 0.5, c(0xffd9a0), FULL));
    case 'traffic_light':
      // One lamp panel per head; the whole panel tints with the phase color.
      return writerFor((w, c) => {
        w.box(0, 4.35, 1.22, 0.2, 0.7, 0.07, c(0xffffff), FULL);
      });
    default:
      return null;
  }
}

export interface PropBatches {
  meshes: THREE.InstancedMesh[];
  /** Streetlight glow material — day/night drives emissiveIntensity. */
  glowMaterial: THREE.MeshLambertMaterial;
  /** Traffic-light lamp materials by phase group (0 = NS, 1 = EW). */
  lampMaterials: [THREE.MeshLambertMaterial, THREE.MeshLambertMaterial];
}

export function bakePropBatches(scene: THREE.Scene, props: readonly PropInstance[]): PropBatches {
  const byKind = new Map<string, PropInstance[]>();
  for (const p of props) {
    // Traffic lights split by phase group so their lamps can cycle.
    const key = p.kind === 'traffic_light' ? `traffic_light:${p.group ?? 0}` : p.kind;
    let list = byKind.get(key);
    if (!list) {
      list = [];
      byKind.set(key, list);
    }
    list.push(p);
  }

  const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glowMaterial = new THREE.MeshLambertMaterial({
    vertexColors: true,
    emissive: 0xffffff,
    emissiveIntensity: 0,
  });
  const lampMaterials: [THREE.MeshLambertMaterial, THREE.MeshLambertMaterial] = [
    new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x27ae60, emissiveIntensity: 0.9 }),
    new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xc0392b, emissiveIntensity: 0.9 }),
  ];

  const meshes: THREE.InstancedMesh[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const plateY = config.world.plateY;

  for (const [key, list] of byKind) {
    const kind = (key.startsWith('traffic_light') ? 'traffic_light' : key) as PropKind;
    const lampGroup = key === 'traffic_light:0' ? 0 : key === 'traffic_light:1' ? 1 : null;
    const geos: [THREE.BufferGeometry | null, THREE.MeshLambertMaterial][] = [
      [bodyGeometry(kind), bodyMat],
      [glowGeometry(kind), lampGroup !== null ? lampMaterials[lampGroup]! : glowMaterial],
    ];
    for (const [geo, mat] of geos) {
      if (!geo) continue;
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((p, i) => {
        q.setFromAxisAngle(up, p.rotY);
        pos.set(p.x, plateY, p.z);
        m.compose(pos, q, one);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = kind !== 'palm'; // palm shadows flicker at distance
      mesh.frustumCulled = false; // spans the whole city; culling is per-chunk fabric
      scene.add(mesh);
      meshes.push(mesh);
    }
  }
  return { meshes, glowMaterial, lampMaterials };
}

const LAMP_COLORS = { green: 0x27ae60, amber: 0xd9a13b, red: 0xc0392b } as const;

/** Tint the two lamp groups by their current phase state. */
export function updateTrafficLamps(
  batches: PropBatches,
  stateNS: 'green' | 'amber' | 'red',
  stateEW: 'green' | 'amber' | 'red',
): void {
  batches.lampMaterials[0].emissive.set(LAMP_COLORS[stateNS]);
  batches.lampMaterials[1].emissive.set(LAMP_COLORS[stateEW]);
}
