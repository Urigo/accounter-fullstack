import 'reflect-metadata';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import relay from 'rolldown-plugin-relay';
import tsconfigPaths from 'vite-tsconfig-paths';
import { defaultExclude, defineConfig } from 'vitest/config';
import DurationSequencer from './scripts/vitest-duration-sequencer.js';

// Node 24+ enables WebStorage (localStorage/sessionStorage) by default.
// In Node 26 without --localstorage-file, localStorage is undefined and
// non-overridable by happy-dom. Disable it so happy-dom owns these globals.
const nodeMajor = parseInt(process.versions.node, 10);
if (nodeMajor >= 24) {
  process.env['NODE_OPTIONS'] = `${process.env['NODE_OPTIONS'] ?? ''} --no-webstorage`.trim();
}

const __dirname = import.meta.dirname;
const graphqlEntry = fileURLToPath(import.meta.resolve('graphql'));

const alias = [
  { find: '@', replacement: resolve(__dirname, 'packages/client/src') },
  {
    find: '@accounter/pcn874-generator',
    replacement: resolve(__dirname, 'packages/pcn874-generator/src/index.ts'),
  },
  {
    find: '@accounter/shaam6111-generator/code-names',
    replacement: resolve(__dirname, 'packages/shaam6111-generator/src/code-names.ts'),
  },
  {
    find: '@accounter/israeli-payroll-forms',
    replacement: resolve(__dirname, 'packages/israeli-payroll-forms/src/index.ts'),
  },
  {
    find: '@accounter/israeli-payroll',
    replacement: resolve(__dirname, 'packages/israeli-payroll/src/index.ts'),
  },
  {
    find: '@accounter/masav-generator',
    replacement: resolve(__dirname, 'packages/masav-generator/src/index.ts'),
  },
  {
    find: '@accounter/opcn1214-generator/official-form',
    replacement: resolve(__dirname, 'packages/opcn1214-generator/src/official-form/index.ts'),
  },
  {
    find: /^@accounter\/tax-form-pdf\/(read-back|templates)$/,
    replacement: resolve(__dirname, 'packages/tax-form-pdf/src/$1.ts'),
  },
  {
    find: '@accounter/tax-form-pdf',
    replacement: resolve(__dirname, 'packages/tax-form-pdf/src/index.ts'),
  },
  {
    find: '@accounter/modern-poalim-scraper',
    replacement: resolve(__dirname, 'packages/modern-poalim-scraper/src/index.ts'),
  },
  {
    find: '@accounter/yoga-plugin-agent-api',
    replacement: resolve(__dirname, 'packages/yoga-plugin-agent-api/src/index.ts'),
  },
  // `graphql` has a separate build for the `development` export condition. Vite resolves source
  // imports with that condition and Node does not, so the server's code would get the development
  // build while its dependencies (yoga, envelop, graphql-modules) load the other one. The two
  // reject each other's schemas and errors. Pin the entry Node itself resolves, as in production.
  { find: /^graphql$/, replacement: graphqlEntry },
];

