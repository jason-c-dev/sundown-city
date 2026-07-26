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

  audio: {
    /** Engine synth (specs/07): saw pair + noise through a lowpass. */
    baseFreqHz: 52,
    /** Frequency multiplier span across the rpm range. */
    rpmFreqSpan: 2.6,
    gearCount: 4,
    /** Rpm floor at idle (fraction of the range). */
    idleRpm: 0.18,
    engineVolume: 0.34,
    hornBaseHz: 392,
    hornChordRatios: [1, 1.26],
    hornVolume: 0.25,
  },

  debug: {
    /** F3 overlay DOM refresh rate (Hz); stats sample every frame regardless. */
    overlayUpdateHz: 4,
  },

  scenes: {
    /** M1 dev scene: flat slab, collision boxes, ramps. Replaced by the real city at M3. */
    testSlab: true,
  },

  scaffold: {
    /** Test slab scene layout (M1). Boxes are [x, y, z, sx, sy, sz]. */
    slabSize: 48,
    slabColor: 0x5c4a66,
    boxColor: 0x8a6a9a,
    rampColor: 0xa8788a,
    boxes: [
      [6, 0.75, -4, 3, 1.5, 3],
      [10, 1.5, -8, 3, 3, 3],
      [-8, 0.5, 6, 2, 1, 6],
      [-3, 0.175, -9, 2, 0.35, 2],
    ],
    /** Walkable ramp (under the 45 deg slope limit). */
    ramp: { pos: [0, 1.2, 12], size: [4, 0.5, 8], tiltDeg: 20 },
    /** Too-steep ramp for verifying the slope limit blocks the climb. */
    steepRamp: { pos: [-14, 2.4, -2], size: [4, 0.5, 8], tiltDeg: 55 },
    playerSpawn: [0, 2, 0],
    /** Parked sedan (M2), close enough that the smoke test can walk to it. */
    carSpawn: [1.2, 1.2, -5],
    carSpawnYawRad: 0.35,
  },

  player: {
    /** Capsule: total height = 2 * (halfHeight + radius) = 1.8 m (specs/05). */
    capsuleRadius: 0.4,
    capsuleHalfHeight: 0.5,
    walkSpeed: 2.2,
    sprintSpeed: 6.0,
    /**
     * specs/05 says 3.2, but with 19.6 gravity that is a 26 cm hop and the M1
     * gate requires jumping onto boxes. 6.6 gives a ~1.1 m arcade jump (see
     * DECISIONS.md).
     */
    jumpSpeed: 6.6,
    stepHeight: 0.4,
    stepMinWidth: 0.2,
    maxSlopeClimbDeg: 45,
    minSlopeSlideDeg: 50,
    snapToGroundDistance: 0.3,
    /** Character controller collision skin. */
    controllerOffset: 0.02,
    /** Fraction per second the airborne velocity steers toward input. */
    airControl: 2.0,
    /** Air control can redirect momentum but never push speed above max(takeoff, this floor). */
    airSpeedFloor: 0.8,
    /** Ground friction while tumbling (per second) — skid, don't stop dead. */
    tumbleGroundFriction: 2.5,
    turnRateRadPerSec: 10,
    terminalFallSpeed: 40,
    /** Stride cycle advance in radians per meter walked. */
    strideRadPerMeter: 4.4,
    /** Below this achieved speed the walk anim reads as standing. */
    intensityThreshold: 0.1,
    /** Anim intensity smoothing rate (per second). */
    intensitySmoothRate: 10,
    /** Rae: teal jacket, dark jeans — readable at distance (specs/05). */
    colors: { skin: 0xc98f68, top: 0x1f8a8c, bottom: 0x2b2f45 },
  },

  vehicle: {
    /**
     * Max suspension force = static per-wheel load x this. Rapier's default
     * cap (6000 N) sits exactly at a 1200 kg car's static load under 19.6
     * gravity — zero headroom, so landings bottom out and wedge the chassis.
     */
    suspensionForceHeadroom: 4,
    /** Steering wheel slew rate toward the target lock (rad/s). */
    steerRateRadPerSec: 5.0,
    /** Below this forward speed, the brake key becomes reverse. */
    reverseBelowSpeed: 0.6,
    /** Handbrake also applies this brake torque to the rear wheels. */
    handbrakeBrakeForce: 9,
    /** Reverse cuts out at this speed — no unbounded backward acceleration. */
    reverseTopSpeed: 8,
    /** Enter radius from the door point (specs/03). */
    enterRadius: 2.5,
    /** Exit above this speed tumbles the player (specs/03). */
    tumbleExitSpeed: 8,
    /** Seconds of control lockout while tumbling from a moving exit. */
    tumbleLockout: 0.9,
    /** Fraction of car velocity the tumbling player inherits. */
    tumbleVelInherit: 0.85,
    /** Side clearance needed to open a door (capsule radius + margin). */
    exitClearance: 0.55,
    /** Height above the car center the player appears at when exiting. */
    exitDropHeight: 0.4,
    /** Upside-down + slow for this long arms flip recovery (specs/03). */
    flipArmSeconds: 2,
    /** Hold E this long to right the car. */
    flipHoldSeconds: 0.5,
    /** Extra height dropped onto the car when flipping it upright. */
    flipLift: 0.6,
    /** How long "no room to exit" feedback stays up. */
    blockedPromptSeconds: 1.2,
    /** Wheel layout: axle inset from the body ends, rim inset from the sides. */
    axleInset: 0.75,
    rimInset: 0.05,
  },

  chaseCam: {
    /** Spring arm (specs/03): 5.5 m back, 2.0 m up. */
    back: 5.5,
    up: 2.0,
    /** Position smoothing rate (~8 Hz). */
    smoothingHz: 8,
    /** Look-ahead in seconds of car velocity. */
    lookAheadSeconds: 0.25,
    fovDeg: 62,
    fovAtTopSpeedDeg: 68,
    /** Hood cam: just above the cabin roof, over the windshield. */
    hoodUp: 1.05,
    hoodForward: 0.3,
    collisionRadius: 0.22,
    collisionPad: 0.06,
    minBoom: 0.5,
  },

  cameraOnFoot: {
    distance: 3.2,
    shoulderRight: 0.5,
    /** Camera aims at this height above the player's feet. */
    targetHeight: 1.5,
    pitchMinDeg: -35,
    pitchMaxDeg: 60,
    sensitivityRadPerPx: 0.0024,
    /** Sphere-cast radius + wall padding so the lens never clips geometry. */
    collisionRadius: 0.22,
    collisionPad: 0.06,
    /** Shortest allowed camera boom when squeezed against geometry. */
    minBoom: 0.2,
    initialPitchDeg: 12,
  },
} as const;
