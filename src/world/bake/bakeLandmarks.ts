import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../../config';
import { GROUP_ALL, GROUP_STATIC, interactionGroups } from '../../core/physicsGroups';
import { GeometryWriter } from './geometryWriter';
import type { Landmark } from '../gen/landmarks';

/**
 * Landmark meshes (specs/02): distinctive low-poly compositions, one merged
 * mesh + simple cuboid colliders. The impound lot's fence has a gate gap on
 * its north side (the m03 sneak route).
 */
const FULL: readonly [number, number, number, number] = [0, 0, 1, 1];
const STATIC_GROUPS = interactionGroups(GROUP_STATIC, GROUP_ALL);

export function bakeLandmarks(
  scene: THREE.Scene,
  world: RAPIER.World,
  landmarks: readonly Landmark[],
): void {
  const writer = new GeometryWriter();
  const c = new THREE.Color();
  const y = config.world.plateY;
  const solids: { x: number; z: number; hx: number; hy: number; hz: number; rotY: number }[] = [];

  for (const lm of landmarks) {
    const { x, z, rotY, w, d } = lm;
    switch (lm.kind) {
      case 'plaza': {
        writer.box(x, y + 0.06, z, w, 0.12, d, c.set(0xb9a88f), FULL, rotY);
        writer.box(x, y + 0.8, z, 4, 1.6, 4, c.set(0x8f8577), FULL, rotY); // fountain block
        solids.push({ x, z, hx: 2, hy: 1, hz: 2, rotY });
        break;
      }
      case 'city_hall': {
        writer.box(x, y + 4.5, z, w, 9, d, c.set(0xcfc6b8), FULL, rotY);
        writer.box(x, y + 9.8, z, w * 0.4, 1.6, d * 0.6, c.set(0xb9ae9d), FULL, rotY);
        for (let i = -2; i <= 2; i++) {
          writer.box(x + i * (w / 6), y + 2.2, z + d / 2 + 0.6, 0.8, 4.4, 0.8, c.set(0xe5ddd0), FULL, rotY);
        }
        solids.push({ x, z, hx: w / 2, hy: 5, hz: d / 2, rotY });
        break;
      }
      case 'garage': {
        writer.box(x, y + 2.6, z, w, 5.2, d, c.set(0xb8722e), FULL, rotY);
        writer.box(x, y + 2.0, z - d / 2 - 0.1, w * 0.6, 4, 0.2, c.set(0x5a4632), FULL, rotY);
        writer.box(x, y + 5.8, z, w * 0.7, 1.0, 0.3, c.set(0xffd23e), FULL, rotY); // sign
        solids.push({ x, z, hx: w / 2, hy: 2.6, hz: d / 2, rotY });
        break;
      }
      case 'spray_shop': {
        writer.box(x, y + 2.2, z, w, 4.4, d, c.set(0x8f5db8), FULL, rotY);
        writer.box(x, y + 4.8, z, w * 0.8, 0.7, 0.3, c.set(0xff8c42), FULL, rotY);
        // Drive-through arch is open: colliders as two side pillars only.
        solids.push({ x: x - w / 2 + 1, z, hx: 1, hy: 2.2, hz: d / 2, rotY });
        solids.push({ x: x + w / 2 - 1, z, hx: 1, hy: 2.2, hz: d / 2, rotY });
        break;
      }
      case 'gun_kiosk': {
        writer.box(x, y + 1.2, z, w, 2.4, d, c.set(0x6d5b47), FULL, rotY);
        writer.box(x, y + 2.7, z, w + 1.4, 0.14, d + 1.4, c.set(0x9c2f2f), FULL, rotY);
        solids.push({ x, z, hx: w / 2, hy: 1.2, hz: d / 2, rotY });
        break;
      }
      case 'lighthouse': {
        for (let i = 0; i < 5; i++) {
          const s = 4.2 - i * 0.55;
          writer.box(x, y + i * 3 + 1.5, z, s, 3, s, c.set(i % 2 === 0 ? 0xe8e2d6 : 0xc0392b), FULL);
        }
        writer.box(x, y + 16.2, z, 2.4, 1.6, 2.4, c.set(0xffe9b0), FULL);
        solids.push({ x, z, hx: 2.1, hy: 8.5, hz: 2.1, rotY: 0 });
        break;
      }
      case 'motel': {
        writer.box(x, y + 3, z, w, 6, d, c.set(0x7fd6d0), FULL, rotY);
        writer.box(x - w / 2 + 2, y + 7.4, z, 3, 2.4, 0.4, c.set(0xff8c69), FULL, rotY);
        solids.push({ x, z, hx: w / 2, hy: 3, hz: d / 2, rotY });
        break;
      }
      case 'crane': {
        writer.box(x - 3, y + 6, z, 1.2, 12, 1.2, c.set(0xc7742f), FULL, rotY);
        writer.box(x + 3, y + 6, z, 1.2, 12, 1.2, c.set(0xc7742f), FULL, rotY);
        writer.box(x, y + 12.6, z, 8, 1.2, 1.6, c.set(0xc7742f), FULL, rotY);
        writer.box(x, y + 13.4, z + 6, 1.4, 1.4, 14, c.set(0xb56628), FULL, rotY);
        solids.push({ x: x - 3, z, hx: 0.7, hy: 6, hz: 0.7, rotY });
        solids.push({ x: x + 3, z, hx: 0.7, hy: 6, hz: 0.7, rotY });
        break;
      }
      case 'impound': {
        // Fence ring with a gate gap centered on the north side.
        const post = 0.15;
        const fh = 2.4;
        const gate = 7;
        for (const [sx, sz, lenX, lenZ, gapped] of [
          [0, -d / 2, w, post, true],
          [0, d / 2, w, post, false],
          [-w / 2, 0, post, d, false],
          [w / 2, 0, post, d, false],
        ] as const) {
          if (gapped) {
            const seg = (w - gate) / 2;
            for (const off of [-(gate + seg) / 2, (gate + seg) / 2]) {
              writer.box(x + off, y + fh / 2, z + sz, seg, fh, post * 2, c.set(0x7d8288), FULL);
              solids.push({ x: x + off, z: z + sz, hx: seg / 2, hy: fh / 2, hz: post, rotY: 0 });
            }
          } else {
            writer.box(x + sx, y + fh / 2, z + sz, lenX, fh, Math.max(lenZ, post * 2), c.set(0x7d8288), FULL);
            solids.push({
              x: x + sx,
              z: z + sz,
              hx: Math.max(lenX / 2, post),
              hy: fh / 2,
              hz: Math.max(lenZ / 2, post),
              rotY: 0,
            });
          }
        }
        writer.box(x - w / 2 + 4, y + 1.6, z + d / 2 - 4, 6, 3.2, 5, c.set(0x8a8f94), FULL);
        solids.push({ x: x - w / 2 + 4, z: z + d / 2 - 4, hx: 3, hy: 1.6, hz: 2.5, rotY: 0 });
        break;
      }
      case 'radio_tower': {
        for (let i = 0; i < 3; i++) {
          const s = 3 - i * 0.9;
          writer.box(x, y + i * 8 + 4, z, s, 8, s, c.set(0x9aa0a6), FULL);
        }
        writer.box(x, y + 25, z, 0.5, 2, 0.5, c.set(0xc0392b), FULL);
        solids.push({ x, z, hx: 1.5, hy: 12, hz: 1.5, rotY: 0 });
        break;
      }
      case 'ferry_dock': {
        writer.box(x, config.world.plateY - 0.4, z, w, 0.5, d, c.set(0x9a7250), FULL, rotY);
        for (const [px, pz] of [
          [-w / 2 + 1, -d / 2 + 1],
          [w / 2 - 1, -d / 2 + 1],
          [-w / 2 + 1, d / 2 - 1],
          [w / 2 - 1, d / 2 - 1],
        ] as const) {
          writer.box(x + px, config.world.plateY - 1.4, z + pz, 0.4, 2.4, 0.4, c.set(0x6d5540), FULL, rotY);
        }
        break;
      }
      case 'hospital': {
        writer.box(x, y + 3.5, z, w, 7, d, c.set(0xe8e6e2), FULL, rotY);
        writer.box(x, y + 5.4, z - d / 2 - 0.1, 2.6, 0.7, 0.2, c.set(0xc0392b), FULL, rotY);
        writer.box(x, y + 5.4, z - d / 2 - 0.12, 0.7, 2.6, 0.16, c.set(0xc0392b), FULL, rotY);
        solids.push({ x, z, hx: w / 2, hy: 3.5, hz: d / 2, rotY });
        break;
      }
    }
  }

  const mesh = new THREE.Mesh(writer.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);

  // All landmark colliders share one fixed body (body budget, specs/01).
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  for (const s of solids) {
    const desc = RAPIER.ColliderDesc.cuboid(s.hx, s.hy, s.hz)
      .setTranslation(s.x, config.world.plateY + s.hy, s.z)
      .setCollisionGroups(STATIC_GROUPS);
    if (s.rotY !== 0) {
      desc.setRotation({ x: 0, y: Math.sin(s.rotY / 2), z: 0, w: Math.cos(s.rotY / 2) });
    }
    world.createCollider(desc, body);
  }
}
