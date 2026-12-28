import path from 'node:path';
import relay from 'rolldown-plugin-relay';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnvFiles } from '../migrations/src/env-files.js';
import { clientBuildEnvDefines } from './build-env.js';
import { hebrewDictionary } from './hebrew-dictionary.js';
import { landingHeadPlugin } from './landing-head.js';
import { preconnectHints } from './preconnect-hints.js';
import { preloadRouteChunks } from './preload-route-chunks.js';
import { relayCompiler } from './relay-compiler-plugin.js';
import { securityHeaders } from './security-headers.js';
import { splitGraphqlDocuments } from './split-graphql-documents.js';

// Fills `process.env` for `clientBuildEnvDefines`: `packages/client/.env` first, then the root `.env`.
loadEnvFiles(['.env', '../../.env']);

// Relay's documents live under `src/relay` and compile to artifacts next to them (`relay.config.json`).
const relayArtifacts = path.resolve(import.meta.dirname, './src/relay/__generated__');

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    relayCompiler({
      schema: path.resolve(import.meta.dirname, '../../schema.graphql'),
      sourceDirectory: path.resolve(import.meta.dirname, './src'),
      artifactDirectory: relayArtifacts,
    }),
    // Swaps each `graphql` tag for an import of its compiled artifact.
    relay({ artifactDirectory: relayArtifacts }),
    react(),
    tailwindcss(),
    splitGraphqlDocuments(),
    // The Hebrew interface text, loaded before the app and only in Hebrew.
    hebrewDictionary(path.resolve(import.meta.dirname, './src/i18n/he')),
    // What search engines and link previews read about the landing page, in the HTML of each
    // language's address, with `robots.txt` and `sitemap.xml`.
    landingHeadPlugin(),
    // The API and Auth0 are other hosts: their connections open while the app's code downloads.
    preconnectHints(),
    // All Charges is where the app opens: its chunks download with the page, not after it. The
    // business and tax category pages also wait for their chunks (and the Relay code in them)
    // before their loaders can send the page query.
    preloadRouteChunks(
      [
        { path: '/charges', module: 'src/relay/all-charges/all-charges-screen.tsx' },
        {
          path: '/businesses/:businessId',
          module: 'src/components/screens/businesses/business.tsx',
        },
        {
          path: '/tax-categories/:taxCategoryId',
          module: 'src/components/screens/tax-categories/tax-category.tsx',
        },
        {
          path: '/businesses/contracts',
          module: 'src/components/screens/businesses/clients/contracts/contracts.tsx',
        },
      ],
      // Every signed-in page waits for the user context, read by a chunk that brings Relay.
      {
        except: ['/', '/en', '/login', '/sign-in/email'],
        module: 'src/providers/signed-in-user-provider.tsx',
      },
    ),
    // What a page may load, connect to and be shown in: `_headers` in the build.
    securityHeaders(),
  ],
  resolve: {
    alias: {
      html2canvas: 'html2canvas-pro',
      // Resolved from source so the client build needs neither the package's `dist` nor its
      // Node-oriented root entry (which pulls in `iconv-lite`). Mirrored in `tsconfig.json`
      // `paths` and the root `vitest.config.ts`.
      '@accounter/shaam6111-generator/code-names': path.resolve(
        import.meta.dirname,
        '../shaam6111-generator/src/code-names.ts',
      ),
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 3001,
  },
  build: {
    // Vite's default 500 kB budget measures *uncompressed* output, which is a poor proxy here.
    // The jsPDF + html2canvas bundle behind `PrintToPdfButton` sits above it (~650 kB), but it is
    // loaded on demand and never reaches the initial page load. The generated GraphQL documents
    // no longer weigh on the entry chunk: `splitGraphqlDocuments` above gives each its own module.
    // The limit is kept low enough to still flag a genuine regression.
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      treeshake: {
        // Auth0's packages do not say that loading them does nothing by itself, so without this
        // the first chunk would carry them in a build that signs people in without Auth0.
        moduleSideEffects: [{ test: /node_modules[\\/]@auth0[\\/]/, sideEffects: false }],
      },
    },
  },
  optimizeDeps: {
    include: ['react-hook-form'],
    exclude: ['js-big-decimal'],
  },
  // Every env variable the client reads, inlined at build time: see `build-env.ts` and
  // `.env.template`.
  define: clientBuildEnvDefines(),
});
