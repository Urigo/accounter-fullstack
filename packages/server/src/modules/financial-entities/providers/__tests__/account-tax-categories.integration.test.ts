import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { Currency } from '../../../../shared/enums.js';
import { LockedPeriodUseProvider } from '../locked-period-use.provider.js';
import { TaxCategoriesProvider } from '../tax-categories.provider.js';
import { ClassificationHistoryProvider } from '../classification-history.provider.js';

/**
 * A securities account's tax categories against a real database: next to its usual (tradable) tax
 * category per currency it may keep a non-tradable (לא סחיר) one, which the account lookups, the
 * owner-wide list revaluation runs on, and tax-category merging must all see.
 */

let pool: Pool;

const OWNER = randomUUID();
const SECURITIES_ACCOUNT = randomUUID();
const TRADABLE_USD = randomUUID();
const NON_TRADABLE_USD = randomUUID();
const TRADABLE_EUR = randomUUID();
const MERGED_NON_TRADABLE = randomUUID();

function createProvider(): TaxCategoriesProvider {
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
  const adminContextProvider = {
    getVerifiedAdminContext: () => Promise.resolve({ ownerId: OWNER }),
  } as unknown as AdminContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new TaxCategoriesProvider(
db,
adminContextProvider,
new AuditLogsProvider(db),
new LockedPeriodUseProvider(adminContextProvider),
new ClassificationHistoryProvider(db),
);
}

async function seedTaxCategory(id: string, name: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'tax_category', $3)`,
    [id, name, OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.tax_categories (id, owner_id) VALUES ($1, $2)', [
    id,
    OWNER,
  ]);
}

async function cleanUp() {
  await pool.query(
    'DELETE FROM accounter_schema.financial_accounts_tax_categories WHERE owner_id = $1',
    [OWNER],
  );
  await pool.query('DELETE FROM accounter_schema.financial_accounts WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.tax_categories WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);

  // `financial_entities.owner_id` references `businesses`, so the owner is created self-owned
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'account-tax-categories owner', 'business', NULL)`,
    [OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  await seedTaxCategory(TRADABLE_USD, 'Foreign Securities USD');
  await seedTaxCategory(NON_TRADABLE_USD, 'Non-tradable Foreign Securities USD');
  await seedTaxCategory(TRADABLE_EUR, 'Foreign Securities EUR');
  await seedTaxCategory(MERGED_NON_TRADABLE, 'Non-tradable Foreign Securities USD (merged)');

  await pool.query(
    `INSERT INTO accounter_schema.financial_accounts (id, account_number, type, owner, owner_id)
     VALUES ($1, $2, 'FOREIGN_SECURITIES', $3, $3)`,
    [SECURITIES_ACCOUNT, `foreign_securities_${SECURITIES_ACCOUNT.slice(0, 8)}`, OWNER],
  );
  // USD has both a tradable and a non-tradable category, EUR only a tradable one
  await pool.query(
    `INSERT INTO accounter_schema.financial_accounts_tax_categories
       (financial_account_id, currency, tax_category_id, non_tradable_tax_category_id, owner_id)
     VALUES ($1, 'USD', $2, $3, $5), ($1, 'EUR', $4, NULL, $5)`,
    [SECURITIES_ACCOUNT, TRADABLE_USD, NON_TRADABLE_USD, TRADABLE_EUR, OWNER],
  );
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('account tax categories with a non-tradable category', () => {
  it('returns the non-tradable category next to the tradable one of an account and currency', async () => {
    const loader = createProvider().taxCategoryByFinancialAccountIdsAndCurrenciesLoader;
    const [usd, eur] = await Promise.all([
      loader.load({ financialAccountId: SECURITIES_ACCOUNT, currency: Currency.Usd }),
      loader.load({ financialAccountId: SECURITIES_ACCOUNT, currency: Currency.Eur }),
    ]);

    expect(usd).toMatchObject({ id: TRADABLE_USD, non_tradable_tax_category_id: NON_TRADABLE_USD });
    expect(eur).toMatchObject({ id: TRADABLE_EUR, non_tradable_tax_category_id: null });
  });

  it("lists the non-tradable categories among the owner's account tax categories", async () => {
    const categories =
      await createProvider().taxCategoryByFinancialAccountOwnerIdsLoader.load(OWNER);

    expect(
      categories.map(category => [category.id, category.currency]).sort(),
    ).toEqual(
      [
        [TRADABLE_USD, 'USD'],
        [NON_TRADABLE_USD, 'USD'],
        [TRADABLE_EUR, 'EUR'],
      ].sort(),
    );
  });

  it('moves a merged non-tradable category to its replacement', async () => {
    const provider = createProvider();
    await provider.replaceTaxCategory(MERGED_NON_TRADABLE, NON_TRADABLE_USD);

    const { rows } = await pool.query<{ tax_category_id: string; non_tradable_tax_category_id: string }>(
      `SELECT tax_category_id, non_tradable_tax_category_id
       FROM accounter_schema.financial_accounts_tax_categories
       WHERE financial_account_id = $1 AND currency = 'USD'`,
      [SECURITIES_ACCOUNT],
    );
    expect(rows).toEqual([
      { tax_category_id: TRADABLE_USD, non_tradable_tax_category_id: MERGED_NON_TRADABLE },
    ]);
  });
});
