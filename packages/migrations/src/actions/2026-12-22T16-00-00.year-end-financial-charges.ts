import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `year_end_financial_charges`: which charge is a business's year-end financial charge of each kind
 * and period (#5849). Step 4 of the annual audit reads its slots from here, and the generate
 * mutations refuse a slot that already has a row.
 *
 * - `charge_id`: the charge, at most one slot each (primary key). `(owner_id, charge_id)` references
 *   the charge's `(owner_id, id)`, so a row stays in its charge's business; deleting the charge
 *   frees its slot (ON DELETE CASCADE).
 * - `kind`: the slot, named as the GraphQL enum `YearEndFinancialChargeKind`.
 * - `period`: the revaluation date for `REVALUATION`, December 31 of the year for every other kind
 *   (`year_end_financial_charges_period_check`).
 * - `year_end_financial_charges_slot_unique`: one charge per business, kind and period.
 *
 * Backfill: an existing FINANCIAL charge is registered when it was created with the tax category
 * the business's admin context sets for a kind, its description names the period (the first
 * yyyy-mm-dd date for a revaluation, the first four-digit year from 2000 for the others, as the
 * ledger generators read them), and it is the only such charge of that slot. A slot with several
 * is left empty: the annual audit lists them, and `assignYearEndFinancialCharge` registers the one
 * kept. The output says how many were registered and how many slots were left.
 *
 * The backfill reads `charges` and `businesses_admin` with no tenant session, so FORCE RLS is
 * lifted on them for the migration's duration (see `2026-12-12T12-00-00.one-business-start-date`).
 * The migrator runs each migration in one transaction, so no other session sees them without it.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.year_end_financial_charges;`
 */
export default {
  name: '2026-12-22T16-00-00.year-end-financial-charges.sql',
  run: async ({ connection }) => {
    await connection.query(sql.unsafe`
      CREATE TABLE IF NOT EXISTS accounter_schema.year_end_financial_charges
      (
          charge_id  uuid                      NOT NULL
              CONSTRAINT year_end_financial_charges_pk PRIMARY KEY,
          owner_id   uuid                      NOT NULL,
          kind       text                      NOT NULL
              CONSTRAINT year_end_financial_charges_kind_check CHECK (kind IN (
                  'REVALUATION',
                  'BANK_DEPOSITS_REVALUATION',
                  'TAX_EXPENSES',
                  'DEPRECIATION',
                  'RECOVERY_RESERVE',
                  'VACATION_RESERVE',
                  'SECURITIES_FAIR_VALUE'
              )),
          period     date                      NOT NULL,
          created_at timestamptz DEFAULT now() NOT NULL,
          CONSTRAINT year_end_financial_charges_period_check
              CHECK (kind = 'REVALUATION'
                  OR (EXTRACT(MONTH FROM period) = 12 AND EXTRACT(DAY FROM period) = 31)),
          CONSTRAINT year_end_financial_charges_slot_unique UNIQUE (owner_id, kind, period),
          CONSTRAINT year_end_financial_charges_charge_fk
              FOREIGN KEY (owner_id, charge_id)
                  REFERENCES accounter_schema.charges (owner_id, id)
                  ON DELETE CASCADE
      )
    `);

    // tenant isolation, as every tenant table has it (see `2026-12-20T10-02-00.rls-discussion-tables`)
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.year_end_financial_charges ENABLE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.year_end_financial_charges
    `);
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation ON accounter_schema.year_end_financial_charges
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id())
    `);
    for (const command of ['delete', 'update'] as const) {
      await connection.query(
        sql.unsafe`DROP POLICY IF EXISTS ${sql.identifier([`tenant_isolation_${command}`])} ON accounter_schema.year_end_financial_charges`,
      );
    }
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation_delete ON accounter_schema.year_end_financial_charges
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id())
    `);
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation_update ON accounter_schema.year_end_financial_charges
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id())
    `);

    // The backfill runs with no tenant session, so FORCE RLS would hide every row from it.
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.charges NO FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin NO FORCE ROW LEVEL SECURITY
    `);

    // Regular expressions use [0-9] and the word bounds [[:<:]] and [[:>:]] rather than
    // backslash escapes, which a template literal would change.
    const [counts] = (await connection.any(sql.unsafe`
      WITH settings AS (
        SELECT ba.id AS owner_id, k.kind, k.tax_category_id
        FROM accounter_schema.businesses_admin ba
        CROSS JOIN LATERAL (VALUES
          ('REVALUATION', ba.exchange_rate_revaluation_tax_category_id),
          ('BANK_DEPOSITS_REVALUATION', ba.bank_deposit_interest_income_tax_category_id),
          ('TAX_EXPENSES', ba.tax_expenses_tax_category_id),
          ('DEPRECIATION', ba.accumulated_depreciation_tax_category_id),
          ('RECOVERY_RESERVE', ba.recovery_reserve_tax_category_id),
          ('VACATION_RESERVE', ba.vacation_reserve_tax_category_id),
          ('SECURITIES_FAIR_VALUE',
            CASE
              WHEN pg_input_is_valid(
                ba.securities_context #>> '{taxCategories,foreignSecuritiesFairValueAdjustment}',
                'uuid'
              )
              THEN (ba.securities_context #>> '{taxCategories,foreignSecuritiesFairValueAdjustment}')::uuid
            END)
        ) AS k(kind, tax_category_id)
        WHERE k.tax_category_id IS NOT NULL
      ),
      described AS (
        SELECT
          c.id AS charge_id,
          c.owner_id,
          s.kind,
          substring(c.user_description FROM '[[:<:]][0-9]{4}-[0-9]{2}-[0-9]{2}[[:>:]]') AS date_text,
          substring(c.user_description FROM '[[:<:]][0-9]{4}[[:>:]]') AS year_text
        FROM accounter_schema.charges c
        JOIN settings s ON s.owner_id = c.owner_id AND s.tax_category_id = c.tax_category_id
        WHERE c.type = 'FINANCIAL'
      ),
      candidates AS (
        SELECT
          charge_id,
          owner_id,
          kind,
          CASE
            WHEN kind = 'REVALUATION' THEN
              CASE WHEN pg_input_is_valid(date_text, 'date') THEN date_text::date END
            WHEN year_text::int >= 2000 THEN make_date(year_text::int, 12, 31)
          END AS period
        FROM described
      ),
      counted AS (
        SELECT
          *,
          count(*) OVER (PARTITION BY charge_id) AS kinds_of_charge,
          count(*) OVER (PARTITION BY owner_id, kind, period) AS charges_of_slot
        FROM candidates
        WHERE period IS NOT NULL
      ),
      registered AS (
        INSERT INTO accounter_schema.year_end_financial_charges (charge_id, owner_id, kind, period)
        SELECT charge_id, owner_id, kind, period
        FROM counted
        WHERE kinds_of_charge = 1 AND charges_of_slot = 1
        ON CONFLICT DO NOTHING
        RETURNING 1
      )
      SELECT
        (SELECT count(*) FROM registered) AS registered,
        (SELECT count(DISTINCT (owner_id, kind, period)) FROM counted WHERE charges_of_slot > 1)
          AS ambiguous_slots
    `)) as unknown as { registered: number | string; ambiguous_slots: number | string }[];
    console.log(
      `year-end financial charges: ${counts?.registered ?? 0} charge(s) registered; ${counts?.ambiguous_slots ?? 0} slot(s) with more than one charge left for assignYearEndFinancialCharge.`,
    );

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.charges FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.year_end_financial_charges FORCE ROW LEVEL SECURITY
    `);
  },
} satisfies MigrationExecutor;
