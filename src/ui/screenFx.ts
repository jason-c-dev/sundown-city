/**
 * Screen effects (specs/07, the M5 subset): grayscale wipe with big text for
 * BUSTED/WASTED, a curtain fade for the spray shop, respawn fades. DOM +
 * CSS filters on the canvas — cheap and crisp.
 */
export class ScreenFx {
  private readonly overlay: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private readonly vignette: HTMLDivElement;
  private readonly boot: HTMLDivElement;
  private readonly bootBar: HTMLDivElement;
  private busy = false;
  private damagePulse = 0;
  private heartbeat = 0;

  constructor(
    parent: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.overlay = document.createElement('div');
    this.overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'background:#000',
      'opacity:0',
      'transition:opacity 0.5s ease',
      'pointer-events:none',
      'z-index:1500',
      'display:flex',
      'align-items:center',
      'justify-content:center',
    ].join(';');
    this.text = document.createElement('div');
    this.text.style.cssText = [
      'color:#ffd9a0',
      'font:700 64px/1.1 system-ui,sans-serif',
      'letter-spacing:0.18em',
      'text-transform:uppercase',
      'opacity:0',
      'transition:opacity 0.4s ease',
    ].join(';');
    this.overlay.appendChild(this.text);
    parent.appendChild(this.overlay);

    // Damage / low-HP vignette (specs/07): a radial edge glow, no shader.
    this.vignette = document.createElement('div');
    this.vignette.style.cssText = [
      'position:fixed',
      'inset:0',
      'pointer-events:none',
      'opacity:0',
      'z-index:1400',
      'background:radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(150,20,20,0.85) 100%)',
    ].join(';');
    parent.appendChild(this.vignette);

    // Boot screen with chunk-streaming progress. Decorative only: while
    // fading it sits above the menu (1700 > 1600) and must never swallow a
    // click aimed at New Game.
    this.boot = document.createElement('div');
    this.boot.style.cssText = [
      'position:fixed',
      'inset:0',
      'pointer-events:none',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:22px',
      'background:linear-gradient(180deg,#2a1a33 0%,#6e3a56 60%,#ff9b54 100%)',
      'color:#ffd9a0',
      'font:600 40px/1 system-ui,sans-serif',
      'letter-spacing:0.24em',
      'text-transform:uppercase',
      'transition:opacity 0.6s ease',
      'z-index:1700',
    ].join(';');
    const bootTitle = document.createElement('div');
    bootTitle.textContent = 'Sundown City';
    const barOuter = document.createElement('div');
    barOuter.style.cssText =
      'width:280px;height:6px;border-radius:3px;background:rgba(12,12,16,0.5);overflow:hidden';
    this.bootBar = document.createElement('div');
    this.bootBar.style.cssText = 'height:100%;width:0%;background:#ff8c42;transition:width 0.2s ease';
    barOuter.appendChild(this.bootBar);
    this.boot.append(bootTitle, barOuter);
    parent.appendChild(this.boot);
  }

  /** Boot progress in [0,1]; call hideBoot() when the world is ready. */
  setBootProgress(fraction: number): void {
    this.bootBar.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
  }

  hideBoot(): void {
    if (this.boot.style.display === 'none') return;
    this.boot.style.opacity = '0';
    window.setTimeout(() => {
      this.boot.style.display = 'none';
    }, 650);
  }

  /** Flash the damage vignette (specs/07). */
  pulseDamage(): void {
    this.damagePulse = 0.55;
  }

  /** Per-frame vignette drive: pulse decay plus a low-HP heartbeat. */
  updateVignette(dt: number, hpFraction: number): void {
    if (this.damagePulse > 0) this.damagePulse = Math.max(0, this.damagePulse - dt * 1.6);
    let intensity = this.damagePulse;
    if (hpFraction < 0.3) {
      this.heartbeat += dt * (2.4 + (0.3 - hpFraction) * 6);
      const beat = Math.max(0, Math.sin(this.heartbeat));
      intensity = Math.max(intensity, 0.18 + beat * 0.3 * (1 - hpFraction / 0.3));
    }
    this.vignette.style.opacity = intensity.toFixed(3);
  }

  get active(): boolean {
    return this.busy;
  }

  /**
   * Grayscale wipe: desaturate, fade to black with big text, run `midpoint`
   * (teleport/reset) while hidden, fade back. Timings per specs/07 feel.
   */
  wipe(label: string, midpoint: () => void, done?: () => void): void {
    if (this.busy) return;
    this.busy = true;
    this.canvas.style.transition = 'filter 0.6s ease';
    this.canvas.style.filter = 'grayscale(1)';
    this.text.textContent = label;
    this.overlay.style.opacity = '0.85';
    this.text.style.opacity = '1';
    window.setTimeout(() => {
      midpoint();
      this.overlay.style.opacity = '1';
      window.setTimeout(() => {
        this.canvas.style.filter = '';
        this.text.style.opacity = '0';
        this.overlay.style.opacity = '0';
        this.busy = false;
        done?.();
      }, 900);
    }, 1300);
  }

  /** Spray-shop curtain: quick fade out/in around a recolor. */
  curtain(seconds: number, midpoint: () => void, done?: () => void): void {
    if (this.busy) return;
    this.busy = true;
    this.text.textContent = '';
    this.overlay.style.opacity = '1';
    window.setTimeout(() => {
      midpoint();
      window.setTimeout(() => {
        this.overlay.style.opacity = '0';
        this.busy = false;
        done?.();
      }, (seconds * 1000) / 2);
    }, (seconds * 1000) / 2);
  }
}
