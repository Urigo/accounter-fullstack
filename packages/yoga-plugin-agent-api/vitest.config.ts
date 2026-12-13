import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: [
      // Same single-`graphql`-copy pin as the root `vitest.config.ts`: Vite resolves source
      // imports to the ESM entry while Yoga loads the CJS one, and two `GraphQLError` classes
      // make Yoga mask errors that pass in production.
      { find: /^graphql$/, replacement: createRequire(import.meta.url).resolve('graphql') },
    ],
  },
  test: {
    globals: true,
    environment: 'node',
  },
});
