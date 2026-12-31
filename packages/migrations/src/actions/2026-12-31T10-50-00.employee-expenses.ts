import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Expenses an employee paid and the business pays back: on a business trip, or in the office.
 *
 * - `employee_expense_types`: the short list an employee picks from, kept by each business. `scope`
 *   says where a type is offered, and `trip_category` which part of a trip it counts as, which is
 *   what decides its tax ceiling. `tax_category_id` is where an expense made in the office is booked;
 *   one made on a trip goes to the tax category of business trips.
 * - `employee_expenses`: one row per expense, from the draft an employee writes to the money they
 *   got back. `source` is `NETSUITE` for a line of an expense report that was entered there.
 *   Approving one books it: `invoice_id` is the invoice from the employee, `charge_id` the charge
 *   that holds it, and `trip_expense_id` the trip expense of an expense made on a trip.
 * - `expense_employees`: what the business keeps about a person for their expenses. `manager_id` is
 *   who approves them before the bookkeeper does; without one they go straight to the bookkeeper.
 *   `user_id` and `invitation_id` are the login of somebody who is not a worker of the payroll: a
 *   worker's own login is in `employees`, and inviting anyone else to enter expenses must not put
 *   them on the payroll.
 *
 * `submitted_by`, `manager_decided_by` and `decided_by` are user ids with no foreign key, as
 * `finalized_by` of `financial_statements`: a user who leaves the business keeps what they did.
 */
