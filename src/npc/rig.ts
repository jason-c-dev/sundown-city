import * as THREE from 'three';

/**
 * Low-poly humanoid rig shared by the player (M1) and pedestrians (M4).
 * Boxes only, flat-shaded, pivot groups at shoulders/hips so a sine walk
 * cycle reads well at a distance. Root origin is at the feet.
 */
export interface RigColors {
  skin: number;
  top: number;
  bottom: number;
}

export interface HumanoidRig {
  root: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

// Shared geometry/material caches: every rig with the same dimensions/colors
// reuses one GPU resource. NOTE (M4): 40 peds as individual meshes is ~240
// draw calls — peds must render via InstancedMesh per body part with
// per-instance color, composing these same box dims into instance matrices.
const geoCache = new Map<string, THREE.BoxGeometry>();
const matCache = new Map<number, THREE.MeshLambertMaterial>();

function boxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${w}|${h}|${d}`;
  let geo = geoCache.get(key);
  if (!geo) {
    geo = new THREE.BoxGeometry(w, h, d);
    geoCache.set(key, geo);
  }
  return geo;
}

function mat(color: number): THREE.MeshLambertMaterial {
  let m = matCache.get(color);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color });
    matCache.set(color, m);
  }
  return m;
}

function limb(
  width: number,
  length: number,
  color: number,
  pivotX: number,
  pivotY: number,
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(pivotX, pivotY, 0);
  const mesh = new THREE.Mesh(boxGeo(width, length, width), mat(color));
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  pivot.add(mesh);
  return pivot;
}

export function buildHumanoidRig(colors: RigColors): HumanoidRig {
  const root = new THREE.Group();

  const torso = new THREE.Mesh(boxGeo(0.5, 0.62, 0.26), mat(colors.top));
  torso.position.y = 1.11;
  torso.castShadow = true;
  root.add(torso);

  const head = new THREE.Mesh(boxGeo(0.26, 0.26, 0.24), mat(colors.skin));
  head.position.y = 1.58;
  head.castShadow = true;
  root.add(head);

  const armL = limb(0.12, 0.55, colors.top, -0.37, 1.38);
  const armR = limb(0.12, 0.55, colors.top, 0.37, 1.38);
  const legL = limb(0.16, 0.78, colors.bottom, -0.13, 0.8);
  const legR = limb(0.16, 0.78, colors.bottom, 0.13, 0.8);
  root.add(armL, armR, legL, legR);

  return { root, armL, armR, legL, legR };
}

/**
 * Drive the walk cycle. `phase` advances with distance walked; `intensity`
 * in [0,1] scales the swing (0 = standing, 1 = sprint).
 */
export function animateWalk(rig: HumanoidRig, phase: number, intensity: number): void {
  const swing = Math.sin(phase) * 0.65 * intensity;
  rig.legL.rotation.x = swing;
  rig.legR.rotation.x = -swing;
  rig.armL.rotation.x = -swing * 0.6;
  rig.armR.rotation.x = swing * 0.6;
}
