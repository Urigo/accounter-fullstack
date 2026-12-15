import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * What each NetSuite record became in Accounter, written by `syncNetSuiteExpenseReports`.
 *
 * One row per NetSuite record, keyed by the owner, the NetSuite account and the record:
 *
 * - `employee`: the business created for (or linked to) a NetSuite employee, so the employee can be
 *   a trip attendee and the creditor of the invoice generated for an expense they paid.
 * - `expense_category`: the business trip expense category a NetSuite expense category maps to.
 *   Null means the category is not a travel expense, and its lines stay out of trips.
 * - `travel_record` / `expense_report`: the business trip created for a Travel Record (Israeli localization), or
 *   for an expense report whose lines have no Travel Record.
 * - `expense_line`: the charge created for one expense report line (`<report id>:<line>`). The row
 *   stays when the charge is deleted (`charge_id` turns null), so a line is never synced twice.
 *
 * RLS follows `2026-12-03T12-00-00.add-payoneer-transactions` (reads across the request's business
 * scope, writes on the write target only).
 */
export default {
  name: '2026-12-19T12-00-00.netsuite-links.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_links (
      id                    UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id              UUID        NOT NULL
                                        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      netsuite_account_id   TEXT        NOT NULL,
      record_type           TEXT        NOT NULL,
      netsuite_id           TEXT        NOT NULL,

      business_id           UUID        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      business_trip_id      UUID        REFERENCES accounter_schema.business_trips (id) ON DELETE CASCADE,
      trip_expense_category accounter_schema.business_trip_transaction_type,
      charge_id             UUID        REFERENCES accounter_schema.charges (id) ON DELETE SET NULL,

      created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

      CONSTRAINT netsuite_links_natural_key
        UNIQUE (owner_id, netsuite_account_id, record_type, netsuite_id),
      CONSTRAINT netsuite_links_record_type_check CHECK (
        record_type IN ('employee', 'expense_category', 'travel_record', 'expense_report', 'expense_line')
      ),
      CONSTRAINT netsuite_links_employee_check CHECK (
        record_type <> 'employee' OR business_id IS NOT NULL
      ),
      CONSTRAINT netsuite_links_trip_check CHECK (
        record_type NOT IN ('travel_record', 'expense_report') OR business_trip_id IS NOT NULL
      )
    );

    COMMENT ON TABLE accounter_schema.netsuite_links IS
      'What each synced NetSuite record (employee, expense category, trip, expense line) became in Accounter';

    CREATE INDEX IF NOT EXISTS netsuite_links_owner_id_idx
      ON accounter_schema.netsuite_links (owner_id);
    CREATE INDEX IF NOT EXISTS netsuite_links_business_id_idx
      ON accounter_schema.netsuite_links (business_id) WHERE business_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS netsuite_links_business_trip_id_idx
      ON accounter_schema.netsuite_links (business_trip_id) WHERE business_trip_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS netsuite_links_charge_id_idx
      ON accounter_schema.netsuite_links (charge_id) WHERE charge_id IS NOT NULL;

    ALTER TABLE accounter_schema.netsuite_links ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.netsuite_links FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.netsuite_links;
    CREATE POLICY tenant_isolation ON accounter_schema.netsuite_links
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.netsuite_links;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.netsuite_links
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.netsuite_links;
    CREATE POLICY tenant_isolation_update ON accounter_schema.netsuite_links
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
