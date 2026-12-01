import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Poalim deposits tax events: the per-event detail, on the rows it details.
 *
 * Each row of the deposits tax-collection list has a detail endpoint
 * (`deposits-and-savings/taxCollection?view=savingsAndCurrentProducts&eventSerialNumber=…&executingDate=…`),
 * keyed like the row (account + executing date + daily serial). It adds what the list lacks:
 *
 * - `product_id`: the product (deposit) the event belongs to — the list row carries no deposit id
 * - `reference_number`: the bank's reference for the event
 * - `event_amount`: the principal the interest was realized on, in the deposit currency
 * - `currency_shorted_description`, `exchange_rate`: the deposit currency and the rate the bank
 *   used
 * - the tax treatment (`exemption_type_description`, `tax_calculation_method_description`,
 *   `collection_method_description`) and the paying account (`paying_*`)
 *
 * and an `eventActions[]` list, stored flat in the `action_*` columns (prefixed because the row
 * already has a `tax_event_amount`): `action_tax_event_amount` is the interest in the deposit
 * currency (0 on a shekel deposit), `action_nis_tax_event_amount` the same in shekels, and the tax
 * rate, collected and paid amounts. Every response seen so far has exactly one action; the scraper
 * sums the amounts of several and warns.
 *
 * Column names follow the source fields, as in the table's own migration. All are nullable: a row
 * is uploaded before (or without) its detail, and a later scrape fills it in.
 */
export default {
  name: '2026-12-01T12-00-00.poalim-deposit-tax-events-detail.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.poalim_deposit_tax_events
      ADD COLUMN IF NOT EXISTS reference_number                   BIGINT,
      ADD COLUMN IF NOT EXISTS value_date                         DATE,
      ADD COLUMN IF NOT EXISTS formatted_value_date               TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS product_id                         TEXT,
      ADD COLUMN IF NOT EXISTS full_product_name                  TEXT,
      ADD COLUMN IF NOT EXISTS exemption_type_description         TEXT,
      ADD COLUMN IF NOT EXISTS paying_bank_number                 INTEGER,
      ADD COLUMN IF NOT EXISTS paying_branch_number               INTEGER,
      ADD COLUMN IF NOT EXISTS paying_account_number              INTEGER,
      ADD COLUMN IF NOT EXISTS tax_calculation_method_description TEXT,
      ADD COLUMN IF NOT EXISTS currency_shorted_description       TEXT,
      ADD COLUMN IF NOT EXISTS event_amount                       NUMERIC,
      ADD COLUMN IF NOT EXISTS exchange_rate                      NUMERIC,
      ADD COLUMN IF NOT EXISTS collection_method_description      TEXT,
      ADD COLUMN IF NOT EXISTS field_block_type_code              INTEGER,
      ADD COLUMN IF NOT EXISTS action_event_date                  DATE,
      ADD COLUMN IF NOT EXISTS action_tax_event_amount            NUMERIC,
      ADD COLUMN IF NOT EXISTS action_nis_tax_event_amount        NUMERIC,
      ADD COLUMN IF NOT EXISTS action_events_tax_percent          NUMERIC,
      ADD COLUMN IF NOT EXISTS action_collected_tax_amount        NUMERIC,
      ADD COLUMN IF NOT EXISTS action_nis_paid_tax_amount         NUMERIC;

    COMMENT ON TABLE accounter_schema.poalim_deposit_tax_events IS
      'Poalim deposits tax events (interest realized per deposit event, paid out or capitalized, and the tax charged / credited on it), 1:1 with savingsAndCurrentProductsTaxEvents[], with each event''s detail (product, reference, principal, currency, tax treatment) once fetched';

    COMMENT ON COLUMN accounter_schema.poalim_deposit_tax_events.product_id IS
      'The product (deposit) the event belongs to, from the event detail';
    COMMENT ON COLUMN accounter_schema.poalim_deposit_tax_events.event_amount IS
      'Principal the interest was realized on, deposit currency, from the event detail';
    COMMENT ON COLUMN accounter_schema.poalim_deposit_tax_events.action_tax_event_amount IS
      'Realized interest in the deposit currency (0 on a shekel deposit), from the event detail';
    COMMENT ON COLUMN accounter_schema.poalim_deposit_tax_events.action_nis_tax_event_amount IS
      'Realized interest in shekels, from the event detail';

    CREATE INDEX IF NOT EXISTS poalim_deposit_tax_events_product_idx
      ON accounter_schema.poalim_deposit_tax_events (owner_id, product_id);
  `,
} satisfies MigrationExecutor;
