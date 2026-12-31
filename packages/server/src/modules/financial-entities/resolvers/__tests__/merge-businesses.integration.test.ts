import type { Injector } from 'graphql-modules';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { BusinessTripAttendeesProvider } from '../../../business-trips/providers/business-trips-attendees.provider.js';
import type { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { DividendsProvider } from '../../../dividends/providers/dividends.provider.js';
import { EmployeeExpensesProvider } from '../../../employee-expenses/providers/employee-expenses.provider.js';
import { BalanceCancellationProvider } from '../../../ledger/providers/balance-cancellation.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import { UnbalancedBusinessesProvider } from '../../../ledger/providers/unbalanced-businesses.provider.js';
import { EmployeesProvider } from '../../../salaries/providers/employees.provider.js';
import { FundsProvider } from '../../../salaries/providers/funds.provider.js';
import { BusinessesOperationProvider } from '../../providers/businesses-operation.provider.js';
import { BusinessesProvider } from '../../providers/businesses.provider.js';
import { ClientsProvider } from '../../providers/clients.provider.js';
import { FinancialEntitiesProvider } from '../../providers/financial-entities.provider.js';
import { LockedPeriodUseProvider } from '../../providers/locked-period-use.provider.js';
import { TaxCategoriesProvider } from '../../providers/tax-categories.provider.js';
import { businessesResolvers } from '../businesses.resolver.js';
import { ClassificationHistoryProvider } from '../../providers/classification-history.provider.js';

/**
 * `mergeBusinesses` against a real database. The server shuts down on an unhandled rejection, so a
 * delete the database refuses has to reach the resolver, which turns it into the mutation's error.
 */

let pool: Pool;

const OWNER_ID = '00000000-0000-4000-8000-00000000ab20';
const TARGET_ID = '00000000-0000-4000-8000-00000000ab21';
const DUPLICATE_ID = '00000000-0000-4000-8000-00000000ab22';

const unhandled: unknown[] = [];
const recordUnhandled = (reason: unknown) => {
  unhandled.push(reason);
};

function createInjector(): Injector {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: OWNER_ID },
        user: {
          userId: 'api-key:test',
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  const adminContextProvider = {
    getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }),
    // the ledger of this tenant was never locked
    getLedgerLockForUpdate: async () => null,
  } as unknown as AdminContextProvider;
  const businessesProvider = new BusinessesProvider(db, adminContextProvider);
  const auditLogsProvider = new AuditLogsProvider(db);
  const lockedPeriodUseProvider = new LockedPeriodUseProvider(adminContextProvider);
  const taxCategoriesProvider = new TaxCategoriesProvider(
    db,
    adminContextProvider,
    auditLogsProvider,
    lockedPeriodUseProvider,
    new ClassificationHistoryProvider(db),
  );
  const businessesOperationProvider = new BusinessesOperationProvider(
    db,
    adminContextProvider,
    businessesProvider,
    taxCategoriesProvider,
    new ClientsProvider(db, adminContextProvider),
    new EmployeesProvider(db),
    new FundsProvider(db),
    new DividendsProvider(db),
    new BusinessTripAttendeesProvider(db, adminContextProvider, {} as BusinessTripsProvider),
    new BalanceCancellationProvider(db),
    new UnbalancedBusinessesProvider(db, adminContextProvider),
    new EmployeeExpensesProvider(db),
  );
  const providers = new Map<unknown, unknown>([
    [BusinessesProvider, businessesProvider],
    [BusinessesOperationProvider, businessesOperationProvider],
    // what the merge's transaction uses: the lock check and the audit entry
    [TenantAwareDBClient, db],
    [AuthContextProvider, authContextProvider],
    [AdminContextProvider, adminContextProvider],
    [LedgerProvider, new LedgerProvider(db, adminContextProvider)],
    [AuditLogsProvider, auditLogsProvider],
    [
      FinancialEntitiesProvider,
      new FinancialEntitiesProvider(
        db,
        businessesProvider,
        businessesOperationProvider,
        taxCategoriesProvider,
        adminContextProvider,
        auditLogsProvider,
        lockedPeriodUseProvider,
        new ClassificationHistoryProvider(db),
      ),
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

function mutate(mutation: 'mergeBusinesses' | 'deleteBusiness', args: Record<string, unknown>) {
  const resolver = businessesResolvers.Mutation?.[mutation] as unknown;
  const resolve =
    typeof resolver === 'function' ? resolver : (resolver as { resolve: unknown }).resolve;
  return (
    resolve as (parent: unknown, args: unknown, context: unknown, info: unknown) => Promise<unknown>
  )({}, args, { injector: createInjector() }, {});
}

const mergeBusinesses = (targetBusinessId: string, businessIdsToMerge: string[]) =>
  mutate('mergeBusinesses', { targetBusinessId, businessIdsToMerge });
const deleteBusiness = (businessId: string) => mutate('deleteBusiness', { businessId });

/** An expense that a person entered, with a type for it. */
async function addExpenseOf(employeeId: string) {
  await pool.query(
    `WITH type AS (
       INSERT INTO accounter_schema.employee_expense_types (owner_id, name, scope)
       VALUES ($1, 'Example supplies', 'LOCAL') RETURNING id
     )
     INSERT INTO accounter_schema.employee_expenses
       (owner_id, employee_id, type_id, date, amount, currency)
     SELECT $1, $2, id, '2026-06-01', 50, 'ILS' FROM type`,
    [OWNER_ID, employeeId],
  );
}

async function remaining(id: string) {
  const { rows } = await pool.query<{ entities: number; businesses: number }>(
    `SELECT
       (SELECT count(*)::int FROM accounter_schema.financial_entities WHERE id = $1) AS entities,
       (SELECT count(*)::int FROM accounter_schema.businesses WHERE id = $1) AS businesses`,
    [id],
  );
  return rows[0];
}

async function cleanUp() {
  const ids = [TARGET_ID, DUPLICATE_ID];
  await pool.query('DELETE FROM accounter_schema.audit_logs WHERE business_id = $1', [OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.businesses_admin WHERE id = $1', [OWNER_ID]);
  for (const table of [
    'employee_expenses',
    'employee_expense_types',
    'expense_employees',
    'netsuite_links',
    'clients',
    'business_trips_transactions_flights',
    'business_trips_transactions_accommodations',
    'business_trips_transactions',
    'business_trips_attendees',
    'business_trips',
  ]) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [OWNER_ID]);
  }
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = ANY($1::uuid[])', [ids]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1::uuid[])', [
    ids,
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER_ID]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
});

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await cleanUp();

  // The tenant's own row is self-owned: entity first with a null owner, then its business row.
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'merge-integration-owner', 'business', NULL)`,
    [OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $1, 'ISR')`,
    [OWNER_ID],
  );
  // The tenant's admin settings: the merge writes an audit entry, which refers to them.
  await pool.query(
    `INSERT INTO accounter_schema.businesses_admin (id, owner_id) VALUES ($1, $1)`,
    [OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($2, 'merge-integration-target', 'business', $1),
            ($3, 'merge-integration-duplicate', 'business', $1)`,
    [OWNER_ID, TARGET_ID, DUPLICATE_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country, suggestion_data)
     VALUES ($2, $1, 'ISR', '{"phrases": ["target"]}'), ($3, $1, 'ISR', '{"phrases": ["duplicate"]}')`,
    [OWNER_ID, TARGET_ID, DUPLICATE_ID],
  );

  unhandled.length = 0;
  process.on('unhandledRejection', recordUnhandled);
});

