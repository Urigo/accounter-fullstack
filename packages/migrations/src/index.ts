#!/usr/bin/env node
import { createPool } from 'slonik';
import { createConnectionString } from './connection-string.js';
import { env } from './environment.js';
import { warnIfRemoteDatabase } from './local-db-guard.js';
import { withMigrationsLock } from './migrations-lock.js';
import { runPGMigrations } from './run-pg-migrations.js';

async function migrations() {
  // Warning rather than a hard stop, because deploys run this: staging while it builds, production
  // when a new version starts (docker/start-server.sh). Set ENFORCE_LOCAL_DB=1 locally for the
  // strict form.
  warnIfRemoteDatabase({ ...env.postgres }, 'migration:run');

  const slonik = await createPool(createConnectionString(env.postgres), {
    // 10 minute timeout per statement
    statementTimeout: 10 * 60 * 1000,
  });

  // This is used by production build of this package.
  // We are building a "cli" out of the package, so we need a workaround to pass the command to run.

  console.log('Running the UP migrations');

  try {
    await withMigrationsLock(slonik, () => runPGMigrations({ slonik }));
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}

migrations();
