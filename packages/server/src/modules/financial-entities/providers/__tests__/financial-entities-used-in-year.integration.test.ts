import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import {
  createTestBusiness,
  removeAccountsOf,
  setUpAccount,
} from '../../../scraper-ingestion/providers/__tests__/financial-accounts.fixtures.js';
import type { BusinessesOperationProvider } from '../businesses-operation.provider.js';
import type { BusinessesProvider } from '../businesses.provider.js';
import { FinancialEntitiesProvider } from '../financial-entities.provider.js';
import type { TaxCategoriesProvider } from '../tax-categories.provider.js';
import { ClassificationHistoryProvider } from '../classification-history.provider.js';

let pool: Pool;
let ownerId: string;
let chargeId: string;
let rawListId: string;
/** The suite's businesses by role: each is used through one source only, unless named otherwise. */
const ids = {} as Record<
  | 'ledgerDebit'
  | 'ledgerCredit2'
  | 'transaction'
  | 'documentDebtor'
  | 'documentCreditor'
  | 'undatedDocument'
  | 'miscDebtor'
  | 'miscCreditor'
  | 'lastDayOfPreviousYear'
  | 'unused',
  string
>;
const ROLES = [
  'ledgerDebit',
  'ledgerCredit2',
  'transaction',
  'documentDebtor',
  'documentCreditor',
  'undatedDocument',
  'miscDebtor',
  'miscCreditor',
  'lastDayOfPreviousYear',
  'unused',
] as const;

function createProvider(): FinancialEntitiesProvider {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: ownerId },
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
  // The year query reads through the DB client only.
  return new FinancialEntitiesProvider(
    new TenantAwareDBClient(new DBProvider(pool), authContextProvider),
    {} as BusinessesProvider,
    {} as BusinessesOperationProvider,
    {} as TaxCategoriesProvider,
    {} as never,
    {} as never,
    {} as never,
    new ClassificationHistoryProvider(new TenantAwareDBClient(new DBProvider(pool), authContextProvider)),
  );
}

/**
 * The roles of this suite's businesses used in `year`. The test pool connects as a BYPASSRLS
 * superuser and other suites seed concurrently, so the result is narrowed to the rows seeded here.
 */
async function usedRoles(year: number): Promise<string[]> {
  const used = new Set(
    (await createProvider().getFinancialEntitiesUsedInYear(year)).map(entity => entity.id),
  );
  return ROLES.filter(role => used.has(ids[role])).sort();
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  const suffix = randomUUID();
  ownerId = await createTestBusiness(pool, `entities-used-in-year-owner-${suffix}`);
  for (const role of ROLES) {
    ids[role] = await createTestBusiness(pool, `entities-used-in-year-${role}-${suffix}`);
  }

  ({
    rows: [{ id: chargeId }],
  } = await pool.query<{ id: string }>(
    'INSERT INTO accounter_schema.charges (owner_id) VALUES ($1) RETURNING id',
    [ownerId],
  ));

  // Ledger: a debit entity and a second credit entity in 2025, and one on the last day of 2024
  await pool.query(
    `INSERT INTO accounter_schema.ledger_records
       (owner_id, charge_id, currency, invoice_date, value_date, debit_entity1, credit_entity2)
     VALUES ($1, $2, 'ILS', '2025-01-01', '2025-01-01', $3, $4),
            ($1, $2, 'ILS', '2024-12-31', '2025-01-05', $5, NULL)`,
    [ownerId, chargeId, ids.ledgerDebit, ids.ledgerCredit2, ids.lastDayOfPreviousYear],
  );

  // Transaction: by its event date
  const accountId = await setUpAccount(pool, {
    accountNumber: `euy${Date.now()}`,
    type: 'BANK_ACCOUNT',
    ownerId,
  });
  ({
    rows: [{ id: rawListId }],
  } = await pool.query<{ id: string }>(
    'INSERT INTO accounter_schema.transactions_raw_list (bank_discount_id) VALUES ($1) RETURNING id',
    [randomUUID()],
  ));
  await pool.query(
    `INSERT INTO accounter_schema.transactions
       (account_id, charge_id, source_id, currency, event_date, debit_date, amount, current_balance,
        source_reference, source_origin, origin_key, owner_id, business_id)
     VALUES ($1, $2, $3, 'ILS', '2025-12-31', '2026-01-02', 100, 0, 'ref', 'DISCOUNT', $4, $5, $6)`,
    [accountId, chargeId, rawListId, randomUUID(), ownerId, ids.transaction],
  );

  // Documents: by their date; one without a date counts in no year
  await pool.query(
    `INSERT INTO accounter_schema.documents (owner_id, charge_id, date, debtor_id, creditor_id)
     VALUES ($1, $2, '2025-06-15', $3, $4),
            ($1, $2, NULL, $5, $5)`,
    [ownerId, chargeId, ids.documentDebtor, ids.documentCreditor, ids.undatedDocument],
  );

  // Misc expense: by its invoice date, not its value date
  await pool.query(
    `INSERT INTO accounter_schema.misc_expenses
       (owner_id, charge_id, amount, currency, creditor_id, debtor_id, invoice_date, value_date)
     VALUES ($1, $2, 10, 'ILS', $3, $4, '2025-03-01', '2026-03-01')`,
    [ownerId, chargeId, ids.miscCreditor, ids.miscDebtor],
  );
});

afterAll(async () => {
  if (chargeId) {
    for (const table of ['ledger_records', 'transactions', 'documents', 'misc_expenses']) {
      await pool.query(`DELETE FROM accounter_schema.${table} WHERE charge_id = $1`, [chargeId]);
    }
    await pool.query('DELETE FROM accounter_schema.charges WHERE id = $1', [chargeId]);
  }
  if (rawListId) {
    await pool.query('DELETE FROM accounter_schema.transactions_raw_list WHERE id = $1', [
      rawListId,
    ]);
  }
  if (ownerId) {
    await removeAccountsOf(pool, ownerId);
  }
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('FinancialEntitiesProvider.getFinancialEntitiesUsedInYear', () => {
  it('returns the entities of ledger records, transactions, documents and misc expenses of the year', async () => {
    expect(await usedRoles(2025)).toEqual(
      [
        'documentCreditor',
        'documentDebtor',
        'ledgerCredit2',
        'ledgerDebit',
        'miscCreditor',
        'miscDebtor',
        'transaction',
      ].sort(),
    );
  });

  it('goes by the ledger invoice date, the transaction event date and the misc expense invoice date', async () => {
    expect(await usedRoles(2024)).toEqual(['lastDayOfPreviousYear']);
    expect(await usedRoles(2026)).toEqual([]);
  });
});
