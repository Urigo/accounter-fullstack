import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Which NetSuite record is which record in Accounter. One row per NetSuite record, keyed by the
 * owner, the NetSuite account and the record:
 *
 * - `employee`: the business of a NetSuite employee, so that the employee can travel, submit
 *   expenses and be paid back.
 * - `travel_record`: a Travel Record of the Israeli localization, which is one employee on one
 *   trip. `business_trip_id` is the trip and `business_id` the traveller. An Accounter trip has as
 *   many of them as it has travellers.
 * - `expense_line`: a line of an expense report or a journal entry that became an employee expense
 *   (`<transaction id>:<line>`). The row stays when the expense is deleted, so that a line is never
 *   brought in twice.
 * - `cost_line`: a line of a bill or a journal entry with a Travel Record, which the company paid
 *   (`<transaction id>:<line>`). `trip_expense_id` is the trip expense it became, and is emptied
 *   when a person deletes that expense, so that it does not come back.
 *
 * RLS follows `2026-12-03T12-00-00.add-payoneer-transactions` (reads across the request's business
 * scope, writes on the write target only).
 */
export default {
  name: '2026-12-31T12-30-00.netsuite-links.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_links (
      id                  UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id            UUID        NOT NULL
                                      REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      netsuite_account_id TEXT        NOT NULL,
      record_type         TEXT        NOT NULL,
      netsuite_id         TEXT        NOT NULL,

      business_id         UUID        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      business_trip_id    UUID        REFERENCES accounter_schema.business_trips (id) ON DELETE CASCADE,
      trip_expense_id     UUID        REFERENCES accounter_schema.business_trips_transactions (id) ON DELETE SET NULL,

      created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

      CONSTRAINT netsuite_links_natural_key
        UNIQUE (owner_id, netsuite_account_id, record_type, netsuite_id),
      CONSTRAINT netsuite_links_record_type_check CHECK (
        record_type IN ('employee', 'travel_record', 'expense_line', 'cost_line')
      ),
      CONSTRAINT netsuite_links_employee_check CHECK (
        record_type <> 'employee' OR business_id IS NOT NULL
      ),
      CONSTRAINT netsuite_links_travel_record_check CHECK (
        record_type <> 'travel_record' OR (business_trip_id IS NOT NULL AND business_id IS NOT NULL)
      )
    );

    COMMENT ON TABLE accounter_schema.netsuite_links IS
      'Which NetSuite record (employee, Travel Record, line of a transaction) is which record in Accounter';

    CREATE INDEX IF NOT EXISTS netsuite_links_trip_expense_id_idx
      ON accounter_schema.netsuite_links (trip_expense_id) WHERE trip_expense_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS netsuite_links_business_id_idx
      ON accounter_schema.netsuite_links (business_id) WHERE business_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS netsuite_links_business_trip_id_idx
      ON accounter_schema.netsuite_links (business_trip_id) WHERE business_trip_id IS NOT NULL;
    -- a traveller has one Travel Record per trip in an account
    CREATE UNIQUE INDEX IF NOT EXISTS netsuite_links_traveller_uindex
      ON accounter_schema.netsuite_links (owner_id, netsuite_account_id, business_trip_id, business_id)
      WHERE record_type = 'travel_record';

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
