import * as THREE from 'three';
import { config } from '../config';
import type { EventBus } from '../core/events';

/**
 * Day/night cycle (specs/02): 10-minute full cycle starting at sunset. Sun
 * direction/color/intensity lerp through keyframes; sky is an inverted
 * gradient sphere with a sun disc; fog matches the horizon to hide the
 * streaming edge. Emits TIME_OF_DAY on the hour and drives the emissive
 * intensities of windows, streetlights, and neon.
 */
interface Keyframe {
  hour: number;
  zenith: number;
  horizon: number;
  sun: number;
  sunIntensity: number;
  hemi: number;
  fog: number;
}

const KEYFRAMES: Keyframe[] = [
  { hour: 0, zenith: 0x0c0e1e, horizon: 0x1d2138, sun: 0x223, sunIntensity: 0.06, hemi: 0.22, fog: 0x161a2e },
  { hour: 5, zenith: 0x101430, horizon: 0x2c2a4a, sun: 0x334, sunIntensity: 0.08, hemi: 0.26, fog: 0x221f3a },
  { hour: 7, zenith: 0x4a6a9c, horizon: 0xf0b47c, sun: 0xffd9a0, sunIntensity: 1.6, hemi: 0.7, fog: 0xd8a97e },
  { hour: 12, zenith: 0x4f86c8, horizon: 0xb8d4e8, sun: 0xfff2dc, sunIntensity: 2.6, hemi: 0.95, fog: 0xa8c4dc },
  { hour: 17.5, zenith: 0x51548f, horizon: 0xff9b54, sun: 0xffc07a, sunIntensity: 2.6, hemi: 1.05, fog: 0xe89a66 },
  { hour: 19.5, zenith: 0x2a2050, horizon: 0xc2486a, sun: 0xff8452, sunIntensity: 0.9, hemi: 0.65, fog: 0x6e3a56 },
  { hour: 21, zenith: 0x121430, horizon: 0x272348, sun: 0x334, sunIntensity: 0.12, hemi: 0.38, fog: 0x1c1c36 },
  { hour: 24, zenith: 0x0c0e1e, horizon: 0x1d2138, sun: 0x223, sunIntensity: 0.06, hemi: 0.22, fog: 0x161a2e },
];

const _a = new THREE.Color();
const _b = new THREE.Color();

export class DayNight {
  hour: number;
  private lastEmittedHour: number;
  private readonly dome: THREE.Mesh;
  private readonly domeMat: THREE.ShaderMaterial;
  readonly fog: THREE.Fog;

  constructor(
    scene: THREE.Scene,
    private readonly sun: THREE.DirectionalLight,
    private readonly hemi: THREE.HemisphereLight,
    private readonly bus: EventBus,
    startHour: number,
  ) {
    this.hour = ((startHour % 24) + 24) % 24;
    this.lastEmittedHour = Math.floor(this.hour);

    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenith: { value: new THREE.Color() },
        horizon: { value: new THREE.Color() },
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
        sunColor: { value: new THREE.Color() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 pos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = (projectionMatrix * pos).xyww;
        }
      `,
      fragmentShader: `
        uniform vec3 zenith;
        uniform vec3 horizon;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 sky = mix(horizon, zenith, pow(h, 0.55));
          float sunDot = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
          sky += sunColor * (pow(sunDot, 350.0) * 1.2 + pow(sunDot, 24.0) * 0.25);
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), this.domeMat);
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    this.fog = new THREE.Fog(0x000000, config.render.fogNear, config.render.fogFar);
    scene.fog = this.fog;
    scene.background = null;
  }

  /** 0..1 how "night" the lighting is (drives window/streetlight glow). */
  get lightsOn(): number {
    const on = config.dayNight.lightsOnHour;
    const off = config.dayNight.lightsOffHour;
    if (this.hour >= on) return Math.min(1, (this.hour - on) / 0.7);
    // Before lightsOff: full glow, ramping down over the last 0.7 h.
    if (this.hour <= off) return Math.min(1, Math.max(0, 1 - (this.hour - (off - 0.7)) / 0.7));
    return 0;
  }

  update(dt: number, playerPos: { x: number; z: number }): void {
    this.hour = (this.hour + (dt * 24) / (config.dayNight.cycleMinutes * 60)) % 24;
    const wholeHour = Math.floor(this.hour);
    if (wholeHour !== this.lastEmittedHour) {
      this.lastEmittedHour = wholeHour;
      this.bus.emit('TIME_OF_DAY', { hour: wholeHour });
    }

    // Keyframe lerp.
    let k0 = KEYFRAMES[0]!;
    let k1 = KEYFRAMES[KEYFRAMES.length - 1]!;
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (this.hour >= KEYFRAMES[i]!.hour && this.hour <= KEYFRAMES[i + 1]!.hour) {
        k0 = KEYFRAMES[i]!;
        k1 = KEYFRAMES[i + 1]!;
        break;
      }
    }
    const span = k1.hour - k0.hour || 1;
    const t = (this.hour - k0.hour) / span;

    const u = this.domeMat.uniforms;
    (u['zenith']!.value as THREE.Color).copy(_a.set(k0.zenith).lerp(_b.set(k1.zenith), t));
    (u['horizon']!.value as THREE.Color).copy(_a.set(k0.horizon).lerp(_b.set(k1.horizon), t));
    (u['sunColor']!.value as THREE.Color).copy(_a.set(k0.sun).lerp(_b.set(k1.sun), t));

    // Sun path: azimuth sweeps the sky over the day; elevation sine.
    const dayT = (this.hour - 6) / 12; // 0 at 6:00, 1 at 18:00
    const elevation = Math.sin(Math.PI * Math.min(Math.max(dayT, 0), 1)) * 1.1 + 0.02;
    const azimuth = (this.hour / 24) * Math.PI * 2 - Math.PI / 2;
    const sx = Math.cos(azimuth);
    const sz = Math.sin(azimuth);
    const sy = Math.max(elevation, -0.25);
    (u['sunDir']!.value as THREE.Vector3).set(sx, sy, sz).normalize();

    this.sun.position.set(sx * 220, Math.max(sy, 0.05) * 220, sz * 220);
    this.sun.color.copy(_a.set(k0.sun).lerp(_b.set(k1.sun), t));
    this.sun.intensity = k0.sunIntensity + (k1.sunIntensity - k0.sunIntensity) * t;
    this.hemi.intensity = k0.hemi + (k1.hemi - k0.hemi) * t;
    this.fog.color.copy(_a.set(k0.fog).lerp(_b.set(k1.fog), t));

    // Keep the dome and shadow window centered on the player.
    this.dome.position.set(playerPos.x, 0, playerPos.z);
    this.sun.position.x += playerPos.x;
    this.sun.position.z += playerPos.z;
    this.sun.target.position.set(playerPos.x, 0, playerPos.z);
    this.sun.target.updateMatrixWorld();
  }
}

/** `?time=N` dev override (specs/02). */
export function resolveStartHour(search: string): number {
  const raw = new URLSearchParams(search).get('time');
  if (raw !== null && raw !== '' && Number.isFinite(Number(raw))) {
    return ((Number(raw) % 24) + 24) % 24;
  }
  return config.dayNight.startHour;
}
