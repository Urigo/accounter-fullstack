import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Outgoing foreign-currency transfer orders from Bank Hapoalim ("סטטוס העברות מט"ח וסח"ח"), one
 * row per order: the list row from `foreign-trade/v3/transfersStatus` and, for the orders whose
 * details were fetched, the order in full from `foreign-trade/v3/orders/{orderNumber}`.
 *
 * The account statement row of a transfer (`poalim_foreign_account_transactions`) carries only
 * the free-text reference typed when it was sent, so its transaction has no counterparty to go
 * by. The order names the beneficiary, their address and country, their bank, SWIFT and account
 * (IBAN), and the payment details sent with the money (often invoice numbers). It is linked to
 * the transaction of its statement row (`transaction_id`): the row's 5-digit `reference_number`
 * is the last 5 digits of the order's `event_serial_id`, on the same account, for the same amount
 * and currency, a few days after the order's debit date.
 *
 * Orders do not create transactions or charges: they describe transactions the statement already
 * brought in. Rows are upserted, as an order's status and details can change after it is first
 * seen (it is executed, or cancelled).
 *
 * RLS follows `2026-12-03T12-00-00.add-payoneer-transactions` (reads across the request's
 * business scope, writes on the write target only).
 */
export default {
  name: '2026-12-08T12-00-00.poalim-foreign-transfer-orders.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.poalim_foreign_transfer_orders (
      id                              UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id                        UUID        NOT NULL
                                                  REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,

      -- the account the order was sent from
      bank_number                     INTEGER     NOT NULL,
      branch_number                   INTEGER     NOT NULL,
      account_number                  INTEGER     NOT NULL,

      -- transfersStatus row
      order_number                    INTEGER     NOT NULL,
      status_code                     TEXT        NOT NULL,
      status_description              TEXT,
      beneficiary_name                TEXT        NOT NULL,
      reference                       TEXT,
      amount                          NUMERIC     NOT NULL,
      currency                        TEXT        NOT NULL,
      transfer_purpose                TEXT,
      beneficiary_bank_id             TEXT,
      last_updated_at                 TIMESTAMPTZ,

      -- order details (null until fetched)
      event_serial_id                 TEXT,
      event_id                        BIGINT,
      debit_date                      DATE,
      debit_currency                  TEXT,
      debit_account_type              TEXT,
      transfer_purpose_code           TEXT,
      transfer_method                 TEXT,
      bank_fee_terms                  TEXT,
      foreign_fee_terms               TEXT,
      foreign_fee_terms_code          TEXT,
      tax_amount                      NUMERIC,
      payment_details                 TEXT,
      beneficiary_id                  TEXT,
      beneficiary_type                TEXT,
      beneficiary_street              TEXT,
      beneficiary_building_number     TEXT,
      beneficiary_city                TEXT,
      beneficiary_zip_code            TEXT,
      beneficiary_country             TEXT,
      beneficiary_account             TEXT,
      beneficiary_bank_name           TEXT,
      beneficiary_bank_swift          TEXT,
      beneficiary_bank_address        TEXT,
      beneficiary_bank_country        TEXT,
      beneficiary_bank_clearing_id    TEXT,

      raw_summary                     JSONB       NOT NULL,
      raw_details                     JSONB,

      -- the transaction of the order's account statement row
      transaction_id                  UUID
                                      REFERENCES accounter_schema.transactions (id) ON DELETE SET NULL,

      created_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),

      CONSTRAINT poalim_foreign_transfer_orders_natural_key
        UNIQUE (owner_id, bank_number, branch_number, account_number, order_number)
    );

    COMMENT ON TABLE accounter_schema.poalim_foreign_transfer_orders IS
      'Bank Hapoalim outgoing foreign transfer orders: who was paid, where and for what; linked to the transaction of their statement row';

    CREATE INDEX IF NOT EXISTS poalim_foreign_transfer_orders_owner_id_idx
      ON accounter_schema.poalim_foreign_transfer_orders (owner_id);

    CREATE UNIQUE INDEX IF NOT EXISTS poalim_foreign_transfer_orders_transaction_id_uindex
      ON accounter_schema.poalim_foreign_transfer_orders (transaction_id)
      WHERE transaction_id IS NOT NULL;

    CREATE INDEX IF NOT EXISTS poalim_foreign_transfer_orders_beneficiary_account_idx
      ON accounter_schema.poalim_foreign_transfer_orders (owner_id, beneficiary_account)
      WHERE beneficiary_account IS NOT NULL;

    ALTER TABLE accounter_schema.poalim_foreign_transfer_orders ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.poalim_foreign_transfer_orders FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.poalim_foreign_transfer_orders;
    CREATE POLICY tenant_isolation ON accounter_schema.poalim_foreign_transfer_orders
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.poalim_foreign_transfer_orders;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.poalim_foreign_transfer_orders
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.poalim_foreign_transfer_orders;
    CREATE POLICY tenant_isolation_update ON accounter_schema.poalim_foreign_transfer_orders
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
