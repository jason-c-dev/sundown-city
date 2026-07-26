/**
 * Contextual interaction prompt (specs/05): one line of "E — Enter car" style
 * text near the bottom center. DOM, cheap, hidden when empty.
 */
export class Prompt {
  private readonly el: HTMLDivElement;
  private current = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:18%',
      'transform:translateX(-50%)',
      'padding:6px 14px',
      'background:rgba(12,12,16,0.72)',
      'color:#ffd9a0',
      'font:14px/1.4 system-ui,sans-serif',
      'letter-spacing:0.04em',
      'border-radius:8px',
      'pointer-events:none',
      'z-index:900',
      'display:none',
    ].join(';');
    parent.appendChild(this.el);
  }

  show(text: string): void {
    if (text === this.current) return;
    this.current = text;
    this.el.textContent = text;
    this.el.style.display = 'block';
  }

  hide(): void {
    if (this.current === '') return;
    this.current = '';
    this.el.style.display = 'none';
  }
}
