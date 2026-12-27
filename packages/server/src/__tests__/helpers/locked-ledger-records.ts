import type { PoolClient } from 'pg';

/**
 * Runs one statement past the trigger that refuses changes to locked ledger records
 * (`ledger_records_refuse_locked_write`), for a test's own setup and cleanup: putting a record back
 * to unlocked, or deleting the locked records a test left behind.
 *
 * It switches the session to `session_replication_role = replica` for the statement, which only a
 * superuser may do, and which also skips the foreign-key checks of that statement. So use it for
 * the ledger records statement alone, never to make a test pass: a test of what the application
 * does to a locked record must run without it.
 */
export async function queryPastLedgerLockTrigger(
  client: PoolClient,
  text: string,
  params: unknown[] = [],
) {
  await client.query(`SET session_replication_role = replica`);
  try {
    return await client.query(text, params);
  } finally {
    await client.query(`RESET session_replication_role`);
  }
}
