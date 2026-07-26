import { config } from '../config';
import { noiseBuffer, playNoise, playTone } from './synth';
import type { Mixer } from './mixer';
import type { Rng } from '../core/rng';
import type { DistrictId } from '../world/gen/islands';

/**
 * District ambience (specs/07): a filtered brown-noise bed whose colour
 * follows the district, plus sparse random events — distant horns downtown,
 * gulls at the beach, clanks in the port. All synthesized.
 */
interface DistrictTone {
  cutoff: number;
  gain: number;
  event: 'horn' | 'gull' | 'clank' | 'none';
  eventEvery: [number, number];
}

const TONES: Record<DistrictId, DistrictTone> = {
  downtown: { cutoff: 620, gain: 0.05, event: 'horn', eventEvery: [4, 11] },
  oldtown: { cutoff: 520, gain: 0.04, event: 'horn', eventEvery: [7, 16] },
  suburbs: { cutoff: 380, gain: 0.028, event: 'none', eventEvery: [10, 20] },
  beach: { cutoff: 900, gain: 0.05, event: 'gull', eventEvery: [3, 9] },
  industrial: { cutoff: 460, gain: 0.045, event: 'clank', eventEvery: [4, 12] },
  port: { cutoff: 430, gain: 0.05, event: 'clank', eventEvery: [3, 10] },
};

export class Ambience {
  private source: AudioBufferSourceNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private gain: GainNode | null = null;
  private eventTimer = 4;
  private current: DistrictId = 'downtown';

  constructor(
    private readonly mixer: Mixer,
    private readonly rng: Rng,
  ) {
    mixer.whenStarted(() => this.start());
  }

  private start(): void {
    const ctx = this.mixer.ctx;
    const bus = this.mixer.sfx;
    if (!ctx || !bus) return;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(bus);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 500;
    this.filter.connect(this.gain);
    this.source = ctx.createBufferSource();
    this.source.buffer = noiseBuffer(ctx, 4, true);
    this.source.loop = true;
    this.source.connect(this.filter);
    this.source.start();
  }

  update(dt: number, district: DistrictId, hour: number): void {
    const ctx = this.mixer.ctx;
    if (!ctx || !this.gain || !this.filter) return;
    this.current = district;
    const tone = TONES[district];
    const night = hour >= config.dayNight.lightsOnHour || hour < config.dayNight.lightsOffHour;
    const nightMul = night ? 0.65 : 1;
    const now = ctx.currentTime;
    this.gain.gain.setTargetAtTime(tone.gain * nightMul, now, 0.6);
    this.filter.frequency.setTargetAtTime(tone.cutoff, now, 0.6);

    this.eventTimer -= dt;
    if (this.eventTimer > 0) return;
    this.eventTimer = this.rng.range(tone.eventEvery[0], tone.eventEvery[1]) * (night ? 1.6 : 1);
    this.fireEvent(tone.event);
  }

  private fireEvent(kind: DistrictTone['event']): void {
    const pan = this.rng.range(-0.8, 0.8);
    switch (kind) {
      case 'horn':
        playTone(this.mixer, this.rng.range(300, 420), 0.5, { gain: 0.05, pan, type: 'square' });
        break;
      case 'gull':
        playTone(this.mixer, this.rng.range(900, 1500), 0.22, {
          gain: 0.045,
          pan,
          type: 'sawtooth',
          slideTo: this.rng.range(600, 900),
        });
        break;
      case 'clank':
        playNoise(this.mixer, 0.22, { gain: 0.07, pan, cutoff: 1600, decay: 0.2 });
        playTone(this.mixer, this.rng.range(90, 160), 0.3, { gain: 0.05, pan });
        break;
      case 'none':
        break;
    }
  }

  get district(): DistrictId {
    return this.current;
  }
}
