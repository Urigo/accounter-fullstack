import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { ownedAccountKey } from '../../helpers/security-bank-balance.helper.js';
import { SecurityBankBalancesProvider } from '../security-bank-balances.provider.js';

let pool: Pool;

// Two tenants this suite owns. It connects as a superuser, which bypasses RLS, so it reads both
// at once, as a read scope covering several businesses does.
const OWNER_ID = '00000000-0000-0000-0000-00000000b5c1';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-00000000b5c2';
const OWNERS = [OWNER_ID, OTHER_OWNER_ID];
const SECURITY_BUSINESS_ID = '00000000-0000-0000-0000-00000000b5c3';

// Made-up values only, never taken from a real bank response.
const ACCOUNT = { bankNumber: 12, branchNumber: 999, accountNumber: 900003 };
const QUIET_ACCOUNT = { bankNumber: 12, branchNumber: 998, accountNumber: 900004 };
const SECURITY_KEY = '99000005';

function createMockAuthContextProvider(businessId: string): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId },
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
}

function createProvider() {
  const authContextProvider = createMockAuthContextProvider(OWNER_ID);
  return new SecurityBankBalancesProvider(
    new TenantAwareDBClient(new DBProvider(pool), authContextProvider),
  );
}

async function insertBankAccount(ownerId: string, account: typeof ACCOUNT): Promise<string> {
  const {
    rows: [{ id }],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.financial_accounts (account_number, type, owner, owner_id)
     VALUES ($1, 'BANK_ACCOUNT', $2, $2)
     RETURNING id`,
    [String(account.accountNumber), ownerId],
  );
  await pool.query(
    `INSERT INTO accounter_schema.financial_bank_accounts (id, bank_number, branch_number, owner_id)
     VALUES ($1, $2, $3, $4)`,
    [id, account.bankNumber, account.branchNumber, ownerId],
  );
  return id;
}

async function insertScrape(account: typeof ACCOUNT, asOfDate: string) {
  await pool.query(
    `INSERT INTO accounter_schema.poalim_security_balance_scrapes
       (owner_id, bank_number, branch_number, account_number, as_of_date, scraped_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      OWNER_ID,
      account.bankNumber,
      account.branchNumber,
      account.accountNumber,
      asOfDate,
      `${asOfDate}T13:00:00Z`,
    ],
  );
}

async function insertBalance(asOfDate: string, units: number) {
  await pool.query(
    `INSERT INTO accounter_schema.poalim_security_balances
       (owner_id, bank_number, branch_number, account_number, security_key, as_of_date,
        scraped_at, units, morning_units)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
    [
      OWNER_ID,
      ACCOUNT.bankNumber,
      ACCOUNT.branchNumber,
      ACCOUNT.accountNumber,
      SECURITY_KEY,
      asOfDate,
      `${asOfDate}T13:00:00Z`,
      units,
    ],
  );
}

async function deleteSuiteRows() {
  for (const table of [
    'poalim_security_balances',
    'poalim_security_balance_scrapes',
    'financial_accounts',
  ]) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = ANY($1)`, [OWNERS]);
  }
  // security_identifiers and businesses_securities cascade from the business.
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [SECURITY_BUSINESS_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [
    SECURITY_BUSINESS_ID,
  ]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  for (const [index, ownerId] of OWNERS.entries()) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name)
       VALUES ($1, $2)
       ON CONFLICT (id) DO NOTHING`,
      [ownerId, `security-bank-balances-test-owner-${index}`],
    );
    await pool.query(
      `INSERT INTO accounter_schema.businesses (id, owner_id)
       VALUES ($1, $1)
       ON CONFLICT (id) DO NOTHING`,
      [ownerId],
    );
  }
});

afterAll(async () => {
  await deleteSuiteRows();
  for (const ownerId of OWNERS) {
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [ownerId]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [ownerId]);
  }
  // Do NOT close the pool here: it is shared, and vitest-global-setup tears it down.
});

beforeEach(async () => {
  await deleteSuiteRows();
});

describe('getFinancialAccountIdsByOwnedTuple', () => {
  it("tells apart two owners' accounts with the same bank, branch and number", async () => {
    const ownAccountId = await insertBankAccount(OWNER_ID, ACCOUNT);
    const otherAccountId = await insertBankAccount(OTHER_OWNER_ID, ACCOUNT);

    const accountIds = await createProvider().getFinancialAccountIdsByOwnedTuple();

    expect(ownAccountId).not.toBe(otherAccountId);
    expect(accountIds.get(ownedAccountKey(OWNER_ID, ACCOUNT))).toBe(ownAccountId);
    expect(accountIds.get(ownedAccountKey(OTHER_OWNER_ID, ACCOUNT))).toBe(otherAccountId);
  });
});

describe('latestBalancesByBusinessIdLoader', () => {
  it("reads the security's latest rows together with every account's latest scrape day", async () => {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, owner_id, name, type)
       VALUES ($1, $2, 'DEMO ETF', 'business')`,
      [SECURITY_BUSINESS_ID, OWNER_ID],
    );
    await pool.query(`INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)`, [
      SECURITY_BUSINESS_ID,
      OWNER_ID,
    ]);
    await pool.query(
      `INSERT INTO accounter_schema.businesses_securities (id, owner_id, isin, eng_name, symbol)
       VALUES ($1, $2, 'ZZB5C3000001', 'DEMO ETF', 'DEMO')`,
      [SECURITY_BUSINESS_ID, OWNER_ID],
    );
    await pool.query(
      `INSERT INTO accounter_schema.security_identifiers
         (owner_id, business_id, identifier_type, identifier_value)
       VALUES ($1, $2, 'POALIM_SECURITY_KEY', $3)`,
      [OWNER_ID, SECURITY_BUSINESS_ID, SECURITY_KEY],
    );
    await insertScrape(ACCOUNT, '2026-03-09');
    await insertScrape(ACCOUNT, '2026-03-10');
    await insertBalance('2026-03-09', 8);
    await insertBalance('2026-03-10', 10);
    // Scraped, listing nothing: it has a scrape day but no rows.
    await insertScrape(QUIET_ACCOUNT, '2026-03-11');

    const provider = createProvider();
    const [reading, unknown] = await Promise.all([
      provider.latestBalancesByBusinessIdLoader.load(SECURITY_BUSINESS_ID),
      provider.latestBalancesByBusinessIdLoader.load('00000000-0000-0000-0000-00000000b5c4'),
    ]);

    expect(reading.rows.map(row => [row.as_of_date, row.security_key, Number(row.units)])).toEqual([
      ['2026-03-10', SECURITY_KEY, 10],
    ]);
    expect(reading.accountLatestDates.get(ownedAccountKey(OWNER_ID, ACCOUNT))).toBe('2026-03-10');
    expect(reading.accountLatestDates.get(ownedAccountKey(OWNER_ID, QUIET_ACCOUNT))).toBe(
      '2026-03-11',
    );
    expect(unknown.rows).toEqual([]);
    expect(unknown.accountLatestDates).toBe(reading.accountLatestDates);
  });
});
