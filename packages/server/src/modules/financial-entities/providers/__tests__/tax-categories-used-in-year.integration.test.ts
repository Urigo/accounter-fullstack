import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { TaxCategoriesProvider } from '../tax-categories.provider.js';
import { ClassificationHistoryProvider } from '../classification-history.provider.js';

let pool: Pool;

const OWNER_ID = '00000000-0000-0000-0000-00000000c900';
const REVENUE = '00000000-0000-0000-0000-00000000c901';
const EXPENSES = '00000000-0000-0000-0000-00000000c902';
const VAT = '00000000-0000-0000-0000-00000000c903';
const UNUSED = '00000000-0000-0000-0000-00000000c904';
const TAX_CATEGORIES = [
  [REVENUE, 'Used-in-year revenue'],
  [EXPENSES, 'Used-in-year expenses'],
  [VAT, 'Used-in-year VAT'],
  [UNUSED, 'Used-in-year unused'],
] as const;
const SEEDED_IDS = new Set<string>(TAX_CATEGORIES.map(([id]) => id));
const CHARGE_ID = '00000000-0000-0000-0000-00000000c910';

function createProvider(): TaxCategoriesProvider {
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
  const adminContextProvider = {
    getVerifiedAdminContext: () => Promise.resolve({ ownerId: OWNER_ID }),
  } as unknown as AdminContextProvider;
  // The year query reads through the DB client only.
  return new TaxCategoriesProvider(
    new TenantAwareDBClient(new DBProvider(pool), authContextProvider),
    adminContextProvider,
    {} as never,
    {} as never,
    new ClassificationHistoryProvider(new TenantAwareDBClient(new DBProvider(pool), authContextProvider)),
  );
}

/**
 * Names of this suite's tax categories used in `year`. The test pool connects as a BYPASSRLS
 * superuser and other suites seed concurrently, so the result is narrowed to the rows seeded here.
 */
async function usedNames(year: number): Promise<string[]> {
  const taxCategories = await createProvider().getTaxCategoriesUsedInYear(year);
  return taxCategories
    .filter(taxCategory => SEEDED_IDS.has(taxCategory.id!))
    .map(taxCategory => taxCategory.name!)
    .sort();
}

async function cleanUp() {
  await pool.query('DELETE FROM accounter_schema.ledger_records WHERE charge_id = $1', [CHARGE_ID]);
  await pool.query('DELETE FROM accounter_schema.charges WHERE id = $1', [CHARGE_ID]);
  await pool.query('DELETE FROM accounter_schema.tax_categories WHERE id = ANY($1)', [
    [...SEEDED_IDS],
  ]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1)', [
    [...SEEDED_IDS],
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER_ID]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await cleanUp();

  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'tax-categories-used-in-year-test-owner', 'business', NULL)`,
    [OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $1, 'ISR')`,
    [OWNER_ID],
  );
  for (const [id, name] of TAX_CATEGORIES) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
       VALUES ($1, $2, 'tax_category', $3)`,
      [id, name, OWNER_ID],
    );
    await pool.query('INSERT INTO accounter_schema.tax_categories (id, owner_id) VALUES ($1, $2)', [
      id,
      OWNER_ID,
    ]);
  }

  // Revenue and VAT (as a second entity) in 2025, expenses on the last day of 2024
  await pool.query(
    'INSERT INTO accounter_schema.charges (id, owner_id, user_description) VALUES ($1, $2, $3)',
    [CHARGE_ID, OWNER_ID, 'tax-categories-used-in-year-test-charge'],
  );
  for (const [invoiceDate, debitEntity1, creditEntity1, creditEntity2] of [
    ['2025-01-01', OWNER_ID, REVENUE, VAT],
    ['2024-12-31', EXPENSES, OWNER_ID, null],
  ] as const) {
    await pool.query(
      `INSERT INTO accounter_schema.ledger_records (
         owner_id, charge_id, currency, invoice_date, value_date,
         debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1,
         credit_entity2, credit_local_amount2
       )
       VALUES ($1, $2, 'ILS', $3, $3, $4, 117, $5, 100, $6, 17)`,
      [OWNER_ID, CHARGE_ID, invoiceDate, debitEntity1, creditEntity1, creditEntity2],
    );
  }
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('TaxCategoriesProvider.getTaxCategoriesUsedInYear', () => {
  it('returns the tax categories in a ledger record of the year, as any entity', async () => {
    expect(await usedNames(2025)).toEqual(['Used-in-year VAT', 'Used-in-year revenue']);
  });

  it('goes by the calendar year of the invoice date', async () => {
    expect(await usedNames(2024)).toEqual(['Used-in-year expenses']);
  });

  it('returns the same columns as the unfiltered list', async () => {
    // TaxCategory.revalueAtYearEnd is non-null, so the filtered rows must carry it too
    const [revenue] = (await createProvider().getTaxCategoriesUsedInYear(2025)).filter(
      taxCategory => taxCategory.id === REVENUE,
    );
    expect(revenue?.revalue_at_year_end).toBe(false);
    expect(revenue?.tax_excluded).toBe(false);
  });

  it('returns none in a year without ledger records', async () => {
    expect(await usedNames(2026)).toEqual([]);
  });
});
