import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `ledger_year_end_balances`: each account's balance on 31 December of a year, frozen when the
 * ledger lock reaches that day. Step 3 of the next year's annual audit compares these figures with
 * the books' closing balances of the same day, so an entry made in a locked year after it was
 * locked shows as a difference.
 *
 * - `balances`: `{ entityId: balance }`, the balance as the ledger keeps it (credit minus debit,
 *   local currency, every record with an invoice date on or before 31 December, year-end
 *   revaluation included), rounded to agorot. An account whose balance is zero is left out.
 * - `ledger_lock`: the lock date that froze them, which can be later than 31 December.
 * - One row per business and year. Locking through the same 31 December again, after the ledger was
 *   reopened before it, replaces the row: the year was signed off again.
 *
 * Tenant isolation is the same as `2026-12-20T10-02-00.rls-discussion-tables`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.ledger_year_end_balances;`
 */
export default {
  name: '2026-12-23T12-00-00.ledger-year-end-balances.sql',
  run: async ({ connection }) => {
    await connection.query(sql.unsafe`
      CREATE TABLE IF NOT EXISTS accounter_schema.ledger_year_end_balances
      (
          owner_id    uuid                      NOT NULL
              CONSTRAINT ledger_year_end_balances_businesses_id_fk
                  REFERENCES accounter_schema.businesses
                  ON DELETE CASCADE,
          year        smallint                  NOT NULL,
          balances    jsonb                     NOT NULL,
          ledger_lock date                      NOT NULL,
          captured_at timestamptz DEFAULT now() NOT NULL,
          CONSTRAINT ledger_year_end_balances_pk PRIMARY KEY (owner_id, year),
          CONSTRAINT ledger_year_end_balances_lock_check
              CHECK (ledger_lock >= make_date(year, 12, 31))
      )
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.ledger_year_end_balances ENABLE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.ledger_year_end_balances FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.ledger_year_end_balances
    `);
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation ON accounter_schema.ledger_year_end_balances
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id())
    `);
    for (const command of ['delete', 'update'] as const) {
      await connection.query(
        sql.unsafe`DROP POLICY IF EXISTS ${sql.identifier([`tenant_isolation_${command}`])} ON accounter_schema.ledger_year_end_balances`,
      );
    }
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation_delete ON accounter_schema.ledger_year_end_balances
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id())
    `);
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation_update ON accounter_schema.ledger_year_end_balances
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id())
    `);
  },
} satisfies MigrationExecutor;
