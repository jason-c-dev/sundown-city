import RAPIER from '@dimforge/rapier3d-compat';
import { Game } from './game';
import { showFatal } from './ui/fatal';

/**
 * Boot: init the Rapier WASM module first, then construct and start the game.
 * Failures land on a friendly full-screen message (specs/07) — never a blank
 * page.
 */
async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    showFatal('Boot failed: missing #game-canvas element.');
    return;
  }

  try {
    // Upstream wart: rapier3d-compat 0.19 logs a console.warn about deprecated
    // init parameters from inside its own wrapper. Warn-level only; accepted.
    await RAPIER.init();
  } catch (err) {
    console.error(err);
    showFatal(
      'Physics failed to start. Sundown City needs a desktop browser with WebAssembly support (current Chrome, Edge, or Safari).',
    );
    return;
  }

  try {
    const game = new Game(canvas);
    window.__game = game;
    game.start();
  } catch (err) {
    console.error(err);
    showFatal(
      'Rendering failed to start. Sundown City needs a desktop browser with WebGL support (current Chrome, Edge, or Safari).',
    );
  }
}

void boot();
