import * as THREE from 'three';

/**
 * Append-only mesh builder for chunk baking: grows position/normal/uv/color
 * arrays and emits one BufferGeometry per material bucket. Everything is
 * flat-shaded boxes and quads — normals are per-face.
 */
export class GeometryWriter {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];

  get empty(): boolean {
    return this.positions.length === 0;
  }

  /**
   * Axis-aligned quad. `axis` is the face normal direction; (u, v) span the
   * quad. UVs map [0,1] of the cell given by uvRect = [u0, v0, u1, v1].
   */
  quad(
    center: THREE.Vector3,
    uDir: THREE.Vector3,
    vDir: THREE.Vector3,
    normal: THREE.Vector3,
    color: THREE.Color,
    uvRect: readonly [number, number, number, number],
    uvRepeat: [number, number] = [1, 1],
  ): void {
    const base = this.positions.length / 3;
    const [u0, v0, u1, v1] = uvRect;
    const du = u1 - u0;
    const dv = v1 - v0;
    for (const [su, sv] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ] as const) {
      this.positions.push(
        center.x + uDir.x * su + vDir.x * sv,
        center.y + uDir.y * su + vDir.y * sv,
        center.z + uDir.z * su + vDir.z * sv,
      );
      this.normals.push(normal.x, normal.y, normal.z);
      this.uvs.push(u0 + (su + 0.5) * du * uvRepeat[0], v0 + (sv + 0.5) * dv * uvRepeat[1]);
      this.colors.push(color.r, color.g, color.b);
    }
    // The corner ring is CCW viewed from +cross(u, v); wind so the front
    // face agrees with the REQUESTED normal, flipping when they disagree.
    const crossX = uDir.y * vDir.z - uDir.z * vDir.y;
    const crossY = uDir.z * vDir.x - uDir.x * vDir.z;
    const crossZ = uDir.x * vDir.y - uDir.y * vDir.x;
    const agree = crossX * normal.x + crossY * normal.y + crossZ * normal.z;
    if (agree >= 0) {
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      this.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }

  /** Solid box: 6 quads, all faces one color/uv cell. Rotation about Y only. */
  box(
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    color: THREE.Color,
    uvRect: readonly [number, number, number, number],
    rotY = 0,
  ): void {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const rot = (x: number, z: number): [number, number] => [x * cos + z * sin, -x * sin + z * cos];
    const base = this.positions.length / 3;
    // 8 corners.
    const corners: [number, number, number][] = [];
    for (const sy of [-0.5, 0.5]) {
      for (const [sx, sz] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ] as const) {
        const [rx, rz] = rot(sx * w, sz * d);
        corners.push([cx + rx, cy + sy * h, cz + rz]);
      }
    }
    // Faces: bottom skipped (never visible), top + 4 sides.
    const faces: { idx: [number, number, number, number]; n: [number, number, number] }[] = [
      { idx: [4, 5, 6, 7], n: [0, 1, 0] }, // top
      { idx: [0, 1, 5, 4], n: rot3(0, -1, cos, sin) }, // -z side
      { idx: [2, 3, 7, 6], n: rot3(0, 1, cos, sin) }, // +z side
      { idx: [1, 2, 6, 5], n: rot3(1, 0, cos, sin) }, // +x side
      { idx: [3, 0, 4, 7], n: rot3(-1, 0, cos, sin) }, // -x side
    ];
    const [u0, v0, u1, v1] = uvRect;
    const um = (u0 + u1) / 2;
    const vm = (v0 + v1) / 2;
    let vi = base;
    for (const face of faces) {
      for (const ci of face.idx) {
        const c = corners[ci]!;
        this.positions.push(c[0], c[1], c[2]);
        this.normals.push(face.n[0], face.n[1], face.n[2]);
        this.uvs.push(um, vm); // solid cell center — no stretching
        this.colors.push(color.r, color.g, color.b);
      }
      // Wind each face so its front agrees with the declared normal.
      const a = corners[face.idx[0]]!;
      const b = corners[face.idx[1]]!;
      const cc = corners[face.idx[2]]!;
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [cc[0] - b[0], cc[1] - b[1], cc[2] - b[2]];
      const crossX = e1[1]! * e2[2]! - e1[2]! * e2[1]!;
      const crossY = e1[2]! * e2[0]! - e1[0]! * e2[2]!;
      const crossZ = e1[0]! * e2[1]! - e1[1]! * e2[0]!;
      const agree = crossX * face.n[0] + crossY * face.n[1] + crossZ * face.n[2];
      if (agree >= 0) {
        this.indices.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
      } else {
        this.indices.push(vi, vi + 2, vi + 1, vi, vi + 3, vi + 2);
      }
      vi += 4;
    }
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.indices);
    geo.computeBoundingSphere();
    return geo;
  }
}

function rot3(x: number, z: number, cos: number, sin: number): [number, number, number] {
  return [x * cos + z * sin, 0, -x * sin + z * cos];
}
