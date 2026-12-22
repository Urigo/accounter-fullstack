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
 * `LedgerProvider.getLedgerRecordsByEntities` against a real database: the records that name an
 * entity in any of their four slots, by invoice date, which the ledger summaries read.
 */

let pool: Pool;

const OWNER = randomUUID();
const ENTITY = randomUUID();
const SECOND_ENTITY = randomUUID();
const OTHER = randomUUID();
const COUNTERPART = randomUUID();

/** Each names its entities in other slots; seeded in no particular order. */
const RECORDS = [
  { description: 'credit 2', invoiceDate: '2025-04-01', debit1: OTHER, debit2: null, credit1: OTHER, credit2: ENTITY },
  { description: 'unrelated', invoiceDate: '2025-02-15', debit1: OTHER, debit2: null, credit1: COUNTERPART, credit2: null },
  { description: 'debit 1', invoiceDate: '2025-01-01', debit1: ENTITY, debit2: null, credit1: OTHER, credit2: null },
  { description: 'second entity', invoiceDate: '2025-05-01', debit1: SECOND_ENTITY, debit2: null, credit1: OTHER, credit2: null },
  { description: 'debit 2', invoiceDate: '2025-03-01', debit1: OTHER, debit2: ENTITY, credit1: OTHER, credit2: null },
  { description: 'credit 1', invoiceDate: '2025-02-01', debit1: OTHER, debit2: null, credit1: ENTITY, credit2: null },
] as const;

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

async function read(params: Parameters<LedgerProvider['getLedgerRecordsByEntities']>[0]) {
  const records = await createProvider().getLedgerRecordsByEntities(params);
  return records.map(record => record.description);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);

  // `financial_entities.owner_id` references `businesses`, so the owner is created self-owned.
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [OWNER, `ledger-by-entities owner ${OWNER.slice(0, 8)}`],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  await seedTaxCategory(ENTITY, 'ledger-by-entities entity');
  await seedTaxCategory(SECOND_ENTITY, 'ledger-by-entities second entity');
  await seedTaxCategory(OTHER, 'ledger-by-entities other');
  await seedTaxCategory(COUNTERPART, 'ledger-by-entities counterpart');

  const chargeId = randomUUID();
  await pool.query('INSERT INTO accounter_schema.charges (id, owner_id) VALUES ($1, $2)', [
    chargeId,
    OWNER,
  ]);
  for (const record of RECORDS) {
    await pool.query(
      `INSERT INTO accounter_schema.ledger_records
         (owner_id, charge_id, currency, invoice_date, value_date, description,
          debit_entity1, debit_entity2, credit_entity1, credit_entity2)
       VALUES ($1, $2, 'ILS', $3, $3, $4, $5, $6, $7, $8)`,
      [
        OWNER,
        chargeId,
        record.invoiceDate,
        record.description,
        record.debit1,
        record.debit2,
        record.credit1,
        record.credit2,
      ],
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

describe('LedgerProvider.getLedgerRecordsByEntities', () => {
  it('finds the entity in each of the four slots, by invoice date', async () => {
    expect(await read({ ownerIds: [OWNER], entityIds: [ENTITY] })).toEqual([
      'debit 1',
      'credit 1',
      'debit 2',
      'credit 2',
    ]);
  });

  it('keeps only the records inside the invoice date range, both ends included', async () => {
    expect(
      await read({ ownerIds: [OWNER], entityIds: [ENTITY], fromDate: '2025-02-01', toDate: '2025-03-01' }),
    ).toEqual(['credit 1', 'debit 2']);
  });

  it('takes the records of every entity asked for', async () => {
    expect(await read({ ownerIds: [OWNER], entityIds: [ENTITY, SECOND_ENTITY] })).toEqual([
      'debit 1',
      'credit 1',
      'debit 2',
      'credit 2',
      'second entity',
    ]);
  });

  it('reads every record of the owner when no entity is given', async () => {
    expect(await read({ ownerIds: [OWNER], entityIds: [] })).toEqual([
      'debit 1',
      'credit 1',
      'unrelated',
      'debit 2',
      'credit 2',
      'second entity',
    ]);
  });

  it('reads nothing for an owner the records do not belong to', async () => {
    expect(await read({ ownerIds: [randomUUID()], entityIds: [ENTITY] })).toEqual([]);
  });
});
