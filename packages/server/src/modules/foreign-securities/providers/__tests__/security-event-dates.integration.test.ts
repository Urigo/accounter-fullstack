import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { SecurityBusinessesProvider } from '../security-businesses.provider.js';
import type { SecurityEodPricesProvider } from '../security-eod-prices.provider.js';
import { SecurityEventDatesProvider } from '../security-event-dates.provider.js';

let pool: Pool;

const TEST_OWNER_ID = '00000000-0000-0000-0000-0000000007b0';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-0000000007b1';
const SECURITY_BUSINESS_ID = 'security-business';
const TRADE_DATE = '2025-03-10' as TimelessDateString;
const CORRECTED = '2025-03-09' as TimelessDateString;

function createProvider(
  ownerId = TEST_OWNER_ID,
  eodPrice: { date: TimelessDateString; close: number; currency: string } | null = null,
) {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: ownerId },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const adminContextProvider = {
    getVerifiedAdminContext: () => Promise.resolve({ ownerId }),
  } as unknown as AdminContextProvider;
  const securityBusinessesProvider = {
    getSecurityBusinessOfExecution: vi.fn(async () => ({ id: SECURITY_BUSINESS_ID })),
  } as unknown as SecurityBusinessesProvider;
  const eodPricesProvider = {
    eodPriceLoader: { load: vi.fn(async () => eodPrice) },
  } as unknown as SecurityEodPricesProvider;
  const dbClient = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return {
    provider: new SecurityEventDatesProvider(
      dbClient,
      adminContextProvider,
      securityBusinessesProvider,
      eodPricesProvider,
    ),
    eodPricesProvider,
  };
}

async function seedBusiness(id: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)
     ON CONFLICT (id) DO NOTHING`,
    [id, `security-event-dates-test-${id}`],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country)
     VALUES ($1, $1, 'ISR')
     ON CONFLICT (id) DO NOTHING`,
    [id],
  );
}

let executionCounter = 0;

/** A buy traded on TRADE_DATE and settled two days later */
async function seedExecution(ownerId = TEST_OWNER_ID): Promise<string> {
  executionCounter += 1;
  const {
    rows: [row],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.poalim_securities_transactions (
       owner_id, bank_number, branch_number, account_number, security, trade_date, value_date,
       settlement_date, trade_type, transaction_type, nv, trade_price,
       trade_gross_value_trade_currency, net_value_trade_currency, trade_currency, symbol,
       is_cancel_transaction, occurrence
     ) VALUES ($1, 12, 600, 100007, '7654321', $2, $2::DATE + 2, $2::DATE + 2, 'קניה', 'קניה', 10,
               150, 1500, -1500, 'דולר ארה"ב', 'MOCK', 'לא', $3)
     RETURNING id`,
    [ownerId, TRADE_DATE, executionCounter],
  );
  return row!.id;
}

async function executionRow(id: string) {
  const {
    rows: [row],
  } = await pool.query(
    `SELECT id, trade_type, payment_type, to_char(trade_date, 'YYYY-MM-DD') AS trade_date,
       to_char(value_date, 'YYYY-MM-DD') AS value_date,
       to_char(settlement_date, 'YYYY-MM-DD') AS settlement_date, payment_date, trade_price,
       trade_currency, symbol, security, isin
     FROM accounter_schema.poalim_securities_transactions WHERE id = $1`,
    [id],
  );
  return row;
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seedBusiness(TEST_OWNER_ID);
  await seedBusiness(OTHER_OWNER_ID);
});

beforeEach(async () => {
  await pool.query(
    'DELETE FROM accounter_schema.poalim_securities_transactions WHERE owner_id = ANY($1)',
    [[TEST_OWNER_ID, OTHER_OWNER_ID]],
  );
});

afterAll(async () => {
  await pool.query(
    'DELETE FROM accounter_schema.poalim_securities_transactions WHERE owner_id = ANY($1)',
    [[TEST_OWNER_ID, OTHER_OWNER_ID]],
  );
  for (const id of [TEST_OWNER_ID, OTHER_OWNER_ID]) {
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
  }
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('SecurityEventDatesProvider', () => {
  it("reads an execution's event date off its row until it is corrected, and again once cleared", async () => {
    const executionId = await seedExecution();
    const row = await executionRow(executionId);

    expect(await createProvider().provider.getEventDate(row)).toEqual({
      date: TRADE_DATE,
      source: 'TRADE_DATE',
    });

    await createProvider().provider.setOverride({
      executionId,
      eventDate: CORRECTED,
      note: 'first note',
    });
    // setting it again replaces it
    await createProvider().provider.setOverride({
      executionId,
      eventDate: CORRECTED,
      note: 'the bank dated it a day late',
    });
    expect(await createProvider().provider.getEventDate(row)).toEqual({
      date: CORRECTED,
      source: 'OVERRIDE',
      note: 'the bank dated it a day late',
    });

    expect(await createProvider().provider.clearOverride(executionId)).toBe(true);
    expect(await createProvider().provider.clearOverride(executionId)).toBe(false);
    expect((await createProvider().provider.getEventDate(row)).source).toBe('TRADE_DATE');
  });

  it('keeps the correction when the scraped row is rewritten', async () => {
    const executionId = await seedExecution();
    await createProvider().provider.setOverride({
      executionId,
      eventDate: CORRECTED,
      note: 'per the broker',
    });

    await pool.query(
      `UPDATE accounter_schema.poalim_securities_transactions SET trade_date = '2025-03-11'
       WHERE id = $1`,
      [executionId],
    );

    const row = await executionRow(executionId);
    expect((await createProvider().provider.getEventDate(row)).date).toBe(CORRECTED);
  });

  it("reads the execution's owner, and stores the correction under the request's business", async () => {
    const executionId = await seedExecution(OTHER_OWNER_ID);

    expect((await createProvider(OTHER_OWNER_ID).provider.getExecutionDates(executionId))?.owner_id).toBe(
      OTHER_OWNER_ID,
    );

    await createProvider(OTHER_OWNER_ID).provider.setOverride({
      executionId,
      eventDate: CORRECTED,
      note: 'per the broker',
    });
    const { rows } = await pool.query(
      'SELECT owner_id FROM accounter_schema.security_execution_event_date_overrides WHERE execution_id = $1',
      [executionId],
    );
    expect(rows).toEqual([{ owner_id: OTHER_OWNER_ID }]);
  });

  it("checks a trade's price against the security's day-end price on its trade date", async () => {
    const executionId = await seedExecution();
    const row = await executionRow(executionId);
    const { provider, eodPricesProvider } = createProvider(TEST_OWNER_ID, {
      date: TRADE_DATE,
      close: 100,
      currency: 'USD',
    });

    const problems = await provider.getEventDateProblems(TEST_OWNER_ID, row);

    expect(eodPricesProvider.eodPriceLoader.load).toHaveBeenCalledWith({
      securityBusinessId: SECURITY_BUSINESS_ID,
      date: TRADE_DATE,
    });
    expect(problems).toEqual([expect.stringContaining('50% above')]);
  });
});
