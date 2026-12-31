import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Day-end prices of securities from an external market-data provider (EODHD today), kept as
 * global reference data next to `exchange_rates` and `price_index_values`.
 *
 * A market close is the same for every tenant, so none of these tables carries an `owner_id` and
 * none has row level security. They hold no tenant data: no quantities, no owners, nothing about
 * who holds what. What is fetched is decided from the tenants' holdings (see the server's
 * `SecurityEodPricesSyncProvider`), but only ISINs and dates reach these tables.
 *
 * - `security_eod_listings`: which provider symbol a security (ISIN) is priced under. One ISIN
 *   trades on several exchanges in several currencies, so the listing is chosen per wanted
 *   currency. A row with a NULL symbol records that the provider has no listing, so the lookup
 *   is not repeated on every run.
 * - `security_eod_prices`: the provider's daily close of a listing, as the provider sends it:
 *   unadjusted (`close`) and adjusted for splits and dividends (`adjusted_close`), in the
 *   listing's own price unit (`currency`, which may be a minor unit such as GBX).
 * - `security_eod_fetched_ranges`: the date ranges already asked of the provider per listing, so
 *   a date with no close (a holiday, a fund that did not publish) is not asked again, or not
 *   before its `retry_after` when the answer may still change.
 */
export default {
  name: '2026-12-20T11-00-00.security-eod-prices.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.security_eod_listings (
      provider          TEXT        NOT NULL,
      isin              TEXT        NOT NULL,
      wanted_currency   TEXT        NOT NULL DEFAULT '',
      symbol            TEXT,
      exchange          TEXT,
      listing_currency  TEXT,
      name              TEXT,
      resolved_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT security_eod_listings_pk PRIMARY KEY (provider, isin, wanted_currency)
    );

    COMMENT ON TABLE accounter_schema.security_eod_listings IS
      'The provider symbol a security (ISIN) is priced under, per wanted currency. A NULL symbol: the provider has no listing of it (as of resolved_at)';
    COMMENT ON COLUMN accounter_schema.security_eod_listings.wanted_currency IS
      'The currency the holders hold the security in (ISO code), which picks among its listings; empty when not known';
    COMMENT ON COLUMN accounter_schema.security_eod_listings.symbol IS
      'The provider symbol, e.g. VOO.US, SPXS.LSE or IE00B87KCF77.EUFUND; NULL when the provider has none';
    COMMENT ON COLUMN accounter_schema.security_eod_listings.listing_currency IS
      'The price unit of the listing as the provider reports it, e.g. USD or GBX (pence)';

    CREATE TABLE IF NOT EXISTS accounter_schema.security_eod_prices (
      provider        TEXT        NOT NULL,
      symbol          TEXT        NOT NULL,
      price_date      DATE        NOT NULL,
      close           NUMERIC     NOT NULL,
      adjusted_close  NUMERIC,
      currency        TEXT,
      volume          NUMERIC,
      fetched_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT security_eod_prices_pk PRIMARY KEY (provider, symbol, price_date)
    );

    COMMENT ON TABLE accounter_schema.security_eod_prices IS
      'Daily closes of security listings from an external market-data provider; global reference data, the same for every tenant';
    COMMENT ON COLUMN accounter_schema.security_eod_prices.close IS
      'The close as traded on the day, not adjusted for later splits or dividends, in the unit of currency';
    COMMENT ON COLUMN accounter_schema.security_eod_prices.adjusted_close IS
      'The close adjusted by the provider for later splits and dividends; for charts and returns, not for valuation';
    COMMENT ON COLUMN accounter_schema.security_eod_prices.currency IS
      'The price unit as the provider reports it, e.g. USD, GBX (pence) or ILA (agorot)';

    CREATE TABLE IF NOT EXISTS accounter_schema.security_eod_fetched_ranges (
      id          UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      provider    TEXT        NOT NULL,
      symbol      TEXT        NOT NULL,
      from_date   DATE        NOT NULL,
      to_date     DATE        NOT NULL,
      fetched_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      retry_after TIMESTAMPTZ,
      CONSTRAINT security_eod_fetched_ranges_dates_check CHECK (from_date <= to_date)
    );

    COMMENT ON TABLE accounter_schema.security_eod_fetched_ranges IS
      'Date ranges whose closes were asked of the provider per listing, both ends included; a date inside one needs no new request even when it has no close';
    COMMENT ON COLUMN accounter_schema.security_eod_fetched_ranges.retry_after IS
      'NULL: the range is final. Otherwise it covers its dates only until then (recent days with no close yet, or an old range that returned none), and is asked again after';

    CREATE INDEX IF NOT EXISTS security_eod_fetched_ranges_symbol_idx
      ON accounter_schema.security_eod_fetched_ranges (provider, symbol, from_date);
  `,
} satisfies MigrationExecutor;
