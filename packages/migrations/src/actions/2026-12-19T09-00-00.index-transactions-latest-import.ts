import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Index for the latest import time of each financial account
 * (`FinancialAccount.lastImportedAt`): the newest `created_at` of the account's transactions,
 * which the app header reads on every page load. Without it that is a scan of the whole table.
 */
export default {
  name: '2026-12-19T09-00-00.index-transactions-latest-import.sql',
  run: ({ sql }) => sql`
    CREATE INDEX IF NOT EXISTS transactions_account_id_created_at_index
      ON accounter_schema.transactions (account_id, created_at DESC);
  `,
} satisfies MigrationExecutor;
