import { config } from '../config';
import { Ambience } from './ambience';
import { EngineVoice } from './engine';
import { Mixer } from './mixer';
import { Radio } from './radio';
import { Sfx } from './sfx';
import { SirenVoice } from './siren';
import { playArpeggio, playNoise, playTone, positional } from './synth';
import type { EventBus } from '../core/events';
import type { Rng } from '../core/rng';
import type { DistrictId } from '../world/gen/islands';
import type { CarPhysics } from '../vehicles/carPhysics';

/**
 * The whole soundtrack in one place (specs/07): engine, sirens, ambience,
 * radio, and every event stinger. Systems emit; this listens. Zero audio
 * files — see audio/synth.ts.
 */
export interface AudioSettings {
  music: number;
  sfx: number;
}

export class GameAudio {
  readonly mixer = new Mixer();
  readonly engine: EngineVoice;
  readonly sfx: Sfx;
  readonly siren: SirenVoice;
  readonly ambience: Ambience;
  readonly radio: Radio;

  private skidTimer = 0;
  private lastCarSpeed = 0;
  private impactCooldown = 0;
  private footstepTimer = 0;
  private chatterTimer = 3;
  onRadioToast: ((name: string) => void) | null = null;

  constructor(bus: EventBus, rng: Rng) {
    this.engine = new EngineVoice(this.mixer);
    this.sfx = new Sfx(this.mixer);
    this.siren = new SirenVoice(this.mixer);
    this.ambience = new Ambience(this.mixer, rng.derive('ambience'));
    this.radio = new Radio(this.mixer, rng.derive('radio'));
    this.radio.onStation = (name) => {
      this.onRadioToast?.(name);
      bus.emit('RADIO_STATION', { name });
    };

    // Event stingers (specs/07).
    bus.on('SHOT_FIRED', () => {
      playNoise(this.mixer, 0.12, { gain: 0.3, cutoff: 3200, decay: 0.1 });
      playTone(this.mixer, 120, 0.14, { gain: 0.22, slideTo: 60 });
      // Ricochet ping a beat later (specs/07).
      window.setTimeout(() => {
        playTone(this.mixer, 2400, 0.16, { gain: 0.07, type: 'triangle', slideTo: 1500 });
      }, 90);
    });
    bus.on('PLAYER_BUSTED', () => {
      // Arrest sting: two-tone door-slam thump.
      playNoise(this.mixer, 0.3, { gain: 0.22, cutoff: 700, decay: 0.28 });
    });
    bus.on('PED_HURT', () => playTone(this.mixer, 220, 0.18, { gain: 0.12, slideTo: 140 }));
    bus.on('CAR_DESTROYED', () => {
      playNoise(this.mixer, 0.5, { gain: 0.35, cutoff: 900, decay: 0.45 });
      playTone(this.mixer, 70, 0.6, { gain: 0.28, slideTo: 40 });
    });
    let lastStars = 0;
    bus.on('HEAT_CHANGED', (e) => {
      // Blip only when the heat RISES (specs/07: star-gained blip).
      if (e.stars > lastStars) {
        playTone(this.mixer, 660 + e.stars * 110, 0.14, { gain: 0.16, type: 'square' });
      }
      lastStars = e.stars;
    });
    bus.on('PLAYER_BUSTED', () => playArpeggio(this.mixer, 220, [0, -1, -3], { type: 'sawtooth', gain: 0.18 }));
    bus.on('PLAYER_WASTED', () => playArpeggio(this.mixer, 196, [0, -2, -5], { type: 'sawtooth', gain: 0.18 }));
    bus.on('MISSION_COMPLETED', () => playArpeggio(this.mixer, 392, [0, 4, 7, 12], { gain: 0.2 }));
    bus.on('MISSION_FAILED', () => playArpeggio(this.mixer, 233, [0, 1], { type: 'sawtooth', gain: 0.2, noteSeconds: 0.5 }));
    bus.on('MISSION_STEP_DONE', () => playTone(this.mixer, 880, 0.1, { gain: 0.12 }));
    bus.on('MONEY_CHANGED', (e) => {
      if (e.delta > 0) playTone(this.mixer, 1100, 0.09, { gain: 0.1 });
    });
  }

