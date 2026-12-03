import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { LedgerProvider } from '../ledger.provider.js';

/**
 * The order of `LedgerProvider.getLedgerRecordsByFilters` against a real database, and so which
 * records a capped result leaves out: the newest by default, the oldest with `newestFirst`.
 */

let pool: Pool;

const OWNER = randomUUID();
const ENTITY = randomUUID();
const COUNTERPART = randomUUID();
let chargeId: string;

/**
 * Seeded in this order, which is also oldest first: invoice date, then value date. The last two
 * share an invoice date, so the value date decides between them.
 */
const RECORDS = [
  { description: 'jan 1', invoiceDate: '2025-01-01', valueDate: '2025-01-01' },
  { description: 'jan 2', invoiceDate: '2025-01-02', valueDate: '2025-01-02' },
  { description: 'jan 3', invoiceDate: '2025-01-03', valueDate: '2025-01-03' },
  { description: 'jan 4, paid jan 4', invoiceDate: '2025-01-04', valueDate: '2025-01-04' },
  { description: 'jan 4, paid jan 9', invoiceDate: '2025-01-04', valueDate: '2025-01-09' },
] as const;

const OLDEST_FIRST = RECORDS.map(record => record.description);
const NEWEST_FIRST = [...OLDEST_FIRST].reverse();

function createProvider(): LedgerProvider {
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
  const adminContextProvider = {
    getVerifiedAdminContext: () => Promise.resolve({ ownerId: OWNER }),
  } as unknown as AdminContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new LedgerProvider(db, adminContextProvider);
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

async function search(params: { limit?: number; newestFirst?: boolean }) {
  const records = await createProvider().getLedgerRecordsByFilters({
    chargeIds: [chargeId],
    ...params,
  });
  return records.map(record => record.description);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);

  // `financial_entities.owner_id` references `businesses`, so the owner is created self-owned.
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [OWNER, `ledger-order owner ${OWNER.slice(0, 8)}`],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  await seedTaxCategory(ENTITY, 'ledger-order entity');
  await seedTaxCategory(COUNTERPART, 'ledger-order counterpart');

  chargeId = randomUUID();
  await pool.query('INSERT INTO accounter_schema.charges (id, owner_id) VALUES ($1, $2)', [
    chargeId,
    OWNER,
  ]);

  // Inserted newest first, so the result order cannot come from insertion order.
  for (const record of [...RECORDS].reverse()) {
    await pool.query(
      `INSERT INTO accounter_schema.ledger_records
         (owner_id, charge_id, currency, invoice_date, value_date, description,
          debit_entity1, credit_entity1)
       VALUES ($1, $2, 'ILS', $3, $4, $5, $6, $7)`,
      [OWNER, chargeId, record.invoiceDate, record.valueDate, record.description, ENTITY, COUNTERPART],
    );
  }
});

afterAll(async () => {
  for (const table of ['ledger_records', 'charges', 'tax_categories']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [OWNER]);
  }
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('LedgerProvider.getLedgerRecordsByFilters order', () => {
  it('returns the records oldest first by default', async () => {
    expect(await search({})).toEqual(OLDEST_FIRST);
  });

  it('keeps the oldest records when the default order is capped', async () => {
    expect(await search({ limit: 2 })).toEqual(OLDEST_FIRST.slice(0, 2));
  });

  it('returns the records newest first with newestFirst, the exact reverse of the default', async () => {
    expect(await search({ newestFirst: true })).toEqual(NEWEST_FIRST);
  });

  it('keeps the newest records when newestFirst is capped', async () => {
    expect(await search({ newestFirst: true, limit: 2 })).toEqual([
      'jan 4, paid jan 9',
      'jan 4, paid jan 4',
    ]);
  });

  it('treats newestFirst: false as the default order', async () => {
    expect(await search({ newestFirst: false, limit: 2 })).toEqual(OLDEST_FIRST.slice(0, 2));
  });
});
