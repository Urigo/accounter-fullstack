import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * What a business trip needs so that its excess expenses can be reported per traveller, as an
 * Israeli tax report of a trip abroad does.
 *
 * - `business_trips.kind`: `WELFARE` is a company event for the employees (a retreat). It is not a
 *   business trip in tax terms, so its cost is not measured against the travel ceilings.
 * - `business_trips.destination_city`: a trip in the books has a country and a city.
 * - `business_trips_attendees.travel_number`: the number of this traveller's trip in the books, for
 *   example the name of its Travel Record in NetSuite.
 * - `business_trips_attendees.private_days`: days added to the trip for private reasons. They raise
 *   no ceiling.
 * - `business_trips_transactions_flights.business_class_price_usd`: a first class ticket is
 *   recognised up to the business class price of the same flight.
 * - `business_trips_transactions_other.education_child_months`: the school of a traveller's children
 *   on a stay of more than 10 months is recognised up to a monthly amount per child
 *   (`business_trips_tax_variables.max_education_per_child_month`).
 * - `business_trips_destinations`: the stops of a trip to more than one place.
 * - `business_trips_expense_shares`: how an expense that covers several travellers is split between
 *   them. Without rows the split follows the expense itself (who flew, who slept where), or is even.
 * - `business_trips_company_costs`: what the company paid for a trip where the books are kept, such
 *   as a supplier's bill in NetSuite, when there is no transaction for it here. The view that gives
 *   trip expenses their amount reads it last, after transactions and employee payments, so the
 *   expenses that exist today keep the amounts they have.
 * - The ceilings of 2024 to 2026 (income tax regulations on deducting certain expenses, regulation
 *   2(2)). Those of 2026 are for a database that has none of 2026. Those of 2024 and 2025 are only for
 *   one that has none at all up to the end of that year, since a past trip that was reported by the
 *   ceilings of an earlier year keeps its numbers.
 *
 * Every column added to a table with rows is nullable or has a constant default, and none of them
 * has a foreign key: FORCE row-level security hides the rows from the table's owner, so a foreign
 * key could not be validated.
 */
