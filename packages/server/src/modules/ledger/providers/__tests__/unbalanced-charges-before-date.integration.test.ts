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
 * `LedgerProvider.getUnbalancedChargesBeforeDate` against a real database: the charges that leave
 * the opening balances of a period apart. The bound is strict, an amount counts only in a slot that
 * names an account, and a charge under half an agora off balances.
 */

let pool: Pool;

const OWNER = randomUUID();
const OTHER_OWNER = randomUUID();
const BANK = randomUUID();
const REVENUE = randomUUID();

function createProvider(ownerId = OWNER): LedgerProvider {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: ownerId },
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
    [id, `unbalanced-charges owner ${id.slice(0, 8)}`],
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

type Slot = [account: string | null, amount: number];
async function seedRecord(
  ownerId: string,
  chargeId: string,
  invoiceDate: string,
  { debit = [], credit = [] }: { debit?: Slot[]; credit?: Slot[] },
) {
  const slot = (slots: Slot[], index: number) => slots[index] ?? [null, null];
  await pool.query(
    `INSERT INTO accounter_schema.ledger_records
       (owner_id, charge_id, currency, invoice_date, value_date,
        debit_entity1, debit_local_amount1, debit_entity2, debit_local_amount2,
        credit_entity1, credit_local_amount1, credit_entity2, credit_local_amount2)
     VALUES ($1, $2, 'ILS', $3, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      ownerId,
      chargeId,
      invoiceDate,
      ...slot(debit, 0),
      ...slot(debit, 1),
      ...slot(credit, 0),
      ...slot(credit, 1),
    ],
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
  await seedTaxCategory(BANK, 'unbalanced-charges bank');
  await seedTaxCategory(REVENUE, 'unbalanced-charges revenue');
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

async function unbalancedBefore(beforeDate: string) {
  const rows = await createProvider().getUnbalancedChargesBeforeDate({
    beforeDate: beforeDate as TimelessDateString,
    ownerId: OWNER,
  });
  return new Map(
    rows.map(row => [
      row.charge_id,
      {
        before: [Number(row.debit_before), Number(row.credit_before)],
        whole: [Number(row.debit), Number(row.credit)],
      },
    ]),
  );
}

describe('LedgerProvider.getUnbalancedChargesBeforeDate', () => {
  it('finds the charges whose records before the date do not balance, with both sums', async () => {
    const balanced = await seedCharge(OWNER);
    await seedRecord(OWNER, balanced, '2024-05-01', {
      debit: [
        [BANK, 60],
        [REVENUE, 40],
      ],
      credit: [[REVENUE, 100]],
    });
    const nearlyBalanced = await seedCharge(OWNER);
    await seedRecord(OWNER, nearlyBalanced, '2024-05-01', {
      debit: [[BANK, 10]],
      credit: [[REVENUE, 10.004]],
    });
    const across = await seedCharge(OWNER);
    await seedRecord(OWNER, across, '2024-12-31', { credit: [[BANK, 1000]] });
    await seedRecord(OWNER, across, '2025-01-01', { debit: [[REVENUE, 1000]] });
    const wrong = await seedCharge(OWNER);
    await seedRecord(OWNER, wrong, '2024-05-01', {
      debit: [[BANK, 100]],
      credit: [
        [REVENUE, 50],
        [REVENUE, 67],
      ],
    });
    const noAccount = await seedCharge(OWNER);
    await seedRecord(OWNER, noAccount, '2024-05-01', {
      debit: [
        [BANK, 30],
        [null, 5],
      ],
      credit: [[REVENUE, 30]],
    });
    const later = await seedCharge(OWNER);
    await seedRecord(OWNER, later, '2025-03-01', { debit: [[BANK, 7]] });
    const ofAnother = await seedCharge(OTHER_OWNER);
    await seedRecord(OTHER_OWNER, ofAnother, '2024-05-01', { debit: [[BANK, 9]] });

    expect(await unbalancedBefore('2025-01-01')).toEqual(
      new Map([
        [across, { before: [0, 1000], whole: [1000, 1000] }],
        [wrong, { before: [100, 117], whole: [100, 117] }],
      ]),
    );
    expect([...(await unbalancedBefore('2025-01-02')).keys()]).toEqual([wrong]);
  });
});
