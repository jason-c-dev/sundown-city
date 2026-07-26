import * as THREE from 'three';
import { GeometryWriter } from '../world/bake/geometryWriter';
import { wheelLayout, type CarCatalog, type CarSpec } from './carSpec';

/**
 * Ambient/parked car rendering (specs/01 instancing rule): per archetype,
 * one InstancedMesh for the body (per-instance color) and one for the trim
 * (wheels, windows, lights — fixed colors). ~2 draw calls per archetype for
 * every ambient and parked car in the city; the player's car keeps its full
 * CarVisual.
 */
const FULL: readonly [number, number, number, number] = [0, 0, 1, 1];
const WHITE = new THREE.Color(1, 1, 1);

function buildBodyGeometry(spec: CarSpec): THREE.BufferGeometry {
  const w = new GeometryWriter();
  const b = spec.body;
  // Vertex color white: instanceColor supplies the paint.
  w.box(0, 0, 0, b.width, b.height, b.length, WHITE, FULL);
  w.box(0, b.height / 2 + b.cabinHeight / 2, b.length * 0.06, b.width * 0.82, b.cabinHeight, b.cabinLength, WHITE, FULL);
  return w.build();
}

function buildTrimGeometry(spec: CarSpec): THREE.BufferGeometry {
  const w = new GeometryWriter();
  const b = spec.body;
  const c = new THREE.Color();
  const { wheelX, axleZ, attachY } = wheelLayout(spec);
  const r = spec.wheel.radius;
  // Static wheels (ambient cars don't need spin).
  for (const [x, z] of [
    [-wheelX, -axleZ],
    [wheelX, -axleZ],
    [-wheelX, axleZ],
    [wheelX, axleZ],
  ]) {
    w.box(x!, attachY - 0.17, z!, spec.wheel.width, r * 2, r * 2, c.set(0x1c1c22), FULL);
  }
  // Window band around the cabin.
  const cy = b.height / 2 + b.cabinHeight / 2;
  w.box(0, cy, b.length * 0.06, b.width * 0.84, b.cabinHeight * 0.55, b.cabinLength * 0.9, c.set(0x232a36), FULL);
  // Head/tail light strips.
  for (const side of [-1, 1]) {
    w.box(side * (b.width / 2 - 0.32), 0.08, -b.length / 2 - 0.02, 0.34, 0.12, 0.05, c.set(0xf5e6c0), FULL);
    w.box(side * (b.width / 2 - 0.3), 0.08, b.length / 2 + 0.02, 0.3, 0.1, 0.05, c.set(0xc0392b), FULL);
  }
  return w.build();
}

export interface CarBatch {
  body: THREE.InstancedMesh;
  trim: THREE.InstancedMesh;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const _color = new THREE.Color();

/** Fixed-capacity instanced batches per archetype. */
export class CarBatches {
  private readonly batches = new Map<string, CarBatch>();

  constructor(scene: THREE.Scene, catalog: CarCatalog, capacityPer: number) {
    const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const trimMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const [name, spec] of Object.entries(catalog)) {
      const body = new THREE.InstancedMesh(buildBodyGeometry(spec), bodyMat, capacityPer);
      const trim = new THREE.InstancedMesh(buildTrimGeometry(spec), trimMat, capacityPer);
      body.castShadow = true;
      body.frustumCulled = false;
      trim.frustumCulled = false;
      for (let i = 0; i < capacityPer; i++) {
        body.setMatrixAt(i, HIDDEN);
        trim.setMatrixAt(i, HIDDEN);
        body.setColorAt(i, WHITE);
      }
      body.instanceMatrix.needsUpdate = true;
      trim.instanceMatrix.needsUpdate = true;
      scene.add(body, trim);
      this.batches.set(name, { body, trim });
    }
  }

  /** Write one car's transform + paint into its archetype slot. */
  set(archetype: string, slot: number, x: number, y: number, z: number, yaw: number, colorHex: string): void {
    const batch = this.batches.get(archetype);
    if (!batch) return;
    _q.setFromAxisAngle(UP, yaw + Math.PI); // hood -Z convention
    _pos.set(x, y, z);
    _m.compose(_pos, _q, _scale);
    batch.body.setMatrixAt(slot, _m);
    batch.trim.setMatrixAt(slot, _m);
    batch.body.setColorAt(slot, _color.set(colorHex));
  }

  /** Write a full quaternion transform (dynamic tumble). */
  setWithQuaternion(archetype: string, slot: number, pos: { x: number; y: number; z: number }, rot: { x: number; y: number; z: number; w: number }, colorHex: string): void {
    const batch = this.batches.get(archetype);
    if (!batch) return;
    _q.set(rot.x, rot.y, rot.z, rot.w);
    _pos.set(pos.x, pos.y, pos.z);
    _m.compose(_pos, _q, _scale);
    batch.body.setMatrixAt(slot, _m);
    batch.trim.setMatrixAt(slot, _m);
    batch.body.setColorAt(slot, _color.set(colorHex));
  }

  hide(archetype: string, slot: number): void {
    const batch = this.batches.get(archetype);
    if (!batch) return;
    batch.body.setMatrixAt(slot, HIDDEN);
    batch.trim.setMatrixAt(slot, HIDDEN);
  }

  /** Flush GPU buffers once per frame after all set/hide calls. */
  commit(): void {
    for (const batch of this.batches.values()) {
      batch.body.instanceMatrix.needsUpdate = true;
      batch.trim.instanceMatrix.needsUpdate = true;
      if (batch.body.instanceColor) batch.body.instanceColor.needsUpdate = true;
    }
  }
}
