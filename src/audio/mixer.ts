/**
 * Web Audio graph root (specs/07): master -> music + sfx buses. Everything
 * is synthesized — zero audio files. The context can only start after a user
 * gesture (autoplay policy), so construction is lazy and every consumer must
 * tolerate a null context (headless smoke never unlocks audio).
 */
export class Mixer {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  sfx: GainNode | null = null;
  music: GainNode | null = null;
  private readonly onStarted: (() => void)[] = [];

  /** Register work to run once the context exists (e.g. starting voices). */
  whenStarted(fn: () => void): void {
    if (this.ctx) fn();
    else this.onStarted.push(fn);
  }

  /** Try to create/resume the context. Safe to call on every user gesture. */
  unlock(): void {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.8;
        this.master.connect(this.ctx.destination);
        this.sfx = this.ctx.createGain();
        this.sfx.connect(this.master);
        this.music = this.ctx.createGain();
        this.music.connect(this.master);
        for (const fn of this.onStarted) fn();
        this.onStarted.length = 0;
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // No audio available — the game must run silent, never crash.
      this.ctx = null;
    }
  }

  /** Wire unlock to the first user gestures. */
  attachAutoUnlock(target: Window): void {
    const handler = (): void => this.unlock();
    target.addEventListener('keydown', handler, { passive: true });
    target.addEventListener('mousedown', handler, { passive: true });
  }

  setVolumes(musicVol: number, sfxVol: number): void {
    if (this.music) this.music.gain.value = musicVol;
    if (this.sfx) this.sfx.gain.value = sfxVol;
  }

  /** Hard-mute for tab-hidden and fatal stops; unlock() resumes later. */
  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }
}
