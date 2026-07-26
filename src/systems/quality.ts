import type * as THREE from 'three';
import { config } from '../config';

/**
 * Quality modes (specs/01): `?quality=low` or the settings menu. Low drops
 * shadows and pixel ratio and halves the entity caps; the caps are read
 * live by the spawners, so switching applies without a reload.
 */
export interface QualityState {
  mode: 'high' | 'low';
  trafficCap: number;
  pedCap: number;
  chunkRadiusDriving: number;
}

export function resolveQualityParam(search: string): 'high' | 'low' | null {
  const raw = new URLSearchParams(search).get('quality');
  return raw === 'low' ? 'low' : raw === 'high' ? 'high' : null;
}

export function makeQuality(mode: 'high' | 'low'): QualityState {
  if (mode === 'low') {
    const low = config.quality.low;
    return {
      mode,
      trafficCap: low.trafficCap,
      pedCap: low.pedCap,
      chunkRadiusDriving: low.chunkRadiusDriving,
    };
  }
  return {
    mode,
    trafficCap: config.traffic.cap,
    pedCap: config.peds.cap,
    chunkRadiusDriving: config.chunks.radiusDriving,
  };
}

/**
 * Apply the renderer-side cuts. Toggling shadowMap.enabled at runtime leaves
 * the last shadow map baked into every material, so materials must be told
 * to recompile — otherwise "low" freezes shadows instead of removing them.
 */
export function applyQuality(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  state: QualityState,
): void {
  const low = state.mode === 'low';
  if (renderer.shadowMap.enabled !== !low) {
    renderer.shadowMap.enabled = !low;
    renderer.shadowMap.needsUpdate = true;
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      if (Array.isArray(mat)) for (const m of mat) m.needsUpdate = true;
      else mat.needsUpdate = true;
    });
  }
  renderer.setPixelRatio(
    low ? config.quality.low.pixelRatio : Math.min(window.devicePixelRatio, config.render.maxPixelRatio),
  );
}
