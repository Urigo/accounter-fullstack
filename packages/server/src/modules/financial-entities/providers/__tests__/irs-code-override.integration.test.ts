import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { BusinessesOperationProvider } from '../businesses-operation.provider.js';
import type { BusinessesProvider } from '../businesses.provider.js';
import { FinancialEntitiesProvider } from '../financial-entities.provider.js';
import type { TaxCategoriesProvider } from '../tax-categories.provider.js';
import { ClassificationHistoryProvider } from '../classification-history.provider.js';

/**
 * A financial entity's own IRS code against a real database: an update that leaves it out keeps
 * it, a new one replaces it, and `clearIrsCode` drops it, so the entity follows its sort code's
 * default IRS code again.
 */

let pool: Pool;

const OWNER = randomUUID();
const ENTITY = randomUUID();

function createProvider(): FinancialEntitiesProvider {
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
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new FinancialEntitiesProvider(
    db,
    { invalidateBusinessById: () => undefined } as unknown as BusinessesProvider,
    {} as BusinessesOperationProvider,
    { invalidateTaxCategoryById: () => undefined } as unknown as TaxCategoriesProvider,
    // The owner has no admin context and no ledger lock: this suite is about what is stored.
    {
      getVerifiedAdminContext: async () => ({ ownerId: OWNER }),
      getLedgerLockForUpdate: async () => null,
    } as never,
    { log: async () => undefined } as never,
    { getLockedPeriodUse: async () => null } as never,
    new ClassificationHistoryProvider(db),
  );
}

async function storedIrsCode(): Promise<number | null> {
  const { rows } = await pool.query<{ irs_code: number | null }>(
    'SELECT irs_code FROM accounter_schema.financial_entities WHERE id = $1',
    [ENTITY],
  );
  return rows[0]!.irs_code;
}

async function cleanUp() {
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
     VALUES ($1, 'irs-code-override owner', 'business', NULL)`,
    [OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id, irs_code)
     VALUES ($1, 'Office supplies', 'tax_category', $2, 2300)`,
    [ENTITY, OWNER],
  );
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('FinancialEntitiesProvider.updateFinancialEntity IRS code', () => {
  it('keeps the IRS code when the update leaves it out', async () => {
    await createProvider().updateFinancialEntity({ financialEntityId: ENTITY, name: 'Renamed' });
    expect(await storedIrsCode()).toBe(2300);
  });

  it('keeps the IRS code when the update passes null without clearIrsCode', async () => {
    await createProvider().updateFinancialEntity({
      financialEntityId: ENTITY,
      irsCode: null,
      clearIrsCode: false,
    });
    expect(await storedIrsCode()).toBe(2300);
  });

  it('replaces the IRS code with a new one', async () => {
    await createProvider().updateFinancialEntity({ financialEntityId: ENTITY, irsCode: 2400 });
    expect(await storedIrsCode()).toBe(2400);
  });

  it('clears the IRS code with clearIrsCode', async () => {
    await createProvider().updateFinancialEntity({
      financialEntityId: ENTITY,
      irsCode: null,
      clearIrsCode: true,
    });
    expect(await storedIrsCode()).toBeNull();
  });
});
