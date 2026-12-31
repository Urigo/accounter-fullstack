import { Pool } from 'pg';
import { ALLOW_DEMO_SEED_ENV } from '../packages/migrations/src/local-db-guard.js';
import { runMigrationsIfNeeded } from '../packages/server/src/__tests__/helpers/db-migrations.js';
import {
  ensureTestDatabase,
  withTestDatabaseSetupLock,
} from '../packages/server/src/__tests__/helpers/ensure-test-database.js';
import { checkLatestMigration } from '../packages/server/src/__tests__/helpers/migration-verification.js';
import {
  assertTestDatabaseIsLocal,
  DEMO_SEED_TEST_DATABASE_NAME,
  testDbConfig,
  testDbSchema,
} from '../packages/server/src/__tests__/helpers/test-db-config.js';

/**
 * Global setup of the `demo-seed` vitest project, run after `vitest-global-setup.ts`.
 *
 * The demo seed has a database of its own (`DEMO_SEED_TEST_DATABASE_NAME`), because it empties the
 * domain tables and leaves a demo company behind. This creates that database when it is missing and
 * migrates it, as the setup before it does for the database of the other tests.
 *
 * The seed assumes the schema is at the latest migration. When it is not, the seed fails
 * somewhere in the middle with a constraint or column error that says nothing about the cause.
 * So this checks afterwards and leaves a flag for `seed-and-validate.test.ts`, which then fails
 * with a pointer to the cause instead of starting the seed.
 *
 * The flag is an environment variable because this runs in the main vitest process and the
 * test runs in a worker, which inherits the environment.
 *
 * Whatever goes wrong here must not be thrown: vitest treats a global setup that throws as
 * fatal for the whole run, the projects that need no database included. So nothing is opened
 * when the suite is going to be skipped, and a database that cannot be reached is reported
 * through the same flag as a stale one.
 */
export async function setup() {
  // This opens its own pool, so it checks its own target rather than relying on the setup
  // that ran before it.
  assertTestDatabaseIsLocal();

  // Without the opt-in the suite is skipped (see seed-and-validate.test.ts): there is nothing
  // to check, and a run with no database up must not fail here.
  if (process.env[ALLOW_DEMO_SEED_ENV] !== '1') {
    return;
  }

  const database = DEMO_SEED_TEST_DATABASE_NAME;
  const pool = new Pool({ ...testDbConfig, database });

  try {
    try {
      if (await ensureTestDatabase(database)) {
        console.log(`[test-setup] Created the demo seed's test database "${database}"`);
      }
      // One run at a time: the migration runner takes no lock of its own.
      await withTestDatabaseSetupLock(() => runMigrationsIfNeeded(pool, database), { database });
    } catch (error) {
      // The check below then finds the schema missing or stale, and sets the flag.
      console.warn(
        `[test-setup] Failed to prepare the demo seed's test database "${database}":`,
        error instanceof Error ? error.message : error,
      );
    }

    const result = await checkLatestMigration(pool, testDbSchema);

    if (!result.isLatest) {
      console.warn(`WARNING: ${result.errorMessage}`);
      console.warn(`  The test setup migrates "${database}" before this check runs, so it did not`);
      console.warn(`  get there: see the [test-setup] lines above. To migrate it by hand:`);
      // The command names the server this check just used, not only the database.
      // `migration:run` takes the host and port from the shell, or from the root .env when the
      // shell does not set them, and this run's target may have come from neither.
      const target = `POSTGRES_HOST=${testDbConfig.host} POSTGRES_PORT=${testDbConfig.port} POSTGRES_DB=${database}`;
      console.warn(`    ${target} yarn workspace @accounter-helper/migrations migration:run`);
      console.warn(`  Demo-seed tests will fail.`);

      // Store flag to fail tests gracefully
      process.env.SKIP_DEMO_SEED_STALE_MIGRATIONS = '1';
    }
  } finally {
    await pool.end();
  }
}
