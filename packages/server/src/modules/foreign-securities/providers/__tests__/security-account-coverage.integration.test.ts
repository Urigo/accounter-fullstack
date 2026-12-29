import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { SecurityAccountCoverageProvider } from '../security-account-coverage.provider.js';

let pool: Pool;

// Made-up values only. The suite owns both tenants, and connects as a superuser, which bypasses RLS.
const OWNER_ID = '00000000-0000-0000-0000-00000000c0f1';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-00000000c0f2';
const OWNERS = [OWNER_ID, OTHER_OWNER_ID];
const YEAR = { fromDate: '2025-01-01', toDate: '2025-12-31' } as const;

const authContextProvider = {
  getAuthContext: () =>
    Promise.resolve({
      authType: 'apiKey' as const,
      token: 'test-token',
      tenant: { businessId: OWNER_ID },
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

const readDates = () =>
  new SecurityAccountCoverageProvider(
    new TenantAwareDBClient(new DBProvider(pool), authContextProvider),
  ).getAccountsLastReadDates({ ownerId: OWNER_ID, ...YEAR });

async function insertScrape(accountNumber: number, day: string, ownerId = OWNER_ID) {
  await pool.query(
    `INSERT INTO accounter_schema.poalim_security_balance_scrapes
       (owner_id, bank_number, branch_number, account_number, as_of_date, scraped_at)
     VALUES ($1, 12, 999, $2, $3, $4)`,
    [ownerId, accountNumber, day, `${day}T13:00:00Z`],
  );
}

async function insertExecution(accountNumber: number, day: string, ownerId = OWNER_ID) {
  await pool.query(
    `INSERT INTO accounter_schema.poalim_securities_transactions
       (owner_id, bank_number, branch_number, account_number, security, trade_date, trade_type,
        transaction_type)
     VALUES ($1, 12, 999, $2, '99000006', $3, 'mock', 'mock')`,
    [ownerId, accountNumber, day],
  );
}

async function deleteSuiteRows() {
  for (const table of ['poalim_security_balance_scrapes', 'poalim_securities_transactions']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = ANY($1)`, [OWNERS]);
  }
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  for (const [index, ownerId] of OWNERS.entries()) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name)
       VALUES ($1, $2)
       ON CONFLICT (id) DO NOTHING`,
      [ownerId, `security-account-coverage-test-owner-${index}`],
    );
    await pool.query(
      `INSERT INTO accounter_schema.businesses (id, owner_id)
       VALUES ($1, $1)
       ON CONFLICT (id) DO NOTHING`,
      [ownerId],
    );
  }
});

beforeEach(deleteSuiteRows);

afterAll(async () => {
  await deleteSuiteRows();
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = ANY($1)', [OWNERS]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1)', [OWNERS]);
  await pool.end();
});

describe('SecurityAccountCoverageProvider', () => {
  it('gives the later of the last scrape and the last execution of each account', async () => {
    await insertExecution(900_001, '2025-03-12');
    await insertScrape(900_001, '2026-01-20');
    await insertExecution(900_002, '2025-08-01');
    await insertScrape(900_002, '2025-06-01');

    expect(await readDates()).toEqual([
      { bank_number: 12, branch_number: 999, account_number: 900_001, last_read_date: '2026-01-20' },
      { bank_number: 12, branch_number: 999, account_number: 900_002, last_read_date: '2025-08-01' },
    ]);
  });

  it('lists only accounts that were active in the period, of the given owner', async () => {
    await insertExecution(900_003, '2024-12-31');
    await insertScrape(900_004, '2026-01-01');
    await insertExecution(900_005, '2025-05-01', OTHER_OWNER_ID);

    expect(await readDates()).toEqual([]);
  });
});
