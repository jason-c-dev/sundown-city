import type { Mixer } from './mixer';

/**
 * Police siren (specs/07): two-tone LFO square with distance attenuation
 * and a doppler-ish pitch shift from radial velocity. One shared voice
 * follows the nearest active cruiser.
 */
export class SirenVoice {
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private lfoPhase = 0;

  constructor(private readonly mixer: Mixer) {
    mixer.whenStarted(() => this.start());
  }

  private start(): void {
    const ctx = this.mixer.ctx;
    const sfx = this.mixer.sfx;
    if (!ctx || !sfx) return;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(sfx);
    this.osc = ctx.createOscillator();
    this.osc.type = 'square';
    this.osc.frequency.value = 700;
    this.osc.connect(this.gain);
    this.osc.start();
  }

  /**
   * Drive per frame: active toggles audibility; distance and radial velocity
   * (m/s, + = approaching) shape volume and pitch.
   */
  update(dt: number, active: boolean, distance: number, radialVelocity: number): void {
    const ctx = this.mixer.ctx;
    if (!ctx || !this.osc || !this.gain) return;
    const now = ctx.currentTime;
    if (!active) {
      this.gain.gain.setTargetAtTime(0, now, 0.15);
      return;
    }
    // Two-tone wail.
    this.lfoPhase += dt * 0.9;
    const tone = Math.sin(this.lfoPhase * Math.PI * 2) > 0 ? 660 : 880;
    // Doppler: ~ +-6% per 20 m/s radial speed.
    const doppler = 1 + Math.max(-0.12, Math.min(0.12, radialVelocity / 330));
    this.osc.frequency.setTargetAtTime(tone * doppler, now, 0.03);
    const vol = Math.max(0, 0.16 * (1 - distance / 220));
    this.gain.gain.setTargetAtTime(vol, now, 0.08);
  }
}