  attach(target: Window): void {
    this.mixer.attachAutoUnlock(target);
  }

  applySettings(settings: AudioSettings): void {
    this.mixer.setVolumes(settings.music, settings.sfx);
    this.radio.setMasterMusic(settings.music);
  }

  /** Menus, quit-to-title, tab-hidden: silence everything including MP3s. */
  setMuted(muted: boolean): void {
    this.mixer.setMuted(muted);
    this.radio.setMuted(muted);
  }

  /** Bridge-unlock fanfare (campaign hook). */
  fanfare(): void {
    playArpeggio(this.mixer, 523.25, [0, 4, 7, 12, 16], { gain: 0.2, spacing: 0.11 });
  }

  /** Crash impact scaled by closing speed (specs/07). Rate-limited. */
  impact(strength: number, pan = 0): void {
    if (this.impactCooldown > 0) return;
    this.impactCooldown = 0.35;
    const g = Math.min(0.5, 0.08 + strength * 0.03);
    playNoise(this.mixer, 0.28, { gain: g, cutoff: 1400, decay: 0.24, pan });
    playTone(this.mixer, 90, 0.22, { gain: g * 0.8, slideTo: 50, pan });
  }

  /** Footsteps while walking (specs/07), paced by distance covered. */
  footsteps(dt: number, moveIntensity: number): void {
    if (moveIntensity < 0.12) {
      this.footstepTimer = 0;
      return;
    }
    this.footstepTimer -= dt * (0.7 + moveIntensity * 1.6);
    if (this.footstepTimer > 0) return;
    this.footstepTimer = 0.42;
    playNoise(this.mixer, 0.08, { gain: 0.05 + moveIntensity * 0.03, cutoff: 900, decay: 0.07 });
  }

  /** Sparse ped chatter blips near idle pairs (specs/07). */
  chatter(dt: number, nearbyPeds: number, pan: number): void {
    this.chatterTimer -= dt;
    if (this.chatterTimer > 0 || nearbyPeds < 2) return;
    this.chatterTimer = 3 + Math.random() * 6;
    playTone(this.mixer, 300 + Math.random() * 260, 0.09, { gain: 0.035, type: 'triangle', pan });
  }

  /** Per-frame driving audio: engine, skid, radio, siren handled elsewhere. */
  update(
    dt: number,
    car: CarPhysics | null,
    throttle: boolean,
    district: DistrictId,
    hour: number,
    musicVolume: number,
  ): void {
    if (this.impactCooldown > 0) this.impactCooldown -= dt;
    this.engine.update(dt, car?.speed ?? 0, car?.spec.topSpeed ?? 30, throttle, car !== null);
    this.ambience.update(dt, district, hour);
    this.radio.setPlaying(car !== null);
    this.radio.update(dt, musicVolume);

    // Tire skid: lateral velocity component vs heading (specs/07).
    this.skidTimer -= dt;
    if (car) {
      const v = car.body.linvel();
      const yaw = car.headingYaw;
      const lateral = Math.abs(v.x * Math.cos(yaw) - v.z * Math.sin(yaw));
      if (lateral > config.audio.skidSlipThreshold && this.skidTimer <= 0) {
        this.skidTimer = 0.18;
        playNoise(this.mixer, 0.3, { gain: Math.min(0.22, lateral * 0.02), cutoff: 2600, decay: 0.26 });
      }
      // Hard deceleration reads as an impact.
      const decel = this.lastCarSpeed - Math.abs(car.speed);
      if (decel > 6) this.impact(decel);
      this.lastCarSpeed = Math.abs(car.speed);
    } else {
      this.lastCarSpeed = 0;
    }
  }

  /** Positional one-shot helper for world events. */
  atPoint(
    listenerX: number,
    listenerZ: number,
    listenerYaw: number,
    x: number,
    z: number,
    play: (gain: number, pan: number) => void,
  ): void {
    const { gain, pan } = positional(listenerX, listenerZ, listenerYaw, x, z, config.audio.sfxRange);
    if (gain > 0.02) play(gain, pan);
  }
}
