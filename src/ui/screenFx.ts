/**
 * Screen effects (specs/07, the M5 subset): grayscale wipe with big text for
 * BUSTED/WASTED, a curtain fade for the spray shop, respawn fades. DOM +
 * CSS filters on the canvas — cheap and crisp.
 */
export class ScreenFx {
  private readonly overlay: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private busy = false;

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
