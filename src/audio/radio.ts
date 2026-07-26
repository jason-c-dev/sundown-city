import { config } from '../config';
import type { Mixer } from './mixer';
import type { Rng } from '../core/rng';

/**
 * Radio (specs/07): stations are folders the player drops into
 * public/radio/<Station>/*.mp3 — scanned at build time via import.meta.glob,
 * so the repo ships zero music. SunFM is a generated synthwave fallback so
 * the dial is never empty. Original composition only.
 */
const MP3_GLOB = import.meta.glob('/public/radio/**/*.mp3', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export interface Station {
  name: string;
  /** Empty for the generated fallback. */
  tracks: string[];
}

function scanStations(): Station[] {
  const byFolder = new Map<string, string[]>();
  for (const [path, url] of Object.entries(MP3_GLOB)) {
    const match = /\/public\/radio\/([^/]+)\//.exec(path);
    if (!match) continue;
    const name = match[1]!;
    const list = byFolder.get(name) ?? [];
    list.push(url);
    byFolder.set(name, list);
  }
  return [...byFolder.entries()].map(([name, tracks]) => ({ name, tracks }));
}

/** 8-bar synthwave loop at 96 bpm, seeded so each boot varies a little. */
class SunFm {
  private timer = 0;
  private step = 0;
  private readonly bassRoots: number[];
  private readonly padChords: number[][];

  constructor(
    private readonly mixer: Mixer,
    rng: Rng,
  ) {
    const roots = [55, 65.41, 49, 73.42]; // A1, C2, G1, D2
    this.bassRoots = Array.from({ length: 8 }, () => rng.pick(roots));
    this.padChords = this.bassRoots.map((root) => [root * 4, root * 4 * 1.5, root * 8]);
  }

  reset(): void {
    this.timer = 0;
    this.step = 0;
  }

  /** Advance the sequencer; gain 0 silences without stopping the clock. */
  update(dt: number, gain: number): void {
    const ctx = this.mixer.ctx;
    const bus = this.mixer.music;
    if (!ctx || !bus) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    const beat = 60 / config.audio.radioBpm / 2; // eighth notes
    this.timer = beat;
    const bar = Math.floor(this.step / 8) % 8;
    const inBar = this.step % 8;
    this.step++;
    if (gain <= 0.001) return;

    const now = ctx.currentTime;
    // Bass on every other eighth.
    if (inBar % 2 === 0) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = this.bassRoots[bar]!;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(0.22 * gain, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + beat * 0.9);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(now);
      osc.stop(now + beat);
    }
    // Pad chord on the downbeat.
    if (inBar === 0) {
      for (const freq of this.padChords[bar]!) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(0.05 * gain, now + 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, now + beat * 7);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + beat * 8);
      }
    }
    // Hat: short filtered noise on offbeats.
    if (inBar % 2 === 1) {
      const src = ctx.createBufferSource();
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = 0.05 * gain;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6000;
      src.connect(hp);
      hp.connect(g);
      g.connect(bus);
      src.start(now);
    }
  }
}

export class Radio {
  readonly stations: Station[];
  private index = 0;
  private audio: HTMLAudioElement | null = null;
  private readonly sunfm: SunFm;
  private readonly resumeAt = new Map<string, number>();
  private trackOrder: number[] = [];
  private trackPos = 0;
  private playing = false;

  onStation: ((name: string) => void) | null = null;

  constructor(mixer: Mixer, private readonly rng: Rng) {
    this.stations = [{ name: 'SunFM', tracks: [] }, ...scanStations()];
    this.sunfm = new SunFm(mixer, rng.derive('sunfm'));
  }

  get currentName(): string {
    return this.stations[this.index]!.name;
  }

  /** R cycles stations while driving (specs/07). */
  cycle(): void {
    this.stopTrack();
    this.index = (this.index + 1) % this.stations.length;
    this.sunfm.reset();
    this.startCurrent();
    this.onStation?.(this.currentName);
  }

  setPlaying(on: boolean): void {
    if (this.playing === on) return;
    this.playing = on;
    if (on) this.startCurrent();
    else this.stopTrack();
  }

  private startCurrent(): void {
    const station = this.stations[this.index]!;
    if (!this.playing || station.tracks.length === 0) return;
    if (this.trackOrder.length !== station.tracks.length) {
      this.trackOrder = station.tracks.map((_, i) => i);
      // Deterministic shuffle per station.
      for (let i = this.trackOrder.length - 1; i > 0; i--) {
        const j = this.rng.int(0, i);
        const tmp = this.trackOrder[i]!;
        this.trackOrder[i] = this.trackOrder[j]!;
        this.trackOrder[j] = tmp;
      }
      this.trackPos = 0;
    }
    const url = station.tracks[this.trackOrder[this.trackPos]!]!;
    const audio = new Audio(url);
    audio.currentTime = this.resumeAt.get(station.name) ?? 0;
    audio.volume = 0.5;
    audio.addEventListener('ended', () => {
      this.trackPos = (this.trackPos + 1) % this.trackOrder.length;
      this.resumeAt.set(station.name, 0);
      this.startCurrent();
    });
    void audio.play().catch(() => {});
    this.audio = audio;
  }

  private stopTrack(): void {
    if (!this.audio) return;
    const station = this.stations[this.index]!;
    this.resumeAt.set(station.name, this.audio.currentTime);
    this.audio.pause();
    this.audio = null;
  }

  private masterMusic = 0.7;
  private muted = false;

  setMasterMusic(volume: number): void {
    this.masterMusic = volume;
    if (this.audio) this.audio.volume = this.elementVolume();
  }

  /** MP3 elements live outside the Web Audio graph; mute them explicitly. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.audio) {
      this.audio.volume = this.elementVolume();
      if (muted) this.audio.pause();
      else void this.audio.play().catch(() => {});
    }
  }

  private elementVolume(): number {
    return this.muted ? 0 : Math.max(0, Math.min(1, this.masterMusic));
  }

  update(dt: number, _musicVolume: number): void {
    const station = this.stations[this.index]!;
    if (this.audio) this.audio.volume = this.elementVolume();
    // SunFM routes through the music bus, which already applies the
    // settings volume — do not scale twice.
    const gain = station.tracks.length === 0 && this.playing && !this.muted ? 1 : 0;
    this.sunfm.update(dt, gain);
  }
}
