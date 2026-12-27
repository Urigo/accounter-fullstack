import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Past values of the classification the yearly reports are computed from, so a classification can
 * change from a tax year on and leave the earlier years as they were reported.
 *
 * The columns themselves stay the value in force for the latest period:
 * `financial_entities.sort_code` and `irs_code`, `tax_categories.tax_excluded`,
 * `sort_codes.tax_treatment` and `default_irs_code`. A history row says that for the tax years up to
 * and including `until_year` (and after the `until_year` of the row before it, of the same subject
 * and field) the value was another one. No rows means the column applies to every year, which is
 * how every existing entity and sort code starts: there is nothing to backfill.
 *
 * - `financial_entity_classification_history`: `SORT_CODE` and `IRS_CODE` keep the value in
 *   `int_value` (a NULL IRS code is "follows the default IRS code of its sort code"),
 *   `TAX_EXCLUDED` in `bool_value`.
 * - `sort_code_classification_history`: `TAX_TREATMENT` in `tax_treatment` (NULL is no treatment),
 *   `DEFAULT_IRS_CODE` in `int_value`.
 * - `financial_entity_sort_code_at(entity, year)`: the sort code of an entity in a tax year, for
 *   the queries that classify ledger records in SQL.
 *
 * RLS follows `2026-12-22T12-00-00.shaam-6111-settings`.
 */
export default {
  name: '2026-12-26T10-00-00.classification-history.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.financial_entity_classification_history (
      id                  UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id            UUID        NOT NULL
                          CONSTRAINT financial_entity_classification_history_owner_id_fk
                            REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      financial_entity_id UUID        NOT NULL
                          CONSTRAINT financial_entity_classification_history_entity_fk
                            REFERENCES accounter_schema.financial_entities (id) ON DELETE CASCADE,
      field               TEXT        NOT NULL
                          CONSTRAINT financial_entity_classification_history_field_check
                            CHECK (field IN ('SORT_CODE', 'IRS_CODE', 'TAX_EXCLUDED')),
      until_year          SMALLINT    NOT NULL,
      int_value           INTEGER     NULL,
      bool_value          BOOLEAN     NULL,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT financial_entity_classification_history_period_key
        UNIQUE (financial_entity_id, field, until_year)
    );

    COMMENT ON TABLE accounter_schema.financial_entity_classification_history IS
      'Past sort code, IRS code and tax-excluded flag of a financial entity: the value for the tax years up to until_year. The current value is on the entity itself';

    CREATE INDEX IF NOT EXISTS financial_entity_classification_history_owner_id_idx
      ON accounter_schema.financial_entity_classification_history (owner_id);

    CREATE TABLE IF NOT EXISTS accounter_schema.sort_code_classification_history (
      id            UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id      UUID        NOT NULL,
      sort_code_key INTEGER     NOT NULL,
      field         TEXT        NOT NULL
                    CONSTRAINT sort_code_classification_history_field_check
                      CHECK (field IN ('TAX_TREATMENT', 'DEFAULT_IRS_CODE')),
      until_year    SMALLINT    NOT NULL,
      tax_treatment accounter_schema.sort_code_tax_treatment NULL,
      int_value     INTEGER     NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT sort_code_classification_history_sort_code_fk
        FOREIGN KEY (sort_code_key, owner_id)
        REFERENCES accounter_schema.sort_codes (key, owner_id) ON DELETE CASCADE,
      CONSTRAINT sort_code_classification_history_period_key
        UNIQUE (owner_id, sort_code_key, field, until_year)
    );

    COMMENT ON TABLE accounter_schema.sort_code_classification_history IS
      'Past tax treatment and default IRS code of a sort code: the value for the tax years up to until_year. The current value is on the sort code itself';

    ALTER TABLE accounter_schema.financial_entity_classification_history ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.financial_entity_classification_history FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation
      ON accounter_schema.financial_entity_classification_history;
    CREATE POLICY tenant_isolation ON accounter_schema.financial_entity_classification_history
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete
      ON accounter_schema.financial_entity_classification_history;
    CREATE POLICY tenant_isolation_delete
      ON accounter_schema.financial_entity_classification_history
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update
      ON accounter_schema.financial_entity_classification_history;
    CREATE POLICY tenant_isolation_update
      ON accounter_schema.financial_entity_classification_history
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    ALTER TABLE accounter_schema.sort_code_classification_history ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.sort_code_classification_history FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.sort_code_classification_history;
    CREATE POLICY tenant_isolation ON accounter_schema.sort_code_classification_history
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete
      ON accounter_schema.sort_code_classification_history;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.sort_code_classification_history
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update
      ON accounter_schema.sort_code_classification_history;
    CREATE POLICY tenant_isolation_update ON accounter_schema.sort_code_classification_history
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    CREATE OR REPLACE FUNCTION accounter_schema.financial_entity_sort_code_at(
      entity_id UUID,
      tax_year INTEGER
    ) RETURNS INTEGER
      LANGUAGE sql
      STABLE
    AS $$
      SELECT COALESCE(
        (
          SELECT h.int_value
          FROM accounter_schema.financial_entity_classification_history h
          WHERE h.financial_entity_id = entity_id
            AND h.field = 'SORT_CODE'
            AND h.until_year >= tax_year
          ORDER BY h.until_year
          LIMIT 1
        ),
        (
          SELECT fe.sort_code
          FROM accounter_schema.financial_entities fe
          WHERE fe.id = entity_id
        )
      );
    $$;

    COMMENT ON FUNCTION accounter_schema.financial_entity_sort_code_at(UUID, INTEGER) IS
      'The sort code of a financial entity in a tax year: the past value that covers the year, or else the current one';
  `,
} satisfies MigrationExecutor;
