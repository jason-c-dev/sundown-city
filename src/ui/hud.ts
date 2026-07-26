/**
 * Gameplay HUD (specs/07, the M6 subset): objective line, timer, stars,
 * money, health, subtitles, and toasts. DOM overlay, updated only on change.
 */
const PANEL = 'background:rgba(12,12,16,0.72);border-radius:8px;padding:6px 12px';
const ACCENT = '#FF8C42';

export class Hud {
  private readonly objective: HTMLDivElement;
  private readonly timer: HTMLDivElement;
  private readonly stats: HTMLDivElement;
  private readonly subtitle: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private readonly letterboxTop: HTMLDivElement;
  private readonly letterboxBottom: HTMLDivElement;
  private toastTimer = 0;
  private lastObjective = '';
  private lastStats = '';
  private lastSubtitle = '';

  constructor(parent: HTMLElement) {
    this.objective = div(parent, `position:fixed;top:14px;left:14px;max-width:340px;${PANEL};color:#fff;font:14px/1.45 system-ui,sans-serif;letter-spacing:0.02em;display:none;z-index:900`);
    this.timer = div(parent, `position:fixed;top:14px;left:50%;transform:translateX(-50%);${PANEL};color:${ACCENT};font:700 20px/1 ui-monospace,monospace;display:none;z-index:900`);
    this.stats = div(parent, `position:fixed;top:14px;right:14px;${PANEL};color:#fff;font:14px/1.5 system-ui,sans-serif;text-align:right;white-space:pre;z-index:900`);
    this.subtitle = div(parent, `position:fixed;bottom:12%;left:50%;transform:translateX(-50%);max-width:70%;${PANEL};color:#fff;font:16px/1.5 system-ui,sans-serif;text-align:center;display:none;z-index:1200`);
    this.toast = div(parent, `position:fixed;top:22%;left:50%;transform:translateX(-50%);${PANEL};color:${ACCENT};font:600 18px/1.4 system-ui,sans-serif;letter-spacing:0.06em;display:none;z-index:1200`);
    this.letterboxTop = div(parent, 'position:fixed;top:0;left:0;right:0;height:0;background:#000;transition:height 0.4s ease;z-index:1100;pointer-events:none');
    this.letterboxBottom = div(parent, 'position:fixed;bottom:0;left:0;right:0;height:0;background:#000;transition:height 0.4s ease;z-index:1100;pointer-events:none');
  }

  setObjective(text: string): void {
    if (text === this.lastObjective) return;
    this.lastObjective = text;
    this.objective.textContent = text;
    this.objective.style.display = text ? 'block' : 'none';
  }

  setTimer(seconds: number | null): void {
    if (seconds === null) {
      this.timer.style.display = 'none';
      return;
    }
    this.timer.style.display = 'block';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    this.timer.textContent = `${m}:${String(s).padStart(2, '0')}`;
  }

  setStats(stars: number, money: number, hp: number, ammo: number | null): void {
    const line = `${'★'.repeat(stars)}${'☆'.repeat(Math.max(0, 5 - stars))}\n$${money}\nHP ${Math.round(hp)}${ammo !== null ? `\nAMMO ${ammo}` : ''}`;
    if (line === this.lastStats) return;
    this.lastStats = line;
    this.stats.textContent = line;
  }

  setSubtitle(speaker: string, line: string): void {
    const text = `${speaker}: ${line}`;
    if (text === this.lastSubtitle) return;
    this.lastSubtitle = text;
    this.subtitle.innerHTML = `<span style="color:${ACCENT}">${escapeHtml(speaker)}</span> — ${escapeHtml(line)}`;
    this.subtitle.style.display = 'block';
  }

  clearSubtitle(): void {
    if (this.lastSubtitle === '') return;
    this.lastSubtitle = '';
    this.subtitle.style.display = 'none';
  }

  showToast(text: string, seconds = 3.2): void {
    this.toast.textContent = text;
    this.toast.style.display = 'block';
    this.toastTimer = seconds;
  }

  setLetterbox(on: boolean): void {
    const h = on ? '11%' : '0';
    this.letterboxTop.style.height = h;
    this.letterboxBottom.style.height = h;
  }

  update(dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.style.display = 'none';
    }
  }
}

function div(parent: HTMLElement, css: string): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText = css;
  parent.appendChild(el);
  return el;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;',
  );
}
