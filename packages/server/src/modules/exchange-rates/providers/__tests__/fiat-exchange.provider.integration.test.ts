import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTestDb, connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { FiatExchangeProvider } from '../fiat-exchange.provider.js';

// Dates long before any real or fixture rate, so the earliest date asked for has no rate on or
// before it.
const BEFORE_ANY_RATE = '1899-12-25' as TimelessDateString;
const RATE_DATE = '1900-01-10';
const AFTER_RATE = '1900-01-15' as TimelessDateString;

let pool: Pool;

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await pool.query(
    `INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
     VALUES ($1, 'USD', 3.5, 'LEGACY')
     ON CONFLICT (exchange_date, currency) DO NOTHING`,
    [RATE_DATE],
  );
});

afterAll(async () => {
  await pool.query(`DELETE FROM accounter_schema.fiat_exchange_rates WHERE exchange_date = $1`, [
    RATE_DATE,
  ]);
  await pool.query(
    `DELETE FROM accounter_schema.fiat_exchange_rate_revisions WHERE exchange_date = $1`,
    [RATE_DATE],
  );
  await closeTestDb();
});

describe('FiatExchangeProvider rates by dates (DB)', () => {
  it('finds the rates of later dates in a batch whose earliest date has none', async () => {
    const provider = new FiatExchangeProvider(new DBProvider(pool));

    const [early, late] = await provider.getExchangeRatesByDatesLoader.loadMany([
      BEFORE_ANY_RATE,
      AFTER_RATE,
    ]);

    expect(early).toBeNull();
    expect(late).toMatchObject({ exchange_date: RATE_DATE });
  });

  it('reports a currency missing on a day other currencies have a rate', async () => {
    // 1902: apart from every other suite. CHF has no rate on the 4th; NOK's history ends on the 3rd,
    // so it is not missing after that; nothing is stored on the 5th, so that day is not reported.
    const rows: [string, string][] = [
      ['1902-03-03', 'USD'],
      ['1902-03-03', 'CHF'],
      ['1902-03-03', 'NOK'],
      ['1902-03-04', 'USD'],
      ['1902-03-06', 'USD'],
      ['1902-03-06', 'CHF'],
    ];
    await pool.query(
      `DELETE FROM accounter_schema.fiat_exchange_rates WHERE exchange_date BETWEEN '1902-01-01' AND '1902-12-31'`,
    );
    for (const [date, currency] of rows) {
      await pool.query(
        `INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
         VALUES ($1, $2, 1, 'LEGACY')`,
        [date, currency],
      );
    }
    try {
      const provider = new FiatExchangeProvider(new DBProvider(pool));
      await expect(
        provider.getMissingRates('1902-03-01' as TimelessDateString, '1902-03-31' as TimelessDateString),
      ).resolves.toEqual([{ date: '1902-03-04', currency: 'CHF' }]);
    } finally {
      await pool.query(
        `DELETE FROM accounter_schema.fiat_exchange_rates WHERE exchange_date BETWEEN '1902-01-01' AND '1902-12-31'`,
      );
      await pool.query(
        `DELETE FROM accounter_schema.fiat_exchange_rate_revisions WHERE exchange_date BETWEEN '1902-01-01' AND '1902-12-31'`,
      );
    }
  });
});
