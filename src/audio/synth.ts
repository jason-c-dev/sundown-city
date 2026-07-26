import type { Mixer } from './mixer';

/**
 * Shared synthesis helpers (specs/07): every sound in Sundown City is
 * generated at runtime — there are no audio files anywhere in the repo.
 */

/** Cached noise buffers keyed by seconds (brown noise reads warmer). */
const noiseCache = new Map<string, AudioBuffer>();

export function noiseBuffer(ctx: AudioContext, seconds: number, brown = false): AudioBuffer {
  const key = `${seconds}|${brown}`;
  const hit = noiseCache.get(key);
  if (hit) return hit;
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = Math.max(-1, Math.min(1, last + white * 0.08));
      data[i] = last * 0.7;
    } else {
      data[i] = white;
    }
  }
  noiseCache.set(key, buf);
  return buf;
}

export interface OneShotOptions {
  /** Peak gain. */
  gain?: number;
  /** Attack/decay in seconds. */
  attack?: number;
  decay?: number;
  /** Stereo pan in [-1, 1]. */
  pan?: number;
  /** Lowpass cutoff; omit for none. */
  cutoff?: number;
}

/** Noise burst: gunshots, crashes, skids, clanks. */
export function playNoise(mixer: Mixer, seconds: number, opts: OneShotOptions = {}): void {
  const ctx = mixer.ctx;
  const bus = mixer.sfx;
  if (!ctx || !bus) return;
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, Math.max(0.05, seconds));
  const gain = ctx.createGain();
  const attack = opts.attack ?? 0.005;
  const decay = opts.decay ?? seconds;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(opts.gain ?? 0.25, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);
  let node: AudioNode = gain;
  if (opts.cutoff !== undefined) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = opts.cutoff;
    gain.connect(filter);
    node = filter;
  }
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan ?? 0));
  node.connect(panner);
  panner.connect(bus);
  src.connect(gain);
  src.start(now);
  src.stop(now + attack + decay + 0.05);
}

export interface ToneOptions extends OneShotOptions {
  type?: OscillatorType;
  /** Frequency slide target; omit to hold. */
  slideTo?: number;
}

/** Single tone: thumps, pings, stinger notes. */
export function playTone(mixer: Mixer, freq: number, seconds: number, opts: ToneOptions = {}): void {
  const ctx = mixer.ctx;
  const bus = mixer.sfx;
  if (!ctx || !bus) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, now);
  if (opts.slideTo !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), now + seconds);
  }
  const gain = ctx.createGain();
  const attack = opts.attack ?? 0.006;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(opts.gain ?? 0.2, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan ?? 0));
  osc.connect(gain);
  gain.connect(panner);
  panner.connect(bus);
  osc.start(now);
  osc.stop(now + seconds + 0.05);
}

/** Musical arpeggio for stingers (semitone offsets from a root). */
export function playArpeggio(
  mixer: Mixer,
  rootHz: number,
  semitones: readonly number[],
  opts: { noteSeconds?: number; gain?: number; type?: OscillatorType; spacing?: number } = {},
): void {
  const ctx = mixer.ctx;
  const bus = mixer.sfx;
  if (!ctx || !bus) return;
  const noteSeconds = opts.noteSeconds ?? 0.22;
  const spacing = opts.spacing ?? 0.09;
  semitones.forEach((semi, i) => {
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'triangle';
    osc.frequency.value = rootHz * Math.pow(2, semi / 12);
    const gain = ctx.createGain();
    const start = ctx.currentTime + i * spacing;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(opts.gain ?? 0.16, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + noteSeconds);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(start);
    osc.stop(start + noteSeconds + 0.05);
  });
}

/** Stereo pan + attenuation for a world position relative to the listener. */
export function positional(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  x: number,
  z: number,
  maxDistance: number,
): { gain: number; pan: number } {
  const dx = x - listenerX;
  const dz = z - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (dist > maxDistance) return { gain: 0, pan: 0 };
  const gain = 1 - dist / maxDistance;
  // Right vector of the listener heading.
  const rx = Math.cos(listenerYaw);
  const rz = -Math.sin(listenerYaw);
  const pan = dist < 0.01 ? 0 : (dx * rx + dz * rz) / dist;
  return { gain, pan };
}
