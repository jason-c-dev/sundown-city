import * as THREE from 'three';
import { wheelLayout, type CarSpec } from './carSpec';
import type { CarPhysics } from './carPhysics';

/**
 * Procedural car meshes from an archetype (specs/03): hull box + cabin box +
 * cylinder wheels + emissive light quads. Flat-shaded, no model files.
 * Root origin = chassis center (matches the physics body). Hood faces -Z.
 */
export interface CarVisual {
  root: THREE.Group;
  bodyMaterial: THREE.MeshLambertMaterial;
  /** Steer pivots at the wheel attachment points; the spin mesh is child 0. */
  wheelPivots: THREE.Group[];
}

const wheelGeoCache = new Map<string, THREE.CylinderGeometry>();
const wheelMat = new THREE.MeshLambertMaterial({ color: 0x1c1c22 });

export function buildCarVisual(spec: CarSpec, colorHex: string): CarVisual {
  const root = new THREE.Group();
  const b = spec.body;

  const bodyMaterial = new THREE.MeshLambertMaterial({ color: new THREE.Color(colorHex) });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(b.width, b.height, b.length), bodyMaterial);
  hull.castShadow = true;
  root.add(hull);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(b.width * 0.82, b.cabinHeight, b.cabinLength),
    bodyMaterial,
  );
  cabin.position.set(0, b.height / 2 + b.cabinHeight / 2, b.length * 0.06);
  cabin.castShadow = true;
  root.add(cabin);

  // Emissive light strips: head (warm white, -Z face), tail (red, +Z face).
  const headMat = new THREE.MeshLambertMaterial({
    color: 0x664c22,
    emissive: 0xffe9b0,
    emissiveIntensity: 0.9,
  });
  const tailMat = new THREE.MeshLambertMaterial({
    color: 0x441111,
    emissive: 0xff3322,
    emissiveIntensity: 0.8,
  });
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.04), headMat);
    head.position.set(side * (b.width / 2 - 0.32), 0.08, -b.length / 2 - 0.02);
    root.add(head);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.04), tailMat);
    tail.position.set(side * (b.width / 2 - 0.3), 0.08, b.length / 2 + 0.02);
    root.add(tail);
  }

  const { wheelX, axleZ, attachY } = wheelLayout(spec);
  const geoKey = `${spec.wheel.radius}|${spec.wheel.width}`;
  let wheelGeo = wheelGeoCache.get(geoKey);
  if (!wheelGeo) {
    wheelGeo = new THREE.CylinderGeometry(spec.wheel.radius, spec.wheel.radius, spec.wheel.width, 12);
    // Cylinder axis is Y; rotate the geometry so the axle runs along X.
    wheelGeo.rotateZ(Math.PI / 2);
    wheelGeoCache.set(geoKey, wheelGeo);
  }

  const wheelPivots: THREE.Group[] = [];
  const at: [number, number][] = [
    [-wheelX, -axleZ],
    [wheelX, -axleZ],
    [-wheelX, axleZ],
    [wheelX, axleZ],
  ];
  for (const [x, z] of at) {
    const pivot = new THREE.Group();
    pivot.position.set(x, attachY, z);
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.castShadow = true;
    pivot.add(wheel);
    root.add(pivot);
    wheelPivots.push(pivot);
  }

  return { root, bodyMaterial, wheelPivots };
}

/**
 * Dispose a visual's GPU resources (churny spawners: cruisers, pruned cars).
 * The shared wheel geometry cache and wheel material are left alone.
 */
export function disposeCarVisual(visual: CarVisual): void {
  const sharedGeos = new Set(wheelGeoCache.values());
  visual.root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const geo = obj.geometry as THREE.BufferGeometry;
      if (!sharedGeos.has(geo as THREE.CylinderGeometry)) geo.dispose();
      const mat = obj.material as THREE.Material;
      if (mat !== wheelMat) mat.dispose();
    }
  });
}

/** Pose wheel pivots from the physics wheel state (suspension, steer, spin). */
export function poseWheels(visual: CarVisual, car: CarPhysics): void {
  const { attachY } = wheelLayout(car.spec);
  for (let i = 0; i < 4; i++) {
    const pivot = visual.wheelPivots[i];
    if (!pivot) continue;
    pivot.position.y = attachY - (car.wheelTravel[i] ?? 0);
    pivot.rotation.y = car.wheelSteerAngle[i] ?? 0;
    const spin = pivot.children[0];
    if (spin) spin.rotation.x = -(car.wheelSpin[i] ?? 0);
  }
}
