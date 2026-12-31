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
    `INSERT INTO accounter_schema.exchange_rates (exchange_date, usd)
     VALUES ($1, 3.5)
     ON CONFLICT (exchange_date) DO NOTHING`,
    [RATE_DATE],
  );
});

afterAll(async () => {
  await pool.query(`DELETE FROM accounter_schema.exchange_rates WHERE exchange_date = $1`, [
    RATE_DATE,
  ]);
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
});
