import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Indexes for the lookups a scrape runs for every row it stores.
 *
 * - The Poalim ILS, foreign and SWIFT insert triggers find the charge of a matching conversion or
 *   transfer by joining `transactions_raw_list ON COALESCE(poalim_ils_id, poalim_foreign_id) =
 *   ...`. The per-column indexes cannot serve that expression, so every such row scanned the whole
 *   raw list. An index on the expression itself serves it, with the functions unchanged.
 * - The same triggers filter the foreign statement by reference number, and the SWIFT one by
 *   value date and currency; the foreign table had no index on either.
 * - Every insert trigger looks its account up by `financial_accounts.account_number`.
 * - The Isracard and Amex uploads read the stored rows of the billing dates they carry.
 */
export default {
  name: '2026-12-16T12-00-00.index-scrape-trigger-lookups.sql',
  run: ({ sql }) => sql`
    CREATE INDEX IF NOT EXISTS transactions_raw_list_poalim_ils_or_foreign_id_index
      ON accounter_schema.transactions_raw_list (COALESCE(poalim_ils_id, poalim_foreign_id))
      WHERE COALESCE(poalim_ils_id, poalim_foreign_id) IS NOT NULL;

    CREATE INDEX IF NOT EXISTS poalim_foreign_account_transactions_reference_number_index
      ON accounter_schema.poalim_foreign_account_transactions (reference_number);
    CREATE INDEX IF NOT EXISTS poalim_foreign_account_transactions_value_date_currency_index
      ON accounter_schema.poalim_foreign_account_transactions (formatted_value_date, currency);

    CREATE INDEX IF NOT EXISTS financial_accounts_account_number_index
      ON accounter_schema.financial_accounts (account_number);

    CREATE INDEX IF NOT EXISTS isracard_creditcard_transactions_card_payment_date_index
      ON accounter_schema.isracard_creditcard_transactions (card, full_payment_date);
    CREATE INDEX IF NOT EXISTS amex_creditcard_transactions_card_payment_date_index
      ON accounter_schema.amex_creditcard_transactions (card, full_payment_date);
  `,
} satisfies MigrationExecutor;
