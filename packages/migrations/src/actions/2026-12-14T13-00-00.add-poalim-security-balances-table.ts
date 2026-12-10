import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The bank's own figures for each security a Bank Hapoalim securities account holds, one row per
 * holding per day (`account/view`, `View.Account.AccountPosition.Balance`).
 *
 * The server derives a holding's units from the ingested executions alone. These rows are what
 * the bank itself says is held, so the two can be compared: a missing or misread execution (a
 * split booked in an odd way, say) shows up as a difference instead of a silently wrong position.
 *
 * The figures move during the trading day, so only the latest scrape of each day is kept per
 * holding: an upload never overwrites a row with an older scrape. Each upload carries an
 * account's full list, so a holding missing from a newer scrape of the same day was sold during
 * that day and its row is removed. Rows of earlier days are never removed: a holding the bank
 * stops listing simply has no row on later days.
 *
 * `security_key` is Poalim's key, the same as `poalim_securities.security_key` and
 * `poalim_securities_transactions.security`. RLS follows
 * `2026-08-23T10-00-00.rls-scope-securities-tables`.
 */
export default {
  name: '2026-12-14T13-00-00.add-poalim-security-balances-table.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.poalim_security_balances (
      id                    UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id              UUID        NOT NULL
                                        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,

      -- the securities account the holding is in
      bank_number           INTEGER     NOT NULL,
      branch_number         INTEGER     NOT NULL,
      account_number        INTEGER     NOT NULL,

      -- Balance.EquityNumber
      security_key          TEXT        NOT NULL,

      -- the tenant's calendar day of scraped_at
      as_of_date            DATE        NOT NULL,
      scraped_at            TIMESTAMPTZ NOT NULL,

      -- Balance.OnlineNV and Balance.MorningNV
      units                 NUMERIC     NOT NULL,
      morning_units         NUMERIC,
      -- Balance.LastRate and Balance.BaseRate, in the security's own price units
      last_rate             NUMERIC,
      base_rate             NUMERIC,
      -- Balance.OnlineVL (in currency_code) and Balance.OnlineNisVL
      value                 NUMERIC,
      value_ils             NUMERIC,
      -- Balance.AveragePrice (per unit, in the price units) and Balance.AveragePriceVL (total)
      average_price         NUMERIC,
      average_price_value   NUMERIC,

      -- Balance.CurrencyCode, Balance.Source (TA or FN), Balance.SubAccount, Balance.DelayInMin
      currency_code         TEXT,
      source                TEXT,
      sub_account           TEXT,
      delay_in_min          INTEGER,

      created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

      CONSTRAINT poalim_security_balances_natural_key
        UNIQUE (owner_id, bank_number, branch_number, account_number, security_key, as_of_date)
    );

    COMMENT ON TABLE accounter_schema.poalim_security_balances IS
      'Bank Hapoalim per-holding securities balances, the last scrape of each day, as the bank reports them';

    COMMENT ON COLUMN accounter_schema.poalim_security_balances.last_rate IS
      'In the security''s own price units: may be cents, agorot or percent of face value, so not a money amount';

    COMMENT ON COLUMN accounter_schema.poalim_security_balances.average_price IS
      'The bank''s split-adjusted average cost per unit, in the same price units as last_rate';

    CREATE INDEX IF NOT EXISTS poalim_security_balances_owner_id_idx
      ON accounter_schema.poalim_security_balances (owner_id);

    CREATE INDEX IF NOT EXISTS poalim_security_balances_account_date_idx
      ON accounter_schema.poalim_security_balances (owner_id, bank_number, branch_number, account_number, as_of_date);

    ALTER TABLE accounter_schema.poalim_security_balances ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.poalim_security_balances FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.poalim_security_balances;
    CREATE POLICY tenant_isolation ON accounter_schema.poalim_security_balances
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.poalim_security_balances;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.poalim_security_balances
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.poalim_security_balances;
    CREATE POLICY tenant_isolation_update ON accounter_schema.poalim_security_balances
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
