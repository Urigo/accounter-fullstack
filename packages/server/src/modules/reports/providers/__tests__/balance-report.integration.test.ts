import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { BalanceReportProvider } from '../balance-report.provider.js';

/**
 * `BalanceReportProvider.getNormalizedBalanceTransactions` converts each transaction to USD with
 * the fiat rates of the latest stored date on or before its debit date (ILS per unit of each
 * currency, from `fiat_exchange_rates`).
 */

const OWNER = randomUUID();
const ACCOUNT = randomUUID();
const CHARGE = randomUUID();
/** Far after any other suite's rates, so the latest rate on or before it is this suite's own */
const RATE_DATE = '2032-01-01';
const DEBIT_DATE = '2032-01-04';

let pool: Pool;
const rawTransactionIds: string[] = [];

function createProvider() {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: OWNER },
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
  return new BalanceReportProvider(new TenantAwareDBClient(new DBProvider(pool), authContextProvider));
}

async function insertTransaction(currency: string, amount: number) {
  const originKey = randomUUID();
  const {
    rows: [raw],
  } = await pool.query<{ id: string }>(
    'INSERT INTO accounter_schema.transactions_raw_list (etherscan_id) VALUES ($1) RETURNING id',
    [originKey],
  );
  rawTransactionIds.push(raw!.id);
  await pool.query(
    `INSERT INTO accounter_schema.transactions (
       id, account_id, charge_id, source_id, source_reference, source_origin, origin_key,
       currency, event_date, debit_date, amount, current_balance, business_id, is_fee,
       currency_rate, owner_id
     )
     VALUES ($1, $2, $3, $4, $5, 'TEST', $6, $7, $8, $8, $9, 0, NULL, false, 1, $10)`,
    [
      randomUUID(),
      ACCOUNT,
      CHARGE,
      raw!.id,
      `br-${originKey.slice(0, 8)}`,
      originKey,
      currency,
      DEBIT_DATE,
      amount,
      OWNER,
    ],
  );
}

async function cleanUp() {
  for (const table of ['transactions', 'charges', 'financial_accounts']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [OWNER]);
  }
  await pool.query('DELETE FROM accounter_schema.transactions_raw_list WHERE id = ANY($1)', [
    rawTransactionIds,
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.fiat_exchange_rates WHERE exchange_date = $1', [
    RATE_DATE,
  ]);
  await pool.query(
    'DELETE FROM accounter_schema.fiat_exchange_rate_revisions WHERE exchange_date = $1',
    [RATE_DATE],
  );
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);

  for (const [currency, rate] of [
    ['USD', '4'],
    ['EUR', '4.4'],
    ['JPY', '0.03'],
  ]) {
    await pool.query(
      `INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
       VALUES ($1, $2, $3, 'LEGACY')
       ON CONFLICT (exchange_date, currency) DO UPDATE SET rate = EXCLUDED.rate`,
      [RATE_DATE, currency, rate],
    );
  }

  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type) VALUES ($1, $2, 'business')`,
    [OWNER, 'balance report owner'],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  await pool.query(
    `INSERT INTO accounter_schema.financial_accounts (id, account_number, type, owner_id)
     VALUES ($1, $2, 'BANK_ACCOUNT', $3)`,
    [ACCOUNT, `br-${ACCOUNT.slice(0, 8)}`, OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.charges (id, owner_id) VALUES ($1, $2)', [
    CHARGE,
    OWNER,
  ]);
  await insertTransaction('USD', 100);
  await insertTransaction('ILS', 400);
  await insertTransaction('EUR', 100);
  // per-100 quote at BOI, stored per unit
  await insertTransaction('JPY', 10_000);
  // no AUD rate is stored
  await insertTransaction('AUD', 100);
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('BalanceReportProvider.getNormalizedBalanceTransactions', () => {
  it('converts each currency to USD at the latest rates on or before the debit date', async () => {
    const rows = await createProvider().getNormalizedBalanceTransactions({
      ownerId: OWNER,
      fromDate: '2032-01-01' as TimelessDateString,
      toDate: '2032-01-31' as TimelessDateString,
    });

    const byCurrency = Object.fromEntries(
      rows.map(row => [row.currency, row.amount_usd == null ? null : Number(row.amount_usd)]),
    );
    expect(byCurrency).toEqual({
      USD: 100,
      ILS: 100,
      EUR: 110,
      JPY: 75,
      AUD: null,
    });
  });
});
