import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * A security's market price per unit on a date, entered by hand (usually the year-end price from
 * the bank's annual portfolio statement). The year-end securities fair value charge measures each
 * Marketable holding at its 31/12 price here, in place of the bank's market price
 * (`poalim_security_prices`), which it falls back on when none was entered.
 *
 * Row level security matches the other securities tables after
 * `2026-08-23T10-00-00.rls-scope-securities-tables`: reads follow the request's business scope,
 * writes stay on the single write target.
 */
export default {
  name: '2026-12-18T12-00-00.security-prices.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.security_prices (
      id                    UUID        NOT NULL DEFAULT uuidv7()
                                        CONSTRAINT security_prices_pk PRIMARY KEY,
      owner_id              UUID        NOT NULL
                                        CONSTRAINT security_prices_owner_id_fk
                                          REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      security_business_id  UUID        NOT NULL
                                        CONSTRAINT security_prices_businesses_securities_id_fk
                                          REFERENCES accounter_schema.businesses_securities (id) ON DELETE CASCADE,
      date                  DATE        NOT NULL,
      price                 NUMERIC     NOT NULL
                                        CONSTRAINT security_prices_price_non_negative CHECK (price >= 0),
      currency              accounter_schema.currency NOT NULL,
      created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- for a database that created the table with an earlier draft of this migration
    ALTER TABLE accounter_schema.security_prices ALTER COLUMN id SET DEFAULT uuidv7();

    COMMENT ON TABLE accounter_schema.security_prices IS
      'A security''s market price per unit on a date, entered by hand; the year-end fair value charge reads the 31/12 price';

    CREATE UNIQUE INDEX IF NOT EXISTS security_prices_security_date_uindex
      ON accounter_schema.security_prices (security_business_id, date);

    CREATE INDEX IF NOT EXISTS security_prices_owner_date_idx
      ON accounter_schema.security_prices (owner_id, date);

    DROP TRIGGER IF EXISTS update_security_prices_updated_at ON accounter_schema.security_prices;
    CREATE TRIGGER update_security_prices_updated_at
      BEFORE UPDATE ON accounter_schema.security_prices
      FOR EACH ROW EXECUTE FUNCTION accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.security_prices ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.security_prices FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.security_prices;
    CREATE POLICY tenant_isolation ON accounter_schema.security_prices
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.security_prices;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.security_prices
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.security_prices;
    CREATE POLICY tenant_isolation_update ON accounter_schema.security_prices
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
