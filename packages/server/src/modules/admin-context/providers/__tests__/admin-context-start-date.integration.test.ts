import { Pool } from 'pg';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { LedgerRecordsLockProvider } from '../../../ledger/providers/ledger-records-lock.provider.js';
import { LedgerYearEndBalancesProvider } from '../../../ledger/providers/ledger-year-end-balances.provider.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { seedAdminOnce } from '../../../../__tests__/helpers/db-fixtures.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { AdminContextProvider } from '../admin-context.provider.js';

/*
 * A business has one start date, `businesses_admin.registration_date`. The admin context exposes it
 * as `dateEstablished` and the admin business as `registrationDate`: each reads what the other
 * writes.
 */

let pool: Pool;
let ownerId: string;
let original: { registration_date: string | null; initial_accounter_year: number | null };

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

/** The two providers as one request sees them: its own DB session */
function createProviders() {
  const authContextProvider = createMockAuthContextProvider(ownerId);
  const dbClient = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return {
    adminContext: new AdminContextProvider(
      authContextProvider,
      dbClient,
      new AuditLogsProvider(dbClient),
      new LedgerRecordsLockProvider(dbClient),
    new LedgerYearEndBalancesProvider(dbClient),
    ),
    adminBusinesses: new AdminBusinessesProvider(dbClient),
  };
}

async function storedStartDate(): Promise<string | null> {
  const { rows } = await pool.query(
    'SELECT registration_date FROM accounter_schema.businesses_admin WHERE id = $1',
    [ownerId],
  );
  return rows[0].registration_date;
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seedAdminOnce(pool);

  const { rows } = await pool.query(
    `SELECT ba.id, ba.initial_accounter_year, ba.registration_date
     FROM accounter_schema.businesses_admin ba
     INNER JOIN accounter_schema.financial_entities fe ON fe.id = ba.id
     WHERE fe.name = 'Admin Business' AND fe.type = 'business'
       AND ba.default_tax_category_id IS NOT NULL
     LIMIT 1`,
  );
  ownerId = rows[0].id;
  original = {
    registration_date: rows[0].registration_date,
    initial_accounter_year: rows[0].initial_accounter_year,
  };
});

afterAll(async () => {
  await pool.query(
    'UPDATE accounter_schema.businesses_admin SET registration_date = $2 WHERE id = $1',
    [ownerId, original.registration_date],
  );
  await pool.query(
    'UPDATE accounter_schema.businesses_admin SET initial_accounter_year = $2 WHERE id = $1',
    [ownerId, original.initial_accounter_year],
  );
  // Do NOT close the pool here — it is shared with other suites and torn down by global setup.
});

describe('the business start date', () => {
  it('is read by the admin context from the admin business', async () => {
    const { adminContext } = createProviders();
    const context = await adminContext.getAdminContext();

    expect(original.registration_date).toBeTruthy();
    expect(context?.dateEstablished).toBe(original.registration_date);
  });

  it('is written by updateAdminContext to the admin business', async () => {
    const { adminContext } = createProviders();
    const updated = await adminContext.updateAdminContext({
      dateEstablished: '2019-06-01' as TimelessDateString,
    });

    expect(updated?.dateEstablished).toBe('2019-06-01');
    expect(await storedStartDate()).toBe('2019-06-01');

    const { adminBusinesses } = createProviders();
    const adminBusiness = await adminBusinesses.getAdminBusinessByIdLoader.load(ownerId);
    expect(adminBusiness?.registration_date).toBe('2019-06-01');
  });

  it('is kept, and returned, when updateAdminContext does not set it', async () => {
    const { adminContext } = createProviders();
    const updated = await adminContext.updateAdminContext({ initialAccounterYear: 2021 });

    expect(updated?.initialAccounterYear).toBe(2021);
    expect(updated?.dateEstablished).toBe('2019-06-01');
    expect(await storedStartDate()).toBe('2019-06-01');
  });

  it('is what the admin context reads after updateAdminBusiness sets it', async () => {
    const { adminBusinesses } = createProviders();
    await adminBusinesses.updateAdminBusiness({
      id: ownerId,
      registrationDate: '2018-02-03' as TimelessDateString,
    });

    const { adminContext } = createProviders();
    expect((await adminContext.getAdminContext())?.dateEstablished).toBe('2018-02-03');
    const byLoader = await adminContext.adminContextByOwnerIdLoader.load(ownerId);
    expect(byLoader?.dateEstablished).toBe('2018-02-03');
  });

  it('is returned by updateSecuritiesContext', async () => {
    const { adminContext } = createProviders();
    const updated = await adminContext.updateSecuritiesContext({});

    expect(updated.dateEstablished).toBe('2018-02-03');
  });
});
