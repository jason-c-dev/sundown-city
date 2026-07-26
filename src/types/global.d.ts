import type { Game } from '../game';

declare global {
  interface Window {
    /** Root game instance, for the debug console and the smoke test. */
    __game?: Game;
    /** Set once the initial world is loaded; the smoke test waits on this. */
    __WORLD_READY?: boolean;
  }
}

export {};
