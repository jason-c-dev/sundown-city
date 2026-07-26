/**
 * Contextual interaction prompt (specs/05): one line of "E — Enter car" style
 * text near the bottom center. DOM, cheap, hidden when empty.
 */
export class Prompt {
  private readonly el: HTMLDivElement;
  private current = '';
  private claimed = false;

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

  /** Call at the top of each fixed step: releases the priority claim. */
  beginStep(): void {
    this.claimed = false;
  }

  show(text: string): void {
    // First show() in a step wins — later show()s AND hide()s can't stomp
    // it (the spray shop outranks the car-exit prompt on the same key, and
    // call order encodes priority).
    if (this.claimed) return;
    this.claimed = true;
    if (text === this.current) return;
    this.current = text;
    this.el.textContent = text;
    this.el.style.display = 'block';
  }

  hide(): void {
    if (this.claimed) return;
    if (this.current === '') return;
    this.current = '';
    this.el.style.display = 'none';
  }
}
