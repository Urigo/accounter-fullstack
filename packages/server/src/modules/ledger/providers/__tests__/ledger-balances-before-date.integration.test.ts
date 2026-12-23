import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { LedgerProvider } from '../ledger.provider.js';

/**
 * `LedgerProvider.getLedgerBalancesBeforeDate` against a real database: the opening balances of
 * the yearly ledger report (כרטסת).
 *
 * The bound is strict, so asked for 1 January it takes in 31 December of the year before, the
 * day year-end revaluations and accruals are booked. Only the given owner's records count: the
 * request's read scope can span several businesses.
 */

let pool: Pool;

const OWNER = randomUUID();
const OTHER_OWNER = randomUUID();
const BANK = randomUUID();
const ACCRUED_INCOME = randomUUID();
const REVENUE = randomUUID();
const DEPOSIT = randomUUID();

function createProvider(ownerId = OWNER): LedgerProvider {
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
  const adminContextProvider = {
    getVerifiedAdminContext: () => Promise.resolve({ ownerId }),
  } as unknown as AdminContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new LedgerProvider(db, adminContextProvider);
}

/** `financial_entities.owner_id` references `businesses`, so an owner is created self-owned. */
async function seedOwner(id: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [id, `ledger-balances owner ${id.slice(0, 8)}`],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [id]);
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

async function seedCharge(ownerId: string): Promise<string> {
  const chargeId = randomUUID();
  await pool.query('INSERT INTO accounter_schema.charges (id, owner_id) VALUES ($1, $2)', [
    chargeId,
    ownerId,
  ]);
  return chargeId;
}

async function seedRecord(
  ownerId: string,
  chargeId: string,
  invoiceDate: string,
  debit: string,
  credit: string,
  amount: number,
) {
  await pool.query(
    `INSERT INTO accounter_schema.ledger_records
       (owner_id, charge_id, currency, invoice_date, value_date,
        debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
     VALUES ($1, $2, 'ILS', $3, $3, $4, $6, $5, $6)`,
    [ownerId, chargeId, invoiceDate, debit, credit, amount],
  );
}

async function cleanUp() {
  const owners = [OWNER, OTHER_OWNER];
  // Every owner's ledger records go first: the other owner's records point at this owner's entities.
  for (const table of ['ledger_records', 'charges', 'tax_categories']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = ANY($1)`, [owners]);
  }
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = ANY($1)', [
    owners,
  ]);
  for (const ownerId of owners) {
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [ownerId]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [ownerId]);
  }
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);

  await seedOwner(OWNER);
  await seedOwner(OTHER_OWNER);
  await seedTaxCategory(BANK, 'ledger-balances bank');
  await seedTaxCategory(ACCRUED_INCOME, 'ledger-balances accrued income');
  await seedTaxCategory(REVENUE, 'ledger-balances revenue');
  await seedTaxCategory(DEPOSIT, 'ledger-balances deposit');

  const charge = await seedCharge(OWNER);
  await seedRecord(OWNER, charge, '2023-06-01', DEPOSIT, BANK, 3000);
  // the last day of the year: year-end accruals and revaluations
  await seedRecord(OWNER, charge, '2023-12-31', ACCRUED_INCOME, REVENUE, 1200);
  await seedRecord(OWNER, charge, '2023-12-31', DEPOSIT, REVENUE, 150);
  // the first day of the next year belongs to that year, not to its opening
  await seedRecord(OWNER, charge, '2024-01-01', BANK, ACCRUED_INCOME, 1200);

  // another business's records on the same accounts
  const otherCharge = await seedCharge(OTHER_OWNER);
  await seedRecord(OTHER_OWNER, otherCharge, '2023-03-01', DEPOSIT, BANK, 99_999);
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

async function balancesBefore(beforeDate: string, ownerId?: string) {
  const rows = await createProvider().getLedgerBalancesBeforeDate({
    beforeDate: beforeDate as TimelessDateString,
    ownerId,
  });
  return new Map(rows.map(row => [row.entity_id, Number(row.sum)]));
}

describe('LedgerProvider.getLedgerBalancesBeforeDate', () => {
  it('takes in 31 December of the year before and leaves out 1 January', async () => {
    const balances = await balancesBefore('2024-01-01', OWNER);

    expect(balances.get(ACCRUED_INCOME)).toBe(-1200);
    expect(balances.get(DEPOSIT)).toBe(-3150);
    expect(balances.get(REVENUE)).toBe(1350);
    expect(balances.get(BANK)).toBe(3000);
  });

  it("adds up only the given owner's records", async () => {
    const balances = await balancesBefore('2024-01-01', OWNER);

    expect([...balances.values()].reduce((sum, balance) => sum + balance, 0)).toBe(0);
    expect(balances.get(DEPOSIT)).not.toBe(-3150 - 99_999);
  });

  it("defaults to the admin context's owner", async () => {
    const balances = await balancesBefore('2024-01-01');

    expect(balances.get(DEPOSIT)).toBe(-3150);
  });

  // The trial balance sums the earlier records itself, record by record, and the yearly ledger
  // report takes this aggregate. Both must give every account the same balance before a year.
  it.each(['2023-01-01', '2024-01-01', '2025-01-01'])(
    'agrees with the sum of the records the trial balance reads, before %s',
    async beforeDate => {
      const balances = await balancesBefore(beforeDate, OWNER);

      const [year, month, day] = beforeDate.split('-').map(Number);
      const dayBefore = new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
      const records = await createProvider().getLedgerRecordsByEntities({
        ownerIds: [OWNER],
        toDate: dayBefore as TimelessDateString,
      });
      const summed = new Map<string, number>();
      const add = (entity: string | null, amount: string | null, sign: 1 | -1) => {
        if (entity) {
          summed.set(entity, (summed.get(entity) ?? 0) + sign * Number(amount ?? '0'));
        }
      };
      for (const r of records) {
        add(r.credit_entity1, r.credit_local_amount1, 1);
        add(r.credit_entity2, r.credit_local_amount2, 1);
        add(r.debit_entity1, r.debit_local_amount1, -1);
        add(r.debit_entity2, r.debit_local_amount2, -1);
      }

      expect([...balances.keys()].sort()).toEqual([...summed.keys()].sort());
      for (const [entity, balance] of summed) {
        expect(balances.get(entity), entity).toBeCloseTo(balance, 6);
      }
    },
  );

  it('is empty before the first record', async () => {
    const balances = await balancesBefore('2023-01-01', OWNER);

    expect(balances.size).toBe(0);
  });
});
