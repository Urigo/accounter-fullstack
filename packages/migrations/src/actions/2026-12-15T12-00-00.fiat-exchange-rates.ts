import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Fiat exchange rates move from one column per currency (`exchange_rates`) to one row per date and
 * currency (`fiat_exchange_rates`), so any currency the Bank of Israel publishes is stored without
 * a migration, and so a changed rate is never lost.
 *
 * - `fiat_exchange_rates`: ILS per ONE unit of `currency` (BOI per-10/per-100 quotes already
 *   divided), keyed by (exchange_date, currency). `currency` is text, not the `currency` enum: a
 *   rate can be kept for a currency Accounter does not book in.
 * - `fiat_exchange_rate_revisions`: every update that changes a rate, and every delete, keeps the
 *   previous value here (trigger), whoever writes.
 * - The old table is kept, renamed, as `exchange_rates_legacy`; its rows are copied with source
 *   `LEGACY`.
 * - `documents_allocation_status` is replaced, unchanged but for its rate lookup, which now reads
 *   `fiat_exchange_rates` by currency code: being BEGIN ATOMIC, it would otherwise follow the
 *   renamed table and keep reading the frozen legacy rows. `charges_missing_info` reads rates only
 *   through it.
 * - `exchange_rates` becomes a view with the same columns as the old table, writable through
 *   INSTEAD OF triggers, for the frozen `scraper-local-app` rollback path and ad-hoc queries. It
 *   only shows the seven original currencies and does not support ON CONFLICT.
 *
 * This replaces the 2026-12-14T12-00-00 definition of documents_allocation_status on purpose:
 * migration-conflict-allow: accounter_schema.documents_allocation_status because the rates moved to fiat_exchange_rates
 */
