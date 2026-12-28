import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { LockedPeriodUseProvider } from '../locked-period-use.provider.js';
import { TaxCategoriesProvider } from '../tax-categories.provider.js';
import { ClassificationHistoryProvider } from '../classification-history.provider.js';

/**
 * Tax categories flagged to be revalued at year-end (`revalue_at_year_end`) against a real
 * database: the flag is off by default, set and cleared through the update and insert paths, and
 * the owner-wide list the year-end exchange revaluation runs on finds exactly the flagged ones.
 */

let pool: Pool;

const OWNER = randomUUID();
const CREDITS = randomUUID();
const DEPOSITS = randomUUID();
const INSERTED = randomUUID();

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
    // no ledger lock: this suite is about what is stored
    getLedgerLockForUpdate: () => Promise.resolve(null),
  } as unknown as AdminContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new TaxCategoriesProvider(
db,
adminContextProvider,
// the owner of this suite is no business row, which an audit entry needs: not written here
    { log: async () => undefined } as never,
new LockedPeriodUseProvider(adminContextProvider),
new ClassificationHistoryProvider(db),
);
}

async function seedFinancialEntity(id: string, name: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'tax_category', $3)`,
    [id, name, OWNER],
  );
}

async function seedTaxCategory(id: string, name: string) {
  await seedFinancialEntity(id, name);
  await pool.query('INSERT INTO accounter_schema.tax_categories (id, owner_id) VALUES ($1, $2)', [
    id,
    OWNER,
  ]);
}

async function cleanUp() {
  await pool.query('DELETE FROM accounter_schema.tax_categories WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await cleanUp();

  // `financial_entities.owner_id` references `businesses`, so the owner is created self-owned
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'revalued-tax-categories owner', 'business', NULL)`,
    [OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  await seedTaxCategory(CREDITS, 'Supplier Credits');
  await seedTaxCategory(DEPOSITS, 'Supplier Deposits');
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('tax categories revalued at year-end', () => {
  it('is off by default', async () => {
    const provider = createProvider();
    const credits = await provider.taxCategoryByIdLoader.load(CREDITS);
    expect(credits?.revalue_at_year_end).toBe(false);
    expect(await provider.revaluedTaxCategoriesByOwnerIdLoader.load(OWNER)).toEqual([]);
  });

  it('lists the flagged tax categories of the owner, and only those', async () => {
    const provider = createProvider();
    // the loaders are read first, so a stale cache would show
    await provider.revaluedTaxCategoriesByOwnerIdLoader.load(OWNER);
    await provider.updateTaxCategory({ taxCategoryId: CREDITS, revalueAtYearEnd: true });

    const revalued = await provider.revaluedTaxCategoriesByOwnerIdLoader.load(OWNER);
    expect(revalued.map(({ id, name }) => ({ id, name }))).toEqual([
      { id: CREDITS, name: 'Supplier Credits' },
    ]);
    expect((await provider.taxCategoryByIdLoader.load(CREDITS))?.revalue_at_year_end).toBe(true);
  });

  it('keeps the flag when an update leaves it out, and clears it when asked', async () => {
    const provider = createProvider();
    await provider.updateTaxCategory({ taxCategoryId: CREDITS, taxExcluded: true });
    expect((await provider.taxCategoryByIdLoader.load(CREDITS))?.revalue_at_year_end).toBe(true);

    await provider.updateTaxCategory({ taxCategoryId: CREDITS, revalueAtYearEnd: false });
    expect(await provider.revaluedTaxCategoriesByOwnerIdLoader.load(OWNER)).toEqual([]);
  });

  it('stores the flag a new tax category is created with', async () => {
    const provider = createProvider();
    await seedFinancialEntity(INSERTED, 'New Supplier Deposits');
    await provider.insertTaxCategory({ id: INSERTED, taxExcluded: false, revalueAtYearEnd: true });
    // a tax category created without it is off
    expect((await provider.taxCategoryByIdLoader.load(DEPOSITS))?.revalue_at_year_end).toBe(false);

    const revalued = await provider.revaluedTaxCategoriesByOwnerIdLoader.load(OWNER);
    expect(revalued.map(({ id }) => id)).toEqual([INSERTED]);
  });
});
