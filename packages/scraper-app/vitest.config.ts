import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The web client's own alias, as in `vite.config.ts` and the root `vitest.config.ts`.
  resolve: { alias: { '@': resolve(import.meta.dirname, '../client/src') } },
  test: {
    setupFiles: ['./src/test-setup.ts'],
  },
});
