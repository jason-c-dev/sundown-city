import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';

/**
 * Generated textures (specs/02): a shared 512 px window atlas (diffuse +
 * emissive pair — lit cells glow at night via material emissiveIntensity)
 * and a small road surface texture with lane dashes. No asset files.
 */
export interface WindowAtlas {
  diffuse: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  /** UV rect of the plain-wall cell (solid white; vertex color shows through). */
  wallCell: readonly [number, number, number, number];
  /** UV rect for an unlit window cell. */
  unlitCell: readonly [number, number, number, number];
  /** UV rect for a lit-at-night window cell. */
  litCell: readonly [number, number, number, number];
}

const SIZE = 512;
const GRID = 8;
const CELL = SIZE / GRID;

function cellRect(cx: number, cy: number): [number, number, number, number] {
  // Inset to dodge bleed at cell borders.
  const pad = 6 / SIZE;
  return [cx / GRID + pad, 1 - (cy + 1) / GRID + pad, (cx + 1) / GRID - pad, 1 - cy / GRID - pad];
}

function drawWindow(ctx: CanvasRenderingContext2D, cx: number, cy: number, lit: boolean, emissivePass: boolean): void {
  const x = cx * CELL;
  const y = cy * CELL;
  ctx.fillStyle = emissivePass ? '#000000' : '#ffffff';
  ctx.fillRect(x, y, CELL, CELL);
  const inset = CELL * 0.16;
  if (emissivePass) {
    if (lit) {
      ctx.fillStyle = '#ffd9a0';
      ctx.fillRect(x + inset, y + inset, CELL - 2 * inset, CELL - 2 * inset);
    }
  } else {
    // Frame stays wall-colored (white texel * vertex color); glass darkens.
    ctx.fillStyle = lit ? '#8a7a66' : '#2c3440';
    ctx.fillRect(x + inset, y + inset, CELL - 2 * inset, CELL - 2 * inset);
    // Mullions.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + CELL / 2 - 1, y + inset, 2, CELL - 2 * inset);
    ctx.fillRect(x + inset, y + CELL / 2 - 1, CELL - 2 * inset, 2);
  }
}

export function buildWindowAtlas(): WindowAtlas {
  const canvases: HTMLCanvasElement[] = [];
  for (const emissivePass of [false, true]) {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = emissivePass ? '#000000' : '#ffffff';
    ctx.fillRect(0, 0, SIZE, SIZE);
    drawWindow(ctx, 0, 0, false, emissivePass); // unlit cell
    drawWindow(ctx, 1, 0, true, emissivePass); // lit cell
    // Cell (2,0) stays solid — the wall cell.
    canvases.push(canvas);
  }
  const diffuse = new THREE.CanvasTexture(canvases[0]!);
  const emissive = new THREE.CanvasTexture(canvases[1]!);
  diffuse.colorSpace = THREE.SRGBColorSpace;
  emissive.colorSpace = THREE.SRGBColorSpace;
  return {
    diffuse,
    emissive,
    wallCell: cellRect(2, 0),
    unlitCell: cellRect(0, 0),
    litCell: cellRect(1, 0),
  };
}

/** Road surface: asphalt with a dashed center line, tiling along V. */
export function buildRoadTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const noise = mulberry32(7);
  ctx.fillStyle = '#3a3a42';
  ctx.fillRect(0, 0, size, size);
  // Speckle.
  for (let i = 0; i < 260; i++) {
    const g = 52 + Math.floor(noise() * 22);
    ctx.fillStyle = `rgb(${g},${g},${g + 6})`;
    ctx.fillRect(Math.floor(noise() * size), Math.floor(noise() * size), 2, 2);
  }
  // Center dashes along V.
  ctx.fillStyle = '#d8c98e';
  ctx.fillRect(size / 2 - 2, 8, 4, 44);
  ctx.fillRect(size / 2 - 2, 76, 4, 44);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