export default {
  name: '2026-12-31T10-40-00.business-trip-travellers.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.business_trips
      ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'BUSINESS'
        CONSTRAINT business_trips_kind_check CHECK (kind IN ('BUSINESS', 'WELFARE')),
      ADD COLUMN IF NOT EXISTS destination_city TEXT;

    ALTER TABLE accounter_schema.business_trips_attendees
      ADD COLUMN IF NOT EXISTS travel_number TEXT,
      ADD COLUMN IF NOT EXISTS job_title TEXT,
      ADD COLUMN IF NOT EXISTS private_days INTEGER NOT NULL DEFAULT 0
        CONSTRAINT business_trips_attendees_private_days_check CHECK (private_days >= 0);

    ALTER TABLE accounter_schema.business_trips_transactions_flights
      ADD COLUMN IF NOT EXISTS business_class_price_usd NUMERIC
        CONSTRAINT business_trips_flights_business_class_price_check
          CHECK (business_class_price_usd > 0);

    ALTER TABLE accounter_schema.business_trips_transactions_other
      ADD COLUMN IF NOT EXISTS education_child_months INTEGER
        CONSTRAINT business_trips_other_education_child_months_check
          CHECK (education_child_months >= 0);

    ALTER TABLE accounter_schema.business_trips_tax_variables
      ADD COLUMN IF NOT EXISTS max_education_per_child_month NUMERIC;

    CREATE TABLE IF NOT EXISTS accounter_schema.business_trips_destinations (
      id               UUID    NOT NULL DEFAULT uuidv7()
                       CONSTRAINT business_trips_destinations_pk PRIMARY KEY,
      owner_id         UUID    NOT NULL
                       CONSTRAINT business_trips_destinations_owner_id_fk
                         REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      business_trip_id UUID    NOT NULL
                       CONSTRAINT business_trips_destinations_trip_id_fk
                         REFERENCES accounter_schema.business_trips (id) ON DELETE CASCADE,
      country_code     TEXT    NOT NULL
                       CONSTRAINT business_trips_destinations_country_fk
                         REFERENCES accounter_schema.countries (code),
      city             TEXT,
      from_date        DATE    NOT NULL,
      to_date          DATE    NOT NULL,
      business_days    INTEGER,
      CONSTRAINT business_trips_destinations_dates_check CHECK (to_date >= from_date),
      CONSTRAINT business_trips_destinations_business_days_check CHECK (business_days >= 0)
    );

    COMMENT ON TABLE accounter_schema.business_trips_destinations IS
      'The stops of a business trip to more than one place, with the business days spent in each';

    CREATE INDEX IF NOT EXISTS business_trips_destinations_trip_id_idx
      ON accounter_schema.business_trips_destinations (business_trip_id);
    CREATE INDEX IF NOT EXISTS business_trips_destinations_owner_id_idx
      ON accounter_schema.business_trips_destinations (owner_id);

    ALTER TABLE accounter_schema.business_trips_destinations ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.business_trips_destinations FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.business_trips_destinations;
    CREATE POLICY tenant_isolation ON accounter_schema.business_trips_destinations
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.business_trips_destinations;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.business_trips_destinations
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.business_trips_destinations;
    CREATE POLICY tenant_isolation_update ON accounter_schema.business_trips_destinations
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    CREATE TABLE IF NOT EXISTS accounter_schema.business_trips_expense_shares (
      business_trip_expense_id UUID    NOT NULL
                               CONSTRAINT business_trips_expense_shares_expense_id_fk
                                 REFERENCES accounter_schema.business_trips_transactions (id) ON DELETE CASCADE,
      attendee_business_id     UUID    NOT NULL
                               CONSTRAINT business_trips_expense_shares_attendee_id_fk
                                 REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      weight                   NUMERIC NOT NULL
                               CONSTRAINT business_trips_expense_shares_weight_check CHECK (weight > 0),
      owner_id                 UUID    NOT NULL
                               CONSTRAINT business_trips_expense_shares_owner_id_fk
                                 REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      CONSTRAINT business_trips_expense_shares_pk
        PRIMARY KEY (business_trip_expense_id, attendee_business_id)
    );

    COMMENT ON TABLE accounter_schema.business_trips_expense_shares IS
      'How a trip expense that covers several travellers is split between them, by relative weight';

    CREATE INDEX IF NOT EXISTS business_trips_expense_shares_owner_id_idx
      ON accounter_schema.business_trips_expense_shares (owner_id);
    CREATE INDEX IF NOT EXISTS business_trips_expense_shares_attendee_id_idx
      ON accounter_schema.business_trips_expense_shares (attendee_business_id);

    ALTER TABLE accounter_schema.business_trips_expense_shares ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.business_trips_expense_shares FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.business_trips_expense_shares;
    CREATE POLICY tenant_isolation ON accounter_schema.business_trips_expense_shares
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.business_trips_expense_shares;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.business_trips_expense_shares
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.business_trips_expense_shares;
    CREATE POLICY tenant_isolation_update ON accounter_schema.business_trips_expense_shares
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    CREATE TABLE IF NOT EXISTS accounter_schema.business_trips_company_costs (
      id        UUID                      NOT NULL
                CONSTRAINT business_trips_company_costs_pk PRIMARY KEY
                CONSTRAINT business_trips_company_costs_expense_id_fk
                  REFERENCES accounter_schema.business_trips_transactions (id) ON DELETE CASCADE,
      owner_id  UUID                      NOT NULL
                CONSTRAINT business_trips_company_costs_owner_id_fk
                  REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      date      DATE                      NOT NULL,
      amount    NUMERIC                   NOT NULL
                CONSTRAINT business_trips_company_costs_amount_check CHECK (amount <> 0),
      currency  accounter_schema.currency NOT NULL,
      supplier  TEXT,
      reference TEXT
    );

    COMMENT ON TABLE accounter_schema.business_trips_company_costs IS
      'Trip expenses the company paid that are booked elsewhere, such as a supplier bill in NetSuite. The amount is positive; a credit is negative';

    CREATE INDEX IF NOT EXISTS business_trips_company_costs_owner_id_idx
      ON accounter_schema.business_trips_company_costs (owner_id);

    ALTER TABLE accounter_schema.business_trips_company_costs ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.business_trips_company_costs FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.business_trips_company_costs;
    CREATE POLICY tenant_isolation ON accounter_schema.business_trips_company_costs
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.business_trips_company_costs;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.business_trips_company_costs
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.business_trips_company_costs;
    CREATE POLICY tenant_isolation_update ON accounter_schema.business_trips_company_costs
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    CREATE OR REPLACE VIEW accounter_schema.extended_business_trip_transactions AS
    WITH transactions_by_business_trip_transaction AS (
      SELECT tm.business_trip_transaction_id,
        array_agg(DISTINCT t1.id) AS transaction_ids,
        array_agg(DISTINCT t1.charge_id) AS charge_ids,
        array_agg(DISTINCT t1.currency) AS currencies,
        sum(tm.amount) AS amount,
        min(t1.event_date) AS event_date,
        min(COALESCE(t1.debit_date_override, t1.debit_date)) AS debit_date
      FROM accounter_schema.business_trips_transactions_match tm
      LEFT JOIN accounter_schema.transactions t1 ON t1.id = tm.transaction_id
      GROUP BY tm.business_trip_transaction_id
    )
    SELECT DISTINCT ON (btt.id) btt.id,
      btt.business_trip_id,
      t.transaction_ids,
      CASE
        WHEN t.charge_ids IS NOT NULL THEN t.charge_ids
        WHEN ep.charge_id IS NOT NULL THEN ARRAY[ep.charge_id]
        ELSE NULL::uuid[]
      END AS charge_ids,
      btt.category,
      CASE
        WHEN t.business_trip_transaction_id IS NULL THEN COALESCE(ep.date, cc.date)
        ELSE t.event_date
      END AS date,
      CASE
        WHEN t.business_trip_transaction_id IS NULL THEN COALESCE(ep.value_date, cc.date)
        ELSE t.debit_date
      END AS value_date,
      CASE
        WHEN t.business_trip_transaction_id IS NULL THEN
          CASE
            WHEN COALESCE(ep.amount, cc.amount) IS NULL THEN NULL::numeric
            ELSE COALESCE(ep.amount, cc.amount) * '-1'::integer::numeric
          END
        WHEN array_length(t.currencies, 1) = 1 THEN t.amount
        ELSE NULL::numeric
      END AS amount,
      CASE
        WHEN t.business_trip_transaction_id IS NULL THEN COALESCE(ep.currency, cc.currency)
        WHEN array_length(t.currencies, 1) = 1 THEN t.currencies[1]
        ELSE NULL::accounter_schema.currency
      END AS currency,
      ep.employee_business_id,
      t.business_trip_transaction_id IS NULL AND cc.id IS NULL AS payed_by_employee
    FROM accounter_schema.business_trips_transactions btt
    LEFT JOIN transactions_by_business_trip_transaction t ON t.business_trip_transaction_id = btt.id
    LEFT JOIN accounter_schema.business_trips_employee_payments ep ON ep.id = btt.id
    LEFT JOIN accounter_schema.business_trips_company_costs cc ON cc.id = btt.id;

    INSERT INTO accounter_schema.business_trips_tax_variables (
      date,
      max_accommodation_per_night_first_7_nights,
      max_accommodation_per_night_nights_8_to_90,
      max_car_rental_per_day,
      max_tns_with_accommodation,
      max_tns_without_accommodation
    )
    SELECT ceilings.*
    FROM (
      VALUES
        (DATE '2024-01-01', 346, 152, 76, 97, 162),
        (DATE '2025-01-01', 355, 156, 78, 100, 167),
        (DATE '2026-01-01', 365, 160, 80, 102, 171)
    ) AS ceilings (date, first_nights, later_nights, car, with_lodging, without_lodging)
    WHERE NOT EXISTS (
      SELECT 1
      FROM accounter_schema.business_trips_tax_variables existing
      WHERE existing.date < ceilings.date + INTERVAL '1 year'
        AND (existing.date >= ceilings.date OR ceilings.date < DATE '2026-01-01')
    );

    UPDATE accounter_schema.business_trips_tax_variables existing
    SET max_education_per_child_month = education.ceiling
    FROM (
      VALUES (2024, 866), (2025, 890), (2026, 914)
    ) AS education (year, ceiling)
    WHERE EXTRACT(YEAR FROM existing.date) = education.year
      AND existing.max_education_per_child_month IS NULL;
  `,
} satisfies MigrationExecutor;
