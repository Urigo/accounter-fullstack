import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Every file that is drawn takes a process more.
    maxWorkers: 3,
    testTimeout: 30_000,
  },
});
