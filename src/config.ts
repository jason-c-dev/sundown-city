/**
 * All tunables live here or in /content JSON — never inline in system files.
 * Units: meters, m/s, radians. Degrees only in config/content with a Deg suffix.
 */
export const config = {
  world: {
    /** Default world seed; `?seed=N` overrides via core/rng.ts. */
    seedDefault: 1977,
    /** Sea plane extents (m), centered on the origin. */
    seaHalfW: 1200,
    seaHalfD: 800,
    /** Island plate height above water; shore bevel width. */
    plateY: 1.5,
    shoreWidth: 12,
    seaFloorY: -3,
    /**
     * Clearance half-extents (m) worldgen reserves around the player spawn
     * and every landmark's marker apron: no lot, prop, or parked-car slot may
     * bake a static collider inside (v1.0.2 root cause — a building could sit
     * 4 m past the garage carve, right on the fixed spawn).
     */
    spawnClearHalf: 8,
    markerClearHalf: 4,
    /** Extra pad keeping parked-car body extents out of clearance rects. */
    clearParkedPad: 2.6,
    /** Extra pad for prop bases (visual-only today, colliders someday). */
    clearPropPad: 0.8,
    /**
     * Load-time spawn resolve (fallback behind the generator reserve):
     * outward ring search then straight-up lift, all in meters.
     */
    spawnResolve: { ringStep: 1.5, ringMax: 30, ringPoints: 12, liftStep: 1, liftMax: 45 },
    /** Islands: center, half extents, corner radius (specs/02). North = -Z. */
    islands: {
      centro: { cx: 0, cz: 180, halfW: 350, halfD: 250, corner: 60 },
      norte: { cx: -50, cz: -470, halfW: 300, halfD: 250, corner: 80 },
      puerto: { cx: -700, cz: 480, halfW: 250, halfD: 200, corner: 40 },
    },
  },

  roads: {
    /** Arterial grid spacing and widths (specs/02). */
    arterialSpacing: 160,
    arterialWidth: 14,
    localSpacingMin: 40,
    localSpacingMax: 56,
    /**
     * specs/02 says 8, but 8 m cannot hold two 1.85 m travel lanes plus two
     * parked rows — see DECISIONS.md. 10 m fits both with clearance.
     */
    localWidth: 10,
    /** Road lines keep this margin from the island edge. */
    edgeMargin: 36,
    curbHeight: 0.15,
    sidewalkWidth: 3,
    /** Lane offsets from the road centerline. */
    laneOffsetLocal: 2,
    laneOffsetArterial: [1.9, 5.4],
    /** Speed limits m/s (specs/02). */
    speedLocal: 12,
    speedArterial: 18,
    speedBridge: 22,
    /** Traffic light timing (specs/02). */
    lightGreenSeconds: 8,
    lightAmberSeconds: 2,
    /** Sidewalk graph offset inside the curb. */
    sidewalkInset: 1.5,
    /** Bridges: 4-lane, gentle arc. */
    bridgeWidth: 14,
    bridgeArcHeight: 6,
  },

  chunks: {
    size: 80,
    /** Load radius in chunks: driving / on foot; unload beyond. Driving
     * radius (320 m) stays outside the fog near plane so pop-in hides. */
    radiusDriving: 4,
    radiusOnFoot: 2,
    unloadRadius: 6,
    /** Amortized generation budget per frame (ms). */
    frameBudgetMs: 4,
  },

  dayNight: {
    /** Full cycle length in real minutes; start at sunset (specs/02). */
    cycleMinutes: 10,
    startHour: 17.5,
    /** Windows/streetlights on between these hours. */
    lightsOnHour: 19,
    lightsOffHour: 6,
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
    shadowFar: 500,
    /** Fog band; near sits inside the streamed radius so pop-in hides. */
    fogNear: 200,
    fogFar: 520,
  },

  traffic: {
    /** Active ambient car cap (specs/01 budget). */
    cap: 30,
    /**
     * Instanced slots per archetype, partitioned: traffic 0-34, parked
     * 35-69, mission route cars 70+.
     */
    batchCapacityPer: 80,
    parkingSlotLimit: 70,
    /** Follower dynamics (specs/03). */
    accel: 3.0,
    brake: 6.5,
    followGap: 8,
    honkAfterSeconds: 2,
    goAroundAfterSeconds: 6,
    goAroundOffset: 3.2,
    offsetRatePerSec: 2.2,
    /** Full-stop dwell at a yield line before proceeding on a claim. */
    yieldPauseSeconds: 1.0,
    claimDistance: 14,
    /** Following lookahead across the next edge (red-light queues span edges). */
    lookaheadDistance: 26,
    /** Yaw slew rate for lane-following visuals (rad/s). */
    yawSlewRadPerSec: 3.5,
    spawnIntervalSeconds: 0.4,
    spawnMin: 120,
    spawnMax: 220,
    despawnDistance: 300,
    /** Player must actually overlap AND close at this speed to convert. */
    impactClosingSpeed: 6,
    dynamicSeconds: 8,
  },

  peds: {
    /** Active pedestrian cap (specs/01 budget). */
    cap: 40,
    /** Per-district clothing palettes: [tops, bottoms] (specs/04). */
    palettes: {
      downtown: { tops: [0x3e4a57, 0x5c6b7a, 0x2b2f45, 0x6d5b47], bottoms: [0x2b2d42, 0x3a3a42, 0x4c4f56] },
      oldtown: { tops: [0xc86b4a, 0xd9a066, 0x8f5db8, 0xb9c4a3], bottoms: [0x4c4f56, 0x6d5b47, 0x2b2d42] },
      suburbs: { tops: [0xb9c4a3, 0xe5d3b3, 0x7d8fa3, 0xd8c0a8], bottoms: [0x6d5b47, 0x4c4f56, 0x8a6f5d] },
      beach: { tops: [0xff8c69, 0x7fd6d0, 0xffd23e, 0xe8b4c8], bottoms: [0xf2e2c9, 0x7fd6d0, 0xff8c69] },
      industrial: { tops: [0xff8c42, 0xd9a13b, 0x8a8f94], bottoms: [0x3a3a42, 0x4c4f56] },
      port: { tops: [0xff8c42, 0xffd23e, 0x9aa0a6], bottoms: [0x3a3a42, 0x2b2d42] },
    },
    skinTones: [0xc98f68, 0x8d5a3b, 0xe8b48c, 0x6b4429, 0xd9a066],
  },

  parking: {
    /** Fraction of baked curb slots holding a car (specs/03). */
    occupancy: 0.12,
  },

  heat: {
    /** Crime points (specs/04). */
    points: {
      bump_ped: 5,
      ko_ped: 15,
      carjack: 20,
      gunshot: 10,
      hit_cop: 30,
      cop_down: 60,
    },
    /** Star thresholds (specs/04). */
    starThresholds: [20, 60, 120, 250, 450],
    /** Witness rule: any ped/cop within this range with line of sight. */
    witnessRange: 30,
    /** Decay: after this long without cop LOS (at copSightRange), points drain. */
    decayDelaySeconds: 6,
    decayPerSecond: 8,
    copSightRange: 40,
    maxStars: 3,
  },

  police: {
    /** Response caps (specs/04). */
    maxCars: 8,
    maxFoot: 8,
    /** Cars per star level (index = stars). */
    carsPerStar: [0, 1, 2, 3],
    footPerStar: [0, 1, 2, 2],
    /** Pursuit: replan cadence and pure-pursuit switchover (specs/04). */
    replanSeconds: 2,
    purePursuitRange: 60,
    predictSeconds: 1.5,
    /** Spawn ring like traffic. */
    spawnMin: 100,
    spawnMax: 200,
    despawnDistance: 320,
    /** Foot cop movement/arrest (specs/04). */
    footSpeed: 5.2,
    footSpawnMin: 35,
    footSpawnMax: 60,
    footShootCooldown: 1.6,
    footShootRange: 30,
    footShootDamage: 9,
    arrestRange: 1.5,
    arrestSeconds: 2,
    /** In-car busted: boxed near-stationary with a cop adjacent (3+ stars). */
    carBustSeconds: 4,
    carBustSpeed: 2.5,
    carBustRange: 6,
    /** Ram behavior at 3 stars: shorter close-range aim lead. */
    ramLeadSeconds: 0.4,
    /** Unseen this long and reinforcements stop arriving (escape window). */
    searchSeconds: 8,
  },

  playerCombat: {
    hp: 100,
    fallDamageMinSpeed: 6,
    fallDamagePerMs: 6,
    /** Fists (specs/05). */
    fistDamage: 10,
    fistRange: 1.2,
    fistCooldown: 0.45,
    /** Pistol (specs/05). */
    pistolDamage: 12,
    pistolSpreadDeg: 1.2,
    pistolMag: 12,
    pistolCooldown: 0.35,
    pistolRange: 120,
    reloadSeconds: 1.4,
    aimAssistConeDeg: 6,
    pedHp: 30,
    copHp: 60,
    /** Busted/wasted (specs/04): cash penalty fraction. */
    penaltyFraction: 0.1,
    /** Below this height counts as being in the sea. */
    drownY: 0.2,
    /** Seconds under water before the wasted flow rescues the player. */
    drownSeconds: 2.5,
    startingMoney: 250,
    startingAmmo: 36,
  },

  sprayShop: {
    cost: 200,
    curtainSeconds: 2,
    /** Heat can only be cleared at or below this many stars. */
    maxStars: 2,
    triggerRadius: 9,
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
    /** SunFM sequencer tempo (specs/07). */
    radioBpm: 96,
    /** Positional SFX audible radius (m). */
    sfxRange: 90,
    /** Tire skid gate: lateral slip (m/s) that starts the squeal. */
    skidSlipThreshold: 3.5,
  },

  debug: {
    /** F3 overlay DOM refresh rate (Hz); stats sample every frame regardless. */
    overlayUpdateHz: 4,
  },

  /** Quality modes (specs/01): `low` halves densities and drops shadows. */
  quality: {
    low: {
      trafficCap: 15,
      pedCap: 20,
      chunkRadiusDriving: 2,
      shadows: false,
      pixelRatio: 1,
    },
  },

  scenes: {
    /** The real city (M3+). */
    city: true,
    /** Dev fallback: flat slab, collision boxes, ramps (M1/M2 era). */
    testSlab: false,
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
    /** Boxed in on every side: second press climbs out over the roof. */
    roofExitHeight: 1.6,
    /** Wheel layout: axle inset from the body ends, rim inset from the sides. */
    axleInset: 0.75,
    rimInset: 0.05,
    /** Wheels attach this far above the chassis bottom — sane ride height. */
    wheelAttachLift: 0.25,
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
