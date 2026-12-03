import type { Injector } from 'graphql-modules';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { FinancialAccountsTaxCategoriesProvider } from '../../providers/financial-accounts-tax-categories.provider.js';
import { FinancialAccountsProvider } from '../../providers/financial-accounts.provider.js';
import { FinancialBankAccountsProvider } from '../../providers/financial-bank-accounts.provider.js';
import { financialAccountsResolvers } from '../financial-accounts.resolver.js';

/**
 * `createFinancialAccount` against a real database: the account, its bank details and its tax
 * categories are one transaction, so a failure at any step leaves none of them behind.
 */

let pool: Pool;

const OWNER_ID = '00000000-0000-4000-8000-00000000ac10';
const TAX_CATEGORY_ID = '00000000-0000-4000-8000-00000000ac11';
const UNKNOWN_TAX_CATEGORY_ID = '00000000-0000-4000-8000-00000000acff';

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

function createInjector(): Injector {
  const db = new TenantAwareDBClient(new DBProvider(pool), createMockAuthContextProvider(OWNER_ID));
  const adminContextProvider = {
    getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }),
  } as unknown as AdminContextProvider;
  const providers = new Map<unknown, unknown>([
    [TenantAwareDBClient, db],
    [AdminContextProvider, adminContextProvider],
    [FinancialAccountsProvider, new FinancialAccountsProvider(db, adminContextProvider)],
    [FinancialBankAccountsProvider, new FinancialBankAccountsProvider(db, adminContextProvider)],
    [
      FinancialAccountsTaxCategoriesProvider,
      new FinancialAccountsTaxCategoriesProvider(db, adminContextProvider),
    ],
  ]);
  return {
    get: (token: unknown) => {
      const provider = providers.get(token);
      if (!provider) {
        throw new Error(`Unexpected provider ${String(token)}`);
      }
      return provider;
    },
  } as unknown as Injector;
}

function createFinancialAccount(input: Record<string, unknown>) {
  const resolver = financialAccountsResolvers.Mutation?.createFinancialAccount as unknown;
  const resolve =
    typeof resolver === 'function' ? resolver : (resolver as { resolve: unknown }).resolve;
  return (
    resolve as (parent: unknown, args: unknown, context: unknown, info: unknown) => Promise<unknown>
  )({}, { input }, { injector: createInjector() }, {});
}

async function countRows(accountNumber: string) {
  const { rows } = await pool.query<{ accounts: number; details: number; taxCategories: number }>(
    `SELECT
       (SELECT count(*)::int FROM accounter_schema.financial_accounts
          WHERE owner_id = $1 AND account_number = $2) AS accounts,
       (SELECT count(*)::int FROM accounter_schema.financial_bank_accounts b
          JOIN accounter_schema.financial_accounts a ON a.id = b.id
          WHERE a.owner_id = $1 AND a.account_number = $2) AS details,
       (SELECT count(*)::int FROM accounter_schema.financial_accounts_tax_categories t
          JOIN accounter_schema.financial_accounts a ON a.id = t.financial_account_id
          WHERE a.owner_id = $1 AND a.account_number = $2) AS "taxCategories"`,
    [OWNER_ID, accountNumber],
  );
  return rows[0];
}

async function cleanUp() {
  const accounts = `SELECT id FROM accounter_schema.financial_accounts WHERE owner_id = $1`;
  await pool.query(
    `DELETE FROM accounter_schema.financial_accounts_tax_categories
     WHERE financial_account_id IN (${accounts})`,
    [OWNER_ID],
  );
  await pool.query(
    `DELETE FROM accounter_schema.financial_bank_accounts WHERE id IN (${accounts})`,
    [OWNER_ID],
  );
  await pool.query('DELETE FROM accounter_schema.financial_accounts WHERE owner_id = $1', [
    OWNER_ID,
  ]);
  await pool.query('DELETE FROM accounter_schema.tax_categories WHERE id = $1', [TAX_CATEGORY_ID]);
  // The tax category's entity is owned by the business, so it goes before the business row.
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [
    TAX_CATEGORY_ID,
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER_ID]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await cleanUp();

  // The tenant's own row is self-owned: entity first with a null owner, then its business row.
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'create-financial-account-integration-owner', 'business', NULL)`,
    [OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $1, 'ISR')`,
    [OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'create-financial-account-integration-bank', 'tax_category', $2)`,
    [TAX_CATEGORY_ID, OWNER_ID],
  );
  await pool.query('INSERT INTO accounter_schema.tax_categories (id, owner_id) VALUES ($1, $2)', [
    TAX_CATEGORY_ID,
    OWNER_ID,
  ]);
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

const bankAccount = {
  name: 'Leumi 12345',
  ownerId: OWNER_ID,
  type: 'BANK_ACCOUNT',
  privateOrBusiness: 'BUSINESS',
  bankAccountDetails: { bankNumber: 10, branchNumber: 800 },
};

describe('createFinancialAccount (database)', () => {
  it('stores the account, its bank details and its tax categories together', async () => {
    const number = '9910000001';

    await expect(
      createFinancialAccount({
        ...bankAccount,
        number,
        currencies: [{ currency: 'USD', taxCategoryId: TAX_CATEGORY_ID }],
      }),
    ).resolves.toMatchObject({ account_number: number });
    expect(await countRows(number)).toEqual({ accounts: 1, details: 1, taxCategories: 1 });
  });

  it('leaves no account behind when a tax category does not exist', async () => {
    const number = '9910000002';

    await expect(
      createFinancialAccount({
        ...bankAccount,
        number,
        currencies: [{ currency: 'USD', taxCategoryId: UNKNOWN_TAX_CATEGORY_ID }],
      }),
    ).rejects.toThrow('Failed to create financial account');
    expect(await countRows(number)).toEqual({ accounts: 0, details: 0, taxCategories: 0 });
  });
});
