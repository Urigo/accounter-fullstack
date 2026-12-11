import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import fiatExchangeRates from '../actions/2026-12-15T11-00-00.fiat-exchange-rates.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_fiat_exchange_rates_${Date.now()}`;

/** The migration before the one under test: legacy rows are seeded into the schema it leaves. */
const PREVIOUS_MIGRATION = MIGRATIONS[MIGRATIONS.indexOf(fiatExchangeRates) - 1]!.name;

const RateRow = z.object({
  exchange_date: z.string(),
  currency: z.string(),
  rate: z.string(),
  source: z.string(),
});

const ViewRow = z.object({
  exchange_date: z.string(),
  usd: z.string().nullable(),
  eur: z.string().nullable(),
  jpy: z.string().nullable(),
  cad: z.string().nullable(),
});

const RevisionRow = z.object({
  exchange_date: z.string(),
  currency: z.string(),
  previous_rate: z.string(),
  previous_source: z.string(),
  new_rate: z.string().nullable(),
  new_source: z.string().nullable(),
});

describe('fiat exchange rates migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the fiat exchange rates migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.exchange_rates (exchange_date, usd, eur, gbp, jpy, sek)
      VALUES
        ('2024-01-15', 3.700, 4.0500, NULL, 0.025123, 0.3160),
        ('2024-01-16', 3.710, NULL, 4.6000, NULL, 0),
        (NULL, 3.1, NULL, NULL, NULL, NULL)
    `);

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS] });
  }, 180_000);

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (rootPool) {
      try {
        await rootPool.query(sql.unsafe`
          SELECT pg_terminate_backend(pg_stat_activity.pid)
          FROM pg_stat_activity
          WHERE pg_stat_activity.datname = ${TEST_DB_NAME}
            AND pid <> pg_backend_pid();
        `);
        await rootPool.query(sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])}`);
      } catch (e) {
        console.error('Failed to cleanup test database', e);
      }
      await rootPool.end();
    }
  });

  const rates = () =>
    testPool.any(sql.type(RateRow)`
      SELECT to_char(exchange_date, 'YYYY-MM-DD') AS exchange_date, currency, rate::text, source
      FROM accounter_schema.fiat_exchange_rates
      ORDER BY exchange_date, currency
    `);

  const view = () =>
    testPool.any(sql.type(ViewRow)`
      SELECT to_char(exchange_date, 'YYYY-MM-DD') AS exchange_date, usd::text, eur::text, jpy::text,
        cad::text
      FROM accounter_schema.exchange_rates
      ORDER BY exchange_date
    `);

  const revisions = () =>
    testPool.any(sql.type(RevisionRow)`
      SELECT to_char(exchange_date, 'YYYY-MM-DD') AS exchange_date, currency,
        previous_rate::text, previous_source, new_rate::text, new_source
      FROM accounter_schema.fiat_exchange_rate_revisions
      ORDER BY exchange_date, currency
    `);

  it('copies every positive dated rate of the old table, one row per currency', async () => {
    expect(await rates()).toEqual([
      { exchange_date: '2024-01-15', currency: 'EUR', rate: '4.0500', source: 'LEGACY' },
      { exchange_date: '2024-01-15', currency: 'JPY', rate: '0.025123', source: 'LEGACY' },
      { exchange_date: '2024-01-15', currency: 'SEK', rate: '0.3160', source: 'LEGACY' },
      { exchange_date: '2024-01-15', currency: 'USD', rate: '3.700', source: 'LEGACY' },
      { exchange_date: '2024-01-16', currency: 'GBP', rate: '4.6000', source: 'LEGACY' },
      { exchange_date: '2024-01-16', currency: 'USD', rate: '3.710', source: 'LEGACY' },
    ]);
  });

  it('keeps the old table, rows the copy skipped included, as exchange_rates_legacy', async () => {
    const count = await testPool.oneFirst(sql.type(z.object({ count: z.number() }))`
      SELECT count(*)::int AS count FROM accounter_schema.exchange_rates_legacy
    `);
    expect(count).toBe(3);
  });

  it('serves the old per-column shape through the exchange_rates view', async () => {
    expect(await view()).toEqual([
      { exchange_date: '2024-01-15', usd: '3.700', eur: '4.0500', jpy: '0.025123', cad: null },
      { exchange_date: '2024-01-16', usd: '3.710', eur: null, jpy: null, cad: null },
    ]);
  });

  it('writes through the view and keeps every replaced or deleted rate', async () => {
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.exchange_rates (exchange_date, usd, cad) VALUES ('2024-01-17', 3.72, 2.7)
    `);
    await testPool.query(sql.unsafe`
      UPDATE accounter_schema.exchange_rates SET usd = 3.75, eur = NULL WHERE exchange_date = '2024-01-15'
    `);
    await testPool.query(sql.unsafe`
      DELETE FROM accounter_schema.exchange_rates WHERE exchange_date = '2024-01-16'
    `);
    // A currency outside the view is stored all the same, and the view ignores it
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
      VALUES ('2024-01-17', 'CHF', 4.1, 'BOI')
    `);

    expect(await view()).toEqual([
      { exchange_date: '2024-01-15', usd: '3.75', eur: null, jpy: '0.025123', cad: null },
      { exchange_date: '2024-01-17', usd: '3.72', eur: null, jpy: null, cad: '2.7' },
    ]);
    expect(await revisions()).toEqual([
      {
        exchange_date: '2024-01-15',
        currency: 'EUR',
        previous_rate: '4.0500',
        previous_source: 'LEGACY',
        new_rate: null,
        new_source: null,
      },
      {
        exchange_date: '2024-01-15',
        currency: 'USD',
        previous_rate: '3.700',
        previous_source: 'LEGACY',
        new_rate: '3.75',
        new_source: 'LEGACY',
      },
      {
        exchange_date: '2024-01-16',
        currency: 'GBP',
        previous_rate: '4.6000',
        previous_source: 'LEGACY',
        new_rate: null,
        new_source: null,
      },
      {
        exchange_date: '2024-01-16',
        currency: 'USD',
        previous_rate: '3.710',
        previous_source: 'LEGACY',
        new_rate: null,
        new_source: null,
      },
    ]);
  });

  it('rejects malformed rates', async () => {
    await expect(
      testPool.query(sql.unsafe`
        INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
        VALUES ('2024-01-18', 'usd', 3.7, 'BOI')
      `),
    ).rejects.toThrow(/check integrity constraint/);
    await expect(
      testPool.query(sql.unsafe`
        INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
        VALUES ('2024-01-18', 'USD', 0, 'BOI')
      `),
    ).rejects.toThrow(/check integrity constraint/);
  });
});
