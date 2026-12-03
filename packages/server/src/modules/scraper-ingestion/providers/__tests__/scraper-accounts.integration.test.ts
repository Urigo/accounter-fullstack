import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import {
  ensureBusinessForEntity,
  ensureFinancialEntity,
} from '../../../../__tests__/helpers/seed-helpers.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { MAX_ACCOUNTS_PER_CHECK, ScraperAccountsProvider } from '../scraper-accounts.provider.js';

// Made-up numbers, distinct from the other scraper tests' accounts.
const BANK = '99800000000001';
const CARD = '9811';
const OTHER_BUSINESS_BANK = '99800000000002';

let pool: Pool;
let businessA: string;
let businessB: string;

function providerFor(businessId: string | null): ScraperAccountsProvider {
  const auth = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'scraper',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  return new ScraperAccountsProvider(new TenantAwareDBClient(new DBProvider(pool), auth), auth);
}

async function createBusiness(
  name: string,
  accounts: ReadonlyArray<readonly [string, 'BANK_ACCOUNT' | 'CREDIT_CARD']>,
): Promise<string> {
  const client = await pool.connect();
  try {
    const { id } = await ensureFinancialEntity(client, { name, type: 'business' });
    await ensureBusinessForEntity(client, id, { ownerId: id });
    await client.query(`UPDATE accounter_schema.financial_entities SET owner_id = $1 WHERE id = $1`, [
      id,
    ]);
    for (const [number, type] of accounts) {
      await client.query(
        `INSERT INTO accounter_schema.financial_accounts (account_number, type, owner, owner_id)
         SELECT $1, $2::accounter_schema.financial_account_type, $3, $3
         WHERE NOT EXISTS (
           SELECT 1 FROM accounter_schema.financial_accounts
           WHERE account_number = $1 AND owner_id = $3
         )`,
        [number, type, id],
      );
    }
    return id;
  } finally {
    client.release();
  }
}

describe('ScraperAccountsProvider.accountsSetUp', () => {
  beforeAll(async () => {
    pool = await connectTestDb();
    await runMigrationsIfNeeded(pool);
    businessA = await createBusiness('Scraper Accounts Test A', [
      [BANK, 'BANK_ACCOUNT'],
      [CARD, 'CREDIT_CARD'],
    ]);
    businessB = await createBusiness('Scraper Accounts Test B', [
      [OTHER_BUSINESS_BANK, 'BANK_ACCOUNT'],
    ]);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('reports nothing missing when the account and the card are set up', async () => {
    const result = await providerFor(businessA).accountsSetUp([
      { accountNumber: BANK, accountType: 'BANK_ACCOUNT' },
      { accountNumber: CARD, accountType: 'CREDIT_CARD' },
    ]);
    expect(result).toEqual({ businessId: businessA, missing: [] });
  });

  it('counts a number set up with the other type as missing', async () => {
    const result = await providerFor(businessA).accountsSetUp([
      { accountNumber: CARD, accountType: 'BANK_ACCOUNT' },
      { accountNumber: BANK, accountType: 'CREDIT_CARD' },
    ]);
    expect(result.missing).toEqual([
      { accountNumber: CARD, accountType: 'BANK_ACCOUNT' },
      { accountNumber: BANK, accountType: 'CREDIT_CARD' },
    ]);
  });

  it("counts another business's account as missing, and reports the key's own business", async () => {
    const result = await providerFor(businessA).accountsSetUp([
      { accountNumber: OTHER_BUSINESS_BANK, accountType: 'BANK_ACCOUNT' },
      { accountNumber: OTHER_BUSINESS_BANK, accountType: 'BANK_ACCOUNT' },
      { accountNumber: BANK, accountType: 'BANK_ACCOUNT' },
    ]);
    expect(result).toEqual({
      businessId: businessA,
      missing: [{ accountNumber: OTHER_BUSINESS_BANK, accountType: 'BANK_ACCOUNT' }],
    });
    expect(businessB).not.toBe(businessA);
  });

  it('refuses a key without a business', async () => {
    await expect(
      providerFor(null).accountsSetUp([{ accountNumber: BANK, accountType: 'BANK_ACCOUNT' }]),
    ).rejects.toThrow(/No business/);
  });

  it(`refuses more than ${MAX_ACCOUNTS_PER_CHECK} accounts`, async () => {
    const accounts = Array.from({ length: MAX_ACCOUNTS_PER_CHECK + 1 }, (_, i) => ({
      accountNumber: String(i),
      accountType: 'BANK_ACCOUNT' as const,
    }));
    await expect(providerFor(businessA).accountsSetUp(accounts)).rejects.toThrow(/at most/);
  });
});