export default {
  name: '2026-12-31T10-50-00.employee-expenses.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.employee_expense_types (
      id            UUID        NOT NULL DEFAULT uuidv7()
                    CONSTRAINT employee_expense_types_pk PRIMARY KEY,
      owner_id      UUID        NOT NULL
                    CONSTRAINT employee_expense_types_owner_id_fk
                      REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      name          TEXT        NOT NULL,
      scope         TEXT        NOT NULL DEFAULT 'BOTH',
      trip_category accounter_schema.business_trip_transaction_type,
      tax_category_id UUID
                    CONSTRAINT employee_expense_types_tax_category_id_fk
                      REFERENCES accounter_schema.tax_categories (id) ON DELETE SET NULL,
      needs_receipt BOOLEAN     NOT NULL DEFAULT TRUE,
      is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
      position      INTEGER     NOT NULL DEFAULT 0,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT employee_expense_types_name_unique UNIQUE (owner_id, name),
      CONSTRAINT employee_expense_types_name_check CHECK (btrim(name) <> ''),
      CONSTRAINT employee_expense_types_scope_check CHECK (scope IN ('LOCAL', 'TRIP', 'BOTH')),
      CONSTRAINT employee_expense_types_trip_category_check
        CHECK (scope = 'LOCAL' OR trip_category IS NOT NULL)
    );

    COMMENT ON TABLE accounter_schema.employee_expense_types IS
      'The kinds of expense an employee of the business can submit';

    DROP TRIGGER IF EXISTS set_updated_at ON accounter_schema.employee_expense_types;
    CREATE TRIGGER set_updated_at
      BEFORE UPDATE
      ON accounter_schema.employee_expense_types
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.employee_expense_types ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.employee_expense_types FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.employee_expense_types;
    CREATE POLICY tenant_isolation ON accounter_schema.employee_expense_types
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.employee_expense_types;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.employee_expense_types
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.employee_expense_types;
    CREATE POLICY tenant_isolation_update ON accounter_schema.employee_expense_types
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    CREATE TABLE IF NOT EXISTS accounter_schema.employee_expenses (
      id                       UUID        NOT NULL DEFAULT uuidv7()
                               CONSTRAINT employee_expenses_pk PRIMARY KEY,
      owner_id                 UUID        NOT NULL
                               CONSTRAINT employee_expenses_owner_id_fk
                                 REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      employee_id              UUID        NOT NULL
                               CONSTRAINT employee_expenses_employee_id_fk
                                 REFERENCES accounter_schema.businesses (id),
      business_trip_id         UUID
                               CONSTRAINT employee_expenses_business_trip_id_fk
                                 REFERENCES accounter_schema.business_trips (id),
      type_id                  UUID        NOT NULL
                               CONSTRAINT employee_expenses_type_id_fk
                                 REFERENCES accounter_schema.employee_expense_types (id),

      date                     DATE        NOT NULL,
      amount                   NUMERIC     NOT NULL,
      currency                 accounter_schema.currency NOT NULL,
      vat_amount               NUMERIC,
      merchant                 TEXT,
      description              TEXT,

      nights                   INTEGER,
      flight_class             accounter_schema.flight_class,
      business_class_price_usd NUMERIC,
      rental_days              INTEGER,
      is_fuel                  BOOLEAN     NOT NULL DEFAULT FALSE,

      receipt_file_url         TEXT,
      receipt_image_url        TEXT,
      receipt_hash             TEXT,

      status                   TEXT        NOT NULL DEFAULT 'DRAFT',
      source                   TEXT        NOT NULL DEFAULT 'ACCOUNTER',
      submitted_by             UUID,
      submitted_at             TIMESTAMPTZ,
      manager_decided_by       UUID,
      manager_decided_at       TIMESTAMPTZ,
      decided_by               UUID,
      decided_at               TIMESTAMPTZ,
      rejection_reason         TEXT,
      paid_at                  DATE,

      tax_code_id              TEXT,
      charge_id                UUID
                               CONSTRAINT employee_expenses_charge_id_fk
                                 REFERENCES accounter_schema.charges (id) ON DELETE SET NULL,
      invoice_id               UUID
                               CONSTRAINT employee_expenses_invoice_id_fk
                                 REFERENCES accounter_schema.documents (id) ON DELETE SET NULL,
      trip_expense_id          UUID
                               CONSTRAINT employee_expenses_trip_expense_id_fk
                                 REFERENCES accounter_schema.business_trips_transactions (id) ON DELETE SET NULL,

      created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),

      CONSTRAINT employee_expenses_amount_check CHECK (amount <> 0),
      CONSTRAINT employee_expenses_vat_amount_check CHECK (abs(vat_amount) < abs(amount)),
      CONSTRAINT employee_expenses_nights_check CHECK (nights > 0),
      CONSTRAINT employee_expenses_rental_days_check CHECK (rental_days >= 0),
      CONSTRAINT employee_expenses_business_class_price_check CHECK (business_class_price_usd > 0),
      CONSTRAINT employee_expenses_source_check CHECK (source IN ('ACCOUNTER', 'NETSUITE')),
      CONSTRAINT employee_expenses_status_check
        CHECK (status IN ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'PAID')),
      CONSTRAINT employee_expenses_rejection_check
        CHECK (status <> 'REJECTED' OR rejection_reason IS NOT NULL)
    );

    COMMENT ON TABLE accounter_schema.employee_expenses IS
      'Expenses employees paid, on a business trip or in the office, from draft to reimbursement';
    COMMENT ON COLUMN accounter_schema.employee_expenses.tax_code_id IS
      'The NetSuite tax code a bookkeeper chose for this expense, in place of the one its type maps to';

    CREATE INDEX IF NOT EXISTS employee_expenses_owner_status_date_idx
      ON accounter_schema.employee_expenses (owner_id, status, date DESC);
    CREATE INDEX IF NOT EXISTS employee_expenses_employee_date_idx
      ON accounter_schema.employee_expenses (employee_id, date);
    CREATE INDEX IF NOT EXISTS employee_expenses_receipt_hash_idx
      ON accounter_schema.employee_expenses (owner_id, receipt_hash) WHERE receipt_hash IS NOT NULL;
    CREATE INDEX IF NOT EXISTS employee_expenses_business_trip_id_idx
      ON accounter_schema.employee_expenses (business_trip_id) WHERE business_trip_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS employee_expenses_type_id_idx
      ON accounter_schema.employee_expenses (type_id);
    CREATE INDEX IF NOT EXISTS employee_expenses_charge_id_idx
      ON accounter_schema.employee_expenses (charge_id) WHERE charge_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS employee_expenses_invoice_id_unique
      ON accounter_schema.employee_expenses (invoice_id) WHERE invoice_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS employee_expenses_trip_expense_id_idx
      ON accounter_schema.employee_expenses (trip_expense_id) WHERE trip_expense_id IS NOT NULL;

    DROP TRIGGER IF EXISTS set_updated_at ON accounter_schema.employee_expenses;
    CREATE TRIGGER set_updated_at
      BEFORE UPDATE
      ON accounter_schema.employee_expenses
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.employee_expenses ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.employee_expenses FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.employee_expenses;
    CREATE POLICY tenant_isolation ON accounter_schema.employee_expenses
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.employee_expenses;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.employee_expenses
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.employee_expenses;
    CREATE POLICY tenant_isolation_update ON accounter_schema.employee_expenses
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    CREATE TABLE IF NOT EXISTS accounter_schema.expense_employees (
      employee_id   UUID        NOT NULL
                    CONSTRAINT expense_employees_pk PRIMARY KEY
                    CONSTRAINT expense_employees_employee_id_fk
                      REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      owner_id      UUID        NOT NULL
                    CONSTRAINT expense_employees_owner_id_fk
                      REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      manager_id    UUID
                    CONSTRAINT expense_employees_manager_id_fk
                      REFERENCES accounter_schema.businesses (id) ON DELETE SET NULL,
      user_id       UUID,
      invitation_id UUID
                    CONSTRAINT expense_employees_invitation_id_fk
                      REFERENCES accounter_schema.invitations (id) ON DELETE SET NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT expense_employees_manager_check CHECK (manager_id <> employee_id),
      CONSTRAINT expense_employees_user_fk
        FOREIGN KEY (user_id, owner_id)
          REFERENCES accounter_schema.business_users (user_id, business_id)
          ON UPDATE CASCADE ON DELETE SET NULL (user_id)
    );

    COMMENT ON TABLE accounter_schema.expense_employees IS
      'People whose expenses the business pays back: who approves them, and their login when they are not workers of the payroll';

    CREATE UNIQUE INDEX IF NOT EXISTS expense_employees_owner_user_unique
      ON accounter_schema.expense_employees (owner_id, user_id) WHERE user_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS expense_employees_owner_id_idx
      ON accounter_schema.expense_employees (owner_id);
    CREATE INDEX IF NOT EXISTS expense_employees_manager_id_idx
      ON accounter_schema.expense_employees (manager_id) WHERE manager_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS expense_employees_invitation_id_idx
      ON accounter_schema.expense_employees (invitation_id) WHERE invitation_id IS NOT NULL;

    DROP TRIGGER IF EXISTS set_updated_at ON accounter_schema.expense_employees;
    CREATE TRIGGER set_updated_at
      BEFORE UPDATE
      ON accounter_schema.expense_employees
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.expense_employees ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.expense_employees FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.expense_employees;
    CREATE POLICY tenant_isolation ON accounter_schema.expense_employees
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.expense_employees;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.expense_employees
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.expense_employees;
    CREATE POLICY tenant_isolation_update ON accounter_schema.expense_employees
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
