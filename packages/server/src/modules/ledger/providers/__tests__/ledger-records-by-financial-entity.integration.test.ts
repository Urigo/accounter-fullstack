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
 * `LedgerProvider.getLedgerRecordsByFinancialEntityIdLoader` against a real database.
 *
 * The entity may sit in any of the four account slots of a ledger record, and only the admin
 * context's owner's records may come back.
 */

let pool: Pool;

const OWNER = randomUUID();
const OTHER_OWNER = randomUUID();
const ENTITY = randomUUID();
const COUNTERPART = randomUUID();
const UNRELATED = randomUUID();

const SLOTS = ['debit_entity1', 'debit_entity2', 'credit_entity1', 'credit_entity2'] as const;
type Slot = (typeof SLOTS)[number];

/** Ledger record id by description, filled in by `seedRecord`. */
const recordIds = new Map<string, string>();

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
    [id, `ledger-by-entity owner ${id.slice(0, 8)}`],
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

/** Puts `entity` in `slot` and the counterpart on the opposite side of the record. */
async function seedRecord(
  description: string,
  ownerId: string,
  chargeId: string,
  entity: string,
  slot: Slot,
) {
  const accounts: Record<Slot, string | null> = {
    debit_entity1: null,
    debit_entity2: null,
    credit_entity1: null,
    credit_entity2: null,
  };
  accounts[slot] = entity;
  accounts[slot.startsWith('debit') ? 'credit_entity1' : 'debit_entity1'] = COUNTERPART;

  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.ledger_records
       (owner_id, charge_id, currency, invoice_date, value_date, description,
        debit_entity1, debit_entity2, credit_entity1, credit_entity2)
     VALUES ($1, $2, 'ILS', '2025-01-01', '2025-01-01', $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      ownerId,
      chargeId,
      description,
      accounts.debit_entity1,
      accounts.debit_entity2,
      accounts.credit_entity1,
      accounts.credit_entity2,
    ],
  );
  recordIds.set(description, rows[0].id);
}

async function cleanUp() {
  const owners = [OWNER, OTHER_OWNER];
  // Every owner's ledger records go first: the other owner's records point at this owner's entity.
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
  await seedTaxCategory(ENTITY, 'ledger-by-entity entity');
  await seedTaxCategory(COUNTERPART, 'ledger-by-entity counterpart');
  await seedTaxCategory(UNRELATED, 'ledger-by-entity unrelated');

  const charge = await seedCharge(OWNER);
  for (const slot of SLOTS) {
    await seedRecord(`own ${slot}`, OWNER, charge, ENTITY, slot);
  }
  await seedRecord('own unrelated', OWNER, charge, UNRELATED, 'debit_entity1');

  // Another owner's records on the same entity: the first slot used to bypass the owner filter.
  const otherCharge = await seedCharge(OTHER_OWNER);
  await seedRecord('other owner debit_entity1', OTHER_OWNER, otherCharge, ENTITY, 'debit_entity1');
  await seedRecord(
    'other owner credit_entity2',
    OTHER_OWNER,
    otherCharge,
    ENTITY,
    'credit_entity2',
  );
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('LedgerProvider.getLedgerRecordsByFinancialEntityIdLoader', () => {
  it('returns the records where the entity sits in any of the four account slots', async () => {
    const records = await createProvider().getLedgerRecordsByFinancialEntityIdLoader.load(ENTITY);

    expect(records.map(record => record.id).sort()).toEqual(
      SLOTS.map(slot => recordIds.get(`own ${slot}`)).sort(),
    );
  });

  it("leaves out other owners' records, whatever slot the entity is in", async () => {
    const records = await createProvider().getLedgerRecordsByFinancialEntityIdLoader.load(ENTITY);

    expect(records.every(record => record.owner_id === OWNER)).toBe(true);
    expect(records.map(record => record.id)).not.toContain(
      recordIds.get('other owner debit_entity1'),
    );
  });

  it('splits a batch per entity', async () => {
    const loader = createProvider().getLedgerRecordsByFinancialEntityIdLoader;

    const [entityRecords, unrelatedRecords] = await Promise.all([
      loader.load(ENTITY),
      loader.load(UNRELATED),
    ]);

    expect(entityRecords).toHaveLength(SLOTS.length);
    expect(unrelatedRecords.map(record => record.id)).toEqual([recordIds.get('own unrelated')]);
  });
});
