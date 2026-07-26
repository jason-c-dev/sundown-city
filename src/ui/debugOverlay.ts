import { config } from '../config';

/** Everything the F3 overlay shows (CLAUDE.md: must always work). */
export interface DebugStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  peds: number;
  traffic: number;
  police: number;
  bodies: number;
  chunk: string;
  chunkQueue: number;
  heat: number;
  mission: string;
  hour: number;
}

export function makeEmptyStats(): DebugStats {
  return {
    fps: 0,
    frameMs: 0,
    drawCalls: 0,
    triangles: 0,
    peds: 0,
    traffic: 0,
    police: 0,
    bodies: 0,
    chunk: '-',
    chunkQueue: 0,
    heat: 0,
    mission: '-',
    hour: 17.5,
  };
}

/** F3 debug overlay. Plain DOM, throttled writes, invisible cost when hidden. */
export class DebugOverlay {
  private readonly el: HTMLDivElement;
  private visible = false;
  private sinceUpdateMs = Infinity;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'debug-overlay';
    this.el.style.cssText = [
      'position:fixed',
      'top:8px',
      'left:8px',
      'padding:8px 10px',
      'background:rgba(12,12,16,0.72)',
      'color:#ffd9a0',
      'font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace',
      'white-space:pre',
      'border-radius:8px',
      'pointer-events:none',
      'z-index:1000',
      'display:none',
    ].join(';');
    parent.appendChild(this.el);
  }

  toggle(): void {
    this.visible = !this.visible;
    this.el.style.display = this.visible ? 'block' : 'none';
    this.sinceUpdateMs = Infinity; // repaint immediately on show
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Call every frame; DOM writes happen at overlayUpdateHz. */
  update(stats: DebugStats, frameDeltaMs: number): void {
    if (!this.visible) return;
    this.sinceUpdateMs += frameDeltaMs;
    if (this.sinceUpdateMs < 1000 / config.debug.overlayUpdateHz) return;
    this.sinceUpdateMs = 0;

    const h = Math.floor(stats.hour);
    const m = Math.floor((stats.hour - h) * 60);
    this.el.textContent =
      `fps ${stats.fps.toFixed(0)}  frame ${stats.frameMs.toFixed(1)} ms\n` +
      `draw ${stats.drawCalls}  tris ${formatCount(stats.triangles)}\n` +
      `peds ${stats.peds}  traffic ${stats.traffic}  police ${stats.police}\n` +
      `bodies ${stats.bodies}  chunk ${stats.chunk}  queue ${stats.chunkQueue}\n` +
      `heat ${stats.heat}  mission ${stats.mission}\n` +
      `time ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
