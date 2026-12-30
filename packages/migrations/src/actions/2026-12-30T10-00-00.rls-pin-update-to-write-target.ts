import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Pins UPDATE to the write-target business on the tenant tables that predate the restrictive
 * `tenant_isolation_update` policy (issue #4379, part B).
 *
 * These tables carry the permissive `tenant_isolation` policy (`USING` = the request's read scope,
 * `WITH CHECK` = the single write target) and a restrictive `tenant_isolation_delete`. For an
 * UPDATE Postgres takes the rows it may touch from `USING` and checks only the new row against
 * `WITH CHECK`. So a request whose read scope spans businesses A and B, writing to A, could run
 * `UPDATE ... SET owner_id = A` on a row of B: the row is in scope, and the new row belongs to A.
 * The row moved out of B. The restrictive policy below makes the row an UPDATE starts from belong
 * to the write target as well, as every table created since `2026-08-23` already does. It is
 * per-command, because a restrictive FOR ALL would narrow SELECT too.
 *
 * What changes for a request: an UPDATE, a `SELECT ... FOR UPDATE / FOR SHARE` and the update arm
 * of an `ON CONFLICT DO UPDATE` no longer reach a row of another business in the read scope. The
 * first two match no row, the third raises an RLS error. Before, the UPDATE raised unless it also
 * changed `owner_id`.
 *
 * `financial_entities` gets a policy of its own:
 *
 * - A new tenant's root entity is inserted with `owner_id` NULL, because `businesses` does not
 *   exist yet, and is then updated to own itself (`bootstrapNewClient`, `seedAdminCore`). `NULL =
 *   <id>` is not true, so the plain policy would make that UPDATE match no row and leave the
 *   tenant's root entity without an owner. `USING` therefore also admits the request's own root
 *   entity while it has no owner.
 * - Its permissive `allow_bootstrap_root` policy accepts a new row whose `id` is the current
 *   business whatever its `owner_id`, so a tenant could hand its root entity to another business.
 *   `WITH CHECK` closes that: an updated row belongs to the write target.
 */

/** Every legacy tenant table but `financial_entities`. All exist in every database. */
const TABLES = [
  'annual_audit_step_status',
  'business_tax_category_match',
  'business_trip_charges',
  'business_trips',
  'business_trips_attendees',
  'business_trips_employee_payments',
  'business_trips_transactions',
  'business_trips_transactions_accommodations',
  'business_trips_transactions_car_rental',
  'business_trips_transactions_flights',
  'business_trips_transactions_match',
  'business_trips_transactions_other',
  'business_trips_transactions_tns',
  'businesses',
  'businesses_admin',
  'charge_balance_cancellation',
  'charge_spread',
  'charge_tags',
  'charge_unbalanced_ledger_businesses',
  'charges',
  'charges_bank_deposits',
  'clients',
  'clients_contracts',
  'corporate_tax_variables',
  'deel_invoices',
  'deel_workers',
  'depreciation',
  'dividends',
  'documents',
  'documents_issued',
  'dynamic_report_templates',
  'employees',
  'financial_accounts',
  'financial_accounts_tax_categories',
  'financial_bank_accounts',
  'ledger_records',
  'misc_expenses',
  'pcn874',
  'pension_funds',
  'salaries',
  'sort_codes',
  'tags',
  'tax_categories',
  'transactions',
] as const;

export default {
  name: '2026-12-30T10-00-00.rls-pin-update-to-write-target.sql',
  run: async ({ connection }) => {
    for (const table of TABLES) {
      await connection.query(
        sql.unsafe`DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.${sql.identifier([table])}`,
      );

      await connection.query(
        sql.unsafe`
          CREATE POLICY tenant_isolation_update ON accounter_schema.${sql.identifier([table])}
          AS RESTRICTIVE
          FOR UPDATE
          USING (owner_id = accounter_schema.get_current_business_id())
        `,
      );
    }

    await connection.query(
      sql.unsafe`DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.financial_entities`,
    );

    await connection.query(
      sql.unsafe`
        CREATE POLICY tenant_isolation_update ON accounter_schema.financial_entities
        AS RESTRICTIVE
        FOR UPDATE
        USING (
          owner_id = accounter_schema.get_current_business_id()
          OR (owner_id IS NULL AND id = accounter_schema.get_current_business_id())
        )
        WITH CHECK (owner_id = accounter_schema.get_current_business_id())
      `,
    );
  },
} satisfies MigrationExecutor;
