import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import {
  assertE2eDatabase,
  CLIENT_BUILD_DIR,
  CLIENT_PORT,
  CLIENT_URL,
  E2E_USER_ID,
  GRAPHQL_URL,
  postgresEnv,
  SERVER_LOG,
  SERVER_PORT,
  SERVER_URL,
  SESSION_CLIENT_BUILD_DIR,
  SESSION_CLIENT_PORT,
  SESSION_CLIENT_URL,
} from './env.js';

/**
 * Browser end-to-end tests: a real Postgres, the real server and a production build of the client.
 *
 * Playwright starts the server and two builds of the client: one under dev auth, for most tests, and
 * one that signs people in, for `sign-in.e2e.ts`. The server's command first recreates and seeds the
 * e2e database (`seed-database.ts`), so every run starts from the same data. None of them is reused
 * if its port is already taken: a dev server there may be pointed at another database.
 *
 * Prerequisites (see `e2e/README.md`): a local Postgres, `yarn generate`, and the server built
 * (`yarn build:tools && yarn workspace @accounter/server build`).
 */

assertE2eDatabase();
mkdirSync(path.dirname(SERVER_LOG), { recursive: true });

const isCI = !!process.env.CI;

/**
 * Set for every server process, so nothing falls back to the root `.env`: the server reads
 * `TEST_ENV_FILE` instead of it when set, and the env loader never overrides a variable that is set, even
 * to an empty string.
 */
const isolatedEnv = {
  TEST_ENV_FILE: '/dev/null',
  AUTH0_DOMAIN: '',
  AUTH0_AUDIENCE: '',
  AUTH0_CLIENT_ID: '',
  AUTH0_CLIENT_SECRET: '',
  AUTH0_MANAGEMENT_AUDIENCE: '',
  AUTH0_FRONTEND_CLIENT_ID: '',
  HIVE_TOKEN: '',
  OTEL_ENABLED: '0',
};

/**
 * Serves a production build of the client. Each goes in a folder of its own, so a regular `dist`
 * (built against another API) is never served, and there is one per server port (the API URL is
 * inlined into the bundle). `E2E_SKIP_CLIENT_BUILD=1` reuses the last e2e builds for this port while
 * iterating on tests.
 */
const client = (name: string, buildDir: string, port: number, env: Record<string, string>) => ({
  name,
  cwd: '..',
  command:
    (process.env.E2E_SKIP_CLIENT_BUILD === '1' ? '' : `yarn vite build --outDir ${buildDir} && `) +
    // Vite allows one preview per project folder, unless told that a second one is meant.
    `yarn vite preview --outDir ${buildDir} --port ${port} --strictPort --bypass-lock`,
  url: `http://localhost:${port}`,
  reuseExistingServer: false,
  timeout: 240_000,
  stdout: 'ignore' as const,
  stderr: 'pipe' as const,
  // Read by `build-env.ts` and inlined into the bundle.
  env: { ...isolatedEnv, GRAPHQL_URL, ...env },
});

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.e2e.ts',
  outputDir: '../test-results/e2e',
  // The tests share one database and one server. They read disjoint data, apart from the merge
  // test, which only writes its own charges; one worker keeps request counts and timing simple.
  workers: 1,
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: isCI
    ? [['list'], ['html', { outputFolder: '../playwright-report', open: 'never' }]]
    : [['list']],
  use: {
    baseURL: CLIENT_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      name: 'server',
      cwd: '../../server',
      command:
        'node --import ../../scripts/register-esm.js ../client/e2e/seed-database.ts && ' +
        `node dist/index.js > "${SERVER_LOG}"`,
      url: `${SERVER_URL}/graphql`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        ...isolatedEnv,
        ...postgresEnv(),
        ALLOW_DEV_AUTH: '1',
        SERVER_PORT: String(SERVER_PORT),
        CREDENTIALS_ENCRYPTION_KEY: '0'.repeat(64),
        PRICE_INDEX_SYNC_ENABLED: '0',
        EXCHANGE_RATES_SYNC_ENABLED: '0',
        POSTGRES_MONITOR_INTERVAL_MS: '0',
        SERVER_LOG_LEVEL: 'warn',
        NODE_ENV: 'production',
        // Accounter's own sign-in, beside dev auth: each build of the client uses one of them.
        AUTH_PUBLIC_URL: SERVER_URL,
        FRONTEND_URL: SESSION_CLIENT_URL,
        EMAIL_PROVIDER: 'console',
        // Nothing answers there: it is only what the tokens for AI assistants are for.
        MCP_RESOURCE_URL: 'http://localhost:4199/mcp',
        MCP_SERVER_SECRET: 'e2e'.repeat(12),
      },
    },
    client('client', CLIENT_BUILD_DIR, CLIENT_PORT, {
      ALLOW_DEV_AUTH: '1',
      DEV_AUTH_USER_ID: E2E_USER_ID,
      AUTH_SESSIONS: '',
    }),
    client('client with sessions', SESSION_CLIENT_BUILD_DIR, SESSION_CLIENT_PORT, {
      ALLOW_DEV_AUTH: '',
      AUTH_SESSIONS: '1',
    }),
  ],
});
