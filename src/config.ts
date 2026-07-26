/**
 * All tunables live here or in /content JSON — never inline in system files.
 * Units: meters, m/s, radians. Degrees only in config/content with a Deg suffix.
 */
export const config = {
  world: {
    /** Default world seed; `?seed=N` overrides via core/rng.ts. */
    seedDefault: 1977,
  },

  time: {
    /** Fixed logic + physics rate (Hz). */
    fixedHz: 60,
    /** Max fixed steps per rendered frame before dropping backlog (spiral-of-death guard). */
    maxSubsteps: 5,
    /** Clamp on a single frame's delta fed to the accumulator (ms). */
    maxFrameDeltaMs: 100,
  },

  physics: {
    /** Arcade-tuned gravity (specs/01). */
    gravityY: -19.6,
  },

  render: {
    fovDeg: 62,
    nearPlane: 0.1,
    farPlane: 600,
    maxPixelRatio: 2,
    /** Warm dusk backdrop until the real sky dome arrives at M3. */
    clearColor: 0x2a1a33,
    sunColor: 0xffc07a,
    sunIntensity: 2.4,
    hemiSkyColor: 0xffb28a,
    hemiGroundColor: 0x3a2a4a,
    hemiIntensity: 0.9,
    shadowMapSize: 2048,
    sunPosition: [-30, 40, 20],
    /** Half-extent of the sun shadow camera's orthographic box. */
    shadowFrustum: 40,
    shadowFar: 120,
  },

  debug: {
    /** F3 overlay DOM refresh rate (Hz); stats sample every frame regardless. */
    overlayUpdateHz: 4,
  },

  scaffold: {
    /** M0 boot scene: lit slab, spinning cube, one falling cube to prove physics. */
    slabSize: 48,
    slabColor: 0x5c4a66,
    cameraPos: [9, 6, 11],
    cameraLookAt: [0, 1.5, 0],
    cubeSpinRadPerSec: 0.9,
    spinCubeColor: 0xff8c42,
    spinCubeSize: 2,
    spinCubeY: 2,
    dropCubeColor: 0x7fd6d0,
    dropCubeSpawn: [3, 8, -2],
    dropCubeRestitution: 0.35,
    dropCubeAngvel: { x: 1.2, y: 0.4, z: 0.8 },
  },
} as const;
