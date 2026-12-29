import { Pool } from 'pg';
import { pgTypeParsers } from '../../shared/helpers/pg-type-parsers.js';
import { assertTestDatabaseIsLocal, testDbConfig } from './test-db-config.js';

/**
 * A pool on the test database whose connections run no triggers: for storing raw bank rows without
 * the charges and transactions that their insert triggers make.
 *
 * Use it instead of `ALTER TABLE ... DISABLE TRIGGER`, which switches a trigger for every
 * connection. Test files run at the same time on one database, so a file that needs the trigger
 * fails meanwhile, and the first file to switch it back on does that to all the others too.
 * `session_replication_role = replica` holds for this pool's connections alone.
 *
 * It also skips the foreign-key checks and cascades of their statements, so send the raw rows
 * through it and nothing else. Only a superuser may set it, which the local and CI roles are.
 *
 * The caller ends the pool.
 */
export function createTriggerlessPool(): Pool {
  assertTestDatabaseIsLocal();
  return new Pool({
    ...testDbConfig,
    // As in `connectTestDb`: providers under test see dates as they do in production.
    types: pgTypeParsers,
    options: '-c session_replication_role=replica',
  });
}
