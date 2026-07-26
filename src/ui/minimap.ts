import { config } from '../config';
import { getIslands, islandOutline } from '../world/gen/islands';
import type { RoadNetwork } from '../world/gen/roads';

/**
 * Minimap (specs/02): roads + coastlines rendered once into an offscreen
 * canvas from the network; the HUD widget crops around the player, rotates
 * with heading, and draws the player arrow. DOM canvas, crisp at any size.
 */
const MAP_SCALE = 0.5; // offscreen px per meter

export class Minimap {
  private readonly world: HTMLCanvasElement;
  private readonly hud: HTMLCanvasElement;
  private readonly hudCtx: CanvasRenderingContext2D;
  private readonly sizePx = 190;
  /** HUD meters visible across the widget. */
  private readonly viewRadius = 130;

  constructor(parent: HTMLElement, network: RoadNetwork) {
    this.world = document.createElement('canvas');
    this.world.width = config.world.seaHalfW * 2 * MAP_SCALE;
    this.world.height = config.world.seaHalfD * 2 * MAP_SCALE;
    this.renderWorld(network);

    this.hud = document.createElement('canvas');
    this.hud.width = this.sizePx * 2;
    this.hud.height = this.sizePx * 2;
    this.hud.style.cssText = [
      'position:fixed',
      'left:16px',
      'bottom:16px',
      `width:${this.sizePx}px`,
      `height:${this.sizePx}px`,
      'border-radius:50%',
      'border:3px solid rgba(12,12,16,0.72)',
      'pointer-events:none',
      'z-index:800',
    ].join(';');
    parent.appendChild(this.hud);
    this.hudCtx = this.hud.getContext('2d')!;
  }

  /** Reused scratch — update() runs per frame, allocation-free. */
  private readonly _px: [number, number] = [0, 0];

  private toPx(x: number, z: number): [number, number] {
    this._px[0] = (x + config.world.seaHalfW) * MAP_SCALE;
    this._px[1] = (z + config.world.seaHalfD) * MAP_SCALE;
    return this._px;
  }

  private renderWorld(network: RoadNetwork): void {
    const ctx = this.world.getContext('2d')!;
    ctx.fillStyle = '#173b47';
    ctx.fillRect(0, 0, this.world.width, this.world.height);

    for (const island of getIslands()) {
      const outline = islandOutline(island, 8);
      ctx.beginPath();
      outline.forEach((p, i) => {
        const [px, py] = this.toPx(p.x, p.z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = '#8c8172';
      ctx.strokeStyle = '#d9c092';
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
    }

    for (const edge of network.edges) {
      const a = network.nodes[edge.a]!;
      const b = network.nodes[edge.b]!;
      const [ax, ay] = this.toPx(a.x, a.z);
      const [bx, by] = this.toPx(b.x, b.z);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.strokeStyle = edge.kind === 'local' ? '#5e5a66' : '#77727f';
      ctx.lineWidth = Math.max(1.5, edge.width * MAP_SCALE * 0.8);
      ctx.stroke();
    }
  }

  /** Blips drawn over the crop: objectives, givers, tailed cars. */
  readonly blips: { x: number; z: number; color: string }[] = [];

  /** Redraw the HUD crop. Call at render rate (cheap: one drawImage). */
  update(x: number, z: number, headingRad: number): void {
    const ctx = this.hudCtx;
    const size = this.hud.width;
    const half = size / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#173b47';
    ctx.fillRect(0, 0, size, size);

    const scale = size / (this.viewRadius * 2 * MAP_SCALE);
    const [px, py] = this.toPx(x, z);
    ctx.translate(half, half);
    // Rotate so the facing direction points screen-up.
    ctx.rotate(headingRad - Math.PI);
    ctx.scale(scale, scale);
    ctx.translate(-px, -py);
    ctx.drawImage(this.world, 0, 0);

    // Blips ride the rotated map so bearings read true; off-crop targets
    // clamp to the rim so a 700 m objective still points the way.
    for (const blip of this.blips) {
      const [bx, by] = this.toPx(blip.x, blip.z);
      const dx = bx - px;
      const dy = by - py;
      const maxR = (half - 10) / scale;
      const dist = Math.hypot(dx, dy);
      const k = dist > maxR ? maxR / dist : 1;
      ctx.beginPath();
      ctx.arc(px + dx * k, py + dy * k, 9 / scale, 0, Math.PI * 2);
      ctx.fillStyle = blip.color;
      ctx.fill();
      ctx.lineWidth = 3 / scale;
      ctx.strokeStyle = 'rgba(12,12,16,0.8)';
      ctx.stroke();
    }
    ctx.restore();

    // Player arrow (screen-space, always up).
    ctx.save();
    ctx.translate(half, half);
    ctx.fillStyle = '#ff8c42';
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(8, 10);
    ctx.lineTo(-8, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
