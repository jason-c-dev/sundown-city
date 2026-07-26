import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../../config';
import { GROUP_ALL, GROUP_STATIC, interactionGroups } from '../../core/physicsGroups';
import { getIslands, islandOutline, type Island } from '../gen/islands';
import { BRIDGE_NORTE_X, bridgePuertoZ, innerMargin } from '../gen/roads';

/**
 * Global (non-streamed) terrain: island plates with beveled sand shores,
 * bridge decks with gentle arcs, and their colliders. Built once at load —
 * three islands and two bridges are cheap; only city fabric streams.
 */
const STATIC_GROUPS = interactionGroups(GROUP_STATIC, GROUP_ALL);

export function bakeIslands(scene: THREE.Scene, world: RAPIER.World): void {
  const plateY = config.world.plateY;
  const shore = config.world.shoreWidth;

  for (const island of getIslands()) {
    const outline = islandOutline(island);

    // Plate top.
    const shape = new THREE.Shape();
    outline.forEach((p, i) => {
      if (i === 0) shape.moveTo(p.x, p.z);
      else shape.lineTo(p.x, p.z);
    });
    const topGeo = new THREE.ShapeGeometry(shape);
    topGeo.rotateX(Math.PI / 2);
    // rotateX(+90) leaves normals down and winding reversed; the y-mirror
    // fixes normals but NOT index order, so render double-sided — three big
    // polygons, negligible cost, immune to triangulation order.
    topGeo.scale(1, -1, 1);
    topGeo.translate(0, plateY, 0);
    const top = new THREE.Mesh(
      topGeo,
      new THREE.MeshLambertMaterial({ color: groundColorFor(island), side: THREE.DoubleSide }),
    );
    top.receiveShadow = true;
    scene.add(top);

    // Shore bevel ring: plate edge down to just under the waterline.
    const ring = new THREE.BufferGeometry();
    const pos: number[] = [];
    const idx: number[] = [];
    const n = outline.length;
    for (let i = 0; i < n; i++) {
      const p = outline[i]!;
      // Outward direction approximated from the island center.
      const ox = p.x - island.cx;
      const oz = p.z - island.cz;
      const len = Math.hypot(ox, oz) || 1;
      pos.push(p.x, plateY, p.z);
      pos.push(p.x + (ox / len) * shore, -0.6, p.z + (oz / len) * shore);
    }
    for (let i = 0; i < n; i++) {
      const a = i * 2;
      const b = ((i + 1) % n) * 2;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    ring.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    ring.setIndex(idx);
    ring.computeVertexNormals();
    const sand = new THREE.Mesh(
      ring,
      new THREE.MeshLambertMaterial({ color: 0xd9c092, side: THREE.DoubleSide }),
    );
    sand.receiveShadow = true;
    scene.add(sand);

    // One ground cuboid per island (specs/01), top exactly at plateY.
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(island.halfW, (plateY + 4) / 2, island.halfD)
        .setTranslation(island.cx, (plateY - 4) / 2, island.cz)
        .setCollisionGroups(STATIC_GROUPS),
      body,
    );
  }

  // Sea floor safety: nothing falls forever.
  const floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(config.world.seaHalfW, 1, config.world.seaHalfD)
      .setTranslation(0, config.world.seaFloorY - 1, 0)
      .setCollisionGroups(STATIC_GROUPS),
    floor,
  );
}

function groundColorFor(island: Island): number {
  switch (island.id) {
    case 'centro':
      return 0x8f8577;
    case 'norte':
      return 0x9a8f7c;
    case 'puerto':
      return 0x847f78;
  }
}