export default {
  name: '2026-12-15T12-00-00.fiat-exchange-rates.sql',
  run: ({ sql }) => sql`
CREATE TABLE accounter_schema.fiat_exchange_rates (
  exchange_date date NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  rate numeric NOT NULL CHECK (rate > 0),
  source text NOT NULL CHECK (source IN ('BOI', 'LEGACY', 'UPLOAD')),
  source_series text,
  unit_mult smallint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (exchange_date, currency)
);

CREATE INDEX fiat_exchange_rates_currency_date_idx
  ON accounter_schema.fiat_exchange_rates (currency, exchange_date);

COMMENT ON TABLE accounter_schema.fiat_exchange_rates IS
  'Global fiat exchange rates: ILS per one unit of currency, one row per date and currency';
COMMENT ON COLUMN accounter_schema.fiat_exchange_rates.source IS
  'BOI: Bank of Israel sync; LEGACY: copied from the old exchange_rates table or written through its view; UPLOAD: the deprecated uploadCurrencyRates mutation';
COMMENT ON COLUMN accounter_schema.fiat_exchange_rates.source_series IS
  'BOI SDMX series code, e.g. RER_JPY_ILS';
COMMENT ON COLUMN accounter_schema.fiat_exchange_rates.unit_mult IS
  'BOI UNIT_MULT as published: the quote was per 10^unit_mult units and rate is already divided';

CREATE TABLE accounter_schema.fiat_exchange_rate_revisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  exchange_date date NOT NULL,
  currency text NOT NULL,
  previous_rate numeric NOT NULL,
  previous_source text NOT NULL,
  new_rate numeric,
  new_source text,
  revised_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX fiat_exchange_rate_revisions_date_currency_idx
  ON accounter_schema.fiat_exchange_rate_revisions (exchange_date, currency);

COMMENT ON TABLE accounter_schema.fiat_exchange_rate_revisions IS
  'Previous values of fiat_exchange_rates: one row per changed rate or deleted row (new_rate NULL)';

CREATE FUNCTION accounter_schema.fiat_exchange_rates_keep_revision()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO accounter_schema.fiat_exchange_rate_revisions
      (exchange_date, currency, previous_rate, previous_source)
    VALUES (OLD.exchange_date, OLD.currency, OLD.rate, OLD.source);
  ELSIF OLD.exchange_date <> NEW.exchange_date OR OLD.currency <> NEW.currency THEN
    INSERT INTO accounter_schema.fiat_exchange_rate_revisions
      (exchange_date, currency, previous_rate, previous_source)
    VALUES (OLD.exchange_date, OLD.currency, OLD.rate, OLD.source);
  ELSIF OLD.rate <> NEW.rate THEN
    INSERT INTO accounter_schema.fiat_exchange_rate_revisions
      (exchange_date, currency, previous_rate, previous_source, new_rate, new_source)
    VALUES (OLD.exchange_date, OLD.currency, OLD.rate, OLD.source, NEW.rate, NEW.source);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER fiat_exchange_rates_keep_revision
  AFTER UPDATE OR DELETE ON accounter_schema.fiat_exchange_rates
  FOR EACH ROW EXECUTE FUNCTION accounter_schema.fiat_exchange_rates_keep_revision();

-- documents_allocation_status (2026-12-14T12-00-00) is BEGIN ATOMIC, so it is bound to the
-- exchange_rates table itself and would follow the rename below to the frozen legacy table. Replace
-- it with the same body, its rate lookup reading fiat_exchange_rates by currency code instead: the
-- rate of the document currency on the latest date on or before the document date, as before.
    CREATE OR REPLACE FUNCTION accounter_schema.documents_allocation_status(document_ids UUID[])
    RETURNS TABLE (document_id UUID, status TEXT)
    LANGUAGE sql
    STABLE
    SECURITY INVOKER
    SET plan_cache_mode = force_custom_plan
    BEGIN ATOMIC
      SELECT
        d.id,
        CASE
          WHEN d.type NOT IN ('INVOICE', 'INVOICE_RECEIPT') OR COALESCE(d.vat_amount, 0) = 0
            THEN 'NOT_REQUIRED'
          WHEN d.date IS NULL OR COALESCE(d.total_amount, 0) = 0 OR d.currency_code IS NULL
            THEN 'INCOMPLETE'
          WHEN d.date < '2025-01-01' THEN 'NOT_REQUIRED'
          WHEN COALESCE(d.allocation_number, '') <> '' THEN 'PRESENT'
          WHEN amount.local_amount IS NULL THEN 'NO_RATE'
          WHEN amount.local_amount < CASE
              WHEN d.date < '2026-01-01' THEN 20000
              WHEN d.date < '2026-06-01' THEN 10000
              ELSE 5000
            END
            THEN 'NOT_REQUIRED'
          ELSE 'MISSING'
        END
      FROM accounter_schema.documents d
      JOIN accounter_schema.businesses_admin ac
        ON ac.id = d.owner_id AND ac.default_tax_category_id IS NOT NULL
      -- the latest rates on or before the document's date, read only when the amount needs them
      LEFT JOIN LATERAL (
        SELECT fer.rate
        FROM accounter_schema.fiat_exchange_rates fer
        WHERE d.currency_code IS DISTINCT FROM ac.default_local_currency
          AND d.date >= '2025-01-01'
          AND COALESCE(d.allocation_number, '') = ''
          AND fer.currency = d.currency_code::TEXT
          AND fer.exchange_date = (
            SELECT max(latest.exchange_date)
            FROM accounter_schema.fiat_exchange_rates latest
            WHERE latest.exchange_date <= d.date
          )
      ) er ON TRUE
      CROSS JOIN LATERAL (
        SELECT (abs(d.total_amount) - abs(d.vat_amount)) * CASE
            WHEN d.currency_code = ac.default_local_currency THEN 1
            ELSE er.rate::DOUBLE PRECISION
          END AS local_amount
      ) amount
      WHERE d.id = ANY (document_ids);
    END;

    COMMENT ON FUNCTION accounter_schema.documents_allocation_status(UUID[]) IS
      'Whether each of the given invoices needs an allocation number and has one: NOT_REQUIRED, PRESENT, MISSING, INCOMPLETE (no date, amount or currency to tell) or NO_RATE (no exchange rate to convert its amount at). The one definition of the rule: ledger generation, document validation and charges_missing_info read it';

ALTER TABLE accounter_schema.exchange_rates RENAME TO exchange_rates_legacy;

COMMENT ON TABLE accounter_schema.exchange_rates_legacy IS
  'Frozen copy of the per-column exchange_rates table, kept for reference; fiat_exchange_rates holds its rows with source LEGACY';

INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
SELECT legacy.exchange_date, c.currency, c.rate, 'LEGACY'
FROM accounter_schema.exchange_rates_legacy legacy
CROSS JOIN LATERAL (
  VALUES
    ('USD', legacy.usd::numeric),
    ('EUR', legacy.eur::numeric),
    ('GBP', legacy.gbp::numeric),
    ('CAD', legacy.cad::numeric),
    ('JPY', legacy.jpy::numeric),
    ('AUD', legacy.aud::numeric),
    ('SEK', legacy.sek::numeric)
) AS c (currency, rate)
WHERE legacy.exchange_date IS NOT NULL
  AND c.rate > 0;

CREATE VIEW accounter_schema.exchange_rates AS
SELECT
  exchange_date,
  max(rate) FILTER (WHERE currency = 'USD') AS usd,
  max(rate) FILTER (WHERE currency = 'EUR') AS eur,
  max(rate) FILTER (WHERE currency = 'GBP') AS gbp,
  max(rate) FILTER (WHERE currency = 'CAD') AS cad,
  max(rate) FILTER (WHERE currency = 'JPY') AS jpy,
  max(rate) FILTER (WHERE currency = 'AUD') AS aud,
  max(rate) FILTER (WHERE currency = 'SEK') AS sek
FROM accounter_schema.fiat_exchange_rates
GROUP BY exchange_date;

COMMENT ON VIEW accounter_schema.exchange_rates IS
  'Deprecated: the seven original currencies of fiat_exchange_rates, one column each. Writable for the frozen scraper-local-app; new code uses fiat_exchange_rates';

CREATE FUNCTION accounter_schema.exchange_rates_view_write()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  code text;
  old_rate numeric;
  new_rate numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM accounter_schema.fiat_exchange_rates WHERE exchange_date = OLD.exchange_date;
    RETURN OLD;
  END IF;

  IF NEW.exchange_date IS NULL THEN
    RAISE EXCEPTION 'exchange_rates.exchange_date must not be NULL';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.exchange_date <> OLD.exchange_date THEN
    RAISE EXCEPTION 'exchange_rates.exchange_date cannot be changed through the view';
  END IF;

  FOREACH code IN ARRAY ARRAY['USD', 'EUR', 'GBP', 'CAD', 'JPY', 'AUD', 'SEK'] LOOP
    new_rate := (to_jsonb(NEW) ->> lower(code))::numeric;
    old_rate := CASE WHEN TG_OP = 'UPDATE' THEN (to_jsonb(OLD) ->> lower(code))::numeric END;
    IF TG_OP = 'INSERT' THEN
      IF new_rate IS NOT NULL THEN
        INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
        VALUES (NEW.exchange_date, code, new_rate, 'LEGACY');
      END IF;
    ELSIF new_rate IS DISTINCT FROM old_rate THEN
      IF new_rate IS NULL THEN
        DELETE FROM accounter_schema.fiat_exchange_rates
        WHERE exchange_date = NEW.exchange_date AND currency = code;
      ELSE
        INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
        VALUES (NEW.exchange_date, code, new_rate, 'LEGACY')
        ON CONFLICT (exchange_date, currency) DO UPDATE
          SET rate = EXCLUDED.rate, source = EXCLUDED.source, source_series = NULL,
              unit_mult = NULL, updated_at = now();
      END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER exchange_rates_view_write
  INSTEAD OF INSERT OR UPDATE OR DELETE ON accounter_schema.exchange_rates
  FOR EACH ROW EXECUTE FUNCTION accounter_schema.exchange_rates_view_write();
`,
} satisfies MigrationExecutor;
