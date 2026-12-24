import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: [
      // Same single-`graphql`-copy pin as the root `vitest.config.ts`: Vite resolves source
      // imports to the development build while Yoga loads the other one, and two `GraphQLError`
      // classes make Yoga mask errors that pass in production.
      { find: /^graphql$/, replacement: fileURLToPath(import.meta.resolve('graphql')) },
    ],
  },
  test: {
    globals: true,
    environment: 'node',
  },
});
