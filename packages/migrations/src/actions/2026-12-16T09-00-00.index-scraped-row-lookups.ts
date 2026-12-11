import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Indexes for finding the transaction, and so the charge, of a scraped row by the row's id.
 *
 * `transactions_raw_list` has a unique index on most of its source columns; these are the ones it
 * lacked. `transactions.source_id` had none, so reaching a transaction from its raw-list entry
 * scanned the whole table.
 */
export default {
  name: '2026-12-16T09-00-00.index-scraped-row-lookups.sql',
  run: ({ sql }) => sql`
    CREATE INDEX IF NOT EXISTS transactions_source_id_index
      ON accounter_schema.transactions (source_id)
      WHERE source_id IS NOT NULL;

    CREATE INDEX IF NOT EXISTS transactions_raw_list_poalim_foreign_id_index
      ON accounter_schema.transactions_raw_list (poalim_foreign_id)
      WHERE poalim_foreign_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS transactions_raw_list_poalim_swift_id_index
      ON accounter_schema.transactions_raw_list (poalim_swift_id)
      WHERE poalim_swift_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS transactions_raw_list_amex_id_index
      ON accounter_schema.transactions_raw_list (amex_id)
      WHERE amex_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS transactions_raw_list_cal_id_index
      ON accounter_schema.transactions_raw_list (cal_id)
      WHERE cal_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS transactions_raw_list_bank_discount_id_index
      ON accounter_schema.transactions_raw_list (bank_discount_id)
      WHERE bank_discount_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS transactions_raw_list_etherscan_id_index
      ON accounter_schema.transactions_raw_list (etherscan_id)
      WHERE etherscan_id IS NOT NULL;
  `,
} satisfies MigrationExecutor;
