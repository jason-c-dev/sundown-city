import { config } from '../config';
import type { Mixer } from './mixer';

/**
 * Synthesized engine voice (specs/07): two detuned saws + filtered noise
 * through a lowpass. Pitch and filter track an RPM proxy with a fake 4-gear
 * sawtooth so revs rise and drop through the speed range. Idle wobble at rest.
 */
export class EngineVoice {
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private noise: AudioBufferSourceNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private gain: GainNode | null = null;
  private wobblePhase = 0;

  constructor(private readonly mixer: Mixer) {
    mixer.whenStarted(() => this.start());
  }

  private start(): void {
    const ctx = this.mixer.ctx;
    const sfx = this.mixer.sfx;
    if (!ctx || !sfx) return;

    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 400;
    this.filter.Q.value = 1.2;
    this.filter.connect(this.gain);
    this.gain.connect(sfx);

    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'sawtooth';
    this.oscB.detune.value = 12;
    this.oscA.connect(this.filter);
    this.oscB.connect(this.filter);
    this.oscA.start();
    this.oscB.start();

    // Looped noise bed for combustion texture.
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // Brown-ish noise: integrate white, clamp drift.
      last = Math.max(-1, Math.min(1, last + (Math.random() * 2 - 1) * 0.12));
      data[i] = last * 0.5;
    }
    this.noise = ctx.createBufferSource();
    this.noise.buffer = buf;
    this.noise.loop = true;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.35;
    this.noise.connect(noiseGain);
    noiseGain.connect(this.filter);
    this.noise.start();
  }

  /**
   * Drive the voice from vehicle state. Call every frame while a car exists;
   * pass driving=false to duck to silence.
   */
  update(dt: number, speed: number, topSpeed: number, throttle: boolean, driving: boolean): void {
    const ctx = this.mixer.ctx;
    if (!ctx || !this.oscA || !this.oscB || !this.filter || !this.gain) return;
    const a = config.audio;

    const s = Math.min(Math.abs(speed) / topSpeed, 0.999);
    const gear = Math.floor(s * a.gearCount);
    const inGear = s * a.gearCount - gear;
    // Revs climb within each gear and drop on the shift.
    let rpm = a.idleRpm + inGear * (1 - a.idleRpm);
    if (!driving) rpm = a.idleRpm;

    // Idle wobble so a parked car sounds alive.
    this.wobblePhase += dt * 5.1;
    const wobble = rpm < a.idleRpm + 0.05 ? Math.sin(this.wobblePhase) * 2.2 : 0;

    const freq = a.baseFreqHz * (1 + rpm * a.rpmFreqSpan) + wobble;
    const now = ctx.currentTime;
    this.oscA.frequency.setTargetAtTime(freq, now, 0.03);
    this.oscB.frequency.setTargetAtTime(freq * 1.5, now, 0.03);
    this.filter.frequency.setTargetAtTime(300 + rpm * 1400 + (throttle ? 250 : 0), now, 0.05);

    const vol = driving ? a.engineVolume * (0.45 + rpm * 0.55) : 0;
    this.gain.gain.setTargetAtTime(vol, now, 0.08);
  }
}
