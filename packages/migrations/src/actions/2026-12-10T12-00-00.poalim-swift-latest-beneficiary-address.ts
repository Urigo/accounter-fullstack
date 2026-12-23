import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Poalim restates the beneficiary address of old SWIFT transfers with the one it holds today (a
 * bank that moved, a reformatted city line). The address stored with a transfer is the one it was
 * sent to, so it stays; the latest one the bank reports is kept next to it, with when it was seen.
 */
export default {
  name: '2026-12-10T12-00-00.poalim-swift-latest-beneficiary-address.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.poalim_swift_account_transactions
      ADD COLUMN IF NOT EXISTS latest_beneficiary_english_street_name TEXT NULL,
      ADD COLUMN IF NOT EXISTS latest_beneficiary_english_city_name TEXT NULL,
      ADD COLUMN IF NOT EXISTS latest_beneficiary_english_country_name TEXT NULL,
      ADD COLUMN IF NOT EXISTS latest_beneficiary_address_seen_at TIMESTAMPTZ NULL;
  `,
} satisfies MigrationExecutor;