// Vitest 5 defaults `extends` to true, so every inline project below inherits the
// root `test` options (and the root Vite config, plugins included). Options common
// to all projects are declared once here — repeating them per project would append
// duplicates, since inherited arrays are merged rather than overridden.
export default defineConfig({
  plugins: [
    tsconfigPaths(),
    // The client's Relay documents (`packages/client/src/relay`): swaps each `graphql` tag for an
    // import of its compiled artifact, as the client's Vite config does.
    relay({ artifactDirectory: resolve(__dirname, 'packages/client/src/relay/__generated__') }),
  ],
  resolve: { alias },
  test: {
    globals: true,
    alias,
    // `**/.claude/**`: Claude Code keeps its git worktrees in `.claude/worktrees/<name>/`, each a
    // full checkout of this repo inside the repo folder. Vitest globs with `dot: true`, so
    // without this entry every `**/*.test.ts` pattern also matches the copies in there, and a
    // `yarn test` in the main checkout runs another branch's tests against this checkout's
    // database. One of those copies is the demo seed test, which resets the database it is
    // pointed at. `scripts/__tests__/vitest-collection.test.ts` holds this in place.
    exclude: [...defaultExclude, '**/dist/**', '**/build/**', '**/.claude/**'],
    setupFiles: ['./scripts/vitest-setup.ts'],
    // With `--shard`, split files between the runners by their recorded durations instead of
    // their count. See scripts/vitest-duration-sequencer.ts.
    sequence: { sequencer: DurationSequencer },
    // `globalSetup` is deliberately NOT set here. It asserts a local Postgres and seeds it,
    // and inherited arrays are merged rather than overridden, so a project cannot opt out of
    // a root-level entry (`globalSetup: []` still inherits it). The three database-backed
    // projects declare it individually so `client` can run with no database at all.
    projects: [
      {
        test: {
          name: 'unit',
          globalSetup: ['./scripts/vitest-global-setup.ts'],
          // Anchored at the two directories that hold this checkout's tests. A pattern that
          // matches at any depth (`**/*.test.ts`) also matches a second copy of the repo anywhere
          // below the root: a git worktree, a vendored clone. `.claude/` is excluded above for
          // every project; anchoring covers a copy that lives elsewhere, outside these two
          // directories.
          include: ['{packages,scripts}/**/*.{test,spec}.{ts,tsx}'],
          // Each entry still starts with `**/`. A copy placed inside `packages/` or `scripts/`
          // does match the include above, and these keep its database-backed, client and demo
          // seed tests out; only its plain unit tests get through. They also mean that widening
          // the include later cannot quietly bring another checkout's database-backed tests back.
          exclude: [
            '**/packages/server/src/__tests__/**',
            // The demo seed test resets the database it is pointed at, and only the `demo-seed`
            // project below runs it. Everything else under demo-fixtures is a plain unit test.
            '**/packages/server/src/demo-fixtures/__tests__/seed-and-validate.test.ts',
            '**/*.integration.test.ts',
            // Client tests live in the `client` project below, which runs without a database.
            '**/packages/client/**',
            // These start processes from the built code, which a unit run does not have. They run in
            // `.github/workflows/page-pictures-test.yml`.
            '**/packages/page-pictures/**',
          ],
        },
      },
      {
        test: {
          // Browser-facing client tests. Inherits the root `exclude`, `globals`, `alias` and
          // `setupFiles`; only what genuinely differs is set here.
          name: 'client',
          include: [
            'packages/client/src/**/*.test.ts',
            'packages/client/src/**/*.test.tsx',
            'packages/client/src/**/*.spec.ts',
            'packages/client/src/**/*.spec.tsx',
          ],
          // Set here so the per-file `// @vitest-environment happy-dom` pragmas become redundant.
          environment: 'happy-dom',
        },
      },
      {
        test: {
          name: 'integration',
          globalSetup: ['./scripts/vitest-global-setup.ts'],
          include: [
            'packages/server/src/__tests__/**/*.test.ts',
            'packages/server/src/__tests__/**/*.spec.ts',
            'packages/server/src/modules/**/*.integration.test.ts',
            'packages/email-ingestion-gateway/src/**/*.integration.test.ts',
            'packages/scraper-app/src/**/*.integration.test.ts',
          ],
          // Root-anchored `include` patterns cannot reach a nested checkout, so this project
          // never had the `unit` problem; the exclude is written at any depth to match it.
          exclude: ['**/packages/server/src/demo-fixtures/**'],
        },
      },
      {
        test: {
          name: 'demo-seed',
          // The second entry prepares the demo seed's own database and checks that its migrations
          // are current before the seed runs. It exports `setup()`, which vitest calls for a
          // `globalSetup` module only. Listed under `setupFiles`, as it used to be, the file was
          // imported and the check never ran.
          globalSetup: ['./scripts/vitest-global-setup.ts', './scripts/vitest-demo-seed-setup.ts'],
          include: ['packages/server/src/demo-fixtures/__tests__/seed-and-validate.test.ts'],
        },
      },
    ],
  },
});
