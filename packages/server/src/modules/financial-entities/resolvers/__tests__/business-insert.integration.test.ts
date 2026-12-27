import type { Injector } from 'graphql-modules';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { BusinessesOperationProvider } from '../../providers/businesses-operation.provider.js';
import { BusinessesProvider } from '../../providers/businesses.provider.js';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { FinancialEntitiesProvider } from '../../providers/financial-entities.provider.js';
import { LockedPeriodUseProvider } from '../../providers/locked-period-use.provider.js';
import { TaxCategoriesProvider } from '../../providers/tax-categories.provider.js';
import { businessesResolvers } from '../businesses.resolver.js';
import { ClassificationHistoryProvider } from '../../providers/classification-history.provider.js';

/**
 * `insertNewBusiness` against a real database: the financial entity, the business row and the tax
 * category match are one transaction, so a failure at any step leaves none of them behind.
 */

let pool: Pool;

const OWNER_ID = '00000000-0000-4000-8000-00000000ab10';
const NAME_PREFIX = 'business-insert-integration-';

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
  const businessesProvider = new BusinessesProvider(db, adminContextProvider);
  const taxCategoriesProvider = new TaxCategoriesProvider(
db,
adminContextProvider,
new AuditLogsProvider(db),
new LockedPeriodUseProvider(adminContextProvider),
new ClassificationHistoryProvider(db),
);
  const financialEntitiesProvider = new FinancialEntitiesProvider(
    db,
    businessesProvider,
    {} as BusinessesOperationProvider,
    taxCategoriesProvider,
    adminContextProvider,
    new AuditLogsProvider(db),
    new LockedPeriodUseProvider(adminContextProvider),
    new ClassificationHistoryProvider(db),
  );
  const providers = new Map<unknown, unknown>([
    [TenantAwareDBClient, db],
    [AdminContextProvider, adminContextProvider],
    [BusinessesProvider, businessesProvider],
    [TaxCategoriesProvider, taxCategoriesProvider],
    [FinancialEntitiesProvider, financialEntitiesProvider],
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

function insertNewBusiness(fields: Record<string, unknown>) {
  const resolver = businessesResolvers.Mutation?.insertNewBusiness as unknown;
  const resolve =
    typeof resolver === 'function' ? resolver : (resolver as { resolve: unknown }).resolve;
  return (
    resolve as (parent: unknown, args: unknown, context: unknown, info: unknown) => Promise<unknown>
  )({}, { fields }, { injector: createInjector() }, {});
}

async function countRowsNamed(name: string) {
  const { rows } = await pool.query<{ entities: number; businesses: number; matches: number }>(
    `SELECT
       (SELECT count(*)::int FROM accounter_schema.financial_entities WHERE name = $1) AS entities,
       (SELECT count(*)::int FROM accounter_schema.businesses b
          JOIN accounter_schema.financial_entities fe ON fe.id = b.id WHERE fe.name = $1) AS businesses,
       (SELECT count(*)::int FROM accounter_schema.business_tax_category_match m
          JOIN accounter_schema.financial_entities fe ON fe.id = m.business_id
          WHERE fe.name = $1) AS matches`,
    [name],
  );
  return rows[0];
}

async function cleanUp() {
  const created = `SELECT id FROM accounter_schema.financial_entities WHERE owner_id = $1`;
  await pool.query(
    `DELETE FROM accounter_schema.business_tax_category_match WHERE business_id IN (${created})`,
    [OWNER_ID],
  );
  await pool.query(
    `DELETE FROM accounter_schema.businesses WHERE id IN (${created}) AND id <> $1`,
    [OWNER_ID],
  );
  await pool.query(`DELETE FROM accounter_schema.tax_categories WHERE owner_id = $1`, [OWNER_ID]);
  await pool.query(
    `DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1 AND id <> $1`,
    [OWNER_ID],
  );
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
     VALUES ($1, 'business-insert-integration-owner', 'business', NULL)`,
    [OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $1, 'ISR')`,
    [OWNER_ID],
  );
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('insertNewBusiness (database)', () => {
  it('creates the entity and the business together', async () => {
    const name = `${NAME_PREFIX}ok`;

    await expect(insertNewBusiness({ name, country: 'USA' })).resolves.toMatchObject({
      name,
      country: 'USA',
    });
    expect(await countRowsNamed(name)).toEqual({ entities: 1, businesses: 1, matches: 0 });
  });

  it('leaves no entity behind when the country is unknown', async () => {
    const name = `${NAME_PREFIX}unknown-country`;

    await expect(insertNewBusiness({ name, country: 'ZZZ' })).resolves.toEqual({
      __typename: 'CommonError',
      message: 'Failed to create business: country "ZZZ" is not in the countries table',
    });
    expect(await countRowsNamed(name)).toEqual({ entities: 0, businesses: 0, matches: 0 });
  });

  it('leaves neither entity nor business behind when the tax category does not exist', async () => {
    const name = `${NAME_PREFIX}unknown-tax-category`;

    await expect(
      insertNewBusiness({
        name,
        country: 'USA',
        taxCategory: '00000000-0000-4000-8000-0000000000ff',
      }),
    ).resolves.toMatchObject({ __typename: 'CommonError' });
    expect(await countRowsNamed(name)).toEqual({ entities: 0, businesses: 0, matches: 0 });
  });
});
