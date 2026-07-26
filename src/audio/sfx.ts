import { config } from '../config';
import type { Mixer } from './mixer';

/**
 * One-shot and held SFX (grows through M4-M7). M2: the horn — a detuned
 * square-wave chord held while F is down.
 */
export class Sfx {
  private hornOscs: OscillatorNode[] = [];
  private hornGain: GainNode | null = null;

  constructor(private readonly mixer: Mixer) {}

  /** Short ambient honk (traffic blocked, specs/03). */
  playHornBurst(pitchMul: number): void {
    const ctx = this.mixer.ctx;
    const sfx = this.mixer.sfx;
    if (!ctx || !sfx) return;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(sfx);
    const now = ctx.currentTime;
    gain.gain.setTargetAtTime(config.audio.hornVolume * 0.7, now, 0.01);
    gain.gain.setTargetAtTime(0, now + 0.35, 0.05);
    for (const ratio of config.audio.hornChordRatios) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = config.audio.hornBaseHz * ratio * pitchMul;
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + 0.8);
    }
  }

  setHorn(on: boolean, pitchMul: number): void {
    const ctx = this.mixer.ctx;
    const sfx = this.mixer.sfx;
    if (!ctx || !sfx) return;

    if (on && this.hornOscs.length === 0) {
      this.hornGain = ctx.createGain();
      this.hornGain.gain.value = 0;
      this.hornGain.connect(sfx);
      for (const ratio of config.audio.hornChordRatios) {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.value = config.audio.hornBaseHz * ratio * pitchMul;
        osc.connect(this.hornGain);
        osc.start();
        this.hornOscs.push(osc);
      }
      this.hornGain.gain.setTargetAtTime(config.audio.hornVolume, ctx.currentTime, 0.01);
    } else if (!on && this.hornOscs.length > 0 && this.hornGain) {
      const gain = this.hornGain;
      const oscs = this.hornOscs;
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      const stopAt = ctx.currentTime + 0.15;
      for (const osc of oscs) osc.stop(stopAt);
      this.hornOscs = [];
      this.hornGain = null;
    }
  }
}
