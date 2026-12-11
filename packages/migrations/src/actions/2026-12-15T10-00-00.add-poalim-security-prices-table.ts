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
 * For a foreign security the bank split-adjusts the whole history in place, so the bank can later
 * send a different HISTORY close for a stored date. The upload never overwrites a stored HISTORY
 * close with a different one: it records a restatement of the security in
 * `poalim_security_price_restatements` instead. The history is replaced only once the user
 * approves it (the apply mutation), which also closes the open restatements of the security.
 * Closed restatements are kept: the read side matches them to splits.
 *
 * Every price records the basis it was written under, `basis_restatement_id`: the security's
 * newest restatement (open or applied) at the time of writing, or NULL if it had none. A differing
 * close stored under the newest basis means the bank rewrote again; one stored under an older
 * basis is a price the user kept when they skipped a restatement. The composite foreign key keeps
 * a basis to a restatement of the same owner and security.
 *
 * `fetched_at` is when the bank last confirmed the value: an upload sets it on the prices it
 * writes and on those it sends again unchanged, but not on a differing close it holds back.
 * The server writes every timestamp of these tables (fetched_at, the detection times, applied_at)
 * as the time it took a per-owner lock, not as now(), which is the start of the transaction and
 * can run backwards across two overlapping uploads. So the restatements an upload records and
 * the prices it writes carry the same time, and detection order is the order of first_detected_at.
 * The column defaults are a fallback only. created_at and updated_at deliberately stay on now():
 * they record the row's own history, not the order of uploads.
 *
 * The unique constraint also serves the read the table exists for, the last price of a security
 * on or before a date (an index scan on owner, key and date, backwards). It leads with owner_id,
 * so it covers the owner lookups too and the table has no separate owner index.
 *
 * RLS of both tables follows `2026-08-23T10-00-00.rls-scope-securities-tables`.
 */
export default {
  name: '2026-12-15T10-00-00.add-poalim-security-prices-table.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.poalim_security_price_restatements (
      id                  UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id            UUID        NOT NULL
                                      REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,

      security_key        TEXT        NOT NULL,

      first_detected_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_detected_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      first_changed_date  DATE        NOT NULL,
      last_changed_date   DATE        NOT NULL,
      changed_count       INTEGER     NOT NULL,
      changes             JSONB       NOT NULL,
      implied_ratio       NUMERIC,
      applied_at          TIMESTAMPTZ,

      created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

      CONSTRAINT poalim_security_price_restatements_changed_range_check
        CHECK (first_changed_date <= last_changed_date),
      CONSTRAINT poalim_security_price_restatements_changed_count_check
        CHECK (changed_count > 0),
      -- The target of the composite foreign key of poalim_security_prices.basis_restatement_id
      CONSTRAINT poalim_security_price_restatements_id_owner_key_unique
        UNIQUE (id, owner_id, security_key)
    );

    COMMENT ON TABLE accounter_schema.poalim_security_price_restatements IS
      'Rewrites of a security price history sent by the bank, held until the user applies them. Closed ones are kept. A security can have several open ones: the bank can rewrite again before the user decides';

    COMMENT ON COLUMN accounter_schema.poalim_security_price_restatements.first_detected_at IS
      'When the rewrite was first detected. Prices the detecting upload wrote carry the same fetched_at';

    COMMENT ON COLUMN accounter_schema.poalim_security_price_restatements.last_detected_at IS
      'When an upload last found differing prices of the security while this restatement was open. The only column re-detection changes';

    COMMENT ON COLUMN accounter_schema.poalim_security_price_restatements.first_changed_date IS
      'The earliest date found differing on first detection';

    COMMENT ON COLUMN accounter_schema.poalim_security_price_restatements.last_changed_date IS
      'The latest date found differing on first detection';

    COMMENT ON COLUMN accounter_schema.poalim_security_price_restatements.changed_count IS
      'How many dates differed on first detection, even where changes holds fewer';

    COMMENT ON COLUMN accounter_schema.poalim_security_price_restatements.changes IS
      'The dates that differed on first detection, oldest first, at most 50: an array of objects with date, storedPrice and newPrice';

    COMMENT ON COLUMN accounter_schema.poalim_security_price_restatements.implied_ratio IS
      'The median of new price divided by stored price over the dates that differed on first detection';

    COMMENT ON COLUMN accounter_schema.poalim_security_price_restatements.applied_at IS
      'When the user applied the restatement and the history was replaced. NULL while open';

    -- The restatements of a security, open or closed; it leads with owner_id, so it also serves
    -- the owner lookups.
    CREATE INDEX IF NOT EXISTS poalim_security_price_restatements_owner_key_idx
      ON accounter_schema.poalim_security_price_restatements (owner_id, security_key);

    ALTER TABLE accounter_schema.poalim_security_price_restatements ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.poalim_security_price_restatements FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.poalim_security_price_restatements;
    CREATE POLICY tenant_isolation ON accounter_schema.poalim_security_price_restatements
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.poalim_security_price_restatements;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.poalim_security_price_restatements
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.poalim_security_price_restatements;
    CREATE POLICY tenant_isolation_update ON accounter_schema.poalim_security_price_restatements
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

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
      basis_restatement_id UUID,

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
        UNIQUE (owner_id, security_key, price_date),
      CONSTRAINT poalim_security_prices_basis_restatement_fkey
        FOREIGN KEY (basis_restatement_id, owner_id, security_key)
        REFERENCES accounter_schema.poalim_security_price_restatements (id, owner_id, security_key)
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
      'When the bank last confirmed the value: set when it is written, and again when a later upload sends the same value. A differing HISTORY close held back as a restatement leaves it as it is';

    COMMENT ON COLUMN accounter_schema.poalim_security_prices.basis_restatement_id IS
      'The newest restatement of the security when the price was written, open or applied. NULL if it had none';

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
