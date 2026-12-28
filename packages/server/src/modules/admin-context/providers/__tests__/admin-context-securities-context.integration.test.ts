import { Pool } from 'pg';
import { LedgerRecordsLockProvider } from '../../../ledger/providers/ledger-records-lock.provider.js';
import { LedgerYearEndBalancesProvider } from '../../../ledger/providers/ledger-year-end-balances.provider.js';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { seedAdminOnce } from '../../../../__tests__/helpers/db-fixtures.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { AdminContextProvider } from '../admin-context.provider.js';

/*
 * `updateSecuritiesContext` patches the `businesses_admin.securities_context` jsonb document: read,
 * merged and written back whole, under a row lock. The provider does not validate ids (the
 * resolver does), so the ids here are made up and need not exist.
 */

let pool: Pool;
let ownerId: string;
let originalSecuritiesContext: unknown;
let ownTaxCategoryId: string;

const DIVIDEND_INCOME_ID = '0190a1b2-0000-7000-8000-0000000000d1';
const WITHHOLDING_ID = '0190a1b2-0000-7000-8000-0000000000d2';
const GAIN_ID = '0190a1b2-0000-7000-8000-0000000000d3';
const FEES_PLACEHOLDER_ID = '0190a1b2-0000-7000-8000-0000000000d4';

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

/** A provider as one request sees it: its own DB session */
function createProvider() {
  const authContextProvider = createMockAuthContextProvider(ownerId);
  const dbClient = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new AdminContextProvider(authContextProvider, dbClient, new AuditLogsProvider(dbClient), new LedgerRecordsLockProvider(dbClient),
    new LedgerYearEndBalancesProvider(dbClient));
}

async function storedSecuritiesContext() {
  const { rows } = await pool.query(
    'SELECT securities_context FROM accounter_schema.businesses_admin WHERE id = $1',
    [ownerId],
  );
  return rows[0].securities_context;
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seedAdminOnce(pool);

  const { rows } = await pool.query(
    `SELECT ba.id, ba.securities_context
     FROM accounter_schema.businesses_admin ba
     INNER JOIN accounter_schema.financial_entities fe ON fe.id = ba.id
     WHERE fe.name = 'Admin Business' AND fe.type = 'business'
       AND ba.default_tax_category_id IS NOT NULL
     LIMIT 1`,
  );
  ownerId = rows[0].id;
  originalSecuritiesContext = rows[0].securities_context;

  const taxCategory = await pool.query(
    'SELECT id FROM accounter_schema.tax_categories WHERE owner_id = $1 LIMIT 1',
    [ownerId],
  );
  ownTaxCategoryId = taxCategory.rows[0].id;
});

beforeEach(async () => {
  await pool.query(
    `UPDATE accounter_schema.businesses_admin SET securities_context = '{}' WHERE id = $1`,
    [ownerId],
  );
});

afterAll(async () => {
  await pool.query(
    `UPDATE accounter_schema.businesses_admin SET securities_context = $2 WHERE id = $1`,
    [ownerId, originalSecuritiesContext],
  );
  // Do NOT close the pool here — it is shared with other suites and torn down by global setup.
});

describe('AdminContextProvider.updateSecuritiesContext', () => {
  it('stores a patch and reads it back into the admin context', async () => {
    const context = await createProvider().updateSecuritiesContext({
      sortCode: 990,
      taxCategories: [
        { key: 'FOREIGN_DIVIDEND_INCOME', taxCategoryId: DIVIDEND_INCOME_ID },
        { key: 'FOREIGN_DIVIDEND_WITHHOLDING_TAX', taxCategoryId: WITHHOLDING_ID },
      ],
    });

    expect(context.foreignSecurities).toMatchObject({
      sortCode: 990,
      taxCategories: {
        FOREIGN_DIVIDEND_INCOME: DIVIDEND_INCOME_ID,
        FOREIGN_DIVIDEND_WITHHOLDING_TAX: WITHHOLDING_ID,
      },
    });
    expect(await storedSecuritiesContext()).toEqual({
      sortCode: 990,
      taxCategories: {
        foreignDividendIncome: DIVIDEND_INCOME_ID,
        foreignDividendWithholdingTax: WITHHOLDING_ID,
      },
    });
  });

  it('changes only the keys a later patch names', async () => {
    await createProvider().updateSecuritiesContext({
      sortCode: 990,
      taxCategories: [
        { key: 'FOREIGN_DIVIDEND_INCOME', taxCategoryId: DIVIDEND_INCOME_ID },
        { key: 'FOREIGN_DIVIDEND_WITHHOLDING_TAX', taxCategoryId: WITHHOLDING_ID },
      ],
    });

    await createProvider().updateSecuritiesContext({
      taxCategories: [
        { key: 'FOREIGN_DIVIDEND_WITHHOLDING_TAX', taxCategoryId: null },
        { key: 'FOREIGN_SECURITIES_SALE_GAIN', taxCategoryId: GAIN_ID },
      ],
    });

    expect(await storedSecuritiesContext()).toEqual({
      sortCode: 990,
      taxCategories: {
        foreignDividendIncome: DIVIDEND_INCOME_ID,
        foreignSecuritiesSaleGain: GAIN_ID,
      },
    });
  });

  it('waits for a concurrent writer and merges onto what it wrote', async () => {
    // Another request holds the row and is about to store a key of its own. Merging onto the value
    // read before that write commits would silently drop it.
    const otherRequest = await pool.connect();
    try {
      await otherRequest.query('BEGIN');
      await otherRequest.query(
        'SELECT 1 FROM accounter_schema.businesses_admin WHERE id = $1 FOR UPDATE',
        [ownerId],
      );

      const update = createProvider().updateSecuritiesContext({
        taxCategories: [{ key: 'FOREIGN_SECURITIES_SALE_GAIN', taxCategoryId: GAIN_ID }],
      });
      // let the provider reach the locked row before the other request writes
      await new Promise(resolve => setTimeout(resolve, 200));

      await otherRequest.query(
        'UPDATE accounter_schema.businesses_admin SET securities_context = $2 WHERE id = $1',
        [ownerId, { taxCategories: { foreignDividendIncome: DIVIDEND_INCOME_ID } }],
      );
      await otherRequest.query('COMMIT');
      await update;
    } finally {
      otherRequest.release();
    }

    expect(await storedSecuritiesContext()).toEqual({
      taxCategories: {
        foreignDividendIncome: DIVIDEND_INCOME_ID,
        foreignSecuritiesSaleGain: GAIN_ID,
      },
    });
  });

  it('stores the deprecated updateAdminContext inputs in securities_context only', async () => {
    await createProvider().updateSecuritiesContext({
      taxCategories: [{ key: 'FOREIGN_SECURITIES_FEES', taxCategoryId: FEES_PLACEHOLDER_ID }],
    });

    const context = await createProvider().updateAdminContext({
      foreignSecuritiesFeesCategoryId: ownTaxCategoryId,
    } as never);

    expect(context?.foreignSecurities.foreignSecuritiesFeesCategoryId).toBe(ownTaxCategoryId);
    expect(await storedSecuritiesContext()).toEqual({
      taxCategories: { foreignSecuritiesFees: ownTaxCategoryId },
    });
  });
});
