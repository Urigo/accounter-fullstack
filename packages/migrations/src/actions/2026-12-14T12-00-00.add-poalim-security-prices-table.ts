import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The market price of a security on a date, scraped from Bank Hapoalim's "mytrade" market API.
 *
 * Prices are per owner, not per bank account: one row per security per date per owner. Two kinds
 * of price arrive, told apart by `source`:
 * - `HISTORY`: a daily close from the market history endpoint, for exchange-traded securities.
 * - `LAST_KNOWN`: the bank's one "last known price" and its date, for securities the history
 *   endpoint returns nothing for (bonds, non-traded funds). The date can lag by weeks.
 *
 * `close_price` is stored exactly as the bank sends it. `currency_divider` says how to read it
 * (100: cents, pence or agorot, or percent of face value for a bond) and is never applied here.
 *
 * For a foreign security the bank split-adjusts the whole history in place, so a stored HISTORY
 * close can be rewritten later. The upload detects that and the scraper replaces the series; the
 * read side adjusts for splits.
 *
 * The unique constraint also serves the read the table exists for, the last price of a security
 * on or before a date (an index scan on owner, key and date, backwards). It leads with owner_id,
 * so it covers the owner lookups too and the table has no separate owner index.
 *
 * RLS follows `2026-08-23T10-00-00.rls-scope-securities-tables`.
 */
export default {
  name: '2026-12-14T12-00-00.add-poalim-security-prices-table.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.poalim_security_prices (
      id                UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id          UUID        NOT NULL
                                    REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,

      security_key      TEXT        NOT NULL,
      price_date        DATE        NOT NULL,
      close_price       NUMERIC     NOT NULL,
      currency_code     TEXT,
      currency_divider  NUMERIC,
      source            TEXT        NOT NULL,

      fetched_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),

      CONSTRAINT poalim_security_prices_source_check
        CHECK (source IN ('HISTORY', 'LAST_KNOWN')),
      CONSTRAINT poalim_security_prices_close_price_check
        CHECK (close_price > 0),
      CONSTRAINT poalim_security_prices_currency_divider_check
        CHECK (currency_divider IS NULL OR currency_divider IN (1, 100)),
      CONSTRAINT poalim_security_prices_natural_key
        UNIQUE (owner_id, security_key, price_date)
    );

    COMMENT ON TABLE accounter_schema.poalim_security_prices IS
      'Bank Hapoalim market prices of securities by date, one row per owner, security and date';

    COMMENT ON COLUMN accounter_schema.poalim_security_prices.security_key IS
      'Poalim''s security number, as poalim_securities.security_key and poalim_securities_transactions.security';

    COMMENT ON COLUMN accounter_schema.poalim_security_prices.price_date IS
      'The trading day of a HISTORY close, or the date of a LAST_KNOWN price';

    COMMENT ON COLUMN accounter_schema.poalim_security_prices.close_price IS
      'The price exactly as the bank sends it: currency_divider is not applied';

    COMMENT ON COLUMN accounter_schema.poalim_security_prices.currency_code IS
      'The bank''s own currency code, kept as TEXT rather than accounter_schema.currency so an unknown code never fails an insert';

    COMMENT ON COLUMN accounter_schema.poalim_security_prices.currency_divider IS
      '1 or 100. 100 means the price is in minor units (cents, pence, agorot), or percent of face value for a bond. NULL reads as 1';

    COMMENT ON COLUMN accounter_schema.poalim_security_prices.fetched_at IS
      'When the stored price was first fetched or last changed. An upload that brings the same price again leaves it as it is';

    COMMENT ON COLUMN accounter_schema.poalim_security_prices.source IS
      'HISTORY: a daily close from the market history. LAST_KNOWN: the bank''s last known price, for securities with no history';

    ALTER TABLE accounter_schema.poalim_security_prices ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.poalim_security_prices FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.poalim_security_prices;
    CREATE POLICY tenant_isolation ON accounter_schema.poalim_security_prices
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.poalim_security_prices;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.poalim_security_prices
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.poalim_security_prices;
    CREATE POLICY tenant_isolation_update ON accounter_schema.poalim_security_prices
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
