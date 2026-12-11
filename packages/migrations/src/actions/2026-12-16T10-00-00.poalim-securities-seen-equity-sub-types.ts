import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The sub-types (`equity_sub_type`) Bank Hapoalim has given a security before its current one.
 *
 * For some securities the bank alternates between two sub-types from one scrape to the next,
 * without any change on the security. The stored value still follows the bank, but ingestion
 * reports a change only when the bank sends a sub-type the security has never had. Each time the
 * stored value is replaced, the one it replaces is added here. The current value is not repeated:
 * a value is known when it is the current one or listed here.
 */
export default {
  name: '2026-12-16T10-00-00.poalim-securities-seen-equity-sub-types.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.poalim_securities
      ADD COLUMN IF NOT EXISTS seen_equity_sub_types INTEGER[] NOT NULL DEFAULT '{}';
  `,
} satisfies MigrationExecutor;