export interface BridgeSpan {
  bridge: 'norte' | 'puerto';
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export function bridgeSpans(): BridgeSpan[] {
  const islands = getIslands();
  const centro = islands.find((i) => i.id === 'centro')!;
  const norte = islands.find((i) => i.id === 'norte')!;
  const puerto = islands.find((i) => i.id === 'puerto')!;
  const mC = innerMargin(centro);
  const mN = innerMargin(norte);
  const mP = innerMargin(puerto);
  const puertoZ = bridgePuertoZ();
  return [
    {
      bridge: 'norte',
      x0: BRIDGE_NORTE_X,
      z0: centro.cz - (centro.halfD - mC),
      x1: BRIDGE_NORTE_X,
      z1: norte.cz + (norte.halfD - mN),
    },
    {
      bridge: 'puerto',
      x0: centro.cx - (centro.halfW - mC),
      z0: puertoZ,
      x1: puerto.cx + (puerto.halfW - mP),
      z1: puertoZ,
    },
  ];
}

/** Arc profile: plate height at the ends, +arcHeight at midspan. */
export function bridgeYAt(t: number): number {
  return config.world.plateY + Math.sin(Math.PI * t) * config.roads.bridgeArcHeight;
}

export function bakeBridges(scene: THREE.Scene, world: RAPIER.World): void {
  const width = config.roads.bridgeWidth;
  const deckMat = new THREE.MeshLambertMaterial({ color: 0x6d6a75 });
  const railMat = new THREE.MeshLambertMaterial({ color: 0x50505c });
  const segGeo = new THREE.BoxGeometry(1, 0.6, 1);

  // All bridge colliders share one fixed body (body budget, specs/01).
  const colliderBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

  for (const span of bridgeSpans()) {
    const dx = span.x1 - span.x0;
    const dz = span.z1 - span.z0;
    const len = Math.hypot(dx, dz);
    const segments = Math.ceil(len / 20);
    const yawRot = Math.atan2(dx, dz);
    const group = new THREE.Group();

    for (let i = 0; i < segments; i++) {
      const t0 = i / segments;
      const t1 = (i + 1) / segments;
      const tm = (t0 + t1) / 2;
      const x = span.x0 + dx * tm;
      const z = span.z0 + dz * tm;
      const y = bridgeYAt(tm);
      const slope = Math.atan2(bridgeYAt(t1) - bridgeYAt(t0), len / segments);
      const segLen = len / segments + 0.4;

      const deck = new THREE.Mesh(segGeo, deckMat);
      deck.position.set(x, y - 0.3, z);
      deck.scale.set(width, 1, segLen);
      deck.rotation.order = 'YXZ';
      deck.rotation.y = yawRot;
      deck.rotation.x = -slope;
      deck.receiveShadow = true;
      group.add(deck);

      for (const side of [1, -1]) {
        const rail = new THREE.Mesh(segGeo, railMat);
        // Perpendicular offset.
        const px = Math.cos(yawRot) * side * (width / 2 - 0.3);
        const pz = -Math.sin(yawRot) * side * (width / 2 - 0.3);
        rail.position.set(x + px, y + 0.45, z + pz);
        rail.scale.set(0.3, 1.5, segLen);
        rail.rotation.order = 'YXZ';
        rail.rotation.y = yawRot;
        rail.rotation.x = -slope;
        group.add(rail);
      }

      // Deck collider, rotated to the slope.
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-slope, yawRot, 0, 'YXZ'));
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(width / 2, 0.3, segLen / 2)
          .setTranslation(x, y - 0.3, z)
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
          .setCollisionGroups(STATIC_GROUPS),
        colliderBody,
      );
    }

    // Two piers to the sea floor.
    const pierGeo = new THREE.BoxGeometry(3, 1, 3);
    for (const t of [0.33, 0.66]) {
      const pier = new THREE.Mesh(pierGeo, railMat);
      const h = bridgeYAt(t) - config.world.seaFloorY;
      pier.position.set(span.x0 + dx * t, config.world.seaFloorY + h / 2, span.z0 + dz * t);
      pier.scale.y = h;
      group.add(pier);
    }
    scene.add(group);
  }
}
