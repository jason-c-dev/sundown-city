import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: { port: 5173, strictPort: true },
  build: {
    target: 'es2022',
    // Engine (three + rapier wasm) ships as one up-front chunk by design;
    // there is no meaningful route to code-split a game boot.
    chunkSizeWarningLimit: 3000,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
