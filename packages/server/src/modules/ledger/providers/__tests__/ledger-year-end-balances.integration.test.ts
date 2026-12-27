import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import {
  LedgerYearEndBalancesProvider,
  yearEndsLockedBetween,
} from '../ledger-year-end-balances.provider.js';

/**
 * `LedgerYearEndBalancesProvider` against a real database: the balances frozen when the ledger
 * lock reaches 31 December, which step 3 of the next annual audit checks the opening against.
 *
 * 31 December itself belongs to the year (year-end revaluations and accruals), 1 January does
 * not. Only the owner's records count, a zero balance is left out, and a second freeze replaces
 * the first.
 */

let pool: Pool;

const OWNER = randomUUID();
const OTHER_OWNER = randomUUID();
const BANK = randomUUID();
const ACCRUED_INCOME = randomUUID();
const REVENUE = randomUUID();
const DEPOSIT = randomUUID();

function createProvider(ownerId = OWNER): LedgerYearEndBalancesProvider {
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
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new LedgerYearEndBalancesProvider(db);
}

/** `financial_entities.owner_id` references `businesses`, so an owner is created self-owned. */
async function seedOwner(id: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [id, `year-end-balances owner ${id.slice(0, 8)}`],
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
  for (const table of ['ledger_year_end_balances', 'ledger_records', 'charges', 'tax_categories']) {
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
  await seedTaxCategory(BANK, 'year-end-balances bank');
  await seedTaxCategory(ACCRUED_INCOME, 'year-end-balances accrued income');
  await seedTaxCategory(REVENUE, 'year-end-balances revenue');
  await seedTaxCategory(DEPOSIT, 'year-end-balances deposit');

  const charge = await seedCharge(OWNER);
  await seedRecord(OWNER, charge, '2023-06-01', DEPOSIT, BANK, 3000);
  // the last day of the year: year-end accruals and revaluations
  await seedRecord(OWNER, charge, '2023-12-31', ACCRUED_INCOME, REVENUE, 1200);
  await seedRecord(OWNER, charge, '2023-12-31', DEPOSIT, REVENUE, 150);
  // the first day of the next year belongs to that year, not to its opening
  await seedRecord(OWNER, charge, '2024-01-01', BANK, ACCRUED_INCOME, 1200);
  // a deposit returned in full within the year: a zero balance
  await seedRecord(OWNER, charge, '2024-03-01', BANK, DEPOSIT, 3150);

  // another business's records on the same accounts
  const otherCharge = await seedCharge(OTHER_OWNER);
  await seedRecord(OTHER_OWNER, otherCharge, '2023-03-01', DEPOSIT, BANK, 99_999);
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

const d = (date: string) => date as TimelessDateString;

describe('LedgerYearEndBalancesProvider', () => {
  it('freezes each balance on 31 December, that day included and 1 January left out', async () => {
    const provider = createProvider();
    await provider.freezeYearEnd({ ownerId: OWNER, year: 2023, ledgerLock: d('2023-12-31') });

    const frozen = await provider.getYearEnd({ ownerId: OWNER, year: 2023 });
    expect(frozen?.ledger_lock).toBe('2023-12-31');
    expect(Object.fromEntries(frozen!.balances)).toEqual({
      [ACCRUED_INCOME]: -1200,
      [DEPOSIT]: -3150,
      [REVENUE]: 1350,
      [BANK]: 3000,
    });
  });

  it("leaves out zero balances and the other owner's records", async () => {
    const provider = createProvider();
    await provider.freezeYearEnd({ ownerId: OWNER, year: 2024, ledgerLock: d('2025-03-31') });

    const frozen = await provider.getYearEnd({ ownerId: OWNER, year: 2024 });
    expect(Object.fromEntries(frozen!.balances)).toEqual({
      [BANK]: 3000 - 1200 - 3150,
      [REVENUE]: 1350,
    });
  });

  it('replaces an earlier freeze of the same year', async () => {
    const provider = createProvider();
    await provider.freezeYearEnd({ ownerId: OWNER, year: 2023, ledgerLock: d('2023-12-31') });
    const charge = await seedCharge(OWNER);
    await seedRecord(OWNER, charge, '2023-12-31', BANK, REVENUE, 50);
    await provider.freezeYearEnd({ ownerId: OWNER, year: 2023, ledgerLock: d('2024-06-30') });

    const frozen = await provider.getYearEnd({ ownerId: OWNER, year: 2023 });
    expect(frozen?.ledger_lock).toBe('2024-06-30');
    expect(frozen?.balances.get(REVENUE)).toBe(1400);
  });

  it('is null for a year end that was never locked', async () => {
    expect(await createProvider().getYearEnd({ ownerId: OWNER, year: 2019 })).toBeNull();
  });
});

describe('yearEndsLockedBetween', () => {
  it.each([
    [null, '2025-12-31', [2025]],
    [null, '2025-06-30', [2024]],
    ['2024-12-31', '2025-12-31', [2025]],
    ['2024-06-30', '2026-03-31', [2024, 2025]],
    ['2025-12-31', '2026-11-30', []],
    ['2025-01-31', '2025-12-30', []],
  ] as const)('from %s to %s: %j', (from, to, years) => {
    expect(yearEndsLockedBetween(from ? d(from) : null, d(to))).toEqual(years);
  });
});