afterEach(() => {
  process.off('unhandledRejection', recordUnhandled);
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('mergeBusinesses (database)', () => {
  it('deletes the merged business and keeps its suggestion phrases', async () => {
    await expect(mergeBusinesses(TARGET_ID, [DUPLICATE_ID])).resolves.toMatchObject({
      id: TARGET_ID,
      suggestion_data: { phrases: ['target', 'duplicate'] },
    });

    expect(await remaining(DUPLICATE_ID)).toEqual({ entities: 0, businesses: 0 });
    expect(await remaining(TARGET_ID)).toEqual({ entities: 1, businesses: 1 });
  });

  it('moves the expenses of a merged employee, and leaves nobody as their own manager', async () => {
    await addExpenseOf(DUPLICATE_ID);
    await pool.query(
      `INSERT INTO accounter_schema.expense_employees (owner_id, employee_id, manager_id)
       VALUES ($1, $2, $3), ($1, $3, $2)`,
      [OWNER_ID, TARGET_ID, DUPLICATE_ID],
    );
    await pool.query(
      `INSERT INTO accounter_schema.netsuite_links
         (owner_id, netsuite_account_id, record_type, netsuite_id, business_id)
       VALUES ($1, 'TSTDRV1234567', 'employee', '7', $2)`,
      [OWNER_ID, DUPLICATE_ID],
    );

    await mergeBusinesses(TARGET_ID, [DUPLICATE_ID]);

    const { rows } = await pool.query(
      `SELECT
         (SELECT array_agg(employee_id) FROM accounter_schema.employee_expenses
          WHERE owner_id = $1) AS expenses,
         (SELECT jsonb_agg(jsonb_build_array(employee_id, manager_id))
          FROM accounter_schema.expense_employees WHERE owner_id = $1) AS managers,
         (SELECT array_agg(business_id) FROM accounter_schema.netsuite_links
          WHERE owner_id = $1) AS links`,
      [OWNER_ID],
    );
    expect(rows).toEqual([
      { expenses: [TARGET_ID], managers: [[TARGET_ID, null]], links: [TARGET_ID] },
    ]);
  });

  it('keeps a merged traveller on the flights and in the hotels of their trips', async () => {
    const OTHER_ID = '00000000-0000-4000-8000-00000000ab29';
    const { rows: trips } = await pool.query<{ id: string }>(
      `INSERT INTO accounter_schema.business_trips (owner_id, name)
       VALUES ($1, 'merge-integration-trip') RETURNING id`,
      [OWNER_ID],
    );
    await pool.query(
      `INSERT INTO accounter_schema.business_trips_attendees
         (owner_id, business_trip_id, attendee_business_id) VALUES ($1, $2, $3)`,
      [OWNER_ID, trips[0].id, DUPLICATE_ID],
    );
    const { rows: expenses } = await pool.query<{ id: string }>(
      `INSERT INTO accounter_schema.business_trips_transactions
         (owner_id, business_trip_id, category)
       VALUES ($1, $2, 'FLIGHT'), ($1, $2, 'ACCOMMODATION'), ($1, $2, 'ACCOMMODATION')
       RETURNING id`,
      [OWNER_ID, trips[0].id],
    );
    const [flight, hotel, hotelOfOthers] = expenses.map(({ id }) => id);
    await pool.query(
      `INSERT INTO accounter_schema.business_trips_transactions_flights (owner_id, id, attendees)
       VALUES ($1, $2, $3)`,
      [OWNER_ID, flight, [OTHER_ID, DUPLICATE_ID]],
    );
    const nights = (attendeeId: string, nightsCount: number) => ({ attendeeId, nightsCount });
    for (const [id, stays] of [
      [hotel, [nights(OTHER_ID, 1), nights(DUPLICATE_ID, 4)]],
      [hotelOfOthers, [nights(OTHER_ID, 2)]],
    ] as const) {
      await pool.query(
        `INSERT INTO accounter_schema.business_trips_transactions_accommodations
           (owner_id, id, attendees_stay)
         VALUES ($1, $2, $3::jsonb[])`,
        [OWNER_ID, id, stays.map(stay => JSON.stringify(stay))],
      );
    }

    await mergeBusinesses(TARGET_ID, [DUPLICATE_ID]);

    const { rows: flights } = await pool.query(
      `SELECT attendees FROM accounter_schema.business_trips_transactions_flights
       WHERE owner_id = $1`,
      [OWNER_ID],
    );
    expect(flights).toEqual([{ attendees: [OTHER_ID, TARGET_ID] }]);
    const { rows: hotels } = await pool.query(
      `SELECT id, attendees_stay
       FROM accounter_schema.business_trips_transactions_accommodations
       WHERE owner_id = $1 ORDER BY id = $2`,
      [OWNER_ID, hotelOfOthers],
    );
    expect(hotels).toEqual([
      { id: hotel, attendees_stay: [nights(OTHER_ID, 1), nights(TARGET_ID, 4)] },
      { id: hotelOfOthers, attendees_stay: [nights(OTHER_ID, 2)] },
    ]);
  });

  it('returns an error when the merged business cannot be deleted', async () => {
    // The admin settings still name the duplicate as the Amex business, so its row may not go.
    await pool.query(
      `UPDATE accounter_schema.businesses_admin SET amex_business_id = $2 WHERE id = $1`,
      [OWNER_ID, DUPLICATE_ID],
    );

    await expect(mergeBusinesses(TARGET_ID, [DUPLICATE_ID])).rejects.toThrow(
      'Failed to merge businesses',
    );
    // An unhandled rejection is reported once the pending work has drained.
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(unhandled).toEqual([]);
    expect(await remaining(DUPLICATE_ID)).toEqual({ entities: 1, businesses: 1 });
  });
});

describe('deleteBusiness (database)', () => {
  it('says why a person who has expenses is not deleted', async () => {
    await addExpenseOf(DUPLICATE_ID);

    await expect(deleteBusiness(DUPLICATE_ID)).rejects.toThrow(
      'This business is a person with expenses in Employee expenses, so it cannot be deleted',
    );
    expect(await remaining(DUPLICATE_ID)).toEqual({ entities: 1, businesses: 1 });
  });

  it('removes nothing of a business that has to stay', async () => {
    await pool.query(
      `INSERT INTO accounter_schema.clients (owner_id, business_id, emails)
       VALUES ($1, $2, '{billing@example.com}')`,
      [OWNER_ID, DUPLICATE_ID],
    );
    await pool.query(
      `UPDATE accounter_schema.businesses_admin SET amex_business_id = $2 WHERE id = $1`,
      [OWNER_ID, DUPLICATE_ID],
    );

    await expect(deleteBusiness(DUPLICATE_ID)).rejects.toThrow('Failed to delete business');
    expect(console.error).toHaveBeenCalledWith(
      expect.objectContaining({ constraint: 'businesses_admin_amex_business_id_fkey' }),
    );

    const { rows } = await pool.query(
      `SELECT emails FROM accounter_schema.clients WHERE business_id = $1`,
      [DUPLICATE_ID],
    );
    expect(rows).toEqual([{ emails: ['billing@example.com'] }]);
  });
});
